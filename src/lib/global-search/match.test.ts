import { describe, expect, it } from "vitest";
import { readSheet } from "@/lib/naukri/read";
import { parseInterviewFile } from "@/lib/interview-list/parse";
import { buildIndex, parsePastedLines, searchRow, similarity, type IndexedCandidate } from "./match";

const c = (o: Partial<IndexedCandidate>): IndexedCandidate => ({
  id: "x", role: "ZBM", name: "X", name_norm: "x", primary_phone: null, email_norm: null, current_location: null,
  stage_id: 1, stage_name: "Shortlisted", interviewer_name: null, ...o,
});
const idx = buildIndex([
  c({ id: "prashant", name: "Prashant Suresh Kale", name_norm: "prashant suresh kale", primary_phone: "8454089323" }),
  c({ id: "shubh", name: "Shubhasish Dutta", name_norm: "shubhasish dutta", email_norm: "shubhasishd@gmail.com" }),
  c({ id: "rahul", name: "Rahul Sharma", name_norm: "rahul sharma" }),
  c({ id: "nikhil", name: "Nikhil Dikshit", name_norm: "nikhil dikshit" }),
  c({ id: "asha1", name: "Asha Rao", name_norm: "asha rao", primary_phone: "9111111111" }),
  c({ id: "asha2", name: "Asha Rao", name_norm: "asha rao", primary_phone: "9222222222" }),
  c({ id: "ravi", name: "Ravi Kumar", name_norm: "ravi kumar", email_norm: "ravi.kumar@gmail.com", primary_phone: "9876543210" }),
  c({ id: "hos", role: "HOS", name: "Ravi Kumar", name_norm: "ravi kumar" }),
]);
const csv = (t: string) => parseInterviewFile(readSheet(new TextEncoder().encode(t).buffer as ArrayBuffer, "t.csv")).rows;
const run = (t: string) => csv(t).map((r) => searchRow(r, idx));

describe("global search", () => {
  it("similarity", () => {
    expect(similarity("dutta", "datta")).toBeCloseTo(0.8);
    expect(similarity("abc", "abc")).toBe(1);
  });
  it("finds people for sure by mobile, email or a unique name", () => {
    const [byMobile, byEmail, byName] = run("Name,Mobile,Email\nP K,8454089323,\nX,,shubhasishd@gmail.com\nRahul Sharma,,\n");
    expect([byMobile.status, byMobile.hits[0].candidate.id, byMobile.hits[0].reasons]).toEqual(["found", "prashant", ["Mobile"]]);
    expect([byEmail.status, byEmail.hits[0].candidate.id]).toEqual(["found", "shubh"]);
    expect([byName.status, byName.hits[0].candidate.id, byName.hits[0].reasons]).toEqual(["found", "rahul", ["Name"]]);
  });
  it("finds the same person in both roles", () => {
    const [r] = run("Name\nRavi Kumar\n");
    expect(r.hits.map((h) => h.candidate.id).sort()).toEqual(["hos", "ravi"]);
  });
  it("lists possible people", () => {
    const rows = run("Name,Mobile,Email\nPrashant Kale,,\nSubhasish Datta,,\nRahool Sharma,,\nNikhil Dixit,,\nAsha Rao,,\nZed,,ravi.kumar@yahoo.com\nZed Two,9876543211,\nNobody Here,,\n");
    const got = rows.map((r) => [r.status, r.hits.map((h) => `${h.candidate.id}:${h.reasons.join("+")}`).join(" ")]);
    expect(got).toEqual([
      ["possible", "prashant:Middle name differs"],
      ["possible", "shubh:Similar spelling"],
      ["possible", "rahul:Same surname, similar first name"],
      ["possible", "nikhil:Same first name, similar surname"],
      ["possible", "asha1:Same name (several people) asha2:Same name (several people)"],
      ["possible", "ravi:Same email username"],
      ["possible", "ravi:Mobile 1 digit different"],
      ["not found", ""],
    ]);
  });
  it("can stick to one role", () => {
    expect(searchRow(csv("Name\nRavi Kumar\n")[0], idx, { role: "HOS" }).hits.map((h) => h.candidate.id)).toEqual(["hos"]);
  });
  it("reads pasted lines", () => {
    const s = parsePastedLines("Ravi Kumar, 98765 43210\nshubhasishd@gmail.com\n8454089323\nRahul Sharma\n");
    expect(s.rows.map((r) => r.values)).toEqual([
      { Name: "Ravi Kumar", Mobile: "98765 43210", Email: null },
      { Name: null, Mobile: null, Email: "shubhasishd@gmail.com" },
      { Name: null, Mobile: "8454089323", Email: null },
      { Name: "Rahul Sharma", Mobile: null, Email: null },
    ]);
  });
});
