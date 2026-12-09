import * as Sentry from "@sentry/nextjs";
import { errorReportingOptions, withoutConsole } from "./error-reporting";

// The browser's error reporting (B4.4): the unexpected errors of the pages go
// to Sentry, with the release and the environment, and nothing personal.

// Starts the reporting, before the page hydrates. The root element names the
// project, the release and the environment, as the root layout writes them:
// without the project, nothing is sent.
export function startBrowserErrorReporting() {
  const {
    errorReportingDsn: dsn,
    errorReportingRelease: release,
    errorReportingEnvironment: environment,
  } = document.documentElement.dataset;
  if (!dsn || !release || !environment) return;
  Sentry.init({
    ...errorReportingOptions({ dsn, environment, release }),
    // Only the errors of the app's own scripts: those of an extension or of
    // another site's script are none of the app's (D7 of #71).
    allowUrls: [location.origin],
    // Only errors: no tracing, no session of each page load, and no report of
    // the SDK's own; and no breadcrumb of the console, whose lines may carry
    // anything.
    integrations: (defaults) =>
      withoutConsole(defaults).filter(
        ({ name }) => !["BrowserTracing", "BrowserSession"].includes(name),
      ),
    sendClientReports: false,
  });
}

// An error an error page caught (D8 of #71). One with a digest was thrown on
// the server, whose instrumentation sent it already, and the browser has only
// a placeholder of it: only an error born in the browser is sent.
export function reportUnexpectedError(error: unknown) {
  if (typeof error === "object" && error !== null && "digest" in error) return;
  Sentry.captureException(error);
}
