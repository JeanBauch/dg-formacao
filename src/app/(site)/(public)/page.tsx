import Link from "next/link";
import { Button } from "@/ui/primitives/button";
import { texts } from "@/ui/site/texts";

// The provisional home (C3.7): a title, a phrase and the links to Quem Somos and
// Nossa Fé, in the day's tone. The spec D replaces it with the real one.
export default function Home() {
  return (
    <div className="mx-auto flex max-w-content flex-col items-start gap-6 px-5 py-16 md:px-8 md:py-24 xl:px-12">
      <h1 className="text-display-hero-mobile text-foreground md:text-display-hero">
        {texts.home.title}
      </h1>
      <p className="max-w-2xl text-body-xl text-muted-foreground">
        {texts.home.phrase}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button asChild className="h-11 px-6 text-label-md">
          <Link href="/quem-somos">{texts.navigation.aboutUs}</Link>
        </Button>
        <Button asChild variant="secondary" className="h-11 px-6 text-label-md">
          <Link href="/nossa-fe">{texts.navigation.ourFaith}</Link>
        </Button>
      </div>
    </div>
  );
}
