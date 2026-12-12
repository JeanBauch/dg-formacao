// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { rolePasswords } from "@/test/db/test-database";
import { envVariableNames, parseEnv } from "./env";
import { parseScriptEnv, scriptVariableNames } from "./script-env";

// A1.7: the inventory is .env.example, the only versioned environment file.
// Seam 7 (B7.8): it has two sections, the app's variables and the database
// scripts' own, each opened by a heading line.
const inventoryPath = resolve(import.meta.dirname, "../../../.env.example");

const sectionHeading = /^# === (.+) ===$/;

// The variables of each section, by the section's heading.
function parseInventory(text: string) {
  const sections: Record<string, Record<string, string>> = {};
  let section: Record<string, string> | undefined;
  for (const line of text.split(/\r?\n/)) {
    const heading = sectionHeading.exec(line);
    if (heading) {
      section = sections[heading[1]] = {};
      continue;
    }
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;

    const separator = line.indexOf("=");
    if (separator === -1) {
      throw new Error(`Malformed inventory line (no "="): ${line}`);
    }
    if (!section) {
      throw new Error(`Inventory line before any section: ${line}`);
    }
    section[line.slice(0, separator)] = line.slice(separator + 1);
  }
  return sections;
}

function readInventory() {
  const sections = parseInventory(readFileSync(inventoryPath, "utf8"));
  expect(Object.keys(sections)).toEqual(["Application", "Database scripts"]);
  return { app: sections.Application, scripts: sections["Database scripts"] };
}

describe("the inventory parser", () => {
  test("reads KEY=value lines by section and skips comments and blank lines", () => {
    expect(
      parseInventory(
        "# === One ===\n# note\n\nA=1\r\nB=\n# === Two ===\nC=x=y\n",
      ),
    ).toEqual({ One: { A: "1", B: "" }, Two: { C: "x=y" } });
  });

  test("rejects a line without an equals sign instead of truncating its name", () => {
    expect(() => parseInventory("# === One ===\nFOO\n")).toThrow(/FOO/);
  });

  test("rejects a variable before any section", () => {
    expect(() => parseInventory("FOO=1\n# === One ===\n")).toThrow(/FOO/);
  });
});

describe("the environment inventory (A1.7)", () => {
  test("every variable of the schema is in the app's section, and every item of that section is in the schema", () => {
    expect(Object.keys(readInventory().app).sort()).toEqual(
      [...envVariableNames].sort(),
    );
  });

  // B7.8: the seed and the bootstrap read the app's variables, which the
  // app's section lists.
  test("every variable a database script asks for is in the scripts' section, and every item of that section is in some script", () => {
    expect(Object.keys(readInventory().scripts).sort()).toEqual(
      [...scriptVariableNames].sort(),
    );
  });

  test("the inventory holds only local, fictitious values and is itself a valid local configuration", () => {
    const { app, scripts } = readInventory();
    const isLocal = (value: string) =>
      ["localhost", "127.0.0.1"].includes(new URL(value).hostname);

    // A1.7: every value is empty or a fictitious local one, and no secret
    // variable has a value. A variable absent from this list is unknown, so it
    // fails until a ticket that adds it says what its local value may be. The
    // roles' passwords are the local container's fictitious ones.
    const allowedLocalValue: Record<string, (value: string) => boolean> = {
      APP_ENV: (value) => value === "local",
      SIGNUP_ENABLED: (value) => value === "true",
      MAILER_ADAPTER: (value) => value === "file",
      RESEND_API_KEY: (value) => value === "",
      MAILER_FROM: (value) => value === "",
      SECURITY_EVENTS_DAILY_CAP: (value) => value === "1000",
      SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET: (value) => value === "",
      VERCEL: (value) => value === "",
      VERCEL_ENV: (value) => value === "",
      VERCEL_URL: (value) => value === "",
      VERCEL_BRANCH_URL: (value) => value === "",
      VERCEL_GIT_COMMIT_SHA: (value) => value === "",
      OTEL_EXPORTER_OTLP_ENDPOINT: (value) => value === "",
      OTEL_EXPORTER_OTLP_LOGS_HEADERS: (value) => value === "",
      OTEL_EXPORTER_OTLP_TRACES_HEADERS: (value) => value === "",
      SENTRY_DSN: (value) => value === "",
      DATABASE_URL: isLocal,
      BETTER_AUTH_URL: (value) =>
        value === "" || new URL(value).hostname === "localhost",
      BETTER_AUTH_SECRET: (value) => value === "",
      CRON_SECRET: (value) => value === "",
      DAILY_JOB_HEARTBEAT_URL: (value) => value === "",
      DATABASE_CA_CERT: (value) => value === "",
      DATABASE_ADMIN_URL: isLocal,
      DATABASE_URL_DIRECT: isLocal,
      DATABASE_APP_PASSWORD: (value) => value === rolePasswords.app,
      DATABASE_MIGRATIONS_PASSWORD: (value) =>
        value === rolePasswords.migrations,
      DATABASE_READONLY_PASSWORD: (value) => value === rolePasswords.readonly,
    };
    for (const [name, value] of Object.entries({ ...app, ...scripts })) {
      expect(
        allowedLocalValue[name]?.(value),
        `${name} must be a known variable with a local or fictitious value`,
      ).toBe(true);
    }

    expect(parseEnv(app)).toMatchObject({
      APP_ENV: "local",
      SIGNUP_ENABLED: true,
      MAILER_ADAPTER: "file",
      SECURITY_EVENTS_DAILY_CAP: 1000,
      SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET: 10,
    });
    for (const script of [
      "roles part-1",
      "roles part-2",
      "migrations",
    ] as const) {
      expect(() => parseScriptEnv(script, scripts)).not.toThrow();
    }
  });
});
