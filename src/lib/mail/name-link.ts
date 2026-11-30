/**
 * Signed links to the name picture, drawn on request by /mail-name/<file>.png (no storage anywhere).
 * The signature uses MAIL_APPS_SCRIPT_SECRET, so only names this dashboard put into an email can be drawn:
 * nobody can use the link to make HTLB-styled pictures of other text.
 */
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

const sig = (name: string) =>
  createHmac("sha256", process.env.MAIL_APPS_SCRIPT_SECRET ?? "")
    .update(`name-image:v1:${name}`)
    .digest("hex")
    .slice(0, 32);

/** "Vaarun Gandhi" → "VmFhcnVuIEdhbmRoaQ.<signature>.png" */
export function nameImageFile(name: string): string {
  return `${Buffer.from(name, "utf8").toString("base64url")}.${sig(name)}.png`;
}

/** The name inside a file name from nameImageFile, or null if it was changed or not signed by us. */
export function nameFromImageFile(file: string): string | null {
  const m = /^([A-Za-z0-9_-]{1,400})\.([0-9a-f]{32})\.png$/.exec(file);
  if (!m || !process.env.MAIL_APPS_SCRIPT_SECRET) return null;
  const name = Buffer.from(m[1], "base64url").toString("utf8");
  const expected = Buffer.from(sig(name));
  const given = Buffer.from(m[2]);
  return expected.length === given.length && timingSafeEqual(expected, given) && name.trim() ? name : null;
}

/**
 * The dashboard's public address when it can serve the name pictures itself (on Vercel, or PUBLIC_APP_URL),
 * else null: on a laptop, mail apps can't reach localhost, so the script hosts the picture on Drive instead.
 */
export function publicAppUrl(): string | null {
  const set = process.env.PUBLIC_APP_URL?.trim();
  if (set) return set.replace(/\/+$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  return vercel ? `https://${vercel}` : null;
}
