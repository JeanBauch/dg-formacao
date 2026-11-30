"use client";

import { passwordResetPagePath } from "@/domain/auth";
import { answerOf, authClient } from "./auth-client";
import { EmailLinkForm } from "./email-link-form";
import { texts } from "./texts";
import { useEmailLinkForm } from "./use-email-link-form";

// Asks Better Auth for a password reset's link, which takes its person to
// "Redefinir senha". The server refuses a request without that destination.
async function requestReset(email: string) {
  const { error } = await answerOf(
    authClient.requestPasswordReset({
      email,
      redirectTo: passwordResetPagePath,
    }),
  );
  return error;
}

// The form of "Esqueci minha senha": the e-mail the reset's link goes to. The
// status says the request was taken, in words that are the same with or
// without an account.
export function ForgotPasswordForm() {
  const form = useEmailLinkForm(requestReset, texts.forgotPassword.sent);
  return <EmailLinkForm form={form} labels={texts.forgotPassword} />;
}
