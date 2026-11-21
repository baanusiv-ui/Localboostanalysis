package com.localboost.nativeapp.sync

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import com.localboost.nativeapp.data.CachedBusinessEntity
import com.localboost.nativeapp.data.LocalBoostDatabase
import com.localboost.nativeapp.data.LocalConflictLogEntity
import com.localboost.nativeapp.data.LocalCustomerEntity
import com.localboost.nativeapp.data.LocalGrowthGoalEntity
import com.localboost.nativeapp.data.LocalLaunchTaskEntity
import com.localboost.nativeapp.data.SyncMetadataEntity
import com.localboost.nativeapp.data.SyncQueueEntity
import java.security.SecureRandom
import java.time.Instant
import java.util.UUID
import java.util.concurrent.TimeUnit
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

import com.localboost.nativeapp.auth.DeviceRegistrationService
import com.localboost.nativeapp.auth.StandaloneDeviceAuthInterceptor
import okhttp3.OkHttpClient

/**
 * 1. Android Keystore Security Vault (EncryptedSharedPreferences)
 * Stores Firebase Bearer token, Standalone Device Token (`device_token`), Device ID, and SQLCipher 256-bit passphrase.
 */
class DeviceSecurityVault(context: Context) {
    private val masterKey = MasterKey.Builder(context)
        .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
        .build()

    private val prefs = EncryptedSharedPreferences.create(
        context,
        "localboost_device_security_vault",
        masterKey,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )

    fun getOrCreateDeviceId(): String {
        val existing = prefs.getString("device_id", null)
        if (!existing.isNullOrBlank()) return existing
        val generated = "android-${UUID.randomUUID().toString().take(8)}"
        prefs.edit().putString("device_id", generated).apply()
        return generated
    }

    fun getOrCreateSqlCipherPassphrase(): ByteArray {
        val existing = prefs.getString("sqlcipher_passphrase_hex", null)
        if (!existing.isNullOrBlank()) return existing.toByteArray(Charsets.UTF_8)
        val bytes = ByteArray(32)
        SecureRandom().nextBytes(bytes)
        val hex = bytes.joinToString("") { "%02x".format(it) }
        prefs.edit().putString("sqlcipher_passphrase_hex", hex).apply()
        return hex.toByteArray(Charsets.UTF_8)
    }

    var bearerToken: String
        get() = prefs.getString("bearer_token", "") ?: ""
        set(value) = prefs.edit().putString("bearer_token", value).apply()

    var deviceToken: String
        get() = prefs.getString("device_token", "") ?: ""
        set(value) = prefs.edit().putString("device_token", value).apply()

    var deviceRegisteredAt: String
        get() = prefs.getString("device_registered_at", "") ?: ""
        set(value) = prefs.edit().putString("device_registered_at", value).apply()

    var activeRestaurantId: Int
        get() = prefs.getInt("active_restaurant_id", 101)
        set(value) = prefs.edit().putInt("active_restaurant_id", value).apply()

    fun hasValidDeviceToken(restaurantId: Int = activeRestaurantId): Boolean {
        val token = deviceToken.trim()
        val registeredRestId = prefs.getInt("registered_restaurant_id", -1)
        return token.startsWith("lbd_android_") && registeredRestId == restaurantId
    }

    fun saveRegisteredDeviceToken(token: String, restaurantId: Int, registeredAt: String) {
        prefs.edit()
            .putString("device_token", token.trim())
            .putInt("registered_restaurant_id", restaurantId)
            .putInt("active_restaurant_id", restaurantId)
            .putString("device_registered_at", registeredAt)
            .putBoolean("first_launch_registered", true)
            .apply()
    }
}

// ============================================================================
// 2. Central Backend Sync REST API DTOs & Retrofit Interface
// ============================================================================

data class DeviceRegisterRequestDto(
    val platform: String = "android",
    val deviceId: String,
    val deviceName: String,
    val osVersion: String,
    val appVersion: String
)

data class RegisteredDeviceDto(
    val id: Long,
    val deviceId: String,
    val restaurantId: Int,
    val platform: String,
    val deviceName: String,
    val status: String,
    val lastSyncSeq: Long,
    val lastSyncAt: String?
)

data class DeviceRegisterResponseDto(
    val device: RegisteredDeviceDto,
    val deviceToken: String
)

data class SyncMutationItemDto(
    val idempotencyKey: String,
    val entityType: String,
    val entityId: String,
    val operation: String,
    val baseVersion: Int,
    val clientUpdatedAt: String,
    val payload: Map<String, Any?>
)

data class SyncPushRequestDto(
    val deviceId: String,
    val deviceToken: String,
    val platform: String = "android",
    val mutations: List<SyncMutationItemDto>
)

data class SyncPushMutationResultDto(
    val idempotencyKey: String,
    val entityType: String,
    val entityId: String,
    val operation: String,
    val status: String,
    val syncVersion: Int,
    val syncSeq: Long,
    val canonicalRecord: Map<String, Any?>?,
    val conflictId: Long?,
    val errorCode: String?,
    val message: String
)

data class SyncPushResponseDto(
    val restaurantId: Int,
    val deviceId: String,
    val currentSeq: Long,
    val processedCount: Int,
    val appliedCount: Int,
    val mergedCount: Int,
    val conflictCount: Int,
    val rejectedCount: Int,
    val idempotentReplayCount: Int,
    val results: List<SyncPushMutationResultDto>,
    val syncedAt: String
)

data class SyncChangelogEntryDto(
    val id: Long,
    val seq: Long,
    val restaurantId: Int,
    val entityType: String,
    val entityId: String,
    val operation: String,
    val syncVersion: Int,
    val sourceDeviceId: String,
    val sourcePlatform: String,
    val record: Map<String, Any?>?,
    val changedAt: String
)

data class SyncPullResponseDto(
    val restaurantId: Int,
    val deviceId: String,
    val sinceSeq: Long,
    val currentSeq: Long,
    val hasMore: Boolean,
    val changes: List<SyncChangelogEntryDto>,
    val pulledAt: String
)

interface LocalBoostSyncApi {
    @POST("/api/v1/restaurants/{restaurantId}/devices/register")
    suspend fun registerDevice(
        @Header("Authorization") bearer: String,
        @Path("restaurantId") restaurantId: Int,
        @Body body: DeviceRegisterRequestDto
    ): DeviceRegisterResponseDto

    @POST("/api/v1/restaurants/{restaurantId}/sync/push")
    suspend fun pushMutations(
        @Header("Authorization") bearer: String,
        @Header("X-Device-Id") deviceId: String,
        @Header("X-Device-Token") deviceToken: String,
        @Path("restaurantId") restaurantId: Int,
        @Body body: SyncPushRequestDto
    ): SyncPushResponseDto

    @GET("/api/v1/restaurants/{restaurantId}/sync/pull")
    suspend fun pullDeltas(
        @Header("Authorization") bearer: String,
        @Header("X-Device-Id") deviceId: String,
        @Header("X-Device-Token") deviceToken: String,
        @Path("restaurantId") restaurantId: Int,
        @Query("deviceId") queryDeviceId: String,
        @Query("sinceSeq") sinceSeq: Long,
        @Query("limit") limit: Int = 200
    ): SyncPullResponseDto
}

// ============================================================================
// 3. Two-Way Synchronisation Orchestrator (Room Outbox -> Push -> Pull -> Room)
// ============================================================================

class TwoWaySyncOrchestrator(
    private val db: LocalBoostDatabase,
    private val vault: DeviceSecurityVault,
    baseUrl: String,
    private val registrationService: DeviceRegistrationService = DeviceRegistrationService(vault, baseUrl)
) {
    private val gson = Gson()
    private val okHttpClient = OkHttpClient.Builder()
        .addInterceptor(StandaloneDeviceAuthInterceptor(vault))
        .build()
    private val api: LocalBoostSyncApi = Retrofit.Builder()
        .baseUrl(baseUrl.trimEnd('/') + "/")
        .client(okHttpClient)
        .addConverterFactory(GsonConverterFactory.create())
        .build()
        .create(LocalBoostSyncApi::class.java)

    suspend fun enqueueOfflineCustomerMutation(
        restaurantId: Int,
        entityId: String,
        fullName: String,
        phone: String,
        email: String,
        preferredLanguage: String,
        notes: String
    ): LocalCustomerEntity {
        val existing = db.customerDao().getById(entityId)
        val baseVersion = existing?.syncVersion ?: 0
        val operation = if (existing == null) "CREATE" else "UPDATE"
        val now = Instant.now().toString()

        val localEntity = LocalCustomerEntity(
            entityId = entityId,
            restaurantId = restaurantId,
            fullName = fullName,
            phone = phone,
            email = email,
            preferredLanguage = preferredLanguage,
            source = existing?.source ?: "manual",
            status = "active",
            visitsCount = existing?.visitsCount ?: 1,
            totalSpend = existing?.totalSpend ?: 0.0,
            notes = notes,
            syncVersion = baseVersion,
            localPendingSync = true,
            updatedAt = now
        )
        db.customerDao().upsert(localEntity)

        val payloadMap = mapOf(
            "fullName" to fullName,
            "phone" to phone,
            "email" to email,
            "preferredLanguage" to preferredLanguage,
            "source" to localEntity.source,
            "status" to localEntity.status,
            "notes" to notes,
            "updatedAt" to now
        )

        val idempotencyKey = "${vault.getOrCreateDeviceId()}-customers-$entityId-v$baseVersion-${System.currentTimeMillis()}"
        db.syncQueueDao().enqueue(
            SyncQueueEntity(
                idempotencyKey = idempotencyKey,
                restaurantId = restaurantId,
                entityType = "customers",
                entityId = entityId,
                operation = operation,
                baseVersion = baseVersion,
                jsonPayload = gson.toJson(payloadMap),
                status = "PENDING",
                retryCount = 0,
                lastError = null,
                createdAt = now,
                syncedAt = null
            )
        )
        return localEntity
    }

    suspend fun enqueueOfflineLaunchTaskMutation(
        restaurantId: Int,
        entityId: String,
        title: String,
        phase: String,
        priority: String,
        status: String,
        dueDate: String
    ): LocalLaunchTaskEntity {
        val existing = db.launchTaskDao().getById(entityId)
        val baseVersion = existing?.syncVersion ?: 0
        val operation = if (existing == null) "CREATE" else "UPDATE"
        val now = Instant.now().toString()

        val localTask = LocalLaunchTaskEntity(
            entityId = entityId,
            restaurantId = restaurantId,
            title = title,
            phase = phase,
            category = "Operations",
            priority = priority,
            status = status,
            dueDate = dueDate,
            isDailyTask = true,
            notes = existing?.notes ?: "",
            syncVersion = baseVersion,
            localPendingSync = true,
            updatedAt = now
        )
        db.launchTaskDao().upsert(localTask)

        val payloadMap = mapOf(
            "title" to title,
            "phase" to phase,
            "category" to "Operations",
            "priority" to priority,
            "status" to status,
            "dueDate" to dueDate,
            "isDailyTask" to true,
            "updatedAt" to now
        )
        val idempotencyKey = "${vault.getOrCreateDeviceId()}-launchTasks-$entityId-v$baseVersion-${System.currentTimeMillis()}"
        db.syncQueueDao().enqueue(
            SyncQueueEntity(
                idempotencyKey = idempotencyKey,
                restaurantId = restaurantId,
                entityType = "launchTasks",
                entityId = entityId,
                operation = operation,
                baseVersion = baseVersion,
                jsonPayload = gson.toJson(payloadMap),
                status = "PENDING",
                retryCount = 0,
                lastError = null,
                createdAt = now,
                syncedAt = null
            )
        )
        return localTask
    }

    suspend fun executeTwoWaySync(restaurantId: Int): Result<String> {
        return try {
            val deviceId = vault.getOrCreateDeviceId()
            val regResult = registrationService.ensureRegisteredOnFirstLaunch(restaurantId = restaurantId)
            if (regResult.isFailure) {
                return Result.failure(
                    regResult.exceptionOrNull()
                        ?: IllegalStateException("Standalone device registration failed.")
                )
            }
            val bearer = "Bearer ${vault.bearerToken}"

            // 1. Push pending outbox mutations
            val pendingQueue = db.syncQueueDao().getPendingMutations(restaurantId)
            var pushedCount = 0
            var conflictCount = 0
            if (pendingQueue.isNotEmpty()) {
                val mapType = object : TypeToken<Map<String, Any?>>() {}.type
                val pushReq = SyncPushRequestDto(
                    deviceId = deviceId,
                    deviceToken = vault.deviceToken,
                    mutations = pendingQueue.map { item ->
                        SyncMutationItemDto(
                            idempotencyKey = item.idempotencyKey,
                            entityType = item.entityType,
                            entityId = item.entityId,
                            operation = item.operation,
                            baseVersion = item.baseVersion,
                            clientUpdatedAt = item.createdAt,
                            payload = gson.fromJson(item.jsonPayload, mapType)
                        )
                    }
                )
                val pushRes = api.pushMutations(
                    bearer = bearer,
                    deviceId = deviceId,
                    deviceToken = vault.deviceToken,
                    restaurantId = restaurantId,
                    body = pushReq
                )

                val now = Instant.now().toString()
                for (res in pushRes.results) {
                    if (res.status == "APPLIED" || res.status == "FIELD_MERGED" || res.status == "IDEMPOTENT_REPLAY") {
                        db.syncQueueDao().markOutcome(res.idempotencyKey, "SYNCED", now, null)
                        res.canonicalRecord?.let { applyCanonicalRecordToLocalTables(restaurantId, res.entityType, res.entityId, res.syncVersion, it) }
                        pushedCount++
                    } else if (res.status == "CONFLICT_SERVER_WON") {
                        conflictCount++
                        db.syncQueueDao().markOutcome(res.idempotencyKey, "CONFLICT_SERVER_WON", now, res.message)
                        res.canonicalRecord?.let {
                            applyCanonicalRecordToLocalTables(restaurantId, res.entityType, res.entityId, res.syncVersion, it)
                            db.syncMetadataDao().logConflict(
                                LocalConflictLogEntity(
                                    conflictId = res.conflictId ?: System.currentTimeMillis(),
                                    restaurantId = restaurantId,
                                    entityType = res.entityType,
                                    entityId = res.entityId,
                                    baseVersion = 0,
                                    serverVersion = res.syncVersion,
                                    clientJsonPayload = "{}",
                                    serverJsonPayload = gson.toJson(it),
                                    message = res.message,
                                    loggedAt = now
                                )
                            )
                        }
                    } else {
                        db.syncQueueDao().recordFailure(res.idempotencyKey, res.message)
                    }
                }
            }

            // 2. Pull incremental deltas since lastSyncSeq
            val currentMeta = db.syncMetadataDao().getMetadata(restaurantId)
            val sinceSeq = currentMeta?.lastSyncSeq ?: 0L
            val pullRes = api.pullDeltas(
                bearer = bearer,
                deviceId = deviceId,
                deviceToken = vault.deviceToken,
                restaurantId = restaurantId,
                queryDeviceId = deviceId,
                sinceSeq = sinceSeq
            )

            for (delta in pullRes.changes) {
                if (delta.operation == "DELETE") {
                    if (delta.entityType == "customers") {
                        db.customerDao().deleteById(delta.entityId)
                    }
                    db.businessEntityDao().deleteEntity(delta.entityType, delta.entityId)
                } else if (delta.record != null) {
                    applyCanonicalRecordToLocalTables(
                        restaurantId = restaurantId,
                        entityType = delta.entityType,
                        entityId = delta.entityId,
                        syncVersion = delta.syncVersion,
                        record = delta.record
                    )
                }
            }

            db.syncMetadataDao().saveMetadata(
                SyncMetadataEntity(
                    restaurantId = restaurantId,
                    deviceId = deviceId,
                    lastSyncSeq = pullRes.currentSeq,
                    lastSyncAt = pullRes.pulledAt,
                    lastSyncStatus = if (conflictCount > 0) "Synced with $conflictCount conflict(s)" else "Synced (seq #${pullRes.currentSeq})"
                )
            )

            Result.success("Pushed $pushedCount, Pulled ${pullRes.changes.size}, Cursor seq #${pullRes.currentSeq}")
        } catch (ex: Exception) {
            Result.failure(ex)
        }
    }

    private suspend fun applyCanonicalRecordToLocalTables(
        restaurantId: Int,
        entityType: String,
        entityId: String,
        syncVersion: Int,
        record: Map<String, Any?>
    ) {
        val now = Instant.now().toString()
        val json = gson.toJson(record)
        db.businessEntityDao().upsert(
            CachedBusinessEntity(
                entityType = entityType,
                entityId = entityId,
                restaurantId = restaurantId,
                jsonPayload = json,
                syncVersion = syncVersion,
                localPendingSync = false,
                updatedAt = (record["updatedAt"] as? String) ?: now
            )
        )

        when (entityType) {
            "customers" -> {
                db.customerDao().upsert(
                    LocalCustomerEntity(
                        entityId = entityId,
                        restaurantId = restaurantId,
                        fullName = (record["fullName"] as? String) ?: "Guest",
                        phone = (record["phone"] as? String) ?: "",
                        email = (record["email"] as? String) ?: "",
                        preferredLanguage = (record["preferredLanguage"] as? String) ?: "bilingual",
                        source = (record["source"] as? String) ?: "manual",
                        status = (record["status"] as? String) ?: "active",
                        visitsCount = (record["visitsCount"] as? Number)?.toInt() ?: 1,
                        totalSpend = (record["totalSpend"] as? Number)?.toDouble() ?: 0.0,
                        notes = (record["notes"] as? String) ?: "",
                        syncVersion = syncVersion,
                        localPendingSync = false,
                        updatedAt = (record["updatedAt"] as? String) ?: now
                    )
                )
            }
            "launchTasks" -> {
                db.launchTaskDao().upsert(
                    LocalLaunchTaskEntity(
                        entityId = entityId,
                        restaurantId = restaurantId,
                        title = (record["title"] as? String) ?: "Task",
                        phase = (record["phase"] as? String) ?: "pre_launch",
                        category = (record["category"] as? String) ?: "Operations",
                        priority = (record["priority"] as? String) ?: "medium",
                        status = (record["status"] as? String) ?: "todo",
                        dueDate = (record["dueDate"] as? String) ?: "",
                        isDailyTask = (record["isDailyTask"] as? Boolean) ?: true,
                        notes = (record["notes"] as? String) ?: "",
                        syncVersion = syncVersion,
                        localPendingSync = false,
                        updatedAt = (record["updatedAt"] as? String) ?: now
                    )
                )
            }
            "growthGoals" -> {
                db.growthGoalDao().upsert(
                    LocalGrowthGoalEntity(
                        entityId = entityId,
                        restaurantId = restaurantId,
                        metricType = (record["metricType"] as? String) ?: "revenue_growth",
                        title = (record["title"] as? String) ?: "Goal",
                        horizon = (record["horizon"] as? String) ?: "monthly",
                        periodLabel = (record["periodLabel"] as? String) ?: "",
                        baselineValue = (record["baselineValue"] as? Number)?.toDouble() ?: 0.0,
                        targetValue = (record["targetValue"] as? Number)?.toDouble() ?: 0.0,
                        currentValue = (record["currentValue"] as? Number)?.toDouble() ?: 0.0,
                        unit = (record["unit"] as? String) ?: "INR",
                        status = (record["status"] as? String) ?: "on_track",
                        syncVersion = syncVersion,
                        localPendingSync = false,
                        updatedAt = (record["updatedAt"] as? String) ?: now
                    )
                )
            }
        }
    }
}

// ============================================================================
// 4. Android WorkManager Background Worker & Network Connectivity Auto-Trigger
// ============================================================================

class LocalBoostSyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val vault = DeviceSecurityVault(applicationContext)
        val db = LocalBoostDatabase.getInstance(
            applicationContext,
            vault.getOrCreateSqlCipherPassphrase()
        )
        val orchestrator = TwoWaySyncOrchestrator(
            db = db,
            vault = vault,
            baseUrl = "https://ais-dev-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app"
        )
        val outcome = orchestrator.executeTwoWaySync(vault.activeRestaurantId)
        return if (outcome.isSuccess) Result.success() else Result.retry()
    }

    companion object {
        private const val PERIODIC_WORK_NAME = "localboost_periodic_two_way_sync"
        private const val IMMEDIATE_WORK_NAME = "localboost_immediate_reconnect_sync"

        fun schedulePeriodicAndReconnectSync(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val periodicRequest = PeriodicWorkRequestBuilder<LocalBoostSyncWorker>(
                15, TimeUnit.MINUTES
            )
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()

            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                PERIODIC_WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                periodicRequest
            )
        }

        fun triggerImmediateSyncNow(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val oneTime = OneTimeWorkRequestBuilder<LocalBoostSyncWorker>()
                .setConstraints(constraints)
                .build()

            WorkManager.getInstance(context).enqueueUniqueWork(
                IMMEDIATE_WORK_NAME,
                ExistingWorkPolicy.REPLACE,
                oneTime
            )
        }

        fun registerConnectivityAutoSync(context: Context) {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
            val request = NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build()
            cm.registerNetworkCallback(request, object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    super.onAvailable(network)
                    triggerImmediateSyncNow(context)
                }
            })
        }
    }
}
