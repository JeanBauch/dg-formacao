// The database of the Docker image's smoke test (B3.10): dg_formacao_smoke of
// the local Postgres or of the CI's service, dropped and created again, with
// part 1 of the roles script, every migration and part 2.
//
//   node scripts/smoke-database.mts
//
// From the repository's root. It takes no URL from the environment: the one it
// sets up is fixed and on this machine, so it never reaches another database.
import { registerSourceHooks } from "./source-hooks.mts";

registerSourceHooks({});
const { setUpDatabase } = await import("@/test/db/setup");
const { smokeDatabase } = await import("@/test/db/test-database");

await setUpDatabase(smokeDatabase);
console.log(`The database ${smokeDatabase.name} is ready for the smoke test.`);
