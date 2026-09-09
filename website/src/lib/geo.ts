import { cellToBoundary, latLngToCell } from "h3-js";
import { config } from "./config";
import type { RescueTeam, Severity, SosMessage, VictimView } from "@/types/database";

export const severityRank: Record<string, number> = { CRITICAL: 0, MODERATE: 1, LOW: 2 };

export function haversineM(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371000;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export interface HeatCell {
  id: string;
  polygon: [number, number][];
  sos: number;
  victims: Set<string>;
  critical: number;
  moderate: number;
  low: number;
  oldest: string | null;
  newest: string | null;
  incidentIds: Set<string>;
}

/** Browser-side H3 aggregation over loaded SOS messages. No heatmap table. */
export function aggregateH3(
  messages: SosMessage[],
  victimIncident: Map<string, string | null>,
  res = config.h3Resolution,
): HeatCell[] {
  const cells = new Map<string, HeatCell>();
  for (const m of messages) {
    if (m.message_type !== "SOS" || m.latitude == null || m.longitude == null) continue;
    const id = latLngToCell(m.latitude, m.longitude, res);
    let c = cells.get(id);
    if (!c) {
      c = {
        id,
        polygon: cellToBoundary(id),
        sos: 0,
        victims: new Set(),
        critical: 0,
        moderate: 0,
        low: 0,
        oldest: null,
        newest: null,
        incidentIds: new Set(),
      };
      cells.set(id, c);
    }
    c.sos += 1;
    if (m.victim_id) {
      c.victims.add(m.victim_id);
      const inc = victimIncident.get(m.victim_id);
      if (inc) c.incidentIds.add(inc);
    }
    if (m.ai_severity === "CRITICAL") c.critical += 1;
    else if (m.ai_severity === "MODERATE") c.moderate += 1;
    else if (m.ai_severity === "LOW") c.low += 1;
    if (!c.oldest || m.created_at < c.oldest) c.oldest = m.created_at;
    if (!c.newest || m.created_at > c.newest) c.newest = m.created_at;
  }
  return [...cells.values()];
}

export interface GroupSuggestion {
  victimIds: string[];
  confidence: number;
  centerLat: number;
  centerLng: number;
}

/** Deterministic spatial + temporal candidate grouping. Advisory only. */
export function suggestGroups(
  victims: VictimView[],
  radiusM: number = 80,
  windowHrs: number = config.groupTimeWindowHrs,
): GroupSuggestion[] {
  const cands = victims.filter(
    (v) => !v.incident_id && v.status === "ACTIVE" && v.latest_latitude != null,
  );
  const used = new Set<string>();
  const groups: GroupSuggestion[] = [];
  for (const v of cands) {
    if (used.has(v.victim_id)) continue;
    const members = [v];
    for (const o of cands) {
      if (o.victim_id === v.victim_id || used.has(o.victim_id)) continue;
      const d = haversineM(v.latest_latitude!, v.latest_longitude!, o.latest_latitude!, o.latest_longitude!);
      const dtHrs =
        v.last_seen && o.last_seen
          ? Math.abs(new Date(v.last_seen).getTime() - new Date(o.last_seen).getTime()) / 36e5
          : windowHrs;
      if (d <= radiusM && dtHrs <= windowHrs) members.push(o);
    }
    if (members.length >= 2) {
      members.forEach((m) => used.add(m.victim_id));
      const centerLat = members.reduce((s, m) => s + m.latest_latitude!, 0) / members.length;
      const centerLng = members.reduce((s, m) => s + m.latest_longitude!, 0) / members.length;
      const maxD = Math.max(...members.map((m) => haversineM(centerLat, centerLng, m.latest_latitude!, m.latest_longitude!)));
      groups.push({
        victimIds: members.map((m) => m.victim_id),
        confidence: Math.round(Math.max(0.4, 1 - maxD / (radiusM * 2)) * 100) / 100,
        centerLat,
        centerLng,
      });
    }
  }
  return groups.sort((a, b) => b.victimIds.length - a.victimIds.length);
}

export interface RankedTeam {
  team: RescueTeam;
  distanceM: number | null;
  score: number;
  reason: string;
}

/** Deterministic ranking: AVAILABLE → specialization → proximity → capacity → unassigned.
 *  Allocation pool is AVAILABLE-only: en-route/on-site/busy/offline teams are
 *  never offered for a new dispatch. */
export function rankTeams(
  teams: RescueTeam[],
  incidentLat: number,
  incidentLng: number,
  need = "rescue",
): RankedTeam[] {
  return teams
    .filter((team) => team.status === "AVAILABLE")
    .map((team) => {
      const distanceM =
        team.latitude != null && team.longitude != null
          ? haversineM(team.latitude, team.longitude, incidentLat, incidentLng)
          : null;
      const specHit = team.specialization?.toLowerCase().includes(need.toLowerCase()) ? 1 : 0;
      // ponytail: linear score beats an ML ranker nobody can debug at 3am
      const score =
        (team.status === "AVAILABLE" ? 0 : 100) +
        (team.assigned_incident_id ? 20 : 0) +
        (distanceM == null ? 50 : Math.min(50, distanceM / 1000)) -
        specHit * 5 -
        Math.min(10, (team.capacity ?? 0) / 2);
      const reason = [
        team.status === "AVAILABLE" ? "available" : team.status.toLowerCase(),
        distanceM == null ? "unknown distance" : `${(distanceM / 1000).toFixed(1)} km away`,
        specHit ? `matches ${need}` : team.specialization,
        `capacity ${team.capacity ?? "?"}`,
        team.assigned_incident_id ? "already assigned" : "unassigned",
      ].join(" · ");
      return { team, distanceM, score, reason };
    })
    .sort((a, b) => a.score - b.score);
}

export function victimComparator(a: VictimView, b: VictimView): number {
  const sev = (severityRank[a.severity ?? ""] ?? 3) - (severityRank[b.severity ?? ""] ?? 3);
  if (sev !== 0) return sev;
  const act = (a.status === "ACTIVE" ? 0 : 1) - (b.status === "ACTIVE" ? 0 : 1);
  if (act !== 0) return act;
  const la = a.last_seen ?? "";
  const lb = b.last_seen ?? "";
  if (la !== lb) return la < lb ? -1 : 1; // longest waiting first
  return (b.last_seen ?? "") < (a.last_seen ?? "") ? -1 : 1;
}

export function severityOfIncident(counts: { critical_count: number; moderate_count: number }): Severity | null {
  if (counts.critical_count > 0) return "CRITICAL";
  if (counts.moderate_count > 0) return "MODERATE";
  return null;
}

export interface FleetBucket {
  key: "AMBULANCE" | "MEDICAL_TEAM" | "RESCUE_TEAM";
  total: number;
  available: number;
  deployed: number;
  offline: number;
  units: string[];
  freshest: string | null;
}

function bucketOf(team: RescueTeam): FleetBucket["key"] {
  const v = (team.vehicle_type ?? "").toLowerCase();
  const s = (team.specialization ?? "").toLowerCase();
  if (v.includes("ambulance")) return "AMBULANCE";
  if (v.includes("medical") || s.includes("medical")) return "MEDICAL_TEAM";
  return "RESCUE_TEAM";
}

/**
 * Live fleet inventory derived from rescue_teams rows — never from the
 * static resources seed table. Deployed = EN_ROUTE / ON_SITE / BUSY.
 */
export function fleetOverview(teams: RescueTeam[]): FleetBucket[] {
  const buckets: Record<FleetBucket["key"], FleetBucket> = {
    AMBULANCE: { key: "AMBULANCE", total: 0, available: 0, deployed: 0, offline: 0, units: [], freshest: null },
    MEDICAL_TEAM: { key: "MEDICAL_TEAM", total: 0, available: 0, deployed: 0, offline: 0, units: [], freshest: null },
    RESCUE_TEAM: { key: "RESCUE_TEAM", total: 0, available: 0, deployed: 0, offline: 0, units: [], freshest: null },
  };
  for (const t of teams) {
    const b = buckets[bucketOf(t)];
    b.total += 1;
    if (t.status === "AVAILABLE") b.available += 1;
    else if (t.status === "OFFLINE") b.offline += 1;
    else b.deployed += 1;
    b.units.push(t.name);
    if (!b.freshest || (t.updated_at && t.updated_at > b.freshest)) b.freshest = t.updated_at;
  }
  return [buckets.AMBULANCE, buckets.MEDICAL_TEAM, buckets.RESCUE_TEAM];
}

// --- PRD §7 rule-based allocator (zero AI calls, pure + testable) ---
// ponytail: one pure function + one config map beats a dispatch microservice.

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/** incident_type → [primary spec substrings..., fallback substrings...]. First half = full score. */
export const CAPABILITY_MAP: Record<string, string[]> = {
  BUILDING_COLLAPSE: ["heavy rescue", "search & rescue", "general rescue"],
  FIRE: ["fire suppression", "fire truck", "general rescue"],
  MEDICAL: ["medical", "ambulance", "general rescue"],
  ROAD_ACCIDENT: ["heavy rescue", "medical", "general rescue"],
  FLOOD: ["water rescue", "general rescue"],
  EARTHQUAKE: ["heavy rescue", "search & rescue", "general rescue"],
  UNKNOWN: ["general rescue"],
  UNCLASSIFIED: ["general rescue"],
};

function capabilityScore(spec: string, incidentType: string): number {
  const s = norm(spec);
  const wants = CAPABILITY_MAP[incidentType?.toUpperCase()] ?? CAPABILITY_MAP.UNKNOWN;
  const i = wants.findIndex((w) => s.includes(w));
  if (i === 0) return 1;
  if (i > 0) return 0.5;
  return 0;
}

/** PRD §7.8 heuristic (product rule, not medical standard). */
export function capacityRequired(critical: number): number {
  if (critical >= 10) return 8;
  if (critical >= 6) return 6;
  if (critical >= 3) return 4;
  return 2;
}

export function confidenceLabel(c: number): "HIGH" | "MEDIUM" | "LOW" {
  if (c >= 0.9) return "HIGH";
  if (c >= 0.7) return "MEDIUM";
  return "LOW";
}

export interface AllocatedTeam {
  team: RescueTeam;
  distanceM: number | null;
  capability: number; // 0..50
  capacity: number; // 0..30
  transit: number; // 0..20
  total: number; // 0..100
  reasons: string[];
}

/**
 * Deterministic waterfall: STATUS gate → CAPABILITY → CAPACITY → TRANSIT rank.
 * Capability outranks proximity. Returns ranked + shortage flag.
 */
export function allocate(
  incident: { incident_type: string; latitude: number; longitude: number; critical_count: number },
  teams: RescueTeam[],
  etaByTeam?: Map<string, { etaS: number; distanceM: number }>,
): { ranked: AllocatedTeam[]; required: number; capacityShortage: boolean } {
  const required = capacityRequired(incident.critical_count ?? 0);
  // ponytail: single AVAILABLE + unassigned gate covers EN_ROUTE/ON_SITE/BUSY/OFFLINE
  const eligible = teams.filter((t) => t.status === "AVAILABLE" && !t.assigned_incident_id);
  const score = (list: RescueTeam[]): AllocatedTeam[] =>
    list
      .map((team) => {
        const distanceM =
          team.latitude != null && team.longitude != null
            ? haversineM(team.latitude, team.longitude, incident.latitude, incident.longitude)
            : null;
        const cap = capabilityScore(team.specialization, incident.incident_type);
        const capability = Math.round(cap * config.allocWeights.capability);
        const fits = (team.capacity ?? 0) >= required;
        const capacity = fits
          ? config.allocWeights.capacity
          : Math.round(config.allocWeights.capacity * Math.min(1, (team.capacity ?? 0) / required));
        const eta = etaByTeam?.get(team.team_id);
        const dist = eta?.distanceM ?? distanceM;
        const transit =
          dist == null ? 0 : Math.round(config.allocWeights.transit * (1 - Math.min(1, dist / 10000)));
        const reasons = [
          "Available",
          cap === 1
            ? `Specialization matches ${(incident.incident_type ?? "").toLowerCase()} response`
            : cap === 0.5
              ? `Fallback capability (${team.specialization})`
              : `Capability mismatch (${team.specialization})`,
          fits ? "Capacity sufficient" : `Capacity ${team.capacity ?? "?"} < required ${required}`,
          dist == null ? "Transit unknown" : `${(dist / 1000).toFixed(1)} km away`,
        ];
        return { team, distanceM: dist, capability, capacity, transit, total: capability + capacity + transit, reasons };
      })
      .sort((a, b) => b.total - a.total);
  let ranked = score(eligible.filter((t) => (t.capacity ?? 0) >= required));
  let capacityShortage = false;
  if (ranked.length === 0) {
    // Fallback: best-effort ranking so operator still sees options + honest shortage.
    ranked = score(eligible);
    capacityShortage = eligible.length > 0;
  }
  // Capability outranks proximity: stable sort already by total where capability = 50%.
  return { ranked, required, capacityShortage };
}
