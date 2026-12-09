import { startBrowserErrorReporting } from "@/infra/telemetry/browser";

// Runs in the browser once the page has loaded, before it hydrates: the
// browser's error reporting starts here (B4.4).
startBrowserErrorReporting();
