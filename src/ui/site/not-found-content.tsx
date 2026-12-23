import Link from "next/link";
import { Button } from "@/ui/primitives/button";
import { MainContent } from "./main-content";
import { SiteFooter } from "./site-footer";
import { texts } from "./texts";

// What the page of an address that has no page shows below the header (C4.1):
// a title, a welcoming text, and the way back to the start and the catalog,
// then the footer. The title of the tab is an element of the page, not the
// route's metadata: a "not found" decided as the request is read comes after
// the head has been sent, so only what the page itself renders reaches the
// document in both cases, and the two documents then hold the same titles
// (C4.2).
export function NotFoundContent() {
  return (
    <>
      <title>{`${texts.notFound.title} · ${texts.brand.name}`}</title>
      <MainContent className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-12">
        <h1 className="text-headline-xl-mobile text-foreground md:text-headline-xl">
          {texts.notFound.title}
        </h1>
        <p className="text-body-xl text-muted-foreground">
          {texts.notFound.text}
        </p>
        <div className="flex flex-wrap gap-3">
          <Button asChild className="h-11 px-6 text-label-md">
            <Link href="/">{texts.notFound.home}</Link>
          </Button>
          <Button
            asChild
            variant="secondary"
            className="h-11 px-6 text-label-md"
          >
            <Link href="/cursos">{texts.notFound.catalog}</Link>
          </Button>
        </div>
      </MainContent>
      <SiteFooter />
    </>
  );
}
