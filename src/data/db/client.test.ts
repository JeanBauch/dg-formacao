// @vitest-environment node
import { afterEach, describe, expect, test, vi } from "vitest";

// B7.5: the TLS options the database client hands to Node when it connects,
// read from the client as the server builds it from a configuration. Nothing
// connects: postgres.js opens a connection only at the first query.
const fakeCaCertificate =
  "-----BEGIN CERTIFICATE-----\nZmljdGljaW91cy1jYQ==\n-----END CERTIFICATE-----\n";

const hostedConfiguration = {
  APP_ENV: "production",
  SIGNUP_ENABLED: "true",
  DATABASE_URL:
    "postgresql://fake_user:fake_pass@db.example.test:6543/fake_db?sslmode=verify-full",
  DATABASE_CA_CERT: fakeCaCertificate,
  MAILER_ADAPTER: "resend",
  RESEND_API_KEY: "fake-resend-api-key",
  MAILER_FROM: "nao-responda@dg-formacao.test",
  BETTER_AUTH_URL: "https://dg-formacao.test",
  BETTER_AUTH_SECRET: "fake-better-auth-secret-of-32-characters",
  CRON_SECRET: "c".repeat(32),
  DAILY_JOB_HEARTBEAT_URL:
    "https://uptime.example.test/api/v1/heartbeat/tokenficticio",
  VERCEL: "1",
  VERCEL_GIT_COMMIT_SHA: "fedcba9876543210fedcba9876543210fedcba98",
};

const localConfiguration = {
  APP_ENV: "local",
  SIGNUP_ENABLED: "true",
  DATABASE_URL: "postgresql://fake_user:fake_pass@localhost:5432/fake_db",
  MAILER_ADAPTER: "file",
  VERCEL: "",
  // Whatever CA the developer's shell exports, this configuration has none.
  DATABASE_CA_CERT: "",
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function tlsOptionsFor(configuration: Record<string, string>) {
  for (const [name, value] of Object.entries(configuration)) {
    vi.stubEnv(name, value);
  }
  const { db } = await import("./client");
  return db.$client.options.ssl;
}

describe("the database client's TLS (B7.5)", () => {
  test("in a hosted environment, verifies the database's certificate against the project's CA, and its host name", async () => {
    const tls = await tlsOptionsFor(hostedConfiguration);

    expect(tls).toMatchObject({ ca: fakeCaCertificate });
    // Neither turned off: Node then checks the chain and the host name.
    expect(tls).not.toHaveProperty("rejectUnauthorized");
    expect(tls).not.toHaveProperty("checkServerIdentity");
  });

  test("locally, without a CA, connects as the URL says, as before", async () => {
    expect(await tlsOptionsFor(localConfiguration)).toBe(false);
  });
});
