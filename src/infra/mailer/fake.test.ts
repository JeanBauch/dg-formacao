import { expect, test } from "vitest";
import { createFakeMailer } from "./fake";

const email = (to: string) => ({ to, subject: "Assunto", text: "Texto" });

test("a send held before a second hold still ends on release, and is captured", async () => {
  const fake = createFakeMailer();
  fake.hold();
  void fake.mailer.send(email("primeiro@example.com"));
  fake.hold();
  void fake.mailer.send(email("segundo@example.com"));

  await fake.release();

  expect(fake.inFlight).toBe(0);
  expect(fake.sent.map(({ to }) => to)).toEqual([
    "primeiro@example.com",
    "segundo@example.com",
  ]);
});

test("a held send with a condition asks it only on release, and is captured only when it allows", async () => {
  const fake = createFakeMailer();
  let asked = 0;
  fake.hold();
  void fake.mailer.send(email("permitido@example.com"), {
    onlyIf: async () => {
      asked += 1;
      return true;
    },
  });
  void fake.mailer.send(email("recusado@example.com"), {
    onlyIf: async () => false,
  });
  expect(asked).toBe(0);

  await fake.release();

  expect(asked).toBe(1);
  expect(fake.sent.map(({ to }) => to)).toEqual(["permitido@example.com"]);
});

test("a send whose condition fails is rejected, and not captured", async () => {
  const fake = createFakeMailer();

  await expect(
    fake.mailer.send(email("falha@example.com"), {
      onlyIf: async () => {
        throw new Error("The count failed");
      },
    }),
  ).rejects.toThrow("The count failed");

  expect(fake.sent).toEqual([]);
});

// As the server's adapters do, so a test sees the same marks (B4.8).
test("what a send does on its failure runs when the delivery or the condition fails, with no limit of the provider, and not when the send ends well or the condition refuses it", async () => {
  const fake = createFakeMailer();
  const told: string[] = [];
  const send = (name: string, onlyIf?: () => Promise<boolean>) =>
    fake.mailer.send(email(`${name}@example.com`), {
      onlyIf,
      onFailure: async (limit) => {
        told.push(`${name}: ${limit}`);
      },
    });

  await send("entregue");
  await send("recusado", async () => false);
  await expect(
    send("condicao", async () => {
      throw new Error("The count failed");
    }),
  ).rejects.toThrow("The count failed");
  fake.failWith(new Error("The provider failed"));
  await expect(send("entrega")).rejects.toThrow("The provider failed");
  await fake.settled();

  expect(told).toEqual(["condicao: null", "entrega: null"]);
});

test("the sends have settled only once what a failed one does has ended, and the send rejects without waiting for it", async () => {
  const fake = createFakeMailer();
  fake.failWith(new Error("The provider failed"));
  let endIt = () => {};
  const sending = fake.mailer.send(email("falha@example.com"), {
    onFailure: () =>
      new Promise<void>((resolve) => {
        endIt = resolve;
      }),
  });
  let settled = false;

  const settling = fake.settled().then(() => {
    settled = true;
  });

  await expect(sending).rejects.toThrow("The provider failed");
  expect(fake.inFlight).toBe(0);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(settled).toBe(false);

  endIt();
  await settling;
  expect(settled).toBe(true);
});
