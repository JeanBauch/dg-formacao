import type { Metadata } from "next";
import { Epilogue, Plus_Jakarta_Sans } from "next/font/google";
import { appRelease } from "@/domain/config/env";
import { env } from "@/env";
import "./globals.css";

// Both are variable fonts, so neither takes a weight. next/font fetches the
// files at build time and the app serves them: the browser never calls Google
// (RPV-15). The theme maps font-display and font-sans to these variables.
const epilogue = Epilogue({
  variable: "--font-epilogue",
  subsets: ["latin"],
});

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta-sans",
  subsets: ["latin"],
});

// A default <Link> prefetches the static shell of its page alone (NF-C5): the
// session the header reads, and whatever else a page reads from the request,
// wait for the navigation, so a prefetch runs no function and reads no
// session. The links to the private pages are not prefetched at all, as their
// prefetch would still go through the edge (the repository's test, "the links
// to the private pages", finds one that is). No <Link> asks for a full
// prefetch (`prefetch={true}`), which would render on the server again.
export const ensureStatic = "shell";

export const metadata: Metadata = {
  title: { template: "%s · DG Formação", default: "DG Formação" },
};

// What the browser's error reporting starts with (B4.4): the project, the
// release and the environment, read in the browser from the root element. The
// release stays in the page, out of the bundled scripts, and no NEXT_PUBLIC_
// variable is needed. Without a DSN, the page names none, and the browser
// sends nothing. These values are fixed at build time, in the prerendered
// shell: a build without the DSN reports nothing from the browser, whatever
// the server has when it runs (D3 of #71).
const errorReporting = env.SENTRY_DSN
  ? {
      "data-error-reporting-dsn": env.SENTRY_DSN,
      "data-error-reporting-release": appRelease(env),
      "data-error-reporting-environment": env.APP_ENV,
    }
  : {};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="pt-BR"
      className={`${epilogue.variable} ${plusJakartaSans.variable} h-full antialiased`}
      {...errorReporting}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
