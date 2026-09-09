import { config } from "@/lib/config";

const GEMINI_URL = (model: string, key: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`;

function geminiKey(): string {
  const k = process.env.GEMINI_API_KEY?.replace(/^"|"$/g, "").trim();
  if (!k) throw new Error("AI features unavailable — GEMINI_API_KEY not configured");
  return k;
}

/** Minimal server-only Gemini call. No SDK dep — one fetch beats a client lib for 2 endpoints. */
export async function geminiText(prompt: string, maxTokens = 2048, jsonMode = false): Promise<string> {
  const key = geminiKey();
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 25000);
  try {
    const res = await fetch(GEMINI_URL(config.geminiModel, key), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        // ponytail: thinking eats output budget on 3.x models; JSON mime also kills preamble
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: maxTokens,
          ...(jsonMode ? { responseMimeType: "application/json" } : {}),
        },
      }),
      signal: ctl.signal,
    });
    if (res.status === 400 || res.status === 401 || res.status === 403) throw new Error("AI configuration error");
    if (res.status === 429) throw new Error("AI rate limit reached");
    if (!res.ok) throw new Error("AI service error");
    const json = await res.json();
    const text: string | undefined = json?.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text ?? "")
      .join("");
    if (!text?.trim()) throw new Error("AI returned no content");
    return text.trim();
  } finally {
    clearTimeout(t);
  }
}

/** Extract first {...} block so preamble text around JSON doesn't break validation. */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("AI returned malformed JSON");
  return JSON.parse(text.slice(start, end + 1));
}

export function isGeminiConfigured(): boolean {
  return !!process.env.GEMINI_API_KEY?.replace(/^"|"$/g, "").trim();
}
