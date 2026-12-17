/**
 * Safe validation for git arguments passed through execFile.
 *
 * execFile prevents shell injection, but git still parses arguments that
 * start with "-" as options. A user-supplied branch or remote must therefore
 * be validated before it is placed into a git argument vector (for example
 * `git grep --open-files-in-pager=<command>` would execute the pager).
 */

const SAFE_BRANCH_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/
const SAFE_REMOTE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

export function isValidBranchRef(value) {
  const branch = String(value ?? '').trim()
  if (!branch || branch.length > 255) return false
  if (!SAFE_BRANCH_RE.test(branch)) return false
  if (branch.includes('..') || branch.includes('//') || branch.includes('@{')) return false
  if (branch.endsWith('/') || branch.endsWith('.lock')) return false
  return true
}

export function isValidRemoteName(value) {
  const remote = String(value ?? '').trim()
  if (!remote || remote.length > 255) return false
  return SAFE_REMOTE_RE.test(remote)
}
