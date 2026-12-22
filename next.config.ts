import type { NextConfig } from "next";
// Relative imports, with no `@/` alias: Next loads this file by itself.
import { sentryDsnOf } from "./src/domain/config/sentry-dsn";
import { securityHeaders } from "./src/domain/config/security-headers";
import { siteConfiguration } from "./src/domain/config/site";
import {
  photoFormats,
  photoIdPattern,
} from "./src/domain/photos/photo-variant-rules";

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
      // A photo's variant has the hash of its content in its name (C2.2), so it
      // is cached for a year, immutable; the public folder's default is
      // max-age=0. Only that name pattern: a 404 for any other name under the
      // folder must not be cached as immutable. Applied after the rule above,
      // which also matches, and adds a key it does not have.
      {
        source: `${siteConfiguration.photosBaseUrl}/:variant(${photoIdPattern}-\\d+\\.[0-9a-f]{10}\\.(?:${photoFormats.join("|")}))`,
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },
  // Every image comes from the photos' own loader: a stray <Image> of next/image
  // fails, instead of using the host's image optimization (C2.3).
  images: {
    loader: "custom",
    loaderFile: "./src/domain/photos/photo-loader.ts",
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
