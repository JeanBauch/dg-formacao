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

function startSending(kind: EmailKind, email: Email, options?: SendOptions) {
  void (async () => {
    try {
      await mailer.send(email, options);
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

// sendPasswordResetEmail does the same, with its own words and lifetime
export async function sendVerificationEmail({ user, url }: LinkEmailData) {
  startSending("verification", {
    to: user.email,
    subject: "Confirme o seu e-mail",
    text: `Abra o link para confirmar o seu e-mail. O link vale por ${verificationLinkLifetime.text}.\n\n${url}\n`,
  });
}
```

- **A callback starts the send, does not wait for it, and handles its failure.** Every send of the `auth` module goes through `startSending`, which logs a failed send through the app's logger as the event `email-send-failed`, with the e-mail's kind (`email_kind`) and the failure's name and code (`error`, as `loggable` makes it). The message stays out, as a provider's can name the recipient (RNF-OBS-01). A bare `void mailer.send(...)` would leave a failed send as a rejection nobody handles, against A3.9: the failure goes to the log, and the request does not break. Tests: `email-delivery.db.test.ts`, "the response of a request that sends an e-mail (A3.7, NF-4)" and "a request whose e-mail fails to send (A3.9)" > "does not break the request to $name, and logs the failure as an error of the mailer, without the recipient"; the adapter's `after()`: `src/infra/mailer/mailer.test.ts`, "the file adapter holds the send in after(), and the message reaches the mailbox only when Next runs it".
- **A send may wait on a condition** (`onlyIf`, in the mailer's `SendOptions`), such as the daily budget of lock warnings ([SIGN-IN.md](SIGN-IN.md)). The condition runs in the same deferred task as the delivery, right before it, once the response has gone (A3.7). When it answers false, nothing is delivered and the send ends well; when it fails, the send fails, as a delivery that fails does. Tests: `src/infra/mailer/mailer.test.ts`, "a send with a condition"; the tests' adapter, `src/infra/mailer/fake.test.ts`, "a held send with a condition asks it only on release, and is captured only when it allows" and "a send whose condition fails is rejected, and not captured".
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
