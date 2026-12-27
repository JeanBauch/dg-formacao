"use client";

import { MenuIcon, XIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import {
  type MouseEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import { Button } from "@/ui/primitives/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/ui/primitives/sheet";
import { cn } from "@/ui/primitives/utils";
import { type HeaderTone, useHeaderTone } from "./header-tone";
import { NavigationList } from "./navigation-list";
import { texts } from "./texts";

// The width from which the header shows the four links itself (Tailwind's
// `md`), and so has no use for the menu.
const wideWindow = "(min-width: 768px)";

// The menu below 768 px (C3.9): the four links and the session's, in a panel
// that holds the focus, closes with Esc and gives the focus back to its
// button. The panel is a portal in <body>, which is the day's tone, so it
// takes the header's tone by its own class (C3.17). Open, it follows the
// header's tone, which the browser's back button may change on the same page.
// From the moment it starts to close, it keeps the tone it had: a page left
// through the menu, or by the back button, takes the header back to night while
// the panel is still on screen. It is as tall as the window at most, and
// scrolls within it, so a short window still reaches its last links (WCAG
// 1.4.10). The button needs a script, so the stylesheet hides it when scripts
// are off (C3.12): the footer then carries the links.
//
// The session's links come rendered by the server, with their own Suspense,
// so the menu holds no rule of the session and its script holds no link of a
// staff account (A4.7).
export function HeaderMenu({ session }: { session: ReactNode }) {
  const headerTone = useHeaderTone();
  // The tone the menu closed in, or null while it is open.
  const [closedIn, setClosedIn] = useState<HeaderTone | null>("night");
  // A menu already closing keeps its first tone.
  const close = () => setClosedIn((tone) => tone ?? headerTone);

  // A window that grows to the header's own links leaves the menu behind.
  useEffect(() => {
    const wide = window.matchMedia(wideWindow);
    const closeWhenWide = (event: MediaQueryListEvent) => {
      if (event.matches) setClosedIn((tone) => tone ?? headerTone);
    };
    wide.addEventListener("change", closeWhenWide);
    return () => wide.removeEventListener("change", closeWhenWide);
  }, [headerTone]);

  return (
    <Sheet
      open={closedIn === null}
      onOpenChange={(open) => (open ? setClosedIn(null) : close())}
    >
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
        className={cn(
          (closedIn ?? headerTone) === "night" && "dark",
          "max-h-dvh gap-0 overflow-y-auto bg-background text-foreground motion-reduce:**:transition-none",
        )}
      >
        <div className="flex h-(--site-header-height) shrink-0 items-center justify-between px-5">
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
        <MenuLinks session={session} close={close} />
      </SheetContent>
    </Sheet>
  );
}

// Rendered only while the panel is open, so the router's path is read in the
// browser, after the page is there.
function MenuLinks({
  session,
  close,
}: {
  session: ReactNode;
  close: () => void;
}) {
  const pathname = usePathname();

  // The layout stays mounted between pages (C3.3): a page reached while the
  // menu is open by another way than its links, as the browser's back button,
  // closes it, or it would stay over the new page and hold its focus. The
  // router is the system outside React that this follows. It closes in a layout
  // effect, in the same turn as the page's change, while `close` still holds the
  // tone from before the page left behind took the header to night.
  const [openedOn] = useState(pathname);
  useLayoutEffect(() => {
    if (pathname !== openedOn) close();
  }, [pathname, openedOn, close]);

  return (
    <div className="flex flex-col gap-6 px-5 pb-6">
      <nav aria-label={texts.menu.navigationLabel}>
        <NavigationList
          pathname={pathname}
          orientation="column"
          onNavigate={close}
        />
      </nav>
      {/* The session's links are the server's: a link followed among them
          closes the menu, as the four do. */}
      <div onClickCapture={closeOnLink(close)}>{session}</div>
    </div>
  );
}

// A click handler that closes the menu when the click follows a link in the
// page, as Link's onNavigate does for the four: a click with a modifier key or
// with a button other than the main one opens the link elsewhere, as a new
// tab, and the menu stays open.
function closeOnLink(close: () => void) {
  return (event: MouseEvent) => {
    const elsewhere =
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey;
    if (elsewhere) return;
    if (event.target instanceof Element && event.target.closest("a[href]"))
      close();
  };
}
