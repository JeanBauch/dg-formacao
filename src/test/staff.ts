import { randomUUID } from "node:crypto";
import { testBaseUrl } from "./base-url";
import { cookiesOf } from "./cookies";
import { nextTestIp } from "./ip";
import { signUp } from "./sign-up";

// The staff roles (Papel, GLOSSARY.md), as the admin plugin keeps them in the
// user's role field.
export type StaffRole = "instructor" | "admin";

// The role field of a staff user: one staff role, or both, comma-separated in
// either order, as the admin plugin keeps several roles (A4.8).
export type StaffRoleField =
  StaffRole | "instructor,admin" | "admin,instructor";

// A password long enough for a staff user: 12 characters or more
// (RF-AUT-08).
export const staffPassword = "senha-da-equipe-1";

// A staff user with this role, one per staff role in the tests (seams 1 and
// 2), and no session. A fictitious person signs up over HTTP, with an e-mail of
// a domain reserved for documentation, so the user has the holder's profile,
// the consents and a password login identity, as an invited person has once
// they have set the password and accepted (A4.2, A4.15). Better Auth's own
// adapter then gives the user the role, which no HTTP route sets (A4.17), and
// ends the session the sign-up opened. Auth is loaded here, not at the top,
// because it loads the session gate, which loads the request helper in place
// of `next/headers`.
export async function staffUser(
  role: StaffRoleField,
  { password = staffPassword }: { password?: string } = {},
) {
  const { auth } = await import("@/data/auth");
  const email = `equipe-${randomUUID()}@example.com`;
  const { userId } = await signUp(email, password);
  const { internalAdapter } = await auth.$context;
  await internalAdapter.updateUser(userId, { role });
  await internalAdapter.deleteUserSessions(userId);
  return { email, userId, password };
}

// A staff user with this role and a session: the staff user of `staffUser`
// signs in over HTTP, from an IP of the sign-in's own, with or without
// "Lembrar de mim", and the cookies the answer sets are the ones the browser
// would send back. A sign-in that Better Auth refuses fails the test.
export async function signedInStaff(
  role: StaffRoleField,
  { rememberMe = false }: { rememberMe?: boolean } = {},
) {
  const { auth } = await import("@/data/auth");
  const staff = await staffUser(role);
  const response = await auth.handler(
    new Request(`${testBaseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: testBaseUrl,
        "x-forwarded-for": nextTestIp(),
      },
      body: JSON.stringify({
        email: staff.email,
        password: staff.password,
        rememberMe,
      }),
    }),
  );
  if (!response.ok) {
    throw new Error(`The staff sign-in failed with ${response.status}`);
  }
  return { ...staff, cookie: cookiesOf(response) };
}
