import Link from "next/link";
import type { ConnectionState, Freshness, Severity } from "@/types/database";
import { ageLabel, freshnessOf } from "@/lib/freshness";

export function SeverityBadge({ severity }: { severity: Severity | null | undefined }) {
  const s = severity ?? "—";
  const cls =
    severity === "CRITICAL"
      ? "bg-red-500/15 text-red-400 border-red-500/40"
      : severity === "MODERATE"
        ? "bg-amber-500/15 text-amber-400 border-amber-500/40"
        : severity === "LOW"
          ? "bg-green-500/15 text-green-400 border-green-500/40"
          : "bg-slate-500/15 text-slate-400 border-slate-500/40";
  return <span className={`inline-block rounded border px-1.5 py-0.5 text-[11px] font-bold ${cls}`}>{s}</span>;
}

export function FreshBadge({ lastSeen }: { lastSeen: string | null }) {
  const f: Freshness = freshnessOf(lastSeen);
  const dot = f === "LIVE" ? "bg-green-400" : f === "RECENT" ? "bg-amber-400" : f === "STALE" ? "bg-red-400" : "bg-slate-500";
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-ops-dim" title={lastSeen ?? "never"}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />● {f} · {ageLabel(lastSeen)}
    </span>
  );
}

export function ConnDot({ state }: { state: ConnectionState }) {
  const label = state === "OFFLINE" ? "DISCONNECTED" : state;
  const dot =
    state === "LIVE" ? "bg-green-400" : state === "OFFLINE" ? "bg-red-400" : state === "STALE" ? "bg-red-400" : "bg-amber-400";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      <span className={`h-2 w-2 rounded-full ${dot}`} />
      {label}
    </span>
  );
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded border border-ops-line bg-ops-panel p-6 text-center">
      <p className="font-semibold text-ops-text">{title}</p>
      {hint && <p className="mt-1 text-sm text-ops-dim">{hint}</p>}
    </div>
  );
}

export function Degraded({ title, hint, onRetry }: { title: string; hint?: string; onRetry?: () => void }) {
  return (
    <div className="rounded border border-amber-500/50 bg-amber-500/10 p-4">
      <p className="font-bold text-amber-300">⚠ {title}</p>
      {hint && <p className="mt-1 text-sm text-amber-200/80">{hint}</p>}
      {onRetry && (
        <button onClick={onRetry} className="mt-2 rounded border border-amber-500/50 px-2 py-1 text-xs text-amber-200">
          Retry
        </button>
      )}
    </div>
  );
}

export function shortId(id: string | null | undefined): string {
  return id ? `#${id.slice(0, 4).toUpperCase()}` : "—";
}

export function VictimLink({ id, children }: { id: string; children?: React.ReactNode }) {
  return (
    <Link href={`/victims?victim=${id}`} className="text-sky-300 underline-offset-2 hover:underline">
      {children ?? shortId(id)}
    </Link>
  );
}

export function IncidentLink({ id, children }: { id: string; children?: React.ReactNode }) {
  return (
    <Link href={`/incidents?incident=${id}`} className="text-sky-300 underline-offset-2 hover:underline">
      {children ?? shortId(id)}
    </Link>
  );
}
