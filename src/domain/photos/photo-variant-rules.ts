// The rules of the photos' variants (C2.2, NF-C3), with no import: next.config.ts
// loads this file by its relative path, with no `@/` alias. The script that
// makes the variants, the loader and the cache rule of the variants all read
// the same definitions from here.

// The formats of the variants, the AVIF first.
export const photoFormats = ["avif", "webp"] as const;
export type PhotoFormat = (typeof photoFormats)[number];

// What a photo's id is made of, as the text of a regular expression: it is the
// file name of the original, the start of its variants' names and the pattern
// the cache rule of the variants (next.config.ts) matches.
export const photoIdPattern = "[a-z0-9-]+";

// A photo's entry in the manifest the script writes and the loader reads: the
// original's size, its SHA-256, and the file name of each variant by format and
// width.
export type PhotoManifestEntry = {
  width: number;
  height: number;
  sha256: string;
  variants: Record<PhotoFormat, Record<string, string>>;
};

// Provisional values of the spec C: the widths of a photo's variants, and the
// largest a variant may be. Changing one is changing this file and running
// `pnpm photos:generate`.
const standardWidths = [480, 960, 1376];

export const maximumPhotoVariantBytes = 300 * 1024;

const originalFilePattern = new RegExp(`^(${photoIdPattern})\\.jpg$`);

// The id of the photo an original file holds, or a stop, by the file's name:
// an original is `<id>.jpg`, in lowercase, with an id the cache rule matches.
export function photoIdOfOriginal(file: string) {
  const id = originalFilePattern.exec(file)?.[1];
  if (!id) {
    throw new Error(
      `assets/photos/${file} is not an original: expected "<id>.jpg" in lowercase, with an id of letters, digits and hyphens.`,
    );
  }
  return id;
}

// NF-C3: a variant above the limit stops the script, by the variant's name.
export function checkPhotoVariantSize(name: string, bytes: Uint8Array) {
  if (bytes.length > maximumPhotoVariantBytes) {
    throw new Error(
      `${name} is ${bytes.length} bytes, above the limit of ${maximumPhotoVariantBytes}.`,
    );
  }
}

// The widths of the variants of a photo whose original is `originalWidth`
// wide: the standard ones narrower than it, and the widest one or its own
// width, whichever is narrower, each listed once. No variant is wider than the
// original.
export function photoVariantWidths(originalWidth: number) {
  const widest = standardWidths[standardWidths.length - 1];
  return [
    ...new Set([
      ...standardWidths.filter((width) => width < originalWidth),
      Math.min(originalWidth, widest),
    ]),
  ];
}
