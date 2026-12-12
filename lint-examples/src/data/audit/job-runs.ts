// The record of runs (B4.12), which only the daily job writes, and the
// database's size it keeps, which only the daily job measures, so only the
// jobs layer imports them.
export function recordJobRun() {
  return 0;
}

export function measureDatabaseSize() {
  return 0;
}
