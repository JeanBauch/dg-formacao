import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { capturesFolder } from "./environment";

// What C1.10 asks of every screen: a picture of the whole page at the width of
// the window, in the folder CI uploads with the run, for the person who checks
// the look. Nothing compares it to another picture, and nothing of it is
// committed. The name is the screen's, and the width goes in the file's name:
// `entrar-1280px.png`.
export async function captureScreen(page: Page, name: string) {
  const width = page.viewportSize()?.width;
  if (width === undefined) {
    throw new Error("A capture needs a page with a viewport of its own.");
  }
  await mkdir(capturesFolder, { recursive: true });
  const path = join(capturesFolder, `${name}-${width}px.png`);
  await page.screenshot({ path, fullPage: true });
  return path;
}
