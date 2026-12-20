// @vitest-environment node
import { describe, expect, test } from "vitest";
import { sentryDsnOf } from "./sentry-dsn";

// Seam 3 (C5.1): the DSN as the Next.js configuration reads it, from the two
// variables it uses and with the app's own rules. The app's complete
// validation, with the other variables, is in env.test.ts.
describe("the DSN the Next.js configuration reads (C5.1)", () => {
  const dsn = "https://chave-ficticia@sentry.example.test/1";

  test("is the variable's value when it is set", () => {
    expect(sentryDsnOf({ APP_ENV: "production", SENTRY_DSN: dsn })).toBe(dsn);
  });

  test.each([undefined, ""])("is absent when the variable is %j", (value) => {
    expect(
      sentryDsnOf({ APP_ENV: "local", SENTRY_DSN: value }),
    ).toBeUndefined();
  });

  test("is read with no other variable set, as the typecheck and the Docker build have it", () => {
    expect(sentryDsnOf({})).toBeUndefined();
    expect(
      sentryDsnOf({ SENTRY_DSN: "http://chaveficticia@localhost:3190/1" }),
    ).toBe("http://chaveficticia@localhost:3190/1");
  });

  test("one that is no http or https URL is refused by its name, with no value printed", () => {
    const refuse = () =>
      sentryDsnOf({
        APP_ENV: "local",
        SENTRY_DSN: "chave-ficticia-sentry.example.test",
      });

    expect(refuse).toThrow("SENTRY_DSN");
    expect(refuse).not.toThrow("chave-ficticia");
  });

  // The DSN's origin goes into connect-src as a source: a host that is no plain
  // host name or address would make a wildcard source, or break the directive.
  test.each([
    ["a wildcard", "https://chave-ficticia@*.sentry.example.test/1"],
    ["a semicolon", "https://chave-ficticia@a;script-src.example.test/1"],
    ["a comma", "https://chave-ficticia@a,b.example.test/1"],
  ])(
    "a DSN whose host has %s is refused by its name, with no value printed",
    (_name, value) => {
      const refuse = () => sentryDsnOf({ APP_ENV: "local", SENTRY_DSN: value });

      expect(refuse).toThrow("SENTRY_DSN");
      expect(refuse).not.toThrow("chave-ficticia");
    },
  );

  test.each([
    "http://chaveficticia@localhost:3190/1",
    "https://chave-ficticia@o123.ingest.sentry.example.test/456",
    "https://chave-ficticia@[2001:db8::1]:8443/1",
  ])("a DSN with a plain host, name or address, is taken: %s", (value) => {
    expect(sentryDsnOf({ APP_ENV: "local", SENTRY_DSN: value })).toBe(value);
  });

  test.each(["staging", "production"])(
    "%s with an http DSN is refused by its name, with no value printed",
    (appEnv) => {
      const refuse = () =>
        sentryDsnOf({
          APP_ENV: appEnv,
          SENTRY_DSN: "http://chave-ficticia@sentry.example.test/1",
        });

      expect(refuse).toThrow(
        "SENTRY_DSN: must be https when APP_ENV is staging or production",
      );
      expect(refuse).not.toThrow("chave-ficticia");
    },
  );

  test.each(["local", "ci"])("%s takes an http DSN", (appEnv) => {
    const local = "http://chaveficticia@localhost:3190/1";

    expect(sentryDsnOf({ APP_ENV: appEnv, SENTRY_DSN: local })).toBe(local);
  });

  // The rule of https needs the environment's name: without it the full
  // validation, at the route's load, which requires APP_ENV, still applies it.
  test("with APP_ENV absent, the https rule does not run", () => {
    expect(
      sentryDsnOf({ SENTRY_DSN: "http://chaveficticia@sentry.example.test/1" }),
    ).toBe("http://chaveficticia@sentry.example.test/1");
  });
});
