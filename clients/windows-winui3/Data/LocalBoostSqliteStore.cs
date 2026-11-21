using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Data.Sqlite;

using System.Text.Json.Serialization;

namespace LocalBoost.WinUI.Data;

/// <summary>
/// Windows DPAPI Credential &amp; Device-Token Vault (`ProtectedData` scoped to `CurrentUser`)
/// Encrypts Firebase bearer tokens and standalone `device_token` at rest in %LocalAppData%\LocalBoost\device_credentials.dpapi.
/// </summary>
public sealed class WindowsDpapiVault
{
    private readonly string _vaultFilePath;
    private static readonly byte[] AdditionalEntropy = Encoding.UTF8.GetBytes("LocalBoost-Standalone-DPAPI-v2.4");

    public sealed class VaultSecrets
    {
        [JsonPropertyName("device_id")]
        public string DeviceId { get; set; } = $"windows-{Guid.NewGuid().ToString("N")[..8]}";

        [JsonPropertyName("bearer_token")]
        public string BearerToken { get; set; } = string.Empty;

        [JsonPropertyName("device_token")]
        public string DeviceToken { get; set; } = string.Empty;

        [JsonPropertyName("active_restaurant_id")]
        public long ActiveRestaurantId { get; set; } = 101;

        [JsonPropertyName("registered_restaurant_id")]
        public long RegisteredRestaurantId { get; set; } = -1;

        [JsonPropertyName("device_registered_at")]
        public string DeviceRegisteredAt { get; set; } = string.Empty;

        [JsonPropertyName("first_launch_registered")]
        public bool FirstLaunchRegistered { get; set; }
    }

    public WindowsDpapiVault()
    {
        var appDataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "LocalBoost"
        );
        Directory.CreateDirectory(appDataDir);
        _vaultFilePath = Path.Combine(appDataDir, "device_credentials.dpapi");
    }

    public VaultSecrets LoadSecrets()
    {
        try
        {
            if (!File.Exists(_vaultFilePath))
            {
                var initial = new VaultSecrets();
                SaveSecrets(initial);
                return initial;
            }

            var encryptedBytes = File.ReadAllBytes(_vaultFilePath);
            var decryptedBytes = ProtectedData.Unprotect(
                encryptedBytes,
                AdditionalEntropy,
                DataProtectionScope.CurrentUser
            );
            var json = Encoding.UTF8.GetString(decryptedBytes);
            return JsonSerializer.Deserialize<VaultSecrets>(json) ?? new VaultSecrets();
        }
        catch
        {
            return new VaultSecrets();
        }
    }

    public void SaveSecrets(VaultSecrets secrets)
    {
        var json = JsonSerializer.Serialize(secrets);
        var plainBytes = Encoding.UTF8.GetBytes(json);
        var encryptedBytes = ProtectedData.Protect(
            plainBytes,
            AdditionalEntropy,
            DataProtectionScope.CurrentUser
        );
        File.WriteAllBytes(_vaultFilePath, encryptedBytes);
    }

    public bool HasValidDeviceToken(long restaurantId)
    {
        var secrets = LoadSecrets();
        return !string.IsNullOrWhiteSpace(secrets.DeviceToken)
            && secrets.DeviceToken.StartsWith("lbd_windows_", StringComparison.Ordinal)
            && secrets.RegisteredRestaurantId == restaurantId;
    }

    public void SaveRegisteredDeviceToken(string deviceToken, long restaurantId, string registeredAt)
    {
        var secrets = LoadSecrets();
        secrets.DeviceToken = deviceToken.Trim();
        secrets.ActiveRestaurantId = restaurantId;
        secrets.RegisteredRestaurantId = restaurantId;
        secrets.DeviceRegisteredAt = registeredAt;
        secrets.FirstLaunchRegistered = true;
        SaveSecrets(secrets);
    }
}

public sealed record LocalCustomerRow(
    string EntityId,
    long RestaurantId,
    string FullName,
    string Phone,
    string Email,
    string PreferredLanguage,
    string Notes,
    int SyncVersion,
    bool LocalPendingSync,
    string UpdatedAt
);

public sealed record LocalLaunchTaskRow(
    string EntityId,
    long RestaurantId,
    string Title,
    string Phase,
    string Priority,
    string Status,
    string DueDate,
    int SyncVersion,
    bool LocalPendingSync,
    string UpdatedAt
);

public sealed record LocalSyncQueueRow(
    long QueueId,
    string IdempotencyKey,
    long RestaurantId,
    string EntityType,
    string EntityId,
    string Operation,
    int BaseVersion,
    string JsonPayload,
    string Status,
    int RetryCount,
    string? LastError,
    string CreatedAt
);

/// <summary>
/// Offline-First Windows Local SQLite Database (`Microsoft.Data.Sqlite` in WAL mode)
/// Persists all business modules, customers, launch tasks, outbox queue, sync cursors, and conflicts on disk.
/// </summary>
public sealed class LocalBoostSqliteStore
{
    private readonly string _connectionString;
    public string DatabaseFilePath { get; }

    public LocalBoostSqliteStore(string? customDbPath = null)
    {
        var appDataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "LocalBoost"
        );
        Directory.CreateDirectory(appDataDir);
        DatabaseFilePath = customDbPath ?? Path.Combine(appDataDir, "localboost_offline_v2.db");
        _connectionString = new SqliteConnectionStringBuilder
        {
            DataSource = DatabaseFilePath,
            Mode = SqliteOpenMode.ReadWriteCreate,
            Cache = SqliteCacheMode.Shared
        }.ToString();

        InitializeSchema();
    }

    private void InitializeSchema()
    {
        using var conn = new SqliteConnection(_connectionString);
        conn.Open();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = @"
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;

            CREATE TABLE IF NOT EXISTS local_customers (
                entity_id TEXT PRIMARY KEY,
                restaurant_id INTEGER NOT NULL,
                full_name TEXT NOT NULL,
                phone TEXT NOT NULL,
                email TEXT NOT NULL,
                preferred_language TEXT NOT NULL,
                notes TEXT NOT NULL,
                sync_version INTEGER NOT NULL DEFAULT 0,
                local_pending_sync INTEGER NOT NULL DEFAULT 1,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS local_launch_tasks (
                entity_id TEXT PRIMARY KEY,
                restaurant_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                phase TEXT NOT NULL,
                priority TEXT NOT NULL,
                status TEXT NOT NULL,
                due_date TEXT NOT NULL,
                sync_version INTEGER NOT NULL DEFAULT 0,
                local_pending_sync INTEGER NOT NULL DEFAULT 1,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS cached_business_entities (
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                restaurant_id INTEGER NOT NULL,
                json_payload TEXT NOT NULL,
                sync_version INTEGER NOT NULL DEFAULT 0,
                local_pending_sync INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (entity_type, entity_id)
            );

            CREATE TABLE IF NOT EXISTS sync_queue (
                queue_id INTEGER PRIMARY KEY AUTOINCREMENT,
                idempotency_key TEXT NOT NULL UNIQUE,
                restaurant_id INTEGER NOT NULL,
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                operation TEXT NOT NULL,
                base_version INTEGER NOT NULL DEFAULT 0,
                json_payload TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'PENDING',
                retry_count INTEGER NOT NULL DEFAULT 0,
                last_error TEXT,
                created_at TEXT NOT NULL,
                synced_at TEXT
            );

            CREATE TABLE IF NOT EXISTS sync_metadata (
                restaurant_id INTEGER PRIMARY KEY,
                device_id TEXT NOT NULL,
                last_sync_seq INTEGER NOT NULL DEFAULT 0,
                last_sync_at TEXT,
                last_sync_status TEXT NOT NULL DEFAULT 'Offline-First Ready'
            );

            CREATE TABLE IF NOT EXISTS sync_conflicts (
                conflict_id INTEGER PRIMARY KEY,
                restaurant_id INTEGER NOT NULL,
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                base_version INTEGER NOT NULL,
                server_version INTEGER NOT NULL,
                client_json TEXT NOT NULL,
                server_json TEXT NOT NULL,
                message TEXT NOT NULL,
                logged_at TEXT NOT NULL
            );
        ";
        cmd.ExecuteNonQuery();
    }

    public LocalCustomerRow SaveOfflineCustomerAndEnqueue(
        string deviceId,
        long restaurantId,
        string entityId,
        string fullName,
        string phone,
        string email,
        string preferredLanguage,
        string notes)
    {
        using var conn = new SqliteConnection(_connectionString);
        conn.Open();
        using var tx = conn.BeginTransaction();

        int baseVersion = 0;
        bool exists = false;
        using (var checkCmd = conn.CreateCommand())
        {
            checkCmd.Transaction = tx;
            checkCmd.CommandText = "SELECT sync_version FROM local_customers WHERE entity_id = $id LIMIT 1;";
            checkCmd.Parameters.AddWithValue("$id", entityId);
            var existingObj = checkCmd.ExecuteScalar();
            if (existingObj != null && existingObj != DBNull.Value)
            {
                exists = true;
                baseVersion = Convert.ToInt32(existingObj);
            }
        }

        var operation = exists ? "UPDATE" : "CREATE";
        var now = DateTime.UtcNow.ToString("O");

        using (var upsertCmd = conn.CreateCommand())
        {
            upsertCmd.Transaction = tx;
            upsertCmd.CommandText = @"
                INSERT INTO local_customers (entity_id, restaurant_id, full_name, phone, email, preferred_language, notes, sync_version, local_pending_sync, updated_at)
                VALUES ($id, $restId, $name, $phone, $email, $lang, $notes, $ver, 1, $now)
                ON CONFLICT(entity_id) DO UPDATE SET
                    full_name = excluded.full_name,
                    phone = excluded.phone,
                    email = excluded.email,
                    preferred_language = excluded.preferred_language,
                    notes = excluded.notes,
                    local_pending_sync = 1,
                    updated_at = excluded.updated_at;
            ";
            upsertCmd.Parameters.AddWithValue("$id", entityId);
            upsertCmd.Parameters.AddWithValue("$restId", restaurantId);
            upsertCmd.Parameters.AddWithValue("$name", fullName);
            upsertCmd.Parameters.AddWithValue("$phone", phone);
            upsertCmd.Parameters.AddWithValue("$email", email);
            upsertCmd.Parameters.AddWithValue("$lang", preferredLanguage);
            upsertCmd.Parameters.AddWithValue("$notes", notes);
            upsertCmd.Parameters.AddWithValue("$ver", baseVersion);
            upsertCmd.Parameters.AddWithValue("$now", now);
            upsertCmd.ExecuteNonQuery();
        }

        var payloadJson = JsonSerializer.Serialize(new Dictionary<string, object?>
        {
            ["fullName"] = fullName,
            ["phone"] = phone,
            ["email"] = email,
            ["preferredLanguage"] = preferredLanguage,
            ["source"] = "manual",
            ["status"] = "active",
            ["notes"] = notes,
            ["updatedAt"] = now
        });

        var idempotencyKey = $"{deviceId}-customers-{entityId}-v{baseVersion}-{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}";

        using (var qCmd = conn.CreateCommand())
        {
            qCmd.Transaction = tx;
            qCmd.CommandText = @"
                INSERT INTO sync_queue (idempotency_key, restaurant_id, entity_type, entity_id, operation, base_version, json_payload, status, retry_count, created_at)
                VALUES ($key, $restId, 'customers', $id, $op, $baseVer, $json, 'PENDING', 0, $now);
            ";
            qCmd.Parameters.AddWithValue("$key", idempotencyKey);
            qCmd.Parameters.AddWithValue("$restId", restaurantId);
            qCmd.Parameters.AddWithValue("$id", entityId);
            qCmd.Parameters.AddWithValue("$op", operation);
            qCmd.Parameters.AddWithValue("$baseVer", baseVersion);
            qCmd.Parameters.AddWithValue("$json", payloadJson);
            qCmd.Parameters.AddWithValue("$now", now);
            qCmd.ExecuteNonQuery();
        }

        tx.Commit();
        return new LocalCustomerRow(entityId, restaurantId, fullName, phone, email, preferredLanguage, notes, baseVersion, true, now);
    }

    public List<LocalCustomerRow> ListCustomers(long restaurantId)
    {
        var list = new List<LocalCustomerRow>();
        using var conn = new SqliteConnection(_connectionString);
        conn.Open();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = @"
            SELECT entity_id, restaurant_id, full_name, phone, email, preferred_language, notes, sync_version, local_pending_sync, updated_at
            FROM local_customers
            WHERE restaurant_id = $restId
            ORDER BY updated_at DESC;
        ";
        cmd.Parameters.AddWithValue("$restId", restaurantId);
        using var reader = cmd.ExecuteReader();
        while (reader.Read())
        {
            list.Add(new LocalCustomerRow(
                reader.GetString(0),
                reader.GetInt64(1),
                reader.GetString(2),
                reader.GetString(3),
                reader.GetString(4),
                reader.GetString(5),
                reader.GetString(6),
                reader.GetInt32(7),
                reader.GetInt32(8) == 1,
                reader.GetString(9)
            ));
        }
        return list;
    }

    public List<LocalSyncQueueRow> GetPendingMutations(long restaurantId)
    {
        var rows = new List<LocalSyncQueueRow>();
        using var conn = new SqliteConnection(_connectionString);
        conn.Open();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = @"
            SELECT queue_id, idempotency_key, restaurant_id, entity_type, entity_id, operation, base_version, json_payload, status, retry_count, last_error, created_at
            FROM sync_queue
            WHERE restaurant_id = $restId AND status IN ('PENDING', 'FAILED')
            ORDER BY queue_id ASC;
        ";
        cmd.Parameters.AddWithValue("$restId", restaurantId);
        using var reader = cmd.ExecuteReader();
        while (reader.Read())
        {
            rows.Add(new LocalSyncQueueRow(
                reader.GetInt64(0),
                reader.GetString(1),
                reader.GetInt64(2),
                reader.GetString(3),
                reader.GetString(4),
                reader.GetString(5),
                reader.GetInt32(6),
                reader.GetString(7),
                reader.GetString(8),
                reader.GetInt32(9),
                reader.IsDBNull(10) ? null : reader.GetString(10),
                reader.GetString(11)
            ));
        }
        return rows;
    }

    public void MarkQueueItemOutcome(string idempotencyKey, string status, string? error)
    {
        using var conn = new SqliteConnection(_connectionString);
        conn.Open();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = @"
            UPDATE sync_queue
            SET status = $status,
                last_error = $err,
                synced_at = $now,
                retry_count = CASE WHEN $status = 'FAILED' THEN retry_count + 1 ELSE retry_count END
            WHERE idempotency_key = $key;
        ";
        cmd.Parameters.AddWithValue("$status", status);
        cmd.Parameters.AddWithValue("$err", (object?)error ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$now", DateTime.UtcNow.ToString("O"));
        cmd.Parameters.AddWithValue("$key", idempotencyKey);
        cmd.ExecuteNonQuery();
    }

    public void ApplyCanonicalEntityFromServer(
        long restaurantId,
        string entityType,
        string entityId,
        int syncVersion,
        JsonElement record)
    {
        var now = DateTime.UtcNow.ToString("O");
        var rawJson = record.GetRawText();

        using var conn = new SqliteConnection(_connectionString);
        conn.Open();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = @"
            INSERT INTO cached_business_entities (entity_type, entity_id, restaurant_id, json_payload, sync_version, local_pending_sync, updated_at)
            VALUES ($type, $id, $restId, $json, $ver, 0, $now)
            ON CONFLICT(entity_type, entity_id) DO UPDATE SET
                json_payload = excluded.json_payload,
                sync_version = excluded.sync_version,
                local_pending_sync = 0,
                updated_at = excluded.updated_at;
        ";
        cmd.Parameters.AddWithValue("$type", entityType);
        cmd.Parameters.AddWithValue("$id", entityId);
        cmd.Parameters.AddWithValue("$restId", restaurantId);
        cmd.Parameters.AddWithValue("$json", rawJson);
        cmd.Parameters.AddWithValue("$ver", syncVersion);
        cmd.Parameters.AddWithValue("$now", now);
        cmd.ExecuteNonQuery();

        if (entityType == "customers")
        {
            var fullName = record.TryGetProperty("fullName", out var fn) ? fn.GetString() ?? "Guest" : "Guest";
            var phone = record.TryGetProperty("phone", out var ph) ? ph.GetString() ?? "" : "";
            var email = record.TryGetProperty("email", out var em) ? em.GetString() ?? "" : "";
            var lang = record.TryGetProperty("preferredLanguage", out var lg) ? lg.GetString() ?? "bilingual" : "bilingual";
            var notes = record.TryGetProperty("notes", out var nt) ? nt.GetString() ?? "" : "";

            using var custCmd = conn.CreateCommand();
            custCmd.CommandText = @"
                INSERT INTO local_customers (entity_id, restaurant_id, full_name, phone, email, preferred_language, notes, sync_version, local_pending_sync, updated_at)
                VALUES ($id, $restId, $name, $phone, $email, $lang, $notes, $ver, 0, $now)
                ON CONFLICT(entity_id) DO UPDATE SET
                    full_name = excluded.full_name,
                    phone = excluded.phone,
                    email = excluded.email,
                    preferred_language = excluded.preferred_language,
                    notes = excluded.notes,
                    sync_version = excluded.sync_version,
                    local_pending_sync = 0,
                    updated_at = excluded.updated_at;
            ";
            custCmd.Parameters.AddWithValue("$id", entityId);
            custCmd.Parameters.AddWithValue("$restId", restaurantId);
            custCmd.Parameters.AddWithValue("$name", fullName);
            custCmd.Parameters.AddWithValue("$phone", phone);
            custCmd.Parameters.AddWithValue("$email", email);
            custCmd.Parameters.AddWithValue("$lang", lang);
            custCmd.Parameters.AddWithValue("$notes", notes);
            custCmd.Parameters.AddWithValue("$ver", syncVersion);
            custCmd.Parameters.AddWithValue("$now", now);
            custCmd.ExecuteNonQuery();
        }
    }

    public long GetLastSyncSeq(long restaurantId)
    {
        using var conn = new SqliteConnection(_connectionString);
        conn.Open();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = "SELECT last_sync_seq FROM sync_metadata WHERE restaurant_id = $restId LIMIT 1;";
        cmd.Parameters.AddWithValue("$restId", restaurantId);
        var val = cmd.ExecuteScalar();
        return val != null && val != DBNull.Value ? Convert.ToInt64(val) : 0L;
    }

    public void UpdateSyncMetadata(long restaurantId, string deviceId, long lastSyncSeq, string status)
    {
        using var conn = new SqliteConnection(_connectionString);
        conn.Open();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = @"
            INSERT INTO sync_metadata (restaurant_id, device_id, last_sync_seq, last_sync_at, last_sync_status)
            VALUES ($restId, $devId, $seq, $now, $status)
            ON CONFLICT(restaurant_id) DO UPDATE SET
                device_id = excluded.device_id,
                last_sync_seq = excluded.last_sync_seq,
                last_sync_at = excluded.last_sync_at,
                last_sync_status = excluded.last_sync_status;
        ";
        cmd.Parameters.AddWithValue("$restId", restaurantId);
        cmd.Parameters.AddWithValue("$devId", deviceId);
        cmd.Parameters.AddWithValue("$seq", lastSyncSeq);
        cmd.Parameters.AddWithValue("$now", DateTime.UtcNow.ToString("O"));
        cmd.Parameters.AddWithValue("$status", status);
        cmd.ExecuteNonQuery();
    }
}
