using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.NetworkInformation;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using LocalBoost.WinUI.Data;

namespace LocalBoost.WinUI.Services;

public sealed record PosProbeResult(
    bool Ok,
    int? HttpStatus,
    int LatencyMs,
    string CheckedAt,
    string? ErrorMessage
);

public sealed record WindowsSyncSummary(
    int PushedCount,
    int PulledCount,
    int ConflictCount,
    long CurrentSeq,
    string SyncedAt
);

/// <summary>
/// Central Backend REST API Client &amp; Background Two-Way Sync Service for Windows PC Standalone App
/// </summary>
public sealed class LocalBoostApiClient : IDisposable
{
    private readonly HttpClient _http;
    private readonly LocalBoostSqliteStore _store;
    private readonly WindowsDpapiVault _vault;
    private readonly DeviceRegistrationService _registrationService;
    private PeriodicTimer? _backgroundTimer;
    private CancellationTokenSource? _cts;

    public event Action<string>? OnSyncStatusChanged;

    public LocalBoostApiClient(
        string baseUrl,
        string bearerToken,
        LocalBoostSqliteStore? store = null,
        WindowsDpapiVault? vault = null,
        DeviceRegistrationService? registrationService = null)
    {
        _store = store ?? new LocalBoostSqliteStore();
        _vault = vault ?? new WindowsDpapiVault();
        _registrationService = registrationService ?? new DeviceRegistrationService(_vault, baseUrl);

        if (!string.IsNullOrWhiteSpace(bearerToken))
        {
            _registrationService.ResolveFirebaseIdToken(bearerToken);
        }

        _http = new HttpClient(new StandaloneDeviceAuthHandler(_vault))
        {
            BaseAddress = new Uri(baseUrl.TrimEnd('/') + "/"),
            Timeout = TimeSpan.FromSeconds(15),
        };
        if (!string.IsNullOrWhiteSpace(bearerToken))
        {
            _http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", bearerToken);
        }

        NetworkChange.NetworkAvailabilityChanged += OnNetworkAvailabilityChanged;
    }

    public void StartBackgroundSyncDaemon(long restaurantId)
    {
        _cts = new CancellationTokenSource();
        _backgroundTimer = new PeriodicTimer(TimeSpan.FromSeconds(45));
        _ = Task.Run(async () =>
        {
            while (_backgroundTimer != null && await _backgroundTimer.WaitForNextTickAsync(_cts.Token))
            {
                if (NetworkInterface.GetIsNetworkAvailable())
                {
                    try
                    {
                        await ExecuteTwoWaySyncAsync(restaurantId, _cts.Token);
                    }
                    catch (Exception ex)
                    {
                        OnSyncStatusChanged?.Invoke($"Offline / Background Sync Deferred: {ex.Message}");
                    }
                }
            }
        });
    }

    private async void OnNetworkAvailabilityChanged(object? sender, NetworkAvailabilityEventArgs e)
    {
        if (e.IsAvailable)
        {
            var secrets = _vault.LoadSecrets();
            try
            {
                await ExecuteTwoWaySyncAsync(secrets.ActiveRestaurantId);
            }
            catch
            {
                // Queued items remain safe in SQLite sync_queue
            }
        }
    }

    public async Task<string> EnsureDeviceRegisteredAsync(long restaurantId, CancellationToken ct = default)
    {
        var result = await _registrationService.EnsureRegisteredOnFirstLaunchAsync(
            restaurantId: restaurantId,
            ct: ct
        );
        return result.DeviceToken;
    }

    public async Task<WindowsSyncSummary> ExecuteTwoWaySyncAsync(long restaurantId, CancellationToken ct = default)
    {
        var secrets = _vault.LoadSecrets();
        var deviceToken = await EnsureDeviceRegisteredAsync(restaurantId, ct);

        var pending = _store.GetPendingMutations(restaurantId);
        int pushedCount = 0;
        int conflictCount = 0;

        if (pending.Count > 0)
        {
            var mutationsPayload = pending.Select(item => new
            {
                idempotencyKey = item.IdempotencyKey,
                entityType = item.EntityType,
                entityId = item.EntityId,
                operation = item.Operation,
                baseVersion = item.BaseVersion,
                clientUpdatedAt = item.CreatedAt,
                payload = JsonSerializer.Deserialize<JsonElement>(item.JsonPayload)
            }).ToList();

            var pushBody = JsonSerializer.Serialize(new
            {
                deviceId = secrets.DeviceId,
                deviceToken,
                platform = "windows",
                mutations = mutationsPayload
            });

            using var pushReq = new HttpRequestMessage(HttpMethod.Post, $"api/v1/restaurants/{restaurantId}/sync/push")
            {
                Content = new StringContent(pushBody, Encoding.UTF8, "application/json")
            };
            pushReq.Headers.Add("X-Device-Id", secrets.DeviceId);
            pushReq.Headers.Add("X-Device-Token", deviceToken);

            using var pushRes = await _http.SendAsync(pushReq, ct);
            pushRes.EnsureSuccessStatusCode();

            using var pushDoc = await JsonDocument.ParseAsync(await pushRes.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            if (pushDoc.RootElement.TryGetProperty("results", out var resultsArr))
            {
                foreach (var r in resultsArr.EnumerateArray())
                {
                    var key = r.GetProperty("idempotencyKey").GetString()!;
                    var status = r.GetProperty("status").GetString()!;
                    var entityType = r.GetProperty("entityType").GetString()!;
                    var entityId = r.GetProperty("entityId").GetString()!;
                    var syncVer = r.GetProperty("syncVersion").GetInt32();
                    var msg = r.GetProperty("message").GetString();

                    if (status is "APPLIED" or "FIELD_MERGED" or "IDEMPOTENT_REPLAY")
                    {
                        _store.MarkQueueItemOutcome(key, "SYNCED", null);
                        if (r.TryGetProperty("canonicalRecord", out var rec) && rec.ValueKind == JsonValueKind.Object)
                        {
                            _store.ApplyCanonicalEntityFromServer(restaurantId, entityType, entityId, syncVer, rec);
                        }
                        pushedCount++;
                    }
                    else if (status == "CONFLICT_SERVER_WON")
                    {
                        conflictCount++;
                        _store.MarkQueueItemOutcome(key, "CONFLICT_SERVER_WON", msg);
                        if (r.TryGetProperty("canonicalRecord", out var rec) && rec.ValueKind == JsonValueKind.Object)
                        {
                            _store.ApplyCanonicalEntityFromServer(restaurantId, entityType, entityId, syncVer, rec);
                        }
                    }
                    else
                    {
                        _store.MarkQueueItemOutcome(key, "FAILED", msg);
                    }
                }
            }
        }

        // 2. Pull incremental deltas since lastSyncSeq
        var sinceSeq = _store.GetLastSyncSeq(restaurantId);
        using var pullReq = new HttpRequestMessage(
            HttpMethod.Get,
            $"api/v1/restaurants/{restaurantId}/sync/pull?deviceId={Uri.EscapeDataString(secrets.DeviceId)}&sinceSeq={sinceSeq}&limit=200"
        );
        pullReq.Headers.Add("X-Device-Id", secrets.DeviceId);
        pullReq.Headers.Add("X-Device-Token", deviceToken);

        using var pullRes = await _http.SendAsync(pullReq, ct);
        pullRes.EnsureSuccessStatusCode();

        using var pullDoc = await JsonDocument.ParseAsync(await pullRes.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
        var currentSeq = pullDoc.RootElement.GetProperty("currentSeq").GetInt64();
        var pulledAt = pullDoc.RootElement.GetProperty("pulledAt").GetString() ?? DateTime.UtcNow.ToString("O");
        int pulledCount = 0;

        if (pullDoc.RootElement.TryGetProperty("changes", out var changesArr))
        {
            foreach (var delta in changesArr.EnumerateArray())
            {
                var op = delta.GetProperty("operation").GetString();
                var entityType = delta.GetProperty("entityType").GetString()!;
                var entityId = delta.GetProperty("entityId").GetString()!;
                var syncVer = delta.GetProperty("syncVersion").GetInt32();

                if (op != "DELETE" && delta.TryGetProperty("record", out var rec) && rec.ValueKind == JsonValueKind.Object)
                {
                    _store.ApplyCanonicalEntityFromServer(restaurantId, entityType, entityId, syncVer, rec);
                    pulledCount++;
                }
            }
        }

        var statusMsg = $"Synced (Pushed {pushedCount}, Pulled {pulledCount}, Conflicts {conflictCount}, Cursor seq #{currentSeq})";
        _store.UpdateSyncMetadata(restaurantId, secrets.DeviceId, currentSeq, statusMsg);
        OnSyncStatusChanged?.Invoke(statusMsg);

        return new WindowsSyncSummary(pushedCount, pulledCount, conflictCount, currentSeq, pulledAt);
    }

    public async Task<JsonDocument> GetWorkspaceSnapshotAsync(long restaurantId, CancellationToken ct = default)
    {
        using var res = await _http.GetAsync($"api/v1/restaurants/{restaurantId}/workspace", ct);
        res.EnsureSuccessStatusCode();
        var stream = await res.Content.ReadAsStreamAsync(ct);
        return await JsonDocument.ParseAsync(stream, cancellationToken: ct);
    }

    public async Task<PosProbeResult> PingReadOnlyPosAsync(long restaurantId, CancellationToken ct = default)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, $"api/v1/restaurants/{restaurantId}/pos/ping")
        {
            Content = new StringContent("{}", Encoding.UTF8, "application/json"),
        };
        using var res = await _http.SendAsync(req, ct);
        res.EnsureSuccessStatusCode();
        var json = await res.Content.ReadAsStringAsync(ct);
        return JsonSerializer.Deserialize<PosProbeResult>(
            json,
            new JsonSerializerOptions { PropertyNameCaseInsensitive = true }
        )!;
    }

    public async Task<string> AskConsultantAsync(
        long restaurantId,
        string message,
        string language = "bilingual",
        string focusArea = "Business Performance",
        CancellationToken ct = default)
    {
        var payload = JsonSerializer.Serialize(new
        {
            message,
            language,
            focusArea,
        });
        using var content = new StringContent(payload, Encoding.UTF8, "application/json");
        using var res = await _http.PostAsync($"api/v1/restaurants/{restaurantId}/consultant/chat", content, ct);
        res.EnsureSuccessStatusCode();
        return await res.Content.ReadAsStringAsync(ct);
    }

    public void Dispose()
    {
        NetworkChange.NetworkAvailabilityChanged -= OnNetworkAvailabilityChanged;
        _cts?.Cancel();
        _backgroundTimer?.Dispose();
        _http.Dispose();
    }
}
