/**
 * Bounded record + optional logging for intentional best-effort failures.
 *
 * Suppressing an error is only acceptable when it leaves a trace: the record is
 * available to tests/diagnostics and the logger gets the label and cause.
 */
const MAX_RECORDS = 50
const records = []

export function bestEffort(label, error, logger = null, level = 'debug') {
  const message = String(error?.message || error || 'unknown error')
  if (records.length >= MAX_RECORDS) records.shift()
  records.push({ label, at: Date.now(), message })
  if (!logger) return
  const write = level === 'warn' ? logger.warn : logger.debug
  if (typeof write !== 'function') return
  try {
    write.call(logger, `[dsh-gitea] best-effort ${label}: ${message}`)
  } catch {
    return
  }
}

// Test-only hook: exposes recorded best-effort diagnostics to the test suite.
export function bestEffortRecords() {
  return records.slice()
}

// Test-only hook: clears recorded best-effort diagnostics between tests.
export function resetBestEffortRecords() {
  records.length = 0
}
