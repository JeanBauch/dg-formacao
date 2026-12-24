import type { ReactNode } from "react";
import { cn } from "@/ui/primitives/utils";

// The id the skip link leads to (C3.10).
export const mainContentId = "conteudo";

// The page's one main landmark. It takes the focus when the skip link is
// followed, and when a test starts its search for a control inside it, but the
// keyboard does not stop at it (tabindex -1), so it shows no outline of its
// own. `flex-1` keeps the footer at the bottom of a short page.
export function MainContent({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <main
      id={mainContentId}
      tabIndex={-1}
      className={cn("flex-1 outline-hidden", className)}
    >
      {children}
    </main>
  );
}
