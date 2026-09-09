import { config } from "@/lib/config";
import { getSupabase } from "@/lib/supabase/client";
import { victimComparator } from "@/lib/geo";
import type {
  Dispatch,
  GatewayUpload,
  Incident,
  IncidentMember,
  RescueTeam,
  ResourceRow,
  RoadBlockage,
  SosMessage,
  Victim,
  VictimView,
} from "@/types/database";

const VICTIM_COLS =
  "victim_id,first_seen,last_seen,latest_latitude,latest_longitude,status,created_at,updated_at,incident_id,device_id,hop_count";
const MSG_COLS =
  "message_id,victim_id,origin_device_id,gateway_device_id,message_type,created_at,latitude,longitude,text,ttl,hop_count,ai_severity,ai_summary,status,received_at,destination_device_id";

/** Attach latest SOS severity/summary to victims (victims table stores no severity). */
export function withSeverity(victims: Victim[], messages: SosMessage[]): VictimView[] {
  const latest = new Map<string, SosMessage>();
  for (const m of messages) {
    if (!m.victim_id) continue;
    const cur = latest.get(m.victim_id);
    if (!cur || m.created_at > cur.created_at) latest.set(m.victim_id, m);
  }
  return victims.map((v) => {
    const m = latest.get(v.victim_id);
    return { ...v, severity: m?.ai_severity ?? null, ai_summary: m?.ai_summary ?? null };
  });
}

export async function getActiveVictims(): Promise<Victim[]> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from("victims")
    .select(VICTIM_COLS)
    .eq("status", "ACTIVE")
    .order("last_seen", { ascending: true, nullsFirst: false })
    .limit(config.victimLimit);
  if (error) throw error;
  return data as Victim[];
}

export async function getAllVictims(): Promise<Victim[]> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from("victims")
    .select(VICTIM_COLS)
    .order("updated_at", { ascending: false })
    .limit(config.victimLimit);
  if (error) throw error;
  return data as Victim[];
}

/** Sorted victim views: critical → active → longest-waiting → recent. */
export async function getCriticalVictims(): Promise<VictimView[]> {
  const [victims, messages] = await Promise.all([getAllVictims(), getRecentSosMessages()]);
  return withSeverity(victims, messages).sort(victimComparator);
}

export async function getRecentSosMessages(limit = config.sosLimit): Promise<SosMessage[]> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from("messages")
    .select(MSG_COLS)
    .eq("message_type", "SOS")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as SosMessage[];
}

export async function getVictimTimeline(victimId: string): Promise<SosMessage[]> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from("messages")
    .select(MSG_COLS)
    .eq("victim_id", victimId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as SosMessage[];
}

export async function getIncidents(): Promise<Incident[]> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from("incidents")
    .select("*")
    .order("updated_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as Incident[];
}

export async function getIncidentDetails(incidentId: string): Promise<Incident | null> {
  const sb = getSupabase();
  const { data, error } = await sb.from("incidents").select("*").eq("incident_id", incidentId).single();
  if (error) throw error;
  return data as Incident;
}

/** Batched member + victim read: no N+1 per-member fetches. */
export async function getIncidentMembers(
  incidentId: string,
): Promise<{ members: IncidentMember[]; victims: Victim[] }> {
  const sb = getSupabase();
  const { data: members, error } = await sb
    .from("incident_members")
    .select("*")
    .eq("incident_id", incidentId);
  if (error) throw error;
  const ids = (members ?? []).map((m) => (m as IncidentMember).victim_id);
  let victims: Victim[] = [];
  if (ids.length > 0) {
    const { data: v, error: e2 } = await sb.from("victims").select(VICTIM_COLS).in("victim_id", ids);
    if (e2) throw e2;
    victims = (v ?? []) as Victim[];
  }
  return { members: (members ?? []) as IncidentMember[], victims };
}

export async function getAvailableRescueTeams(): Promise<RescueTeam[]> {
  const sb = getSupabase();
  const { data, error } = await sb.from("rescue_teams").select("*").order("updated_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as RescueTeam[];
}

export async function getResources(): Promise<ResourceRow[]> {
  const sb = getSupabase();
  const { data, error } = await sb.from("resources").select("*").order("resource_type");
  if (error) throw error;
  return (data ?? []) as ResourceRow[];
}

export async function getActiveRoadBlockages(): Promise<RoadBlockage[]> {
  const sb = getSupabase();
  const { data, error } = await sb.from("road_blockages").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as RoadBlockage[]).filter((b) => b.status === "BLOCKED");
}

export async function getAllRoadBlockages(): Promise<RoadBlockage[]> {
  const sb = getSupabase();
  const { data, error } = await sb.from("road_blockages").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as RoadBlockage[];
}

export async function getDispatches(incidentId?: string): Promise<Dispatch[]> {
  const sb = getSupabase();
  let q = sb.from("dispatches").select("*").order("created_at", { ascending: false }).limit(200);
  if (incidentId) q = q.eq("incident_id", incidentId);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Dispatch[];
}

export async function getRescueSignals(victimId?: string, limit = 100): Promise<SosMessage[]> {
  const sb = getSupabase();
  let q = sb
    .from("messages")
    .select(MSG_COLS)
    .eq("message_type", "RESCUE_DISPATCH")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (victimId) q = q.eq("victim_id", victimId);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as SosMessage[];
}

export async function getGatewayHealth(): Promise<{
  uploads: GatewayUpload[];
  activeGateways: number;
  freshest: string | null;
}> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from("gateway_uploads")
    .select("*")
    .order("received_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  const uploads = (data ?? []) as GatewayUpload[];
  return {
    uploads,
    activeGateways: new Set(uploads.map((u) => u.gateway_device_id)).size,
    freshest: uploads[0]?.received_at ?? null,
  };
}
