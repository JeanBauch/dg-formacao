import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { RequestConfirmationForm } from "@/ui/auth/request-confirmation-form";
import { texts } from "@/ui/auth/texts";

export const metadata: Metadata = { title: texts.confirmEmail.title };

// Written out, not taken from Next's generated `PageProps`: the lint runs on a
// checkout where that type does not exist yet.
type SearchParams = Promise<{
  confirmado?: string | string[];
  error?: string | string[];
}>;

// "Confirmar e-mail" (/confirmar-email), where a confirmation link takes its
// person. The title is in the static shell, and what the address says streams
// in once read.
export default function ConfirmEmailPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <>
      <h1 className="text-2xl font-semibold">{texts.confirmEmail.title}</h1>
      <Suspense
        fallback={<p className="min-h-48">{texts.confirmEmail.loading}</p>}
      >
        <Confirmation searchParams={searchParams} />
      </Suspense>
    </>
  );
}

// With an `error`, the link was refused, as one that expired or was already
// used, and the way is another one (A3.2). With the mark a good link brings,
// the e-mail is confirmed. By its address alone, the page only offers a link.
async function Confirmation({ searchParams }: { searchParams: SearchParams }) {
  const { confirmado, error } = await searchParams;
  if (error === undefined && confirmado !== undefined) {
    return (
      <>
        <p>{texts.confirmEmail.confirmed}</p>
        <p>
          {/* A private page goes through the edge, so its link is not
              prefetched (NF-C5). */}
          <Link href="/conta" prefetch={false} className="underline">
            {texts.confirmEmail.userPageLink}
          </Link>
        </p>
      </>
    );
  }
  return (
    <>
      {error === undefined ? (
        <p>{texts.confirmEmail.prompt}</p>
      ) : (
        <p role="alert">{texts.confirmEmail.deadLink}</p>
      )}
      <RequestConfirmationForm />
    </>
  );
}
