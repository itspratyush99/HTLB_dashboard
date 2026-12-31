import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/whatsapp/aisensy", () => ({ sendAiSensy: vi.fn() }));
vi.mock("@/lib/analytics/session-stats", () => ({ dayRange: vi.fn(), loadStats: vi.fn() }));
const { monthBounds, reportParams } = await import("./reports");

describe("reports", () => {
  it("month bounds and days left, India time", () => {
    expect(monthBounds(new Date("2026-12-31T08:00:00Z"))).toEqual({ first: "2026-12-01", last: "2026-12-31", daysLeft: 1 });
    expect(monthBounds(new Date("2027-02-10T08:00:00Z"))).toEqual({ first: "2027-02-01", last: "2027-02-28", daysLeft: 19 });
    // 31 Dec 19:00 UTC is already 1 Jan in India
    expect(monthBounds(new Date("2026-12-31T19:00:00Z")).first).toBe("2027-01-01");
  });
  it("11 template values in order, with rates", () => {
    const c = { aligned: 20, taken: 8, selected: 6, rejected: 2, noShow: 10, notMarked: 2, upcoming: 0, movedAway: 0, loi: 3, loiSent: 4 };
    expect(reportParams("Parul · Daily 1:1 report", "Thu, 31 Dec", c, 312, 500)).toEqual([
      "Parul · Daily 1:1 report",
      "Thu, 31 Dec",
      "20",
      "8",
      "6",
      "2",
      "10",
      "4",
      "44%",
      "50%",
      "312 of 500 (62%)",
    ]);
  });
});
