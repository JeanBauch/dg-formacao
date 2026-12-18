import { describe, expect, test } from "vitest";
import { cn } from "@/ui/primitives/utils";

// cn merges classes as tailwind-merge does, knowing the theme's own tokens
// (TOKENS.md): a type token is a font size, not a text colour, so the two
// never cancel each other.
describe("cn with the theme's tokens", () => {
  test("a type token keeps the text colour beside it", () => {
    expect(
      cn("text-sm bg-primary text-primary-foreground", "text-label-md"),
    ).toBe("bg-primary text-primary-foreground text-label-md");
    expect(
      cn("text-headline-sm text-foreground", "text-muted-foreground"),
    ).toBe("text-headline-sm text-muted-foreground");
  });

  test("a type token and a plain size conflict, and the last one wins", () => {
    expect(cn("text-sm", "text-label-md")).toBe("text-label-md");
    expect(cn("text-label-md", "text-sm")).toBe("text-sm");
    expect(cn("text-body-md", "text-headline-lg")).toBe("text-headline-lg");
  });

  test("the card's hover shadow is a shadow, not a shadow colour", () => {
    expect(cn("shadow-sm", "shadow-card-hover")).toBe("shadow-card-hover");
    expect(cn("shadow-card-hover", "shadow-primary")).toBe(
      "shadow-card-hover shadow-primary",
    );
  });

  test("the content's width is a maximum width", () => {
    expect(cn("max-w-3xl", "max-w-content")).toBe("max-w-content");
  });
});
