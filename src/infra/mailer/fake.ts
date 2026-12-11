import { attemptSend } from "./attempt";
import type { Email, Mailer } from "./index";

// The in-process adapter for the tests of seams 1 and 2 and for the seed
// script, none of which runs inside Next.js. Unlike the server's adapters, it
// never calls after(): the send is held by the test itself. A send ends when
// it is let to (`release`) and the message is captured then; it can also be
// made to fail, as the provider's limit does.
export function createFakeMailer() {
  // The messages whose send ended well, in order.
  const sent: Email[] = [];
  // Every message a send started with, in order, whether it ended well or not,
  // and whether its check allowed it or not.
  const attempted: Email[] = [];
  // The work of each send, which never fails: its promise does, in its place.
  const attempts: Promise<void>[] = [];
  let inFlight = 0;
  let gate: Promise<void> | null = null;
  let openGate: (() => void) | null = null;
  let failure: Error | null = null;

  const mailer: Mailer = {
    send(email, options) {
      attempted.push(email);
      inFlight += 1;
      return new Promise<void>((resolve, reject) => {
        attempts.push(
          (async () => {
            // As the server's adapters, it runs the send after the hold, where
            // they run it after the response.
            if (gate) await gate;
            await attemptSend({
              deliver: async () => {
                if (failure) throw failure;
                sent.push(email);
              },
              options,
              resolve: () => {
                inFlight -= 1;
                resolve();
              },
              reject: (error) => {
                inFlight -= 1;
                reject(error);
              },
            });
          })(),
        );
      });
    },
  };

  // Resolves once every send started so far has ended, well or not, and so has
  // what each failed one does on its failure (`onFailure`).
  async function settled() {
    await Promise.all(attempts);
  }

  // Lets the held sends end, and resolves when they have.
  async function release() {
    openGate?.();
    gate = null;
    openGate = null;
    await settled();
  }

  return {
    mailer,
    sent,
    attempted,
    // How many sends have started and not ended.
    get inFlight() {
      return inFlight;
    },
    settled,
    // From now on, a send waits for `release`. Holding again keeps the same
    // gate, so the sends it already holds end on the next `release` too.
    hold() {
      gate ??= new Promise<void>((resolve) => {
        openGate = resolve;
      });
    },
    release,
    // From now on, every send fails with this error.
    failWith(error: Error) {
      failure = error;
    },
    // Back to a mailer that has sent nothing and sends at once.
    async reset() {
      await release();
      sent.length = 0;
      attempted.length = 0;
      attempts.length = 0;
      failure = null;
    },
  };
}
