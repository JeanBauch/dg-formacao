import type { Page } from "@playwright/test";
import { signInAsSeedStaff } from "./support/staff";
import { expect, test } from "./support/test";

// Seam 5, against the production server: the composition of the pages (C3.5,
// C3.14). Each kind of page has the header, night and at the top after a
// scroll to the end, and the footer or the lack of one that the spec gives it:
// the two-panel screens have none, the others have it, the backoffice's among
// them, since without it the backoffice's "not found" would differ from an
// unknown address's, and the difference would tell that the backoffice exists
// (A4.7).

const night = {
  backgroundColor: "rgb(11, 17, 30)",
  color: "rgb(255, 255, 255)",
};

// The pages are shorter than the window: a long stretch at the end of the main
// content gives them a scroll.
async function makeThePageLong(page: Page) {
  // After React has taken the page over: before it, hydration may drop a node
  // it did not render. React marks each element it owns with a key of its own.
  await page.waitForFunction(() =>
    Object.keys(document.querySelector("main")!).some((key) =>
      key.startsWith("__reactFiber"),
    ),
  );
  await page.evaluate(() => {
    const stretch = document.createElement("div");
    stretch.style.height = "3000px";
    document.querySelector("main")!.append(stretch);
  });
}

async function expectNightHeaderAfterScrollingToTheEnd(page: Page) {
  await makeThePageLong(page);
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  // A page that did not scroll would leave the header where it was whatever it
  // does: the scroll must have happened.
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  const header = page.getByRole("banner");
  await expect(header).toHaveCount(1);
  await expect(header).toBeInViewport({ ratio: 1 });
  const painted = await header.evaluate((element) => {
    const { backgroundColor, color } = getComputedStyle(element);
    return { backgroundColor, color };
  });
  expect(painted).toEqual(night);
}

async function expectFooter(page: Page, present: boolean) {
  const footer = page.getByRole("contentinfo");
  await expect(footer).toHaveCount(present ? 1 : 0);
  if (!present) return;
  const painted = await footer.evaluate((element) => {
    const { backgroundColor, color } = getComputedStyle(element);
    return { backgroundColor, color };
  });
  expect(painted).toEqual(night);
}

test("each kind of page has the night header at the top after a scroll to the end, and the footer the spec gives it (C3.5, C3.14)", async ({
  page,
}) => {
  // Anonymous, in the order of the pages.
  const anonymous = [
    { name: "the home page", path: "/", footer: true },
    {
      name: "the not-found page",
      path: "/pagina-que-nao-existe",
      footer: true,
    },
    // One of the two-panel screens: the sign-in has no footer. The others
    // share its layout.
    { name: "the sign-in screen", path: "/entrar", footer: false },
  ];
  for (const { name, path, footer } of anonymous) {
    await page.goto(path);
    await expectNightHeaderAfterScrollingToTheEnd(page);
    await expectFooter(page, footer);
    await expect(page.getByRole("main"), name).toHaveCount(1);
  }

  // A signed-in staff account: the user's page and the backoffice's home.
  await signInAsSeedStaff(page, "/backoffice");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectNightHeaderAfterScrollingToTheEnd(page);
  await expectFooter(page, true);

  await page.goto("/conta");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectNightHeaderAfterScrollingToTheEnd(page);
  await expectFooter(page, true);
});

// The two-panel screens of the spec's C6 (sign-in, sign-up, forgotten
// password, reset of a password, e-mail's confirmation) have no footer: they
// share one layout, which these addresses show.
test("the five two-panel screens have the header and no footer (C3.5)", async ({
  page,
}) => {
  for (const path of [
    "/entrar",
    "/cadastro",
    "/esqueci-a-senha",
    "/redefinir-senha",
    "/confirmar-email",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("banner"), path).toHaveCount(1);
    await expect(page.getByRole("contentinfo"), path).toHaveCount(0);
  }
});
