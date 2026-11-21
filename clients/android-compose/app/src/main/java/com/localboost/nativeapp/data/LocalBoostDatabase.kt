package com.localboost.nativeapp.data

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import kotlinx.coroutines.flow.Flow
import net.sqlcipher.database.SQLiteDatabase
import net.sqlcipher.database.SupportFactory

/**
 * LocalBoost Offline-First Room + SQLCipher Encrypted Database
 * Persists all 14 restaurant modules locally on the Android phone/tablet so the app
 * launches and operates offline without a browser or active internet connection.
 */

@Entity(tableName = "local_customers")
data class LocalCustomerEntity(
    @PrimaryKey val entityId: String,
    val restaurantId: Int,
    val fullName: String,
    val phone: String,
    val email: String,
    val preferredLanguage: String,
    val source: String,
    val status: String,
    val visitsCount: Int,
    val totalSpend: Double,
    val notes: String,
    val syncVersion: Int,
    val localPendingSync: Boolean,
    val updatedAt: String
)

@Entity(tableName = "local_launch_tasks")
data class LocalLaunchTaskEntity(
    @PrimaryKey val entityId: String,
    val restaurantId: Int,
    val title: String,
    val phase: String,
    val category: String,
    val priority: String,
    val status: String,
    val dueDate: String,
    val isDailyTask: Boolean,
    val notes: String,
    val syncVersion: Int,
    val localPendingSync: Boolean,
    val updatedAt: String
)

@Entity(tableName = "local_growth_goals")
data class LocalGrowthGoalEntity(
    @PrimaryKey val entityId: String,
    val restaurantId: Int,
    val metricType: String,
    val title: String,
    val horizon: String,
    val periodLabel: String,
    val baselineValue: Double,
    val targetValue: Double,
    val currentValue: Double,
    val unit: String,
    val status: String,
    val syncVersion: Int,
    val localPendingSync: Boolean,
    val updatedAt: String
)

@Entity(tableName = "cached_business_entities", primaryKeys = ["entityType", "entityId"])
data class CachedBusinessEntity(
    val entityType: String,
    val entityId: String,
    val restaurantId: Int,
    val jsonPayload: String,
    val syncVersion: Int,
    val localPendingSync: Boolean,
    val updatedAt: String
)

@Entity(tableName = "sync_queue")
data class SyncQueueEntity(
    @PrimaryKey(autoGenerate = true) val queueId: Long = 0,
    val idempotencyKey: String,
    val restaurantId: Int,
    val entityType: String,
    val entityId: String,
    val operation: String, // CREATE | UPDATE | DELETE
    val baseVersion: Int,
    val jsonPayload: String,
    val status: String, // PENDING | IN_FLIGHT | SYNCED | FAILED | CONFLICT_SERVER_WON
    val retryCount: Int,
    val lastError: String?,
    val createdAt: String,
    val syncedAt: String?
)

@Entity(tableName = "sync_metadata")
data class SyncMetadataEntity(
    @PrimaryKey val restaurantId: Int,
    val deviceId: String,
    val lastSyncSeq: Long,
    val lastSyncAt: String?,
    val lastSyncStatus: String
)

@Entity(tableName = "local_conflict_logs")
data class LocalConflictLogEntity(
    @PrimaryKey val conflictId: Long,
    val restaurantId: Int,
    val entityType: String,
    val entityId: String,
    val baseVersion: Int,
    val serverVersion: Int,
    val clientJsonPayload: String,
    val serverJsonPayload: String,
    val message: String,
    val loggedAt: String
)

@Dao
interface CustomerDao {
    @Query("SELECT * FROM local_customers WHERE restaurantId = :restaurantId ORDER BY updatedAt DESC")
    fun observeCustomers(restaurantId: Int): Flow<List<LocalCustomerEntity>>

    @Query("SELECT * FROM local_customers WHERE restaurantId = :restaurantId ORDER BY updatedAt DESC")
    suspend fun listCustomers(restaurantId: Int): List<LocalCustomerEntity>

    @Query("SELECT * FROM local_customers WHERE entityId = :entityId LIMIT 1")
    suspend fun getById(entityId: String): LocalCustomerEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(customer: LocalCustomerEntity)

    @Query("DELETE FROM local_customers WHERE entityId = :entityId")
    suspend fun deleteById(entityId: String)
}

@Dao
interface LaunchTaskDao {
    @Query("SELECT * FROM local_launch_tasks WHERE restaurantId = :restaurantId ORDER BY dueDate ASC")
    fun observeTasks(restaurantId: Int): Flow<List<LocalLaunchTaskEntity>>

    @Query("SELECT * FROM local_launch_tasks WHERE restaurantId = :restaurantId ORDER BY dueDate ASC")
    suspend fun listTasks(restaurantId: Int): List<LocalLaunchTaskEntity>

    @Query("SELECT * FROM local_launch_tasks WHERE entityId = :entityId LIMIT 1")
    suspend fun getById(entityId: String): LocalLaunchTaskEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(task: LocalLaunchTaskEntity)
}

@Dao
interface GrowthGoalDao {
    @Query("SELECT * FROM local_growth_goals WHERE restaurantId = :restaurantId ORDER BY updatedAt DESC")
    suspend fun listGoals(restaurantId: Int): List<LocalGrowthGoalEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(goal: LocalGrowthGoalEntity)
}

@Dao
interface BusinessEntityDao {
    @Query("SELECT * FROM cached_business_entities WHERE restaurantId = :restaurantId AND entityType = :entityType ORDER BY updatedAt DESC")
    suspend fun listByType(restaurantId: Int, entityType: String): List<CachedBusinessEntity>

    @Query("SELECT * FROM cached_business_entities WHERE entityType = :entityType AND entityId = :entityId LIMIT 1")
    suspend fun getEntity(entityType: String, entityId: String): CachedBusinessEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: CachedBusinessEntity)

    @Query("DELETE FROM cached_business_entities WHERE entityType = :entityType AND entityId = :entityId")
    suspend fun deleteEntity(entityType: String, entityId: String)
}

@Dao
interface SyncQueueDao {
    @Query("SELECT * FROM sync_queue WHERE restaurantId = :restaurantId AND status IN ('PENDING', 'FAILED') ORDER BY queueId ASC")
    suspend fun getPendingMutations(restaurantId: Int): List<SyncQueueEntity>

    @Query("SELECT COUNT(*) FROM sync_queue WHERE restaurantId = :restaurantId AND status IN ('PENDING', 'FAILED')")
    fun observePendingCount(restaurantId: Int): Flow<Int>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun enqueue(entry: SyncQueueEntity): Long

    @Query("UPDATE sync_queue SET status = :status, syncedAt = :syncedAt, lastError = :lastError WHERE idempotencyKey = :idempotencyKey")
    suspend fun markOutcome(idempotencyKey: String, status: String, syncedAt: String?, lastError: String?)

    @Query("UPDATE sync_queue SET status = 'FAILED', retryCount = retryCount + 1, lastError = :error WHERE idempotencyKey = :idempotencyKey")
    suspend fun recordFailure(idempotencyKey: String, error: String)
}

@Dao
interface SyncMetadataDao {
    @Query("SELECT * FROM sync_metadata WHERE restaurantId = :restaurantId LIMIT 1")
    suspend fun getMetadata(restaurantId: Int): SyncMetadataEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun saveMetadata(metadata: SyncMetadataEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun logConflict(conflict: LocalConflictLogEntity)

    @Query("SELECT * FROM local_conflict_logs WHERE restaurantId = :restaurantId ORDER BY loggedAt DESC")
    suspend fun listConflicts(restaurantId: Int): List<LocalConflictLogEntity>
}

@Database(
    entities = [
        LocalCustomerEntity::class,
        LocalLaunchTaskEntity::class,
        LocalGrowthGoalEntity::class,
        CachedBusinessEntity::class,
        SyncQueueEntity::class,
        SyncMetadataEntity::class,
        LocalConflictLogEntity::class
    ],
    version = 2,
    exportSchema = false
)
abstract class LocalBoostDatabase : RoomDatabase() {
    abstract fun customerDao(): CustomerDao
    abstract fun launchTaskDao(): LaunchTaskDao
    abstract fun growthGoalDao(): GrowthGoalDao
    abstract fun businessEntityDao(): BusinessEntityDao
    abstract fun syncQueueDao(): SyncQueueDao
    abstract fun syncMetadataDao(): SyncMetadataDao

    companion object {
        @Volatile
        private var INSTANCE: LocalBoostDatabase? = null

        fun getInstance(context: Context, sqlCipherPassphrase: ByteArray): LocalBoostDatabase {
            return INSTANCE ?: synchronized(this) {
                val supportFactory = SupportFactory(SQLiteDatabase.getBytes(String(sqlCipherPassphrase).toCharArray()))
                val instance = Room.databaseBuilder(
                    context.applicationContext,
                    LocalBoostDatabase::class.java,
                    "localboost_encrypted_v2.db"
                )
                    .openHelperFactory(supportFactory)
                    .fallbackToDestructiveMigration()
                    .build()
                INSTANCE = instance
                instance
            }
        }
    }
}
