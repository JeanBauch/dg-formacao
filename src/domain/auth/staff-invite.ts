import "@/domain/zod-jitless";
import { z } from "zod";
import { type StaffRoleField, staffRoleField, staffRoles } from "./roles";
import { userName } from "./sign-up";

// The e-mail of a user as Better Auth keeps it: a valid address, in lower
// case, the form its sign-up stores and its sign-in looks up.
const userEmail = z.email().transform((email) => email.toLowerCase());

const staffRole = z.enum(staffRoles);

// What an admin sends to invite someone to the staff (Convite, A4.2): the
// person's name, their e-mail and at least one staff role.
const staffInviteRequest = z.object({
  name: userName,
  email: userEmail,
  roles: z.tuple([staffRole], staffRole),
});

// An invite once validated: the user's name, its e-mail as stored and its
// role field, one that `staffRoleField` makes. It is one type per role field,
// so a check of the field narrows the invite: the bootstrap writes only the
// admin's.
export type StaffInvite = {
  [Field in StaffRoleField]: { name: string; email: string; roleField: Field };
}[StaffRoleField];

// The invite a request asks for, or null when the request is invalid.
export function staffInvite(request: unknown): StaffInvite | null {
  const result = staffInviteRequest.safeParse(request);
  if (!result.success) return null;
  const { name, email, roles } = result.data;
  return { name, email, roleField: staffRoleField(roles) };
}
