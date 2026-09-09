package com.aegis.mobile.ai

import android.content.Context
import android.os.Build
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Log
import java.util.Locale

/**
 * Offline Android Text-to-Speech wrapper for the Guide.
 * Never sends text anywhere — on-device engine only.
 * Missing voice data degrades to text display (caller handles).
 */
class GuideTts(
    context: Context,
    private val onState: (ready: Boolean, speaking: Boolean) -> Unit = { _, _ -> }
) {
    private var tts: TextToSpeech? = null
    private var ready = false
    private var destroyed = false

    init {
        tts = TextToSpeech(context.applicationContext) { status ->
            if (destroyed) return@TextToSpeech
            ready = status == TextToSpeech.SUCCESS
            if (ready) {
                val langStatus = tts?.setLanguage(Locale.getDefault())
                    ?: TextToSpeech.LANG_MISSING_DATA
                if (langStatus == TextToSpeech.LANG_MISSING_DATA ||
                    langStatus == TextToSpeech.LANG_NOT_SUPPORTED
                ) {
                    tts?.language = Locale.ENGLISH
                }
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) = onState(true, true)
                    override fun onDone(utteranceId: String?) = onState(true, false)
                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) = onState(true, false)
                    override fun onError(utteranceId: String?, errorCode: Int) = onState(true, false)
                })
            }
            onState(ready, false)
            if (!ready) Log.w(TAG, "TTS engine unavailable")
        }
    }

    fun isReady(): Boolean = ready && tts != null

    fun speak(text: String) {
        val engine = tts ?: return
        if (!ready) return
        try {
            engine.stop()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                engine.speak(text, TextToSpeech.QUEUE_FLUSH, Bundle(), UTTERANCE_ID)
            } else {
                @Suppress("DEPRECATION")
                engine.speak(text, TextToSpeech.QUEUE_FLUSH, null)
            }
        } catch (e: Exception) {
            Log.w(TAG, "speak failed: ${e.message}")
        }
    }

    fun stop() {
        try { tts?.stop() } catch (_: Exception) {}
        onState(ready, false)
    }

    fun shutdown() {
        destroyed = true
        try { tts?.stop() } catch (_: Exception) {}
        try { tts?.shutdown() } catch (_: Exception) {}
        tts = null
    }

    companion object {
        const val TAG = "GuideTts"
        const val UTTERANCE_ID = "aegis-guide"
    }
}
