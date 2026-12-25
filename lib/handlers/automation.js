import {
  AUTOMATION_FILE,
  loadAutomationRules,
  simulateAutomationRules,
  runAutomationRules,
} from '../automation-rules.js'
import { resolveRepo } from '../repo.js'

const AUTOMATION_TOOLS = new Set(['gitea_automation'])

export function isAutomationTool(name) {
  return AUTOMATION_TOOLS.has(name)
}

function resolveOwnerRepo(args, deps) {
  const settings = deps.settings || {}
  const resolved = resolveRepo({ args, settings, remoteUrl: deps.remoteUrl || '' })
  if (resolved.ok) return { owner: resolved.owner, repo: resolved.repo }
  return {
    owner: String(args.owner || settings.defaultOwner || '').trim(),
    repo: String(args.repo || settings.defaultRepo || '').trim(),
  }
}

export async function handleAutomationTool(name, args = {}, deps = {}) {
  if (!isAutomationTool(name)) return { ok: false, error: `Unknown automation tool: ${name}` }
  const action = String(args.action || 'read').toLowerCase()
  if (!['read', 'validate', 'simulate', 'run'].includes(action)) {
    return { ok: false, error: `Unknown automation action: ${String(args.action || '')}. Known actions: read, validate, simulate, run.` }
  }
  const settings = deps.settings || {}
  const rulesPath = args.rules_path || args.rulesPath || settings.automationRulesPath || AUTOMATION_FILE
  const cwd = String(args.cwd || deps.cwd || '').trim()
  const { owner, repo } = resolveOwnerRepo(args, deps)
  const canRemote = Boolean(deps.client && deps.configured?.baseUrl && deps.configured?.token && owner && repo)
  const client = canRemote ? deps.client : null

  if (action === 'run') {
    if (settings.automationEnabled !== true) {
      return { ok: false, error: 'Enable automationEnabled in Settings before executing automation rules.' }
    }
    if (args.confirm !== true) {
      return { ok: false, error: 'Running automation rules requires confirm: true (boolean).' }
    }
  }

  const loaded = await loadAutomationRules({
    cwd,
    file: rulesPath,
    client,
    owner,
    repo,
  })
  if (!loaded.ok) {
    return {
      ok: false,
      error: loaded.errors?.[0] || 'Failed to load automation rules.',
      data: {
        valid: false,
        source: loaded.source || 'none',
        path: loaded.path || rulesPath,
        errors: loaded.errors || [],
        warnings: loaded.warnings || [],
      },
    }
  }

  if (action === 'read') {
    return {
      ok: true,
      data: {
        source: loaded.source,
        path: loaded.path,
        version: loaded.version,
        count: loaded.rules.length,
        rules: loaded.rules,
      },
    }
  }

  if (action === 'validate') {
    return {
      ok: true,
      data: {
        valid: true,
        source: loaded.source,
        path: loaded.path,
        version: loaded.version,
        count: loaded.rules.length,
        errors: [],
        warnings: loaded.warnings || [],
      },
    }
  }

  if (!args.event) {
    return { ok: false, error: `event is required for action=${action} (for example "issues" or "pull_request").` }
  }
  const payload = args.payload && typeof args.payload === 'object' && !Array.isArray(args.payload) ? args.payload : {}
  const files = Array.isArray(args.files) ? args.files.map(String) : []
  const ruleId = String(args.rule_id || args.ruleId || '').trim()

  if (action === 'simulate') {
    const simulated = simulateAutomationRules({
      rules: loaded.rules,
      event: args.event,
      action: args.webhook_action || args.webhookAction || payload.action || '',
      payload,
      files,
      owner,
      repo,
      ruleId,
    })
    simulated.data.source = loaded.source
    simulated.data.path = loaded.path
    return simulated
  }

  if (!client) {
    return { ok: false, error: 'Running automation requires a configured Gitea instance, credential, owner, and repo.' }
  }
  const result = await runAutomationRules({
    rules: loaded.rules,
    event: args.event,
    action: args.webhook_action || args.webhookAction || payload.action || '',
    payload,
    files,
    owner,
    repo,
    client,
    confirm: true,
    source: 'manual',
    ruleId,
    respectRequiresConfirmation: false,
  })
  if (result?.data) {
    result.data.source = loaded.source
    result.data.path = loaded.path
  }
  return result
}
