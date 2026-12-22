import { siteConfiguration } from "@/domain/config/site";
import manifest from "./photo-manifest.json";

// The photos of the site and where their variants are (C2.2, C2.3). The
// manifest is written by `pnpm photos:generate`; this module reads only it, so
// an address comes out only for a variant that exists.
export type PhotoId = keyof typeof manifest;
export type PhotoFormat = "avif" | "webp";
// What the loader takes as `src`: a photo and the format of the variant.
export type PhotoVariant = `${PhotoId}.${PhotoFormat}`;

type Entry = {
  width: number;
  height: number;
  variants: Record<PhotoFormat, Record<string, string>>;
};
const photos: Record<string, Entry> = manifest;

function isFormat(format: string): format is PhotoFormat {
  return format === "avif" || format === "webp";
}

// The photo and the format a `src` names, or the reason it names none.
function parse(src: string) {
  const dot = src.lastIndexOf(".");
  const id = src.slice(0, dot);
  const format = src.slice(dot + 1);
  if (dot < 1 || !isFormat(format)) {
    throw new Error(
      `"${src}" is not a photo of the site: expected "<photo>.<avif|webp>".`,
    );
  }
  const photo = photos[id];
  if (!photo) throw new Error(`The site has no photo "${id}".`);
  return { id, format, photo };
}

// The address of the variant of `src` that is exactly `width` wide. A width the
// photo has no variant of throws: an address that would answer 404 is never
// returned. The default export is the loader the build's configuration points
// at, so an `<Image>` of next/image, which would use the host's optimization,
// fails here instead.
export function photoLoader({ src, width }: { src: string; width: number }) {
  const { id, format, photo } = parse(src);
  const name = photo.variants[format][width];
  if (!name) {
    throw new Error(
      `The photo "${id}" has no ${format} variant of ${width} px: it has ${Object.keys(photo.variants[format]).join(", ")}.`,
    );
  }
  return `${siteConfiguration.photosBaseUrl}/${name}`;
}

export default photoLoader;

// The widths of the variants of a photo, widest last.
export function photoWidths(id: PhotoId) {
  return Object.keys(photos[id].variants.webp)
    .map(Number)
    .sort((a, b) => a - b);
}

// The `srcset` of a photo in one format: one candidate per width the photo has,
// each with the address the loader gives.
export function photoSrcSet(src: PhotoVariant) {
  const { id } = parse(src);
  return photoWidths(id as PhotoId)
    .map((width) => `${photoLoader({ src, width })} ${width}w`)
    .join(", ");
}

// The original's size, which gives the frame its proportion.
export function photoSize(id: PhotoId) {
  const { width, height } = photos[id];
  return { width, height };
}
