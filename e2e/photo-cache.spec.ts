import { readdirSync } from "node:fs";
import {
  checkTheBuildHasTheDsn,
  expectSecurityHeaders,
} from "./support/security-headers";
import { expect, test } from "./support/test";

// Seam 5 (C2.2, C5.3), on Chromium alone, against the production server: the
// photos' variants are served with a year's cache, immutable, and with the
// policy and the security headers, as every response is. The proof in the
// browser, of the variant received at 320 and at 1280 px, is ticket 7's.

// The variants of the folder, which the script keeps exact: 9 photos, 3 widths
// in 8 of them and 2 in the narrow one, in 2 formats (C2.2).
const variants = readdirSync("public/photos").sort();
const contentTypes: Record<string, string> = {
  avif: "image/avif",
  webp: "image/webp",
};

const immutable = "public, max-age=31536000, immutable";

test.beforeEach(async ({ request }) => {
  await checkTheBuildHasTheDsn(request);
});

test("the folder has the 52 variants the spec lists", () => {
  expect(variants).toHaveLength(52);
});

test.describe("every variant of the photos (C2.2, C5.3)", () => {
  for (const file of variants) {
    test(`${file} answers 200, with its type, a year's cache and the security headers`, async ({
      request,
    }) => {
      const response = await request.get(`/photos/${file}`, {
        maxRedirects: 0,
      });

      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toBe(
        contentTypes[file.split(".").at(-1) as string],
      );
      expect(response.headers()["cache-control"]).toBe(immutable);
      expectSecurityHeaders(response);
    });
  }
});

test.describe("what is not a variant is not cached as one", () => {
  test("the home, with no hash in its name, is not immutable", async ({
    request,
  }) => {
    const response = await request.get("/");

    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"] ?? "").not.toContain(
      "immutable",
    );
  });

  // The rule matches the name pattern alone, not the whole folder (the unit
  // test of the configuration tells the two apart). Next answers a 404 with its
  // own no-store, whatever the rule says, so these two stay guards on what a
  // browser or a CDN keeps of a name that is not a variant.
  test("an address under the photos' folder that is outside the name pattern answers 404 and is not immutable", async ({
    request,
  }) => {
    const response = await request.get("/photos/about-hero-480.avif");

    expect(response.status()).toBe(404);
    expect(response.headers()["cache-control"] ?? "").not.toContain(
      "immutable",
    );
    expectSecurityHeaders(response);
  });

  test("a 404 for a name inside the pattern, which no file has, is not immutable either", async ({
    request,
  }) => {
    const response = await request.get(
      "/photos/about-hero-480.0000000000.avif",
    );

    expect(response.status()).toBe(404);
    expect(response.headers()["cache-control"] ?? "").not.toContain(
      "immutable",
    );
  });
});
