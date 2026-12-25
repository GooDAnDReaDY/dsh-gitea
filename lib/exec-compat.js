import { bestEffort } from './best-effort.js'
/**
 * exec-compat (issue #405, GitHub issue 8): the plugin injects `execFile`
 * through several layers; production uses a promisified executor
 * (arity 3, returns a Promise) while some call sites were written against
 * the native callback-style Node API (arity 4). Calling a promisified
 * executor with a callback never fires it, so the surrounding promise
 * never settles - a silent infinite hang.
 *
 * runExecCompat accepts both shapes:
 *   - callback-style executors (arity >= 4) are wrapped in a Promise;
 *   - promise-returning executors are awaited;
 *   - synchronous object/string returns are normalized.
 * Errors are rejected with `.stdout`/`.stderr` attached so callers can
 * keep their existing empty-repository and not-found handling.
 */

function isPromiseLike(value) {
  return !!value && typeof value.then === 'function'
}

function normalizeResult(value) {
  if (value && typeof value === 'object' && 'stdout' in value) {
    return { stdout: value.stdout ?? '', stderr: value.stderr ?? '' }
  }
  return { stdout: String(value ?? ''), stderr: '' }
}

export async function runExecCompat(run, cmd, args, opts = {}) {
  if (typeof run !== 'function') {
    throw new TypeError('executor is required')
  }
  if (run.length >= 4) {
    return await new Promise((resolve, reject) => {
      const settle = (err, stdout, stderr) => {
        if (err) {
          try {
            err.stdout = stdout
            err.stderr = stderr
          } catch (error) { bestEffort("exec-compat:39", error);  /* frozen error object */ }
          reject(err)
          return
        }
        resolve({ stdout: stdout ?? '', stderr: stderr ?? '' })
      }
      let result
      try {
        result = run(cmd, args, opts, settle)
      } catch (err) {
        reject(err)
        return
      }
      // Some wrappers have callback-style arity but return a promise.
      if (isPromiseLike(result)) {
        result.then((value) => resolve(normalizeResult(value)), reject)
      }
    })
  }
  const result = await run(cmd, args, opts)
  return normalizeResult(result)
}
