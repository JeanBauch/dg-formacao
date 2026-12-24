import { cn } from "@/ui/primitives/utils";
import { focusRing } from "./focus";
import { mainContentId } from "./main-content";
import { texts } from "./texts";

// The first stop of the keyboard (WCAG 2.4.1): out of sight until it has the
// focus, and then over the page's corner. It leads to the main content.
export function SkipLink() {
  return (
    <a
      href={`#${mainContentId}`}
      className={cn(
        "sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-lg focus:bg-background focus:px-4 focus:py-2 focus:text-label-md focus:text-foreground",
        focusRing,
      )}
    >
      {texts.skipLink}
    </a>
  );
}
