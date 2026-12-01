import type { Page } from "@playwright/test";
import { linkOf } from "../../src/test/mailer";
import { baseUrl } from "./environment";
import { formReady } from "./forms";
import { messagesArrivingTo } from "./mailbox";
import { expect } from "./test";

// Asks for the reset link of the account with this e-mail on "Esqueci minha
// senha", the page the browser is on, as a person does, and answers the link
// the file mailbox receives.
export async function askForTheLinkOnTheScreen(page: Page, email: string) {
  const arriving = await messagesArrivingTo(email);
  const submit = await formReady(page, "Enviar link");
  // By its role: a page reached by a link keeps the one before it in the
  // document, hidden, with its own e-mail field.
  await page.getByRole("textbox", { name: "E-mail", exact: true }).fill(email);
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
