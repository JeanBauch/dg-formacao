// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

// Seam 7 of the spec B: a test reads the repository's workflows and checks
// the rules they must keep (B6.9, SEG-3, SEG-4), the ones to come from the
// specs B2, B3 and B5 included. It runs in CI with the rest.
const workflowsFolder = resolve(
  import.meta.dirname,
  "../../../.github/workflows",
);

type Workflow = {
  on?: unknown;
  permissions?: unknown;
  jobs?: Record<
    string,
    { steps?: { run?: string; uses?: string; name?: string }[] }
  >;
};

// A comment, where a line has one: a `#` that starts the line or follows a
// space. The rules below look at what a workflow does, not at what it says.
function withoutComments(text: string) {
  return text
    .split("\n")
    .map((line) => line.replace(/(^|\s)#.*$/, ""))
    .join("\n");
}

const fullSha = /^[0-9a-f]{40}$/;

// Every rule a workflow must keep, each problem as one sentence naming what
// is wrong.
function workflowProblems(text: string) {
  const problems: string[] = [];
  const workflow = (parse(text) ?? {}) as Workflow;

  // B6.9: permissions at the top, so no job inherits the repository's
  // default; the top level grants read at most, a job asks for more itself.
  if (workflow.permissions === undefined) {
    problems.push("declares no `permissions` at the top");
  } else if (
    workflow.permissions === "write-all" ||
    (typeof workflow.permissions === "object" &&
      workflow.permissions !== null &&
      Object.values(workflow.permissions).includes("write"))
  ) {
    problems.push("grants write permission at the top, not read");
  }

  // B6.9: a workflow of a pull request from a fork would run with the
  // secrets and a write token of the repository.
  // `on` is a string, a list or a map of events.
  const events = workflow.on;
  const eventNames =
    typeof events === "string"
      ? [events]
      : Array.isArray(events)
        ? events
        : Object.keys((events as object | null) ?? {});
  if (eventNames.includes("pull_request_target")) {
    problems.push("is triggered by `pull_request_target`");
  }

  // B6.9: an action by the commit of its tag, written in full, with the tag
  // in a comment; a tag can move, a commit cannot. A local action, from the
  // repository itself, needs no pin.
  for (const line of text.split("\n")) {
    const uses = /^\s*(?:-\s+)?uses:\s*(\S+)(?:\s+#\s*(\S.*))?$/.exec(line);
    if (uses === null || uses[1].startsWith("./")) continue;
    const [reference, tag] = [uses[1], uses[2]];
    const version = reference.split("@")[1] ?? "";
    if (!fullSha.test(version)) {
      problems.push(
        `uses \`${reference}\` by tag, not by the full commit SHA of 40 characters`,
      );
    } else if (tag === undefined) {
      problems.push(`pins \`${reference}\` without its tag in a comment`);
    }
  }

  // SEG-3: the administrator's credential of the database (B1.11) and the
  // bootstrap of the first admin (A4.20) never reach a pipeline.
  const code = withoutComments(text);
  if (/DATABASE_ADMIN_URL/.test(code)) {
    problems.push("takes the database administrator's credential");
  }
  if (/db[:-]bootstrap-admin/.test(code)) {
    problems.push("runs the bootstrap of the first admin");
  }

  return problems;
}

const validWorkflow = `
name: example
on:
  pull_request:
permissions:
  contents: read
jobs:
  example:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7
      - run: pnpm test
`;

describe("the workflow rules (B6.9)", () => {
  test("a workflow that keeps every rule has no problem", () => {
    expect(workflowProblems(validWorkflow)).toEqual([]);
  });

  test("an action by tag fails, naming the action", () => {
    const text = validWorkflow.replace(
      "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7",
      "actions/checkout@v4",
    );
    expect(workflowProblems(text)).toEqual([
      "uses `actions/checkout@v4` by tag, not by the full commit SHA of 40 characters",
    ]);
  });

  test("an action by a short SHA fails", () => {
    const text = validWorkflow.replace(
      "3d3c42e5aac5ba805825da76410c181273ba90b1",
      "3d3c42e",
    );
    expect(workflowProblems(text)).toHaveLength(1);
  });

  test("an action by the full SHA without its tag in a comment fails", () => {
    const text = validWorkflow.replace(" # v7", "");
    expect(workflowProblems(text)).toEqual([
      "pins `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` without its tag in a comment",
    ]);
  });

  test("a local action needs no pin", () => {
    const text = validWorkflow.replace(
      "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7",
      "./.github/actions/setup",
    );
    expect(workflowProblems(text)).toEqual([]);
  });

  test("a workflow without `permissions` fails", () => {
    const text = validWorkflow.replace("permissions:\n  contents: read\n", "");
    expect(workflowProblems(text)).toEqual([
      "declares no `permissions` at the top",
    ]);
  });

  test("an empty `permissions` map, which grants nothing, passes", () => {
    const text = validWorkflow.replace(
      "permissions:\n  contents: read\n",
      "permissions: {}\n",
    );
    expect(workflowProblems(text)).toEqual([]);
  });

  test("write permission at the top fails", () => {
    const text = validWorkflow.replace("contents: read", "contents: write");
    expect(workflowProblems(text)).toEqual([
      "grants write permission at the top, not read",
    ]);
  });

  test("`write-all` at the top fails", () => {
    const text = validWorkflow.replace(
      "permissions:\n  contents: read\n",
      "permissions: write-all\n",
    );
    expect(workflowProblems(text)).toEqual([
      "grants write permission at the top, not read",
    ]);
  });

  test("write permission asked by a job, not at the top, passes", () => {
    const text = validWorkflow.replace(
      "    runs-on: ubuntu-latest\n",
      "    runs-on: ubuntu-latest\n    permissions:\n      contents: write\n",
    );
    expect(workflowProblems(text)).toEqual([]);
  });

  test.each([
    ["a map of events", "on:\n  pull_request_target:\n"],
    ["a list of events", "on: [push, pull_request_target]\n"],
    ["one event", "on: pull_request_target\n"],
  ])("`pull_request_target` in %s fails", (_, trigger) => {
    const text = validWorkflow.replace("on:\n  pull_request:\n", trigger);
    expect(workflowProblems(text)).toEqual([
      "is triggered by `pull_request_target`",
    ]);
  });

  test("the administrator's credential of the database fails", () => {
    const text = validWorkflow.replace(
      "      - run: pnpm test\n",
      "      - run: pnpm db:roles part-1\n        env:\n          DATABASE_ADMIN_URL: ${{ secrets.DATABASE_ADMIN_URL }}\n",
    );
    expect(workflowProblems(text)).toEqual([
      "takes the database administrator's credential",
    ]);
  });

  test.each([
    "pnpm db:bootstrap-admin --email a@example.test",
    "node scripts/db-bootstrap-admin.mts",
  ])("the bootstrap of the first admin (%s) fails", (command) => {
    const text = validWorkflow.replace("pnpm test", command);
    expect(workflowProblems(text)).toEqual([
      "runs the bootstrap of the first admin",
    ]);
  });

  test("a comment that names the credential or the bootstrap does not fail", () => {
    const text = validWorkflow.replace(
      "      - run: pnpm test\n",
      "      # never DATABASE_ADMIN_URL, never db:bootstrap-admin\n      - run: pnpm test\n",
    );
    expect(workflowProblems(text)).toEqual([]);
  });
});

const workflowFiles = readdirSync(workflowsFolder).filter((name) =>
  /\.ya?ml$/.test(name),
);

describe("the workflows of the repository (B6.9, SEG-3, SEG-4)", () => {
  test("there is at least one workflow to check", () => {
    expect(workflowFiles).toContain("ci.yml");
  });

  test.each(workflowFiles)("%s keeps every rule", (name) => {
    expect(
      workflowProblems(readFileSync(resolve(workflowsFolder, name), "utf8")),
    ).toEqual([]);
  });
});

// B6.6 and B6.7: the CI scans the commits for secrets and the dependencies
// for known vulnerabilities, in the job the ruleset requires (`ci`), so a
// secret or a high vulnerability stops the merge.
describe("the CI supply-chain steps (B6.6, B6.7)", () => {
  const ci = parse(
    readFileSync(resolve(workflowsFolder, "ci.yml"), "utf8"),
  ) as Workflow;
  const steps = ci.jobs?.ci?.steps ?? [];

  test("runs gitleaks on the pull requests and on the pushes to main", () => {
    expect(
      steps.some((step) => step.uses?.startsWith("gitleaks/gitleaks-action@")),
    ).toBe(true);
    expect(Object.keys(ci.on as object).toSorted()).toEqual([
      "pull_request",
      "push",
    ]);
  });

  test("runs `pnpm audit` with the cutoff at high, on every dependency", () => {
    const audit = steps.find((step) => step.run?.startsWith("pnpm audit"));
    expect(audit?.run).toBe("pnpm audit --audit-level high");
  });
});
