import "server-only";
import { LayoutDashboard } from "lucide-react";
import Link from "next/link";
import { texts } from "@/ui/backoffice/texts";
import { Button } from "@/ui/primitives/button";
import { cn } from "@/ui/primitives/utils";
import type { Place } from "./session-links";

// "Backoffice", to the backoffice's start, for a staff account (C3.2). Only the
// server renders it, once the session read has found a staff role: its address
// and its name are in no script of the browser, and in no answer to a visitor
// or to an account with no staff role (A4.7). A private page goes through the
// edge, so its link is not prefetched (NF-C5). In the header, between 768 and
// 1024 px, it is its icon alone, its name kept for a screen reader, so the row
// fits (site-header.tsx).
export function BackofficeLink({ place }: { place: Place }) {
  const header = place === "header";
  return (
    <Button
      asChild
      variant="ghost"
      className={cn(
        "h-10 px-4 text-label-md",
        header && "max-lg:w-10 max-lg:px-0",
      )}
    >
      <Link href="/backoffice" prefetch={false}>
        {header && <LayoutDashboard className="size-5 lg:hidden" />}
        <span className={cn(header && "max-lg:sr-only")}>
          {texts.home.title}
        </span>
      </Link>
    </Button>
  );
}
