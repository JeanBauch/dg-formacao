"use client";

import { useEffect } from "react";
import { reportUnexpectedError } from "@/infra/telemetry/browser";
import { PageError } from "@/ui/auth/page-error";
import "./globals.css";

// The error page of the root layout itself, which it replaces whole, so it
// writes its own document, in the app's language. An error born in the
// browser goes to the error reporting (B4.4); one thrown on the server was
// sent there already.
export default function GlobalErrorPage({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => reportUnexpectedError(error), [error]);
  return (
    <html lang="pt-BR" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-12">
          <PageError retry={retry} />
        </main>
      </body>
    </html>
  );
}
