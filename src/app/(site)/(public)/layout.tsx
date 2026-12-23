import type { ReactNode } from "react";
import { MainContent } from "@/ui/site/main-content";
import { SiteFooter } from "@/ui/site/site-footer";

// The pages anyone may read: the main content, wide, and the footer. The
// institutional pages join this group.
export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <MainContent>{children}</MainContent>
      <SiteFooter />
    </>
  );
}
