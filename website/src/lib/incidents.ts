import { getSupabase } from "@/lib/supabase/client";
import type { IncidentStatus, IncidentSuggestion, Severity, SuggestionStatus } from "@/types/database";

/** Single membership-write path used by every page. Keeps counters in sync. */

export async function createIncident(input: {
  title: string;
  incident_type?: string;
  latitude: number;
  longitude: number;
  radius?: number;
}): Promise<string> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from("incidents")
    .insert({
      title: input.title,
      incident_type: input.incident_type ?? "UNCLASSIFIED",
      latitude: input.latitude,
      longitude: input.longitude,
      radius: input.radius ?? 80,
      status: "OPEN",
    })
    .select("incident_id")
    .single();
  if (error) throw error;
  return (data as { incident_id: string }).incident_id;
}

export async function linkVictim(incidentId: string, victimId: string, confidence = 0.9): Promise<void> {
  const sb = getSupabase();
  const { error: e1 } = await sb
    .from("incident_members")
    .upsert({ incident_id: incidentId, victim_id: victimId, confidence }, { onConflict: "incident_id,victim_id" });
  if (e1) throw e1;
  const { error: e2 } = await sb.from("victims").update({ incident_id: incidentId }).eq("victim_id", victimId);
  if (e2) throw e2;
  await syncIncidentCounters(incidentId);
}

export async function unlinkVictim(incidentId: string, victimId: string): Promise<void> {
  const sb = getSupabase();
  const { error: e1 } = await sb
    .from("incident_members")
    .delete()
    .eq("incident_id", incidentId)
    .eq("victim_id", victimId);
  if (e1) throw e1;
  const { error: e2 } = await sb
    .from("victims")
    .update({ incident_id: null })
    .eq("victim_id", victimId)
    .eq("incident_id", incidentId);
  if (e2) throw e2;
  await syncIncidentCounters(incidentId);
}

/** Recompute counts from actual membership + latest SOS severities. */
export async function syncIncidentCounters(incidentId: string): Promise<void> {
  const sb = getSupabase();
  const { data: members, error: e1 } = await sb
    .from("incident_members")
    .select("victim_id")
    .eq("incident_id", incidentId);
  if (e1) throw e1;
  const ids = (members ?? []).map((m) => (m as { victim_id: string }).victim_id);
  let critical = 0;
  let moderate = 0;
  let low = 0;
  if (ids.length > 0) {
    const { data: msgs, error: e2 } = await sb
      .from("messages")
      .select("victim_id,ai_severity,created_at")
      .eq("message_type", "SOS")
      .in("victim_id", ids)
      .order("created_at", { ascending: false })
      .limit(1000);
    if (e2) throw e2;
    const seen = new Set<string>();
    for (const m of (msgs ?? []) as { victim_id: string; ai_severity: Severity | null }[]) {
      if (seen.has(m.victim_id)) continue;
      seen.add(m.victim_id);
      if (m.ai_severity === "CRITICAL") critical += 1;
      else if (m.ai_severity === "MODERATE") moderate += 1;
      else if (m.ai_severity === "LOW") low += 1;
    }
  }
  const { error: e3 } = await sb
    .from("incidents")
    .update({ victim_count: ids.length, critical_count: critical, moderate_count: moderate, low_count: low })
    .eq("incident_id", incidentId);
  if (e3) throw e3;
}

export async function setIncidentStatus(incidentId: string, status: IncidentStatus): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from("incidents").update({ status }).eq("incident_id", incidentId);
  if (error) throw error;
}

/** PRD Feature 1 approval queue — single read/write path for suggestions. */
export async function getSuggestions(status: SuggestionStatus | null = "PENDING"): Promise<IncidentSuggestion[]> {
  const sb = getSupabase();
  let q = sb.from("incident_suggestions").select("*").order("created_at", { ascending: false }).limit(50);
  if (status) q = q.eq("status", status);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as IncidentSuggestion[];
}

export async function setSuggestionStatus(
  suggestionId: string,
  status: SuggestionStatus,
  patch: Partial<Pick<IncidentSuggestion, "suggested_title" | "suggested_incident_type">> = {},
): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb
    .from("incident_suggestions")
    .update({ status, reviewed_at: new Date().toISOString(), ...patch })
    .eq("suggestion_id", suggestionId);
  if (error) throw error;
}

/** Accept = create/update official incident + link members; never auto-creates elsewhere. */
export async function acceptSuggestion(
  s: IncidentSuggestion,
  opts: { title?: string; incidentType?: string; victimIds?: string[] } = {},
): Promise<string> {
  const victimIds = opts.victimIds ?? s.victim_ids;
  const title = (opts.title ?? s.suggested_title).trim();
  if (!title) throw new Error("Title required");
  if (victimIds.length === 0) throw new Error("No victims to link");
  let incidentId = s.target_incident_id;
  if (s.action === "CREATE_NEW" || !incidentId) {
    // Center on first victim? Caller passes center via title flow; fallback: create at 0,0 never —
    // incidents page always supplies lat/lng from deterministic group. Keep guard:
    throw new Error("ACCEPT needs lat/lng — use acceptSuggestionAt");
  }
  const sb = getSupabase();
  const { error: e1 } = await sb
    .from("incidents")
    .update({ title, incident_type: opts.incidentType ?? s.suggested_incident_type })
    .eq("incident_id", incidentId!);
  if (e1) throw e1;
  for (const vid of victimIds) await linkVictim(incidentId!, vid, s.confidence_score);
  await setSuggestionStatus(s.suggestion_id, "ACCEPTED", { suggested_title: title });
  return incidentId!;
}

export async function acceptSuggestionAt(
  s: IncidentSuggestion,
  at: { lat: number; lng: number },
  opts: { title?: string; incidentType?: string; victimIds?: string[] } = {},
): Promise<string> {
  if (s.action === "MERGE_EXISTING" && s.target_incident_id) return acceptSuggestion(s, opts);
  const victimIds = opts.victimIds ?? s.victim_ids;
  const title = (opts.title ?? s.suggested_title).trim();
  if (!title) throw new Error("Title required");
  const id = await createIncident({
    title,
    incident_type: opts.incidentType ?? s.suggested_incident_type,
    latitude: at.lat,
    longitude: at.lng,
  });
  for (const vid of victimIds) await linkVictim(id, vid, s.confidence_score);
  await setSuggestionStatus(s.suggestion_id, "ACCEPTED", { suggested_title: title });
  return id;
}

export interface PurgeCounts {
  victims: number;
  messages: number;
  members: number;
  dispatches: number;
  teams_freed: number;
}

async function linkedVictimIds(incidentId: string): Promise<string[]> {
  const sb = getSupabase();
  const [{ data: mem }, { data: vic }] = await Promise.all([
    sb.from("incident_members").select("victim_id").eq("incident_id", incidentId),
    sb.from("victims").select("victim_id").eq("incident_id", incidentId),
  ]);
  return [
    ...new Set([
      ...((mem ?? []) as { victim_id: string }[]).map((m) => m.victim_id),
      ...((vic ?? []) as { victim_id: string }[]).map((m) => m.victim_id),
    ]),
  ];
}

/** Counts shown in the delete-confirm dialog. Read-only. */
export async function previewPurge(incidentId: string): Promise<PurgeCounts> {
  const sb = getSupabase();
  const ids = await linkedVictimIds(incidentId);
  const [{ count: msgCount }, { count: memCount }, { count: disCount }] = await Promise.all([
    ids.length > 0
      ? sb.from("messages").select("message_id", { count: "exact", head: true }).in("victim_id", ids)
      : Promise.resolve({ count: 0 }),
    sb.from("incident_members").select("victim_id", { count: "exact", head: true }).eq("incident_id", incidentId),
    sb.from("dispatches").select("dispatch_id", { count: "exact", head: true }).eq("incident_id", incidentId),
  ]);
  return { victims: ids.length, messages: msgCount ?? 0, members: memCount ?? 0, dispatches: disCount ?? 0, teams_freed: 0 };
}

/**
 * Atomic purge via the delete_incident_cascade RPC: one transaction,
 * all-or-nothing. Either everything is deleted or nothing is.
 */
export async function purgeIncident(incidentId: string): Promise<PurgeCounts> {
  const sb = getSupabase();
  const { data, error } = await sb.rpc("delete_incident_cascade", { p_incident_id: incidentId });
  if (error) throw error;
  return data as PurgeCounts;
}
