import type { Freshness } from "@/types/database";
import { config } from "./config";

/** Single freshness derivation shared by every view (list, detail, map). */
export function freshnessOf(lastSeen: string | null, now = Date.now()): Freshness {
  if (!lastSeen) return "UNKNOWN";
  const age = (now - new Date(lastSeen).getTime()) / 1000;
  if (Number.isNaN(age) || age < 0) return "UNKNOWN";
  if (age <= config.freshness.liveSec) return "LIVE";
  if (age <= config.freshness.recentSec) return "RECENT";
  return "STALE";
}

export function ageLabel(lastSeen: string | null, now = Date.now()): string {
  if (!lastSeen) return "unknown";
  const s = Math.max(0, Math.floor((now - new Date(lastSeen).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}
