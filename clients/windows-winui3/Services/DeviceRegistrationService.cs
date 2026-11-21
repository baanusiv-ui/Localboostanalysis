using System;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using LocalBoost.WinUI.Data;

namespace LocalBoost.WinUI.Services;

public sealed record WindowsDeviceRegistrationResult(
    string DeviceId,
    string DeviceToken,
    long RestaurantId,
    bool NewlyRegisteredOnLaunch,
    string RegisteredAt
);

/// <summary>
/// DelegatingHandler that authorizes every Central Backend API call using:
/// - `Authorization: Bearer &lt;firebase_id_token&gt;`
/// - `X-Device-Id: &lt;device_id&gt;`
/// - `X-Device-Token: &lt;device_token&gt;` (decrypted from Windows DPAPI ProtectedData vault)
/// </summary>
public sealed class StandaloneDeviceAuthHandler : DelegatingHandler
{
    private readonly WindowsDpapiVault _vault;

    public StandaloneDeviceAuthHandler(WindowsDpapiVault vault, HttpMessageHandler? innerHandler = null)
        : base(innerHandler ?? new HttpClientHandler())
    {
        _vault = vault;
    }

    protected override Task<HttpResponseMessage> SendAsync(
        HttpRequestMessage request,
        CancellationToken cancellationToken)
    {
        var secrets = _vault.LoadSecrets();

        if (request.Headers.Authorization == null && !string.IsNullOrWhiteSpace(secrets.BearerToken))
        {
            var rawToken = secrets.BearerToken.Trim();
            if (rawToken.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
            {
                rawToken = rawToken["Bearer ".Length..].Trim();
            }
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", rawToken);
        }

        if (!request.Headers.Contains("X-Device-Id") && !string.IsNullOrWhiteSpace(secrets.DeviceId))
        {
            request.Headers.TryAddWithoutValidation("X-Device-Id", secrets.DeviceId);
        }

        if (!request.Headers.Contains("X-Device-Token") && !string.IsNullOrWhiteSpace(secrets.DeviceToken))
        {
            request.Headers.TryAddWithoutValidation("X-Device-Token", secrets.DeviceToken);
        }

        return base.SendAsync(request, cancellationToken);
    }
}

/// <summary>
/// First-Launch Standalone Windows PC Device Registration Service.
///
/// Responsibilities:
/// 1. Obtains the active user's Firebase Auth ID token upon first app launch and persists it in DPAPI.
/// 2. Registers the persistent Windows `device_id` against `POST /api/v1/restaurants/{restaurantId}/devices/register`.
/// 3. Stores the resulting `device_token` encrypted via Windows DPAPI (`ProtectedData.Protect` scoped to `CurrentUser`)
///    in `%LocalAppData%\LocalBoost\device_credentials.dpapi` to authorize all subsequent backend API calls.
/// </summary>
public sealed class DeviceRegistrationService
{
    private readonly WindowsDpapiVault _vault;
    private readonly string _baseUrl;
    private readonly SemaphoreSlim _registrationLock = new(1, 1);

    public DeviceRegistrationService(WindowsDpapiVault vault, string baseUrl)
    {
        _vault = vault;
        _baseUrl = baseUrl.TrimEnd('/') + "/";
    }

    /// <summary>
    /// Resolves the Firebase Auth ID token from an explicit launch argument, environment variable, or DPAPI vault.
    /// </summary>
    public string ResolveFirebaseIdToken(string? explicitFirebaseIdToken = null)
    {
        var secrets = _vault.LoadSecrets();
        var candidate = !string.IsNullOrWhiteSpace(explicitFirebaseIdToken)
            ? explicitFirebaseIdToken.Trim()
            : Environment.GetEnvironmentVariable("LOCALBOOST_OWNER_TOKEN")?.Trim()
              ?? secrets.BearerToken.Trim();

        if (candidate.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
        {
            candidate = candidate["Bearer ".Length..].Trim();
        }

        if (!string.IsNullOrWhiteSpace(candidate) && candidate != secrets.BearerToken)
        {
            secrets.BearerToken = candidate;
            _vault.SaveSecrets(secrets);
        }

        return candidate;
    }

    /// <summary>
    /// Invoked upon first app launch in `MainWindow`.
    /// Registers the Windows PC `device_id` with the Firebase Auth token if no valid `device_token`
    /// is present in the DPAPI vault for `restaurantId`, and persists the resulting `device_token` in DPAPI.
    /// </summary>
    public async Task<WindowsDeviceRegistrationResult> EnsureRegisteredOnFirstLaunchAsync(
        long restaurantId,
        string? explicitFirebaseIdToken = null,
        bool forceReRegister = false,
        CancellationToken ct = default)
    {
        await _registrationLock.WaitAsync(ct);
        try
        {
            var secrets = _vault.LoadSecrets();
            var firebaseToken = ResolveFirebaseIdToken(explicitFirebaseIdToken);

            if (!forceReRegister && _vault.HasValidDeviceToken(restaurantId))
            {
                return new WindowsDeviceRegistrationResult(
                    DeviceId: secrets.DeviceId,
                    DeviceToken: secrets.DeviceToken,
                    RestaurantId: restaurantId,
                    NewlyRegisteredOnLaunch: false,
                    RegisteredAt: string.IsNullOrWhiteSpace(secrets.DeviceRegisteredAt)
                        ? DateTime.UtcNow.ToString("O")
                        : secrets.DeviceRegisteredAt
                );
            }

            if (string.IsNullOrWhiteSpace(firebaseToken))
            {
                throw new InvalidOperationException(
                    "Firebase Auth ID token is required to register this Windows PC device on first launch."
                );
            }

            using var http = new HttpClient
            {
                BaseAddress = new Uri(_baseUrl),
                Timeout = TimeSpan.FromSeconds(15),
            };
            http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", firebaseToken);
            http.DefaultRequestHeaders.TryAddWithoutValidation("X-Device-Id", secrets.DeviceId);

            var payload = JsonSerializer.Serialize(new
            {
                platform = "windows",
                deviceId = secrets.DeviceId,
                deviceName = $"{Environment.MachineName} (Windows WinUI 3)",
                osVersion = Environment.OSVersion.VersionString,
                appVersion = "2.4.0-standalone"
            });

            using var content = new StringContent(payload, Encoding.UTF8, "application/json");
            using var res = await http.PostAsync($"api/v1/restaurants/{restaurantId}/devices/register", content, ct);
            res.EnsureSuccessStatusCode();

            using var doc = await JsonDocument.ParseAsync(await res.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            var issuedToken = doc.RootElement.GetProperty("deviceToken").GetString()?.Trim() ?? string.Empty;
            if (string.IsNullOrWhiteSpace(issuedToken))
            {
                throw new InvalidOperationException("Backend returned an empty device_token during Windows device registration.");
            }

            var registeredAt = DateTime.UtcNow.ToString("O");
            _vault.SaveRegisteredDeviceToken(issuedToken, restaurantId, registeredAt);

            return new WindowsDeviceRegistrationResult(
                DeviceId: secrets.DeviceId,
                DeviceToken: issuedToken,
                RestaurantId: restaurantId,
                NewlyRegisteredOnLaunch: true,
                RegisteredAt: registeredAt
            );
        }
        finally
        {
            _registrationLock.Release();
        }
    }
}
