import { z } from "zod";
import { RefusedSendError } from "./attempt";
import { deferredMailer } from "./deferred";
import type { SendLimit } from "./index";

// The adapter of Resend (ADR-007), over its REST API. The real send, from the
// verified domain, is proven in spec B (B1 and B4).

// How long a send may take, reading the answer's body included (B4.8): a
// provider that does not answer must not hold the server's function.
const sendTimeoutMs = 10_000;

// A refused send. Its code is the status Resend answered with, such as 429 at
// the plan's limit (section 9.12.7): the log shows the name and the code only.
// The answer's body stays out, as it could name the recipient (RNF-OBS-01).
class ResendSendError extends RefusedSendError {
  name = "ResendSendError";
  code: string;

  constructor(status: number, limit: SendLimit | null) {
    super(`Resend refused the send with status ${status}`, limit);
    this.code = String(status);
  }
}

// The limits of a 429, by the code Resend gives them in the error's `name`
// (B4.8).
const limitsByCode = new Map<string, SendLimit>([
  ["daily_quota_exceeded", "daily_quota"],
  ["monthly_quota_exceeded", "monthly_quota"],
  ["rate_limit_exceeded", "rate_limit"],
]);

const errorBody = z.object({ name: z.string() });

// The limit a 429 names, or null when its code is none of these, or when its
// body cannot be read or is not the error Resend documents.
async function limitNamedBy(response: Response) {
  const body: unknown = await response.json().catch(() => null);
  const error = errorBody.safeParse(body);
  return error.success ? (limitsByCode.get(error.data.name) ?? null) : null;
}

// Cancels an answer's body nobody reads, which would keep its connection open.
// The status has already said how the send ended, so a body that cannot be
// cancelled, as one whose connection broke, changes nothing of it.
async function discardBody(response: Response) {
  await response.body?.cancel().catch(() => {});
}

// `apiUrl` is where Resend's API answers; a test points it at a server of its
// own.
export function resendMailer({
  apiKey,
  from,
  apiUrl = "https://api.resend.com",
}: {
  apiKey: string;
  from: string;
  apiUrl?: string;
}) {
  return deferredMailer(async ({ to, subject, text }) => {
    const response = await fetch(`${apiUrl}/emails`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ from, to, subject, text }),
      signal: AbortSignal.timeout(sendTimeoutMs),
    });
    if (response.status === 429) {
      throw new ResendSendError(429, await limitNamedBy(response));
    }
    await discardBody(response);
    if (!response.ok) throw new ResendSendError(response.status, null);
  });
}
