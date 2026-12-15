"""Offline candidate release tests. No Google Cloud, registry or network calls."""
import copy
import importlib.util
import os
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("candidate", Path(__file__).resolve().parents[1] / "scripts" / "pbos-candidate-deploy.py")
candidate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(candidate)

LIVE = candidate.SERVICE + "-00003-qch"
READY = candidate.SERVICE + "-00004-qxt"
REV = candidate.SERVICE + "-rc-01234567-100-1"
TAG = "pbos-rc-01234567-100-1"
REPO = candidate.IMAGE
PIN = REPO + "@sha256:" + "a" * 64
OP = "projects/" + candidate.PROJECT + "/locations/" + candidate.REGION + "/operations/fixture"

def service():
    return {
        "etag": "fixture-version",
        "latestReadyRevision": READY,
        "trafficStatuses": [
            {"revision": LIVE, "percent": 100},
            {"revision": READY, "percent": 0, "tag": "prior-validation"},
        ],
        "template": {
            "revision": READY,
            "serviceAccount": "fixture-runtime@example.invalid",
            "containers": [{"image": REPO + ":prior", "env": [
                {"name": "FIXTURE_CONFIG", "value": "preserve"},
                {"name": "FIXTURE_BINDING", "valueSource": {"secretKeyRef": {"secret": "fixture-secret-reference", "version": "1"}}},
                {"name": "PBOS_CANDIDATE_MODE", "value": "0"},
            ]}],
        },
    }

class CandidateGuardTests(unittest.TestCase):
    def test_template_pins_runtime_and_preserves_environment(self):
        before = service()["template"]
        snapshot = copy.deepcopy(before)
        actual = candidate.candidate_template(before, PIN, REV)
        self.assertEqual(before, snapshot)
        self.assertEqual(actual["revision"], REV)
        self.assertEqual(actual["containers"][0]["image"], PIN)
        self.assertEqual(actual["serviceAccount"], candidate.RUNTIME)
        self.assertEqual(actual["containers"][0]["env"][:-1], before["containers"][0]["env"][:-1])
        self.assertEqual(actual["containers"][0]["env"][-1], {"name": "PBOS_CANDIDATE_MODE", "value": "1"})

    def test_rejects_unsettled_unexpected_or_conflicting_state(self):
        for mutate in (
            lambda s: s.update(reconciling=True),
            lambda s: s.update(etag=""),
            lambda s: s.update(latestReadyRevision=LIVE),
            lambda s: s["trafficStatuses"][0].update(percent=90),
            lambda s: s["trafficStatuses"][0].update(revision=READY),
            lambda s: s["trafficStatuses"][1].update(tag=TAG),
            lambda s: s["template"].update(revision=LIVE),
            lambda s: s["template"].update(scaling={"minInstanceCount": 1}),
        ):
            with self.subTest(mutate=mutate):
                state = service()
                mutate(state)
                with self.assertRaises(RuntimeError):
                    candidate.check_service(state, LIVE, READY, TAG, REV)

    def test_mock_release_keeps_live_traffic_and_previous_tags(self):
        before = service()
        created = copy.deepcopy(before)
        created["etag"] = "created-etag"
        created["latestReadyRevision"] = REV
        created["template"] = candidate.candidate_template(before["template"], PIN, REV)
        final = copy.deepcopy(created)
        final["etag"] = "tagged-etag"
        final["trafficStatuses"].append({"revision": REV, "percent": 0, "tag": TAG})
        env = {"GITHUB_SHA": "01234567" + "8" * 32, "GITHUB_RUN_ID": "100",
               "GITHUB_RUN_ATTEMPT": "1", "EXPECTED_LIVE_REVISION": LIVE,
               "EXPECTED_TEMPLATE_REVISION": READY, "CLOUD_ACCESS_TOKEN": "fixture"}
        with patch.dict(os.environ, env), patch.object(candidate, "api", side_effect=[before, before["template"], copy.deepcopy(before), {"done": True}, copy.deepcopy(before), {"name": OP}, {"done": True}, created, {"done": True}, copy.deepcopy(created), {"name": OP}, {"done": True}, final]) as api, patch.object(candidate, "docker", side_effect=["", "", "", '["' + PIN + '"]', ""]), patch("builtins.print"):
            candidate.main()
        patches = [call for call in api.call_args_list if call.args[0] == "PATCH"]
        self.assertEqual(len(patches), 4)
        for index in (0, 2):
            self.assertIn("validateOnly=true", patches[index].args[1])
            self.assertNotIn("validateOnly", patches[index + 1].args[1])
            self.assertEqual(patches[index].args[2], patches[index + 1].args[2])
        payload = patches[1].args[2]
        self.assertEqual(payload["etag"], before["etag"])
        self.assertEqual(payload["traffic"], candidate.traffic_targets(before))
        self.assertNotIn(REV, [r["revision"] for r in payload["traffic"]])
        self.assertEqual(payload["template"]["containers"][0]["image"], PIN)
        tagged = patches[3].args[2]
        self.assertEqual(tagged["etag"], created["etag"])
        self.assertNotIn("template", tagged)
        self.assertEqual(tagged["traffic"][:-1], payload["traffic"])
        self.assertEqual(tagged["traffic"][-1], {"type": candidate.REVISION_TYPE, "revision": REV, "percent": 0, "tag": TAG})
        self.assertEqual(sum(r["percent"] for r in tagged["traffic"]), 100)

    def test_tag_validation_rejection_keeps_candidate_untagged(self):
        before = service()
        created = copy.deepcopy(before)
        created["etag"] = "created-etag"
        created["latestReadyRevision"] = REV
        created["template"] = candidate.candidate_template(before["template"], PIN, REV)
        env = {"GITHUB_SHA": "01234567" + "8" * 32, "GITHUB_RUN_ID": "100",
               "GITHUB_RUN_ATTEMPT": "1", "EXPECTED_LIVE_REVISION": LIVE,
               "EXPECTED_TEMPLATE_REVISION": READY, "CLOUD_ACCESS_TOKEN": "fixture"}
        rejected = {"done": True, "error": {"status": "INVALID_ARGUMENT", "message": "invalid tag"}}
        with patch.dict(os.environ, env), patch.object(candidate, "api", side_effect=[before, before["template"], copy.deepcopy(before), {"done": True}, copy.deepcopy(before), {"name": OP}, {"done": True}, created, rejected]) as api, patch.object(candidate, "docker", side_effect=["", "", "", '["' + PIN + '"]', ""]), patch("builtins.print"):
            with self.assertRaisesRegex(RuntimeError, "validate-only"):
                candidate.main()
        writes = [c for c in api.call_args_list if c.args[0] == "PATCH" and "validateOnly" not in c.args[1]]
        self.assertEqual(len(writes), 1)
        self.assertEqual(writes[0].args[2]["traffic"], candidate.traffic_targets(before))

    def test_validate_only_does_not_persist_or_push(self):
        before = service()
        env = {"GITHUB_SHA": "01234567" + "8" * 32, "GITHUB_RUN_ID": "100",
               "GITHUB_RUN_ATTEMPT": "1", "EXPECTED_LIVE_REVISION": LIVE,
               "EXPECTED_TEMPLATE_REVISION": READY, "CLOUD_ACCESS_TOKEN": "fixture"}
        with patch.dict(os.environ, env), patch.object(candidate, "api", side_effect=[before, before["template"], {"done": True}]) as api, patch.object(candidate, "docker") as docker, patch("builtins.print"):
            candidate.validate_only()
        self.assertEqual([c.args[0] for c in api.call_args_list], ["GET", "GET", "PATCH"])
        self.assertIn("validateOnly=true", api.call_args_list[-1].args[1])
        payload = api.call_args_list[-1].args[2]
        self.assertEqual(payload["traffic"][0]["percent"], 100)
        self.assertEqual(payload["traffic"], candidate.traffic_targets(before))
        self.assertNotIn(REV, [r["revision"] for r in payload["traffic"]])
        docker.assert_not_called()

    def test_validation_rejection_prevents_persisting_patch(self):
        before = service()
        env = {"GITHUB_SHA": "01234567" + "8" * 32, "GITHUB_RUN_ID": "100",
               "GITHUB_RUN_ATTEMPT": "1", "EXPECTED_LIVE_REVISION": LIVE,
               "EXPECTED_TEMPLATE_REVISION": READY, "CLOUD_ACCESS_TOKEN": "fixture"}
        for rejected in ({"done": True, "error": {"status": "INVALID_ARGUMENT", "message": "private-value"}},
                         {"name": OP}):
            with self.subTest(rejected=rejected):
                with patch.dict(os.environ, env), patch.object(candidate, "api", side_effect=[before, before["template"], copy.deepcopy(before), rejected]) as api, patch.object(candidate, "docker", side_effect=["", "", "", '["' + PIN + '"]', ""]):
                    with self.assertRaises(RuntimeError):
                        candidate.main()
                patches = [c for c in api.call_args_list if c.args[0] == "PATCH"]
                self.assertEqual(len(patches), 1)
                self.assertIn("validateOnly=true", patches[0].args[1])

    def test_safe_cloud_error_does_not_echo_values(self):
        body = '{"error":{"status":"INVALID_ARGUMENT","message":"invalid traffic private-value","details":[{"fieldViolations":[{"field":"template.containers[0].env.private-field","description":"secret private-reference"},{"field":"private-other","description":"unknown field"}]}]}}'
        safe = candidate.safe_cloud_error(body)
        self.assertIn("INVALID_ARGUMENT", safe)
        self.assertIn("traffic-or-tag", safe)
        self.assertIn("template.containers", safe)
        self.assertIn("invalid-field", safe)
        self.assertNotIn("private-", safe)
        self.assertEqual(candidate.safe_cloud_error("not json"), "unclassified")

    def test_two_container_template_retains_proxy_and_socket(self):
        serving = service()["template"]
        app = serving["containers"][0]
        app.update(name="app-container", dependsOn=["cloud-sql-proxy"],
                   volumeMounts=[{"name": "socket", "mountPath": "/cloudsql"}])
        proxy = {"name": "cloud-sql-proxy", "image": "gcr.io/fixture/proxy@sha256:" + "b" * 64,
                 "args": ["--unix-socket=/cloudsql", "fixture:region:database"],
                 "startupProbe": {"httpGet": {"path": "/startup", "port": 9090}},
                 "volumeMounts": copy.deepcopy(app["volumeMounts"])}
        serving["containers"].insert(0, proxy)
        serving["volumes"] = [{"name": "socket", "emptyDir": {}}]
        candidate.check_sql_topology(copy.deepcopy(serving), serving)
        updated = candidate.candidate_template(serving, PIN, REV)
        self.assertEqual(updated["containers"][0], proxy)
        self.assertEqual(updated["containers"][1]["image"], PIN)
        self.assertEqual(updated["containers"][1]["dependsOn"], app["dependsOn"])
        self.assertEqual(updated["volumes"], serving["volumes"])
        self.assertEqual(updated["serviceAccount"], candidate.RUNTIME)
        for field, broken in (("args", ["changed"]), ("startupProbe", {}),
                              ("volumeMounts", []), ("image", "gcr.io/fixture/proxy:latest")):
            with self.subTest(field=field):
                changed = copy.deepcopy(serving)
                changed["containers"][0][field] = broken
                with self.assertRaises(RuntimeError):
                    candidate.check_sql_topology(changed, serving)
        changed = copy.deepcopy(serving)
        changed["containers"][1]["dependsOn"] = []
        with self.assertRaisesRegex(RuntimeError, "application topology differs"):
            candidate.check_sql_topology(changed, serving)
        changed = copy.deepcopy(serving)
        changed["volumes"] = []
        with self.assertRaisesRegex(RuntimeError, "socket volumes differ"):
            candidate.check_sql_topology(changed, serving)

    def test_rejects_a_template_that_drops_the_serving_proxy(self):
        serving = service()["template"]
        serving["containers"][0]["name"] = "app-container"
        serving["containers"].append({"name": "cloud-sql-proxy"})
        with self.assertRaisesRegex(RuntimeError, "preserve the serving Cloud SQL proxy"):
            candidate.check_sql_topology(service()["template"], serving)

    def test_read_only_preflight_uses_only_get_without_registry(self):
        before = service()
        env = {"GITHUB_SHA": "01234567" + "8" * 32, "GITHUB_RUN_ID": "100",
               "GITHUB_RUN_ATTEMPT": "1", "EXPECTED_LIVE_REVISION": LIVE,
               "EXPECTED_TEMPLATE_REVISION": READY, "CLOUD_ACCESS_TOKEN": "fixture"}
        with patch.dict(os.environ, env), patch.object(candidate, "api", side_effect=[before, before["template"]]) as api, patch.object(candidate, "docker") as docker, patch("builtins.print"):
            candidate.preflight_only()
        self.assertEqual([c.args[0] for c in api.call_args_list], ["GET", "GET"])
        docker.assert_not_called()

    def test_read_only_preflight_rejects_lost_serving_sql_proxy(self):
        before = service()
        serving = copy.deepcopy(before["template"])
        serving["containers"][0]["name"] = "app-container"
        serving["containers"].append({"name": "cloud-sql-proxy"})
        env = {"GITHUB_SHA": "01234567" + "8" * 32, "GITHUB_RUN_ID": "100",
               "GITHUB_RUN_ATTEMPT": "1", "EXPECTED_LIVE_REVISION": LIVE,
               "EXPECTED_TEMPLATE_REVISION": READY, "CLOUD_ACCESS_TOKEN": "fixture"}
        with patch.dict(os.environ, env), patch.object(candidate, "api", side_effect=[before, serving]) as api, patch.object(candidate, "docker") as docker:
            with self.assertRaisesRegex(RuntimeError, "preserve the serving Cloud SQL proxy"):
                candidate.preflight_only()
        self.assertEqual([c.args[0] for c in api.call_args_list], ["GET", "GET"])
        docker.assert_not_called()

    def test_changed_etag_prevents_any_patch(self):
        before = service()
        changed = copy.deepcopy(before)
        changed["etag"] = "different-version"
        env = {"GITHUB_SHA": "01234567" + "8" * 32, "GITHUB_RUN_ID": "100",
               "GITHUB_RUN_ATTEMPT": "1", "EXPECTED_LIVE_REVISION": LIVE,
               "EXPECTED_TEMPLATE_REVISION": READY, "CLOUD_ACCESS_TOKEN": "fixture"}
        with patch.dict(os.environ, env), patch.object(candidate, "api", side_effect=[before, before["template"], changed]) as api, patch.object(candidate, "docker", side_effect=["", "", "", '["' + PIN + '"]', ""]):
            with self.assertRaisesRegex(RuntimeError, "Service changed"):
                candidate.main()
        self.assertTrue(all(call.args[0] == "GET" for call in api.call_args_list))

    def test_sql_proxy_tagged_image_pins_verified_digest(self):
        digest = "gcr.io/cloud-sql-connectors/cloud-sql-proxy@sha256:" + "a" * 64
        template = {
            "containers": [
                {"name": "app-container", "dependsOn": ["cloud-sql-proxy"], "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
                {"name": "cloud-sql-proxy", "image": "gcr.io/cloud-sql-connectors/cloud-sql-proxy:2.26.3", "startupProbe": {"httpGet": {"port": 9801}}, "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
            ]
        }
        serving = copy.deepcopy(template)
        serving["containerStatuses"] = [{"name": "cloud-sql-proxy", "imageDigest": digest}]
        candidate.check_sql_topology(template, serving)
        self.assertEqual(template["containers"][1]["image"], digest)

    def test_sql_proxy_rejects_missing_digest_when_tagged(self):
        template = {
            "containers": [
                {"name": "app-container", "dependsOn": ["cloud-sql-proxy"], "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
                {"name": "cloud-sql-proxy", "image": "gcr.io/cloud-sql-connectors/cloud-sql-proxy:2.26.3", "startupProbe": {"httpGet": {"port": 9801}}, "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
            ]
        }
        serving = copy.deepcopy(template)
        with self.assertRaisesRegex(RuntimeError, "Cloud SQL proxy digest missing"):
            candidate.check_sql_topology(template, serving)

    def test_sql_proxy_rejects_mismatched_digests(self):
        template = {
            "containers": [
                {"name": "app-container", "dependsOn": ["cloud-sql-proxy"], "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
                {"name": "cloud-sql-proxy", "image": "gcr.io/cloud-sql-connectors/cloud-sql-proxy@sha256:" + "a" * 64, "startupProbe": {"httpGet": {"port": 9801}}, "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
            ]
        }
        serving = copy.deepcopy(template)
        serving["containers"][1]["image"] = "gcr.io/cloud-sql-connectors/cloud-sql-proxy@sha256:" + "b" * 64
        with self.assertRaisesRegex(RuntimeError, "Cloud SQL sidecar differs from serving revision"):
            candidate.check_sql_topology(template, serving)

    def test_sql_proxy_rejects_different_tagged_references(self):
        digest = "gcr.io/cloud-sql-connectors/cloud-sql-proxy@sha256:" + "a" * 64
        template = {
            "containers": [
                {"name": "app-container", "dependsOn": ["cloud-sql-proxy"], "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
                {"name": "cloud-sql-proxy", "image": "gcr.io/cloud-sql-connectors/cloud-sql-proxy:2.26.3", "startupProbe": {"httpGet": {"port": 9801}}, "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
            ]
        }
        serving = copy.deepcopy(template)
        serving["containers"][1]["image"] = "gcr.io/cloud-sql-connectors/cloud-sql-proxy:2.26.2"
        serving["containerStatuses"] = [{"name": "cloud-sql-proxy", "imageDigest": digest}]
        with self.assertRaisesRegex(RuntimeError, "Cloud SQL sidecar differs from serving revision"):
            candidate.check_sql_topology(template, serving)

    def test_sql_proxy_rejects_different_image_repositories(self):
        digest = "gcr.io/cloud-sql-connectors/cloud-sql-proxy@sha256:" + "a" * 64
        template = {
            "containers": [
                {"name": "app-container", "dependsOn": ["cloud-sql-proxy"], "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
                {"name": "cloud-sql-proxy", "image": "gcr.io/other-project/cloud-sql-proxy:2.26.3", "startupProbe": {"httpGet": {"port": 9801}}, "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
            ]
        }
        serving = copy.deepcopy(template)
        serving["containerStatuses"] = [{"name": "cloud-sql-proxy", "imageDigest": digest}]
        with self.assertRaisesRegex(RuntimeError, "Cloud SQL sidecar differs from serving revision"):
            candidate.check_sql_topology(template, serving)

    def test_sql_proxy_tagged_template_matches_digest_pinned_serving(self):
        digest = "gcr.io/cloud-sql-connectors/cloud-sql-proxy@sha256:" + "a" * 64
        template = {
            "containers": [
                {"name": "app-container", "dependsOn": ["cloud-sql-proxy"], "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
                {"name": "cloud-sql-proxy", "image": "gcr.io/cloud-sql-connectors/cloud-sql-proxy:2.26.3", "startupProbe": {"httpGet": {"port": 9801}}, "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
            ]
        }
        serving = copy.deepcopy(template)
        serving["containers"][1]["image"] = digest
        serving["containerStatuses"] = [{"name": "cloud-sql-proxy", "imageDigest": digest}]
        candidate.check_sql_topology(template, serving)
        self.assertEqual(template["containers"][1]["image"], digest)

    def test_sql_proxy_rejects_same_repo_different_resolved_digest(self):
        template = {
            "containers": [
                {"name": "app-container", "dependsOn": ["cloud-sql-proxy"], "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
                {"name": "cloud-sql-proxy", "image": "gcr.io/cloud-sql-connectors/cloud-sql-proxy:2.26.3", "startupProbe": {"httpGet": {"port": 9801}}, "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
            ]
        }
        serving = copy.deepcopy(template)
        serving["containerStatuses"] = [{"name": "cloud-sql-proxy", "imageDigest": "gcr.io/cloud-sql-connectors/cloud-sql-proxy@sha256:" + "b" * 64}]
        template_rev = {"containerStatuses": [{"name": "cloud-sql-proxy", "imageDigest": "gcr.io/cloud-sql-connectors/cloud-sql-proxy@sha256:" + "a" * 64}]}
        with self.assertRaisesRegex(RuntimeError, "Cloud SQL sidecar differs from serving revision"):
            candidate.check_sql_topology(template, serving, template_rev)

    def test_sql_proxy_rejects_missing_independent_template_digest(self):
        template = {
            "containers": [
                {"name": "app-container", "dependsOn": ["cloud-sql-proxy"], "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
                {"name": "cloud-sql-proxy", "image": "gcr.io/cloud-sql-connectors/cloud-sql-proxy:2.26.3", "startupProbe": {"httpGet": {"port": 9801}}, "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
            ]
        }
        serving = copy.deepcopy(template)
        serving["containerStatuses"] = [{"name": "cloud-sql-proxy", "imageDigest": "gcr.io/cloud-sql-connectors/cloud-sql-proxy@sha256:" + "b" * 64}]
        template_rev = {"containerStatuses": []}
        with self.assertRaisesRegex(RuntimeError, "Cloud SQL proxy digest missing"):
            candidate.check_sql_topology(template, serving, template_rev)

    def test_sql_volumes_allow_cloud_run_default_emptydir_sizelimit(self):
        digest = "gcr.io/cloud-sql-connectors/cloud-sql-proxy@sha256:" + "a" * 64
        template = {
            "containers": [
                {"name": "app-container", "dependsOn": ["cloud-sql-proxy"], "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
                {"name": "cloud-sql-proxy", "image": digest, "startupProbe": {"httpGet": {"port": 9801}}, "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
            ],
            "volumes": [{"name": "cloudsql-volume", "emptyDir": {"medium": "Memory"}}],
        }
        serving = copy.deepcopy(template)
        serving["volumes"] = [{"name": "cloudsql-volume", "emptyDir": {"medium": "Memory", "sizeLimit": "1664Mi"}}]
        candidate.check_sql_topology(template, serving)

        # Omission must not hide a genuine serving cap or missing explicit cap.
        for actual in ("1Mi", "2Gi"):
            with self.subTest(actual=actual):
                serving["volumes"][0]["emptyDir"]["sizeLimit"] = actual
                with self.assertRaisesRegex(RuntimeError, "Cloud SQL socket volumes differ from serving revision"):
                    candidate.check_sql_topology(template, serving)
        template["volumes"][0]["emptyDir"]["sizeLimit"] = "1Mi"
        serving["volumes"][0]["emptyDir"]["sizeLimit"] = "1664Mi"
        with self.assertRaisesRegex(RuntimeError, "Cloud SQL socket volumes differ from serving revision"):
            candidate.check_sql_topology(template, serving)
        del serving["volumes"][0]["emptyDir"]["sizeLimit"]
        with self.assertRaisesRegex(RuntimeError, "Cloud SQL socket volumes differ from serving revision"):
            candidate.check_sql_topology(template, serving)
        serving["volumes"][0]["emptyDir"]["sizeLimit"] = "1Mi"
        candidate.check_sql_topology(template, serving)

    def test_sql_volumes_cloud_run_v2_memory_enum(self):
        digest = "gcr.io/cloud-sql-connectors/cloud-sql-proxy@sha256:" + "a" * 64
        template = {
            "containers": [
                {"name": "app-container", "dependsOn": ["cloud-sql-proxy"],
                 "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
                {"name": "cloud-sql-proxy", "image": digest,
                 "startupProbe": {"httpGet": {"port": 9801}},
                 "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
            ],
            "volumes": [{"name": "csql", "emptyDir": {"medium": "MEMORY"}}],
        }
        serving = copy.deepcopy(template)
        serving["volumes"][0]["emptyDir"]["sizeLimit"] = "1664Mi"
        original = copy.deepcopy(serving)
        candidate.check_sql_topology(template, serving)
        self.assertEqual(serving, original)
        for medium, size in (("MEMORY", "1Mi"), ("MEMORY", "2Gi"),
                             ("DISK", "1664Mi"), ("MEDIUM_UNSPECIFIED", "1664Mi")):
            with self.subTest(medium=medium, size=size):
                template["volumes"][0]["emptyDir"]["medium"] = medium
                serving["volumes"][0]["emptyDir"].update(medium=medium, sizeLimit=size)
                with self.assertRaisesRegex(RuntimeError, "Cloud SQL socket volumes differ from serving revision"):
                    candidate.check_sql_topology(template, serving)
        template["volumes"][0]["emptyDir"].update(medium="MEMORY", sizeLimit="1Mi")
        serving["volumes"][0]["emptyDir"].update(medium="MEMORY", sizeLimit="1664Mi")
        with self.assertRaisesRegex(RuntimeError, "Cloud SQL socket volumes differ from serving revision"):
            candidate.check_sql_topology(template, serving)

    def test_socket_volume_diagnostics_are_allowlisted(self):
        template = [{"name": "private-name", "emptyDir": {"medium": "Memory"},
                     "secret": {"secret": "private-reference"}}]
        serving = [{"name": "private-other", "emptyDir": {"medium": "MEMORY",
                    "sizeLimit": "1664Mi", "unknown": "private-value"}},
                   {"name": "private-extra", "emptyDir": {"medium": "private-medium",
                    "sizeLimit": "private-size"}}]
        detail = candidate.socket_volume_diagnostics(template, serving)
        self.assertEqual(detail["template"][0], {"emptyDir": True,
            "otherVolumeFields": 1, "medium": "Memory", "sizeLimit": "absent",
            "otherEmptyDirFields": 0})
        self.assertEqual(detail["serving"][0]["sizeLimit"], "1664Mi")
        self.assertEqual(detail["serving"][0]["otherEmptyDirFields"], 1)
        self.assertEqual(detail["serving"][1]["medium"], "other")
        self.assertEqual(detail["serving"][1]["sizeLimit"], "other")
        self.assertEqual(detail["namesMatchByIndex"], [False])
        self.assertNotIn("private-", str(detail))
        self.assertEqual(template[0]["name"], "private-name")
        self.assertEqual(serving[0]["emptyDir"]["sizeLimit"], "1664Mi")

    def test_sql_volumes_reject_genuine_volume_mismatch(self):
        digest = "gcr.io/cloud-sql-connectors/cloud-sql-proxy@sha256:" + "a" * 64
        template = {
            "containers": [
                {"name": "app-container", "dependsOn": ["cloud-sql-proxy"], "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
                {"name": "cloud-sql-proxy", "image": digest, "startupProbe": {"httpGet": {"port": 9801}}, "volumeMounts": [{"name": "csql", "mountPath": "/cloudsql"}]},
            ],
            "volumes": [{"name": "cloudsql-volume", "emptyDir": {"medium": "Memory"}}],
        }
        serving = copy.deepcopy(template)
        serving["volumes"] = [{"name": "other-volume", "emptyDir": {"medium": "Memory", "sizeLimit": "1664Mi"}}]
        with self.assertRaisesRegex(RuntimeError, "Cloud SQL socket volumes differ from serving revision"):
            candidate.check_sql_topology(template, serving)

if __name__ == "__main__":
    unittest.main()
