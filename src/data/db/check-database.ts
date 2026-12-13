import "server-only";
import { db } from "./client";

// The check's failure when the database has not answered by the deadline. Its
// name is written as text, so the log reads it after a production build, which
// shortens the names of classes.
class DatabaseCheckTimeout extends Error {
  constructor(deadlineMs: number) {
    super(`the database did not answer within ${deadlineMs} ms`);
    this.name = "DatabaseCheckTimeout";
  }
}

// The health check's query (B3.1): one `select 1`, with no read of a session,
// which rejects when the database fails it, and at this deadline at the latest
// when it has not answered.
//
// At the deadline, the check only stops waiting: the query is never canceled.
// The app's client is the pool the whole application shares, and the driver
// sends a query on a connection that is running another request's. Canceled
// there, the query waits for that other one to end, past the deadline, and
// when the other is silent too long, the driver destroys the connection under
// both. The query left behind is a `select 1`, which changes nothing; the race
// below still holds its answer, so a failure that comes after the deadline is
// not left unhandled.
//
// The deadline is this query's alone, so the app's client keeps the driver's
// own, which would hold the answer for 30 s while a connection does not open,
// and with no limit once the query is sent.
export async function checkDatabase(deadlineMs = 5000) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new DatabaseCheckTimeout(deadlineMs)),
      deadlineMs,
    );
  });
  try {
    await Promise.race([db.$client`select 1`, deadline]);
  } finally {
    clearTimeout(timer);
  }
}
