"use client";

import { useId } from "react";
import {
  CheckboxField,
  FormError,
  PasswordField,
  SubmitButton,
  TextField,
} from "./fields";
import { texts } from "./texts";
import { useSignIn } from "./use-sign-in";

// The sign-in form: e-mail, password with "Mostrar senha", and "Lembrar de
// mim", which starts unchecked. A refusal shows once, for the whole form, and
// the fields it is about point at it: both for a wrong e-mail or password, as
// it never says which one is wrong (A2.10).
export function SignInForm() {
  const { error, isRefused, busy, canSubmit, submit } = useSignIn();
  const errorId = useId();
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <TextField
        label={texts.signIn.email}
        name="email"
        type="email"
        autoComplete="email"
        refusalMessageId={isRefused("email") ? errorId : undefined}
      />
      <PasswordField
        label={texts.signIn.password}
        autoComplete="current-password"
        refusalMessageId={isRefused("password") ? errorId : undefined}
      />
      <CheckboxField label={texts.signIn.rememberMe} name="rememberMe" />
      <FormError id={errorId} message={error} />
      <SubmitButton
        label={texts.signIn.submit}
        busyLabel={texts.signIn.submitting}
        busy={busy}
        enabled={canSubmit}
      />
    </form>
  );
}
