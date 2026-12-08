import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { admin } from "better-auth/plugins";
import { v7 as uuidv7 } from "uuid";
import { db } from "@/data/db/client";
import * as schema from "@/data/db/schema";
import { holderPasswordMinLength } from "@/domain/auth";
import { env } from "@/env";
import { adminAccess } from "./admin-access";
import {
  passwordResetLinkLifetime,
  sendPasswordResetEmail,
  sendVerificationEmail,
  signUpConfirmation,
  verificationLinkLifetime,
} from "./emails";
import { authBasePath, disabledPaths, servedOverHttp } from "./http";
import { printAuthLog } from "./loggable";
import { passwordDefinition } from "./password-definition";
import { afterPasswordReset, passwordResetRequest } from "./password-reset";
import { afterSignIn } from "./sign-in";
import { signInLockout } from "./sign-in-lockout";
import {
  recordHolderProfileAndConsents,
  refuseIncompleteSignUp,
} from "./sign-up";
import { usedConfirmationLink } from "./used-confirmation-link";

// The base URL of a Vercel preview's links, when BETTER_AUTH_URL is set
// (always in staging and production): the address the request reached when
// it is one of the deployment's own, as Vercel names them, and otherwise the
// configured one, whatever host the request names (B7.7). The forwarded host
// is not read, as Better Auth reads it only when told to trust it.
// Anywhere else, Better Auth reads BETTER_AUTH_URL itself, and so it does in
// a preview with no own address (a build on the developer's machine with
// Vercel's configuration) or no configured one (local or ci only), where the
// links take each request's origin: Better Auth refuses to start with a
// dynamic base URL that allows no host, and with no fallback it fails every
// request at another host and the server's links.
function vercelPreviewBaseUrl() {
  if (env.VERCEL_ENV !== "preview") return undefined;
  const allowedHosts = [env.VERCEL_BRANCH_URL, env.VERCEL_URL].filter(
    (host) => host !== undefined,
  );
  const fallback = env.BETTER_AUTH_URL;
  if (allowedHosts.length === 0 || !fallback) return undefined;
  return { allowedHosts, fallback, protocol: "https" as const };
}

// Better Auth (ADR-008), configured as the skill auth-identity describes.
const betterAuthInstance = betterAuth({
  basePath: authBasePath,
  baseURL: vercelPreviewBaseUrl(),
  // With the transaction on, the after-hook of user creation runs after the
  // user's commit and is skipped when it rolls back (A2.12).
  database: drizzleAdapter(db, {
    provider: "pg",
    schema,
    schemaName: "app",
    transaction: true,
  }),
  emailAndPassword: {
    enabled: true,
    // RF-AUT-01, the same length the sign-up form's strength calls too short.
    minPasswordLength: holderPasswordMinLength,
    // RF-AUT-02: the verification gates a child profile (R3), not the sign-in.
    requireEmailVerification: false,
    resetPasswordTokenExpiresIn: passwordResetLinkLifetime.seconds, // RF-AUT-04
    // Whoever had the old password loses the access it gave (A3.6). A sign-in
    // with the old password that crosses the reset loses its session too: see
    // afterPasswordReset and afterSignIn.
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: sendPasswordResetEmail,
    // Runs once the reset has committed, with Better Auth's own context: the
    // instance below, which exists by the time any request runs.
    onPasswordReset: (reset, request): Promise<void> =>
      afterPasswordReset(betterAuthInstance.$context, reset, request),
  },
  // The confirmation link is valid for an hour (A3.1). The sign-up's own is
  // sent by `signUpConfirmation`, once the sign-up has ended well.
  emailVerification: {
    sendOnSignUp: false,
    expiresIn: verificationLinkLifetime.seconds,
    sendVerificationEmail,
  },
  // A session lasts 7 days, renewed on its first use each day (A2.7). The
  // cookie cache stays off, so a revoked session stops on the next request.
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  // On in every environment (the default is off outside production), with the
  // counters in the database: memory dies with each serverless instance. Each
  // IP has its own counter per route, keyed by the route as Better Auth names
  // it, without the base path (A2.11, A3.8).
  rateLimit: {
    enabled: true,
    storage: "database",
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60, max: 3 },
      // Better Auth 1.7.15 gives these two the same rule by default, from an
      // internal list. Stated here, the limit A3.8 sets stays the same if an
      // upgrade changes that list.
      "/request-password-reset": { window: 60, max: 3 },
      "/send-verification-email": { window: 60, max: 3 },
    },
  },
  // Only the routes the R0 uses answer over HTTP (A4.17, A2.20).
  disabledPaths: disabledPaths({ signUpEnabled: env.SIGNUP_ENABLED }),
  // An unexpected error leaves the router instead of being printed whole by
  // it, so the app's handler logs it without the values of a failed query
  // (RNF-OBS-01). An expected one (an APIError) is still the router's answer.
  onAPIError: { throw: true },
  // Better Auth logs some errors it catches whole; this prints them without
  // the values of the failed query (RNF-OBS-01).
  logger: { log: printAuthLog },
  hooks: { before: refuseIncompleteSignUp, after: afterSignIn },
  databaseHooks: {
    user: { create: { after: recordHolderProfileAndConsents } },
    // The session keeps no IP: the full IP goes only to the security log
    // (RNF-SEG-15). The rate limit reads it from the request, not from here.
    session: {
      create: {
        before: async (session) => ({ data: { ...session, ipAddress: null } }),
      },
    },
  },
  advanced: {
    // Better Auth checks the request's origin and every return address it is
    // sent against the app's own origin, but skips both checks when NODE_ENV
    // is "test". Off is stated outright, so the database tests meet the checks
    // production runs: a sign-in that asks to return to another domain is
    // refused (A2.9a).
    disableOriginCheck: false,
    // The same UUIDv7 generator as every other table (skill data-layer).
    database: { generateId: () => uuidv7() },
  },
  // The top-level hooks above take one middleware each, so the app's other
  // hooks come in plugins of its own, which take a list: the sign-up's
  // confirmation, the refusal of a confirmation link already used, the
  // password reset request's destination and security log, the acceptance and
  // the staff's 12 characters of a password set by a reset's link, and the
  // lockout of a sign-in after failures in a row. nextCookies stays last, as
  // the Better Auth docs require. The admin plugin knows the staff roles, and
  // its HTTP routes stay off (A4.17): the server calls it.
  plugins: [
    admin(adminAccess),
    signUpConfirmation,
    usedConfirmationLink,
    passwordResetRequest,
    passwordDefinition,
    signInLockout,
    nextCookies(),
  ],
});

// The app's Better Auth: its server API as it is, and its HTTP handler as the
// app serves it, which records what the router refuses on its own.
const handler = servedOverHttp(betterAuthInstance);

// Better Auth 1.7.15 also exposes its handler as `fetch`, an alias of the same
// function, so both are replaced: the alias would otherwise skip the wrapper.
export const auth = { ...betterAuthInstance, handler, fetch: handler };
