// Runs once when a server instance starts, before it handles requests. Loading
// the validated environment here makes an invalid configuration stop the start.
// On Node, the export of logs and traces starts too (B4.3); OpenTelemetry's
// SDK runs on Node only, so its module loads only there.
export async function register() {
  await import("./env");
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./instrumentation.node");
  }
}
