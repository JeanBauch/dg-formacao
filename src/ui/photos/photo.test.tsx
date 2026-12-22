import { render } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { Photo } from "./photo";

// Seam 3 of the spec C (C2.2, C2.3, C2.4 in part): a component test, as the
// home's. The expected sizes are the originals' own, from the prototype.
function renderPhoto(props: Partial<Parameters<typeof Photo>[0]> = {}) {
  const { container } = render(
    <Photo
      id="about-hero"
      alt="Pessoas lendo juntas"
      sizes="100vw"
      {...props}
    />,
  );
  const frame = container.firstElementChild as HTMLElement;
  const picture = frame.querySelector("picture") as HTMLPictureElement;
  const source = picture.querySelector("source") as HTMLSourceElement;
  const image = picture.querySelector("img") as HTMLImageElement;
  return { container, frame, picture, source, image };
}

describe("the photo's sources (C2.2)", () => {
  test("offers the AVIF first and the WebP as the image the browser falls back to", () => {
    const { picture, source, image } = renderPhoto();

    expect([...picture.children].map(({ tagName }) => tagName)).toEqual([
      "SOURCE",
      "IMG",
    ]);
    expect(source.type).toBe("image/avif");
    expect(source.srcset).toMatch(
      /^\/photos\/about-hero-480\.[0-9a-f]{10}\.avif 480w, /,
    );
    expect(image.srcset).toMatch(
      /^\/photos\/about-hero-480\.[0-9a-f]{10}\.webp 480w, /,
    );
    expect(image.srcset).not.toContain(".avif");
  });

  test("lists, in each source, the widths the photo has and the `sizes` it was given", () => {
    const { source, image } = renderPhoto({
      sizes: "(min-width: 768px) 50vw, 100vw",
    });

    const widths = (srcset: string) =>
      srcset.split(", ").map((candidate) => candidate.split(" ")[1]);
    expect(widths(source.srcset)).toEqual(["480w", "960w", "1376w"]);
    expect(widths(image.srcset)).toEqual(["480w", "960w", "1376w"]);
    expect(source.sizes).toBe("(min-width: 768px) 50vw, 100vw");
    expect(image.sizes).toBe("(min-width: 768px) 50vw, 100vw");
  });

  test("a narrow original offers its own width and no false descriptor", () => {
    const { source, image } = renderPhoto({ id: "faith-hero" });

    for (const srcset of [source.srcset, image.srcset]) {
      expect(
        srcset.split(", ").map((candidate) => candidate.split(" ")[1]),
      ).toEqual(["480w", "720w"]);
    }
  });

  test("the image's own address is the WebP of 960 px, or the widest one when the photo has no such width", () => {
    expect(renderPhoto().image.getAttribute("src")).toMatch(
      /^\/photos\/about-hero-960\.[0-9a-f]{10}\.webp$/,
    );
    expect(renderPhoto({ id: "faith-hero" }).image.getAttribute("src")).toMatch(
      /^\/photos\/faith-hero-720\.[0-9a-f]{10}\.webp$/,
    );
  });
});

describe("the photo's frame (C2.4, in part)", () => {
  test("has the muted token's colour and the final size of the photo before it loads", () => {
    expect(
      renderPhoto({ id: "track-theological-study" }).frame.className,
    ).toContain("bg-muted");
    expect(
      renderPhoto({ id: "track-theological-study" }).frame.style.aspectRatio,
    ).toBe("1408 / 768");
    expect(renderPhoto({ id: "login-panel" }).frame.style.aspectRatio).toBe(
      "1376 / 768",
    );
    expect(renderPhoto({ id: "faith-hero" }).frame.style.aspectRatio).toBe(
      "720 / 1456",
    );
  });

  test("gives the image its own width and height, which the browser reserves too", () => {
    const { image } = renderPhoto({ id: "faith-hero" });

    expect([image.getAttribute("width"), image.getAttribute("height")]).toEqual(
      ["720", "1456"],
    );
  });

  test("uses no `data:` address, which the CSP's img-src blocks", () => {
    const { container } = renderPhoto();

    expect(container.innerHTML).not.toContain("data:");
  });
});

describe("the photo's attributes", () => {
  test("a photo that informs says what it shows", () => {
    expect(renderPhoto().image.alt).toBe("Pessoas lendo juntas");
  });

  test("a decorative photo has an empty `alt`, which stays in the markup", () => {
    const { image } = renderPhoto({ alt: "" });

    expect(image.getAttribute("alt")).toBe("");
  });

  test("loads lazily, and decodes off the main thread, by default", () => {
    const { image } = renderPhoto();

    expect(image.getAttribute("loading")).toBe("lazy");
    expect(image.getAttribute("decoding")).toBe("async");
  });

  test("the first photo of a screen asks to load at once and with priority", () => {
    const { image } = renderPhoto({ loading: "eager", fetchPriority: "high" });

    expect(image.getAttribute("loading")).toBe("eager");
    expect(image.getAttribute("fetchpriority")).toBe("high");
  });

  test("has no priority attribute unless it is asked for", () => {
    expect(renderPhoto().image.hasAttribute("fetchpriority")).toBe(false);
  });
});

describe("the photo's fill mode", () => {
  test("takes the size of the parent, with no ratio of its own", () => {
    const { frame, image } = renderPhoto({ fill: true });

    expect(frame.style.aspectRatio).toBe("");
    expect(frame.className).toContain("bg-muted");
    expect(frame.className).toContain("h-full");
    expect(image.className).toContain("object-cover");
  });

  test("a class from the parent's screen joins the frame's", () => {
    const { frame } = renderPhoto({ fill: true, className: "rounded-lg" });

    expect(frame.className).toContain("rounded-lg");
    expect(frame.className).toContain("bg-muted");
  });
});
