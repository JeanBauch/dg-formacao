import { z } from "zod";
import {
  hostedEnvironments,
  httpsIssue,
  parseConfiguration,
} from "./configuration";

// The DSN of the error reporting (B4.4), which env.ts and the Next.js
// configuration read with the same rules (C5.1): the configuration needs its
// origin for the policy, and loads this file alone, without the other
// variables of the app.

// A plain host, name or address, with an optional port: the origin of the DSN
// goes into the policy's connect-src as a source, where a wildcard, a
// semicolon or a comma in the host would widen the source or break the
// directive.
const plainOrigin = /^https?:\/\/(?:[a-z0-9.-]+|\[[0-9a-f:.]+\])(?::\d{1,5})?$/;

// A malformed URL is already reported by the check before this one.
function isPlainOrigin(dsn: string) {
  return !URL.canParse(dsn) || plainOrigin.test(new URL(dsn).origin);
}

// The DSN of the provider's project, an http or https URL with a plain origin.
// Optional for now: without it nothing is sent. The root layout hands it to the
// browser, so it holds no secret. Empty counts as absent.
export const sentryDsnField = z
  .string()
  .optional()
  .transform((value) => value || undefined)
  .pipe(
    z
      .url({ protocol: /^https?$/ })
      .refine(isPlainOrigin, "Invalid URL")
      .optional(),
  );

// The DSN of a build, read from its two variables alone, SENTRY_DSN and
// APP_ENV, so the Next.js configuration loads with no other variable set. With
// APP_ENV absent the rule of https does not run: the app's own validation,
// which requires it, applies it when a route loads.
export function sentryDsnOf(source: Record<string, string | undefined>) {
  const { SENTRY_DSN: dsn } = parseConfiguration(
    z.object({ SENTRY_DSN: sentryDsnField }),
    { SENTRY_DSN: source.SENTRY_DSN },
    "Invalid environment configuration:",
  );
  const hosted = hostedEnvironments.includes(source.APP_ENV ?? "");
  const issue = httpsIssue(dsn, hosted);
  if (issue) {
    throw new Error(
      `Invalid environment configuration:\n- SENTRY_DSN: ${issue}`,
    );
  }
  return dsn;
}
