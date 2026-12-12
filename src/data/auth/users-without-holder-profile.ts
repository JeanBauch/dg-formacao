import "server-only";
import { and, count, eq, inArray, like, lt, notExists, sql } from "drizzle-orm";
import { db } from "@/data/db/client";
import { profiles, user, verification } from "@/data/db/schema";
import { staffRoles } from "@/domain/auth";
import { resetLinkIdentifierPrefix } from "./password-definition";

// How long an account may go without the holder's profile, as a Postgres
// interval on the database's clock: its sign-up writes the profile right after
// the account's commit, and a process that dies between the two leaves it
// without one (A2.14).
const userWithoutHolderProfileGrace = "24 hours";

// An account its sign-up left behind: created before the grace, without the
// holder's profile, and with no staff role, read as `rolesOf` reads the role
// field (split at the commas, each part trimmed). A staff account is born by
// invite, and an account with no role at all has no staff role.
const abandonedSignUp = and(
  lt(user.createdAt, sql`now() - ${userWithoutHolderProfileGrace}::interval`),
  notExists(
    db
      .select({ one: sql`1` })
      .from(profiles)
      .where(and(eq(profiles.userId, user.id), profiles.isPrimary)),
  ),
  sql`not exists (
    select 1 from unnest(string_to_array(${user.role}, ',')) as part
    where trim(part) in ${staffRoles}
  )`,
);

// The cleanup of the accounts without the holder's profile (A2.14): deletes
// each account its sign-up left behind, and the database deletes its sessions,
// login identities, consents, profiles and failed sign-ins with it. Its
// pending password reset links go too: Better Auth keeps each as a row of its
// own, named by the token, whose value is the account's id. The security log
// and the audit log keep their rows, until their own terms (A5.7). Returns how
// many accounts it deleted.
//
// The daily job (spec B) calls it, never a request, so it reads no session.
//
// A sign-up's hook may write the profile while the cleanup runs. Its insert
// takes a shared lock on the account's row, the one the profile's key to it
// takes, and holds it until it commits; a change of the role locks the row
// too. A single delete that checks the profile would read before it waits for
// that lock, and, as the row was only locked, not changed, it would go on
// without reading again and delete the account with its new profile. So the
// transaction first locks the accounts it found, waiting for any such insert,
// and then deletes them in a later statement, which, in Postgres's default
// isolation, read committed, sees what that insert committed, and checks every
// condition again.
//
// Two statements whatever the number of accounts (NF-B1, NF-6), and no
// account's id leaves the database: Postgres takes at most 65,535 values in
// one statement. The lock returns only how many it locked. The delete then
// finds the accounts again by the same conditions. Their age cannot change
// between the two statements: `now()` is the transaction's start, the same in
// both. An account the lock did not hold would match the delete only if,
// between the two, its holder's profile was deleted or lost its mark as the
// holder's, an account created before the grace was inserted, or a staff role
// was removed. No code deletes or unmarks a holder's profile or inserts an
// account with a past creation date. A staff account that loses its role in
// that window is the accepted residue: it is deleted without the lock, but no
// sign-up writes a profile for a staff account, so the race the lock guards
// against does not apply to it. The delete passes the deleted accounts' ids to
// the delete of their reset links inside the statement, which runs that delete
// even though nothing reads its result.
//
// The lock names the account's table alone, `of "user"`: a locking clause
// without a list would lock every table the query reads. Drizzle 0.45 writes
// the table there with its schema, which Postgres refuses, so the statement is
// written as SQL.
export async function deleteUsersWithoutHolderProfile() {
  return db.transaction(async (tx) => {
    await tx.execute(sql`
      select count(*) from (
        select ${user.id} from ${user} where ${abandonedSignUp}
        for update of ${sql.identifier("user")}
      ) as locked`);
    const deleted = tx
      .$with("deleted")
      .as(tx.delete(user).where(abandonedSignUp).returning({ id: user.id }));
    const resetLinks = tx
      .$with("reset_links")
      .as(
        tx
          .delete(verification)
          .where(
            and(
              like(verification.identifier, `${resetLinkIdentifierPrefix}%`),
              inArray(
                verification.value,
                tx.select({ id: deleted.id }).from(deleted),
              ),
            ),
          ),
      );
    const [{ count: deletedCount }] = await tx
      .with(deleted, resetLinks)
      .select({ count: count() })
      .from(deleted);
    return deletedCount;
  });
}
