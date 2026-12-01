"use client";

import { useState } from "react";
import { MapPin, Moon, Sun, SunMoon } from "lucide-react";
import { toast } from "sonner";
import type { ThemeMode } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useTheme } from "./theme-provider";

const time = (d: Date) => d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
const OPTIONS: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
  { value: "auto", label: "Auto", icon: SunMoon },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
];

/** Theme picker for the profile menu: Auto (sunrise/sunset) · Light · Dark. */
export function ThemeSwitch() {
  const { mode, setMode, today, place, locateMe, resetLocation } = useTheme();
  const [locating, setLocating] = useState(false);
  return (
    <div className="flex flex-col gap-2 px-2 py-1.5" onKeyDown={(e) => e.stopPropagation()}>
      <div className="text-xs font-medium text-muted-foreground">Theme</div>
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/[0.05] p-1" role="radiogroup" aria-label="Theme">
        {OPTIONS.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={mode === value}
            onClick={() => setMode(value)}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors",
              mode === value ? "bg-primary text-white shadow-sm" : "text-muted-foreground hover:bg-black/[0.05]",
            )}
          >
            <Icon className="size-3.5" /> {label}
          </button>
        ))}
      </div>
      {mode === "auto" && (
        <p className="text-[11px] leading-snug text-muted-foreground">
          {today ? <>Dark from {time(today.sunset)}, light from {time(today.sunrise)}</> : "Follows the sun"} · {place.label}{" "}
          {place.label === "Your location" ? (
            <button type="button" className="text-primary hover:underline" onClick={resetLocation}>use New Delhi</button>
          ) : (
            <button
              type="button"
              className="inline-flex items-center gap-0.5 text-primary hover:underline disabled:opacity-60"
              disabled={locating}
              onClick={async () => {
                setLocating(true);
                try {
                  await locateMe();
                  toast.success("Sun times now follow your location");
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : String(e));
                } finally {
                  setLocating(false);
                }
              }}
            >
              <MapPin className="size-3" /> {locating ? "Finding…" : "use my location"}
            </button>
          )}
        </p>
      )}
    </div>
  );
}
