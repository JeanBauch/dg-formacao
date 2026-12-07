import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { auth } from "@/data/auth";
import { testBaseUrl } from "@/test/base-url";
import { connect, testDatabase } from "@/test/db/test-database";
import { nextTestIp } from "@/test/ip";
import { signedInHolder } from "@/test/request";
import { signedInStaff, staffUser } from "@/test/staff";

// Seam 1: the admin plugin of Better Auth, in the process, over the test
// database. Its permission check is called the way the server calls it, with
// `auth.api`, and over HTTP through the app's handler, from a simulated IP of
// each request's own. The code under test connects as the application role;
// this file cleans up as the migrations role, which owns the tables.
const owner = connect(testDatabase.migrationsUrl);

beforeAll(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events cascade`;
});

afterAll(async () => {
  await owner.end();
});

// The statements of the admin plugin, as its permission check names them.
type Permissions = Record<string, string[]>;

// Whether the plugin's permission check, called by the server, grants these
// statements to this account, read by its id from the database.
async function pluginGrants(userId: string, permissions: Permissions) {
  const { success } = await auth.api.userHasPermission({
    body: { userId, permissions },
  });
  return success;
}

// The admin plugin's statements in Better Auth 1.7.29, and whether the admin
// role holds each one: all of them but impersonation, since nobody acts as a
// student and many students are minors (A4.12, skill auth-identity).
const adminStatements: [string, string, boolean][] = [
  ["user", "create", true],
  ["user", "list", true],
  ["user", "set-role", true],
  ["user", "ban", true],
  ["user", "impersonate", false],
  ["user", "impersonate-admins", false],
  ["user", "delete", true],
  ["user", "set-password", true],
  ["user", "set-email", true],
  ["user", "set-phone", true],
  ["user", "get", true],
  ["user", "update", true],
  ["session", "list", true],
  ["session", "revoke", true],
  ["session", "delete", true],
];

// A statement as `resource:action`, for each action of each resource.
function statementKeys(statements: Record<string, readonly string[]>) {
  return Object.entries(statements)
    .flatMap(([resource, actions]) =>
      actions.map((action) => `${resource}:${action}`),
    )
    .sort();
}

// The admin plugin as the app installs it: the access control and the roles
// its permission check reads.
function installedAdminPlugin() {
  const plugin = auth.options.plugins.find(({ id }) => id === "admin");
  if (plugin?.id !== "admin") throw new Error("The admin plugin is missing");
  return plugin.options;
}

// Deny by default (next-architecture): the admin role holds Better Auth's
// statements but impersonation, so a statement that an upgrade adds or
// renames would reach the admin with no one deciding it. Then this breaks.
describe("the admin plugin's statements, pinned to Better Auth 1.7.29", () => {
  test("are exactly those of the list, and the admin role holds exactly those the list grants it", () => {
    const { ac, roles } = installedAdminPlugin();

    expect(statementKeys(ac.statements)).toEqual(
      adminStatements
        .map(([resource, action]) => `${resource}:${action}`)
        .sort(),
    );
    expect(statementKeys(roles.admin.statements)).toEqual(
      adminStatements
        .filter(([, , granted]) => granted)
        .map(([resource, action]) => `${resource}:${action}`)
        .sort(),
    );
  });
});

describe("the admin plugin's permission check, with its HTTP route disabled (A4.18, U11)", () => {
  test("answers 404 over HTTP, even to an admin's session", async () => {
    const { cookie } = await signedInStaff("admin");

    const response = await auth.handler(
      new Request(`${testBaseUrl}/api/auth/admin/has-permission`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: testBaseUrl,
          "x-forwarded-for": nextTestIp(),
          cookie,
        },
        body: JSON.stringify({ permissions: { user: ["create"] } }),
      }),
    );

    expect(response.status).toBe(404);
  });

  // disabledPaths is checked only by Better Auth's HTTP router, so the call
  // from the server still reaches the check.
  test.each(adminStatements)(
    "still answers the server: the admin role holds %s %s: %s",
    async (resource, action, granted) => {
      const { userId } = await staffUser("admin");

      expect(await pluginGrants(userId, { [resource]: [action] })).toBe(
        granted,
      );
    },
  );
});

describe("the admin plugin's permission check for an account with both staff roles (A4.8, U4)", () => {
  // The plugin keeps several roles comma-separated in the role field, and its
  // check reads every one of them, whichever comes first.
  test.each(["instructor,admin", "admin,instructor"] as const)(
    "honours the admin role of the role field %s, impersonation aside",
    async (roleField) => {
      const { userId } = await staffUser(roleField);

      expect(await pluginGrants(userId, { user: ["create"] })).toBe(true);
      expect(await pluginGrants(userId, { session: ["revoke"] })).toBe(true);
      expect(await pluginGrants(userId, { user: ["impersonate"] })).toBe(false);
    },
  );

  // The instructor role holds none of the plugin's statements: managing the
  // accounts and their sessions is the admin's (section 4).
  test("grants an instructor and a holder none of the plugin's statements", async () => {
    const instructor = await staffUser("instructor");
    const holder = await signedInHolder();

    for (const [resource, action] of adminStatements) {
      expect(
        await pluginGrants(instructor.userId, { [resource]: [action] }),
      ).toBe(false);
      expect(await pluginGrants(holder.userId, { [resource]: [action] })).toBe(
        false,
      );
    }
  });
});
