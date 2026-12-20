import type { z } from "zod";

// The pieces of configuration that env.ts and the files the Next.js
// configuration loads share. Those files cannot import env.ts, which reads
// every variable of the app.

// The environments whose database is hosted; local and ci have their own.
export const hostedEnvironments = ["staging", "production"];

// What is wrong with a URL that must be https in the hosted environments, or
// null: the OTLP headers carry the provider's token, which travels in clear
// over http, and the browser of an https page refuses to send to an http
// address. A malformed URL is already reported by the field itself.
export function httpsIssue(url: string | undefined, hosted: boolean) {
  if (
    hosted &&
    url &&
    URL.canParse(url) &&
    new URL(url).protocol !== "https:"
  ) {
    return "must be https when APP_ENV is staging or production";
  }
  return null;
}

// The source parsed by the schema, or an error whose message lists each
// invalid variable by name and the reason, which never carries the value: a
// startup log must not leak a secret.
export function parseConfiguration<Schema extends z.ZodType>(
  schema: Schema,
  source: Record<string, string | undefined>,
  heading: string,
): z.output<Schema> {
  const result = schema.safeParse(source);
  if (result.success) return result.data;

  const lines = result.error.issues.map(
    (issue) => `- ${issue.path.join(".")}: ${issue.message}`,
  );
  throw new Error([heading, ...lines].join("\n"));
}
