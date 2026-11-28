import { describe, expect, test } from "vitest";
import { type Capability, can, rolesOf } from "@/domain/auth";

// Section 4 of the requirements, row by row: each of its six capabilities, and
// whether the instructor, the admin and an account with both roles hold it.
// "Criar e editar cursos próprios" gives create and update:own to both roles;
// approving, reviewing, the taxonomy and the team are the admin's alone.
const matrix: [Capability, boolean, boolean, boolean][] = [
  // capability, instructor, admin, both
  ["course:create", true, true, true],
  ["course:update:own", true, true, true],
  ["course:publish", false, true, true],
  ["course:review", false, true, true],
  ["taxonomy:manage", false, true, true],
  ["user:manage", false, true, true],
];

const capabilities = matrix.map(([capability]) => capability);

// Seam 3: the permission function, a pure function of the roles an account
// holds, tested as a matrix of role × capability (A4.1).
describe("the permission function (A4.1)", () => {
  test.each(matrix)("gives the instructor %s: %s", (capability, instructor) => {
    expect(can({ roles: ["instructor"] }, capability)).toBe(instructor);
  });

  test.each(matrix)("gives the admin %s: %s", (capability, _, admin) => {
    expect(can({ roles: ["admin"] }, capability)).toBe(admin);
  });

  // The role field keeps both roles comma-separated, in either order (A4.8).
  describe.each(["instructor,admin", "admin,instructor"])(
    "gives an account whose role field is %s the union of both roles",
    (roleField) => {
      test.each(matrix)("%s: %s", (capability, _, __, both) => {
        expect(can({ roles: rolesOf(roleField) }, capability)).toBe(both);
      });
    },
  );

  test.each(capabilities)(
    "refuses %s to the account with no staff role (user)",
    (capability) => {
      expect(can({ roles: ["user"] }, capability)).toBe(false);
    },
  );

  // A role the matrix does not know, among them names every object carries.
  test.each(["editor", "Admin", "constructor", "__proto__"])(
    "refuses every capability to the unknown role %s",
    (role) => {
      for (const capability of capabilities) {
        expect(can({ roles: [role] }, capability)).toBe(false);
      }
    },
  );

  test("refuses every capability to an account with no role at all", () => {
    for (const capability of capabilities) {
      expect(can({ roles: [] }, capability)).toBe(false);
    }
  });

  // The types rule an unknown capability out, but a value from outside the
  // code, or a cast, can still bring one.
  test.each(["course:delete", "user:manage:all", "", "constructor"])(
    "refuses the unknown capability %j even to an account with both roles",
    (capability) => {
      expect(
        can({ roles: ["instructor", "admin"] }, capability as Capability),
      ).toBe(false);
    },
  );
});
