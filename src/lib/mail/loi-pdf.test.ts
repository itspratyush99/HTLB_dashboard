import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { defaultLoi, inr, lpa, loiFileName, loiProblems, monthly } from "./loi";
import { renderLoiPdf } from "./loi-pdf";

describe("LOI formatting", () => {
  it("formats rupees the Indian way", () => {
    expect(inr(2400000)).toBe("24,00,000");
    expect(inr(200000)).toBe("2,00,000");
    expect(lpa(2400000)).toBe("₹24 LPA");
    expect(lpa(2450000)).toBe("₹24.5 LPA");
    expect(monthly(2400000)).toBe(200000);
  });

  it("makes a safe file name", () => {
    expect(loiFileName({ designationCode: "ZBM", candidateName: "Deepanshu  K. Rao" })).toBe("HTLB_Systems_ZBM_LOI_Deepanshu_K_Rao.pdf");
  });

  it("accepts the defaults and flags bad values", () => {
    expect(loiProblems(defaultLoi("ZBM", "Deepanshu"))).toEqual([]);
    expect(loiProblems(defaultLoi("HOS", "Asha"))).toEqual([]);
    const bad = { ...defaultLoi("ZBM", ""), annualCtc: 0, closureBenchmark: 1.5 };
    expect(loiProblems(bad)).toEqual(expect.arrayContaining(["LOI candidate name is empty", "Annual CTC must be more than 0", "Closure benchmark must be a whole number"]));
  });
});

describe("LOI PDF", () => {
  it("renders four A4 pages for both roles", async () => {
    for (const role of ["ZBM", "HOS"] as const) {
      const pdf = await renderLoiPdf(role, defaultLoi(role, role === "ZBM" ? "Deepanshu" : "Asha Verma"));
      // Set LOI_PDF_OUT=<folder> to look at the result.
      if (process.env.LOI_PDF_OUT) writeFileSync(`${process.env.LOI_PDF_OUT}/loi-${role}.pdf`, pdf);
      expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
      expect(pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g)?.length).toBe(4);
    }
  }, 60_000);
});
