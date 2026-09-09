"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { subscribeTables, type TableName } from "@/lib/realtime/subscribe";
import { withSeverity } from "@/lib/queries";
import {
  getActiveRoadBlockages,
  getAllVictims,
  getAvailableRescueTeams,
  getDispatches,
  getGatewayHealth,
  getIncidents,
  getRecentSosMessages,
  getRescueSignals,
  getResources,
} from "@/lib/queries";
import type {
  ConnectionState,
  Dispatch,
  GatewayUpload,
  Incident,
  IncidentMember,
  IncidentSuggestion,
  RescueTeam,
  ResourceRow,
  RoadBlockage,
  SosMessage,
  Victim,
  VictimView,
} from "@/types/database";

export interface CriticalAlert {
  id: string;
  victimId: string | null;
  text: string;
  at: string;
}

interface AegisState {
  victims: VictimView[];
  sos: SosMessage[];
  signals: SosMessage[];
  incidents: Incident[];
  members: IncidentMember[];
  suggestions: IncidentSuggestion[];
  teams: RescueTeam[];
  blockages: RoadBlockage[];
  resources: ResourceRow[];
  dispatches: Dispatch[];
  uploads: GatewayUpload[];
  activeGateways: number;
  gatewayFreshest: string | null;
  connection: ConnectionState;
  backendError: string | null;
  lastUpdate: string | null;
  alerts: CriticalAlert[];
  dismissAlert: (id: string) => void;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AegisState | null>(null);

const ID_KEY: Record<string, string> = {
  messages: "message_id",
  victims: "victim_id",
  incidents: "incident_id",
  incident_suggestions: "suggestion_id",
  rescue_teams: "team_id",
  dispatches: "dispatch_id",
  road_blockages: "blockage_id",
  resources: "resource_id",
  gateway_uploads: "upload_id",
};

function merge<T>(list: T[], event: string, row: T, key: string, cap: number): T[] {
  const rec = (r: T) => (r as Record<string, unknown>)[key];
  const id = rec(row);
  if (event === "DELETE") return list.filter((r) => rec(r) !== id);
  const i = list.findIndex((r) => rec(r) !== undefined && rec(r) === id);
  if (i >= 0) {
    const next = list.slice();
    next[i] = row;
    return next;
  }
  return [row, ...list].slice(0, cap);
}

export function AegisProvider({ children }: { children: React.ReactNode }) {
  const [victimsBase, setVictimsBase] = useState<Victim[]>([]);
  const [sos, setSos] = useState<SosMessage[]>([]);
  const [signals, setSignals] = useState<SosMessage[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [members, setMembers] = useState<IncidentMember[]>([]);
  const [suggestions, setSuggestions] = useState<IncidentSuggestion[]>([]);
  const [teams, setTeams] = useState<RescueTeam[]>([]);
  const [blockages, setBlockages] = useState<RoadBlockage[]>([]);
  const [resources, setResources] = useState<ResourceRow[]>([]);
  const [dispatches, setDispatches] = useState<Dispatch[]>([]);
  const [uploads, setUploads] = useState<GatewayUpload[]>([]);
  const [activeGateways, setActiveGateways] = useState(0);
  const [gatewayFreshest, setGatewayFreshest] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionState>("CONNECTING");
  const [backendError, setBackendError] = useState<string | null>(null);
  const [lastUpdate, setLastUpdate] = useState<string | null>(null);
  const [alerts, setAlerts] = useState<CriticalAlert[]>([]);
  const mountedAt = useRef(new Date().toISOString());

  const refresh = useCallback(async () => {
    try {
      const [v, s, sig, inc, t, b, r, d, gw] = await Promise.all([
        getAllVictims(),
        getRecentSosMessages(),
        getRescueSignals(),
        getIncidents(),
        getAvailableRescueTeams(),
        getActiveRoadBlockages(),
        getResources(),
        getDispatches(),
        getGatewayHealth(),
      ]);
      const sb = getSupabase();
      const { data: mem } = await sb.from("incident_members").select("*").limit(2000);
      const { data: sug } = await sb
        .from("incident_suggestions")
        .select("*")
        .eq("status", "PENDING")
        .order("created_at", { ascending: false })
        .limit(50);
      setVictimsBase(v);
      setSos(s);
      setSignals(sig);
      setIncidents(inc);
      setMembers((mem ?? []) as IncidentMember[]);
      setSuggestions((sug ?? []) as IncidentSuggestion[]);
      setTeams(t);
      setBlockages(b);
      setResources(r);
      setDispatches(d);
      setUploads(gw.uploads);
      setActiveGateways(gw.activeGateways);
      setGatewayFreshest(gw.freshest);
      setBackendError(null);
      setLastUpdate(new Date().toISOString());
    } catch (e) {
      setBackendError(e instanceof Error ? e.message : "Backend unreachable");
      setConnection((c) => (c === "LIVE" ? "STALE" : "OFFLINE"));
    }
  }, []);

  useEffect(() => {
    void refresh();
    let unsub: (() => void) | undefined;
    try {
      const sb = getSupabase();
      unsub = subscribeTables(
      sb,
      (table: TableName, event, row) => {
        setLastUpdate(new Date().toISOString());
        if (table === "messages") {
          const m = row as unknown as SosMessage;
          if (m.message_type === "SOS") {
            setSos((prev) => merge(prev, event, m, ID_KEY.messages, 1500));
            if (
              event === "INSERT" &&
              m.ai_severity === "CRITICAL" &&
              m.created_at >= mountedAt.current
            ) {
              setAlerts((prev) =>
                [{ id: m.message_id, victimId: m.victim_id, text: m.text ?? "Critical SOS received", at: m.created_at }, ...prev].slice(0, 5),
              );
            }
          } else if (m.message_type === "RESCUE_DISPATCH") {
            setSignals((prev) => merge(prev, event, m, ID_KEY.messages, 200));
          }
        }         else if (table === "victims") setVictimsBase((prev) => merge(prev, event, row as unknown as Victim, ID_KEY.victims, 600));
        else if (table === "incidents") setIncidents((prev) => merge(prev, event, row as unknown as Incident, ID_KEY.incidents, 300));
        else if (table === "incident_suggestions") {
          const s = row as unknown as IncidentSuggestion;
          setSuggestions((prev) => {
            const next = merge(prev, event, s, ID_KEY.incident_suggestions, 100);
            return next.filter((x) => x.status === "PENDING");
          });
        }
        else if (table === "rescue_teams") setTeams((prev) => merge(prev, event, row as unknown as RescueTeam, ID_KEY.rescue_teams, 100));
        else if (table === "dispatches") setDispatches((prev) => merge(prev, event, row as unknown as Dispatch, ID_KEY.dispatches, 300));
        else if (table === "road_blockages") {
          const b = row as unknown as RoadBlockage;
          setBlockages((prev) => {
            const next = merge(prev, event, b, ID_KEY.road_blockages, 200);
            return next.filter((x) => x.status === "BLOCKED");
          });
        } else if (table === "resources") setResources((prev) => merge(prev, event, row as unknown as ResourceRow, ID_KEY.resources, 100));
        else if (table === "incident_members" || table === "gateway_uploads") void refresh();
      },
      setConnection,
    );
    } catch (e) {
      // Missing/unreachable backend must degrade, never white-screen.
      setBackendError(e instanceof Error ? e.message : "Backend unreachable");
      setConnection("OFFLINE");
    }
    return () => {
      unsub?.();
    };
  }, [refresh]);

  // Severity derives from the latest SOS per victim (victims table stores none),
  // so it stays correct as the live message stream updates.
  const victims = useMemo(() => withSeverity(victimsBase, sos), [victimsBase, sos]);

  const dismissAlert = useCallback(
    (id: string) => setAlerts((prev) => prev.filter((a) => a.id !== id)),
    [],
  );

  const value: AegisState = {
    victims,
    sos,
    signals,
    incidents,
    members,
    suggestions,
    teams,
    blockages,
    resources,
    dispatches,
    uploads,
    activeGateways,
    gatewayFreshest,
    connection,
    backendError,
    lastUpdate,
    alerts,
    dismissAlert,
    refresh,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAegis(): AegisState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAegis outside provider");
  return v;
}
