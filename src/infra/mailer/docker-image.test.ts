// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { mailboxDirectory } from "./file";

// The stage of the Dockerfile the image runs: everything after its last FROM.
function finalStage() {
  const dockerfile = readFileSync(
    resolve(import.meta.dirname, "../../../Dockerfile"),
    "utf8",
  );
  return dockerfile.slice(dockerfile.lastIndexOf("\nFROM "));
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// B3.10: CI runs the image with the file adapter, and the server runs as a
// user who owns no folder of the working directory it did not get from the
// image. Without the mailbox's folder of its own, every e-mail fails to be
// written after the answer has gone, and a sign-up looks successful.
test("the image's final stage gives the file mailbox's folder to the user the server runs as", () => {
  const stage = finalStage();
  const user = /^USER\s+(\S+)/m.exec(stage)?.[1];
  expect(user).toBeDefined();
  const beforeTheUser = stage.slice(0, stage.search(/^USER\s/m));
  const runs = beforeTheUser.match(/^RUN\s.*$/gm) ?? [];
  const folder = `\\s${escaped(mailboxDirectory)}(\\s|$)`;

  expect(runs).toContainEqual(expect.stringMatching(`mkdir\\s.*${folder}`));
  expect(runs).toContainEqual(
    expect.stringMatching(
      `chown\\s+${escaped(user ?? "")}(:\\S+)?\\s.*${folder}`,
    ),
  );
});
