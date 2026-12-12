// The record of runs (registro de execuções, B4.12): one row per run of the
// daily job, the only job that writes it. No personal data: counts, the
// database's size and the names of the steps that failed.

// How a run ended, a closed enum of the database.
export const jobRunStatuses = ["succeeded", "failed"] as const;

export type JobRunStatus = (typeof jobRunStatuses)[number];

// The steps of the daily job, in its order: the three cleanups of spec A
// (A2.14, A2.21, A5.7), then the measure of the database's size (B5.4).
export type DailyJobStep =
  | "users-without-holder-profile"
  | "expired-rate-limit-rows"
  | "security-events"
  | "database-size";

// What a run of the daily job records: how many rows each cleanup deleted, the
// database's size in bytes, each null when its step failed, and the steps that
// failed, none when every step went well. Never an error's message, never an
// id.
export type DailyJobRunDetails = {
  usersWithoutHolderProfile: number | null;
  expiredRateLimitRows: number | null;
  securityEvents: number | null;
  databaseSizeBytes: number | null;
  failedSteps: DailyJobStep[];
};

// One run, as the record keeps it.
export type JobRun = {
  job: "daily";
  startedAt: Date;
  finishedAt: Date;
  status: JobRunStatus;
  details: DailyJobRunDetails;
};
