// @vitest-environment node
import { describe, expect, test } from "vitest";
import { isJobCaller } from "./caller";

// Seam 3: a pure function. The secret is fictitious, built by repetition so
// the secret scan in CI reads no secret-like literal.
const secret = "j".repeat(40);

describe("who may call the daily job (B4.11)", () => {
  test("the right Bearer header passes", () => {
    expect(isJobCaller(`Bearer ${secret}`, secret)).toBe(true);
  });

  test.each([
    ["a wrong one of the same length", `Bearer ${"k".repeat(40)}`],
    ["a shorter one", `Bearer ${"j".repeat(39)}`],
    ["a longer one", `Bearer ${"j".repeat(41)}`],
    ["the secret without the Bearer prefix", secret],
    ["an empty one", ""],
    ["none", null],
  ])("%s is refused, without throwing", (_, authorization) => {
    expect(isJobCaller(authorization, secret)).toBe(false);
  });

  // Without the secret, or with it empty, the route refuses every call: even
  // the header that a Bearer of an empty secret would make.
  test.each([
    ["absent", undefined],
    ["empty", ""],
  ])("with the secret %s, every call is refused", (_, missing) => {
    for (const authorization of ["Bearer ", "Bearer", "", null]) {
      expect(isJobCaller(authorization, missing)).toBe(false);
    }
  });
});
