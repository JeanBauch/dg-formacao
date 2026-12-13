import { databaseDownUrl, e2eEnvironment } from "./support/environment";
import { expect, test } from "./support/test";

// Seam 5 (B3.1): the health check on the production server, without a session,
// as the monitor and the pipeline call it.
const path = "/api/health";

test.describe("the health check (B3.1)", () => {
  test("with the database answering, answers 200 with the environment and the release, not cached, in less than 1 s", async ({
    request,
  }) => {
    const startedAt = Date.now();
    const response = await request.get(path, { maxRedirects: 0 });
    const elapsed = Date.now() - startedAt;

    expect(response.status()).toBe(200);
    // The build of a local or ci environment has no commit.
    expect(await response.json()).toEqual({
      environment: e2eEnvironment.APP_ENV,
      release: "unversioned",
    });
    expect(response.headers()["cache-control"]).toBe("no-store");
    // NF-B2: the p99 of RNF-PER-01, as a loose absolute limit.
    expect(elapsed).toBeLessThan(1000);
  });

  test("with the database out of reach, answers 503 with no detail, not cached", async ({
    request,
  }) => {
    const response = await request.get(`${databaseDownUrl}${path}`, {
      maxRedirects: 0,
    });

    expect(response.status()).toBe(503);
    expect(await response.text()).toBe("");
    expect(response.headers()["cache-control"]).toBe("no-store");
  });
});
