package com.aegis.mobile.data

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Log
import java.util.Locale

/**
 * Native offline-first voice helper for SOS hold-to-talk (max 5s).
 *
 * Uses framework SpeechRecognizer with EXTRA_PREFER_OFFLINE so recognition
 * prefers the on-device engine. Best-effort offline: still requires the
 * Google recognition service + a pre-downloaded offline language pack
 * (Settings -> System -> Languages -> Offline speech). See SosScreen for UX.
 *
 * All methods must be called on the main thread.
 */
class VoiceRecognizer(
    private val context: Context,
    private val onFinalTranscript: (String) -> Unit,
    private val onPartialTranscript: (String) -> Unit = {},
    private val onErrorMessage: (code: Int, message: String) -> Unit = { _, _ -> }
) {
    private var recognizer: SpeechRecognizer? = null
    private var destroyed = false

    fun start(): Boolean {
        if (destroyed) return false
        if (!isRecognitionAvailable(context)) {
            onErrorMessage(-1, "Voice recognition not available on this device.")
            return false
        }
        try {
            destroyLocked()
            recognizer = createRecognizer(context, listener)
            recognizer?.startListening(buildOfflineIntent(context))
            return true
        } catch (e: Exception) {
            Log.w("VoiceRecognizer", "startListening failed: ${e.message}")
            onErrorMessage(-1, "Could not start microphone: ${e.message}")
            return false
        }
    }

    fun stop() {
        try {
            recognizer?.stopListening()
        } catch (e: Exception) {
            Log.w("VoiceRecognizer", "stopListening note: ${e.message}")
        }
    }

    fun cancel() {
        try {
            recognizer?.cancel()
        } catch (e: Exception) {
            Log.w("VoiceRecognizer", "cancel note: ${e.message}")
        }
    }

    fun destroy() {
        destroyed = true
        destroyLocked()
    }

    private fun destroyLocked() {
        try {
            recognizer?.destroy()
        } catch (e: Exception) {
            Log.w("VoiceRecognizer", "destroy note: ${e.message}")
        } finally {
            recognizer = null
        }
    }

    private val listener = object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) {}
        override fun onBeginningOfSpeech() {}
        override fun onRmsChanged(rmsdB: Float) {}
        override fun onBufferReceived(buffer: ByteArray?) {}
        override fun onEndOfSpeech() {}
        override fun onEvent(eventType: Int, params: Bundle?) {}

        override fun onPartialResults(partialResults: Bundle?) {
            val text = partialResults
                ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                ?.firstOrNull()?.trim().orEmpty()
            if (text.isNotEmpty()) onPartialTranscript(text)
        }

        override fun onResults(results: Bundle?) {
            val text = results
                ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                ?.firstOrNull()?.trim().orEmpty()
            if (text.isNotEmpty()) {
                onFinalTranscript(text)
            } else {
                onErrorMessage(
                    SpeechRecognizer.ERROR_NO_MATCH,
                    "No speech heard — try again, hold up to 5s."
                )
            }
        }

        override fun onError(error: Int) {
            onErrorMessage(error, errorToMessage(error))
        }
    }

    companion object {
        const val TAG = "VoiceRecognizer"
        const val MAX_LISTEN_SECS = 5

        fun isRecognitionAvailable(context: Context): Boolean =
            SpeechRecognizer.isRecognitionAvailable(context)

        fun isOnDeviceAvailable(context: Context): Boolean =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                SpeechRecognizer.isOnDeviceRecognitionAvailable(context)

        fun buildOfflineIntent(context: Context): Intent =
            Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(
                    RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                    RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                )
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault())
                putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
            }

        fun createRecognizer(
            context: Context,
            listener: RecognitionListener
        ): SpeechRecognizer {
            val r = if (isOnDeviceAvailable(context)) {
                try {
                    SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
                } catch (e: Exception) {
                    Log.w(TAG, "on-device create failed, fallback: ${e.message}")
                    SpeechRecognizer.createSpeechRecognizer(context)
                }
            } else {
                SpeechRecognizer.createSpeechRecognizer(context)
            }
            r.setRecognitionListener(listener)
            return r
        }

        fun errorToMessage(error: Int): String = when (error) {
            SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ->
                "Microphone blocked — allow Audio permission, then hold again."
            SpeechRecognizer.ERROR_NO_MATCH,
            SpeechRecognizer.ERROR_SPEECH_TIMEOUT ->
                "No speech heard — try again, hold up to 5s."
            SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED,
            SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE ->
                "Offline language missing — connect once: System → Languages → Offline speech → Download."
            SpeechRecognizer.ERROR_NETWORK,
            SpeechRecognizer.ERROR_SERVER ->
                "Offline engine unavailable — connect once to download the offline voice pack, then retry offline."
            SpeechRecognizer.ERROR_AUDIO ->
                "Microphone error — check no other app is using the mic."
            SpeechRecognizer.ERROR_CLIENT ->
                "Voice stopped — hold the SOS button and speak."
            else -> "Voice failed (code $error) — type instead or retry."
        }
    }
}
