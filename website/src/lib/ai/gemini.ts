import { config } from "@/lib/config";

const GEMINI_URL = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

/** Per-model cap. Two models stay inside the routes' 60s maxDuration. */
const ATTEMPT_TIMEOUT_MS = 20000;

/**
 * Statuses where the next model can plausibly answer: quota, capacity, deprecation, upstream 5xx.
 * 403 is included because Google scopes some denials per model — a blocked model must not
 * take the whole request down while the fallback is healthy.
 */
const RETRYABLE = new Set([403, 404, 429, 500, 502, 503, 504]);

function geminiKey(): string {
  const k = process.env.GEMINI_API_KEY?.replace(/^"|"$/g, "").trim();
  if (!k) throw new Error("AI features unavailable — GEMINI_API_KEY not configured");
  return k;
}

/** Google returns {error:{status,message,details[]}} — keep status + reason, drop the JSON noise. */
function reason(body: string): string {
  try {
    const e = JSON.parse(body)?.error;
    const detail = e?.details?.[0];
    const bits = [e?.status, detail?.reason, e?.message].filter(Boolean).map(String);
    return bits.join(" / ").slice(0, 160) || body.slice(0, 160);
  } catch {
    return body.slice(0, 160);
  }
}

/**
 * Minimal server-only Gemini call. No SDK dep — one fetch beats a client lib for 2 endpoints.
 * Walks `config.geminiModels` in order: a dead/deprecated/throttled model falls through to the
 * next instead of failing the whole request (3.x Flash has returned 429/503 "high demand").
 */
export async function geminiText(prompt: string, maxTokens = 2048, jsonMode = false): Promise<string> {
  const key = geminiKey();
  const failures: string[] = [];
  let fatal: string | null = null;

  for (const model of config.geminiModels) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ATTEMPT_TIMEOUT_MS);
    try {
      const res = await fetch(GEMINI_URL(model), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          // ponytail: thinking eats output budget and blew past the old 25s cap on 3.x models
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: maxTokens,
            thinkingConfig: { thinkingBudget: 0 },
            ...(jsonMode ? { responseMimeType: "application/json" } : {}),
          },
        }),
        signal: ctl.signal,
      });
      if (!res.ok) {
        const detail = reason(await res.text().catch(() => ""));
        // 400/401/403 are key/permission problems — another model will not fix those.
        if (res.status === 400 || res.status === 401 || res.status === 403) {
          fatal = `AI configuration error (${res.status}${detail ? `: ${detail}` : ""})`;
          break;
        }
        failures.push(`${model} ${res.status}${detail ? ` (${detail})` : ""}`);
        continue;
      }
      const json = await res.json();
      const text: string | undefined = json?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text ?? "")
        .join("");
      if (!text?.trim()) {
        failures.push(`${model} returned no content`);
        continue;
      }
      return text.trim();
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") {
        failures.push(`${model} timed out after ${ATTEMPT_TIMEOUT_MS / 1000}s`);
        continue;
      }
      failures.push(`${model} ${e instanceof Error ? e.message : "request failed"}`);
    } finally {
      clearTimeout(t);
    }
  }

  if (fatal) throw new Error(fatal);
  throw new Error(`AI service error — ${failures.join("; ") || "no model configured"}`);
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
