// @vitest-environment node
import { describe, expect, test } from "vitest";
import {
  checkPhotoVariantSize,
  photoIdOfOriginal,
  photoVariantWidths,
} from "./photo-variant-rules";

// C2.2: the widths of a photo's variants are 480, 960 and 1376, or the
// original's own width when it is narrower than 1376; none is listed twice.
describe("the widths of a photo's variants (C2.2)", () => {
  test.each([
    [1408, [480, 960, 1376]],
    [1377, [480, 960, 1376]],
    [2000, [480, 960, 1376]],
    [1376, [480, 960, 1376]],
    [720, [480, 720]],
    [480, [480]],
  ])("an original %i px wide has %j", (originalWidth, widths) => {
    expect(photoVariantWidths(originalWidth)).toEqual(widths);
  });
});

// C2.1: what the script takes as an original, by the name of its file.
describe("the original files (C2.1)", () => {
  test("an original is `<id>.jpg`, with an id the cache rule of the variants matches", () => {
    expect(photoIdOfOriginal("about-hero.jpg")).toBe("about-hero");
    expect(photoIdOfOriginal("track-2.jpg")).toBe("track-2");
  });

  // A file the script would skip, or give a name the cache rule never matches,
  // stops it by the file's name, instead of vanishing with its variants.
  test.each([
    "About-Hero.jpg",
    "about_hero.jpg",
    "about.hero.jpg",
    "about-hero.JPG",
    "about-hero.jpeg",
    "about-hero.png",
    "about-hero.jpg.bak",
    ".gitkeep",
    ".jpg",
  ])("%s is refused, by its name", (file) => {
    expect(() => photoIdOfOriginal(file)).toThrow(file);
  });
});

// NF-C3: no variant is above 300 KB.
describe("the size of a variant (NF-C3)", () => {
  test("300 KB is accepted and one byte more is refused, by the variant's name", () => {
    expect(() =>
      checkPhotoVariantSize(
        "about-hero-960.0123456789.avif",
        Buffer.alloc(307200),
      ),
    ).not.toThrow();
    expect(() =>
      checkPhotoVariantSize(
        "about-hero-960.0123456789.avif",
        Buffer.alloc(307201),
      ),
    ).toThrow("about-hero-960.0123456789.avif");
  });
});
