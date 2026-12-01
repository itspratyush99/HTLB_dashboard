/**
 * Light / dark theme. "Auto" follows the sun: dark from sunset to sunrise where you are.
 *
 * Sunrise and sunset are worked out on the device (standard sunrise equation, ±1–2 minutes), with
 * no internet lookup. Location: the one you allow with "Use my location", otherwise New Delhi
 * (IST). The choice is stored in this browser only (localStorage).
 *
 * `sunTimes` and `themeBootScript` must stay self-contained (no imports, only Math/Date): the boot
 * script is sent as text into <head> so the right theme is set before the first paint (no flash).
 */
export type ThemeMode = "auto" | "light" | "dark";
export interface SunPlace { lat: number; lon: number; label: string }

export const THEME_KEY = "ct.theme"; // "auto" | "light" | "dark"
export const PLACE_KEY = "ct.theme.place"; // JSON SunPlace
export const DEFAULT_PLACE: SunPlace = { lat: 28.6139, lon: 77.209, label: "New Delhi" };

/** Sunrise and sunset on the day of `date` (UTC Date objects); null when the sun doesn't rise/set. */
export function sunTimes(date: Date, lat: number, lon: number): { sunrise: Date; sunset: Date } | null {
  const rad = Math.PI / 180;
  const dayMs = 86400000;
  // The local calendar day at this longitude (UTC shifted by lon/15 hours), as days since 1 Jan 2000.
  const jDate = date.getTime() / dayMs + 2440587.5;
  const n = Math.floor(jDate + 0.5 + lon / 360) - 2451545;
  const jStar = n + 0.0009 - lon / 360; // mean solar noon of that day
  const M = (357.5291 + 0.98560028 * jStar) % 360;
  const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
  const L = (M + C + 180 + 102.9372) % 360;
  const jTransit = 2451545.0 + jStar + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * L * rad);
  const sinD = Math.sin(L * rad) * Math.sin(23.4397 * rad);
  const cosD = Math.cos(Math.asin(sinD));
  const cosW = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * sinD) / (Math.cos(lat * rad) * cosD);
  if (cosW < -1 || cosW > 1) return null;
  const w = Math.acos(cosW) / rad;
  const toDate = (j: number) => new Date((j - 2440587.5) * dayMs);
  return { sunrise: toDate(jTransit - w / 360), sunset: toDate(jTransit + w / 360) };
}

/** Is it dark (after sunset or before sunrise) at `now`? */
export function isNight(now: Date, lat: number, lon: number): boolean {
  const t = sunTimes(now, lat, lon);
  if (!t) return Math.abs(lat) > 60 && (now.getUTCMonth() < 2 || now.getUTCMonth() > 9) === lat > 0; // polar fallback
  return now < t.sunrise || now >= t.sunset;
}

/** Next moment the auto theme flips (the next sunrise or sunset after `now`). */
export function nextSwitch(now: Date, lat: number, lon: number): Date | null {
  for (let d = 0; d < 3; d++) {
    const t = sunTimes(new Date(now.getTime() + d * 86400000), lat, lon);
    if (!t) continue;
    for (const x of [t.sunrise, t.sunset]) if (x > now) return x;
  }
  return null;
}

export function resolveDark(mode: ThemeMode, now: Date, place: SunPlace): boolean {
  return mode === "dark" || (mode === "auto" && isNight(now, place.lat, place.lon));
}

/** Script for <head>: sets class="dark" before the page paints. */
export function themeBootScript(): string {
  return `(function(){try{
var sunTimes=${sunTimes.toString()};
var mode=localStorage.getItem(${JSON.stringify(THEME_KEY)})||"auto";
var p=${JSON.stringify(DEFAULT_PLACE)};try{var s=JSON.parse(localStorage.getItem(${JSON.stringify(PLACE_KEY)})||"null");if(s&&typeof s.lat==="number")p=s}catch(e){}
var now=new Date(),dark=mode==="dark";
if(mode==="auto"){var t=sunTimes(now,p.lat,p.lon);dark=t?(now<t.sunrise||now>=t.sunset):false}
if(dark)document.documentElement.classList.add("dark");
document.documentElement.style.colorScheme=dark?"dark":"light";
}catch(e){}})();`;
}
