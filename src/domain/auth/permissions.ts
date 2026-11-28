// The capabilities of section 4 of the requirements (Permissão, GLOSSARY.md),
// checked on the server. Each is a `resource:action` key granted to a staff
// role; the account with no staff role (user) holds none.
export type Capability =
  | "course:create"
  | "course:update:own"
  | "course:publish"
  | "course:review"
  | "taxonomy:manage"
  | "user:manage";

// The map of role to capabilities, the one table of section 4 (A4.1). Creating
// and editing one's own courses, which takes them to review, is both roles';
// approving, reviewing, the taxonomy and the team are the admin's alone.
const grants = new Map<string, readonly Capability[]>([
  ["instructor", ["course:create", "course:update:own"]],
  [
    "admin",
    [
      "course:create",
      "course:update:own",
      "course:publish",
      "course:review",
      "taxonomy:manage",
      "user:manage",
    ],
  ],
]);

// Whether an account with these roles is a staff account (Conta de equipe):
// at least one of its roles is one the table grants capabilities to.
export function isStaff(roles: readonly string[]) {
  return roles.some((role) => grants.has(role));
}

// Whether an account with these roles holds the capability: any of its roles
// grants it, so an account with both holds the union. A role or a capability
// the table does not know grants nothing (RBAC.md).
export function can(
  actor: { roles: readonly string[] },
  capability: Capability,
) {
  return actor.roles.some(
    (role) => grants.get(role)?.includes(capability) ?? false,
  );
}
