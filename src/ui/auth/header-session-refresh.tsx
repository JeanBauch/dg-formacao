"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// A private page that refused the session brings the person to the sign-in,
// often by a client navigation, which keeps the site's layout mounted, and its
// header with the session it read before (C3.3): the edge, when the browser
// holds no session cookie, or the page's gate, when the server no longer has
// the session or wants the staff's new sign-in. So this has the router render
// the page again, once, as it shows: the layout reads the session again, and
// the header shows what the server now holds, the visitor's links for a
// session that is gone, no "Backoffice" for a staff session past its 12 hours
// (C3.2). The router is the system outside React that this follows.
export function HeaderSessionRefresh() {
  const router = useRouter();
  useEffect(() => {
    router.refresh();
  }, [router]);
  return null;
}
