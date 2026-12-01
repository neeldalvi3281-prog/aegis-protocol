import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { config } from "@/lib/config";
import { geminiText, isGeminiConfigured } from "@/lib/ai/gemini";

export const dynamic = "force-dynamic";
// Model fallback can take two attempts; default Vercel cap would cut the second one.
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CACHE = new Map<string, { at: number; sig: string; body: unknown }>();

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
  let body: { incident_id?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ code: "INVALID_REQUEST", message: "Invalid JSON body" }, { status: 400 });
  }
  if (!body.incident_id || !UUID.test(body.incident_id)) {
    return NextResponse.json({ code: "INVALID_REQUEST", message: "incident_id required" }, { status: 400 });
  }
  try {
    const sb = supabaseServer();
    const { data: inc, error: e0 } = await sb
      .from("incidents")
      .select("incident_id,title,incident_type,critical_count,moderate_count,low_count,victim_count")
      .eq("incident_id", body.incident_id)
      .single();
    if (e0) throw e0;
    const { data: members, error: e1 } = await sb
      .from("incident_members")
      .select("victim_id")
      .eq("incident_id", body.incident_id);
    if (e1) throw e1;
    const ids = ((members ?? []) as { victim_id: string }[]).map((m) => m.victim_id);
    let msgs: { text: string | null; ai_severity: string | null; created_at: string }[] = [];
    if (ids.length > 0) {
      const { data: m, error: e2 } = await sb
        .from("messages")
        .select("text,ai_severity,created_at")
        .eq("message_type", "SOS")
        .in("victim_id", ids)
        .order("created_at", { ascending: false })
        .limit(config.sitrepMessages);
      if (e2) throw e2;
      msgs = (m ?? []) as typeof msgs;
    }
    if (msgs.length === 0) {
      return NextResponse.json({ sitrep: null, messageCount: 0, message: "No SOS messages linked yet" });
    }
    const sig = `${ids.length}:${msgs[0]?.created_at}:${msgs.length}`;
    const hit = CACHE.get(body.incident_id);
    if (hit && hit.sig === sig && Date.now() - hit.at < config.sitrepCacheMs) {
      return NextResponse.json({ ...(hit.body as Record<string, unknown>), cached: true });
    }
    const prompt = [
      "You are an emergency-operations assistant. Summarize ONLY the evidence below.",
      "Write exactly TWO declarative sentences, no bullets, no preamble:",
      "1. Physical situation: hazard / structural-environmental damage, confirmed or suspected.",
      "2. Casualty situation: trapped persons / critical hazards actually supported by messages.",
      `Incident: ${(inc as { title: string }).title} [${(inc as { incident_type: string }).incident_type}]. Counts: ${(inc as { critical_count: number }).critical_count} critical, ${(inc as { moderate_count: number }).moderate_count} moderate, ${(inc as { low_count: number }).low_count} low.`,
      `Reports (${msgs.length}): ${msgs.map((m, i) => `${i + 1}. [${m.ai_severity ?? "?"} ${m.created_at.slice(5, 16)}] ${(m.text ?? "").slice(0, 160)}`).join(" | ")}`,
      "Never invent counts, locations, or capabilities. If unsure, say 'reported as possible'.",
    ].join("\n");
    const sitrep = await geminiText(prompt, 1024);
    const out = {
      sitrep,
      messageCount: msgs.length,
      updatedAt: new Date().toISOString(),
      incident_id: body.incident_id,
    };
    CACHE.set(body.incident_id, { at: Date.now(), sig, body: out });
    return NextResponse.json(out);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "SITREP failed";
    const code = /not configured|unavailable/i.test(msg) ? 503 : 502;
    return NextResponse.json({ code: "UPSTREAM", message: msg }, { status: code });
  }
}
