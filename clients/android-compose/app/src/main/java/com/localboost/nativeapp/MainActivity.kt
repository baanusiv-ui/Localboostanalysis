package com.localboost.nativeapp

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.localboost.nativeapp.auth.DeviceRegistrationService
import com.localboost.nativeapp.data.LocalBoostDatabase
import com.localboost.nativeapp.data.LocalConflictLogEntity
import com.localboost.nativeapp.data.LocalCustomerEntity
import com.localboost.nativeapp.data.LocalLaunchTaskEntity
import com.localboost.nativeapp.sync.DeviceSecurityVault
import com.localboost.nativeapp.sync.LocalBoostSyncWorker
import com.localboost.nativeapp.sync.TwoWaySyncOrchestrator
import kotlinx.coroutines.launch

/**
 * LocalBoost Standalone Android Application (Jetpack Compose + Room/SQLCipher + WorkManager)
 * Operates 100% independently without a web browser, persists data locally in an AES-256
 * SQLCipher Room database, registers the device ID with the Firebase Auth token on first launch,
 * stores `device_token` in EncryptedSharedPreferences, and performs automatic two-way sync.
 */

enum class StandaloneModuleTab(val title: String, val badge: String) {
    DASHBOARD("1. Dashboard", "KPIs"),
    LAUNCH_PLANNER("2. Launch Planner", "Offline CRUD"),
    GROWTH_GOALS("3. Growth Goals", "Targets"),
    GROWTH_INTELLIGENCE("4. Growth Intelligence", "10-Agent"),
    GROWTH_CONSULTANT("5. Growth Consultant", "EN/TA AI"),
    REVIEWS("6. Reviews Intelligence", "Approval Gate"),
    CRM("7. CRM & Loyalty", "Offline CRUD"),
    POS("8. Paanagam POS", "Read-Only"),
    FINANCIAL("9. Financial & FIFO", "Ledger"),
    CAMPAIGNS("10. Campaign Planning", "Calendar"),
    CONTENT_STUDIO("11. Content Studio", "12-Stage AI"),
    ANALYTICS("12. Analytics & Reports", "30d Trend"),
    NOTIFICATIONS("13. Notifications", "Alerts"),
    DEVICE_SYNC("14. Settings & Sync", "Room + SQLCipher")
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val baseUrl = "https://ais-dev-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app"
        val vault = DeviceSecurityVault(applicationContext)
        val registrationService = DeviceRegistrationService(vault, baseUrl)
        val db = LocalBoostDatabase.getInstance(
            applicationContext,
            vault.getOrCreateSqlCipherPassphrase()
        )
        val syncOrchestrator = TwoWaySyncOrchestrator(
            db = db,
            vault = vault,
            baseUrl = baseUrl,
            registrationService = registrationService
        )

        LocalBoostSyncWorker.schedulePeriodicAndReconnectSync(applicationContext)
        LocalBoostSyncWorker.registerConnectivityAutoSync(applicationContext)

        setContent {
            MaterialTheme {
                LocalBoostStandaloneAndroidApp(
                    db = db,
                    vault = vault,
                    registrationService = registrationService,
                    syncOrchestrator = syncOrchestrator,
                    onTriggerBackgroundWorker = {
                        LocalBoostSyncWorker.triggerImmediateSyncNow(applicationContext)
                    }
                )
            }
        }
    }
}

@Composable
fun LocalBoostStandaloneAndroidApp(
    db: LocalBoostDatabase,
    vault: DeviceSecurityVault,
    registrationService: DeviceRegistrationService,
    syncOrchestrator: TwoWaySyncOrchestrator,
    onTriggerBackgroundWorker: () -> Unit
) {
    val scope = rememberCoroutineScope()
    val restaurantId = vault.activeRestaurantId

    var activeTab by remember { mutableStateOf(StandaloneModuleTab.CRM) }
    var syncStatusText by remember { mutableStateOf("Offline-First Ready (Room + SQLCipher AES-256)") }
    var isSyncing by remember { mutableStateOf(false) }

    val customers by db.customerDao().observeCustomers(restaurantId).collectAsState(initial = emptyList())
    val launchTasks by db.launchTaskDao().observeTasks(restaurantId).collectAsState(initial = emptyList())
    val pendingQueueCount by db.syncQueueDao().observePendingCount(restaurantId).collectAsState(initial = 0)
    var conflicts by remember { mutableStateOf<List<LocalConflictLogEntity>>(emptyList()) }

    // Offline Customer Creation Form State
    var custName by remember { mutableStateOf("") }
    var custPhone by remember { mutableStateOf("") }
    var custEmail by remember { mutableStateOf("") }
    var custNotes by remember { mutableStateOf("") }

    // Offline Launch Task Creation Form State
    var taskTitle by remember { mutableStateOf("") }
    var taskPhase by remember { mutableStateOf("pre_launch") }
    var taskDue by remember { mutableStateOf("2026-06-01") }

    // First-Launch Device Registration with Firebase Auth Token -> EncryptedSharedPreferences (`device_token`)
    LaunchedEffect(restaurantId) {
        val regOutcome = registrationService.ensureRegisteredOnFirstLaunch(restaurantId = restaurantId)
        syncStatusText = regOutcome.fold(
            onSuccess = { reg ->
                val badge = if (reg.newlyRegisteredOnLaunch) "Registered on First Launch" else "Vaulted device_token Verified"
                "$badge (${reg.deviceToken.take(14)}...)"
            },
            onFailure = {
                "Offline-First Ready · Device registration queued until Firebase Auth session is online"
            }
        )
        conflicts = db.syncMetadataDao().listConflicts(restaurantId)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFFF8FAFC))
    ) {
        // Top Standalone Native Status Bar
        Surface(
            color = Color(0xFF0F172A),
            contentColor = Color.White,
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text(
                            text = "LocalBoost Android Standalone",
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color.White
                        )
                        Text(
                            text = "Device: ${vault.getOrCreateDeviceId()} · DB: SQLCipher AES-256 · Outbox: $pendingQueueCount pending",
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace,
                            color = Color(0xFF94A3B8)
                        )
                    }

                    Button(
                        onClick = {
                            isSyncing = true
                            scope.launch {
                                val res = syncOrchestrator.executeTwoWaySync(restaurantId)
                                syncStatusText = res.fold(
                                    onSuccess = { msg -> "Sync OK: $msg" },
                                    onFailure = { err -> "Offline Queued (${err.message ?: "Saved locally"})" }
                                )
                                conflicts = db.syncMetadataDao().listConflicts(restaurantId)
                                isSyncing = false
                            }
                            onTriggerBackgroundWorker()
                        },
                        enabled = !isSyncing,
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1D4ED8))
                    ) {
                        Text(if (isSyncing) "Syncing..." else "Sync Now ($pendingQueueCount)")
                    }
                }

                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = syncStatusText,
                    fontSize = 11.sp,
                    color = Color(0xFF38BDF8),
                    fontFamily = FontFamily.Monospace
                )
            }
        }

        // 14-Module Horizontal Navigation Bar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color.White)
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 12.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            StandaloneModuleTab.entries.forEach { tab ->
                val selected = activeTab == tab
                Surface(
                    shape = RoundedCornerShape(6.dp),
                    color = if (selected) Color(0xFF0F172A) else Color(0xFFF1F5F9),
                    modifier = Modifier.clickable { activeTab = tab }
                ) {
                    Text(
                        text = tab.title,
                        fontSize = 12.sp,
                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                        color = if (selected) Color.White else Color(0xFF334155),
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                    )
                }
            }
        }

        HorizontalDivider(color = Color(0xFFE2E8F0))

        // Main Module Body
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            when (activeTab) {
                StandaloneModuleTab.CRM -> {
                    item {
                        Card(
                            colors = CardDefaults.cardColors(containerColor = Color.White),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(16.dp)) {
                                Text(
                                    "Offline-First CRM & Customer Registration (Room + Outbox Queue)",
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 15.sp
                                )
                                Text(
                                    "Create or edit customer profiles offline. Records persist immediately in SQLCipher and synchronise to Windows PC & Central Backend on reconnect.",
                                    fontSize = 12.sp,
                                    color = Color(0xFF64748B)
                                )
                                Spacer(modifier = Modifier.height(10.dp))
                                OutlinedTextField(
                                    value = custName,
                                    onValueChange = { custName = it },
                                    label = { Text("Customer Full Name") },
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                OutlinedTextField(
                                    value = custPhone,
                                    onValueChange = { custPhone = it },
                                    label = { Text("Phone (+91)") },
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                OutlinedTextField(
                                    value = custEmail,
                                    onValueChange = { custEmail = it },
                                    label = { Text("Email Address") },
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                OutlinedTextField(
                                    value = custNotes,
                                    onValueChange = { custNotes = it },
                                    label = { Text("Dietary / Loyalty Notes") },
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Spacer(modifier = Modifier.height(10.dp))
                                Button(
                                    onClick = {
                                        if (custName.isNotBlank()) {
                                            scope.launch {
                                                val entityId = (System.currentTimeMillis() % 1000000).toString()
                                                syncOrchestrator.enqueueOfflineCustomerMutation(
                                                    restaurantId = restaurantId,
                                                    entityId = entityId,
                                                    fullName = custName.trim(),
                                                    phone = custPhone.trim(),
                                                    email = custEmail.trim(),
                                                    preferredLanguage = "bilingual",
                                                    notes = custNotes.trim()
                                                )
                                                custName = ""
                                                custPhone = ""
                                                custEmail = ""
                                                custNotes = ""
                                                syncStatusText = "Saved customer #$entityId to local Room DB & SyncQueue"
                                            }
                                        }
                                    }
                                ) {
                                    Text("Save Customer Locally & Queue Sync")
                                }
                            }
                        }
                    }

                    items(customers) { cust ->
                        Card(
                            colors = CardDefaults.cardColors(containerColor = Color.White),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(14.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column {
                                    Text(cust.fullName, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                                    Text(
                                        "${cust.phone} · ${cust.email} · v${cust.syncVersion}",
                                        fontSize = 11.sp,
                                        fontFamily = FontFamily.Monospace,
                                        color = Color(0xFF64748B)
                                    )
                                    if (cust.notes.isNotBlank()) {
                                        Text(cust.notes, fontSize = 12.sp, color = Color(0xFF334155))
                                    }
                                }
                                Text(
                                    text = if (cust.localPendingSync) "QUEUED OFFLINE" else "SYNCED v${cust.syncVersion}",
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace,
                                    color = if (cust.localPendingSync) Color(0xFFD97706) else Color(0xFF059669)
                                )
                            }
                        }
                    }
                }

                StandaloneModuleTab.LAUNCH_PLANNER -> {
                    item {
                        Card(
                            colors = CardDefaults.cardColors(containerColor = Color.White),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(16.dp)) {
                                Text("Offline Launch Planner Checklist", fontWeight = FontWeight.Bold, fontSize = 15.sp)
                                Spacer(modifier = Modifier.height(8.dp))
                                OutlinedTextField(
                                    value = taskTitle,
                                    onValueChange = { taskTitle = it },
                                    label = { Text("Launch Task Title") },
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedTextField(
                                        value = taskPhase,
                                        onValueChange = { taskPhase = it },
                                        label = { Text("Phase") },
                                        modifier = Modifier.weight(1f)
                                    )
                                    OutlinedTextField(
                                        value = taskDue,
                                        onValueChange = { taskDue = it },
                                        label = { Text("Due Date") },
                                        modifier = Modifier.weight(1f)
                                    )
                                }
                                Spacer(modifier = Modifier.height(8.dp))
                                Button(
                                    onClick = {
                                        if (taskTitle.isNotBlank()) {
                                            scope.launch {
                                                val entityId = (System.currentTimeMillis() % 1000000).toString()
                                                syncOrchestrator.enqueueOfflineLaunchTaskMutation(
                                                    restaurantId = restaurantId,
                                                    entityId = entityId,
                                                    title = taskTitle.trim(),
                                                    phase = taskPhase.trim(),
                                                    priority = "high",
                                                    status = "todo",
                                                    dueDate = taskDue.trim()
                                                )
                                                taskTitle = ""
                                            }
                                        }
                                    }
                                ) {
                                    Text("Add Launch Task Offline")
                                }
                            }
                        }
                    }

                    items(launchTasks) { task ->
                        Card(
                            colors = CardDefaults.cardColors(containerColor = Color.White),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(14.dp),
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Column {
                                    Text(task.title, fontWeight = FontWeight.SemiBold)
                                    Text(
                                        "${task.phase} · Due ${task.dueDate} · ${task.status}",
                                        fontSize = 11.sp,
                                        fontFamily = FontFamily.Monospace,
                                        color = Color(0xFF64748B)
                                    )
                                }
                                Text(
                                    if (task.localPendingSync) "PENDING SYNC" else "SYNCED v${task.syncVersion}",
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace
                                )
                            }
                        }
                    }
                }

                StandaloneModuleTab.DEVICE_SYNC -> {
                    item {
                        Card(
                            colors = CardDefaults.cardColors(containerColor = Color.White),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("Standalone Android Device & Security Diagnostics", fontWeight = FontWeight.Bold, fontSize = 15.sp)
                                Text("Device ID: ${vault.getOrCreateDeviceId()}", fontFamily = FontFamily.Monospace, fontSize = 12.sp)
                                Text("Local DB Engine: Room 2.6.1 + SQLCipher 4.5.4 (AES-256)", fontFamily = FontFamily.Monospace, fontSize = 12.sp)
                                Text("Credential Vault: Android Keystore EncryptedSharedPreferences", fontFamily = FontFamily.Monospace, fontSize = 12.sp)
                                Text("Background Scheduler: WorkManager Periodic (15m) + NetworkCallback", fontFamily = FontFamily.Monospace, fontSize = 12.sp)
                                Text("Pending Outbox Items: $pendingQueueCount", fontFamily = FontFamily.Monospace, fontSize = 12.sp)
                                Text("Logged Conflicts: ${conflicts.size}", fontFamily = FontFamily.Monospace, fontSize = 12.sp)
                            }
                        }
                    }
                }

                else -> {
                    item {
                        Card(
                            colors = CardDefaults.cardColors(containerColor = Color.White),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    text = "${activeTab.title} — Offline-First Native View",
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 16.sp
                                )
                                Text(
                                    text = "Connected to local Room + SQLCipher cache (`cached_business_entities`) and central REST API (`/api/v1/restaurants/$restaurantId/*`). All AI generation, POS read-only guards, and owner approval gates are enforced by the central backend.",
                                    fontSize = 13.sp,
                                    color = Color(0xFF475569)
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
