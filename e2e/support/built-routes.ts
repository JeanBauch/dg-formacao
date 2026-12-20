import { readFileSync } from "node:fs";

// The routes the last build generated, read from the manifest it writes, so a
// page or an API route a later ticket adds joins the tests that walk them
// (C5.3) with no list written by hand.
// The path is from the repository's root, where the run starts.
const manifest = ".next/app-path-routes-manifest.json";

// A route with a parameter needs an address a test can ask for: the address
// is the example's, and a route with a parameter and no example fails its test
// by name, so the one who adds the route declares one.
export const routeExamples: Record<string, string> = {
  "/api/auth/[...all]": "/api/auth/get-session",
};

// Pages Next generates for itself, which no address reaches.
const notReachable = ["/_global-error", "/_not-found"];

export type BuiltRoute = {
  // The route as the build names it, with its parameters.
  route: string;
  // A page (`/page`), or a route handler or a metadata file (`/route`).
  kind: "page" | "route";
  // The address to ask for, or undefined for a route with a parameter that has
  // no example in routeExamples.
  address: string | undefined;
};

export function routesOfTheBuild(): BuiltRoute[] {
  const routes = JSON.parse(readFileSync(manifest, "utf8")) as Record<
    string,
    string
  >;
  return Object.entries(routes)
    .filter(([, route]) => !notReachable.includes(route))
    .map(([key, route]) => ({
      route,
      kind: key.endsWith("/page") ? ("page" as const) : ("route" as const),
      address: route.includes("[") ? routeExamples[route] : route,
    }));
}
