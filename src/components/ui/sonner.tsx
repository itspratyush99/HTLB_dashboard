"use client";

import { Toaster as Sonner } from "sonner";
import { useTheme } from "@/components/theme-provider";

/** App-wide toast container. Use `toast.success(...)` / `toast.error(...)` from "sonner". */
export function Toaster() {
  const { dark } = useTheme();
  return <Sonner position="top-right" richColors closeButton theme={dark ? "dark" : "light"} />;
}
