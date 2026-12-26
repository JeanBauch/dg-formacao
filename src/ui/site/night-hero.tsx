import type { ReactNode } from "react";
import type { PhotoId } from "@/domain/photos/photo-loader";
import { Photo } from "@/ui/photos/photo";
import { NightHeroSection } from "./night-hero-section";

// The site's night hero: a decorative photo, the veil over it and the page's
// opening text. A page that opens with it, and follows with day sections, has
// the header's change of tone by that alone (C3.13).
//
// The text over the photo is white alone: under the veil of 70% the muted
// color does not reach 4.5:1 over a white photo (TOKENS.md, G5 and G6). The
// prototype's gradient sits over the veil, and only darkens it.
export function NightHero({
  photo,
  labelledBy,
  children,
}: {
  photo: PhotoId;
  // The id of the hero's title, which names the section.
  labelledBy: string;
  children: ReactNode;
}) {
  return (
    <NightHeroSection labelledBy={labelledBy}>
      <div className="absolute inset-0">
        <Photo
          id={photo}
          alt=""
          fill
          sizes="100vw"
          loading="eager"
          fetchPriority="high"
        />
      </div>
      <div
        data-slot="night-hero-veil"
        className="absolute inset-0 bg-background/70"
      />
      <div className="absolute inset-0 bg-linear-to-t from-background via-background/60 to-background/30" />
      <div className="relative mx-auto w-full max-w-content px-5 py-16 md:px-8 md:py-24 xl:px-12">
        {children}
      </div>
    </NightHeroSection>
  );
}
