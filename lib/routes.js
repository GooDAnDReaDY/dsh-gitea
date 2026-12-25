import { credentialRefStatus } from './secrets.js'
import { rejectUntrustedRequest, rejectUntrustedWrite, getClientIp } from './http-guard.js'
import { buildGitSnapshot, isGitDir, SNAPSHOT_CACHE_TTL_MS, clearSnapshotCache } from './git-local.js'
import { selectChipRepoDir, pinnedRepoDirFor } from './session-git.js'
import { GiteaClient } from './gitea-client.js'
import { handleHubRequest } from './routes-hub.js'
import { insecureTransportWarning } from './gitea-client.js'
import { buildRepoLink } from './repo-link.js'
import { getClientRuntime } from './api-cache.js'
import { runWebhookAutomation, AUTOMATION_FILE } from './automation-rules.js'
import { bestEffort } from './best-effort.js'

function runtimeClient(cfg, token) {
  return new GiteaClient({
    baseUrl: cfg.baseUrl,
    token,
    timeoutMs: cfg.timeoutMs,
    ...getClientRuntime({
      baseUrl: cfg.baseUrl,
      token,
      timeoutMs: cfg.timeoutMs,
      apiCacheEnabled: cfg.apiCacheEnabled !== false,
      apiCacheTtlMs: cfg.apiCacheTtlMs,
      apiRateLimitPerMinute: cfg.apiRateLimitPerMinute,
    }),
  })
}

export function writeJson(res, code, body) {
  try {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(body))
  } catch (error) { bestEffort("routes:33", error);  /* socket closed */ }
}

// #400: per-source rate limit for the unauthenticated webhook endpoint.
const WEBHOOK_RATE_WINDOW_MS = 60_000
const WEBHOOK_RATE_MAX = 60
const webhookRateHits = new Map()
// Test-only hook: clears webhook rate-limit buckets between tests.
export function resetWebhookRateLimiterForTests() {
  webhookRateHits.clear()
}

function webhookRateLimited(ip) {
  const now = Date.now()
  let entry = webhookRateHits.get(ip)
  if (!entry || now - entry.start > WEBHOOK_RATE_WINDOW_MS) {
    entry = { start: now, count: 0 }
    webhookRateHits.set(ip, entry)
  }
  entry.count += 1
  if (webhookRateHits.size > 1000) {
    for (const [key, value] of webhookRateHits) {
      if (now - value.start > WEBHOOK_RATE_WINDOW_MS) webhookRateHits.delete(key)
    }
  }
  return entry.count > WEBHOOK_RATE_MAX
}

export function readBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    // The stream may already be fully consumed before listeners are attached
    // (fast clients or pre-read awaits); never wait forever in that case.
    if (req.readableEnded) {
      resolve(Buffer.alloc(0))
      return
    }
    const chunks = []
    let size = 0
    req.on('data', (c) => {
      size += c.length
      if (size > maxBytes) { reject(new Error('body too large')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

export function registerHttpRoutes(ctx, options) {
  const {
    parseConfig,
    live,
    getSettingsScope,
    resolveToken,
    eventsStore,
    giteaEventsService,
    pinGitFromSessionLog,
    execFile,
  } = options

  const _getService = (c, name) => (c && typeof c.get === 'function' ? c.get(name) : (c && c[name]))
  const clientFor = (cfg, token) => (typeof options.createClient === 'function' ? options.createClient(cfg, token) : runtimeClient(cfg, token))

  const tokenConfigured = options.tokenConfigured || (async (tokenEnv) => {
    try {
      const val = await resolveToken(tokenEnv)
      return !!val
    } catch { return false }
  })

  const resolveConnection = options.resolveConnection || (() => {
    try {
      if (ctx && typeof ctx.get === 'function') {
        return ctx.get('connection')
      }
    } catch (error) { bestEffort("routes:108", error);  /* ignore */ }
    try {
      if (ctx && ctx.connection) {
        return ctx.connection
      }
    } catch (error) { bestEffort("routes:113", error);  /* ignore */ }
    return undefined
  })

  const routeOptions = () => ({
    get connection() {
      return options.connection || resolveConnection()
    },
  })


  async function configResponse() {
    const cfg = { ...live() }
    delete cfg.webhookSecret
    const status = credentialRefStatus(cfg.tokenEnv)
    return {
      ok: true,
      config: cfg,
      tokenConfigured: await tokenConfigured(cfg.tokenEnv),
      tokenEnvError: status.ok ? '' : status.error,
      transportWarning: insecureTransportWarning(cfg.baseUrl || ''),
    }
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/dsh-gitea/config',
    handler: async (req, res) => {
      if (req.method === 'GET') {
        if (rejectUntrustedRequest(req, res, routeOptions())) return
        writeJson(res, 200, await configResponse())
        return
      }
      if (req.method !== 'POST') {
        writeJson(res, 405, { ok: false, error: { code: 'method', message: 'GET or POST' } })
        return
      }
      if (rejectUntrustedWrite(req, res, routeOptions())) return
      const settingsScope = getSettingsScope()
      if (!settingsScope) {
        writeJson(res, 503, { ok: false, error: { code: 'settings', message: 'settings not ready' } })
        return
      }
      let raw
      try { raw = await readBody(req) } catch (e) {
        writeJson(res, 400, { ok: false, error: { code: 'body', message: e.message } })
        return
      }
      let payload
      try { payload = JSON.parse(raw.toString('utf8') || '{}') } catch {
        writeJson(res, 400, { ok: false, error: { code: 'json', message: 'invalid json' } })
        return
      }
      if (payload && typeof payload.config === 'object') payload = payload.config
      const rawCurrent = (typeof getSettingsScope === 'function' && getSettingsScope()?.get?.()) || live() || {}
      const current = live()
      const merged = { ...current, ...payload }
      // #314 & #331: Preserve existing webhookSecret in settings document when UI form submits without it
      if (rawCurrent && ('webhookSecret' in rawCurrent) && !('webhookSecret' in payload)) {
        merged.webhookSecret = rawCurrent.webhookSecret
      } else if (payload && ('webhookSecret' in payload)) {
        merged.webhookSecret = payload.webhookSecret
      }
      let parsed
      try { parsed = parseConfig(merged) } catch (e) {
        writeJson(res, 400, { ok: false, error: { code: 'schema', message: String(e?.message || e) } })
        return
      }
      const cred = credentialRefStatus(parsed.tokenEnv)
      if (!cred.ok) {
        writeJson(res, 400, { ok: false, error: { code: 'tokenEnv', message: cred.error } })
        return
      }
      try {
        await settingsScope.update(parsed)
        writeJson(res, 200, await configResponse())
      } catch (e) {
        writeJson(res, 500, { ok: false, error: { code: 'save', message: String(e?.message || e) } })
      }
    },
  }), 'dsh-gitea: /config')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/dsh-gitea/webhook',
    auth: 'anonymous',
    handler: async (req, res) => {
      if (req.method !== 'POST') {
        writeJson(res, 405, { ok: false, error: { code: 'method', message: 'POST' } })
        return
      }
      // #400: the endpoint is unauthenticated by design, so reject oversized
      // payloads before buffering and throttle floods per source address.
      const contentLength = Number(req.headers['content-length'] || 0)
      if (contentLength > 1024 * 1024) {
        writeJson(res, 413, { ok: false, error: { code: 'payload', message: 'Webhook payload too large' } })
        return
      }
      const sourceIp = getClientIp(req) || 'unknown'
      if (webhookRateLimited(sourceIp)) {
        writeJson(res, 429, { ok: false, error: { code: 'rate', message: 'Too many webhook requests from this source; slow down.' } })
        return
      }
      try {
        const raw = await readBody(req, 1024 * 1024)
        const bodyText = raw.toString('utf8')
        let payload = {}
        try { payload = JSON.parse(bodyText || '{}') } catch { payload = {} }

        const { verifySignature } = await import('./webhook-signature.js')
        const { recordWebhook } = await import('./webhook-sandbox.js')
        const cfg = live()
        const secretEnv = cfg.webhookSecretEnv || ''
        const signature = String(req.headers['x-gitea-signature'] || req.headers['x-hub-signature-256'] || '')
          .replace(/^sha256=/, '')

        let signatureStatus = 'unsigned'
        let secret = null
        if (secretEnv) {
          try { secret = await resolveToken(secretEnv) } catch (error) { bestEffort("routes:232", error);  /* ignore */ }
        }

        if (!secretEnv || !secret) {
          signatureStatus = 'unconfigured'
        } else if (!signature) {
          signatureStatus = 'unsigned'
        } else if (!verifySignature(secret, bodyText, signature)) {
          signatureStatus = 'invalid'
        } else {
          signatureStatus = 'valid'
        }

        if (signatureStatus === 'unconfigured') {
          recordWebhook({ signatureStatus })
          writeJson(res, 401, { ok: false, error: { code: 'signature', message: 'webhook secret not configured' } })
          return
        }
        if (signatureStatus !== 'valid') {
          recordWebhook({ signatureStatus })
          writeJson(res, 401, { ok: false, error: { code: 'signature', message: 'invalid webhook signature' } })
          return
        }

        recordWebhook({
          headers: req.headers,
          rawBody: bodyText,
          payload,
          signatureStatus,
          sourceIp: req.socket?.remoteAddress,
        })

        const event = String(req.headers['x-gitea-event'] || req.headers['x-github-event'] || '')
        const action = String(payload.action || '')
        const ev = eventsStore.fromWebhook({ event, action, payload })
        eventsStore.push(ev)
        try {
          giteaEventsService.emit({ event, action, payload, ev })
        } catch (error) { bestEffort("routes:270", error);  /* isolated */ }
        // push notifications for critical events (new PR / failed CI)
        try {
          const { pushNotify } = await import('./push-notify.js')
          await pushNotify(ev, { webhookUrl: live().notifyWebhook })
        } catch (error) { bestEffort("routes:275", error);  /* notification failure must not fail webhook */ }
        let automation = null
        try {
          const autoCfg = live()
          if (autoCfg.automationEnabled === true && payload && typeof payload === 'object') {
            const token = await resolveToken(autoCfg.tokenEnv)
            const repoObj = payload.repository && typeof payload.repository === 'object' ? payload.repository : {}
            const fullName = typeof repoObj.full_name === 'string' ? repoObj.full_name : ''
            const owner = String(repoObj.owner?.login || repoObj.owner?.username || (fullName.includes('/') ? fullName.split('/')[0] : '')).trim()
            const repo = String(repoObj.name || (fullName.includes('/') ? fullName.split('/')[1] : '')).trim()
            if (token && owner && repo) {
              const automationClient = clientFor(autoCfg, token)
              const autoResult = await runWebhookAutomation({
                event,
                action,
                payload,
                cfg: autoCfg,
                client: automationClient,
                owner,
                repo,
                rulesFile: autoCfg.automationRulesPath || AUTOMATION_FILE,
              })
              if (autoResult?.ok === false) {
                automation = { ok: false, error: autoResult.error || 'automation failed' }
              } else if (autoResult?.skipped) {
                automation = { skipped: true, reason: autoResult.reason || 'skipped' }
              } else if (autoResult?.data) {
                automation = {
                  matched: autoResult.data.matched?.length || 0,
                  executed: autoResult.data.executed || 0,
                  skippedRequiresConfirm: autoResult.data.skippedRequiresConfirm || [],
                }
              }
            }
          }
        } catch (err) {
          bestEffort('webhook.automation', err, ctx.logger, 'warn')
        }
        writeJson(res, 200, { ok: true, event: ev.type, ...(automation ? { automation } : {}) })
      } catch (e) {
        writeJson(res, 400, { ok: false, error: { code: 'webhook', message: String(e?.message || e) } })
      }
    },
  }), 'dsh-gitea: /webhook')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/dsh-gitea/events',
    handler: async (req, res) => {
      if (req.method !== 'GET') {
        writeJson(res, 405, { ok: false, error: { code: 'method', message: 'GET' } })
        return
      }
      if (rejectUntrustedRequest(req, res, routeOptions())) return
      writeJson(res, 200, { ok: true, data: eventsStore.list() })
    },
  }), 'dsh-gitea: /events')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/dsh-gitea/git-status',
    handler: async (req, res) => {
      if (req.method !== 'GET') {
        writeJson(res, 405, { ok: false, error: { code: 'method', message: 'GET' } })
        return
      }
      if (rejectUntrustedRequest(req, res, routeOptions())) return
      let cwd = ''
      let sessionId = ''
      let refresh = false
      try {
        const parsedUrl = new URL(req.url, 'http://dsh.local')
        cwd = parsedUrl.searchParams.get('cwd') || ''
        sessionId = parsedUrl.searchParams.get('sessionId') || ''
        refresh = parsedUrl.searchParams.get('refresh') === '1' || parsedUrl.searchParams.get('fresh') === '1'
      } catch (error) { bestEffort("routes:350", error);  /* ignore malformed url */ }
      const repoDir = await selectChipRepoDir(
        { cwd, sessionId },
        (dir) => isGitDir(dir, execFile),
        pinGitFromSessionLog,
      )
      if (refresh) clearSnapshotCache(repoDir)
      const snap = await buildGitSnapshot({ repoDir, execFile, maxAgeMs: refresh ? 0 : SNAPSHOT_CACHE_TTL_MS })
      const cfg = live()
      if (snap && typeof snap === 'object') {
        snap.showChatHeaderButton = cfg?.showChatHeaderButton !== false
        // The drawer links the repository of the working copy, not the
        // configured default repo: the URL comes from the origin remote,
        // defaultOwner/defaultRepo are only the fallback.
        snap.repoLink = snap.ok
          ? buildRepoLink({
            remoteUrl: snap.remoteUrl || '',
            baseUrl: cfg?.baseUrl || '',
            defaultOwner: cfg?.defaultOwner || '',
            defaultRepo: cfg?.defaultRepo || '',
            repoName: snap.repoName || '',
            icon: cfg?.repoLinkIcon,
            forceHttps: cfg?.forceHttpsUrls === true,
          })
          : null
      }
      // enrich chip with PR/CI status (if Gitea configured)
      try {
        const token = await resolveToken(cfg.tokenEnv)
        if (cfg.baseUrl && token && snap?.ok && snap.repoName) {
          const client2 = runtimeClient(cfg, token)
          const { enrichChip } = await import('./chip-pr-ci.js')
          const enriched = await enrichChip({
            branch: snap.branch,
            headSha: snap.head || '',
            owner: cfg.defaultOwner || '',
            repo: snap.repoName,
            repoDir,
          }, { client: client2, execFile })
          if (enriched.ok) snap.pr = enriched.data
        }
      } catch (error) { bestEffort("routes:391", error);  /* chip must never fail due to enrichment */ }
      writeJson(res, 200, snap)
    },
  }), 'dsh-gitea: /git-status')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/dsh-gitea/git-graph',
    handler: async (req, res) => {
      if (req.method !== 'GET') {
        writeJson(res, 405, { ok: false, error: { code: 'method', message: 'GET' } })
        return
      }
      if (rejectUntrustedRequest(req, res, routeOptions())) return
      let cwd = ''
      let sessionId = ''
      let limit = 100
      let skip = 0
      try {
        const parsedUrl = new URL(req.url, 'http://dsh.local')
        cwd = parsedUrl.searchParams.get('cwd') || ''
        sessionId = parsedUrl.searchParams.get('sessionId') || ''
        limit = parseInt(parsedUrl.searchParams.get('limit') || '100', 10) || 100
        skip = parseInt(parsedUrl.searchParams.get('skip') || parsedUrl.searchParams.get('offset') || '0', 10) || 0
      } catch (error) { bestEffort("routes:415", error);  /* ignore malformed url */ }
      const repoDir = await selectChipRepoDir(
        { cwd, sessionId },
        (dir) => isGitDir(dir, execFile),
        pinGitFromSessionLog,
      )
      if (!repoDir) {
        writeJson(res, 200, { ok: false, error: 'Not a git repository' })
        return
      }
      const { fetchCommitGraph } = await import('./graph.js')
      const graphRes = await fetchCommitGraph({ gitWrapper: 'git', cwd: repoDir, limit, skip, execFile })
      if (graphRes.ok && Array.isArray(graphRes.data?.commits)) {
        try {
          const cfg = live()
          const token = await resolveToken(cfg.tokenEnv)
          const snap = await buildGitSnapshot({ repoDir, execFile })
          if (cfg.baseUrl && token && snap?.repoName) {
            const client2 = runtimeClient(cfg, token)
            const owner = cfg.defaultOwner || ''
            const repo = snap.repoName
            const checkCount = Math.min(15, graphRes.data.commits.length)
            await Promise.allSettled(
              graphRes.data.commits.slice(0, checkCount).map(async (commit) => {
                try {
                  const st = await client2.getCombinedCommitStatus(owner, repo, commit.oid)
                  if (st?.ok && st.data?.state) {
                    commit.ciStatus = st.data.state
                  }
                } catch (error) { bestEffort("routes:444", error);  /* ignore commit status failure */ }
              })
            )
            graphRes.data.baseUrl = cfg.baseUrl
            graphRes.data.owner = owner
            graphRes.data.repo = repo
          }
        } catch (error) { bestEffort("routes:451", error);  /* ignore Gitea enrichment failures */ }
      }
      writeJson(res, 200, graphRes)
    },
  }), 'dsh-gitea: /git-graph')
  // #255: Server-Sent Events (SSE) streaming endpoint
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/dsh-gitea/sse',
    handler: async (req, res) => {
      if (req.method !== 'GET') {
        writeJson(res, 405, { ok: false, error: { code: 'method', message: 'GET' } })
        return
      }
      if (rejectUntrustedRequest(req, res, routeOptions())) return

      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      })
      res.write(': connected\n\n')
      res.write(`event: ready\ndata: ${JSON.stringify({ ok: true, timestamp: Date.now() })}\n\n`)

      let unsubscribe = null
      if (giteaEventsService && typeof giteaEventsService.subscribe === 'function') {
        unsubscribe = giteaEventsService.subscribe((safeEv) => {
          try {
            res.write(`event: gitea-event\ndata: ${JSON.stringify(safeEv)}\n\n`)
          } catch {
            if (unsubscribe) { unsubscribe(); unsubscribe = null }
          }
        })
      }

      const pingTimer = setInterval(() => {
        try {
          res.write(`event: ping\ndata: ${JSON.stringify({ time: Date.now() })}\n\n`)
        } catch {
          clearInterval(pingTimer)
          if (unsubscribe) { unsubscribe(); unsubscribe = null }
        }
      }, 20_000)

      req.on('close', () => {
        clearInterval(pingTimer)
        if (unsubscribe) { unsubscribe(); unsubscribe = null }
      })
    },
  }), 'dsh-gitea: /sse')

  // #255: One-Click Release Assistant endpoint
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/dsh-gitea/release-assistant',
    handler: async (req, res) => {
      if (rejectUntrustedRequest(req, res, routeOptions())) return
      const { runReleaseAssistant } = await import('./release-assistant.js')
      if (req.method === 'GET') {
        let targetVersion = ''
        try {
          const parsedUrl = new URL(req.url, 'http://dsh.local')
          targetVersion = parsedUrl.searchParams.get('targetVersion') || ''
        } catch (error) { bestEffort("routes:515", error);  /* ignore */ }
        const result = await runReleaseAssistant({ action: 'preflight', targetVersion }, { execFile, cwd: process.cwd() })
        writeJson(res, 200, result)
        return
      }
      if (req.method === 'POST') {
        if (rejectUntrustedWrite(req, res, routeOptions())) return
        let raw
        try { raw = await readBody(req) } catch (e) {
          writeJson(res, 400, { ok: false, error: { code: 'body', message: e.message } })
          return
        }
        let payload
        try { payload = JSON.parse(raw.toString('utf8') || '{}') } catch {
          writeJson(res, 400, { ok: false, error: { code: 'json', message: 'invalid json' } })
          return
        }
        if (payload && typeof payload === 'object') {
          const requestedCwd = typeof payload.cwd === 'string' ? payload.cwd.trim() : ''
          if (requestedCwd && !pinnedRepoDirFor(requestedCwd)) {
            writeJson(res, 403, { ok: false, error: { code: 'cwd', message: 'cwd is not a session-pinned repository directory' } })
            return
          }
          if (payload.checkTests === true && payload.confirm !== true) {
            writeJson(res, 400, { ok: false, error: { code: 'confirm', message: 'checkTests requires confirm: true' } })
            return
          }
        }
        const result = await runReleaseAssistant(payload, { execFile, cwd: process.cwd() })
        writeJson(res, 200, result)
        return
      }
      writeJson(res, 405, { ok: false, error: { code: 'method', message: 'GET or POST' } })
    },
  }), 'dsh-gitea: /release-assistant')

  // PR Review Workbench: read-first brief for a pull request.
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/dsh-gitea/pr-brief',
    handler: async (req, res) => {
      if (req.method !== 'GET') {
        writeJson(res, 405, { ok: false, error: { code: 'method', message: 'GET' } })
        return
      }
      if (rejectUntrustedRequest(req, res, routeOptions())) return
      let number = 0
      let owner = ''
      let repo = ''
      let cwd = ''
      try {
        const parsedUrl = new URL(req.url, 'http://dsh.local')
        number = Number(parsedUrl.searchParams.get('number') || parsedUrl.searchParams.get('pr_number') || 0)
        owner = String(parsedUrl.searchParams.get('owner') || '').trim()
        repo = String(parsedUrl.searchParams.get('repo') || '').trim()
        cwd = String(parsedUrl.searchParams.get('cwd') || '').trim()
      } catch (error) { bestEffort("routes:571", error);  /* ignore malformed url */ }
      if (!Number.isFinite(number) || number <= 0) {
        writeJson(res, 400, { ok: false, error: { code: 'number', message: 'A positive PR number is required' } })
        return
      }
      if (cwd && !pinnedRepoDirFor(cwd)) {
        writeJson(res, 403, { ok: false, error: { code: 'cwd', message: 'cwd is not a session-pinned repository directory' } })
        return
      }
      const cfg = live()
      const token = await resolveToken(cfg.tokenEnv)
      if (!cfg.baseUrl || !token) {
        writeJson(res, 200, { ok: false, error: 'Gitea instance or credential not configured' })
        return
      }
      const client = clientFor(cfg, token)
      const { buildPrBrief } = await import('./pr-brief.js')
      const result = await buildPrBrief({
        owner: owner || cfg.defaultOwner || '',
        repo: repo || cfg.defaultRepo || '',
        number,
        cwd,
      }, {
        client,
        settings: cfg,
        execFile,
        gitWrapper: cfg.gitWrapper,
      })
      writeJson(res, 200, result)
    },
  }), 'dsh-gitea: /pr-brief')

  // #252: Gitea Hub endpoint (Assigned issues, Open PRs)
  // handleHubRequest is imported statically: any await before the hub route
  // reads its POST body can let request events pass before readBody attaches
  // its listeners and would hang the request forever (issue #388).
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/dsh-gitea/hub',
    handler: async (req, res) => {
      await handleHubRequest(req, res, {
        cfg: live(),
        options,
        ctx,
        execFile,
        readBody,
        writeJson,
        routeOptions,
        GiteaClient,
        resolveToken,
      })
    },
  }), 'dsh-gitea: /hub')
}
