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
