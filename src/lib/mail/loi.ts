/**
 * Letter of Intent (LOI): the editable details, their defaults per role, and the fixed wording per role.
 * The layout follows Email/sample LOI/HTLB_Systems_ZBM_LOI_Deepanshu.pdf; the PDF itself is drawn in loi-pdf.tsx.
 * Pure data + formatting, usable in the browser (form) and on the server (PDF).
 */
import type { Role } from "@/lib/candidates/types";

export interface CareerStep {
  title: string; // "SENIOR ZBM"
  note: string; // "10 qualifying closures"
  pay: string; // "₹36 LPA fixed CTC"
}

/** Everything in the LOI that can change per candidate. Amounts are whole rupees. */
export interface LoiDetails {
  candidateName: string;
  designation: string; // "Zonal Business Manager"
  designationCode: string; // "ZBM"
  roleTagline: string; // "BUSINESS GROWTH & ZONAL LEADERSHIP"
  annualCtc: number;
  joiningBonus: number;
  monthlyLeads: string;
  closureBenchmark: number; // qualifying closures per month
  additionalIncentive: number; // per qualifying closure above the benchmark
  annualLtc: number;
  confirmationCondition: string;
  workStructure: string;
  workingDays: string;
  reportingTo: string;
  businessModel: string;
  performanceReview: string;
  careerPath: CareerStep[];
}

const CAREER_PATH: CareerStep[] = [
  { title: "ZONAL BUSINESS MANAGER", note: "Entry into zonal leadership", pay: "₹24 LPA fixed CTC" },
  { title: "SENIOR ZBM", note: "10 qualifying closures", pay: "₹36 LPA fixed CTC" },
  { title: "HEAD OF STATE (HOS)", note: "25 cumulative qualifying closures", pay: "Indicative ₹60 LPA fixed CTC" },
  { title: "SENIOR HEAD OF STATE", note: "50+ closures & state leadership", pay: "Potential above ₹1.2 Cr annually" },
];

/**
 * Starting values per role. ZBM is taken from the sample LOI.
 * HOS is a first draft (the sample is a ZBM letter): check these figures before sending real HOS letters.
 */
export const LOI_DEFAULTS: Record<Role, Omit<LoiDetails, "candidateName">> = {
  ZBM: {
    designation: "Zonal Business Manager",
    designationCode: "ZBM",
    roleTagline: "BUSINESS GROWTH & ZONAL LEADERSHIP",
    annualCtc: 2400000,
    joiningBonus: 50000,
    monthlyLeads: "Approximately 30 qualified investor leads",
    closureBenchmark: 3,
    additionalIncentive: 100000,
    annualLtc: 200000,
    confirmationCondition: "Subject to 5 qualifying closures and policy",
    workStructure: "Remote / Allocated Zone",
    workingDays: "5 Days per Week",
    reportingTo: "Head of State (HOS)",
    businessModel: "Investor Relationship & Business Development",
    performanceReview: "Periodic Assessment",
    careerPath: CAREER_PATH,
  },
  HOS: {
    designation: "Head of State",
    designationCode: "HOS",
    roleTagline: "STATE LEADERSHIP & BUSINESS GROWTH",
    annualCtc: 6000000,
    joiningBonus: 100000,
    monthlyLeads: "Leads allocated through the state ZBM network",
    closureBenchmark: 5,
    additionalIncentive: 150000,
    annualLtc: 300000,
    confirmationCondition: "Subject to qualifying state performance and policy",
    workStructure: "Remote / Allocated State",
    workingDays: "5 Days per Week",
    reportingTo: "Company Management",
    businessModel: "State Leadership, Investor Relationship & Business Development",
    performanceReview: "Periodic Assessment",
    careerPath: CAREER_PATH,
  },
};

export function defaultLoi(role: Role, candidateName: string): LoiDetails {
  const d = LOI_DEFAULTS[role];
  return { ...d, candidateName, careerPath: d.careerPath.map((s) => ({ ...s })) };
}

// ---------------------------------------------------------------- formatting

/** 2400000 → "24,00,000" (Indian grouping). */
export function inr(n: number): string {
  return Math.round(n).toLocaleString("en-IN");
}

/** 2400000 → "₹24 LPA", 2450000 → "₹24.5 LPA". */
export function lpa(n: number): string {
  const l = Math.round((n / 100000) * 100) / 100;
  return `₹${l.toLocaleString("en-IN", { maximumFractionDigits: 2 })} LPA`;
}

export function monthly(annual: number): number {
  return Math.round(annual / 12);
}

export function loiProblems(l: Partial<LoiDetails>): string[] {
  const p: string[] = [];
  const text: [keyof LoiDetails, string][] = [
    ["candidateName", "LOI candidate name"],
    ["designation", "LOI designation"],
    ["designationCode", "LOI designation code"],
    ["monthlyLeads", "Monthly lead allocation"],
    ["confirmationCondition", "Confirmation condition"],
    ["workStructure", "Work structure"],
    ["workingDays", "Working days"],
    ["reportingTo", "LOI reporting structure"],
    ["businessModel", "Business model"],
    ["performanceReview", "Performance review"],
  ];
  for (const [k, label] of text) if (!String(l[k] ?? "").trim()) p.push(`${label} is empty`);
  const money: [keyof LoiDetails, string][] = [
    ["annualCtc", "Annual CTC"],
    ["joiningBonus", "Joining bonus"],
    ["additionalIncentive", "Additional closure incentive"],
    ["annualLtc", "Annual LTC"],
  ];
  for (const [k, label] of money) {
    const v = l[k];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) p.push(`${label} must be an amount in rupees`);
  }
  if (!(typeof l.annualCtc === "number" && l.annualCtc > 0)) p.push("Annual CTC must be more than 0");
  if (typeof l.closureBenchmark !== "number" || !Number.isInteger(l.closureBenchmark) || l.closureBenchmark < 0) p.push("Closure benchmark must be a whole number");
  if (!Array.isArray(l.careerPath) || l.careerPath.length === 0) p.push("Career path needs at least one step");
  return [...new Set(p)];
}

// ---------------------------------------------------------------- fixed wording per role

export interface LoiContent {
  /** Page 1 paragraphs (after "Dear <name>,"). {D} = designation, {C} = code. */
  intro: string[];
  growthLabel: string;
  leadershipStatement: string;
  closing: string;
  mandateKicker: string;
  roleIntro: string;
  responsibilities: { title: string; text: string }[];
  bandText: string;
  zoneQuote: string;
  orientation: string;
  development: string;
  statusText: string;
}

const SHARED = {
  leadershipStatement:
    "“Leadership is defined not only by the position you hold, but by the responsibility you accept, the relationships you build, and the value you create.”",
  closing: "We look forward to the possibility of a professional association built on mutual respect, meaningful responsibilities, and sustainable business growth.",
  orientation:
    "After successful selection and applicable appointment requirements, the candidate may participate in structured orientation covering company business operations, investor relationship procedures, approved training and research offerings, professional communication, lead follow-ups, CRM systems, and performance standards.",
};

export const LOI_CONTENT: Record<Role, LoiContent> = {
  ZBM: {
    ...SHARED,
    intro: [
      "We are pleased to convey HTLB Systems' intention to offer you the position of {D} ({C}), subject to successful completion of the organization's applicable selection and appointment formalities.",
      "This opportunity represents a significant professional responsibility within the company's business development and investor relationship framework. As a prospective {D}, you will contribute to expanding zonal operations, strengthening professional investor relationships, and supporting long-term growth objectives.",
      "The role is intended for individuals who demonstrate excellent communication, sound professional judgment, business development capability, disciplined execution, and leadership potential. Your progression through the selection process reflects our interest in your capabilities and potential contribution.",
      "We believe sustainable business leadership is built on trust, accountability, continuous learning, and meaningful professional relationships.",
    ],
    growthLabel: "GROWTH",
    mandateKicker: "{C} LEADERSHIP MANDATE",
    roleIntro:
      "The {D} is an important part of HTLB Systems’ structured business development network. The role combines regional leadership, investor engagement, relationship management, business conversion, and operational accountability. You will work toward defined objectives independently while coordinating with the Head of State (HOS) and authorized company representatives.",
    responsibilities: [
      { title: "ZONAL BUSINESS DEVELOPMENT", text: "Manage allocated-zone activities, identify growth opportunities, strengthen professional networks, and contribute to regional expansion." },
      { title: "INVESTOR RELATIONSHIP MANAGEMENT", text: "Build professional relationships with prospective investors and qualified networks through consultative engagement and consistent follow-up." },
      { title: "LEAD ENGAGEMENT & COORDINATION", text: "Engage qualified investor leads through the HOS structure; coordinate presentations, webinars, meetings, and follow-ups." },
      { title: "BUSINESS PERFORMANCE & CONVERSIONS", text: "Work toward defined conversion targets through responsible communication, systematic lead engagement, and structured execution." },
      { title: "OPERATIONAL DISCIPLINE & REPORTING", text: "Maintain CRM records, engagement histories, follow-up schedules, pipeline information, and periodic performance reports." },
      { title: "PROFESSIONAL ETHICS & REPRESENTATION", text: "Protect confidentiality, comply with relevant requirements, and avoid unauthorized investment advice or guaranteed-profit claims." },
    ],
    bandText: "The {C} position calls for independent relationship management, a leadership mindset, and consistent contribution to measurable organizational objectives.",
    zoneQuote: "“Your zone represents your area of responsibility, your professional network, and your opportunity to demonstrate business leadership.”",
    development:
      "HTLB Systems may provide relevant training materials, process guidance, structured review mechanisms, and business development resources. The {C} is expected to participate actively in required training and remain familiar with applicable company procedures and policies.",
    statusText:
      "This LOI communicates the company’s preliminary intention to proceed with the candidate for the {C} position. It is not an employment agreement and does not guarantee employment, compensation payments, dates, promotions, or benefits. Applicable terms will be set out in the formal appointment documentation and company policies.",
  },
  // First draft adapted from the ZBM letter: review before sending real HOS letters.
  HOS: {
    ...SHARED,
    intro: [
      "We are pleased to convey HTLB Systems' intention to offer you the position of {D} ({C}), subject to successful completion of the organization's applicable selection and appointment formalities.",
      "This opportunity represents a senior leadership responsibility within the company's business development and investor relationship framework. As a prospective {D}, you will lead state operations, guide the Zonal Business Manager network, strengthen professional investor relationships, and support long-term growth objectives.",
      "The role is intended for individuals who demonstrate excellent communication, sound professional judgment, proven business development capability, team leadership, and disciplined execution. Your progression through the selection process reflects our interest in your capabilities and potential contribution.",
      "We believe sustainable business leadership is built on trust, accountability, continuous learning, and meaningful professional relationships.",
    ],
    growthLabel: "LEADERSHIP",
    mandateKicker: "{C} LEADERSHIP MANDATE",
    roleIntro:
      "The {D} leads HTLB Systems’ business development network across an allocated state. The role combines state leadership, ZBM team guidance, investor engagement, business conversion, and operational accountability. You will work toward defined objectives independently while coordinating with company management and authorized company representatives.",
    responsibilities: [
      { title: "STATE BUSINESS DEVELOPMENT", text: "Lead allocated-state activities, identify growth opportunities, build professional networks, and drive regional expansion." },
      { title: "ZBM TEAM LEADERSHIP", text: "Guide, support and review the Zonal Business Managers in the state so they meet their objectives responsibly." },
      { title: "INVESTOR RELATIONSHIP MANAGEMENT", text: "Build senior professional relationships with prospective investors and qualified networks through consultative engagement." },
      { title: "LEAD ALLOCATION & COORDINATION", text: "Route qualified investor leads through the ZBM structure; coordinate presentations, webinars, meetings, and follow-ups." },
      { title: "PERFORMANCE & REPORTING", text: "Track state conversions, CRM records, pipelines and team performance, and share periodic performance reports." },
      { title: "PROFESSIONAL ETHICS & REPRESENTATION", text: "Protect confidentiality, comply with relevant requirements, and avoid unauthorized investment advice or guaranteed-profit claims." },
    ],
    bandText: "The {C} position calls for team leadership, independent relationship management, and consistent contribution to measurable organizational objectives.",
    zoneQuote: "“Your state represents your area of responsibility, your team, and your opportunity to demonstrate business leadership.”",
    development:
      "HTLB Systems may provide relevant training materials, process guidance, structured review mechanisms, and business development resources. The {C} is expected to participate actively in required training, help their team do the same, and remain familiar with applicable company procedures and policies.",
    statusText:
      "This LOI communicates the company’s preliminary intention to proceed with the candidate for the {C} position. It is not an employment agreement and does not guarantee employment, compensation payments, dates, promotions, or benefits. Applicable terms will be set out in the formal appointment documentation and company policies.",
  },
};

/** Replaces {D} and {C} in the fixed wording. */
export function fillWording(text: string, l: Pick<LoiDetails, "designation" | "designationCode">): string {
  return text.split("{D}").join(l.designation.trim()).split("{C}").join(l.designationCode.trim());
}

export function loiFileName(l: Pick<LoiDetails, "designationCode" | "candidateName">): string {
  const name = l.candidateName.trim().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "") || "Candidate";
  return `HTLB_Systems_${l.designationCode.trim() || "LOI"}_LOI_${name}.pdf`;
}
