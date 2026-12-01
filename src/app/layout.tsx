import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Toaster } from "@/components/ui/sonner";
import { Backdrop } from "@/components/backdrop";
import { APP_NAME, BRAND } from "@/lib/brand";
import { themeBootScript } from "@/lib/theme";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: "HTLB Systems internal recruitment tracker for ZBM and HOS hiring",
  applicationName: APP_NAME,
  appleWebApp: { capable: true, title: "HTLB Tracker", statusBarStyle: "default" },
  robots: { index: false, follow: false }, // internal tool: keep it out of search engines
};

export const viewport: Viewport = {
  themeColor: BRAND.forest,
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // suppressHydrationWarning: the <head> script adds class="dark" before React loads.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Sets light/dark before the first paint (no flash). See src/lib/theme.ts. */}
        <script dangerouslySetInnerHTML={{ __html: themeBootScript() }} />
      </head>
      <body className={`${GeistSans.variable} ${GeistMono.variable} font-sans`}>
        <ThemeProvider>
          <Backdrop />
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
