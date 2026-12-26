"use client";

import type { ReactNode } from "react";
import { cn } from "@/ui/primitives/utils";
import { useHeaderTone } from "./header-tone";

// The change of tone takes 300 ms, the header and all it holds together; with
// reduced motion nothing in it transitions, the buttons included, whose own
// classes transition everything (C3.16).
const toneTransition =
  "motion-safe:transition-colors motion-safe:duration-300 motion-safe:**:transition-colors motion-safe:**:duration-300 motion-reduce:transition-none motion-reduce:**:transition-none";

// The header's element, in the tone the page's night hero gives it: the same
// classes color it in either one, from the tone's own tokens, and its
// background is opaque in both (C3.18). The server draws it in night, and its
// content stays the server's.
export function HeaderFrame({ children }: { children: ReactNode }) {
  const tone = useHeaderTone();

  return (
    <header
      data-slot="site-header"
      className={cn(
        tone === "night" && "dark",
        "short-window:static sticky top-0 z-40 h-(--site-header-height) border-b border-border bg-background text-foreground",
        toneTransition,
      )}
    >
      {children}
    </header>
  );
}
