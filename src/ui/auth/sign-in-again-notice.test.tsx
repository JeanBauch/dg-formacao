import { act, cleanup, render, screen } from "@testing-library/react";
import { useRouter } from "next/navigation";
import { afterEach, expect, test, vi } from "vitest";
import { SignInAgainNotice } from "./sign-in-again-notice";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// The router of the page, whose refresh renders the layout again.
function mockRouter() {
  const refresh = vi.fn();
  vi.mocked(useRouter).mockReturnValue({
    refresh,
  } as unknown as ReturnType<typeof useRouter>);
  return refresh;
}

// A page's gate that refused the session sends the person here, often by a
// client navigation, which keeps the site's layout, and so the header, as it
// was: the notice has the router render the page again once, so the header
// reads the session again and shows what the server now holds (C3.2).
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
  "the notice for %s says why to sign in again and has the header read the session again, once (C3.2)",
  async (_, reason, message) => {
    const refresh = mockRouter();
    let rerender: (ui: React.ReactNode) => void = () => {};
    await act(async () => {
      ({ rerender } = render(<SignInAgainNotice reason={reason} />));
    });

    // The refresh renders the page again, notice included.
    await act(async () => {
      rerender(<SignInAgainNotice reason={reason} />);
    });

    expect(screen.getByText(message)).toBeDefined();
    expect(refresh).toHaveBeenCalledTimes(1);
  },
);
