import { randomUUID } from "node:crypto";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { auth, deleteUsersWithoutHolderProfile } from "@/data/auth";
import { passwordResetPagePath } from "@/domain/auth";
import { testBaseUrl } from "@/test/base-url";
import { statementsSentDuring } from "@/test/db/statements";
import { connect, testDatabase } from "@/test/db/test-database";
import { waitingOnRowLocks } from "@/test/db/write-gate";
import { nextTestIp } from "@/test/ip";
import { signUp } from "@/test/sign-up";
import { staffUser } from "@/test/staff";

// Seam 2: the auth module's public interface, over the test database, as the
// application role. The accounts sign up over HTTP, as a holder does; this
// file then changes, reads and cleans up their rows as the migrations role,
// which owns the tables.
const owner = connect(testDatabase.migrationsUrl);

beforeEach(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events cascade`;
});

afterAll(async () => {
  await owner.end();
});

// A holder who signed up over HTTP, with an e-mail of a domain reserved for
// documentation: the account, with a session, a password login identity, the
// holder's profile and the consents.
async function holder() {
  const email = `titular-${randomUUID()}@example.com`;
  const { userId } = await signUp(email, "senha-de-teste-1");
  return { email, userId };
}

// Takes the holder's profile away from an account and dates its creation this
// long ago, a Postgres interval counted back from the database's clock, as in
// "24 hours 1 minute": a sign-up that stopped between the account's commit
// and the hook that writes the profile.
async function withoutProfileSince(userId: string, age: string) {
  await owner`delete from app.profiles where user_id = ${userId}`;
  await owner`
    update app."user" set created_at = now() - ${age}::interval
    where id = ${userId}`;
}

// A password reset request for this e-mail over HTTP, which leaves a pending
// link of the account, as Better Auth keeps it until it is used or expires.
async function requestPasswordReset(email: string) {
  const response = await auth.handler(
    new Request(`${testBaseUrl}/api/auth/request-password-reset`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: testBaseUrl,
        "x-forwarded-for": nextTestIp(),
      },
      body: JSON.stringify({ email, redirectTo: passwordResetPagePath }),
    }),
  );
  if (!response.ok) {
    throw new Error(
      `The password reset request failed with ${response.status}`,
    );
  }
}

// How many rows of an account each table keeps.
async function rowsOf(userId: string) {
  const [rows] = await owner`
    select
      (select count(*)::int from app."user" where id = ${userId}) as "user",
      (select count(*)::int from app.session where user_id = ${userId})
        as sessions,
      (select count(*)::int from app.account where user_id = ${userId})
        as "loginIdentities",
      (select count(*)::int from app.consents where user_id = ${userId})
        as consents,
      (select count(*)::int from app.profiles where user_id = ${userId})
        as profiles,
      (select count(*)::int from app.sign_in_failures where user_id = ${userId})
        as "signInFailures",
      (select count(*)::int from app.verification
        where identifier like 'reset-password:%' and value = ${userId})
        as "resetLinks"`;
  return rows;
}

describe("the cleanup of the accounts without the holder's profile (A2.14)", () => {
  test("deletes one created more than 24 h ago, with its sessions, login identities, consents, failed sign-ins and pending reset link, and says how many it deleted", async () => {
    const stopped = await holder();
    await withoutProfileSince(stopped.userId, "24 hours 1 minute");
    await owner`
      insert into app.sign_in_failures (user_id, failures, last_failed_at)
      values (${stopped.userId}, 2, now())`;
    await requestPasswordReset(stopped.email);
    const other = await holder();
    await requestPasswordReset(other.email);
    expect(await rowsOf(stopped.userId)).toEqual({
      user: 1,
      sessions: 1,
      loginIdentities: 1,
      consents: 3,
      profiles: 0,
      signInFailures: 1,
      resetLinks: 1,
    });
    const otherBefore = await rowsOf(other.userId);

    const deleted = await deleteUsersWithoutHolderProfile();

    expect(deleted).toBe(1);
    expect(await rowsOf(stopped.userId)).toEqual({
      user: 0,
      sessions: 0,
      loginIdentities: 0,
      consents: 0,
      profiles: 0,
      signInFailures: 0,
      resetLinks: 0,
    });
    // Another holder's account and pending link stay.
    expect(await rowsOf(other.userId)).toEqual(otherBefore);
  });

  test("keeps one created less than 24 h ago, as its sign-up may still be writing the profile", async () => {
    const recent = await holder();
    await withoutProfileSince(recent.userId, "23 hours 59 minutes");
    const before = await rowsOf(recent.userId);

    const deleted = await deleteUsersWithoutHolderProfile();

    expect(deleted).toBe(0);
    expect(await rowsOf(recent.userId)).toEqual(before);
  });

  // A staff account is born by invite, never by the sign-up (A4.2).
  test.each(["instructor", "admin", "instructor,admin"] as const)(
    "keeps a staff account with the role %s, created more than 24 h ago",
    async (role) => {
      const { userId } = await staffUser(role);
      await withoutProfileSince(userId, "24 hours 1 minute");
      const before = await rowsOf(userId);

      const deleted = await deleteUsersWithoutHolderProfile();

      expect(deleted).toBe(0);
      expect(await rowsOf(userId)).toEqual(before);
    },
  );

  // The admin plugin writes its default role, user, on every account it
  // creates, but the column takes none, and an account without a role has no
  // staff role.
  test("deletes one with no role at all, created more than 24 h ago", async () => {
    const userId = uuidv7();
    await owner`
      insert into app."user" (id, name, email, role, created_at)
      values (${userId}, 'Conta Fictícia', ${`${userId}@example.com`}, null,
        now() - interval '24 hours 1 minute')`;

    const deleted = await deleteUsersWithoutHolderProfile();

    expect(deleted).toBe(1);
    expect(await rowsOf(userId)).toMatchObject({ user: 0 });
  });

  // The security log keeps its rows until the purge's term (A5.7,
  // RNF-SEG-15): they hold no key to the account the database would follow.
  test("keeps the security log's rows of the account it deletes", async () => {
    const stopped = await holder();
    await withoutProfileSince(stopped.userId, "24 hours 1 minute");
    await requestPasswordReset(stopped.email);
    const logged = await owner`
      select * from app.security_events where user_id = ${stopped.userId}`;
    expect(logged.map(({ event }) => event)).toEqual([
      "password_reset_requested",
    ]);

    await deleteUsersWithoutHolderProfile();

    expect(await rowsOf(stopped.userId)).toMatchObject({ user: 0 });
    expect(
      await owner`
        select * from app.security_events where user_id = ${stopped.userId}`,
    ).toEqual(logged);
  });

  test("run again, deletes nothing and changes nothing", async () => {
    const stopped = await holder();
    await withoutProfileSince(stopped.userId, "24 hours 1 minute");
    await requestPasswordReset(stopped.email);
    const kept = await holder();
    await requestPasswordReset(kept.email);
    const recent = await holder();
    await withoutProfileSince(recent.userId, "23 hours 59 minutes");
    const staff = await staffUser("admin");
    await withoutProfileSince(staff.userId, "24 hours 1 minute");
    await deleteUsersWithoutHolderProfile();
    const before = await everyRow();

    const deleted = await deleteUsersWithoutHolderProfile();

    expect(deleted).toBe(0);
    expect(await everyRow()).toEqual(before);
  });

  // The sign-up's hook writes the profile while the cleanup runs: the
  // profile's insert holds a lock on the account's row until it commits, and
  // the cleanup waits for it.
  test("keeps one that gains the holder's profile while the cleanup runs", async () => {
    const late = await holder();
    await withoutProfileSince(late.userId, "24 hours 1 minute");
    const writer = connect(testDatabase.appUrl);
    let commit = () => {};
    const committed = new Promise<void>((resolve) => {
      commit = resolve;
    });
    try {
      let inserted = () => {};
      const profileInserted = new Promise<void>((resolve) => {
        inserted = resolve;
      });
      const profileWrite = writer.begin(async (tx) => {
        await tx`
          insert into app.profiles (id, user_id, name, kind, is_primary)
          values (${uuidv7()}, ${late.userId}, 'Maria Fictícia', 'standard',
            true)`;
        inserted();
        await committed;
      });
      await Promise.race([profileInserted, profileWrite]);

      const cleanup = deleteUsersWithoutHolderProfile();
      await waitingOnRowLocks(owner, 1);
      commit();
      await profileWrite;

      expect(await cleanup).toBe(0);
      expect(await rowsOf(late.userId)).toMatchObject({ user: 1, profiles: 1 });
    } finally {
      commit();
      await writer.end();
    }
  });
});

// This many accounts a sign-up left without the holder's profile 24 hours and
// 1 minute ago, with fictitious e-mails of a domain reserved for
// documentation, written straight to the table. Returns their ids.
async function abandonedAccounts(count: number) {
  const ids = Array.from({ length: count }, () => uuidv7());
  for (const id of ids) {
    await owner`
      insert into app."user" (id, name, email, role, created_at)
      values (${id}, 'Conta Fictícia', ${`${id}@example.com`}, 'user',
        now() - interval '24 hours 1 minute')`;
  }
  return ids;
}

describe("the cleanup's statements (NF-B1, NF-6)", () => {
  // Postgres takes at most 65,535 values in one statement: a cleanup that sent
  // the accounts' ids would fail with tens of thousands of them.
  test("are the same statements, with the same values, with 2 and with 20 accounts due, and none of them carries an account's id", async () => {
    const twoIds = await abandonedAccounts(2);
    const two = await statementsSentDuring(() =>
      deleteUsersWithoutHolderProfile(),
    );
    const twentyIds = await abandonedAccounts(20);
    const twenty = await statementsSentDuring(() =>
      deleteUsersWithoutHolderProfile(),
    );

    expect([two.result, twenty.result]).toEqual([2, 20]);
    // The lock and the delete, in one transaction.
    expect(two.statements).toHaveLength(4);
    expect(twenty.statements).toEqual(two.statements);
    expect(twenty.values).toEqual(two.values);
    for (const id of [...twoIds, ...twentyIds]) {
      expect(twenty.values).not.toContain(id);
      expect(two.values).not.toContain(id);
    }
  });
});

// Every row of the tables an account's deletion could reach, table by table.
async function everyRow() {
  return {
    users: await owner`select * from app."user" order by id`,
    sessions: await owner`select * from app.session order by id`,
    loginIdentities: await owner`select * from app.account order by id`,
    profiles: await owner`select * from app.profiles order by id`,
    consents: await owner`select * from app.consents order by id`,
    signInFailures:
      await owner`select * from app.sign_in_failures order by user_id`,
    verifications: await owner`select * from app.verification order by id`,
    securityEvents: await owner`select * from app.security_events order by id`,
  };
}
