---
name: ship-ticket
description: "Ship one ticket end to end: branch, implement, review, PR, green CI. Stops before the merge. Usage: /ship-ticket [ticket#]"
disable-model-invocation: true
---

Ship one ticket from `main` to a PR with green CI. The human merges. You orchestrate: the `implementer` subagent writes the code, and you verify, review and publish.

Everything a human reads (issue comments, PR body, your final report) is in Brazilian Portuguese.

## 1. Select the ticket

- With an argument, use that ticket.
- Without one, find the open `type:ticket` issues whose `blockedBy` are all closed (`gh issue list --label type:ticket --state open`, then `gh issue view <n> --json title,labels,parent,blockedBy`). Propose the lowest-numbered one and wait for the human to confirm.

Done when one ticket number is confirmed.

## 2. Preflight

Check each of these. If any fails, stop and say which one:

- `git status --porcelain` is empty.
- `git switch main` and `git pull --ff-only` succeed.
- `node .claude/scripts/ticket-state.mjs preflight <n>` prints `ok` on every line: the ticket is open and labelled `type:ticket`, every `blockedBy` issue is closed, and its parent spec has `ready-for-agent`. Read the ticket's state through this script, not through a hand-written `jq`.
- The local services the tests need are up: if the project's `CLAUDE.md` lists a command that starts them (a database container, for example), run it and check that it succeeds. If it fails because the Docker engine is not running, stop and ask the human to open Docker Desktop; do not hunt for the executable.

Note the `model:` line the script prints: `opus` means the ticket has the `model:opus` label.

## 3. Branch

`git switch -c feat/<n>-<slug>`, where the slug is the ticket title in kebab-case ASCII, at most five words.

## 4. Implement

Call the Agent tool with `subagent_type: "implementer"`. Pass `model: "opus"` when the ticket has `model:opus`; otherwise leave `model` out so the agent's Sonnet default applies. Prompt: `Ticket #<n>, spec #<spec>. Branch feat/<n>-<slug> is checked out.` When the session has a plan the human approved, append it after `Approved plan:`, verbatim with every adjustment the human made: the implementer sees neither this conversation nor a file you wrote elsewhere. Before the call, comment on the ticket each point where that plan departs from the ticket: `Desvio aprovado: <o que muda e por quê>`. `code-review` gets no plan, and the comment keeps the deviation on the ticket.

Read the report's `Status`:

- `needs-decision`: relay the question to the human and stop.
- `stuck`: go to step 7 (escalation).
- `done`: go on.

If the 5-hour usage limit stops the implementer mid-run, wait for the window to reset and resume the same implementer with SendMessage: its uncommitted work is still in the branch, and a new call would start over.

## 5. Verify

Run `pnpm format:check`, `pnpm typecheck`, `pnpm lint` and `pnpm test` yourself, in the CI's order and each on its own, with `CI=true` set as the CI sets it (in Bash: `CI=true pnpm test`). Run the test suite in the foreground, with the shell tool's maximum timeout: a suite that uses the test database can outlast the default 120 s, and a second run on the same database, such as one left in the background, destroys the first. Some tools behave differently under `CI=true` (typescript-eslint, for one), so a run without it does not predict the CI. Typecheck goes before lint because `next typegen` writes the route types the typed lint rules read: in the other order, generated types left on disk by an earlier run pass the lint locally, and the CI's clean checkout fails it. Then run each command in the ticket's verification section that these four do not cover (a build, an E2E run), in the order the ticket gives, and the command of each kind of test that the diff adds or changes even when the section does not list it (a new E2E test means the build and the E2E run). `git log main..HEAD --oneline` must show at least one `feat(#<n>)` commit.

Done when all four, and the ticket's own commands, exit 0. Their output is the PR's evidence.

## 6. Review

Run the Skill tool with `code-review` (args `xhigh main..HEAD`: the target must be a range, since a bare branch name reviews that branch, and `main` has no diff of its own), then with `mattpocock-skills:code-review` (args `main`). Give `mattpocock-skills:code-review` three things in its prompt: the sources of standards (`CODING_STANDARDS.md`, `CLAUDE.md` and the pattern skills the implementer loads); the plan the human approved, when the session has one; and what the PR body will record (the verification output and the red runs), so the Spec axis does not flag as missing what only the PR holds.

Give every finding a verdict:

- **fix**: correctness bugs are always fixed, unless the spec explicitly requires the behaviour. A correctness bug is wrong behaviour of the product: the code does what the spec, or a user, would call wrong. Style, naming, a missing test and a doc that lags the code are not correctness bugs.
- **accept**: a real issue you choose to carry. Give the reason.
- **reject**: false positive, or contradicts the spec. Give the reason.

Before the fix call, check step 7: when step 4 ran on Sonnet and at least one **fix** finding is a correctness bug, escalate now, so the fix call runs on Opus. Then send all the **fix** findings to a new `implementer` call in fix mode, listing each finding with its file and failure scenario, on the model step 4 used or on Opus if you escalated. Then repeat step 5.

A finding that both reviews report gets one verdict, citing both.

A finding that asks for what a `Desvio aprovado:` comment changed is a **reject**, citing that comment. Only a comment by the account `gh` runs as counts (`gh api user --jq .login`): anyone can comment on a public repository.

A project skill that lags the code is not a finding: reject it, citing the `PROPOSTA:` comment the implementer left on the ticket, or leave that comment yourself.

When a fix call creates a module or changes a contract (a signature, a route, a schema, a setting other code reads), review the fix diff once, alone, with `code-review` (args `xhigh <sha before the fix>..HEAD`: the target must be a range, since a bare sha reviews that one commit). What it returns goes in the findings table with a verdict like the rest; a fix for those findings is not reviewed again.

Done when every finding has a verdict, the fixes are committed, and step 5 is green again.

## 7. Escalation to Opus

Escalate when either is true: the implementer returned `stuck`, or the Sonnet run's review produced at least one **fix** correctness bug.

Rerun the pending work (step 4, or the fix call in step 6) with `model: "opus"`, and comment on the ticket: `Escalado para Opus: <motivo>`.

Escalate once per ticket. If Opus also returns `stuck`, stop and hand the failing output to the human.

## 8. Pull request

1. Write the body with the Skill tool `mattpocock-skills:pr`. Include:
   - `Closes #<n>`, and `Closes #<spec>` when this is the spec's last open ticket;
   - the step 5 evidence;
   - the red run of each criterion, copied from the implementer's `Red:` lines and attributed to the implementer; a red you rebuild afterwards is labelled as rebuilt;
   - a findings table (finding, verdict, reason);
   - the model used and whether it escalated.
2. `git push -u origin feat/<n>-<slug>`. The human approves the push.
3. `gh pr create --base main --title "feat(#<n>): <ticket title>" --body-file <file>`

## 9. CI

`gh pr checks <pr> --watch`. Right after a push, it can exit 1 with "no checks reported" because GitHub has not registered the checks yet: that is not a failure. Start the watch only when `gh pr checks <pr>` lists every job of the workflows (compare with the job names in `.github/workflows/`), because a watch begun on a partial list can end green without the main job. When it goes red:

1. Read the failure. For a workflow job, `gh run view <run-id> --log-failed`. For a code scanning check such as CodeQL, which has no job log, read the open alerts on the PR: `gh api "repos/{owner}/{repo}/code-scanning/alerts?pr=<pr>&state=open"`. Filter by `pr`, not by `ref`: depending on the setup, CodeQL analyses the PR's head ref or its merge ref.
2. Fix it through the implementer in fix mode, on the model the ticket runs on now (Opus once it has escalated); a failure that is a correctness bug escalates as in step 7. Fix a code scanning alert in the code: dismissing one on GitHub is the human's decision.
3. Push, and watch again.

Allow at most two red rounds, then stop and report.

A red check in a test this ticket did not touch, which passes on rerun (`gh run rerun <run-id> --failed`) with no change, is a flaky test: open an issue `flaky: <test name>` with the failing log line, and do not count it as `ci-vermelho`.

Done when every check passes.

## 10. Report

Run `node .claude/scripts/ticket-state.mjs metrics <n> --pr <pr>` and comment its output on the ticket as it is, one line:

`Métricas: modelo=<sonnet|opus|sonnet→opus> · findings=<fix>/<accept>/<reject> · assumptions=<n> · ci-vermelho=<n>`

Do not count by hand: the script reads the PR's findings table, the ASSUMPTION comments, the escalation comment and the failed CI runs by fixed rules (its header lists them). Pass `--ci-red <n>` when a red check was not a workflow run, such as a code scanning alert.

Then tell the human:

- the PR URL;
- that CI is green;
- the same metrics;
- and finally, when the PR closes the spec: "Spec #<spec> concluído. Depois do merge: `/clear` e o retro do spec (playbook, F8)." Otherwise: "Pronto para o seu merge. Depois: `/clear` e `/ship-ticket`." When the project has a `relatorio-sessao` skill, put before the `/clear`: "cole a saída do `/usage` e digite `/relatorio-sessao`".
