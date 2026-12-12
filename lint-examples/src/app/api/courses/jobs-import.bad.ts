import { runDailyJob } from "@/jobs/daily";
import { runDailyJob as runRelative } from "../../../jobs/daily";

export const jobs = [runDailyJob, runRelative];
