"use client";

import { useEffect, useRef, useState } from "react";
import { LeafletHost } from "./leaflet-map";
import { useAegis } from "./providers";
import { getSupabase } from "@/lib/supabase/client";
import type { TeamStatus } from "@/types/database";

const VEHICLES = ["Ambulance", "Fire Truck", "Rescue Van", "Medical Team"];
const STATUSES: TeamStatus[] = ["AVAILABLE", "EN_ROUTE", "ON_SITE", "BUSY", "OFFLINE"];
const STATUS_RANK: Record<TeamStatus, number> = { AVAILABLE: 0, EN_ROUTE: 1, ON_SITE: 2, BUSY: 3, OFFLINE: 4 };

/** Team Manager: add new rescue resources + flip team availability. */
export function TeamManager() {
  const { teams, refresh } = useAegis();
  const [name, setName] = useState("");
  const [vehicle, setVehicle] = useState(VEHICLES[2]);
  const [specialization, setSpecialization] = useState("");
  const [capacity, setCapacity] = useState("6");
  const [status, setStatus] = useState<TeamStatus>("AVAILABLE");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [latTxt, setLatTxt] = useState("");
  const [lngTxt, setLngTxt] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const mapRef = useRef<import("leaflet").Map | null>(null);
  const leafRef = useRef<typeof import("leaflet") | null>(null);

  const draw = (map: import("leaflet").Map, L: typeof import("leaflet")) => {
    mapRef.current = map;
    leafRef.current = L;
    map.on("click", (e: import("leaflet").LeafletMouseEvent) => {
      const c = { lat: +e.latlng.lat.toFixed(5), lng: +e.latlng.lng.toFixed(5) };
      setCoords(c);
      setLatTxt(String(c.lat));
      setLngTxt(String(c.lng));
    });
  };

  useEffect(() => {
    const map = mapRef.current;
    const L = leafRef.current;
    if (!map || !L) return;
    const g = L.layerGroup().addTo(map);
    for (const t of teams) {
      L.circleMarker([t.latitude, t.longitude], {
        radius: 4,
        color: t.status === "AVAILABLE" ? "#22c55e" : "#f59e0b",
        weight: 1,
        fillOpacity: 0.6,
      })
        .bindTooltip(`${t.name} (${t.status})`)
        .addTo(g);
    }
    if (coords) {
      L.marker([coords.lat, coords.lng], {
        icon: L.divIcon({ className: "", html: `<div style="font-size:18px">📍</div>`, iconSize: [18, 18] }),
      }).addTo(g);
      map.setView([coords.lat, coords.lng], Math.max(map.getZoom(), 14));
    }
    return () => {
      map.removeLayer(g);
    };
  }, [teams, coords]);

  const addTeam = async () => {
    const lat = Number(latTxt);
    const lng = Number(lngTxt);
    if (!name.trim()) {
      setNotice("Give the team a name first.");
      return;
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      setNotice("Click the map (or type coordinates) to place the team.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const sb = getSupabase();
      const { error } = await sb.from("rescue_teams").insert({
        name: name.trim(),
        latitude: lat,
        longitude: lng,
        status,
        capacity: Math.max(1, Math.floor(Number(capacity) || 6)),
        specialization: specialization.trim() || "General Rescue",
        vehicle_type: vehicle,
      });
      if (error) throw error;
      setName("");
      setSpecialization("");
      setCoords(null);
      setLatTxt("");
      setLngTxt("");
      setNotice("Team added — live in ranking, fleet, and maps.");
      await refresh();
    } catch (e) {
      setNotice(`Add failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  const flipStatus = async (teamId: string, s: TeamStatus) => {
    setBusy(true);
    try {
      const sb = getSupabase();
      const patch: { status: TeamStatus; assigned_incident_id?: null } =
        s === "AVAILABLE" ? { status: s, assigned_incident_id: null } : { status: s };
      const { error } = await sb.from("rescue_teams").update(patch).eq("team_id", teamId);
      if (error) throw error;
      await refresh();
    } catch (e) {
      setNotice(`Status change failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  const roster = [...teams].sort(
    (a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || a.name.localeCompare(b.name),
  );

  return (
    <div className="rounded border border-ops-line bg-ops-panel p-3 text-sm">
      <p className="font-black">TEAM MANAGER</p>

      <p className="mb-1 mt-2 text-xs font-bold text-ops-dim">ADD RESCUE TEAM</p>
      <LeafletHost onReady={draw} className="h-56 w-full rounded border border-ops-line" />
      <p className="mt-1 text-[11px] text-ops-dim">Click the map to place the team, or type coordinates.</p>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Team name (required)" className="mt-1 w-full rounded bg-ops-bg p-1 text-xs" />
      <div className="mt-1 grid grid-cols-2 gap-1 text-xs">
        <select value={vehicle} onChange={(e) => setVehicle(e.target.value)} className="rounded bg-ops-bg p-1">
          {VEHICLES.map((v) => <option key={v}>{v}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value as TeamStatus)} className="rounded bg-ops-bg p-1">
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
        <input value={specialization} onChange={(e) => setSpecialization(e.target.value)} placeholder="Specialization" className="rounded bg-ops-bg p-1" />
        <input value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="Capacity" inputMode="numeric" className="rounded bg-ops-bg p-1" />
        <input value={latTxt} onChange={(e) => setLatTxt(e.target.value)} placeholder="Latitude" inputMode="decimal" className="rounded bg-ops-bg p-1" />
        <input value={lngTxt} onChange={(e) => setLngTxt(e.target.value)} placeholder="Longitude" inputMode="decimal" className="rounded bg-ops-bg p-1" />
      </div>
      <button onClick={() => void addTeam()} disabled={busy} className="mt-2 w-full rounded bg-sky-600 py-1 font-bold disabled:opacity-40">
        {busy ? "ADDING…" : "ADD TEAM"}
      </button>

      <p className="mb-1 mt-3 text-xs font-bold text-ops-dim">AVAILABILITY ({roster.length})</p>
      <div className="max-h-64 space-y-1 overflow-y-auto text-xs">
        {roster.map((t) => (
          <div key={t.team_id} className="flex items-center gap-2 rounded bg-ops-bg p-1.5">
            <span className="min-w-0 flex-1 truncate"><b>{t.name}</b> <span className="text-ops-dim">· {t.vehicle_type}</span></span>
            <select
              value={t.status}
              disabled={busy}
              onChange={(e) => void flipStatus(t.team_id, e.target.value as TeamStatus)}
              className="shrink-0 rounded bg-ops-panel p-0.5 font-bold disabled:opacity-40"
            >
              {STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
        ))}
        {roster.length === 0 && <p className="text-ops-dim">No teams yet.</p>}
      </div>
      {notice && <p className="mt-1 text-xs text-ops-dim">{notice}</p>}
      <p className="mt-1 text-[11px] text-ops-dim">Setting a team AVAILABLE also clears its incident assignment.</p>
    </div>
  );
}
