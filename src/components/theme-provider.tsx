"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { DEFAULT_PLACE, PLACE_KEY, THEME_KEY, nextSwitch, resolveDark, sunTimes, type SunPlace, type ThemeMode } from "@/lib/theme";

interface ThemeState {
  mode: ThemeMode;
  setMode: (m: ThemeMode) => void;
  dark: boolean;
  place: SunPlace;
  locateMe: () => Promise<void>;
  resetLocation: () => void;
  today: { sunrise: Date; sunset: Date } | null;
}
const Ctx = createContext<ThemeState | null>(null);
export const useTheme = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTheme outside ThemeProvider");
  return v;
};

const read = <T,>(key: string, fallback: T, parse: (s: string) => T): T => {
  try {
    const s = localStorage.getItem(key);
    return s ? parse(s) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
};

/**
 * Keeps <html class="dark"> right: on load (the <head> script already did the first paint), at the next
 * sunrise / sunset, when the tab comes back into view, and when the user changes the choice.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>("auto");
  const [place, setPlace] = useState<SunPlace>(DEFAULT_PLACE);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    setModeState(read<ThemeMode>(THEME_KEY, "auto", (s) => (["auto", "light", "dark"].includes(s) ? (s as ThemeMode) : "auto")));
    setPlace(read<SunPlace>(PLACE_KEY, DEFAULT_PLACE, (s) => {
      const p = JSON.parse(s);
      return typeof p?.lat === "number" && typeof p?.lon === "number" ? p : DEFAULT_PLACE;
    }));
  }, []);

  const dark = resolveDark(mode, now, place);

  useEffect(() => {
    const el = document.documentElement;
    el.classList.toggle("dark", dark);
    el.style.colorScheme = dark ? "dark" : "light";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0d1411" : "#1f4d36");
  }, [dark]);

  // Re-check at the next sunrise / sunset, every 10 minutes (sleep, clock changes) and on tab focus.
  useEffect(() => {
    const tick = () => setNow(new Date());
    const next = nextSwitch(new Date(), place.lat, place.lon);
    const timers = [window.setInterval(tick, 10 * 60 * 1000)];
    if (next) timers.push(window.setTimeout(tick, Math.min(next.getTime() - Date.now() + 1000, 2 ** 31 - 1)));
    const onVisible = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      timers.forEach((t) => (clearInterval(t), clearTimeout(t)));
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [place, now]);

  const setMode = useCallback((m: ThemeMode) => {
    setModeState(m);
    write(THEME_KEY, m);
    setNow(new Date());
  }, []);

  const locateMe = useCallback(
    () =>
      new Promise<void>((resolve, reject) => {
        if (!navigator.geolocation) return reject(new Error("This browser can't share its location."));
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            // Rounded to ~1 km: enough for sun times, kept only in this browser.
            const p = { lat: Math.round(pos.coords.latitude * 100) / 100, lon: Math.round(pos.coords.longitude * 100) / 100, label: "Your location" };
            setPlace(p);
            write(PLACE_KEY, JSON.stringify(p));
            setNow(new Date());
            resolve();
          },
          () => reject(new Error("Location not allowed. Sun times use New Delhi.")),
          { maximumAge: 24 * 3600 * 1000, timeout: 10000 },
        );
      }),
    [],
  );
  const resetLocation = useCallback(() => {
    setPlace(DEFAULT_PLACE);
    write(PLACE_KEY, null);
    setNow(new Date());
  }, []);

  const today = useMemo(() => sunTimes(now, place.lat, place.lon), [now, place]);
  const value = useMemo(() => ({ mode, setMode, dark, place, locateMe, resetLocation, today }), [mode, setMode, dark, place, locateMe, resetLocation, today]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
