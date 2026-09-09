"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAegis } from "@/components/providers";
import { Degraded, Empty, FreshBadge, IncidentLink, SeverityBadge, shortId } from "@/components/ui";
import { getVictimTimeline } from "@/lib/queries";
import { getSupabase } from "@/lib/supabase/client";
import { linkVictim } from "@/lib/incidents";
import { victimComparator } from "@/lib/geo";
import type { SosMessage, VictimStatus, VictimView } from "@/types/database";
import { config } from "@/lib/config";

function VictimsInner() {
  const { victims, incidents, dispatches, signals, backendError, refresh } = useAegis();
  const params = useSearchParams();
  const [selId, setSelId] = useState<string | null>(params.get("victim"));
  const [page, setPage] = useState(0);
  const [statusF, setStatusF] = useState("ALL");
  const [sevF, setSevF] = useState("ALL");
  const [timeline, setTimeline] = useState<SosMessage[]>([]);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");

  const sorted = useMemo(() => {
    let list = [...victims].sort(victimComparator);
    if (statusF !== "ALL") list = list.filter((v) => v.status === statusF);
    if (sevF !== "ALL") list = list.filter((v) => (v.severity ?? "NONE") === sevF);
    return list;
  }, [victims, statusF, sevF]);

  const pages = Math.max(1, Math.ceil(sorted.length / config.pageSize));
  const rows = sorted.slice(page * config.pageSize, page * config.pageSize + config.pageSize);
  const sel: VictimView | undefined = victims.find((v) => v.victim_id === selId) ?? rows[0];

  useEffect(() => {
    if (!sel) return;
    setSelId((cur) => cur ?? sel.victim_id);
    getVictimTimeline(sel.victim_id).then(setTimeline).catch(() => setTimeline([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel?.victim_id]);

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

  const ack = (v: VictimView) =>
    run("Acknowledge", async () => {
      const latest = timeline.filter((m) => m.status === "NEW").pop();
      if (!latest) throw new Error("no NEW message to acknowledge");
      const sb = getSupabase();
      const { error } = await sb.from("messages").update({ status: "ACKNOWLEDGED" }).eq("message_id", latest.message_id);
      if (error) throw error;
    });

  const setStatus = (v: VictimView, status: VictimStatus) =>
    run("Status update", async () => {
      // Victim row only — message history is never touched here.
      const sb = getSupabase();
      const { error } = await sb.from("victims").update({ status }).eq("victim_id", v.victim_id);
      if (error) throw error;
    });

  const linkTo = (v: VictimView, incidentId: string) =>
    run("Link to incident", async () => {
      await linkVictim(incidentId, v.victim_id, 1.0);
    });

  const victimDispatches = sel ? dispatches.filter((d) => d.victim_id === sel.victim_id) : [];
  const victimSignals = sel ? signals.filter((s) => s.victim_id === sel.victim_id) : [];

  return (
    <div className="flex flex-col gap-3 lg:flex-row">
      <div className="min-w-0 flex-1">
        <div className="mb-2 flex items-center gap-2 text-sm">
          <h1 className="text-lg font-black">VICTIMS ({sorted.length})</h1>
          <select value={statusF} onChange={(e) => { setStatusF(e.target.value); setPage(0); }} className="rounded bg-ops-panel p-1 text-xs">
            {["ALL", "ACTIVE", "RESCUED", "SAFE", "UNKNOWN"].map((s) => <option key={s}>{s}</option>)}
          </select>
          <select value={sevF} onChange={(e) => { setSevF(e.target.value); setPage(0); }} className="rounded bg-ops-panel p-1 text-xs">
            {["ALL", "CRITICAL", "MODERATE", "LOW", "NONE"].map((s) => <option key={s}>{s}</option>)}
          </select>
          <span className="ml-auto text-xs text-ops-dim">page {page + 1}/{pages}</span>
          <button disabled={page === 0} onClick={() => setPage(page - 1)} className="rounded border border-ops-line px-2 text-xs disabled:opacity-40">‹</button>
          <button disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} className="rounded border border-ops-line px-2 text-xs disabled:opacity-40">›</button>
        </div>
        {backendError && <Degraded title="BACKEND CONNECTION LOST" hint={backendError} onRetry={() => void refresh()} />}
        {rows.length === 0 && <Empty title="No active victims" hint="No victims match the current filters." />}
        <div className="space-y-1">
          {rows.map((v) => (
            <button
              key={v.victim_id}
              onClick={() => setSelId(v.victim_id)}
              className={`flex w-full items-center gap-3 rounded border p-2 text-left text-sm ${sel?.victim_id === v.victim_id ? "border-sky-500/60 bg-sky-500/10" : "border-ops-line bg-ops-panel"}`}
            >
              <span className="font-mono font-bold">{shortId(v.victim_id)}</span>
              <SeverityBadge severity={v.severity} />
              <span className="text-xs">{v.status}</span>
              <FreshBadge lastSeen={v.last_seen} />
              <span className="ml-auto hidden text-xs text-ops-dim sm:block">
                hops {v.hop_count ?? "?"} · {v.incident_id ? <IncidentLink id={v.incident_id} /> : "unlinked"}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="w-full shrink-0 lg:w-96">
        {!sel ? (
          <Empty title="Select a victim" />
        ) : (
          <div className="space-y-3 rounded border border-ops-line bg-ops-panel p-3 text-sm">
            <div className="flex items-center justify-between">
              <p className="font-black">VICTIM {shortId(sel.victim_id)}</p>
              <SeverityBadge severity={sel.severity} />
            </div>
            <p className="font-mono text-[11px] text-ops-dim">{sel.victim_id}</p>
            <div className="grid grid-cols-2 gap-1 text-xs">
              <span className="text-ops-dim">Status</span><span>{sel.status}</span>
              <span className="text-ops-dim">Freshness</span><span><FreshBadge lastSeen={sel.last_seen} /></span>
              <span className="text-ops-dim">Location</span>
              <span>{sel.latest_latitude != null ? `${sel.latest_latitude.toFixed(4)}, ${sel.latest_longitude!.toFixed(4)}` : "unknown"}</span>
              <span className="text-ops-dim">First seen</span><span>{sel.first_seen?.slice(0, 16).replace("T", " ") ?? "—"}</span>
              <span className="text-ops-dim">Last seen</span><span>{sel.last_seen?.slice(0, 16).replace("T", " ") ?? "—"}</span>
              <span className="text-ops-dim">Origin device</span><span className="font-mono">{sel.device_id?.slice(0, 8) ?? "—"}</span>
              <span className="text-ops-dim">Hop count</span><span>{sel.hop_count ?? "?"}</span>
              <span className="text-ops-dim">Incident</span>
              <span>{sel.incident_id ? <IncidentLink id={sel.incident_id} /> : "unlinked"}</span>
              <span className="text-ops-dim">AI severity</span><span>{sel.severity ?? "—"}</span>
            </div>
            {sel.ai_summary && <p className="rounded bg-ops-bg p-2 text-xs italic">“{sel.ai_summary}”</p>}

            <div className="flex flex-wrap gap-1 text-xs">
              <Link href={`/heatmap?victim=${sel.victim_id}`} className="rounded border border-ops-line px-2 py-1">VIEW ON MAP</Link>
              {sel.incident_id && <Link href={`/incidents?incident=${sel.incident_id}`} className="rounded border border-ops-line px-2 py-1">OPEN INCIDENT</Link>}
              <Link href={`/rescue-signal?victim=${sel.victim_id}`} className="rounded border border-ops-line px-2 py-1">SEND RESCUE SIGNAL</Link>
              <Link href={`/routing${sel.incident_id ? `?incident=${sel.incident_id}` : ""}`} className="rounded border border-ops-line px-2 py-1">DISPATCH RESCUE</Link>
              <button onClick={() => void ack(sel)} disabled={!!busy} className="rounded border border-ops-line px-2 py-1 disabled:opacity-40">ACK MESSAGE</button>
              {(["ACTIVE", "RESCUED", "SAFE", "UNKNOWN"] as VictimStatus[]).filter((s) => s !== sel.status).map((s) => (
                <button key={s} onClick={() => void setStatus(sel, s)} disabled={!!busy} className="rounded border border-ops-line px-2 py-1 disabled:opacity-40">
                  → {s}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-ops-dim">Link to incident:</span>
              <select id="link-inc" className="rounded bg-ops-bg p-1" defaultValue="">
                <option value="" disabled>select…</option>
                {incidents.filter((i) => i.status !== "RESOLVED").map((i) => (
                  <option key={i.incident_id} value={i.incident_id}>{i.title}</option>
                ))}
              </select>
              <button
                onClick={() => {
                  const el = document.getElementById("link-inc") as HTMLSelectElement;
                  if (el?.value) void linkTo(sel, el.value);
                }}
                disabled={!!busy}
                className="rounded border border-ops-line px-2 py-1 disabled:opacity-40"
              >
                LINK
              </button>
            </div>
            {notice && <p className="text-xs text-ops-dim">{busy ? "…" : ""}{notice}</p>}

            <div>
              <p className="mb-1 font-bold">TIMELINE ({timeline.length})</p>
              <div className="max-h-64 space-y-1 overflow-y-auto text-xs">
                {timeline.map((m) => (
                  <div key={m.message_id} className="rounded bg-ops-bg p-1.5">
                    <span className="text-ops-dim">{m.created_at.slice(5, 16).replace("T", " ")}</span>{" "}
                    <b>{m.message_type}</b> <SeverityBadge severity={m.ai_severity} />{" "}
                    <span className="text-ops-dim">{m.status} · hops {m.hop_count ?? "?"}</span>
                    {m.text && <p className="mt-0.5">“{m.text}”</p>}
                    {m.ai_summary && <p className="text-ops-dim">{m.ai_summary}</p>}
                  </div>
                ))}
                {timeline.length === 0 && <p className="text-ops-dim">No messages recorded.</p>}
              </div>
            </div>

            {(victimDispatches.length > 0 || victimSignals.length > 0) && (
              <div className="text-xs">
                <p className="font-bold">RELATED</p>
                {victimDispatches.map((d) => <p key={d.dispatch_id}>Dispatch {shortId(d.dispatch_id)} · {d.status}</p>)}
                {victimSignals.map((s) => <p key={s.message_id}>Signal {s.created_at.slice(11, 16)} · {s.status}</p>)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function VictimsPage() {
  return (
    <Suspense fallback={<Empty title="Loading victims…" />}>
      <VictimsInner />
    </Suspense>
  );
}
