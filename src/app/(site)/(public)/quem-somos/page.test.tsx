import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import AboutUsPage from "./page";

// jsdom has no IntersectionObserver, which the hero uses to follow the scroll.
// What the scroll does to the header is the E2E's (e2e/about-us.spec.ts).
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
