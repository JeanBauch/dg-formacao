import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { linkOf } from "../src/test/mailer";
import { seedHolder } from "../src/test/seed-accounts";
import { baseUrl } from "./support/environment";
import { formReady, signInThroughTheForm } from "./support/forms";
import { holderState } from "./support/holder-state";
import { messagesTo } from "./support/mailbox";
import {
  expectLabelsAndVisibleFocus,
  thirdPartyRequestsOf,
} from "./support/screen";
import { expect, test } from "./support/test";

// Seam 5, against the production server: the screens of a forgotten password
// and of the e-mail's confirmation (A3.11), and the states of the sign-in. No
// test here sets a password nor locks an account, so these run alongside the
// others. The ones that do are in password-reset.spec.ts, which runs after
// them. An e-mail here belongs to no account, of a domain reserved for
// documentation.
const unknownEmail = () => `ninguem-${randomUUID()}@example.com`;

test('"Esqueci minha senha" is reached from the sign-in, has labels and a visible focus, and loads nothing from third parties (A3.11)', async ({
  page,
}) => {
  const thirdParties = thirdPartyRequestsOf(page);
  const heading = page.getByRole("heading", { level: 1 });
  await page.goto("/entrar");

  await page.getByRole("link", { name: "Esqueci minha senha" }).click();

  await expect(page).toHaveURL(`${baseUrl}/esqueci-a-senha`);
  await expect(heading).toHaveText("Esqueci minha senha");
  await page.goto("/esqueci-a-senha");
  await formReady(page, "Enviar link");
  await expectLabelsAndVisibleFocus(page);
  await page.waitForLoadState("networkidle");
  expect(thirdParties).toEqual([]);
});

test("a request for a reset link says the link went, without saying whether the e-mail has an account", async ({
  page,
}) => {
  await page.goto("/esqueci-a-senha");
  const submit = await formReady(page, "Enviar link");
  await page.getByLabel("E-mail").fill(unknownEmail());

  await submit.click();

  await expect(page.getByRole("status")).toHaveText(
    "Se houver uma conta com este e-mail, enviamos um link para definir uma senha nova. O link vale por 30 minutos.",
  );
});

// An address the browser's own check takes and the server refuses.
const refusedEmail = "ninguem@exemplo";
const refusedEmailMessage = "Informe um e-mail válido, como nome@exemplo.com.";

test('on "Esqueci minha senha", an e-mail the server refuses is said at the e-mail field (A3.11)', async ({
  page,
}) => {
  await page.goto("/esqueci-a-senha");
  const submit = await formReady(page, "Enviar link");
  const email = page.getByLabel("E-mail");
  await email.fill(refusedEmail);

  await submit.click();

  await expect(email).toHaveAccessibleDescription(refusedEmailMessage);
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("status")).toHaveText("");
});

// What "Redefinir senha" says for a link that sets no password: the way is
// another link, which "Esqueci minha senha" sends. The screen has no form.
async function expectTheDeadLinkScreen(page: Page) {
  // The screen's own alert: Next's route announcer is an alert too.
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Este link venceu ou já foi usado. Peça um link novo para definir a senha.",
  );
  await expect(
    page.getByRole("link", { name: "Esqueci minha senha" }),
  ).toHaveAttribute("href", "/esqueci-a-senha");
  await expect(page.getByLabel("Senha nova", { exact: true })).toHaveCount(0);
}

// An expired link and a used one are refused alike by Better Auth, as is this
// one, which never existed (seam 1 expires and uses real ones).
test('a reset link the server refuses leads to a screen that points to "Esqueci minha senha" (A3.6, A3.11)', async ({
  page,
}) => {
  const thirdParties = thirdPartyRequestsOf(page);

  await page.goto(
    "/api/auth/reset-password/link-que-nao-vale?callbackURL=/redefinir-senha",
  );

  await expect(page).toHaveURL(
    `${baseUrl}/redefinir-senha?error=INVALID_TOKEN`,
  );
  await expectTheDeadLinkScreen(page);
  await expectLabelsAndVisibleFocus(page);
  await page.waitForLoadState("networkidle");
  expect(thirdParties).toEqual([]);
});

test('"Redefinir senha" opened without a token shows the same screen as a dead link', async ({
  page,
}) => {
  await page.goto("/redefinir-senha");

  await expectTheDeadLinkScreen(page);
});

// "Redefinir senha" shows its form only for a link that still sets a password,
// so these tests use real ones: a holder of the test's own signs up over HTTP,
// from the test's browser, and asks for a link, which the file mailbox
// receives. The holder gave the acceptance on signing up, so the screen asks
// only the e-mail and the new password. Answers the link, which leads to the
// screen with its token.
async function aHolderResetLink(page: Page) {
  const email = `titular-${randomUUID()}@example.com`;
  const signUp = await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: baseUrl },
    data: {
      name: "Titular de Teste",
      email,
      password: "senha-de-teste-1",
      adultDeclaration: true,
      acceptance: true,
    },
  });
  expect(signUp.status()).toBe(200);
  const request = await page.request.post("/api/auth/request-password-reset", {
    headers: { origin: baseUrl },
    data: { email, redirectTo: "/redefinir-senha" },
  });
  expect(request.status()).toBe(200);
  // The sign-up's confirmation goes to the same e-mail.
  const resets = async () =>
    (await messagesTo(email)).filter(
      ({ subject }) => subject === "Redefina a sua senha",
    );
  await expect.poll(resets).toHaveLength(1);
  const [message] = await resets();
  return linkOf(message);
}

// "Redefinir senha" as a link takes its person to it, filled in and sent.
async function sendAReset(page: Page, link: string, password: string) {
  await page.goto(link);
  const submit = await formReady(page, "Salvar a senha e entrar");
  await page.getByLabel("E-mail da conta").fill(unknownEmail());
  await page.getByLabel("Senha nova", { exact: true }).fill(password);
  await submit.click();
}

test("a link that stops working while the screen is open leads to the same screen once the form is sent (A3.6)", async ({
  page,
}) => {
  await page.goto(await aHolderResetLink(page));
  const submit = await formReady(page, "Salvar a senha e entrar");
  // The link is used elsewhere, as in another tab, while this screen is open.
  const used = await page.request.post("/api/auth/reset-password", {
    headers: { origin: baseUrl },
    data: {
      token: new URL(page.url()).searchParams.get("token"),
      newPassword: "senha-de-outra-aba-1",
    },
  });
  expect(used.status()).toBe(200);
  await page.getByLabel("E-mail da conta").fill(unknownEmail());
  await page.getByLabel("Senha nova", { exact: true }).fill("senha-de-teste-2");

  await submit.click();

  await expectTheDeadLinkScreen(page);
});

// A holder's link: the screen says the holder's 8 characters, and the server
// refuses a shorter password for itself.
test('on "Redefinir senha", a password the server refuses is said at the password field (A3.11)', async ({
  page,
}) => {
  await sendAReset(page, await aHolderResetLink(page), "curta-1");

  const password = page.getByLabel("Senha nova", { exact: true });
  await expect(password).toHaveAccessibleDescription(
    "A senha nova precisa ter pelo menos 8 caracteres. Use uma senha de pelo menos 8 caracteres.",
  );
  await expect(password).toHaveAttribute("aria-invalid", "true");
});

test('"Redefinir senha" has labels and a visible focus, and loads nothing from third parties (A3.11)', async ({
  page,
}) => {
  const link = await aHolderResetLink(page);
  const thirdParties = thirdPartyRequestsOf(page);

  await page.goto(link);

  await formReady(page, "Salvar a senha e entrar");
  await expectLabelsAndVisibleFocus(page);
  await page.waitForLoadState("networkidle");
  expect(thirdParties).toEqual([]);
});

// The server's answers to a reset that goes through and to the sign-in right
// after it, as of an account an attack has locked again, stand in here for the
// server, so the link's password is not set: password-reset.spec.ts sets one.
test("a sign-in refused once the new password is set says that the password holds, in the server's words, and leads to the sign-in", async ({
  page,
}) => {
  const link = await aHolderResetLink(page);
  await page.route("**/api/auth/reset-password", (route) =>
    route.fulfill({ status: 200, json: { status: true } }),
  );
  // A locked account's answer is a wrong password's (B7.1).
  await page.route("**/api/auth/sign-in/email", (route) =>
    route.fulfill({
      status: 401,
      json: { code: "INVALID_EMAIL_OR_PASSWORD" },
    }),
  );
  const signIn = page.waitForRequest("**/api/auth/sign-in/email");

  await sendAReset(page, link, "senha-de-teste-1");

  // A session that ends with the browser, as with "Lembrar de mim" unchecked.
  expect((await signIn).postDataJSON()).toMatchObject({
    password: "senha-de-teste-1",
    rememberMe: false,
  });
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "A sua senha nova já vale, mas não foi possível entrar agora. E-mail ou senha incorretos. Confira os dois e tente de novo.",
  );
  await expect(
    page.getByRole("main").getByRole("link", { name: "Entrar" }),
  ).toHaveAttribute("href", "/entrar");
  // The link is spent, so the form would only say so: it is gone.
  await expect(page.getByLabel("Senha nova", { exact: true })).toHaveCount(0);
});

// Where the app's confirmation links lead. Better Auth adds `error` to it when
// it refuses a link.
const confirmationDestination = "/confirmar-email?confirmado=1";
const requestAnotherLink = "Enviar outro link de confirmação";

// An expired link and one already used are refused alike (seam 1 expires and
// uses real ones), as is this one, which never was a link.
test('a confirmation link the server refuses leads to the error screen of "Confirmar e-mail", which asks for another link (A3.2, A3.11)', async ({
  page,
}) => {
  const thirdParties = thirdPartyRequestsOf(page);

  await page.goto(
    `/api/auth/verify-email?token=link-que-nao-vale&callbackURL=${encodeURIComponent(confirmationDestination)}`,
  );

  await expect(page).toHaveURL(
    `${baseUrl}${confirmationDestination}&error=INVALID_TOKEN`,
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Confirmar e-mail",
  );
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Este link de confirmação venceu ou já foi usado. Se o seu e-mail já está confirmado, não precisa fazer mais nada. Se não, peça outro link.",
  );
  await expect(page.getByText("O seu e-mail está confirmado.")).toHaveCount(0);
  const submit = await formReady(page, requestAnotherLink);
  await expectLabelsAndVisibleFocus(page);

  const email = unknownEmail();
  await page.getByLabel("E-mail").fill(email);
  const request = page.waitForRequest("**/api/auth/send-verification-email");
  await submit.click();

  expect((await request).postDataJSON()).toEqual({
    email,
    callbackURL: confirmationDestination,
  });
  await expect(page.getByRole("status")).toHaveText(
    "Se este e-mail tiver uma conta à espera de confirmação, enviamos um novo link. Confira a sua caixa de entrada.",
  );
  await page.waitForLoadState("networkidle");
  expect(thirdParties).toEqual([]);
});

test('"Confirmar e-mail" says the e-mail is confirmed to whoever a good link brought, and leads on to the user\'s page (A3.11)', async ({
  page,
}) => {
  const thirdParties = thirdPartyRequestsOf(page);

  await page.goto(confirmationDestination);

  await expect(page.getByText("O seu e-mail está confirmado.")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Ir para a sua conta" }),
  ).toHaveAttribute("href", "/conta");
  await expectLabelsAndVisibleFocus(page);
  await page.waitForLoadState("networkidle");
  expect(thirdParties).toEqual([]);
});

// Only a link brings the mark of a confirmation, so the page says nothing of
// one without it.
test('"Confirmar e-mail" opened by its address alone asks for a link and says nothing was confirmed', async ({
  page,
}) => {
  await page.goto("/confirmar-email");

  await formReady(page, requestAnotherLink);
  await expect(
    page.getByText("Peça um link para confirmar o seu e-mail."),
  ).toBeVisible();
  await expect(page.getByText("O seu e-mail está confirmado.")).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
});

test('on "Confirmar e-mail", an e-mail the server refuses is said at the e-mail field (A3.11)', async ({
  page,
}) => {
  await page.goto("/confirmar-email?error=INVALID_TOKEN");
  const submit = await formReady(page, requestAnotherLink);
  const email = page.getByLabel("E-mail");
  await email.fill(refusedEmail);

  await submit.click();

  await expect(email).toHaveAccessibleDescription(refusedEmailMessage);
  await expect(email).toHaveAttribute("aria-invalid", "true");
});

// Signed in, a person asks for a link only for their own e-mail. The seed's
// holder's is confirmed, so neither request sends anything.
test.describe('on "Confirmar e-mail", signed in as the seed\'s holder', () => {
  test.use({ storageState: holderState });

  const refusals = [
    {
      asked: "another e-mail",
      email: unknownEmail(),
      message:
        "Este não é o e-mail da conta em que você entrou. Confira o e-mail digitado.",
    },
    {
      asked: "the e-mail already confirmed",
      email: seedHolder.email,
      message: "O seu e-mail já está confirmado.",
    },
  ];

  for (const { asked, email, message } of refusals) {
    test(`a request for ${asked} is refused at the e-mail field`, async ({
      page,
    }) => {
      await page.goto("/confirmar-email?error=INVALID_TOKEN");
      const submit = await formReady(page, requestAnotherLink);
      await page.getByLabel("E-mail").fill(email);

      await submit.click();

      await expect(page.getByLabel("E-mail")).toHaveAccessibleDescription(
        message,
      );
    });
  }
});

// A sign-in to an e-mail of no account locks nothing, and is refused as a
// wrong password is (A2.10).
test("a sign-in with a wrong e-mail or password has its refusal said at both fields, naming neither (A3.11)", async ({
  page,
}) => {
  await page.goto("/entrar");

  await signInThroughTheForm(page, {
    email: unknownEmail(),
    password: "senha-errada-1",
  });

  const refusal =
    "E-mail ou senha incorretos. Confira os dois e tente de novo.";
  for (const field of [
    page.getByLabel("E-mail"),
    page.getByLabel("Senha", { exact: true }),
  ]) {
    await expect(field).toHaveAccessibleDescription(refusal);
    await expect(field).toHaveAttribute("aria-invalid", "true");
  }
});

test("a sign-in with an e-mail the server refuses has its refusal said at the e-mail field alone (A3.11)", async ({
  page,
}) => {
  await page.goto("/entrar");

  await signInThroughTheForm(page, {
    email: refusedEmail,
    password: "senha-errada-1",
  });

  const email = page.getByLabel("E-mail");
  await expect(email).toHaveAccessibleDescription(refusedEmailMessage);
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Senha", { exact: true })).not.toHaveAttribute(
    "aria-invalid",
    "true",
  );
});

const sessionExpired = "A sua sessão expirou. Entre de novo para continuar.";
const signInAgain = "Por segurança, entre de novo para continuar.";

// A cookie the edge lets through, as it is there, of a session the server does
// not have: as one that expired, or that a password reset revoked. It touches
// no session of the seed's holder.
for (const path of ["/conta", "/backoffice"]) {
  test(`whoever opens ${path} with a session no longer valid is told so on the sign-in, which keeps the path (A3.11)`, async ({
    page,
    context,
  }) => {
    const thirdParties = thirdPartyRequestsOf(page);
    await context.addCookies([
      {
        name: "better-auth.session_token",
        value: "sessao-que-nao-existe",
        url: baseUrl,
      },
    ]);

    await page.goto(path);

    await expect(page).toHaveURL(
      `${baseUrl}/entrar?expirada=1&retorno=${path}`,
    );
    await expect(page.getByText(sessionExpired)).toBeVisible();
    await expect(page.getByText(signInAgain)).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    expect(thirdParties).toEqual([]);
  });
}

// The staff's new sign-in, at the address the spec gives (A4.9), whose way in
// from a staff page and from the invite staff-reauth.spec.ts sees. Its session
// may still be valid, as one too old for an invite (A4.4), so it says only why
// to sign in again.
test("the staff's new sign-in asks to sign in again for security without saying the session expired, has labels and a visible focus, and loads nothing from third parties (A3.11, A4.9)", async ({
  page,
}) => {
  const thirdParties = thirdPartyRequestsOf(page);

  await page.goto("/entrar?reauth=1&retorno=/backoffice");

  await expect(page.getByText(signInAgain)).toBeVisible();
  await expect(page.getByText(sessionExpired)).toHaveCount(0);
  await formReady(page, "Entrar");
  await expectLabelsAndVisibleFocus(page);
  await page.waitForLoadState("networkidle");
  expect(thirdParties).toEqual([]);
});

test("the sign-in a visitor opens, or is led to without a session, says nothing of an expired one nor of signing in again", async ({
  page,
}) => {
  await page.goto("/conta");

  await expect(page).toHaveURL(`${baseUrl}/entrar?retorno=/conta`);
  await formReady(page, "Entrar");
  await expect(page.getByText(sessionExpired)).toHaveCount(0);
  await expect(page.getByText(signInAgain)).toHaveCount(0);
});
