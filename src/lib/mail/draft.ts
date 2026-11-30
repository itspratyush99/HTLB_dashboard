/**
 * A mail draft = the welcome-email details + the LOI details + whether to attach the LOI.
 * Used by the form (defaults, "ready?" checks) and by the server (cleaning whatever the browser sent).
 */
import type { Role } from "@/lib/candidates/types";
import { DEFAULT_SENDER_TITLE } from "./config";
import { defaultLoi, loiProblems, type CareerStep, type LoiDetails } from "./loi";
import { welcomeProblems, type WelcomeDetails } from "./welcome";

export interface MailDraft {
  email: WelcomeDetails;
  loi: LoiDetails;
  attachLoi: boolean;
}

export interface DraftCandidate {
  name: string;
  email: string | null;
  role: Role;
  current_location: string | null;
}

/** Starting point for a candidate with no saved draft: everything we already know is filled in. */
export function defaultDraft(c: DraftCandidate, senderName: string): MailDraft {
  return {
    email: {
      to: c.email ?? "",
      cc: "",
      fullName: c.name,
      firstName: "",
      role: c.role,
      department: "",
      joiningDate: "",
      reportingTime: "10:00",
      manager: "",
      employeeId: "",
      location: c.current_location ?? "",
      senderName,
      senderTitle: DEFAULT_SENDER_TITLE,
    },
    loi: defaultLoi(c.role, c.name),
    attachLoi: true,
  };
}

const str = (v: unknown, fallback: string) => (typeof v === "string" ? v.slice(0, 500) : fallback);
const num = (v: unknown, fallback: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
};
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * Cleans a draft that came from the browser or the database: unknown keys dropped, wrong types replaced
 * by the fallback's values. The role always comes from the candidate record, never from the draft.
 */
export function coerceDraft(raw: unknown, fallback: MailDraft, role: Role): MailDraft {
  const r = obj(raw);
  const e = obj(r.email);
  const l = obj(r.loi);
  const fe = fallback.email;
  const fl = fallback.loi;
  const email: WelcomeDetails = {
    to: str(e.to, fe.to),
    cc: str(e.cc, fe.cc),
    fullName: str(e.fullName, fe.fullName),
    firstName: str(e.firstName, fe.firstName),
    role,
    department: str(e.department, fe.department),
    joiningDate: str(e.joiningDate, fe.joiningDate),
    reportingTime: str(e.reportingTime, fe.reportingTime),
    manager: str(e.manager, fe.manager),
    employeeId: str(e.employeeId, fe.employeeId),
    location: str(e.location, fe.location),
    senderName: str(e.senderName, fe.senderName),
    senderTitle: str(e.senderTitle, fe.senderTitle),
  };
  const path = Array.isArray(l.careerPath)
    ? (l.careerPath as unknown[]).slice(0, 6).map((s): CareerStep => {
        const o = obj(s);
        return { title: str(o.title, ""), note: str(o.note, ""), pay: str(o.pay, "") };
      })
    : fl.careerPath;
  const loi: LoiDetails = {
    candidateName: str(l.candidateName, fl.candidateName),
    designation: str(l.designation, fl.designation),
    designationCode: str(l.designationCode, fl.designationCode),
    roleTagline: str(l.roleTagline, fl.roleTagline),
    annualCtc: num(l.annualCtc, fl.annualCtc),
    joiningBonus: num(l.joiningBonus, fl.joiningBonus),
    monthlyLeads: str(l.monthlyLeads, fl.monthlyLeads),
    closureBenchmark: num(l.closureBenchmark, fl.closureBenchmark),
    additionalIncentive: num(l.additionalIncentive, fl.additionalIncentive),
    annualLtc: num(l.annualLtc, fl.annualLtc),
    confirmationCondition: str(l.confirmationCondition, fl.confirmationCondition),
    workStructure: str(l.workStructure, fl.workStructure),
    workingDays: str(l.workingDays, fl.workingDays),
    reportingTo: str(l.reportingTo, fl.reportingTo),
    businessModel: str(l.businessModel, fl.businessModel),
    performanceReview: str(l.performanceReview, fl.performanceReview),
    careerPath: path,
  };
  return { email, loi, attachLoi: typeof r.attachLoi === "boolean" ? r.attachLoi : fallback.attachLoi };
}

/** Everything that stops this draft being sent (empty = ready). */
export function draftProblems(d: MailDraft): string[] {
  return [...welcomeProblems(d.email), ...(d.attachLoi ? loiProblems(d.loi) : [])];
}
