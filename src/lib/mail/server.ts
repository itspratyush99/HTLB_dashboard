/** Server-only helpers for the Mail section: the template file and the public picture address. */
import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";

let template: string | null = null;

/** The welcome-email HTML exactly as designed (Email/htlb-email-kit/template/welcome-email.html). */
export function welcomeTemplate(): string {
  template ??= readFileSync(path.join(process.cwd(), "src", "lib", "mail", "templates", "welcome-email.html"), "utf8");
  return template;
}

/**
 * Public https folder holding the 5 email pictures (public/email/ in this app).
 * Email apps load them from here, so it must be the live site, not localhost.
 */
export function emailAssetBaseUrl(): string {
  const set = process.env.EMAIL_ASSET_BASE_URL?.trim();
  if (set) return set.replace(/\/?$/, "/");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  return vercel ? `https://${vercel}/email/` : "https://htlb-dashboard.vercel.app/email/";
}

/**
 * Where "Send test" may go: the sender's own login email first, then the addresses in MAIL_TEST_ADDRESSES
 * (comma-separated). Only these are accepted, so test mode can't be used to email anyone else.
 */
export function testAddresses(senderEmail: string): string[] {
  const extra = (process.env.MAIL_TEST_ADDRESSES ?? "").split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
  const seen = new Set<string>();
  return [senderEmail, ...extra].filter((a) => {
    const k = a.toLowerCase();
    if (!a || seen.has(k) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a)) return false;
    seen.add(k);
    return true;
  });
}

/** For the preview inside the dashboard: the pictures load from this same site (works on localhost too). */
export const PREVIEW_ASSET_BASE = "/email/";
