import {
  photoSize,
  photoSrcSet,
  photoWidths,
  photoLoader,
  type PhotoId,
} from "@/domain/photos/photo-loader";
import { cn } from "@/ui/primitives/utils";

type PhotoProps = {
  id: PhotoId;
  // What the photo shows, or an empty text for a decorative one (1.1.1).
  alt: string;
  // How wide the photo is on screen, per breakpoint: the browser picks the
  // variant from it.
  sizes: string;
  // The photo takes the size its parent gives it, as a hero or the login panel
  // does; with no `fill`, the frame has the photo's own proportion.
  fill?: boolean;
  // The first photo of a screen is `eager`, with `fetchPriority="high"`; the
  // others load lazily.
  loading?: "lazy" | "eager";
  fetchPriority?: "high" | "low" | "auto";
  className?: string;
};

// The width of the variant the image's own `src` points at, for a browser that
// ignores `srcset`.
const defaultWidth = 960;

// A photo of the site (C2.2, C2.3, C2.4): the variants come from the photos' own
// loader, the AVIF first and the WebP as the fallback, and the frame has the
// photo's final size and the `muted` token's colour before it loads. No blurred
// placeholder: the CSP's img-src allows no `data:` address.
export function Photo({
  id,
  alt,
  sizes,
  fill = false,
  loading = "lazy",
  fetchPriority,
  className,
}: PhotoProps) {
  const { width, height } = photoSize(id);
  const widths = photoWidths(id);
  // The manifest lists at least one width for every photo, so `at(-1)` is a width.
  const fallbackWidth = widths.includes(defaultWidth)
    ? defaultWidth
    : widths.at(-1)!;

  return (
    <div
      className={cn(
        "relative overflow-hidden bg-muted",
        fill && "h-full w-full",
        className,
      )}
      style={fill ? undefined : { aspectRatio: `${width} / ${height}` }}
    >
      {/* `display: contents`: the image sizes itself against the frame. */}
      <picture className="contents">
        <source
          type="image/avif"
          srcSet={photoSrcSet(`${id}.avif`)}
          sizes={sizes}
        />
        {/* The WebP is the image itself: a browser without AVIF falls back to it. */}
        <img
          src={photoLoader({ src: `${id}.webp`, width: fallbackWidth })}
          srcSet={photoSrcSet(`${id}.webp`)}
          sizes={sizes}
          width={width}
          height={height}
          alt={alt}
          loading={loading}
          fetchPriority={fetchPriority}
          decoding="async"
          className="block h-full w-full object-cover"
        />
      </picture>
    </div>
  );
}
