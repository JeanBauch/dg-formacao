"use client";

import { useEffect } from "react";
import { reportUnexpectedError } from "@/infra/telemetry/browser";
import { PageError } from "@/ui/auth/page-error";

// The private area's error page. A private page that fails to render is
// replaced by this, inside the area's layout.
export default function PrivateAreaErrorPage({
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
