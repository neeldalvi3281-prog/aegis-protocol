import type { SupabaseClient } from "@supabase/supabase-js";
import type { ConnectionState } from "@/types/database";

const TABLES = [
  "messages",
  "victims",
  "incidents",
  "incident_members",
  "incident_suggestions",
  "rescue_teams",
  "dispatches",
  "road_blockages",
  "resources",
] as const;

export type TableName = (typeof TABLES)[number];

/**
 * One channel per operational table. Targeted row merges happen in the
 * provider; this helper only owns subscribe/unsubscribe + connection state.
 */
export function subscribeTables(
  sb: SupabaseClient,
  onRow: (table: TableName, event: string, row: Record<string, unknown>) => void,
  onState: (s: ConnectionState) => void,
): () => void {
  onState("CONNECTING");
  let settled = 0;
  let failed = false;
  const channels = TABLES.map((table) =>
    sb
      .channel(`aegis:${table}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        (payload) =>
          onRow(table, payload.eventType, (payload.new ?? payload.old ?? {}) as Record<string, unknown>),
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          settled += 1;
          if (settled === TABLES.length && !failed) onState("LIVE");
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          failed = true;
          onState("RECONNECTING");
        } else if (status === "CLOSED") {
          onState("OFFLINE");
        }
      }),
  );
  return () => {
    channels.forEach((c) => void sb.removeChannel(c));
  };
}
