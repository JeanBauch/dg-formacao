import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { seedAdmin } from "../../src/test/seed-accounts";
import { baseUrl } from "./environment";
import { formReady, signInThroughTheForm } from "./forms";
import { expect } from "./test";

// The backoffice's invite screen (Convite).
export const inviteScreen = "/backoffice/equipe/convite";

// The e-mail of a person a test invites, of its own, of a domain reserved for
// documentation.
export const invitedEmail = () => `convidada-${randomUUID()}@example.com`;

// A staff account of the seed, the admin unless another is given, signs in
// through the sign-in page, as a person does, and the sign-in returns to this
// path of the app. The browser holds no session before it, so the sign-in ends
// none.
export async function signInAsSeedStaff(
  page: Page,
  path: string,
  account: { email: string; password: string } = seedAdmin,
) {
  await page.goto(`/entrar?retorno=${path}`);
  await signInThroughTheForm(page, account);
  await expect(page).toHaveURL(`${baseUrl}${path}`);
}

export type Invited = {
  name: string;
  email: string;
  role: "Instrutor" | "Admin";
};

// Fills the invite screen the browser is on, as an admin does, and answers its
// button, which sends it.
export async function fillTheInvite(
  page: Page,
  { name, email, role }: Invited,
) {
  const submit = await formReady(page, "Enviar convite");
  await page.getByLabel("Nome completo").fill(name);
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel(role, { exact: true }).check();
  return submit;
}

export const inviteSent =
  "Convite enviado. A pessoa recebe um e-mail com o link para definir a senha.";

// Invites this person on the invite screen the browser is on, and waits for the
// screen to say the invite went.
export async function inviteOnTheScreen(page: Page, invited: Invited) {
  const submit = await fillTheInvite(page, invited);
  await submit.click();
  await expect(page.getByRole("status")).toHaveText(inviteSent);
}
