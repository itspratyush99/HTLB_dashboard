import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nameFromImageFile, nameImageFile, publicAppUrl } from "./name-link";
import { GET } from "@/app/mail-name/[file]/route";

describe("signed name-picture links", () => {
  beforeEach(() => vi.stubEnv("MAIL_APPS_SCRIPT_SECRET", "x".repeat(64)));
  afterEach(() => vi.unstubAllEnvs());

  it("round-trips a name, including non-English letters", () => {
    for (const name of ["Vaarun Gandhi", "Zoë O'Neil", "राहुल शर्मा"]) {
      const file = nameImageFile(name);
      expect(file).toMatch(/^[A-Za-z0-9_-]+\.[0-9a-f]{32}\.png$/);
      expect(nameFromImageFile(file)).toBe(name);
    }
  });

  it("refuses changed names, bad signatures and other secrets", () => {
    const file = nameImageFile("Vaarun Gandhi");
    const forged = `${Buffer.from("Someone Else").toString("base64url")}.${file.split(".")[1]}.png`;
    expect(nameFromImageFile(forged)).toBeNull();
    expect(nameFromImageFile(file.replace(/\.[0-9a-f]{32}\./, `.${"0".repeat(32)}.`))).toBeNull();
    vi.stubEnv("MAIL_APPS_SCRIPT_SECRET", "y".repeat(64));
    expect(nameFromImageFile(file)).toBeNull();
  });

  it("serves the picture for a signed link and 404 otherwise", async () => {
    const ok = await GET(new Request("http://x"), { params: Promise.resolve({ file: nameImageFile("Vaarun Gandhi") }) });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/png");
    const bytes = Buffer.from(await ok.arrayBuffer());
    expect(bytes.subarray(1, 4).toString()).toBe("PNG");
    const bad = await GET(new Request("http://x"), { params: Promise.resolve({ file: "abc.png" }) });
    expect(bad.status).toBe(404);
  }, 60_000);

  it("knows when the dashboard can serve the pictures itself", () => {
    vi.stubEnv("PUBLIC_APP_URL", "");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    expect(publicAppUrl()).toBeNull();
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "htlb-dashboard.vercel.app");
    expect(publicAppUrl()).toBe("https://htlb-dashboard.vercel.app");
    vi.stubEnv("PUBLIC_APP_URL", "https://panel.htlbsystems.com/");
    expect(publicAppUrl()).toBe("https://panel.htlbsystems.com");
  });
});
