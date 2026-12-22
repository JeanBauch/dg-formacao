// @vitest-environment node
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import {
  encodeVariant,
  originalSize,
} from "../../../scripts/photos-generate.mts";

// Seam 7 of the spec C (C2.1, C2.2, NF-C3): a test reads the repository's own
// files. The expected values below come from the spec and the approved plan of
// the ticket, never from the manifest the script writes.
const root = resolve(import.meta.dirname, "../../..");
const originalsFolder = resolve(root, "assets/photos");
const variantsFolder = resolve(root, "public/photos");

// The nine photos of the prototype that stay (C2.1), with the dimensions of the
// originals and the widths of their variants (C2.2: 480, 960 and 1376, and a
// narrower original stops at its own width).
const photos = [
  {
    id: "track-theological-study",
    width: 1408,
    height: 768,
    widths: [480, 960, 1376],
  },
  {
    id: "track-thematic-study",
    width: 1408,
    height: 768,
    widths: [480, 960, 1376],
  },
  {
    id: "track-ministry-support",
    width: 1408,
    height: 768,
    widths: [480, 960, 1376],
  },
  {
    id: "track-small-group-support",
    width: 1408,
    height: 768,
    widths: [480, 960, 1376],
  },
  {
    id: "track-institutional-material",
    width: 1408,
    height: 768,
    widths: [480, 960, 1376],
  },
  { id: "featured-course", width: 1408, height: 768, widths: [480, 960, 1376] },
  { id: "login-panel", width: 1376, height: 768, widths: [480, 960, 1376] },
  { id: "about-hero", width: 1376, height: 768, widths: [480, 960, 1376] },
  { id: "faith-hero", width: 720, height: 1456, widths: [480, 720] },
];

const formats = ["avif", "webp"] as const;

// The largest a variant may be (NF-C3, provisional): 300 KB.
const maximumBytes = 300 * 1024;

const variantFilePattern = /^([a-z-]+)-(\d+)\.([0-9a-f]{10})\.(avif|webp)$/;

type Manifest = Record<
  string,
  {
    width: number;
    height: number;
    sha256: string;
    variants: Record<string, Record<string, string>>;
  }
>;

function readManifest() {
  return JSON.parse(
    readFileSync(
      resolve(root, "src/domain/photos/photo-manifest.json"),
      "utf8",
    ),
  ) as Manifest;
}

const variantFiles = existsSync(variantsFolder)
  ? readdirSync(variantsFolder).sort()
  : [];

describe("the originals (C2.1)", () => {
  test("the folder holds the nine photos that stay, and no other file", () => {
    expect(readdirSync(originalsFolder).sort()).toEqual(
      photos.map(({ id }) => `${id}.jpg`).sort(),
    );
  });

  test.each(photos)(
    "$id is a JPEG of $width x $height, the largest the source offers",
    async ({ id, width, height }) => {
      const metadata = await sharp(
        resolve(originalsFolder, `${id}.jpg`),
      ).metadata();

      expect(metadata.format).toBe("jpeg");
      expect([metadata.width, metadata.height]).toEqual([width, height]);
    },
  );

  test("the manifest keeps the SHA-256 of each original: a swapped file asks for the script to run again", () => {
    const manifest = readManifest();

    for (const { id } of photos) {
      const sha256 = createHash("sha256")
        .update(readFileSync(resolve(originalsFolder, `${id}.jpg`)))
        .digest("hex");
      expect(
        manifest[id]?.sha256,
        `assets/photos/${id}.jpg changed since the variants were made: run \`pnpm photos:generate\` and commit the result`,
      ).toBe(sha256);
    }
  });
});

describe("the variants (C2.2, NF-C3)", () => {
  test("the folder holds each width of each photo in both formats, and nothing else", () => {
    const expected = photos.flatMap(({ id, widths }) =>
      widths.flatMap((width) =>
        formats.map((format) => ({ id, width, format })),
      ),
    );
    const found = variantFiles.map((file) => {
      const [, id, width, , format] = file.match(variantFilePattern) ?? [];
      return { id, width: Number(width), format };
    });

    expect(expected).toHaveLength(52);
    expect(found).toHaveLength(52);
    expect(found).toEqual(expect.arrayContaining(expected));
  });

  test.each(variantFiles)(
    "%s has the hash of its own content in its name, the format of its extension and the width of its name",
    async (file) => {
      const [, id, width, hash, format] = file.match(variantFilePattern) ?? [];
      expect(
        id,
        `${file} does not follow <id>-<width>.<hash>.<format>`,
      ).toBeDefined();
      const original = photos.find((photo) => photo.id === id);
      const bytes = readFileSync(resolve(variantsFolder, file));
      const metadata = await sharp(bytes).metadata();

      expect(
        createHash("sha256").update(bytes).digest("hex").slice(0, 10),
      ).toBe(hash);
      // sharp reads an AVIF as HEIF coded with AV1.
      if (format === "avif") {
        expect([metadata.format, metadata.compression]).toEqual([
          "heif",
          "av1",
        ]);
      } else {
        expect(metadata.format).toBe("webp");
      }
      expect(metadata.width).toBe(Number(width));
      expect(metadata.width).toBeLessThanOrEqual(original?.width ?? 0);
      // The height keeps the original's proportion, to a pixel.
      expect(
        Math.abs(
          (metadata.height ?? 0) -
            (Number(width) * (original?.height ?? 0)) / (original?.width ?? 1),
        ),
      ).toBeLessThanOrEqual(1);
      // NF-C3: no variant passes 300 KB.
      expect(bytes.length).toBeLessThanOrEqual(maximumBytes);
    },
  );

  test("the manifest lists exactly the files of the folder, each under its photo, format and width", () => {
    const manifest = readManifest();

    expect(Object.keys(manifest).sort()).toEqual(
      photos.map(({ id }) => id).sort(),
    );
    const listed: string[] = [];
    for (const { id, width, height, widths } of photos) {
      expect([manifest[id].width, manifest[id].height]).toEqual([
        width,
        height,
      ]);
      expect(Object.keys(manifest[id].variants).sort()).toEqual([...formats]);
      for (const format of formats) {
        expect(
          Object.keys(manifest[id].variants[format])
            .map(Number)
            .sort((a, b) => a - b),
        ).toEqual(widths);
        listed.push(...Object.values(manifest[id].variants[format]));
      }
    }

    expect(listed.sort()).toEqual(variantFiles);
  });
});

describe("the script that makes the variants (C2.2)", () => {
  test("the sharp build script stays off: its prebuilt binaries are enough", () => {
    const workspace = parse(
      readFileSync(resolve(root, "pnpm-workspace.yaml"), "utf8"),
    ) as { allowBuilds: Record<string, boolean> };

    expect(workspace.allowBuilds.sharp).toBe(false);
  });

  test("it encodes an image as AVIF and as WebP, never wider than the image", async () => {
    const small = await sharp({
      create: { width: 64, height: 32, channels: 3, background: "#336699" },
    })
      .jpeg()
      .toBuffer();

    const avif = await encodeVariant(small, 32, "avif");
    const webp = await encodeVariant(small, 128, "webp");

    // An AVIF is an ISO file with the brand "avif"; a WebP is a RIFF file.
    expect(avif.subarray(4, 12).toString("latin1")).toBe("ftypavif");
    expect(webp.subarray(0, 4).toString("latin1")).toBe("RIFF");
    expect(webp.subarray(8, 12).toString("latin1")).toBe("WEBP");
    expect((await sharp(avif).metadata()).width).toBe(32);
    expect((await sharp(webp).metadata()).width).toBe(64);
  });
});

describe("the originals the script reads (C2.1)", () => {
  // A phone's photo is stored sideways with an EXIF orientation: the variants
  // and the size in the manifest are of the photo as it is seen.
  test("an original stored sideways, EXIF orientation 6, is measured and encoded upright", async () => {
    const sideways = await sharp({
      create: { width: 64, height: 32, channels: 3, background: "#336699" },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();

    expect(await originalSize(sideways)).toEqual({ width: 32, height: 64 });
    for (const format of formats) {
      const variant = await sharp(
        await encodeVariant(sideways, 16, format),
      ).metadata();
      expect([variant.width, variant.height]).toEqual([16, 32]);
    }
  });
});
