using System;
using System.Text;
using LocalBoost.WinUI.Data;
using LocalBoost.WinUI.Services;
using Microsoft.UI;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;

namespace LocalBoost.WinUI;

public sealed partial class MainWindow : Window
{
    private readonly LocalBoostSqliteStore _store;
    private readonly WindowsDpapiVault _vault;
    private readonly DeviceRegistrationService _registrationService;
    private readonly LocalBoostApiClient _api;
    private readonly long _restaurantId;

    public MainWindow()
    {
        InitializeComponent();

        _store = new LocalBoostSqliteStore();
        _vault = new WindowsDpapiVault();
        var secrets = _vault.LoadSecrets();

        var apiBase = Environment.GetEnvironmentVariable("LOCALBOOST_API_URL")
            ?? "https://ais-dev-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app";
        var token = Environment.GetEnvironmentVariable("LOCALBOOST_OWNER_TOKEN") ?? secrets.BearerToken;
        _restaurantId = long.TryParse(Environment.GetEnvironmentVariable("LOCALBOOST_RESTAURANT_ID"), out var parsed)
            ? parsed
            : secrets.ActiveRestaurantId;

        _registrationService = new DeviceRegistrationService(_vault, apiBase);
        _api = new LocalBoostApiClient(apiBase, token, _store, _vault, _registrationService);
        _api.OnSyncStatusChanged += status =>
        {
            DispatcherQueue.TryEnqueue(() =>
            {
                SyncCursorDetailText.Text = status;
                RefreshLocalCustomerList();
            });
        };

        // First-launch standalone device registration with Firebase Auth token -> DPAPI (`device_token`)
        _ = RegisterDeviceOnFirstLaunchAsync(token);

        _api.StartBackgroundSyncDaemon(_restaurantId);
        RefreshLocalCustomerList();
    }

    private async System.Threading.Tasks.Task RegisterDeviceOnFirstLaunchAsync(string firebaseAuthToken)
    {
        try
        {
            var result = await _registrationService.EnsureRegisteredOnFirstLaunchAsync(
                restaurantId: _restaurantId,
                explicitFirebaseIdToken: firebaseAuthToken
            );
            DispatcherQueue.TryEnqueue(() =>
            {
                var statusLabel = result.NewlyRegisteredOnLaunch
                    ? "Registered on First Launch"
                    : "DPAPI device_token Verified";
                var preview = result.DeviceToken.Length > 14 ? result.DeviceToken[..14] + "..." : result.DeviceToken;
                OfflineSaveFeedbackText.Text = $"{statusLabel}: {result.DeviceId} ({preview})";
                RefreshLocalCustomerList();
            });
        }
        catch
        {
            // Device registration will automatically retry when Firebase Auth session and network are available
        }
    }

    private void RefreshLocalCustomerList()
    {
        var customers = _store.ListCustomers(_restaurantId);
        var pending = _store.GetPendingMutations(_restaurantId);
        var lastSeq = _store.GetLastSyncSeq(_restaurantId);

        SyncCursorDetailText.Text =
            $"Device: {_vault.LoadSecrets().DeviceId} · Outbox Queue: {pending.Count} pending · Sync Cursor: seq #{lastSeq} · DB: {_store.DatabaseFilePath}";

        var sb = new StringBuilder();
        sb.AppendLine($"Local SQLite Customers ({customers.Count} stored on disk):");
        foreach (var c in customers)
        {
            var badge = c.LocalPendingSync ? "[QUEUED OFFLINE]" : $"[SYNCED v{c.SyncVersion}]";
            sb.AppendLine($"• {c.FullName} ({c.Phone}) {badge} — {c.Notes}");
        }
        LocalCustomersListText.Text = sb.ToString();
    }

    private void SaveOfflineCustomerButton_Click(object sender, RoutedEventArgs e)
    {
        var fullName = CustomerNameInput.Text?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(fullName))
        {
            OfflineSaveFeedbackText.Text = "Customer full name is required.";
            return;
        }

        var entityId = (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() % 1000000).ToString();
        var secrets = _vault.LoadSecrets();
        var row = _store.SaveOfflineCustomerAndEnqueue(
            deviceId: secrets.DeviceId,
            restaurantId: _restaurantId,
            entityId: entityId,
            fullName: fullName,
            phone: CustomerPhoneInput.Text?.Trim() ?? string.Empty,
            email: CustomerEmailInput.Text?.Trim() ?? string.Empty,
            preferredLanguage: "bilingual",
            notes: CustomerNotesInput.Text?.Trim() ?? string.Empty
        );

        CustomerNameInput.Text = string.Empty;
        CustomerPhoneInput.Text = string.Empty;
        CustomerEmailInput.Text = string.Empty;
        CustomerNotesInput.Text = string.Empty;

        OfflineSaveFeedbackText.Text = $"Saved #{row.EntityId} to local SQLite & queued for two-way sync.";
        RefreshLocalCustomerList();
    }

    private async void SyncNowButton_Click(object sender, RoutedEventArgs e)
    {
        SyncNowButton.IsEnabled = false;
        try
        {
            var summary = await _api.ExecuteTwoWaySyncAsync(_restaurantId);
            OfflineSaveFeedbackText.Text =
                $"Two-way sync complete: Pushed {summary.PushedCount}, Pulled {summary.PulledCount}, Cursor seq #{summary.CurrentSeq}";
            RefreshLocalCustomerList();
        }
        catch (Exception ex)
        {
            OfflineSaveFeedbackText.Text = $"Offline mode active (mutations safe in SQLite queue): {ex.Message}";
            RefreshLocalCustomerList();
        }
        finally
        {
            SyncNowButton.IsEnabled = true;
        }
    }

    private void ShellNav_SelectionChanged(NavigationView sender, NavigationViewSelectionChangedEventArgs args)
    {
        if (args.SelectedItem is not NavigationViewItem item) return;
        var tag = item.Tag?.ToString() ?? "crm";
        ModuleHeaderText.Text = item.Content?.ToString() ?? "LocalBoost Windows Standalone";
        ModuleSummaryText.Text = tag switch
        {
            "dashboard" => "Unified hospitality workspace KPIs, profile completeness, branch locations, and menu catalogue cached in local SQLite.",
            "launch" => "Opening dates, soft launch & grand opening milestones, pre-launch checklist, daily tasks, marketing calendar, and readiness score.",
            "goals" => "Monthly and quarterly KPI targets across revenue, acquisition, retention, AOV, order volume, repeat diners, and review growth.",
            "intelligence" => "10-Agent deterministic & AI decision-support suite across sales, FIFO food cost, inventory wastage, and menu engineering.",
            "consultant" => "Tamil & English conversational restaurant advisor routed through Central AI Provider (Gemini Primary + OpenAI Fallback).",
            "reviews" => "Google Business & QR feedback sentiment intelligence with versioned draft replies and owner approval gates.",
            "crm" => "Offline-first customer registration, normalized identity deduplication, immutable consent ledger, and points loyalty.",
            "pos" => "Strictly READ-ONLY HTTP GET Paanagam POS connections, AES-256-GCM credentials, and SHA-256 deduplicated imports.",
            "financial" => "Immutable POS payment reconciliation, FIFO purchase lots, recipe BOM costing, and operating expense ledger.",
            "campaigns" => "Multi-channel hospitality campaign calendar and owner approval workflows.",
            "studio" => "12-stage Intelligent Content Studio converting customer reviews, pain points, and menu intelligence into daily campaigns.",
            "analytics" => "30-day revenue and customer acquisition trend lines and verified channel attribution.",
            "notifications" => "Actionable owner alerts and operational threshold notifications.",
            "sync" => "Standalone Windows PC device token management (DPAPI), SQLite WAL local database inspection, and conflict resolution.",
            _ => string.Empty,
        };
    }

    private async void PingPosButton_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            var probe = await _api.PingReadOnlyPosAsync(_restaurantId);
            if (probe.Ok)
            {
                PosStatusDot.Fill = new SolidColorBrush(ColorHelper.FromArgb(255, 22, 163, 74));
                PosStatusHeadline.Text = $"POS Connection: GREEN · Online (HTTP {probe.HttpStatus} · {probe.LatencyMs} ms · Read-Only GET)";
                PosLastTransmissionText.Text = $"Last Successful Data Transmission: {probe.CheckedAt}";
            }
            else
            {
                PosStatusDot.Fill = new SolidColorBrush(ColorHelper.FromArgb(255, 220, 38, 38));
                PosStatusHeadline.Text = $"POS Connection: RED · {probe.ErrorMessage ?? "Unreachable"}";
            }
        }
        catch (Exception ex)
        {
            PosStatusDot.Fill = new SolidColorBrush(ColorHelper.FromArgb(255, 220, 38, 38));
            PosStatusHeadline.Text = $"POS Connection: RED · {ex.Message}";
        }
    }
}
