import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { extractJson, geminiText, isGeminiConfigured } from "@/lib/ai/gemini";

export const dynamic = "force-dynamic";
// Model fallback can take two attempts; default Vercel cap would cut the second one.
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function supabaseServer() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase env vars missing");
  return createClient(url, key);
}

export async function GET() {
  return NextResponse.json({ ok: true, configured: isGeminiConfigured() });
}

export async function POST(req: Request) {
  if (!isGeminiConfigured()) {
    return NextResponse.json({ code: "NOT_CONFIGURED", message: "AI features unavailable" }, { status: 503 });
  }
  let body: {
    victim_ids?: string[];
    texts?: string[];
    center?: { lat: number; lng: number };
    nearby_incidents?: { incident_id: string; title: string; incident_type: string }[];
    source_message_ids?: string[];
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ code: "INVALID_REQUEST", message: "Invalid JSON body" }, { status: 400 });
  }
  const victimIds = (body.victim_ids ?? []).filter((v) => UUID.test(v));
  const center = body.center;
  if (victimIds.length < 2 || !center || !Number.isFinite(center.lat) || !Number.isFinite(center.lng)) {
    return NextResponse.json(
      { code: "INVALID_REQUEST", message: "victim_ids[≥2] + center.lat/lng required" },
      { status: 400 },
    );
  }
  const texts = (body.texts ?? []).slice(0, 15).map((t) => t.slice(0, 200));
  const nearby = (body.nearby_incidents ?? []).slice(0, 10);
  const sourceIds = (body.source_message_ids ?? []).filter((v) => UUID.test(v)).slice(0, 15);

  const prompt = [
    "You are an emergency-operations assistant. Multiple distress reports may describe one real-world incident.",
    "Decide CREATE_NEW or MERGE_EXISTING (merge only if reports clearly overlap a listed incident).",
    "Return ONLY this JSON, no markdown:",
    '{"action":"CREATE_NEW|MERGE_EXISTING","target_incident_id":null|string,"suggested_title":"<Area> <Event>","suggested_incident_type":"BUILDING_COLLAPSE|FIRE|MEDICAL|ROAD_ACCIDENT|FLOOD|EARTHQUAKE|UNKNOWN","confidence_score":0.0-1.0,"justification":"one sentence, grounded in reports"}',
    `Victim IDs: ${victimIds.join(", ")}`,
    `Reports: ${texts.length ? texts.map((t, i) => `${i + 1}. ${t}`).join(" | ") : "(no text)"}`,
    nearby.length
      ? `Nearby incidents: ${nearby.map((n) => `${n.incident_id} ${n.title} [${n.incident_type}]`).join(" | ")}`
      : "Nearby incidents: none",
    "Never invent casualty counts or locations. Title ≤ 10 words.",
  ].join("\n");

  let parsed: {
    action: string;
    target_incident_id: string | null;
    suggested_title: string;
    suggested_incident_type: string;
    confidence_score: number;
    justification: string;
  };
  try {
    parsed = extractJson(await geminiText(prompt, 2048, true)) as typeof parsed;
  } catch (e) {
    return NextResponse.json(
      { code: "UPSTREAM", message: e instanceof Error ? e.message : "AI service error" },
      { status: 502 },
    );
  }
  // Validate + clamp (never trust the model).
  const action = parsed.action === "MERGE_EXISTING" ? "MERGE_EXISTING" : "CREATE_NEW";
  const nearbyIds = new Set(nearby.map((n) => n.incident_id.toLowerCase()));
  const target =
    action === "MERGE_EXISTING" && parsed.target_incident_id && UUID.test(parsed.target_incident_id)
      && nearbyIds.has(parsed.target_incident_id.toLowerCase())
      ? parsed.target_incident_id
      : null;
  const title = String(parsed.suggested_title ?? "").trim().slice(0, 120);
  const type = String(parsed.suggested_incident_type ?? "UNKNOWN").toUpperCase().replace(/[^A-Z_]/g, "") || "UNKNOWN";
  const conf = Math.min(1, Math.max(0, Number(parsed.confidence_score)));
  const just = String(parsed.justification ?? "").trim().slice(0, 500);
  if (!title || !Number.isFinite(conf) || !just) {
    return NextResponse.json({ code: "UPSTREAM", message: "AI returned malformed suggestion" }, { status: 502 });
  }

  try {
    const sb = supabaseServer();
    const { data, error } = await sb
      .from("incident_suggestions")
      .insert({
        action,
        target_incident_id: target,
        suggested_title: title,
        suggested_incident_type: type,
        confidence_score: Math.round(conf * 100) / 100,
        justification: just,
        victim_ids: victimIds,
        source_message_ids: sourceIds,
      })
      .select("*")
      .single();
    if (error) throw error;
    return NextResponse.json(data);
  } catch (e) {
    return NextResponse.json(
      { code: "UPSTREAM", message: e instanceof Error ? e.message : "Suggestion store failed" },
      { status: 502 },
    );
  }
}
