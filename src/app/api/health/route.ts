import { connection } from "next/server";
import { checkDatabase } from "@/data/db/check-database";
import { appRelease } from "@/domain/config/env";
import { env } from "@/env";
import { loggable, logger } from "@/infra/telemetry/logger";

const notCached = { "Cache-Control": "no-store" };

// The health check (B3.1), which the monitor and the pipeline call with GET,
// without a session: 200 with the environment and the release once the database
// answers, 503 with no body when it does not.
export async function GET() {
  // Each call asks the database: the build, which would otherwise prerender
  // the answer, stops here. Outside the try below, so the catch never takes
  // that stop for a fall of the database.
  await connection();

  try {
    await checkDatabase();
  } catch (error) {
    // To the log only, not to the error reporting: the route is public, with no
    // limit per client, and the monitor calls it every few minutes, so one
    // event per call would spend the month's quota during a fall. The monitor
    // is what alerts.
    logger.error("health-check-failed", { error: loggable(error) });
    return new Response(null, { status: 503, headers: notCached });
  }

  return Response.json(
    { environment: env.APP_ENV, release: appRelease(env) },
    { headers: notCached },
  );
}
