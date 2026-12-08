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
