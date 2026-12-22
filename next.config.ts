import type { NextConfig } from "next";
// Relative imports, with no `@/` alias: Next loads this file by itself.
import { sentryDsnOf } from "./src/domain/config/sentry-dsn";
import { securityHeaders } from "./src/domain/config/security-headers";

// The configuration validates only the variable it uses, with the app's own
// rules (C5.1): the typecheck of CI and the Docker build load it without the
// others, and the full validation runs when a route loads.
const sentryDsn = sentryDsnOf(process.env);

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  // Only the Docker image's build asks for the standalone output (B3.10):
  // `next start`, which the E2E serves the build with (ADR-009, item 9), does
  // not work with it. A variable of the build, not of the app.
  output: process.env.BUILD_STANDALONE === "true" ? "standalone" : undefined,
  // The file adapter writes to .mailbox at run time, and the build's file tracing
  // would list the messages already there among the deployment files of a route
  // that loads the mailer: each holds a recipient and a link with a live token.
  // The key matches every route, so one that loads the mailer later is covered.
  outputFileTracingExcludes: {
    "/*": ["./.mailbox/**/*"],
  },
  // The policy and the headers of RNF-SEG-11 on every response, with no nonce.
  // Next applies them before the redirects and Proxy (C5.3).
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders({
          sentryDsn,
          development: process.env.NODE_ENV === "development",
        }),
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
