package com.aegis.mobile.ai

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private data class IntentRule(
    val intent: EmergencyIntent,
    val keywords: List<String>,
    val priority: Int
)

/**
 * Deterministic keyword/phrase matcher (no LLM, no network).
 * Multi-word phrases score double. Never guesses below threshold.
 */
class KeywordIntentClassifier : IntentClassifier {

    companion object {
        const val CONFIDENCE_THRESHOLD = 0.5f
        const val MIN_CLASSIFY_SCORE = 2
    }

    // Higher priority wins ties (more time-critical first).
    private val rules = listOf(
        IntentRule(
            EmergencyIntent.CPR,
            listOf(
                "not breathing", "isn't breathing", "isnt breathing", "no breathing",
                "no pulse", "no heartbeat", "heart stopped", "cardiac arrest",
                "need cpr", "needs cpr", "perform cpr", "do cpr", "stopped breathing"
            ),
            priority = 100
        ),
        IntentRule(
            EmergencyIntent.HEMORRHAGE,
            listOf(
                "heavy bleeding", "severe bleeding", "bleeding badly", "bleeding heavily",
                "lot of blood", "lots of blood", "blood everywhere", "blood loss",
                "losing blood", "gushing blood", "spurting blood", "tourniquet",
                "bleeding", "bleed", "blood"
            ),
            priority = 95
        ),
        IntentRule(
            EmergencyIntent.CHOKING,
            listOf(
                "choking", "choke", "can't breathe", "cant breathe", "cannot breathe",
                "throat is blocked", "throat blocked", "swallowed something",
                "food stuck", "coughing and can't", "gasping for air", "airway blocked"
            ),
            priority = 90
        ),
        IntentRule(
            EmergencyIntent.UNCONSCIOUS,
            listOf(
                "unconscious", "unresponsive", "passed out", "pass out", "fainted",
                "faint", "knocked out", "knock unconscious", "collapsed and not",
                "not waking up", "won't wake", "wont wake", "blacked out"
            ),
            priority = 85
        ),
        IntentRule(
            EmergencyIntent.RESPIRATORY_DISTRESS,
            listOf(
                "difficulty breathing", "trouble breathing", "hard to breathe",
                "short of breath", "wheezing", "asthma", "can't catch breath",
                "breathing difficulty", "breathless", "gasping"
            ),
            priority = 80
        ),
        IntentRule(
            EmergencyIntent.SEIZURE,
            listOf(
                "seizure", "epilepsy", "epileptic", "having a fit", "convulsion",
                "convulsing", "shaking uncontrollably", "jerking movements", "frothing"
            ),
            priority = 70
        ),
        IntentRule(
            EmergencyIntent.SHOCK,
            listOf(
                "in shock", "going into shock", "clammy", "cold sweat",
                "pale and sweaty", "rapid pulse", "weak pulse"
            ),
            priority = 65
        ),
        IntentRule(
            EmergencyIntent.BURNS,
            listOf(
                "burn", "burned", "burnt", "scald", "scalded", "fire burn",
                "hot water burn", "chemical burn"
            ),
            priority = 60
        ),
        IntentRule(
            EmergencyIntent.FRACTURE,
            listOf(
                "broken bone", "broken leg", "broken arm", "fracture", "fractured",
                "bone sticking out", "deformed limb", "can't move leg", "can't move arm",
                "sprain", "dislocated", "dislocation", "twisted ankle"
            ),
            priority = 55
        ),
        IntentRule(
            EmergencyIntent.WOUND,
            listOf(
                "cut", "gash", "laceration", "graze", "scrape", "wound",
                "minor bleeding", "small cut"
            ),
            priority = 40
        )
    )

    override suspend fun classify(text: String): IntentResult = withContext(Dispatchers.Default) {
        val input = text.lowercase()
        if (input.isBlank()) return@withContext IntentResult(null, 0f, emptyList())

        data class Scored(val rule: IntentRule, val score: Int, val matched: List<String>)

        val scored = rules.map { rule ->
            val matched = rule.keywords.filter { kw -> input.contains(kw) }
            // Phrase hits (contain a space) count double.
            val score = matched.fold(0) { acc, kw -> acc + if (kw.contains(' ')) 2 else 1 }
            Scored(rule, score, matched)
        }.filter { it.score > 0 }
            .sortedWith(compareByDescending<Scored> { it.score }.thenByDescending { it.rule.priority })

        if (scored.isEmpty()) return@withContext IntentResult(null, 0f, emptyList())

        val best = scored.first()
        // Require at least two points to classify: a phrase match (2 pts)
        // or two single-keyword hits. A single generic term like "blood"
        // must not be enough on its own to pick a protocol.
        if (best.score < MIN_CLASSIFY_SCORE) {
            return@withContext IntentResult(null, best.score.toFloat(), best.matched)
        }
        val confidence = when {
            best.score >= 4 -> 0.94f
            best.score == 3 -> 0.85f
            best.score == 2 -> 0.72f
            else -> 0.5f
        }
        if (confidence < CONFIDENCE_THRESHOLD) {
            IntentResult(null, confidence, best.matched)
        } else {
            IntentResult(best.rule.intent, confidence, best.matched)
        }
    }
}
