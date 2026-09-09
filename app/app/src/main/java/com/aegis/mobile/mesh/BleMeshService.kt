package com.aegis.mobile.mesh

import android.annotation.SuppressLint
import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Binder
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import com.aegis.mobile.AegisApplication
import com.aegis.mobile.MainActivity
import com.aegis.mobile.data.DeliveryStatus
import com.aegis.mobile.data.EncryptionSuite
import com.aegis.mobile.data.MessageType
import com.aegis.mobile.data.TacticalMessage
import java.util.UUID

class BleMeshService : Service() {

    private val binder = LocalBinder()
    private val gcsFilter = GcsFilter()
    private val processedIds = mutableSetOf<String>()

    inner class LocalBinder : Binder() {
        fun getService(): BleMeshService = this@BleMeshService
    }

    override fun onCreate() {
        super.onCreate()
        startForegroundSafely()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // startForegroundService callers (and direct startService on
        // older releases) must transition to startForeground within
        // 5 seconds or be killed. Re-arm here in case the service is
        // restarted by the system.
        startForegroundSafely()
        return START_STICKY
    }

    private fun startForegroundSafely() {
        try {
            startForeground(NOTIFICATION_ID, createServiceNotification())
        } catch (e: Exception) {
            // If we cannot acquire a foreground slot (e.g. the system
            // denied FOREGROUND_SERVICE_CONNECTED_DEVICE because the
            // app is no longer in the foreground), stop ourselves so we
            // do not leak a bound service in a half-state.
            Log.w(TAG, "startForeground denied; stopping service: ${e.message}")
            stopSelf()
        }
    }

    override fun onBind(intent: Intent?): IBinder = binder

    @SuppressLint("MissingPermission")
    fun sendSos(text: String, lat: Double?, lng: Double?): TacticalMessage {
        val now = System.currentTimeMillis()
        val id = "sos-$now-${UUID.randomUUID().toString().take(6)}"

        val locString = if (lat != null && lng != null) " LOC: $lat, $lng" else ""
        val fullText = "⚠️ [SOS DISTRESS] $text$locString"

        val msg = TacticalMessage(
            id = id,
            type = MessageType.ALERT_CRITICAL,
            channel = "#emergency",
            senderHandle = "@operator",
            senderId = "NODE-LOCAL",
            text = fullText,
            rawCiphertext = TacticalCrypto.encryptChannelMessage("#emergency", fullText),
            timestamp = now,
            encryption = EncryptionSuite.AES_GCM_256,
            isOutgoing = true,
            status = DeliveryStatus.SENT,
            ttl = 10
        )

        processedIds.add(id)
        gcsFilter.add(id)

        return msg
    }

    private fun createServiceNotification(): Notification {
        val intent = Intent(this, MainActivity::class.java)
        val pendingIntent = PendingIntent.getActivity(
            this, 0, intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        return NotificationCompat.Builder(this, AegisApplication.CHANNEL_MESH_SERVICE)
            .setContentTitle("Crisis Net Offline Mesh Active")
            .setContentText("Listening and relaying emergency gossip packets over Bluetooth & Wi-Fi Direct.")
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .build()
    }

    companion object {
        private const val TAG = "BleMeshService"
        private const val NOTIFICATION_ID = 1001

        /**
         * Bring the foreground mesh relay up safely. On API 26+ the
         * service must be started with [Context.startForegroundService]
         * and transition to [Service.startForeground] within five
         * seconds or be killed by the system. Direct callers of
         * [Context.startService] no longer satisfy this requirement.
         */
        fun start(context: Context) {
            val intent = Intent(context, BleMeshService::class.java)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            } catch (e: Exception) {
                Log.w(TAG, "Failed to start mesh service: ${e.message}")
            }
        }

        fun stop(context: Context) {
            try {
                context.stopService(Intent(context, BleMeshService::class.java))
            } catch (_: Exception) {
                // best-effort
            }
        }
    }
}
