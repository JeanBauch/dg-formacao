import { headerSession } from "@/data/auth";
import { NotFoundContent } from "@/ui/site/not-found-content";
import { SiteHeader } from "@/ui/site/site-header";

// The page of an address that no route matches (C4.1). Next mounts it outside
// the route groups, so it brings the header, the same component of the site's
// layout, and then what the "not found" of a page shows. Next adds noindex to
// it. The "not found" that a page decides as the request is read, such as the
// backoffice's for an account with no staff role (C4.2, A4.7), is
// src/app/(site)/not-found.tsx, which sits below the site's header. The
// header reads the session as on any page, inside its own Suspense.
export default function NotFound() {
  return (
    <>
      <SiteHeader session={headerSession()} />
      <NotFoundContent />
    </>
  );
}
