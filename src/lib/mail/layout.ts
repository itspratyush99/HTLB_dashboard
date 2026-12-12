/** The shared email design (templates/layout.html) with one email type's own parts put in. */
import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";

export const EMAIL_TEMPLATES = {
  loi: { title: "Welcome to HTLB Systems", bannerAlt: "HTLB Systems — Welcome to the team. Congratulations,", banner: "htlb-banner.gif" },
  assessment: { title: "HTLB Systems: Round 1 JD &amp; Assessment", bannerAlt: "HTLB Systems — Round 1 JD &amp; Assessment. You’re shortlisted,", banner: "banner-assessment.gif" },
} as const;

export type TemplateKey = keyof typeof EMAIL_TEMPLATES;

const read = (file: string) => readFileSync(path.join(process.cwd(), "src", "lib", "mail", "templates", file), "utf8").replace(/\r\n/g, "\n");

export function emailTemplate(key: TemplateKey): string {
  const t = EMAIL_TEMPLATES[key];
  // Functions as replacements: "$" in a template must stay a "$".
  return read("layout.html")
    .replace("{{TITLE}}", () => t.title)
    .replace("{{BANNER_ALT}}", () => t.bannerAlt)
    .replace("{{CONTENT}}", () => read(`${key}.content.html`))
    .replace("{{CLOSING}}", () => read(`${key}.closing.html`));
}
