/**
 * Declarative Gitea automation rules.
 *
 * Rules live in a repository-relative JSON file (default .gitea/automation.json)
 * and describe webhook-like conditions plus a small allowlist of issue/PR
 * actions. Mutations are always gated: the tool requires confirm: true and the
 * automationEnabled setting; automatic webhook execution additionally requires
 * automationEnabled and skips rules marked requiresConfirmation.
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import { globToRegex } from './policy-code.js'
import { appendAuditEntry } from './audit-store.js'

export const AUTOMATION_FILE = '.gitea/automation.json'
export const AUTOMATION_MAX_RULES = 100
export const AUTOMATION_MAX_ACTIONS = 20
const AUTOMATION_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/
const ASSIGNEE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const ACTION_TYPES = new Set(['add_labels', 'remove_labels', 'set_labels', 'comment', 'close', 'assign'])
const CONDITION_KEYS = new Set([
  'event', 'action', 'labelsAny', 'labelsAll', 'labelsNone', 'titleMatches', 'bodyMatches',
  'paths', 'author', 'branch', 'baseBranch', 'draft', 'repository',
])
const RULE_KEYS = new Set(['id', 'description', 'when', 'then', 'enabled', 'requiresConfirmation'])
const ACTION_KEYS = {
  add_labels: new Set(['type', 'labels']),
  remove_labels: new Set(['type', 'labels']),
  set_labels: new Set(['type', 'labels']),
  comment: new Set(['type', 'body']),
  close: new Set(['type']),
  assign: new Set(['type', 'assignee']),
}

export function normalizeRulesPath(value = AUTOMATION_FILE) {
  const raw = String(value || '').trim().replace(/\\/g, '/')
  if (!raw || raw.includes('\0') || raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) {
    return { ok: false, error: 'Rules path must be a repository-relative path.' }
  }
  const segments = raw.split('/').filter((segment) => segment !== '')
  if (segments.length === 0 || segments.some((segment) => segment === '.' || segment === '..')) {
    return { ok: false, error: 'Rules path must not contain traversal segments.' }
  }
  return { ok: true, path: segments.join('/') }
}

function isStringArray(value) {
  return Array.isArray(value) && value.every((item) => typeof item === 'string' && item.length > 0)
}

function normalizeStringList(value) {
  if (typeof value === 'string' && value) return [value]
  if (isStringArray(value)) return value
  return null
}

function validateCondition(when, index) {
  const errors = []
  if (!when || typeof when !== 'object' || Array.isArray(when)) {
    return [`rules[${index}].when must be an object`]
  }
  const keys = Object.keys(when)
  if (keys.length === 0) errors.push(`rules[${index}].when must contain at least one condition`)
  for (const key of keys) {
    if (!CONDITION_KEYS.has(key)) {
      errors.push(`rules[${index}].when.${key} is not a supported condition`)
      continue
    }
    const value = when[key]
    if (key === 'event' || key === 'action' || key === 'author' || key === 'branch' || key === 'baseBranch') {
      const list = normalizeStringList(value)
      if (!list || list.some((item) => item.length > 128)) {
        errors.push(`rules[${index}].when.${key} must be a string or non-empty array of strings (max 128 chars)`)
      }
      continue
    }
    if (key === 'labelsAny' || key === 'labelsAll' || key === 'labelsNone') {
      if (!isStringArray(value) || value.length > 20 || value.some((label) => label.length > 64)) {
        errors.push(`rules[${index}].when.${key} must be an array of up to 20 label names (max 64 chars)`)
      }
      continue
    }
    if (key === 'titleMatches' || key === 'bodyMatches') {
      if (typeof value !== 'string' || !value || value.length > 500) {
        errors.push(`rules[${index}].when.${key} must be a regex string (max 500 chars)`)
        continue
      }
      try {
        new RegExp(value)
      } catch (err) {
        errors.push(`rules[${index}].when.${key} is not a valid regex: ${err.message}`)
      }
      continue
    }
    if (key === 'paths') {
      if (!isStringArray(value) || value.length === 0 || value.length > 30 || value.some((pattern) => pattern.length > 200)) {
        errors.push(`rules[${index}].when.paths must be a non-empty array of up to 30 glob patterns (max 200 chars)`)
        continue
      }
      for (const pattern of value) {
        if (!globToRegex(pattern)) errors.push(`rules[${index}].when.paths has an invalid glob: ${pattern}`)
      }
      continue
    }
    if (key === 'draft') {
      if (typeof value !== 'boolean') errors.push(`rules[${index}].when.draft must be a boolean`)
      continue
    }
    if (key === 'repository') {
      if (typeof value !== 'string' || !/^[^/\s]+\/[^/\s]+$/.test(value)) {
        errors.push(`rules[${index}].when.repository must be "owner/repo"`)
      }
    }
  }
  return errors
}

function validateAction(action, index, actionIndex) {
  const prefix = `rules[${index}].then[${actionIndex}]`
  if (!action || typeof action !== 'object' || Array.isArray(action)) return [`${prefix} must be an object`]
  const errors = []
  if (!ACTION_TYPES.has(action.type)) {
    return [`${prefix}.type must be one of: ${[...ACTION_TYPES].join(', ')}`]
  }
  const allowedKeys = ACTION_KEYS[action.type]
  for (const key of Object.keys(action)) {
    if (!allowedKeys.has(key)) errors.push(`${prefix}.${key} is not valid for action ${action.type}`)
  }
  if (action.type === 'add_labels' || action.type === 'remove_labels' || action.type === 'set_labels') {
    if (!isStringArray(action.labels) || action.labels.length > 20 || action.labels.some((label) => label.length > 64)) {
      errors.push(`${prefix}.labels must be an array of up to 20 label names (max 64 chars)`)
    }
    if (action.type !== 'set_labels' && Array.isArray(action.labels) && action.labels.length === 0) {
      errors.push(`${prefix}.labels must not be empty`)
    }
    for (const label of Array.isArray(action.labels) ? action.labels : []) {
      if (typeof label === 'string' && (/[\u0000-\u001f\u007f]/.test(label) || label.trim() !== label)) {
        errors.push(`${prefix}.labels contains an unsafe label name`)
      }
    }
  }
  if (action.type === 'comment') {
    if (typeof action.body !== 'string' || action.body.trim().length === 0 || action.body.length > 5000) {
      errors.push(`${prefix}.body must be a non-empty string (max 5000 chars)`)
    }
  }
  if (action.type === 'assign') {
    if (typeof action.assignee !== 'string' || !ASSIGNEE_RE.test(action.assignee)) {
      errors.push(`${prefix}.assignee must be a valid username`)
    }
  }
  return errors
}

export function validateAutomationRules(input) {
  const errors = []
  const warnings = []
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['Automation rules document must be a JSON object.'], warnings, rules: [] }
  }
  for (const key of Object.keys(input)) {
    if (key !== 'version' && key !== 'rules' && key !== 'description') {
      errors.push(`Unknown top-level field: ${key}`)
    }
  }
  if (input.version !== undefined && input.version !== 1) {
    errors.push('version must be 1')
  }
  if (input.description !== undefined && (typeof input.description !== 'string' || input.description.length > 500)) {
    errors.push('description must be a string (max 500 chars)')
  }
  if (!Array.isArray(input.rules)) {
    errors.push('rules must be an array')
    return { ok: false, errors, warnings, rules: [] }
  }
  if (input.rules.length > AUTOMATION_MAX_RULES) {
    errors.push(`rules must contain at most ${AUTOMATION_MAX_RULES} entries`)
  }
  const seen = new Set()
  input.rules.forEach((rule, index) => {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
      errors.push(`rules[${index}] must be an object`)
      return
    }
    for (const key of Object.keys(rule)) {
      if (!RULE_KEYS.has(key)) errors.push(`rules[${index}].${key} is not a supported rule field`)
    }
    if (typeof rule.id !== 'string' || !AUTOMATION_ID_RE.test(rule.id)) {
      errors.push(`rules[${index}].id must match ${AUTOMATION_ID_RE}`)
    } else if (seen.has(rule.id)) {
      errors.push(`Duplicate rule id: ${rule.id}`)
    } else {
      seen.add(rule.id)
    }
    if (rule.description !== undefined && (typeof rule.description !== 'string' || rule.description.length > 300)) {
      errors.push(`rules[${index}].description must be a string (max 300 chars)`)
    }
    if (rule.enabled !== undefined && typeof rule.enabled !== 'boolean') {
      errors.push(`rules[${index}].enabled must be a boolean`)
    }
    if (rule.requiresConfirmation !== undefined && typeof rule.requiresConfirmation !== 'boolean') {
      errors.push(`rules[${index}].requiresConfirmation must be a boolean`)
    }
    errors.push(...validateCondition(rule.when, index))
    if (!Array.isArray(rule.then) || rule.then.length === 0 || rule.then.length > AUTOMATION_MAX_ACTIONS) {
      errors.push(`rules[${index}].then must be a non-empty array (max ${AUTOMATION_MAX_ACTIONS} actions)`)
    } else {
      rule.then.forEach((action, actionIndex) => {
        errors.push(...validateAction(action, index, actionIndex))
      })
    }
  })
  return { ok: errors.length === 0, errors, warnings, rules: errors.length === 0 ? input.rules : [] }
}

function parseRulesJson(text, source, filePath) {
  let parsed
  try {
    parsed = JSON.parse(String(text || ''))
  } catch (err) {
    return { ok: false, source, path: filePath, errors: [`Invalid JSON in ${source} ${filePath}: ${err.message}`], warnings: [] }
  }
  const validation = validateAutomationRules(parsed)
  if (!validation.ok) {
    return { ok: false, source, path: filePath, errors: validation.errors, warnings: validation.warnings, data: parsed }
  }
  return {
    ok: true,
    source,
    path: filePath,
    version: parsed.version ?? 1,
    data: parsed,
    rules: parsed.rules,
    warnings: validation.warnings,
  }
}

async function readLocalRules(cwd, rootRel) {
  let root
  try {
    root = await fs.realpath(path.resolve(cwd))
  } catch (err) {
    if (err && err.code === 'ENOENT') return { found: false }
    return { found: false, error: `Failed to resolve repository directory: ${err.message}` }
  }
  const full = path.resolve(root, rootRel)
  const relative = path.relative(root, full)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    return { found: false, error: 'Rules path escapes the repository directory.' }
  }
  let realFile
  try {
    realFile = await fs.realpath(full)
  } catch (err) {
    if (err && err.code === 'ENOENT') return { found: false }
    return { found: false, error: `Failed to resolve ${rootRel}: ${err.message}` }
  }
  const realRelative = path.relative(root, realFile)
  if (!realRelative || realRelative.startsWith('..') || path.isAbsolute(realRelative)) {
    return { found: false, error: 'Rules path escapes the repository directory.' }
  }
  try {
    const text = await fs.readFile(realFile, 'utf8')
    return { found: true, text }
  } catch (err) {
    if (err && err.code === 'ENOENT') return { found: false }
    return { found: false, error: `Failed to read ${rootRel}: ${err.message}` }
  }
}

async function readRemoteRules(client, owner, repo, rootRel) {
  if (!client || typeof client.getContents !== 'function' || !owner || !repo) return { found: false }
  try {
    const res = await client.getContents(owner, repo, rootRel)
    if (!res?.ok || !res.data) {
      if (res?.status === 404) return { found: false }
      return { found: false, error: res?.error || `HTTP ${res?.status || 0}` }
    }
    const raw = typeof res.data === 'string' ? res.data : res.data.content
    if (typeof raw !== 'string') return { found: false, error: 'rules file response has no content' }
    const text = res.data && res.data.encoding === 'base64'
      ? Buffer.from(raw, 'base64').toString('utf8')
      : (res.data && res.data.content ? Buffer.from(raw, 'base64').toString('utf8') : raw)
    return { found: true, text }
  } catch (err) {
    return { found: false, error: err?.message || String(err) }
  }
}

export async function loadAutomationRules({
  cwd = '',
  file = AUTOMATION_FILE,
  client = null,
  owner = '',
  repo = '',
} = {}) {
  const normalized = normalizeRulesPath(file)
  if (!normalized.ok) return { ok: false, source: 'none', path: String(file || ''), errors: [normalized.error], warnings: [] }
  const rootRel = normalized.path
  if (cwd) {
    const local = await readLocalRules(cwd, rootRel)
    if (local.found) return parseRulesJson(local.text, 'local', rootRel)
    if (local.error) return { ok: false, source: 'local', path: rootRel, errors: [local.error], warnings: [] }
  }
  const remote = await readRemoteRules(client, owner, repo, rootRel)
  if (remote.found) return parseRulesJson(remote.text, 'remote', rootRel)
  if (remote.error) {
    return { ok: false, source: 'remote', path: rootRel, errors: [`Failed to load ${rootRel} from Gitea: ${remote.error}`], warnings: [] }
  }
  return { ok: false, source: 'none', path: rootRel, notFound: true, errors: [`Automation rules file not found: ${rootRel}`], warnings: [] }
}

export function extractFilesFromPayload(payload = {}) {
  const files = new Set()
  const add = (value) => {
    if (typeof value === 'string' && value) files.add(value.replace(/\\/g, '/'))
  }
  const p = payload && typeof payload === 'object' ? payload : {}
  if (Array.isArray(p.files)) {
    for (const file of p.files) add(typeof file === 'string' ? file : (file && (file.filename || file.path)))
  }
  if (p.pull_request && Array.isArray(p.pull_request.files)) {
    for (const file of p.pull_request.files) add(typeof file === 'string' ? file : (file && (file.filename || file.path)))
  }
  if (Array.isArray(p.commits)) {
    for (const commit of p.commits) {
      if (!commit || typeof commit !== 'object') continue
      for (const key of ['added', 'modified', 'removed']) {
        if (Array.isArray(commit[key])) commit[key].forEach(add)
      }
      if (Array.isArray(commit.files)) commit.files.forEach((file) => add(file && (file.filename || file.path)))
    }
  }
  return [...files]
}

export function buildAutomationContext({ event = '', action = '', payload = {}, files = [], owner = '', repo = '' } = {}) {
  const p = payload && typeof payload === 'object' ? payload : {}
  const issue = p.issue && typeof p.issue === 'object' ? p.issue : {}
  const pr = p.pull_request && typeof p.pull_request === 'object' ? p.pull_request : {}
  const repoObj = p.repository && typeof p.repository === 'object' ? p.repository : {}
  const fullName = String(repoObj.full_name || p.full_name || '').trim()
  const [fullOwner, fullRepo] = fullName.includes('/') ? fullName.split('/', 2) : ['', '']
  const ownerName = String(owner || repoObj.owner?.login || repoObj.owner?.username || repoObj.owner?.name || fullOwner || '').trim()
  const repoName = String(repo || repoObj.name || fullRepo || '').trim()
  const labelRows = Array.isArray(issue.labels) ? issue.labels
    : (Array.isArray(pr.labels) ? pr.labels : (Array.isArray(p.labels) ? p.labels : []))
  const labels = new Set()
  for (const label of labelRows) {
    const name = typeof label === 'string' ? label : label?.name
    if (name) labels.add(String(name).toLowerCase())
  }
  if (p.label?.name) labels.add(String(p.label.name).toLowerCase())
  const numberRaw = p.number ?? issue.number ?? pr.number ?? p.pull_request?.number
  const number = Number.isFinite(Number(numberRaw)) && Number(numberRaw) > 0 ? Number(numberRaw) : null
  const senderLogin = p.sender?.login || p.sender?.username || p.user?.login || p.comment?.user?.login || pr.user?.login || issue.user?.login || ''
  const refBranch = typeof p.ref === 'string' ? p.ref.replace(/^refs\/heads\//, '') : ''
  const changedFiles = Array.isArray(files) && files.length > 0 ? files.map(String) : extractFilesFromPayload(p)
  return {
    event: String(event || '').toLowerCase(),
    action: String(action || p.action || '').toLowerCase(),
    payload: p,
    owner: ownerName,
    repo: repoName,
    repository: ownerName && repoName ? `${ownerName}/${repoName}` : fullName,
    number,
    title: String(issue.title || pr.title || p.title || ''),
    body: String(issue.body || pr.body || p.comment?.body || p.body || ''),
    author: String(senderLogin || '').toLowerCase(),
    labels: [...labels],
    branch: String(pr.head?.ref || p.head?.ref || refBranch || p.branch || ''),
    baseBranch: String(pr.base?.ref || p.base?.ref || p.base_branch || ''),
    draft: p.pull_request?.draft ?? p.draft,
    files: changedFiles,
    state: String(issue.state || pr.state || ''),
  }
}

function matchStringList(value, candidates) {
  const list = normalizeStringList(value)
  if (!list) return false
  const normalized = candidates.filter(Boolean).map((item) => String(item).toLowerCase())
  return list.some((item) => {
    const target = String(item).toLowerCase()
    if (target.includes('*')) {
      const re = globToRegex(target)
      return Boolean(re && normalized.some((candidate) => re.test(candidate)))
    }
    return normalized.includes(target)
  })
}

function matchRegex(pattern, text) {
  try {
    return new RegExp(pattern).test(String(text || ''))
  } catch {
    return false
  }
}

export function evaluateAutomationCondition(when, context) {
  if (!when || typeof when !== 'object') return false
  if (when.event !== undefined && !matchStringList(when.event, [context.event])) return false
  if (when.action !== undefined && !matchStringList(when.action, [context.action])) return false
  if (when.author !== undefined && !matchStringList(when.author, [context.author])) return false
  if (when.branch !== undefined && !matchStringList(when.branch, [context.branch])) return false
  if (when.baseBranch !== undefined && !matchStringList(when.baseBranch, [context.baseBranch])) return false
  if (when.repository !== undefined && String(when.repository).toLowerCase() !== String(context.repository).toLowerCase()) return false
  if (when.draft !== undefined && Boolean(context.draft) !== when.draft) return false
  const labels = new Set(context.labels || [])
  if (Array.isArray(when.labelsAny) && !when.labelsAny.some((label) => labels.has(String(label).toLowerCase()))) return false
  if (Array.isArray(when.labelsAll) && !when.labelsAll.every((label) => labels.has(String(label).toLowerCase()))) return false
  if (Array.isArray(when.labelsNone) && when.labelsNone.some((label) => labels.has(String(label).toLowerCase()))) return false
  if (when.titleMatches !== undefined && !matchRegex(when.titleMatches, context.title)) return false
  if (when.bodyMatches !== undefined && !matchRegex(when.bodyMatches, context.body)) return false
  if (Array.isArray(when.paths)) {
    const files = Array.isArray(context.files) ? context.files : []
    const matched = when.paths.some((pattern) => {
      const re = globToRegex(pattern)
      return Boolean(re && files.some((file) => re.test(String(file))))
    })
    if (!matched) return false
  }
  return true
}

export function renderAutomationTemplate(template, context = {}) {
  const vars = {
    title: context.title || '',
    body: context.body || '',
    author: context.author || '',
    number: context.number == null ? '' : String(context.number),
    owner: context.owner || '',
    repo: context.repo || '',
    event: context.event || '',
    action: context.action || '',
    branch: context.branch || '',
    baseBranch: context.baseBranch || '',
  }
  return String(template || '').replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_match, key) => {
    const value = vars[key]
    return value === undefined ? '' : String(value)
  }).slice(0, 5000)
}

function planAutomationAction(action, context) {
  if (action.type === 'comment') {
    return { type: 'comment', body: renderAutomationTemplate(action.body, context) }
  }
  if (action.type === 'assign') return { type: 'assign', assignee: action.assignee }
  if (action.type === 'close') return { type: 'close' }
  return { type: action.type || 'set_labels', labels: Array.isArray(action.labels) ? action.labels.map(String) : [] }
}

function ruleActions(rule, context) {
  return (Array.isArray(rule.then) ? rule.then : []).map((action) => planAutomationAction(action, context))
}

export function simulateAutomationRules({ rules = [], event = '', action = '', payload = {}, files = [], owner = '', repo = '', ruleId = '' } = {}) {
  const context = buildAutomationContext({ event, action, payload, files, owner, repo })
  const matched = []
  const skipped = []
  for (const rule of rules) {
    if (!rule || typeof rule !== 'object') continue
    if (ruleId && rule.id !== ruleId) continue
    if (rule.enabled === false) {
      skipped.push({ id: rule.id || '', reason: 'disabled' })
      continue
    }
    if (evaluateAutomationCondition(rule.when, context)) {
      matched.push({
        id: rule.id || '',
        description: rule.description || '',
        requiresConfirmation: rule.requiresConfirmation === true,
        actions: ruleActions(rule, context),
      })
    }
  }
  return {
    ok: true,
    data: {
      dryRun: true,
      event: context.event,
      action: context.action,
      repository: context.repository,
      number: context.number,
      matched,
      skipped,
    },
  }
}

async function fetchLabelMap(client, owner, repo) {
  const map = new Map()
  for (let page = 1; page <= 5; page += 1) {
    const res = await client.listLabels(owner, repo, { limit: 100, page })
    if (!res?.ok) return { ok: false, error: res?.error || 'listLabels failed' }
    const rows = Array.isArray(res.data) ? res.data : []
    for (const row of rows) {
      if (row && row.name != null && row.id != null) map.set(String(row.name).toLowerCase(), Number(row.id))
    }
    if (rows.length < 100) break
  }
  return { ok: true, map }
}

function resolveLabelIds(labels, labelMap) {
  const ids = []
  const missing = []
  for (const label of labels) {
    const id = labelMap.get(String(label).toLowerCase())
    if (id === undefined || id === null) missing.push(label)
    else if (!ids.includes(id)) ids.push(id)
  }
  return { ids, missing }
}

async function currentIssueLabels(client, owner, repo, number, labelMap) {
  if (typeof client.getIssue !== 'function') {
    return { ok: false, error: 'getIssue is required to preserve existing labels.' }
  }
  const res = await client.getIssue(owner, repo, number).catch((err) => ({ ok: false, error: err?.message || String(err) }))
  if (!res?.ok) return { ok: false, error: res?.error || 'getIssue failed' }
  const rows = Array.isArray(res.data?.labels) ? res.data.labels : []
  const names = []
  const ids = []
  for (const label of rows) {
    const name = String(label?.name ?? label).toLowerCase()
    names.push(name)
    const directId = Number(label && typeof label === 'object' ? label.id : NaN)
    if (Number.isFinite(directId) && directId > 0) {
      ids.push(directId)
      continue
    }
    const mapped = labelMap?.get(name)
    if (Number.isFinite(mapped) && mapped > 0) ids.push(mapped)
  }
  return { ok: true, names, ids }
}

async function executeAutomationAction(plan, context, client, state) {
  const owner = context.owner
  const repo = context.repo
  const number = context.number
  if (plan.type === 'comment' || plan.type === 'close' || plan.type === 'assign' || plan.type.endsWith('_labels')) {
    if (!client) return { type: plan.type, ok: false, error: 'Gitea client is not configured.' }
    if (!owner || !repo || !number) return { type: plan.type, ok: false, error: 'Rule requires a repository and issue/PR number.' }
  }
  try {
    if (plan.type === 'comment') {
      const res = await client.commentIssue(owner, repo, number, plan.body)
      return { type: 'comment', ok: Boolean(res?.ok), ...(res?.ok ? {} : { error: res?.error || 'comment failed' }) }
    }
    if (plan.type === 'close') {
      const res = await client.closeIssue(owner, repo, number)
      return { type: 'close', ok: Boolean(res?.ok), ...(res?.ok ? {} : { error: res?.error || 'close failed' }) }
    }
    if (plan.type === 'assign') {
      const res = await client.setIssueAssignee(owner, repo, number, plan.assignee)
      return { type: 'assign', ok: Boolean(res?.ok), ...(res?.ok ? {} : { error: res?.error || 'assign failed' }) }
    }
    if (!state.labelsPromise) state.labelsPromise = fetchLabelMap(client, owner, repo)
    const labelState = await state.labelsPromise
    if (!labelState.ok) return { type: plan.type, ok: false, error: labelState.error }
    const labelMap = labelState.map
    const { ids: requestedIds, missing } = resolveLabelIds(plan.labels, labelMap)
    if (missing.length > 0) {
      return { type: plan.type, ok: false, error: `Label(s) not found: ${missing.join(', ')}` }
    }
    const current = await currentIssueLabels(client, owner, repo, number, labelMap)
    if (current.ok === false && plan.type !== 'set_labels') {
      return { type: plan.type, ok: false, error: current.error }
    }
    let currentIds = current.ok && Array.isArray(current.ids) ? current.ids : []
    if (current.ok && currentIds.length === 0 && Array.isArray(current.names) && current.names.length > 0) {
      currentIds = current.names.map((name) => labelMap.get(name)).filter((id) => id !== undefined)
    }
    let nextIds = requestedIds
    if (plan.type === 'add_labels') {
      nextIds = [...new Set([...currentIds, ...requestedIds])]
      if (nextIds.length === currentIds.length) {
        return { type: 'add_labels', ok: true, detail: 'Labels already present.' }
      }
    } else if (plan.type === 'remove_labels') {
      const removeSet = new Set(requestedIds)
      nextIds = currentIds.filter((id) => !removeSet.has(id))
      if (nextIds.length === currentIds.length) {
        return { type: 'remove_labels', ok: true, detail: 'Labels already absent.' }
      }
    }
    const res = await client.setIssueLabels(owner, repo, number, nextIds)
    return { type: plan.type, ok: Boolean(res?.ok), ...(res?.ok ? {} : { error: res?.error || 'setIssueLabels failed' }) }
  } catch (err) {
    return { type: plan.type, ok: false, error: err?.message || String(err) }
  }
}

export async function runAutomationRules({
  rules = [],
  event = '',
  action = '',
  payload = {},
  files = [],
  owner = '',
  repo = '',
  client = null,
  confirm = false,
  source = 'manual',
  ruleId = '',
  respectRequiresConfirmation = false,
} = {}) {
  if (confirm !== true) {
    return { ok: false, error: 'Running automation rules requires confirm: true (boolean).' }
  }
  const context = buildAutomationContext({ event, action, payload, files, owner, repo })
  const matched = []
  const results = []
  for (const rule of rules) {
    if (!rule || typeof rule !== 'object') continue
    if (ruleId && rule.id !== ruleId) continue
    if (rule.enabled === false) continue
    if (!evaluateAutomationCondition(rule.when, context)) continue
    matched.push(rule.id)
    if (respectRequiresConfirmation && rule.requiresConfirmation === true) {
      results.push({ id: rule.id, skipped: true, reason: 'requiresConfirmation', ok: true, actions: [] })
      continue
    }
    const state = { labelsPromise: null }
    const plans = ruleActions(rule, context)
    const actionResults = []
    for (const plan of plans) {
      const actionResult = await executeAutomationAction(plan, context, client, state)
      actionResults.push(actionResult)
    }
    const ok = actionResults.every((entry) => entry.ok)
    const record = { id: rule.id, ok, actions: actionResults }
    results.push(record)
    appendAuditEntry({
      action: 'automation',
      source,
      ruleId: rule.id,
      event: context.event,
      repo: context.repository,
      number: context.number,
      ok,
      dryRun: false,
      actions: actionResults,
    })
  }
  const executed = results.filter((entry) => !entry.skipped)
  return {
    ok: executed.every((entry) => entry.ok),
    data: {
      dryRun: false,
      event: context.event,
      action: context.action,
      repository: context.repository,
      number: context.number,
      matched,
      results,
    },
  }
}

async function resolveAutomationFiles({ rules, event, payload, files, client, owner, repo }) {
  if (Array.isArray(files) && files.length > 0) return files.map(String)
  const fromPayload = extractFilesFromPayload(payload)
  if (fromPayload.length > 0) return fromPayload
  const needsPaths = (rules || []).some((rule) => rule && rule.enabled !== false && Array.isArray(rule.when?.paths))
  if (!needsPaths || event !== 'pull_request' || !client || typeof client.listPullFiles !== 'function') return []
  const context = buildAutomationContext({ event, action: payload?.action, payload, owner, repo })
  const number = context.number
  if (!number || !context.owner || !context.repo) return []
  try {
    const res = await client.listPullFiles(context.owner, context.repo, number, { limit: 100 })
    if (!res?.ok || !Array.isArray(res.data)) return []
    return res.data.map((file) => file?.filename || file?.path).filter(Boolean)
  } catch {
    return []
  }
}

export async function runWebhookAutomation({
  event = '',
  action = '',
  payload = {},
  files = [],
  cfg = {},
  client = null,
  owner = '',
  repo = '',
  rulesFile = AUTOMATION_FILE,
} = {}) {
  if (!cfg || cfg.automationEnabled !== true) {
    return { ok: true, skipped: true, reason: 'automation disabled' }
  }
  if (!client) return { ok: true, skipped: true, reason: 'Gitea client unavailable' }
  const loaded = await loadAutomationRules({ file: rulesFile, client, owner, repo })
  if (!loaded.ok) {
    if (loaded.notFound) return { ok: true, skipped: true, reason: 'no rules file' }
    return { ok: false, error: loaded.errors?.[0] || 'invalid automation rules' }
  }
  const resolvedFiles = await resolveAutomationFiles({ rules: loaded.rules, event, payload, files, client, owner, repo })
  const run = await runAutomationRules({
    rules: loaded.rules,
    event,
    action,
    payload,
    files: resolvedFiles,
    owner,
    repo,
    client,
    confirm: true,
    source: 'webhook',
    respectRequiresConfirmation: true,
  })
  if (!run.ok) return run
  return {
    ok: true,
    data: {
      matched: run.data.matched,
      executed: run.data.results.filter((entry) => !entry.skipped).length,
      skippedRequiresConfirm: run.data.results.filter((entry) => entry.skipped).map((entry) => entry.id),
      results: run.data.results,
    },
  }
}
