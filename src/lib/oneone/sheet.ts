/**
 * Reads the portal's Google Sheet through the Apps Script (apps-script/OneOneSync.gs) for "Sync now".
 * ONEONE_SHEET_URL = the script's web app URL; it answers only with the shared secret ONEONE_SYNC_SECRET.
 */
import "server-only";

export const sheetUrlSet = () => !!process.env.ONEONE_SHEET_URL?.trim() && !!process.env.ONEONE_SYNC_SECRET?.trim();

export async function fetchSheetValues(): Promise<unknown[][]> {
  const url = process.env.ONEONE_SHEET_URL?.trim();
  const secret = process.env.ONEONE_SYNC_SECRET?.trim();
  if (!url || !secret) throw new Error("ONEONE_SHEET_URL or ONEONE_SYNC_SECRET is missing in Vercel.");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25_000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ secret, action: "rows" }),
      redirect: "follow",
      signal: ctrl.signal,
      cache: "no-store",
    });
    const text = await res.text();
    let j: { ok?: boolean; error?: string; values?: unknown[][] };
    try {
      j = JSON.parse(text);
    } catch {
      throw new Error(`The sheet script answered with something that isn't JSON (${res.status}). Check that it's deployed as a web app with access "Anyone".`);
    }
    if (!j.ok || !Array.isArray(j.values)) throw new Error(j.error || "The sheet script didn't send any rows.");
    return j.values;
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") throw new Error("The sheet script didn't answer within 25 seconds.");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
