"use client";

import { PageError } from "@/ui/auth/page-error";

// The error page of the sign-in, the sign-up and the password and e-mail
// screens: a page of theirs that fails to render, as "Redefinir senha" when the
// database drops a connection while it reads the link, is replaced by this,
// inside their layout.
export default function AuthErrorPage({
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return <PageError retry={retry} />;
}
