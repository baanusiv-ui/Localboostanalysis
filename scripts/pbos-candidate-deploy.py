"""Explicit, main-only candidate release. Never prints configuration values or access tokens."""
import copy
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

PROJECT = "gen-lang-client-0958063085"
REGION = "asia-east1"
SERVICE = "paanagaminteligence"
BASE = "https://run.googleapis.com/v2/"
NAME = f"projects/{PROJECT}/locations/{REGION}/services/{SERVICE}"
RUNTIME = f"pbos-production-runtime@{PROJECT}.iam.gserviceaccount.com"
IMAGE = f"{REGION}-docker.pkg.dev/{PROJECT}/pbos-images/pbos"
REVISION_TYPE = "TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION"

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

def safe_cloud_error(body):
    """Classify only known error categories and fields; never echo server strings."""
    try:
        error = json.loads(body).get("error", {})
        if not isinstance(error, dict):
            return "unclassified"
        status = error.get("status")
        status = status if status in ("INVALID_ARGUMENT", "FAILED_PRECONDITION",
            "PERMISSION_DENIED", "NOT_FOUND", "ABORTED", "ALREADY_EXISTS",
            "RESOURCE_EXHAUSTED", "UNAVAILABLE") else "unclassified"
        categories = set()
        fields = set()
        def classify(message):
            if not isinstance(message, str):
                return
            message = message.lower()
            for label, terms in (
                ("traffic-or-tag", ("traffic", "tag")),
                ("revision", ("revision",)),
                ("image", ("image", "digest")),
                ("service-account", ("service account", "serviceaccount", "actas")),
                ("secret", ("secret",)),
                ("volume", ("volume", "emptydir")),
                ("container", ("container", "startup probe")),
                ("scaling", ("scaling", "instance count")),
                ("etag", ("etag",)),
                ("annotation-or-label", ("annotation", "label")),
                ("network", ("vpc", "network")),
                ("invalid-field", ("unknown field", "unrecognized field", "output only", "output-only")),
            ):
                if any(term in message for term in terms):
                    categories.add(label)
        classify(error.get("message"))
        for detail in error.get("details", []):
            if not isinstance(detail, dict):
                continue
            for violation in detail.get("fieldViolations", []):
                if not isinstance(violation, dict):
                    continue
                field = violation.get("field", "")
                if isinstance(field, str):
                    # Only fixed schema roots, never indexed values or map keys.
                    for root in ("template.containers", "template.volumes",
                                 "template.serviceAccount", "template.service_account",
                                 "template.revision", "template.scaling",
                                 "template.annotations", "template.labels", "template.vpcAccess",
                                 "template.vpc_access", "template", "traffic", "etag", "name"):
                        if field == root or field.startswith((root + ".", root + "[")):
                            fields.add(root)
                            break
                classify(violation.get("description"))
        return json.dumps({"status": status, "categories": sorted(categories),
                           "fields": sorted(fields)}, sort_keys=True)
    except (ValueError, TypeError, AttributeError):
        return "unclassified"

def api(method, path, payload=None):
    token = os.environ["CLOUD_ACCESS_TOKEN"]
    request = urllib.request.Request(BASE + path, method=method,
        data=None if payload is None else json.dumps(payload).encode(),
        headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return json.load(response)
    except urllib.error.HTTPError as exc:
        stage = "validate-only" if "validateOnly=true" in path else method
        detail = safe_cloud_error(exc.read(65536))
        raise RuntimeError(f"Cloud Run {stage} request failed: HTTP {exc.code}; safe classification: {detail}") from None

def traffic_targets(service):
    targets = []
    for row in service.get("trafficStatuses", []):
        rev = row.get("revision", "").split("/")[-1]
        require(re.fullmatch(re.escape(SERVICE) + r"-[a-z0-9-]+", rev), "Invalid revision in traffic status")
        item = {"type": REVISION_TYPE, "revision": rev, "percent": int(row.get("percent", 0))}
        if row.get("tag"):
            item["tag"] = row["tag"]
        targets.append(item)
    require(sum(row["percent"] for row in targets) == 100, "Traffic status not settled")
    return targets

def normalize_traffic(rows):
    return sorted((r["revision"], r.get("tag", ""), r["percent"]) for r in rows)

def check_service(service, live, template_revision, tag, revision):
    require(not service.get("reconciling", False), "Service reconciling; retry only after review")
    require(service.get("etag"), "Service etag missing; refuse update")
    require(service.get("latestReadyRevision", "").split("/")[-1] == template_revision, "Ready template revision changed")
    targets = traffic_targets(service)
    require([(r["revision"], r["percent"]) for r in targets if r["percent"]] == [(live, 100)],
            "Expected single live revision at 100 percent")
    require(not any(r.get("tag") == tag or r["revision"] == revision for r in targets), "Candidate already exists")
    template = service.get("template", {})
    require(template.get("revision", "").split("/")[-1] == template_revision,
            "Configured template is not the approved ready revision")
    app_container(template)
    require(not service.get("scaling", {}).get("minInstanceCount", 0)
            and not template.get("scaling", {}).get("minInstanceCount", 0), "Minimum instances not zero")
    return targets

def app_container(template):
    containers = template.get("containers", [])
    if len(containers) == 1:
        return containers[0]
    by_name = {item.get("name"): item for item in containers}
    require(len(containers) == 2 and set(by_name) == {"app-container", "cloud-sql-proxy"},
            "Unexpected container topology")
    return by_name["app-container"]

def socket_volume_diagnostics(template_volumes, serving_volumes):
    """Return only allowlisted volume shape metadata; never arbitrary config."""
    def shape(v):
        if not isinstance(v, dict):
            return {"shape": "invalid"}
        d = v.get("emptyDir")
        result = {
            "emptyDir": isinstance(d, dict),
            "otherVolumeFields": len(set(v) - {"name", "emptyDir"}),
        }
        if isinstance(d, dict):
            medium = d.get("medium")
            size = d.get("sizeLimit")
            result["medium"] = (medium if isinstance(medium, str) and medium in
                                ("", "Memory", "MEMORY", "MEDIUM_UNSPECIFIED") else
                                "absent" if "medium" not in d else "other")
            result["sizeLimit"] = (size if isinstance(size, str) and
                                  re.fullmatch(r"[0-9]{1,15}(?:[KMGTPE]i?|[kMGTPE]|m)?", size)
                                  else "absent" if "sizeLimit" not in d else "other")
            result["otherEmptyDirFields"] = len(set(d) - {"medium", "sizeLimit"})
        return result

    return {
        "template": [shape(v) for v in template_volumes],
        "serving": [shape(v) for v in serving_volumes],
        "namesMatchByIndex": [
            isinstance(t, dict) and isinstance(s, dict) and t.get("name") == s.get("name")
            for t, s in zip(template_volumes, serving_volumes)
        ],
    }

def check_sql_topology(template, serving, template_rev=None):
    app = app_container(template)
    live_proxy = next((c for c in serving.get("containers", []) if c.get("name") == "cloud-sql-proxy"), None)
    proxy = next((c for c in template["containers"] if c.get("name") == "cloud-sql-proxy"), None)
    if live_proxy is None and proxy is None:
        require(not app.get("dependsOn"), "Unexpected application dependency")
        return
    require(live_proxy is not None and proxy is not None, "Candidate must preserve the serving Cloud SQL proxy")
    proxy_status = next((s for s in serving.get("containerStatuses", []) if s.get("name") == "cloud-sql-proxy"), None)
    serving_digest = (proxy_status or {}).get("imageDigest", "")
    tmpl_status = next((s for s in (template_rev or {}).get("containerStatuses", []) if s.get("name") == "cloud-sql-proxy"), None)
    tmpl_digest = (tmpl_status or {}).get("imageDigest", "")
    raw_proxy_image = proxy.get("image", "")
    raw_live_image = live_proxy.get("image", "")
    proxy_image = raw_proxy_image
    if not re.fullmatch(r"[^@]+@sha256:[a-f0-9]{64}", proxy_image):
        if template_rev is not None and template_rev is not serving:
            require(re.fullmatch(r"[^@]+@sha256:[a-f0-9]{64}", tmpl_digest), "Cloud SQL proxy digest missing")
            resolved = tmpl_digest
        else:
            if re.fullmatch(r"[^@]+@sha256:[a-f0-9]{64}", raw_live_image):
                require(raw_proxy_image.split(":", 1)[0] == raw_live_image.split("@", 1)[0], "Cloud SQL sidecar differs from serving revision")
            else:
                require(raw_proxy_image == raw_live_image, "Cloud SQL sidecar differs from serving revision")
            resolved = serving_digest
            require(re.fullmatch(r"[^@]+@sha256:[a-f0-9]{64}", resolved), "Cloud SQL proxy digest missing")
        require(raw_proxy_image.split(":", 1)[0] == resolved.split("@", 1)[0], "Cloud SQL sidecar differs from serving revision")
        proxy_image = resolved
    live_image = raw_live_image
    if not re.fullmatch(r"[^@]+@sha256:[a-f0-9]{64}", live_image):
        require(re.fullmatch(r"[^@]+@sha256:[a-f0-9]{64}", serving_digest), "Cloud SQL proxy digest missing")
        require(raw_live_image.split(":", 1)[0] == serving_digest.split("@", 1)[0], "Cloud SQL sidecar differs from serving revision")
        live_image = serving_digest
    require(re.fullmatch(r"[^@]+@sha256:[a-f0-9]{64}", proxy_image), "Cloud SQL proxy digest missing")
    require(re.fullmatch(r"[^@]+@sha256:[a-f0-9]{64}", live_image), "Cloud SQL proxy digest missing")
    require(proxy_image == live_image, "Cloud SQL sidecar differs from serving revision")
    proxy["image"] = proxy_image
    require(proxy.get("startupProbe") and proxy.get("volumeMounts"), "Cloud SQL probe or socket mount missing")
    for field in ("command", "args", "env", "startupProbe", "volumeMounts"):
        require(proxy.get(field) == live_proxy.get(field), "Cloud SQL sidecar differs from serving revision")
    live_app = app_container(serving)
    for field in ("dependsOn", "volumeMounts"):
        require(app.get(field) == live_app.get(field), "Cloud SQL application topology differs from serving revision")
    require("cloud-sql-proxy" in app.get("dependsOn", []), "Cloud SQL startup dependency missing")
    # Accept only the observed Cloud Run default for this memory-backed socket.
    # Unknown defaults, explicit caps, volume names and other fields fail closed.
    t_vols = copy.deepcopy(template.get("volumes") or [])
    s_vols = copy.deepcopy(serving.get("volumes") or [])
    for tv, sv in zip(t_vols, s_vols):
        t_dir, s_dir = tv.get("emptyDir"), sv.get("emptyDir")
        if (isinstance(t_dir, dict) and isinstance(s_dir, dict)
                and t_dir.get("medium") == s_dir.get("medium")
                and t_dir.get("medium") in ("MEMORY", "Memory")
                and "sizeLimit" not in t_dir and s_dir.get("sizeLimit") == "1664Mi"):
            s_dir.pop("sizeLimit")
    if t_vols != s_vols:
        detail = socket_volume_diagnostics(template.get("volumes") or [], serving.get("volumes") or [])
        raise RuntimeError("Cloud SQL socket volumes differ from serving revision; safe volume shape: " +
                           json.dumps(detail, sort_keys=True))

def candidate_template(original, image, revision):
    template = copy.deepcopy(original)
    template["revision"] = revision
    template["serviceAccount"] = RUNTIME
    container = app_container(template)
    container["image"] = image
    env = container.get("env", [])
    require(sum(row.get("name") == "PBOS_CANDIDATE_MODE" for row in env) <= 1, "Duplicate candidate-mode setting")
    container["env"] = [row for row in env if row.get("name") != "PBOS_CANDIDATE_MODE"]
    container["env"].append({"name": "PBOS_CANDIDATE_MODE", "value": "1"})
    return template

def docker(args, input_text=None):
    p = subprocess.run(["docker"] + args, input=input_text, text=True,
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    require(p.returncode == 0, "Container registry or image command failed; output withheld")
    return p.stdout

def release_preflight():
    """Read-only checks shared by preflight and deployment. No registry or Cloud Run writes."""
    sha = os.environ["GITHUB_SHA"]
    run = os.environ["GITHUB_RUN_ID"]
    attempt = os.environ["GITHUB_RUN_ATTEMPT"]
    live = os.environ["EXPECTED_LIVE_REVISION"]
    source_revision = os.environ["EXPECTED_TEMPLATE_REVISION"]
    require(re.fullmatch(r"[0-9a-f]{40}", sha) and run.isdigit() and attempt.isdigit(), "Invalid release identifiers")
    for value in (live, source_revision):
        require(re.fullmatch(re.escape(SERVICE) + r"-[a-z0-9-]+", value), "Invalid expected revision")
    suffix = f"rc-{sha[:8]}-{run}-{attempt}"
    revision = f"{SERVICE}-{suffix}"
    tag = f"pbos-{suffix}"
    require(len(revision) <= 63 and len(tag) <= 63, "Candidate name too long")
    before = api("GET", NAME)
    targets = check_service(before, live, source_revision, tag, revision)
    original = before["template"]
    serving = api("GET", NAME + "/revisions/" + live)
    proxy_in_orig = next((c for c in original["containers"] if c.get("name") == "cloud-sql-proxy"), None)
    needs_tmpl_rev = proxy_in_orig is not None and not re.fullmatch(r"[^@]+@sha256:[a-f0-9]{64}", proxy_in_orig.get("image", "")) and source_revision != live
    template_rev = api("GET", NAME + "/revisions/" + source_revision) if needs_tmpl_rev else serving
    check_sql_topology(original, serving, template_rev)
    old_image = app_container(original)["image"]
    require(re.fullmatch(re.escape(IMAGE) + r"(?::[A-Za-z0-9_.-]+|@sha256:[a-f0-9]{64})?", old_image),
            "Current image is outside the approved PBOS image repository")
    return before, targets, original, live, source_revision, suffix, revision, tag

def preflight_only():
    _, _, _, live, source_revision, _, _, _ = release_preflight()
    print("Read-only candidate preflight passed.")
    print("Serving revision:", live)
    print("Approved ready template:", source_revision)
    print("No image build, registry push, service update or traffic change performed.")
    print("Runtime IAM, secret access and Cloud SQL connectivity still require independent acceptance.")

def release_payload(before, targets, original, image, revision, tag):
    return {"name": NAME, "etag": before["etag"],
            "template": candidate_template(original, image, revision),
            "traffic": copy.deepcopy(targets)}

def validate_release_payload(payload, mask="template,traffic"):
    """Ask Cloud Run to validate, without persisting or updating resources."""
    require(mask in ("template,traffic", "traffic"), "Unexpected validation mask")
    result = api("PATCH", NAME + "?updateMask=" + mask + "&validateOnly=true", payload)
    if result.get("error"):
        raise RuntimeError("Cloud Run validate-only operation rejected; safe classification: " +
                           safe_cloud_error(json.dumps({"error": result["error"]})))
    # A dry-run operation need not be persisted; never poll or send a real PATCH here.
    require(result.get("done") is True, "Cloud Run validate-only did not return a completed result; review required")

def validate_only():
    before, targets, original, _, _, _, revision, tag = release_preflight()
    payload = release_payload(before, targets, original, app_container(original)["image"], revision, tag)
    validate_release_payload(payload)
    print("Cloud Run validate-only accepted the candidate template and existing pinned traffic using the existing image.")
    print("No registry push, persisted service update or traffic change performed. Candidate tag validation requires the ready revision.")

def wait_for_update(op):
    operation = op.get("name", "")
    require(re.fullmatch(r"projects/[^/]+/locations/" + REGION + r"/operations/[^/]+", operation), "Unexpected operation name; inspect release")
    for _ in range(120):
        result = api("GET", operation)
        if result.get("done"):
            if result.get("error"):
                raise RuntimeError("Candidate operation failed; safe classification: " +
                                   safe_cloud_error(json.dumps({"error": result["error"]})))
            return
        time.sleep(5)
    raise RuntimeError("Candidate operation not settled; inspect service before retrying")

def check_created_candidate(service, targets, revision, updated_template):
    require(not service.get("reconciling", False), "Candidate service reconciling; review required")
    require(service.get("etag"), "Candidate service etag missing")
    require(service.get("latestReadyRevision", "").split("/")[-1] == revision, "Candidate not latest ready")
    require(normalize_traffic(traffic_targets(service)) == normalize_traffic(targets),
            "Traffic mismatch; operator review required")
    require(service.get("template") == updated_template,
            "Runtime template differs from approved candidate plan; review required")

def main():
    before, targets, original, live, source_revision, suffix, revision, tag = release_preflight()
    repository = IMAGE
    image = repository + ":" + suffix
    host = repository.split("/")[0]
    docker(["login", "-u", "oauth2accesstoken", "--password-stdin", host], os.environ["CLOUD_ACCESS_TOKEN"] + "\n")
    try:
        docker(["tag", "pbos-candidate-local", image])
        docker(["push", image])
        digests = json.loads(docker(["image", "inspect", "--format", "{{json .RepoDigests}}", image]))
        pinned = [d for d in digests if re.fullmatch(re.escape(repository) + r"@sha256:[a-f0-9]{64}", d)]
        require(len(pinned) == 1, "Could not uniquely resolve pushed image digest")
    finally:
        docker(["logout", host])
    after_push = api("GET", NAME)
    require(after_push.get("etag") == before.get("etag"), "Service changed during build/push; no deployment")
    check_service(after_push, live, source_revision, tag, revision)
    payload = release_payload(before, targets, original, pinned[0], revision, tag)
    updated_template = payload["template"]
    validate_release_payload(payload)
    after_validation = api("GET", NAME)
    require(after_validation.get("etag") == before["etag"], "Service changed during validation; no deployment")
    check_service(after_validation, live, source_revision, tag, revision)
    # Do not reference the not-yet-created revision in traffic. Create it
    # with all existing allocations pinned, then attach a tag after readiness.
    wait_for_update(api("PATCH", NAME + "?updateMask=template,traffic", payload))
    created = api("GET", NAME)
    check_created_candidate(created, targets, revision, updated_template)
    print("Candidate revision ready without traffic tag:", revision)
    print("Existing traffic allocations preserved; validating tag only.")
    tagged_targets = copy.deepcopy(targets) + [
        {"type": REVISION_TYPE, "revision": revision, "percent": 0, "tag": tag}
    ]
    tag_payload = {"name": NAME, "etag": created["etag"], "traffic": tagged_targets}
    validate_release_payload(tag_payload, "traffic")
    before_tag = api("GET", NAME)
    require(before_tag.get("etag") == created["etag"], "Service changed before tagging; no tag update")
    check_created_candidate(before_tag, targets, revision, updated_template)
    wait_for_update(api("PATCH", NAME + "?updateMask=traffic", tag_payload))
    final = api("GET", NAME)
    check_created_candidate(final, tagged_targets, revision, updated_template)
    print("Candidate ready:", revision)
    print("Production revision remains at 100 percent:", live)
    print("Candidate is at zero traffic; no promotion or database purge performed.")
    for row in final.get("trafficStatuses", []):
        if row.get("tag") == tag:
            print("Candidate URL:", row.get("uri", "[not returned]"))

if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--auth-only"]:
            require(api("GET", NAME).get("name") == NAME, "Unexpected Cloud Run service")
            print("Dedicated deployment identity read check passed.")
        elif sys.argv[1:] == ["--preflight-only"]:
            preflight_only()
        elif sys.argv[1:] == ["--validate-only"]:
            validate_only()
        else:
            require(not sys.argv[1:], "Unexpected deployment arguments")
            main()
    except Exception as exc:
        # Do not emit raw API response bodies, environment settings or credentials.
        print(str(exc) if isinstance(exc, RuntimeError) else "Unexpected candidate release error; inspect safely.", file=sys.stderr)
        sys.exit(1)
