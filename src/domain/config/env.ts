import { z } from "zod";

// The environments whose database is hosted; local and ci have their own.
export const hostedEnvironments = ["staging", "production"];

// The secret Better Auth 1.7.29 falls back to, which it does not export. It
// refuses it in production only when it builds its context, at the first
// request, so the app would start and every authentication fail.
const betterAuthDefaultSecret = "better-auth-secret-12345678901234567890";

// The daily budget of lock warnings of each environment when its variable is
// absent (NF-B3), provisional: 30 in production and 10 in staging. Local and
// ci take staging's.
const lockWarningsDailyBudgetByDefault = { production: 30, other: 10 };

// A header's value as the OpenTelemetry variables write it, URL-encoded, or
// null when it is not, such as a `%` that starts no escape.
function urlDecoded(value: string) {
  try {
    return decodeURIComponent(value);
  } catch (error) {
    if (error instanceof URIError) return null;
    throw error;
  }
}

// What HTTP allows of a header (RFC 9110), as Node checks it when it sends one:
// a name that is a token, and a value of visible characters, spaces and tabs.
const headerName = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const notInHeaderValue = /[^\t\x20-\x7e\x80-\xff]/;

function isHttpHeader(name: string, value: string) {
  return (
    headerName.test(name) &&
    value.trim() !== "" &&
    !notInHeaderValue.test(value)
  );
}

// A signal's OTLP headers, as the OpenTelemetry variables write them: name=value
// pairs separated by commas, such as
// "Authorization=Bearer <token>,X-Axiom-Dataset=<dataset>", each value
// URL-encoded. Read as the headers themselves, each value decoded, and refused
// when one is no HTTP header, which every send would then fail on without a
// word. Empty counts as absent.
const otlpHeaders = z
  .string()
  .optional()
  .transform((value) => value || undefined)
  .pipe(
    z
      .string()
      .regex(
        /^\s*[^\s=,]+\s*=[^,]+(,\s*[^\s=,]+\s*=[^,]+)*$/,
        "must be name=value pairs separated by commas",
      )
      .transform((value, ctx) => {
        const headers: Record<string, string> = {};
        for (const pair of value.split(",")) {
          const separator = pair.indexOf("=");
          const decoded = urlDecoded(pair.slice(separator + 1).trim());
          if (decoded === null) {
            ctx.issues.push({
              code: "custom",
              message: "must have each value URL-encoded",
              input: value,
            });
            return z.NEVER;
          }
          const name = pair.slice(0, separator).trim();
          if (!isHttpHeader(name, decoded)) {
            ctx.issues.push({
              code: "custom",
              message:
                "must be HTTP headers, each name a token and each value not empty, without control characters",
              input: value,
            });
            return z.NEVER;
          }
          headers[name] = decoded;
        }
        return headers;
      })
      .optional(),
  );

// The names of the variables of the export, which go together.
const exportVariables = [
  "OTEL_EXPORTER_OTLP_ENDPOINT",
  "OTEL_EXPORTER_OTLP_LOGS_HEADERS",
  "OTEL_EXPORTER_OTLP_TRACES_HEADERS",
] as const;

const envSchema = z
  .object({
    APP_ENV: z.enum(["local", "ci", "staging", "production"]),
    SIGNUP_ENABLED: z
      .enum(["true", "false"])
      .transform((value) => value === "true"),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    // The project's CA, as the database's settings give it for download: the
    // certificate in PEM, its line breaks kept. The client verifies the
    // database's certificate and host name with it. Required in the hosted
    // environments (B7.5; see the check below); local and ci leave it out.
    // Empty, or whitespace only, counts as absent.
    DATABASE_CA_CERT: z
      .string()
      .optional()
      .transform((value) => (value?.trim() ? value : undefined))
      .pipe(
        z
          .string()
          .regex(
            /^(\s*-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----)+\s*$/,
            "must be the project's CA in PEM, with its line breaks",
          )
          .optional(),
      ),
    MAILER_ADAPTER: z.enum(["file", "resend"]),
    // The Resend adapter's key and sender, both required when it is chosen (see
    // the check below). Their values are the provider account's, which spec B
    // sets up, so only their presence is checked here.
    RESEND_API_KEY: z.string().optional(),
    MAILER_FROM: z.string().optional(),
    // The security log's daily cap of new rows (A5.14): whole decimal digits,
    // from 1 to 2,000. A larger cap first needs a new budget in RNF-SEG-15.
    SECURITY_EVENTS_DAILY_CAP: z
      .string()
      .default("1000")
      .pipe(
        z
          .string()
          .regex(/^\d+$/, "must be a whole number from 1 to 2000")
          .transform(Number)
          .pipe(z.number().min(1).max(2000)),
      ),
    // The daily budget of lock warnings, per UTC day (NF-B3): whole decimal
    // digits, from 1 to 100, the Resend plan's whole day [F24]. Absent or
    // empty, it is the environment's own (see the default below).
    SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET: z
      .string()
      .optional()
      .transform((value) => value || undefined)
      .pipe(
        z
          .string()
          .regex(/^\d+$/, "must be a whole number from 1 to 100")
          .transform(Number)
          .pipe(z.number().min(1).max(100))
          .optional(),
      ),
    // The app's origin, with which Better Auth, which reads this variable
    // itself, starts the links of its e-mails. A link the server asks for
    // outside a request, the invite's, has no other origin. Required, in https,
    // in the hosted environments (A2.7; see the check below). Local and ci may
    // leave it out, and Better Auth then takes the origin of each request to
    // its HTTP handler.
    BETTER_AUTH_URL: z.string().optional(),
    // The secret with which Better Auth, which reads this variable itself,
    // signs the sessions. Required in the hosted environments, with the 32
    // characters or more Better Auth asks for (B7.4; see the check below).
    // Local and ci may leave it out: the E2E makes one for each run.
    BETTER_AUTH_SECRET: z.string().optional(),
    // The secret the caller of the daily job sends, as Vercel's cron sends it,
    // in `Authorization: Bearer <secret>` (B4.11). Required in the hosted
    // environments, with 32 characters or more (Vercel asks for 16), and apart
    // from Better Auth's (B7.8; see the checks below). Only visible ASCII
    // characters: Vercel says a space or a line break in it makes every call
    // a 401. Local and ci may leave it out, and then the job's route refuses
    // every call. Empty counts as absent.
    CRON_SECRET: z
      .string()
      .optional()
      .transform((value) => value || undefined)
      .pipe(
        z
          .string()
          .regex(
            /^[\x21-\x7e]+$/,
            "must hold only visible ASCII characters, with no space and no line break",
          )
          .optional(),
      ),
    // The secret URL of the daily job's heartbeat, which the job pings when
    // every step went well (B4.12). Production's alone: required there, in
    // https, and refused in the other environments, so a call of staging's
    // job never pings production's heartbeat (see the checks below). A secret:
    // like every value, it never reaches the error's message. Empty counts as
    // absent.
    DAILY_JOB_HEARTBEAT_URL: z
      .string()
      .optional()
      .transform((value) => value || undefined)
      .pipe(z.url({ protocol: /^https$/ }).optional()),
    // Vercel defines it at build and run time; it only exists to refuse local and ci.
    VERCEL: z.string().optional(),
    // Vercel defines these at build and run time too: the kind of deployment
    // (production, preview or development) and, with no protocol, the address
    // of the deployment itself and of its Git branch. With BETTER_AUTH_URL set
    // (always in staging and production), a preview's own addresses are the
    // only hosts its auth links may take from a request (B7.7); without it
    // (local and ci only), the links take each request's origin. Empty counts
    // as absent.
    VERCEL_ENV: z
      .string()
      .optional()
      .transform((value) => value || undefined),
    VERCEL_URL: z
      .string()
      .optional()
      .transform((value) => value || undefined),
    VERCEL_BRANCH_URL: z
      .string()
      .optional()
      .transform((value) => value || undefined),
    // The commit Vercel built, which names the release in every log record
    // (B4.2). Required in the hosted environments (see the check below); local
    // and ci leave it out, and their release is "unversioned". Empty counts as
    // absent.
    VERCEL_GIT_COMMIT_SHA: z
      .string()
      .optional()
      .transform((value) => value || undefined),
    // Where the logs and the traces go by OTLP/HTTP (B4.3): the base URL, to
    // which each signal adds its path, in https in the hosted environments,
    // and each signal's headers, which carry the provider's token and dataset.
    // All three, or none: without them nothing is exported (see the checks
    // below). The headers are secrets, so like every value they never reach
    // the error's message. Empty counts as absent.
    OTEL_EXPORTER_OTLP_ENDPOINT: z
      .string()
      .optional()
      .transform((value) => value || undefined)
      .pipe(z.url({ protocol: /^https?$/ }).optional()),
    OTEL_EXPORTER_OTLP_LOGS_HEADERS: otlpHeaders,
    OTEL_EXPORTER_OTLP_TRACES_HEADERS: otlpHeaders,
    // Where the unexpected errors of the server and of the browser go (B4.4):
    // the DSN of the provider's project, an http or https URL, in https in the
    // hosted environments (see the check below). Optional for
    // now: without it nothing is sent, and the log says so. The root layout
    // hands it to the browser, so it holds no secret. Empty counts as absent.
    SENTRY_DSN: z
      .string()
      .optional()
      .transform((value) => value || undefined)
      .pipe(z.url({ protocol: /^https?$/ }).optional()),
  })
  .check((ctx) => {
    const env = ctx.value;
    const hosted = hostedEnvironments.includes(env.APP_ENV);

    if (!hosted && env.VERCEL) {
      ctx.issues.push({
        code: "custom",
        path: ["VERCEL"],
        message: "must not be set when APP_ENV is local or ci",
        input: env.VERCEL,
      });
    }

    // Only verify-full checks the certificate against the project's CA and
    // the host name: require takes any certificate, and verify-ca skips the
    // name (B7.5). A malformed URL is already reported by the field itself.
    const urlParses = URL.canParse(env.DATABASE_URL);
    const sslmode = urlParses
      ? new URL(env.DATABASE_URL).searchParams.get("sslmode")
      : null;
    if (hosted && urlParses && sslmode !== "verify-full") {
      ctx.issues.push({
        code: "custom",
        path: ["DATABASE_URL"],
        message:
          "must have sslmode=verify-full when APP_ENV is staging or production",
        input: env.DATABASE_URL,
      });
    }

    if (hosted && !env.DATABASE_CA_CERT) {
      ctx.issues.push({
        code: "custom",
        path: ["DATABASE_CA_CERT"],
        message: "is required when APP_ENV is staging or production",
        input: env.DATABASE_CA_CERT,
      });
    }

    if (hosted && env.MAILER_ADAPTER === "file") {
      ctx.issues.push({
        code: "custom",
        path: ["MAILER_ADAPTER"],
        message: "the file adapter is allowed only when APP_ENV is local or ci",
        input: env.MAILER_ADAPTER,
      });
    }

    if (env.MAILER_ADAPTER === "resend") {
      for (const name of ["RESEND_API_KEY", "MAILER_FROM"] as const) {
        if (!env[name]) {
          ctx.issues.push({
            code: "custom",
            path: [name],
            message: "is required when MAILER_ADAPTER is resend",
            input: env[name],
          });
        }
      }
    }

    // Better Auth only warns in its log about a shorter one.
    if (hosted && (env.BETTER_AUTH_SECRET ?? "").length < 32) {
      ctx.issues.push({
        code: "custom",
        path: ["BETTER_AUTH_SECRET"],
        message:
          "is required, with 32 characters or more, when APP_ENV is staging or production",
        input: env.BETTER_AUTH_SECRET,
      });
    } else if (hosted && env.BETTER_AUTH_SECRET === betterAuthDefaultSecret) {
      ctx.issues.push({
        code: "custom",
        path: ["BETTER_AUTH_SECRET"],
        message:
          "must not be Better Auth's default secret when APP_ENV is staging or production",
        input: env.BETTER_AUTH_SECRET,
      });
    }

    if (hosted && (env.CRON_SECRET ?? "").length < 32) {
      ctx.issues.push({
        code: "custom",
        path: ["CRON_SECRET"],
        message:
          "is required, with 32 characters or more, when APP_ENV is staging or production",
        input: env.CRON_SECRET,
      });
    }

    // Each secret is a key of its own (RNF-SEG-14).
    if (env.CRON_SECRET && env.CRON_SECRET === env.BETTER_AUTH_SECRET) {
      ctx.issues.push({
        code: "custom",
        path: ["CRON_SECRET"],
        message: "must be apart from BETTER_AUTH_SECRET",
        input: env.CRON_SECRET,
      });
    }

    if (env.APP_ENV === "production" && !env.DAILY_JOB_HEARTBEAT_URL) {
      ctx.issues.push({
        code: "custom",
        path: ["DAILY_JOB_HEARTBEAT_URL"],
        message: "is required when APP_ENV is production",
        input: env.DAILY_JOB_HEARTBEAT_URL,
      });
    } else if (env.APP_ENV !== "production" && env.DAILY_JOB_HEARTBEAT_URL) {
      ctx.issues.push({
        code: "custom",
        path: ["DAILY_JOB_HEARTBEAT_URL"],
        message: "must be empty unless APP_ENV is production",
        input: env.DAILY_JOB_HEARTBEAT_URL,
      });
    }

    if (hosted && !env.VERCEL_GIT_COMMIT_SHA) {
      ctx.issues.push({
        code: "custom",
        path: ["VERCEL_GIT_COMMIT_SHA"],
        message: "is required when APP_ENV is staging or production",
        input: env.VERCEL_GIT_COMMIT_SHA,
      });
    }

    // The OTLP headers carry the provider's token, which travels in clear over
    // http; and the browser of an https page refuses to send to an http DSN.
    // A malformed URL is already reported by the field itself.
    for (const name of ["OTEL_EXPORTER_OTLP_ENDPOINT", "SENTRY_DSN"] as const) {
      const url = env[name];
      if (
        hosted &&
        url &&
        URL.canParse(url) &&
        new URL(url).protocol !== "https:"
      ) {
        ctx.issues.push({
          code: "custom",
          path: [name],
          message: "must be https when APP_ENV is staging or production",
          input: url,
        });
      }
    }

    // A variable of the export that is set asks for the others: an export
    // with half its variables would send nothing, or send without the token.
    if (exportVariables.some((name) => env[name] !== undefined)) {
      for (const name of exportVariables) {
        if (env[name] === undefined) {
          ctx.issues.push({
            code: "custom",
            path: [name],
            message:
              "is required when another variable of the OTLP export is set",
            input: env[name],
          });
        }
      }
    }

    const baseUrlIssue = issueOfBaseUrl(env.BETTER_AUTH_URL, hosted);
    if (baseUrlIssue) {
      ctx.issues.push({
        code: "custom",
        path: ["BETTER_AUTH_URL"],
        message: baseUrlIssue,
        input: env.BETTER_AUTH_URL,
      });
    }
  });

// What is wrong with Better Auth's base URL, or null. Empty counts as absent,
// as Better Auth reads it. Better Auth adds its base path to the address unless
// the address has a path of its own, so only an origin is accepted: a path, a
// query or a fragment would break every link, and with a trailing slash the
// sign-up route answers 404 (B7.6).
function issueOfBaseUrl(value: string | undefined, hosted: boolean) {
  if (!value) {
    return hosted ? "is required when APP_ENV is staging or production" : null;
  }
  const url = URL.canParse(value) ? new URL(value) : null;
  const isOrigin =
    url !== null &&
    ["http:", "https:"].includes(url.protocol) &&
    url.origin === value;
  if (!isOrigin) {
    return "must be the app's origin alone, http or https, with no path and no trailing slash";
  }
  if (hosted && url.protocol !== "https:") {
    return "must be https when APP_ENV is staging or production";
  }
  return null;
}

// The names the inventory (.env.example) must list in the app's section.
export const envVariableNames = Object.keys(envSchema.shape);

// The configuration the app reads: the variables, with each default that
// depends on the environment in place.
const configurationSchema = envSchema.transform((env) => ({
  ...env,
  SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET:
    env.SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET ??
    (env.APP_ENV === "production"
      ? lockWarningsDailyBudgetByDefault.production
      : lockWarningsDailyBudgetByDefault.other),
}));

export type Env = z.output<typeof configurationSchema>;

// The release every log record and span names (B4.2): the commit Vercel built,
// which the hosted environments require, or "unversioned" locally and in ci.
export function appRelease(env: Pick<Env, "VERCEL_GIT_COMMIT_SHA">) {
  return env.VERCEL_GIT_COMMIT_SHA ?? "unversioned";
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

export function parseEnv(source: Record<string, string | undefined>): Env {
  return parseConfiguration(
    configurationSchema,
    source,
    "Invalid environment configuration:",
  );
}
