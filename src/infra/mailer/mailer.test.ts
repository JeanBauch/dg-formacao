// @vitest-environment node
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// Next's after(), held by the test: a task runs only when the test says that the
// response has been sent, as Next runs it then.
// Outside a request it holds nothing and throws.
const heldTasks = vi.hoisted((): (() => unknown)[] => []);
const request = vi.hoisted(() => ({ isServed: true }));
vi.mock("next/server", () => ({
  after: (task: () => unknown) => {
    if (!request.isServed) {
      throw new Error("`after` was called outside a request scope.");
    }
    heldTasks.push(task);
  },
}));

const email = {
  to: "titular-adaptador@example.com",
  subject: "Assunto",
  text: "Texto com o link https://dg-formacao.test/confirmar\n",
};

const repositoryRoot = process.cwd();
let workingDirectory: string;

// The mailbox is a folder of the server's working directory, so each test works
// in an empty one of its own.
beforeEach(async () => {
  heldTasks.length = 0;
  request.isServed = true;
  workingDirectory = await mkdtemp(join(tmpdir(), "dg-mailer-"));
  process.chdir(workingDirectory);
});

afterEach(async () => {
  process.chdir(repositoryRoot);
  await rm(workingDirectory, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.resetModules();
});

// A mailbox that does not exist yet holds no message; one that cannot be read
// fails the test.
async function mailbox(): Promise<unknown[]> {
  const files = await readdir(".mailbox").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  return Promise.all(
    files.map(async (file) =>
      JSON.parse(await readFile(join(".mailbox", file), "utf8")),
    ),
  );
}

// The application's mailer, as the server builds it from this configuration.
async function mailerFor(configuration: Record<string, string>) {
  for (const [name, value] of Object.entries(configuration)) {
    vi.stubEnv(name, value);
  }
  return (await import("@/infra/mailer")).mailer;
}

const localWithTheFileAdapter = {
  APP_ENV: "local",
  SIGNUP_ENABLED: "true",
  DATABASE_URL: "postgresql://fake_user:fake_pass@localhost:5432/fake_db",
  MAILER_ADAPTER: "file",
  VERCEL: "",
};

const hostedWithResend = {
  SIGNUP_ENABLED: "true",
  DATABASE_URL:
    "postgresql://fake_user:fake_pass@db.example.test:6543/fake_db?sslmode=verify-full",
  DATABASE_CA_CERT:
    "-----BEGIN CERTIFICATE-----\nZmljdGljaW91cy1jYQ==\n-----END CERTIFICATE-----\n",
  MAILER_ADAPTER: "resend",
  RESEND_API_KEY: "fake-resend-api-key",
  MAILER_FROM: "nao-responda@dg-formacao.test",
  BETTER_AUTH_URL: "https://dg-formacao.test",
  BETTER_AUTH_SECRET: "fake-better-auth-secret-of-32-characters",
  CRON_SECRET: "c".repeat(32),
  VERCEL: "",
  VERCEL_GIT_COMMIT_SHA: "fedcba9876543210fedcba9876543210fedcba98",
};

// The adapter the configuration chooses, seen by where a message goes. Resend's
// own send has no test in spec A (the real one is a criterion of B1 and B4), so
// the network is cut here and only the address asked for is read.
describe("the adapter the configuration chooses", () => {
  const hostsAsked: string[] = [];

  beforeEach(() => {
    hostsAsked.length = 0;
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      hostsAsked.push(new URL(new Request(input).url).host);
      return Response.json({ id: "fictitious" });
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // A send of the application's mailer, with the response already sent.
  async function sendWith(configuration: Record<string, string>) {
    const mailer = await mailerFor(configuration);
    const sending = mailer.send(email);
    await Promise.all(heldTasks.map((task) => task()));
    await sending;
  }

  test.each(["local", "ci"])(
    "in %s with the file adapter, takes the server's e-mails to the file mailbox, and nothing leaves",
    async (APP_ENV) => {
      await sendWith({ ...localWithTheFileAdapter, APP_ENV });

      expect(await mailbox()).toEqual([email]);
      expect(hostsAsked).toEqual([]);
    },
  );

  test.each(["staging", "production"])(
    "in %s, takes the server's e-mails to Resend, and none to the file mailbox",
    async (APP_ENV) => {
      await sendWith({
        ...hostedWithResend,
        APP_ENV,
        // Production asks for the daily job's heartbeat (B4.12).
        ...(APP_ENV === "production" && {
          DAILY_JOB_HEARTBEAT_URL:
            "https://uptime.example.test/api/v1/heartbeat/tokenficticio",
        }),
      });

      expect(hostsAsked).toEqual(["api.resend.com"]);
      expect(await mailbox()).toEqual([]);
    },
  );
});

test("the file adapter holds the send in after(), and the message reaches the mailbox only when Next runs it", async () => {
  const mailer = await mailerFor(localWithTheFileAdapter);
  let sent = false;

  const sending = mailer.send(email).then(() => {
    sent = true;
  });

  expect(heldTasks).toHaveLength(1);
  // Long enough for a send that did not wait to have written its message.
  await delay(100);
  expect(await mailbox()).toEqual([]);
  expect(sent).toBe(false);

  await heldTasks[0]();
  await sending;

  expect(await mailbox()).toEqual([email]);
});

// Next prints a failed after() task with its whole error, whose message could
// name the recipient, so the failure goes to whoever started the send, which
// logs its name and code alone (A3.9, RNF-OBS-01).
test("a delivery that fails inside after() rejects the send, and the task Next runs does not fail", async () => {
  const mailer = await mailerFor(localWithTheFileAdapter);
  // A file where the mailbox's folder goes: the message cannot be written.
  await writeFile(".mailbox", "");

  const failure = expect(mailer.send(email)).rejects.toMatchObject({
    code: "EEXIST",
  });

  await expect(Promise.resolve(heldTasks[0]())).resolves.toBeUndefined();
  await failure;
});

// A send that is allowed only by a check, such as the daily budget of lock
// warnings (NF-B3), runs the check in the same task as the delivery, once the
// response has gone (B7.3, A3.7).
describe("a send with a condition", () => {
  test("asks it only when Next runs the task, then delivers the message when it allows", async () => {
    const mailer = await mailerFor(localWithTheFileAdapter);
    let asked = 0;

    const sending = mailer.send(email, {
      onlyIf: async () => {
        asked += 1;
        return true;
      },
    });

    expect(heldTasks).toHaveLength(1);
    await delay(100);
    expect(asked).toBe(0);

    await heldTasks[0]();
    await sending;

    expect(asked).toBe(1);
    expect(await mailbox()).toEqual([email]);
  });

  test("delivers nothing when it refuses, and the send ends well", async () => {
    const mailer = await mailerFor(localWithTheFileAdapter);

    const sending = mailer.send(email, { onlyIf: async () => false });
    await heldTasks[0]();

    await expect(sending).resolves.toBeUndefined();
    expect(await mailbox()).toEqual([]);
  });

  test("that fails rejects the send, delivers nothing, and the task Next runs does not fail", async () => {
    const mailer = await mailerFor(localWithTheFileAdapter);

    const failure = expect(
      mailer.send(email, {
        onlyIf: async () => {
          throw new Error("The count failed");
        },
      }),
    ).rejects.toThrow("The count failed");

    await expect(Promise.resolve(heldTasks[0]())).resolves.toBeUndefined();
    await failure;
    expect(await mailbox()).toEqual([]);
  });
});

// Whoever starts a send may say what to do when it fails, such as marking the
// day's event (B4.8). It runs in the send's own task, which keeps the server's
// function alive until it ends.
describe("what a send does on its failure", () => {
  test("runs in the send's task: the send rejects without waiting for it, and the task ends only once it has ended", async () => {
    const mailer = await mailerFor(localWithTheFileAdapter);
    await writeFile(".mailbox", "");
    const told: unknown[] = [];
    let endIt = () => {};
    const sending = mailer.send(email, {
      onFailure: (limit) => {
        told.push(limit);
        return new Promise<void>((resolve) => {
          endIt = resolve;
        });
      },
    });
    const failure = expect(sending).rejects.toMatchObject({ code: "EEXIST" });
    let taskEnded = false;

    const task = Promise.resolve(heldTasks[0]()).then(() => {
      taskEnded = true;
    });

    await failure;
    await delay(50);
    // No limit of the provider: the failure is none of its.
    expect(told).toEqual([null]);
    expect(taskEnded).toBe(false);

    endIt();
    await task;
    expect(taskEnded).toBe(true);
  });

  test("runs when the condition fails too, and not when the send ends well or the condition refuses it", async () => {
    const mailer = await mailerFor(localWithTheFileAdapter);
    const told: string[] = [];
    const send = (name: string, onlyIf?: () => Promise<boolean>) =>
      mailer.send(email, {
        onlyIf,
        onFailure: async (limit) => {
          told.push(`${name}: ${limit}`);
        },
      });

    const sends = Promise.allSettled([
      send("delivered"),
      send("refused by the condition", async () => false),
      send("failed condition", async () => {
        throw new Error("The count failed");
      }),
    ]);
    await Promise.all(heldTasks.map((task) => task()));

    expect((await sends).map(({ status }) => status)).toEqual([
      "fulfilled",
      "fulfilled",
      "rejected",
    ]);
    expect(told).toEqual(["failed condition: null"]);
  });

  test.each([
    ["rejects", () => Promise.reject(new Error("The mark failed"))],
    [
      "throws",
      () => {
        throw new Error("The mark failed");
      },
    ],
  ])(
    "that %s changes neither the send's failure nor the task Next runs, which does not fail",
    async (_, onFailure) => {
      const mailer = await mailerFor(localWithTheFileAdapter);
      await writeFile(".mailbox", "");
      const failure = expect(
        mailer.send(email, { onFailure }),
      ).rejects.toMatchObject({ code: "EEXIST" });

      await expect(Promise.resolve(heldTasks[0]())).resolves.toBeUndefined();
      await failure;
    },
  );

  test("does not run for a send outside a request, which after() refuses: the send rejects with that, and nothing is delivered", async () => {
    const mailer = await mailerFor(localWithTheFileAdapter);
    request.isServed = false;
    const onFailure = vi.fn(async () => {});

    await expect(mailer.send(email, { onFailure })).rejects.toThrow(
      "outside a request scope",
    );

    await delay(50);
    expect(onFailure).not.toHaveBeenCalled();
    expect(await mailbox()).toEqual([]);
  });
});
