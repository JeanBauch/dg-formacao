import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { ContactLink } from "./contact-link";
import { SiteFooter } from "./site-footer";

afterEach(cleanup);

// Seam 5 of the spec, as a component test (C3.5, C3.6): the footer's content.
// That it is night and absent from the two-panel screens is the E2E's.

test("the footer says whose it is, with the short text of the prototype (C3.5)", () => {
  render(<SiteFooter />);

  const footer = screen.getByRole("contentinfo");
  expect(
    within(footer).getByText(
      "DG Formação · Igreja Batista Água Viva de Sorocaba",
    ),
  ).toBeDefined();
  expect(
    within(footer).getByText("Conteúdos para uma fé vivida todos os dias."),
  ).toBeDefined();
});

test("the footer links Início, Catálogo, Quem Somos, Nossa Fé and Criar conta, in this order (C3.5)", () => {
  render(<SiteFooter />);

  const links = within(
    within(screen.getByRole("contentinfo")).getByRole("navigation", {
      name: "Rodapé",
    }),
  ).getAllByRole("link");

  expect(
    links.map((link) => [link.textContent, link.getAttribute("href")]),
  ).toEqual([
    ["Início", "/"],
    ["Catálogo", "/cursos"],
    ["Quem Somos", "/quem-somos"],
    ["Nossa Fé", "/nossa-fe"],
    ["Criar conta", "/cadastro"],
  ]);
});

test("the footer leaves out what the spec leaves out (C3.5)", () => {
  render(<SiteFooter />);

  const footer = screen.getByRole("contentinfo");
  for (const left of [
    "Área de Membros",
    "Dúvidas Frequentes",
    "Sobre o Ministério",
    "Formatos",
    "Meus Cursos",
  ]) {
    expect(within(footer).queryByText(left)).toBeNull();
  }
});

test("the footer has the address of the site's configuration (C3.5, C3.6)", () => {
  render(<SiteFooter />);

  expect(
    within(screen.getByRole("contentinfo")).getByText(
      "Rua das Acácias, 742, Jardim Paulistano, Sorocaba, SP, 18040-000",
    ),
  ).toBeDefined();
});

test("the footer's 'Fale Conosco' is the configured contact, an e-mail (C3.5, C3.6)", () => {
  render(<SiteFooter />);

  const link = within(screen.getByRole("contentinfo")).getByRole("link", {
    name: "Fale Conosco",
  });
  expect(link.getAttribute("href")).toBe("mailto:contato@dgformacao.example");
});

test("an e-mail contact is a mailto link that does not say it leaves the site (C3.6)", () => {
  render(<ContactLink value="contato@dgformacao.example" />);

  const link = screen.getByRole("link", { name: "Fale Conosco" });
  expect(link.getAttribute("href")).toBe("mailto:contato@dgformacao.example");
  expect(link.getAttribute("target")).toBeNull();
  expect(link.textContent).not.toMatch(/outro site/);
});

test("an https contact opens in the same tab and says it leads to another site (C3.6)", () => {
  render(<ContactLink value="https://wa.me/5515999990000" />);

  const link = screen.getByRole("link", {
    name: "Fale Conosco (leva a outro site)",
  });
  expect(link.getAttribute("href")).toBe("https://wa.me/5515999990000");
  expect(link.getAttribute("target")).toBeNull();
});

test("a contact that is neither an e-mail nor an https address is refused as it renders (C3.6)", () => {
  expect(() => render(<ContactLink value="javascript:alert(1)" />)).toThrow(
    /contact/i,
  );
});
