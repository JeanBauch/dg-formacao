"use client";

import { EmailLinkForm } from "./email-link-form";
import { requestConfirmation } from "./request-confirmation";
import { texts } from "./texts";
import { useEmailLinkForm } from "./use-email-link-form";

// The form of "Confirmar e-mail": the e-mail another confirmation link goes
// to, as whoever opens a dead link may have no session.
export function RequestConfirmationForm() {
  const form = useEmailLinkForm(requestConfirmation, texts.confirmEmail.sent);
  return <EmailLinkForm form={form} labels={texts.confirmEmail} />;
}
