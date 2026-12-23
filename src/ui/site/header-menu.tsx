"use client";

import { MenuIcon, XIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/ui/primitives/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/ui/primitives/sheet";
import { NavigationList } from "./navigation-list";
import { SessionLinks } from "./session-links";
import { texts } from "./texts";

// The width from which the header shows the four links itself (Tailwind's
// `md`), and so has no use for the menu.
const wideWindow = "(min-width: 768px)";

// The menu below 768 px (C3.9): the four links, "Entrar" and "Criar conta" in
// a panel that holds the focus, closes with Esc and gives the focus back to
// its button. The panel is a portal in <body>, which is the day's tone, so it
// is night by its own class. The button needs a script, so the stylesheet
// hides it when scripts are off (C3.12): the footer then carries the links.
export function HeaderMenu() {
  const [open, setOpen] = useState(false);

  // A window that grows to the header's own links leaves the menu behind.
  useEffect(() => {
    const wide = window.matchMedia(wideWindow);
    const closeWhenWide = (event: MediaQueryListEvent) => {
      if (event.matches) setOpen(false);
    };
    wide.addEventListener("change", closeWhenWide);
    return () => wide.removeEventListener("change", closeWhenWide);
  }, []);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          aria-label={texts.menu.open}
          className="size-11 md:hidden no-scripting:hidden"
        >
          <MenuIcon className="size-6" />
        </Button>
      </SheetTrigger>
      <SheetContent
        side="top"
        aria-describedby={undefined}
        className="dark gap-0 bg-background text-foreground motion-reduce:animate-none motion-reduce:transition-none"
      >
        <div className="flex h-20 items-center justify-between px-5">
          <SheetTitle className="font-display text-headline-sm text-foreground">
            {texts.menu.title}
          </SheetTitle>
          <SheetClose asChild>
            <Button
              variant="ghost"
              aria-label={texts.menu.close}
              className="size-11"
            >
              <XIcon className="size-6" />
            </Button>
          </SheetClose>
        </div>
        <MenuLinks onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}

// Rendered only while the panel is open, so the router's path is read in the
// browser, after the page is there.
function MenuLinks({ onNavigate }: { onNavigate: () => void }) {
  const pathname = usePathname();
  return (
    <div className="flex flex-col gap-6 px-5 pb-6">
      <nav aria-label={texts.menu.navigationLabel}>
        <NavigationList
          pathname={pathname}
          orientation="column"
          onNavigate={onNavigate}
        />
      </nav>
      <SessionLinks onNavigate={onNavigate} />
    </div>
  );
}
