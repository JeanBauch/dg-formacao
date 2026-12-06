// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

// Seam 7 of the spec B: a test reads the repository's own files and checks
// the rules the files must keep (B6.3 and B6.4). It runs in CI with the rest.
const root = resolve(import.meta.dirname, "../../..");

function readRepositoryFile(path: string) {
  return readFileSync(resolve(root, path), "utf8");
}

// B6.4: the lockfile stays in the format pnpm 12.18 writes. Dependabot does
// not read the v13 format, optional since pnpm 12.19.0 [F32].
const expectedLockfileVersion = "9.0";

function lockfileFormatProblem(lockfile: string) {
  const found = /^lockfileVersion:\s*'?"?([^'"\s]+)/m.exec(lockfile)?.[1];
  if (found === expectedLockfileVersion) return null;
  return `The lockfile must be in format ${expectedLockfileVersion} (the one pnpm 12.18 writes); found ${found ?? "no lockfileVersion"}.`;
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
  groups?: Record<string, { "update-types"?: string[] }>;
  cooldown?: { "default-days"?: number };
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

  test("gives 7 days for the first answer", () => {
    expect(policy()).toMatch(/primeira resposta[^.]*7 dias/i);
  });

  test("says that issues and pull requests do not describe a vulnerability still open (RNF-SEG-13)", () => {
    expect(policy()).toMatch(
      /issues e pull requests não descrevem vulnerabilidades ainda abertas/i,
    );
  });
});
