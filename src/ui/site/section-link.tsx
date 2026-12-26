"use client";

import Link from "next/link";
import type { ComponentProps } from "react";

// A link to a section of its own page, by the section's id (C7.5). It is the
// router's Link, not a plain anchor: an anchor makes a history entry the router
// does not know, and the browser's back button to that entry, from another
// page, changes the address and not the screen. The router scrolls to the
// section but leaves the focus on the link, so the section takes it here, as an
// anchor would do, and the next Tab goes on from there: the section needs
// `tabIndex={-1}`.
export function SectionLink({
  section,
  ...props
}: Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & {
  section: string;
}) {
  return (
    <Link
      {...props}
      href={`#${section}`}
      onNavigate={() =>
        document.getElementById(section)?.focus({ preventScroll: true })
      }
    />
  );
}
