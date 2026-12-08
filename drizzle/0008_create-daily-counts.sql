CREATE TABLE "app"."daily_counts" (
	"name" text NOT NULL,
	"day" date NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "daily_counts_name_day_pk" PRIMARY KEY("name","day")
);
