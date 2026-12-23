"use client";

import { usePathname } from "next/navigation";
import { NavigationList } from "./navigation-list";

// The header's links, with the current page marked (C3.1). The path is read
// from the browser's router, which Next resolves while it prerenders a static
// page, so the shell stays static. The header renders it inside a Suspense
// whose fallback is the same list with no page marked.
export function NavigationLinks() {
  return <NavigationList pathname={usePathname()} orientation="row" />;
}
