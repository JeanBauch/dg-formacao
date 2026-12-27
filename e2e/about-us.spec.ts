import { stat } from "node:fs/promises";
import type { Locator, Page } from "@playwright/test";
import { expectNoAxeViolations } from "./support/axe";
import { captureScreen } from "./support/captures";
import { databaseDownUrl } from "./support/environment";
import { holdRequests } from "./support/hold";
import { holderState } from "./support/holder-state";
import { expectReflowAt, expectReflowAt320 } from "./support/reflow";
import {
  expectLabelsAndVisibleFocus,
  expectVisibleFocus,
  thirdPartyRequestsOf,
} from "./support/screen";
import { expect, test, threeEngines } from "./support/test";

// Seam 5, against the production server: Quem Somos, the night hero and the
// header that changes tone over it. The page's titles, texts, links and the
// photo's alternative text are the component test's
// (src/app/(site)/(public)/quem-somos/page.test.tsx).

const title = "Uma comunidade viva em Sorocaba";

const banner = (page: Page) => page.getByRole("banner");
const hero = (page: Page) => page.locator('[data-slot="night-hero"]');
const historyTitle = (page: Page) =>
  page.getByRole("heading", { level: 2, name: "Nossa história" });
const menu = (page: Page) => page.getByRole("dialog", { name: "Menu" });

// A click of the mouse at the element's place, as a person's, for what is in the
// header: Playwright's own click first scrolls the page, to take the element out
// from under `scroll-padding-top`, where the sticky header is.
async function clickInPlace(target: Locator) {
  const box = (await target.boundingBox())!;
  await target
    .page()
    .mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

const openMenu = (page: Page) =>
  clickInPlace(page.getByRole("button", { name: "Abrir menu" }));

// TOKENS.md, as the browser computes each color.
const colors = {
  night: {
    background: "rgb(11, 17, 30)",
    foreground: "rgb(255, 255, 255)",
    muted: "rgb(148, 163, 184)",
  },
  day: {
    background: "rgb(255, 255, 255)",
    foreground: "rgb(15, 23, 42)",
    muted: "rgb(100, 116, 139)",
  },
};
const primary = "rgb(220, 38, 38)";

type Tone = keyof typeof colors;

async function expectHeaderTone(page: Page, tone: Tone) {
  await expect(banner(page)).toHaveCSS(
    "background-color",
    colors[tone].background,
  );
  await expect(banner(page)).toHaveCSS("color", colors[tone].foreground);
}

// A web font that arrives late changes the lines of a text, and with them the
// place of what comes after: a position is read once the fonts are there.
const fontsReady = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
  });

// The scroll position at which the hero's end reaches the header's lower edge.
async function heroEndUnderHeader(page: Page) {
  await fontsReady(page);
  const end = await hero(page).evaluate(
    (element) => element.getBoundingClientRect().bottom + window.scrollY,
  );
  const header = (await banner(page).boundingBox())!;
  return end - header.height;
}

const scrollTo = (page: Page, y: number) =>
  page.evaluate((top) => window.scrollTo(0, top), y);

async function scrollPastTheHero(page: Page) {
  await scrollTo(page, Math.ceil(await heroEndUnderHeader(page)));
  await expectHeaderTone(page, "day");
}

// The pictures and the axe read the page once its transitions and the menu's
// opening have ended.
const animationsEnded = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => document.getAnimations().length))
    .toBe(0);

// Waits until the page has answered its last scroll, for an assertion that the
// tone did NOT change, which the old tone would pass at once. An observer made
// after the scroll hears of it in the same turn as the hero's, and after it,
// since the browser tells the observers in the order they were made. Then the
// change of tone, if there was one, runs to its end.
async function scrollObserved(page: Page) {
  await page.evaluate(async () => {
    await new Promise<void>((resolve) => {
      const probe = new IntersectionObserver(() => {
        probe.disconnect();
        resolve();
      });
      probe.observe(document.documentElement);
    });
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
  await animationsEnded(page);
}

for (const size of [
  { width: 320, height: 640 },
  { width: 1280, height: 720 },
]) {
  test(
    `at ${size.width}px, the header is night over the hero, day once the hero's end passes under it, and night again at the top (C3.13)`,
    threeEngines,
    async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto("/quem-somos");
      await expectHeaderTone(page, "night");
      const end = await heroEndUnderHeader(page);

      await scrollTo(page, Math.floor(end) - 2);
      await scrollObserved(page);
      await expectHeaderTone(page, "night");
      await scrollTo(page, Math.ceil(end));
      await expectHeaderTone(page, "day");
      // The end of the page, where the night footer may pass under the header:
      // only the hero darkens it.
      await scrollTo(page, 100_000);
      await scrollObserved(page);
      await expectHeaderTone(page, "day");
      await scrollTo(page, 0);
      await expectHeaderTone(page, "night");
    },
  );
}

// The header's height is in rem: with a larger default font on an open page, the
// header is taller, and the tone still changes at its lower edge.
test("when the text grows on the open page, the header still turns day once the hero's end passes under it (C3.13)", async ({
  page,
}) => {
  await page.goto("/quem-somos");
  await expectHeaderTone(page, "night");
  const before = (await banner(page).boundingBox())!.height;

  await page.evaluate(() => {
    document.documentElement.style.fontSize = "32px";
  });

  await expect
    .poll(async () => (await banner(page).boundingBox())!.height)
    .toBe(before * 2);
  // The hero's button grows to its new size in a transition, and the hero with it.
  await animationsEnded(page);
  const end = await heroEndUnderHeader(page);
  await scrollTo(page, Math.floor(end) - 2);
  await scrollObserved(page);
  await expectHeaderTone(page, "night");
  await scrollTo(page, Math.ceil(end));
  await expectHeaderTone(page, "day");
});

// Watches every frame the browser is about to draw, and counts those that show
// Quem Somos scrolled past its hero, and those of them with a night header.
// The frame is read in a ResizeObserver's callback, which runs after every
// requestAnimationFrame callback and before the paint.
async function watchFramesPastTheHero(page: Page) {
  await page.evaluate(() => {
    const seen = { frames: 0, night: 0 };
    Object.assign(window, { framesSeen: seen });
    const probe = document.createElement("div");
    probe.style.cssText = "position:fixed;visibility:hidden;height:1px";
    document.body.append(probe);
    new ResizeObserver(() => {
      if (location.pathname !== "/quem-somos") return;
      const section = document.querySelector('[data-slot="night-hero"]');
      const header = document.querySelector("header")!;
      if (!section?.getClientRects().length) return;
      const end = section.getBoundingClientRect().bottom;
      if (end >= header.getBoundingClientRect().bottom + 1) return;
      seen.frames += 1;
      if (header.classList.contains("dark")) seen.night += 1;
    }).observe(probe);
    let width = 1;
    const everyFrame = () => {
      width = 3 - width;
      probe.style.width = `${width}px`;
      requestAnimationFrame(everyFrame);
    };
    requestAnimationFrame(everyFrame);
  });
}

const framesSeen = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { framesSeen: { frames: number; night: number } })
        .framesSeen,
  );

test(
  "a link to a page of fixed color turns the header night, and the browser's back button brings the tone of where the page reopens, with no night frame (C3.15)",
  threeEngines,
  async ({ page }) => {
    await page.goto("/quem-somos");
    await scrollPastTheHero(page);
    const position = await page.evaluate(() => window.scrollY);

    await clickInPlace(banner(page).getByRole("link", { name: "Início" }));

    await expect(
      page.getByRole("heading", { level: 1, name: "DG Formação" }),
    ).toBeVisible();
    await expectHeaderTone(page, "night");

    await watchFramesPastTheHero(page);
    await page.goBack();

    await expect(
      page.getByRole("heading", { level: 1, name: title }),
    ).toBeAttached();
    await expectHeaderTone(page, "day");
    expect(await page.evaluate(() => window.scrollY)).toBe(position);
    await expect
      .poll(async () => (await framesSeen(page)).frames)
      .toBeGreaterThan(2);
    expect((await framesSeen(page)).night).toBe(0);

    // The observation starts again: the top is night.
    await scrollTo(page, 0);
    await expectHeaderTone(page, "night");
  },
);

// Each element of `root`, and the root itself, that has an animation or a
// transition that takes any time.
const movingParts = (root: Locator) =>
  root.evaluate((element) =>
    [element, ...element.querySelectorAll("*")]
      .filter((part) => {
        const style = getComputedStyle(part);
        const transitions =
          style.transitionProperty !== "none" &&
          style.transitionDuration
            .split(",")
            .some((duration) => parseFloat(duration) > 0);
        return transitions || style.animationName !== "none";
      })
      .map((part) => part.outerHTML.slice(0, 120)),
  );

test("under reduced motion, neither the header's change of tone nor the menu has a transition or an animation (C3.16)", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/quem-somos");
  await expectHeaderTone(page, "night");
  expect(await movingParts(banner(page))).toEqual([]);

  await scrollTo(page, Math.ceil(await heroEndUnderHeader(page)));
  await expect(banner(page)).not.toHaveClass(/(^| )dark( |$)/);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  expect(await movingParts(banner(page))).toEqual([]);

  await openMenu(page);
  await expect(menu(page)).toBeVisible();
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  expect(await movingParts(menu(page))).toEqual([]);
  expect(
    await movingParts(page.locator('[data-slot="sheet-overlay"]')),
  ).toEqual([]);
});

// The header's own texts and icons, each with the pair it uses in either tone.
// An icon takes its link's or button's color.
async function expectHeaderPairs(page: Page, tone: Tone, width: number) {
  const { foreground, muted } = colors[tone];
  await expectHeaderTone(page, tone);
  const header = banner(page);
  await expect(header).toHaveCSS("opacity", "1");
  await expect(header.getByText("DG Formação", { exact: true })).toHaveCSS(
    "color",
    foreground,
  );
  await expect(header.getByText("IBAV Sorocaba")).toHaveCSS("color", muted);
  if (width < 768) {
    await expect(header.getByRole("button", { name: "Abrir menu" })).toHaveCSS(
      "color",
      foreground,
    );
    return;
  }
  const nav = header.getByRole("navigation", { name: "Navegação principal" });
  await expect(nav.getByRole("link", { name: "Quem Somos" })).toHaveCSS(
    "color",
    foreground,
  );
  await expect(nav.getByRole("link", { name: "Início" })).toHaveCSS(
    "color",
    muted,
  );
  await expect(header.getByRole("link", { name: "Entrar" })).toHaveCSS(
    "color",
    foreground,
  );
  const signUp = header.getByRole("link", { name: "Criar conta" });
  await expect(signUp).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(signUp).toHaveCSS("background-color", primary);
}

// The menu's tone is the header's (C3.17).
async function expectMenuPairs(page: Page, tone: Tone) {
  const { background, foreground, muted } = colors[tone];
  await expect(menu(page)).toHaveCSS("background-color", background);
  await expect(menu(page)).toHaveCSS("color", foreground);
  await expect(menu(page).getByRole("link", { name: "Quem Somos" })).toHaveCSS(
    "color",
    foreground,
  );
  await expect(menu(page).getByRole("link", { name: "Início" })).toHaveCSS(
    "color",
    muted,
  );
  await expect(menu(page).getByRole("link", { name: "Entrar" })).toHaveCSS(
    "color",
    foreground,
  );
  await expect(
    menu(page).getByRole("button", { name: "Fechar menu" }),
  ).toHaveCSS("color", foreground);
}

for (const size of [
  { width: 320, height: 640 },
  { width: 1280, height: 720 },
]) {
  test(`at ${size.width}px, the header is opaque in both tones, with the checked pairs, its menu takes its tone, and the axe passes (C3.17, C3.18)`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await page.goto("/quem-somos");

    for (const tone of ["night", "day"] as const) {
      if (tone === "day") await scrollPastTheHero(page);
      await expectHeaderPairs(page, tone, size.width);
      await animationsEnded(page);
      await expectNoAxeViolations(page);
      if (size.width >= 768) continue;
      await openMenu(page);
      await expectMenuPairs(page, tone);
      await animationsEnded(page);
      await expectNoAxeViolations(page);
      await page.keyboard.press("Escape");
      await expect(menu(page)).toHaveCount(0);
    }
  });
}

// The page left behind takes the tone back to night while the menu still closes.
// Its closing is slowed down, so the new page is there before it ends.
for (const leaving of ["a link of the menu", "the browser's back button"]) {
  test(`the menu opened in day stays in day while it closes, when the page is left by ${leaving} (C3.17)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/");
    await openMenu(page);
    await menu(page).getByRole("link", { name: "Quem Somos" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: title }),
    ).toBeVisible();
    await expect(menu(page)).toHaveCount(0);
    await scrollPastTheHero(page);
    await openMenu(page);
    await animationsEnded(page);
    await expectMenuPairs(page, "day");
    await page.addStyleTag({
      content:
        '[data-slot="sheet-content"][data-state="closed"] { animation-duration: 3s !important; }',
    });

    if (leaving === "a link of the menu")
      await menu(page).getByRole("link", { name: "Início" }).click();
    else await page.goBack();

    // By their slot: the menu that closes still hides the page from the roles.
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('[data-slot="site-header"]')).toHaveCSS(
      "background-color",
      colors.night.background,
    );
    const panel = page.locator('[data-slot="sheet-content"]');
    await expect(panel).toHaveAttribute("data-state", "closed");
    expect(
      await panel.evaluate((element) => {
        const { backgroundColor, color } = getComputedStyle(element);
        return { backgroundColor, color };
      }),
    ).toEqual({
      backgroundColor: colors.day.background,
      color: colors.day.foreground,
    });
    await expect(panel).toHaveCount(0);
  });
}

test("the menu open in day follows the header to night and to day again, when the browser's back and forward buttons scroll the same page (C3.17)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/quem-somos");
  await page.getByRole("link", { name: "Conhecer Nossa História" }).click();
  await expectHeaderTone(page, "day");
  await openMenu(page);
  await expectMenuPairs(page, "day");
  // By its slot: the open menu hides the header from the roles.
  const header = page.locator('[data-slot="site-header"]');

  await page.goBack();

  await expect(header).toHaveCSS("background-color", colors.night.background);
  await expectMenuPairs(page, "night");

  await page.goForward();

  await expect(header).toHaveCSS("background-color", colors.day.background);
  await expectMenuPairs(page, "day");
});

test.describe("signed in as the seed's holder", () => {
  test.use({ storageState: holderState });

  test("'Minha conta' has its avatar's circle in night alone, and 'Sair' the muted color of each tone (C3.18)", async ({
    page,
  }) => {
    await page.goto("/quem-somos");
    const avatar = banner(page)
      .getByRole("link", { name: "Minha conta" })
      .locator("span")
      .first();
    const signOut = banner(page).getByRole("button", { name: "Sair" });
    await expect(avatar).toHaveCSS(
      "background-color",
      "rgba(255, 255, 255, 0.1)",
    );
    await expect(signOut).toHaveCSS("color", colors.night.muted);

    await scrollPastTheHero(page);

    // In day, primary on the background, D12: on a circle it would be a pair
    // TOKENS.md does not have.
    await expect(avatar).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(avatar).toHaveCSS("color", primary);
    await expect(signOut).toHaveCSS("color", colors.day.muted);
    await animationsEnded(page);
    await expectNoAxeViolations(page);
  });

  test("the captures of Quem Somos scrolled, with a person signed in, at 320px, 768px and 1280px, are left for the run (C3.19)", async ({
    page,
  }) => {
    for (const width of [1280, 768, 320]) {
      await page.setViewportSize({ width, height: 720 });
      await page.goto("/quem-somos");
      await page.waitForLoadState("networkidle");
      await scrollPastTheHero(page);
      await animationsEnded(page);
      const path = await captureScreen(page, "quem-somos-rolada-logado", {
        fullPage: false,
      });
      expect((await stat(path)).size, path).toBeGreaterThan(0);
    }
  });
});

test("'Conhecer Nossa História', followed by the keyboard, leaves the section's title below the header, in day, and the next Tab goes past it (C7.5)", async ({
  page,
}) => {
  await page.goto("/quem-somos");
  const link = page.getByRole("link", { name: "Conhecer Nossa História" });
  await page.locator("main").focus();
  await page.keyboard.press("Tab");
  await expect(link).toBeFocused();

  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(/#historia$/);
  await expectHeaderTone(page, "day");
  await expect(historyTitle(page)).toBeInViewport({ ratio: 1 });
  const header = (await banner(page).boundingBox())!;
  const heading = (await historyTitle(page).boundingBox())!;
  expect(heading.y).toBeGreaterThanOrEqual(header.y + header.height);
  // The keyboard goes on from the section, which has no control: the next one
  // is the first after it, the footer's.
  await expect(page.locator("#historia")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("contentinfo").locator("a[href]").first(),
  ).toBeFocused();
});

// The address already has the section when the link is followed: the router sees
// no change of address, and the page scrolls all the same.
for (const start of ["followed before", "opened by its address"]) {
  test(`'Conhecer Nossa História' leads to the section again from the top, with the section ${start}, and the header's 'Quem Somos' then leads to the top (C7.5)`, async ({
    page,
  }) => {
    const link = page.getByRole("link", { name: "Conhecer Nossa História" });
    if (start === "followed before") {
      await page.goto("/quem-somos");
      await link.click();
    } else await page.goto("/quem-somos#historia");
    await expect(page).toHaveURL(/#historia$/);
    await expectHeaderTone(page, "day");
    await scrollTo(page, 0);
    await expectHeaderTone(page, "night");

    await link.click();

    await expectHeaderTone(page, "day");
    await expect(historyTitle(page)).toBeInViewport({ ratio: 1 });
    await expect(page.locator("#historia")).toBeFocused();

    await clickInPlace(banner(page).getByRole("link", { name: "Quem Somos" }));

    await expect(page).toHaveURL(/\/quem-somos$/);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expectHeaderTone(page, "night");
  });
}

test("in forced colors, 'Nossa história' has an outline only while it has the focus (C7.5)", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/quem-somos");
  const section = page.locator("#historia");
  await expect(section).toHaveCSS("outline-style", "none");

  await page.getByRole("link", { name: "Conhecer Nossa História" }).click();

  await expect(section).toBeFocused();
  await expect(section).toHaveCSS("outline-style", "solid");
});

test("after 'Conhecer Nossa História' and a link to another page, the browser's back button shows Quem Somos again, where it was (C7.5, C3.15)", async ({
  page,
}) => {
  await page.goto("/quem-somos");
  await page.getByRole("link", { name: "Conhecer Nossa História" }).click();
  await expect(page).toHaveURL(/#historia$/);
  await expectHeaderTone(page, "day");
  await clickInPlace(banner(page).getByRole("link", { name: "Início" }));
  await expect(
    page.getByRole("heading", { level: 1, name: "DG Formação" }),
  ).toBeVisible();

  await page.goBack();

  await expect(page).toHaveURL(/\/quem-somos#historia$/);
  await expect(historyTitle(page)).toBeInViewport({ ratio: 1 });
  await expectHeaderTone(page, "day");
});

test("while the hero's photo loads, its frame has the muted color of the night and the hero's size, nothing moves as it arrives, and no address is data: (C2.4)", async ({
  page,
}) => {
  const requested: string[] = [];
  page.on("request", (request) => requested.push(request.url()));
  const release = await holdRequests(page, "**/photos/**");
  await page.goto("/quem-somos", { waitUntil: "domcontentloaded" });
  const image = hero(page).locator("img");
  const frame = image.locator("xpath=../..");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(frame).toHaveCSS("background-color", "rgb(30, 41, 59)");
  expect(
    await image.evaluate((img) => (img as HTMLImageElement).complete),
  ).toBe(false);
  await fontsReady(page);
  const frameBefore = await frame.boundingBox();
  const headingBefore = await heading.boundingBox();
  expect(frameBefore).toEqual(await hero(page).boundingBox());

  release();

  await expect
    .poll(() =>
      image.evaluate((img) => (img as HTMLImageElement).naturalWidth > 0),
    )
    .toBe(true);
  expect(await frame.boundingBox()).toEqual(frameBefore);
  expect(await heading.boundingBox()).toEqual(headingBefore);
  expect(requested.filter((url) => url.startsWith("data:"))).toEqual([]);
  expect(
    await page
      .locator("main *")
      .evaluateAll((elements) =>
        elements
          .filter((element) =>
            [
              element.getAttribute("src"),
              element.getAttribute("srcset"),
              element.getAttribute("style"),
              getComputedStyle(element).backgroundImage,
            ].some((value) => value?.includes("data:")),
          )
          .map((element) => element.outerHTML.slice(0, 120)),
      ),
  ).toEqual([]);
});

// The smallest variant for the narrowest window, and the largest for a window
// of 1280px, at one device pixel per CSS pixel, and none over 300 KB.
for (const { width, variant } of [
  { width: 320, variant: 480 },
  { width: 1280, variant: 1376 },
]) {
  test(`at ${width}px, the browser receives the AVIF of ${variant}px of the hero's photo, under 300 KB (C2.2, NF-C3)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 720 });
    const answered = page.waitForResponse((response) =>
      new URL(response.url()).pathname.startsWith("/photos/about-hero-"),
    );

    await page.goto("/quem-somos");

    const response = await answered;
    const name = new RegExp(`/photos/about-hero-${variant}\\.\\w+\\.avif$`);
    await expect
      .poll(() =>
        hero(page)
          .locator("img")
          .evaluate((img) => (img as HTMLImageElement).currentSrc),
      )
      .toMatch(name);
    expect(response.url()).toMatch(name);
    expect((await response.body()).length).toBeLessThanOrEqual(300 * 1024);
  });
}

// Only the server's answer is read, with no browser.
test("with the database out of reach, Quem Somos answers 200 with its whole text, in less than 1s (NF-C4)", async ({
  request,
}) => {
  const started = Date.now();
  const response = await request.get(`${databaseDownUrl}/quem-somos`);
  const html = await response.text();
  const took = Date.now() - started;

  expect(response.status()).toBe(200);
  for (const text of [
    title,
    "Somos a Igreja Batista Água Viva — uma comunidade fundada no amor de Deus e comprometida com o crescimento de cada pessoa.",
    "A IBAV Sorocaba nasceu em 2001",
    "Ao longo desses mais de 20 anos",
    "Cada geração encontrou aqui um lar",
    "Fazer discípulos de Jesus Cristo",
    "Ser uma igreja de impacto",
  ])
    expect(html).toContain(text);
  expect(took).toBeLessThan(1000);
});

test(
  "Quem Somos does not scroll sideways at 320px, at the top or scrolled (C7.8)",
  threeEngines,
  async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto("/quem-somos");

    await expectReflowAt320(page);
    await scrollPastTheHero(page);
    await expectReflowAt320(page);
  },
);

// The lower edge of each wider layout; 1280px is where "Minha conta" shows its
// text.
test("Quem Somos does not scroll sideways at 768px, 1024px and 1280px, at the top or scrolled (C7.8)", async ({
  page,
}) => {
  await page.goto("/quem-somos");

  for (const width of [768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    await scrollTo(page, 0);
    await expectReflowAt(page, width);
    await scrollPastTheHero(page);
    await expectReflowAt(page, width);
  }
});

test("Quem Somos has one main title and its sections' titles in order, and, at the top and scrolled, a visible focus on each control, the header's in day included, no axe violation and nothing loaded from third parties (C7.8)", async ({
  page,
}) => {
  const thirdParties = thirdPartyRequestsOf(page);
  await page.goto("/quem-somos");

  expect(
    await page
      .getByRole("main")
      .getByRole("heading")
      .evaluateAll((headings) =>
        headings.map((heading) => [heading.tagName, heading.textContent]),
      ),
  ).toEqual([
    ["H1", title],
    ["H2", "Nossa história"],
    ["H3", "Missão"],
    ["H3", "Visão"],
  ]);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expectNoAxeViolations(page);
  await expectLabelsAndVisibleFocus(page);

  await scrollPastTheHero(page);
  await animationsEnded(page);
  await expectNoAxeViolations(page);
  // The header's controls, from the first to the last. As a control of the
  // sticky header takes the focus, the browser scrolls the page up, because of
  // `scroll-padding-top`: the page is scrolled down again, so each focus is
  // seen on the header in day.
  const controls = await banner(page).locator("a[href]:visible").all();
  expect(controls).toHaveLength(8);
  await controls[0].focus();
  for (const [index, control] of controls.entries()) {
    if (index > 0) await page.keyboard.press("Tab");
    await scrollPastTheHero(page);
    await expectVisibleFocus(control);
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  // The next is the hero's link, which the scroll had left behind.
  await page.keyboard.press("Tab");
  const historyLink = page.getByRole("link", {
    name: "Conhecer Nossa História",
  });
  await expectVisibleFocus(historyLink);
  await expect(historyLink).toBeInViewport({ ratio: 1 });
  await page.waitForLoadState("networkidle");
  expect(thirdParties).toEqual([]);
});

test("the captures of Quem Somos at the top and scrolled, at 320px, 768px and 1280px, and with the menu open at 320px in each tone, are left for the run (C3.19)", async ({
  page,
}) => {
  const captures: string[] = [];
  for (const width of [1280, 768, 320]) {
    await page.setViewportSize({ width, height: 720 });
    await page.goto("/quem-somos");
    await page.waitForLoadState("networkidle");
    captures.push(await captureScreen(page, "quem-somos-topo"));
    await scrollPastTheHero(page);
    await animationsEnded(page);
    captures.push(
      await captureScreen(page, "quem-somos-rolada", { fullPage: false }),
    );
  }
  // The window is at 320px, scrolled.
  for (const tone of ["dia", "noite"]) {
    if (tone === "noite") {
      await scrollTo(page, 0);
      await expectHeaderTone(page, "night");
    }
    await openMenu(page);
    await expect(menu(page)).toBeVisible();
    await animationsEnded(page);
    captures.push(
      await captureScreen(page, `quem-somos-menu-${tone}`, { fullPage: false }),
    );
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);
  }

  for (const path of captures)
    expect((await stat(path)).size, path).toBeGreaterThan(0);
});
