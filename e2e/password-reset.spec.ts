import { randomUUID } from "node:crypto";
import type { Page, PlaywrightWorkerArgs } from "@playwright/test";
import { linkOf } from "../src/test/mailer";
import { seedHolder } from "../src/test/seed-accounts";
import { baseUrl } from "./support/environment";
import { formReady, signInThroughTheForm } from "./support/forms";
import { messagesArrivingTo } from "./support/mailbox";
import { expect, test } from "./support/test";

// Seam 5, against the production server with the file adapter: the tests that
// set the seed's holder's password or lock its account, which run after every
// other test (playwright.config.ts) and one at a time. Each one sets a
// password of its own and relies on none that another left, nor on a lock: a
// reset counts the failed sign-ins from zero. Nothing restores the seed's
// password, as every run makes the E2E's database anew.
const aNewPassword = () => `senha-nova-${randomUUID()}`;

// Asks for the holder's reset link on "Esqueci minha senha", as a person does,
// and answers the link the file mailbox receives.
async function askForTheLinkOnTheScreen(page: Page) {
  const arriving = await messagesArrivingTo(seedHolder.email);
  const submit = await formReady(page, "Enviar link");
  // By its role: a page reached by a link keeps the one before it in the
  // document, hidden, with its own e-mail field.
  await page
    .getByRole("textbox", { name: "E-mail", exact: true })
    .fill(seedHolder.email);
  const answer = page.waitForResponse(
    `${baseUrl}/api/auth/request-password-reset`,
  );

  await submit.click();

  expect((await answer).status()).toBe(200);
  await expect(page.getByRole("status")).toHaveText(
    /^Se houver uma conta com este e-mail/,
  );
  await expect.poll(arriving).toHaveLength(1);
  const [message] = await arriving();
  return linkOf(message);
}

// Opens the link and sets the new password on "Redefinir senha", with the
// account's e-mail, which the screen signs in with, or with the e-mail given.
// The holder gave the acceptance on signing up, so the screen does not ask it
// again, and it says the holder's 8 characters (A4.15, A4.19).
async function setThePasswordOnTheScreen(
  page: Page,
  link: string,
  password: string,
  { email = seedHolder.email } = {},
) {
  await page.goto(link);
  await expect(page).toHaveURL(/\/redefinir-senha\?token=[^&]+$/);
  const submit = await formReady(page, "Salvar a senha e entrar");
  await expect(page.getByRole("checkbox", { name: /18 anos/ })).toHaveCount(0);
  await expect(
    page.getByRole("checkbox", { name: /Termos de Uso/ }),
  ).toHaveCount(0);
  const newPassword = page.getByLabel("Senha nova", { exact: true });
  await expect(newPassword).toHaveAccessibleDescription(
    "A senha nova precisa ter pelo menos 8 caracteres.",
  );
  await page.getByLabel("E-mail da conta").fill(email);
  await newPassword.fill(password);
  await submit.click();
}

// U6: the file adapter writes a message only inside after()
// (src/infra/mailer/mailer.test.ts), so the link in the mailbox shows that
// after() ran from Better Auth's password reset callback, in a real Route
// Handler of the production server.
test("a holder who asks for a reset on the screen gets the link in the file mailbox, and with it sets a new password and is signed in (A3.12, U6)", async ({
  page,
}) => {
  await page.goto("/esqueci-a-senha");
  const link = await askForTheLinkOnTheScreen(page);

  await setThePasswordOnTheScreen(page, link, aNewPassword());

  await expect(page).toHaveURL(`${baseUrl}/conta`);
  await expect(page.getByText(seedHolder.email)).toBeVisible();
});

test('a reset link already used leads to the screen that points to "Esqueci minha senha" (A3.6)', async ({
  page,
}) => {
  await page.goto("/esqueci-a-senha");
  const link = await askForTheLinkOnTheScreen(page);
  await setThePasswordOnTheScreen(page, link, aNewPassword());
  await expect(page).toHaveURL(`${baseUrl}/conta`);

  await page.goto(link);

  await expect(page).toHaveURL(
    `${baseUrl}/redefinir-senha?error=INVALID_TOKEN`,
  );
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Este link venceu ou já foi usado. Peça um link novo para definir a senha.",
  );
  await page.getByRole("link", { name: "Esqueci minha senha" }).click();
  await expect(page).toHaveURL(`${baseUrl}/esqueci-a-senha`);
});

// An address the browser's own check takes and the server's sign-in refuses,
// as one missing its top-level domain. Refused only by the sign-in after the
// reset, it would leave the password set, the link spent and the screen
// unable to sign in.
test('on "Redefinir senha", an e-mail the sign-in would refuse is said at the e-mail field before the link is spent, and the same link then sets the password and signs in (A3.11, A2.19)', async ({
  page,
}) => {
  await page.goto("/esqueci-a-senha");
  const link = await askForTheLinkOnTheScreen(page);
  await setThePasswordOnTheScreen(page, link, aNewPassword(), {
    email: "ninguem@exemplo",
  });

  const email = page.getByLabel("E-mail da conta");
  await expect(email).toHaveAccessibleDescription(
    "Informe um e-mail válido, como nome@exemplo.com.",
  );
  await expect(email).toHaveAttribute("aria-invalid", "true");

  await email.fill(seedHolder.email);
  await page.getByRole("button", { name: "Salvar a senha e entrar" }).click();

  await expect(page).toHaveURL(`${baseUrl}/conta`);
  await expect(page.getByText(seedHolder.email)).toBeVisible();
});

// An attacker with no browser, who tries to sign in as the holder from an IP of
// its own. A test has each one try 5 sign-ins at most, all the rate limit lets
// one client make in 60 s (A2.11), and the holder, on another IP, never meets
// it. Each IP is in a /64 network of its own, which is what the limit counts,
// of the range RFC 3849 reserves for documentation, and none of them is a
// network a test's browser gets. Each attempt answers its status and its
// refusal's code.
async function attackerAt(
  playwright: PlaywrightWorkerArgs["playwright"],
  ip: string,
) {
  const requests = await playwright.request.newContext({
    baseURL: baseUrl,
    extraHTTPHeaders: { origin: baseUrl, "x-forwarded-for": ip },
  });
  const trySignIn = async (password: string) => {
    const response = await requests.post("/api/auth/sign-in/email", {
      data: { email: seedHolder.email, password },
    });
    const { code } = (await response.json()) as { code?: string };
    return `${response.status()} ${code}`;
  };
  return {
    trySignIn,
    async failInARow(times: number) {
      const answers = [];
      for (let attempt = 0; attempt < times; attempt += 1) {
        answers.push(await trySignIn("senha-errada-1"));
      }
      return answers;
    },
  };
}

const fiveWrongPasswords = Array<string>(5).fill(
  "401 INVALID_EMAIL_OR_PASSWORD",
);

test("a holder whose account is locked resets the password on the screen and is signed in at once with the new one, and an attack that goes on locks it again in 5 tries (A2.19)", async ({
  page,
  playwright,
}) => {
  const attacker = await attackerAt(playwright, "2001:db8:a77a:1::1");
  expect(await attacker.failInARow(5)).toEqual(fiveWrongPasswords);
  // The lock stops the holder's sign-in too, whatever the password (A2.16).
  await page.goto("/entrar");
  await signInThroughTheForm(page, {
    email: seedHolder.email,
    password: aNewPassword(),
  });
  await expect(page.locator("form").getByRole("alert")).toHaveText(
    "Muitas tentativas; tente de novo em alguns minutos ou redefina a senha.",
  );

  // Well within the minute of that first lock, so the sign-in below gets in
  // only because the reset counted the failures from zero.
  await page.getByRole("link", { name: "Esqueci minha senha" }).click();
  const link = await askForTheLinkOnTheScreen(page);
  const password = aNewPassword();
  await setThePasswordOnTheScreen(page, link, password);

  await expect(page).toHaveURL(`${baseUrl}/conta`);
  await expect(page.getByText(seedHolder.email)).toBeVisible();

  const another = await attackerAt(playwright, "2001:db8:a77a:2::1");
  expect(await another.failInARow(5)).toEqual(fiveWrongPasswords);
  const third = await attackerAt(playwright, "2001:db8:a77a:3::1");
  expect(await third.trySignIn(password)).toBe("429 ACCOUNT_LOCKED");
});
