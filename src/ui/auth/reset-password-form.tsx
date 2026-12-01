"use client";

import Link from "next/link";
import { DeadResetLink } from "./dead-reset-link";
import {
  CheckboxField,
  FormError,
  PasswordField,
  SubmitButton,
  TextField,
} from "./fields";
import { texts } from "./texts";
import { useResetPassword } from "./use-reset-password";

type ResetPasswordFormProps = {
  token: string;
  // What the link asks of its person, as the server read it from the token:
  // the acceptance, of an account that has not given it (A4.15), and the
  // shortest password its account may set (A4.19).
  acceptanceRequired: boolean;
  passwordMinLength: number;
};

// The form of "Redefinir senha", for the link's token: the new password, with
// the shortest one the account may set, and the account's e-mail, which the
// screen signs in with once the password is set. A password manager saves the
// new password under that e-mail. An account without the acceptance, such as
// an invited one, gives it here, with the sign-up's two checkboxes. Each
// refusal of a field is said at it.
export function ResetPasswordForm({
  token,
  acceptanceRequired,
  passwordMinLength,
}: ResetPasswordFormProps) {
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
        error={reset.errorOf("email")}
      />
      <PasswordField
        label={texts.resetPassword.password}
        autoComplete="new-password"
        hint={texts.resetPassword.passwordMinimum(passwordMinLength)}
        error={reset.errorOf("password")}
      />
      {acceptanceRequired && (
        <>
          <CheckboxField
            label={texts.resetPassword.adultDeclaration}
            name="adultDeclaration"
            required
            error={reset.errorOf("adultDeclaration")}
          />
          <CheckboxField
            label={texts.resetPassword.acceptance}
            name="acceptance"
            required
            error={reset.errorOf("acceptance")}
          />
        </>
      )}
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
