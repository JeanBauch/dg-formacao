import { createHash, timingSafeEqual } from "node:crypto";

function sha256(text: string) {
  return createHash("sha256").update(text).digest();
}

// Whether a request may run a job (B4.11): its `Authorization` header is
// `Bearer <secret>`, as Vercel's cron sends it. Without the secret, or with it
// empty, no call may.
//
// The comparison takes the same time for any value: it compares the SHA-256
// digests of the header, whole, and of the expected one, which are always 32
// bytes, so `timingSafeEqual` neither throws nor stops early whatever the
// length of what the caller sent. The hash's own time depends only on the
// length of what the caller sent, never on the secret.
export function isJobCaller(
  authorization: string | null,
  secret: string | undefined,
) {
  const matches = timingSafeEqual(
    sha256(authorization ?? ""),
    sha256(`Bearer ${secret ?? ""}`),
  );
  return Boolean(secret) && matches;
}
