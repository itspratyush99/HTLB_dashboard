import { describe, expect, it } from "vitest";
import { matchesSearch, namesLikelySame } from "./search";

describe("matchesSearch", () => {
  it("any word order", () => expect(matchesSearch(["Gundla Geetha", "8340084337"], "geetha gundla")).toBe(true));
  it("small spelling difference", () => expect(matchesSearch(["Gundla Geetha"], "Geeta")).toBe(true));
  it("mobile with +91 and spaces", () => expect(matchesSearch(["9876543210"], "+91 98765 43210")).toBe(true));
  it("part of a mobile", () => expect(matchesSearch(["9876543210"], "98765")).toBe(true));
  it("dots ignored", () => expect(matchesSearch(["J.Harikrishna"], "j harikrishna")).toBe(true));
  it("every word must be there", () => expect(matchesSearch(["Amit Kumar"], "amit sharma")).toBe(false));
  it("empty matches all", () => expect(matchesSearch(["x"], "  ")).toBe(true));
});

describe("namesLikelySame", () => {
  it("other order", () => expect(namesLikelySame("Gundla Geetha", "Geetha Gundla")).toBe("same_words"));
  it("one inside the other", () => expect(namesLikelySame("Amit Kumar", "Amit Kumar Sharma")).toBe("part_of"));
  it("one word in common is not enough", () => expect(namesLikelySame("Amit", "Amit Kumar")).toBe(null));
  it("different", () => expect(namesLikelySame("Amit Kumar", "Rahul Kumar")).toBe(null));
});
