// Faithful TypeScript mirror of the live Supabase schema (project hohtqhfvoeudftaalyqm).
// victims has NO severity column: severity derives from messages.ai_severity.

export type VictimStatus = "ACTIVE" | "RESCUED" | "SAFE" | "UNKNOWN";
export type MessageType = "SOS" | "BROADCAST" | "PRIVATE" | "RESCUE_DISPATCH";
export type Severity = "CRITICAL" | "MODERATE" | "LOW";
export type MessageStatus = "NEW" | "READ" | "ACKNOWLEDGED" | "DELIVERED";
export type IncidentStatus =
  | "OPEN"
  | "TRIAGED"
  | "RESCUE_DISPATCHED"
  | "RESCUE_EN_ROUTE"
  | "ON_SCENE"
  | "RESOLVED";
export type TeamStatus = "AVAILABLE" | "EN_ROUTE" | "ON_SITE" | "BUSY" | "OFFLINE";
export type BlockageStatus = "BLOCKED" | "REOPENED";
export type DispatchStatus =
  | "CREATED"
  | "QUEUED"
  | "SENT_TO_GATEWAY"
  | "RELAYED"
  | "DELIVERED"
  | "DELIVERY_UNCONFIRMED";
export type ResourceType = "AMBULANCE" | "RESCUE_TEAM" | "MEDICAL_TEAM" | "SHELTER";

export interface Victim {
  victim_id: string;
  first_seen: string | null;
  last_seen: string | null;
  latest_latitude: number | null;
  latest_longitude: number | null;
  status: VictimStatus;
  created_at: string;
  updated_at: string;
  incident_id: string | null;
  device_id: string | null;
  hop_count: number | null;
}

export interface SosMessage {
  message_id: string;
  victim_id: string | null;
  origin_device_id: string;
  gateway_device_id: string;
  message_type: MessageType;
  created_at: string;
  latitude: number | null;
  longitude: number | null;
  text: string | null;
  ttl: number | null;
  hop_count: number | null;
  ai_severity: Severity | null;
  ai_summary: string | null;
  status: MessageStatus;
  received_at: string;
  destination_device_id: string | null;
}

export interface Incident {
  incident_id: string;
  title: string;
  incident_type: string;
  latitude: number;
  longitude: number;
  radius: number;
  victim_count: number;
  critical_count: number;
  moderate_count: number;
  low_count: number;
  status: IncidentStatus;
  created_at: string;
  updated_at: string;
}

export interface IncidentMember {
  incident_id: string;
  victim_id: string;
  confidence: number;
  linked_at: string;
}

export interface RescueTeam {
  team_id: string;
  name: string;
  latitude: number;
  longitude: number;
  status: TeamStatus;
  capacity: number;
  specialization: string;
  assigned_incident_id: string | null;
  vehicle_type: string;
  updated_at: string;
}

export interface RoadBlockage {
  blockage_id: string;
  road_id: string;
  road_name: string;
  latitude: number;
  longitude: number;
  reason: string;
  severity: Severity;
  status: BlockageStatus;
  created_at: string;
}

export interface ResourceRow {
  resource_id: string;
  resource_type: ResourceType;
  name: string;
  quantity: number;
  available: number;
  deployed: number;
  location: string;
  status: string;
  updated_at: string;
}

export interface Dispatch {
  dispatch_id: string;
  incident_id: string;
  team_id: string;
  status: DispatchStatus;
  route: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  victim_id: string | null;
}

export interface GatewayUpload {
  upload_id: string;
  gateway_device_id: string;
  received_at: string;
  message_count: number;
  accepted_count: number;
  duplicate_count: number;
  failed_count: number;
}

export type SuggestionAction = "CREATE_NEW" | "MERGE_EXISTING";
export type SuggestionStatus = "PENDING" | "ACCEPTED" | "REJECTED" | "SUPERSEDED";

export interface IncidentSuggestion {
  suggestion_id: string;
  action: SuggestionAction;
  target_incident_id: string | null;
  suggested_title: string;
  suggested_incident_type: string;
  confidence_score: number;
  justification: string;
  victim_ids: string[];
  source_message_ids: string[];
  status: SuggestionStatus;
  created_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
}

/** Victim + derived latest-message severity (victims table stores no severity). */
export interface VictimView extends Victim {
  severity: Severity | null;
  ai_summary: string | null;
}

export type ConnectionState = "LIVE" | "CONNECTING" | "RECONNECTING" | "OFFLINE" | "STALE";
export type Freshness = "LIVE" | "RECENT" | "STALE" | "UNKNOWN";
