import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { usePathname } from "next/navigation";
import { SiteHeader } from "./site-header";

vi.mock("next/navigation", () => ({ usePathname: vi.fn() }));

afterEach(cleanup);

function renderHeaderAt(pathname: string) {
  vi.mocked(usePathname).mockReturnValue(pathname);
  render(<SiteHeader />);
  return screen.getByRole("banner");
}

// Seam 5 of the spec, as a component test (C3.1): what the header holds and
// how it marks the current page. What needs the server, as the header being in
// the HTML before any script, is the E2E's.

beforeEach(() => {
  vi.mocked(usePathname).mockReset();
});

test("the brand is the IBAV symbol, 'DG Formação' and, smaller, 'IBAV Sorocaba', and links to the start (C3.1)", () => {
  const header = renderHeaderAt("/quem-somos");

  const brand = within(header).getByRole("link", {
    name: "DG Formação IBAV Sorocaba",
  });
  expect(brand.getAttribute("href")).toBe("/");
  expect(brand.querySelector("svg")).not.toBeNull();
});

test("the navigation has Início, Quem Somos, Nossa Fé and Catálogo, in this order, to their pages (C3.1)", () => {
  const header = renderHeaderAt("/quem-somos");

  const links = within(
    within(header).getByRole("navigation", { name: "Navegação principal" }),
  ).getAllByRole("link");

  expect(
    links.map((link) => [link.textContent, link.getAttribute("href")]),
  ).toEqual([
    ["Início", "/"],
    ["Quem Somos", "/quem-somos"],
    ["Nossa Fé", "/nossa-fe"],
    ["Catálogo", "/cursos"],
  ]);
  for (const link of links) expect(link.querySelector("svg")).not.toBeNull();
});

test.each([
  ["/", "Início"],
  ["/quem-somos", "Quem Somos"],
  ["/nossa-fe", "Nossa Fé"],
  ["/cursos", "Catálogo"],
  ["/cursos/fundamentos", "Catálogo"],
])(
  "on %s, only %s is the current page, to a screen reader too (C3.1)",
  (pathname, current) => {
    const header = renderHeaderAt(pathname);

    const marked = within(header)
      .getAllByRole("link")
      .filter((link) => link.getAttribute("aria-current") === "page")
      .map((link) => link.textContent);

    expect(marked).toEqual([current]);
  },
);

test("a page that is none of the four marks none, and the start is not the current page of every address", () => {
  expect(
    within(renderHeaderAt("/entrar"))
      .getAllByRole("link")
      .filter((link) => link.hasAttribute("aria-current")),
  ).toEqual([]);
});

test("a visitor's header has 'Entrar' and 'Criar conta', to the sign-in and the sign-up (C3.2)", () => {
  const header = renderHeaderAt("/");

  expect(
    within(header).getByRole("link", { name: "Entrar" }).getAttribute("href"),
  ).toBe("/entrar");
  expect(
    within(header)
      .getByRole("link", { name: "Criar conta" })
      .getAttribute("href"),
  ).toBe("/cadastro");
});

test("the first link of the page is 'Pular para o conteúdo', which leads to the main content (C3.10)", () => {
  const header = renderHeaderAt("/");

  const [first] = within(header).getAllByRole("link");

  expect(first.textContent).toBe("Pular para o conteúdo");
  expect(first.getAttribute("href")).toBe("#conteudo");
});

// The layout stays mounted between pages (C3.3), so a menu left open when the
// path changes by another way than its links, as the browser's back button,
// would stay over the new page and hold its focus.
test("a menu left open closes when the page changes, as by the browser's back button (C3.9)", () => {
  vi.mocked(usePathname).mockReturnValue("/quem-somos");
  const { rerender } = render(<SiteHeader />);
  fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }));
  expect(screen.getByRole("dialog", { name: "Menu" })).not.toBeNull();

  vi.mocked(usePathname).mockReturnValue("/");
  rerender(<SiteHeader />);

  expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
});

test("the header is night whatever the page, and the menu's button is named and closed (C3.9)", () => {
  const header = renderHeaderAt("/");

  expect(header.classList.contains("dark")).toBe(true);
  const button = within(header).getByRole("button", { name: "Abrir menu" });
  expect(button.getAttribute("aria-expanded")).toBe("false");
});
