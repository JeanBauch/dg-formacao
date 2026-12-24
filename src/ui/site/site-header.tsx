import { Suspense } from "react";
import type { HeaderSession } from "@/domain/auth";
import { Brand } from "./brand";
import { HeaderMenu } from "./header-menu";
import { NavigationLinks } from "./navigation-links";
import { NavigationList } from "./navigation-list";
import { SessionLinks, SessionPlaceholder } from "./session-links";
import { SkipLink } from "./skip-link";
import { texts } from "./texts";

// The site's one header (C3.1), a Server Component: night whatever the page, in
// the tone's own opaque background, and fixed to the top of the window (C3.11).
// Below 768 px the four links and the session's place are in the menu. In a
// window shorter than 320 px it scrolls with the page, as WCAG's technique C34
// advises (`short-window`, globals.css). The skip link is part of it, so every
// page that has the header has the skip link, the page of an unknown address
// included, which Next mounts outside the route groups.
//
// The session comes as the promise of its read, which the page's layout starts
// and does not wait for: only the session's place waits, inside its Suspense,
// and the rest of the header is in the static shell (C3.3). From 768 px the
// place keeps the width of its widest state at each width, its links at its
// end, so the navigation stays where it is whatever the session. Below 1280
// px some of the session's links show their icon alone, named for a screen
// reader, so the row fits (session-links.tsx).
export function SiteHeader({ session }: { session: Promise<HeaderSession> }) {
  return (
    <header className="dark short-window:static sticky top-0 z-40 h-(--site-header-height) border-b border-border bg-background text-foreground">
      <SkipLink />
      <div className="mx-auto flex h-full max-w-content items-center justify-between gap-4 px-5 lg:px-8 xl:px-12">
        <Brand />
        <nav aria-label={texts.navigation.label} className="hidden md:block">
          <Suspense
            fallback={<NavigationList pathname={null} orientation="row" />}
          >
            <NavigationLinks />
          </Suspense>
        </nav>
        <div
          data-slot="session-place"
          className="hidden shrink-0 justify-end no-scripting:flex md:flex md:w-44 lg:w-56 xl:w-80"
        >
          <Suspense fallback={<SessionPlaceholder />}>
            <SessionLinks session={session} place="header" />
          </Suspense>
        </div>
        <HeaderMenu
          session={
            <Suspense>
              <SessionLinks session={session} place="menu" />
            </Suspense>
          }
        />
      </div>
    </header>
  );
}
