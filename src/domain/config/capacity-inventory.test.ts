// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { z } from "zod";

// Seam 7 of the spec B (B5.1): the inventory of the free quotas the capacity
// report watches (RNF-CAP-01). The table below pins the values taken from the
// spec, so a change of plan edits both the inventory and that table.
const inventoryPath = resolve(
  import.meta.dirname,
  "../../../ops/capacity.json",
);

type Metric = Record<string, unknown>;

function readMetrics() {
  return (
    JSON.parse(readFileSync(inventoryPath, "utf8")) as { metrics: Metric[] }
  ).metrics;
}

// The values of B5.1, one row per metric: provider, metric, limit, unit,
// window and how it is measured. GitHub has no metric: Actions has no limit on
// the standard runners of a public repository.
const expectedMetrics = [
  "vercel | active-cpu | 4 | hours | last-30-days | vercel-billing-usage",
  "vercel | invocations | 1000000 | invocations | last-30-days | vercel-billing-usage",
  "vercel | data-transfer | 100 | GB | last-30-days | vercel-billing-usage",
  "vercel | cdn-requests | 1000000 | requests | last-30-days | vercel-billing-usage",
  "vercel | image-transformations | 5000 | transformations | last-30-days | vercel-billing-usage",
  // Extension of B5.1 (#88): each request that writes a log or a span holds the
  // function until the export ends. Checked by hand in the monthly review.
  "vercel | provisioned-memory | 360 | GB-hours | last-30-days | manual",
  // Summed over production and staging: a deviation from B5.1's "per project",
  // decided in #88 from how Supabase enforces the quota.
  "supabase | database-size | 500 | MB | billing-cycle | job-runs",
  "supabase | egress | 5 | GB | billing-cycle | manual",
  "r2 | storage | 10 | GB-month | month | r2-graphql-analytics",
  "r2 | class-a-operations | 1000000 | operations | month | r2-graphql-analytics",
  "r2 | class-b-operations | 10000000 | operations | month | r2-graphql-analytics",
  // The window `day` is the UTC day, as Resend counts its daily quota (B5.1).
  "resend | daily-emails | 100 | emails | day | resend-quota-headers",
  "resend | monthly-emails | 3000 | emails | month | resend-quota-headers",
  "sentry | errors | 5000 | errors | month | sentry-stats-v2",
  "axiom | query-compute | 10 | GB-hours | month | manual",
  "axiom | storage | 25 | GB | month | manual",
  // Counts have no window: nothing to project to the end of a month (#88).
  "axiom | fields-per-dataset | 256 | fields | none | manual",
  "axiom | datasets | 3 | datasets | none | fixed-count",
  "axiom | monitors | 3 | monitors | none | fixed-count",
  "better-stack | monitors-and-heartbeats | 10 | monitors | none | fixed-count",
];

const text = z.string().trim().min(1);

// The fields of every metric. The schema lives here until the report (#89)
// needs it in the code.
const metricSchema = z
  .strictObject({
    provider: text,
    metric: text,
    limit: z.number().positive(),
    unit: text,
    window: z.enum(["day", "month", "billing-cycle", "last-30-days", "none"]),
    warningPercent: z.number().positive(),
    criticalPercent: z.number().positive(),
    measurement: z.enum([
      "vercel-billing-usage",
      "job-runs",
      "r2-graphql-analytics",
      "resend-quota-headers",
      "sentry-stats-v2",
      "fixed-count",
      "manual",
    ]),
    upgrade: text,
    // Whose usage the quota adds up, where the plan records it.
    scope: z.enum(["project", "organization"]).optional(),
    // How much a fixed count already uses: no API gives it.
    used: z.number().int().nonnegative().optional(),
  })
  .refine((metric) => metric.warningPercent < metric.criticalPercent, {
    message: "the warning must be below the critical",
    path: ["warningPercent"],
  })
  .refine(
    (metric) =>
      (metric.measurement === "fixed-count") === (metric.used !== undefined),
    {
      message: "used goes with a fixed count, and only with it",
      path: ["used"],
    },
  );

// What is wrong with a metric, naming the fields; null when nothing is.
function metricProblem(metric: unknown) {
  const result = metricSchema.safeParse(metric);
  return result.success ? null : z.prettifyError(result.error);
}

function metricRow(metric: Metric) {
  return ["provider", "metric", "limit", "unit", "window", "measurement"]
    .map((field) => String(metric[field]))
    .join(" | ");
}

describe("the capacity inventory (B5.1)", () => {
  test("has each metric of B5.1 once, with its limit, unit, window and measurement, and none of GitHub", () => {
    expect(readMetrics().map(metricRow).sort()).toEqual(
      [...expectedMetrics].sort(),
    );
  });

  test("every metric has all its fields, none empty or unknown, and a limit above zero", () => {
    for (const metric of readMetrics()) {
      expect(metricProblem(metric), metricRow(metric)).toBe(null);
    }
  });

  test("every metric warns at 70% and turns critical at 90%", () => {
    for (const metric of readMetrics()) {
      expect(
        [metric.warningPercent, metric.criticalPercent],
        metricRow(metric),
      ).toEqual([70, 90]);
    }
  });

  test("counts the two Supabase quotas over the organization, and gives a scope to no other metric", () => {
    const scoped = readMetrics()
      .filter((metric) => "scope" in metric)
      .map((metric) => `${metric.provider} ${metric.metric}: ${metric.scope}`);

    expect(scoped.sort()).toEqual([
      "supabase database-size: organization",
      "supabase egress: organization",
    ]);
  });

  // Two datasets shared by staging and production (B4.3), no monitor on Axiom,
  // and the 6 monitors and heartbeats #87 uses on Better Stack.
  test("says how much of each fixed count is used, and of no other metric", () => {
    const used = readMetrics()
      .filter((metric) => "used" in metric)
      .map((metric) => `${metric.provider} ${metric.metric}: ${metric.used}`);

    expect(used.sort()).toEqual([
      "axiom datasets: 2",
      "axiom monitors: 0",
      "better-stack monitors-and-heartbeats: 6",
    ]);
  });

  const complete = {
    provider: "example",
    metric: "example",
    limit: 10,
    unit: "GB",
    window: "month",
    warningPercent: 70,
    criticalPercent: 90,
    measurement: "manual",
    upgrade: "Plano pago",
  };

  test.each([
    ["a missing field", { upgrade: undefined }, /upgrade/],
    ["an empty field", { unit: " " }, /unit/],
    ["an unknown field", { warning: 70 }, /warning/],
    ["a limit of zero", { limit: 0 }, /limit/],
    ["a fixed count and nothing used", { measurement: "fixed-count" }, /used/],
    ["a used amount and no fixed count", { used: 1 }, /used/],
  ])("refuses a metric with %s, naming it", (_name, change, field) => {
    expect(metricProblem({ ...complete, ...change })).toMatch(field);
  });

  test.each([90, 95])(
    "refuses a warning of %i percent against a critical of 90",
    (warningPercent) => {
      expect(metricProblem({ ...complete, warningPercent })).toMatch(
        /warning must be below the critical/,
      );
    },
  );
});
