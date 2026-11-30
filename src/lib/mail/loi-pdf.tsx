/**
 * Draws the Letter of Intent PDF (server only). Layout follows Email/sample LOI/HTLB_Systems_ZBM_LOI_Deepanshu.pdf:
 *   1 Letter of intent · 2 Responsibility of leadership · 3 Rewards of leadership · 4 Your journey forward
 * Everything that changes per candidate comes from LoiDetails; the wording per role comes from LOI_CONTENT.
 */
import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { Role } from "@/lib/candidates/types";
import { LOI_CONTENT, fillWording, inr, lpa, monthly, type LoiDetails } from "./loi";

const ASSETS = path.join(process.cwd(), "src", "lib", "mail", "assets");

/** Images are passed as bytes: react-pdf can't open Windows-style file paths. */
const png = (name: string) => ({ data: readFileSync(path.join(ASSETS, name)), format: "png" as const });
let images: { logo: ReturnType<typeof png>; watermark: ReturnType<typeof png> } | null = null;
const getImages = () => (images ??= { logo: png("htlb-mark.png"), watermark: png("htlb-watermark.png") });

let fontsRegistered = false;
function registerFonts() {
  if (fontsRegistered) return;
  Font.register({
    family: "DejaVu",
    fonts: [
      { src: path.join(ASSETS, "fonts", "DejaVuSans.ttf") },
      { src: path.join(ASSETS, "fonts", "DejaVuSans-Bold.ttf"), fontWeight: "bold" },
      { src: path.join(ASSETS, "fonts", "DejaVuSans-Oblique.ttf"), fontStyle: "italic" },
      { src: path.join(ASSETS, "fonts", "DejaVuSans-BoldOblique.ttf"), fontWeight: "bold", fontStyle: "italic" },
    ],
  });
  Font.registerHyphenationCallback((word) => [word]); // never break words with hyphens
  fontsRegistered = true;
}

const C = {
  ink: "#1f2a27",
  muted: "#5f6b67",
  forest: "#0b3d33",
  panel: "#083b33",
  panelDeep: "#062b25",
  gold: "#c8a15a",
  goldText: "#b48a3c",
  goldSoft: "#e9d9b4",
  card: "#faf8f3",
  stripe: "#f1f2f0",
};

const s = StyleSheet.create({
  page: { fontFamily: "DejaVu", fontSize: 8.6, color: C.ink, paddingTop: 0, paddingBottom: 50, paddingHorizontal: 45 },
  topBar: { position: "absolute", top: 0, left: 0, right: 0, height: 14, backgroundColor: C.panelDeep },
  watermark: { position: "absolute", top: 250, left: 117, width: 360, height: 360, opacity: 0.6 },
  header: { flexDirection: "row", alignItems: "center", marginTop: 30, paddingBottom: 11, borderBottomWidth: 0.8, borderBottomColor: C.gold },
  logoWrap: { width: 50, height: 50, borderRadius: 25, borderWidth: 0.8, borderColor: "#dcdcdc", alignItems: "center", justifyContent: "center", marginRight: 9 },
  logo: { width: 36, height: 36 },
  brand: { fontSize: 20, fontWeight: "bold", color: C.forest, letterSpacing: 0.4, lineHeight: 1.1 },
  tagline: { fontSize: 7.6, color: C.muted, marginTop: 1 },
  kicker: { fontSize: 6.6, fontWeight: "bold", color: C.goldText, marginTop: 17, letterSpacing: 0.3 },
  title: { fontSize: 19, fontWeight: "bold", color: C.forest, marginTop: 6, letterSpacing: 0.2, lineHeight: 1.15 },
  subtitle: { fontSize: 8, color: C.muted, marginTop: 2 },
  sectionRow: { flexDirection: "row", alignItems: "center", marginTop: 12, marginBottom: 5 },
  sectionNum: { fontSize: 7, fontWeight: "bold", color: C.goldText, width: 24 },
  sectionTitle: { fontSize: 10.2, fontWeight: "bold", color: C.forest },
  // react-pdf works out lineHeight from the element's own fontSize, so every text style sets both.
  para: { fontSize: 8.6, marginBottom: 6, lineHeight: 1.42 },
  detailsBox: { borderWidth: 0.8, borderColor: C.goldSoft, backgroundColor: "#f3f4f2", borderRadius: 6, paddingVertical: 10, paddingHorizontal: 14 },
  statsRow: { flexDirection: "row", gap: 9, marginTop: 4 },
  statCard: { flex: 1, borderWidth: 0.8, borderColor: C.goldSoft, backgroundColor: C.card, borderRadius: 6, paddingVertical: 12, alignItems: "center" },
  statValue: { fontSize: 13, fontWeight: "bold", color: C.forest },
  statLabel: { fontSize: 5.8, fontWeight: "bold", color: C.muted, marginTop: 4, letterSpacing: 0.3 },
  darkBox: { backgroundColor: C.panel, borderRadius: 6, borderWidth: 0.8, borderColor: C.gold, padding: 14, marginTop: 16 },
  darkKicker: { fontSize: 6.8, fontWeight: "bold", color: C.goldSoft, letterSpacing: 0.3, marginBottom: 7 },
  darkText: { fontSize: 8.6, color: "#ffffff", lineHeight: 1.42 },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
  respCard: { width: "49%", borderWidth: 0.8, borderColor: C.goldSoft, borderRadius: 6, paddingVertical: 9, paddingHorizontal: 10, marginBottom: 7, minHeight: 70 },
  respHead: { flexDirection: "row", alignItems: "center", marginBottom: 5 },
  respNum: { width: 22, height: 17, borderRadius: 3, backgroundColor: C.panel, color: "#ffffff", fontSize: 7, fontWeight: "bold", textAlign: "center", paddingTop: 3.5, marginRight: 9 },
  respTitle: { flex: 1, fontSize: 7.8, fontWeight: "bold", color: C.forest },
  respText: { fontSize: 7.4, color: C.ink, lineHeight: 1.4 },
  band: { backgroundColor: C.panel, borderRadius: 6, paddingVertical: 10, paddingHorizontal: 20, alignItems: "center", marginTop: 3 },
  bandTitle: { fontSize: 9.2, fontWeight: "bold", color: C.goldSoft, marginBottom: 5 },
  bandText: { fontSize: 7.6, color: "#ffffff", textAlign: "center", lineHeight: 1.4 },
  row: { flexDirection: "row", paddingVertical: 4.2, paddingHorizontal: 9 },
  rowLabel: { width: "40%", fontSize: 7.6, fontWeight: "bold", color: C.forest, lineHeight: 1.3, paddingRight: 8 },
  rowValue: { flex: 1, fontSize: 7.6, lineHeight: 1.3 },
  quoteBold: { fontSize: 8, fontWeight: "bold", color: C.forest, marginTop: 7, lineHeight: 1.4 },
  moneyRow: { flexDirection: "row", gap: 11 },
  moneyDark: { flex: 1, backgroundColor: C.panel, borderRadius: 6, borderWidth: 0.8, borderColor: C.gold, paddingVertical: 15, alignItems: "center" },
  moneyLight: { flex: 1, backgroundColor: C.card, borderRadius: 6, borderWidth: 0.8, borderColor: C.gold, paddingVertical: 15, alignItems: "center" },
  moneyValue: { fontSize: 19, fontWeight: "bold", lineHeight: 1.15 },
  moneyLabel: { fontSize: 6.4, fontWeight: "bold", marginTop: 6, letterSpacing: 0.3 },
  fine: { fontSize: 7, color: C.muted, marginTop: 6, lineHeight: 1.4 },
  stepRow: { flexDirection: "row", alignItems: "center", borderRadius: 6, paddingVertical: 8, paddingHorizontal: 13, marginBottom: 6 },
  stepNum: { width: 32, fontSize: 12, fontWeight: "bold", color: C.gold },
  stepTitle: { fontSize: 8.4, fontWeight: "bold", color: "#ffffff" },
  stepNote: { fontSize: 6.6, color: C.goldSoft, marginTop: 2 },
  stepPay: { width: "38%", fontSize: 8.4, fontWeight: "bold", color: "#ffffff", textAlign: "center" },
  listRow: { flexDirection: "row", marginBottom: 2.5, marginLeft: 6 },
  listNum: { width: 15, color: C.goldText, fontSize: 7.6 },
  footer: { position: "absolute", top: 800, left: 45, right: 45, borderTopWidth: 0.8, borderTopColor: C.goldSoft, paddingTop: 6, flexDirection: "row", justifyContent: "space-between" },
  footerText: { fontSize: 6, fontWeight: "bold", color: C.forest, letterSpacing: 0.3 },
});

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <Page size="A4" style={s.page}>
      <View style={s.topBar} fixed />
      {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image, not an HTML img */}
      <Image src={getImages().watermark} style={s.watermark} fixed />
      <View style={s.header}>
        <View style={s.logoWrap}>
          {/* eslint-disable-next-line jsx-a11y/alt-text */}
          <Image src={getImages().logo} style={s.logo} />
        </View>
        <View>
          <Text style={s.brand}>HTLB SYSTEMS</Text>
          <Text style={s.tagline}>Enriching Knowledge, Empowering Nations.</Text>
        </View>
      </View>
      {children}
      <View style={s.footer} fixed>
        <Text style={s.footerText}>HTLB SYSTEMS  |  CONFIDENTIAL  •  LETTER OF INTENT</Text>
        <Text style={s.footerText} render={({ pageNumber, totalPages }) => `${String(pageNumber).padStart(2, "0")} / ${String(totalPages).padStart(2, "0")}`} />
      </View>
    </Page>
  );
}

function Section({ n, title }: { n: number; title: string }) {
  return (
    <View style={s.sectionRow} wrap={false}>
      <Text style={s.sectionNum}>{String(n).padStart(2, "0")}</Text>
      <Text style={s.sectionTitle}>{title}</Text>
    </View>
  );
}

function Heading({ kicker, title, subtitle }: { kicker: string; title: string; subtitle: string }) {
  return (
    <>
      <Text style={s.kicker}>{kicker}</Text>
      <Text style={s.title}>{title}</Text>
      <Text style={s.subtitle}>{subtitle}</Text>
    </>
  );
}

function Rows({ rows }: { rows: [string, string][] }) {
  return (
    <View>
      {rows.map(([label, value], i) => (
        <View key={label} style={[s.row, i % 2 === 0 ? { backgroundColor: C.stripe } : {}]} wrap={false}>
          <Text style={s.rowLabel}>{label}</Text>
          <Text style={s.rowValue}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

export function LoiDocument({ role, loi }: { role: Role; loi: LoiDetails }) {
  const content = LOI_CONTENT[role];
  const w = (t: string) => fillWording(t, loi);
  const code = loi.designationCode.trim();
  const designation = loi.designation.trim();
  const name = loi.candidateName.trim();

  return (
    <Document title={`Letter of Intent: ${name}`} author="HTLB Systems" subject={`${designation} (${code})`} creator="HTLB Candidate Tracker">
      {/* 1. Letter of intent */}
      <Shell>
        <Heading kicker="FORMAL COMMUNICATION / EXECUTIVE LEADERSHIP" title="LETTER OF INTENT" subtitle={`${designation.toUpperCase()} (${code}) | ${loi.roleTagline.trim().toUpperCase()}`} />
        <Section n={1} title="CANDIDATE DETAILS" />
        <View style={s.detailsBox}>
          <Text style={{ fontSize: 10 }}>Candidate Name: {name}</Text>
        </View>
        <Section n={2} title="FORMAL COMMUNICATION" />
        <Text style={[s.para, { color: C.forest }]}>Dear {name},</Text>
        {content.intro.map((p, i) => (
          <Text key={i} style={s.para}>{w(p)}</Text>
        ))}
        <Section n={3} title="YOUR PROPOSED LEADERSHIP OPPORTUNITY" />
        <View style={s.statsRow} wrap={false}>
          <View style={s.statCard}><Text style={s.statValue}>{lpa(loi.annualCtc)}</Text><Text style={s.statLabel}>ANNUAL FIXED CTC</Text></View>
          <View style={s.statCard}><Text style={s.statValue}>{code}</Text><Text style={s.statLabel}>LEADERSHIP DESIGNATION</Text></View>
          <View style={s.statCard}><Text style={s.statValue}>{content.growthLabel}</Text><Text style={s.statLabel}>PERFORMANCE-LED</Text></View>
        </View>
        <View style={s.darkBox} wrap={false}>
          <Text style={s.darkKicker}>LEADERSHIP STATEMENT</Text>
          <Text style={[s.darkText, { fontSize: 9 }]}>{content.leadershipStatement}</Text>
        </View>
        <Text style={[s.para, { marginTop: 16, fontSize: 8 }]}>{content.closing}</Text>
      </Shell>

      {/* 2. Responsibility of leadership */}
      <Shell>
        <Heading kicker={w(content.mandateKicker)} title="THE RESPONSIBILITY OF LEADERSHIP" subtitle="Develop Relationships. Drive Growth. Represent Excellence." />
        <Section n={1} title="YOUR ROLE IN HTLB SYSTEMS" />
        <Text style={s.para}>{w(content.roleIntro)}</Text>
        <Section n={2} title="SIX CORE LEADERSHIP RESPONSIBILITIES" />
        <View style={s.grid}>
          {content.responsibilities.map((r, i) => (
            <View key={r.title} style={s.respCard} wrap={false}>
              <View style={s.respHead}>
                <Text style={s.respNum}>{String(i + 1).padStart(2, "0")}</Text>
                <Text style={s.respTitle}>{r.title}</Text>
              </View>
              <Text style={s.respText}>{r.text}</Text>
            </View>
          ))}
        </View>
        <View style={s.band} wrap={false}>
          <Text style={s.bandTitle}>INTEGRITY | OWNERSHIP | ACCOUNTABILITY | EXECUTION</Text>
          <Text style={s.bandText}>{w(content.bandText)}</Text>
        </View>
        <Section n={3} title="WORK STRUCTURE" />
        <Rows
          rows={[
            ["Position", designation],
            ["Work Structure", loi.workStructure.trim()],
            ["Working Days", loi.workingDays.trim()],
            ["Reporting Structure", loi.reportingTo.trim()],
            ["Business Model", loi.businessModel.trim()],
            ["Performance Review", loi.performanceReview.trim()],
          ]}
        />
        <Text style={s.quoteBold}>{content.zoneQuote}</Text>
      </Shell>

      {/* 3. Rewards of leadership */}
      <Shell>
        <Heading kicker="REWARDS AND PROFESSIONAL GROWTH" title="THE REWARDS OF LEADERSHIP" subtitle="Competitive Compensation. Performance Recognition. Career Advancement." />
        <Section n={1} title="FIXED COMPENSATION STRUCTURE" />
        <View style={s.moneyRow} wrap={false}>
          <View style={s.moneyDark}>
            <Text style={[s.moneyValue, { color: "#ffffff" }]}>₹{inr(loi.annualCtc)}</Text>
            <Text style={[s.moneyLabel, { color: C.goldSoft }]}>ANNUAL FIXED CTC</Text>
          </View>
          <View style={s.moneyLight}>
            <Text style={[s.moneyValue, { color: C.forest }]}>₹{inr(monthly(loi.annualCtc))}</Text>
            <Text style={[s.moneyLabel, { color: C.muted }]}>MONTHLY CTC EQUIVALENT</Text>
          </View>
        </View>
        <Text style={[s.para, { marginTop: 10, fontSize: 8 }]}>
          Proposed fixed CTC is ₹{inr(loi.annualCtc)} annually (₹{inr(monthly(loi.annualCtc))} monthly equivalent). Salary components, statutory deductions, eligibility, and payment conditions will be determined by the formal appointment documentation.
        </Text>
        <Section n={2} title="ADDITIONAL BENEFITS & PERFORMANCE INCENTIVES" />
        <Rows
          rows={[
            ["Joining Bonus", `₹${inr(loi.joiningBonus)}`],
            ["Monthly Lead Allocation", loi.monthlyLeads.trim()],
            ["Initial Closure Benchmark", `${loi.closureBenchmark} qualifying closure${loi.closureBenchmark === 1 ? "" : "s"} per month`],
            ["Additional Closure Incentive", `₹${inr(loi.additionalIncentive)} per qualifying closure above ${loi.closureBenchmark}`],
            ["Annual LTC (Once Fixed)", `Up to ₹${inr(loi.annualLtc)}`],
            ["Employment Confirmation to Permanent Employment Contract", loi.confirmationCondition.trim()],
          ]}
        />
        <Text style={s.fine}>
          Bonuses, incentives, leads, confirmation, and benefits remain subject to eligibility, formal appointment terms, and company policy. Lead allocation and conversions are not guaranteed.
        </Text>
        <Section n={3} title="STRUCTURED LEADERSHIP CAREER PATH" />
        {loi.careerPath.map((step, i) => (
          <View key={i} style={[s.stepRow, { backgroundColor: i % 2 === 0 ? C.panelDeep : C.panel }]} wrap={false}>
            <Text style={s.stepNum}>{String(i + 1).padStart(2, "0")}</Text>
            <View style={{ flex: 1 }}>
              <Text style={s.stepTitle}>{step.title.trim().toUpperCase()}</Text>
              {step.note.trim() ? <Text style={s.stepNote}>{step.note.trim()}</Text> : null}
            </View>
            <Text style={s.stepPay}>{step.pay.trim()}</Text>
          </View>
        ))}
        <Text style={s.fine}>
          Promotions and compensation changes are not automatic. Advancement depends on performance, suitability, organizational needs, eligibility, and formal approval.
        </Text>
      </Shell>

      {/* 4. Your journey forward */}
      <Shell>
        <Heading kicker="APPOINTMENT AND PROFESSIONAL STANDARDS" title="YOUR JOURNEY FORWARD" subtitle="Professional Excellence. Structured Development. Long-Term Opportunity." />
        <Section n={1} title="PROFESSIONAL ORIENTATION" />
        <Text style={s.para}>{content.orientation}</Text>
        <Section n={2} title="LEADERSHIP DEVELOPMENT & SUPPORT" />
        <Text style={s.para}>{w(content.development)}</Text>
        <Section n={3} title="FINAL SELECTION & APPOINTMENT FORMALITIES" />
        <Text style={s.para}>This Letter of Intent is not a final confirmation of employment. Appointment remains subject to the applicable requirements, which may include:</Text>
        {[
          "Remaining interviews and selection formalities",
          "Verification of documents and professional credentials",
          "Satisfactory completion of required assessments",
          "Acceptance of company policies and confidentiality obligations",
          "Issuance and acceptance of the official appointment letter",
        ].map((t, i) => (
          <View key={t} style={s.listRow}>
            <Text style={s.listNum}>{String(i + 1).padStart(2, "0")}</Text>
            <Text style={{ fontSize: 7.8 }}>{t}</Text>
          </View>
        ))}
        <Section n={4} title="CONFIDENTIALITY & RESPONSIBLE CONDUCT" />
        <Text style={s.para}>
          Safeguard all non-public information acquired during selection, induction, or employment, including proprietary business information, research systems, investor information, internal communications, processes, and training resources. Statements concerning financial markets, research outcomes, or investor results must be accurate, authorized, and legally compliant.
        </Text>
        <Section n={5} title="STATUS OF THIS LETTER" />
        <Text style={s.para}>{w(content.statusText)}</Text>
        <View style={[s.darkBox, { padding: 17 }]} wrap={false}>
          <Text style={{ fontSize: 12, fontWeight: "bold", color: C.goldSoft, marginBottom: 8 }}>A NEW CHAPTER IN LEADERSHIP</Text>
          <Text style={[s.darkText, { fontSize: 9, marginBottom: 9 }]}>
            “The opportunity to lead carries the responsibility to build trust, deliver results, and create lasting professional value.”
          </Text>
          <Text style={[s.darkText, { fontSize: 7.8, marginBottom: 12 }]}>
            We appreciate your interest and your time invested in the selection process. We look forward to the possibility of your contribution to our business development and leadership objectives.
          </Text>
          <Text style={{ fontSize: 7.8, color: C.goldSoft }}>Regards, HUMAN RESOURCES DEPARTMENT | HTLB SYSTEMS</Text>
        </View>
      </Shell>
    </Document>
  );
}

/** The finished PDF as bytes. */
export async function renderLoiPdf(role: Role, loi: LoiDetails): Promise<Buffer> {
  registerFonts();
  return renderToBuffer(<LoiDocument role={role} loi={loi} />);
}
