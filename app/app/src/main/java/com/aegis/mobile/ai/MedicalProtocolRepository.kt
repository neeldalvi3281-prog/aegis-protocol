package com.aegis.mobile.ai

import com.aegis.mobile.data.MedicalProtocolEntity
import com.aegis.mobile.data.ProtocolDao
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import org.json.JSONArray

/**
 * Local-only protocol store. Seeds bundled content into Room on first use
 * (works offline straight after install — no downloads, no network).
 */
class MedicalProtocolRepository(private val dao: ProtocolDao) {

    fun observeAll(): Flow<List<MedicalProtocol>> =
        dao.observeAll().map { list -> list.map { it.toDomain() } }

    suspend fun getByIntent(intent: EmergencyIntent): MedicalProtocol? =
        withContext(Dispatchers.IO) {
            ensureSeeded()
            dao.getByIntent(intent.name)?.toDomain()
        }

    suspend fun ensureSeeded() = withContext(Dispatchers.IO) {
        if (dao.count() == 0) {
            dao.upsertAll(ProtocolBundle.protocols.map { it.toEntity() })
        }
    }

    private fun MedicalProtocol.toEntity() = MedicalProtocolEntity(
        protocolId = id,
        intent = intent.name,
        title = title,
        warning = warning,
        stepsJson = JSONArray(steps).toString(),
        escalation = escalation,
        disclaimer = disclaimer,
        source = source,
        sourceUrl = sourceUrl,
        license = license,
        version = version
    )

    private fun MedicalProtocolEntity.toDomain(): MedicalProtocol {
        val steps = mutableListOf<String>()
        try {
            val arr = JSONArray(stepsJson)
            for (i in 0 until arr.length()) steps.add(arr.optString(i))
        } catch (_: Exception) { /* fall through with raw text */ }
        if (steps.isEmpty() && stepsJson.isNotBlank()) steps.add(stepsJson)
        return MedicalProtocol(
            id = protocolId,
            intent = runCatching { EmergencyIntent.valueOf(intent) }
                .getOrDefault(EmergencyIntent.WOUND),
            title = title,
            warning = warning,
            steps = steps,
            escalation = escalation,
            disclaimer = disclaimer,
            source = source,
            sourceUrl = sourceUrl,
            license = license,
            version = version
        )
    }
}
