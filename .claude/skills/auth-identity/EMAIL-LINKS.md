# E-mail and links

Read before changing an e-mail the app sends (the confirmation, the password reset's, the invite's or the lock's warning, whose rules are in [SIGN-IN.md](SIGN-IN.md)), a link's lifetime, the sign-up's confirmation or `usedConfirmationLink`. The option excerpt is in [CONFIG.md](CONFIG.md). The `mailer` interface and the server's adapters live in `src/infra/mailer`. Test files are in `src/data/auth/` unless a path says otherwise.

## E-mail

```ts
export const verificationLinkLifetime = { seconds: 60 * 60, text: "1 hora" };
export const passwordResetLinkLifetime = {
  seconds: 60 * 30,
  text: "30 minutos",
};

type EmailKind =
  "verification" | "password reset" | "invite" | "sign-in lock warning";

function startSending(
  kind: EmailKind,
  email: Email,
  { onlyIf }: Pick<SendOptions, "onlyIf"> = {},
) {
  void (async () => {
    try {
      await mailer.send(email, { onlyIf, onFailure: warnOfSendFailure });
    } catch (error) {
      printSendFailure(kind, error);
    }
  })();
}

function printSendFailure(kind: EmailKind, error: unknown) {
  logger.error("email-send-failed", {
    email_kind: kind,
    error: loggable(error),
  });
}

const limitEvents: Record<SendLimit, string> = {
  daily_quota: "email-daily-quota-reached",
  monthly_quota: "email-monthly-quota-reached",
  rate_limit: "email-rate-limit-reached",
};

// What the mailer runs in the send's own task when the send fails.
async function warnOfSendFailure(limit: SendLimit | null) {
  const event =
    limit === null ? "email-send-unexpected-failure" : limitEvents[limit];
  try {
    await warnOnceInDay(event, new Date());
  } catch (error) {
    telemetry.error("email-send-mark-failed", error);
  }
}

// sendPasswordResetEmail does the same, with its own words and lifetime
export async function sendVerificationEmail({ user, url }: LinkEmailData) {
  startSending("verification", {
    to: user.email,
    subject: "Confirme o seu e-mail",
    text: `Abra o link para confirmar o seu e-mail. O link vale por ${verificationLinkLifetime.text}.\n\n${url}\n`,
  });
}
```

- **A callback starts the send, does not wait for it, and handles its failure.** Every send of the `auth` module goes through `startSending`, which logs a failed send through the app's logger as the event `email-send-failed`, with the e-mail's kind (`email_kind`) and the failure's name and code (`error`, as `loggable` makes it), and hands the mailer what to do on that failure (`onFailure`, below). The message stays out, as a provider's can name the recipient (RNF-OBS-01). A bare `void mailer.send(...)` would leave a failed send as a rejection nobody handles, against A3.9: the failure goes to the log, and the request does not break. Tests: `email-delivery.db.test.ts`, "the response of a request that sends an e-mail (A3.7, NF-4)" and "a request whose e-mail fails to send (A3.9)" > "does not break the request to $name, and logs the failure as an error of the mailer, without the recipient"; the adapter's `after()`: `src/infra/mailer/mailer.test.ts`, "the file adapter holds the send in after(), and the message reaches the mailbox only when Next runs it".
- **A send may wait on a condition** (`onlyIf`, in the mailer's `SendOptions`), such as the daily budget of lock warnings ([SIGN-IN.md](SIGN-IN.md)). The condition runs in the same deferred task as the delivery, right before it, once the response has gone (A3.7). When it answers false, nothing is delivered and the send ends well; when it fails, the send fails, as a delivery that fails does. Tests: `src/infra/mailer/mailer.test.ts`, "a send with a condition"; the tests' adapter, `src/infra/mailer/fake.test.ts`, "a held send with a condition asks it only on release, and is captured only when it allows" and "a send whose condition fails is rejected, and not captured".
- **What a send does on its failure is the starter's, and the adapters only run it** (`onFailure`, in the mailer's `SendOptions`; `attemptSend`, which every adapter runs). `startSending` hands it `warnOfSendFailure` (B4.8), which marks the day's event. The adapter does not know the database.
  - **It runs in the same deferred task, when the delivery or the condition fails, and the task ends only once it has ended**, so the function does not freeze before the mark and the event have gone. Tests: `src/infra/mailer/mailer.test.ts`, "what a send does on its failure" > "runs in the send's task: the send rejects without waiting for it, and the task ends only once it has ended" and "runs when the condition fails too, and not when the send ends well or the condition refuses it".
  - **It gets only the limit the provider named** (`SendLimit`: `daily_quota`, `monthly_quota`, `rate_limit`, or `null` for any other failure), never the failure, whose message could name the recipient. Tests: `src/infra/mailer/resend.test.ts`, "a send the provider refuses (B4.8)" (the limit of each case); `mailer.test.ts`, "runs in the send's task…" (`null` for a failure that is no limit's). That the failure itself is never handed over comes from the type of `onFailure`: no test shows it.
  - **The send has rejected by then and does not wait for it, and a failure of its own changes neither the send's result nor the task.** `onFailure` reports its own failure; one that gets out is dropped, so Next.js does not print it. Tests: `mailer.test.ts`, "that %s changes neither the send's failure nor the task Next runs, which does not fail"; `src/data/auth/email-send-failure.db.test.ts`, "when the day's mark of a failed e-mail fails too" > "the sign-up answers the same, the failed send keeps its log record, and each failed mark is an event of its own".
  - **A send asked outside a request does not run it.** `after()` refuses the task there, the send fails with that, and only the log records it. No code does this today: the e-mails leave from Better Auth's routes and from the invite's action, always in a request, and the seed uses the fake e-mail. Test: `mailer.test.ts`, "does not run for a send outside a request, which after() refuses: the send rejects with that, and nothing is delivered".
  - **The tests' fake e-mail follows the same rule**, and its `settled()` waits for this step too. It never calls `after()`, so "outside a request" does not apply to it. Tests: `src/infra/mailer/fake.test.ts`, "what a send does on its failure runs when the delivery or the condition fails, with no limit of the provider, and not when the send ends well or the condition refuses it" and "the sends have settled only once what a failed one does has ended, and the send rejects without waiting for it".
- **A failed send makes at most one event a day for each kind of failure** (B4.8). `warnOfSendFailure` marks the UTC day through `warnOnceInDay` (`daily_counts`, the "marca diária" of the glossary), and the one whose mark gets 1 warns Sentry, as a warning with the day alone: `email-daily-quota-reached`, `email-monthly-quota-reached`, `email-rate-limit-reached` and `email-send-unexpected-failure`, which counts every other failure together. The cause stays in the log's `email-send-failed`. When the mark itself fails, the day's event does not go, as the maximum of one could not be kept; the failure goes through `telemetry.error` as `email-send-mark-failed`, one event for each failure with no daily limit, because in the log alone a wrong permission on the table would hide the one alert that the e-mails have stopped. The send's result and the response do not change. Tests: `email-send-failure.db.test.ts`, "the daily events of the e-mails that fail (B4.8)" > "two refusals at the daily quota on one UTC day make one event, and one of the next UTC day makes another", "each limit of the provider makes its own event on the same day", "the failures that are no 429 make one event together on a day, whatever their causes", "are marked and sent by the time the served request ends, when the server's function may freeze" and "an e-mail the provider takes makes none"; "when the day's mark of a failed e-mail fails too".
- **Resend's adapter** (`resendMailer`, `src/infra/mailer`) gives the send a deadline of 10 s that covers the whole request, the reading of the body included: a body that never ends fails the send, with no limit known. The body is read only on a 429, to find the code, and is cancelled in every other case; it never turns an accepted send into a failure. Only the three documented codes (`daily_quota_exceeded`, `monthly_quota_exceeded`, `rate_limit_exceeded`) of a 429 name a limit: any other code, a body that is no JSON, empty or broken, and every status that is no 429 count as no limit known. The provider's text goes neither to the log nor to an event's name. Tests: `resend.test.ts`, "the deadline of a send (B4.8)", "the body of the provider's answer (B4.8)", "an accepted send whose body cannot even be cancelled still ends well (B4.8)", "the body of any other refusal (B4.8)", "a send the provider refuses (B4.8)" > "with %s names no limit"; `email-send-failure.db.test.ts`, "a 429 of a code the app does not know counts with the unexpected failures, and its text goes nowhere".
- **A test of a send's failure that needs the real adapter uses the local server in Resend's place** (`startResendServer`, `src/test/resend-server.ts`, with `answerWith`) and the stand-in for Next.js's `after()` (`fakeAfter` and `serveRequest`, `src/test/request-scope.ts`), never a replaced `fetch`. The server is the provider's side of the wire, so the adapter's own reading of the answer is under test. A convention: no test enforces it; `email-send-failure.db.test.ts` follows it.
- **`after()` lives in the server's mailer adapters; the callbacks do not wait for the send.** The callback starts the send without awaiting it (see the bullet above), so the response returns before the e-mail goes out. Response time then reveals nothing about whether the account exists, and the adapter's `after()` keeps the function alive until the send finishes. `after()` comes from `next/server` (ADR-009 rules out `waitUntil`). Tests swap in a fake adapter, which has no `after()`. **Confirmed: `after()` works inside Better Auth's e-mail callbacks** (they run in the request scope of the route handler), proven on the production server for the confirmation e-mail (#15, `e2e/email-confirmation.spec.ts`) and for the password reset's (#23, `e2e/password-reset.spec.ts`, "…(A3.12, U6)"), each together with the adapter's test (`src/infra/mailer/mailer.test.ts`, "the file adapter holds the send in after(), and the message reaches the mailbox only when Next runs it"): the file adapter writes a message only inside `after()`, which a mailbox with the link shows, whereas the E2E alone also passes without the deferral.
- **Both links' lifetimes are explicit, next to the words the message says them in:** 1 hour for the verification, 30 minutes for the password reset. A message then never names a time its link does not have (A3.10). Tests: `email-verification.db.test.ts`, "still confirms the e-mail 59 minutes later" and "no longer confirms it 61 minutes later, and sends the holder to a page of the app with the error"; `email-delivery.db.test.ts`, "the password reset e-mail names the 30 minutes its link really lasts".
- **The invite's link is a password reset's, in an e-mail of its own** (A4.16): the subject "Convite para a equipe", the link, its 30 minutes and the way once it expires, "Esqueci minha senha" with the invited e-mail, which the person never typed. Test: `password-definition.db.test.ts`, "the invite's e-mail (A4.16)".
- **The invite's send marks its own call.** Better Auth 1.7.15 hands the e-mail callback only the user, the link, its token and the request, with nothing that says an invite asked (`better-auth/dist/api/routes/password.mjs`). So `sendInviteLink` makes its call inside `asInviteSend`, an `AsyncLocalStorage` of `emails.ts` that `sendPasswordResetEmail` reads. The mark stays on the server: one carried by the request, such as `redirectTo`, would let a public request choose the invite's text.
- **`requireEmailVerification: false` is explicit.** RF-AUT-02: the confirmed e-mail gates a child profile, not the sign-in, and the config states that choice instead of leaving it to the library's default. Test: `email-verification.db.test.ts`, "a sign-in with an e-mail not yet confirmed (A3.4)".

## The sign-up's confirmation

`emailVerification.sendOnSignUp` stays `false`, and the app's own plugin sends the confirmation from an after-hook of `/sign-up/email`:

```ts
export const signUpConfirmation = {
  id: "sign-up-confirmation",
  hooks: {
    after: [
      {
        matcher: (ctx) => ctx.path === "/sign-up/email",
        handler: createAuthMiddleware(async (ctx) => {
          const signedUp = ctx.context.newSession;
          // A sign-up whose holder's profile fails has created its session already, and answers an error (A2.13)
          if (!signedUp || ctx.context.returned instanceof APIError) return;
          await sendVerificationEmailFn(ctx, signedUp.user);
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;
```

- **The sign-up's e-mail leaves after the commit and after the holder's profile hook.** In the installed version, Better Auth's own send on sign-up starts inside the user's transaction, before the holder's profile and consents are written, so a sign-up that then failed would send a link to an account that does not exist, against the rule of skill `data-layer` that an e-mail leaves after the commit. The after-hook sends only when the sign-up answered well, with the Better Auth function that makes the same link; a refused or failed sign-up sends nothing. Tests: `email-verification.db.test.ts`, "the confirmation e-mail of a sign-up (A3.1)" and "a sign-up that does not end well (A3.1)".

## A confirmation link used again

- **A confirmation link already used has a plugin of the app's own, `usedConfirmationLink`** (`used-confirmation-link.ts`, A3.2). A link is a signed token that Better Auth keeps nowhere, so 1.7.15 answers one opened again within its hour, with the e-mail already confirmed, as it answered the first time: it sends the holder on, with no error, and the screen tells a used link from a confirmation by that error. The before-hook of `/verify-email` only swaps the token for one Better Auth refuses, when the token is good and its account's e-mail is already confirmed, and leaves the refusal to Better Auth. It answers nothing itself, because the hooks before it run before the route's check of the return address, so a redirect of its own would lead to any domain the link named. A token that is not good, or that changes an e-mail (whose route is off), goes on as it came, and nothing is read for it. Tests: `email-verification.db.test.ts`, "a confirmation link opened again, within its hour (A3.2)", whose "sends the holder to the app's page with the error, and the e-mail stays confirmed" and "whose return address was changed to another domain sends nobody there" are its two tests.
