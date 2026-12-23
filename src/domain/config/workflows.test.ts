// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

// Seam 7 of the spec B: a test reads the repository's workflows and checks
// the rules they must keep (B6.9, SEG-3, SEG-4), the ones to come from the
// specs B2, B3 and B5 included. It runs in CI with the rest.
const workflowsFolder = resolve(
  import.meta.dirname,
  "../../../.github/workflows",
);

type Step = {
  uses?: string;
  run?: string;
  if?: unknown;
  "continue-on-error"?: unknown;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
};

type Workflow = {
  on?: unknown;
  permissions?: unknown;
  concurrency?: { "cancel-in-progress"?: unknown };
  // A job has steps, or calls a reusable workflow with its own `uses`.
  jobs?: Record<string, Job>;
};

type Job = {
  uses?: string;
  steps?: Step[];
  needs?: unknown;
  if?: unknown;
  "continue-on-error"?: unknown;
  "timeout-minutes"?: unknown;
  permissions?: unknown;
  services?: Record<string, { image?: unknown }>;
};

// Whether the `bash` the PATH resolves runs a script and passes it the
// environment, as the runner's does: asked once, so a test that executes a
// workflow's script does not depend on which `bash` comes first.
function hasPosixBash(): boolean {
  const probe = spawnSync(
    "bash",
    ["--noprofile", "--norc", "-c", 'echo "$BASH_PROBE"'],
    { env: { ...process.env, BASH_PROBE: "ok" }, encoding: "utf8" },
  );
  return probe.status === 0 && probe.stdout.trim() === "ok";
}

// The events that trigger the workflow: `on` is one event, a list or a map
// of events.
function eventNames(workflow: Workflow): unknown[] {
  const events = workflow.on;
  if (typeof events === "string") return [events];
  if (Array.isArray(events)) return events;
  return typeof events === "object" && events !== null
    ? Object.keys(events)
    : [];
}

// Every `uses` of the workflow, the jobs' and the steps', in the order they
// are written.
function actionReferences(workflow: Workflow) {
  return Object.values(workflow.jobs ?? {}).flatMap((job) => [
    ...(job.uses === undefined ? [] : [job.uses]),
    ...(job.steps ?? []).flatMap((step) =>
      step.uses === undefined ? [] : [step.uses],
    ),
  ]);
}

// The lines of the raw text that hold `uses:` with this reference, in order,
// each with the tag of its comment. The parser drops comments, so the tag is
// read from the raw text; everything else the rules read from the parsed YAML.
function usesLines(lines: string[], reference: string) {
  const escaped = reference.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const usesLine = new RegExp(
    `^[^#]*\\buses:\\s*["']?${escaped}["']?((?:[\\s,}].*)?)$`,
  );
  return lines.flatMap((line) => {
    const afterReference = usesLine.exec(line)?.[1];
    if (afterReference === undefined) return [];
    return [{ tag: /\s#\s*(\S.*?)\s*$/.exec(afterReference)?.[1] }];
  });
}

// Every key and every value of the parsed workflow, as text: what the
// workflow does, without its comments, which the parser drops.
function parsedStrings(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(parsedStrings);
  if (typeof node === "object" && node !== null) {
    return Object.entries(node).flatMap(([key, value]) => [
      key,
      ...parsedStrings(value),
    ]);
  }
  return node === null || node === undefined ? [] : [String(node)];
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
  if (eventNames(workflow).includes("pull_request_target")) {
    problems.push("is triggered by `pull_request_target`");
  }

  // B6.9: an action by the commit of its tag, written in full, with the tag
  // in a comment; a tag can move, a commit cannot. A local action, from the
  // repository itself, needs no pin.
  const lines = text.split(/\r?\n/);
  const seen = new Map<string, number>();
  for (const reference of actionReferences(workflow)) {
    if (reference.startsWith("./")) continue;
    const version = reference.split("@")[1] ?? "";
    if (!fullSha.test(version)) {
      problems.push(
        `uses \`${reference}\` by tag, not by the full commit SHA of 40 characters`,
      );
      continue;
    }
    const occurrence = seen.get(reference) ?? 0;
    seen.set(reference, occurrence + 1);
    const placed = usesLines(lines, reference);
    if (occurrence >= placed.length) {
      problems.push(
        `pins \`${reference}\` in a form the check cannot find in the text`,
      );
    } else if (placed[occurrence].tag === undefined) {
      problems.push(`pins \`${reference}\` without its tag in a comment`);
    }
  }

  // SEG-3: the administrator's credential of the database (B1.11) and the
  // bootstrap of the first admin (A4.20) never reach a pipeline.
  const values = parsedStrings(workflow);
  if (values.some((value) => value.includes("DATABASE_ADMIN_URL"))) {
    problems.push("takes the database administrator's credential");
  }
  if (values.some((value) => /db[:-]bootstrap-admin/.test(value))) {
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

  test.each([
    ["with a trailing space", "      - uses: actions/checkout@v4 \n"],
    ["in a flow mapping", "      - { uses: actions/checkout@v4 }\n"],
  ])("an action by tag written %s fails", (_, step) => {
    const text = validWorkflow.replace(
      "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7\n",
      step,
    );
    expect(workflowProblems(text)).toEqual([
      "uses `actions/checkout@v4` by tag, not by the full commit SHA of 40 characters",
    ]);
  });

  test("an action by tag in a workflow with CRLF line endings fails", () => {
    const text = validWorkflow
      .replace(
        "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7",
        "actions/checkout@v4",
      )
      .replaceAll("\n", "\r\n");
    expect(workflowProblems(text)).toEqual([
      "uses `actions/checkout@v4` by tag, not by the full commit SHA of 40 characters",
    ]);
  });

  test("a valid workflow with CRLF line endings has no problem", () => {
    expect(workflowProblems(validWorkflow.replaceAll("\n", "\r\n"))).toEqual(
      [],
    );
  });

  test("a reusable workflow called by tag fails", () => {
    const text = validWorkflow.replace(
      "jobs:\n",
      "jobs:\n  shared:\n    uses: org/repo/.github/workflows/build.yml@v1\n",
    );
    expect(workflowProblems(text)).toEqual([
      "uses `org/repo/.github/workflows/build.yml@v1` by tag, not by the full commit SHA of 40 characters",
    ]);
  });

  test("a pinned action the check cannot find in the text fails", () => {
    const text = validWorkflow.replace(
      "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7\n",
      "      - uses: >-\n          actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1\n",
    );
    expect(workflowProblems(text)).toEqual([
      "pins `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` in a form the check cannot find in the text",
    ]);
  });

  test("the second use of an action without its tag in a comment fails", () => {
    const text = validWorkflow.replace(
      "      - run: pnpm test\n",
      "      - run: pnpm test\n      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1\n",
    );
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

  test.each([
    [
      'echo "deploy #1" && pnpm db:bootstrap-admin',
      "runs the bootstrap of the first admin",
    ],
    [
      'echo "step #2" && psql "$DATABASE_ADMIN_URL"',
      "takes the database administrator's credential",
    ],
  ])("a `#` in a command does not hide it (%s)", (command, problem) => {
    const text = validWorkflow.replace(
      "      - run: pnpm test\n",
      `      - run: |\n          ${command}\n`,
    );
    expect(workflowProblems(text)).toEqual([problem]);
  });

  test("the credential's name as an `env` key fails", () => {
    const text = validWorkflow.replace(
      "      - run: pnpm test\n",
      "      - run: pnpm test\n        env:\n          DATABASE_ADMIN_URL: ${{ secrets.DB }}\n",
    );
    expect(workflowProblems(text)).toEqual([
      "takes the database administrator's credential",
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

// B3.10: every push to main builds the Docker image and smoke tests it, beside
// the pipeline, so leaving Vercel stays possible (ADR-009).
describe("the CI Docker image job (B3.10)", () => {
  const ci = parse(
    readFileSync(resolve(workflowsFolder, "ci.yml"), "utf8"),
  ) as Workflow;
  const docker = ci.jobs?.docker;
  const steps = docker?.steps ?? [];
  const stepRunning = (command: RegExp) =>
    steps.findIndex((step) => command.test(step.run ?? ""));
  const prepare = stepRunning(/\bnode scripts\/smoke-database\.mts\b/);
  const build = stepRunning(/\bdocker build\b/);
  const start = stepRunning(/\bdocker run\b/);

  test("runs on the pushes to main, beside the `ci` job, not after it, for 15 minutes at most", () => {
    expect(ci.on).toMatchObject({ push: { branches: ["main"] } });
    expect(docker).toBeDefined();
    expect(docker?.needs).toBeUndefined();
    expect(docker?.if).toBeUndefined();
    expect(docker?.["continue-on-error"]).toBeUndefined();
    expect(docker?.["timeout-minutes"]).toBe(15);
  });

  test("prepares a database in a Postgres 17 service, then builds the image and starts it", () => {
    expect(docker?.services?.postgres?.image).toBe("postgres:17");
    expect(prepare).toBeGreaterThan(-1);
    expect(build).toBeGreaterThan(prepare);
    expect(start).toBeGreaterThan(build);
  });

  test("starts the container with APP_ENV=ci, as the application role on the prepared database", () => {
    const command = steps[start]?.run ?? "";
    expect(command).toContain("--env APP_ENV=ci");
    expect(command).toContain(
      "--env DATABASE_URL=postgresql://dg_app:dg_app@host.docker.internal:5432/dg_formacao_smoke",
    );
    // The fictitious values are all it takes: no secret of the repository.
    expect(parsedStrings(docker).join("\n")).not.toContain("secrets.");
  });

  // A command or action that sends an image to a registry, or logs in to one:
  // a push or a login on a line of docker's (its CLI, compose, the actions),
  // or buildx's options that push, on a line of their own too.
  const publishing =
    /\bdocker(-compose)?\b.*\b(push|login)\b|--push\b|\bpush=true\b|type=registry/;

  test("publishes the image to no registry", () => {
    // Without a permission of its own, the job's token only reads.
    expect(docker?.permissions).toBeUndefined();
    expect(parsedStrings(docker).join("\n")).not.toMatch(publishing);
  });

  test.each([
    "docker push dg-formacao",
    "docker image push dg-formacao",
    "docker manifest push ghcr.io/x/y",
    "docker compose push",
    "docker-compose push",
    "docker buildx build --push .",
    "docker buildx build --output type=registry,name=ghcr.io/x/y .",
    "docker buildx build --output type=image,name=ghcr.io/x/y,push=true .",
    "docker buildx bake --set *.output=type=image,push=true",
    "docker login ghcr.io",
    "docker/login-action@0123456789abcdef0123456789abcdef01234567",
    "docker/build-push-action@0123456789abcdef0123456789abcdef01234567",
  ])("a step running `%s` would count as publishing it", (command) => {
    expect(command).toMatch(publishing);
  });

  const smoke = steps[stepRunning(/\bcurl\b/)]?.run ?? "";

  // The smoke test's script run as the runner runs it, with `curl`, `docker`
  // and `sleep` replaced: the health check and the home answer these statuses,
  // once the server has refused the connection this many times. `000` is what
  // curl writes when nothing answers.
  function smokeTest({ health = "200", home = "200", refused = 0 }) {
    const folder = mkdtempSync(join(tmpdir(), "smoke-"));
    try {
      const fakes = `
        curl() {
          local url
          for url; do case "$url" in http://*) break ;; esac; done
          echo "curl $url" >&2
          echo "$url" >> "$CALLS"
          if [ "$(wc -l < "$CALLS")" -le "$REFUSED" ]; then
            printf 000
            return 7
          fi
          case "$url" in
            http://127.0.0.1:3000/api/health) printf '%s' "$HEALTH" ;;
            http://127.0.0.1:3000/) printf '%s' "$HOME_PAGE" ;;
            *) printf 404 ;;
          esac
        }
        docker() { echo "docker $*"; }
        sleep() { echo "sleep $*" >&2; }
      `;
      const run = spawnSync(
        "bash",
        ["--noprofile", "--norc", "-e", "-c", `${fakes}\n${smoke}`],
        {
          env: {
            ...process.env,
            // A relative path, which every bash reads.
            CALLS: "calls",
            REFUSED: String(refused),
            HEALTH: health,
            HOME_PAGE: home,
          },
          cwd: folder,
          encoding: "utf8",
        },
      );
      return {
        status: run.status,
        printsTheContainerLog: run.stdout.includes(
          "docker logs dg-formacao-smoke",
        ),
        attempts: run.stderr.match(/^curl .*\/api\/health$/gm)?.length ?? 0,
        pauses: run.stderr.match(/^sleep .*$/gm) ?? [],
      };
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }

  const skipWithoutBash = test.skipIf(!hasPosixBash());

  skipWithoutBash(
    "the smoke test passes when the health check and the home answer 200, once the server is up (skipped without a working POSIX bash on the PATH)",
    () => {
      expect(smokeTest({})).toMatchObject({
        status: 0,
        printsTheContainerLog: false,
        attempts: 1,
      });
      expect(smokeTest({ refused: 3 })).toMatchObject({
        status: 0,
        attempts: 4,
      });
    },
  );

  // A redirect is not the page answering: curl does not follow it.
  skipWithoutBash.each([
    ["503", "200"],
    ["307", "200"],
    ["200", "307"],
    ["200", "500"],
  ])(
    "the smoke test fails, printing the container's log, when the health check answers %s and the home %s",
    (health, home) => {
      const run = smokeTest({ health, home });
      expect(run.status).toBe(1);
      expect(run.printsTheContainerLog).toBe(true);
      expect(smoke).not.toMatch(/--location\b|\s-[a-zA-Z]*L\b/);
    },
  );

  skipWithoutBash(
    "the smoke test gives up after 30 attempts, 2 s apart, when nothing answers",
    () => {
      const run = smokeTest({ refused: 1000 });
      expect(run.status).toBe(1);
      expect(run.printsTheContainerLog).toBe(true);
      expect(run.attempts).toBe(30);
      expect(new Set(run.pauses)).toEqual(new Set(["sleep 2"]));
    },
  );
});

// B6.6 and B6.7: the CI scans the commits for secrets and the dependencies
// for known vulnerabilities, in the job the ruleset requires (`ci`), so a
// secret or a high vulnerability stops the merge.
describe("the CI supply-chain steps (B6.6, B6.7)", () => {
  const ci = parse(
    readFileSync(resolve(workflowsFolder, "ci.yml"), "utf8"),
  ) as Workflow;
  const steps = ci.jobs?.ci?.steps ?? [];
  const checkout = steps.find((step) =>
    step.uses?.startsWith("actions/checkout@"),
  );
  const gitleaks = steps.find((step) =>
    step.uses?.startsWith("gitleaks/gitleaks-action@"),
  );
  const guard = steps.find((step) =>
    Object.values(step.env ?? {}).includes(
      "${{ github.event.pull_request.commits }}",
    ),
  );
  const audit = steps.find((step) => step.run?.startsWith("pnpm audit"));

  test("runs on the pull requests and on the pushes to main", () => {
    expect(eventNames(ci)).toEqual(
      expect.arrayContaining(["pull_request", "push"]),
    );
    expect(ci.on).toMatchObject({ push: { branches: ["main"] } });
  });

  test("cancels a run superseded by a newer one only on a pull request, so every push to main is scanned", () => {
    expect(ci.concurrency?.["cancel-in-progress"]).toBe(
      "${{ github.event_name == 'pull_request' }}",
    );
  });

  test("runs gitleaks after a checkout of the whole history, and a finding fails the job", () => {
    expect(checkout?.with?.["fetch-depth"]).toBe(0);
    expect(gitleaks).toBeDefined();
    expect(steps.indexOf(checkout ?? {})).toBeLessThan(
      steps.indexOf(gitleaks ?? {}),
    );
    expect(gitleaks?.["continue-on-error"]).toBeUndefined();
    expect(gitleaks?.if).toBeUndefined();
  });

  test("gitleaks writes no job summary and uploads no report, which name the commit's author", () => {
    expect(gitleaks?.env).toMatchObject({
      GITLEAKS_ENABLE_SUMMARY: "false",
      GITLEAKS_ENABLE_UPLOAD_ARTIFACT: "false",
    });
  });

  // gitleaks-action reads only the first 30 commits of a pull request.
  test("refuses, before gitleaks and only on a pull request, one with more than 30 commits", () => {
    expect(guard).toBeDefined();
    expect(steps.indexOf(guard ?? {})).toBeLessThan(
      steps.indexOf(gitleaks ?? {}),
    );
    expect(guard?.if).toBe("github.event_name == 'pull_request'");
    // The number reaches the script through `env`, not interpolated in it.
    expect(guard?.run).not.toContain("${{");
  });

  // On Windows the `bash` the PATH resolves may be the WSL stub, which runs
  // no script here or drops the environment; the CI's ubuntu always has one.
  test.skipIf(!hasPosixBash())(
    "the guard's script passes 30 commits and fails 31 (skipped without a working POSIX bash on the PATH)",
    () => {
      const [variable = ""] = Object.keys(guard?.env ?? {});
      const exitCode = (commits: string) =>
        spawnSync(
          "bash",
          ["--noprofile", "--norc", "-eo", "pipefail", "-c", guard?.run ?? ""],
          { env: { ...process.env, [variable]: commits } },
        ).status;
      expect(exitCode("30")).toBe(0);
      expect(exitCode("31")).not.toBe(0);
    },
  );

  test("runs `pnpm audit` with the cutoff at high, on every dependency, and a finding fails the job", () => {
    expect(audit?.run).toBe("pnpm audit --audit-level high");
    expect(audit?.["continue-on-error"]).toBeUndefined();
    expect(audit?.if).toBeUndefined();
  });
});

// C1.7 and C1.10: the E2E runs on the three engines, and the captures it makes
// go up with the run, even when a test fails, for 7 days.
describe("the CI browsers and captures (C1.7, C1.10)", () => {
  const ci = parse(
    readFileSync(resolve(workflowsFolder, "ci.yml"), "utf8"),
  ) as Workflow;
  const steps = ci.jobs?.ci?.steps ?? [];
  const install = steps.find((step) =>
    step.run?.includes("playwright install"),
  );
  const e2e = steps.find((step) => step.run === "pnpm test:e2e");
  const captures = steps.find(
    (step) => step.with?.name === "playwright-captures",
  );

  test("installs Chromium, Firefox and WebKit, before the E2E", () => {
    expect(install?.run?.split(/\s+/)).toEqual(
      expect.arrayContaining(["chromium", "firefox", "webkit"]),
    );
    expect(steps.indexOf(install ?? {})).toBeLessThan(steps.indexOf(e2e ?? {}));
  });

  test("uploads the captures after the E2E, unless the run was cancelled, and keeps them for 7 days", () => {
    expect(captures?.uses).toMatch(/^actions\/upload-artifact@/);
    expect(steps.indexOf(captures ?? {})).toBeGreaterThan(
      steps.indexOf(e2e ?? {}),
    );
    expect(captures?.if).toContain("!cancelled()");
    expect(captures?.if).toContain("steps.e2e.outcome != 'skipped'");
    expect(captures?.with).toMatchObject({
      path: "captures/",
      "retention-days": 7,
      "if-no-files-found": "warn",
    });
  });

  // The captures are for the person who checks the look of a ticket's pull
  // request: only a branch of a ticket (`feat/<ticket>-<slug>`) uploads them.
  // On a push to main `github.head_ref` is empty, so nothing goes up there, nor
  // from any other branch (a documentation branch, Dependabot's).
  test("uploads the captures only from a pull request of a ticket's branch, `feat/`", () => {
    expect(captures?.if).toBe(
      "${{ !cancelled() && steps.e2e.outcome != 'skipped' && startsWith(github.head_ref, 'feat/') }}",
    );
  });
});
