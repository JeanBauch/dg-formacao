// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { relative, resolve } from "node:path";
import { getFileInfo } from "prettier";
import ts from "typescript";
import { describe, expect, test } from "vitest";
import { parse, parseAllDocuments } from "yaml";
import { config as proxyConfig } from "@/proxy";

// Seam 7 of the spec B: a test reads the repository's own files and checks
// the rules the files must keep (B6.3 and B6.4). It runs in CI with the rest.
const root = resolve(import.meta.dirname, "../../..");

function readRepositoryFile(path: string) {
  return readFileSync(resolve(root, path), "utf8");
}

// B4.11: Vercel's cron calls the daily job's route once a day, at 06:00 UTC
// (provisional; the Hobby plan fires it at any minute of that hour). Only the
// "crons" key is checked: other tickets add keys of their own to the file.
describe("the daily job's schedule (B4.11)", () => {
  test("Vercel's cron calls the daily job's route at 06:00 UTC, and nothing else", () => {
    const config = JSON.parse(readRepositoryFile("vercel.json")) as {
      crons?: unknown;
    };

    expect(config.crons).toEqual([
      { path: "/api/jobs/daily", schedule: "0 6 * * *" },
    ]);
  });

  test("the route the cron calls exists", () => {
    expect(() =>
      readRepositoryFile("src/app/api/jobs/daily/route.ts"),
    ).not.toThrow();
  });
});

// B6.4: the lockfile stays in the format pnpm 12.18 writes. Dependabot does
// not read the v13 format, optional since pnpm 12.19.0 [F32].
const expectedLockfileVersion = "9.0";

// pnpm-lock.yaml holds two YAML documents: pnpm's own environment lockfile and
// the project lockfile (importers, snapshots) that Dependabot reads. Every
// document must be in the expected format. With pnpm pinned at 12.18.0,
// `pnpm install --frozen-lockfile` already fails first on a v13 lockfile; this
// test is the safety net for when pnpm is raised.
function lockfileFormatProblem(lockfile: string) {
  const versions = parseAllDocuments(lockfile).map((document) =>
    String(document.get("lockfileVersion") ?? ""),
  );
  const wrong = versions.find((version) => version !== expectedLockfileVersion);
  if (versions.length > 0 && wrong === undefined) return null;
  return `The lockfile must be in format ${expectedLockfileVersion} (the one pnpm 12.18 writes); found ${wrong || "no lockfileVersion"}.`;
}

describe("the lockfile format (B6.4)", () => {
  test("the lockfile of the repository is in format 9.0", () => {
    expect(lockfileFormatProblem(readRepositoryFile("pnpm-lock.yaml"))).toBe(
      null,
    );
  });

  test("a lockfile in another format fails, naming the format expected", () => {
    expect(lockfileFormatProblem("lockfileVersion: '13.0'\n")).toMatch(
      /format 9\.0/,
    );
  });

  test("a lockfile whose second document is in another format fails, naming the format expected", () => {
    const twoDocuments =
      "lockfileVersion: '9.0'\n\nimporters: {}\n---\nlockfileVersion: '13.0'\n\nimporters: {}\n";
    expect(lockfileFormatProblem(twoDocuments)).toMatch(/format 9\.0/);
  });

  test("a file without a lockfile version fails, naming the format expected", () => {
    expect(lockfileFormatProblem("importers:\n")).toMatch(/format 9\.0/);
  });
});

// B6.3: version updates of npm (which covers pnpm) and of the GitHub Actions,
// weekly; minor and patch grouped in one PR per ecosystem, majors apart; the
// cooldown explicit at 3 days, the default since 14/07/2026 [F31].
type DependabotUpdate = {
  "package-ecosystem": string;
  schedule: { interval: string };
  groups?: Record<
    string,
    { "update-types"?: string[]; "exclude-patterns"?: string[] }
  >;
  cooldown?: { "default-days"?: number };
  ignore?: { "dependency-name": string; "update-types"?: string[] }[];
};

function readDependabotUpdates() {
  const config = parse(readRepositoryFile(".github/dependabot.yml")) as {
    version: number;
    updates: DependabotUpdate[];
  };
  expect(config.version).toBe(2);
  return config.updates;
}

describe("the Dependabot configuration (B6.3)", () => {
  test.each(["npm", "github-actions"])(
    "asks weekly version updates of %s, with the cooldown explicit at 3 days",
    (ecosystem) => {
      const entries = readDependabotUpdates().filter(
        (update) => update["package-ecosystem"] === ecosystem,
      );
      expect(entries).toHaveLength(1);
      expect(entries[0].schedule.interval).toBe("weekly");
      expect(entries[0].cooldown?.["default-days"]).toBe(3);
    },
  );

  test.each(["npm", "github-actions"])(
    "groups the minor and patch updates of %s in one pull request and leaves the major ones apart",
    (ecosystem) => {
      const entry = readDependabotUpdates().find(
        (update) => update["package-ecosystem"] === ecosystem,
      );
      const groupedTypes = Object.values(entry?.groups ?? {}).map((group) =>
        group["update-types"]?.toSorted(),
      );
      expect(groupedTypes).toEqual([["minor", "patch"]]);
    },
  );

  // B6.10: any Better Auth update goes through an agent session first (the
  // version is pinned, ADR-0008), so it cannot ride in the grouped pull request.
  test("keeps Better Auth out of the grouped npm pull request, so its update opens apart", () => {
    const entry = readDependabotUpdates().find(
      (update) => update["package-ecosystem"] === "npm",
    );
    expect(
      entry?.groups?.["npm-minor-and-patch"]?.["exclude-patterns"],
    ).toEqual(["better-auth"]);
  });

  // A151: @types/node describes the Node the project runs on (24, in the
  // Dockerfile and in CI), so a major update of it, which describes another
  // Node, is no update for now: Dependabot opened one for the 25 (#156) and it
  // was reverted (#157).
  test("ignores the major updates of @types/node, which follows the Node of the project", () => {
    const entry = readDependabotUpdates().find(
      (update) => update["package-ecosystem"] === "npm",
    );
    expect(entry?.ignore).toEqual([
      {
        "dependency-name": "@types/node",
        "update-types": ["version-update:semver-major"],
      },
    ]);
  });
});

// B6.6: gitleaks-action writes its report to results.sarif at the root of the
// checkout, even when it finds nothing, and the CI checks run after it there.
describe("the gitleaks report left in the checkout (B6.6)", () => {
  test("is not checked by Prettier", async () => {
    const info = await getFileInfo(resolve(root, "results.sarif"), {
      ignorePath: resolve(root, ".prettierignore"),
    });
    expect(info.ignored).toBe(true);
  });
});

// B6.2: the security policy GitHub shows in the Security tab of the repository.
describe("the security policy (B6.2)", () => {
  const policy = () => readRepositoryFile(".github/SECURITY.md");

  test("says to report in private, through the private vulnerability reporting of GitHub", () => {
    expect(policy()).toMatch(/relato privado de vulnerabilidades do GitHub/i);
  });

  test("says what to include in the report", () => {
    expect(policy()).toMatch(/o que incluir no relato/i);
  });

  const firstAnswerInSevenDays = /primeira resposta[^.]*\b7 dias/i;

  test("gives 7 days for the first answer", () => {
    expect(policy()).toMatch(firstAnswerInSevenDays);
  });

  test("does not take 17 days for 7 days", () => {
    expect("A primeira resposta vem em até 17 dias.").not.toMatch(
      firstAnswerInSevenDays,
    );
  });

  test("says that issues and pull requests do not describe a vulnerability still open (RNF-SEG-13)", () => {
    expect(policy()).toMatch(
      /issues e pull requests não descrevem vulnerabilidades ainda abertas/i,
    );
  });
});

function filesUnder(directory: string): string[] {
  return readdirSync(resolve(root, directory), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile())
    .map((entry) => resolve(entry.parentPath, entry.name));
}

// C1.3: what create-next-app left behind leaves the project: the Geist fonts,
// its description in the metadata and its sample images.
describe("what create-next-app left behind (C1.3)", () => {
  const thisFile = resolve(import.meta.dirname, "repository-files.test.ts");

  test("no file of src/ names the Geist fonts", () => {
    const naming = filesUnder("src")
      .filter((file) => file !== thisFile)
      .filter((file) => /geist/i.test(readFileSync(file, "utf8")));

    expect(naming).toEqual([]);
  });

  test("public/ holds none of the sample SVGs", () => {
    const samples = ["file", "globe", "next", "vercel", "window"].map(
      (name) => `${name}.svg`,
    );

    const present = existsSync(resolve(root, "public"))
      ? readdirSync(resolve(root, "public"))
      : [];

    expect(present.filter((name) => samples.includes(name))).toEqual([]);
  });

  // Git keeps no empty folder, and the Docker image's build copies public/:
  // without a file of its own there, the copy fails (B3.10).
  test("public/ stays in the repository with a file, since the Docker image copies it", () => {
    expect(readRepositoryFile("Dockerfile")).toMatch(
      /^COPY --from=build .*\/app\/public \.\/public$/m,
    );
    expect(filesUnder("public").length).toBeGreaterThan(0);
  });

  test("the root layout's metadata keeps no create-next-app text", () => {
    expect(readRepositoryFile("src/app/layout.tsx")).not.toMatch(
      /generated by create next app/i,
    );
  });
});

// C1.4: the shadcn primitives of this spec went through the review of the
// ui-design-system skill (Components): none of the classes it forbids, a focus
// that is an opaque outline, and no raw HTML.
describe("the shadcn primitives (C1.4)", () => {
  const primitives = "src/ui/primitives";
  const names = ["button", "input", "label", "popover"];

  const forbiddenClasses = [
    "ring-ring/50",
    "bg-primary/80",
    "focus:bg-accent",
    "focus:bg-destructive/10",
    "data-selected:bg-muted",
  ];

  test("the four primitives of the spec are there, with the helper they share", () => {
    const present = readdirSync(resolve(root, primitives));

    expect(present).toEqual(
      expect.arrayContaining([
        ...names.map((name) => `${name}.tsx`),
        "utils.ts",
      ]),
    );
  });

  test.each(forbiddenClasses)("no primitive uses %s", (forbidden) => {
    const using = filesUnder(primitives).filter((file) =>
      readFileSync(file, "utf8").includes(forbidden),
    );

    expect(using).toEqual([]);
  });

  test("no primitive uses dangerouslySetInnerHTML", () => {
    const using = filesUnder(primitives).filter((file) =>
      readFileSync(file, "utf8").includes("dangerouslySetInnerHTML"),
    );

    expect(using).toEqual([]);
  });

  test.each(["button", "input"])(
    "the %s's focus is an opaque outline 2px out, with a band of the background",
    (name) => {
      const source = readRepositoryFile(`${primitives}/${name}.tsx`);

      for (const focusClass of [
        "focus-visible:outline-2",
        "focus-visible:outline-offset-2",
        "focus-visible:outline-ring",
        "focus-visible:ring-2",
        "focus-visible:ring-background",
      ]) {
        expect(source).toContain(focusClass);
      }
      expect(source).not.toMatch(/\boutline-none\b/);
    },
  );
});

// C5.6: every E2E test opens its pages through the suite's common test, which
// listens to the violations of the content security policy. A file that takes
// `test` from Playwright, or opens a browser context of its own, would leave
// its pages unwatched. Each file that opens a page apart says why in a comment
// at the call.
describe("the E2E's common test (C5.6)", () => {
  const commonTest = "e2e/support/test.ts";
  const apartFromTheCommonTest = [
    // Reads the DSN of the home, which other tests cover.
    "e2e/error-reporting.spec.ts",
    // Sets the content of a page it builds: no response, so no policy.
    "e2e/screen-helpers.spec.ts",
    // The probe of the key that reaches a link: a blank page, no response.
    "e2e/support/keyboard.ts",
  ];

  // The names an import of Playwright's package takes, each as the package
  // calls it: `test as base` is `test`.
  function importedFromPlaywright(source: string) {
    return [
      ...source.matchAll(
        /import\s+(?!type\b)\{([^}]*)\}\s+from\s+["']@playwright\/test["']/g,
      ),
    ].flatMap(([, names]) =>
      names
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name !== "" && !name.startsWith("type "))
        .map((name) => name.split(/\s+as\s+/)[0]),
    );
  }

  function opensAContextApart(source: string) {
    return /\bbrowser\s*\.\s*(newContext|newPage)\b/.test(source);
  }

  const e2eFiles = filesUnder("e2e")
    .filter((file) => file.endsWith(".ts"))
    .map((file) => relative(root, file).replaceAll("\\", "/"));

  test("no file but the common test takes `test` from Playwright", () => {
    const taking = e2eFiles
      .filter((file) => file !== commonTest)
      .filter((file) =>
        importedFromPlaywright(readRepositoryFile(file)).includes("test"),
      );

    expect(taking).toEqual([]);
  });

  test("no file opens a browser context or a page of its own, but those that say why", () => {
    const opening = e2eFiles
      .filter((file) => !apartFromTheCommonTest.includes(file))
      .filter((file) => opensAContextApart(readRepositoryFile(file)));

    expect(opening).toEqual([]);
  });

  test("the files that open one apart say why, in a comment at the call", () => {
    for (const file of apartFromTheCommonTest) {
      expect(readRepositoryFile(file), file).toMatch(
        /\/\/ .*common test[\s\S]{0,400}browser\s*\.\s*(newContext|newPage)/,
      );
    }
  });

  test.each([
    ['import { test } from "@playwright/test";', ["test"]],
    [
      'import { expect, test as setup } from "@playwright/test";',
      ["expect", "test"],
    ],
    ['import { test as base } from "@playwright/test"', ["test"]],
    ['import type { Page } from "@playwright/test";', []],
    ['import { type Page, expect } from "@playwright/test";', ["expect"]],
    ['import { test } from "./support/test";', []],
  ])("the check reads %s as %j", (source, names) => {
    expect(importedFromPlaywright(source)).toEqual(names);
  });

  test("the check sees a browser's new context and new page, and not a request's", () => {
    expect(opensAContextApart("await browser.newContext()")).toBe(true);
    expect(opensAContextApart("await browser.newPage()")).toBe(true);
    expect(opensAContextApart("await context.newPage()")).toBe(false);
    expect(opensAContextApart("await playwright.request.newContext()")).toBe(
      false,
    );
  });
});

// NF-C5: a private page goes through the edge, so a link to it is not
// prefetched, as its prefetch would reach the edge too. The private pages are
// those of the edge's matcher. The check reads each <Link> whose address is
// written out, as a string or the start of a template; one held in a variable
// it does not see.
describe("the links to the private pages (NF-C5)", () => {
  const privatePaths = proxyConfig.matcher.map((path) =>
    path.replace(/\/:path\*$/, ""),
  );

  function isPrivate(href: string) {
    return privatePaths.some(
      (path) =>
        href.startsWith(path) && /^(?:$|[/?#])/.test(href.slice(path.length)),
    );
  }

  // The address a link's `href` writes out, or its written start.
  function writtenHref(value: ts.JsxAttributeValue | undefined) {
    const expression =
      value !== undefined && ts.isJsxExpression(value)
        ? value.expression
        : value;
    if (expression === undefined) return null;
    if (ts.isStringLiteralLike(expression)) return expression.text;
    if (ts.isTemplateExpression(expression)) return expression.head.text;
    return null;
  }

  // The addresses of the links to a private page that a source prefetches.
  function prefetchedPrivateLinks(source: string) {
    const file = ts.createSourceFile(
      "source.tsx",
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const found: string[] = [];
    const visit = (node: ts.Node) => {
      if (
        (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
        node.tagName.getText(file) === "Link"
      ) {
        const attribute = (name: string) =>
          node.attributes.properties
            .filter(ts.isJsxAttribute)
            .find((property) => property.name.getText(file) === name);
        const href = writtenHref(attribute("href")?.initializer);
        const prefetch = attribute("prefetch")?.initializer;
        const notPrefetched =
          prefetch !== undefined &&
          ts.isJsxExpression(prefetch) &&
          prefetch.expression?.kind === ts.SyntaxKind.FalseKeyword;
        if (href !== null && isPrivate(href) && !notPrefetched)
          found.push(href);
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
    return found;
  }

  test("no link of src/ to a private page is prefetched", () => {
    const prefetched = filesUnder("src")
      .filter((file) => file.endsWith(".tsx") && !/\.test\.tsx$/.test(file))
      .flatMap((file) =>
        prefetchedPrivateLinks(readFileSync(file, "utf8")).map(
          (href) => `${relative(root, file).replaceAll("\\", "/")}: ${href}`,
        ),
      );

    expect(prefetched).toEqual([]);
  });

  test.each([
    ['<Link href="/conta">a</Link>', ["/conta"]],
    ['<Link href="/conta/perfil" className="x">a</Link>', ["/conta/perfil"]],
    ["<Link href={`/backoffice/${id}`}>a</Link>", ["/backoffice/"]],
    ['<Link href={"/backoffice?x=1"} />', ["/backoffice?x=1"]],
    ['<Link href="/conta" prefetch={false}>a</Link>', []],
    ['<Link href="/conta" prefetch={true}>a</Link>', ["/conta"]],
    ['<Link href="/contato">a</Link>', []],
    ['<Link href="/entrar">a</Link>', []],
    ['<a href="/conta">a</a>', []],
  ])("the check reads %s as prefetching %j", (source, found) => {
    expect(prefetchedPrivateLinks(source)).toEqual(found);
  });
});
