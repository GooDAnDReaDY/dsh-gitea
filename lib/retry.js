/**
 * Retry helper for HTTP client: exponential backoff on 429/5xx.
 */

export function shouldRetry(status) {
  const s = Number(status)
  return s === 0 || s === 429 || s >= 500
}

export async function retryWithBackoff(fn, { retries = 2, baseDelayMs = 500, maxDelayMs = 30_000 } = {}) {
  let last
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    last = await fn()
    if (last?.ok || !shouldRetry(last?.status)) return last
    if (attempt < retries) {
      let delay = baseDelayMs * 2 ** attempt
      const retryAfter = Number(last?.retryAfterMs)
      if (Number.isFinite(retryAfter) && retryAfter > 0) {
        // A long Retry-After should not stall the caller for minutes: the
        // rate-limit governor keeps the window blocked for later calls.
        if (retryAfter > maxDelayMs) return last
        delay = Math.max(delay, retryAfter)
      }
      if (delay > maxDelayMs) return last
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }
  return last
}

export async function mapConcurrent(items, limit = 8, fn) {
  if (!Array.isArray(items) || items.length === 0) return []
  const concurrency = Math.max(1, Math.min(Number(limit) || 8, items.length))
  const results = new Array(items.length)
  let nextIndex = 0

  async function worker() {
    while (nextIndex < items.length) {
      const idx = nextIndex++
      results[idx] = await fn(items[idx], idx)
    }
  }

  const workers = Array.from({ length: concurrency }, () => worker())
  await Promise.all(workers)
  return results
}
