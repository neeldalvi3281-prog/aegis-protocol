import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

const ORS_URL = "https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson";
// ponytail: plain constants; radius is the prompt's 20–40m guidance, tunable in one place
const AVOID_RADIUS_M = 30;
const ORS_TIMEOUT_MS = 20000;
const CACHE_TTL_MS = 60000;

interface Blockage {
  blockage_id: string;
  road_id: string;
  road_name: string;
  latitude: number;
  longitude: number;
  reason: string;
  severity: string;
}

/** Buffer a point into a small polygon with cos-latitude correction (fine at 30m scale). */
function bufferPoint(lat: number, lng: number, radiusM: number, vertices = 12): number[][] {
  const ring: number[][] = [];
  const dLat = (radiusM / 6371000) * (180 / Math.PI);
  const dLng = dLat / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i < vertices; i++) {
    const a = (2 * Math.PI * i) / vertices;
    ring.push([lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  ring.push(ring[0]);
  return ring;
}

function supabaseServer() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase env vars missing");
  return createClient(url, key);
}

async function activeBlockages(): Promise<Blockage[]> {
  const sb = supabaseServer();
  const { data, error } = await sb
    .from("road_blockages")
    .select("blockage_id,road_id,road_name,latitude,longitude,reason,severity")
    .eq("status", "BLOCKED")
    .limit(200);
  if (error) throw error;
  return (data ?? []) as Blockage[];
}

// ponytail: tiny input-hash cache beats a caching lib for one endpoint
const cache = new Map<string, { at: number; body: unknown }>();

function cacheKey(start: number[], dest: number[], sig: string): string {
  const r = (n: number) => Math.round(n * 1e5) / 1e5;
  return `${r(start[0])},${r(start[1])}|${r(dest[0])},${r(dest[1])}|${sig}`;
}

export async function GET() {
  return NextResponse.json({ ok: true, configured: !!process.env.OPENROUTESERVICE_API_KEY });
}

export async function POST(req: Request) {
  const apiKey = process.env.OPENROUTESERVICE_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ code: "NOT_CONFIGURED", message: "Routing key not configured" }, { status: 503 });
  }

  let body: {
    start?: { latitude: number; longitude: number };
    destination?: { latitude: number; longitude: number };
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ code: "INVALID_REQUEST", message: "Invalid JSON body" }, { status: 400 });
  }
  const s = body.start;
  const d = body.destination;
  if (
    !s || !d ||
    !Number.isFinite(s.latitude) || !Number.isFinite(s.longitude) ||
    !Number.isFinite(d.latitude) || !Number.isFinite(d.longitude)
  ) {
    return NextResponse.json({ code: "INVALID_REQUEST", message: "start/destination latitude+longitude required" }, { status: 400 });
  }

  let blockages: Blockage[];
  try {
    blockages = await activeBlockages();
  } catch (e) {
    console.error("[api/route] blockage fetch failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ code: "UPSTREAM", message: "Could not load blocked roads" }, { status: 502 });
  }
  const sig = blockages.map((b) => b.blockage_id).sort().join(",");
  const key = cacheKey([s.latitude, s.longitude], [d.latitude, d.longitude], sig);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return NextResponse.json({ ...(hit.body as Record<string, unknown>), cached: true });
  }

  const polys = blockages
    .filter((b) => Number.isFinite(b.latitude) && Number.isFinite(b.longitude))
    .map((b) => [bufferPoint(b.latitude, b.longitude, AVOID_RADIUS_M)]);
  const orsBody: Record<string, unknown> = {
    coordinates: [
      [s.longitude, s.latitude],
      [d.longitude, d.latitude],
    ],
  };
  if (polys.length > 0) {
    orsBody.options = { avoid_polygons: { type: "MultiPolygon", coordinates: polys } };
  }

  let orsRes: Response;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ORS_TIMEOUT_MS);
    try {
      orsRes = await fetch(ORS_URL, {
        method: "POST",
        headers: { Authorization: apiKey, "Content-Type": "application/json" },
        body: JSON.stringify(orsBody),
        signal: ctl.signal,
      });
    } finally {
      clearTimeout(t);
    }
  } catch {
    return NextResponse.json({ code: "UNAVAILABLE", message: "Routing service unreachable" }, { status: 503 });
  }

  if (orsRes.status === 401 || orsRes.status === 403) {
    console.error("[api/route] ORS rejected the API key");
    return NextResponse.json({ code: "CONFIG", message: "Routing configuration error" }, { status: 500 });
  }
  if (orsRes.status === 429) {
    return NextResponse.json({ code: "RATE_LIMIT", message: "Routing API rate limit reached" }, { status: 429 });
  }
  if (!orsRes.ok) {
    let detail = "";
    try {
      detail = JSON.stringify(await orsRes.json()).slice(0, 300);
    } catch { /* ignore */ }
    const noRoute = orsRes.status === 404 || /could not find (a )?rout/i.test(detail);
    console.error(`[api/route] ORS ${orsRes.status} ${noRoute ? "(no route)" : detail}`);
    return NextResponse.json(
      noRoute
        ? { code: "NO_ROUTE", message: "No safe route found — the incident may be inaccessible by road" }
        : { code: "UPSTREAM", message: "Routing service error" },
      { status: noRoute ? 404 : 502 },
    );
  }

  const geo = await orsRes.json();
  const feature = geo?.features?.[0];
  const coords: number[][] | undefined = feature?.geometry?.coordinates;
  const summary = feature?.properties?.summary;
  if (!Array.isArray(coords) || coords.length === 0 || !summary) {
    return NextResponse.json({ code: "NO_ROUTE", message: "No safe route found" }, { status: 404 });
  }

  const out = {
    provider: "openrouteservice",
    profile: "driving-car",
    distance_m: Math.round(summary.distance),
    duration_s: Math.round(summary.duration),
    geometry: { type: "LineString", coordinates: coords },
    bbox: feature.bbox ?? geo.bbox ?? null,
    blocked_count: blockages.length,
    avoided: blockages.map((b) => ({ road_name: b.road_name, reason: b.reason, severity: b.severity })),
    calculated_at: new Date().toISOString(),
  };
  cache.set(key, { at: Date.now(), body: out });
  if (cache.size > 50) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return NextResponse.json(out);
}
