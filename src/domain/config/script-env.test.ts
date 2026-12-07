// @vitest-environment node
import { describe, expect, test } from "vitest";
import { drizzleKitConnects, parseScriptEnv } from "./script-env";

// Seam 3 (B7.8): each database script's own variables, from a plain object.
// The seed and the bootstrap read the app's variables, which env.ts validates.
const rolesPart1 = {
  DATABASE_ADMIN_URL:
    "postgresql://fake_admin:fake_admin_pass@localhost:5432/fake_db",
  DATABASE_APP_PASSWORD: "fake-app-pass",
  DATABASE_MIGRATIONS_PASSWORD: "fake-migrations-pass",
  DATABASE_READONLY_PASSWORD: "fake-readonly-pass",
};

const migrationsRole = {
  DATABASE_URL_DIRECT:
    "postgresql://fake_migrations:fake_migrations_pass@localhost:5432/fake_db",
};

function messageOf(run: () => unknown) {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("expected the configuration to be invalid");
}

const everyValue = [
  ...Object.values(rolesPart1),
  ...Object.values(migrationsRole),
];

function printsNoValue(message: string) {
  for (const value of everyValue) {
    expect(message).not.toContain(value);
  }
  expect(message).not.toContain("fake_");
}

describe("part 1 of the roles script", () => {
  test("reads the administrator's URL and the three roles' passwords", () => {
    expect(parseScriptEnv("roles part-1", rolesPart1)).toEqual(rolesPart1);
  });

  test.each(Object.keys(rolesPart1))(
    "without %s, absent or empty, fails by that name, with no value printed",
    (name) => {
      const absent: Record<string, string | undefined> = { ...rolesPart1 };
      delete absent[name];

      for (const source of [absent, { ...rolesPart1, [name]: "" }]) {
        const message = messageOf(() => parseScriptEnv("roles part-1", source));

        expect(message).toContain("roles part-1");
        expect(message).toContain(name);
        printsNoValue(message);
      }
    },
  );

  test("with an administrator's URL that is not a Postgres one, fails by that name, with no value printed", () => {
    const message = messageOf(() =>
      parseScriptEnv("roles part-1", {
        ...rolesPart1,
        DATABASE_ADMIN_URL: "https://fake_admin:fake_admin_pass@localhost",
      }),
    );

    expect(message).toContain("DATABASE_ADMIN_URL");
    printsNoValue(message);
  });

  test("names every missing variable in the same message, one per line", () => {
    const lines = messageOf(() => parseScriptEnv("roles part-1", {})).split(
      "\n",
    );

    expect(lines.slice(1).map((line) => line.split(":")[0])).toEqual([
      "- DATABASE_ADMIN_URL",
      "- DATABASE_APP_PASSWORD",
      "- DATABASE_MIGRATIONS_PASSWORD",
      "- DATABASE_READONLY_PASSWORD",
    ]);
  });
});

describe.each(["roles part-2", "migrations"] as const)("%s", (script) => {
  test("reads the migrations role's URL", () => {
    expect(parseScriptEnv(script, migrationsRole)).toEqual(migrationsRole);
  });

  test.each([
    ["absent", undefined],
    ["empty", ""],
    ["not a URL", "fake_migrations:fake_migrations_pass@localhost"],
  ])(
    "with DATABASE_URL_DIRECT %s, fails by that name, with no value printed",
    (_, value) => {
      const message = messageOf(() =>
        parseScriptEnv(script, { DATABASE_URL_DIRECT: value }),
      );

      expect(message).toContain(script);
      expect(message).toContain("DATABASE_URL_DIRECT");
      printsNoValue(message);
    },
  );
});

// B7.8: drizzle-kit loads its configuration for every command, and only the
// commands that connect ask for the migrations role's URL. The arguments are
// drizzle-kit's, as the technician types them.
describe("the drizzle-kit commands that connect", () => {
  test.each([["migrate"], ["push"], ["pull"], ["introspect"], ["studio"]])(
    "%s connects",
    (command) => {
      expect(drizzleKitConnects([command])).toBe(true);
    },
  );

  test.each([["generate"], ["check"], ["up"], ["export"], ["drop"]])(
    "%s never connects",
    (command) => {
      expect(drizzleKitConnects([command])).toBe(false);
    },
  );

  test("a command after an option is still the command", () => {
    expect(
      drizzleKitConnects(["--config", "drizzle.config.ts", "generate"]),
    ).toBe(false);
    expect(drizzleKitConnects(["--config=drizzle.config.ts", "drop"])).toBe(
      false,
    );
    expect(
      drizzleKitConnects(["--config", "drizzle.config.ts", "migrate"]),
    ).toBe(true);
  });
});
