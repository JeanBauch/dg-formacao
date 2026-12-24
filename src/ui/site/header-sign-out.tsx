"use client";

import { LogOut } from "lucide-react";
import { FormError } from "@/ui/auth/fields";
import { texts } from "@/ui/auth/texts";
import { useSignOut } from "@/ui/auth/use-sign-out";
import { Button } from "@/ui/primitives/button";
import { cn } from "@/ui/primitives/utils";
import type { Place } from "./session-place";

// "Sair" of the header and of its menu (C3.2): the R0's, with its call, its
// way to the sign-in, and its message when it fails. In the header it is an
// icon, named for a screen reader, and its message shows on a strip right
// under it, over the page, so nothing of the header moves; in the menu it is
// text, with the message above it.
export function HeaderSignOut({ place }: { place: Place }) {
  const signOut = useSignOut();
  const label = signOut.busy ? texts.user.signingOut : texts.user.signOut;
  const header = place === "header";
  return (
    <form
      onSubmit={signOut.submit}
      className={cn("flex flex-col gap-2", header && "relative")}
    >
      {!header && <FormError message={signOut.error} />}
      <Button
        type="submit"
        variant="ghost"
        disabled={!signOut.canSubmit}
        aria-label={header ? label : undefined}
        className={cn(
          "text-label-md",
          header ? "size-10 text-muted-foreground" : "h-10 self-start px-4",
        )}
      >
        {header ? <LogOut className="size-5" /> : label}
      </Button>
      {header && signOut.error && (
        <div className="absolute top-full right-0 mt-2 w-72 rounded-lg border border-border bg-background px-3 py-2">
          <FormError message={signOut.error} />
        </div>
      )}
    </form>
  );
}
