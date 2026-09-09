"use client";

import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAegis } from "@/components/providers";
import { Degraded, Empty, SeverityBadge } from "@/components/ui";
import { getSupabase } from "@/lib/supabase/client";
import { config } from "@/lib/config";
import type { MessageStatus } from "@/types/database";

const TEMPLATES = [
  "Rescue team has been dispatched. Please remain at your location if it is safe to do so.",
  "Rescue team is approaching your area. Signal your position if you can.",
  "Move to the nearest marked safe area if it is safe to move.",
  "Reply with your current condition and number of people with you.",
];

function transportOf(status: MessageStatus): string {
  // Derived display only — messages.status itself is never overloaded.
  if (status === "DELIVERED") return "DELIVERED";
  if (status === "ACKNOWLEDGED") return "RELAYED";
  if (status === "READ") return "SENT TO GATEWAY";
  return "QUEUED";
}

function SignalInner() {
  const { victims, sos, incidents, members, dispatches, signals, backendError, refresh } = useAegis();
  const params = useSearchParams();
  const [mode, setMode] = useState<"victim" | "incident">(params.get("incident") ? "incident" : "victim");
  const [victimId, setVictimId] = useState(params.get("victim") ?? "");
  const [incidentId, setIncidentId] = useState(params.get("incident") ?? "");
  const [scope, setScope] = useState<"TARGETED" | "BROADCAST">("TARGETED");
  const [text, setText] = useState(TEMPLATES[0]);
  const [priority, setPriority] = useState("HIGH");
  const [eta, setEta] = useState("12");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const latestByVictim = useMemo(() => {
    const m = new Map<string, (typeof sos)[number]>();
    for (const s of sos) if (s.victim_id && !m.has(s.victim_id)) m.set(s.victim_id, s);
    return m; // sos is newest-first
  }, [sos]);

  const broadcastVictims = useMemo(
    () => (mode === "incident" && scope === "BROADCAST" && incidentId
      ? members.filter((x) => x.incident_id === incidentId).map((x) => x.victim_id)
      : []),
    [mode, scope, incidentId, members],
  );

  const send = async () => {
    setBusy(true);
    setNotice("");
    try {
      const sb = getSupabase();
      const body = `${text}${eta ? ` ETA: ${eta} minutes.` : ""} [Priority: ${priority}]`;
      const targets =
        mode === "victim"
          ? [victimId]
          : scope === "TARGETED"
            ? [victimId]
            : broadcastVictims;
      if (targets.length === 0 || (targets.length === 1 && !targets[0])) throw new Error("select a recipient first");
      let sent = 0;
      let skipped = 0;
      for (const vid of targets) {
        if (!vid) { skipped += 1; continue; }
        const latest = latestByVictim.get(vid);
        const v = victims.find((x) => x.victim_id === vid);
        if (!latest) { skipped += 1; continue; } // no known gateway path — never fake delivery
        const { error } = await sb.from("messages").insert({
          message_id: crypto.randomUUID(),
          victim_id: vid,
          origin_device_id: config.commandDeviceId,
          gateway_device_id: latest.gateway_device_id,
          message_type: "RESCUE_DISPATCH",
          latitude: v?.latest_latitude ?? latest.latitude,
          longitude: v?.latest_longitude ?? latest.longitude,
          text: body,
          ttl: 20,
          hop_count: 0,
          ai_severity: null,
          status: "NEW",
          destination_device_id: latest.origin_device_id,
        });
        if (error) throw error;
        sent += 1;
      }
      setNotice(`Signal ${mode === "incident" && scope === "BROADCAST" ? "BROADCAST" : "TARGETED"}: ${sent} queued via gateway/mesh path${skipped ? `, ${skipped} skipped (no known gateway)` : ""}.`);
      await refresh();
    } catch (e) {
      setNotice(`Send failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  const shown = useMemo(() => {
    let list = signals;
    if (mode === "victim" && victimId) list = list.filter((s) => s.victim_id === victimId);
    if (mode === "incident" && incidentId && scope === "TARGETED" && victimId) list = list.filter((s) => s.victim_id === victimId);
    if (mode === "incident" && incidentId && scope === "BROADCAST")
      list = list.filter((s) => broadcastVictims.includes(s.victim_id ?? ""));
    return list.slice(0, 50);
  }, [signals, mode, victimId, incidentId, scope, broadcastVictims]);

  const relatedDispatches = incidentId ? dispatches.filter((d) => d.incident_id === incidentId) : [];

  return (
    <div className="flex flex-col gap-3 lg:flex-row">
      <div className="w-full shrink-0 space-y-3 lg:w-96">
        <div className="rounded border border-ops-line bg-ops-panel p-3 text-sm">
          <p className="mb-1 font-black">SEND RESCUE SIGNAL</p>
          <div className="mb-2 flex gap-1 text-xs">
            <button onClick={() => setMode("victim")} className={`rounded border px-2 py-1 ${mode === "victim" ? "border-sky-500/60 bg-sky-500/10 font-bold" : "border-ops-line"}`}>VICTIM</button>
            <button onClick={() => setMode("incident")} className={`rounded border px-2 py-1 ${mode === "incident" ? "border-sky-500/60 bg-sky-500/10 font-bold" : "border-ops-line"}`}>INCIDENT</button>
          </div>
          {mode === "victim" ? (
            <select value={victimId} onChange={(e) => setVictimId(e.target.value)} className="w-full rounded bg-ops-bg p-1 text-xs">
              <option value="" disabled>select victim…</option>
              {victims.filter((v) => v.status === "ACTIVE").slice(0, 300).map((v) => (
                <option key={v.victim_id} value={v.victim_id}>{v.victim_id.slice(0, 8)} — {v.severity ?? "?"} — {v.status}</option>
              ))}
            </select>
          ) : (
            <>
              <select value={incidentId} onChange={(e) => setIncidentId(e.target.value)} className="w-full rounded bg-ops-bg p-1 text-xs">
                <option value="" disabled>select incident…</option>
                {incidents.filter((i) => i.status !== "RESOLVED").map((i) => (
                  <option key={i.incident_id} value={i.incident_id}>{i.title}</option>
                ))}
              </select>
              <div className="mt-1 flex gap-1 text-xs">
                {(["TARGETED", "BROADCAST"] as const).map((s) => (
                  <button key={s} onClick={() => setScope(s)} className={`rounded border px-2 py-1 ${scope === s ? "border-sky-500/60 bg-sky-500/10 font-bold" : "border-ops-line"}`}>{s}</button>
                ))}
              </div>
              {scope === "TARGETED" && (
                <select value={victimId} onChange={(e) => setVictimId(e.target.value)} className="mt-1 w-full rounded bg-ops-bg p-1 text-xs">
                  <option value="" disabled>select member victim…</option>
                  {members.filter((x) => x.incident_id === incidentId).map((x) => (
                    <option key={x.victim_id} value={x.victim_id}>{x.victim_id.slice(0, 8)}</option>
                  ))}
                </select>
              )}
              {scope === "BROADCAST" && <p className="mt-1 text-[11px] text-amber-300">BROADCAST to {broadcastVictims.length} member(s) — each message traceable to this action.</p>}
            </>
          )}
          <label className="mt-2 block text-xs text-ops-dim">Template</label>
          <select onChange={(e) => setText(e.target.value)} className="w-full rounded bg-ops-bg p-1 text-xs">
            {TEMPLATES.map((t) => <option key={t} value={t}>{t.slice(0, 60)}…</option>)}
          </select>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} className="mt-1 w-full rounded bg-ops-bg p-2 text-xs" />
          <div className="mt-1 flex gap-2 text-xs">
            <label>ETA (min) <input value={eta} onChange={(e) => setEta(e.target.value)} className="w-14 rounded bg-ops-bg p-1" /></label>
            <label>Priority
              <select value={priority} onChange={(e) => setPriority(e.target.value)} className="ml-1 rounded bg-ops-bg p-1">
                {["HIGH", "NORMAL", "LOW"].map((p) => <option key={p}>{p}</option>)}
              </select>
            </label>
          </div>
          <button onClick={() => void send()} disabled={busy} className="mt-2 w-full rounded bg-green-600 py-1.5 font-black disabled:opacity-40">
            {busy ? "SENDING…" : "SEND SIGNAL"}
          </button>
          {notice && <p className="mt-1 text-xs text-ops-dim">{notice}</p>}
          <p className="mt-1 text-[11px] text-ops-dim">Path: Command Centre → Supabase → gateway pull → mesh → victim. Browser never contacts the mesh directly.</p>
        </div>
      </div>

      <div className="min-w-0 flex-1 space-y-2">
        <h1 className="text-lg font-black">RESCUE SIGNALS ({shown.length})</h1>
        {backendError && <Degraded title="BACKEND CONNECTION LOST" hint={backendError} onRetry={() => void refresh()} />}
        {shown.length === 0 && <Empty title="No rescue signals yet" hint="Compose a targeted or broadcast signal." />}
        {shown.map((s) => (
          <div key={s.message_id} className="rounded border border-ops-line bg-ops-panel p-2 text-xs">
            <div className="flex items-center gap-2">
              <b>{transportOf(s.status)}</b>
              <SeverityBadge severity={s.ai_severity} />
              <span className="text-ops-dim">{s.created_at.slice(0, 16).replace("T", " ")} · to {s.victim_id?.slice(0, 8) ?? "—"}</span>
            </div>
            <p className="mt-1">“{s.text}”</p>
            <p className="text-ops-dim">msg {s.status}{s.status !== "DELIVERED" ? " · DELIVERY UNCONFIRMED" : ""} · via gateway {s.gateway_device_id.slice(0, 8)}</p>
          </div>
        ))}
        {relatedDispatches.length > 0 && (
          <div className="rounded border border-ops-line bg-ops-panel p-2 text-xs">
            <p className="font-bold">RELATED OPERATIONAL DISPATCHES (distinct from signals)</p>
            {relatedDispatches.map((d) => <p key={d.dispatch_id}>{d.dispatch_id.slice(0, 8)} · team {d.team_id.slice(0, 8)} · {d.status}</p>)}
          </div>
        )}
      </div>
    </div>
  );
}

export default function RescueSignalPage() {
  return (
    <Suspense fallback={<Empty title="Loading rescue signals…" />}>
      <SignalInner />
    </Suspense>
  );
}
