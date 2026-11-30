"use client";

import type { AuthError } from "./auth-client";
import { errorMessage } from "./texts";
import { useAuthForm } from "./use-auth-form";

// The refusals of a request for a link by e-mail that are about its one field:
// an address the server does not take and, with a session, one that is not the
// session's or is confirmed already.
const emailRefusals = [
  "VALIDATION_ERROR",
  "EMAIL_MISMATCH",
  "EMAIL_ALREADY_VERIFIED",
];

// The ViewModel of a form that asks for a link by e-mail: `send` makes the
// request for the e-mail typed, and `sent` is what the status says once the
// server takes it. The status is empty while the next request is pending, so
// each one is announced. A refusal of the e-mail is said at its field.
export function useEmailLinkForm(
  send: (email: string) => Promise<AuthError | null>,
  sent: string,
) {
  const form = useAuthForm((data) => send(String(data.get("email") ?? "")));
  const message = form.error && errorMessage(form.error);
  const aboutEmail = emailRefusals.includes(form.error?.code ?? "");
  return {
    status: form.done ? sent : "",
    emailError: aboutEmail ? message : null,
    formError: aboutEmail ? null : message,
    busy: form.busy,
    canSubmit: form.canSubmit,
    submit: form.submit,
  };
}
