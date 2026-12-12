// @vitest-environment node
import { describe, expect, test } from "vitest";
import { appRelease, parseEnv } from "./env";

// Seam 3: pure domain functions. The source is a plain object, never process.env.
const localEnv = {
  APP_ENV: "local",
  SIGNUP_ENABLED: "true",
  DATABASE_URL: "postgresql://fake_user:fake_pass@localhost:5432/fake_db",
  MAILER_ADAPTER: "file",
};

// A fictitious certificate in the PEM format the database's settings give the
// project's CA in: its body is no real certificate.
const fakeCaCertificate =
  "-----BEGIN CERTIFICATE-----\nZmljdGljaW91cy1jYQ==\n-----END CERTIFICATE-----\n";

const stagingEnv = {
  APP_ENV: "staging",
  SIGNUP_ENABLED: "true",
  DATABASE_URL:
    "postgresql://fake_user:fake_pass@db.example.test:6543/fake_db?sslmode=verify-full",
  DATABASE_CA_CERT: fakeCaCertificate,
  MAILER_ADAPTER: "resend",
  RESEND_API_KEY: "fake-resend-api-key",
  MAILER_FROM: "DG Formação <nao-responda@dg-formacao.test>",
  BETTER_AUTH_URL: "https://dg-formacao.test",
  BETTER_AUTH_SECRET: "fake-better-auth-secret-of-32-characters",
  CRON_SECRET: "c".repeat(32),
  VERCEL_GIT_COMMIT_SHA: "fedcba9876543210fedcba9876543210fedcba98",
};

// Staging's source under this environment's name, with the daily job's
// heartbeat production asks for (B4.12), a fictitious one.
function hostedEnv(appEnv: string) {
  return {
    ...stagingEnv,
    APP_ENV: appEnv,
    ...(appEnv === "production" && {
      DAILY_JOB_HEARTBEAT_URL:
        "https://uptime.example.test/api/v1/heartbeat/tokenficticio",
    }),
  };
}

describe("a valid configuration", () => {
  test("a local source parses into typed values", () => {
    expect(parseEnv(localEnv)).toEqual({
      APP_ENV: "local",
      SIGNUP_ENABLED: true,
      DATABASE_URL: "postgresql://fake_user:fake_pass@localhost:5432/fake_db",
      MAILER_ADAPTER: "file",
      SECURITY_EVENTS_DAILY_CAP: 1000,
      SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET: 10,
    });
  });

  test("a staging source with TLS and the Resend adapter parses", () => {
    expect(parseEnv(stagingEnv)).toMatchObject({
      APP_ENV: "staging",
      MAILER_ADAPTER: "resend",
    });
  });
});

function isInvalid(source: Record<string, string | undefined>) {
  return () => parseEnv(source);
}

describe("the application environment (A1.6)", () => {
  test.each(["local", "ci", "staging", "production"])(
    "%s is accepted",
    (appEnv) => {
      expect(parseEnv({ ...hostedEnv(appEnv) }).APP_ENV).toBe(appEnv);
    },
  );

  test.each(["", "development", "test", "Production", " local", "prod"])(
    "the value %j is rejected",
    (appEnv) => {
      expect(isInvalid({ ...localEnv, APP_ENV: appEnv })).toThrow(/APP_ENV/);
    },
  );

  test.each(["local", "ci"])(
    "%s with the VERCEL variable defined is rejected",
    (appEnv) => {
      expect(isInvalid({ ...localEnv, APP_ENV: appEnv, VERCEL: "1" })).toThrow(
        /VERCEL/,
      );
    },
  );

  test.each(["staging", "production"])(
    "%s with the VERCEL variable defined is accepted",
    (appEnv) => {
      const source = { ...hostedEnv(appEnv), VERCEL: "1" };

      expect(parseEnv(source).APP_ENV).toBe(appEnv);
    },
  );

  test.each(["staging", "production"])(
    "%s with a database URL that does not require TLS is rejected",
    (appEnv) => {
      const withoutTls = {
        ...hostedEnv(appEnv),
        DATABASE_URL:
          "postgresql://fake_user:fake_pass@db.example.test/fake_db",
      };
      const withWeakTls = {
        ...withoutTls,
        DATABASE_URL: `${withoutTls.DATABASE_URL}?sslmode=disable`,
      };

      expect(isInvalid(withoutTls)).toThrow(/DATABASE_URL/);
      expect(isInvalid(withWeakTls)).toThrow(/DATABASE_URL/);
    },
  );

  test("a malformed database URL is reported by name in a hosted environment", () => {
    expect(
      isInvalid({ ...stagingEnv, DATABASE_URL: "not-a-url-at-all" }),
    ).toThrow(/DATABASE_URL/);
  });

  // B7.5: require encrypts but takes any certificate, and verify-ca does not
  // check the host name.
  test.each([
    ["staging", "require"],
    ["staging", "verify-ca"],
    ["production", "require"],
    ["production", "verify-ca"],
  ])("%s with sslmode=%s is refused by that name", (appEnv, sslmode) => {
    const message = messageOf({
      ...hostedEnv(appEnv),
      DATABASE_URL: `postgresql://fake_user:fake_pass@db.example.test/fake_db?sslmode=${sslmode}`,
    });

    expect(message).toContain("DATABASE_URL");
    expect(message).toContain("verify-full");
    expect(message).not.toContain("fake_pass");
  });

  test.each(["staging", "production"])(
    "%s with sslmode=verify-full and the project's CA is accepted",
    (appEnv) => {
      const source = { ...hostedEnv(appEnv) };

      expect(parseEnv(source)).toMatchObject({
        APP_ENV: appEnv,
        DATABASE_CA_CERT: fakeCaCertificate,
      });
    },
  );

  test.each(["staging", "production"])(
    "%s without the project's CA, absent or empty, is refused by that name",
    (appEnv) => {
      const absent: Record<string, string | undefined> = {
        ...hostedEnv(appEnv),
      };
      delete absent.DATABASE_CA_CERT;

      for (const source of [absent, { ...absent, DATABASE_CA_CERT: "" }]) {
        expect(messageOf(source)).toContain("DATABASE_CA_CERT");
      }
    },
  );

  // A certificate pasted with its line breaks written as \n reaches the
  // variable on a single line, which TLS cannot read.
  test.each([
    ["is not a certificate", "ZmljdGljaW91cy1jYQ=="],
    [
      "has its line breaks written as \\n",
      fakeCaCertificate.replaceAll("\n", "\\n"),
    ],
  ])(
    "a project's CA that %s is refused by that name, with no value printed",
    (_, value) => {
      const message = messageOf({ ...stagingEnv, DATABASE_CA_CERT: value });

      expect(message).toContain("DATABASE_CA_CERT");
      expect(message).not.toContain("ZmljdGljaW91cy1jYQ");
    },
  );

  test.each(["local", "ci"])(
    "%s reads a project's CA of whitespace only as absent",
    (appEnv) => {
      const source = { ...localEnv, APP_ENV: appEnv, DATABASE_CA_CERT: " \n" };

      expect(parseEnv(source).DATABASE_CA_CERT).toBeUndefined();
    },
  );

  test.each(["staging", "production"])(
    "%s with a project's CA of whitespace only refuses it as absent",
    (appEnv) => {
      const message = messageOf({
        ...hostedEnv(appEnv),
        DATABASE_CA_CERT: " \n",
      });

      expect(message).toContain("DATABASE_CA_CERT: is required");
    },
  );

  test.each(["local", "ci"])(
    "%s accepts a database URL without TLS",
    (appEnv) => {
      expect(parseEnv({ ...localEnv, APP_ENV: appEnv }).APP_ENV).toBe(appEnv);
    },
  );

  test.each(["staging", "production"])(
    "the file mail adapter is rejected in %s",
    (appEnv) => {
      expect(
        isInvalid({ ...hostedEnv(appEnv), MAILER_ADAPTER: "file" }),
      ).toThrow(/MAILER_ADAPTER/);
    },
  );

  test.each(["local", "ci"])(
    "the file mail adapter is accepted in %s",
    (appEnv) => {
      expect(
        parseEnv({ ...localEnv, APP_ENV: appEnv, MAILER_ADAPTER: "file" })
          .MAILER_ADAPTER,
      ).toBe("file");
    },
  );
});

describe("the Resend adapter's configuration", () => {
  test("is read when the configuration chooses the Resend adapter", () => {
    expect(parseEnv(stagingEnv)).toMatchObject({
      RESEND_API_KEY: "fake-resend-api-key",
      MAILER_FROM: "DG Formação <nao-responda@dg-formacao.test>",
    });
  });

  test.each(["RESEND_API_KEY", "MAILER_FROM"])(
    "without %s, absent or empty, the Resend adapter is refused by that name, with no value printed",
    (name) => {
      const absent: Record<string, string | undefined> = { ...stagingEnv };
      delete absent[name];

      for (const source of [absent, { ...stagingEnv, [name]: "" }]) {
        const message = messageOf(source);

        expect(message).toContain(name);
        expect(message).not.toContain("fake-resend-api-key");
        expect(message).not.toContain("nao-responda");
      }
    },
  );

  test("is not asked of the file adapter", () => {
    expect(
      parseEnv({ ...localEnv, RESEND_API_KEY: "", MAILER_FROM: "" })
        .MAILER_ADAPTER,
    ).toBe("file");
  });
});

// Better Auth starts the links of its e-mails with this address. A link the
// server asks for outside a request, the invite's, has no other origin.
describe("the base URL of Better Auth (A2.7)", () => {
  test.each(["staging", "production"])(
    "%s without it, absent or empty, is refused by that name",
    (appEnv) => {
      const absent: Record<string, string | undefined> = {
        ...hostedEnv(appEnv),
      };
      delete absent.BETTER_AUTH_URL;

      for (const source of [absent, { ...absent, BETTER_AUTH_URL: "" }]) {
        expect(messageOf(source)).toContain("BETTER_AUTH_URL");
      }
    },
  );

  test.each(["staging", "production"])(
    "%s with one that is not https is refused by that name, with no value printed",
    (appEnv) => {
      const message = messageOf({
        ...hostedEnv(appEnv),
        BETTER_AUTH_URL: "http://plataforma.example.test",
      });

      expect(message).toContain("BETTER_AUTH_URL");
      expect(message).not.toContain("plataforma");
    },
  );

  // Better Auth adds its base path to the address it is given, unless that
  // address has a path of its own.
  test.each([
    ["is not a URL", "plataforma.example.test"],
    ["has another scheme", "ftp://plataforma.example.test"],
    ["has a path", "https://plataforma.example.test/app"],
    ["has a query", "https://plataforma.example.test/?origem=1"],
  ])(
    "one that %s is refused by that name in every environment, with no value printed",
    (_, value) => {
      for (const source of [
        { ...localEnv, BETTER_AUTH_URL: value },
        { ...stagingEnv, BETTER_AUTH_URL: value },
      ]) {
        const message = messageOf(source);

        expect(message).toContain("BETTER_AUTH_URL");
        expect(message).not.toContain("plataforma");
      }
    },
  );

  test("a hosted environment reads its origin", () => {
    expect(
      parseEnv({ ...stagingEnv, BETTER_AUTH_URL: "https://dg-formacao.test" })
        .BETTER_AUTH_URL,
    ).toBe("https://dg-formacao.test");
  });

  // B7.6: with the slash, the sign-up route answers 404 (#14).
  test("one with a trailing slash is refused by that name in every environment, with no value printed", () => {
    for (const source of [
      { ...localEnv, BETTER_AUTH_URL: "http://localhost:3000/" },
      { ...stagingEnv, BETTER_AUTH_URL: "https://plataforma.example.test/" },
    ]) {
      const message = messageOf(source);

      expect(message).toContain("BETTER_AUTH_URL");
      expect(message).not.toContain("plataforma");
      expect(message).not.toContain("localhost");
    }
  });

  test.each(["local", "ci"])(
    "%s runs without it, absent or empty, or with an http one",
    (appEnv) => {
      const source = { ...localEnv, APP_ENV: appEnv };

      expect(parseEnv(source).APP_ENV).toBe(appEnv);
      expect(parseEnv({ ...source, BETTER_AUTH_URL: "" }).APP_ENV).toBe(appEnv);
      expect(
        parseEnv({ ...source, BETTER_AUTH_URL: "http://localhost:3100" })
          .BETTER_AUTH_URL,
      ).toBe("http://localhost:3100");
    },
  );
});

// B7.4: Better Auth signs the sessions with it. Better Auth 1.7.29 asks for 32
// characters or more, and only warns in its log when it gets fewer.
describe("the secret of Better Auth (B7.4)", () => {
  // Built by repetition, so the secret scan in CI reads no secret-like literal.
  const shortSecret = "s".repeat(31);
  const longEnoughSecret = "s".repeat(32);

  test("the fictitious secrets have the lengths their names say", () => {
    expect([shortSecret.length, longEnoughSecret.length]).toEqual([31, 32]);
  });

  test.each(["staging", "production"])(
    "%s without it, absent or empty, is refused by that name",
    (appEnv) => {
      const absent: Record<string, string | undefined> = {
        ...hostedEnv(appEnv),
      };
      delete absent.BETTER_AUTH_SECRET;

      for (const source of [absent, { ...absent, BETTER_AUTH_SECRET: "" }]) {
        expect(messageOf(source)).toContain("BETTER_AUTH_SECRET");
      }
    },
  );

  test.each(["staging", "production"])(
    "%s with one of 31 characters is refused by that name, with no value printed",
    (appEnv) => {
      const message = messageOf({
        ...hostedEnv(appEnv),
        BETTER_AUTH_SECRET: shortSecret,
      });

      expect(message).toContain("BETTER_AUTH_SECRET");
      expect(message).not.toContain("fictitious-secret");
    },
  );

  // Better Auth 1.7.29's own default, which it refuses in production only when
  // it builds its context, at the first request: the app would start and
  // every sign-in fail.
  test.each(["staging", "production"])(
    "%s with Better Auth's default secret is refused by that name, with no value printed",
    (appEnv) => {
      const message = messageOf({
        ...hostedEnv(appEnv),
        BETTER_AUTH_SECRET: "better-auth-secret-12345678901234567890",
      });

      expect(message).toContain("BETTER_AUTH_SECRET");
      expect(message).not.toContain("better-auth-secret");
    },
  );

  test.each(["staging", "production"])(
    "%s runs with one of 32 characters",
    (appEnv) => {
      const source = {
        ...hostedEnv(appEnv),
        BETTER_AUTH_SECRET: longEnoughSecret,
      };

      expect(parseEnv(source).APP_ENV).toBe(appEnv);
    },
  );

  // The E2E makes one for each run.
  test.each(["local", "ci"])("%s runs without it", (appEnv) => {
    const source = { ...localEnv, APP_ENV: appEnv };

    expect(parseEnv(source).APP_ENV).toBe(appEnv);
    expect(parseEnv({ ...source, BETTER_AUTH_SECRET: "" }).APP_ENV).toBe(
      appEnv,
    );
  });
});

// B7.8 and B4.11: the secret the daily job's caller sends, as Vercel's cron
// sends it, in `Authorization: Bearer <secret>`. Vercel asks for 16 characters
// or more, and a space or a line break in it makes every call a 401.
describe("the secret of the jobs (B7.8)", () => {
  // Built by repetition, so the secret scan in CI reads no secret-like literal.
  const shortSecret = "q".repeat(31);
  const longEnoughSecret = "q".repeat(32);

  test("the fictitious secrets have the lengths their names say", () => {
    expect([shortSecret.length, longEnoughSecret.length]).toEqual([31, 32]);
  });

  test.each(["staging", "production"])(
    "%s without it, absent or empty, is refused by that name",
    (appEnv) => {
      const absent: Record<string, string | undefined> = {
        ...hostedEnv(appEnv),
      };
      delete absent.CRON_SECRET;

      for (const source of [absent, { ...absent, CRON_SECRET: "" }]) {
        expect(messageOf(source)).toContain("CRON_SECRET");
      }
    },
  );

  test.each(["staging", "production"])(
    "%s with one of 31 characters is refused by that name, with no value printed",
    (appEnv) => {
      const message = messageOf({
        ...hostedEnv(appEnv),
        CRON_SECRET: shortSecret,
      });

      expect(message).toContain("CRON_SECRET");
      expect(message).not.toContain(shortSecret);
    },
  );

  test.each(["staging", "production"])(
    "%s runs with one of 32 characters",
    (appEnv) => {
      const source = {
        ...hostedEnv(appEnv),
        CRON_SECRET: longEnoughSecret,
      };

      expect(parseEnv(source).CRON_SECRET).toBe(longEnoughSecret);
    },
  );

  test.each([
    ["a space", `${"q".repeat(16)} ${"q".repeat(16)}`],
    ["a line break", `${"q".repeat(32)}\n`],
    ["a tab", `\t${"q".repeat(32)}`],
    ["a character that is not ASCII", `${"q".repeat(32)}é`],
  ])(
    "one with %s is refused by that name in any environment, with no value printed",
    (_, secret) => {
      for (const source of [
        { ...stagingEnv, CRON_SECRET: secret },
        { ...localEnv, CRON_SECRET: secret },
      ]) {
        const message = messageOf(source);

        expect(message).toContain("CRON_SECRET");
        expect(message).not.toContain("qqqq");
      }
    },
  );

  test("one equal to the secret of Better Auth is refused by that name, with no value printed", () => {
    const message = messageOf({
      ...stagingEnv,
      CRON_SECRET: stagingEnv.BETTER_AUTH_SECRET,
    });

    expect(message).toContain("CRON_SECRET");
    expect(message).not.toContain(stagingEnv.BETTER_AUTH_SECRET);
  });

  test.each(["local", "ci"])(
    "%s runs without it, absent or empty, which counts as absent",
    (appEnv) => {
      const source = { ...localEnv, APP_ENV: appEnv };

      expect(parseEnv(source).CRON_SECRET).toBeUndefined();
      expect(
        parseEnv({ ...source, CRON_SECRET: "" }).CRON_SECRET,
      ).toBeUndefined();
    },
  );
});

// B4.12: the daily job's heartbeat is production's alone, so a call in
// another environment, even with its own secret, never pings it. Its URL is a
// secret: the provider calls it the heartbeat's secret URL.
describe("the URL of the daily job's heartbeat (B4.12)", () => {
  const token = "tokenficticiodoheartbeat";
  const heartbeatUrl = `https://uptime.example.test/api/v1/heartbeat/${token}`;

  test("production without it, absent or empty, is refused by that name", () => {
    const absent = { ...stagingEnv, APP_ENV: "production" };

    for (const source of [absent, { ...absent, DAILY_JOB_HEARTBEAT_URL: "" }]) {
      expect(messageOf(source)).toContain(
        "DAILY_JOB_HEARTBEAT_URL: is required when APP_ENV is production",
      );
    }
  });

  test("production runs with an https one", () => {
    const source = {
      ...stagingEnv,
      APP_ENV: "production",
      DAILY_JOB_HEARTBEAT_URL: heartbeatUrl,
    };

    expect(parseEnv(source).DAILY_JOB_HEARTBEAT_URL).toBe(heartbeatUrl);
  });

  test.each([
    ["an http one", `http://uptime.example.test/api/v1/heartbeat/${token}`],
    ["one that is no URL", `uptime.example.test/${token}`],
  ])(
    "production with %s is refused by that name, with no value printed",
    (_, url) => {
      const message = messageOf({
        ...stagingEnv,
        APP_ENV: "production",
        DAILY_JOB_HEARTBEAT_URL: url,
      });

      expect(message).toContain("DAILY_JOB_HEARTBEAT_URL");
      expect(message).not.toContain(token);
    },
  );

  test.each(["staging", "local", "ci"])(
    "%s with one is refused by that name, with no value printed",
    (appEnv) => {
      const message = messageOf({
        ...(appEnv === "staging" ? stagingEnv : localEnv),
        APP_ENV: appEnv,
        DAILY_JOB_HEARTBEAT_URL: heartbeatUrl,
      });

      expect(message).toContain(
        "DAILY_JOB_HEARTBEAT_URL: must be empty unless APP_ENV is production",
      );
      expect(message).not.toContain(token);
    },
  );

  test.each(["staging", "local", "ci"])(
    "%s runs without it, absent or empty, which counts as absent",
    (appEnv) => {
      const source = {
        ...(appEnv === "staging" ? stagingEnv : localEnv),
        APP_ENV: appEnv,
      };

      expect(parseEnv(source).DAILY_JOB_HEARTBEAT_URL).toBeUndefined();
      expect(
        parseEnv({ ...source, DAILY_JOB_HEARTBEAT_URL: "" })
          .DAILY_JOB_HEARTBEAT_URL,
      ).toBeUndefined();
    },
  );
});

describe("the public sign-up switch (A1.13)", () => {
  test.each([
    ["true", true],
    ["false", false],
  ])("%s becomes the boolean %s", (value, expected) => {
    expect(
      parseEnv({ ...localEnv, SIGNUP_ENABLED: value }).SIGNUP_ENABLED,
    ).toBe(expected);
  });

  test.each(["", "TRUE", "False", "1", "0", "yes", " true", "true "])(
    "the value %j fails",
    (value) => {
      expect(isInvalid({ ...localEnv, SIGNUP_ENABLED: value })).toThrow(
        /SIGNUP_ENABLED/,
      );
    },
  );
});

describe("the security log's daily cap (A5.14)", () => {
  test("is 1,000 new rows a day when the variable is absent", () => {
    expect(parseEnv(localEnv).SECURITY_EVENTS_DAILY_CAP).toBe(1000);
  });

  test.each([
    ["1", 1],
    ["250", 250],
    ["1000", 1000],
    ["2000", 2000],
  ])("%s becomes the number %i", (value, expected) => {
    expect(
      parseEnv({ ...localEnv, SECURITY_EVENTS_DAILY_CAP: value })
        .SECURITY_EVENTS_DAILY_CAP,
    ).toBe(expected);
  });

  test.each([
    "0",
    "2001",
    "5000",
    "-1",
    "1.5",
    "1.000",
    "1,000",
    "1e3",
    "0x10",
    "+5",
    "abc",
    "",
    " 5",
    "5 ",
  ])("the value %j fails", (value) => {
    expect(
      isInvalid({ ...localEnv, SECURITY_EVENTS_DAILY_CAP: value }),
    ).toThrow(/SECURITY_EVENTS_DAILY_CAP/);
  });

  test("an invalid value is reported by name, never printed", () => {
    const message = messageOf({
      ...localEnv,
      SECURITY_EVENTS_DAILY_CAP: "7531",
    });

    expect(message).toContain("SECURITY_EVENTS_DAILY_CAP");
    expect(message).not.toContain("7531");
  });
});

describe("the daily budget of lock warnings (NF-B3)", () => {
  const productionEnv = hostedEnv("production");

  test.each([
    ["production", productionEnv, 30],
    ["staging", stagingEnv, 10],
    ["local", localEnv, 10],
    ["ci", { ...localEnv, APP_ENV: "ci" }, 10],
  ])(
    "is %s's own when the variable is absent or empty: %i warnings a day",
    (_, source, expected) => {
      expect(parseEnv(source).SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET).toBe(
        expected,
      );
      expect(
        parseEnv({ ...source, SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET: "" })
          .SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET,
      ).toBe(expected);
    },
  );

  test.each([
    ["1", 1],
    ["2", 2],
    ["45", 45],
    ["100", 100],
  ])("%s becomes the number %i, in any environment", (value, expected) => {
    for (const source of [localEnv, stagingEnv, productionEnv]) {
      expect(
        parseEnv({ ...source, SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET: value })
          .SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET,
      ).toBe(expected);
    }
  });

  test.each(["0", "101", "-1", "1.5", "1e1", "+5", "abc", " 5", "5 "])(
    "the value %j fails",
    (value) => {
      expect(
        isInvalid({ ...localEnv, SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET: value }),
      ).toThrow(/SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET/);
    },
  );

  test("an invalid value is reported by name, never printed", () => {
    const message = messageOf({
      ...localEnv,
      SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET: "7531",
    });

    expect(message).toContain("SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET");
    expect(message).not.toContain("7531");
  });
});

describe("the Vercel deployment's kind and addresses (B7.7)", () => {
  const vercelSource = {
    ...stagingEnv,
    VERCEL: "1",
    VERCEL_ENV: "preview",
    VERCEL_URL: "dg-formacao-a1b2c3d4e-equipe.vercel.app",
    VERCEL_BRANCH_URL: "dg-formacao-git-feat-x-equipe.vercel.app",
  };

  test("are read as Vercel defines them", () => {
    expect(parseEnv(vercelSource)).toMatchObject({
      VERCEL_ENV: "preview",
      VERCEL_URL: "dg-formacao-a1b2c3d4e-equipe.vercel.app",
      VERCEL_BRANCH_URL: "dg-formacao-git-feat-x-equipe.vercel.app",
    });
  });

  test.each(["VERCEL_ENV", "VERCEL_URL", "VERCEL_BRANCH_URL"] as const)(
    "%s empty counts as absent",
    (name) => {
      expect(parseEnv({ ...vercelSource, [name]: "" })[name]).toBeUndefined();
    },
  );
});

describe("the release (B4.2)", () => {
  const commitSha = "0123456789abcdef0123456789abcdef01234567";

  test.each(["staging", "production"])(
    "%s without the commit's SHA, absent or empty, is refused by that name",
    (appEnv) => {
      const absent: Record<string, string | undefined> = {
        ...hostedEnv(appEnv),
      };
      delete absent.VERCEL_GIT_COMMIT_SHA;

      for (const source of [absent, { ...absent, VERCEL_GIT_COMMIT_SHA: "" }]) {
        expect(messageOf(source)).toContain("VERCEL_GIT_COMMIT_SHA");
      }
    },
  );

  test.each(["staging", "production"])("%s is the commit's SHA", (appEnv) => {
    const source = {
      ...hostedEnv(appEnv),
      VERCEL_GIT_COMMIT_SHA: commitSha,
    };

    expect(appRelease(parseEnv(source))).toBe(commitSha);
  });

  test.each(["local", "ci"])(
    "%s without the commit's SHA is unversioned",
    (appEnv) => {
      const source = { ...localEnv, APP_ENV: appEnv };

      expect(appRelease(parseEnv(source))).toBe("unversioned");
      expect(
        appRelease(parseEnv({ ...source, VERCEL_GIT_COMMIT_SHA: "" })),
      ).toBe("unversioned");
    },
  );
});

describe("the export of logs and traces (B4.3)", () => {
  // The Axiom token is fictitious and made at run time, never a literal.
  const token = `xaat-${"f".repeat(8)}-${Date.now().toString(36)}`;
  const exportSource = {
    ...stagingEnv,
    OTEL_EXPORTER_OTLP_ENDPOINT: "https://otlp.example.test",
    OTEL_EXPORTER_OTLP_LOGS_HEADERS: `Authorization=Bearer ${token},X-Axiom-Dataset=dg-logs`,
    OTEL_EXPORTER_OTLP_TRACES_HEADERS: `Authorization=Bearer ${token},X-Axiom-Dataset=dg-traces`,
  };

  test("is read with its endpoint and each signal's headers", () => {
    expect(parseEnv(exportSource)).toMatchObject({
      OTEL_EXPORTER_OTLP_ENDPOINT: "https://otlp.example.test",
      OTEL_EXPORTER_OTLP_LOGS_HEADERS: {
        Authorization: `Bearer ${token}`,
        "X-Axiom-Dataset": "dg-logs",
      },
      OTEL_EXPORTER_OTLP_TRACES_HEADERS: {
        Authorization: `Bearer ${token}`,
        "X-Axiom-Dataset": "dg-traces",
      },
    });
  });

  test.each(["local", "ci", "staging", "production"])(
    "%s runs without it, absent or empty",
    (appEnv) => {
      const source = { ...hostedEnv(appEnv) };
      const empty = {
        ...source,
        OTEL_EXPORTER_OTLP_ENDPOINT: "",
        OTEL_EXPORTER_OTLP_LOGS_HEADERS: "",
        OTEL_EXPORTER_OTLP_TRACES_HEADERS: "",
      };

      expect(parseEnv(source).OTEL_EXPORTER_OTLP_ENDPOINT).toBeUndefined();
      expect(parseEnv(empty).OTEL_EXPORTER_OTLP_ENDPOINT).toBeUndefined();
    },
  );

  test.each([
    "OTEL_EXPORTER_OTLP_LOGS_HEADERS",
    "OTEL_EXPORTER_OTLP_TRACES_HEADERS",
  ] as const)(
    "%s that is no list of name=value pairs is refused by that name, with no value printed",
    (name) => {
      const message = messageOf({
        ...exportSource,
        [name]: `Authorization: Bearer ${token}`,
      });

      expect(message).toContain(name);
      expect(message).not.toContain(token);
    },
  );

  test.each([
    "OTEL_EXPORTER_OTLP_LOGS_HEADERS",
    "OTEL_EXPORTER_OTLP_TRACES_HEADERS",
  ] as const)("the endpoint without %s is refused by that name", (name) => {
    const message = messageOf({ ...exportSource, [name]: "" });

    expect(message).toContain(name);
    expect(message).not.toContain(token);
  });

  test("headers without the endpoint are refused by its name, with no value printed", () => {
    const message = messageOf({
      ...exportSource,
      OTEL_EXPORTER_OTLP_ENDPOINT: "",
    });

    expect(message).toContain("OTEL_EXPORTER_OTLP_ENDPOINT");
    expect(message).not.toContain(token);
  });

  // OpenTelemetry's variables URL-encode each value, which the export decodes
  // when it starts.
  test.each([
    "OTEL_EXPORTER_OTLP_LOGS_HEADERS",
    "OTEL_EXPORTER_OTLP_TRACES_HEADERS",
  ] as const)(
    "%s with a value that is not URL-encoded is refused by that name, with no value printed",
    (name) => {
      const message = messageOf({
        ...exportSource,
        [name]: `Authorization=Bearer ${token}%zz,X-Axiom-Dataset=dg-logs`,
      });

      expect(message).toContain(name);
      expect(message).not.toContain(token);
    },
  );

  // Each pair becomes an HTTP header of every export, which Node refuses
  // there, so the export would fail at each send and say nothing.
  test.each(
    [
      "OTEL_EXPORTER_OTLP_LOGS_HEADERS",
      "OTEL_EXPORTER_OTLP_TRACES_HEADERS",
    ].flatMap((name) =>
      [
        [
          "a line break in a value",
          `Authorization=Bearer ${token}%0D%0AX-Evil=1`,
        ],
        ["a control character in a value", `Authorization=Bearer ${token}%00`],
        ["an empty value", `Authorization=Bearer ${token},X-Axiom-Dataset= `],
        [
          "a value of spaces alone",
          `Authorization=Bearer ${token},X-Axiom-Dataset=%20`,
        ],
        ["a name that is no header name", `Author(ization)=Bearer ${token}`],
      ].map(([what, value]) => [name, what, value] as const),
    ),
  )(
    "%s with %s is refused by that name, with no value printed",
    (name, _, value) => {
      const message = messageOf({ ...exportSource, [name]: value });

      expect(message).toContain(
        `${name}: must be HTTP headers, each name a token and each value not empty, without control characters`,
      );
      expect(message).not.toContain(token);
    },
  );

  test("each header's value is read URL-decoded", () => {
    const source = {
      ...exportSource,
      OTEL_EXPORTER_OTLP_LOGS_HEADERS: `Authorization=Bearer%20${token}, X-Axiom-Dataset = dg-logs`,
    };

    expect(parseEnv(source).OTEL_EXPORTER_OTLP_LOGS_HEADERS).toEqual({
      Authorization: `Bearer ${token}`,
      "X-Axiom-Dataset": "dg-logs",
    });
  });

  // The headers carry the provider's token.
  test.each(["staging", "production"])(
    "%s with an http endpoint is refused by its name, with no value printed",
    (appEnv) => {
      const message = messageOf({
        ...exportSource,
        APP_ENV: appEnv,
        OTEL_EXPORTER_OTLP_ENDPOINT: "http://otlp.example.test",
      });

      expect(message).toContain(
        "OTEL_EXPORTER_OTLP_ENDPOINT: must be https when APP_ENV is staging or production",
      );
      expect(message).not.toContain("otlp.example.test");
    },
  );

  test.each(["local", "ci"])("%s takes an http endpoint", (appEnv) => {
    const source = {
      ...exportSource,
      ...localEnv,
      APP_ENV: appEnv,
      OTEL_EXPORTER_OTLP_ENDPOINT: "http://127.0.0.1:4318",
    };

    expect(parseEnv(source).OTEL_EXPORTER_OTLP_ENDPOINT).toBe(
      "http://127.0.0.1:4318",
    );
  });

  test("an endpoint that is no http or https URL is refused by its name", () => {
    expect(
      messageOf({
        ...exportSource,
        OTEL_EXPORTER_OTLP_ENDPOINT: "otlp.example.test",
      }),
    ).toContain("OTEL_EXPORTER_OTLP_ENDPOINT");
  });
});

describe("the DSN of the error reporting (B4.4)", () => {
  // A fictitious DSN: its key is no real project's.
  const dsn = "https://chave-ficticia@sentry.example.test/1";

  test("is read when set", () => {
    expect(parseEnv({ ...stagingEnv, SENTRY_DSN: dsn }).SENTRY_DSN).toBe(dsn);
  });

  test.each(["local", "ci", "staging", "production"])(
    "%s may leave it out, or empty",
    (appEnv) => {
      const source = { ...hostedEnv(appEnv) };

      expect(parseEnv(source).SENTRY_DSN).toBeUndefined();
      expect(
        parseEnv({ ...source, SENTRY_DSN: "" }).SENTRY_DSN,
      ).toBeUndefined();
    },
  );

  test("one that is no http or https URL is refused by its name, with no value printed", () => {
    const message = messageOf({
      ...localEnv,
      SENTRY_DSN: "chave-ficticia-sentry.example.test",
    });

    expect(message).toContain("SENTRY_DSN");
    expect(message).not.toContain("chave-ficticia");
  });

  // The browser of an https page refuses to send to an http address (mixed
  // content), so the reporting would fail without a word.
  test.each(["staging", "production"])(
    "%s with an http DSN is refused by its name, with no value printed",
    (appEnv) => {
      const message = messageOf({
        ...hostedEnv(appEnv),
        SENTRY_DSN: "http://chave-ficticia@sentry.example.test/1",
      });

      expect(message).toContain(
        "SENTRY_DSN: must be https when APP_ENV is staging or production",
      );
      expect(message).not.toContain("chave-ficticia");
    },
  );

  test.each(["local", "ci"])("%s takes an http DSN", (appEnv) => {
    const local = "http://chaveficticia@localhost:3190/1";

    expect(
      parseEnv({ ...localEnv, APP_ENV: appEnv, SENTRY_DSN: local }).SENTRY_DSN,
    ).toBe(local);
  });
});

function messageOf(source: Record<string, string | undefined>) {
  try {
    parseEnv(source);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("expected the configuration to be invalid");
}

describe("a missing required variable (A1.5)", () => {
  test.each(["APP_ENV", "SIGNUP_ENABLED", "DATABASE_URL", "MAILER_ADAPTER"])(
    "without %s the message names it and prints no value",
    (name) => {
      const source: Record<string, string | undefined> = { ...localEnv };
      delete source[name];

      const message = messageOf(source);

      expect(message).toContain(name);
      for (const [other, value] of Object.entries(localEnv)) {
        if (other !== name) expect(message).not.toContain(value);
      }
    },
  );

  test("every missing variable is named in the same message, one per line", () => {
    const lines = messageOf({}).split("\n");

    expect(lines[0]).toBe("Invalid environment configuration:");
    expect(lines.slice(1).map((line) => line.split(":")[0])).toEqual([
      "- APP_ENV",
      "- SIGNUP_ENABLED",
      "- DATABASE_URL",
      "- MAILER_ADAPTER",
    ]);
  });

  test("an invalid value is reported by name, never printed", () => {
    const message = messageOf({
      ...localEnv,
      APP_ENV: "banana-env",
      DATABASE_URL: "not-a-url-with-secret-token",
    });

    expect(message).toContain("APP_ENV");
    expect(message).toContain("DATABASE_URL");
    expect(message).not.toContain("banana-env");
    expect(message).not.toContain("secret-token");
  });
});
