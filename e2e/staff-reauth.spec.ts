import type { BrowserContext } from "@playwright/test";
import { seedAdmin } from "../src/test/seed-accounts";
import { inE2eDatabase } from "./support/database";
import { baseUrl } from "./support/environment";
import { signInThroughTheForm } from "./support/forms";
import { messagesTo } from "./support/mailbox";
import {
  fillTheInvite,
  invitedEmail,
  inviteOnTheScreen,
  inviteScreen,
  signInAsSeedStaff,
} from "./support/staff";
import { expect, test } from "./support/test";

// Seam 5, against the production server: the staff's new sign-in. Each test
// signs the seed's admin in through the sign-in page, in a browser of its own,
// and makes that one session older in the database than the test can wait
// for. Those that sign in again end it. These run after every other test
// (playwright.config.ts), as the new sign-in ends a session of a seed staff
// account, but each ends only the one it made, and none depends on another.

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

// The database's clock now, which its audit rows are written by.
async function databaseNow() {
  const [{ now }] = await inE2eDatabase(
    (sql) => sql<{ now: Date }[]>`select now()`,
  );
  return now;
}

// The accounts the seed's admin has invited since this instant, by their audit
// rows. A row keeps no name nor e-mail (RN-15), so the invite's is found by
// its admin and its time. No other test invites meanwhile: the other file
// that runs last invites no one, and this one runs a test at a time.
function invitesBySeedAdminSince(instant: Date) {
  return inE2eDatabase(
    (sql) => sql<{ entity_id: string }[]>`
      select a.entity_id from app.audit_log a
      join app."user" u on u.id = a.actor_user_id
      where a.action = 'staff_invited' and u.email = ${seedAdmin.email}
        and a.created_at >= ${instant}`,
  );
}

// The account of this e-mail, if there is one.
function accountOf(email: string) {
  return inE2eDatabase(
    (sql) => sql<{ id: string }[]>`
      select id from app."user" where email = ${email}`,
  );
}

const sessionExpired = "A sua sessão expirou. Entre de novo para continuar.";

// The notice of the staff's new sign-in, true both for a sign-in too old for
// an invite and for a staff session past its 12 hours.
const signInAgain = "Por segurança, entre de novo para continuar.";

test("an admin whose sign-in is more than 10 minutes old who invites is sent to sign in again, with nothing written nor sent, and the new sign-in returns to the invite screen, where the invite goes (A4.4)", async ({
  page,
  context,
}) => {
  const start = await databaseNow();
  await signInAsSeedStaff(page, inviteScreen);
  await ageTheSession(await sessionTokenOf(context), "11 minutes");
  const invited = {
    name: "Ana Fictícia",
    email: invitedEmail(),
    role: "Instrutor",
  } as const;
  const submit = await fillTheInvite(page, invited);

  await submit.click();

  await expect(page).toHaveURL(
    `${baseUrl}/entrar?reauth=1&retorno=${inviteScreen}`,
  );
  expect(await accountOf(invited.email)).toEqual([]);
  expect(await invitesBySeedAdminSince(start)).toEqual([]);
  expect(await messagesTo(invited.email)).toEqual([]);
  // The session still opens the backoffice: it has not expired.
  await expect(page.getByText(signInAgain)).toBeVisible();
  await expect(page.getByText(sessionExpired)).toHaveCount(0);
  await signInThroughTheForm(page, seedAdmin);
  await expect(page).toHaveURL(`${baseUrl}${inviteScreen}`);
  // The new sign-in is recent, and the e-mail still has no account.
  await inviteOnTheScreen(page, invited);

  // The invite's one message: the refused call sent none.
  await expect.poll(() => messagesTo(invited.email)).toHaveLength(1);
  const [account] = await accountOf(invited.email);
  expect(await invitesBySeedAdminSince(start)).toEqual([
    { entity_id: account.id },
  ]);
});

// A screen the browser leaves for the sign-in stays busy until it is gone, and
// one restored as it was left, from the browser's back/forward cache, would
// come back busy. So it leaves the history, as the sign-in's own page does once
// signed in. This test signs in again on no page, so it ends no session.
test("an admin sent from the invite screen to the new sign-in who goes back gets the page before the invite screen, which has left the history (A4.4)", async ({
  page,
  context,
}) => {
  await signInAsSeedStaff(page, "/backoffice");
  await page.goto(inviteScreen);
  await ageTheSession(await sessionTokenOf(context), "11 minutes");
  const submit = await fillTheInvite(page, {
    name: "Ana Fictícia",
    email: invitedEmail(),
    role: "Instrutor",
  });
  await submit.click();
  await expect(page).toHaveURL(
    `${baseUrl}/entrar?reauth=1&retorno=${inviteScreen}`,
  );

  await page.goBack();

  await expect(page).toHaveURL(`${baseUrl}/backoffice`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Backoffice",
  );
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
  await expect(page.getByText(signInAgain)).toBeVisible();
  await expect(page.getByText(sessionExpired)).toHaveCount(0);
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
