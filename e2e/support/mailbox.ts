import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Email } from "../../src/infra/mailer";
import { mailboxDirectory } from "../../src/infra/mailer/file";

// The files of the messages in the mailbox. A mailbox that does not exist yet
// holds none.
async function messageFiles() {
  const files = await readdir(mailboxDirectory).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  return files.filter((file) => file.endsWith(".json"));
}

// The messages for this recipient among these files.
async function messagesIn(files: string[], address: string) {
  const messages = await Promise.all(
    files.map(async (file) => {
      const text = await readFile(join(mailboxDirectory, file), "utf8");
      return JSON.parse(text) as Email;
    }),
  );
  return messages.filter(({ to }) => to === address);
}

// The messages the server's file adapter has left in its mailbox for this
// recipient: right for a recipient of the test's own, which no earlier test
// has written to.
export async function messagesTo(address: string): Promise<Email[]> {
  return messagesIn(await messageFiles(), address);
}

// For a recipient that earlier tests and runs have written to, such as the
// seed's holder. Nothing empties the mailbox: it keeps every message of every
// run, each with a link of a database that has since been made anew. So this
// marks what it holds now, and answers a read of the messages for this
// recipient that arrive from here on.
export async function messagesArrivingTo(address: string) {
  const before = new Set(await messageFiles());
  return async () => {
    const files = await messageFiles();
    return messagesIn(
      files.filter((file) => !before.has(file)),
      address,
    );
  };
}
