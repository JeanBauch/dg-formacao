import { Suspense } from "react";
import { Brand } from "./brand";
import { HeaderMenu } from "./header-menu";
import { NavigationLinks } from "./navigation-links";
import { NavigationList } from "./navigation-list";
import { SessionLinks } from "./session-links";
import { SkipLink } from "./skip-link";
import { texts } from "./texts";

// The site's one header (C3.1), a Server Component: night whatever the page, in
// the tone's own opaque background, and fixed to the top of the window (C3.11).
// Below 768 px the four links and the session's place are in the menu. In a
// window shorter than 320 px it scrolls with the page, as WCAG's technique C34
// advises (`short-window`, globals.css). The skip link is part of it, so every
// page that has the header has the skip link, the page of an unknown address
// included, which Next mounts outside the route groups.
export function SiteHeader() {
  return (
    <header className="dark short-window:static sticky top-0 z-40 h-(--site-header-height) border-b border-border bg-background text-foreground">
      <SkipLink />
      <div className="mx-auto flex h-full max-w-content items-center justify-between gap-4 px-5 md:px-8 xl:px-12">
        <Brand />
        <nav aria-label={texts.navigation.label} className="hidden md:block">
          <Suspense
            fallback={<NavigationList pathname={null} orientation="row" />}
          >
            <NavigationLinks />
          </Suspense>
        </nav>
        <SessionLinks className="hidden md:flex" />
        <HeaderMenu />
      </div>
    </header>
  );
}
