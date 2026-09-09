"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { LeafletHost } from "@/components/leaflet-map";
import { useAegis } from "@/components/providers";
import { Degraded, Empty, FreshBadge, IncidentLink, SeverityBadge, VictimLink, shortId } from "@/components/ui";
import { aggregateH3, type HeatCell } from "@/lib/geo";
import type { Incident, VictimView } from "@/types/database";

type TimeKey = "1h" | "6h" | "24h" | "all";

const TIME_MS: Record<TimeKey, number> = { "1h": 36e5, "6h": 6 * 36e5, "24h": 24 * 36e5, all: Infinity };

function useDebounced<T>(v: T, ms = 300): T {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

function HeatmapInner() {
  const { sos, victims, incidents, teams, blockages, backendError, refresh } = useAegis();
  const params = useSearchParams();
  const [sev, setSev] = useState<Set<string>>(new Set(["CRITICAL", "MODERATE", "LOW"]));
  const [time, setTime] = useState<TimeKey>("24h");
  const [victimStatus, setVictimStatus] = useState("ALL");
  const [incidentStatus, setIncidentStatus] = useState("ALL");
  const [teamStatus, setTeamStatus] = useState("ALL");
  const [showBlock, setShowBlock] = useState(true);
  const [showVictims, setShowVictims] = useState(true);
  const [showHeat, setShowHeat] = useState(true);
  const [query, setQuery] = useState("");
  const dq = useDebounced(query);
  const [bounds, setBounds] = useState<{ n: number; s: number; e: number; w: number } | null>(null);
  const [selCell, setSelCell] = useState<HeatCell | null>(null);
  const [selVictim, setSelVictim] = useState<VictimView | null>(null);
  const [selIncident, setSelIncident] = useState<Incident | null>(null);
  const mapRef = useRef<import("leaflet").Map | null>(null);
  const leafRef = useRef<typeof import("leaflet") | null>(null);

  const victimById = useMemo(() => new Map(victims.map((v) => [v.victim_id, v])), [victims]);

  const filteredSos = useMemo(() => {
    const cutoff = Date.now() - TIME_MS[time];
    return sos.filter(
      (m) =>
        m.created_at >= new Date(cutoff).toISOString() &&
        (!m.ai_severity || sev.has(m.ai_severity)) &&
        (!dq || (m.victim_id ?? "").toLowerCase().includes(dq.toLowerCase())),
    );
  }, [sos, time, sev, dq]);

  const visibleVictims = useMemo(() => {
    let list = victims;
    if (victimStatus !== "ALL") list = list.filter((v) => v.status === victimStatus);
    if (sev.size < 3) list = list.filter((v) => !v.severity || sev.has(v.severity));
    if (dq) list = list.filter((v) => v.victim_id.toLowerCase().includes(dq.toLowerCase()));
    if (bounds)
      list = list.filter(
        (v) =>
          v.latest_latitude != null &&
          v.latest_latitude <= bounds.n &&
          v.latest_latitude >= bounds.s &&
          v.latest_longitude! <= bounds.e &&
          v.latest_longitude! >= bounds.w,
      );
    return list.slice(0, 500); // viewport culling + cap: no per-message DOM nodes
  }, [victims, victimStatus, sev, dq, bounds]);

  const visibleIncidents = useMemo(
    () => (incidentStatus === "ALL" ? incidents : incidents.filter((i) => i.status === incidentStatus)),
    [incidents, incidentStatus],
  );
  const visibleTeams = useMemo(
    () => (teamStatus === "ALL" ? teams : teams.filter((t) => t.status === teamStatus)),
    [teams, teamStatus],
  );

  const cells = useMemo(
    () => aggregateH3(filteredSos, new Map(victims.map((v) => [v.victim_id, v.incident_id]))),
    [filteredSos, victims],
  );

  // Deep links: /heatmap?victim= /heatmap?incident=
  useEffect(() => {
    const vid = params.get("victim");
    const iid = params.get("incident");
    if (vid && victimById.has(vid)) {
      const v = victimById.get(vid)!;
      setSelVictim(v);
      if (v.latest_latitude != null && mapRef.current)
        mapRef.current.setView([v.latest_latitude, v.latest_longitude!], 16);
    }
    if (iid) {
      const inc = incidents.find((i) => i.incident_id === iid);
      if (inc) setSelIncident(inc);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const draw = (map: import("leaflet").Map, L: typeof import("leaflet")) => {
    mapRef.current = map;
    leafRef.current = L;
    map.on("moveend", () => {
      const b = map.getBounds();
      setBounds({ n: b.getNorth(), s: b.getSouth(), e: b.getEast(), w: b.getWest() });
    });
    const b = map.getBounds();
    setBounds({ n: b.getNorth(), s: b.getSouth(), e: b.getEast(), w: b.getWest() });
  };

  // Redraw layers when data/filters change (single layer group, no DOM per message)
  useEffect(() => {
    const map = mapRef.current;
    const L = leafRef.current;
    if (!map || !L) return;
    const g = L.layerGroup().addTo(map);
    if (showHeat)
      for (const c of cells) {
        const fill = c.critical > 0 ? "#ef4444" : c.moderate > 0 ? "#f59e0b" : "#22c55e";
        L.polygon(c.polygon as [number, number][], {
          color: fill,
          weight: 1,
          fillColor: fill,
          fillOpacity: c.critical > 0 ? 0.45 : 0.3,
        })
          .on("click", () => {
            setSelCell(c);
            setSelVictim(null);
            setSelIncident(null);
          })
          .addTo(g);
      }
    if (showVictims)
      for (const v of visibleVictims) {
        if (v.latest_latitude == null || v.latest_longitude == null) continue;
        const color = v.severity === "CRITICAL" ? "#ef4444" : v.severity === "MODERATE" ? "#f59e0b" : "#22c55e";
        L.circleMarker([v.latest_latitude, v.latest_longitude], {
          radius: v.severity === "CRITICAL" ? 8 : 5,
          color,
          weight: 2,
          fillColor: color,
          fillOpacity: 0.7,
        })
          .on("click", () => {
            setSelVictim(v);
            setSelCell(null);
            setSelIncident(null);
          })
          .bindTooltip(`${shortId(v.victim_id)} ${v.severity ?? ""}`)
          .addTo(g);
      }
    for (const i of visibleIncidents) {
      L.circle([i.latitude, i.longitude], {
        radius: i.radius || 80,
        color: "#38bdf8",
        weight: 1,
        dashArray: "4 4",
        fillOpacity: 0.05,
      }).addTo(g);
      L.marker([i.latitude, i.longitude], {
        icon: L.divIcon({
          className: "",
          html: `<div style="background:#38bdf8;color:#000;font-size:10px;font-weight:900;border-radius:4px;padding:1px 4px">INC</div>`,
        }),
      })
        .on("click", () => {
          setSelIncident(i);
          setSelCell(null);
          setSelVictim(null);
        })
        .bindTooltip(i.title)
        .addTo(g);
    }
    for (const t of visibleTeams) {
      L.marker([t.latitude, t.longitude], {
        icon: L.divIcon({
          className: "",
          html: `<div title="${t.name}" style="font-size:16px">🚑</div>`,
          iconSize: [16, 16],
        }),
      })
        .bindTooltip(`${t.name} (${t.status})`)
        .addTo(g);
    }
    if (showBlock)
      for (const bl of blockages) {
        L.marker([bl.latitude, bl.longitude], {
          icon: L.divIcon({
            className: "",
            html: `<div title="${bl.road_name}" style="color:#ef4444;font-weight:900;font-size:16px;text-shadow:0 0 4px #000">✕</div>`,
            iconSize: [16, 16],
          }),
        })
          .bindTooltip(`BLOCKED: ${bl.road_name}`)
          .addTo(g);
      }
    return () => {
      map.removeLayer(g);
    };
  }, [cells, visibleVictims, visibleIncidents, visibleTeams, blockages, showHeat, showVictims, showBlock]);

  const toggleSev = (s: string) =>
    setSev((prev) => {
      const n = new Set(prev);
      if (n.has(s)) n.delete(s);
      else n.add(s);
      return n;
    });

  const uniqVictims = new Set(filteredSos.map((m) => m.victim_id).filter(Boolean)).size;

  return (
    <div className="flex flex-col gap-3 lg:flex-row">
      <div className="w-full shrink-0 space-y-3 lg:w-64">
        <div className="rounded border border-ops-line bg-ops-panel p-3 text-sm">
          <p className="mb-2 font-bold">FILTERS</p>
          <p className="text-xs text-ops-dim">Severity</p>
          {(["CRITICAL", "MODERATE", "LOW"] as const).map((s) => (
            <label key={s} className="flex items-center gap-2 py-0.5 text-xs">
              <input type="checkbox" checked={sev.has(s)} onChange={() => toggleSev(s)} /> {s}
            </label>
          ))}
          <p className="mt-2 text-xs text-ops-dim">Time</p>
          <select value={time} onChange={(e) => setTime(e.target.value as TimeKey)} className="w-full rounded bg-ops-bg p-1 text-xs">
            <option value="1h">Last hour</option>
            <option value="6h">Last 6 hours</option>
            <option value="24h">Last 24 hours</option>
            <option value="all">All time</option>
          </select>
          <p className="mt-2 text-xs text-ops-dim">Victim status</p>
          <select value={victimStatus} onChange={(e) => setVictimStatus(e.target.value)} className="w-full rounded bg-ops-bg p-1 text-xs">
            {["ALL", "ACTIVE", "RESCUED", "SAFE", "UNKNOWN"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <p className="mt-2 text-xs text-ops-dim">Incident status</p>
          <select value={incidentStatus} onChange={(e) => setIncidentStatus(e.target.value)} className="w-full rounded bg-ops-bg p-1 text-xs">
            {["ALL", "OPEN", "TRIAGED", "RESCUE_DISPATCHED", "RESCUE_EN_ROUTE", "ON_SCENE", "RESOLVED"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <p className="mt-2 text-xs text-ops-dim">Team status</p>
          <select value={teamStatus} onChange={(e) => setTeamStatus(e.target.value)} className="w-full rounded bg-ops-bg p-1 text-xs">
            {["ALL", "AVAILABLE", "EN_ROUTE", "ON_SITE", "BUSY", "OFFLINE"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter victim id…"
            className="mt-2 w-full rounded bg-ops-bg p-1 text-xs"
          />
          <div className="mt-2 space-y-0.5 text-xs">
            <label className="flex gap-2"><input type="checkbox" checked={showHeat} onChange={() => setShowHeat(!showHeat)} /> Heat layer</label>
            <label className="flex gap-2"><input type="checkbox" checked={showVictims} onChange={() => setShowVictims(!showVictims)} /> Victims</label>
            <label className="flex gap-2"><input type="checkbox" checked={showBlock} onChange={() => setShowBlock(!showBlock)} /> Blocked roads</label>
          </div>
        </div>
        <div className="rounded border border-ops-line bg-ops-panel p-3 text-xs">
          <p>SOS reports <b className="float-right">{filteredSos.length}</b></p>
          <p>Unique victims <b className="float-right">{uniqVictims}</b></p>
          <p>H3 cells <b className="float-right">{cells.length}</b></p>
          <p>Incidents <b className="float-right">{visibleIncidents.length}</b></p>
        </div>
      </div>

      <div className="min-w-0 flex-1">
        {backendError ? (
          <Degraded title="BACKEND CONNECTION LOST" hint={backendError} onRetry={() => void refresh()} />
        ) : (
          <LeafletHost onReady={draw} />
        )}
      </div>

      <div className="w-full shrink-0 space-y-3 lg:w-72">
        {selCell && <CellPanel cell={cellForPanel(selCell, victimById)} onClose={() => setSelCell(null)} />}
        {selVictim && <VictimPanel v={selVictim} onClose={() => setSelVictim(null)} />}
        {selIncident && <IncidentPanel i={selIncident} onClose={() => setSelIncident(null)} />}
        {!selCell && !selVictim && !selIncident && (
          <Empty title="Select a heat cell, victim, or incident" hint="Click the map to inspect an area." />
        )}
      </div>
    </div>
  );
}

function cellForPanel(c: HeatCell, victimById: Map<string, VictimView>) {
  const vs = [...c.victims].map((id) => victimById.get(id)).filter(Boolean) as VictimView[];
  return { c, vs };
}

function priorityOf(c: HeatCell): string {
  if (c.critical >= 3 || c.sos >= 10) return "VERY HIGH";
  if (c.critical >= 1 || c.sos >= 5) return "HIGH";
  return "MODERATE";
}

function CellPanel({ cell: { c, vs }, onClose }: { cell: { c: HeatCell; vs: VictimView[] }; onClose: () => void }) {
  return (
    <div className="rounded border border-ops-line bg-ops-panel p-3 text-sm">
      <div className="flex items-center justify-between">
        <p className="font-bold">AREA SUMMARY</p>
        <button onClick={onClose} className="text-ops-dim">✕</button>
      </div>
      <div className="mt-2 space-y-1 text-xs">
        <p>SOS reports <b className="float-right">{c.sos}</b></p>
        <p>Unique victims <b className="float-right">{c.victims.size}</b></p>
        <p>Critical <b className="float-right text-red-400">{c.critical}</b></p>
        <p>Moderate <b className="float-right text-amber-400">{c.moderate}</b></p>
        <p>Low <b className="float-right text-green-400">{c.low}</b></p>
        <p>Possible incidents <b className="float-right">{c.incidentIds.size}</b></p>
        <p>Oldest <b className="float-right">{c.oldest?.slice(11, 16) ?? "—"}</b></p>
        <p>Newest <b className="float-right">{c.newest?.slice(11, 16) ?? "—"}</b></p>
        <p>Priority <b className="float-right text-red-300">{priorityOf(c)}</b></p>
      </div>
      <div className="mt-2 space-y-1">
        {vs.slice(0, 8).map((v) => (
          <div key={v.victim_id} className="flex items-center justify-between text-xs">
            <VictimLink id={v.victim_id} />
            <SeverityBadge severity={v.severity} />
          </div>
        ))}
        {[...c.incidentIds].slice(0, 4).map((id) => (
          <div key={id} className="text-xs"><IncidentLink id={id} /></div>
        ))}
      </div>
    </div>
  );
}

function VictimPanel({ v, onClose }: { v: VictimView; onClose: () => void }) {
  return (
    <div className="rounded border border-ops-line bg-ops-panel p-3 text-sm">
      <div className="flex items-center justify-between">
        <p className="font-bold">VICTIM {shortId(v.victim_id)}</p>
        <button onClick={onClose} className="text-ops-dim">✕</button>
      </div>
      <div className="mt-1"><SeverityBadge severity={v.severity} /> <span className="ml-2 text-xs">{v.status}</span></div>
      <div className="mt-1"><FreshBadge lastSeen={v.last_seen} /></div>
      <p className="mt-2 text-xs text-ops-dim">{v.ai_summary ?? "No AI summary"}</p>
      <div className="mt-2">
        <VictimLink id={v.victim_id}>OPEN VICTIM INTELLIGENCE →</VictimLink>
      </div>
    </div>
  );
}

function IncidentPanel({ i, onClose }: { i: Incident; onClose: () => void }) {
  return (
    <div className="rounded border border-ops-line bg-ops-panel p-3 text-sm">
      <div className="flex items-center justify-between">
        <p className="font-bold">{i.title}</p>
        <button onClick={onClose} className="text-ops-dim">✕</button>
      </div>
      <p className="text-xs text-ops-dim">{i.status} · {i.victim_count} victims ({i.critical_count}C/{i.moderate_count}M/{i.low_count}L)</p>
      <div className="mt-2">
        <IncidentLink id={i.incident_id}>OPEN INCIDENT MANAGEMENT →</IncidentLink>
      </div>
    </div>
  );
}

export default function HeatmapPage() {
  return (
    <Suspense fallback={<Empty title="Loading heat map…" />}>
      <HeatmapInner />
    </Suspense>
  );
}
