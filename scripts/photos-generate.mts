// Makes the variants of the site's photos (C2.2).
//
//   pnpm photos:generate
//
// Each original in assets/photos/<id>.jpg becomes AVIF and WebP files in
// public/photos/, one per width, named <id>-<width>.<hash>.<format>, where the
// hash is the first ten hex characters of the SHA-256 of the file's bytes. The
// name changes when the content does, which is what lets the response be
// cached for a year, immutable. The script also writes the manifest the loader
// reads (src/domain/photos/photo-manifest.json) and deletes the variants that
// no original asks for, so the folder is exactly what the manifest lists.
//
// Changing a photo is replacing its original and running this script: no
// layout changes. Variants are made by sharp, a development dependency whose
// prebuilt binaries work with `sharp: false` in `allowBuilds`.
//
// It loads the app's rules through the scripts' module hooks (source-hooks.mts),
// which resolve the `@/` alias, as the other scripts do.
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { registerSourceHooks } from "./source-hooks.mts";

const root = resolve(import.meta.dirname, "..");
const originalsFolder = resolve(root, "assets/photos");
const variantsFolder = resolve(root, "public/photos");
const manifestFile = resolve(root, "src/domain/photos/photo-manifest.json");

export const photoFormats = ["avif", "webp"] as const;
type Format = (typeof photoFormats)[number];

// Quality AVIF 50 and WebP 78 (provisional): about the same look at the sizes
// the photos have, with every variant far below the 300 KB limit.
const quality: Record<Format, number> = { avif: 50, webp: 78 };

// One variant of an image: never wider than the image itself.
export function encodeVariant(
  image: Buffer | string,
  width: number,
  format: Format,
) {
  const resized = sharp(image).resize({ width, withoutEnlargement: true });
  return format === "avif"
    ? resized.avif({ quality: quality.avif }).toBuffer()
    : resized.webp({ quality: quality.webp }).toBuffer();
}

type Entry = {
  width: number;
  height: number;
  sha256: string;
  variants: Record<Format, Record<string, string>>;
};

async function generate() {
  registerSourceHooks({});
  const { photoVariantWidths } =
    await import("@/domain/photos/photo-variant-rules");
  await mkdir(variantsFolder, { recursive: true });
  const manifest: Record<string, Entry> = {};
  const kept = new Set<string>();

  const originals = (await readdir(originalsFolder))
    .filter((file) => file.endsWith(".jpg"))
    .sort();
  for (const file of originals) {
    const id = file.slice(0, -".jpg".length);
    const bytes = await readFile(resolve(originalsFolder, file));
    const { width = 0, height = 0 } = await sharp(bytes).metadata();
    const entry: Entry = {
      width,
      height,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      variants: { avif: {}, webp: {} },
    };
    for (const variantWidth of photoVariantWidths(width)) {
      for (const format of photoFormats) {
        const variant = await encodeVariant(bytes, variantWidth, format);
        const hash = createHash("sha256")
          .update(variant)
          .digest("hex")
          .slice(0, 10);
        const name = `${id}-${variantWidth}.${hash}.${format}`;
        await writeFile(resolve(variantsFolder, name), variant);
        entry.variants[format][variantWidth] = name;
        kept.add(name);
      }
    }
    manifest[id] = entry;
  }

  for (const file of await readdir(variantsFolder)) {
    if (!kept.has(file)) await rm(resolve(variantsFolder, file));
  }
  await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(
    `${originals.length} photos, ${kept.size} variants, manifest written.`,
  );
}

// Run as a script; imported by a test, it only offers the encoding.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await generate();
}
