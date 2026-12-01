"use client";

import { PageError } from "@/ui/auth/page-error";

// The private area's error page. A private page that fails to render is
// replaced by this, inside the area's layout.
export default function PrivateAreaErrorPage({
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return <PageError retry={retry} />;
}
