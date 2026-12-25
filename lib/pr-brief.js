/**
 * PR Review Workbench: one read-first brief that composes PR metadata/diff,
 * merge readiness, CI status with optional RCA, policy-as-code, conflict
 * analysis (when a local checkout is supplied), and reviewer suggestions.
 * Mutating actions (comment, review, merge) require confirm: true and merge is
 * additionally blocked unless the readiness gate is green.
 */

import fs from 'node:fs/promises'
import { buildPrSummary } from './pr-summary.js'
import { buildPrReview } from './pr-review.js'
import { checkMergeReadiness } from './merge-gate.js'
import { suggestReviewers } from './reviewer-matcher.js'
import { analyzeMergeConflicts } from './conflict-assistant.js'
import { parsePolicy, validatePolicy, evaluatePolicy } from './policy-code.js'
import { runCiLogsAnalyze } from './ci-explainer.js'
import { appendAuditEntry } from './audit-store.js'

const MAX_BRIEF_FILES = 100

async function loadRemotePolicy(client, owner, repo, changedFiles) {
  if (!client || typeof client.getContents !== 'function') {
    return { present: false, note: 'Policy loading unavailable (no client).', violations: [] }
  }
  try {
    const res = await client.getContents(owner, repo, '.gitea/pr-policy.yml')
    if (!res?.ok || !res.data) {
      if (res?.status === 404) {
        return { present: false, note: 'Policy file not found (.gitea/pr-policy.yml)', violations: [] }
      }
      return {
        present: false,
        error: res?.error || `Policy fetch failed (HTTP ${res?.status || 0})`,
        violations: [],
      }
    }
    const content = res.data.content
    const text = res.data.encoding === 'base64' || res.data.content
      ? Buffer.from(String(content || ''), 'base64').toString('utf8')
      : String(content || '')
    const parsed = parsePolicy(text)
    if (!parsed.ok) return { present: true, error: parsed.error, errors: [parsed.error], violations: [] }
    const validation = validatePolicy(parsed.data)
    const evaluation = evaluatePolicy(parsed.data, changedFiles)
    return {
      present: true,
      policy: parsed.data,
      validation,
      errors: Array.isArray(validation.errors) ? validation.errors : [],
      violations: evaluation.violations || [],
    }
  } catch (err) {
    return { present: false, error: err?.message || String(err), violations: [] }
  }
}

async function loadConflicts(args, deps, issuer) {
  const cwd = String(args.cwd || deps.cwd || '').trim()
  if (!cwd) return { available: false, reason: 'No local checkout cwd provided.' }
  try {
    const result = await analyzeMergeConflicts({
      owner: args.owner,
      repo: args.repo,
      pr_number: issuer,
      cwd,
    }, {
      ...deps,
      cwd,
      gitWrapper: deps.gitWrapper || deps.settings?.gitWrapper || 'git',
    })
    if (!result?.ok) return { available: false, error: result?.error || 'Conflict analysis failed.' }
    const data = result.data || {}
    return {
      available: true,
      clean: data.clean !== false,
      conflictsCount: Number(data.conflictsCount) || 0,
      files: (Array.isArray(data.files) ? data.files : []).map((file) => ({
        file: file.file,
        hunksCount: Number(file.hunksCount) || 0,
      })),
      summary: data.summary || '',
    }
  } catch (err) {
    return { available: false, error: err?.message || String(err) }
  }
}

async function loadReviewers(args, deps, issuer) {
  const cwd = String(args.cwd || deps.cwd || '').trim()
  try {
    const result = await suggestReviewers({
      owner: args.owner,
      repo: args.repo,
      pr_number: issuer,
      cwd,
    }, {
      ...deps,
      readFile: fs.readFile,
      cwd,
    })
    if (!result?.ok) return { available: false, error: result?.error || 'Reviewer suggestion failed.', reviewers: [] }
    const data = result.data || {}
    return {
      available: true,
      codeownersFound: Boolean(data.codeownersFound),
      codeownersLocation: data.codeownersLocation || null,
      reviewers: Array.isArray(data.reviewers) ? data.reviewers : [],
      summary: data.summary || '',
    }
  } catch (err) {
    return { available: false, error: err?.message || String(err), reviewers: [] }
  }
}

async function loadCiRca(args, deps, issuer, readiness) {
  const ciCheck = (readiness?.checks || []).find((check) => check.name === 'ci')
  const ci = {
    status: ciCheck?.status || 'unknown',
    detail: ciCheck?.detail || 'CI status unavailable',
  }
  const client = deps.client
  if (ci.status === 'fail' && client && typeof client.listActionsRuns === 'function' && typeof client.getJobLogs === 'function') {
    try {
      const rca = await runCiLogsAnalyze({ owner: args.owner, repo: args.repo, pr_number: issuer }, { ...deps, client })
      if (rca?.ok && rca.data) {
        ci.rca = {
          status: rca.data.status,
          failedStep: rca.data.failedStep || null,
          errorSummary: rca.data.errorSummary || null,
          errorType: rca.data.errorType || null,
          recommendation: rca.data.recommendation || null,
        }
      }
    } catch (err) {
      ci.rcaError = err?.message || String(err)
    }
  }
  return ci
}

function dedupeRisks(risks) {
  const seen = new Set()
  const out = []
  for (const risk of Array.isArray(risks) ? risks : []) {
    if (!risk) continue
    const key = `${risk.type || ''}:${risk.file || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(risk)
  }
  return out
}

export async function buildPrBrief(args = {}, deps = {}) {
  const client = deps.client
  const owner = String(args.owner || deps.settings?.defaultOwner || '').trim()
  const repo = String(args.repo || deps.settings?.defaultRepo || '').trim()
  const number = Number(args.number)
  if (!client) return { ok: false, error: 'Gitea client is not configured.' }
  if (!owner || !repo) return { ok: false, error: 'owner and repo are required.' }
  if (!Number.isFinite(number) || number <= 0) return { ok: false, error: 'A positive PR number is required.' }

  const summaryRes = await buildPrSummary({ owner, repo, number }, { client }).catch((err) => ({ ok: false, error: err?.message || String(err) }))
  if (!summaryRes?.ok || !summaryRes.data) {
    return { ok: false, error: summaryRes?.error || `Failed to load PR #${number} summary.` }
  }
  const summary = summaryRes.data
  const files = Array.isArray(summary.files) ? summary.files : []
  const changedFiles = files.map((file) => String(file.filename || file.path || '')).filter(Boolean)

  const [readinessRes, reviewRes, policyRes, conflictsRes, reviewersRes] = await Promise.all([
    checkMergeReadiness({ owner, repo, number, allowMigrations: args.allowMigrations === true }, { client }).catch((err) => ({ ok: false, error: err?.message || String(err) })),
    buildPrReview({ owner, repo, number }, { client }).catch((err) => ({ ok: false, error: err?.message || String(err) })),
    loadRemotePolicy(client, owner, repo, changedFiles),
    loadConflicts({ ...args, owner, repo }, deps, number),
    loadReviewers({ ...args, owner, repo }, deps, number),
  ])

  const readiness = readinessRes?.ok && readinessRes.data
    ? readinessRes.data
    : { ready: false, checks: [{ name: 'readiness', status: 'unknown', detail: readinessRes?.error || 'Merge readiness unavailable' }], notes: [] }
  const review = reviewRes?.ok && reviewRes.data ? reviewRes.data : { verdict: 'comment', questions: [], risks: [] }
  const ci = await loadCiRca({ owner, repo }, deps, number, readiness)

  const checks = Array.isArray(readiness.checks) ? readiness.checks : []
  const failingChecks = checks.filter((check) => check.status === 'fail')
  const unknownChecks = checks.filter((check) => check.status === 'unknown' || check.status === 'pending')
  const policyViolations = Array.isArray(policyRes.violations) ? policyRes.violations : []
  const blockers = [
    ...failingChecks.map((check) => `Merge check "${check.name}": ${check.detail}`),
    ...policyViolations.map((violation) => `Policy: ${violation}`),
  ]
  if (policyRes.error) blockers.push(`Policy check unavailable: ${policyRes.error}`)
  for (const policyError of Array.isArray(policyRes.errors) ? policyRes.errors : []) {
    blockers.push(`Policy invalid: ${policyError}`)
  }
  if (conflictsRes.available && conflictsRes.clean === false) {
    blockers.push(`Merge conflicts present in ${conflictsRes.conflictsCount} file(s).`)
  }
  const ready = Boolean(readiness.ready) && blockers.length === 0
  const risks = dedupeRisks([...(summary.risks || []), ...(review.risks || [])])
  const briefFiles = files.slice(0, MAX_BRIEF_FILES).map((file) => ({
    filename: file.filename || file.path || '',
    status: file.status || '',
    additions: Number(file.additions) || 0,
    deletions: Number(file.deletions) || 0,
  }))
  const report = {
    owner,
    repo,
    number,
    title: summary.title || '',
    author: summary.author || '',
    state: summary.state || '',
    url: summary.html_url || '',
    verdict: review.verdict || 'comment',
    ready,
    mergeable: summary.mergeable || 'unknown',
    summary: `${briefFiles.length} file(s), +${Number(summary.totalAdditions) || 0}/-${Number(summary.totalDeletions) || 0}, ${blockers.length} blocker(s)`,
    diff: {
      filesCount: briefFiles.length,
      truncated: files.length > MAX_BRIEF_FILES,
      additions: Number(summary.totalAdditions) || 0,
      deletions: Number(summary.totalDeletions) || 0,
      areas: summary.areas || [],
      testFiles: summary.testFiles || [],
      risks,
      files: briefFiles,
    },
    checks,
    blockers,
    unknownChecks: unknownChecks.map((check) => ({ name: check.name, status: check.status, detail: check.detail })),
    ci,
    policy: policyRes,
    conflicts: conflictsRes,
    reviewers: reviewersRes,
    review: {
      verdict: review.verdict || 'comment',
      questions: Array.isArray(review.questions) ? review.questions : [],
      hasTests: Boolean(review.hasTests),
      mergeStatus: review.mergeStatus || {},
    },
    approvedBy: summary.approvedBy || [],
    notes: Array.isArray(readiness.notes) ? readiness.notes : [],
  }

  const pending = []
  if (typeof args.comment === 'string' && args.comment.trim()) {
    pending.push({ type: 'comment', body: args.comment.trim() })
  }
  if (args.submit_event) {
    const event = String(args.submit_event).toUpperCase()
    if (!['APPROVED', 'REQUEST_CHANGES', 'COMMENT'].includes(event)) {
      return { ok: false, error: `Invalid submit_event: ${args.submit_event}. Expected APPROVED, REQUEST_CHANGES, or COMMENT.` }
    }
    pending.push({ type: 'review', event, body: typeof args.review_body === 'string' ? args.review_body : (typeof args.comment === 'string' ? args.comment.trim() : '') })
  }
  if (args.merge === true) pending.push({ type: 'merge' })

  if (pending.length === 0) {
    return { ok: true, data: { ...report, readOnly: true, actions: [] } }
  }
  if (args.confirm !== true) {
    return {
      ok: true,
      data: {
        ...report,
        readOnly: true,
        needConfirm: true,
        pendingActions: pending,
        note: 'Pass confirm: true to apply the pending PR actions.',
        actions: [],
      },
    }
  }

  const actions = []
  for (const action of pending) {
    if (action.type === 'merge' && !ready) {
      actions.push({ type: 'merge', ok: false, error: 'Merge readiness checks are not all green.', blockers })
      continue
    }
    try {
      let res
      if (action.type === 'comment') {
        res = await client.commentIssue(owner, repo, number, action.body)
      } else if (action.type === 'review') {
        res = await client.submitPullReview(owner, repo, number, { event: action.event, body: action.body })
      } else {
        res = await client.mergePull(owner, repo, number, { Do: 'merge' })
      }
      actions.push({ type: action.type, ok: Boolean(res?.ok), ...(res?.ok ? {} : { error: res?.error || `${action.type} failed` }) })
    } catch (err) {
      actions.push({ type: action.type, ok: false, error: err?.message || String(err) })
    }
  }
  const allOk = actions.every((action) => action.ok)
  appendAuditEntry({
    action: 'pr-brief-actions',
    source: 'manual',
    owner,
    repo,
    number,
    ok: allOk,
    dryRun: false,
    actions: actions.map((action) => ({ type: action.type, ok: action.ok, ...(action.error ? { error: action.error } : {}) })),
  })
  const data = { ...report, readOnly: false, actions }
  if (!allOk) {
    return { ok: false, error: actions.find((action) => !action.ok)?.error || 'PR action failed.', data }
  }
  return { ok: true, data }
}
