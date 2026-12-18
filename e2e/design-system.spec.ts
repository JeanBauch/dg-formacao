import type { Page } from "@playwright/test";
import {
  expectedCardHoverShadow,
  expectedColors,
  expectedContainerContent,
  expectedTypeTokens,
} from "./support/design-tokens";
import { thirdPartyRequestsOf } from "./support/screen";
import { expect, test } from "./support/test";

// Seam 5 (C1): the design system, read in the browser on the production
// build. Chromium only. Each theme variable is resolved by the browser, and so
// is the value TOKENS.md gives it, written in the test: the two are compared as
// the browser computes them, in the same format whatever way each was written.

type Tone = "day" | "night";

// What each variable of a tone resolves to as a color, next to what the
// expected value, written as TOKENS.md does, resolves to. A variable the
// theme lacks resolves to magenta, which no expected value is.
async function colorsOf(page: Page, tone: Tone) {
  return page.evaluate(
    ({ tone, expected }) => {
      const probe = document.createElement("div");
      if (tone === "night") probe.className = "dark";
      document.body.append(probe);
      const resolveColor = (value: string) => {
        probe.style.color = "";
        probe.style.color = value;
        return getComputedStyle(probe).color;
      };
      const result = Object.entries(expected).map(([variable, value]) => ({
        variable,
        actual: resolveColor(`var(${variable}, magenta)`),
        expected: resolveColor(value),
      }));
      probe.remove();
      return result;
    },
    { tone, expected: expectedColors[tone] },
  );
}

test.describe("the theme's values (C1.1)", () => {
  for (const tone of ["day", "night"] as const) {
    test(`every color variable of the ${tone} tone has the value of TOKENS.md`, async ({
      page,
    }) => {
      await page.goto("/");

      const colors = await colorsOf(page, tone);

      expect(colors).toHaveLength(Object.keys(expectedColors[tone]).length);
      for (const { variable, actual, expected } of colors) {
        expect(actual, `${variable} at ${tone}`).toBe(expected);
      }
    });
  }

  test("every text token has the size, line height, letter spacing and weight of TOKENS.md", async ({
    page,
  }) => {
    await page.goto("/");

    const tokens = await page.evaluate((expected) => {
      const probe = document.createElement("div");
      probe.style.fontSize = "16px";
      document.body.append(probe);
      const root = getComputedStyle(document.documentElement);
      const resolve = (
        property: "fontSize" | "lineHeight" | "letterSpacing" | "fontWeight",
        value: string,
      ) => {
        probe.style[property] = "";
        probe.style[property] = value;
        return getComputedStyle(probe)[property];
      };
      const result = Object.entries(expected).map(([name, token]) => ({
        name,
        actual: {
          size: resolve("fontSize", `var(--text-${name}, 1px)`),
          lineHeight: resolve(
            "lineHeight",
            `var(--text-${name}--line-height, 1px)`,
          ),
          letterSpacing: root
            .getPropertyValue(`--text-${name}--letter-spacing`)
            .trim()
            ? resolve(
                "letterSpacing",
                `var(--text-${name}--letter-spacing, 1px)`,
              )
            : null,
          weight: resolve("fontWeight", `var(--text-${name}--font-weight, 1)`),
        },
        expected: {
          size: resolve("fontSize", token.size),
          lineHeight: resolve("lineHeight", token.lineHeight),
          letterSpacing: token.letterSpacing
            ? resolve("letterSpacing", token.letterSpacing)
            : null,
          weight: resolve("fontWeight", token.weight),
        },
      }));
      probe.remove();
      return result;
    }, expectedTypeTokens);

    expect(tokens).toHaveLength(Object.keys(expectedTypeTokens).length);
    for (const { name, actual, expected } of tokens) {
      expect(actual, name).toEqual(expected);
    }
  });

  test("the card's hover shadow and the content's width have the values of TOKENS.md", async ({
    page,
  }) => {
    await page.goto("/");

    const result = await page.evaluate(
      ({ shadow, container }) => {
        const probe = document.createElement("div");
        document.body.append(probe);
        const resolve = (property: "boxShadow" | "maxWidth", value: string) => {
          probe.style[property] = "";
          probe.style[property] = value;
          return getComputedStyle(probe)[property];
        };
        const values = {
          shadow: {
            actual: resolve(
              "boxShadow",
              "var(--shadow-card-hover, 1px 1px red)",
            ),
            expected: resolve("boxShadow", shadow),
          },
          container: {
            actual: resolve("maxWidth", "var(--container-content, 1px)"),
            expected: resolve("maxWidth", container),
          },
        };
        probe.remove();
        return values;
      },
      {
        shadow: expectedCardHoverShadow,
        container: expectedContainerContent,
      },
    );

    expect(result.shadow.actual).toBe(result.shadow.expected);
    expect(result.container.actual).toBe(result.container.expected);
  });
});

test.describe("with the operating system in dark mode (C1.2)", () => {
  test.use({ colorScheme: "dark" });

  test("a day section stays day: the tone is the section's, not the system's", async ({
    page,
  }) => {
    await page.goto("/");
    expect(
      await page.evaluate(
        () => matchMedia("(prefers-color-scheme: dark)").matches,
      ),
    ).toBe(true);

    const day = await colorsOf(page, "day");
    const background = day.find(({ variable }) => variable === "--background");
    const foreground = day.find(({ variable }) => variable === "--foreground");
    const painted = await page.evaluate(() => {
      const { backgroundColor, color } = getComputedStyle(document.body);
      return { backgroundColor, color };
    });

    expect(painted).toEqual({
      backgroundColor: background!.expected,
      color: foreground!.expected,
    });
  });
});

test.describe("the fonts (C1.3)", () => {
  test("titles use the Epilogue and the text the Plus Jakarta Sans, from the app's own origin", async ({
    page,
  }) => {
    const thirdParties = thirdPartyRequestsOf(page);
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);

    const used = await page.evaluate(() => ({
      title: getComputedStyle(document.querySelector("h1")!).fontFamily,
      text: getComputedStyle(document.querySelector("p")!).fontFamily,
      loaded: [...document.fonts]
        .filter((face) => face.status === "loaded")
        .map((face) => face.family.replaceAll(/["']/g, "")),
    }));

    expect(used.title).toMatch(/^"?Epilogue/);
    expect(used.text).toMatch(/^"?Plus Jakarta Sans/);
    expect(used.loaded).toContain("Epilogue");
    expect(used.loaded).toContain("Plus Jakarta Sans");
    expect(thirdParties).toEqual([]);
  });

  // The root error page writes its own <html>, without next/font's variables:
  // there the theme's fonts fall back to the system's sans serif, not to the
  // browser's serif.
  test("without next/font's variables, titles and text fall back to the system's sans serif", async ({
    page,
  }) => {
    await page.goto("/");

    const used = await page.evaluate(() => {
      const root = document.documentElement;
      root.style.setProperty("--font-epilogue", "initial");
      root.style.setProperty("--font-plus-jakarta-sans", "initial");
      return {
        title: getComputedStyle(document.querySelector("h1")!).fontFamily,
        text: getComputedStyle(root).fontFamily,
      };
    });

    expect(used).toEqual({
      title: "ui-sans-serif, system-ui, sans-serif",
      text: "ui-sans-serif, system-ui, sans-serif",
    });
  });
});

// C1.4: the native checkboxes of R0 take the theme's colour, and each tone
// tells the browser its scheme, so a native control drawn in a night section
// is drawn for the night.
test.describe("the native controls (C1.4)", () => {
  test("a checkbox is ticked in the theme's primary", async ({ page }) => {
    await page.goto("/cadastro");

    const accent = await page
      .getByRole("checkbox")
      .first()
      .evaluate((element) => getComputedStyle(element).accentColor);

    expect(accent).toBe("rgb(220, 38, 38)");
  });

  test("the day is a light color scheme and a night section a dark one", async ({
    page,
  }) => {
    await page.goto("/");

    const schemes = await page.evaluate(() => {
      const probe = document.createElement("div");
      probe.className = "dark";
      document.body.append(probe);
      const result = {
        day: getComputedStyle(document.documentElement).colorScheme,
        night: getComputedStyle(probe).colorScheme,
      };
      probe.remove();
      return result;
    });

    expect(schemes).toEqual({ day: "light", night: "dark" });
  });
});

// The red of the logo, #E52427, as the red, green and blue of a pixel.
const logoRed = [0xe5, 0x24, 0x27];

test.describe("the app's icons (C1.8)", () => {
  // The most frequent opaque color of an image the app serves, white left out
  // (the apple icon sits on a white ground, since iOS paints a transparent one
  // black), which for the symbol is its red.
  async function dominantColorOf(page: Page, url: string) {
    return page.evaluate(async (url) => {
      const blob = await (await fetch(url)).blob();
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      const counts = new Map<string, number>();
      for (let index = 0; index < data.length; index += 4) {
        if (data[index + 3] !== 255) continue;
        if (
          data[index] === 255 &&
          data[index + 1] === 255 &&
          data[index + 2] === 255
        )
          continue;
        const key = `${data[index]},${data[index + 1]},${data[index + 2]}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      const [dominant] = [...counts.entries()].sort(
        (a, b) => b[1] - a[1],
      )[0] ?? [""];
      return { size: [bitmap.width, bitmap.height], dominant };
    }, url);
  }

  test("the favicon and the app's icons are the IBAV symbol in the logo's red, served by the app", async ({
    page,
    request,
  }) => {
    const thirdParties = thirdPartyRequestsOf(page);
    await page.goto("/");

    const links = await page
      .locator('head link[rel~="icon"], head link[rel="apple-touch-icon"]')
      .evaluateAll((elements) =>
        elements.map((element) => ({
          rel: element.getAttribute("rel"),
          href: (element as HTMLLinkElement).href,
          type: element.getAttribute("type"),
        })),
      );
    const paths = links.map((link) => new URL(link.href).pathname);

    expect(paths).toEqual(
      expect.arrayContaining(["/favicon.ico", "/icon.svg", "/apple-icon.png"]),
    );
    for (const link of links) {
      expect(new URL(link.href).origin).toBe(new URL(page.url()).origin);
    }

    const svg = await request.get("/icon.svg");
    expect(svg.headers()["content-type"]).toMatch(/^image\/svg\+xml/);
    expect(await svg.text()).toMatch(/fill="#E52427"/i);

    const apple = await dominantColorOf(page, "/apple-icon.png");
    expect(apple.size).toEqual([180, 180]);
    expect(apple.dominant).toBe(logoRed.join(","));

    const favicon = await dominantColorOf(page, "/favicon.ico");
    expect(favicon.dominant).toBe(logoRed.join(","));

    expect(thirdParties).toEqual([]);
  });
});
