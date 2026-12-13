// @vitest-environment node
import { afterEach, describe, expect, test, vi } from "vitest";

// The Next.js configuration as a build with this value of BUILD_STANDALONE
// reads it: the file reads the variable when it loads.
async function configOfABuildWith(value: string | undefined) {
  vi.stubEnv("BUILD_STANDALONE", value);
  vi.resetModules();
  return (await import("../../../next.config")).default;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

// B3.10: only the Docker image's build asks for the standalone output. The
// E2E keeps serving the build with `next start` (ADR-009, item 9), which does
// not work with it, and Vercel builds without it.
describe("the standalone output (B3.10)", () => {
  test("a build with BUILD_STANDALONE=true has it", async () => {
    expect((await configOfABuildWith("true")).output).toBe("standalone");
  });

  test.each([undefined, "", "false"])(
    "a build with BUILD_STANDALONE=%s does not",
    async (value) => {
      expect((await configOfABuildWith(value)).output).toBeUndefined();
    },
  );
});
