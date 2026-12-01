import type { Page } from "@playwright/test";
import { databaseDownUrl } from "./support/environment";
import { holderState } from "./support/holder-state";
import { expect, test } from "./support/test";

// Seam 5: the third production server of the same build, whose database is out
// of reach, as when the database drops a connection while a page renders.
test.use({ baseURL: databaseDownUrl });

// The page that failed says so in Portuguese, and trying again asks the server
// for it anew. The database is still out of reach, so the page says the same.
async function expectTheErrorPageThatTriesAgain(page: Page, pathname: string) {
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Não foi possível abrir esta página");
  await expect(page.getByRole("main")).toContainText(
    "Algo deu errado do nosso lado. Tente de novo em alguns instantes.",
  );

  const refetch = page.waitForRequest(
    (request) =>
      new URL(request.url()).pathname === pathname &&
      request.headers()["rsc"] === "1",
  );
  await page.getByRole("button", { name: "Tentar de novo" }).click();
  await refetch;
  await expect(heading).toHaveText("Não foi possível abrir esta página");
}

// The seed's holder's cookie gets past the edge, which reads no database, and
// the session gate then fails to read the session.
test.describe("signed in as a holder", () => {
  test.use({ storageState: holderState });

  test("a private page whose session cannot be read says so in Portuguese, and tries again on request", async ({
    page,
  }) => {
    await page.goto("/conta");

    await expectTheErrorPageThatTriesAgain(page, "/conta");
  });
});

// "Redefinir senha" reads its link before it shows the form, and whoever opens
// a link, an invited person among them, usually has no session.
test('"Redefinir senha" whose link cannot be read says so in Portuguese, and tries again on request', async ({
  page,
}) => {
  await page.goto("/redefinir-senha?token=token-ficticio");

  await expectTheErrorPageThatTriesAgain(page, "/redefinir-senha");
});
