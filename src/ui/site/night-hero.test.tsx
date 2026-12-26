import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { NightHero } from "./night-hero";

// Seam 7 of the spec (C7.7): the color pairs of the text over a hero's photo,
// computed again from the theme's colors and the veil the component draws, with
// the worst photo behind it, a white one. The ratios are TOKENS.md's (G5, G6).

beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Rgb = [number, number, number];

// A color of the night's tone, as globals.css declares it.
function nightColor(name: string): Rgb {
  const css = readFileSync(
    resolve(import.meta.dirname, "../../app/globals.css"),
    "utf8",
  );
  const night = css.slice(css.indexOf("\n.dark {"));
  const hex = new RegExp(`--${name}: #([0-9a-f]{6});`).exec(night)![1];
  return [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;
}

// WCAG 2.x: a color's relative luminance, and the ratio of two.
function luminance(color: Rgb) {
  const [r, g, b] = color.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

test("the veil behind a hero's text gives white 7.09:1 over a white photo, and muted text 2.78:1, so the text is white alone (C7.7)", () => {
  const { container } = render(
    <NightHero photo="about-hero" labelledBy="title">
      <h1 id="title">Título</h1>
    </NightHero>,
  );
  const veil = container.querySelector('[data-slot="night-hero-veil"]')!;
  const opacity =
    Number(/(^| )bg-background\/(\d+)( |$)/.exec(veil.className)![2]) / 100;

  expect(opacity).toBeGreaterThanOrEqual(0.7);
  const ground = nightColor("background");
  const behindTheText = ground.map((channel) =>
    Math.round(channel * opacity + 255 * (1 - opacity)),
  ) as Rgb;
  expect(contrast(nightColor("foreground"), behindTheText)).toBeCloseTo(
    7.09,
    1,
  );
  expect(contrast(nightColor("muted-foreground"), behindTheText)).toBeCloseTo(
    2.78,
    1,
  );
  const hero = container.querySelector('[data-slot="night-hero"]')!;
  expect(hero.querySelector('[class*="text-muted"]')).toBeNull();
});
