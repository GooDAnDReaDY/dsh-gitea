import assert from 'node:assert/strict'
import test from 'node:test'

import { buildRepoLink, parseRemoteWebUrl } from '../lib/repo-link.js'

test('remote URLs become browsable repository URLs', () => {
  const cases = [
    ['git@git.example.com:acme/docs.git', 'https://git.example.com/acme/docs'],
    ['ssh://git@git.example.com:2222/acme/docs.git', 'https://git.example.com:2222/acme/docs'],
    ['https://git.example.com/acme/docs.git', 'https://git.example.com/acme/docs'],
    ['git@git.example.com:acme/docs/tree/main/sub', 'https://git.example.com/acme/docs'],
  ]
  for (const [remote, expected] of cases) {
    assert.equal(parseRemoteWebUrl(remote), expected, remote)
  }
})

test('a loopback remote stays http, the configured baseUrl wins over the scheme guess', () => {
  assert.equal(parseRemoteWebUrl('git@127.0.0.1:acme/docs.git'), 'http://127.0.0.1/acme/docs')
  assert.equal(
    parseRemoteWebUrl('git@git.example.com:acme/docs.git', { baseUrl: 'http://git.example.com' }),
    'http://git.example.com/acme/docs',
  )
  // Plain http to a non-loopback host is upgraded: a link over cleartext would
  // be blocked or downgraded by the browser context DSH runs in.
  assert.equal(
    parseRemoteWebUrl('http://git.example.com/acme/docs.git'),
    'https://git.example.com/acme/docs',
  )
  assert.equal(
    parseRemoteWebUrl('http://git.example.com/acme/docs.git', { baseUrl: 'http://git.example.com' }),
    'http://git.example.com/acme/docs',
  )
})

test('unusable remotes yield no link', () => {
  for (const remote of ['', 'file:///home/user/docs', '/srv/git/docs.git', 'https://git.example.com/docs']) {
    assert.equal(parseRemoteWebUrl(remote), '', remote)
  }
})

test('the link falls back to defaultOwner/defaultRepo only without a remote', () => {
  assert.equal(buildRepoLink({ icon: 'forgejo' }), null)
  assert.deepEqual(
    buildRepoLink({ baseUrl: 'https://git.example.com', defaultOwner: 'acme', defaultRepo: 'docs' }),
    { url: 'https://git.example.com/acme/docs', icon: 'forgejo' },
  )
  assert.deepEqual(
    buildRepoLink({ remoteUrl: 'git@git.example.com:acme/docs.git', baseUrl: 'https://other.example.com', defaultOwner: 'x', defaultRepo: 'y' }),
    { url: 'https://git.example.com/acme/docs', icon: 'forgejo' },
  )
})

test('the icon setting selects the mark, `none` hides the link, unknown values fall back', () => {
  const remoteUrl = 'git@git.example.com:acme/docs.git'
  assert.equal(buildRepoLink({ remoteUrl, icon: 'gitea' }).icon, 'gitea')
  assert.equal(buildRepoLink({ remoteUrl, icon: 'bogus' }).icon, 'forgejo')
  assert.equal(buildRepoLink({ remoteUrl, icon: 'none' }), null)
})
