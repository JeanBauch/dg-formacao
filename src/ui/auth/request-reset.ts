"use client";

import { passwordResetPagePath } from "@/domain/auth";
import { answerOf, authClient } from "./auth-client";

// Asks Better Auth for a password reset's link, which takes its person to
// "Redefinir senha". The server refuses a request without that destination.
export async function requestReset(email: string) {
  const { error } = await answerOf(
    authClient.requestPasswordReset({
      email,
      redirectTo: passwordResetPagePath,
    }),
  );
  return error;
}
