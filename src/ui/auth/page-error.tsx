"use client";

import { texts } from "./texts";

// What a page shows when it fails to render, as when the database drops a
// connection while the session gate reads the session, or while "Redefinir
// senha" reads its link: what happened, in pt-BR, and a button that tries
// again. `retry` asks the server for the page anew and renders it again. The
// server has already logged the error.
export function PageError({ retry }: { retry: () => void }) {
  return (
    <>
      <h1 className="text-2xl font-semibold">{texts.pageError.title}</h1>
      <p role="alert">{texts.pageError.message}</p>
      <button
        type="button"
        onClick={() => retry()}
        className="self-start rounded border border-current px-3 py-1 focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        {texts.pageError.retry}
      </button>
    </>
  );
}
