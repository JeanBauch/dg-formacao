import "server-only";
import {
  holderPasswordMinLength,
  isStaff,
  rolesOf,
  staffPasswordMinLength,
} from "@/domain/auth";
import { auth } from "./auth";
import { linkAccount } from "./password-definition";

// What the "Redefinir senha" screen asks of the person who opens a password
// reset's link, the invite's included, by the token Better Auth sends the
// screen: the acceptance, when the account has not given it yet (A4.15), and
// the shortest password the definition takes, 12 characters for a staff
// account (A4.19) and 8 for a holder (RF-AUT-01). Null when the link is not
// valid: expired, used, or no link at all. The token is the person's proof,
// as it is for the definition itself, so no session is read.
export async function passwordResetLink(token: string) {
  const account = await linkAccount(await auth.$context, token);
  if (account === null) return null;
  return {
    acceptanceRequired: !account.accepted,
    passwordMinLength: isStaff(rolesOf(account.role))
      ? staffPasswordMinLength
      : holderPasswordMinLength,
  };
}
