"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAegis } from "@/components/providers";
import { Degraded, Empty, IncidentLink, SeverityBadge, VictimLink, shortId } from "@/components/ui";
import {
  acceptSuggestionAt,
  createIncident,
  linkVictim,
  previewPurge,
  purgeIncident,
  setIncidentStatus,
  setSuggestionStatus,
  unlinkVictim,
  type PurgeCounts,
} from "@/lib/incidents";
import { confidenceLabel, haversineM, suggestGroups } from "@/lib/geo";
import { config } from "@/lib/config";
import type { IncidentStatus, IncidentSuggestion } from "@/types/database";

const LIFECYCLE: IncidentStatus[] = ["OPEN", "TRIAGED", "RESCUE_DISPATCHED", "RESCUE_EN_ROUTE", "ON_SCENE", "RESOLVED"];
const TYPES = ["BUILDING_COLLAPSE", "FIRE", "MEDICAL", "ROAD_ACCIDENT", "FLOOD", "EARTHQUAKE", "UNKNOWN"];

interface Sitrep {
  text: string | null;
  count: number;
  updatedAt: string | null;
  loading: boolean;
  error: string | null;
}

function IncidentsInner() {
  const { victims, sos, incidents, members, suggestions, teams, dispatches, blockages, backendError, refresh } = useAegis();
  const params = useSearchParams();
  const [selId, setSelId] = useState<string | null>(params.get("incident") ?? incidents[0]?.incident_id ?? null);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [preview, setPreview] = useState<PurgeCounts | null>(null);
  const [analyzing, setAnalyzing] = useState("");
  const [editTitle, setEditTitle] = useState<Record<string, string>>({});
  const [editType, setEditType] = useState<Record<string, string>>({});
  const [sitrep, setSitrep] = useState<Sitrep>({ text: null, count: 0, updatedAt: null, loading: false, error: null });

  const sel = incidents.find((i) => i.incident_id === selId) ?? incidents[0] ?? null;
  const selMembers = useMemo(
    () => (sel ? members.filter((m) => m.incident_id === sel.incident_id) : []),
    [members, sel],
  );
  const selVictims = useMemo(() => {
    const ids = new Set(selMembers.map((m) => m.victim_id));
    return victims.filter((v) => ids.has(v.victim_id));
  }, [selMembers, victims]);
  const selTeams = useMemo(
    () => (sel ? teams.filter((t) => t.assigned_incident_id === sel.incident_id) : []),
    [teams, sel],
  );
  const selDispatches = useMemo(
    () => (sel ? dispatches.filter((d) => d.incident_id === sel.incident_id) : []),
    [dispatches, sel],
  );
  const nearBlocked = useMemo(() => {
    if (!sel) return [];
    return blockages
      .map((b) => ({ b, d: haversineM(sel.latitude, sel.longitude, b.latitude, b.longitude) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 3);
  }, [blockages, sel]);

  // Deterministic candidate search: 80m + 15min window (PRD §5.4), AI only titles.
  const suggestions2 = useMemo(
    () =>
      suggestGroups(victims, config.clusterRadiusM, config.clusterWindowMin / 60).filter(
        (g) => !dismissed.has(g.victimIds.join(",")),
      ),
    [victims, dismissed],
  );

  // SITREP: one request per incident open + manual refresh (never per-message).
  useEffect(() => {
    if (!sel) return;
    let cancelled = false;
    setSitrep({ text: null, count: 0, updatedAt: null, loading: true, error: null });
    fetch("/api/incident-sitrep", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ incident_id: sel.incident_id }),
    })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (cancelled) return;
        if (!r.ok) setSitrep({ text: null, count: 0, updatedAt: null, loading: false, error: (j.message as string) ?? "SITREP failed" });
        else if (!j.sitrep) setSitrep({ text: null, count: 0, updatedAt: null, loading: false, error: "No SOS linked yet" });
        else setSitrep({ text: j.sitrep, count: j.messageCount ?? 0, updatedAt: j.updatedAt ?? null, loading: false, error: null });
      })
      .catch(() => {
        if (!cancelled) setSitrep({ text: null, count: 0, updatedAt: null, loading: false, error: "SITREP unreachable" });
      });
    return () => {
      cancelled = true;
    };
  }, [sel?.incident_id]);

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setNotice("");
    try {
      await fn();
      await refresh();
      setNotice(`${label} done`);
    } catch (e) {
      setNotice(`${label} failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy("");
    }
  }

  const openConfirm = async (incidentId: string) => {
    setConfirmId(incidentId);
    setPreview(null);
    try {
      setPreview(await previewPurge(incidentId));
    } catch {
      setPreview({ victims: -1, messages: -1, members: -1, dispatches: -1, teams_freed: -1 });
    }
  };

  const confirmPurge = async () => {
    if (!confirmId) return;
    const target = incidents.find((i) => i.incident_id === confirmId);
    setBusy("Deleting");
    setNotice("");
    try {
      const counts = await purgeIncident(confirmId);
      if (selId === confirmId) setSelId(null);
      setConfirmId(null);
      setPreview(null);
      await refresh();
      setNotice(`Deleted '${target?.title ?? confirmId}': ${counts.victims} victims, ${counts.messages} messages, ${counts.dispatches ?? 0} dispatches removed; ${counts.teams_freed ?? 0} team(s) freed.`);
    } catch (e) {
      // Atomic RPC: on failure nothing was deleted.
      setNotice(`Delete failed — nothing was removed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy("");
    }
  };
  const acceptSuggestion = (g: { victimIds: string[]; confidence: number; centerLat: number; centerLng: number }) =>
    run("Create incident", async () => {
      const id = await createIncident({
        title: newTitle || `INCIDENT — sector ${new Date().toISOString().slice(11, 16)}`,
        latitude: g.centerLat,
        longitude: g.centerLng,
      });
      for (const vid of g.victimIds) await linkVictim(id, vid, g.confidence);
      setDismissed((p) => new Set(p).add(g.victimIds.join(",")));
      setSelId(id);
      setNewTitle("");
    });

  const analyzeGroup = async (g: { victimIds: string[]; centerLat: number; centerLng: number }) => {
    const key = g.victimIds.join(",");
    setAnalyzing(key);
    setNotice("");
    try {
      const idSet = new Set(g.victimIds);
      const related = sos
        .filter((m) => m.victim_id && idSet.has(m.victim_id))
        .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
        .slice(0, config.sitrepMessages);
      const res = await fetch("/api/suggest-title", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          victim_ids: g.victimIds,
          texts: related.map((m) => m.text ?? "").filter(Boolean),
          center: { lat: g.centerLat, lng: g.centerLng },
          nearby_incidents: incidents.slice(0, 10).map((i) => ({ incident_id: i.incident_id, title: i.title, incident_type: i.incident_type })),
          source_message_ids: related.map((m) => m.message_id),
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((j.message as string) ?? "AI analysis failed");
      setDismissed((p) => new Set(p).add(key));
      await refresh();
      setNotice(`AI suggestion ready: ${j.suggested_title} (${Math.round((j.confidence_score ?? 0) * 100)}%)`);
    } catch (e) {
      setNotice(`AI analysis failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setAnalyzing("");
    }
  };

  const acceptAi = (s: IncidentSuggestion) =>
    run("Accept suggestion", async () => {
      const vics = victims.filter((v) => s.victim_ids.includes(v.victim_id));
      const lat = vics.length
        ? vics.reduce((a, v) => a + (v.latest_latitude ?? 0), 0) / vics.length
        : sel?.latitude ?? config.mapCenter.lat;
      const lng = vics.length
        ? vics.reduce((a, v) => a + (v.latest_longitude ?? 0), 0) / vics.length
        : sel?.longitude ?? config.mapCenter.lng;
      const id = await acceptSuggestionAt(
        s,
        { lat, lng },
        { title: editTitle[s.suggestion_id] || undefined, incidentType: editType[s.suggestion_id] || undefined },
      );
      setSelId(id);
    });

  const rejectAi = (s: IncidentSuggestion) =>
    run("Reject suggestion", () => setSuggestionStatus(s.suggestion_id, "REJECTED"));

  return (
    <div className="flex flex-col gap-3 lg:flex-row">
      <div className="min-w-0 flex-1">
        <h1 className="mb-2 text-lg font-black">INCIDENTS ({incidents.length})</h1>
        {backendError && <Degraded title="BACKEND CONNECTION LOST" hint={backendError} onRetry={() => void refresh()} />}
        {suggestions.length > 0 && (
          <div className="mb-2 rounded border border-sky-500/50 bg-sky-500/10 p-2 text-xs">
            <p className="font-bold text-sky-300">POSSIBLE INCIDENT — AI SUGGESTION (review required, never auto-created)</p>
            {suggestions.map((s) => (
              <div key={s.suggestion_id} className="mt-2 rounded bg-ops-bg p-2">
                <p className="font-bold">
                  {editTitle[s.suggestion_id] ?? s.suggested_title}{" "}
                  <span className="ml-1 rounded bg-white/10 px-1 text-[10px]">
                    {confidenceLabel(s.confidence_score)} {Math.round(s.confidence_score * 100)}%
                  </span>{" "}
                  <span className="text-[10px] text-ops-dim">{s.action === "MERGE_EXISTING" ? "MERGE" : "NEW"}</span>
                </p>
                <p className="mt-0.5 text-ops-dim">{s.justification}</p>
                <p className="mt-0.5">
                  Victims: {s.victim_ids.length} {s.victim_ids.slice(0, 5).map((id) => <VictimLink key={id} id={id} />)}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <input
                    value={editTitle[s.suggestion_id] ?? ""}
                    onChange={(e) => setEditTitle((p) => ({ ...p, [s.suggestion_id]: e.target.value }))}
                    placeholder="Edit title (optional)"
                    className="rounded bg-ops-panel p-1"
                  />
                  <select
                    value={editType[s.suggestion_id] ?? ""}
                    onChange={(e) => setEditType((p) => ({ ...p, [s.suggestion_id]: e.target.value }))}
                    className="rounded bg-ops-panel p-1"
                  >
                    <option value="">type: {s.suggested_incident_type}</option>
                    {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                  <button disabled={!!busy} onClick={() => void acceptAi(s)} className="rounded bg-green-600 px-2 py-0.5 font-bold disabled:opacity-40">ACCEPT</button>
                  <button disabled={!!busy} onClick={() => void rejectAi(s)} className="rounded border border-ops-line px-2 py-0.5 disabled:opacity-40">REJECT</button>
                </div>
              </div>
            ))}
          </div>
        )}
        {suggestions2.length > 0 && (
          <div className="mb-2 rounded border border-amber-500/50 bg-amber-500/10 p-2 text-xs">
            <p className="font-bold text-amber-300">SUGGESTED GROUPINGS (operator approval required — never auto-merged)</p>
            <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="New incident title (optional)" className="mt-1 w-full rounded bg-ops-bg p-1" />
            {suggestions2.map((g) => {
              const key = g.victimIds.join(",");
              return (
                <div key={key} className="mt-1 flex flex-wrap items-center gap-2">
                  <span>{g.victimIds.length} victims · confidence {g.confidence}</span>
                  {g.victimIds.slice(0, 5).map((id) => <VictimLink key={id} id={id} />)}
                  <button disabled={!!busy} onClick={() => void acceptSuggestion(g)} className="rounded border border-amber-500/50 px-2 py-0.5 disabled:opacity-40">ACCEPT → CREATE</button>
                  <button disabled={analyzing === key} onClick={() => void analyzeGroup(g)} className="rounded border border-sky-500/50 px-2 py-0.5 disabled:opacity-40">
                    {analyzing === key ? "ANALYZING…" : "AI TITLE"}
                  </button>
                  <button onClick={() => setDismissed((p) => new Set(p).add(key))} className="rounded border border-ops-line px-2 py-0.5">REJECT</button>
                </div>
              );
            })}
          </div>
        )}
        {incidents.length === 0 && <Empty title="No incidents yet" hint="Accept a suggested grouping or link victims to create one." />}
        <div className="space-y-1">
          {incidents.map((i) => (
            <div
              key={i.incident_id}
              onClick={() => setSelId(i.incident_id)}
              className={`flex w-full cursor-pointer items-center gap-3 rounded border p-2 text-left text-sm ${sel?.incident_id === i.incident_id ? "border-sky-500/60 bg-sky-500/10" : "border-ops-line bg-ops-panel"}`}
            >
              <span className="font-bold">{i.title}</span>
              <span className="text-xs">{i.status}</span>
              <span className="text-xs text-ops-dim">{i.victim_count} victims ({i.critical_count}C/{i.moderate_count}M/{i.low_count}L)</span>
              <span className="ml-auto text-[11px] text-ops-dim">{i.updated_at.slice(5, 16).replace("T", " ")}</span>
              <button
                disabled={!!busy}
                onClick={(e) => { e.stopPropagation(); void openConfirm(i.incident_id); }}
                className="shrink-0 rounded border border-red-500/60 px-2 py-0.5 text-xs font-bold text-red-400 disabled:opacity-40"
              >
                DELETE
              </button>
            </div>
          ))}
        </div>
        {confirmId && (
          <div className="mt-2 rounded border border-red-500/60 bg-red-500/10 p-3 text-sm">
            <p className="font-black text-red-300">
              DELETE '{incidents.find((x) => x.incident_id === confirmId)?.title ?? confirmId}' FOREVER?
            </p>
            {preview ? (
              preview.victims < 0 ? (
                <p className="mt-1 text-xs">Could not load counts — deletion still requires confirm.</p>
              ) : (
                <p className="mt-1 text-xs">
                  This permanently removes <b>{preview.victims} victims</b>, <b>{preview.messages} messages</b>, <b>{preview.dispatches} dispatches</b> and the incident itself. Assigned teams are detached and freed. Cannot be undone.
                </p>
              )
            ) : (
              <p className="mt-1 text-xs text-ops-dim">Loading counts…</p>
            )}
            <div className="mt-2 flex gap-2 text-xs">
              <button disabled={!!busy} onClick={() => void confirmPurge()} className="rounded bg-red-600 px-3 py-1 font-bold disabled:opacity-40">
                {busy ? "DELETING…" : "DELETE FOREVER"}
              </button>
              <button disabled={!!busy} onClick={() => { setConfirmId(null); setPreview(null); }} className="rounded border border-ops-line px-3 py-1 disabled:opacity-40">
                CANCEL
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="w-full shrink-0 lg:w-96">
        {!sel ? (
          <Empty title="Select an incident" />
        ) : (
          <div className="space-y-3 rounded border border-ops-line bg-ops-panel p-3 text-sm">
            <p className="font-black">{sel.title}</p>
            <p className="font-mono text-[11px] text-ops-dim">{sel.incident_id}</p>
            <div className="grid grid-cols-2 gap-1 text-xs">
              <span className="text-ops-dim">Type</span><span>{sel.incident_type}</span>
              <span className="text-ops-dim">Status</span><span className="font-bold">{sel.status}</span>
              <span className="text-ops-dim">Center</span><span>{sel.latitude.toFixed(4)}, {sel.longitude.toFixed(4)}</span>
              <span className="text-ops-dim">Radius</span><span>{sel.radius} m</span>
              <span className="text-ops-dim">Victims</span><span>{sel.victim_count} ({sel.critical_count}C/{sel.moderate_count}M/{sel.low_count}L)</span>
              <span className="text-ops-dim">Age</span><span>{sel.created_at.slice(0, 16).replace("T", " ")}</span>
            </div>
            <div className="rounded border border-ops-line bg-ops-bg p-2 text-xs">
              <p className="font-bold">AI TACTICAL SITREP <span className="ml-1 rounded bg-white/10 px-1 text-[10px]">ADVISORY</span></p>
              {sitrep.loading && <p className="mt-1 text-ops-dim">Analyzing latest reports…</p>}
              {!sitrep.loading && sitrep.error && (
                <p className="mt-1 text-amber-300">AI TACTICAL SITREP UNAVAILABLE — {sitrep.error}. Live counts above remain authoritative.</p>
              )}
              {!sitrep.loading && !sitrep.error && sitrep.text && (
                <>
                  <p className="mt-1 italic">{sitrep.text}</p>
                  <p className="mt-1 text-[11px] text-ops-dim">Based on {sitrep.count} recent reports{sitrep.updatedAt ? ` · Last updated ${sitrep.updatedAt.slice(11, 16)}` : ""}</p>
                </>
              )}
            </div>
            <div className="flex flex-wrap gap-1 text-xs">
              {LIFECYCLE.filter((s) => s !== sel.status).map((s) => (
                <button key={s} disabled={!!busy} onClick={() => void run("Status change", () => setIncidentStatus(sel.incident_id, s))} className="rounded border border-ops-line px-2 py-0.5 disabled:opacity-40">
                  → {s}
                </button>
              ))}
            </div>
            <div>
              <p className="mb-1 font-bold">MEMBERS ({selVictims.length})</p>
              {selVictims.map((v) => (
                <div key={v.victim_id} className="flex items-center gap-2 py-0.5 text-xs">
                  <VictimLink id={v.victim_id} />
                  <SeverityBadge severity={v.severity} />
                  <span className="text-ops-dim">{v.status}</span>
                  <button
                    disabled={!!busy}
                    onClick={() => void run("Unlink", () => unlinkVictim(sel.incident_id, v.victim_id))}
                    className="ml-auto rounded border border-ops-line px-1.5 disabled:opacity-40"
                  >
                    UNLINK
                  </button>
                </div>
              ))}
              {selVictims.length === 0 && <p className="text-xs text-ops-dim">No linked victims.</p>}
            </div>
            <div className="text-xs">
              <p className="font-bold">ASSIGNED TEAMS ({selTeams.length})</p>
              {selTeams.map((t) => <p key={t.team_id}>{t.name} · {t.status}</p>)}
              <p className="mt-1 font-bold">DISPATCHES ({selDispatches.length})</p>
              {selDispatches.map((d) => <p key={d.dispatch_id}>{shortId(d.dispatch_id)} · {d.status}</p>)}
              <p className="mt-1 font-bold">NEAREST BLOCKED ROADS</p>
              {nearBlocked.map(({ b, d }) => <p key={b.blockage_id}>{b.road_name} · {(d / 1000).toFixed(1)} km</p>)}
              {nearBlocked.length === 0 && <p className="text-ops-dim">None nearby.</p>}
            </div>
            <div className="flex gap-1 text-xs">
              <IncidentLink id={sel.incident_id}> </IncidentLink>
              <a href={`/routing?incident=${sel.incident_id}`} className="rounded border border-ops-line px-2 py-1">ROUTE →</a>
              <a href={`/resources?incident=${sel.incident_id}`} className="rounded border border-ops-line px-2 py-1">RESOURCES →</a>
              <a href={`/rescue-signal?incident=${sel.incident_id}`} className="rounded border border-ops-line px-2 py-1">SIGNAL →</a>
            </div>
            {notice && <p className="text-xs text-ops-dim">{notice}</p>}
            <p className="text-[11px] text-ops-dim">Latest SOS in scope: {sos.filter((m) => selMembers.some((x) => x.victim_id === m.victim_id)).length} messages. Victims are never merged or deleted by linking.</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default function IncidentsPage() {
  return (
    <Suspense fallback={<Empty title="Loading incidents…" />}>
      <IncidentsInner />
    </Suspense>
  );
}
