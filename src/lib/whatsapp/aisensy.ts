/**
 * Sends one WhatsApp template message through an AI Sensy API campaign.
 *   POST https://backend.aisensy.com/campaign/t1/api/v2
 *   { apiKey, campaignName, destination, userName, source, templateParams, tags, attributes }
 * The key is read from the AISENSY_API_KEY environment variable (Vercel → Settings → Environment Variables).
 * It never reaches the browser, the database or the logs.
 */
import "server-only";

export const AISENSY_URL = process.env.AISENSY_API_URL?.trim() || "https://backend.aisensy.com/campaign/t1/api/v2";

export const aiSensyKeySet = () => !!process.env.AISENSY_API_KEY?.trim();

export interface AiSensyMessage {
  campaignName: string;
  destination: string; // 91XXXXXXXXXX
  userName: string;
  templateParams: string[];
  source?: string;
  media?: { url: string; filename: string }; // header image of the template
}

export type AiSensyResult = { ok: true } | { ok: false; error: string };

/** Turns AI Sensy's reply into a short sentence, without ever echoing the key. */
function describeError(status: number, body: string): string {
  let msg = body;
  try {
    const j = JSON.parse(body) as Record<string, unknown>;
    msg = String(j.message ?? j.error ?? j.errorMessage ?? j.msg ?? body);
  } catch {
    /* plain text */
  }
  const key = process.env.AISENSY_API_KEY?.trim();
  if (key) msg = msg.split(key).join("[key]");
  msg = msg.replace(/\s+/g, " ").trim().slice(0, 240);
  if (status === 401 || status === 403) return `AI Sensy refused the API key (${status}). Regenerate it and update AISENSY_API_KEY in Vercel.${msg ? ` ${msg}` : ""}`;
  return `AI Sensy ${status}${msg ? `: ${msg}` : ""}`;
}

export async function sendAiSensy(m: AiSensyMessage, timeoutMs = 20_000): Promise<AiSensyResult> {
  const apiKey = process.env.AISENSY_API_KEY?.trim();
  if (!apiKey) return { ok: false, error: "AISENSY_API_KEY is not set in Vercel." };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(AISENSY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        apiKey,
        campaignName: m.campaignName,
        destination: m.destination,
        userName: m.userName,
        source: m.source ?? "HTLB Tracker",
        templateParams: m.templateParams,
        ...(m.media ? { media: m.media } : {}),
        tags: [],
        attributes: {},
      }),
      signal: ctrl.signal,
      cache: "no-store",
    });
    const body = await res.text().catch(() => "");
    if (res.ok) {
      // A 200 with { success: false } (or "false") still means it wasn't sent.
      try {
        const j = JSON.parse(body) as Record<string, unknown>;
        if (j.success === false || j.success === "false") return { ok: false, error: describeError(res.status, body) };
      } catch {
        /* not JSON: a 200 is a success */
      }
      return { ok: true };
    }
    return { ok: false, error: describeError(res.status, body) };
  } catch (e) {
    const aborted = e instanceof Error && e.name === "AbortError";
    return { ok: false, error: aborted ? "AI Sensy didn't answer within 20 seconds." : `Couldn't reach AI Sensy: ${e instanceof Error ? e.message : String(e)}` };
  } finally {
    clearTimeout(timer);
  }
}

/** Runs `fn` over `items` with at most `limit` at a time, keeping the order of the results. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}
