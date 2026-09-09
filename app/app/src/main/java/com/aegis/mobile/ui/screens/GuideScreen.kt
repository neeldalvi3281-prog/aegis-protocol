package com.aegis.mobile.ui.screens

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.filled.VolumeUp
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.aegis.mobile.ai.EmergencyIntent
import com.aegis.mobile.ai.GuideTts
import com.aegis.mobile.ai.IntentResult
import com.aegis.mobile.ai.KeywordIntentClassifier
import com.aegis.mobile.ai.MedicalProtocol
import com.aegis.mobile.ai.MedicalProtocolRepository
import com.aegis.mobile.ai.ProtocolBundle
import com.aegis.mobile.data.AppDatabase
import com.aegis.mobile.data.VoiceRecognizer
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Standalone Offline AI Guide — fully decoupled from the SOS screen.
 * Voice fills text (never auto-sends anywhere). Everything runs on-device.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun GuideScreen(onBack: () -> Unit, initialQuery: String = "") {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var query by remember { mutableStateOf("") }
    var isWorking by remember { mutableStateOf(false) }
    var isVoiceListening by remember { mutableStateOf(false) }
    var voiceError by remember { mutableStateOf<String?>(null) }
    var result by remember { mutableStateOf<IntentResult?>(null) }
    var protocol by remember { mutableStateOf<MedicalProtocol?>(null) }
    var showManualPicker by remember { mutableStateOf(false) }
    var ttsReady by remember { mutableStateOf(false) }
    var ttsSpeaking by remember { mutableStateOf(false) }
    var activeVoice by remember { mutableStateOf<VoiceRecognizer?>(null) }
    var voiceJob by remember { mutableStateOf<Job?>(null) }

    val db = remember(context) { AppDatabase.getDatabase(context) }
    val repo = remember(db) { MedicalProtocolRepository(db.protocolDao()) }
    val classifier = remember { KeywordIntentClassifier() }
    val tts = remember(context) {
        GuideTts(context) { ready, speaking ->
            ttsReady = ready
            ttsSpeaking = speaking
        }
    }

    val micPermLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (!granted) voiceError = "Microphone blocked — allow Audio permission, or type instead."
    }

    fun cleanupVoice() {
        try { voiceJob?.cancel() } catch (_: Exception) {}
        voiceJob = null
        try { activeVoice?.destroy() } catch (_: Exception) {}
        activeVoice = null
        isVoiceListening = false
    }

    DisposableEffect(tts) {
        onDispose {
            cleanupVoice()
            tts.stop()
            tts.shutdown()
        }
    }

    LaunchedEffect(Unit) {
        try { repo.ensureSeeded() } catch (_: Exception) {}
    }

    suspend fun runClassify(text: String) {
        val input = text.trim()
        if (input.isEmpty()) {
            voiceError = "Describe the emergency first, then tap GET HELP."
            return
        }
        isWorking = true
        voiceError = null
        showManualPicker = false
        protocol = null
        try {
            val r = classifier.classify(input)
            result = r
            if (r.intent != null) {
                protocol = repo.getByIntent(r.intent)
                if (protocol == null) {
                    voiceError = "Protocol missing on this device — reinstall the app."
                }
            } else {
                showManualPicker = true
            }
        } catch (e: Exception) {
            voiceError = "Could not analyse that — pick a category manually. (${e.message})"
            showManualPicker = true
        } finally {
            isWorking = false
        }
    }

    fun toggleVoice() {
        if (isVoiceListening) {
            try { activeVoice?.stop() } catch (_: Exception) {}
            return
        }
        voiceError = null
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            voiceError = "Microphone permission needed — or just type instead."
            try { micPermLauncher.launch(Manifest.permission.RECORD_AUDIO) } catch (_: Exception) {}
            return
        }
        if (!VoiceRecognizer.isRecognitionAvailable(context)) {
            voiceError = "Voice recognition unavailable offline. Please type your emergency."
            return
        }
        try { activeVoice?.destroy() } catch (_: Exception) {}
        val vr = VoiceRecognizer(
            context = context,
            onFinalTranscript = { t ->
                query = t
                isVoiceListening = false
                scope.launch { runClassify(t) }
            },
            onPartialTranscript = { p -> query = p },
            onErrorMessage = { _, msg ->
                isVoiceListening = false
                voiceError = "$msg Please type your emergency."
            }
        )
        activeVoice = vr
        if (!vr.start()) {
            activeVoice = null
            return
        }
        isVoiceListening = true
        voiceJob = scope.launch {
            delay(10_000)
            try { vr.stop() } catch (_: Exception) {}
            isVoiceListening = false
        }
    }

    fun speakProtocol(p: MedicalProtocol) {
        if (!tts.isReady()) {
            voiceError = "Read-aloud voice not ready on this device — showing text normally."
            return
        }
        val sb = StringBuilder()
        sb.append(p.title).append(". ")
        p.warning?.let { sb.append("Important. ").append(it).append(" ") }
        p.steps.forEachIndexed { i, s -> sb.append("Step ${i + 1}. ").append(s).append(" ") }
        p.escalation?.let { sb.append("When to get urgent help. ").append(it) }
        tts.speak(sb.toString())
    }

    // SOS hold-to-talk handoff: prefill the box, run the answer, read it aloud.
    // Manual visits pass "" and behave exactly as before.
    LaunchedEffect(initialQuery) {
        if (initialQuery.isBlank()) return@LaunchedEffect
        query = initialQuery
        runClassify(initialQuery)
        protocol?.let { speakProtocol(it) }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        "OFFLINE AI GUIDE",
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Black,
                        fontSize = 14.sp,
                        color = Color(0xFF00E5FF)
                    )
                },
                navigationIcon = {
                    IconButton(onClick = {
                        tts.stop()
                        onBack()
                    }) {
                        Icon(Icons.Default.ArrowBack, contentDescription = "Back", tint = Color.White)
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Color(0xFF0D0E12))
            )
        },
        containerColor = Color(0xFF08090C)
    ) { padding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            item {
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = Color(0xFF0D1018),
                    border = androidx.compose.foundation.BorderStroke(1.dp, Color(0xFF232D3F)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "ON-DEVICE • NO INTERNET NEEDED • ENGLISH\nFirst-aid guidance while professional help is on the way.",
                        fontFamily = FontFamily.Monospace,
                        fontSize = 11.sp,
                        color = Color(0xFF8E9CAE),
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }

            item {
                Text(
                    text = "WHAT HAPPENED?",
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = Color(0xFF00E5FF)
                )
                Spacer(modifier = Modifier.height(4.dp))
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    placeholder = {
                        Text(
                            "Describe the emergency… (e.g. My leg is bleeding badly)",
                            fontSize = 12.sp, color = Color.Gray
                        )
                    },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(10.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = Color(0xFF00E5FF),
                        unfocusedBorderColor = Color(0xFF232D3F),
                        focusedContainerColor = Color(0xFF06080D),
                        unfocusedContainerColor = Color(0xFF06080D),
                        focusedTextColor = Color.White,
                        unfocusedTextColor = Color.White
                    )
                )
                Spacer(modifier = Modifier.height(8.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Button(
                        onClick = ::toggleVoice,
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (isVoiceListening) Color(0xFFB01441) else Color(0xFF141822),
                            contentColor = Color.White
                        )
                    ) {
                        Icon(
                            imageVector = if (isVoiceListening) Icons.Default.Stop else Icons.Default.Mic,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(modifier = Modifier.size(6.dp))
                        Text(
                            if (isVoiceListening) "STOP" else "SPEAK",
                            fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold
                        )
                    }
                    Button(
                        onClick = {
                            tts.stop()
                            scope.launch { runClassify(query) }
                        },
                        enabled = !isWorking && query.isNotBlank(),
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = Color(0xFF00E5FF),
                            contentColor = Color.Black,
                            disabledContainerColor = Color(0xFF232B3B),
                            disabledContentColor = Color.Gray
                        )
                    ) {
                        Text(
                            if (isWorking) "WORKING…" else "GET HELP",
                            fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Black
                        )
                    }
                }
                if (isVoiceListening) {
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = "● LISTENING (offline-first) — tap STOP or speak now",
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFFFF5252)
                    )
                }
                if (voiceError != null) {
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = voiceError!!,
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                        color = Color(0xFFFFB74D)
                    )
                }
                if (isWorking) {
                    Spacer(modifier = Modifier.height(6.dp))
                    LinearProgressIndicator(
                        modifier = Modifier.fillMaxWidth(),
                        color = Color(0xFF00E5FF),
                        trackColor = Color(0xFF232D3F)
                    )
                }
            }

            val p = protocol
            if (p != null) {
                item {
                    val conf = result
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = Color(0xFF0E121B),
                        border = androidx.compose.foundation.BorderStroke(1.dp, Color(0xFF00E5FF)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(14.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = "🚨 ${p.title.uppercase()}",
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Black,
                                    fontSize = 15.sp,
                                    color = Color.White,
                                    modifier = Modifier.weight(1f)
                                )
                            }
                            if (conf?.intent != null) {
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(
                                    text = "Detected: ${conf.intent.displayName} • confidence ${(conf.confidence * 100).toInt()}%",
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 10.sp,
                                    color = Color(0xFF00E5FF)
                                )
                            }
                            if (p.warning != null) {
                                Spacer(modifier = Modifier.height(8.dp))
                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = Color(0xFF330B0B),
                                    border = androidx.compose.foundation.BorderStroke(
                                        1.dp, Color(0xFFFF5252).copy(alpha = 0.5f)
                                    )
                                ) {
                                    Text(
                                        text = "IMPORTANT: ${p.warning}",
                                        fontFamily = FontFamily.Monospace,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = Color(0xFFFF8A80),
                                        modifier = Modifier.padding(10.dp)
                                    )
                                }
                            }
                            Spacer(modifier = Modifier.height(8.dp))
                            p.steps.forEachIndexed { i, step ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(vertical = 4.dp),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Surface(
                                        shape = RoundedCornerShape(6.dp),
                                        color = Color(0xFF00E5FF).copy(alpha = 0.15f)
                                    ) {
                                        Text(
                                            text = "${i + 1}",
                                            fontFamily = FontFamily.Monospace,
                                            fontWeight = FontWeight.Black,
                                            fontSize = 12.sp,
                                            color = Color(0xFF00E5FF),
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                        )
                                    }
                                    Text(
                                        text = step,
                                        fontFamily = FontFamily.Monospace,
                                        fontSize = 13.sp,
                                        color = Color.White,
                                        modifier = Modifier.weight(1f)
                                    )
                                }
                            }
                            if (p.escalation != null) {
                                Spacer(modifier = Modifier.height(8.dp))
                                Text(
                                    text = "GET URGENT HELP WHEN: ${p.escalation}",
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Color(0xFFFFB74D)
                                )
                            }
                            Spacer(modifier = Modifier.height(10.dp))
                            Button(
                                onClick = {
                                    if (ttsSpeaking) tts.stop() else speakProtocol(p)
                                },
                                modifier = Modifier.fillMaxWidth(),
                                shape = RoundedCornerShape(10.dp),
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = Color(0xFF141822),
                                    contentColor = Color(0xFF00E5FF)
                                )
                            ) {
                                Icon(
                                    imageVector = if (ttsSpeaking) Icons.Default.Stop else Icons.Default.VolumeUp,
                                    contentDescription = null,
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(modifier = Modifier.size(6.dp))
                                Text(
                                    if (ttsSpeaking) "STOP READING" else "READ ALOUD",
                                    fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold
                                )
                            }
                            if (!ttsReady) {
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(
                                    text = "Read-aloud voice not ready — text works normally.",
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 10.sp,
                                    color = Color.Gray
                                )
                            }
                            Spacer(modifier = Modifier.height(8.dp))
                            Text(
                                text = "${p.disclaimer}\nSource: ${p.source}\nLicence: ${p.license}\nVersion: ${p.version}",
                                fontFamily = FontFamily.Monospace,
                                fontSize = 9.sp,
                                color = Color.Gray
                            )
                        }
                    }
                }
            }

            if (showManualPicker) {
                item {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = Color(0xFF0E121B),
                        border = androidx.compose.foundation.BorderStroke(1.dp, Color(0xFF2B3444)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(14.dp)) {
                            Text(
                                text = "I couldn't confidently identify the emergency. Please choose a category manually.",
                                fontFamily = FontFamily.Monospace,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color(0xFFFFB74D)
                            )
                            Spacer(modifier = Modifier.height(8.dp))
                            @OptIn(ExperimentalLayoutApi::class)
                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                EmergencyIntent.values().forEach { intent ->
                                    Button(
                                        onClick = {
                                            scope.launch {
                                                isWorking = true
                                                try {
                                                    protocol = repo.getByIntent(intent)
                                                    result = IntentResult(intent, 1f, listOf("manual"))
                                                    showManualPicker = false
                                                    voiceError = null
                                                } finally {
                                                    isWorking = false
                                                }
                                            }
                                        },
                                        shape = RoundedCornerShape(16.dp),
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = Color(0xFF141822),
                                            contentColor = Color.White
                                        ),
                                        contentPadding = androidx.compose.foundation.layout.PaddingValues(
                                            horizontal = 12.dp, vertical = 6.dp
                                        )
                                    ) {
                                        Text(
                                            intent.displayName,
                                            fontSize = 11.sp,
                                            fontFamily = FontFamily.Monospace
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            item {
                Text(
                    text = "ABOUT THIS GUIDE (v${ProtocolBundle.VERSION})\n${ProtocolBundle.SOURCE}\n${ProtocolBundle.LICENSE}\nReference: ${ProtocolBundle.SOURCE_URL}\nContent is bundled offline at install. DRAFT — requires medic review before field use.",
                    fontFamily = FontFamily.Monospace,
                    fontSize = 9.sp,
                    color = Color(0xFF5A687A)
                )
                Spacer(modifier = Modifier.height(16.dp))
            }
        }
    }
}
