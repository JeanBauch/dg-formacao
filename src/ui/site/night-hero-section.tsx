"use client";

import { type ReactNode, useLayoutEffect, useRef } from "react";
import { setHeaderTone } from "./header-tone";

// The hero's section, night, at least as tall as the window under the header.
// It alone watches the scroll: the header is night while some of it is below
// the header's lower edge, and day once its end has passed under it (C3.13), so
// a night section further down does not darken the header.
//
// The tone is read before the paint and the observer follows the changes: a
// page that reopens scrolled, as by the browser's back button, paints no night
// frame before the day one (C3.15). The read is made twice, in a layout effect
// and again in the frame's animation callback, since the browser's back button
// puts the scroll back only after the effect has run. The header's height is in
// rem, so it changes with the browser's font size on an open page: the
// observation starts again at the new height. With Cache Components, a page left
// behind is hidden and its effects are cleaned up: the header turns night, and
// the observation starts again when the page is back.
export function NightHeroSection({
  labelledBy,
  children,
}: {
  labelledBy: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const section = ref.current!;
    const header = document.querySelector<HTMLElement>(
      '[data-slot="site-header"]',
    );
    // One pixel under the header: a hero whose end only touches it, as when
    // the link to the next section is followed, has passed under it.
    const lineUnderHeader = () => (header?.offsetHeight ?? 0) + 1;
    const setTone = (heroPassed: boolean) =>
      setHeaderTone(heroPassed ? "day" : "night");

    let line = lineUnderHeader();
    const setToneFromScroll = () =>
      setTone(section.getBoundingClientRect().bottom < line);
    setToneFromScroll();
    const frame = requestAnimationFrame(setToneFromScroll);

    const observeHeroEnd = () => {
      const observer = new IntersectionObserver(
        // Entries of more than one frame may arrive at once: the last is now.
        (entries) => setTone(!entries.at(-1)!.isIntersecting),
        { rootMargin: `-${line}px 0px 0px 0px` },
      );
      observer.observe(section);
      return observer;
    };
    let heroEnd = observeHeroEnd();
    const headerSize = new ResizeObserver(() => {
      if (lineUnderHeader() === line) return;
      line = lineUnderHeader();
      heroEnd.disconnect();
      heroEnd = observeHeroEnd();
    });
    if (header) headerSize.observe(header);

    return () => {
      cancelAnimationFrame(frame);
      headerSize.disconnect();
      heroEnd.disconnect();
      setHeaderTone("night");
    };
  }, []);

  return (
    <section
      ref={ref}
      data-slot="night-hero"
      aria-labelledby={labelledBy}
      className="dark relative flex min-h-[calc(100svh-var(--site-header-height))] flex-col justify-center overflow-hidden bg-background text-foreground"
    >
      {children}
    </section>
  );
}
