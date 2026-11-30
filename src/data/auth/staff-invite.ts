import "server-only";
import { randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { sql } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { recordAuditEntry } from "@/data/audit";
import { db } from "@/data/db/client";
import { account, profiles, user } from "@/data/db/schema";
import type { StaffInvite } from "@/domain/auth";
import { loggable, printLog } from "./loggable";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

// The invite write (A4.2), the one place that creates a staff account: the
// invite's action, the bootstrap of the first admin and the seed call it. It
// does not go through Better Auth, whose hooks it skips, the creation's
// included: in one Drizzle transaction it writes the account with its role, a
// password login identity, the holder's profile and the audit row, so a staff
// account never exists without its audit row. It sends nothing: the invite's
// link is a step apart (`sendInviteLink`).
//
// An e-mail that already has an account is refused, and that account stays
// as it was (A4.3). The unique e-mail decides it, so two invites of one
// e-mail at once make one account.
export async function recordStaffInvite(
  invite: StaffInvite,
  actorUserId: string,
) {
  const passwordHash = await unknownPasswordHash();
  const userId = await runInviteWrite((tx) =>
    writeInvite(tx, invite, passwordHash, {
      action: "staff_invited",
      actorUserId,
    }),
  );
  return userId === null
    ? ({ status: "email_taken" } as const)
    : ({ status: "written", userId } as const);
}

// The bootstrap of the first admin (A4.20, A4.21): the invite write of the
// admin's invite, the domain's with the admin role alone, for the first
// account of the staff. With no admin to invite it, its audit row names the
// new account itself as the actor. It runs only from Node scripts, the
// command of the technician (scripts/db-bootstrap-admin.mts) and the seed of a
// local or CI database (scripts/db-seed.mts), and has no HTTP route, so the
// module's public interface leaves it out. It refuses, writing nothing, once
// an admin exists, so no later call makes another, and when the e-mail
// already has an account.
//
// Two bootstraps at once with different e-mails would each read that no
// admin exists before the other writes, and no row exists yet to lock. So the
// transaction first takes a lock of its own, which a second bootstrap waits
// for: its read then comes after the first one's commit, in Postgres's
// default isolation, read committed, and sees that admin. The lock is the
// transaction's, which the transaction pooler keeps on one connection, and
// it ends with the commit or the rollback.
export async function bootstrapFirstAdmin(
  invite: Extract<StaffInvite, { roleField: "admin" }>,
) {
  const passwordHash = await unknownPasswordHash();
  return runInviteWrite(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended('first-admin-bootstrap', 0))`,
    );
    if (await anAdminExists(tx)) return { status: "admin_exists" } as const;
    const userId = await writeInvite(tx, invite, passwordHash, {
      action: "admin_bootstrapped",
    });
    return userId === null
      ? ({ status: "email_taken" } as const)
      : ({ status: "bootstrapped", userId } as const);
  });
}

// The hash of a password nobody knows, made by Better Auth's own function:
// the person sets theirs by the invite's link, a password reset's. It is made
// before the transaction opens, as hashing is slow on purpose.
function unknownPasswordHash() {
  return hashPassword(randomBytes(32).toString("base64url"));
}

// Runs an invite's write in one transaction. On a failure, the transaction
// rolls back, and nothing of the invite stays (A4.5). Only the failure's name
// and code reach the log, and the error thrown has no cause: the failed
// query's values hold the name, the e-mail and the hash, and Next.js prints a
// thrown error with its causes (RNF-OBS-01).
async function runInviteWrite<T>(write: (tx: Transaction) => Promise<T>) {
  try {
    return await db.transaction(write);
  } catch (error) {
    printLog(
      "error",
      "Staff invite",
      `Writing the staff invite failed: ${loggable(error)}`,
    );
    throw new Error("Writing the staff invite failed");
  }
}

// Whether some account holds the admin role, read as the app reads the role
// field: split at the commas, each part trimmed (`rolesOf`).
async function anAdminExists(tx: Transaction) {
  const [found] = await tx
    .select({ id: user.id })
    .from(user)
    .where(
      sql`'admin' = any (select trim(part) from unnest(string_to_array(${user.role}, ',')) as part)`,
    )
    .limit(1);
  return found !== undefined;
}

// The rows of one invite: the new account's id, or null when the e-mail
// already has an account, which then stays as it was. The audit row names the
// admin who invited, or, without one, the new account itself. It keeps no
// name nor e-mail: the row outlives the account, and personal data is deleted
// for real (RN-15).
async function writeInvite(
  tx: Transaction,
  invite: StaffInvite,
  passwordHash: string,
  audit: { action: string; actorUserId?: string },
) {
  const userId = uuidv7();
  const [created] = await tx
    .insert(user)
    .values({
      id: userId,
      name: invite.name,
      email: invite.email,
      role: invite.roleField,
      emailVerified: false,
    })
    .onConflictDoNothing({ target: user.email })
    .returning({ id: user.id });
  if (!created) return null;
  await tx.insert(account).values({
    id: uuidv7(),
    userId,
    accountId: userId,
    providerId: "credential",
    password: passwordHash,
  });
  await tx.insert(profiles).values({
    userId,
    name: invite.name,
    kind: "standard",
    isPrimary: true,
  });
  await recordAuditEntry(tx, {
    actorUserId: audit.actorUserId ?? userId,
    action: audit.action,
    entity: "user",
    entityId: userId,
    before: null,
    after: { role: invite.roleField },
  });
  return userId;
}
