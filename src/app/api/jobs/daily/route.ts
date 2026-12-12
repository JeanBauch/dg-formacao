import { env } from "@/env";
import { telemetry } from "@/infra/telemetry";
import { isJobCaller } from "@/jobs/caller";
import { runDailyJob } from "@/jobs/daily";

// The daily job's route (B4.11), which Vercel's cron calls with GET once a day,
// with `Authorization: Bearer <CRON_SECRET>`. Outside the proxy, which would
// send a call without a session to the sign-in, and the cron follows no
// redirect; and outside Better Auth's rate limit. Other methods get 405.
//
// The header is read before anything depends on the secret, even when the
// secret is absent: that read stops the build's prerender, so the build, which
// has no secret, cannot store a static 401 in its place.
export async function GET(request: Request) {
  const authorization = request.headers.get("authorization");
  if (!isJobCaller(authorization, env.CRON_SECRET)) {
    // An expected result: no event reaches the error reporting.
    return new Response(null, {
      status: 401,
      headers: { "WWW-Authenticate": "Bearer" },
    });
  }

  try {
    const counts = await runDailyJob();
    // A failed step has gone to the error reporting already, under its own
    // event, and the record of runs names it (B4.12).
    return counts === null
      ? new Response(null, { status: 500 })
      : Response.json(counts);
  } catch (error) {
    // What fails outside the steps: the record of the run. Not rethrown: the
    // failed query's error carries the values it sent, and Next.js prints a
    // thrown error with its causes. The telemetry takes only its name and code.
    telemetry.error("daily-job-failed", error);
    return new Response(null, { status: 500 });
  }
}
