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
//
// With the section already in the address, the router would not scroll, and it
// would keep the section to scroll to on the next navigation, to whatever page.
// So the link does not reach it, and scrolls by itself, as an anchor would do.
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
      onNavigate={(event) => {
        const target = document.getElementById(section);
        if (window.location.hash === `#${section}`) {
          event.preventDefault();
          target?.scrollIntoView();
        }
        target?.focus({ preventScroll: true });
      }}
    />
  );
}
