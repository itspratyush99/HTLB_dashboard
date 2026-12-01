import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Small coloured pill. Pass `color` (a hex from the stages/interviewers tables)
 * to get a soft tinted background with readable text, e.g. stage badges.
 */
export function Badge({
  className,
  color,
  style,
  ...props
}: Omit<React.ComponentProps<"span">, "color"> & { color?: string | null }) {
  // The tint comes from CSS (.badge-tint) so dark mode can lighten the text.
  const tint = color ? ({ "--badge": color, ...style } as React.CSSProperties) : style;
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium",
        color ? "badge-tint" : "bg-secondary text-secondary-foreground",
        className,
      )}
      style={tint}
      {...props}
    />
  );
}
