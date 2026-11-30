import { describe, expect, it } from "vitest";
import { readSheet } from "@/lib/naukri/read";
import { parseInterviewFile, type FoundPerson } from "@/lib/interview-list/parse";
import { planStageList, suggestStage } from "./plan";

const csv = (t: string) => parseInterviewFile(readSheet(new TextEncoder().encode(t).buffer as ArrayBuffer, "t.csv"));
const p = (o: Partial<FoundPerson>): FoundPerson => ({
  id: "x", role: "ZBM", name: "X", primary_phone: null, stage_id: 5, stage_name: "LOI Sent", stage_position: 5,
  interviewer_id: null, interviewer_name: null, interview_at: null, ...o,
});
const stages = [
  { id: 4, name: "1:1 Aligned" }, { id: 5, name: "LOI Sent" }, { id: 7, name: "LOI Received" }, { id: 6, name: "Webinar Invitation" },
];

describe("stage list", () => {
  const file = csv("Name,Mobile\nRavi Kumar,\nAsha Rao,\nAmit Jain,\nNeha,\nPriya Shah Verma,\nNobody,\n");
  const found = [
    p({ id: "ravi", name: "Ravi Kumar", name_norm: "ravi kumar", name_key: "ravi kumar" }),
    p({ id: "asha", name: "Asha Rao", name_norm: "asha rao", name_key: "asha rao", stage_id: 7, stage_name: "LOI Received", stage_position: 7 }),
    p({ id: "amit", name: "Amit Jain", name_norm: "amit jain", name_key: "amit jain", stage_id: 8, stage_name: "Joined", stage_position: 8 }),
    p({ id: "neha", name: "Neha", name_norm: "neha", name_key: "neha neha", stage_id: 4, stage_position: 4, interviewer_id: 2 }),
    p({ id: "priya", name: "Priya Verma", name_norm: "priya verma", name_key: "priya verma" }),
  ];
  const target = { id: 7, position: 7 };
  it("sorts rows", () => {
    const plan = planStageList(file, found, { target });
    expect(plan.toMove.map((x) => x.candidate.id)).toEqual(["ravi", "neha"]);
    expect(plan.already.map((x) => x.candidate.id)).toEqual(["asha"]);
    expect(plan.later.map((x) => x.candidate.id)).toEqual(["amit"]);
    expect(plan.similar.map((x) => x.candidate.id)).toEqual(["priya"]);
    expect(plan.notFound.map((r) => r.name)).toEqual(["Nobody"]);
    expect(planStageList(file, found, { target, includeSimilar: true }).toMove.map((x) => x.candidate.id)).toContain("priya");
  });
  it("only looks at one role when asked", () => {
    const both = [...found, p({ id: "ravi-hos", role: "HOS", name: "Ravi Kumar", name_norm: "ravi kumar", name_key: "ravi kumar" })];
    expect(planStageList(file, both, { target }).toMove.map((x) => x.candidate.id)).toContain("ravi-hos");
    expect(planStageList(file, both, { target, role: "ZBM" }).toMove.map((x) => x.candidate.id)).not.toContain("ravi-hos");
  });
  it("suggests LOI Received, or the stage in the file name", () => {
    expect(suggestStage(stages, "people.csv")?.name).toBe("LOI Received");
    expect(suggestStage(stages, "webinar_invitation_list.csv")?.name).toBe("Webinar Invitation");
    expect(suggestStage(stages.filter((s) => s.id !== 7), "people.csv")).toBeNull();
  });
});
