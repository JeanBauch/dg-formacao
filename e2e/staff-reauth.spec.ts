import { randomUUID } from "node:crypto";
import type { BrowserContext } from "@playwright/test";
import { seedAdmin } from "../src/test/seed-accounts";
import { inE2eDatabase } from "./support/database";
import { baseUrl } from "./support/environment";
import { signInThroughTheForm } from "./support/forms";
import {
  fillTheInvite,
  inviteOnTheScreen,
  inviteScreen,
  signInAsSeedStaff,
} from "./support/staff";
import { expect, test } from "./support/test";

// Seam 5, against the production server: the staff's new sign-in. Each test
// signs the seed's admin in through the sign-in page, in a browser of its own,
// makes that one session older in the database than the test can wait for,
// and signs in again, which ends it. These run after every other test
// (playwright.config.ts), as they end a session of a seed staff account, but
// each ends only the one it made, and none depends on another.

// Better Auth's session cookie, without the prefix it takes only under https.
const sessionCookie = "better-auth.session_token";

// The token of the browser's session. The cookie is signed: the token, a dot,
// and the signature.
async function sessionTokenOf(context: BrowserContext) {
  const cookie = (await context.cookies()).find(
    ({ name }) => name === sessionCookie,
  );
  expect(cookie, `the browser holds ${sessionCookie}`).toBeDefined();
  return decodeURIComponent(cookie?.value ?? "").split(".")[0];
}

// Makes the session of this token as old as given, an interval of Postgres's,
// by its creation, which is where a session's age counts from (A4.4, A4.9).
// Its expiry stays: the session is still valid.
async function ageTheSession(token: string, age: string) {
  const aged = await inE2eDatabase(
    (sql) => sql`
      update app.session set created_at = now() - ${age}::interval
      where token = ${token} returning id`,
  );
  expect(aged).toHaveLength(1);
}

const sessionExpired = "A sua sessão expirou. Entre de novo para continuar.";

test("an admin whose sign-in is more than 10 minutes old who invites is sent to sign in again, with nothing written, and the new sign-in returns to the invite screen, where the invite goes (A4.4)", async ({
  page,
  context,
}) => {
  await signInAsSeedStaff(page, inviteScreen);
  await ageTheSession(await sessionTokenOf(context), "11 minutes");
  const invited = {
    name: "Ana Fictícia",
    email: `convidada-${randomUUID()}@example.com`,
    role: "Instrutor",
  } as const;
  const submit = await fillTheInvite(page, invited);

  await submit.click();

  await expect(page).toHaveURL(
    `${baseUrl}/entrar?reauth=1&retorno=${inviteScreen}`,
  );
  expect(
    await inE2eDatabase(
      (sql) => sql`select id from app."user" where email = ${invited.email}`,
    ),
  ).toEqual([]);
  await signInThroughTheForm(page, seedAdmin);
  await expect(page).toHaveURL(`${baseUrl}${inviteScreen}`);
  // The new sign-in is recent, and the e-mail still has no account.
  await inviteOnTheScreen(page, invited);
});

test("a staff session more than 12 hours old is sent from the backoffice to the new sign-in, which returns there and ends the old session (A4.9)", async ({
  page,
  context,
}) => {
  await signInAsSeedStaff(page, "/backoffice");
  const oldSession = await sessionTokenOf(context);
  await ageTheSession(oldSession, "12 hours 1 minute");

  await page.goto("/backoffice");

  await expect(page).toHaveURL(
    `${baseUrl}/entrar?reauth=1&retorno=/backoffice`,
  );
  await expect(page.getByText(sessionExpired)).toBeVisible();
  await signInThroughTheForm(page, seedAdmin);
  await expect(page).toHaveURL(`${baseUrl}/backoffice`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Backoffice",
  );
  expect(
    await inE2eDatabase(
      (sql) => sql`select id from app.session where token = ${oldSession}`,
    ),
  ).toEqual([]);
});
