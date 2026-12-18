import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import Home from "@/app/page";

test("the home page renders its main heading", () => {
  render(<Home />);

  expect(screen.getByRole("heading", { level: 1 })).toBeDefined();
});

// C1.3: the create-next-app images left the project.
test("the home page shows no image", () => {
  const { container } = render(<Home />);

  expect(container.querySelectorAll("img, svg")).toHaveLength(0);
});
