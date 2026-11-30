"use client";

import { EmailLinkForm } from "./email-link-form";
import { requestReset } from "./request-reset";
import { texts } from "./texts";
import { useEmailLinkForm } from "./use-email-link-form";

// The form of "Esqueci minha senha": the e-mail the reset's link goes to. The
// status says the request was taken, in words that are the same with or
// without an account.
export function ForgotPasswordForm() {
  const form = useEmailLinkForm(requestReset, texts.forgotPassword.sent);
  return <EmailLinkForm form={form} labels={texts.forgotPassword} />;
}
