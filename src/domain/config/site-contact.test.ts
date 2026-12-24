import { describe, expect, test } from "vitest";
import { siteConfiguration } from "./site";
import { siteContactLink, siteMapLink } from "./site-contact";

// Seam 3 of the spec (C3.6): the site's one contact is an e-mail address or an
// address with `https:`, and any other scheme is refused when the value is
// read, which the footer does at render, so a bad value fails the build.

describe("the site's contact (C3.6)", () => {
  test("an e-mail address is a mailto link, and stays on the site", () => {
    expect(siteContactLink("contato@dgformacao.example")).toEqual({
      href: "mailto:contato@dgformacao.example",
      leavesTheSite: false,
    });
  });

  test("an https address is the link itself, and leaves the site", () => {
    expect(siteContactLink("https://wa.me/5515999990000")).toEqual({
      href: "https://wa.me/5515999990000",
      leavesTheSite: true,
    });
  });

  test.each([
    ["a javascript address", "javascript:alert(1)"],
    ["an http address", "http://exemplo.example/contato"],
    ["a data address", "data:text/html,<p>oi</p>"],
    ["a mailto address, which is not an e-mail address", "mailto:a@b.example"],
    ["an address with no scheme", "//exemplo.example/contato"],
    ["a relative path", "/contato"],
    ["an https address with credentials", "https://eu:senha@exemplo.example/"],
    ["an https address with no host", "https:///contato"],
    // The parser reads a backslash as a slash in an https address: the first
    // has no host the text names, the second hides credentials as a path.
    ["an https address with a backslash for its host", "https://\\contato"],
    [
      "an https address with credentials behind a backslash",
      "https://x\\@y.example",
    ],
    ["a word", "contato"],
    ["an empty text", ""],
  ])("%s is refused", (_name, value) => {
    expect(() => siteContactLink(value)).toThrow(/contact/i);
  });
});

describe("the site's map link (C3.6)", () => {
  test("an https address is the link itself", () => {
    expect(siteMapLink("https://www.google.com/maps/search/?q=Sorocaba")).toBe(
      "https://www.google.com/maps/search/?q=Sorocaba",
    );
  });

  test.each([
    ["an http address", "http://www.google.com/maps"],
    ["a javascript address", "javascript:alert(1)"],
    ["an e-mail address", "contato@dgformacao.example"],
    ["an https address with a backslash", "https://\\maps.example"],
  ])("%s is refused", (_name, value) => {
    expect(() => siteMapLink(value)).toThrow(/map/i);
  });
});

describe("the site's configuration (C3.6)", () => {
  test("holds the contact, the address, the service times and the map of the spec's provisional values", () => {
    expect(siteConfiguration.contact).toBe("contato@dgformacao.example");
    expect(siteConfiguration.address).toBe(
      "Rua das Acácias, 742, Jardim Paulistano, Sorocaba, SP, 18040-000",
    );
    expect(siteConfiguration.serviceTimes).toEqual([
      { day: "Domingo", times: "09h e 18h" },
      { day: "Quarta-feira", name: "Estudo Bíblico", times: "19h30" },
      { day: "Sábado", name: "Células de Jovens", times: "19h00" },
    ]);
  });

  test("its contact and its map pass the validation", () => {
    expect(siteContactLink(siteConfiguration.contact).href).toBe(
      "mailto:contato@dgformacao.example",
    );
    const map = new URL(siteMapLink(siteConfiguration.mapUrl));
    expect(map.protocol).toBe("https:");
    expect(map.searchParams.get("query")).toBe(siteConfiguration.address);
  });
});
