"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import {
  Boxes,
  Flame,
  Radio,
  Route as RouteIcon,
  Users,
  TriangleAlert,
  X,
} from "lucide-react";
import { useAegis } from "./providers";
import { ConnDot } from "./ui";
import { ageLabel } from "@/lib/freshness";

const NAV = [
  { n: "01", href: "/heatmap", label: "SOS Heat Map", icon: Flame },
  { n: "02", href: "/victims", label: "Victims", icon: Users },
  { n: "03", href: "/incidents", label: "Incidents", icon: TriangleAlert },
  { n: "04", href: "/resources", label: "Resources", icon: Boxes },
  { n: "05", href: "/routing", label: "Routing", icon: RouteIcon },
  { n: "06", href: "/rescue-signal", label: "Rescue Signal", icon: Radio },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    victims,
    incidents,
    teams,
    activeGateways,
    gatewayFreshest,
    connection,
    backendError,
    lastUpdate,
    alerts,
    dismissAlert,
    refresh,
  } = useAegis();

  const critical = victims.filter((v) => v.severity === "CRITICAL" && v.status === "ACTIVE").length;
  const activeIncidents = incidents.filter((i) => i.status !== "RESOLVED").length;
  const availTeams = teams.filter((t) => t.status === "AVAILABLE").length;
  const backendOnline = !backendError;
  // Routing health comes from the server (the ORS key is server-only, never in the bundle).
  const [routingReady, setRoutingReady] = useState<boolean | null>(null);
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  useEffect(() => {
    fetch("/api/route")
      .then((r) => r.json())
      .then((j) => setRoutingReady(!!j.configured))
      .catch(() => setRoutingReady(false));
    fetch("/api/incident-sitrep")
      .then((r) => r.json())
      .then((j) => setAiReady(!!j.configured))
      .catch(() => setAiReady(false));
  }, []);

  return (
    <div className="flex min-h-screen bg-ops-bg text-ops-text">
      {/* Sidebar — single nav system for all pages */}
      <aside className="hidden w-56 shrink-0 flex-col border-r border-ops-line bg-ops-panel md:flex">
        <div className="border-b border-ops-line p-4">
          <p className="text-lg font-black tracking-widest">AEGIS</p>
          <p className="text-[11px] text-ops-dim">COMMAND CENTRE</p>
        </div>
        <nav className="flex-1 p-2">
          {NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(item.href + "/");
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`mb-1 flex items-center gap-3 rounded px-3 py-2 text-sm ${
                  active
                    ? "bg-sky-500/20 font-bold text-white outline outline-1 outline-sky-500/50"
                    : "text-ops-dim hover:bg-white/5 hover:text-ops-text"
                }`}
              >
                <span className="w-6 text-[11px] text-ops-dim">{item.n}</span>
                <Icon size={16} />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-ops-line p-4 text-xs">
          <p className="mb-2 font-bold text-ops-dim">SYSTEM STATUS</p>
          <StatusRow label="Backend" ok={backendOnline} text={backendOnline ? "ONLINE" : "OFFLINE"} />
          <StatusRow label="Database" ok={backendOnline} text={backendOnline ? "ONLINE" : "OFFLINE"} />
          <StatusRow label="Realtime" ok={connection === "LIVE"} text={connection} warn={connection === "RECONNECTING" || connection === "CONNECTING"} />
          <StatusRow label="Gateway" ok={!!gatewayFreshest} text={gatewayFreshest ? ageLabel(gatewayFreshest) : "UNKNOWN"} />
          <StatusRow label="Routing" ok={routingReady === true} text={routingReady === null ? "…" : routingReady ? "READY" : "NO KEY"} warn={routingReady === null} />
          <StatusRow label="AI" ok text={aiReady === null ? "…" : aiReady ? "GEMINI" : "RULES"} warn={aiReady === null} />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header — health + counters always visible, incl. small screens */}
        <header className="border-b border-ops-line bg-ops-panel px-4 py-2">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <span className="text-sm font-black tracking-widest">AEGIS COMMAND CENTRE</span>
            <span className="text-xs">
              Backend <Dot ok={backendOnline} /> {backendOnline ? "ONLINE" : "OFFLINE"}
            </span>
            <ConnDot state={connection} />
            {lastUpdate && <span className="text-[11px] text-ops-dim">upd {ageLabel(lastUpdate)}</span>}
            <span className="mx-1 hidden h-4 w-px bg-ops-line sm:block" />
            <Counter label="Critical" value={critical} hot={critical > 0} />
            <Counter label="Incidents" value={activeIncidents} />
            <Counter label="Teams" value={availTeams} />
            <Counter label="Gateways" value={activeGateways} />
          </div>
          {/* Mobile nav: same six entries, collapsed row */}
          <nav className="mt-2 flex gap-1 overflow-x-auto md:hidden">
            {NAV.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`whitespace-nowrap rounded px-2 py-1 text-xs ${active ? "bg-sky-500/20 font-bold text-white" : "text-ops-dim"}`}
                >
                  {item.n} {item.label}
                </Link>
              );
            })}
          </nav>
        </header>

        {/* Critical SOS banner — non-blocking, dismissible, deep-links */}
        {alerts.length > 0 && (
          <div className="space-y-1 border-b border-red-500/40 bg-red-500/10 px-4 py-2">
            {alerts.map((a) => (
              <div key={a.id} className="flex items-center gap-3 text-sm">
                <span className="font-bold text-red-300">● CRITICAL SOS</span>
                <span className="truncate text-red-100/90">{a.text}</span>
                {a.victimId && (
                  <Link href={`/victims?victim=${a.victimId}`} className="shrink-0 font-bold text-white underline">
                    OPEN VICTIM
                  </Link>
                )}
                <button onClick={() => dismissAlert(a.id)} className="ml-auto shrink-0 text-red-300" aria-label="dismiss">
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        )}

        {backendError && (
          <div className="border-b border-amber-500/50 bg-amber-500/10 px-4 py-2 text-sm text-amber-200">
            ⚠ BACKEND CONNECTION LOST — showing last known data ({backendError}){" "}
            <button onClick={() => void refresh()} className="ml-2 font-bold underline">
              RETRY
            </button>
          </div>
        )}
        {connection !== "LIVE" && !backendError && (
          <div className="border-b border-ops-line bg-ops-panel px-4 py-1 text-xs text-ops-dim">
            ⚠ REALTIME {connection === "OFFLINE" ? "DISCONNECTED" : connection} — showing last known data
          </div>
        )}

        <main className="min-w-0 flex-1 p-4">{children}</main>
      </div>
    </div>
  );
}

function Counter({ label, value, hot }: { label: string; value: number; hot?: boolean }) {
  return (
    <span className="text-xs text-ops-dim">
      {label}{" "}
      <span className={`font-black ${hot ? "text-red-400" : "text-ops-text"}`}>{value}</span>
    </span>
  );
}

function Dot({ ok }: { ok: boolean }) {
  return <span className={`inline-block h-2 w-2 rounded-full ${ok ? "bg-green-400" : "bg-red-400"}`} />;
}

function StatusRow({ label, ok, text, warn }: { label: string; ok: boolean; text: string; warn?: boolean }) {
  return (
    <div className="flex items-center justify-between py-0.5">
      <span className="text-ops-dim">{label}</span>
      <span className={`font-bold ${warn ? "text-amber-300" : ok ? "text-green-400" : "text-red-400"}`}>● {text}</span>
    </div>
  );
}
