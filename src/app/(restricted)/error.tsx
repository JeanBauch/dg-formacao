"use client";

import { useEffect } from "react";
import { reportUnexpectedError } from "@/infra/telemetry/browser";
import { PageError } from "@/ui/auth/page-error";

// The backoffice's error page, the private area's own: a backoffice page that
// fails to render, as when the database drops a connection while the staff
// gate reads the session, is replaced by this, inside the backoffice's layout.
export default function BackofficeErrorPage({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  // An error born in the browser goes to the error reporting (B4.4).
  useEffect(() => reportUnexpectedError(error), [error]);
  return <PageError retry={retry} />;
}
