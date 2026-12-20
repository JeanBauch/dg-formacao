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

// The origin of the DSN goes into the policy's connect-src as a host source,
// which the CSP grammar writes as labels of letters, digits and hyphens
// separated by a dot, and an optional port. The browser drops any other source
// without a word, and the error reports would be barred; a wildcard would
// widen the source, and a semicolon or a comma would break the directive. An
// IPv6 address has no host source either. The URL parser has lowercased the
// host and left the port out when it is the protocol's own.
const label = "[a-z0-9](?:[a-z0-9-]*[a-z0-9])?";
const plainOrigin = new RegExp(
  `^https?://${label}(?:\\.${label})*(?::\\d{1,5})?$`,
);

const hostMessage = "host must be a plain name or IPv4 address";

// A malformed URL, or one of another protocol, is already reported by the check
// before this one.
function isPlainOrigin(dsn: string) {
  if (!URL.canParse(dsn)) return true;
  const url = new URL(dsn);
  if (!/^https?:$/.test(url.protocol)) return true;
  return plainOrigin.test(url.origin);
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
      .refine(isPlainOrigin, hostMessage)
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
