import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import AboutUsPage from "./page";

// jsdom has neither observer, which the hero uses to follow the scroll and the
// header's size. What they do to the header is the E2E's
// (e2e/about-us.spec.ts).
beforeEach(() => {
  class Observer {
    observe() {}
    disconnect() {}
  }
  vi.stubGlobal("IntersectionObserver", Observer);
  vi.stubGlobal("ResizeObserver", Observer);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// The headings of the page, in its order, each with its level.
function headings() {
  return screen
    .getAllByRole("heading")
    .map((heading) => [Number(heading.tagName.slice(1)), heading.textContent]);
}

// The texts are the prototype's, typed here from its source (C7.6).
const history = [
  "A IBAV Sorocaba nasceu em 2001 a partir do sonho de um grupo pequeno de famílias que desejavam ver o evangelho transformar vidas na cidade. Começamos com 18 pessoas em uma sala emprestada; hoje somos centenas de famílias, crescendo juntos no amor a Deus e ao próximo.",
  "Ao longo desses mais de 20 anos, plantamos células em diferentes bairros, lançamos projetos sociais, formamos líderes e vimos Deus fazer o impossível em histórias que não cabem em uma página.",
  "Cada geração encontrou aqui um lar: jovens descobrindo propósito, casais renovando o compromisso, idosos celebrando uma fé que resiste ao tempo.",
];
const mission =
  "Fazer discípulos de Jesus Cristo que transformem Sorocaba e o mundo por meio do evangelho, da comunidade e do serviço.";
const vision =
  "Ser uma igreja de impacto — onde cada pessoa conhece, ama e segue a Jesus, e onde a cidade sente a diferença de uma comunidade viva.";

test("the page has one main title, the hero's, then 'Nossa história', with 'Missão' and 'Visão' under it (C7.1, C7.8)", () => {
  render(<AboutUsPage />);

  expect(headings()).toEqual([
    [1, "Uma comunidade viva em Sorocaba"],
    [2, "Nossa história"],
    [3, "Missão"],
    [3, "Visão"],
  ]);
});

test("the hero and 'Nossa história' hold the prototype's texts, in order (C7.1, C7.6)", () => {
  const { container } = render(<AboutUsPage />);

  const texts = [
    "Quem Somos",
    "Uma comunidade viva em Sorocaba",
    "Somos a Igreja Batista Água Viva — uma comunidade fundada no amor de Deus e comprometida com o crescimento de cada pessoa.",
    "Conhecer Nossa História",
    "Desde 2001",
    "Nossa história",
    ...history,
    "Direcionamento",
    "Missão",
    mission,
    "Futuro Desejado",
    "Visão",
    vision,
  ];
  const content = container.textContent ?? "";
  const positions = texts.map((text) => content.indexOf(text));

  expect(positions).not.toContain(-1);
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
});

test("the hero's one link, 'Conhecer Nossa História', leads to the section of 'Nossa história' (C7.1, C3.8)", () => {
  const { container } = render(<AboutUsPage />);

  const links = screen.getAllByRole("link");

  expect(
    links.map((link) => [link.textContent, link.getAttribute("href")]),
  ).toEqual([["Conhecer Nossa História", "#historia"]]);
  const section = container.querySelector<HTMLElement>("#historia")!;
  expect(within(section).getByRole("heading", { level: 2 }).textContent).toBe(
    "Nossa história",
  );
});

test("the hero's photo is decorative, with an empty alternative text (C2.5)", () => {
  const { container } = render(<AboutUsPage />);

  const images = [...container.querySelectorAll("img")];

  expect(images.map((image) => image.getAttribute("alt"))).toEqual([""]);
  expect(images[0].getAttribute("src")).toMatch(/^\/photos\/about-hero-/);
});

// Seam 7 of the spec (C7.7): the color pairs of the text over a hero's photo,
// computed again from the theme's colors and the grounds the page draws, with
// the worst photo behind them, a white one. The ratios are TOKENS.md's (G3, G5
// and G6).

type Rgb = [number, number, number];

const css = readFileSync(
  resolve(import.meta.dirname, "../../../globals.css"),
  "utf8",
);

// The colors of the night's tone, as globals.css declares them.
function nightColors() {
  const night = css.slice(css.indexOf("\n.dark {"));
  return new Map(
    [...night.matchAll(/--([\w-]+): #([0-9a-f]{6});/g)].map(([, name, hex]) => [
      name,
      [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb,
    ]),
  );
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

const white: Rgb = [255, 255, 255];

// The night's background at the opacity the element draws it, over a white photo.
function nightGround(element: Element) {
  const opacity =
    Number(/(?:^| )bg-background\/(\d+)(?: |$)/.exec(element.className)![1]) /
    100;
  const color = nightColors()
    .get("background")!
    .map((channel, at) =>
      Math.round(channel * opacity + white[at] * (1 - opacity)),
    ) as Rgb;
  return { opacity, color };
}

// What a `text-` class may name besides a color: a size, the theme's or
// Tailwind's, with or without a line height after a slash, or how the lines are
// aligned, broken and cut.
const themeSizes = [...css.matchAll(/^ *--text-([a-z-]*[a-z]): /gm)].map(
  ([, name]) => name,
);
const notColors = new RegExp(
  `^(?:(?:${themeSizes.join("|")}|xs|sm|base|lg|[2-9]?xl)(?:/.+)?|left|center|right|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip)$`,
);

// The classes that color a text, in any variant: every other `text-` class, one
// this test does not know included.
function textColorsOf(root: Element) {
  return [root, ...root.querySelectorAll("*")]
    .flatMap((element) => [...element.classList])
    .map((name) => /(?:^|:)text-(.+)$/.exec(name)?.[1])
    .filter((name) => name !== undefined && !notColors.test(name));
}

test("the veil behind the hero's text gives white 7.09:1 over a white photo, and muted text 2.78:1, so every text of the hero is white (C7.7)", () => {
  const { container } = render(<AboutUsPage />);
  const veil = container.querySelector('[data-slot="night-hero-veil"]')!;

  const { opacity, color } = nightGround(veil);

  expect(opacity).toBeGreaterThanOrEqual(0.7);
  const colors = nightColors();
  expect(contrast(white, color)).toBeCloseTo(7.09, 1);
  expect(contrast(colors.get("muted-foreground")!, color)).toBeCloseTo(2.78, 1);
  const textColors = textColorsOf(
    container.querySelector('[data-slot="night-hero"]')!,
  );
  expect(textColors).toContain("foreground");
  // White is Tailwind's own, or a color of the theme that is white in the
  // night; a name with an opacity is neither.
  const whites = [...colors]
    .filter(([, value]) => String(value) === String(white))
    .map(([name]) => name);
  expect(
    textColors.filter((name) => ![...whites, "white"].includes(name!)),
  ).toEqual([]);
});

test("the hero's label is a pill of the night's ground at 70%, with white text, which gives 7.09:1 over a white photo (C7.7)", () => {
  render(<AboutUsPage />);
  const pill = screen.getByText("Quem Somos");

  const { opacity, color } = nightGround(pill);

  expect(opacity).toBe(0.7);
  expect(contrast(white, color)).toBeCloseTo(7.09, 1);
  expect([...pill.classList]).toContain("text-foreground");
});
