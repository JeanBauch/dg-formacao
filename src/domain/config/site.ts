// The site's own configuration: values that change with the release, versioned
// with the code and read by the app and by the build. No import and no `@/`
// alias, because next.config.ts loads this file by its relative path.
export const siteConfiguration = {
  // Where the photos' variants are served from (C2.3). In R1 it is a path of
  // the app itself; in R4, with the public bucket and the media subdomain, only
  // this value changes.
  photosBaseUrl: "/photos",
} as const;
