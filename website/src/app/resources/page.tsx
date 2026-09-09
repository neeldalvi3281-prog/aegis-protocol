"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAegis } from "@/components/providers";
import { Degraded, Empty } from "@/components/ui";
import { getSupabase } from "@/lib/supabase/client";
import { allocate, fleetOverview } from "@/lib/geo";
import { ageLabel } from "@/lib/freshness";
import { TeamManager } from "@/components/team-manager";

function ResourcesInner() {
  const { incidents, teams, resources, dispatches, backendError, refresh } = useAegis();
  const params = useSearchParams();
  const [selId, setSelId] = useState<string | null>(params.get("incident") ?? incidents.find((i) => i.status !== "RESOLVED")?.incident_id ?? null);
  const [teamPick, setTeamPick] = useState<string>("");
  const [verdict, setVerdict] = useState<"idle" | "approved" | "rejected">("idle");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [eta, setEta] = useState<{ min: number; km: number } | null>(null);
  const [etaState, setEtaState] = useState<"idle" | "loading" | "unavailable">("idle");

  const sel = incidents.find((i) => i.incident_id === selId) ?? null;
  // ponytail: one pure allocate() covers status→capability→capacity→transit + 50/30/20 score
  const alloc = useMemo(() => (sel ? allocate(sel, teams) : null), [sel, teams]);
  const ranked = alloc?.ranked ?? [];
  const best = ranked[0] ?? null;
  const selDispatches = useMemo(() => (sel ? dispatches.filter((d) => d.incident_id === sel.incident_id) : []), [dispatches, sel]);
  const selTeams = useMemo(() => (sel ? teams.filter((t) => t.assigned_incident_id === sel.incident_id) : []), [teams, sel]);
  const fleet = useMemo(() => fleetOverview(teams), [teams]);
  const shelter = resources.find((r) => r.resource_type === "SHELTER") ?? null;
  const elapsed = sel ? Math.max(0, Math.round((Date.now() - new Date(sel.created_at).getTime()) / 60000)) : 0;

  // Resource shortage from resources table (DB truth, never fabricated).
  const ambulanceRow = resources.find((r) => r.resource_type === "AMBULANCE");
  const requiredAmb = sel ? Math.min(3, Math.ceil(sel.critical_count / 2)) : 0;
  const shortage = ambulanceRow && requiredAmb > ambulanceRow.available
    ? { required: requiredAmb, available: ambulanceRow.available, shortage: requiredAmb - ambulanceRow.available }
    : null;

  // Transit: single ORS call for the top pick only (quota-safe); haversine otherwise.
  useEffect(() => {
    if (!sel || !best) {
      setEta(null);
      setEtaState("idle");
      return;
    }
    let cancelled = false;
    setEta(null);
    setEtaState("loading");
    fetch("/api/route", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        start: { latitude: best.team.latitude, longitude: best.team.longitude },
        destination: { latitude: sel.latitude, longitude: sel.longitude },
      }),
    })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (cancelled) return;
        if (!r.ok || !j.duration_s || !j.distance_m) setEtaState("unavailable");
        else {
          setEta({ min: Math.round(j.duration_s / 60), km: Math.round((j.distance_m / 1000) * 10) / 10 });
          setEtaState("idle");
        }
      })
      .catch(() => {
        if (!cancelled) setEtaState("unavailable");
      });
    return () => {
      cancelled = true;
    };
  }, [sel?.incident_id, best?.team.team_id]); // eslint-disable-line react-hooks/exhaustive-deps

  const approve = async (teamId: string) => {
    if (!sel || !teamId) return;
    setBusy(true);
    setNotice("");
    try {
      const sb = getSupabase();
      // Concurrent-dispatch protection: re-read + guarded write, never overwrite.
      const { data: cur, error: e0 } = await sb.from("rescue_teams").select("status,assigned_incident_id").eq("team_id", teamId).single();
      if (e0) throw e0;
      const row = cur as { status: string; assigned_incident_id: string | null };
      if (row.status !== "AVAILABLE" || (row.assigned_incident_id && row.assigned_incident_id !== sel.incident_id)) {
        throw new Error("TEAM NO LONGER AVAILABLE — recommendation is stale. Please recalculate.");
      }
      const { error: e1 } = await sb.from("dispatches").insert({ incident_id: sel.incident_id, team_id: teamId, status: "CREATED" });
      if (e1) throw e1;
      // Non-blocking hospital notification — fire-and-forget so the operator UI never waits on SMTP.
      {
        const dispatchedTeam = teams.find((t) => t.team_id === teamId);
        void fetch("/api/notify-hospital", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            incident: {
              incident_id: sel.incident_id,
              incident_type: sel.incident_type,
              victim_count: sel.victim_count,
              critical_count: sel.critical_count,
              moderate_count: sel.moderate_count,
              low_count: sel.low_count,
            },
            teamName: dispatchedTeam?.name ?? teamId,
            type: dispatchedTeam
              ? `${dispatchedTeam.vehicle_type} — ${dispatchedTeam.specialization}`
              : "Rescue unit",
          }),
        }).catch(() => {});
      }
      const { data: upd, error: e2 } = await sb
        .from("rescue_teams")
        .update({ assigned_incident_id: sel.incident_id, status: "EN_ROUTE" })
        .eq("team_id", teamId)
        .eq("status", "AVAILABLE")
        .select("team_id");
      if (e2) throw e2;
      if (!upd || (upd as unknown[]).length === 0) throw new Error("TEAM NO LONGER AVAILABLE — another operator assigned it first.");
      const { error: e3 } = await sb.from("incidents").update({ status: "RESCUE_DISPATCHED" }).eq("incident_id", sel.incident_id);
      if (e3) throw e3;
      setVerdict("approved");
      setNotice("Dispatch created — team assigned, incident RESCUE_DISPATCHED.");
      await refresh();
    } catch (e) {
      setNotice(`Approval failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <h1 className="text-lg font-black">RESOURCE ALLOCATION</h1>
      {backendError && <Degraded title="BACKEND CONNECTION LOST" hint={backendError} onRetry={() => void refresh()} />}

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {fleet.map((b) => (
          <div key={b.key} className="rounded border border-ops-line bg-ops-panel p-2 text-xs">
            <p className="font-bold">{b.key} <span className="ml-1 rounded bg-green-500/20 px-1 text-[10px] text-green-300">LIVE</span></p>
            <p className="truncate text-ops-dim" title={b.units.join(", ")}>{b.units.slice(0, 3).join(" · ")}{b.units.length > 3 ? ` +${b.units.length - 3} more` : ""}</p>
            <p>Total <b>{b.total}</b> · Avail <b className={b.available === 0 ? "text-red-400" : "text-green-400"}>{b.available}</b> · Deployed <b>{b.deployed}</b>{b.offline > 0 ? <span className="text-ops-dim"> · Off {b.offline}</span> : null}</p>
            <p className="text-ops-dim">from rescue teams{b.freshest ? ` · upd ${ageLabel(b.freshest)}` : ""}</p>
          </div>
        ))}
        {shelter ? (
          <div className="rounded border border-ops-line bg-ops-panel p-2 text-xs">
            <p className="font-bold">SHELTER <span className="ml-1 rounded bg-amber-500/20 px-1 text-[10px] text-amber-300">STATIC</span></p>
            <p className="text-ops-dim">{shelter.name} · {shelter.location}</p>
            <p>Total <b>{shelter.quantity}</b> · Avail <b>{shelter.available}</b> · Deployed <b>{shelter.deployed}</b></p>
            <p className="text-ops-dim">seed inventory — no live feed</p>
          </div>
        ) : (
          <Empty title="No shelter inventory" hint="No SHELTER row in resources." />
        )}
      </div>

      <div className="flex flex-col gap-3 lg:flex-row">
        <div className="min-w-0 flex-1 rounded border border-ops-line bg-ops-panel p-3 text-sm">
          <p className="mb-1 font-bold">INCIDENT DEMAND</p>
          <select value={selId ?? ""} onChange={(e) => { setSelId(e.target.value); setVerdict("idle"); setTeamPick(""); }} className="w-full rounded bg-ops-bg p-1 text-xs">
            {incidents.filter((i) => i.status !== "RESOLVED").map((i) => (
              <option key={i.incident_id} value={i.incident_id}>{i.title} — {i.victim_count} victims</option>
            ))}
          </select>
          {sel && (
            <div className="mt-2 grid grid-cols-2 gap-1 text-xs">
              <span className="text-ops-dim">Victims</span><span>{sel.victim_count} ({sel.critical_count}C/{sel.moderate_count}M/{sel.low_count}L)</span>
              <span className="text-ops-dim">Active dispatches</span><span>{selDispatches.length}</span>
              <span className="text-ops-dim">Assigned teams</span><span>{selTeams.map((t) => t.name).join(", ") || "none"}</span>
              <span className="text-ops-dim">Elapsed</span><span>{elapsed} min since creation</span>
            </div>
          )}
          {shortage && (
            <p className="mt-2 rounded border border-amber-500/50 bg-amber-500/10 p-2 text-xs font-bold text-amber-300">
              ⚠ AMBULANCE SHORTAGE — Required: {shortage.required} · Available: {shortage.available} · Shortage: {shortage.shortage}
            </p>
          )}
          {alloc?.capacityShortage && (
            <p className="mt-1 text-xs text-amber-300">No AVAILABLE team meets capacity {alloc.required} — best-effort ranking shown.</p>
          )}
        </div>

        <div className="w-full shrink-0 lg:w-96">
          {!sel || !alloc ? (
            <Empty title="Select an incident" />
          ) : (
            <div className="rounded border border-ops-line bg-ops-panel p-3 text-sm">
              <p className="font-black">RECOMMENDED RESPONSE <span className="ml-1 rounded bg-amber-500/20 px-1 text-[10px] text-amber-300">ADVISORY — HUMAN APPROVAL REQUIRED</span></p>
              {!best ? (
                <p className="mt-2 font-bold text-red-300">No AVAILABLE rescue teams — resource shortage. Resolve the shortage before dispatch.</p>
              ) : (
                <>
                  <p className="mt-2 font-bold">{best.team.name} <span className="text-xs font-normal text-ops-dim">· {best.team.specialization} · score {best.total}</span></p>
                  <p className="text-xs text-ops-dim">
                    ETA: {eta ? `${eta.min} min` : etaState === "loading" ? "…" : "unavailable"} · Distance: {eta ? `${eta.km} km` : `${((best.distanceM ?? 0) / 1000).toFixed(1)} km straight-line`}
                  </p>
                  {etaState === "unavailable" && <p className="text-[11px] text-ops-dim">Transit ranking unavailable — straight-line distance shown, exact route on Routing page.</p>}
                  <div className="mt-1 text-xs">
                    <p className="font-bold">WHY?</p>
                    {best.reasons.map((r) => <p key={r}>✓ {r}</p>)}
                    <p className="text-ops-dim">Score: capability {best.capability} + capacity {best.capacity} + transit {best.transit} (weights 50/30/20)</p>
                  </div>
                </>
              )}
              <label className="mt-2 block text-xs text-ops-dim">Team (modify if needed)</label>
              <select value={teamPick || best?.team.team_id || ""} onChange={(e) => setTeamPick(e.target.value)} className="w-full rounded bg-ops-bg p-1 text-xs">
                <option value="" disabled>select team…</option>
                {ranked.map(({ team, distanceM, total }) => (
                  <option key={team.team_id} value={team.team_id}>
                    {team.name} — {team.status}{(distanceM != null) ? ` — ${(distanceM / 1000).toFixed(1)}km` : ""} — cap {team.capacity} — {total}
                  </option>
                ))}
              </select>
              <div className="mt-2 flex gap-2 text-xs">
                <button disabled={busy || verdict === "approved" || !(teamPick || best)} onClick={() => void approve(teamPick || best?.team.team_id || "")} className="rounded bg-green-600 px-3 py-1 font-bold disabled:opacity-40">
                  APPROVE & DISPATCH
                </button>
                <button onClick={() => { setVerdict("rejected"); setNotice("Recommendation rejected — nothing dispatched."); }} className="rounded border border-ops-line px-3 py-1">
                  REJECT
                </button>
              </div>
              {verdict === "rejected" && <p className="mt-1 text-xs text-ops-dim">Rejected — pick another team above or leave idle.</p>}
              {notice && <p className="mt-1 text-xs text-ops-dim">{notice}</p>}
              <div className="mt-2 text-xs">
                <p className="font-bold">RANKING (deterministic, available only)</p>
                {ranked.slice(0, 6).map(({ team, capability, capacity, transit, total }) => (
                  <p key={team.team_id} className="py-0.5"><b>{team.name}</b> <span className="text-ops-dim">— {capability}/{capacity}/{transit} = {total}</span></p>
                ))}
              </div>
            </div>
          )}
          <TeamManager />
        </div>
      </div>
    </div>
  );
}

export default function ResourcesPage() {
  return (
    <Suspense fallback={<Empty title="Loading resources…" />}>
      <ResourcesInner />
    </Suspense>
  );
}
