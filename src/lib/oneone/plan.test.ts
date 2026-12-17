import { describe, expect, it } from "vitest";
import { parseTestFile, type FoundCandidate } from "@/lib/test-results/parse";
import { canSendNow, parseIstTime, pickSlot, planBookings, positionRole, sessionParams, sheetToRoles, type Availability } from "./plan";
import { DEFAULT_ONEONE, readOneOne } from "./settings";

const HEAD = ["Position", "Candidate ID", "Name", "Mobile", "Email", "Attempt No", "Test Status", "Questions Attempted", "Correct", "Incorrect", "Unanswered", "Marks", "Percentage", "Submitted (IST)", "Last Activity (IST)", "HR Decision", "FAQ Done", "Access Approved", "Active", "Current City", "Current CTC (LPA)", "Current Designation", "Trading / Investment Experience", "Internal Notes", "Registered (IST)", "Deleted"];
const row = (o: Partial<Record<string, string>>) => HEAD.map((h) => o[h] ?? "");

const grid = [
  HEAD,
  row({ Position: "H.O.S", Name: "Asha Rao", Mobile: "9876500001", Email: "asha@x.com", "Test Status": "Submitted", Percentage: "72.5", "Questions Attempted": "40", "Submitted (IST)": "16 Dec 2026, 4:14 pm IST" }),
  row({ Position: "ZBM", Name: "Ravi K", Mobile: "+91 98765 00002", Email: "RAVI@X.COM ", "Test Status": "Submitted", Percentage: "50", "Submitted (IST)": "15 Dec 2026, 10:45 am IST" }),
  row({ Position: "H.O.S", Name: "Old Timer", Mobile: "9876500003", Email: "old@x.com", "Test Status": "Submitted", Percentage: "90", "Submitted (IST)": "13 Dec 2026, 11:00 pm IST" }),
  row({ Position: "H.O.S", Name: "Low Score", Mobile: "9876500004", Email: "low@x.com", "Test Status": "Submitted", Percentage: "49.9", "Submitted (IST)": "16 Dec 2026, 9:00 am IST" }),
  row({ Position: "H.O.S", Name: "No Mail", Mobile: "9876500005", Email: "", "Test Status": "Submitted", Percentage: "88", "Submitted (IST)": "16 Dec 2026, 9:30 am IST" }),
  row({ Position: "H.O.S", Name: "Gone", Mobile: "9876500006", Email: "g@x.com", "Test Status": "Submitted", Percentage: "88", "Submitted (IST)": "16 Dec 2026, 9:30 am IST", Deleted: "Yes" }),
  row({ Position: "H.O.S", Name: "Still Going", Mobile: "9876500007", Email: "s@x.com", "Test Status": "In Progress", "Questions Attempted": "3" }),
  row({ Position: "", Name: "Who", Mobile: "9876500008" }),
  row({ Position: "H.O.S", Name: "No Phone", Mobile: "", Email: "np@x.com", "Test Status": "Submitted", Percentage: "95", "Submitted (IST)": "16 Dec 2026, 9:30 am IST" }),
];

const cand = (id: string, phone: string, role: "HOS" | "ZBM", stage_position = 2): FoundCandidate => ({
  id,
  role,
  name: id,
  primary_phone: phone,
  stage_id: stage_position,
  stage_name: "x",
  stage_position,
  tag_name: null,
});

describe("sheetToRoles", () => {
  const split = sheetToRoles(grid);
  it("splits by position and drops deleted / unknown rows", () => {
    expect(split.byRole.HOS.rows).toHaveLength(6);
    expect(split.byRole.ZBM.rows).toHaveLength(1);
    expect(split.deleted).toBe(1);
    expect(split.noPosition).toBe(1);
  });
  it("keeps valid emails per mobile, lower-cased", () => {
    expect(split.emails.get("9876500002")).toBe("ravi@x.com");
    expect(split.emails.has("9876500005")).toBe(false);
  });
  it("reads with the test-file parser (no mobile = never added)", () => {
    const f = parseTestFile(split.byRole.HOS);
    expect(f.rows.map((r) => r.name)).not.toContain("No Phone");
    expect(f.errors).toHaveLength(1);
    expect(f.rows.find((r) => r.name === "Still Going")?.testStatus).toBe("in_progress");
  });
  it("knows the role spellings", () => {
    expect(positionRole("H.O.S")).toBe("HOS");
    expect(positionRole("HOS")).toBe("HOS");
    expect(positionRole("Head of State")).toBe("HOS");
    expect(positionRole("ZBM")).toBe("ZBM");
    expect(positionRole("")).toBeNull();
  });
});

describe("parseIstTime", () => {
  it("reads the portal's format as IST", () => {
    expect(parseIstTime("16 Dec 2026, 4:14 pm IST")?.toISOString()).toBe("2026-12-16T10:44:00.000Z");
    expect(parseIstTime("14 Dec 2026, 12:06 am IST")?.toISOString()).toBe("2026-12-13T18:36:00.000Z");
    expect(parseIstTime("1 Jan 2027, 12:00 pm IST")?.toISOString()).toBe("2027-01-01T06:30:00.000Z");
    expect(parseIstTime("—")).toBeNull();
    expect(parseIstTime("")).toBeNull();
  });
});

describe("planBookings", () => {
  const split = sheetToRoles(grid);
  const hos = parseTestFile(split.byRole.HOS).rows;
  const found = [cand("asha", "9876500001", "HOS"), cand("old", "9876500003", "HOS"), cand("low", "9876500004", "HOS"), cand("nomail", "9876500005", "HOS")];
  const base = { rows: hos, found, role: "HOS" as const, emails: split.emails, sessions: [], settings: { minPercent: 50, since: "2026-12-14T00:06:00+05:30" }, clearedPosition: 2 };

  it("books new people at 50%+ with an email, oldest first", () => {
    const p = planBookings(base);
    expect(p.book.map((b) => b.candidate.id)).toEqual(["asha"]);
    expect(p.book[0].email).toBe("asha@x.com");
    expect(p.noEmail.map((x) => x.name)).toEqual(["No Mail"]);
    expect(p.belowMark).toBe(1);
    expect(p.beforeSince).toBe(1); // Old Timer
  });
  it("never books anyone twice, or someone already moved on", () => {
    expect(planBookings({ ...base, sessions: [{ candidate_id: "asha", canceled: false }] }).book).toHaveLength(0);
    expect(planBookings({ ...base, sessions: [{ candidate_id: "asha", canceled: true }] }).book).toHaveLength(1);
    const moved = planBookings({ ...base, found: [cand("asha", "9876500001", "HOS", 5)] });
    expect(moved.book).toHaveLength(0);
    expect(moved.furtherAlong).toBe(1);
  });
  it("only matches candidates of the same role", () => {
    const p = planBookings({ ...base, found: [cand("asha", "9876500001", "ZBM")] });
    expect(p.book).toHaveLength(0);
    expect(p.notInTracker).toBeGreaterThan(0);
  });
});

describe("pickSlot", () => {
  const avail: Availability = {
    slots: [
      {
        date: "2026-12-17",
        hours: [
          { time: "2026-12-17T12:45:00+05:30", users: [85611] },
          { time: "2026-12-17T13:00:00+05:30", users: [] },
          { time: "2026-12-17T15:30:00+05:30", users: [85658, 85611] },
          { time: "2026-12-17T15:40:00+05:30", users: [85658, 85611] },
        ],
      },
    ],
  };
  it("takes the earliest free slot after the lead time and shares between hosts", () => {
    const taken = new Set<string>();
    const load = new Map<string, number>();
    const notBefore = new Date("2026-12-17T07:00:00Z"); // 12:30 IST
    const a = pickSlot(avail, { notBefore, taken, load });
    const b = pickSlot(avail, { notBefore, taken, load });
    const c = pickSlot(avail, { notBefore, taken, load });
    expect([a?.time, a?.userId]).toEqual(["2026-12-17T12:45:00+05:30", 85611]);
    expect([b?.time, b?.userId]).toEqual(["2026-12-17T15:30:00+05:30", 85658]); // Pratyush already has one today
    expect([c?.time, c?.userId]).toEqual(["2026-12-17T15:30:00+05:30", 85611]);
  });
  it("skips slots before the lead time, and hosts not set up", () => {
    const r = pickSlot(avail, { notBefore: new Date("2026-12-17T09:55:00Z"), taken: new Set(), load: new Map(), hosts: new Set([85658]) });
    expect([r?.time, r?.userId]).toEqual(["2026-12-17T15:30:00+05:30", 85658]);
    expect(pickSlot(avail, { notBefore: new Date("2026-12-18T00:00:00Z"), taken: new Set(), load: new Map() })).toBeNull();
  });
});

describe("WhatsApp", () => {
  it("only sends in the day (IST)", () => {
    const s = { sendFromHour: 9, sendToHour: 21 };
    expect(canSendNow(new Date("2026-12-16T19:30:00Z"), s)).toBe(false); // 1 am IST
    expect(canSendNow(new Date("2026-12-17T03:31:00Z"), s)).toBe(true); // 9:01 am IST
    expect(canSendNow(new Date("2026-12-17T15:31:00Z"), s)).toBe(false); // 9:01 pm IST
  });
  it("fills the template values", () => {
    const p = sessionParams(["{first_name}", "{date}", "{time}", "{link}", "{interviewer}", "Fixed"], {
      name: "ASHA rao",
      start: new Date("2026-12-17T10:00:00Z"),
      link: null,
      interviewer: "Parul",
      role: "HOS",
    });
    expect(p[0]).toBe("Asha");
    expect(p[1]).toMatch(/17 Dec/);
    expect(p[2]).toBe("3:30 PM IST");
    expect(p[3]).toBe("-");
    expect(p.slice(4)).toEqual(["Parul", "Fixed"]);
  });
});

describe("settings", () => {
  it("is off by default with the agreed values", () => {
    const s = readOneOne(null);
    expect(s).toEqual(DEFAULT_ONEONE);
    expect(s.bookingOn || s.whatsappOn).toBe(false);
    expect(s.minPercent).toBe(50);
  });
  it("cleans bad values", () => {
    const s = readOneOne({ minPercent: 500, since: "nonsense", sendFromHour: 22, sendToHour: 3, resources: { HOS: "abc" }, maxPerRun: 0 });
    expect(s.minPercent).toBe(100);
    expect(s.since).toBe(DEFAULT_ONEONE.since);
    expect(s.sendToHour).toBe(21);
    expect(s.resources.HOS).toBe(57893);
    expect(s.maxPerRun).toBe(1);
  });
});

describe("one 1:1 per person", () => {
  it("skips someone already booked under the other role (same email or mobile)", () => {
    const split = sheetToRoles(grid);
    const zbm = parseTestFile(split.byRole.ZBM).rows;
    const base = { rows: zbm, found: [cand("ravi-zbm", "9876500002", "ZBM")], role: "ZBM" as const, emails: split.emails, settings: { minPercent: 50, since: "2026-12-14T00:06:00+05:30" }, clearedPosition: 2 };
    expect(planBookings({ ...base, sessions: [] }).book).toHaveLength(1);
    expect(planBookings({ ...base, sessions: [{ candidate_id: "ravi-hos", canceled: false, email: "RAVI@x.com", phone: null }] }).book).toHaveLength(0);
    expect(planBookings({ ...base, sessions: [{ candidate_id: "ravi-hos", canceled: false, email: null, phone: "9876500002" }] }).book).toHaveLength(0);
  });
});

describe("the htlb_1on1_aligned templates", () => {
  it("fill as 'Dear Pratyush … scheduled for 16 Dec 2026 at 2:30 PM'", () => {
    const p = sessionParams(readOneOne(null).campaigns.ZBM.params, { name: "pratyush kumar", start: new Date("2026-12-16T09:00:00Z"), link: null, interviewer: null, role: "ZBM" });
    expect(p).toEqual(["Pratyush", "16 Dec 2026", "2:30 PM"]);
  });
  it("have the 1-on-1 banners as header images by default", () => {
    const s = readOneOne({ campaigns: { HOS: { campaign: "x" } } });
    expect(s.campaigns.HOS.mediaUrl).toMatch(/HOS1on1Banner\.png$/);
    expect(s.campaigns.ZBM.mediaUrl).toMatch(/ZBM1on1Banner\.png$/);
    expect(readOneOne({ campaigns: { HOS: { campaign: "x", mediaUrl: "" } } }).campaigns.HOS.mediaUrl).toBe("");
  });
});
