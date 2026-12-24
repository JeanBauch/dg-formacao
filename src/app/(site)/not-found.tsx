import { NotFoundContent } from "@/ui/site/not-found-content";

// The "not found" that a page of the site decides, as the backoffice does for
// an account with no staff role (C4.2, A4.7): Next puts it inside the site's
// layout, below its header, so it holds the content alone, the same as the
// page of an address no route matches (src/app/not-found.tsx), which brings
// its own header. Next adds noindex to it.
export default function SiteNotFound() {
  return <NotFoundContent />;
}
