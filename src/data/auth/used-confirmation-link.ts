import "server-only";
import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { verifyJWT } from "better-auth/crypto";
import { z } from "zod";

// What a confirmation link's request carries, before Better Auth validates it,
// and what its token says. A token of a change of e-mail, whose route is off,
// names the new address in `updateTo`, and is left to Better Auth.
const confirmation = z.object({ token: z.string() });
const confirmationClaims = z.object({
  email: z.string(),
  updateTo: z.undefined().optional(),
});

// What stands for the token of a link already used: no token at all, which
// Better Auth refuses.
const usedToken = "used";

// A confirmation link is a signed token that Better Auth keeps nowhere, so
// 1.7.15 answers one opened again within its hour as it answers the first
// time, once the e-mail is confirmed: it sends the holder on with no error. The
// app's screen tells a link already used from a confirmation by that error
// (A3.2), so this hook has Better Auth refuse a good token of an e-mail already
// confirmed as it refuses any invalid one.
//
// The hook changes the token and answers nothing itself: it runs before the
// route's check of the return address, so a redirect of its own would lead
// wherever the link said. A token that is not good goes on as it came, and
// nothing is read for it.
export const usedConfirmationLink = {
  id: "used-confirmation-link",
  hooks: {
    before: [
      {
        matcher: (ctx) => ctx.path === "/verify-email",
        handler: createAuthMiddleware(async (ctx) => {
          const sent = confirmation.safeParse(ctx.query);
          if (!sent.success) return;
          const claims = confirmationClaims.safeParse(
            await verifyJWT(sent.data.token, ctx.context.secret),
          );
          if (!claims.success) return;
          const found = await ctx.context.internalAdapter.findUserByEmail(
            claims.data.email,
          );
          if (!found?.user.emailVerified) return;
          return { context: { query: { token: usedToken } } };
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;
