import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { Popover, PopoverContent, PopoverTitle } from "@/ui/primitives/popover";

afterEach(cleanup);

function renderOpenPopover() {
  render(
    <Popover open>
      <PopoverContent>
        <PopoverTitle>Menu</PopoverTitle>
        <a href="/cursos">Cursos</a>
      </PopoverContent>
    </Popover>,
  );
}

// A panel opened as a dialog, as the modal menu panel, takes its accessible
// name from the popover's title.
test("an open popover is a dialog named by its title", () => {
  renderOpenPopover();

  expect(screen.getByRole("dialog", { name: "Menu" })).toBeDefined();
});

test("a popover's title is a heading of level 2, in the body font", () => {
  renderOpenPopover();

  const title = screen.getByRole("heading", { level: 2, name: "Menu" });
  expect(title.classList.contains("font-sans")).toBe(true);
});
