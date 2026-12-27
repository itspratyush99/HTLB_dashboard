"use client";

/**
 * Seasonal look, by date (see lib/seasons.ts): a badge on the logo, a greeting under the name, a light
 * string along the top and a few falling or floating bits. Changes on its own through the year
 * (New Year, Sankranti, Republic Day, Holi, Eid, Independence Day, Ganesh Chaturthi, Navratri, Diwali,
 * Christmas… and winter / spring / summer / monsoon / autumn in between). The greeting and the
 * positions change a little on every visit.
 *
 * On by default; anyone can switch it off (or back on) from the profile menu. The choice is kept in
 * this browser. Moving bits are left out for people whose device asks for reduced motion, and never
 * block clicks.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { greetingFor, seasonFor, type Particles, type Season } from "@/lib/seasons";
import { cn } from "@/lib/utils";

const KEY = "ct.season";
const EVENT = "ct:season";

function readOn(): boolean {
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

/** The season showing now, or null when switched off (also null on the server, so nothing jumps). */
export function useSeason(): { season: Season | null; on: boolean; available: Season | null; set: (on: boolean) => void; seed: number } {
  const on = useSyncExternalStore(subscribe, readOn, () => false);
  const [available, setAvailable] = useState<Season | null>(null);
  const [seed, setSeed] = useState(0);
  useEffect(() => {
    setAvailable(seasonFor(new Date()));
    setSeed(Math.floor(Math.random() * 1_000_000) + 1);
  }, []);
  const set = (v: boolean) => {
    try {
      localStorage.setItem(KEY, v ? "on" : "off");
    } catch {
      /* private mode: just this page */
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return { season: on ? available : null, on, available, set, seed };
}

/** Profile-menu switch: "🎉 New Year theme". */
export function SeasonToggle() {
  const { on, available, set } = useSeason();
  if (!available) return null;
  return (
    <DropdownMenuItem
      onSelect={(e) => {
        e.preventDefault();
        set(!on);
      }}
    >
      <span aria-hidden className="text-base leading-none">
        {available.emoji}
      </span>
      {available.name} theme
      <span
        className={cn("ml-auto inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors", on ? "justify-end bg-emerald-600" : "justify-start bg-black/15")}
        role="switch"
        aria-checked={on}
      >
        <span className="size-3 rounded-full bg-white shadow" />
      </span>
    </DropdownMenuItem>
  );
}

/** Same switch as a plain button, for the phone menu. */
export function SeasonToggleButton() {
  const { on, available, set } = useSeason();
  if (!available) return null;
  return (
    <button
      type="button"
      onClick={() => set(!on)}
      className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl bg-white/60 py-2 text-sm font-medium dark:bg-white/10"
      role="switch"
      aria-checked={on}
    >
      <span aria-hidden>{available.emoji}</span> {available.name} theme: {on ? "On" : "Off"}
    </button>
  );
}

/** On the top corner of the logo: a Santa hat at Christmas, the season's emoji otherwise. */
export function SeasonBadge() {
  const { season } = useSeason();
  if (!season) return null;
  if (season.hat)
    return (
      <svg aria-hidden viewBox="0 0 40 34" className="pointer-events-none absolute -top-3 -right-2.5 z-10 w-6 rotate-[18deg] drop-shadow-sm">
        <path d="M5 26 C9 12 18 4 28 6 C33 7 36 12 37 17 L33 16 C31 13 28 12 25 13 C20 15 17 21 16 26 Z" fill="#d42f2f" />
        <rect x="2" y="24" width="20" height="7" rx="3.5" fill="#fff" stroke="#e5e7eb" strokeWidth="0.6" />
        <circle cx="35.5" cy="18.5" r="3.6" fill="#fff" stroke="#e5e7eb" strokeWidth="0.6" />
      </svg>
    );
  return (
    <span aria-hidden className="season-badge pointer-events-none absolute -top-2 -right-2 z-10 text-[13px] leading-none drop-shadow-sm">
      {season.emoji}
    </span>
  );
}

/** The greeting in place of the subtitle (a different one of the season's lines on each visit). */
export function SeasonGreeting({ children }: { children: React.ReactNode }) {
  const { season, seed } = useSeason();
  if (!season || !season.festival) return <>{children}</>;
  return (
    <span className="block truncate text-[11px] font-semibold" style={{ color: season.palette[0] === "#ffffff" ? season.palette[2] : season.palette[0] }}>
      {greetingFor(season, seed)}
    </span>
  );
}

/** A thin string of twinkling lights along the top of the page (festivals only). */
export function SeasonLights() {
  const { season } = useSeason();
  if (!season?.lights) return null;
  const p = season.palette;
  return (
    <div aria-hidden className="season-lights pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-30 flex h-3 justify-around overflow-hidden px-2 lg:left-16">
      {Array.from({ length: 40 }, (_, i) => (
        <span key={i} className="season-bulb" style={{ background: p[i % p.length], color: p[i % p.length], animationDelay: `${(i % 7) * 0.35}s` }} />
      ))}
    </div>
  );
}

const COUNT: Record<Particles, number> = { snow: 30, confetti: 26, petals: 18, colors: 12, rain: 28, sparkles: 18, leaves: 9, kites: 6, none: 0 };

/** The falling / floating bits for the season. */
export function SeasonParticles() {
  const { season, seed } = useSeason();
  const bits = useMemo(() => {
    if (!season || !seed) return [];
    let x = seed;
    const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647;
    const n = Math.round(COUNT[season.particles] * (season.festival ? 1 : 0.55));
    return Array.from({ length: n }, (_, i) => ({
      left: rnd() * 100,
      top: rnd() * 100,
      size: rnd(),
      duration: rnd(),
      delay: -rnd() * 20,
      drift: (rnd() - 0.5) * 80,
      spin: (rnd() - 0.5) * 720,
      color: season.palette[i % season.palette.length],
    }));
  }, [season, seed]);
  if (!season || !bits.length) return null;
  const kind = season.particles;

  return (
    <div aria-hidden className="season-bits pointer-events-none fixed inset-0 z-30 overflow-hidden">
      {bits.map((b, i) => {
        const base = { left: `${b.left}%`, animationDelay: `${b.delay}s`, "--drift": `${b.drift}px`, "--spin": `${b.spin}deg` } as React.CSSProperties;
        switch (kind) {
          case "snow": {
            const s = 3 + b.size * 4;
            return <span key={i} className="season-fall season-snow" style={{ ...base, width: s, height: s, opacity: 0.45 + b.size * 0.4, animationDuration: `${11 + b.duration * 12}s` }} />;
          }
          case "confetti":
            return (
              <span
                key={i}
                className="season-fall season-spin"
                style={{ ...base, width: 4 + b.size * 3, height: 7 + b.size * 5, background: b.color, borderRadius: 1, opacity: 0.75, animationDuration: `${9 + b.duration * 9}s` }}
              />
            );
          case "petals": {
            const s = 7 + b.size * 6;
            return (
              <span
                key={i}
                className="season-fall season-spin"
                style={{ ...base, width: s, height: s * 0.7, background: b.color, borderRadius: "70% 0 70% 0", opacity: 0.7, animationDuration: `${12 + b.duration * 10}s` }}
              />
            );
          }
          case "colors": {
            const s = 14 + b.size * 26;
            return (
              <span
                key={i}
                className="season-rise"
                style={{ ...base, width: s, height: s, background: b.color, borderRadius: 9999, opacity: 0.22, filter: "blur(6px)", animationDuration: `${16 + b.duration * 14}s` }}
              />
            );
          }
          case "rain":
            return (
              <span
                key={i}
                className="season-fall season-rain"
                style={{ ...base, "--drift": `${-20 - b.size * 20}px`, height: 10 + b.size * 10, animationDuration: `${1.3 + b.duration * 1.4}s` } as React.CSSProperties}
              />
            );
          case "sparkles":
            return (
              <span
                key={i}
                className="season-twinkle"
                style={{ left: `${b.left}%`, top: `${b.top}%`, color: b.color, fontSize: 8 + b.size * 8, animationDelay: `${b.delay / 4}s`, animationDuration: `${2.4 + b.duration * 2.6}s` }}
              >
                ✦
              </span>
            );
          case "leaves":
            return (
              <span key={i} className="season-fall season-spin" style={{ ...base, fontSize: 12 + b.size * 8, opacity: 0.8, animationDuration: `${14 + b.duration * 10}s` }}>
                🍂
              </span>
            );
          case "kites":
            return (
              <span key={i} className="season-kite" style={{ ...base, top: `${20 + b.top * 70}%`, fontSize: 14 + b.size * 10, opacity: 0.85, animationDuration: `${22 + b.duration * 16}s` }}>
                🪁
              </span>
            );
          default:
            return null;
        }
      })}
    </div>
  );
}

/** Everything that sits over the page (in the app layout). */
export function SeasonDecor() {
  return (
    <>
      <SeasonLights />
      <SeasonParticles />
    </>
  );
}
