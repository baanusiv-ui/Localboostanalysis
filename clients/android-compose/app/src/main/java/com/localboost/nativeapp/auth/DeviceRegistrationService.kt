package com.localboost.nativeapp.auth

import android.os.Build
import com.google.firebase.auth.FirebaseAuth
import com.localboost.nativeapp.sync.DeviceRegisterRequestDto
import com.localboost.nativeapp.sync.DeviceSecurityVault
import com.localboost.nativeapp.sync.LocalBoostSyncApi
import java.time.Instant
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory

/**
 * Result of first-launch standalone Android device registration.
 */
data class AndroidDeviceRegistrationResult(
    val deviceId: String,
    val deviceToken: String,
    val restaurantId: Int,
    val newlyRegisteredOnLaunch: Boolean,
    val registeredAt: String
)

/**
 * OkHttp Interceptor that authorizes every Central Backend API call using:
 *  - `Authorization: Bearer <firebase_id_token>`
 *  - `X-Device-Id: <device_id>`
 *  - `X-Device-Token: <device_token>` (retrieved from Android Keystore EncryptedSharedPreferences)
 */
class StandaloneDeviceAuthInterceptor(
    private val vault: DeviceSecurityVault
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val original = chain.request()
        val builder = original.newBuilder()

        val bearer = vault.bearerToken.trim()
        if (bearer.isNotEmpty() && original.header("Authorization") == null) {
            val formatted = if (bearer.startsWith("Bearer ")) bearer else "Bearer $bearer"
            builder.header("Authorization", formatted)
        }

        val deviceId = vault.getOrCreateDeviceId()
        if (original.header("X-Device-Id") == null) {
            builder.header("X-Device-Id", deviceId)
        }

        val storedDeviceToken = vault.deviceToken.trim()
        if (storedDeviceToken.isNotEmpty() && original.header("X-Device-Token") == null) {
            builder.header("X-Device-Token", storedDeviceToken)
        }

        return chain.proceed(builder.build())
    }
}

/**
 * First-Launch Standalone Android Device Registration Service.
 *
 * Responsibilities:
 *  1. Obtains the active user's Firebase Auth ID token (`FirebaseAuth.getInstance().currentUser.getIdToken`)
 *     upon first app launch and caches it in `EncryptedSharedPreferences`.
 *  2. Registers the persistent hardware-scoped `device_id` against
 *     `POST /api/v1/restaurants/{restaurantId}/devices/register`.
 *  3. Persists the issued `device_token` in Android Keystore `EncryptedSharedPreferences`
 *     (`key = "device_token"`) to authorize all subsequent backend API and two-way sync calls.
 */
class DeviceRegistrationService(
    private val vault: DeviceSecurityVault,
    baseUrl: String
) {
    private val registrationMutex = Mutex()

    private val registrationApi: LocalBoostSyncApi = Retrofit.Builder()
        .baseUrl(baseUrl.trimEnd('/') + "/")
        .client(
            OkHttpClient.Builder()
                .addInterceptor(StandaloneDeviceAuthInterceptor(vault))
                .build()
        )
        .addConverterFactory(GsonConverterFactory.create())
        .build()
        .create(LocalBoostSyncApi::class.java)

    /**
     * Resolves a fresh Firebase Auth ID token from `FirebaseAuth.getInstance().currentUser`,
     * falling back to the vaulted Bearer token if running in pre-provisioned workstation mode.
     */
    suspend fun resolveFirebaseIdToken(forceRefresh: Boolean = false): String = withContext(Dispatchers.IO) {
        try {
            val currentUser = FirebaseAuth.getInstance().currentUser
            if (currentUser != null) {
                val tokenResult = currentUser.getIdToken(forceRefresh).await()
                val firebaseToken = tokenResult?.token?.trim().orEmpty()
                if (firebaseToken.isNotEmpty()) {
                    vault.bearerToken = firebaseToken
                    return@withContext firebaseToken
                }
            }
        } catch (_: Exception) {
            // Fallback to vaulted bearer token if Firebase SDK is offline or not yet initialized
        }
        return@withContext vault.bearerToken.trim()
    }

    /**
     * Called upon first app launch in `MainActivity.onCreate()`.
     * If `device_token` is not yet stored in `EncryptedSharedPreferences` for `restaurantId`
     * (or if `forceReRegister` is requested), registers the device ID with the Firebase Auth token
     * and stores the resulting `device_token` in `EncryptedSharedPreferences`.
     */
    suspend fun ensureRegisteredOnFirstLaunch(
        restaurantId: Int = vault.activeRestaurantId,
        explicitFirebaseIdToken: String? = null,
        forceReRegister: Boolean = false
    ): Result<AndroidDeviceRegistrationResult> = withContext(Dispatchers.IO) {
        registrationMutex.withLock {
            try {
                val deviceId = vault.getOrCreateDeviceId()

                if (!explicitFirebaseIdToken.isNullOrBlank()) {
                    vault.bearerToken = explicitFirebaseIdToken.trim()
                }

                // Fast-path: already registered on a previous launch and `device_token` is stored in EncryptedSharedPreferences
                if (!forceReRegister && vault.hasValidDeviceToken(restaurantId)) {
                    return@withLock Result.success(
                        AndroidDeviceRegistrationResult(
                            deviceId = deviceId,
                            deviceToken = vault.deviceToken,
                            restaurantId = restaurantId,
                            newlyRegisteredOnLaunch = false,
                            registeredAt = vault.deviceRegisteredAt.ifBlank { Instant.now().toString() }
                        )
                    )
                }

                val firebaseToken = resolveFirebaseIdToken(forceRefresh = forceReRegister)
                if (firebaseToken.isBlank()) {
                    return@withLock Result.failure(
                        IllegalStateException("Firebase Auth ID token is required to register this device on first launch.")
                    )
                }

                val bearerHeader = if (firebaseToken.startsWith("Bearer ")) {
                    firebaseToken
                } else {
                    "Bearer $firebaseToken"
                }

                val response = registrationApi.registerDevice(
                    bearer = bearerHeader,
                    restaurantId = restaurantId,
                    body = DeviceRegisterRequestDto(
                        platform = "android",
                        deviceId = deviceId,
                        deviceName = "${Build.MANUFACTURER} ${Build.MODEL}".trim()
                            .ifBlank { "LocalBoost Android Standalone" },
                        osVersion = "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})",
                        appVersion = "2.4.0-standalone"
                    )
                )

                val issuedToken = response.deviceToken.trim()
                if (issuedToken.isEmpty()) {
                    return@withLock Result.failure(
                        IllegalStateException("Backend returned an empty device_token during registration.")
                    )
                }

                val registeredAt = Instant.now().toString()
                vault.saveRegisteredDeviceToken(
                    token = issuedToken,
                    restaurantId = restaurantId,
                    registeredAt = registeredAt
                )

                Result.success(
                    AndroidDeviceRegistrationResult(
                        deviceId = deviceId,
                        deviceToken = issuedToken,
                        restaurantId = restaurantId,
                        newlyRegisteredOnLaunch = true,
                        registeredAt = registeredAt
                    )
                )
            } catch (ex: Exception) {
                Result.failure(ex)
            }
        }
    }
}
