package com.aegis.mobile.ai

data class MedicalProtocol(
    val id: String,
    val intent: EmergencyIntent,
    val title: String,
    val warning: String?,
    val steps: List<String>,
    val escalation: String?,
    val disclaimer: String,
    val source: String,
    val sourceUrl: String?,
    val license: String,
    val version: String
)
