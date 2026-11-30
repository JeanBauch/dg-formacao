import "server-only";
import type { AuthContext, BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/data/db/client";
import { consents, user } from "@/data/db/schema";
import {
  type AcceptanceRefusal,
  acceptanceRefusal,
  isStaff,
  rolesOf,
  signUpConsents,
  staffPasswordMinLength,
} from "@/domain/auth";

// Better Auth's route that completes a password reset: it sets the new
// password of the link's account.
const completionRoute = "/reset-password";

// What the completion sends, as far as this hook reads it, before Better Auth
// validates the request: the new password and the link's token, which Better
// Auth takes from the body or, without one there, from the address.
const completion = z.object({
  newPassword: z.string(),
  token: z.string().optional(),
});
const tokenInAddress = z.object({ token: z.string() });

// The link's token of a completion, read as Better Auth reads it, so a token
// sent in the address meets the same rules as one in the body.
function tokenOf(body: { token?: string }, query: unknown) {
  return body.token || tokenInAddress.safeParse(query).data?.token;
}

// What the definition answers when the acceptance is missing: the sign-up's
// codes, so a form maps them to the same fields (A2.3).
const refusals: Record<AcceptanceRefusal, { code: string; message: string }> = {
  adultDeclarationRequired: {
    code: "ADULT_DECLARATION_REQUIRED",
    message: "Confirme que você tem 18 anos ou mais para definir a senha.",
  },
  acceptanceRequired: {
    code: "ACCEPTANCE_REQUIRED",
    message:
      "Aceite os Termos de Uso e a Política de Privacidade para definir a senha.",
  },
};

// The account of a password reset's link, with its role field and whether it
// has given the acceptance, or null when the link opens no account. The link
// is read as Better Auth's completion reads it: by its token, and valid only
// before it expires. A link already used no longer exists. The hook below and
// the screen's read (`passwordResetLink`) share this one reading.
export async function linkAccount(
  { internalAdapter }: Pick<AuthContext, "internalAdapter">,
  token: string,
) {
  const link = await internalAdapter.findVerificationValue(
    `reset-password:${token}`,
  );
  if (!link || link.expiresAt < new Date()) return null;
  const [found] = await db
    .select({
      userId: user.id,
      role: user.role,
      accepted: sql<boolean>`count(${consents.id}) > 0`,
    })
    .from(user)
    .leftJoin(consents, eq(consents.userId, user.id))
    .where(eq(user.id, link.value))
    .groupBy(user.id);
  return found ?? null;
}

// Records the acceptance of an account that has not given it yet: the sign-up's
// three consent rows (A2.1). Two definitions of one account at once, such as a
// double click, would each read that the account has none before the other
// writes, and no row exists yet to lock. So the transaction first takes a lock
// of its own, by the account, which a second definition waits for: its read
// then comes after the first one's commit, in Postgres's default isolation,
// read committed, and finds the rows, so the acceptance is recorded once
// (RNF-DAD-02). The lock is the transaction's, which the transaction pooler
// keeps on one connection, and it ends with the commit or the rollback.
async function recordAcceptance(
  userId: string,
  given: ReturnType<typeof signUpConsents>,
) {
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`acceptance:${userId}`}, 0))`,
    );
    const [already] = await tx
      .select({ id: consents.id })
      .from(consents)
      .where(eq(consents.userId, userId))
      .limit(1);
    if (already) return;
    await tx
      .insert(consents)
      .values(given.map((consent) => ({ userId, ...consent })));
  });
}

// The definition of a password by a reset's link, the invite's included
// (A4.16). An account that has not given the acceptance yet, as an invited
// one, gives it here, with the sign-up's two checkboxes, and it is recorded
// before the password: without it, the password is not set and nothing is
// recorded (A4.15).
//
// A staff account's password has 12 characters or more (A4.19). A shorter one
// is refused before Better Auth reads the link, so the password stays and the
// link stays valid until it expires. The staff sign-in's check stays as the
// second barrier (A4.11).
export const passwordDefinition = {
  id: "password-definition",
  hooks: {
    before: [
      {
        matcher: (ctx) => ctx.path === completionRoute,
        handler: createAuthMiddleware(async (ctx) => {
          const sent = completion.safeParse(ctx.body);
          if (!sent.success) return;
          const token = tokenOf(sent.data, ctx.query);
          if (!token) return;
          const account = await linkAccount(ctx.context, token);
          if (account === null) return;
          if (!account.accepted) {
            const refusal = acceptanceRefusal(ctx.body);
            if (refusal) throw APIError.from("BAD_REQUEST", refusals[refusal]);
            await recordAcceptance(account.userId, signUpConsents(ctx.body));
          }
          if (
            isStaff(rolesOf(account.role)) &&
            sent.data.newPassword.length < staffPasswordMinLength
          )
            // A code of its own: Better Auth's PASSWORD_TOO_SHORT is the
            // holder's 8 characters, which the screens name by that code.
            throw APIError.from("BAD_REQUEST", {
              code: "PASSWORD_TOO_SHORT_FOR_STAFF",
              message: `Use uma senha de pelo menos ${staffPasswordMinLength} caracteres.`,
            });
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;
