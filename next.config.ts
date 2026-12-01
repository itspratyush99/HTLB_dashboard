import type { NextConfig } from "next";

const mailFiles = [
  "./src/lib/mail/templates/**/*",
  "./src/lib/mail/assets/**/*",
  // pdfkit (used by the LOI PDF) loads its built-in fonts (Helvetica etc.) from these files at runtime with a
  // lookup Vercel's file tracer can't follow, so they must be listed. Without them the live site fails with
  // 'Cannot load the standard font "Helvetica" from pdfkit's package directory'.
  "./node_modules/pdfkit/js/standard-fonts/**/*",
];

const nextConfig: NextConfig = {
  // The LOI PDF library runs as plain Node code on the server, not bundled.
  serverExternalPackages: ["@react-pdf/renderer"],
  // The Mail pages read the email template, fonts and logo from disk: ship them with those functions on Vercel.
  // Keys are globs over route paths: "/mail" covers /mail and /mail/[id]; /mail-name draws the name pictures.
  outputFileTracingIncludes: {
    "/mail": mailFiles,
    "/mail-name/**": mailFiles,
  },
};

export default nextConfig;
