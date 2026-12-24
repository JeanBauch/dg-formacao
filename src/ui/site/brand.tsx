import Link from "next/link";
import { cn } from "@/ui/primitives/utils";
import { focusRing } from "./focus";
import { IbavSymbol } from "./ibav-symbol";
import { texts } from "./texts";

// The brand (C3.1): the IBAV symbol, "DG Formação" and, smaller, "IBAV
// Sorocaba", linking to the start. The prototype's red "Sorocaba" is the muted
// foreground here, since the red is too faint for small text on the night
// (TOKENS.md, N9).
export function Brand({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      className={cn(
        "flex shrink-0 items-center gap-3 rounded-lg",
        focusRing,
        className,
      )}
    >
      <IbavSymbol className="size-9 shrink-0" />
      <span className="flex flex-col">
        <span className="font-display text-headline-sm leading-none text-foreground">
          {texts.brand.name}
        </span>{" "}
        <span className="mt-1 text-label-caps leading-none text-muted-foreground uppercase">
          {texts.brand.church}
        </span>
      </span>
    </Link>
  );
}
