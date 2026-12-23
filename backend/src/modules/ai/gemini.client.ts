import type { z } from "zod";
import { env } from "../../config/env";
import { getRedis } from "../../config/redis";

export type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };

export type GeminiResult<T> =
  | { ok: true; data: T; model: string }
  | { ok: false; reason: "no_api_key" | "rate_limited" | "timeout" | "http_error" | "invalid_output" | "network_error"; detail?: string };

export function geminiConfigured(): boolean {
  return env.gemini.apiKey.length > 0;
}

/**
 * Shared per-minute budget across both backend instances (Redis counter), so commentary and
 * listing requests together never exceed the configured free-tier rate.
 */
async function takeBudget(): Promise<boolean> {
  try {
    const key = `gemini:budget:${Math.floor(Date.now() / 60_000)}`;
    const used = await getRedis().incr(key);
    if (used === 1) await getRedis().expire(key, 70);
    return used <= env.gemini.requestsPerMinute;
  } catch {
    return true; // Redis unavailable: do not block the seller flow on a rate-limit counter.
  }
}

/**
 * Call Gemini with a JSON response schema, validate the output with Zod, and never throw.
 * Callers decide on a clearly labelled fallback when `ok` is false.
 */
export async function generateJson<T>(options: {
  prompt: string;
  schema: z.ZodType<T>;
  responseSchema: object;
  images?: GeminiPart[];
  timeoutMs?: number;
  maxOutputTokens?: number;
  temperature?: number;
}): Promise<GeminiResult<T>> {
  if (!geminiConfigured()) return { ok: false, reason: "no_api_key" };
  if (!(await takeBudget())) return { ok: false, reason: "rate_limited", detail: "local per-minute budget reached" };

  const model = env.gemini.model;
  let lastFailure: GeminiResult<T> = { ok: false, reason: "network_error" };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": env.gemini.apiKey },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: options.prompt }, ...(options.images ?? [])] }],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: options.responseSchema,
            temperature: options.temperature ?? 0.3,
            maxOutputTokens: options.maxOutputTokens ?? 1_024,
            // Short structured tasks do not need reasoning; minimal thinking cuts latency and
            // keeps thought tokens from eating the output budget.
            ...(model.startsWith("gemini-3") ? { thinkingConfig: { thinkingLevel: "minimal" } } : model.startsWith("gemini-2.5") ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
          },
        }),
      });
      if (response.status === 429 || response.status >= 500) {
        await response.body?.cancel();
        lastFailure = { ok: false, reason: response.status === 429 ? "rate_limited" : "http_error", detail: `HTTP ${response.status}` };
        if (attempt === 0) { await new Promise((resolve) => setTimeout(resolve, 600)); continue; }
        break;
      }
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 200);
        console.warn("Gemini request rejected", { status: response.status, detail });
        return { ok: false, reason: "http_error", detail: `HTTP ${response.status}` };
      }
      const payload = (await response.json()) as { candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
      const text = payload.candidates?.[0]?.content?.parts?.filter((part) => !part.thought).map((part) => part.text ?? "").join("") ?? "";
      const finishReason = payload.candidates?.[0]?.finishReason;
      let parsed: unknown;
      try { parsed = JSON.parse(text); } catch { return { ok: false, reason: "invalid_output", detail: `response was not JSON (finishReason=${finishReason ?? "none"})` }; }
      const validated = options.schema.safeParse(parsed);
      if (!validated.success) return { ok: false, reason: "invalid_output", detail: validated.error.issues[0]?.message };
      return { ok: true, data: validated.data, model };
    } catch (error) {
      const aborted = error instanceof Error && error.name === "AbortError";
      lastFailure = { ok: false, reason: aborted ? "timeout" : "network_error", detail: error instanceof Error ? error.message : undefined };
      if (attempt === 0 && !aborted) continue;
      break;
    } finally {
      clearTimeout(timer);
    }
  }
  console.warn("Gemini unavailable, using fallback", lastFailure.ok ? {} : { reason: lastFailure.reason, detail: lastFailure.detail });
  return lastFailure;
}
