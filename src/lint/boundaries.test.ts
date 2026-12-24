// @vitest-environment node
import { resolve } from "node:path";
import { ESLint, type Linter } from "eslint";
import ts from "typescript";
import { afterEach, describe, expect, test, vi } from "vitest";
import { baseConfig } from "../../eslint.base.mjs";

// Every test runs type-aware ESLint, which is slow on a cold CI runner.
vi.setConfig({ testTimeout: 30_000 });

// Seam 4: ESLint over example files. The examples live in lint-examples/ so the
// repository lint, typecheck and build never read them; only this test does,
// with the type configuration of lint-examples/tsconfig.json.
const examplesDir = resolve(import.meta.dirname, "../../lint-examples");

const eslint = new ESLint({
  cwd: examplesDir,
  overrideConfigFile: true,
  overrideConfig: baseConfig({
    tsconfig: resolve(examplesDir, "tsconfig.json"),
  }),
});

async function lintExample(path: string) {
  const [result] = await eslint.lintFiles([path]);
  return result.messages.map((message) => ({
    ruleId: message.ruleId,
    severity: message.severity,
  }));
}

async function lintErrorTexts(path: string) {
  const [result] = await eslint.lintFiles([path]);
  return result.messages.map((message) => message.message);
}

// The repository's own lint, over the real code.
const repoRoot = resolve(import.meta.dirname, "../..");
const repoEslint = new ESLint({ cwd: repoRoot });

describe("an example lints the same however often it is linted", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // CI sets CI=true; the test sets it too, so a local run checks what CI sees.
  // The tests here lint some examples more than once in the same process.
  test("linting it twice in CI gives the same messages, with its types", async () => {
    vi.stubEnv("CI", "true");
    const path = "src/data/catalog/destructures-security-events.bad.ts";
    const expected = [{ ruleId: "no-restricted-syntax", severity: 2 }];

    expect(await lintExample(path)).toEqual(expected);
    expect(await lintExample(path)).toEqual(expected);
  });
});

// What the import rules follow: an example stays among the examples, and the
// real code stops at its dependencies, which is what makes the cycle rule
// affordable.
describe("the lint follows only the imports of the code it lints", () => {
  test("`@/` in an example resolves by the examples' type configuration only", async () => {
    const resolvingEslint = new ESLint({
      cwd: examplesDir,
      overrideConfigFile: true,
      overrideConfig: baseConfig({
        tsconfig: resolve(examplesDir, "tsconfig.json"),
      }).concat({
        // The cycle rule cannot place a file that is not on disk in the import
        // graph, as the JavaScript one here.
        rules: { "import/no-unresolved": "error", "import/no-cycle": "off" },
      }),
    });

    // The examples have `@/data/auth`; only the real code has `@/infra/mailer`.
    // A JavaScript file has no type information, and resolves the same way.
    for (const path of [
      "src/data/auth/index-import.good.ts",
      "src/data/probe.js",
    ]) {
      const [file] = await resolvingEslint.lintText(
        `import "@/data/auth";
import "@/infra/mailer";
`,
        { filePath: resolve(examplesDir, path) },
      );

      expect(
        file.messages.map((m) => m.message),
        path,
      ).toEqual(["Unable to resolve path to module '@/infra/mailer'."]);
    }
  });

  test("the real code's lint configuration tells the import rules to ignore node_modules", async () => {
    const { settings } = (await repoEslint.calculateConfigForFile(
      resolve(repoRoot, "src/app/(site)/(public)/page.tsx"),
    )) as Linter.Config;
    const patterns = (settings?.["import/ignore"] ?? []) as string[];
    const isIgnored = (path: string) =>
      patterns.some((pattern) =>
        new RegExp(pattern).test(resolve(repoRoot, path)),
      );

    expect(isIgnored("node_modules/next/server.js")).toBe(true);
    expect(isIgnored("src/app/(site)/(public)/page.tsx")).toBe(false);
  });
});

describe("provider SDKs stay in the infrastructure layer (A6.1)", () => {
  test("importing a provider package outside src/infra is an error", async () => {
    const messages = await lintExample("src/data/auth/provider-import.bad.ts");

    expect(messages).toEqual(
      Array(6).fill({ ruleId: "no-restricted-imports", severity: 2 }),
    );
  });

  test("a local file or folder named like a provider package passes", async () => {
    const messages = await lintExample("src/data/auth/local-resend.good.ts");

    expect(messages).toEqual([]);
  });

  test("the same imports inside src/infra pass", async () => {
    const messages = await lintExample(
      "src/infra/mailer/provider-import.good.ts",
    );

    expect(messages).toEqual([]);
  });
});

// ADR-009 item 2, as #71 extends it: the error reporting's SDK is a provider's
// too. The instrumentation, the error pages and the browser's start call the
// infrastructure's functions instead.
describe("the error reporting's SDK stays in the infrastructure layer (B4.4)", () => {
  test("importing it outside src/infra is an error", async () => {
    const texts = await lintErrorTexts("src/app/error-reporting-import.bad.ts");

    expect(texts).toEqual(
      Array(2).fill(expect.stringContaining("only in src/infra/**")),
    );
  });

  test("the same imports inside src/infra pass", async () => {
    const messages = await lintExample(
      "src/infra/telemetry/error-reporting-import.good.ts",
    );

    expect(messages).toEqual([]);
  });

  test.each([
    "src/instrumentation.ts",
    "src/instrumentation-client.ts",
    "src/app/global-error.tsx",
    "src/app/(site)/(app)/error.tsx",
  ])("the rule applies to the real code, in %s", async (path) => {
    const [file] = await repoEslint.lintText(
      `import { captureException } from "@sentry/nextjs";
export const report = captureException;
`,
      { filePath: resolve(repoRoot, path) },
    );

    expect(file.messages.map((m) => m.ruleId)).toEqual([
      "no-restricted-imports",
    ]);
  });
});

describe("the domain layer does not know Next.js (A6.2)", () => {
  test("importing next/* in src/domain is an error", async () => {
    const messages = await lintExample("src/domain/catalog/next-import.bad.ts");

    expect(messages).toEqual([
      { ruleId: "no-restricted-imports", severity: 2 },
    ]);
  });

  test("a local file or folder named next passes", async () => {
    const messages = await lintExample("src/domain/catalog/local-next.good.ts");

    expect(messages).toEqual([]);
  });

  test("a module file in src/domain keeps the ban and the module rule together", async () => {
    const texts = await lintErrorTexts(
      "src/domain/auth/next-and-internal.bad.ts",
    );

    expect(texts).toEqual([
      expect.stringContaining("src/domain/** is pure"),
      expect.stringContaining("public interface"),
    ]);
  });

  test("a pure domain file passes", async () => {
    const messages = await lintExample("src/domain/catalog/pure.good.ts");

    expect(messages).toEqual([]);
  });
});

describe("a module imports another only through its public interface (A6.3)", () => {
  test("importing an internal file of another module is an error", async () => {
    const messages = await lintExample("src/data/auth/internal-import.bad.ts");

    expect(messages).toEqual(
      Array(2).fill({ ruleId: "no-restricted-imports", severity: 2 }),
    );
  });

  test("the same rule holds in the actions layer", async () => {
    const messages = await lintExample(
      "src/actions/auth/internal-import.bad.ts",
    );

    expect(messages).toEqual([
      { ruleId: "no-restricted-imports", severity: 2 },
    ]);
  });

  test("a relative import of another module from the actions layer is an error", async () => {
    const messages = await lintExample(
      "src/actions/auth/relative-internal-import.bad.ts",
    );

    expect(messages).toEqual([
      { ruleId: "no-restricted-imports", severity: 2 },
    ]);
  });

  test("a folder named like a module outside the module layers passes", async () => {
    const messages = await lintExample(
      "src/data/auth/ui-folder-import.good.ts",
    );

    expect(messages).toEqual([]);
  });

  test("the explicit index of a module passes in the relative and alias forms", async () => {
    const messages = await lintExample("src/data/auth/index-import.good.ts");

    expect(messages).toEqual([]);
  });

  test("a module imports its own internal files", async () => {
    const messages = await lintExample("src/data/auth/own-internal.good.ts");

    expect(messages).toEqual([]);
  });

  test("the public interface, the database client and the cache tags pass", async () => {
    const messages = await lintExample("src/data/auth/public-import.good.ts");

    expect(messages).toEqual([]);
  });
});

describe("modules do not import each other in a cycle (A6.4)", () => {
  test.each(["src/data/analytics/index.ts", "src/data/home/index.ts"])(
    "%s is an error when it closes a cycle through the other module",
    async (path) => {
      const messages = await lintExample(path);

      expect(messages).toEqual([{ ruleId: "import/no-cycle", severity: 2 }]);
    },
  );

  test("a one-way dependency between modules passes", async () => {
    const messages = await lintExample("src/data/editorial/index.ts");

    expect(messages).toEqual([]);
  });
});

describe("untyped input does not reach a use case without validation (A6.5)", () => {
  test("a request body passed straight to a use case is no-unsafe-argument", async () => {
    const messages = await lintExample(
      "src/app/api/courses/unsafe-argument.bad.ts",
    );

    expect(messages).toEqual([
      { ruleId: "@typescript-eslint/no-unsafe-argument", severity: 2 },
    ]);
  });

  test("a request body assigned to a typed variable is no-unsafe-assignment", async () => {
    const messages = await lintExample(
      "src/app/api/courses/unsafe-assignment.bad.ts",
    );

    expect(messages).toEqual([
      { ruleId: "@typescript-eslint/no-unsafe-assignment", severity: 2 },
    ]);
  });

  test("the body validated by the schema passes", async () => {
    const messages = await lintExample("src/app/api/courses/validated.good.ts");

    expect(messages).toEqual([]);
  });
});

describe("raw HTML is forbidden (A6.6)", () => {
  test("dangerouslySetInnerHTML is react/no-danger", async () => {
    const messages = await lintExample("src/ui/course/raw-html.bad.tsx");

    expect(messages).toEqual([{ ruleId: "react/no-danger", severity: 2 }]);
  });

  test("text rendered by React passes", async () => {
    const messages = await lintExample("src/ui/course/text.good.tsx");

    expect(messages).toEqual([]);
  });
});

describe("only the audit module writes the security log, and nothing reads it but its writer, for the daily cap, and the purge (A5.6, A5.14)", () => {
  test("the table, its relational query and its name in SQL are errors in another module", async () => {
    const texts = await lintErrorTexts(
      "src/data/catalog/reads-security-events.bad.ts",
    );

    expect(texts).toEqual(
      Array(4).fill(
        "Only the audit module writes the security log, and nothing reads it but its writer, for the daily cap (A5.14), and the purge: record events through the audit module's public interface (A5.6).",
      ),
    );
    expect(
      await lintExample("src/data/catalog/reads-security-events.bad.ts"),
    ).toEqual(Array(4).fill({ ruleId: "no-restricted-syntax", severity: 2 }));
  });

  test.each([
    [
      "the table destructured from the schema",
      "src/data/catalog/destructures-security-events.bad.ts",
    ],
    [
      "the table destructured by a computed key",
      "src/data/catalog/destructures-computed-security-events.bad.ts",
    ],
    [
      "the table as a computed member of the schema",
      "src/data/catalog/computed-security-events.bad.ts",
    ],
    [
      "the table as a computed member written as a template",
      "src/data/catalog/computed-template-security-events.bad.ts",
    ],
    [
      "its relational query as a computed member",
      "src/data/catalog/computed-query-security-events.bad.ts",
    ],
    [
      "the table re-exported under another name",
      "src/data/catalog/reexports-security-events.bad.ts",
    ],
  ])("%s is an error in another module", async (_, path) => {
    expect(await lintErrorTexts(path)).toEqual([
      expect.stringContaining("security log"),
    ]);
    expect(await lintExample(path)).toEqual([
      { ruleId: "no-restricted-syntax", severity: 2 },
    ]);
  });

  test("a read in another file of the audit module is an error", async () => {
    const messages = await lintExample(
      "src/data/audit/reads-security-events.bad.ts",
    );

    expect(messages).toEqual([{ ruleId: "no-restricted-syntax", severity: 2 }]);
  });

  test("the one file of the audit module that writes it passes", async () => {
    const messages = await lintExample("src/data/audit/security-events.ts");

    expect(messages).toEqual([]);
  });

  test("the purge's file passes", async () => {
    const messages = await lintExample(
      "src/data/audit/security-events-purge.ts",
    );

    expect(messages).toEqual([]);
  });

  // A file of the real code that names the table in SQL. The real code may hold
  // JavaScript files too (allowJs).
  function lintRealFile(path: string) {
    return repoEslint.lintText(
      `export const query = "select ip from app.security_events";
`,
      { filePath: resolve(repoRoot, path) },
    );
  }

  test.each(["src/app/(site)/(public)/page.tsx", "src/data/auth/probe.js"])(
    "the rule applies to the real code, in %s",
    async (path) => {
      const [file] = await lintRealFile(path);

      expect(file.messages.map((m) => m.ruleId)).toEqual([
        "no-restricted-syntax",
      ]);
    },
  );

  // The TypeScript test exists, as the type-aware parser needs.
  test.each([
    "src/data/audit/security-events.db.test.ts",
    "src/data/auth/probe.test.js",
  ])("a test of the real code reads it, in %s", async (path) => {
    const [file] = await lintRealFile(path);

    expect(file.messages).toEqual([]);
  });
});

// B4.11: the three cleanups of spec A (A2.14, A2.21, A5.7) are not exposed by
// any route but the daily job's, which authenticates its caller. Only the jobs
// layer imports them, besides their own modules' data layer and the tests, and
// only the job's route imports the jobs layer.
describe("only the jobs layer reaches the cleanups, and only the job's route reaches the jobs layer (B4.11)", () => {
  const cleanupMessage = expect.stringContaining(
    "only by the jobs layer",
  ) as string;
  const jobsMessage = expect.stringContaining(
    "only by the daily job's route",
  ) as string;

  // The record of runs is the daily job's alone (B4.12), so its writer and
  // the measure of the database's size it keeps are in the list too.
  test("a cleanup or the record of runs imported from its module's interface elsewhere is an error, by name, alias, relative path or namespace", async () => {
    expect(
      await lintErrorTexts("src/app/api/courses/cleanup-import.bad.ts"),
    ).toEqual(Array(6).fill(cleanupMessage));
    expect(
      await lintExample("src/app/api/courses/cleanup-import.bad.ts"),
    ).toEqual(Array(6).fill({ ruleId: "no-restricted-imports", severity: 2 }));
  });

  test("a cleanup re-exported elsewhere is an error, by name or by export *", async () => {
    expect(
      await lintErrorTexts("src/app/api/courses/cleanup-reexport.bad.ts"),
    ).toEqual(Array(3).fill(cleanupMessage));
  });

  test("a cleanup's own file, or the record of runs', imported elsewhere is an error, by alias or relative path", async () => {
    expect(
      await lintErrorTexts(
        "src/app/api/courses/cleanup-internal-import.bad.ts",
      ),
    ).toEqual(Array(4).fill(cleanupMessage));
  });

  test("another module's cleanup is an error in a module's data layer", async () => {
    expect(
      await lintErrorTexts("src/data/catalog/cleanup-import.bad.ts"),
    ).toEqual([cleanupMessage]);
  });

  test("its own module's cleanup is an error in a module's actions layer", async () => {
    expect(
      await lintErrorTexts("src/actions/auth/cleanup-import.bad.ts"),
    ).toEqual([cleanupMessage]);
  });

  test("a cleanup or the jobs layer imported in the infrastructure layer is an error", async () => {
    expect(
      await lintErrorTexts("src/infra/mailer/cleanup-import.bad.ts"),
    ).toEqual([cleanupMessage, jobsMessage]);
  });

  test("a cleanup reached from the root of src, by ./data, is an error", async () => {
    expect(await lintErrorTexts("src/cleanup-import.bad.ts")).toEqual(
      Array(2).fill(cleanupMessage),
    );
  });

  test("a cleanup reached from a file directly in the data layer's folder is an error", async () => {
    expect(await lintErrorTexts("src/data/cleanup-import.bad.ts")).toEqual(
      Array(2).fill(cleanupMessage),
    );
  });

  test("the other names of the module's interface pass", async () => {
    expect(
      await lintExample("src/app/api/courses/other-names.good.ts"),
    ).toEqual([]);
  });

  test("the module's own data layer imports its cleanups", async () => {
    expect(await lintExample("src/data/auth/own-cleanup.good.ts")).toEqual([]);
  });

  test("the jobs layer imports the cleanups", async () => {
    expect(await lintExample("src/jobs/daily.ts")).toEqual([]);
  });

  test("a test imports the cleanups, and still not another module's internal file", async () => {
    expect(
      await lintErrorTexts("src/data/catalog/cleanup-import.test.ts"),
    ).toEqual([expect.stringContaining("public interface")]);
  });

  test("the jobs layer imported from another route is an error, by alias or relative path", async () => {
    expect(
      await lintErrorTexts("src/app/api/courses/jobs-import.bad.ts"),
    ).toEqual(Array(2).fill(jobsMessage));
  });

  test("the job's route imports the jobs layer", async () => {
    expect(await lintExample("src/app/api/jobs/daily/route.ts")).toEqual([]);
  });

  test.each([
    "src/app/(site)/(public)/page.tsx",
    "src/actions/auth/invite-staff.ts",
    "src/app/api/auth/[...all]/route.ts",
  ])("the rules apply to the real code, in %s", async (path) => {
    const [file] = await repoEslint.lintText(
      `import { purgeSecurityEvents } from "@/data/audit";
import { runDailyJob } from "@/jobs/daily";
export const run = [purgeSecurityEvents, runDailyJob];
`,
      { filePath: resolve(repoRoot, path) },
    );

    expect(file.messages.map((m) => m.message)).toEqual([
      cleanupMessage,
      jobsMessage,
    ]);
  });

  // An infrastructure file still imports the providers' packages.
  test("the rules apply to the real code, in src/infra/mailer/index.ts", async () => {
    const [file] = await repoEslint.lintText(
      `import type { Resend } from "resend";
import { purgeSecurityEvents } from "@/data/audit";
import { runDailyJob } from "@/jobs/daily";
export type Client = Resend;
export const run = [purgeSecurityEvents, runDailyJob];
`,
      { filePath: resolve(repoRoot, "src/infra/mailer/index.ts") },
    );

    expect(file.messages.map((m) => m.message)).toEqual([
      cleanupMessage,
      jobsMessage,
    ]);
  });

  // The relative forms that stay in the importer's folder and still reach a
  // module of the data layer. A file directly in src/data does not exist yet:
  // a JavaScript one needs no type information, and the cycle rule, which
  // cannot place a file that is not on disk in the import graph, is off for it.
  const probeEslint = new ESLint({
    cwd: repoRoot,
    overrideConfig: { rules: { "import/no-cycle": "off" } },
  });

  test.each([
    {
      linter: repoEslint,
      path: "src/proxy.ts",
      moduleInterface: "./data/audit",
      cleanupFile: "./data/auth/rate-limit-cleanup",
    },
    {
      linter: probeEslint,
      path: "src/data/probe.js",
      moduleInterface: "./audit",
      cleanupFile: "./auth/rate-limit-cleanup",
    },
  ])(
    "the rules apply to the real code, in $path",
    async ({ linter, path, moduleInterface, cleanupFile }) => {
      const [file] = await linter.lintText(
        `import { purgeSecurityEvents } from "${moduleInterface}";
import { deleteExpiredRateLimitRows } from "${cleanupFile}";
export const run = [purgeSecurityEvents, deleteExpiredRateLimitRows];
`,
        { filePath: resolve(repoRoot, path) },
      );

      expect(file.messages.map((m) => m.message)).toEqual([
        cleanupMessage,
        cleanupMessage,
      ]);
    },
  );

  // The schema's own auth tables are a file named like the module, which the
  // schema's index re-exports by `./auth`: no module's interface.
  test("a file named like a module, next to the importer, passes", async () => {
    const [file] = await repoEslint.lintText(
      `export * from "./auth";
`,
      { filePath: resolve(repoRoot, "src/data/db/schema/index.ts") },
    );

    expect(file.messages).toEqual([]);
  });

  // The two new blocks keep the rules every other file follows.
  test.each(["src/app/api/jobs/daily/route.ts", "src/jobs/daily.ts"])(
    "%s still refuses a provider package and another module's internal file",
    async (path) => {
      const [file] = await repoEslint.lintText(
        `import type { Resend } from "resend";
import { verifySession } from "@/data/auth/session";
export type Client = Resend;
export const verify = verifySession;
`,
        { filePath: resolve(repoRoot, path) },
      );

      expect(file.messages.map((m) => m.message)).toEqual([
        expect.stringContaining("only in src/infra/**"),
        expect.stringContaining("public interface"),
      ]);
    },
  );
});

describe("the examples stay out of the repository checks (A6.7)", () => {
  test("the repository lint ignores the example files", async () => {
    const ignored = await repoEslint.isPathIgnored(
      resolve(examplesDir, "src/data/auth/provider-import.bad.ts"),
    );

    expect(ignored).toBe(true);
  });

  test("the repository typecheck and build do not read the example files", () => {
    const tsconfigPath = resolve(repoRoot, "tsconfig.json");
    const config: unknown = ts.readConfigFile(
      tsconfigPath,
      ts.sys.readFile,
    ).config;
    const { fileNames } = ts.parseJsonConfigFileContent(
      config,
      ts.sys,
      repoRoot,
    );

    expect(fileNames.length).toBeGreaterThan(0);
    expect(fileNames.filter((name) => name.includes("lint-examples"))).toEqual(
      [],
    );
  });

  test("the new rules apply to the real code", async () => {
    const [providerImport] = await repoEslint.lintText(
      `import type { Resend } from "resend";
export type Client = Resend;
`,
      { filePath: resolve(repoRoot, "src/app/(site)/(public)/page.tsx") },
    );
    const [untypedArgument] = await repoEslint.lintText(
      `declare function runUseCase(input: string): void;
runUseCase(JSON.parse("1"));
`,
      { filePath: resolve(repoRoot, "src/app/(site)/(public)/page.tsx") },
    );

    expect(providerImport.messages.map((m) => m.ruleId)).toEqual([
      "no-restricted-imports",
    ]);
    expect(untypedArgument.messages.map((m) => m.ruleId)).toEqual([
      "@typescript-eslint/no-unsafe-argument",
    ]);
  });
});
