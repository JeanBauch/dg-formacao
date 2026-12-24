import type { Metadata } from "next";
import type { ReactNode } from "react";
import { MainContent } from "@/ui/site/main-content";

// The sign-in and sign-up pages stay out of the search index (skill seo). The
// two-panel screens have no footer (C3.5), as in the prototype.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <MainContent className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-12">
      {children}
    </MainContent>
  );
}
