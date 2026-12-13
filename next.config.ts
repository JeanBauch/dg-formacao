import type { NextConfig } from "next";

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
