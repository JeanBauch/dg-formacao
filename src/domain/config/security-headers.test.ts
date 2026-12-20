// @vitest-environment node
import { describe, expect, test } from "vitest";
import { contentSecurityPolicy, securityHeaders } from "./security-headers";

// Seam 3 (C5.1, C5.2, C5.7): the policy and the headers as the build writes
// them. Every expected value is written whole here, as the spec lists it.
const production = { sentryDsn: undefined, development: false };

describe("the content security policy (C5.1)", () => {
  test("a build with no DSN has the policy of the spec, whole, with no other origin", () => {
    expect(contentSecurityPolicy(production)).toBe(
      "default-src 'self'; " +
        "script-src 'self' 'unsafe-inline'; " +
        "style-src 'self' 'unsafe-inline'; " +
        "img-src 'self'; " +
        "media-src 'self'; " +
        "connect-src 'self'; " +
        "worker-src 'self'; " +
        "frame-src 'none'; " +
        "object-src 'none'; " +
        "base-uri 'self'; " +
        "form-action 'self'; " +
        "frame-ancestors 'none'",
    );
  });

  test("a build with a DSN adds the DSN's origin alone to connect-src, with no key and no path", () => {
    const policy = contentSecurityPolicy({
      ...production,
      sentryDsn: "https://chave-ficticia@o123.ingest.sentry.example.test/456",
    });

    expect(policy).toContain(
      "connect-src 'self' https://o123.ingest.sentry.example.test; ",
    );
    expect(policy).not.toContain("chave-ficticia");
    expect(policy).not.toContain("/456");
  });

  test("the origin of a DSN keeps its port", () => {
    const policy = contentSecurityPolicy({
      ...production,
      sentryDsn: "http://chaveficticia@localhost:3190/1",
    });

    expect(policy).toContain("connect-src 'self' http://localhost:3190; ");
  });
});

// C5.7: React uses eval to rebuild the stack of an error in development, and
// only there.
describe("the development server (C5.7)", () => {
  test("script-src takes 'unsafe-eval' too, and nothing else of the policy changes", () => {
    const development = contentSecurityPolicy({
      ...production,
      development: true,
    });

    expect(development).toBe(
      "default-src 'self'; " +
        "script-src 'self' 'unsafe-inline' 'unsafe-eval'; " +
        "style-src 'self' 'unsafe-inline'; " +
        "img-src 'self'; " +
        "media-src 'self'; " +
        "connect-src 'self'; " +
        "worker-src 'self'; " +
        "frame-src 'none'; " +
        "object-src 'none'; " +
        "base-uri 'self'; " +
        "form-action 'self'; " +
        "frame-ancestors 'none'",
    );
  });

  test("the production build does not have it", () => {
    expect(contentSecurityPolicy(production)).not.toContain("unsafe-eval");
  });
});

describe("the security headers (C5.2)", () => {
  test("are the policy and the five headers of RNF-SEG-11, each with its value whole", () => {
    expect(securityHeaders(production)).toEqual([
      {
        key: "Content-Security-Policy",
        value:
          "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self'; media-src 'self'; connect-src 'self'; worker-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      },
      {
        key: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains",
      },
      { key: "X-Content-Type-Options", value: "nosniff" },
      {
        key: "Referrer-Policy",
        value: "strict-origin-when-cross-origin",
      },
      {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=()",
      },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    ]);
  });

  test("carry the policy of the build's own DSN", () => {
    const policy = securityHeaders({
      sentryDsn: "http://chaveficticia@localhost:3190/1",
      development: false,
    }).find(({ key }) => key === "Content-Security-Policy");

    expect(policy?.value).toContain(
      "connect-src 'self' http://localhost:3190;",
    );
  });
});
