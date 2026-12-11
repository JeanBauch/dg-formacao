import "server-only";
import { telemetry } from "@/infra/telemetry";
import { loggable, logger } from "@/infra/telemetry/logger";
import { AsyncLocalStorage } from "node:async_hooks";
import type { BetterAuthPlugin } from "better-auth";
import {
  APIError,
  createAuthMiddleware,
  sendVerificationEmailFn,
} from "better-auth/api";
import { warnOnceInDay } from "@/data/daily-counts";
import { forgotPasswordPagePath } from "@/domain/auth";
import {
  type Email,
  mailer,
  type SendLimit,
  type SendOptions,
} from "@/infra/mailer";
import { takeFromLockWarningsBudget } from "./sign-in-lockout";

// How long each link lasts: the seconds Better Auth gives its token, and the
// words the message says them in, kept together so a message never names a
// time its link does not have (A3.10).
export const verificationLinkLifetime = { seconds: 60 * 60, text: "1 hora" };
export const passwordResetLinkLifetime = {
  seconds: 60 * 30,
  text: "30 minutos",
};

// What Better Auth hands a callback of e-mail: the account and the link.
type LinkEmailData = { user: { email: string }; url: string };

// Starts the send and does not wait for it: the response never depends on how
// long an e-mail takes, or on whether it leaves (A3.7, A3.9). A send that fails
// goes to the log as an error, with the failure's name and code only, as its
// message could carry the recipient (RNF-OBS-01), and marks the day's event,
// which warns the team. The server's adapter holds the work in after() until it
// ends, so the request can finish first.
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

// The event of a send the provider refused at a limit of its own (B4.8).
const limitEvents: Record<SendLimit, string> = {
  daily_quota: "email-daily-quota-reached",
  monthly_quota: "email-monthly-quota-reached",
  rate_limit: "email-rate-limit-reached",
};

// Warns the team of a failed send, at most once in the UTC day for each limit
// of the provider, and once for all the other failures together: an event per
// failure would let one attack on the e-mails spend the error reporting's quota
// too (B4.8). The warning carries the day alone; the cause is in the log's
// record of the failure. The mailer runs this in the send's own task.
async function warnOfSendFailure(limit: SendLimit | null) {
  const event =
    limit === null ? "email-send-unexpected-failure" : limitEvents[limit];
  try {
    await warnOnceInDay(event, new Date());
  } catch (error) {
    // Without its mark, the day's event cannot keep to one, so it does not
    // go. Its own failure does, each time: alone in the log, it would hide
    // the one alert that the e-mails have stopped.
    telemetry.error("email-send-mark-failed", error);
  }
}

// Better Auth's `emailVerification.sendVerificationEmail`: the message carries
// the link and its time, and nothing else of the holder (A3.10).
export async function sendVerificationEmail({ user, url }: LinkEmailData) {
  startSending("verification", {
    to: user.email,
    subject: "Confirme o seu e-mail",
    text: `Abra o link para confirmar o seu e-mail. O link vale por ${verificationLinkLifetime.text}.\n\n${url}\n`,
  });
}

// Sends the confirmation of a sign-up once the sign-up has ended well (A3.1):
// its user committed, its holder's profile and consents written, its session
// created. Better Auth's own send on sign-up (`sendOnSignUp`, left off) starts
// inside the user's transaction, before all of that, so a sign-up that then
// failed would send a link to an account that no longer exists. This
// after-hook makes the same link with Better Auth's own function for sending
// a confirmation, the one a request for another confirmation uses.
export const signUpConfirmation = {
  id: "sign-up-confirmation",
  hooks: {
    after: [
      {
        matcher: (ctx) => ctx.path === "/sign-up/email",
        handler: createAuthMiddleware(async (ctx) => {
          const signedUp = ctx.context.newSession;
          // A sign-up whose holder's profile fails has created its session
          // already, and answers an error (A2.13).
          if (!signedUp || ctx.context.returned instanceof APIError) return;
          await sendVerificationEmailFn(ctx, signedUp.user);
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;

// The calls of Better Auth that an invite's send makes. Better Auth hands the
// e-mail callback only the account, the link and the request, so the invite's
// send runs its call inside this context, which the callback reads.
const inviteSends = new AsyncLocalStorage<true>();

// Runs an invite's send: the password reset link Better Auth makes inside it
// goes out in the invite's e-mail (A4.16).
export function asInviteSend<T>(send: () => Promise<T>) {
  return inviteSends.run(true, send);
}

// The time and the date of an instant in Brasília, which has kept UTC-3 all
// year since 2019: "22:30" and "05/12/2026".
const brasilia = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function inBrasilia(at: Date) {
  const part = Object.fromEntries(
    brasilia.formatToParts(at).map(({ type, value }) => [type, value]),
  );
  return {
    time: `${part.hour}:${part.minute}`,
    date: `${part.day}/${part.month}/${part.year}`,
  };
}

// The security warning of a lock, sent to the account's e-mail by the failure
// that starts the first lock of a sequence of failures (B7.3). It says only
// what its holder acts on: that wrong passwords in a row locked the sign-in,
// when, in Brasília's time and saying so, and the way to a new password. No
// IP, place, count of attempts or name (A3.10). The link is the app's base URL
// with the page's path. It goes only within the daily budget of lock warnings
// of the 5th failure's UTC day, taken in the same task as the delivery, once
// the response has gone, so the 5th failure answers as fast as any other
// (NF-B3, A3.7). Like any send, it never throws, and one that fails is not
// tried again (A3.9). A warning whose budget or delivery fails goes to the log
// without its recipient and marks the day's event, as any failed send (B4.8).
// One that cannot even be written, as with no base URL, starts no send: it goes
// to the log alone.
export function sendSignInLockWarning({
  to,
  failedAt,
  baseUrl,
}: {
  to: string;
  failedAt: Date;
  baseUrl: string;
}) {
  let email: Email;
  try {
    const { time, date } = inBrasilia(failedAt);
    const forgotPasswordUrl = new URL(forgotPasswordPagePath, baseUrl).href;
    email = {
      to,
      subject: "Aviso de segurança: login bloqueado",
      text: `Houve falhas de senha seguidas ao entrar na sua conta, e o login dela foi bloqueado por um tempo, às ${time} de ${date}, horário de Brasília.\n\nSe não foi você, ou se esqueceu a senha, crie uma nova em "Esqueci minha senha":\n\n${forgotPasswordUrl}\n`,
    };
  } catch (error) {
    printSendFailure("sign-in lock warning", error);
    return;
  }
  startSending("sign-in lock warning", email, {
    onlyIf: () => takeFromLockWarningsBudget(failedAt),
  });
}

// Better Auth's `emailAndPassword.sendResetPassword`, with the same content
// rule as the confirmation. The invite's link is a password reset's (A4.16),
// and its e-mail also says the way once the link expires: "Esqueci minha
// senha", with the invited e-mail, which the person never typed.
export async function sendPasswordResetEmail({ user, url }: LinkEmailData) {
  if (inviteSends.getStore()) {
    startSending("invite", {
      to: user.email,
      subject: "Convite para a equipe",
      text: `Você recebeu um convite para a equipe. Abra o link para definir a sua senha. O link vale por ${passwordResetLinkLifetime.text}.\n\n${url}\n\nSe o link vencer, peça um novo em "Esqueci minha senha", com o e-mail ${user.email}.\n`,
    });
    return;
  }
  startSending("password reset", {
    to: user.email,
    subject: "Redefina a sua senha",
    text: `Abra o link para criar uma nova senha. O link vale por ${passwordResetLinkLifetime.text}.\n\n${url}\n`,
  });
}
