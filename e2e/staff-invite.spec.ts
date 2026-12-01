import type { Page } from "@playwright/test";
import { linkOf } from "../src/test/mailer";
import { seedInstructor } from "../src/test/seed-accounts";
import { inE2eDatabase } from "./support/database";
import { baseUrl } from "./support/environment";
import { askForTheLinkOnTheScreen } from "./support/forgotten-password";
import { formReady } from "./support/forms";
import { messagesTo } from "./support/mailbox";
import {
  expectLabelsAndVisibleFocus,
  thirdPartyRequestsOf,
} from "./support/screen";
import {
  fillTheInvite,
  invitedEmail,
  inviteOnTheScreen,
  inviteScreen,
  inviteSent,
  signInAsSeedStaff,
} from "./support/staff";
import { expect, test } from "./support/test";

// Seam 5, against the production server with the file adapter: the invite
// screen of the backoffice, and the password the invited person sets on
// "Redefinir senha" by the invite's link. The seed's admin signs in through the
// sign-in page in a browser of the test's own, so the sign-in is recent and
// ends no session: these tests run alongside the others. Each invites a
// person of its own (`invitedEmail`), and only that person's password is set.

// The invite's link, the one message the invited person has received.
async function inviteLinkOf(email: string) {
  await expect.poll(() => messagesTo(email)).toHaveLength(1);
  const [message] = await messagesTo(email);
  expect(message.subject).toBe("Convite para a equipe");
  return linkOf(message);
}

// A person of the test's own, invited as an instructor.
const anInstructor = (email: string) =>
  ({ name: "Ana Fictícia", email, role: "Instrutor" }) as const;

// The seed's admin signs in and invites the person on the invite screen, and
// the invite's link reaches them.
async function inviteAsTheSeedAdmin(page: Page, email: string) {
  await signInAsSeedStaff(page, inviteScreen);
  await inviteOnTheScreen(page, anInstructor(email));
  return inviteLinkOf(email);
}

// The invited person opens the link in a browser of their own: one without
// the admin's session.
async function invitedPersonsLink(page: Page, email: string) {
  const link = await inviteAsTheSeedAdmin(page, email);
  await page.context().clearCookies();
  return link;
}

// The documents of the consent rows of the account with this e-mail, in
// alphabetical order: the column is an enum, which sorts in its own order.
function consentsOf(email: string) {
  return inE2eDatabase(
    (sql) => sql`
      select c.document from app.consents c
      join app."user" u on u.id = c.user_id
      where u.email = ${email} order by c.document::text`,
  );
}

// The fields of "Redefinir senha", as its person sees them.
function resetScreen(page: Page) {
  return {
    email: page.getByLabel("E-mail da conta"),
    password: page.getByLabel("Senha nova", { exact: true }),
    adultDeclaration: page.getByLabel("Declaro que tenho 18 anos ou mais."),
    acceptance: page.getByLabel(
      "Li e aceito os Termos de Uso e a Política de Privacidade",
    ),
  };
}

const staffMinimum = "A senha nova precisa ter pelo menos 12 caracteres.";

// A password of exactly 12 characters, the staff's shortest (A4.19).
const twelveCharacters = "senha-12-car";

test("the invite screen, as an admin who has just signed in opens it, has labels and a visible focus, and loads nothing from third parties", async ({
  page,
}) => {
  const thirdParties = thirdPartyRequestsOf(page);

  await signInAsSeedStaff(page, inviteScreen);

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Convidar para a equipe",
  );
  await formReady(page, "Enviar convite");
  await expectLabelsAndVisibleFocus(page);
  await page.waitForLoadState("networkidle");
  expect(thirdParties).toEqual([]);
});

// The backoffice is visible to an instructor, so the screen is too, and says
// that inviting is not theirs to do (section 4). The seed's instructor signs in
// in a browser of the test's own.
test("an instructor who opens the invite screen is told that inviting is not theirs to do, and gets no form", async ({
  page,
}) => {
  await signInAsSeedStaff(page, inviteScreen, seedInstructor);

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Convidar para a equipe",
  );
  await expect(
    page.getByText(
      "Você não tem permissão para convidar pessoas para a equipe.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Enviar convite" }),
  ).toHaveCount(0);
});

// Sent again, the same fields would be refused as an e-mail that has an
// account (A4.3).
test("an admin who invites a person is told that the invite went, and the form is cleared for the next one while the message stays", async ({
  page,
}) => {
  await signInAsSeedStaff(page, inviteScreen);

  await inviteOnTheScreen(page, anInstructor(invitedEmail()));

  await expect(page.getByLabel("Nome completo")).toHaveValue("");
  await expect(page.getByLabel("E-mail")).toHaveValue("");
  await expect(page.getByLabel("Instrutor", { exact: true })).not.toBeChecked();
  await expect(page.getByLabel("Admin", { exact: true })).not.toBeChecked();
  await expect(page.getByRole("status")).toHaveText(inviteSent);
});

// The invite is a Server Action, which the browser posts to the screen's own
// address. Its call is cut before it reaches the server, as when the network
// drops (CODING_STANDARDS.md, Errors).
test("an invite whose call never reaches the server says so on the form, and the admin can send it again", async ({
  page,
}) => {
  await signInAsSeedStaff(page, inviteScreen);
  await page.route(`${baseUrl}${inviteScreen}`, (route) =>
    route.request().method() === "POST"
      ? route.abort("internetdisconnected")
      : route.fallback(),
  );
  const submit = await fillTheInvite(page, anInstructor(invitedEmail()));

  await submit.click();

  // The form's own alert: Next's route announcer is an alert too.
  await expect(page.locator("form").getByRole("alert")).toHaveText(
    "Não foi possível enviar o convite agora. Tente de novo em alguns instantes.",
  );
  await expect(submit).toBeEnabled();
});

test("an invited person who opens the invite's link is asked the sign-up's acceptance: without it nothing is recorded and the password is not set, and with it the password is set and the person is signed in (A4.15)", async ({
  page,
}) => {
  const email = invitedEmail();
  const link = await invitedPersonsLink(page, email);

  await page.goto(link);

  await expect(page).toHaveURL(/\/redefinir-senha\?token=[^&]+$/);
  const submit = await formReady(page, "Salvar a senha e entrar");
  await expectLabelsAndVisibleFocus(page);
  const screen = resetScreen(page);
  await screen.email.fill(email);
  await screen.password.fill(twelveCharacters);

  await submit.click();
  await expect(screen.adultDeclaration).toHaveAccessibleDescription(
    "Confirme que você tem 18 anos ou mais para definir a senha.",
  );
  await expect(screen.adultDeclaration).toHaveAttribute("aria-invalid", "true");
  expect(await consentsOf(email)).toEqual([]);

  await screen.adultDeclaration.check();
  await submit.click();
  await expect(screen.acceptance).toHaveAccessibleDescription(
    "Aceite os Termos de Uso e a Política de Privacidade para definir a senha.",
  );
  await expect(screen.acceptance).toHaveAttribute("aria-invalid", "true");
  expect(await consentsOf(email)).toEqual([]);

  // The same link sets the password: the refusals left it unused.
  await screen.acceptance.check();
  await submit.click();

  await expect(page).toHaveURL(`${baseUrl}/conta`);
  await expect(page.getByText(email)).toBeVisible();
  expect(await consentsOf(email)).toEqual([
    { document: "adult_declaration" },
    { document: "privacy_policy" },
    { document: "terms_of_use" },
  ]);
});

test("an invited person sees the staff's 12 characters on the invite's link, a shorter password is refused at its field, and the same link then sets one of 12 (A4.19)", async ({
  page,
}) => {
  const email = invitedEmail();
  const link = await invitedPersonsLink(page, email);
  await page.goto(link);
  const submit = await formReady(page, "Salvar a senha e entrar");
  const screen = resetScreen(page);
  await expect(screen.password).toHaveAccessibleDescription(staffMinimum);
  await screen.email.fill(email);
  await screen.adultDeclaration.check();
  await screen.acceptance.check();
  await screen.password.fill("senha-11-ch");

  await submit.click();

  await expect(screen.password).toHaveAccessibleDescription(
    `${staffMinimum} Use uma senha de pelo menos 12 caracteres.`,
  );
  await expect(screen.password).toHaveAttribute("aria-invalid", "true");

  await screen.password.fill(twelveCharacters);
  await submit.click();

  await expect(page).toHaveURL(`${baseUrl}/conta`);
  await expect(page.getByText(email)).toBeVisible();
});

// No test can wait the 30 minutes of a link (A3.6), so the invite's link is
// made to expire in the database. Its token is the last segment of its path,
// and Better Auth keeps it as the identifier of a password reset: one row, or
// the link is not where this expects it.
async function expireTheLink(link: string) {
  const token = new URL(link).pathname.split("/").pop();
  const expired = await inE2eDatabase(
    (sql) => sql`
      update app.verification set expires_at = now() - interval '1 second'
      where identifier = ${`reset-password:${token}`} returning id`,
  );
  expect(expired, "the invite's link, by its token").toHaveLength(1);
}

test('an invite\'s link that has expired leads to the screen that points to "Esqueci minha senha", whose new link asks the acceptance and the 12 characters, sets the password and signs in, with the e-mail verified (A4.16)', async ({
  page,
}) => {
  const email = invitedEmail();
  const link = await inviteAsTheSeedAdmin(page, email);
  await expireTheLink(link);
  // The e-mail has an account, so the admin cannot invite it again (A4.3),
  // and the screen says the person's way.
  const inviteAgain = await fillTheInvite(page, anInstructor(email));
  await inviteAgain.click();
  await expect(page.getByLabel("E-mail")).toHaveAccessibleDescription(
    'Já existe uma conta com este e-mail. Se for de um convite que venceu, a pessoa define a senha em "Esqueci minha senha".',
  );
  await page.context().clearCookies();

  await page.goto(link);

  await expect(page).toHaveURL(
    `${baseUrl}/redefinir-senha?error=INVALID_TOKEN`,
  );
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Este link venceu ou já foi usado. Peça um link novo para definir a senha.",
  );
  await page.getByRole("link", { name: "Esqueci minha senha" }).click();
  await expect(page).toHaveURL(`${baseUrl}/esqueci-a-senha`);
  const newLink = await askForTheLinkOnTheScreen(page, email);

  await page.goto(newLink);
  const submit = await formReady(page, "Salvar a senha e entrar");
  const screen = resetScreen(page);
  await expect(screen.password).toHaveAccessibleDescription(staffMinimum);
  await screen.email.fill(email);
  await screen.password.fill(twelveCharacters);
  await screen.adultDeclaration.check();
  await screen.acceptance.check();
  await submit.click();

  await expect(page).toHaveURL(`${baseUrl}/conta`);
  await expect(page.getByText(email)).toBeVisible();
  await expect(
    page.locator('dt:text-is("Situação do e-mail") + dd'),
  ).toHaveText("Confirmado");
});
