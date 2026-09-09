import { rankTeams } from "@/lib/geo";
import type { Incident, RescueTeam } from "@/types/database";

export interface AiRecommendation {
  teamId: string | null;
  priority: "VERY HIGH" | "HIGH" | "MODERATE" | "LOW";
  resources: string;
  reason: string;
  source: "deterministic" | "ai";
}

/**
 * Advisory recommendation. Deterministic core always works; an AI endpoint
 * may override the *wording* later. Never auto-dispatches by construction:
 * it only returns text + a team id for the operator to approve.
 */
export function recommend(
  incident: Incident,
  teams: RescueTeam[],
  aiText: string | null = null,
): AiRecommendation {
  const ranked = rankTeams(teams, incident.latitude, incident.longitude);
  const best = ranked[0];
  const critical = incident.critical_count;
  const priority =
    critical >= 5 ? "VERY HIGH" : critical >= 2 ? "HIGH" : incident.victim_count >= 5 ? "HIGH" : "MODERATE";
  const ambulances = Math.min(3, Math.ceil(critical / 2));
  return {
    teamId: best && best.team.status === "AVAILABLE" ? best.team.team_id : null,
    priority,
    resources: `Ambulances ×${ambulances} · Rescue Team ×1${critical > 0 ? " · Medical Team ×1" : ""}`,
    reason:
      aiText ??
      (best
        ? `${best.team.name} is the strongest candidate: ${best.reason}. ${critical} critical victim(s) concentrated within one incident zone.`
        : "No rescue teams available — resolve team shortage before dispatch."),
    source: aiText ? "ai" : "deterministic",
  };
}
