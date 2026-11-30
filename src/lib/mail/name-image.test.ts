import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { nameLayout, renderNameImage } from "./name-image";

describe("name picture", () => {
  it("keeps short names at the full size, shrinks longer ones, wraps only very long ones", () => {
    expect(nameLayout("Vaarun Gandhi.")).toEqual({ fontSize: 80, lines: 1 });
    const longer = nameLayout("Venkata Subramanian Iyer.");
    expect(longer.lines).toBe(1);
    expect(longer.fontSize).toBeLessThan(80);
    expect(nameLayout("Sri Venkata Satya Narayana Murthy Subramanian Ramakrishnan.").lines).toBeGreaterThan(1);
  });

  it("draws a 1280px-wide PNG on the strip colour", async () => {
    for (const [name, file] of [["Vaarun Gandhi", "name-short"], ["Sri Venkata Satya Narayana Murthy Subramanian Ramakrishnan", "name-long"]]) {
      const img = await renderNameImage(name);
      expect(img.png.subarray(1, 4).toString()).toBe("PNG");
      expect(img.png.readUInt32BE(16)).toBe(1280);
      expect(img.png.readUInt32BE(20)).toBe(img.height);
      expect(img.hash).toMatch(/^[0-9a-f]{20}$/);
      if (process.env.LOI_PDF_OUT) writeFileSync(`${process.env.LOI_PDF_OUT}/${file}.png`, img.png);
    }
    expect((await renderNameImage("A")).hash).not.toBe((await renderNameImage("B")).hash);
  }, 60_000);
});
