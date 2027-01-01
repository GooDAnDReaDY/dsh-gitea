import { bestEffort } from './best-effort.js'
/**
 * HTTP guard utilities for protecting read and write endpoints
 * against drive-by CSRF, unauthorized cross-network access, DNS rebinding, and cross-origin tampering.
 * Enforces DSH Host Connection authentication for external LAN/WAN clients (#346, #347).
 */

export function isLoopbackAddress(ip) {
  if (!ip || typeof ip !== "string") return false
  const clean = ip.replace(/^::ffff:/, "").toLowerCase()
  return (
    clean === "127.0.0.1" ||
    clean === "::1" ||
    clean.startsWith("127.") ||
    clean === "localhost" ||
    clean === "[::1]"
  )
}

export function isLanAddress(ip) {
  if (!ip || typeof ip !== "string") return false
  const clean = ip.replace(/^::ffff:/, "")
  if (isLoopbackAddress(clean)) return true
  if (clean.startsWith("10.") || clean.startsWith("192.168.")) return true
  const match172 = clean.match(/^172\.(\d+)\./)
  if (match172) {
    const octet = parseInt(match172[1], 10)
    if (octet >= 16 && octet <= 31) return true
  }
  return false
}

export function isTrustedHost(host) {
  if (!host || typeof host !== "string") return false
  let hostname = host.trim()
  if (hostname.startsWith("[")) {
    const end = hostname.indexOf("]")
    if (end > 0) hostname = hostname.slice(1, end)
  } else {
    hostname = hostname.split(":")[0]
  }
  hostname = hostname.toLowerCase()
  if (!hostname) return false
  if (hostname === "localhost" || hostname.endsWith(".local")) return true
  if (isLoopbackAddress(hostname) || isLanAddress(hostname)) return true
  return false
}

export function getClientIp(req) {
  return (
    req?.socket?.remoteAddress ||
    req?.connection?.remoteAddress ||
    req?.info?.remoteAddress ||
    ""
  )
}

/**
 * Evaluates whether an incoming HTTP request is trusted and authenticated (#346, #347).
 *
 * Requirements:
 * 1. If DSH connection service is available (options.connection), requestRejection(req)
 *    (legacy cores) runs as the authoritative gate for browser session authentication and
 *    trusted network access; DSH 0.2.2+ exposes connection.admit instead and its
 *    WebServer admits `auth: 'required'` routes before the handler runs.
 *    If rejection is returned, the numeric status (e.g. 401 or 403) is returned.
 * 2. Host header is required and must pass isTrustedHost (prevents DNS rebinding).
 * 3. Cross-site requests (sec-fetch-site: cross-site) are strictly rejected with 403.
 * 4. Origin & Referer headers (if present) must match Host or a trusted host.
 * 5. Fallback when connection service is absent (unit tests, standalone runner):
 *    - Loopback callers (127.0.0.1, ::1) are allowed.
 *    - Non-loopback / remote / LAN callers without connection authentication are rejected with 403 (fail closed).
 *    - Unknown remote address (socket present but empty remoteAddress) fails closed with 403.
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {{ connection?: { requestRejection?: (req: any) => number | undefined, admit?: (req: any) => any } }} [options]
 * @returns {number|undefined} Rejection HTTP status code (401, 403), or undefined if allowed.
 */
export function getRejectionStatus(req, options = {}) {
  const connection = options?.connection
  if (connection && typeof connection.requestRejection === "function") {
    try {
      const rejection = connection.requestRejection(req)
      if (rejection !== undefined) {
        if (typeof rejection === "number" && Number.isInteger(rejection) && rejection >= 400 && rejection < 600) {
          return rejection
        }
        return rejection === 401 ? 401 : 403
      }
    } catch {
      // Fail closed if connection service throws
      return 403
    }
  }

  // A DSH connection service already authenticated this request. On legacy
  // cores requestRejection runs above as the authoritative gate; DSH 0.2.2+
  // replaced it with connection.admit and made WebServer route admission
  // `auth: 'required'` by default, so this handler only runs for an
  // already-admitted request. Deployments behind a reverse proxy rewrite Host
  // and forward external Origin/Referer, so the same-origin heuristics below
  // cannot match the app mount and are relaxed ONLY for
  // connection-authenticated requests. Standalone mode (no connection service)
  // keeps the strict fail-closed heuristics (#382 review hardening).
  const authenticatedByConnection = !!(connection
    && (typeof connection.requestRejection === "function" || typeof connection.admit === "function"))
  const trustedHop = authenticatedByConnection

  const headers = req?.headers || {}
  const host = headers.host || ""

  // 1. Host header must be present and trusted
  if (!host || (!isTrustedHost(host) && !trustedHop)) {
    return 403
  }

  // 2. Strict rejection of cross-site requests
  const site = headers["sec-fetch-site"]
  if (site !== undefined && site === "cross-site") {
    return 403
  }

  // 3. Origin header validation if present
  const origin = headers.origin
  if (origin !== undefined) {
    if (origin === "null" || !origin) return 403
    try {
      const parsed = new URL(origin)
      if (!isTrustedHost(parsed.hostname) && parsed.host !== host && !trustedHop) return 403
    } catch {
      return 403
    }
  }

  // 4. Referer header validation if present
  const referer = headers.referer
  if (referer !== undefined && referer) {
    try {
      const parsed = new URL(referer)
      if (!isTrustedHost(parsed.hostname) && parsed.host !== host && !trustedHop) return 403
    } catch {
      return 403
    }
  }

  // 5. Network boundary validation when connection service is absent:
  const hasSocket = !!(req?.socket || req?.connection)
  const ip = getClientIp(req)

  if (hasSocket) {
    // A unix-socket peer has no address; accept it only as the local proxy of
    // a connection-authenticated request.
    if (!ip && !authenticatedByConnection) {
      return 403
    }
    // Remote/LAN callers without connection authentication are rejected
    if (ip && !isLoopbackAddress(ip) && !authenticatedByConnection) {
      return 403
    }
  } else if (!connection) {
    // Synthetic mock request without socket: allow loopback host for unit tests
    const hostname = host.split(":")[0].toLowerCase()
    if (!isLoopbackAddress(hostname) && hostname !== "localhost") {
      return 403
    }
  }

  return undefined
}

/**
 * Evaluates whether an incoming HTTP write request is safe for mutation (#346).
 *
 * Additional Write Requirements:
 * 1. Must satisfy all getRejectionStatus checks (including connection.requestRejection).
 * 2. If Origin header is present:
 *    - must match Host exactly (same-origin).
 * 3. If Referer header is present:
 *    - must match Host exactly (same-origin).
 * 4. If Sec-Fetch-Site header is present:
 *    - must be "same-origin" or "none" (same-site and cross-site are rejected).
 * 5. If connection service is absent, only local loopback callers are allowed for writes.
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {{ connection?: { requestRejection?: (req: any) => number | undefined } }} [options]
 * @returns {number|undefined} Rejection HTTP status code (401, 403), or undefined if allowed.
 */
export function getWriteRejectionStatus(req, options = {}) {
  const readStatus = getRejectionStatus(req, options)
  if (readStatus !== undefined) {
    return readStatus
  }

  // Write relaxation, same rule as the read path (#382 review hardening):
  // only for connection-authenticated requests. Standalone mode keeps the
  // strict same-origin heuristics.
  const trustedHop = !!(options?.connection
    && (typeof options.connection.requestRejection === "function" || typeof options.connection.admit === "function"))
  const headers = req?.headers || {}
  const host = headers.host || ""

  const origin = headers.origin
  if (origin !== undefined) {
    if (origin === "null" || !origin) return 403
    try {
      const parsed = new URL(origin)
      if (parsed.host && host && parsed.host !== host && !trustedHop) return 403
    } catch {
      return 403
    }
  }

  const referer = headers.referer
  if (referer !== undefined && referer) {
    try {
      const parsed = new URL(referer)
      if (parsed.host && host && parsed.host !== host && !trustedHop) return 403
    } catch {
      return 403
    }
  }

  const site = headers["sec-fetch-site"]
  if (site !== undefined && site) {
    if (site !== "same-origin" && site !== "none") return 403
  }

  const ip = getClientIp(req)
  const connection = options?.connection
  if (!connection && !trustedHop) {
    // Standalone: loopback callers only; a unix-socket peer (no address)
    // counts as the local proxy hop.
    if (!ip || !isLoopbackAddress(ip)) {
      return 403
    }
  }

  return undefined
}

function _isTrustedRequest(req, options = {}) {
  return getRejectionStatus(req, options) === undefined
}

export function rejectUntrustedRequest(req, res, options = {}) {
  const status = getRejectionStatus(req, options)
  if (status !== undefined) {
    try {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      })
      res.end(
        JSON.stringify({
          ok: false,
          error: {
            code: status === 401 ? "unauthorized" : "forbidden",
            message: status === 401
              ? "Unauthorized: authentication required"
              : "Forbidden: untrusted origin or network",
          },
        })
      )
    } catch (error) {
      /* socket closed */
      bestEffort("http-guard:256", error);
    }
    return true
  }
  return false
}

export function rejectUntrustedWrite(req, res, options = {}) {
  const status = getWriteRejectionStatus(req, options)
  if (status !== undefined) {
    try {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      })
      res.end(
        JSON.stringify({
          ok: false,
          error: {
            code: status === 401 ? "unauthorized" : "forbidden",
            message: status === 401
              ? "Unauthorized: authentication required"
              : "Forbidden: same-origin or local loopback only",
          },
        })
      )
    } catch (error) {
      /* socket closed */
      bestEffort("http-guard:283", error);
    }
    return true
  }
  return false
}
