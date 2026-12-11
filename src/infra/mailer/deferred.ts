import { after } from "next/server";
import { attemptSend } from "./attempt";
import type { Email, Mailer } from "./index";

// A mailer of the server: the delivery of each message is held in after(), which
// runs it once the response has been sent and keeps the server's function alive
// until it ends. A check that allows the send runs in the same task, right
// before the delivery, and what the send does on its failure, right after it
// (B4.8): past the task's end, the function may freeze. after() works only
// inside Next.js, in the scope of a request; outside one it throws, and the
// send fails with that, with nothing held to run `onFailure` in.
export function deferredMailer(
  deliver: (email: Email) => Promise<void>,
): Mailer {
  return {
    send(email, options) {
      return new Promise<void>((resolve, reject) => {
        after(() =>
          attemptSend({
            deliver: () => deliver(email),
            options,
            resolve,
            reject,
          }),
        );
      });
    },
  };
}
