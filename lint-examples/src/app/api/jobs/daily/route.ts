import { runDailyJob } from "@/jobs/daily";

// The daily job's route, the one importer of the jobs layer.
export function GET() {
  return Response.json(runDailyJob());
}
