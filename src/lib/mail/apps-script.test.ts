import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mailerStatus, NOT_SET_UP, sendViaAppsScript } from "./apps-script";

const req = { to: "a@b.co", subject: "Hi", html: "<p>Hi</p>", text: "Hi" };

describe("Apps Script client", () => {
  beforeEach(() => {
    vi.stubEnv("MAIL_APPS_SCRIPT_URL", "https://script.google.com/macros/s/abc/exec");
    vi.stubEnv("MAIL_APPS_SCRIPT_SECRET", "s".repeat(64));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("posts the email with the secret and reads the result", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, messageId: "m1", remainingQuota: 99 })));
    vi.stubGlobal("fetch", fetchMock);
    const r = await sendViaAppsScript({ ...req, attachments: [{ name: "x.pdf", mimeType: "application/pdf", base64: "AA==" }] });
    expect(r).toEqual({ ok: true, messageId: "m1", remainingQuota: 99 });
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body).toMatchObject({ action: "send", to: "a@b.co", secret: "s".repeat(64), replyTo: "recruitments@htlbsystems.com", fromName: "HTLB Systems" });
    expect(body.attachments).toHaveLength(1);
  });

  it("explains a wrongly deployed script (Google login page instead of JSON)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>Sign in</html>", { status: 200 })));
    const r = await sendViaAppsScript(req);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/Who has access "Anyone"/);
  });

  it("passes on the script's own error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: false, error: "Not authorised" }))));
    expect(await sendViaAppsScript(req)).toEqual({ ok: false, error: "Not authorised" });
  });

  it("says what to do when it isn't set up", async () => {
    vi.stubEnv("MAIL_APPS_SCRIPT_URL", "");
    expect(await sendViaAppsScript(req)).toEqual({ ok: false, error: NOT_SET_UP });
    expect(await mailerStatus()).toEqual({ ok: false, error: NOT_SET_UP });
  });

  it("reports the sending account", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true, account: "recruitments@htlbsystems.com", remainingQuota: 1500, aliases: [] }))));
    expect(await mailerStatus()).toEqual({ ok: true, account: "recruitments@htlbsystems.com", remainingQuota: 1500, aliases: [] });
  });
});
