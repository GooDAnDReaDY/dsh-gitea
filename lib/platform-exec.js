import { bestEffort } from './best-effort.js'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

/**
 * Cross-platform command resolution for npm and bash invocations.
 *
 * On Windows `npm` is `npm.cmd` (not directly executable by execFile) and
 * `bash` may be WSL bash, which cannot see mapped network drives the way
 * Git Bash does. These helpers resolve a working command spec without
 * changing the argument contract on POSIX systems.
 */

export function npmCommandSpec(args = []) {
  const list = Array.isArray(args) ? [...args] : []
  if (process.platform !== 'win32') return { file: 'npm', args: list }
  return { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', 'npm', ...list] }
}

export function resolveBash() {
  if (process.platform !== 'win32') return 'bash'
  const envBash = process.env.HERMES_GIT_BASH_PATH || process.env.GIT_BASH_PATH
  if (envBash && existsSync(envBash)) return envBash
  try {
    const execPath = execFileSync('git', ['--exec-path'], { encoding: 'utf8', windowsHide: true }).trim()
    if (execPath) {
      const gitRoot = resolve(execPath, '..', '..', '..')
      for (const candidate of [
        join(gitRoot, 'bin', 'bash.exe'),
        join(gitRoot, 'usr', 'bin', 'bash.exe'),
      ]) {
        if (existsSync(candidate)) return candidate
      }
    }
  } catch (error) { bestEffort("platform-exec:35", error);  /* fall back to PATH */ }
  return 'bash'
}

export function toShellPath(value) {
  const raw = String(value ?? '')
  if (process.platform !== 'win32') return raw
  const normalized = raw.replace(/\\/g, '/')
  const drive = /^([A-Za-z]):\/(.*)$/.exec(normalized)
  if (drive) return `/${drive[1].toLowerCase()}/${drive[2]}`
  return normalized
}
