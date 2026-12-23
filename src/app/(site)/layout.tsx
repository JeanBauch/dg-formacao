import type { ReactNode } from "react";
import { SiteHeader } from "@/ui/site/site-header";

// Every page that has the header shares this layout, so Next does not mount it
// again as a person moves between them (C3.3). The page of an address that has
// no page is the exception: Next mounts it outside the route groups, and it
// uses the same header (src/app/not-found.tsx). Each group below places its
// own <main>, and the footer where it has one. The group's name names no one: a
// refused answer carries it in its payload.
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SiteHeader />
      {children}
    </>
  );
}
