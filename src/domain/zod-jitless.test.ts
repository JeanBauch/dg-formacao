// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest";
import { z } from "zod";

// C5.6: zod, on its first schema, tries `new Function` to see whether the
// browser allows eval, and catches the refusal. A page under the content
// security policy, which has no 'unsafe-eval', still reports that attempt as a
// violation, so the E2E would fail every screen that loads a schema. With
// `jitless` zod never tries. Each module that builds a schema the browser
// loads turns it on, before the schema exists.
const modulesWithSchemasTheBrowserLoads = {
  "the email address": () => import("./auth/email-address"),
  "the sign-up": () => import("./auth/sign-up"),
  "the staff invite": () => import("./auth/staff-invite"),
};

beforeEach(() => {
  vi.resetModules();
});

describe("zod's eval probe (C5.6)", () => {
  test.each(Object.entries(modulesWithSchemasTheBrowserLoads))(
    "is off once %s's module is loaded",
    async (_name, load) => {
      // zod itself is not reloaded by resetModules, and its flag is global:
      // each row starts with it off, so a module that does not turn it on
      // fails its own row.
      z.config({ jitless: false });
      expect(z.config().jitless).toBe(false);

      await load();

      expect(z.config().jitless).toBe(true);
    },
  );
});
