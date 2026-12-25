/**
 * Persistent GET cache for the Gitea REST client.
 *
 * Entries live in a per-instance JSON file under
 * ~/.dsh/storages/dsh-gitea/api-cache/ (override with DSH_GITEA_API_CACHE) and
 * carry TTL + ETag metadata. The cache key never contains the raw bearer token;
 * instance files are named from a sha256 digest of baseUrl/token/timeout.
 *
 * Only small JSON responses are persisted (text logs and diffs stay in memory),
 * files are written atomically with owner-only permissions, and expired entries
 * can still serve an explicit `stale: true` fallback when the network fails.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { bestEffort } from './best-effort.js'
import { getRateLimitGovernor } from './rate-limit-governor.js'

export const API_CACHE_DEFAULT_TTL_MS = 5 * 60_000
export const API_CACHE_MAX_ENTRIES = 200
export const API_CACHE_MAX_PAYLOAD_BYTES = 512 * 1024

export function apiCacheDir() {
  if (process.env.DSH_GITEA_API_CACHE) {
    // Always a directory: each instance namespace gets its own file, so an
    // env override can never mix cached responses between instances.
    return path.resolve(process.env.DSH_GITEA_API_CACHE)
  }
  if (process.env.NODE_TEST_CONTEXT && !process.env.TEST_PERSIST_API_CACHE) return ''
  const root = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(root, 'storages', 'dsh-gitea', 'api-cache')
}

export function apiCacheFile(namespace = '') {
  const dir = apiCacheDir()
  if (!dir) return ''
  const safeNamespace = String(namespace || 'default').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80) || 'default'
  return path.join(dir, `${safeNamespace}.json`)
}

function cloneValue(value) {
  if (value === undefined) return undefined
  try {
    if (typeof structuredClone === 'function') return structuredClone(value)
  } catch (error) { bestEffort("api-cache:47", error);  /* fall through */ }
  return JSON.parse(JSON.stringify(value))
}

function isJsonData(value) {
  if (value === undefined) return false
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null) return true
  if (typeof value !== 'object') return false
  try {
    JSON.stringify(value)
    return true
  } catch {
    return false
  }
}

function normalizeEntry(raw, now) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const res = raw.res
  if (!res || typeof res !== 'object' || Array.isArray(res)) return null
  if (res.ok !== true) return null
  if (!isJsonData(res.data)) return null
  const at = Number(raw.at)
  if (!Number.isFinite(at) || at <= 0 || at > now + 60_000) return null
  const etag = typeof raw.etag === 'string' && raw.etag ? raw.etag : undefined
  const normalizedRes = {
    ok: true,
    status: Number.isFinite(Number(res.status)) ? Number(res.status) : 200,
    data: cloneValue(res.data),
  }
  if (res.totalCount !== undefined && res.totalCount !== null) normalizedRes.totalCount = Number(res.totalCount)
  if (res.hasMore !== undefined) normalizedRes.hasMore = Boolean(res.hasMore)
  return { at, res: normalizedRes, ...(etag ? { etag } : {}) }
}

export class PersistentApiCache {
  constructor({
    file = '',
    ttlMs = API_CACHE_DEFAULT_TTL_MS,
    maxEntries = API_CACHE_MAX_ENTRIES,
    maxPayloadBytes = API_CACHE_MAX_PAYLOAD_BYTES,
    now = Date.now,
    saveDelayMs = 150,
  } = {}) {
    this.file = file ? path.resolve(file) : ''
    this.ttlMs = Math.max(0, Number(ttlMs) || API_CACHE_DEFAULT_TTL_MS)
    this.maxEntries = Math.max(1, Math.floor(Number(maxEntries) || API_CACHE_MAX_ENTRIES))
    this.maxPayloadBytes = Math.max(1024, Number(maxPayloadBytes) || API_CACHE_MAX_PAYLOAD_BYTES)
    this.now = now
    this.saveDelayMs = Math.max(0, Number(saveDelayMs) || 0)
    this.entries = new Map()
    this.loaded = false
    this._saveTimer = null
    this._writes = 0
  }

  _load() {
    if (this.loaded) return
    this.loaded = true
    if (!this.file) return
    try {
      const text = fs.readFileSync(this.file, 'utf8')
      const parsed = JSON.parse(text)
      const rows = parsed && typeof parsed === 'object' && parsed.entries && typeof parsed.entries === 'object'
        ? parsed.entries
        : {}
      const now = this.now()
      for (const [key, raw] of Object.entries(rows)) {
        if (typeof key !== 'string' || !key) continue
        const entry = normalizeEntry(raw, now)
        if (entry) this.entries.set(key, entry)
        if (this.entries.size >= this.maxEntries) break
      }
    } catch (error) {
      if (error && error.code !== 'ENOENT') bestEffort('api-cache.read', error)
    }
  }

  get(key) {
    if (typeof key !== 'string' || !key) return null
    this._load()
    const entry = this.entries.get(key)
    if (!entry) return null
    // Refresh recency (Map insertion order is the LRU order).
    this.entries.delete(key)
    this.entries.set(key, entry)
    return cloneValue(entry)
  }

  set(key, { at = this.now(), res, etag } = {}) {
    if (typeof key !== 'string' || !key) return false
    this._load()
    const raw = normalizeEntry({ at, res, etag }, this.now())
    if (!raw) return false
    let serialized = ''
    try {
      serialized = JSON.stringify(raw.res)
    } catch {
      return false
    }
    if (Buffer.byteLength(serialized, 'utf8') > this.maxPayloadBytes) return false
    if (this.entries.has(key)) this.entries.delete(key)
    this.entries.set(key, raw)
    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value
      if (oldestKey === undefined) break
      this.entries.delete(oldestKey)
    }
    this._scheduleSave()
    return true
  }

  delete(key) {
    this._load()
    const deleted = this.entries.delete(key)
    if (deleted) this._scheduleSave()
    return deleted
  }

  clear() {
    this._load()
    const hadEntries = this.entries.size > 0
    this.entries.clear()
    // Clear must be durable: an immediate plugin restart must not resurrect
    // previously cached responses from disk, so write the empty snapshot now.
    if (hadEntries) this.flush()
  }

  prune(ttlMs = this.ttlMs) {
    this._load()
    const now = this.now()
    let removed = 0
    for (const [key, entry] of [...this.entries.entries()]) {
      if (now - entry.at >= ttlMs) {
        this.entries.delete(key)
        removed += 1
      }
    }
    if (removed > 0) this._scheduleSave()
    return removed
  }

  stats() {
    this._load()
    const now = this.now()
    let freshestAt = 0
    for (const entry of this.entries.values()) freshestAt = Math.max(freshestAt, entry.at)
    return {
      file: this.file,
      entries: this.entries.size,
      maxEntries: this.maxEntries,
      ttlMs: this.ttlMs,
      writes: this._writes,
      freshestAgeMs: freshestAt ? Math.max(0, now - freshestAt) : null,
    }
  }

  flush() {
    if (this._saveTimer) {
      clearTimeout(this._saveTimer)
      this._saveTimer = null
    }
    if (!this.file) return false
    this._load()
    const payload = {
      version: 1,
      savedAt: new Date(this.now()).toISOString(),
      entries: Object.fromEntries(this.entries.entries()),
    }
    try {
      const dir = path.dirname(this.file)
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
      const tmp = `${this.file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 })
      try { fs.chmodSync(tmp, 0o600) } catch (error) { bestEffort("api-cache:221", error);  /* Windows */ }
      fs.renameSync(tmp, this.file)
      try { fs.chmodSync(this.file, 0o600) } catch (error) { bestEffort("api-cache:223", error);  /* Windows */ }
      this._writes += 1
      return true
    } catch (error) {
      bestEffort('api-cache.write', error)
      return false
    }
  }

  _scheduleSave() {
    if (!this.file || this._saveTimer) return
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null
      this.flush()
    }, this.saveDelayMs)
    if (typeof this._saveTimer?.unref === 'function') this._saveTimer.unref()
  }
}

const cacheRegistry = new Map()

export function getPersistentApiCache({ namespace = 'default', file, ttlMs = API_CACHE_DEFAULT_TTL_MS, maxEntries } = {}) {
  const resolvedFile = file !== undefined ? file : apiCacheFile(namespace)
  const key = `${resolvedFile}#${namespace}`
  let cache = cacheRegistry.get(key)
  if (!cache) {
    cache = new PersistentApiCache({ file: resolvedFile, ttlMs, maxEntries })
    cacheRegistry.set(key, cache)
  } else if (ttlMs !== undefined) {
    cache.ttlMs = Math.max(0, Number(ttlMs) || API_CACHE_DEFAULT_TTL_MS)
  }
  return cache
}

export function clearPersistentApiCaches() {
  for (const cache of cacheRegistry.values()) cache.clear()
  cacheRegistry.clear()
}

export function clientRuntimeKey({ baseUrl, token, timeoutMs = 30_000 } = {}) {
  return createHash('sha256').update(`${baseUrl}#${token}#${timeoutMs}`).digest('hex')
}

export function getClientRuntime({
  baseUrl,
  token,
  timeoutMs = 30_000,
  apiCacheEnabled = true,
  apiCacheTtlMs = API_CACHE_DEFAULT_TTL_MS,
  apiRateLimitPerMinute = 120,
} = {}) {
  const key = clientRuntimeKey({ baseUrl, token, timeoutMs })
  const namespace = key.slice(0, 24)
  return {
    persistentCache: apiCacheEnabled ? getPersistentApiCache({ namespace, ttlMs: apiCacheTtlMs }) : null,
    persistentTtlMs: apiCacheTtlMs,
    governor: getRateLimitGovernor(namespace, { maxPerWindow: apiRateLimitPerMinute }),
  }
}
