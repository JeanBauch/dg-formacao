"use client";

import { PrivateAreaError } from "@/ui/auth/private-area-error";

// The backoffice's error page, the private area's own: a backoffice page that
// fails to render, as when the database drops a connection while the staff
// gate reads the session, is replaced by this, inside the backoffice's layout.
export default function BackofficeErrorPage({
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return <PrivateAreaError retry={retry} />;
}
