import type { ReactNode } from "react";
import { headerSession } from "@/data/auth";
import { SiteHeader } from "@/ui/site/site-header";

// Every page that has the header shares this layout, so Next does not mount it
// again as a person moves between them (C3.3). The page of an address that has
// no page is the exception: Next mounts it outside the route groups, and it
// uses the same header (src/app/not-found.tsx). Each group below places its
// own <main>, and the footer where it has one. The group's name names no one: a
// refused answer carries it in its payload.
//
// The header's session read starts here and is not awaited: the header waits
// for it only in its session's place, inside a Suspense, so the layout stays in
// the static shell (C3.3, the guide "Optimizing the static shell" of Next.js).
// A client navigation never renders this layout again, so a page whose gate
// refuses the session, and sends the person to the sign-in, leaves the header
// as it was: the sign-in's notice then has the router render it again
// (src/ui/auth/sign-in-again-notice.tsx).
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SiteHeader session={headerSession()} />
      {children}
    </>
  );
}
