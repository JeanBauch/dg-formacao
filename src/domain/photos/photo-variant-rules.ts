// The rules of the photos' variants (C2.2, NF-C3), with no import: the script
// that makes the variants loads this file by its relative path, with no `@/`
// alias.

// Provisional values of the spec C: the widths of a photo's variants, and the
// largest a variant may be. Changing one is changing this file and running
// `pnpm photos:generate`.
const standardWidths = [480, 960, 1376];

export const maximumPhotoVariantBytes = 300 * 1024;

// The widths of the variants of a photo whose original is `originalWidth`
// wide: the standard ones narrower than it, and its own width when that is
// narrower than the widest one. No variant is wider than the original.
export function photoVariantWidths(originalWidth: number) {
  const widest = standardWidths[standardWidths.length - 1];
  return [
    ...standardWidths.filter((width) => width < originalWidth),
    Math.min(originalWidth, widest),
  ];
}
