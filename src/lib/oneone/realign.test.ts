import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("./sync", () => ({ loadContext: vi.fn(), sendWaiting: vi.fn() }));
vi.mock("./dayschedule", () => ({ listBookings: vi.fn(), rescheduleBooking: vi.fn() }));
import { nextFreeStart } from "./realign";
import { defaultHours } from "./hours";

const at = (s: string) => new Date(`${s}+05:30`);
const ist = (d: Date | null) => (d ? new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 16).replace("T", " ") : null);
const prat = defaultHours("Pratyush");
const parul = defaultHours("Parul");

describe("nextFreeStart: where a session outside the hours moves to", () => {
  it("a Monday session goes to Tuesday (Monday is off)", () => {
    expect(ist(nextFreeStart(parul, [], at("2026-12-21T09:00:00"), 10))).toBe("2026-12-22 12:30");
    expect(ist(nextFreeStart(prat, [], at("2026-12-21T09:00:00"), 10))).toBe("2026-12-22 13:30");
  });
  it("Sunday works: Pratyush 1–3, Parul from 12:30", () => {
    expect(ist(nextFreeStart(prat, [], at("2026-12-20T09:00:00"), 10))).toBe("2026-12-20 13:00");
    expect(ist(nextFreeStart(parul, [], at("2026-12-20T09:00:00"), 10))).toBe("2026-12-20 12:30");
  });
  it("skips busy times and the 3:00–3:40 break", () => {
    const busy = [{ start: at("2026-12-22T13:30:00").getTime(), end: at("2026-12-22T15:00:00").getTime() }];
    expect(ist(nextFreeStart(prat, busy, at("2026-12-22T09:00:00"), 10))).toBe("2026-12-22 15:40");
  });
  it("moves past the end of a day to the next working day", () => {
    expect(ist(nextFreeStart(prat, [], at("2026-12-19T14:25:00"), 10))).toBe("2026-12-20 13:00"); // Sat ends 2:30 → Sunday
    expect(ist(nextFreeStart(prat, [], at("2026-12-20T14:55:00"), 10))).toBe("2026-12-22 13:30"); // Sun ends 3, Mon off
  });
  it("nobody with no hours gets a time", () => {
    expect(nextFreeStart(defaultHours("Umer"), [], at("2026-12-20T09:00:00"), 10)).toBeNull();
  });
});

describe("hasHours", () => {
  it("someone with no hours (Umer) isn't checked", async () => {
    const { hasHours } = await import("./hours");
    expect(hasHours(defaultHours("Umer"))).toBe(false);
    expect(hasHours(prat)).toBe(true);
  });
});
