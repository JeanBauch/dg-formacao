"use client";

import { startTransition, useState } from "react";
import { defaultReturnPath } from "@/domain/auth";
import { answerOf, authClient } from "./auth-client";
import { errorMessage, texts } from "./texts";
import { useAuthForm } from "./use-auth-form";

// Sets the new password with the link's token, and signs in with it at once,
// both over Better Auth's HTTP. The reset counts the account's failed sign-ins
// from zero, so this sign-in gets in even to an account that was locked; an
// attack that goes on locks it again within 5 tries, so signing in right now
// is what makes sure its holder gets in (A2.19). The completion names no
// account, so the form asks for the e-mail to sign in with. The session is
// one that ends with the browser, as on the sign-in page with "Lembrar de mim"
// unchecked. Once the password is set, `passwordSet` is called, and what is
// answered from then on is the sign-in's.
async function resetAndSignIn(
  token: string,
  form: FormData,
  passwordSet: () => void,
) {
  const password = String(form.get("password") ?? "");
  const reset = await answerOf(
    authClient.resetPassword({ newPassword: password, token }),
  );
  if (reset.error) return reset.error;
  passwordSet();
  const signIn = await answerOf(
    authClient.signIn.email({
      email: String(form.get("email") ?? ""),
      password,
      rememberMe: false,
      callbackURL: defaultReturnPath,
    }),
  );
  if (!signIn.error) window.location.replace(defaultReturnPath);
  return signIn.error;
}

// The refusals of a new password that are about the password itself.
const passwordRefusals = ["PASSWORD_TOO_SHORT", "PASSWORD_TOO_LONG"];

// The ViewModel of "Redefinir senha". A refused password is said at its field.
// `step` says what the screen shows: the form; that the link is dead, as one
// that expired or was used since the screen opened; or that the new password
// holds but the sign-in with it was refused, with why. The link is spent by
// then, so the form could only say it is dead. Once signed in, the form stays
// busy while the browser leaves for the user's page.
export function useResetPassword(token: string) {
  const [isPasswordSet, setPasswordSet] = useState(false);
  const form = useAuthForm((data) =>
    resetAndSignIn(token, data, () =>
      startTransition(() => setPasswordSet(true)),
    ),
  );
  const message = form.error && errorMessage(form.error);
  const aboutPassword = passwordRefusals.includes(form.error?.code ?? "");

  function step() {
    if (isPasswordSet && message) return "signInRefused";
    if (form.error?.code === "INVALID_TOKEN") return "deadLink";
    return "form";
  }

  return {
    step: step(),
    signInRefusal: `${texts.resetPassword.signInRefused} ${message}`,
    passwordError: aboutPassword ? message : null,
    formError: aboutPassword ? null : message,
    busy: form.busy || form.done,
    canSubmit: form.canSubmit && !form.done,
    submit: form.submit,
  };
}
