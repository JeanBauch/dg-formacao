import "server-only";
import type { BetterAuthPlugin } from "better-auth";
import { lt } from "drizzle-orm";
import { db } from "@/data/db/client";
import { rateLimit } from "@/data/db/schema";
import { auth } from "./auth";

// The windows, in seconds, of the rules Better Auth 1.7.15 keeps in an internal
// list it does not export (`getDefaultSpecialRules`, in
// better-auth/dist/api/rate-limiter/index.mjs): 10 s for the sign-in and the
// sign-up, and 60 s for the requests that send an e-mail.
const internalRuleWindows = [10, 60];

// The longest window of the rate limit's rules, in seconds, from the list
// Better Auth 1.7.15 prunes its own counters by
// (`getConfiguredRateLimitWindows`, in the same file): the default rule's, the
// internal rules', the plugins' rules' and the app's own rules that are not
// functions.
async function longestWindowSeconds() {
  const { rateLimit: settings, options } = await auth.$context;
  // Typed as any plugin, as the list is read: the app's own plugins declare
  // no rule today, so their type has no `rateLimit`.
  const plugins: readonly BetterAuthPlugin[] = options.plugins ?? [];
  return Math.max(
    settings.window,
    ...internalRuleWindows,
    ...plugins.flatMap((plugin) =>
      (plugin.rateLimit ?? []).map((rule) => rule.window),
    ),
    ...Object.values(settings.customRules ?? {}).flatMap((rule) =>
      rule && typeof rule !== "function" ? [rule.window] : [],
    ),
  );
}

// The cleanup of the rate limit (A2.21): deletes the counters whose last
// request is older than the longest window of the rules, which no rule counts
// any more, and keeps those of a current window. Better Auth 1.7.15 deletes
// them too, but only in passing, when a request renews its own expired
// counter, in the background, and a failure only reaches the log (U12). The
// cutoff is on the clock that writes the counters: Date, in milliseconds since
// the epoch. Returns how many counters it deleted.
//
// The daily job (spec B) calls it, never a request, so it reads no session.
export async function deleteExpiredRateLimitRows() {
  const cutoff = Date.now() - (await longestWindowSeconds()) * 1000;
  const { count } = await db
    .delete(rateLimit)
    .where(lt(rateLimit.lastRequest, cutoff));
  return count;
}
