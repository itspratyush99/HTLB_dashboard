import { describe, expect, it } from "vitest";
import { reminderDecision, type ReminderRow } from "./reminders";

const NOW = Date.parse("2026-12-23T12:40:00+05:30");
const at = (min: number) => new Date(NOW + min * 60_000).toISOString();
const row = (o: Partial<ReminderRow> = {}): ReminderRow => ({
  start_at: at(55),
  canceled: false,
  outcome: null,
  reminder_for: null,
  whatsapp_status: "sent",
  whatsapp_sent_at: at(-24 * 60),
  ...o,
});

describe("reminderDecision", () => {
  it("sends within the hour, once per time", () => {
    expect(reminderDecision(row(), NOW, 60)).toBe("send");
    expect(reminderDecision(row({ start_at: at(90) }), NOW, 60)).toBe("not_yet");
    expect(reminderDecision(row({ reminder_for: at(55) }), NOW, 60)).toBe("done");
  });
  it("sends again after a move to a new time", () => {
    expect(reminderDecision(row({ reminder_for: at(-60 * 24) }), NOW, 60)).toBe("send");
  });
  it("skips cancelled, marked, too-late and just-told sessions", () => {
    expect(reminderDecision(row({ canceled: true }), NOW, 60)).toBe("done");
    expect(reminderDecision(row({ outcome: "no_show" }), NOW, 60)).toBe("done");
    expect(reminderDecision(row({ start_at: at(3) }), NOW, 60)).toBe("too_late");
    expect(reminderDecision(row({ whatsapp_sent_at: at(-10) }), NOW, 60)).toBe("skip_recent");
    expect(reminderDecision(row({ whatsapp_status: "waiting" }), NOW, 60)).toBe("wait_booking_message");
  });
});
