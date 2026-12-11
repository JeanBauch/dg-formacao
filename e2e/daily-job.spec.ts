import { e2eCronSecret } from "./support/environment";
import { expect, test } from "./support/test";

// Seam 5 (B4.11): the daily job's route on the production server, as Vercel's
// cron calls it, with GET and `Authorization: Bearer <secret>`. A refused call
// is a 401, never a redirect to the sign-in: the cron follows no redirect.
const path = "/api/jobs/daily";

test.describe("the daily job's route (B4.11)", () => {
  test("without the Authorization header, answers 401", async ({ request }) => {
    const response = await request.get(path, { maxRedirects: 0 });

    expect(response.status()).toBe(401);
    expect(response.headers()["www-authenticate"]).toBe("Bearer");
  });

  for (const [name, authorization] of [
    [
      "a wrong Bearer of the same length",
      `Bearer ${"y".repeat(e2eCronSecret.length)}`,
    ],
    ["a Bearer of another length", `Bearer ${e2eCronSecret}x`],
  ]) {
    test(`with ${name}, answers 401`, async ({ request }) => {
      const response = await request.get(path, {
        headers: { authorization },
        maxRedirects: 0,
      });

      expect(response.status()).toBe(401);
    });
  }

  test("with the right Bearer, answers 200 with what each cleanup deleted", async ({
    request,
  }) => {
    const response = await request.get(path, {
      headers: { authorization: `Bearer ${e2eCronSecret}` },
      maxRedirects: 0,
    });

    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({
      usersWithoutHolderProfile: expect.any(Number),
      expiredRateLimitRows: expect.any(Number),
      securityEvents: expect.any(Number),
    });
  });
});
