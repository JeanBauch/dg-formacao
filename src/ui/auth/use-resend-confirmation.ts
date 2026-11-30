"use client";

import { requestConfirmation } from "./request-confirmation";
import { errorMessage, texts } from "./texts";
import { useAuthForm } from "./use-auth-form";

// The ViewModel of "Enviar outro link de confirmação" on the user's page, for
// the e-mail of the session's own user (A3.3): the status says when a link
// went, and is empty while the next request is pending, so each link sent is
// announced.
export function useResendConfirmation(email: string) {
  const form = useAuthForm(() => requestConfirmation(email));
  return {
    status: form.done ? texts.user.resent : "",
    error: form.error && errorMessage(form.error),
    busy: form.busy,
    canSubmit: form.canSubmit,
    submit: form.submit,
  };
}
