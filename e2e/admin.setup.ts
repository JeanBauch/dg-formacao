import { seedAdmin } from "../src/test/seed-accounts";
import { adminState } from "./support/admin-state";
import { baseUrl } from "./support/environment";
import { signInThroughTheForm } from "./support/forms";
import { expect, test as setup } from "./support/test";

// The suite signs in once per role and reuses the state (seam 5): the seed's
// admin signs in through the sign-in page, and the tests that need the header
// of a staff account start from that browser state. A sign-in ends no other
// session of the account, so the tests that sign the admin in themselves keep
// theirs, and this one stays.
setup(
  "the seed's admin signs in through the sign-in page",
  async ({ page }) => {
    await page.goto("/entrar?retorno=/");

    await signInThroughTheForm(page, seedAdmin);

    await expect(page).toHaveURL(`${baseUrl}/`);
    await page.context().storageState({ path: adminState });
  },
);
