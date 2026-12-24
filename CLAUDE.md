# DG Formação

## Framework rules

Claude Code reads this file instead of AGENTS.md, so the Next.js agent rules are imported here:
@AGENTS.md

## Commands

- Install: `pnpm install`
- Dev server: `pnpm dev`
- One test file: `pnpm vitest run path/to/file.test.ts`
- Tests related to changed files: `pnpm vitest related --run <files>`
- Typecheck: `pnpm typecheck` · Lint: `pnpm lint` · Unit: `pnpm test` · E2E: `pnpm test:e2e`
- Photos: after you replace or add an original in `assets/photos/`, run `pnpm photos:generate` (it rebuilds the AVIF and WebP variants in `public/photos/` and the manifest) and commit the result.
- Local services: the database tests need the local Postgres; start it with `pnpm db:up` (Docker must be running).
- Development database, in this order: `pnpm db:up` · `pnpm db:roles part-1` · `pnpm db:migrate` · `pnpm db:roles part-2` · `pnpm db:seed`.
- `pnpm test:e2e` needs the local Postgres (`pnpm db:up`) and a `pnpm build` of the current code, made with the variables of CI's build step exported: `APP_ENV=local` (`ci` if `CI` is set in your shell), `SIGNUP_ENABLED=true`, `DATABASE_URL=postgresql://dg_app:dg_app@localhost:5432/dg_formacao_e2e`, `MAILER_ADAPTER=file` and `SENTRY_DSN=http://chaveficticia@localhost:3190/1`. The E2E serves the last build, even a stale one, and the build's `APP_ENV` must equal the servers' (`ci` when `CI` is set, `local` otherwise, in `e2e/support/environment.ts`): otherwise the browser-reporting test fails on the environment.
- The E2E runs on three engines: install them with `pnpm exec playwright install chromium firefox webkit`, and again after a change of the Playwright version. A test marked `threeEngines` (`e2e/support/test.ts`) runs on all three, the rest on Chromium only.
- Decided for R1 and not in the code yet (#135, C9.7): once its ticket lands, the build for the E2E also exports `SEARCH_INDEXING_ENABLED=true`.
- `pnpm build` needs the required configuration variables, from `.env.local` or exported in the shell.
- Like the database tests, `pnpm test:e2e` never runs at the same time as another test run: its setup alters the roles, which belong to the whole Postgres instance.

## Workflow rules

- Specs and tickets live in GitHub Issues (labels `type:spec`, `type:ticket`); see `docs/agents/issue-tracker.md`. Never put file paths or code of the implementation in them; text quoted from a spec or the requirements stays as written.
- A spec gets `ready-for-agent` only after the gap review (F3) closes with no open questions; publish it with `needs-triage` until then.
- One ticket, one branch, one PR: `feat/<ticket#>-<slug>` from `main`, commits `feat(#<ticket>)` / `fix(#<ticket>)`. `/ship-ticket` runs the whole cycle; tickets labelled `model:opus` are implemented with Opus.
- Never push to `main`, never merge PRs, never edit `.env*` except `.env.example` (variable names and placeholder values only). Lockfiles change only through `pnpm add`/`pnpm remove`, never by hand. The human merges.
- A choice the spec and ADRs don't settle: hard to reverse → comment `NEEDS-DECISION: ...` on the ticket and stop; easy to reverse → pick the simplest option and comment `ASSUMPTION: ...`.
- "Done" means evidence: the exact command you ran and its output.
- Review with the built-in `/code-review` and `/mattpocock-skills:code-review` (Standards and Spec axes); every finding gets a verdict: fix, accept or reject.
- Dependabot PRs: the human reviews and merges them, outside `/ship-ticket`; a major update, or any Better Auth update, goes through an agent session first. The procedure is in `docs/agents/dependabot.md`.
- Language: issues, PRs, ADRs and `GLOSSARY.md` in Brazilian Portuguese; code, identifiers and commit messages in English.

## Gotchas

- Multi-line edits: use Edit/Write, not line-number `sed`/`head` splicing. Splicing misplaces code, and the format hook only fires on Edit/Write.
- Never pipe a check into another command before `&&` (`pnpm format:check | tail -3 && git commit`): the pipe hides the failing exit code.
- Long text for a command (a script, a PR or issue body): write it to a file with Write, then pass the file (`--body-file`, `node <file>.mjs`). Heredocs break on quotes and backticks.
- Git Bash on Windows turns a `rev:path` argument into a path: prefix `MSYS_NO_PATHCONV=1` when you read a file from another revision (`MSYS_NO_PATHCONV=1 git show main:src/a.ts`).
- In a step that publishes (push, PR, comment), run one command per call: with `;` or `&&` in one call, a later command can run after an earlier one failed. Never edit published text with `sed`; use `gh pr edit --body-file`.
- Never run the database suite (`pnpm test`) in the background: there is a single test database, and the verify-gate hook runs tests too.
- A module with a zod schema that the browser loads imports `@/domain/zod-jitless` first, before it creates the schema: zod 4 tests whether eval is allowed with `new Function`, the CSP blocks it, and the E2E fails the screen on that violation (`src/domain/zod-jitless.ts` has the reason). The module also joins `modulesWithSchemasTheBrowserLoads` in `src/domain/zod-jitless.test.ts`, the test that proves the import.
- Every E2E file imports `test` from `e2e/support/test.ts`, never from `@playwright/test`: that test's `context` listens to the CSP violations.
- Open a context or page with `browser.newContext` or `browser.newPage` only in a file of `apartFromTheCommonTest` in `src/domain/config/repository-files.test.ts` (three today), with a comment at the call saying why; a new one joins that list.
- A Next.js upgrade reminder in the output of `next dev` or `next build` becomes a note in the session report and a PR of its own, never an upgrade inside a ticket.
- `pnpm build` without `BETTER_AUTH_SECRET` prints Better Auth's default-secret warning, because the build loads each route's module, and with them the auth module. It is expected in the build. At runtime, under `NODE_ENV=production`, Better Auth refuses to sign without the secret (see the `Dockerfile`).

<!-- Filled by /retro: only things Claude got wrong twice. -->

## Pointers

- Domain terms: `GLOSSARY.md` · Decisions: `docs/adr/` · Review standards: `CODING_STANDARDS.md`

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues (`gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-label vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
