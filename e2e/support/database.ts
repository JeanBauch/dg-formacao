import { connect, e2eDatabase } from "../../src/test/db/test-database";

type Sql = ReturnType<typeof connect>;

// The E2E's database as the migrations role, which owns the tables: for what a
// test sets up there that no screen can, such as a link or a session older
// than the test can wait for, and for the rows it reads. The connection ends
// with the call.
export async function inE2eDatabase<Result>(
  work: (sql: Sql) => Promise<Result>,
) {
  const sql = connect(e2eDatabase.migrationsUrl);
  try {
    return await work(sql);
  } finally {
    await sql.end();
  }
}
