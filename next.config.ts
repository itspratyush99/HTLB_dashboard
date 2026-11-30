import type { NextConfig } from "next";

const mailFiles = ["./src/lib/mail/templates/**/*", "./src/lib/mail/assets/**/*"];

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
