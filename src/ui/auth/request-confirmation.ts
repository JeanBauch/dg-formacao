"use client";

import { emailConfirmationDestination } from "@/domain/auth";
import { answerOf, authClient } from "./auth-client";

// Asks Better Auth for another confirmation link to this e-mail, which takes
// its person to "Confirmar e-mail" (A3.2). With a session, Better Auth takes
// only the session's own e-mail, still not confirmed (A3.3); without one, it
// answers every e-mail alike, and only an account still to confirm gets a
// message.
export async function requestConfirmation(email: string) {
  const { error } = await answerOf(
    authClient.sendVerificationEmail({
      email,
      callbackURL: emailConfirmationDestination,
    }),
  );
  return error;
}
