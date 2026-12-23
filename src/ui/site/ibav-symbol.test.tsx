// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { IbavSymbol } from "./ibav-symbol";

// The symbol is the app's own inline SVG, the same drawing as the favicon
// (src/app/icon.svg): no request, so `img-src 'self'` has nothing to allow. The
// path data of the file is the source of truth; whitespace is the only thing a
// copy may change.
const pathsOf = (svg: string) =>
  [...svg.matchAll(/\bd="([^"]*)"/g)].map(([, data]) =>
    data.replaceAll(/\s+/g, " ").trim(),
  );

const icon = readFileSync(resolve(import.meta.dirname, "../../app/icon.svg"), {
  encoding: "utf8",
});

test("draws the paths of the favicon, in the logo's red", () => {
  const markup = renderToStaticMarkup(<IbavSymbol />);

  expect(pathsOf(icon)).toHaveLength(2);
  expect(pathsOf(markup)).toEqual(pathsOf(icon));
  expect(markup).toContain('fill="#E52427"');
});

test("is decorative: the brand's text names the link", () => {
  const markup = renderToStaticMarkup(<IbavSymbol className="size-9" />);

  expect(markup).toContain('aria-hidden="true"');
  expect(markup).toContain('class="size-9"');
});
