import { describe, expect, test } from "vitest";
import {
  expiredSessionSignInPath,
  reauthSignInPath,
  returnPath,
  signInPath,
} from "@/domain/auth";

// Seam 3: the sign-in a private page leads to keeps the path it was asked for,
// in `retorno` (A2.9).
describe("the sign-in that keeps the requested path (A2.9)", () => {
  test.each([
    ["/conta", "/entrar?retorno=/conta"],
    ["/conta?aba=dados&x=1", "/entrar?retorno=/conta%3Faba%3Ddados%26x%3D1"],
  ])("for %s is %s", (requested, expected) => {
    expect(signInPath(requested)).toBe(expected);
  });
});

// Seam 3: a staff session past its 12 hours signs in again at the address the
// spec gives, `/entrar?reauth=1&retorno=…`, whether a page or an action's
// interface leads there (A4.9, A4.10).
describe("the staff's new sign-in, which keeps the requested path (A4.9, A4.10)", () => {
  test.each([
    ["/backoffice", "/entrar?reauth=1&retorno=/backoffice"],
    ["/conta?aba=dados", "/entrar?reauth=1&retorno=/conta%3Faba%3Ddados"],
  ])("for %s is %s", (requested, expected) => {
    expect(reauthSignInPath(requested)).toBe(expected);
  });
});

// Seam 3: a private page whose session is no longer valid leads to the sign-in
// marked as such, so the page can say why it asks to sign in again.
describe("the sign-in after a session that expired, which keeps the requested path", () => {
  test.each([
    ["/conta", "/entrar?expirada=1&retorno=/conta"],
    ["/conta?aba=dados", "/entrar?expirada=1&retorno=/conta%3Faba%3Ddados"],
  ])("for %s is %s", (requested, expected) => {
    expect(expiredSessionSignInPath(requested)).toBe(expected);
  });
});

// Seam 3: the return after the sign-in accepts only a path of the app (A2.9a,
// OWASP Unvalidated Redirects and Forwards Cheat Sheet). Any other value leads
// to the user's page.
describe("the return after the sign-in (A2.9a)", () => {
  test.each([
    ["/conta", "/conta"],
    ["/conta?aba=dados", "/conta?aba=dados"],
  ])("keeps the internal path %s", (requested, expected) => {
    expect(returnPath(requested)).toBe(expected);
  });

  test.each([
    // The spec's own cases: a path that starts with // or with /\ is read by the
    // browser as another site.
    ["//exemplo.com", "starts with //"],
    ["/\\exemplo.com", "starts with /\\"],
    // Not a path at all.
    ["https://exemplo.com/conta", "is an absolute address"],
    ["conta", "does not start with /"],
    ["", "is empty"],
    // The browser drops a tab or a line break from an address, which turns
    // this into //exemplo.com.
    ["/\t/exemplo.com", "carries a control character"],
    // Better Auth refuses these as the sign-in's callback, so the sign-in would
    // fail instead of returning.
    ["/%2Fexemplo.com", "carries an encoded /"],
    ["/%5Cexemplo.com", "carries an encoded \\"],
    ["/conta\\exemplo", "carries a \\"],
  ])("leads %s to the user's page, as it %s", (requested) => {
    expect(returnPath(requested)).toBe("/conta");
  });

  test("leads to the user's page when there is no return", () => {
    expect(returnPath(null)).toBe("/conta");
    expect(returnPath(undefined)).toBe("/conta");
  });
});
