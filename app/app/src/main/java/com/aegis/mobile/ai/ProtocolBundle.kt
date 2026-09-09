package com.aegis.mobile.ai

/**
 * Bundled offline first-aid protocols (English-only v1).
 *
 * Adapted in our own words for layperson bystanders from:
 *  - WHO / ICRC "Basic Emergency Care" (2018), CC BY-NC-SA 3.0 IGO
 *  - WHO "Prehospital Pocket Reference" (2026), CC BY-NC-SA 3.0 IGO
 * Cross-checked against IFRC International First Aid Guidelines 2025.
 * Full citations + licence live on the Guide about-section.
 *
 * DRAFT — requires review by a qualified medic before release use.
 * This guidance does not replace professional medical care.
 */
object ProtocolBundle {

    const val VERSION = "1.0-draft"
    const val SOURCE =
        "Adapted from WHO/ICRC Basic Emergency Care (2018) & WHO Prehospital Pocket Reference (2026); cross-checked with IFRC First Aid Guidelines 2025."
    const val SOURCE_URL = "https://www.who.int/publications-detail-redirect/9789241513081"
    const val LICENSE = "WHO source material: CC BY-NC-SA 3.0 IGO (non-commercial, share-alike, no endorsement). This adaptation is non-commercial."
    const val DISCLAIMER =
        "Emergency first-aid guidance while professional help is on the way. Not a substitute for trained medical care."

    val protocols: List<MedicalProtocol> = listOf(
        MedicalProtocol(
            id = "hemorrhage-v1",
            intent = EmergencyIntent.HEMORRHAGE,
            title = "Heavy Bleeding",
            warning = "Life-threatening bleeding can kill in minutes. Act fast.",
            steps = listOf(
                "Shout for help and send someone to get rescue/medical aid.",
                "Put on gloves if available. Press firmly on the wound with a clean cloth or dressing.",
                "Keep steady, continuous pressure. Do not keep lifting the dressing to check.",
                "If blood soaks through, place another cloth on top — do not remove the first one.",
                "For life-threatening limb bleeding that pressure cannot stop, apply a tourniquet above the wound and note the time.",
                "Keep the person lying still and warm. Talk to them and watch their breathing."
            ),
            escalation = "If bleeding will not stop, the person becomes pale, cold, confused or unconscious — urgent evacuation needed. Keep pressing until help takes over.",
            disclaimer = DISCLAIMER, source = SOURCE, sourceUrl = SOURCE_URL,
            license = LICENSE, version = VERSION
        ),
        MedicalProtocol(
            id = "cpr-v1",
            intent = EmergencyIntent.CPR,
            title = "CPR — Adult, Unresponsive and Not Breathing",
            warning = "Start only if the person is unresponsive and NOT breathing normally.",
            steps = listOf(
                "Tap the shoulders and shout. If no response, shout for help.",
                "Lay the person flat on their back on a firm surface.",
                "Place both hands on the centre of the chest. Push hard and fast, about 5–6 cm deep, around 100–120 pushes per minute.",
                "Let the chest come fully back up between pushes. Do not lean on the chest.",
                "Keep going without long pauses until help arrives or the person starts breathing normally.",
                "If a defibrillator (AED) is available, follow its voice prompts."
            ),
            escalation = "If the person starts breathing normally, roll them onto their side (recovery position) and monitor breathing until help arrives.",
            disclaimer = DISCLAIMER, source = SOURCE, sourceUrl = SOURCE_URL,
            license = LICENSE, version = VERSION
        ),
        MedicalProtocol(
            id = "burns-v1",
            intent = EmergencyIntent.BURNS,
            title = "Burns",
            warning = "Cool the burn — but keep the person warm otherwise.",
            steps = listOf(
                "Move the person away from the heat. Smother flames (stop, drop and roll).",
                "Cool the burn with clean, cool running water for about 20 minutes.",
                "Remove jewellery and loose clothing near the burn, except anything stuck to it.",
                "Cover loosely with a clean, non-fluffy dressing or cling film.",
                "Do NOT use ice, butter, toothpaste, oil or cotton wool on the burn."
            ),
            escalation = "Large, deep, or face/hands/feet burns, breathing difficulty, or signs of shock need urgent medical care.",
            disclaimer = DISCLAIMER, source = SOURCE, sourceUrl = SOURCE_URL,
            license = LICENSE, version = VERSION
        ),
        MedicalProtocol(
            id = "fracture-v1",
            intent = EmergencyIntent.FRACTURE,
            title = "Fracture / Broken Bone",
            warning = "Do not try to straighten a deformed limb.",
            steps = listOf(
                "Keep the injured part still in the position you found it. Support it with your hands.",
                "Improvise a splint (rolled magazine, stick, padding) that stops movement of the joint above and below the injury.",
                "Tie the splint snugly but not tight — fingers/toes should stay warm with normal colour.",
                "A wrapped cold pack can reduce swelling. Never place ice directly on skin.",
                "Give nothing to eat or drink in case an operation is needed."
            ),
            escalation = "Open wounds over the break, heavy bleeding, numbness, blue/cold limb, or severe pain need urgent care.",
            disclaimer = DISCLAIMER, source = SOURCE, sourceUrl = SOURCE_URL,
            license = LICENSE, version = VERSION
        ),
        MedicalProtocol(
            id = "choking-v1",
            intent = EmergencyIntent.CHOKING,
            title = "Choking — Adult",
            warning = "If they can cough forcefully, encourage coughing and watch closely.",
            steps = listOf(
                "Ask: “Are you choking?” If they cannot speak, cough or breathe, act now.",
                "Lean them forward. Give up to 5 firm blows between the shoulder blades with the heel of your hand.",
                "If still blocked, give up to 5 abdominal thrusts: fist above the navel, pull sharply inward and upward.",
                "Alternate 5 back blows and 5 thrusts until the object comes out or help arrives.",
                "If they become unconscious, lay them down and start CPR following local protocol."
            ),
            escalation = "Every severe choking episode needs a medical check afterwards, even if the object came out.",
            disclaimer = DISCLAIMER, source = SOURCE, sourceUrl = SOURCE_URL,
            license = LICENSE, version = VERSION
        ),
        MedicalProtocol(
            id = "unconscious-v1",
            intent = EmergencyIntent.UNCONSCIOUS,
            title = "Unconscious but Breathing",
            warning = "Never leave an unconscious person alone.",
            steps = listOf(
                "Tap the shoulders and shout. Check if they respond.",
                "If they are breathing normally, roll them onto their side (recovery position) to keep the airway open.",
                "Tilt the head slightly back and lift the chin so the airway stays clear.",
                "If a fall or blow is suspected, keep the neck still in line with the body while turning.",
                "Put nothing in their mouth. Loosen tight clothing around the neck.",
                "Keep checking that they keep breathing until help arrives."
            ),
            escalation = "If breathing stops or becomes abnormal, start CPR. Any prolonged unconsciousness needs urgent care.",
            disclaimer = DISCLAIMER, source = SOURCE, sourceUrl = SOURCE_URL,
            license = LICENSE, version = VERSION
        ),
        MedicalProtocol(
            id = "shock-v1",
            intent = EmergencyIntent.SHOCK,
            title = "Shock",
            warning = "Shock is life-threatening. Treat the cause and keep the person warm.",
            steps = listOf(
                "Lay the person flat. Raise the legs slightly unless there is breathing trouble, a chest injury or a suspected spine injury.",
                "Stop any bleeding with firm pressure.",
                "Cover with a blanket or coat to keep warm. Do not give food or drink.",
                "Reassure them and keep them still.",
                "Watch breathing and responsiveness until help arrives."
            ),
            escalation = "Pale, cold, sweaty skin with fast breathing or confusion means urgent evacuation — report these signs to rescuers.",
            disclaimer = DISCLAIMER, source = SOURCE, sourceUrl = SOURCE_URL,
            license = LICENSE, version = VERSION
        ),
        MedicalProtocol(
            id = "seizure-v1",
            intent = EmergencyIntent.SEIZURE,
            title = "Seizure",
            warning = "Do not hold the person down. Never put anything in their mouth.",
            steps = listOf(
                "Clear away hard or sharp objects. Cushion the head with something soft.",
                "Note the time the seizure starts. Loosen anything tight around the neck.",
                "Let the seizure run its course. Do not restrain movement.",
                "When jerking stops, roll onto the side, open the airway and check breathing.",
                "Stay with them until fully recovered — confusion afterwards is common."
            ),
            escalation = "Get emergency help if: first-ever seizure, lasts over 5 minutes, seizures repeat, breathing is abnormal, injury occurs, or they stay unresponsive over 10 minutes after.",
            disclaimer = DISCLAIMER, source = SOURCE, sourceUrl = SOURCE_URL,
            license = LICENSE, version = VERSION
        ),
        MedicalProtocol(
            id = "wound-v1",
            intent = EmergencyIntent.WOUND,
            title = "Minor Wound / Cut",
            warning = "Watch for infection over the next days.",
            steps = listOf(
                "Wash your hands before touching the wound.",
                "Rinse the wound under clean running water and gently remove visible dirt.",
                "Press with a clean cloth until minor bleeding stops.",
                "Cover with a clean plaster or dressing.",
                "Change the dressing if it gets wet or dirty."
            ),
            escalation = "Deep, gaping or dirty wounds, animal/human bites, wounds that will not stop bleeding, or spreading redness, swelling or fever need medical care.",
            disclaimer = DISCLAIMER, source = SOURCE, sourceUrl = SOURCE_URL,
            license = LICENSE, version = VERSION
        ),
        MedicalProtocol(
            id = "respiratory-distress-v1",
            intent = EmergencyIntent.RESPIRATORY_DISTRESS,
            title = "Breathing Difficulty",
            warning = "Help them sit upright. Stay calm — panic makes breathing worse.",
            steps = listOf(
                "Sit the person upright. Loosen tight clothing around the neck and chest.",
                "If they have a prescribed inhaler, help them use it as directed.",
                "Encourage slow, steady breaths. Give space and fresh air.",
                "Do not leave them alone. Keep watching their breathing and alertness."
            ),
            escalation = "Cannot speak full sentences, lips or face turning blue, breathing getting worse, or becoming drowsy — emergency. If breathing stops, start CPR.",
            disclaimer = DISCLAIMER, source = SOURCE, sourceUrl = SOURCE_URL,
            license = LICENSE, version = VERSION
        )
    )
}
