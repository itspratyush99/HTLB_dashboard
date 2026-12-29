import { describe, expect, it } from "vitest";
import { assignTimes, messageFor, planTimes } from "./schedule-plan";

describe("messageFor", () => {
  it("first 1:1 is aligned", () => expect(messageFor([])).toEqual({ kind: "aligned", rebookOf: null }));
  it("after a no-show it is a rebook of that session", () =>
    expect(
      messageFor([
        { id: "a", outcome: "selected", start_at: "2026-12-01T08:00:00Z" },
        { id: "b", outcome: "no_show", start_at: "2026-12-19T08:00:00Z" },
      ]),
    ).toEqual({ kind: "rebooked", rebookOf: "b" }));
  it("after any other 1:1 it is rescheduled", () =>
    expect(messageFor([{ id: "a", outcome: "rejected", start_at: "2026-12-19T08:00:00Z" }])).toEqual({ kind: "rescheduled", rebookOf: null }));
});

describe("assignTimes", () => {
  const t = (hm: string, d = "2026-12-26") => new Date(`${d}T${hm}:00+05:30`).toISOString();
  const free = [t("13:00"), t("13:05"), t("13:10"), t("13:15"), t("13:20"), t("13:25"), t("13:30")];
  it("gives back-to-back 10-minute slots without overlap", () => expect(assignTimes(free, 3, 10)).toEqual([t("13:00"), t("13:10"), t("13:20")]));
  it("stops when the free times run out", () => expect(assignTimes(free, 9, 10)).toHaveLength(4));
  it("starts from the chosen day", () => expect(assignTimes([t("13:00"), t("13:00", "2026-12-27")], 2, 10, "2026-12-27")).toEqual([t("13:00", "2026-12-27")]));
  it("skips gaps (a busy session) and picks the next free start", () =>
    expect(assignTimes([t("13:00"), t("13:30"), t("13:35")], 2, 10)).toEqual([t("13:00"), t("13:30")]));
});

describe("planTimes", () => {
  const t = (hm: string, d = "2026-12-29") => new Date(`${d}T${hm}:00+05:30`).toISOString();
  const free = ["13:00", "13:05", "13:10", "13:15", "13:20", "13:25", "13:30", "13:35", "13:40"].map((x) => t(x));
  it("starts from the chosen time, back to back", () =>
    expect(planTimes(free, ["a", "b"], 10, t("13:20"))).toEqual({ a: t("13:20"), b: t("13:30") }));
  it("keeps hand-picked times and fills the others around them", () =>
    expect(planTimes(free, ["a", "b", "c"], 10, t("13:00"), { b: t("13:10") })).toEqual({ a: t("13:00"), b: t("13:10"), c: t("13:20") }));
  it("null when nothing is left", () => expect(planTimes(free.slice(0, 2), ["a", "b"], 10, null)).toEqual({ a: t("13:00"), b: null }));
});
