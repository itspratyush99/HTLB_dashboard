import { afterEach, describe, expect, it, vi } from "vitest";
import { testAddresses } from "./server";

describe("test addresses", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("offers the sender first, then the configured ones, without repeats or junk", () => {
    vi.stubEnv("MAIL_TEST_ADDRESSES", "Umer@Example.com, recruitments@htlbsystems.com ; not-an-email,");
    expect(testAddresses("umer@example.com")).toEqual(["umer@example.com", "recruitments@htlbsystems.com"]);
  });

  it("is just the sender when nothing is configured", () => {
    vi.stubEnv("MAIL_TEST_ADDRESSES", "");
    expect(testAddresses("hr@htlbsystems.com")).toEqual(["hr@htlbsystems.com"]);
  });
});
