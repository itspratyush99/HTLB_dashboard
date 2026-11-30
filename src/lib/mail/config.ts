/**
 * Mail settings shared by the browser and the server (nothing secret here).
 * Secrets (the Apps Script URL and shared secret) live only in server env vars: see src/lib/mail/apps-script.ts.
 */
import type { Role } from "@/lib/candidates/types";

/** Job title shown in the welcome email for each role code. */
export const ROLE_TITLES: Record<Role, string> = {
  ZBM: "Zonal Business Manager (ZBM)",
  HOS: "Head of State (HOS)",
};

/** Fixed company details used in the email (from the original Apps Script). */
export const COMPANY_MAIL = {
  COMPANY_PHONE: "+91 92177 33489",
  COMPANY_EMAIL: "recruitments@htlbsystems.com",
  COMPANY_ADDRESS: "Gurugram, Haryana 122009",
  BUTTON1_TEXT: "Visit our Panel",
  BUTTON1_LINK: "https://htlbsystems.com",
  BUTTON2_TEXT: "HTLB Researches",
  BUTTON2_LINK: "https://www.youtube.com/@HedgeTradings",
} as const;

export const DEFAULT_SENDER_TITLE = "Senior HR";

/** Most candidates one "Send to selected" may cover (sent one after another). */
export const MAX_SELECTED_SEND = 10;
