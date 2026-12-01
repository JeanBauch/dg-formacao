"use client";

import { type FormEvent, startTransition, useActionState } from "react";
import { inviteStaff } from "@/actions/auth/invite-staff";
import {
  expiredSessionSignInPath,
  inviteScreenPath,
  reauthSignInPath,
} from "@/domain/auth";
import { useHydrated } from "../use-hydrated";
import { texts } from "./texts";

type InviteAnswer = Awaited<ReturnType<typeof inviteStaff>>;

// What the last invite came to: the action's answer, or a call that failed
// with no answer.
type Outcome = InviteAnswer["status"] | "idle" | "failed";

// The sign-in an answer about the session leads to, which returns to the
// invite screen: a new one for a sign-in too old for the invite (A4.4) or a
// staff session past its 12 hours, and the one of an expired session when the
// session is gone.
const signInFor: Partial<Record<Outcome, string>> = {
  reauth: reauthSignInPath(inviteScreenPath),
  signed_out: expiredSessionSignInPath(inviteScreenPath),
};

// Invites with the form's name, e-mail and roles. A call that rejects, as when
// the network drops or the server fails, comes back as a failure the screen
// says (CODING_STANDARDS.md, Errors). An answer about the session sends the
// browser to the sign-in.
async function invite(_previous: Outcome, form: FormData): Promise<Outcome> {
  let answer: InviteAnswer;
  try {
    answer = await inviteStaff({
      name: String(form.get("name") ?? ""),
      email: String(form.get("email") ?? ""),
      roles: form.getAll("roles").map(String),
    });
  } catch {
    return "failed";
  }
  const signIn = signInFor[answer.status];
  if (signIn) window.location.assign(signIn);
  return answer.status;
}

// The message about the whole form for each refusal it shows there. An
// account that has lost its staff role is refused as one without the
// capability: the screen is open already.
const formRefusals: Partial<Record<Outcome, string>> = {
  invalid: texts.invite.invalid,
  forbidden: texts.invite.forbidden,
  not_found: texts.invite.forbidden,
  failed: texts.invite.failed,
};

// The ViewModel of the invite screen. While a call is pending, the screen
// shows neither the last answer nor its refusal, so the next one is announced
// even when it is the same. The form is sent from its submit event, so its
// fields stay after a refusal. While the browser leaves for the sign-in, the
// form stays busy.
export function useInviteStaff() {
  const hydrated = useHydrated();
  const [outcome, dispatch, isPending] = useActionState(invite, "idle");
  const shown = isPending ? "idle" : outcome;
  const leaving = signInFor[shown] !== undefined;
  return {
    status: shown === "invited" ? texts.invite.sent : "",
    emailError: shown === "email_taken" ? texts.invite.emailTaken : null,
    formError: formRefusals[shown] ?? null,
    busy: isPending || leaving,
    canSubmit: hydrated && !isPending && !leaving,
    submit(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      startTransition(() => dispatch(form));
    },
  };
}
