import { readFile, stat } from "node:fs/promises";
import type { BrowserContext, Page } from "@playwright/test";
import { seedHolder } from "../src/test/seed-accounts";
import { adminState } from "./support/admin-state";
import { expectNoAxeViolations } from "./support/axe";
import { captureScreen } from "./support/captures";
import { inE2eDatabase } from "./support/database";
import {
  baseUrl,
  closedSignUpUrl,
  databaseDownUrl,
} from "./support/environment";
import { signInThroughTheForm } from "./support/forms";
import { holderState } from "./support/holder-state";
import { moveFocus } from "./support/keyboard";
import { expectReflowAt320 } from "./support/reflow";
import {
  expectLabelsAndVisibleFocus,
  thirdPartyRequestsOf,
} from "./support/screen";
import { sessionTokenOf } from "./support/session-token";
import { expect, test, threeEngines } from "./support/test";

// Seam 5, against the production server: the session in the site's header
// (C3.2 to C3.4, C3.9, C3.12, C3.19). Which links each session gets, and the
// message of a "Sair" that fails, are the component test's
// (src/ui/site/site-header.test.tsx); what the header reads, the data layer's
// (src/data/auth/header-session.db.test.ts). Here is what needs the server and
// a browser. Only the tests whose result the engine changes run on the three
// engines (C1.7): the cookie of a sign-in, the place while the session is
// read, and the menu below 768 px. The others say why Chromium is enough.

const banner = (page: Page) => page.getByRole("banner");

// The header's own link of this name.
const headerLink = (page: Page, name: string) =>
  banner(page).getByRole("link", { name, exact: true });

// The session's place in the header, whose box must not move.
const sessionPlace = (page: Page) =>
  banner(page).locator('[data-slot="session-place"]');

// The words of the backoffice that no answer to a visitor or to an account with
// no staff role may hold (A4.7): its name, and its address in a link.
async function expectNothingOfTheBackoffice(page: Page, body: string) {
  expect(body.toLowerCase()).not.toContain("backoffice");
  expect(body).not.toMatch(/href\W+\/backoffice/);
  // Nor in the scripts the page loads: the link is the server's alone.
  const scripts = [...body.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map(
    ([, src]) => src,
  );
  expect(scripts.length).toBeGreaterThan(0);
  for (const src of scripts) {
    const script = await (await page.request.get(src)).text();
    expect(script, src).not.toContain("/backoffice");
  }
}

// Only the server's answer is read, the same in every engine: Chromium.
test("a visitor's answer for the start, as the server sends it, and its scripts, hold nothing of the backoffice (C3.2, A4.7)", async ({
  page,
}) => {
  const response = await page.request.get("/");

  expect(response.status()).toBe(200);
  await expectNothingOfTheBackoffice(page, await response.text());
});

// The public sign-up is closed on this server: its page says so itself (R0).
// The header is the same component in every engine: Chromium.
test("with the sign-up closed, a visitor's header still shows 'Criar conta' (C3.2)", async ({
  page,
}) => {
  await page.goto(`${closedSignUpUrl}/`);

  await expect(headerLink(page, "Criar conta")).toBeVisible();
  await expect(headerLink(page, "Criar conta")).toHaveAttribute(
    "href",
    "/cadastro",
  );
});

test.describe("signed in as the seed's holder", () => {
  test.use({ storageState: holderState });

  // Only the server's answer is read: Chromium.
  test("the answer for the start, as the server sends it, and its scripts, hold nothing of the backoffice (C3.2, A4.7)", async ({
    page,
  }) => {
    const response = await page.request.get("/");

    expect(response.status()).toBe(200);
    expect(await response.text()).toContain('href="/conta"');
    await expectNothingOfTheBackoffice(page, await response.text());
  });

  // A link followed inside the same layout is the router's, the same in every
  // engine: Chromium.
  test("the header has 'Minha conta' and 'Sair', and following 'Minha conta' keeps the session's place as it was; the user's page then has a 'Sair' in the header and another in the main content (C3.2, C3.3, C6.6)", async ({
    page,
  }) => {
    await page.goto("/");
    const account = headerLink(page, "Minha conta");
    await expect(account).toBeVisible();
    await expect(account).toHaveAttribute("href", "/conta");
    await expect(
      banner(page).getByRole("button", { name: "Sair" }),
    ).toBeVisible();
    for (const name of ["Entrar", "Criar conta", "Backoffice"])
      await expect(headerLink(page, name)).toHaveCount(0);
    // The node of the link, marked: a place drawn again, from its placeholder,
    // would be a new one.
    await account.evaluate((link) => link.setAttribute("data-seguido", ""));

    await account.click();

    await expect(page).toHaveURL(`${baseUrl}/conta`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Sua conta" }),
    ).toBeVisible();
    await expect(banner(page).locator("[data-seguido]")).toHaveCount(1);
    await expect(
      banner(page).getByRole("button", { name: "Sair" }),
    ).toBeVisible();
    await expect(
      page.getByRole("main").getByRole("button", { name: "Sair" }),
    ).toBeVisible();
  });

  // The header waits for nothing the browser does, and the engine plays no
  // part in what the server leaves out: Chromium.
  test.describe("with scripts off", () => {
    // The common test's watch over the policy is blind here: it listens with a
    // script of the page, which a page without scripts never runs.
    test.use({ javaScriptEnabled: false });

    test("the header shows 'Entrar', from the placeholder, and not 'Minha conta' (C3.12)", async ({
      page,
    }) => {
      await page.goto("/");

      await expect(headerLink(page, "Entrar")).toBeVisible();
      await expect(headerLink(page, "Minha conta")).toHaveCount(0);
      await expect(
        banner(page).getByRole("button", { name: "Sair" }),
      ).toHaveCount(0);
    });
  });

  // The server whose database is out of reach shares the first one's secret,
  // so the holder's cookie gets to its session read, which fails. The answer
  // is the server's: Chromium.
  test("with the database out of reach, a public page answers 200 and the header is the visitor's (C3.4)", async ({
    page,
  }) => {
    const response = await page.goto(`${databaseDownUrl}/`);

    expect(response?.status()).toBe(200);
    await expect(headerLink(page, "Entrar")).toBeVisible();
    await expect(headerLink(page, "Criar conta")).toBeVisible();
    await expect(headerLink(page, "Minha conta")).toHaveCount(0);
  });

  // The engines differ in how they stream a page and detect scripts, so all
  // three prove the placeholder never shows to a person signed in. A watch
  // installed before the page's first byte looks at the header's "Entrar" in
  // each frame the browser draws, while the page loads and once it has: a
  // frame is drawn only once the stylesheet has arrived, as the person sees
  // the page, so a link the parser has placed and the stylesheet hides is not
  // one that can be seen.
  test(
    "while the session is read, the header's 'Entrar' never shows (C3.3, C3.12)",
    threeEngines,
    async ({ page }) => {
      await page.addInitScript(() => {
        const seen = { signIn: false };
        Object.assign(window, { signInSeen: seen });
        const check = () => {
          for (const link of document.querySelectorAll(
            'header a[href="/entrar"]',
          )) {
            if (link.getClientRects().length > 0) seen.signIn = true;
          }
        };
        const everyFrame = () => {
          check();
          requestAnimationFrame(everyFrame);
        };
        requestAnimationFrame(everyFrame);
      });

      await page.goto("/");
      await expect(headerLink(page, "Minha conta")).toBeVisible();
      await page.waitForLoadState("load");

      expect(
        await page.evaluate(
          () =>
            (window as unknown as { signInSeen: { signIn: boolean } })
              .signInSeen.signIn,
        ),
      ).toBe(false);
    },
  );

  test.describe("the menu below 768px (C3.9)", () => {
    test.use({ viewport: { width: 320, height: 640 } });

    const menu = (page: Page) => page.getByRole("dialog", { name: "Menu" });

    // The panel, the trap and the closing are each engine's: the three run
    // it.
    test(
      "holds the four links, 'Minha conta' and 'Sair', keeps the focus inside, and following 'Minha conta' closes it",
      threeEngines,
      async ({ page, linkKey }) => {
        await page.goto("/");
        await page.getByRole("button", { name: "Abrir menu" }).click();
        await expect(menu(page)).toBeVisible();
        for (const name of [
          "Início",
          "Quem Somos",
          "Nossa Fé",
          "Catálogo",
          "Minha conta",
        ]) {
          await expect(menu(page).getByRole("link", { name })).toBeVisible();
        }
        await expect(
          menu(page).getByRole("button", { name: "Sair" }),
        ).toBeVisible();
        for (const name of ["Entrar", "Criar conta"])
          await expect(menu(page).getByRole("link", { name })).toHaveCount(0);

        // The close button, the four links, "Minha conta" and "Sair".
        const items = menu(page).locator("a[href], button");
        await expect(items).toHaveCount(7);
        const focusIsInside = () =>
          menu(page).evaluate((panel) =>
            panel.contains(document.activeElement),
          );
        if (linkKey !== null) {
          for (let step = 0; step < 9; step += 1) {
            await moveFocus(page, linkKey);
            expect(await focusIsInside()).toBe(true);
          }
        }
        await items.last().focus();
        await moveFocus(page, linkKey);
        await expect(items.first()).toBeFocused();
        await moveFocus(page, linkKey, { backwards: true });
        await expect(items.last()).toBeFocused();

        await menu(page).getByRole("link", { name: "Minha conta" }).click();

        await expect(page).toHaveURL(`${baseUrl}/conta`);
        await expect(menu(page)).toHaveCount(0);
      },
    );
  });
});

test.describe("signed in as the seed's admin", () => {
  test.use({ storageState: adminState });

  // A link of the server's answer, the same in every engine: Chromium.
  test("the header has 'Backoffice', which leads to the backoffice's start, beside 'Minha conta' and 'Sair' (C3.2)", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(headerLink(page, "Minha conta")).toBeVisible();
    await expect(
      banner(page).getByRole("button", { name: "Sair" }),
    ).toBeVisible();

    await headerLink(page, "Backoffice").click();

    await expect(page).toHaveURL(`${baseUrl}/backoffice`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Backoffice",
    );
  });
});

// A browser of its own, with no session, signs the seed's holder in through
// the form, which tries each engine's handling of the session's cookie, sent
// without Secure over http (Nota 4 of the F3). Its session is its own: the
// sign-out ends it alone, and the saved holder's stays.
test(
  "whoever signs in or out sees the new state in the header of the next page (C3.2)",
  threeEngines,
  async ({ page }) => {
    await page.goto("/entrar?retorno=/");
    await expect(headerLink(page, "Entrar")).toBeVisible();

    await signInThroughTheForm(page, seedHolder);

    await expect(page).toHaveURL(`${baseUrl}/`);
    await expect(headerLink(page, "Minha conta")).toBeVisible();
    await expect(headerLink(page, "Entrar")).toHaveCount(0);

    await banner(page).getByRole("button", { name: "Sair" }).click();

    await expect(page).toHaveURL(`${baseUrl}/entrar`);
    await expect(headerLink(page, "Entrar")).toBeVisible();
    await expect(headerLink(page, "Criar conta")).toBeVisible();
    await expect(headerLink(page, "Minha conta")).toHaveCount(0);
  },
);

// A browser of its own signs the seed's holder in, so the session the test
// deletes is its own, and the saved holder's stays. The click is a client
// navigation, which keeps the site's layout, and the user's page's gate sends
// it on to the sign-in by another: the sign-in has the header read the session
// again. The router's navigation is the same in every engine: Chromium.
test("a person whose session the server no longer has, who follows 'Minha conta', reaches the sign-in, which says the session expired, with the visitor's header (C3.2)", async ({
  page,
  context,
}) => {
  await page.goto("/entrar?retorno=/");
  await signInThroughTheForm(page, seedHolder);
  await expect(page).toHaveURL(`${baseUrl}/`);
  await expect(headerLink(page, "Minha conta")).toBeVisible();
  const token = await sessionTokenOf(context);
  const deleted = await inE2eDatabase(
    (sql) => sql`delete from app.session where token = ${token} returning id`,
  );
  expect(deleted).toHaveLength(1);

  await headerLink(page, "Minha conta").click();

  await expect(page).toHaveURL(`${baseUrl}/entrar?expirada=1&retorno=/conta`);
  await expect(
    page
      .getByRole("main")
      .getByText("A sua sessão expirou. Entre de novo para continuar."),
  ).toBeVisible();
  await expect(headerLink(page, "Entrar")).toBeVisible();
  await expect(headerLink(page, "Criar conta")).toBeVisible();
  await expect(headerLink(page, "Minha conta")).toHaveCount(0);
  await expect(banner(page).getByRole("button", { name: "Sair" })).toHaveCount(
    0,
  );
});

// A browser of its own signs the seed's holder in, and then loses the session's
// cookie, as when a remembered session reaches its 7 days or the person signs
// out in another tab. The click is a client navigation, which keeps the site's
// layout, and the edge, which finds no cookie, sends it on to the sign-in with
// no mark but the path to return to: the sign-in has the header read the
// session again. The router's navigation is the same in every engine:
// Chromium.
test("a person whose browser no longer holds the session's cookie, who follows 'Minha conta', reaches the sign-in with the visitor's header (C3.2)", async ({
  page,
  context,
}) => {
  await page.goto("/entrar?retorno=/");
  await signInThroughTheForm(page, seedHolder);
  await expect(page).toHaveURL(`${baseUrl}/`);
  await expect(headerLink(page, "Minha conta")).toBeVisible();
  await context.clearCookies();

  await headerLink(page, "Minha conta").click();

  // The router, which follows the edge's redirect itself, encodes the slash of
  // `retorno`, which the edge's answer leaves as it is: the address is read by
  // its parts.
  await expect(page).toHaveURL(
    (url) =>
      url.origin === baseUrl &&
      url.pathname === "/entrar" &&
      [...url.searchParams].join() === "retorno,/conta",
  );
  await expect(headerLink(page, "Entrar")).toBeVisible();
  await expect(headerLink(page, "Criar conta")).toBeVisible();
  await expect(headerLink(page, "Minha conta")).toHaveCount(0);
  await expect(banner(page).getByRole("button", { name: "Sair" })).toHaveCount(
    0,
  );
});

// The cookies a saved browser state holds, to put in a browser that has none.
async function cookiesOf(state: string) {
  const { cookies } = JSON.parse(await readFile(state, "utf8")) as {
    cookies: Parameters<BrowserContext["addCookies"]>[0];
  };
  return cookies;
}

// How much the page's layout has shifted since it started to load, as the
// browser measures it (CLS's entries), but for a shift right after an input.
// The entries already buffered reach the observer's callback in a task of
// their own, which may come before or after the timer's: the callback counts
// those it is given, and the timer takes the rest, those not yet delivered.
function layoutShiftOf(page: Page) {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        type Shift = { value: number; hadRecentInput: boolean };
        let sum = 0;
        const count = (entries: PerformanceEntryList) => {
          for (const entry of entries as unknown as Shift[])
            if (!entry.hadRecentInput) sum += entry.value;
        };
        const observer = new PerformanceObserver((list) =>
          count(list.getEntries()),
        );
        observer.observe({ type: "layout-shift", buffered: true });
        setTimeout(() => {
          count(observer.takeRecords());
          observer.disconnect();
          resolve(sum);
        }, 100);
      }),
  );
}

// The three sessions of the header, each with the cookies that make it and the
// link that shows it has arrived.
const sessions = [
  { name: "visitor", state: null, arrived: "Criar conta" },
  { name: "holder", state: holderState, arrived: "Minha conta" },
  { name: "admin", state: adminState, arrived: "Backoffice" },
] as const;

// The browser measures layout shifts only in Chromium, and the boxes are the
// stylesheet's, which the three engines read alike.
for (const width of [768, 1280]) {
  test(`at ${width}px, the navigation and the session's place stay where they are whatever the session, nothing shifts as the session arrives, and nothing scrolls sideways (C3.3)`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width, height: 720 });
    const boxes: Record<string, unknown> = {};

    for (const session of sessions) {
      await context.clearCookies();
      if (session.state !== null)
        await context.addCookies(await cookiesOf(session.state));
      await page.goto("/");
      await expect(headerLink(page, session.arrived)).toBeVisible();

      boxes[session.name] = {
        navigation: await banner(page)
          .getByRole("navigation", { name: "Navegação principal" })
          .boundingBox(),
        place: await sessionPlace(page).boundingBox(),
      };
      expect(await layoutShiftOf(page), session.name).toBe(0);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
        `${session.name}: the width the page scrolls sideways`,
      ).toBe(0);
    }

    expect(boxes.holder).toEqual(boxes.visitor);
    expect(boxes.admin).toEqual(boxes.visitor);
  });
}

// C3.19: the captures of the header and the footer as a person signed in, at
// 320, 768 and 1280 px and with the menu open at 320 px, and as the staff,
// whose header has "Backoffice" too, at 768 and 1280 px, for the person who
// checks the look. The axe reads the same screens, and the tests beside them
// check their names, their focus, their reflow and their third parties.
// Chromium.
test.describe("the captures", () => {
  // The pictures and the axe read the menu once its opening has ended.
  const animationsEnded = (page: Page) =>
    page.evaluate(() =>
      Promise.all(
        document.getAnimations().map((animation) => animation.finished),
      ),
    );

  async function expectCaptures(captures: string[], expected: string[]) {
    expect(
      captures.map((path) => path.replaceAll("\\", "/")),
      "the files of the captures",
    ).toEqual(expected);
    for (const path of captures)
      expect((await stat(path)).size, path).toBeGreaterThan(0);
  }

  // The header's session controls, in their order, each reached by the
  // keyboard after the navigation's last link, with its name, the one a
  // screen reader reads where only an icon shows, and a focus that can be
  // seen. The common helper walks the main content alone (screen.ts). The
  // widths are those of each way the header shows them: below 1280 px "Minha
  // conta" is its avatar alone, and below 1024 px "Backoffice" its icon.
  async function expectSessionControlsNamedAndFocused(
    page: Page,
    names: string[],
  ) {
    for (const width of [1280, 1024, 768]) {
      await page.setViewportSize({ width, height: 720 });
      const controls = sessionPlace(page).locator("a[href], button");
      await expect(controls).toHaveCount(names.length);
      await banner(page)
        .getByRole("navigation", { name: "Navegação principal" })
        .getByRole("link")
        .last()
        .focus();
      for (const [index, name] of names.entries()) {
        const control = controls.nth(index);
        await page.keyboard.press("Tab");
        await expect(control, `${width}px`).toBeFocused();
        await expect(control, `${width}px`).toBeVisible();
        await expect(control, `${width}px`).toHaveAccessibleName(name);
        const outline = await control.evaluate((element) => {
          const { outlineStyle, outlineWidth } = getComputedStyle(element);
          return { outlineStyle, outlineWidth };
        });
        expect(outline.outlineStyle, `${name} at ${width}px`).not.toBe("none");
        expect(
          parseFloat(outline.outlineWidth),
          `${name} at ${width}px`,
        ).toBeGreaterThan(0);
      }
    }
  }

  // At 320 px, the page and then its menu, opened, do not scroll sideways.
  async function expectReflowWithTheMenu(page: Page) {
    await page.setViewportSize({ width: 320, height: 720 });
    await expectReflowAt320(page);
    await page.getByRole("button", { name: "Abrir menu" }).click();
    await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
    await animationsEnded(page);
    await expectReflowAt320(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }

  test.describe("signed in as the seed's holder", () => {
    test.use({ storageState: holderState });

    test("the home with a person signed in has no axe violation, and its captures at 320px, 768px and 1280px, and with the menu open at 320px, are left for the run (C1.5, C3.19)", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(headerLink(page, "Minha conta")).toBeVisible();

      const captures: string[] = [];
      for (const width of [1280, 768, 320]) {
        await page.setViewportSize({ width, height: 720 });
        captures.push(await captureScreen(page, "inicio-logado"));
      }
      await page.getByRole("button", { name: "Abrir menu" }).click();
      await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
      await animationsEnded(page);
      captures.push(await captureScreen(page, "inicio-logado-menu-aberto"));
      await expectNoAxeViolations(page);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.setViewportSize({ width: 1280, height: 720 });
      await expectNoAxeViolations(page);

      await expectCaptures(captures, [
        "captures/inicio-logado-1280px.png",
        "captures/inicio-logado-768px.png",
        "captures/inicio-logado-320px.png",
        "captures/inicio-logado-menu-aberto-320px.png",
      ]);
    });

    test("the home with a person signed in has its header's 'Minha conta' and 'Sair' named, with a visible focus, at each width, a visible focus on each link, no sideways scroll at 320px, the menu open or not, and loads nothing from third parties (C1.5, C1.6, C3.2)", async ({
      page,
    }) => {
      const thirdParties = thirdPartyRequestsOf(page);
      await page.goto("/");
      await expect(headerLink(page, "Minha conta")).toBeVisible();

      await expectSessionControlsNamedAndFocused(page, ["Minha conta", "Sair"]);
      await expectLabelsAndVisibleFocus(page);
      await expectReflowWithTheMenu(page);

      await page.waitForLoadState("networkidle");
      expect(thirdParties).toEqual([]);
    });
  });

  test.describe("signed in as the seed's admin", () => {
    test.use({ storageState: adminState });

    test("the home with the staff signed in has no axe violation, and its captures at 768px and 1280px are left for the run (C1.5, C3.19)", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(headerLink(page, "Backoffice")).toBeVisible();

      const captures: string[] = [];
      for (const width of [1280, 768]) {
        await page.setViewportSize({ width, height: 720 });
        captures.push(await captureScreen(page, "inicio-equipe"));
        await expectNoAxeViolations(page);
      }

      await expectCaptures(captures, [
        "captures/inicio-equipe-1280px.png",
        "captures/inicio-equipe-768px.png",
      ]);
    });

    test("the home with the staff signed in has its header's 'Backoffice', 'Minha conta' and 'Sair' named, with a visible focus, at each width, a visible focus on each link, no sideways scroll at 320px, the menu open or not, and loads nothing from third parties (C1.5, C1.6, C3.2)", async ({
      page,
    }) => {
      const thirdParties = thirdPartyRequestsOf(page);
      await page.goto("/");
      await expect(headerLink(page, "Backoffice")).toBeVisible();

      await expectSessionControlsNamedAndFocused(page, [
        "Backoffice",
        "Minha conta",
        "Sair",
      ]);
      await expectLabelsAndVisibleFocus(page);
      await expectReflowWithTheMenu(page);

      await page.waitForLoadState("networkidle");
      expect(thirdParties).toEqual([]);
    });
  });
});
