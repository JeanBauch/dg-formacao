// @vitest-environment node
import { createRequire } from "node:module";
import { afterEach, describe, expect, test, vi } from "vitest";

// The Next.js configuration as a build with these variables reads it: the
// file reads them when it loads.
async function configOfABuildWithVariables(
  variables: Record<string, string | undefined>,
) {
  for (const [name, value] of Object.entries(variables)) {
    vi.stubEnv(name, value);
  }
  vi.resetModules();
  return (await import("../../../next.config")).default;
}

function configOfABuildWith(value: string | undefined) {
  return configOfABuildWithVariables({ BUILD_STANDALONE: value });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

// B3.10: only the Docker image's build asks for the standalone output. The
// E2E keeps serving the build with `next start` (ADR-009, item 9), which does
// not work with it, and Vercel builds without it.
describe("the standalone output (B3.10)", () => {
  test("a build with BUILD_STANDALONE=true has it", async () => {
    expect((await configOfABuildWith("true")).output).toBe("standalone");
  });

  test.each([undefined, "", "false"])(
    "a build with BUILD_STANDALONE=%s does not",
    async (value) => {
      expect((await configOfABuildWith(value)).output).toBeUndefined();
    },
  );
});

// C5.1, C5.2, C5.7: the headers of every response are fixed, in the
// configuration, and the build's DSN decides the one origin the policy adds.
describe("the security headers (C5.1, C5.2)", () => {
  async function headersOfABuildWith(
    variables: Record<string, string | undefined>,
  ) {
    const config = await configOfABuildWithVariables({
      NODE_ENV: "production",
      ...variables,
    });
    return (await config.headers?.()) ?? [];
  }

  test("every path gets the policy and the security headers, in the first rule", async () => {
    const rules = await headersOfABuildWith({
      APP_ENV: "local",
      SENTRY_DSN: undefined,
    });

    expect(rules[0].source).toBe("/(.*)");
    expect(rules[0].headers.map(({ key }) => key)).toEqual([
      "Content-Security-Policy",
      "Strict-Transport-Security",
      "X-Content-Type-Options",
      "Referrer-Policy",
      "Permissions-Policy",
      "Cross-Origin-Opener-Policy",
    ]);
  });

  function policyOf(rules: Awaited<ReturnType<typeof headersOfABuildWith>>) {
    return rules[0].headers.find(({ key }) => key === "Content-Security-Policy")
      ?.value;
  }

  test("a build with no DSN has no origin in connect-src but the app's", async () => {
    const rules = await headersOfABuildWith({
      APP_ENV: "local",
      SENTRY_DSN: "",
    });

    expect(policyOf(rules)).toContain("connect-src 'self'; worker-src");
  });

  test("a build with a DSN adds its origin to connect-src", async () => {
    const rules = await headersOfABuildWith({
      APP_ENV: "ci",
      SENTRY_DSN: "http://chaveficticia@localhost:3190/1",
    });

    expect(policyOf(rules)).toContain(
      "connect-src 'self' http://localhost:3190; worker-src",
    );
  });

  test("a build reads only SENTRY_DSN and APP_ENV: with no other variable set it loads", async () => {
    const rules = await headersOfABuildWith({
      APP_ENV: undefined,
      SENTRY_DSN: undefined,
      DATABASE_URL: undefined,
      SIGNUP_ENABLED: undefined,
      MAILER_ADAPTER: undefined,
    });

    expect(policyOf(rules)).toContain("connect-src 'self';");
  });

  test("a DSN that is no URL stops the build, by the variable's name", async () => {
    await expect(
      headersOfABuildWith({ APP_ENV: "local", SENTRY_DSN: "nao-e-url" }),
    ).rejects.toThrow("SENTRY_DSN");
  });

  test("a DSN whose host would make a wildcard source in connect-src stops the build, by the variable's name", async () => {
    await expect(
      headersOfABuildWith({
        APP_ENV: "local",
        SENTRY_DSN: "https://chave-ficticia@*.sentry.example.test/1",
      }),
    ).rejects.toThrow("SENTRY_DSN");
  });

  test("a hosted build with an http DSN stops, by the variable's name", async () => {
    await expect(
      headersOfABuildWith({
        APP_ENV: "production",
        SENTRY_DSN: "http://chaveficticia@sentry.example.test/1",
      }),
    ).rejects.toThrow("SENTRY_DSN: must be https");
  });

  // C5.7: the development server, which `next dev` runs with NODE_ENV set to
  // development.
  test("the development server's policy has 'unsafe-eval' in script-src, the build's has not", async () => {
    const development = await configOfABuildWithVariables({
      NODE_ENV: "development",
      APP_ENV: "local",
      SENTRY_DSN: undefined,
    });
    const rules = (await development.headers?.()) ?? [];

    expect(policyOf(rules)).toContain(
      "script-src 'self' 'unsafe-inline' 'unsafe-eval';",
    );
    expect(
      policyOf(
        await headersOfABuildWith({ APP_ENV: "local", SENTRY_DSN: undefined }),
      ),
    ).not.toContain("unsafe-eval");
  });
});

// C2.2: a photo's variant carries the hash of its content in its name, so the
// response is cached for a year, immutable. Next's default for the public
// folder is max-age=0 [F13].
describe("the photos' cache (C2.2)", () => {
  async function photoRuleOfABuild() {
    const config = await configOfABuildWithVariables({
      NODE_ENV: "production",
      APP_ENV: "local",
      SENTRY_DSN: undefined,
    });
    return (await config.headers?.()) ?? [];
  }

  test("is a second rule, after the one of the security headers, with the Cache-Control alone", async () => {
    const rules = await photoRuleOfABuild();

    expect(rules).toHaveLength(2);
    expect(rules[0].source).toBe("/(.*)");
    expect(rules[1].headers).toEqual([
      {
        key: "Cache-Control",
        value: "public, max-age=31536000, immutable",
      },
    ]);
  });

  // The rule's source is the pattern Next compiles with its own path-to-regexp.
  async function ruleMatches(path: string) {
    const { pathToRegexp } = createRequire(import.meta.url)(
      "next/dist/compiled/path-to-regexp",
    ) as { pathToRegexp: (source: string) => RegExp };
    return pathToRegexp((await photoRuleOfABuild())[1].source).test(path);
  }

  test.each([
    "/photos/about-hero-480.0123456789.avif",
    "/photos/track-theological-study-1376.abcdef0123.webp",
    "/photos/faith-hero-720.25540f1935.avif",
  ])("matches the hashed name of a variant: %s", async (path) => {
    expect(await ruleMatches(path)).toBe(true);
  });

  // A name outside the pattern is not content-addressed: it must not be
  // immutable, not even when it answers 404.
  test.each([
    "/photos/about-hero-480.avif",
    "/photos/about-hero.jpg",
    "/photos/about-hero-480.0123456789.jpg",
    "/photos/about-hero-480.0123456.avif",
    "/photos/about-hero-480.0123456789ab.avif",
    "/photos/about-hero-480.ZZZZZZZZZZ.avif",
    "/photos/sub/about-hero-480.0123456789.avif",
    "/photos",
    "/logo-480.0123456789.avif",
  ])("does not match %s", async (path) => {
    expect(await ruleMatches(path)).toBe(false);
  });
});

// C2.3: the guard against the host's image optimization.
describe("the image loader (C2.3)", () => {
  test("is the photos' own, so a stray <Image> fails instead of using the host's optimization", async () => {
    const config = await configOfABuildWithVariables({});

    expect(config.images?.loader).toBe("custom");
    expect(config.images?.loaderFile).toBe(
      "./src/domain/photos/photo-loader.ts",
    );
  });
});
