import { z } from "zod";
import { staffRoleField, staffRoles } from "./roles";
import { accountName } from "./sign-up";

// The e-mail of an account as Better Auth keeps it: a valid address, in lower
// case, the form its sign-up stores and its sign-in looks up.
const accountEmail = z.email().transform((email) => email.toLowerCase());

// What an admin sends to invite someone to the staff (Convite, A4.2): the
// person's name, their e-mail and at least one staff role.
const staffInviteRequest = z.object({
  name: accountName,
  email: accountEmail,
  roles: z.array(z.enum(staffRoles)).min(1),
});

// An invite once validated: the account's name, its e-mail as stored and its
// role field.
export type StaffInvite = { name: string; email: string; roleField: string };

// The invite a request asks for, or null when the request is invalid.
export function staffInvite(request: unknown): StaffInvite | null {
  const result = staffInviteRequest.safeParse(request);
  if (!result.success) return null;
  const { name, email, roles } = result.data;
  return { name, email, roleField: staffRoleField(roles) };
}
