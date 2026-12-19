import { describe, expect, it } from "vitest";
import { identifyRows, reviewKey, type ContactCandidate, type NameCandidate } from "./identify";
import type { TestRow } from "@/lib/test-results/parse";

const row = (name: string, phone: string, status: TestRow["testStatus"] = "submitted"): TestRow =>
  ({ name, phone, testStatus: status, percentage: 85, attempted: 20, submittedAt: "19 Dec 2026, 11:01 am", city: null, designation: null, ctcText: null, ctcLakhs: null, raw: {} }) as unknown as TestRow;
const cand = (p: Partial<ContactCandidate>): ContactCandidate => ({
  id: "c1", role: "HOS", name: "X", primary_phone: "9000000000", stage_id: 1, stage_name: "Shortlisted", stage_position: 1, tag_name: null,
  name_norm: null, alternate_phone: null, email_norm: null, alternate_email: null, source: "naukri", ...p,
});

describe("identifyRows", () => {
  it("Amit Singhal: other mobile, same email → found, mobile kept as alternate", () => {
    const r = identifyRows({
      rows: [row("Amit Singhal", "8003596810")],
      role: "HOS",
      emails: new Map([["8003596810", "amit_singhal2@rediffmail.com"]]),
      contacts: [cand({ id: "amit", name: "Amit Singhal", primary_phone: "9829030152", email_norm: "amit_singhal2@rediffmail.com" })],
      names: [],
      decisions: new Map(),
    });
    expect(r.found.map((f) => [f.id, f.primary_phone])).toEqual([["amit", "8003596810"]]);
    expect(r.link).toEqual([{ candidateId: "amit", phone: "8003596810" }]);
    expect(r.toAdd).toEqual([]);
  });

  it("Geetha Gundla: HOS test, in the tracker as ZBM → Review, not added again", () => {
    const r = identifyRows({
      rows: [row("Geetha Gundla", "8340084337", "in_progress")],
      role: "HOS",
      emails: new Map(),
      contacts: [cand({ id: "g", role: "ZBM", name: "Gundla Geetha", primary_phone: "8340084337" })],
      names: [],
      decisions: new Map(),
    });
    expect(r.toAdd).toEqual([]);
    expect(r.reviews[0].kind).toBe("other_role");
    expect(r.waiting.has("8340084337")).toBe(true);
  });

  it("probably the same name, other mobile → Review; admin's 'new' adds them", () => {
    const names: NameCandidate[] = [{ query: "Amit Kumar", id: "ak", role: "HOS", name: "Amit Kumar Sharma", primary_phone: "9111111111", email_norm: null, stage_name: "Shortlisted" }];
    const base = { rows: [row("Amit Kumar", "9222222222")], role: "HOS" as const, emails: new Map<string, string>(), contacts: [], names };
    const a = identifyRows({ ...base, decisions: new Map() });
    expect(a.reviews[0].kind).toBe("maybe_same");
    expect(a.toAdd).toEqual([]);
    const b = identifyRows({ ...base, decisions: new Map([[reviewKey("HOS", "9222222222"), { status: "done" as const, decision: "new" }]]) });
    expect(b.toAdd.length).toBe(1);
    const c = identifyRows({ ...base, decisions: new Map([[reviewKey("HOS", "9222222222"), { status: "dismissed" as const, decision: null }]]) });
    expect(c.toAdd).toEqual([]);
    expect(c.reviews).toEqual([]);
  });

  it("nobody alike → added", () => {
    const r = identifyRows({ rows: [row("New Person", "9333333333")], role: "HOS", emails: new Map(), contacts: [], names: [], decisions: new Map() });
    expect(r.toAdd.length).toBe(1);
  });

  it("found by mobile settles an open review item", () => {
    const r = identifyRows({
      rows: [row("A B", "9444444444")],
      role: "HOS",
      emails: new Map(),
      contacts: [cand({ id: "ab", primary_phone: "9444444444" })],
      names: [],
      decisions: new Map([[reviewKey("HOS", "9444444444"), { status: "open" as const, decision: null }]]),
    });
    expect(r.settled).toEqual([reviewKey("HOS", "9444444444")]);
  });
});
