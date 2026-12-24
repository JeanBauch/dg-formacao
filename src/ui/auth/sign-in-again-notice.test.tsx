import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { SignInAgainNotice } from "./sign-in-again-notice";

afterEach(cleanup);

test.each([
  [
    "a session that expired",
    "expired",
    "A sua sessão expirou. Entre de novo para continuar.",
  ],
  [
    "the staff's new sign-in",
    "reauth",
    "Por segurança, entre de novo para continuar.",
  ],
] as const)(
  "the notice for %s says why to sign in again",
  (_, reason, message) => {
    render(<SignInAgainNotice reason={reason} />);

    expect(screen.getByText(message)).toBeDefined();
  },
);
