/**
 * Release Provenance Verifier.
 *
 * Cross-checks a release version across local metadata (package.json, git tag,
 * CHANGELOG, README trio, engines.dsh), Gitea tag/release/commit, npm latest,
 * GitHub mirror release, the repository doctor, and optional production
 * verification. Returns a structured pass/fail/skip report; never mutates.
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile as execFileCb } from 'node:child_process'
import { promisify } from 'node:util'
import semver from 'semver'
import { resolveBash } from './platform-exec.js'

const defaultExecFile = promisify(execFileCb)
const DEFAULT_REGISTRY = 'https://registry.npmjs.org/'
const VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/
const GITHUB_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/

function normalizeVersion(value) {
  const text = String(value || '').trim().replace(/^v/, '')
  return VERSION_RE.test(text) ? text : ''
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function parseGitHubRepo(value) {
  const text = String(value || '').trim()
  if (GITHUB_REPO_RE.test(text)) return text
  const match = text.match(/github\.com[:/]([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?(?:[#/?]|$)/)
  return match ? match[1] : ''
}

function normalizeSha(value) {
  return String(value || '').trim().toLowerCase()
}

function shasMatch(a, b) {
  const left = normalizeSha(a)
  const right = normalizeSha(b)
  if (!left || !right) return false
  const len = Math.min(7, left.length, right.length)
  return len >= 7 && left.slice(0, len) === right.slice(0, len)
}

async function readJsonFile(file) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'))
  } catch (err) {
    return { __error: err?.message || String(err) }
  }
}

async function readTextFile(file) {
  try {
    return { ok: true, text: await fs.readFile(file, 'utf8') }
  } catch (err) {
    return { ok: false, error: err?.message || String(err) }
  }
}

function isBlockedRegistryHost(hostname) {
  let host = String(hostname || '').trim().toLowerCase()
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1)
  if (!host) return true
  if (host === 'localhost' || host === 'metadata' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true
  if (host.includes(':')) return true
  if (host.startsWith('::ffff:')) host = host.slice(7)
  const parts = host.split('.')
  if (parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255)) {
    const [a, b] = parts.map(Number)
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
  }
  return false
}

export function validateRegistryUrl(value = DEFAULT_REGISTRY, { allowPrivate = false } = {}) {
  let parsed
  try {
    parsed = new URL(String(value || DEFAULT_REGISTRY).trim())
  } catch {
    return { ok: false, error: 'invalid npm registry URL' }
  }
  if (parsed.protocol !== 'https:' && !(allowPrivate && parsed.protocol === 'http:')) {
    return { ok: false, error: 'registry URL must use https' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'registry URL must not contain credentials' }
  }
  if (!parsed.hostname) return { ok: false, error: 'registry URL has no host' }
  if (!allowPrivate && isBlockedRegistryHost(parsed.hostname)) {
    return { ok: false, error: 'registry URL host is not allowed' }
  }
  return { ok: true, url: `${parsed.toString().replace(/\/+$/, '')}/` }
}

async function fetchJson(fetchImpl, url, headers = {}) {
  try {
    const init = {
      headers: { Accept: 'application/json', 'User-Agent': 'dsh-gitea-provenance', ...headers },
      redirect: 'error',
    }
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      init.signal = AbortSignal.timeout(15_000)
    }
    const response = await fetchImpl(url, init)
    let data = null
    if (response && typeof response.json === 'function') {
      data = await response.json().catch(() => null)
    } else if (response && typeof response.text === 'function') {
      const text = await response.text()
      try { data = JSON.parse(text) } catch { data = text }
    }
    if (!response?.ok) {
      return { ok: false, status: Number(response?.status) || 0, error: data?.message || data?.error || `HTTP ${response?.status || 0}`, data }
    }
    return { ok: true, status: Number(response?.status) || 200, data }
  } catch (err) {
    return { ok: false, status: 0, error: err?.message || String(err) }
  }
}

function checkEntry(id, group, ok, message, details, statusOverride) {
  const status = statusOverride || (ok ? 'pass' : 'fail')
  return { id, group, status, ok: status === 'pass', message, ...(details ? { details } : {}) }
}

function skipped(id, group, message, details) {
  return { id, group, status: 'skip', ok: false, skipped: true, message, ...(details ? { details } : {}) }
}

async function runGit(exec, cwd, args) {
  try {
    const res = await exec('git', args, { cwd, windowsHide: true, timeout: 15_000 })
    return { ok: true, stdout: String(res?.stdout || '').trim(), stderr: String(res?.stderr || '').trim() }
  } catch (err) {
    return { ok: false, error: err?.message || String(err), stdout: String(err?.stdout || '').trim(), stderr: String(err?.stderr || '').trim() }
  }
}

async function checkLocal({ cwd, version, packageName, dshVersion, exec }) {
  const checks = []
  const pkgPath = path.join(cwd, 'package.json')
  const pkg = await readJsonFile(pkgPath)
  const pkgOk = !pkg.__error && pkg && typeof pkg === 'object'
  if (!pkgOk) {
    checks.push(checkEntry('package-json', 'local', false, `package.json unreadable: ${pkg.__error || 'invalid JSON'}`))
    checks.push(checkEntry('changelog', 'local', false, 'CHANGELOG.md cannot be verified without package metadata.'))
    checks.push(checkEntry('readme-trio', 'local', false, 'README files cannot be verified without package metadata.'))
    checks.push(checkEntry('engines-dsh', 'local', false, 'engines.dsh cannot be verified without package metadata.'))
    return { checks, pkg: null }
  }
  const expectedName = packageName || String(pkg.name || '@goodandready/dsh-gitea')
  const pkgErrors = []
  if (pkg.name !== expectedName) pkgErrors.push(`package name is ${pkg.name}, expected ${expectedName}`)
  if (String(pkg.version || '') !== version) pkgErrors.push(`package version is ${pkg.version}, expected ${version}`)
  checks.push(checkEntry(
    'package-json',
    'local',
    pkgErrors.length === 0,
    pkgErrors.length === 0 ? `package.json is ${expectedName}@${version}` : pkgErrors.join('; '),
    { name: pkg.name, version: pkg.version },
  ))

  const changelog = await readTextFile(path.join(cwd, 'CHANGELOG.md'))
  if (!changelog.ok) {
    checks.push(checkEntry('changelog', 'local', false, `CHANGELOG.md unreadable: ${changelog.error}`))
  } else {
    const heading = new RegExp(`^##\\s+\\[?${escapeRegExp(version)}\\]?(?:\\s|$)`, 'm')
    const found = heading.test(changelog.text)
    checks.push(checkEntry(
      'changelog',
      'local',
      found,
      found ? `CHANGELOG.md contains a ${version} entry` : `CHANGELOG.md has no heading for ${version}`,
    ))
  }

  const readmeNames = ['README.md', 'README.ru.md', 'README.zh.md']
  const readmeProblems = []
  const readmeDetails = {}
  for (const name of readmeNames) {
    const res = await readTextFile(path.join(cwd, name))
    if (!res.ok) {
      readmeProblems.push(`${name} missing`)
      readmeDetails[name] = { exists: false }
      continue
    }
    const mentionsPackage = res.text.includes(expectedName)
    const mentionsEngines = res.text.includes('engines.dsh')
    readmeDetails[name] = { exists: true, bytes: Buffer.byteLength(res.text, 'utf8'), mentionsPackage, mentionsEngines }
    if (!mentionsPackage) readmeProblems.push(`${name} does not mention ${expectedName}`)
    if (!mentionsEngines) readmeProblems.push(`${name} does not document engines.dsh`)
  }
  checks.push(checkEntry(
    'readme-trio',
    'local',
    readmeProblems.length === 0,
    readmeProblems.length === 0 ? 'README trio exists and documents package name + engines.dsh' : readmeProblems.join('; '),
    readmeDetails,
  ))

  const range = typeof pkg.engines?.dsh === 'string' ? pkg.engines.dsh.trim() : ''
  const validRange = range ? semver.validRange(range) : null
  let enginesOk = Boolean(validRange)
  let enginesMessage = validRange ? `engines.dsh is a valid range: ${range}` : 'engines.dsh is missing or not a valid semver range'
  if (enginesOk && dshVersion) {
    const admitted = semver.satisfies(String(dshVersion), range, { includePrerelease: true })
    enginesOk = admitted
    enginesMessage = admitted ? `engines.dsh admits DSH ${dshVersion}` : `engines.dsh (${range}) does not admit DSH ${dshVersion}`
  }
  checks.push(checkEntry('engines-dsh', 'local', enginesOk, enginesMessage, { range, ...(dshVersion ? { dshVersion } : {}) }))

  const gitTag = await runGit(exec, cwd, ['rev-parse', '-q', '--verify', `refs/tags/v${version}^{commit}`])
  if (!gitTag.ok || !gitTag.stdout) {
    checks.push(checkEntry('git-tag', 'local', false, `Local git tag v${version} not found`, { stderr: gitTag.stderr || gitTag.error }))
  } else {
    checks.push(checkEntry('git-tag', 'local', true, `Local git tag v${version} resolves to ${gitTag.stdout.slice(0, 12)}`, { commit: gitTag.stdout }))
  }
  return { checks, pkg, gitTagCommit: gitTag.ok ? gitTag.stdout : '' }
}

async function checkGitea({ client, owner, repo, version, localTagCommit }) {
  const checks = []
  if (!client || !owner || !repo) {
    checks.push(skipped('gitea-tag', 'gitea', 'Skipped: Gitea client/owner/repo not configured'))
    checks.push(skipped('gitea-release', 'gitea', 'Skipped: Gitea client/owner/repo not configured'))
    return { checks, giteaTagCommit: '' }
  }
  const tagName = `v${version}`
  let tag = null
  try {
    if (typeof client.listTags === 'function') {
      const res = await client.listTags(owner, repo, { limit: 50, page: 1 })
      if (res?.ok && Array.isArray(res.data)) {
        tag = res.data.find((row) => row && (row.name === tagName || row.name === version)) || null
      }
    }
  } catch (err) {
    checks.push(checkEntry('gitea-tag', 'gitea', false, `Gitea tag lookup failed: ${err?.message || String(err)}`))
  }
  let giteaTagCommit = ''
  if (tag) {
    giteaTagCommit = String(tag.commit?.sha || tag.commit?.id || tag.commit_id || tag.sha || '')
    if (localTagCommit && giteaTagCommit && !shasMatch(localTagCommit, giteaTagCommit)) {
      checks.push(checkEntry('gitea-tag', 'gitea', false, `Gitea tag v${version} points to ${giteaTagCommit.slice(0, 12)}, local tag points to ${localTagCommit.slice(0, 12)}`, { giteaCommit: giteaTagCommit, localCommit: localTagCommit }))
    } else {
      checks.push(checkEntry('gitea-tag', 'gitea', true, `Gitea tag v${version} exists${giteaTagCommit ? ` at ${giteaTagCommit.slice(0, 12)}` : ''}`, { commit: giteaTagCommit || undefined }))
    }
  } else if (!checks.some((check) => check.id === 'gitea-tag')) {
    checks.push(checkEntry('gitea-tag', 'gitea', false, `Gitea tag v${version} not found`))
  }

  let release = null
  try {
    if (typeof client.listReleases === 'function') {
      const res = await client.listReleases(owner, repo, { limit: 50, page: 1 })
      if (res?.ok && Array.isArray(res.data)) {
        release = res.data.find((row) => row && (row.tag_name === tagName || row.name === tagName)) || null
      }
    }
  } catch (err) {
    checks.push(checkEntry('gitea-release', 'gitea', false, `Gitea release lookup failed: ${err?.message || String(err)}`))
  }
  if (release) {
    const draft = release.draft === true
    checks.push(checkEntry(
      'gitea-release',
      'gitea',
      !draft,
      draft ? `Gitea release v${version} is a draft` : `Gitea release v${version} published`,
      { draft, url: release.html_url || '' },
    ))
  } else if (!checks.some((check) => check.id === 'gitea-release')) {
    checks.push(checkEntry('gitea-release', 'gitea', false, `Gitea release v${version} not found`))
  }
  return { checks, giteaTagCommit }
}

async function checkNpm({ version, packageName, registryUrl, fetchImpl, allowPrivate = false }) {
  const validated = validateRegistryUrl(registryUrl || DEFAULT_REGISTRY, { allowPrivate })
  if (!validated.ok) {
    return [checkEntry('npm-latest', 'registry', false, `Invalid npm registry URL: ${validated.error}`)]
  }
  const url = `${validated.url}${encodeURIComponent(packageName)}`
  const res = await fetchJson(fetchImpl, url)
  if (!res.ok) {
    return [checkEntry('npm-latest', 'registry', false, `npm registry lookup failed: ${res.error}`, { status: res.status })]
  }
  const data = res.data && typeof res.data === 'object' ? res.data : {}
  const latest = String(data['dist-tags']?.latest || '')
  const hasVersion = Boolean(data.versions && Object.prototype.hasOwnProperty.call(data.versions, version))
  const problems = []
  if (!hasVersion) problems.push(`npm does not list version ${version}`)
  if (latest !== version) problems.push(`npm latest is ${latest || '(missing)'}, expected ${version}`)
  return [checkEntry(
    'npm-latest',
    'registry',
    problems.length === 0,
    problems.length === 0 ? `npm latest is ${version}` : problems.join('; '),
    { latest, hasVersion },
  )]
}

async function checkGithub({ version, githubRepo, fetchImpl, skipGithub, githubToken }) {
  if (skipGithub) return [skipped('github-release', 'mirror', 'Skipped by request')]
  const repo = parseGitHubRepo(githubRepo)
  if (!repo) return [skipped('github-release', 'mirror', 'Skipped: no GitHub repository configured')]
  const tag = `v${version}`
  const url = `https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`
  const headers = githubToken ? { Authorization: `Bearer ${githubToken}` } : {}
  const res = await fetchJson(fetchImpl, url, headers)
  if (!res.ok) {
    return [checkEntry('github-release', 'mirror', false, `GitHub release ${repo}@${tag} not verified: ${res.error}`, { repo, status: res.status })]
  }
  const data = res.data && typeof res.data === 'object' ? res.data : {}
  const tagOk = data.tag_name === tag || data.tag_name === version
  const draft = data.draft === true
  const problems = []
  if (!tagOk) problems.push(`tag_name is ${data.tag_name || '(missing)'}, expected ${tag}`)
  if (draft) problems.push('release is a draft')
  return [checkEntry(
    'github-release',
    'mirror',
    problems.length === 0,
    problems.length === 0 ? `GitHub release ${repo}@${tag} published` : problems.join('; '),
    { repo, tag: data.tag_name || '', draft, url: data.html_url || '' },
  )]
}

async function checkDoctor({ cwd, exec, skipDoctor }) {
  if (skipDoctor) return [skipped('doctor', 'local', 'Skipped by request')]
  const script = path.join(cwd, 'scripts', 'dsh-plugin-check.mjs')
  try {
    await fs.access(script)
  } catch {
    return [skipped('doctor', 'local', 'Skipped: scripts/dsh-plugin-check.mjs is not present in this checkout')]
  }
  try {
    const res = await exec(process.execPath, [script, '--root', cwd, '--json'], {
      cwd,
      windowsHide: true,
      timeout: 120_000,
      maxBuffer: 16 * 1024 * 1024,
    })
    const stdout = String(res?.stdout || '')
    let parsed = null
    try { parsed = JSON.parse(stdout) } catch { parsed = null }
    if (parsed && typeof parsed === 'object' && parsed.ok === false) {
      return [checkEntry('doctor', 'local', false, `Doctor failed: ${parsed.stats?.errors ?? 0} error(s)`, { stats: parsed.stats || null })]
    }
    return [checkEntry('doctor', 'local', true, 'Doctor check passed', { stats: parsed?.stats || null })]
  } catch (err) {
    return [checkEntry('doctor', 'local', false, `Doctor check failed: ${err?.message || String(err)}`)]
  }
}

async function checkProduction({ version, args, deps, cwd, exec }) {
  const requested = args.checkProduction === true || args.production !== undefined || args.productionVersion !== undefined || typeof deps.verifyProduction === 'function'
  if (!requested) return [skipped('production-verify', 'production', 'Skipped: production verification not requested')]
  let info = null
  if (typeof deps.verifyProduction === 'function') {
    try {
      const result = await deps.verifyProduction({ version, cwd })
      if (result && typeof result === 'object') info = result
      else if (typeof result === 'string') info = { version: result }
    } catch (err) {
      return [checkEntry('production-verify', 'production', false, `Production verifier failed: ${err?.message || String(err)}`)]
    }
  } else if (args.production && typeof args.production === 'object') {
    info = args.production
  } else if (args.productionVersion !== undefined) {
    info = { version: String(args.productionVersion) }
  } else {
    const deploy = path.join(cwd, 'deploy.sh')
    try {
      await fs.access(deploy)
    } catch {
      return [checkEntry('production-verify', 'production', false, 'deploy.sh not found for production verification')]
    }
    try {
      const res = await exec(resolveBash(), [deploy, 'verify', version], {
        cwd,
        windowsHide: true,
        timeout: 120_000,
        maxBuffer: 8 * 1024 * 1024,
      })
      const output = `${String(res?.stdout || '')}\n${String(res?.stderr || '')}`.trim()
      return [checkEntry('production-verify', 'production', true, `deploy.sh verify ${version} passed`, { output: output.slice(-1000) })]
    } catch (err) {
      return [checkEntry('production-verify', 'production', false, `deploy.sh verify ${version} failed: ${err?.message || String(err)}`)]
    }
  }
  const problems = []
  const actualVersion = info.version ?? info.installedVersion ?? info.installed_version ?? ''
  if (!actualVersion) problems.push('production version not reported')
  else if (String(actualVersion) !== version) problems.push(`production reports ${actualVersion}, expected ${version}`)
  if (info.serviceActive === false || String(info.status || '').toLowerCase() === 'inactive') problems.push('production service is not active')
  const webStatus = Number(info.webStatus)
  if (Number.isFinite(webStatus) && webStatus >= 500) problems.push(`production HTTP probe returned ${webStatus}`)
  if (info.ok === false) problems.push(info.error || 'production verification reported failure')
  return [checkEntry(
    'production-verify',
    'production',
    problems.length === 0,
    problems.length === 0 ? `Production reports ${version}${info.serviceActive ? ' with an active service' : ''}` : problems.join('; '),
    { version: actualVersion || null, serviceActive: info.serviceActive ?? null, webStatus: Number.isFinite(webStatus) ? webStatus : null },
  )]
}

export async function verifyReleaseProvenance(args = {}, deps = {}) {
  const cwd = path.resolve(String(args.cwd || deps.cwd || process.cwd()))
  const exec = deps.execFile || defaultExecFile
  const fetchImpl = deps.fetchImpl || fetch
  const localPkg = await readJsonFile(path.join(cwd, 'package.json'))
  const fallbackVersion = !localPkg.__error && localPkg?.version ? String(localPkg.version) : ''
  const version = normalizeVersion(args.version || args.targetVersion || args.currentVersion || fallbackVersion)
  if (!version) {
    return { ok: false, error: 'A valid semver version is required (version or targetVersion).', data: { checks: [], summary: { total: 0, passed: 0, failed: 0, skipped: 0 } } }
  }
  const packageName = String(args.packageName || (!localPkg.__error && localPkg?.name ? localPkg.name : '@goodandready/dsh-gitea'))
  const repoField = !localPkg.__error && typeof localPkg?.repository === 'string'
    ? localPkg.repository
    : (!localPkg.__error && localPkg?.repository?.url ? localPkg.repository.url : '')
  const githubRepo = args.githubRepo || parseGitHubRepo(repoField)
  const registryFromArgs = args.registryUrl ? String(args.registryUrl) : ''
  const registryFromConfig = deps.registryUrl || process.env.NPM_REGISTRY_URL || ''
  const registryUrl = registryFromArgs || registryFromConfig || DEFAULT_REGISTRY
  const allowPrivateRegistry = !registryFromArgs && Boolean(registryFromConfig)

  const local = await checkLocal({
    cwd,
    version,
    packageName,
    dshVersion: args.dshVersion || deps.dshVersion || '',
    exec,
  })
  const owner = String(args.owner || deps.settings?.defaultOwner || '').trim()
  const repo = String(args.repo || deps.settings?.defaultRepo || '').trim()
  const gitea = await checkGitea({
    client: deps.client || null,
    owner,
    repo,
    version,
    localTagCommit: local.gitTagCommit || '',
  })
  const npmChecks = await checkNpm({ version, packageName, registryUrl, fetchImpl, allowPrivate: allowPrivateRegistry })
  const githubChecks = await checkGithub({
    version,
    githubRepo,
    fetchImpl,
    skipGithub: args.skipGithub === true,
    githubToken: deps.githubToken || args.githubToken || '',
  })
  const doctorChecks = await checkDoctor({ cwd, exec, skipDoctor: args.skipDoctor === true })
  const productionChecks = await checkProduction({ version, args, deps, cwd, exec })

  const checks = [
    ...local.checks,
    ...gitea.checks,
    ...npmChecks,
    ...githubChecks,
    ...doctorChecks,
    ...productionChecks,
  ]
  const summary = {
    total: checks.length,
    passed: checks.filter((check) => check.status === 'pass').length,
    failed: checks.filter((check) => check.status === 'fail').length,
    skipped: checks.filter((check) => check.status === 'skip').length,
  }
  return {
    ok: summary.failed === 0,
    data: {
      version,
      packageName,
      repository: repo ? `${owner}/${repo}` : '',
      githubRepo,
      registryUrl,
      checkedAt: new Date().toISOString(),
      summary,
      checks,
    },
  }
}
