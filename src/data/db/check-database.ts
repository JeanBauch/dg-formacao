import "server-only";
import { db } from "./client";

// The health check's query (B3.1): one `select 1`, with no read of a session,
// which rejects when the database does not answer it, at this deadline at the
// latest if it was not sent yet. A query already sent is canceled, and the
// driver waits for the database to answer the cancel, up to its
// `cancel_timeout` of 5 s more.
//
// The deadline is this query's alone, so the app's client keeps the driver's
// own, which would hold the answer for 30 s while a connection does not open,
// and with no limit once the query is sent.
export async function checkDatabase(deadlineMs = 5000) {
  await db.$client`select 1`.signal(AbortSignal.timeout(deadlineMs));
}
