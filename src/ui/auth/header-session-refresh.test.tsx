import { act, cleanup, render } from "@testing-library/react";
import { useRouter } from "next/navigation";
import { afterEach, expect, test, vi } from "vitest";
import { HeaderSessionRefresh } from "./header-session-refresh";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// A private page that refused the session sends the person to the sign-in,
// often by a client navigation, which keeps the site's layout, and so the
// header, as it was: the router renders the page again once, so the header
// reads the session again and shows what the server now holds (C3.2).
test("has the header read the session again, once, rendered again by the refresh (C3.2)", async () => {
  const refresh = vi.fn();
  vi.mocked(useRouter).mockReturnValue({
    refresh,
  } as unknown as ReturnType<typeof useRouter>);
  let rerender: (ui: React.ReactNode) => void = () => {};
  await act(async () => {
    ({ rerender } = render(<HeaderSessionRefresh />));
  });

  // The refresh renders the page again, this component included.
  await act(async () => {
    rerender(<HeaderSessionRefresh />);
  });

  expect(refresh).toHaveBeenCalledTimes(1);
});
