"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { texts } from "./texts";

// Why the person is asked to sign in again: a session no longer valid
// (`expired`), or the staff's new sign-in (`reauth`), whose session may still
// be valid, so its notice does not say it expired.
//
// A page's gate that refused the session brings the person here, often by a
// client navigation, which keeps the site's layout mounted, and its header
// with the session it read before (C3.3). So the notice has the router render
// the page again, once, as it shows: the layout reads the session again, and
// the header shows what the server now holds, the visitor's links for a
// session that is gone, no "Backoffice" for a staff session past its 12 hours
// (C3.2). The router is the system outside React that this follows.
export function SignInAgainNotice({
  reason,
}: {
  reason: "expired" | "reauth";
}) {
  const router = useRouter();
  useEffect(() => {
    router.refresh();
  }, [router]);
  return (
    <p>
      {reason === "expired"
        ? texts.signIn.sessionExpired
        : texts.signIn.signInAgain}
    </p>
  );
}
