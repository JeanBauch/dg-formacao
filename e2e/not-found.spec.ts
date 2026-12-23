import { stat } from "node:fs/promises";
import { expectNoAxeViolations } from "./support/axe";
import { captureScreen } from "./support/captures";
import { expectReflowAt320 } from "./support/reflow";
import {
  expectLabelsAndVisibleFocus,
  thirdPartyRequestsOf,
} from "./support/screen";
import { expect, test, threeEngines } from "./support/test";

// Seam 5, against the production server: the page of an address that no route
// matches (C4.1). The backoffice's own "not found" for an account with no
// staff role is compared with it in backoffice.spec.ts (C4.2).

const unknownAddress = "/pagina-que-nao-existe";

test("an address no route matches answers 404 with 'Página não encontrada', a way back, and noindex (C4.1)", async ({
  page,
}) => {
  const response = await page.goto(unknownAddress);

  expect(response!.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Página não encontrada",
  );
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "Início" })).toHaveAttribute(
    "href",
    "/",
  );
  await expect(main.getByRole("link", { name: "Catálogo" })).toHaveAttribute(
    "href",
    "/cursos",
  );
  expect(
    await page
      .locator('meta[name="robots"]')
      .evaluateAll((metas) =>
        metas.map((meta) => meta.getAttribute("content")),
      ),
  ).toContainEqual(expect.stringContaining("noindex"));
  // The header and the footer are the site's, and each is there once.
  await expect(page.getByRole("banner")).toHaveCount(1);
  await expect(page.getByRole("contentinfo")).toHaveCount(1);
});

test(
  "the not-found page does not scroll sideways at 320px (C4.9)",
  threeEngines,
  async ({ page }) => {
    await page.goto(unknownAddress);

    await expectReflowAt320(page);
  },
);

test("the not-found page has a visible focus on each link, and loads nothing from third parties (C4.9)", async ({
  page,
}) => {
  const thirdParties = thirdPartyRequestsOf(page);
  await page.goto(unknownAddress);

  await expectLabelsAndVisibleFocus(page);
  await page.waitForLoadState("networkidle");
  expect(thirdParties).toEqual([]);
});

test("the not-found page has no axe violation, and its captures at 320px, 768px and 1280px are left for the run (C4.9, C4.10)", async ({
  page,
}) => {
  await page.goto(unknownAddress);

  const captures: string[] = [];
  for (const width of [1280, 768, 320]) {
    await page.setViewportSize({ width, height: 720 });
    captures.push(await captureScreen(page, "nao-encontrado"));
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await expectNoAxeViolations(page);

  expect(
    captures.map((path) => path.replaceAll("\\", "/")),
    "the files of the captures",
  ).toEqual([
    "captures/nao-encontrado-1280px.png",
    "captures/nao-encontrado-768px.png",
    "captures/nao-encontrado-320px.png",
  ]);
  for (const path of captures) {
    expect((await stat(path)).size, path).toBeGreaterThan(0);
  }
});
