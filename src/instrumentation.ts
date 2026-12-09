import type { Instrumentation } from "next";

// Runs once when a server instance starts, before it handles requests. Loading
// the validated environment here makes an invalid configuration stop the start.
// On Node, the export of logs and traces (B4.3) and the error reporting (B4.4)
// start too; their SDKs run on Node only, so their module loads only there.
export async function register() {
  await import("./env");
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./instrumentation.node");
  }
}

// An error a page, a Server Action or a Route Handler threw goes to the error
// reporting (B4.4), on Node only, as it starts there.
export const onRequestError: Instrumentation.onRequestError = async (
  ...args
) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { reportRequestError } = await import("@/infra/telemetry/sentry");
    await reportRequestError(...args);
  }
};
