"use client";

import { useEffect } from "react";
import { reportUnexpectedError } from "@/infra/telemetry/browser";
import { PageError } from "@/ui/auth/page-error";

// The error page of the sign-in, the sign-up and the password and e-mail
// screens: a page of theirs that fails to render, as "Redefinir senha" when the
// database drops a connection while it reads the link, is replaced by this,
// inside their layout.
export default function AuthErrorPage({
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
