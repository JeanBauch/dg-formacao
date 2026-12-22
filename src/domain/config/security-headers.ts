// The security headers of every response (C5.1, C5.2, C5.7), which the Next.js
// configuration applies. Fixed, with no nonce: the pages stay static (ADR-010).
// No import of the app's modules and no `@/` alias, because next.config.ts
// loads this file before the app's own configuration exists.

type Build = {
  // The DSN of the error reporting, as the build has it: an http or https URL,
  // or absent.
  sentryDsn: string | undefined;
  // The development server, which React asks to eval in to debug (C5.7).
  development: boolean;
};

// The policy lists only the origins the first release uses: the app's own and,
// for the browser's error reports, the DSN's origin. Each slice that needs a
// new origin adds it, with the test that lists the policy whole.
export function contentSecurityPolicy({ sentryDsn, development }: Build) {
  const connect = ["'self'"];
  if (sentryDsn) connect.push(new URL(sentryDsn).origin);

  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${development ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self'",
    "media-src 'self'",
    `connect-src ${connect.join(" ")}`,
    "worker-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function securityHeaders(build: Build) {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(build) },
    // Two years, with the subdomains and without preload (RNF-SEG-11).
    {
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains",
    },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=()",
    },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];
}
