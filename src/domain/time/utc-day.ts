// The UTC day of an instant, as in 2026-11-24. The daily limits count in it:
// the security log's cap (A5.14) and the lock warnings' budget (NF-B3) start
// again at the same midnight.
export function utcDay(at: Date) {
  return at.toISOString().slice(0, 10);
}
