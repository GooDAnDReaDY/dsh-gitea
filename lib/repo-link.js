/**
 * repo-link (#407): the clickable repository link the Git drawer shows next to
 * the repository name.
 *
 * The URL comes from the **origin** remote, not from `defaultOwner` /
 * `defaultRepo`: those configure the Gitea tools for a repository this session
 * may not be in, while the drawer describes the working copy. The configured
 * owner/repo are only a fallback when the checkout has no usable origin.
 */

/** `git@host:owner/repo.git` — scp-like syntax, not a URL. */
const SCP_LIKE = /^(?:[^@/]+@)?([^:/]+):(?!\/\/)(.+)$/

/**
 * The host of an scp-like remote is taken verbatim, so it is limited to
 * characters a browser cannot read as URL syntax.
 */
const BARE_HOST = /^[\p{L}\p{N}._-]+$/u

const LOOPBACK = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i

const WEB_SCHEMES = ['http', 'https']

/** Remote schemes that name a forge host but never its web port. */
const GIT_SCHEMES = ['ssh', 'git']

export const REPO_LINK_DEFAULT_ICON = 'gitea'
const REPO_LINK_ICONS = ['gitea', 'forgejo', 'none']

function schemeOf(url) {
  return url.protocol.slice(0, -1)
}

/** The configured instance, or null when it is not an http(s) URL. */
function parseBaseUrl(baseUrl) {
  try {
    const parsed = new URL(String(baseUrl || ''))
    if (!WEB_SCHEMES.includes(schemeOf(parsed))) return null
    return { hostname: parsed.hostname, origin: parsed.origin, prefix: parsed.pathname.replace(/\/+$/, '') }
  } catch {
    return null
  }
}

/**
 * `{ hostname, host, segments, webScheme }` for a remote that can name a web
 * page, else null. `webScheme` is set only for http(s) remotes: the port of
 * an ssh or git remote is not a web port, so it is dropped.
 */
function parseRemote(remoteUrl) {
  const raw = String(remoteUrl || '').trim().replace(/^git\+(?=[a-z][a-z0-9+.-]*:\/\/)/i, '')
  if (!raw) return null
  let hostname = ''
  let pathname = ''
  let port = ''
  let webScheme = ''
  const scp = raw.match(SCP_LIKE)
  if (scp) {
    hostname = scp[1]
    pathname = scp[2]
    // A single character before the colon is a drive letter (`C:/srv/repo.git`),
    // not a host.
    if (hostname.length < 2 || !BARE_HOST.test(hostname)) return null
  } else {
    let parsed
    try {
      parsed = new URL(raw)
    } catch {
      return null
    }
    if (WEB_SCHEMES.includes(schemeOf(parsed))) {
      webScheme = schemeOf(parsed)
      port = parsed.port
    } else if (!GIT_SCHEMES.includes(schemeOf(parsed))) {
      return null
    }
    hostname = parsed.hostname
    pathname = parsed.pathname
  }
  if (!hostname) return null
  // Forgejo/Gitea are owner/repo at the end of the path; anything before them
  // is the sub-path the instance is mounted under.
  const segments = String(pathname || '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
    .split('/')
    .filter(Boolean)
  if (segments.length < 2) return null
  return { hostname: hostname.toLowerCase(), host: hostname + (port ? ':' + port : ''), segments, webScheme }
}

function toWebUrl(url) {
  try {
    const parsed = new URL(url)
    return WEB_SCHEMES.includes(schemeOf(parsed)) ? parsed.href : ''
  } catch {
    return ''
  }
}

function applyForceHttps(url, forceHttps) {
  if (forceHttps && url.startsWith('http://')) return `https://${url.slice('http://'.length)}`
  return url
}

/**
 * Turn a git remote into the repository's browsable web URL.
 *
 * When the remote lives on the configured instance (same hostname, ports
 * ignored), the link uses that instance's scheme, port and sub-path: an
 * `origin` is usually `git@host:owner/repo.git` or `ssh://git@host:2222/...`
 * and says nothing about where the web UI listens. Otherwise the remote
 * stands alone — an explicit http(s) remote is kept as is, an ssh or git
 * remote gets `https` (`http` on loopback). Returns `''` for anything that
 * cannot yield a web URL (local paths, `file://`, a bare host).
 *
 * @param {string} remoteUrl - output of `git remote get-url origin`.
 * @param {{ baseUrl?: string, forceHttps?: boolean }} [options]
 * @returns {string}
 */
export function parseRemoteWebUrl(remoteUrl = '', { baseUrl = '', forceHttps = false } = {}) {
  const remote = parseRemote(remoteUrl)
  if (!remote) return ''
  const base = parseBaseUrl(baseUrl)
  let url
  if (base && base.hostname === remote.hostname) {
    url = `${base.origin}${base.prefix}/${remote.segments.slice(-2).map(encodeURIComponent).join('/')}`
  } else {
    const scheme = remote.webScheme || (LOOPBACK.test(remote.hostname) ? 'http' : 'https')
    url = `${scheme}://${remote.host}/${remote.segments.map(encodeURIComponent).join('/')}`
  }
  return toWebUrl(applyForceHttps(url, forceHttps))
}

/** `gitea`, `forgejo` or `none`; anything else (Host/client skew, typo) is the default. */
export function normalizeRepoLinkIcon(icon) {
  const value = String(icon ?? '').trim().toLowerCase()
  return REPO_LINK_ICONS.includes(value) ? value : REPO_LINK_DEFAULT_ICON
}

/**
 * Build the Git-drawer link payload: `{ url, icon }` or `null`.
 *
 * `icon` is `gitea` (default), `forgejo`, or `none` to hide the link.
 *
 * @param {object} args
 * @param {string} [args.remoteUrl]
 * @param {string} [args.baseUrl]
 * @param {string} [args.defaultOwner]
 * @param {string} [args.defaultRepo]
 * @param {string} [args.repoName]
 * @param {string} [args.icon]
 * @param {boolean} [args.forceHttps]
 * @returns {{ url: string, icon: 'gitea' | 'forgejo' } | null}
 */
export function buildRepoLink({
  remoteUrl = '',
  baseUrl = '',
  defaultOwner = '',
  defaultRepo = '',
  repoName = '',
  icon = REPO_LINK_DEFAULT_ICON,
  forceHttps = false,
} = {}) {
  const mode = normalizeRepoLinkIcon(icon)
  if (mode === 'none') return null

  let url = parseRemoteWebUrl(remoteUrl, { baseUrl, forceHttps })
  if (!url && defaultOwner) {
    const repo = defaultRepo || repoName
    const base = parseBaseUrl(baseUrl)
    if (repo && base) {
      url = toWebUrl(applyForceHttps(`${base.origin}${base.prefix}/${encodeURIComponent(defaultOwner)}/${encodeURIComponent(repo)}`, forceHttps))
    }
  }
  if (!url) return null
  return { url, icon: mode }
}

/**
 * Strip the userinfo from a remote URL before it leaves the process. A
 * checkout made by a credential helper often keeps
 * `https://oauth2:TOKEN@host/owner/repo.git` as its origin, and the snapshot
 * is serialized into `/git-status` as a whole. The scp-like form has no
 * password component and is returned unchanged.
 */
export function redactRemoteUrl(remoteUrl = '') {
  const raw = String(remoteUrl || '').trim()
  const m = raw.match(/^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*)([/?#].*)?$/i)
  if (!m) return raw
  const at = m[2].lastIndexOf('@')
  if (at < 0) return raw
  return `${m[1]}${m[2].slice(at + 1)}${m[3] || ''}`
}
