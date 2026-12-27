import { ArrowDown } from "lucide-react";
import type { Metadata } from "next";
import { aboutUsContent } from "@/ui/about-us/content";
import { HistorySection } from "@/ui/about-us/history-section";
import { Button } from "@/ui/primitives/button";
import { NightHero } from "@/ui/site/night-hero";
import { SectionLink } from "@/ui/site/section-link";

export const metadata: Metadata = {
  title: aboutUsContent.title,
  description: aboutUsContent.description,
};

// Quem Somos (C7.1), static: it reads no session and no database (NF-C4). It
// opens with the night hero and goes on in day with "Nossa história"; the other
// sections come with their own ticket.
export default function AboutUsPage() {
  const { hero, history } = aboutUsContent;

  return (
    <>
      <NightHero photo="about-hero" labelledBy="quem-somos-titulo">
        <div className="flex max-w-3xl flex-col items-start gap-4">
          <p className="inline-flex items-center gap-2 rounded-full border border-border bg-background/70 px-3 py-1 text-label-caps text-foreground uppercase">
            <span aria-hidden className="size-1.5 rounded-full bg-primary" />
            {hero.kicker}
          </p>
          <h1
            id="quem-somos-titulo"
            className="text-display-hero-mobile text-balance md:text-display-hero"
          >
            {hero.title}
          </h1>
          <p className="max-w-2xl text-body-xl">{hero.text}</p>
          <Button asChild className="mt-2 h-11 gap-2 px-6 text-label-md">
            <SectionLink section={history.id}>
              {hero.historyLink}
              <ArrowDown />
            </SectionLink>
          </Button>
        </div>
      </NightHero>
      <HistorySection />
    </>
  );
}
