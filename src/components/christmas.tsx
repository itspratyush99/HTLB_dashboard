"use client";

/**
 * Christmas theme (optional, per person): light snowfall, a Santa hat on the logo, a string of lights
 * under the header and "Merry Christmas!" under the name. On by default from 1 December to 6 January;
 * anyone can switch it off (or back on) from the profile menu. The choice is kept in this browser only.
 * Snow is left out for people whose device asks for reduced motion.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const KEY = "ct.christmas";
const EVENT = "ct:christmas";

/** 1 Dec – 6 Jan (India time). */
export function isChristmasSeason(now = new Date()): boolean {
  const ist = new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 60000);
  const m = ist.getMonth(), d = ist.getDate();
  return m === 11 || (m === 0 && d <= 6);
}

function read(): boolean {
  if (!isChristmasSeason()) return false;
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}
function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/** Whether the Christmas theme is showing (false on the server, so nothing jumps on load). */
export function useChristmas(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, read, () => false);
  const set = (v: boolean) => {
    try {
      localStorage.setItem(KEY, v ? "on" : "off");
    } catch {
      /* private mode: just this page */
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return [on, set];
}

/** Profile-menu switch. Only shown in the season. */
export function ChristmasToggle() {
  const [on, set] = useChristmas();
  const [season, setSeason] = useState(false);
  useEffect(() => setSeason(isChristmasSeason()), []);
  if (!season) return null;
  return (
    <DropdownMenuItem
      onSelect={(e) => {
        e.preventDefault();
        set(!on);
      }}
    >
      <span aria-hidden className="text-base leading-none">🎄</span>
      Christmas theme
      <span
        className={cn(
          "ml-auto inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors",
          on ? "justify-end bg-emerald-600" : "justify-start bg-black/15",
        )}
        role="switch"
        aria-checked={on}
      >
        <span className="size-3 rounded-full bg-white shadow" />
      </span>
    </DropdownMenuItem>
  );
}

/** Same switch as a plain button, for the phone menu. */
export function ChristmasToggleButton() {
  const [on, set] = useChristmas();
  const [season, setSeason] = useState(false);
  useEffect(() => setSeason(isChristmasSeason()), []);
  if (!season) return null;
  return (
    <button
      type="button"
      onClick={() => set(!on)}
      className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl bg-white/60 py-2 text-sm font-medium"
      role="switch"
      aria-checked={on}
    >
      <span aria-hidden>🎄</span> Christmas theme: {on ? "On" : "Off"}
    </button>
  );
}

/** Small Santa hat, sits on the top corner of the logo. */
export function SantaHat() {
  const [on] = useChristmas();
  if (!on) return null;
  return (
    <svg aria-hidden viewBox="0 0 40 34" className="pointer-events-none absolute -top-3 -right-2.5 z-10 w-6 rotate-[18deg] drop-shadow-sm">
      <path d="M5 26 C9 12 18 4 28 6 C33 7 36 12 37 17 L33 16 C31 13 28 12 25 13 C20 15 17 21 16 26 Z" fill="#d42f2f" />
      <rect x="2" y="24" width="20" height="7" rx="3.5" fill="#fff" stroke="#e5e7eb" strokeWidth="0.6" />
      <circle cx="35.5" cy="18.5" r="3.6" fill="#fff" stroke="#e5e7eb" strokeWidth="0.6" />
    </svg>
  );
}

/** "Merry Christmas!" in place of the subtitle. */
export function ChristmasSubtitle({ children }: { children: React.ReactNode }) {
  const [on] = useChristmas();
  return on ? <span className="block text-[11px] font-semibold text-[#c0392b] dark:text-[#ff8a80]">Merry Christmas!</span> : <>{children}</>;
}

const BULBS = ["#e53935", "#43a047", "#fbc02d", "#1e88e5"];

/** A thin string of twinkling lights along the bottom of the header. */
export function ChristmasLights() {
  const [on] = useChristmas();
  if (!on) return null;
  return (
    <div aria-hidden className="xmas-lights pointer-events-none absolute inset-x-0 -bottom-[7px] flex justify-around overflow-hidden px-2">
      {Array.from({ length: 36 }, (_, i) => (
        <span key={i} className="xmas-bulb" style={{ background: BULBS[i % BULBS.length], animationDelay: `${(i % 7) * 0.35}s`, color: BULBS[i % BULBS.length] }} />
      ))}
    </div>
  );
}

/** Light snowfall over the page. Never blocks clicks. */
export function Snowfall() {
  const [on] = useChristmas();
  // Positions are random but fixed for the visit (made after load, so the server and browser agree).
  const [seed, setSeed] = useState<number | null>(null);
  useEffect(() => setSeed(Math.random()), []);
  const flakes = useMemo(() => {
    if (seed === null) return [];
    let x = Math.floor(seed * 2 ** 31) || 1;
    const rnd = () => ((x = (x * 48271) % 2147483647) / 2147483647);
    return Array.from({ length: 34 }, () => ({
      left: rnd() * 100,
      size: 3 + rnd() * 4,
      duration: 11 + rnd() * 12,
      delay: -rnd() * 20,
      drift: (rnd() - 0.5) * 60,
      opacity: 0.45 + rnd() * 0.45,
    }));
  }, [seed]);
  if (!on || !flakes.length) return null;
  return (
    <div aria-hidden className="xmas-snow pointer-events-none fixed inset-0 z-30 overflow-hidden">
      {flakes.map((f, i) => (
        <span
          key={i}
          className="xmas-flake"
          style={
            {
              left: `${f.left}%`,
              width: f.size,
              height: f.size,
              opacity: f.opacity,
              animationDuration: `${f.duration}s`,
              animationDelay: `${f.delay}s`,
              "--drift": `${f.drift}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
