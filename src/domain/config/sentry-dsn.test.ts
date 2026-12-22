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

  // The DSN's origin goes into connect-src as a host source, which the CSP
  // grammar writes as labels of letters, digits and hyphens, separated by a
  // dot: the browser drops any other source without a word, and the error
  // reports would be barred. A wildcard would widen the source, and a semicolon
  // or a comma would break the directive.
  const refusedHosts = [
    ["a wildcard", "https://chave-ficticia@*.sentry.example.test/1"],
    ["a semicolon", "https://chave-ficticia@a;script-src.example.test/1"],
    ["a comma", "https://chave-ficticia@a,b.example.test/1"],
    ["an empty label", "https://chave-ficticia@a..b.test/1"],
    ["a trailing dot", "https://chave-ficticia@host.test./1"],
    ["a label that starts with a hyphen", "https://chave-ficticia@-a.test/1"],
    ["a label that ends with a hyphen", "https://chave-ficticia@a-.test/1"],
    ["an underscore", "https://chave-ficticia@sentry_relay.test/1"],
    ["an IPv6 address", "https://chave-ficticia@[2001:db8::1]:8443/1"],
  ];

  test.each(refusedHosts)(
    "a DSN whose host has %s is refused by its name, with a message about the host and no value printed",
    (_name, value) => {
      const refuse = () => sentryDsnOf({ APP_ENV: "local", SENTRY_DSN: value });

      expect(refuse).toThrow(
        "SENTRY_DSN: host must be a plain name or IPv4 address",
      );
      expect(refuse).not.toThrow("chave-ficticia");
    },
  );

  test.each([
    "http://chaveficticia@localhost:3190/1",
    "https://chave-ficticia@o123.ingest.sentry.example.test/456",
    "https://chave-ficticia@a-b.c1.test:8443/1",
    "https://chave-ficticia@203.0.113.9/1",
  ])("a DSN with a plain host name or address is taken: %s", (value) => {
    expect(sentryDsnOf({ APP_ENV: "local", SENTRY_DSN: value })).toBe(value);
  });

  // The protocol is the field's first check: the host's message comes only for
  // an http or https DSN, so the DSN of another protocol is refused once.
  test("a DSN of another protocol is refused by one line", () => {
    const message = (() => {
      try {
        sentryDsnOf({ APP_ENV: "local", SENTRY_DSN: "ftp://k@h.test/1" });
      } catch (error) {
        return String(error);
      }
      return "";
    })();

    expect(message.match(/SENTRY_DSN/g)).toHaveLength(1);
    expect(message).not.toContain("host must be");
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
