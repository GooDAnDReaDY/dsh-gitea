import { bestEffort } from './best-effort.js'
/**
 * Per-instance API request governor: bounded concurrency queue, sliding window
 * rate limit, and Retry-After / 429 / X-RateLimit-Reset backoff.
 *
 * The governor is shared by clients of one configured Gitea instance (keyed by
 * a sha256 digest, never by the raw token) so parallel tool calls cannot stampede
 * the instance or ignore a 429 response.
 */

const DEFAULT_MAX_CONCURRENT = 2
const DEFAULT_MAX_PER_WINDOW = 120
const DEFAULT_WINDOW_MS = 60_000
const MAX_BACKOFF_MS = 5 * 60_000

export function parseRetryAfterMs(value, now = Date.now()) {
  if (value === undefined || value === null) return 0
  const text = String(value).trim()
  if (!text) return 0
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    return Math.max(0, Math.min(MAX_BACKOFF_MS, Math.round(Number(text) * 1000)))
  }
  const parsed = Date.parse(text)
  if (!Number.isFinite(parsed)) return 0
  return Math.max(0, Math.min(MAX_BACKOFF_MS, parsed - now))
}

function headerValue(headers, name) {
  if (!headers) return null
  if (typeof headers.get === 'function') {
    const value = headers.get(name)
    return value === undefined || value === null ? null : String(value)
  }
  const target = String(name).toLowerCase()
  for (const [key, value] of Object.entries(headers)) {
    if (String(key).toLowerCase() === target) return value === undefined || value === null ? null : String(value)
  }
  return null
}

function abortError(signal) {
  const reason = signal?.reason
  if (reason instanceof Error) return reason
  const err = new Error('Request aborted')
  err.name = 'AbortError'
  return err
}

export class RateLimitGovernor {
  constructor({
    maxConcurrent = DEFAULT_MAX_CONCURRENT,
    maxPerWindow = DEFAULT_MAX_PER_WINDOW,
    windowMs = DEFAULT_WINDOW_MS,
    maxBackoffMs = MAX_BACKOFF_MS,
    now = Date.now,
  } = {}) {
    this.maxConcurrent = Math.max(1, Math.floor(Number(maxConcurrent) || DEFAULT_MAX_CONCURRENT))
    this.maxPerWindow = Math.max(1, Math.floor(Number(maxPerWindow) || DEFAULT_MAX_PER_WINDOW))
    this.windowMs = Math.max(1000, Number(windowMs) || DEFAULT_WINDOW_MS)
    this.maxBackoffMs = Math.max(0, Math.min(MAX_BACKOFF_MS, Number(maxBackoffMs) || MAX_BACKOFF_MS))
    this.now = now
    this.queue = []
    this.active = 0
    this.timestamps = []
    this.blockedUntil = 0
    this.requests = 0
    this.throttledCount = 0
    this.rateLimitRemaining = null
    this.rateLimitResetAt = null
    this._timer = null
  }

  run(fn, { signal } = {}) {
    if (signal?.aborted) return Promise.reject(abortError(signal))
    return new Promise((resolve, reject) => {
      const entry = { fn, resolve, reject, signal, onAbort: null, settled: false }
      if (signal) {
        entry.onAbort = () => {
          if (entry.settled) return
          entry.settled = true
          const index = this.queue.indexOf(entry)
          if (index >= 0) this.queue.splice(index, 1)
          reject(abortError(signal))
          this._drain()
        }
        try { signal.addEventListener('abort', entry.onAbort, { once: true }) } catch (error) { bestEffort("rate-limit-governor:85", error);  /* ignore */ }
      }
      this.queue.push(entry)
      this._drain()
    })
  }

  noteResponse({ status, headers } = {}) {
    const now = this.now()
    this.requests += 1
    const remaining = headerValue(headers, 'x-ratelimit-remaining')
    if (remaining !== null && remaining !== '' && Number.isFinite(Number(remaining))) {
      this.rateLimitRemaining = Number(remaining)
    }
    const retryAfterMs = parseRetryAfterMs(headerValue(headers, 'retry-after'), now)
    const resetHeader = headerValue(headers, 'x-ratelimit-reset')
    let resetAt = 0
    if (resetHeader !== null && resetHeader !== '' && Number.isFinite(Number(resetHeader))) {
      const seconds = Number(resetHeader)
      // Gitea and GitHub use Unix seconds; tolerate small clock skew.
      resetAt = seconds > 0 ? seconds * 1000 : 0
    }
    if (status === 429) this.throttledCount += 1
    if (status === 429 || retryAfterMs > 0) {
      let wait = retryAfterMs
      if (wait <= 0) wait = 1000
      if (resetAt > now) wait = Math.max(wait, resetAt - now)
      wait = Math.min(this.maxBackoffMs, wait)
      this.blockedUntil = Math.max(this.blockedUntil, now + wait)
    }
    if (remaining === '0' && resetAt > now) {
      const wait = Math.min(this.maxBackoffMs, resetAt - now)
      this.blockedUntil = Math.max(this.blockedUntil, now + wait)
      this.rateLimitResetAt = resetAt
    }
    if (this.blockedUntil > now) this._schedule(this.blockedUntil - now)
    return { blockedUntil: this.blockedUntil, retryAfterMs }
  }

  stats() {
    const now = this.now()
    return {
      maxConcurrent: this.maxConcurrent,
      maxPerWindow: this.maxPerWindow,
      windowMs: this.windowMs,
      active: this.active,
      pending: this.queue.length,
      blockedUntil: this.blockedUntil,
      blockedMs: Math.max(0, this.blockedUntil - now),
      throttledCount: this.throttledCount,
      requests: this.requests,
      rateLimitRemaining: this.rateLimitRemaining,
      rateLimitResetAt: this.rateLimitResetAt,
    }
  }

  reset() {
    if (this._timer) {
      clearTimeout(this._timer)
      this._timer = null
    }
    for (const entry of this.queue.splice(0)) {
      if (entry.settled) continue
      entry.settled = true
      entry.reject(abortError())
    }
    this.active = 0
    this.timestamps = []
    this.blockedUntil = 0
    this.throttledCount = 0
    this.requests = 0
    this.rateLimitRemaining = null
    this.rateLimitResetAt = null
  }

  _schedule(delayMs) {
    const safeDelay = Math.max(1, Math.ceil(delayMs))
    if (this._timer) return
    this._timer = setTimeout(() => {
      this._timer = null
      this._drain()
    }, safeDelay)
  }

  _pruneWindow(now) {
    const cutoff = now - this.windowMs
    while (this.timestamps.length > 0 && this.timestamps[0] <= cutoff) this.timestamps.shift()
  }

  _nextDelayMs(now) {
    let wait = 0
    if (this.blockedUntil > now) wait = Math.max(wait, this.blockedUntil - now)
    if (this.timestamps.length >= this.maxPerWindow) {
      const oldest = this.timestamps[0]
      wait = Math.max(wait, oldest + this.windowMs - now)
    }
    return wait
  }

  _drain() {
    if (this._timer) {
      clearTimeout(this._timer)
      this._timer = null
    }
    while (this.queue.length > 0) {
      const now = this.now()
      this._pruneWindow(now)
      if (this.active >= this.maxConcurrent) return
      const wait = this._nextDelayMs(now)
      if (wait > 0) {
        this._schedule(wait)
        return
      }
      const entry = this.queue.shift()
      if (entry.settled) continue
      entry.settled = true
      this.active += 1
      this.timestamps.push(now)
      if (entry.signal && entry.onAbort) {
        try { entry.signal.removeEventListener('abort', entry.onAbort) } catch (error) { bestEffort("rate-limit-governor:205", error);  /* ignore */ }
      }
      Promise.resolve()
        .then(() => entry.fn())
        .then((value) => entry.resolve(value), (err) => entry.reject(err))
        .finally(() => {
          this.active = Math.max(0, this.active - 1)
          this._drain()
        })
    }
  }
}

const governors = new Map()

export function getRateLimitGovernor(key, options = {}) {
  const id = String(key || 'default')
  let governor = governors.get(id)
  if (!governor) {
    governor = new RateLimitGovernor(options)
    governors.set(id, governor)
  }
  return governor
}

export function clearRateLimitGovernors() {
  for (const governor of governors.values()) governor.reset()
  governors.clear()
}
