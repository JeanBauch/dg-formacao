import { randomUUID } from "node:crypto";
import { inspect } from "node:util";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import {
  auth,
  recordStaffInvite,
  resetLinkRequirements,
  sendInviteLink,
} from "@/data/auth";
import { staffInvite } from "@/domain/auth";
import { testBaseUrl } from "@/test/base-url";
import { printedDuring } from "@/test/console";
import { logged, logRecordsIn } from "@/test/log";
import { connect, testDatabase } from "@/test/db/test-database";
import {
  closedGate,
  type Gate,
  removeGate,
  waitingOnAdvisoryLocks,
} from "@/test/db/write-gate";
import { nextTestIp } from "@/test/ip";
import { fakeMailer, linkOf, openLink, resetTokenOf } from "@/test/mailer";
import { signedInHolder } from "@/test/request";
import { staffUser } from "@/test/staff";

// Seam 1: the Better Auth HTTP handler, in the process, over the test database,
// with the e-mail going through the in-process adapter. The invite comes from
// the auth module's two functions, its write and its link's send, as the
// invite's action calls them (A4.2). The code under test connects as the
// application role; this file reads the rows and cleans up as the migrations
// role, which owns the tables and may delete audit rows.
const owner = connect(testDatabase.migrationsUrl);

// The admin who invites, from the tests' helper of staff accounts.
let admin: { userId: string };

beforeAll(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events, app.audit_log cascade`;
  // A consent of a document other than the sign-up's, as the guardian
  // declaration will be in R3 (PROFILES.md): the test database, made again on
  // every run, gains that document now.
  await owner`alter type app.consent_document add value if not exists 'guardian_declaration'`;
  admin = await staffUser("admin");
});

afterAll(async () => {
  await owner.end();
});

// A password of exactly 12 characters, the shortest a staff account may have
// (A4.19), and one of 11.
const twelveCharacters = "senha-equipe";
const elevenCharacters = "senha-equip";

// The two checkboxes of the acceptance, as the sign-up sends them (A2.1): the
// adult declaration and the acceptance of the Terms and the Policy.
const accepted = { adultDeclaration: true, acceptance: true };

function post(path: string, body: Record<string, unknown>) {
  return auth.handler(
    new Request(`${testBaseUrl}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: testBaseUrl,
        "x-forwarded-for": nextTestIp(),
      },
      body: JSON.stringify(body),
    }),
  );
}

function signIn(email: string, password: string) {
  return post("/sign-in/email", { email, password });
}

// A fictitious person the admin invites to the staff with these roles, with
// an e-mail of a domain reserved for documentation, and the invite's e-mail
// with its link.
async function invited(roles: string[] = ["instructor"]) {
  const email = `convidada-${randomUUID()}@example.com`;
  const invite = staffInvite({ name: "Ana Fictícia", email, roles });
  if (invite === null) throw new Error("The fictitious invite is invalid");
  const written = await recordStaffInvite(invite, admin.userId);
  if (written.status !== "written") throw new Error("The invite was refused");
  await sendInviteLink(email);
  await fakeMailer.settled();
  const message = fakeMailer.sent.find(({ to }) => to === email);
  if (message === undefined) throw new Error("No invite e-mail");
  return { email, userId: written.userId, message, link: linkOf(message) };
}

// An invited person whose account holds one consent row, of a document other
// than the sign-up's: a guardian declaration, written outside the sign-up and
// the definition of a password.
async function invitedWithAnotherConsent() {
  const person = await invited();
  await owner`
    insert into app.consents (id, user_id, document, version)
    values (${randomUUID()}, ${person.userId}, 'guardian_declaration', 'versao-ficticia')`;
  return person;
}

// The link "Esqueci minha senha" sends this e-mail: the last message to it.
async function forgottenPasswordLink(email: string) {
  await post("/request-password-reset", {
    email,
    redirectTo: "/redefinir-senha",
  });
  await fakeMailer.settled();
  const message = fakeMailer.sent.filter(({ to }) => to === email).at(-1);
  if (message === undefined) throw new Error("No password reset e-mail");
  return linkOf(message);
}

// The consents of this user, by document.
function consentsOf(userId: string) {
  return owner<{ document: string; version: string }[]>`
    select document, version from app.consents
    where user_id = ${userId} order by document::text`;
}

// When each consent of this user was given.
async function consentTimesOf(userId: string) {
  const rows = await owner<{ accepted_at: Date }[]>`
    select accepted_at from app.consents where user_id = ${userId}`;
  return rows.map(({ accepted_at }) => accepted_at.getTime());
}

// The three consent rows of a sign-up (A2.1), in the provisional versions of
// DP-02 and DP-04.
const theSignUpsConsents = [
  { document: "adult_declaration", version: "2026-11-provisoria" },
  { document: "privacy_policy", version: "2026-11-provisoria" },
  { document: "terms_of_use", version: "2026-11-provisoria" },
];

describe("an invited person who opens the invite's link (A4.14, A4.15)", () => {
  test("gives the acceptance, sets a password of 12 characters and signs in as staff, and the account gains the sign-up's three consent rows, with their version and time", async () => {
    const person = await invited(["instructor"]);
    const token = await resetTokenOf(person.link);
    const sent = Date.now();

    const defined = await post("/reset-password", {
      token,
      newPassword: twelveCharacters,
      ...accepted,
    });
    const signedIn = await signIn(person.email, twelveCharacters);

    expect(defined.status).toBe(200);
    expect(signedIn.status).toBe(200);
    expect(await signedIn.json()).toMatchObject({
      user: { email: person.email, role: "instructor", emailVerified: true },
    });
    expect(await consentsOf(person.userId)).toEqual(theSignUpsConsents);
    // The time of the definition, give or take the clocks of the host and the
    // database container.
    for (const acceptedAt of await consentTimesOf(person.userId)) {
      expect(Math.abs(acceptedAt - sent)).toBeLessThan(10_000);
    }
  });

  // The order of the refusals is the sign-up's (A2.3): the adult declaration,
  // then the acceptance.
  test.each([
    ["neither checkbox", {}, "ADULT_DECLARATION_REQUIRED"],
    [
      "the acceptance alone",
      { acceptance: true },
      "ADULT_DECLARATION_REQUIRED",
    ],
    [
      "the adult declaration alone",
      { adultDeclaration: true },
      "ACCEPTANCE_REQUIRED",
    ],
    [
      "the adult declaration unmarked",
      { adultDeclaration: false, acceptance: true },
      "ADULT_DECLARATION_REQUIRED",
    ],
  ])(
    "with %s is refused: the password is not set, nothing is recorded, and the link still sets it with the acceptance",
    async (_, checkboxes, code) => {
      const person = await invited();
      const token = await resetTokenOf(person.link);

      const refused = await post("/reset-password", {
        token,
        newPassword: twelveCharacters,
        ...checkboxes,
      });

      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({ code });
      expect(await consentsOf(person.userId)).toEqual([]);
      expect((await signIn(person.email, twelveCharacters)).status).toBe(401);
      expect(
        (
          await post("/reset-password", {
            token,
            newPassword: twelveCharacters,
            ...accepted,
          })
        ).status,
      ).toBe(200);
    },
  );

  // The acceptance is recorded before the password (A4.15), so a password
  // the definition refuses, here one too short for the staff (A4.19), leaves
  // it, and the next try with the same link does not ask it again.
  test("with a password the definition refuses, keeps the acceptance, and the same link sets the password without asking it again", async () => {
    const person = await invited();
    const token = await resetTokenOf(person.link);

    const refused = await post("/reset-password", {
      token,
      newPassword: elevenCharacters,
      ...accepted,
    });

    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      code: "PASSWORD_TOO_SHORT_FOR_STAFF",
    });
    expect(await consentsOf(person.userId)).toEqual(theSignUpsConsents);

    const defined = await post("/reset-password", {
      token,
      newPassword: twelveCharacters,
    });

    expect(defined.status).toBe(200);
    expect(await consentsOf(person.userId)).toEqual(theSignUpsConsents);
    expect((await signIn(person.email, twelveCharacters)).status).toBe(200);
  });

  // The form sent twice at once, as a double click sends it: the first
  // request's acceptance waits at a gate before it is written, and the second
  // comes while it waits, so the second reads that the account has not given
  // the acceptance yet. A retry changes nothing (RNF-DAD-02).
  describe("sent twice at once", () => {
    let gate: Gate | undefined;

    afterEach(async () => {
      await removeGate(owner, gate);
      gate = undefined;
    });

    test("with the acceptance, records it once, and sets the password once", async () => {
      const person = await invited();
      const token = await resetTokenOf(person.link);
      const definition = { token, newPassword: twelveCharacters, ...accepted };
      gate = await closedGate(owner, "insert", "consents", person.userId);

      const first = post("/reset-password", definition);
      await gate.reached();
      const second = post("/reset-password", definition);
      // The first at the gate, the second on the acceptance's lock.
      await waitingOnAdvisoryLocks(owner, 2);
      await gate.open();
      const answers = await Promise.all([first, second]);
      const refused = answers.find(({ status }) => status !== 200);

      // Both pass the acceptance, and Better Auth's route consumes the link
      // once: the other request finds it gone.
      expect(answers.map(({ status }) => status).sort()).toEqual([200, 400]);
      expect(await refused?.json()).toMatchObject({ code: "INVALID_TOKEN" });
      expect(await consentsOf(person.userId)).toEqual(theSignUpsConsents);
      expect((await signIn(person.email, twelveCharacters)).status).toBe(200);
    });
  });

  describe("with the clock moved", () => {
    // The instant the invite's link is made. Only Date is faked: the
    // database driver keeps its real timers.
    const instant = new Date("2026-11-30T13:05:30.000Z");

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(instant);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    // The link's 30 minutes (A3.6, A4.16).
    test("records no acceptance with a link 31 minutes old, and the token is refused", async () => {
      const person = await invited();
      const token = await resetTokenOf(person.link);

      vi.setSystemTime(instant.getTime() + 31 * 60 * 1000);
      const refused = await post("/reset-password", {
        token,
        newPassword: twelveCharacters,
        ...accepted,
      });

      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({ code: "INVALID_TOKEN" });
      expect(await consentsOf(person.userId)).toEqual([]);
    });
  });

  test("records no acceptance with a token no link has, and the token is refused", async () => {
    const person = await invited();

    const refused = await post("/reset-password", {
      token: "token-que-nenhum-link-tem",
      newPassword: twelveCharacters,
      ...accepted,
    });

    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ code: "INVALID_TOKEN" });
    expect(await consentsOf(person.userId)).toEqual([]);
  });
});

// The invite's link is a password reset's, which lasts 30 minutes (A3.6), and
// the invite of an e-mail that has an account is refused (A4.3): an expired
// invite's way on is a link of "Esqueci minha senha".
describe("the invite's e-mail (A4.16)", () => {
  test("names the 30 minutes its link lasts and the way once it expires: 'Esqueci minha senha', with the invited e-mail", async () => {
    const { email, message } = await invited();

    expect(message.text).toContain("30 minutos");
    expect(message.text).toContain('"Esqueci minha senha"');
    expect(message.text).toContain(email);
    // Only what the action needs, without the person's name (A3.10).
    expect(`${message.subject}\n${message.text}`).not.toContain("Ana");
  });

  describe("with the clock moved", () => {
    // The instant the invite's link is made. Only Date is faked.
    const instant = new Date("2026-11-30T15:05:30.000Z");

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(instant);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    test("whose link has expired goes on through 'Esqueci minha senha': the new link asks the acceptance, sets a password of 12 characters, and the person signs in with the e-mail verified (A3.13)", async () => {
      const person = await invited(["admin"]);

      vi.setSystemTime(instant.getTime() + 31 * 60 * 1000);
      const opened = await openLink(person.link);

      expect(opened.status).toBe(302);
      expect(opened.headers.get("location")).toBe(
        `${testBaseUrl}/redefinir-senha?error=INVALID_TOKEN`,
      );

      const token = await resetTokenOf(
        await forgottenPasswordLink(person.email),
      );

      expect(await resetLinkRequirements(token)).toEqual({
        acceptanceRequired: true,
        passwordMinLength: 12,
      });

      const defined = await post("/reset-password", {
        token,
        newPassword: twelveCharacters,
        ...accepted,
      });
      const signedIn = await signIn(person.email, twelveCharacters);

      expect(defined.status).toBe(200);
      expect(signedIn.status).toBe(200);
      expect(await signedIn.json()).toMatchObject({
        user: { email: person.email, role: "admin", emailVerified: true },
      });
      expect(await consentsOf(person.userId)).toEqual(theSignUpsConsents);
    });
  });
});

describe("a definition whose acceptance fails to be recorded", () => {
  // The application role loses the right to add consents while each test
  // runs, so the database refuses the acceptance.
  beforeEach(async () => {
    await owner`revoke insert on app.consents from dg_app`;
  });

  afterEach(async () => {
    await owner`grant insert on app.consents to dg_app`;
  });

  // The acceptance comes before the password (A4.15). The failed query's
  // values hold the account, and the link's token is the request's
  // (RNF-OBS-01).
  test("does not set the password, answers a server error, and logs the failure without the link's token or the e-mail", async () => {
    const person = await invited();
    const token = await resetTokenOf(person.link);

    const { result: failed, printed } = await printedDuring(() =>
      post("/reset-password", {
        token,
        newPassword: twelveCharacters,
        ...accepted,
      }),
    );

    expect(failed.status).toBe(500);
    expect(logRecordsIn(printed)).toContainEqual(
      logged("auth-request-failed", { error: /^\w+ \(42501\)$/ }),
    );
    expect(printed).not.toContain(token);
    expect(printed).not.toContain(person.email);
    expect(await consentsOf(person.userId)).toEqual([]);
    expect((await signIn(person.email, twelveCharacters)).status).toBe(401);
  });
});

// A staff account that has given the acceptance asks a link through "Esqueci
// minha senha". The role field keeps one staff role or both (A4.8).
describe("the password a staff account sets by a reset's link (A4.19)", () => {
  test.each(["instructor", "admin", "instructor,admin"] as const)(
    "of the role field %s, with 11 characters is refused: the password stays, and the same link still sets one of 12",
    async (role) => {
      const staff = await staffUser(role);
      const token = await resetTokenOf(
        await forgottenPasswordLink(staff.email),
      );

      const refused = await post("/reset-password", {
        token,
        newPassword: elevenCharacters,
      });

      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({
        code: "PASSWORD_TOO_SHORT_FOR_STAFF",
      });
      expect((await signIn(staff.email, elevenCharacters)).status).toBe(401);
      expect((await signIn(staff.email, staff.password)).status).toBe(200);

      const defined = await post("/reset-password", {
        token,
        newPassword: twelveCharacters,
      });

      expect(defined.status).toBe(200);
      expect((await signIn(staff.email, twelveCharacters)).status).toBe(200);
    },
  );

  // The holder's shortest password stays 8 characters (RF-AUT-01).
  test("of a holder, is not asked: the link still sets a password of 8 characters", async () => {
    const holder = await signedInHolder();
    const token = await resetTokenOf(await forgottenPasswordLink(holder.email));

    const defined = await post("/reset-password", {
      token,
      newPassword: "senha-8c",
    });

    expect(defined.status).toBe(200);
    expect((await signIn(holder.email, "senha-8c")).status).toBe(200);
  });
});

// A holder gave the acceptance at the sign-up (A2.1).
describe("an account that has already given the acceptance (A4.15)", () => {
  test("sets the password by the link without the checkboxes, and gains no consent row", async () => {
    const holder = await signedInHolder();
    const before = await consentsOf(holder.userId);
    const token = await resetTokenOf(await forgottenPasswordLink(holder.email));

    const defined = await post("/reset-password", {
      token,
      newPassword: twelveCharacters,
    });

    expect(defined.status).toBe(200);
    expect(before).toEqual(theSignUpsConsents);
    expect(await consentsOf(holder.userId)).toEqual(before);
  });
});

// The acceptance is the sign-up's three documents (A2.1): a consent row of
// another document is not it.
describe("an account whose only consent row is of another document than the sign-up's (A4.15)", () => {
  test("still gives the acceptance: the definition without the checkboxes is refused, and with them the account gains the sign-up's three rows", async () => {
    const person = await invitedWithAnotherConsent();
    const token = await resetTokenOf(person.link);

    const refused = await post("/reset-password", {
      token,
      newPassword: twelveCharacters,
    });

    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      code: "ADULT_DECLARATION_REQUIRED",
    });

    const defined = await post("/reset-password", {
      token,
      newPassword: twelveCharacters,
      ...accepted,
    });

    expect(defined.status).toBe(200);
    expect(await consentsOf(person.userId)).toEqual([
      { document: "adult_declaration", version: "2026-11-provisoria" },
      { document: "guardian_declaration", version: "versao-ficticia" },
      { document: "privacy_policy", version: "2026-11-provisoria" },
      { document: "terms_of_use", version: "2026-11-provisoria" },
    ]);
    expect((await signIn(person.email, twelveCharacters)).status).toBe(200);
  });
});

// Seam 2: what the "Redefinir senha" screen reads of the link it is opened
// with, by the token Better Auth sends it there, to show the acceptance and the
// shortest password the definition takes (A4.15, A4.19).
describe("what a reset's link asks of the person who opens it", () => {
  test("of an invited person: the acceptance, and a password of 12 characters", async () => {
    const person = await invited(["admin"]);

    expect(
      await resetLinkRequirements(await resetTokenOf(person.link)),
    ).toEqual({
      acceptanceRequired: true,
      passwordMinLength: 12,
    });
  });

  test("of a staff account that has given the acceptance: no acceptance, and a password of 12 characters", async () => {
    const staff = await staffUser("instructor");
    const link = await forgottenPasswordLink(staff.email);

    expect(await resetLinkRequirements(await resetTokenOf(link))).toEqual({
      acceptanceRequired: false,
      passwordMinLength: 12,
    });
  });

  test("of an account whose only consent row is of another document than the sign-up's: the acceptance", async () => {
    const person = await invitedWithAnotherConsent();

    expect(
      await resetLinkRequirements(await resetTokenOf(person.link)),
    ).toEqual({
      acceptanceRequired: true,
      passwordMinLength: 12,
    });
  });

  test("of a holder: no acceptance, and a password of 8 characters", async () => {
    const holder = await signedInHolder();
    const link = await forgottenPasswordLink(holder.email);

    expect(await resetLinkRequirements(await resetTokenOf(link))).toEqual({
      acceptanceRequired: false,
      passwordMinLength: 8,
    });
  });

  test("of a link already used, or of a token no link has: nothing", async () => {
    const person = await invited();
    const token = await resetTokenOf(person.link);
    await post("/reset-password", {
      token,
      newPassword: twelveCharacters,
      ...accepted,
    });

    expect(await resetLinkRequirements(token)).toBeNull();
    expect(await resetLinkRequirements("token-que-nenhum-link-tem")).toBeNull();
  });

  describe("with the clock moved", () => {
    const instant = new Date("2026-11-30T14:05:30.000Z");

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(instant);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    test("of a link 31 minutes old: nothing", async () => {
      const person = await invited();
      const token = await resetTokenOf(person.link);

      vi.setSystemTime(instant.getTime() + 31 * 60 * 1000);

      expect(await resetLinkRequirements(token)).toBeNull();
    });
  });

  describe("when the database fails the link's read", () => {
    // An invited person's valid link, and then the application role loses the
    // right to read the links while each test runs, so the database refuses the
    // read the screen makes.
    let token: string;

    beforeEach(async () => {
      token = await resetTokenOf((await invited()).link);
      await owner`revoke select on app.verification from dg_app`;
    });

    afterEach(async () => {
      await owner`grant select on app.verification to dg_app`;
    });

    // Next.js prints a thrown error with its causes, and the failed query's
    // error holds its values, the link's identifier with the token among them.
    test("throws an error with no cause, and neither it nor the log carries the link's token (RNF-OBS-01)", async () => {
      const { result: thrown, printed } = await printedDuring(() =>
        resetLinkRequirements(token).then(
          () => undefined,
          (error: unknown) => error,
        ),
      );

      expect(thrown).toBeInstanceOf(Error);
      expect((thrown as Error).cause).toBeUndefined();
      expect(inspect(thrown, { depth: null })).not.toContain(token);
      expect(logRecordsIn(printed)).toContainEqual(
        logged("reset-link-read-failed", { error: /^\w+ \(42501\)$/ }),
      );
      expect(printed).not.toContain(token);
    });
  });
});

// Better Auth takes the link's token from the body or, without one there, from
// the address, so a definition sent either way meets the same rules.
describe("a definition that sends the link's token in the address", () => {
  test("of a staff account, with 11 characters is refused, and the password stays", async () => {
    const staff = await staffUser("admin");
    const token = await resetTokenOf(await forgottenPasswordLink(staff.email));

    const refused = await post(`/reset-password?token=${token}`, {
      newPassword: elevenCharacters,
    });

    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      code: "PASSWORD_TOO_SHORT_FOR_STAFF",
    });
    expect((await signIn(staff.email, staff.password)).status).toBe(200);
  });

  test("of an invited person, without the acceptance is refused, and nothing is recorded", async () => {
    const person = await invited();
    const token = await resetTokenOf(person.link);

    const refused = await post(`/reset-password?token=${token}`, {
      newPassword: twelveCharacters,
    });

    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      code: "ADULT_DECLARATION_REQUIRED",
    });
    expect(await consentsOf(person.userId)).toEqual([]);
    expect((await signIn(person.email, twelveCharacters)).status).toBe(401);
  });
});
