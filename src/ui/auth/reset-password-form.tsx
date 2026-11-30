"use client";

import Link from "next/link";
import { DeadResetLink } from "./dead-reset-link";
import { FormError, PasswordField, SubmitButton, TextField } from "./fields";
import { texts } from "./texts";
import { useResetPassword } from "./use-reset-password";

// The form of "Redefinir senha", for the link's token: the new password, and
// the account's e-mail, which the screen signs in with once the password is
// set. A password manager saves the new password under that e-mail. A refused
// e-mail or password is said at its field.
export function ResetPasswordForm({ token }: { token: string }) {
  const reset = useResetPassword(token);
  if (reset.step === "deadLink") return <DeadResetLink />;
  if (reset.step === "signInRefused") {
    return (
      <>
        <FormError message={reset.signInRefusal} />
        <p>
          <Link href="/entrar" className="underline">
            {texts.resetPassword.signInLink}
          </Link>
        </p>
      </>
    );
  }
  return (
    <form onSubmit={reset.submit} className="flex flex-col gap-4">
      <TextField
        label={texts.resetPassword.email}
        name="email"
        type="email"
        autoComplete="username"
        error={reset.emailError}
      />
      <PasswordField
        label={texts.resetPassword.password}
        autoComplete="new-password"
        error={reset.passwordError}
      />
      <FormError message={reset.formError} />
      <SubmitButton
        label={texts.resetPassword.submit}
        busyLabel={texts.resetPassword.submitting}
        busy={reset.busy}
        enabled={reset.canSubmit}
      />
    </form>
  );
}
