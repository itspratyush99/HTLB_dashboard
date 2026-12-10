import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { campaignConflict, campaignForTag, campaignMedia, mediaUrlProblem, DEFAULT_CAMPAIGNS, fillParams, firstName, planSend, readCampaigns } from "./campaigns";
import { normalisePhone, parseEvent, shouldApply, toStatus, verifySignature } from "./webhook";

describe("campaign settings", () => {
  it("falls back to the four reminder defaults", () => {
    expect(readCampaigns(null)).toEqual(DEFAULT_CAMPAIGNS);
    expect(readCampaigns("x")).toEqual(DEFAULT_CAMPAIGNS);
    expect(DEFAULT_CAMPAIGNS.map((c) => c.forTag)).toEqual(["No tag", "72h", "48h", "24h"]);
  });
  it("cleans saved values and keeps ids unique", () => {
    const list = readCampaigns([{ id: "a", campaign: " htlb_72h ", forTag: "No tag", role: "HOS", params: ["{first_name}", 5] }, { id: "a", label: "", campaign: "x", role: "CEO" }, null]);
    expect(list).toEqual([
      { id: "a", label: "htlb_72h", campaign: "htlb_72h", forTag: "No tag", role: "HOS", params: ["{first_name}", ""], mediaUrl: "" },
      { id: "ax", label: "x", campaign: "x", forTag: null, role: null, params: [], mediaUrl: "" },
    ]);
  });
  it("finds the campaign for a tag group, ignoring ones without an AI Sensy name", () => {
    const list = readCampaigns([
      { id: "1", campaign: "", forTag: "72h" },
      { id: "2", campaign: "htlb_48h", forTag: "72h" },
      { id: "3", campaign: "htlb_72h", forTag: "No tag" },
    ]);
    expect(campaignForTag(list, "72h")?.id).toBe("2");
    expect(campaignForTag(list, null)?.id).toBe("3"); // null tag = No tag
    expect(campaignForTag(list, "Hold")).toBeUndefined();
    expect(campaignForTag(list, undefined)).toBeUndefined(); // mixed tags
  });
});

describe("separate ZBM and HOS campaigns", () => {
  const list = readCampaigns([
    { id: "both72", campaign: "htlb_72h", forTag: "No tag" },
    { id: "z48", campaign: "zbm_48h", forTag: "72h", role: "ZBM" },
    { id: "h48", campaign: "hos_48h", forTag: "72h", role: "HOS" },
    { id: "zOnly", campaign: "zbm_24h", forTag: "48h", role: "ZBM" },
  ]);
  it("each role gets its own campaign for the same tag group", () => {
    expect(campaignForTag(list, "72h", "ZBM")?.id).toBe("z48");
    expect(campaignForTag(list, "72h", "HOS")?.id).toBe("h48");
  });
  it("a campaign for both roles serves either; a role-only one never serves the other role", () => {
    expect(campaignForTag(list, null, "HOS")?.id).toBe("both72");
    expect(campaignForTag(list, "48h", "ZBM")?.id).toBe("zOnly");
    expect(campaignForTag(list, "48h", "HOS")).toBeUndefined();
  });
  it("a role-only campaign wins over a both-roles one", () => {
    const l = readCampaigns([
      { id: "both", campaign: "a", forTag: "24h" },
      { id: "hos", campaign: "b", forTag: "24h", role: "HOS" },
    ]);
    expect(campaignForTag(l, "24h", "HOS")?.id).toBe("hos");
    expect(campaignForTag(l, "24h", "ZBM")?.id).toBe("both");
    expect(campaignConflict(l)).toBeNull();
  });
  it("settings refuse two campaigns for the same tag and role", () => {
    expect(campaignConflict(list)).toBeNull();
    expect(campaignConflict([...list, { id: "z2", label: "x", campaign: "zbm_48h_v2", forTag: "72h", role: "ZBM", params: [], mediaUrl: "" }])).toMatch(/Two ZBM campaigns are linked to 72h/);
    expect(campaignConflict([...list, { id: "b2", label: "x", campaign: "y", forTag: "No tag", role: null, params: [], mediaUrl: "" }])).toMatch(/Two campaigns are linked to No tag/);
    // Campaigns without an AI Sensy name don't count.
    expect(campaignConflict([...list, { id: "e", label: "x", campaign: "", forTag: "72h", role: "ZBM", params: [], mediaUrl: "" }])).toBeNull();
  });
});

describe("header image", () => {
  it("accepts a public https image link and names the file", () => {
    expect(campaignMedia({ mediaUrl: "https://htlbsystems.com/wp-content/uploads/zbm%20banner.jpg" })).toEqual({
      url: "https://htlbsystems.com/wp-content/uploads/zbm%20banner.jpg",
      filename: "zbm banner.jpg",
    });
    expect(campaignMedia({ mediaUrl: "https://cdn.example.com/img?id=5" })?.filename).toBe("image.jpg");
    expect(campaignMedia({ mediaUrl: "" })).toBeUndefined();
  });
  it("refuses links AI Sensy can't download", () => {
    expect(mediaUrlProblem("http://x.com/a.jpg")).toMatch(/https/);
    expect(mediaUrlProblem("not a link")).toMatch(/web link/);
    expect(mediaUrlProblem("https://drive.google.com/file/d/abc/view")).toMatch(/Google Drive/);
    expect(campaignMedia({ mediaUrl: "https://drive.google.com/file/d/abc/view" })).toBeUndefined();
  });
});

describe("template parameters", () => {
  it("first name skips initials and fixes capitals", () => {
    expect(firstName("RAHUL kumar sharma")).toBe("Rahul");
    expect(firstName("K. Srinivasan")).toBe("Srinivasan");
    expect(firstName("  ")).toBe("");
  });
  it("fills tokens and fixed text; blanks become '-'", () => {
    const p = { name: "rahul  kumar", role: "ZBM", interviewer_name: null, stage_name: "Shortlisted" };
    expect(fillParams(["{first_name}", "{name}", "{role}", "{interviewer}", "Dear {first_name}, test link", "{stage}"], p)).toEqual([
      "Rahul",
      "rahul kumar",
      "ZBM",
      "-",
      "Dear Rahul, test link",
      "Shortlisted",
    ]);
  });
});

describe("who gets a message", () => {
  it("needs a valid mobile, once per number, sent as 91 + 10 digits", () => {
    const plan = planSend([
      { id: "a", name: "A", primary_phone: "98765 43210" },
      { id: "b", name: "B", primary_phone: null },
      { id: "c", name: "C", primary_phone: "+91 9876543210" },
      { id: "d", name: "D", primary_phone: "12345" },
    ]);
    expect(plan.send.map((p) => [p.id, p.destination])).toEqual([["a", "919876543210"]]);
    expect(plan.skipped.map((s) => [s.id, s.reason])).toEqual([["b", "invalid phone"], ["c", "duplicate mobile"], ["d", "invalid phone"]]);
  });
});

// Notifications shaped like AI Sensy's docs (Project API → Project Webhook).
const note = (topic: string, data: unknown, id = "n1") => ({ id, created_at: 1765360000000, topic, delivery_attempt: 1, app_id: "a", webhook_id: "w", project_id: "p", data });
const message = (extra: Record<string, unknown> = {}) => ({
  type: "message",
  id: "e1",
  phone_number: "919876543210",
  campaign: { name: "htlb_72h", sent_at: 1765359000000 },
  sender: "BUSINESS",
  message_content: {},
  message_type: "TEMPLATE",
  status: "",
  is_HSM: true,
  messageId: "wamid.1",
  ...extra,
});
const contact = { type: "contact", id: "c1", name: "Rahul", phone_number: "919876543210" };

describe("webhook notifications", () => {
  it("campaign delivered / read come from the topic", () => {
    const d = parseEvent(note("contact.campaign.delivered", { contact, message: message({ delivered_at: 1765360100000 }) }));
    expect(d).toMatchObject({ notificationId: "n1", kind: "status", status: "delivered", phone: "9876543210", campaign: "htlb_72h", at: new Date(1765360100000).toISOString() });
    expect(parseEvent(note("contact.campaign.read", { contact, message: message() }))).toMatchObject({ status: "read", at: new Date(1765360000000).toISOString() });
    expect(parseEvent(note("contact.campaign.sent", { contact, message: message() })).status).toBe("sent");
  });
  it("failures come from message.status.updated with the reason", () => {
    const f = parseEvent(note("message.status.updated", { message: message({ status: "FAILED", failureResponse: { code: 131026, reason: "Message undeliverable" } }) }));
    expect(f).toMatchObject({ kind: "status", status: "failed", campaign: "htlb_72h", error: "Message undeliverable · code 131026" });
    expect(parseEvent(note("message.status.updated", { message: message({ status: "DELIVERED" }) })).status).toBe("delivered");
    expect(parseEvent(note("message.status.updated", { message: message({ status: "weird" }) })).kind).toBe("ignore");
  });
  it("a reply from the candidate, with text, a button or media", () => {
    const user = (content: unknown, type = "TEXT") => message({ sender: "USER", campaign: undefined, message_type: type, message_content: content });
    expect(parseEvent(note("message.sender.user", { message: user({ text: "Yes, I'll take the test" }) }))).toMatchObject({ kind: "reply", status: "replied", text: "Yes, I'll take the test", phone: "9876543210", campaign: null });
    expect(parseEvent(note("message.sender.user", { message: user({ button: { text: "Interested", payload: "x" } }, "BUTTON") })).text).toBe("Interested");
    expect(parseEvent(note("message.sender.user", { message: user({ url: "https://x" }, "IMAGE") })).text).toBe("[image]");
  });
  it("other topics are ignored", () => {
    expect(parseEvent(note("contact.created", { contact })).kind).toBe("ignore");
    expect(parseEvent(note("message.created", { message: message() })).kind).toBe("ignore");
    expect(parseEvent(null).kind).toBe("ignore");
  });
  it("phone numbers and status words", () => {
    expect(normalisePhone("+91 98765-43210")).toBe("9876543210");
    expect(normalisePhone("09876543210")).toBe("9876543210");
    expect(normalisePhone("12")).toBeNull();
    expect([toStatus("READ"), toStatus("delivered"), toStatus("SENT"), toStatus("failed"), toStatus("already")]).toEqual(["read", "delivered", "sent", "failed", null]);
  });
  it("statuses only move forward", () => {
    expect(shouldApply("sent", "delivered")).toBe(true);
    expect(shouldApply("read", "delivered")).toBe(false);
    expect(shouldApply("delivered", "failed")).toBe(false);
    expect(shouldApply("sent", "failed")).toBe(true);
    expect(shouldApply("failed", "delivered")).toBe(true);
    expect(shouldApply("failed", "sent")).toBe(false);
    expect(shouldApply("read", "replied")).toBe(true);
  });
});

describe("signature (X-AiSensy-Signature)", () => {
  const secret = "s3cret";
  const body = JSON.stringify(note("contact.campaign.read", { contact, message: message() }));
  const sign = (text: string) => createHmac("sha256", secret).update(text).digest("hex");
  it("accepts the HMAC-SHA256 of the raw body", () => {
    expect(verifySignature(body, sign(body), secret)).toBe(true);
    expect(verifySignature(body, sign(body).toUpperCase(), secret)).toBe(true);
  });
  it("accepts AI Sensy's JSON.stringify spelling when the raw body has spaces", () => {
    const pretty = JSON.stringify(JSON.parse(body), null, 2);
    expect(verifySignature(pretty, sign(body), secret)).toBe(true);
  });
  it("rejects a wrong or missing signature or secret", () => {
    expect(verifySignature(body, sign(body + " "), secret)).toBe(false);
    expect(verifySignature(body, null, secret)).toBe(false);
    expect(verifySignature(body, "zz", secret)).toBe(false);
    expect(verifySignature(body, sign(body), "")).toBe(false);
    expect(verifySignature(body.replace("read", "sent"), sign(body), secret)).toBe(false);
  });
});
