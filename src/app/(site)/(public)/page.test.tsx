import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import Home from "./page";

afterEach(cleanup);

// C3.7: the provisional home, which the spec D replaces. Its page is a title, a
// phrase and the links to Quem Somos and Nossa Fé.
test("the home page has a title, a phrase and the links to Quem Somos and Nossa Fé", () => {
  render(<Home />);

  expect(
    screen.getByRole("heading", { level: 1, name: "DG Formação" }),
  ).toBeDefined();
  expect(
    screen.getByText(
      "Formação bíblica sólida e discipulado prático para uma fé vivida todos os dias.",
    ),
  ).toBeDefined();
  expect(
    screen.getByRole("link", { name: "Quem Somos" }).getAttribute("href"),
  ).toBe("/quem-somos");
  expect(
    screen.getByRole("link", { name: "Nossa Fé" }).getAttribute("href"),
  ).toBe("/nossa-fe");
});

// C1.3: the create-next-app images left the project, and with them its links
// to other sites.
test("the home page shows no image and no link to another site", () => {
  const { container } = render(<Home />);

  expect(container.querySelectorAll("img, svg")).toHaveLength(0);
  expect(
    screen
      .getAllByRole("link")
      .filter((link) => !link.getAttribute("href")?.startsWith("/")),
  ).toEqual([]);
});
