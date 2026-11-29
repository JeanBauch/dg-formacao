// The roles of an account, as the admin plugin keeps them in the user's role
// field: one value, or several separated by commas. An account with no staff
// role has the plugin's default, user.
export function rolesOf(role: string | null | undefined) {
  return (role ?? "")
    .split(",")
    .map((one) => one.trim())
    .filter((one) => one !== "");
}

// The staff roles (Papel, GLOSSARY.md), in the order the role field lists
// them.
export const staffRoles = ["instructor", "admin"] as const;

export type StaffRole = (typeof staffRoles)[number];

// The role fields `staffRoleField` makes: one staff role, or both in the order
// above.
export type StaffRoleField = "instructor" | "admin" | "instructor,admin";

// The role field of a staff account with these roles, at least one: each
// once, in the order above, comma-separated with no space. The admin plugin
// splits the field at the commas without trimming, so a space would hide the
// second role from its permission check (U4).
export function staffRoleField(
  roles: readonly [StaffRole, ...StaffRole[]],
): StaffRoleField {
  // With at least one role, the roles kept, in the order above, are one of
  // the fields of that type.
  return staffRoles
    .filter((role) => roles.includes(role))
    .join(",") as StaffRoleField;
}
