import { AsyncLocalStorage } from "node:async_hooks";

// A stand-in for Next.js's `after()` and the request it runs in, for code that
// must outlive a response, such as the export's flush. It follows Next.js
// 16.5's own (its AfterContext): a callback registered while the request is
// served waits for the response; then the callbacks run together. One
// registered once they run, as by another callback, starts inside the
// `after()` call itself, before it returns, as Next.js's started queue runs a
// task the moment it is added. The function ends once every callback has
// settled, and a callback's failure, thrown or rejected, is Next.js's to
// report. Outside a request, `after()` throws Next.js's own error.

type ServedRequest = {
  responded: boolean;
  waiting: (() => unknown)[];
  running: Promise<unknown>[];
};

const requestScope = new AsyncLocalStorage<ServedRequest>();

// A callback started now, its failure a rejection, as Next.js's async task
// wrapper makes it.
async function started(callback: () => unknown) {
  await callback();
}

export function fakeAfter(callback: () => unknown) {
  const request = requestScope.getStore();
  if (!request) {
    throw new Error(
      "`after` was called outside a request scope. Read more: https://nextjs.org/docs/messages/next-dynamic-api-wrong-context",
    );
  }
  // As in Next.js, the callback runs in the context it was registered in.
  const bound = AsyncLocalStorage.bind(callback);
  if (request.responded) request.running.push(started(bound));
  else request.waiting.push(bound);
}

// Serves a request with this handler, then runs its after() callbacks, and
// resolves when the function would end. A callback's failure is Next.js's to
// report, not the request's, so it ends the function like a success.
export async function serveRequest(handle: () => unknown) {
  const request: ServedRequest = {
    responded: false,
    waiting: [],
    running: [],
  };
  await requestScope.run(request, async () => {
    await handle();
  });
  request.responded = true;
  request.running.push(
    ...request.waiting.map((callback) => Promise.resolve().then(callback)),
  );
  let settled = 0;
  while (settled < request.running.length) {
    const pending = request.running.slice(settled);
    settled = request.running.length;
    await Promise.allSettled(pending);
  }
}
