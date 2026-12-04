// Reads the findings table that /ship-ticket puts in each PR body. Shared by ticket-state.mjs (the project)
// and scripts/retro-evidence.mjs (the harness), so both count findings the same way.

/**
 * Rows of the findings table that /ship-ticket puts in each PR body: a "Veredito" (or "Verdict") column,
 * the finding in the "Finding"/"Achado" column (else the first), the reason in the column after the verdict.
 * Verdicts may be bold or annotated ("**fix**", "fix (F1)"); cells may hold escaped pipes ("\|").
 */
export function parseFindings(body = '') {
  const rows = body.split('\n').filter((l) => l.trim().startsWith('|'))
  const cells = (l) =>
    l
      .trim()
      .replace(/^\|/, '')
      .replace(/(?<!\\)\|$/, '')
      .split(/(?<!\\)\|/)
      .map((c) => c.trim().replaceAll('\\|', '|'))
  const header = rows.findIndex((l) => cells(l).some((c) => /^(veredito|verdict)$/i.test(c)))
  if (header < 0) return []
  const headerCells = cells(rows[header])
  const verdictCol = headerCells.findIndex((c) => /^(veredito|verdict)$/i.test(c))
  const findingCol = Math.max(0, headerCells.findIndex((c) => /^(finding|achado)/i.test(c)))
  const out = []
  for (const row of rows.slice(header + 1)) {
    const c = cells(row)
    if (c.every((x) => /^:?-+:?$/.test(x))) continue
    const verdict = /^[*_`\s]*(fix|accept|reject)\b/i.exec(c[verdictCol] ?? '')?.[1].toLowerCase()
    if (!verdict) break
    out.push({ finding: c[findingCol], verdict, reason: c[verdictCol + 1] ?? '' })
  }
  return out
}
