// @vitest-environment node
import { describe, expect, test } from "vitest";
import { siteConfiguration } from "@/domain/config/site";
import {
  photoLoader,
  photoSrcSet,
  photoSize,
  type PhotoVariant,
} from "./photo-loader";

// Seam 3 of the spec C (C2.3): the address of a variant comes from the loader
// and the site configuration's base, and only for a variant that exists.
const variantName = (id: string, width: number, format: string) =>
  new RegExp(`^/photos/${id}-${width}\\.[0-9a-f]{10}\\.${format}$`);

describe("the site configuration's base for the photos (C2.3)", () => {
  test("is a path of the app itself, which the release R4 replaces", () => {
    expect(siteConfiguration.photosBaseUrl).toBe("/photos");
    expect(siteConfiguration.photosBaseUrl.startsWith("/")).toBe(true);
  });
});

describe("the photo loader (C2.3)", () => {
  test("gives the address of the variant of the exact width, in the format of the source", () => {
    expect(
      photoLoader({ src: "track-theological-study.avif", width: 960 }),
    ).toMatch(variantName("track-theological-study", 960, "avif"));
    expect(photoLoader({ src: "about-hero.webp", width: 1376 })).toMatch(
      variantName("about-hero", 1376, "webp"),
    );
  });

  test("a photo narrower than the widest width has its own width", () => {
    expect(photoLoader({ src: "faith-hero.avif", width: 720 })).toMatch(
      variantName("faith-hero", 720, "avif"),
    );
  });

  test("a width the photo has no variant of throws, instead of an address that would 404", () => {
    expect(() => photoLoader({ src: "faith-hero.avif", width: 960 })).toThrow(
      /faith-hero/,
    );
    expect(() => photoLoader({ src: "about-hero.webp", width: 1000 })).toThrow(
      /1000/,
    );
  });

  test("a photo the site does not have throws", () => {
    expect(() => photoLoader({ src: "nao-existe.avif", width: 480 })).toThrow(
      /nao-existe/,
    );
  });

  // The id is looked up as a key of the manifest, not of an object's prototype.
  test.each(["constructor", "__proto__", "toString", "hasOwnProperty"])(
    "a name of an object's own prototype, %s, is no photo: the error says so",
    (name) => {
      expect(() => photoLoader({ src: `${name}.webp`, width: 480 })).toThrow(
        `The site has no photo "${name}".`,
      );
    },
  );

  test("a source that is not a photo of the site, as a stray image would give, throws", () => {
    expect(() => photoLoader({ src: "/logo.png", width: 480 })).toThrow();
    expect(() => photoLoader({ src: "about-hero.gif", width: 480 })).toThrow(
      /gif/,
    );
    expect(() => photoLoader({ src: "about-hero", width: 480 })).toThrow();
  });
});

describe("the srcset of a photo (C2.2)", () => {
  test("lists the widths the photo has, no more", () => {
    const widths = (src: PhotoVariant) =>
      photoSrcSet(src)
        .split(", ")
        .map((candidate) => candidate.split(" ")[1]);

    expect(widths("track-thematic-study.avif")).toEqual([
      "480w",
      "960w",
      "1376w",
    ]);
    expect(widths("login-panel.webp")).toEqual(["480w", "960w", "1376w"]);
    expect(widths("faith-hero.webp")).toEqual(["480w", "720w"]);
  });

  test("gives each width the address of its own variant", () => {
    const [first, second] = photoSrcSet("about-hero.avif").split(", ");

    expect(first).toMatch(
      /^\/photos\/about-hero-480\.[0-9a-f]{10}\.avif 480w$/,
    );
    expect(second).toMatch(
      /^\/photos\/about-hero-960\.[0-9a-f]{10}\.avif 960w$/,
    );
  });
});

describe("the size of a photo", () => {
  test.each([
    ["track-theological-study", 1408, 768],
    ["login-panel", 1376, 768],
    ["faith-hero", 720, 1456],
  ] as const)("%s is %i x %i", (id, width, height) => {
    expect(photoSize(id)).toEqual({ width, height });
  });
});
