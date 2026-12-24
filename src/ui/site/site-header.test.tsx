import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { usePathname } from "next/navigation";
import type { HeaderSession } from "@/domain/auth";
import { SiteHeader } from "./site-header";

vi.mock("next/navigation", () => ({ usePathname: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// The header at this path, once the session read has answered this, as the
// header's own Suspense shows it.
async function renderHeaderAt(
  pathname: string,
  session: HeaderSession = "visitor",
) {
  vi.mocked(usePathname).mockReturnValue(pathname);
  await act(async () => {
    render(<SiteHeader session={Promise.resolve(session)} />);
  });
  return screen.getByRole("banner");
}

// The menu, opened from the header's button, below 768 px.
function openMenu() {
  fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }));
  return screen.getByRole("dialog", { name: "Menu" });
}

// Each link's name and address, in the order the element holds them.
function linksOf(element: HTMLElement) {
  return within(element)
    .getAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);
}

// The four links of the navigation, as each place shows them.
const navigation = [
  ["Início", "/"],
  ["Quem Somos", "/quem-somos"],
  ["Nossa Fé", "/nossa-fe"],
  ["Catálogo", "/cursos"],
];

// Seam 5 of the spec, as a component test (C3.1, C3.2, C3.9): what the header
// holds, how it marks the current page, and what it shows of the session.
// What needs the server, as the header being in the HTML before any script, or
// a browser, as what shows while the session is read, is the E2E's.

beforeEach(() => {
  vi.mocked(usePathname).mockReset();
});

test("the brand is the IBAV symbol, 'DG Formação' and, smaller, 'IBAV Sorocaba', and links to the start (C3.1)", async () => {
  const header = await renderHeaderAt("/quem-somos");

  const brand = within(header).getByRole("link", {
    name: "DG Formação IBAV Sorocaba",
  });
  expect(brand.getAttribute("href")).toBe("/");
  expect(brand.querySelector("svg")).not.toBeNull();
});

test("the navigation has Início, Quem Somos, Nossa Fé and Catálogo, in this order, to their pages (C3.1)", async () => {
  const header = await renderHeaderAt("/quem-somos");

  const nav = within(header).getByRole("navigation", {
    name: "Navegação principal",
  });

  expect(linksOf(nav)).toEqual(navigation);
  for (const link of within(nav).getAllByRole("link"))
    expect(link.querySelector("svg")).not.toBeNull();
});

test.each([
  ["/", "Início"],
  ["/quem-somos", "Quem Somos"],
  ["/nossa-fe", "Nossa Fé"],
  ["/cursos", "Catálogo"],
  ["/cursos/fundamentos", "Catálogo"],
])(
  "on %s, only %s is the current page, to a screen reader too (C3.1)",
  async (pathname, current) => {
    const header = await renderHeaderAt(pathname);

    const marked = within(header)
      .getAllByRole("link")
      .filter((link) => link.getAttribute("aria-current") === "page")
      .map((link) => link.textContent);

    expect(marked).toEqual([current]);
  },
);

test("a page that is none of the four marks none, and the start is not the current page of every address", async () => {
  expect(
    within(await renderHeaderAt("/entrar"))
      .getAllByRole("link")
      .filter((link) => link.hasAttribute("aria-current")),
  ).toEqual([]);
});

test("the first link of the page is 'Pular para o conteúdo', which leads to the main content (C3.10)", async () => {
  const header = await renderHeaderAt("/");

  const [first] = within(header).getAllByRole("link");

  expect(first.textContent).toBe("Pular para o conteúdo");
  expect(first.getAttribute("href")).toBe("#conteudo");
});

// The session's links of the header: those after the brand and the
// navigation, the menu's button aside.
function sessionLinksOf(header: HTMLElement) {
  const nav = within(header).getByRole("navigation", {
    name: "Navegação principal",
  });
  return within(header)
    .getAllByRole("link")
    .filter(
      (link) =>
        !nav.contains(link) &&
        !["Pular para o conteúdo", "DG Formação IBAV Sorocaba"].includes(
          link.textContent ?? "",
        ),
    )
    .map((link) => [link.textContent, link.getAttribute("href")]);
}

test("a visitor's header has 'Entrar' and 'Criar conta', to the sign-in and the sign-up, and nothing of a session (C3.2)", async () => {
  const header = await renderHeaderAt("/", "visitor");

  expect(sessionLinksOf(header)).toEqual([
    ["Entrar", "/entrar"],
    ["Criar conta", "/cadastro"],
  ]);
  expect(within(header).queryByRole("button", { name: "Sair" })).toBeNull();
});

test("a signed-in person's header has 'Minha conta', to the user's page, and 'Sair', and no 'Entrar', 'Criar conta' or 'Backoffice' (C3.2)", async () => {
  const header = await renderHeaderAt("/", "signed-in");

  expect(sessionLinksOf(header)).toEqual([["Minha conta", "/conta"]]);
  expect(within(header).getByRole("button", { name: "Sair" })).toBeDefined();
});

test("a staff account's header has 'Backoffice', to the backoffice's start, before 'Minha conta' and 'Sair' (C3.2)", async () => {
  const header = await renderHeaderAt("/", "staff");

  expect(sessionLinksOf(header)).toEqual([
    ["Backoffice", "/backoffice"],
    ["Minha conta", "/conta"],
  ]);
  expect(within(header).getByRole("button", { name: "Sair" })).toBeDefined();
});

// The session is still being read: the place holds the placeholder alone,
// whose "Entrar" shows only with scripts off, which the E2E proves.
test("while the session is read, the session's place holds only the placeholder's 'Entrar' (C3.3, C3.12)", async () => {
  vi.mocked(usePathname).mockReturnValue("/");
  await act(async () => {
    render(<SiteHeader session={new Promise<HeaderSession>(() => {})} />);
  });

  expect(sessionLinksOf(screen.getByRole("banner"))).toEqual([
    ["Entrar", "/entrar"],
  ]);
});

test.each([
  [
    "visitor",
    [
      ["Entrar", "/entrar"],
      ["Criar conta", "/cadastro"],
    ],
    false,
  ],
  ["signed-in", [["Minha conta", "/conta"]], true],
  [
    "staff",
    [
      ["Backoffice", "/backoffice"],
      ["Minha conta", "/conta"],
    ],
    true,
  ],
] as const)(
  "the menu of a %s holds the four links and the same session's links (C3.9)",
  async (session, links, signOut) => {
    await renderHeaderAt("/quem-somos", session);

    const menu = openMenu();

    expect(linksOf(menu)).toEqual([...navigation, ...links]);
    expect(
      within(menu).queryAllByRole("button", { name: "Sair" }),
    ).toHaveLength(signOut ? 1 : 0);
  },
);

test("following a session's link in the menu closes it (C3.9)", async () => {
  await renderHeaderAt("/quem-somos", "signed-in");
  const menu = openMenu();

  fireEvent.click(within(menu).getByRole("link", { name: "Minha conta" }));

  expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
});

// A click with a modifier key, or with a button other than the main one, opens
// the link elsewhere, as a new tab, and the page stays: the four links leave
// the menu open then, and the session's do the same.
test.each([
  ["Ctrl", { ctrlKey: true }],
  ["Cmd", { metaKey: true }],
  ["Shift", { shiftKey: true }],
  ["Alt", { altKey: true }],
  ["the middle button", { button: 1 }],
])(
  "a click with %s on a session's link in the menu leaves it open (C3.9)",
  async (_, click) => {
    await renderHeaderAt("/quem-somos", "signed-in");
    const menu = openMenu();

    fireEvent.click(
      within(menu).getByRole("link", { name: "Minha conta" }),
      click,
    );

    expect(screen.getByRole("dialog", { name: "Menu" })).toBeDefined();
  },
);

// "Sair" does what the R0's does, with its message when it fails: here the
// request never reaches the server, as when the network drops.
const connectionFailure =
  "Não foi possível concluir agora. Confira a sua conexão e tente de novo.";

test("when the header's 'Sair' fails, it says so with the R0's message, as an alert (C3.2)", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));
  const header = await renderHeaderAt("/", "signed-in");

  await act(async () => {
    fireEvent.click(within(header).getByRole("button", { name: "Sair" }));
  });

  expect((await within(header).findByRole("alert")).textContent).toBe(
    connectionFailure,
  );
});

test("when the menu's 'Sair' fails, it says so with the R0's message, as an alert (C3.2, C3.9)", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));
  await renderHeaderAt("/", "signed-in");
  const menu = openMenu();

  await act(async () => {
    fireEvent.click(within(menu).getByRole("button", { name: "Sair" }));
  });

  expect((await within(menu).findByRole("alert")).textContent).toBe(
    connectionFailure,
  );
});

// The layout stays mounted between pages (C3.3), so a menu left open when the
// path changes by another way than its links, as the browser's back button,
// would stay over the new page and hold its focus.
test("a menu left open closes when the page changes, as by the browser's back button (C3.9)", async () => {
  const session = Promise.resolve<HeaderSession>("visitor");
  vi.mocked(usePathname).mockReturnValue("/quem-somos");
  let rerender: (ui: React.ReactNode) => void = () => {};
  await act(async () => {
    ({ rerender } = render(<SiteHeader session={session} />));
  });
  openMenu();

  vi.mocked(usePathname).mockReturnValue("/");
  await act(async () => {
    rerender(<SiteHeader session={session} />);
  });

  expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
});

test("the header is night whatever the page, and the menu's button is named and closed (C3.9)", async () => {
  const header = await renderHeaderAt("/");

  expect(header.classList.contains("dark")).toBe(true);
  const button = within(header).getByRole("button", { name: "Abrir menu" });
  expect(button.getAttribute("aria-expanded")).toBe("false");
});
