import type { Heartbeat } from "./index";

// The heartbeat's adapter over HTTP (ADR-009, item 1): a ping is a GET of the
// heartbeat's secret URL, as the provider's examples make it.

// A ping the heartbeat did not take. Its code is the status the heartbeat
// answered with. It has no cause, and its message never names the URL, which
// is a secret: the log and the error reporting get the name and the code.
export class HeartbeatPingError extends Error {
  name = "HeartbeatPingError";
  code: string;

  constructor(code: string) {
    super(`The heartbeat did not take the ping (${code})`);
    this.code = code;
  }
}

// Cancels an answer's body nobody reads, which would keep its connection open.
// The status has already said how the ping ended, so a body that cannot be
// cancelled, as one whose connection broke, changes nothing of it.
async function discardBody(response: Response) {
  await response.body?.cancel().catch(() => {});
}

// How long a ping may take, provisional, as a send of the mailer (B4.8): a
// heartbeat that does not answer must not hold the job's function.
const pingTimeoutMs = 10_000;

// The failure of a request that got no answer: the deadline, or the network.
// The fetch's own error is dropped, as its message or its cause could name
// the URL.
function failureOfRequest(error: unknown) {
  return new HeartbeatPingError(
    error instanceof Error && error.name === "TimeoutError"
      ? "timeout"
      : "network",
  );
}

// `timeoutMs` is the deadline; a test shortens it.
export function httpHeartbeat({
  url,
  timeoutMs = pingTimeoutMs,
}: {
  url: string;
  timeoutMs?: number;
}): Heartbeat {
  return {
    async ping() {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
      }).catch((error: unknown) => {
        throw failureOfRequest(error);
      });
      await discardBody(response);
      if (!response.ok) throw new HeartbeatPingError(String(response.status));
    },
  };
}
