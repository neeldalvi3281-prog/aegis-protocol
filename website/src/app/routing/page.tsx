"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { LeafletHost } from "@/components/leaflet-map";
import { useAegis } from "@/components/providers";
import { Degraded, Empty } from "@/components/ui";
import { getSupabase } from "@/lib/supabase/client";
import { calcRoute, touchesBlockages, RoutingError, type RouteResult } from "@/lib/routing/ors";
import type { RoadBlockage, Severity } from "@/types/database";

type RoutingState = "idle" | "loading" | "ok" | "no-route" | "unavailable" | "rate-limit" | "config";

function RoutingInner() {
  const { incidents, teams, blockages, backendError, refresh } = useAegis();
  const params = useSearchParams();
  const [incidentId, setIncidentId] = useState(params.get("incident") ?? "");
  const [teamId, setTeamId] = useState("");
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [previous, setPrevious] = useState<RouteResult | null>(null);
  const [routingState, setRoutingState] = useState<RoutingState>("idle");
  const [routeError, setRouteError] = useState("");
  const [invalidated, setInvalidated] = useState(false);
  const [calcSig, setCalcSig] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState<{ lat: number; lng: number } | null>(null);
  const [roadName, setRoadName] = useState("");
  const [reason, setReason] = useState("");
  const [severity, setSeverity] = useState<Severity>("MODERATE");
  const mapRef = useRef<import("leaflet").Map | null>(null);
  const leafRef = useRef<typeof import("leaflet") | null>(null);
  const selRef = useRef({ incidentId, teamId, route, previous });
  selRef.current = { incidentId, teamId, route, previous };

  const incident = incidents.find((i) => i.incident_id === incidentId) ?? null;
  const team = teams.find((t) => t.team_id === teamId) ?? null;
  const blocked = useMemo(() => blockages.filter((b) => b.status === "BLOCKED"), [blockages]);
  const blockSig = useMemo(() => blocked.map((b) => b.blockage_id + b.status).sort().join("|"), [blocked]);

  const draw = (map: import("leaflet").Map, L: typeof import("leaflet")) => {
    mapRef.current = map;
    leafRef.current = L;
    map.on("click", (e: import("leaflet").LeafletMouseEvent) => setDraft({ lat: e.latlng.lat, lng: e.latlng.lng }));
  };

  // Road state changed under a live route → invalidate, prompt recalculation (no auto-spam).
  useEffect(() => {
    if (route && calcSig !== null && calcSig !== blockSig) setInvalidated(true);
  }, [blockSig, route, calcSig]);

  // Redraw base + selection + routes whenever they change
  useEffect(() => {
    const map = mapRef.current;
    const L = leafRef.current;
    if (!map || !L) return;
    const g = L.layerGroup().addTo(map);
    for (const b of blocked) {
      L.marker([b.latitude, b.longitude], {
        icon: L.divIcon({ className: "", html: `<div style="color:#ef4444;font-weight:900;font-size:16px;text-shadow:0 0 4px #000">✕</div>`, iconSize: [16, 16] }),
      }).bindTooltip(`BLOCKED: ${b.road_name}`).addTo(g);
    }
    const { incidentId: iid, teamId: tid, route: r, previous: p } = selRef.current;
    const inc = incidents.find((i) => i.incident_id === iid);
    const tm = teams.find((t) => t.team_id === tid);
    if (inc) {
      L.circle([inc.latitude, inc.longitude], { radius: inc.radius || 80, color: "#38bdf8", weight: 1, dashArray: "4 4", fillOpacity: 0.05 }).addTo(g);
      L.marker([inc.latitude, inc.longitude], { icon: L.divIcon({ className: "", html: `<div style="background:#38bdf8;border-radius:4px;padding:1px 4px;font-size:10px;font-weight:900">🔴 ${inc.title}</div>` }) }).addTo(g);
    }
    if (tm) {
      L.marker([tm.latitude, tm.longitude], { icon: L.divIcon({ className: "", html: `<div style="font-size:18px">🚑</div>`, iconSize: [18, 18] }) }).bindTooltip(tm.name).addTo(g);
    }
    if (p && inc && tm) {
      L.polyline(p.points, { color: "#64748b", weight: 3, dashArray: "6 6", opacity: 0.7 }).addTo(g);
    }
    if (r && inc && tm) {
      L.polyline(r.points, { color: "#22c55e", weight: 4 }).addTo(g);
      map.fitBounds(L.latLngBounds([[tm.latitude, tm.longitude], [inc.latitude, inc.longitude]]).pad(0.3));
    }
    return () => { map.removeLayer(g); };
  }, [blocked, incidents, teams, incidentId, teamId, route, previous]);

  const calculate = async () => {
    if (!incident || !team) return;
    setRoutingState("loading");
    setRouteError("");
    try {
      const r = await calcRoute(
        { lat: team.latitude, lng: team.longitude },
        { lat: incident.latitude, lng: incident.longitude },
      );
      r.avoided = blocked;
      if (route) setPrevious(route);
      setRoute(r);
      setCalcSig(blockSig);
      setInvalidated(false);
      setRoutingState("ok");
    } catch (e) {
      setRoute(null);
      if (e instanceof RoutingError) {
        if (e.code === "NO_ROUTE") {
          setRoutingState("no-route");
          setRouteError(e.message);
        } else if (e.code === "RATE_LIMIT") {
          setRoutingState("rate-limit");
          setRouteError("ROUTING API RATE LIMIT REACHED — wait a minute, then recalculate.");
        } else if (e.code === "CONFIG" || e.code === "NOT_CONFIGURED") {
          setRoutingState("config");
          setRouteError("ROUTING CONFIGURATION ERROR — alert an administrator, do not retry blindly.");
        } else {
          setRoutingState("unavailable");
          setRouteError("ROUTING SERVICE UNAVAILABLE — no route, distance, or ETA invented.");
        }
      } else {
        setRoutingState("unavailable");
        setRouteError("ROUTING OFFLINE — check internet, then recalculate.");
      }
    }
  };

  const persistDispatch = async (withRoute: boolean) => {
    if (!incident || !team) return;
    setBusy(true);
    setNotice("");
    try {
      const sb = getSupabase();
      const { error: e1 } = await sb.from("dispatches").insert({
        incident_id: incident.incident_id,
        team_id: team.team_id,
        status: "CREATED",
        route: withRoute && route ? route.payload : null,
      });
      if (e1) throw e1;
      const { error: e2 } = await sb.from("rescue_teams").update({ assigned_incident_id: incident.incident_id, status: "EN_ROUTE" }).eq("team_id", team.team_id);
      if (e2) throw e2;
      const { error: e3 } = await sb.from("incidents").update({ status: "RESCUE_DISPATCHED" }).eq("incident_id", incident.incident_id);
      if (e3) throw e3;
      setNotice(withRoute ? "Dispatch created with route." : "Manual dispatch created (no route — navigation manual).");
      await refresh();
    } catch (e) {
      setNotice(`Dispatch failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  const saveBlockage = async () => {
    if (!draft || !roadName) return;
    setBusy(true);
    try {
      const sb = getSupabase();
      const { error } = await sb.from("road_blockages").insert({
        road_id: roadName.toLowerCase().replace(/\s+/g, "-"),
        road_name: roadName,
        latitude: draft.lat,
        longitude: draft.lng,
        reason: reason || "Operator reported",
        severity,
        status: "BLOCKED",
      });
      if (error) throw error;
      setDraft(null);
      setRoadName("");
      setReason("");
      setNotice("ROAD STATUS CHANGED — current route may no longer be valid. Press RECALCULATE.");
      await refresh();
    } catch (e) {
      setNotice(`Block failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  const reopen = async (b: RoadBlockage) => {
    setBusy(true);
    try {
      const sb = getSupabase();
      const { error } = await sb.from("road_blockages").update({ status: "REOPENED" }).eq("blockage_id", b.blockage_id);
      if (error) throw error;
      setNotice("ROAD STATUS CHANGED — current route may no longer be valid. Press RECALCULATE.");
      await refresh();
    } catch (e) {
      setNotice(`Reopen failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  const prevHit = previous ? touchesBlockages(previous.points, blocked).length : 0;

  return (
    <div className="flex flex-col gap-3 lg:flex-row">
      <div className="w-full shrink-0 space-y-3 lg:w-80">
        <div className="rounded border border-ops-line bg-ops-panel p-3 text-sm">
          <p className="mb-1 font-bold">ROUTE INPUTS</p>
          <label className="text-xs text-ops-dim">Incident</label>
          <select value={incidentId} onChange={(e) => { setIncidentId(e.target.value); setRoute(null); setPrevious(null); setRoutingState("idle"); setInvalidated(false); }} className="mb-2 w-full rounded bg-ops-bg p-1 text-xs">
            <option value="" disabled>select incident…</option>
            {incidents.filter((i) => i.status !== "RESOLVED").map((i) => (
              <option key={i.incident_id} value={i.incident_id}>{i.title}</option>
            ))}
          </select>
          <label className="text-xs text-ops-dim">Rescue team / vehicle</label>
          <select value={teamId} onChange={(e) => { setTeamId(e.target.value); setRoute(null); setPrevious(null); setRoutingState("idle"); setInvalidated(false); }} className="w-full rounded bg-ops-bg p-1 text-xs">
            <option value="" disabled>select team…</option>
            {teams.map((t) => (
              <option key={t.team_id} value={t.team_id}>{t.name} — {t.status} ({t.vehicle_type})</option>
            ))}
          </select>
          <button onClick={() => void calculate()} disabled={!incident || !team || routingState === "loading"} className="mt-2 w-full rounded bg-sky-600 py-1 font-bold disabled:opacity-40">
            {routingState === "loading" ? "CALCULATING…" : invalidated ? "RECALCULATE" : "CALCULATE ROUTE"}
          </button>
        </div>

        <div className="rounded border border-ops-line bg-ops-panel p-3 text-sm">
          <p className="font-bold">ROUTE</p>
          {routingState === "idle" && <p className="text-xs text-ops-dim">Select incident + team, then calculate.</p>}
          {routingState === "loading" && <p className="text-xs">Contacting OpenRouteService…</p>}
          {invalidated && routingState === "ok" && route && (
            <div className="mt-1 rounded border border-amber-500/50 bg-amber-500/10 p-2 text-xs">
              <p className="font-bold text-amber-300">ROAD STATUS CHANGED</p>
              <p className="text-ops-dim">Current route may no longer be valid.</p>
              <button onClick={() => void calculate()} className="mt-1 rounded bg-sky-600 px-2 py-1 font-bold disabled:opacity-40">RECALCULATE</button>
            </div>
          )}
          {(routingState === "unavailable" || routingState === "config" || routingState === "rate-limit") && (
            <div className="text-xs">
              <p className="font-bold text-amber-300">
                {routingState === "config" ? "ROUTING CONFIGURATION ERROR" : routingState === "rate-limit" ? "ROUTING API RATE LIMIT REACHED" : "ROUTING SERVICE UNAVAILABLE"}
              </p>
              <p className="text-ops-dim">{routeError} Manual navigation required — you may still dispatch.</p>
              <button disabled={busy || !incident || !team} onClick={() => void persistDispatch(false)} className="mt-2 rounded border border-ops-line px-2 py-1 disabled:opacity-40">
                MANUAL DISPATCH (NO ROUTE)
              </button>
            </div>
          )}
          {routingState === "no-route" && (
            <div className="text-xs">
              <p className="font-bold text-red-300">NO SAFE ROUTE FOUND</p>
              <p className="text-ops-dim">The selected incident may currently be inaccessible by road.</p>
              <button disabled={busy || !incident || !team} onClick={() => void persistDispatch(false)} className="mt-2 rounded border border-ops-line px-2 py-1 disabled:opacity-40">
                MANUAL DISPATCH
              </button>
            </div>
          )}
          {routingState === "ok" && route && (
            <div className="text-xs">
              <p>Distance <b>{(route.distanceM / 1000).toFixed(1)} km</b></p>
              <p>ETA <b>{Math.round(route.etaS / 60)} min</b></p>
              <p>Blocked areas avoided <b>{route.avoided.length}</b></p>
              <p className="text-ops-dim">Generated {route.generatedAt.slice(11, 19)} · OpenRouteService</p>
              {previous && (
                <div className="mt-1 rounded bg-ops-bg p-1.5">
                  <p className="font-bold">PREVIOUS ROUTE — <span className={prevHit > 0 ? "text-red-400" : "text-ops-dim"}>{prevHit > 0 ? "INVALID" : "SUPERSEDED"}</span></p>
                  <p>Distance {(previous.distanceM / 1000).toFixed(1)} km · ETA {Math.round(previous.etaS / 60)} min</p>
                  <p className="text-ops-dim">NEW ROUTE — Distance {(route.distanceM / 1000).toFixed(1)} km · ETA {Math.round(route.etaS / 60)} min · Status AVAILABLE</p>
                </div>
              )}
              <button disabled={busy} onClick={() => void persistDispatch(true)} className="mt-2 w-full rounded bg-green-600 py-1 font-bold disabled:opacity-40">
                APPROVE & CREATE DISPATCH
              </button>
            </div>
          )}
          {notice && <p className="mt-1 text-xs text-ops-dim">{notice}</p>}
        </div>

        <div className="rounded border border-ops-line bg-ops-panel p-3 text-sm">
          <p className="font-bold">ROAD BLOCKAGES ({blocked.length})</p>
          <p className="text-[11px] text-ops-dim">Click the map to place a new blockage, then:</p>
          {draft && (
            <div className="mt-1 space-y-1 text-xs">
              <p className="font-mono">{draft.lat.toFixed(5)}, {draft.lng.toFixed(5)}</p>
              <input value={roadName} onChange={(e) => setRoadName(e.target.value)} placeholder="Road name" className="w-full rounded bg-ops-bg p-1" />
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" className="w-full rounded bg-ops-bg p-1" />
              <select value={severity} onChange={(e) => setSeverity(e.target.value as Severity)} className="w-full rounded bg-ops-bg p-1">
                {(["CRITICAL", "MODERATE", "LOW"] as Severity[]).map((s) => <option key={s}>{s}</option>)}
              </select>
              <button disabled={busy || !roadName} onClick={() => void saveBlockage()} className="rounded bg-red-600 px-2 py-1 font-bold disabled:opacity-40">MARK ROAD BLOCKED</button>
            </div>
          )}
          <div className="mt-1 max-h-40 space-y-1 overflow-y-auto text-xs">
            {blocked.map((b) => (
              <div key={b.blockage_id} className="flex items-center gap-2">
                <span>✕ {b.road_name} <span className="text-ops-dim">({b.severity})</span></span>
                <button disabled={busy} onClick={() => void reopen(b)} className="ml-auto rounded border border-ops-line px-1.5 disabled:opacity-40">REOPEN</button>
              </div>
            ))}
            {blocked.length === 0 && <p className="text-ops-dim">No active blockages.</p>}
          </div>
        </div>
      </div>

      <div className="min-w-0 flex-1">
        {backendError ? <Degraded title="BACKEND CONNECTION LOST" hint={backendError} onRetry={() => void refresh()} /> : <LeafletHost onReady={draw} />}
      </div>
    </div>
  );
}

export default function RoutingPage() {
  return (
    <Suspense fallback={<Empty title="Loading routing…" />}>
      <RoutingInner />
    </Suspense>
  );
}
