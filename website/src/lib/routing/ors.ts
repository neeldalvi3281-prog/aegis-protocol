import { config } from "@/lib/config";
import { haversineM } from "@/lib/geo";
import type { RoadBlockage } from "@/types/database";

export interface RouteResult {
  points: [number, number][];
  distanceM: number;
  etaS: number;
  avoided: RoadBlockage[];
  onRouteBlocked: RoadBlockage[];
  generatedAt: string;
  source: "openrouteservice";
  /** ORS-shaped payload persisted to dispatches.route (no secrets). */
  payload: Record<string, unknown>;
}

export type RoutingErrorCode =
  | "NOT_CONFIGURED"
  | "INVALID_REQUEST"
  | "NO_ROUTE"
  | "RATE_LIMIT"
  | "CONFIG"
  | "UPSTREAM"
  | "UNAVAILABLE";

export class RoutingError extends Error {
  code: RoutingErrorCode;
  constructor(code: RoutingErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

/** Which currently-blocked roads a polyline passes near (sampled check). */
export function touchesBlockages(
  points: [number, number][],
  blockages: RoadBlockage[],
  tolM = config.blockageProximityM,
): RoadBlockage[] {
  const blocked = blockages.filter((b) => b.status === "BLOCKED");
  return blocked.filter((b) => {
    for (let i = 0; i < points.length; i += Math.max(1, Math.floor(points.length / 200))) {
      if (haversineM(points[i][0], points[i][1], b.latitude, b.longitude) <= tolM) return true;
    }
    return false;
  });
}

/**
 * Route via our server-side /api/route (which calls OpenRouteService).
 * Throws RoutingError on failure — the UI maps codes to honest states and
 * never invents geometry, distance, or ETA.
 */
export async function calcRoute(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
): Promise<RouteResult> {
  const res = await fetch("/api/route", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      start: { latitude: from.lat, longitude: from.lng },
      destination: { latitude: to.lat, longitude: to.lng },
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = (json.code ?? "UNAVAILABLE") as RoutingErrorCode;
    throw new RoutingError(code, (json.message as string) ?? "Routing failed");
  }
  const coords = (json.geometry?.coordinates ?? []) as number[][];
  const points: [number, number][] = coords
    .filter((c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]))
    .map((c) => [c[1], c[0]]);
  if (points.length === 0) throw new RoutingError("NO_ROUTE", "No safe route found");
  return {
    points,
    distanceM: json.distance_m,
    etaS: json.duration_s,
    avoided: [],
    onRouteBlocked: [],
    generatedAt: json.calculated_at ?? new Date().toISOString(),
    source: "openrouteservice",
    payload: {
      provider: json.provider,
      profile: json.profile,
      distance_m: json.distance_m,
      duration_s: json.duration_s,
      geometry: json.geometry,
      bbox: json.bbox ?? null,
      blocked_count: json.blocked_count ?? 0,
      avoided: json.avoided ?? [],
      calculated_at: json.calculated_at,
    },
  };
}
