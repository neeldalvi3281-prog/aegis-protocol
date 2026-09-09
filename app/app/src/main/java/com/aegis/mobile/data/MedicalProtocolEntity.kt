package com.aegis.mobile.data

import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * Standalone offline first-aid protocol table for the AI Guide.
 * Independent from SOS/mesh tables — no foreign keys either way.
 */
@Entity(tableName = "medical_protocols")
data class MedicalProtocolEntity(
    @PrimaryKey val protocolId: String,
    val intent: String,
    val title: String,
    val warning: String?,
    val stepsJson: String,
    val escalation: String?,
    val disclaimer: String,
    val source: String,
    val sourceUrl: String?,
    val license: String,
    val version: String
)
