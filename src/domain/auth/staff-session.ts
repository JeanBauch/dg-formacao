import { isStaff } from "./permissions";

// The longest a staff session lasts, counted from its creation, in place of
// MFA in the MVP (RF-AUT-08, section 9.12.3).
const staffSessionMaxAge = 12 * 60 * 60 * 1000;

// Whether a session must sign in again at this instant (A4.9, A4.10): that of
// a staff account, by the roles it has now, created more than 12 hours ago. A
// renewal moves the session's expiry, never its creation, so it keeps its age,
// with or without "Lembrar de mim".
export function mustSignInAgain(
  session: { roles: readonly string[]; sessionCreatedAt: Date },
  now: Date,
) {
  return (
    isStaff(session.roles) &&
    now.getTime() - session.sessionCreatedAt.getTime() > staffSessionMaxAge
  );
}
