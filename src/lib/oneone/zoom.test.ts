import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "./zoom";

describe("Zoom secret storage", () => {
  const old = process.env.SUPABASE_SERVICE_ROLE_KEY;
  beforeEach(() => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key-for-encryption-0123456789";
  });
  afterEach(() => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = old;
  });
  it("round-trips and never stores the plain text", () => {
    const enc = encryptSecret("my-client-secret");
    expect(enc).not.toContain("my-client-secret");
    expect(enc.startsWith("v1.")).toBe(true);
    expect(decryptSecret(enc)).toBe("my-client-secret");
    expect(encryptSecret("my-client-secret")).not.toBe(enc); // fresh IV each time
  });
  it("can't be read with another key", () => {
    const enc = encryptSecret("x");
    process.env.SUPABASE_SERVICE_ROLE_KEY = "a-different-key-entirely-9876543210";
    expect(() => decryptSecret(enc)).toThrow(/attach Zoom again/);
  });
});
