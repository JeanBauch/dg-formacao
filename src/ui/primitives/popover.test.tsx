import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { PopoverTitle } from "@/ui/primitives/popover";

// The title of a popover is a heading, so a panel opened as a modal dialog
// can take its name from it.
test("a popover's title is a heading of level 2", () => {
  render(<PopoverTitle>Menu</PopoverTitle>);

  expect(screen.getByRole("heading", { level: 2, name: "Menu" })).toBeDefined();
});
