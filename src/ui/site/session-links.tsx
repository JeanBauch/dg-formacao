import { CircleUserRound } from "lucide-react";
import Link from "next/link";
import { use } from "react";
import type { HeaderSession } from "@/domain/auth";
import { Button } from "@/ui/primitives/button";
import { cn } from "@/ui/primitives/utils";
import { BackofficeLink } from "./backoffice-link";
import { HeaderSignOut } from "./header-sign-out";
import { type Place, sessionLinkClass } from "./session-place";
import { texts } from "./texts";

// In the header, what makes the session's links fit the row below 1280 px,
// with the place's width of site-header.tsx: between 768 and 1024 px, less
// room around and between a visitor's links; below 1280 px, "Minha conta" is
// its avatar alone, its name kept for a screen reader.
const inTheHeader = {
  links: "md:max-lg:gap-2",
  visitorLink: "md:max-lg:px-3",
  account: "max-xl:px-1",
  accountName: "max-xl:sr-only",
};

// "Entrar" and "Criar conta", the visitor's.
function VisitorLinks({ place }: { place: Place }) {
  const className = cn(
    sessionLinkClass,
    place === "header" && inTheHeader.visitorLink,
  );
  return (
    <>
      <Button asChild variant="ghost" className={className}>
        <Link href="/entrar">{texts.session.signIn}</Link>
      </Button>
      <Button asChild className={className}>
        <Link href="/cadastro">{texts.session.signUp}</Link>
      </Button>
    </>
  );
}

// "Minha conta", to the user's page of the R0, with the prototype's avatar.
// A private page goes through the edge, so its link is not prefetched
// (NF-C5). Below 1280 px the avatar is all the header shows of the link, so
// its icon carries meaning and keeps 3:1 (1.4.11). In night it sits on a
// circle: red at rest, 3.02:1; on the hover's fill red would be 2.23:1, so the
// icon turns white, 10.75:1. In day it has no circle: red on the header's own
// background, 4.83:1 (D12).
function AccountLink({ place }: { place: Place }) {
  const header = place === "header";
  return (
    <Button
      asChild
      variant="ghost"
      className={cn(
        "group h-10 gap-2 pr-3 pl-1 text-label-md",
        header && inTheHeader.account,
      )}
    >
      <Link href="/conta" prefetch={false}>
        <span className="grid size-8 place-items-center rounded-full text-primary group-hover:text-foreground dark:bg-secondary">
          <CircleUserRound className="size-5" />
        </span>
        <span className={cn(header && inTheHeader.accountName)}>
          {texts.session.account}
        </span>
      </Link>
    </Button>
  );
}

// The session's part of the header and of its menu (C3.2): "Entrar" and
// "Criar conta" for a visitor; "Minha conta" and "Sair" for a person signed
// in; and "Backoffice" before them for a staff account. It reads the session
// the server started to read, inside the header's Suspense, so the rest of the
// header is in the static shell (C3.3). The link to the backoffice is a part
// of the server alone, so its address reaches no one else (A4.7).
export function SessionLinks({
  session,
  place,
}: {
  session: Promise<HeaderSession>;
  place: Place;
}) {
  const state = use(session);
  return (
    <div
      className={cn(
        "flex items-center gap-3",
        place === "header" ? inTheHeader.links : "flex-wrap",
      )}
    >
      {state === "visitor" ? (
        <VisitorLinks place={place} />
      ) : (
        <>
          {state === "staff" && <BackofficeLink place={place} />}
          <AccountLink place={place} />
          <HeaderSignOut place={place} />
        </>
      )}
    </div>
  );
}

// What the session's place holds while the session is read: nothing to see,
// with scripts on, so "Entrar" never shows to a person signed in (C3.3).
// Without scripts the place keeps this, as the browser never swaps it for the
// session read (C3.12): "Entrar", with a 44 px target below 768 px, where it
// sits on the brand's row, and "Criar conta" in the footer.
export function SessionPlaceholder() {
  return (
    <Button
      asChild
      variant="ghost"
      className={cn(
        sessionLinkClass,
        "hidden no-scripting:inline-flex max-md:h-11",
      )}
    >
      <Link href="/entrar">{texts.session.signIn}</Link>
    </Button>
  );
}
