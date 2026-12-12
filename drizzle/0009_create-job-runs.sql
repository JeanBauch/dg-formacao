CREATE TYPE "app"."job_run_status" AS ENUM('succeeded', 'failed');--> statement-breakpoint
CREATE TABLE "app"."job_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"job" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone NOT NULL,
	"status" "app"."job_run_status" NOT NULL,
	"details" jsonb NOT NULL
);
