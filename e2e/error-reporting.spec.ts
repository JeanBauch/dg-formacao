import type { Browser, Page } from "@playwright/test";
import { envelopePath, itemsIn } from "../src/test/sentry-envelope";
import {
  baseUrl,
  databaseDownUrl,
  e2eEnvironment,
} from "./support/environment";
import { holderState } from "./support/holder-state";
import { type SentEvent, startFakeSentryServer } from "./support/sentry-server";
import { expect, test } from "./support/test";

// Seam 5 (B4.4): the browser's error reporting, in the production build, with
// the DSN the build wrote in the page pointed at a local fake server. The build
// takes it from SENTRY_DSN, which only the E2E's build step sets, as
// http://<a fictitious key>@localhost:<port>/1. The fake server listens on a
// fixed port, so the tests of this file run one at a time, in one worker.
test.describe.configure({ mode: "serial" });

let server: Awaited<ReturnType<typeof startFakeSentryServer>>;
// Where the SDK posts what it sends, as the DSN names it.
let envelopeUrl: string;

// The DSN the build wrote in the page: one of this machine only, so no event
// of the tests ever leaves it.
//
// A page of its own, apart from the common test's watch over the policy's
// violations (C5.6): it only reads the DSN of the home, whose policy the other
// tests of the suite already watch.
async function dsnOfTheBuild(browser: Browser) {
  const page = await browser.newPage();
  try {
    await page.goto(`${baseUrl}/`);
    const dsn = await page
      .locator("html")
      .getAttribute("data-error-reporting-dsn");
    if (!dsn) {
      throw new Error(
        "The build names no DSN: run `SENTRY_DSN=http://chaveficticia@localhost:3190/1 pnpm build` again, as the E2E's build step in CI does.",
      );
    }
    const url = new URL(dsn);
    if (url.hostname !== "localhost") {
      throw new Error(
        "The build's DSN is not of localhost: the E2E sends no event out of this machine. Build again with a DSN of localhost.",
      );
    }
    return url;
  } finally {
    await page.close();
  }
}

test.beforeAll(async ({ browser }) => {
  const dsn = await dsnOfTheBuild(browser);
  server = await startFakeSentryServer(Number(dsn.port));
  envelopeUrl = `${dsn.origin}/api${dsn.pathname}/envelope/`;
});

test.afterAll(async () => {
  await server?.close();
});

// The browser sends only errors: no session of the page, no report of the
// SDK's own. Each test answers for what its own page sent, also after its
// last step and on its way out: the check waits for the page to stop sending,
// closes it, and waits again.
test.beforeEach(() => {
  server.otherItems.length = 0;
});

test.afterEach(async ({ page }) => {
  await server.quiet();
  await page.close();
  await server.quiet();
  expect(server.otherItems).toEqual([]);
});

test("a page that sends Sentry something other than an error, after the test's last step, fails that test", async ({
  page,
}) => {
  // The check after the test must fail it.
  test.fail();
  await page.goto("/");

  await page.evaluate((endpoint) => {
    setTimeout(() => {
      void fetch(endpoint, {
        method: "POST",
        body: '{}\n{"type":"session"}\n{}',
        keepalive: true,
      });
    }, 100);
  }, envelopeUrl);
});

// Values made at run time, so none is a literal a leak could match by chance.
const unique = () =>
  `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;

// The events whose failure's message holds this mark.
function eventsMarked(mark: string) {
  return server.events.filter((event) =>
    event.exception?.values?.some((value) => value.value?.includes(mark)),
  );
}

// A script of this address, which throws an Error with this message when it
// runs, added to the page. The browser hides the error of another origin's
// script but when the script is loaded with CORS, as here.
async function throwFromScript(page: Page, url: string, message: string) {
  await page.route(url, (route) =>
    route.fulfill({
      contentType: "text/javascript",
      headers: { "access-control-allow-origin": "*" },
      body: `throw new Error(${JSON.stringify(message)});`,
    }),
  );
  await page.evaluate(
    (src) =>
      new Promise<void>((resolve) => {
        const script = document.createElement("script");
        script.src = src;
        script.crossOrigin = "anonymous";
        script.onload = () => resolve();
        script.onerror = () => resolve();
        document.head.append(script);
      }),
    url,
  );
}

// An error of the app's own origin with this mark, and the event it sends,
// once the fake server has it: what the browser sent before it has arrived
// too, as the SDK sends its events in order.
async function sentOwnError(page: Page, mark: string) {
  await throwFromScript(
    page,
    `${new URL(page.url()).origin}/e2e-erro-${unique()}.js`,
    `falha de controle ${mark}`,
  );
  await expect.poll(() => eventsMarked(mark)).toHaveLength(1);
  return eventsMarked(mark)[0];
}

test("an error of the app's own script reaches Sentry with the release and the environment, without the e-mail, the IP addresses or the page's query", async ({
  page,
}) => {
  const email = `pessoa.${unique()}@exemplo.test`;
  const token = unique();
  const mark = unique();
  await page.goto(`/?token=${token}`);

  await throwFromScript(
    page,
    `${new URL(page.url()).origin}/e2e-erro-${mark}.js`,
    `falha para ${email} de 203.0.113.9 e de 2001:db8::7 ${mark}`,
  );

  await expect.poll(() => eventsMarked(mark)).toHaveLength(1);
  const [event]: SentEvent[] = eventsMarked(mark);
  // The build of a local or ci environment, which has no commit (B4.2).
  expect(event).toMatchObject({
    release: "unversioned",
    environment: e2eEnvironment.APP_ENV,
  });
  expect(event.exception?.values?.at(-1)?.value).toBe(
    `falha para [email] de [ip] e de [ip] ${mark}`,
  );
  const sent = JSON.stringify(event);
  expect(sent).not.toContain(email);
  expect(sent).not.toContain(token);
});

// A send at the page's load would leave before the control error's: the SDK
// sends in order.
test("a page with no error sends nothing to Sentry", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (envelopePath.test(new URL(request.url()).pathname)) {
      sent.push(request.postData() ?? "");
    }
  });
  await page.goto("/");

  await sentOwnError(page, unique());

  expect(sent.flatMap((body) => itemsIn(body)).map(({ type }) => type)).toEqual(
    ["event"],
  );
});

// These two load a script of another site on purpose, to prove the filter
// that keeps its error from Sentry. The policy now bars that script before it
// runs (C5.5), so only they run with the policy off in the browser (C5.4); the
// other tests of the file keep it on, and their error reports go to the fake
// server, which connect-src lets through.
test.describe("a script of another site, with the policy off in the browser", () => {
  test.use({ bypassCSP: true });

  test("an error of another site's script does not reach Sentry", async ({
    page,
  }) => {
    const mark = unique();
    await page.goto("/");

    await throwFromScript(
      page,
      `http://outro-site.test/erro-${mark}.js`,
      `falha de outro site ${mark}`,
    );
    await sentOwnError(page, unique());

    expect(eventsMarked(mark)).toEqual([]);
  });

  // The browser hides the message of an error of another origin's script loaded
  // without CORS: it says only "Script error.", which tells nothing.
  test('a "Script error." does not reach Sentry', async ({ page }) => {
    await page.goto("/");
    const url = `http://outro-site.test/erro-${unique()}.js`;
    await page.route(url, (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: 'throw new Error("falha escondida");',
      }),
    );

    await page.addScriptTag({ url });
    await sentOwnError(page, unique());

    expect(
      server.events.filter((event) =>
        JSON.stringify(event).includes("Script error"),
      ),
    ).toEqual([]);
  });
});

// The third server of the build has its database out of reach: a private
// page's error page shows an error thrown on the server, of which the browser
// has only a placeholder with its digest. The server's instrumentation sends
// it; the browser does not send it again (D8 of #71).
test.describe("signed in as a holder", () => {
  test.use({ storageState: holderState });

  test("an error thrown on the server, shown by the error page, is not sent again by the browser", async ({
    page,
  }) => {
    const before = server.events.length;
    await page.goto(`${databaseDownUrl}/conta`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Não foi possível abrir esta página",
    );

    const control = await sentOwnError(page, unique());

    // Other tests' pages run meanwhile, on other servers.
    expect(
      server.events
        .slice(before)
        .filter((event) => event.request?.url?.startsWith(databaseDownUrl)),
    ).toEqual([control]);
  });
});
