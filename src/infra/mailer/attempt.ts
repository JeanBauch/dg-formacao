import type { SendLimit, SendOptions } from "./index";

// A send the provider refused, with the limit it named, or null when it named
// none this app knows.
export class RefusedSendError extends Error {
  limit: SendLimit | null;

  constructor(message: string, limit: SendLimit | null) {
    super(message);
    this.limit = limit;
  }
}

// One send, as every adapter runs it: the check that allows it, the delivery
// and, when either fails, what its starter asked for on a failure. It settles
// the send's promise as soon as the delivery is over, and ends only once
// `onFailure` has ended, so whoever holds it holds that work too. It never
// rejects.
export async function attemptSend({
  deliver,
  options: { onlyIf, onFailure } = {},
  resolve,
  reject,
}: {
  deliver: () => Promise<void>;
  options?: SendOptions;
  resolve: () => void;
  reject: (error: unknown) => void;
}) {
  try {
    if (!onlyIf || (await onlyIf())) await deliver();
  } catch (error) {
    reject(error);
    try {
      await onFailure?.(error instanceof RefusedSendError ? error.limit : null);
    } catch {
      // `onFailure` reports its own failure (SendOptions). One it let through
      // goes no further: the send has failed already, and Next.js would print
      // a failed task's whole error (RNF-OBS-01).
    }
    return;
  }
  resolve();
}
