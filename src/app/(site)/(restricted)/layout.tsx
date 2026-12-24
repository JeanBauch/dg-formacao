import type { Metadata } from "next";
import type { ReactNode } from "react";
import { MainContent } from "@/ui/site/main-content";
import { SiteFooter } from "@/ui/site/site-footer";

// The backoffice (/backoffice), the staff's area: out of the search index
// (skill seo). Whoever has no session cookie is taken to the sign-in at the
// edge (src/proxy.ts), and each page starts with the staff gate of the data
// layer, which answers an account with no staff role "not found" (A4.7). So
// nothing here names the backoffice: the static shell is the same for whoever
// asks. The route group's name names no one either: the page's payload, which
// streams into the answer of a refused account too, names its route group.
//
// The browser does not read the session here, as the private area's layout
// does to renew a remembered session: a staff session lasts at most 12 hours,
// less than the day after which a renewal comes (A4.9).
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function BackofficeLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <>
      <MainContent className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-12">
        {children}
      </MainContent>
      <SiteFooter />
    </>
  );
}
