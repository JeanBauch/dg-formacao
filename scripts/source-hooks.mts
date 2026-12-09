// The module hooks of the scripts that load the app's own source, such as the
// seed and the bootstrap of the first admin. They run as plain Node scripts,
// outside Next.js, and the app's source imports each other by the `@/` alias
// and without extensions, which Node does not resolve, so these hooks do it.
// They also give the modules a script stands in for something else, such as
// `server-only`, which Next.js enforces at build time.
import { registerHooks } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const sourceUrl = `${pathToFileURL(resolve(import.meta.dirname, "../src")).href}/`;

// What Node answers to a file or a folder named without its extension.
const notFound = ["ERR_MODULE_NOT_FOUND", "ERR_UNSUPPORTED_DIR_IMPORT"];

// From now on, this process resolves the app's modules as TypeScript does,
// each module named in `replacements` as the module it maps to.
export function registerSourceHooks(replacements: Record<string, string>) {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      // Next.js has no exports map, so Node names its entry points by their
      // file, as `next/server.js`; the app's source names them as Next.js
      // resolves them, as `next/server`.
      const wanted =
        replacements[specifier] ??
        (/^next\/[\w-]+$/.test(specifier) ? `${specifier}.js` : specifier);
      const path = wanted.startsWith("@/")
        ? new URL(wanted.slice(2), sourceUrl).href
        : wanted;
      // A package resolves as it always does.
      if (!path.startsWith("file:") && !path.startsWith(".")) {
        return nextResolve(path, context);
      }
      // A file of the app, named as TypeScript does: with no extension, or as
      // a folder with an index.
      let notFoundAsNamed: unknown;
      for (const candidate of [path, `${path}.ts`, `${path}/index.ts`]) {
        try {
          const resolved = nextResolve(candidate, context);
          // Said outright, so Node strips the types at once, instead of first
          // trying the file as CommonJS, as the package.json without a `type`
          // would have it do (and warn).
          return resolved.url.endsWith(".ts")
            ? { ...resolved, format: "module-typescript" }
            : resolved;
        } catch (error) {
          if (!notFound.includes((error as { code?: string }).code ?? "")) {
            throw error;
          }
          notFoundAsNamed ??= error;
        }
      }
      throw notFoundAsNamed;
    },
  });
}
