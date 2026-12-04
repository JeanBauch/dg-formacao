#!/usr/bin/env node
// What /ship-ticket reads from GitHub, in one place, so the session does not hand-write jq.
//   node .claude/scripts/ticket-state.mjs preflight <ticket>
//       prints one line per check and the model; exit 1 when a check fails
//   node .claude/scripts/ticket-state.mjs metrics <ticket> [--pr <n>] [--ci-red <n>]
//       prints the `Métricas:` line of the ticket
//
// Counting rules, so the line is the same every time:
//   findings     rows of the PR's findings table, one verdict each (fix/accept/reject)
//   assumptions  the items of the `ASSUMPTION:` comments: the numbered items of a comment, or, when it has none,
//                its lines that start with `ASSUMPTION:`; at least one per comment. An `ASSUMPTION (substitui ...)`
//                comment restates items it already had, so it adds none
//   modelo       opus with the `model:opus` label; sonnet→opus with an `Escalado para Opus` comment; else sonnet
//   ci-vermelho  head commits on the PR branch with a failed workflow run; a run that passed on rerun is not red.
//                A red check that is no workflow run (a code scanning alert) is not seen: pass --ci-red <n>
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { parseFindings } from './findings.mjs'

/** Runs gh in `cwd` and parses its JSON output. */
export function ghRunner(cwd = process.cwd()) {
  return (args) => {
    const r = spawnSync('gh', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    if (r.status !== 0) throw new Error(`gh ${args.join(' ')} failed: ${r.stderr || r.error}`)
    return JSON.parse(r.stdout)
  }
}

const labelNames = (issue) => (issue.labels ?? []).map((l) => l.name)
function itemsOf(body) {
  const numbered = (body.match(/^\s*\d+[.)]\s/gm) ?? []).length
  if (numbered) return numbered
  return Math.max(1, (body.match(/^ASSUMPTION:/gm) ?? []).length)
}

export function countAssumptions(comments) {
  return comments.reduce((total, c) => total + ((c.body ?? '').startsWith('ASSUMPTION:') ? itemsOf(c.body) : 0), 0)
}

export function preflight(ticket, gh) {
  const issue = gh(['issue', 'view', String(ticket), '--json', 'state,labels,parent,blockedBy'])
  const labels = labelNames(issue)
  const blockers = issue.blockedBy?.nodes ?? issue.blockedBy ?? []
  const open = blockers.filter((b) => b.state !== 'CLOSED').map((b) => `#${b.number}`)
  const spec = issue.parent?.number ?? null
  const specLabels = spec ? labelNames(gh(['issue', 'view', String(spec), '--json', 'labels'])) : []
  const checks = [
    { name: 'open', ok: issue.state === 'OPEN', detail: issue.state },
    { name: 'type:ticket', ok: labels.includes('type:ticket'), detail: labels.join(', ') || 'no labels' },
    { name: 'blockers closed', ok: open.length === 0, detail: open.length ? `open: ${open.join(', ')}` : 'none open' },
    { name: 'spec ready-for-agent', ok: specLabels.includes('ready-for-agent'), detail: spec ? `spec #${spec}` : 'no parent spec' },
  ]
  return { ok: checks.every((c) => c.ok), checks, model: labels.includes('model:opus') ? 'opus' : 'default', spec }
}

export function metricsLine(ticket, gh, { pr, ciRed } = {}) {
  const issue = gh(['issue', 'view', String(ticket), '--json', 'labels,comments'])
  const comments = issue.comments ?? []
  const prs = gh(['pr', 'list', '--state', 'all', '--limit', '200', '--json', 'number,headRefName,body'])
  const found = prs.find((p) => (pr ? p.number === Number(pr) : new RegExp(`^(feat|fix)/${ticket}-`).test(p.headRefName)))
  if (!found) throw new Error(`no pull request found for ticket #${ticket}`)

  const verdicts = parseFindings(found.body)
  const n = (v) => verdicts.filter((f) => f.verdict === v).length
  const escalated = comments.some((c) => (c.body ?? '').startsWith('Escalado para Opus'))
  const model = labelNames(issue).includes('model:opus') ? 'opus' : escalated ? 'sonnet→opus' : 'sonnet'
  let red = ciRed
  if (red === undefined) {
    const runs = gh(['run', 'list', '--branch', found.headRefName, '--limit', '100', '--json', 'conclusion,headSha'])
    red = new Set(runs.filter((r) => r.conclusion === 'failure').map((r) => r.headSha)).size
  }
  return `Métricas: modelo=${model} · findings=${n('fix')}/${n('accept')}/${n('reject')} · assumptions=${countAssumptions(comments)} · ci-vermelho=${red}`
}

const USAGE = 'usage: ticket-state.mjs preflight <ticket> | metrics <ticket> [--pr <n>] [--ci-red <n>]'

function main(argv) {
  const [command, ticket, ...rest] = argv
  if (!['preflight', 'metrics'].includes(command) || !/^\d+$/.test(ticket ?? '')) throw new Error(USAGE)
  const gh = ghRunner()
  if (command === 'preflight') {
    const r = preflight(Number(ticket), gh)
    for (const c of r.checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name} (${c.detail})`)
    console.log(`model: ${r.model}`)
    if (r.spec) console.log(`spec: #${r.spec}`)
    process.exitCode = r.ok ? 0 : 1
    return
  }
  const opts = {}
  for (let i = 0; i < rest.length; i += 2) {
    if (rest[i] === '--pr') opts.pr = rest[i + 1]
    else if (rest[i] === '--ci-red') opts.ciRed = Number(rest[i + 1])
    else throw new Error(USAGE)
  }
  console.log(metricsLine(Number(ticket), gh, opts))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main(process.argv.slice(2))
  } catch (err) {
    process.stderr.write(`ticket-state: ${err.message}\n`)
    process.exit(1)
  }
}
