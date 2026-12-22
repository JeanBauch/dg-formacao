// Makes the variants of the site's photos (C2.2).
//
//   pnpm photos:generate
//
// Each original in assets/photos becomes AVIF and WebP files in public/photos/,
// one per width, named <id>-<width>.<hash>.<format>, where the hash is the
// first ten hex characters of the SHA-256 of the file's bytes. The name changes
// when the content does, which is what lets the response be cached for a year,
// immutable. The script also writes the manifest the loader reads
// (src/domain/photos/photo-manifest.json) and deletes the variants that no
// original asks for, so the folder is exactly what the manifest lists.
//
// The originals are JPEG, each named <id>.jpg, with an id the cache rule of
// the variants matches (photoIdPattern, in the rules file). Any other file in
// assets/photos stops the script, by its name, before anything is written, and
// so does a variant above the size limit (NF-C3). An original stored sideways,
// with an EXIF orientation, is turned upright: its variants and its size in
// the manifest are of the photo as it is seen.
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
import sharp from "sharp";
import type {
  PhotoFormat,
  PhotoManifestEntry,
} from "@/domain/photos/photo-variant-rules";
import { registerSourceHooks } from "./source-hooks.mts";

const root = resolve(import.meta.dirname, "..");
const originalsFolder = resolve(root, "assets/photos");
const variantsFolder = resolve(root, "public/photos");
const manifestFile = resolve(root, "src/domain/photos/photo-manifest.json");

// Quality AVIF 50 and WebP 78 (provisional): about the same look at the sizes
// the photos have, with every variant far below the 300 KB limit.
const quality: Record<PhotoFormat, number> = { avif: 50, webp: 78 };

// One variant of an image, turned upright and never wider than the image
// itself.
export function encodeVariant(
  image: Buffer | string,
  width: number,
  format: PhotoFormat,
) {
  const resized = sharp(image)
    .autoOrient()
    .resize({ width, withoutEnlargement: true });
  return format === "avif"
    ? resized.avif({ quality: quality.avif }).toBuffer()
    : resized.webp({ quality: quality.webp }).toBuffer();
}

// The size of an image as it is seen, with its EXIF orientation applied.
export async function originalSize(image: Buffer) {
  const { autoOrient } = await sharp(image).metadata();
  return { width: autoOrient.width, height: autoOrient.height };
}

async function generate() {
  registerSourceHooks({});
  const {
    checkPhotoVariantSize,
    photoFormats,
    photoIdOfOriginal,
    photoVariantWidths,
  } = await import("@/domain/photos/photo-variant-rules");
  const files = (await readdir(originalsFolder)).sort();
  // Every file is checked before anything is written.
  const ids = files.map(photoIdOfOriginal);

  const manifest: Record<string, PhotoManifestEntry> = {};
  const variants = new Map<string, Buffer>();
  for (const [index, file] of files.entries()) {
    const id = ids[index];
    const bytes = await readFile(resolve(originalsFolder, file));
    const { width, height } = await originalSize(bytes);
    const entry: PhotoManifestEntry = {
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
        checkPhotoVariantSize(name, variant);
        entry.variants[format][variantWidth] = name;
        variants.set(name, variant);
      }
    }
    manifest[id] = entry;
  }

  await mkdir(variantsFolder, { recursive: true });
  for (const [name, variant] of variants) {
    await writeFile(resolve(variantsFolder, name), variant);
  }
  for (const file of await readdir(variantsFolder)) {
    if (!variants.has(file)) await rm(resolve(variantsFolder, file));
  }
  await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(
    `${files.length} photos, ${variants.size} variants, manifest written.`,
  );
}

// Run as a script, by any path to it; imported by a test, it only offers its
// functions.
if (import.meta.main) {
  try {
    await generate();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
