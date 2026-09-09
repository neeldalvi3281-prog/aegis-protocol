package com.aegis.mobile.ai

data class IntentResult(
    val intent: EmergencyIntent?,
    val confidence: Float,
    val matchedTerms: List<String>
)

/** Pluggable classifier so a lightweight ML model can replace keywords later. */
interface IntentClassifier {
    suspend fun classify(text: String): IntentResult
}
