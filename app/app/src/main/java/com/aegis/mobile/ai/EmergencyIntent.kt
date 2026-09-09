package com.aegis.mobile.ai

/** Offline emergency categories supported by the AI Guide (English-only v1). */
enum class EmergencyIntent(val displayName: String, val severity: Severity) {
    HEMORRHAGE("Heavy Bleeding", Severity.HIGH),
    CPR("CPR — Not Breathing", Severity.HIGH),
    BURNS("Burns", Severity.HIGH),
    FRACTURE("Fracture / Broken Bone", Severity.MEDIUM),
    CHOKING("Choking", Severity.HIGH),
    UNCONSCIOUS("Unconscious", Severity.HIGH),
    SHOCK("Shock", Severity.HIGH),
    SEIZURE("Seizure", Severity.MEDIUM),
    WOUND("Wound / Cut", Severity.LOW),
    RESPIRATORY_DISTRESS("Breathing Difficulty", Severity.HIGH);

    enum class Severity { HIGH, MEDIUM, LOW }
}
