import "server-only";
import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/admin/access";

// The admin plugin's own permissions: its statements govern its operations on
// accounts and sessions, such as the suspension (R4), which the server calls
// behind the staff gate. They are not the app's capabilities, which the
// permission function of the domain decides (A4.1).
const ac = createAccessControl(defaultStatements);

// The roles the plugin knows, by the names the role field keeps (Papel,
// GLOSSARY.md). The admin holds every statement but impersonation: nobody
// acts as a student, and many students are minors (A4.12). The instructor,
// like the account with no staff role, holds none: managing the accounts and
// their sessions is the admin's (section 4).
const roles = {
  user: ac.newRole({ user: [], session: [] }),
  instructor: ac.newRole({ user: [], session: [] }),
  admin: ac.newRole({
    user: defaultStatements.user.filter(
      (action) => action !== "impersonate" && action !== "impersonate-admins",
    ),
    session: [...defaultStatements.session],
  }),
};

// What the admin plugin is configured with. Its check reads every role of a
// role field that keeps several, comma-separated (A4.8, U4).
export const adminAccess = { ac, roles, defaultRole: "user" };
