## 0.7.69 (2027-01-01)

### Fixed
- HTTP guard recognises DSH 0.2.2+ `connection.admit` as the authenticated connection hop alongside legacy `connection.requestRejection`; guarded plugin routes behind a reverse proxy are reachable again on DSH 0.2.2–0.4 (standalone fail-closed, cross-site and opaque-origin rejection, and legacy rejection unchanged) (#488, GitHub PR #11).

## 0.7.68 (2026-12-27)

### Compatibility
- DSH `0.4.0-rc.1`: `engines.dsh` and DSH `@deepseek-ai/dsh-*` peer ranges extended with `>=0.4.0-rc.1 <0.5.0-0` while preserving 0.2/0.3 support (#486).
- Verified DSH 0.4 runtime/UI contracts and added semver regression coverage.

## 0.7.67 (2026-12-25)

### Added
- Tool-surface profiles: `toolSurface: "facades"` (default lean surface with 13 resource facades) and `"full"` (opt-in compatibility aliases); settings UI, docs, and `tool-surface` tests updated.
- Persistent API cache (`lib/api-cache.js`) under `~/.dsh/storages/dsh-gitea/api-cache/` with ETag/TTL revalidation, per-instance namespaces, explicit `stale: true` fallback on network/429/5xx failures (never 404/403), and config `apiCacheEnabled`/`apiCacheTtlMs`.
- Per-instance rate-limit governor (`lib/rate-limit-governor.js`) with bounded concurrency, sliding window, `Retry-After`/429/`X-RateLimit-Reset` handling, and config `apiRateLimitPerMinute`.
- Declarative automation rules in `.gitea/automation.json`: `gitea_automation` / `gitea_automations` facade (`read`, `validate`, `simulate`, `run`), strict validation, label/comment/close/assign actions, audit entries, confirm/config gates, and config-gated signed-webhook automation.
- PR Review Workbench: `gitea_pr_brief` tool, `GET /dsh-gitea/pr-brief` route, and Web UI drawer **PR Brief** tab composing diff/readiness/CI-RCA/policy/conflicts/reviewers with confirm-gated comment/review/merge actions.
- Release Provenance Verifier (`lib/release-provenance.js`): `gitea_release_assistant` action `verify_provenance` and `gitea_release_pipeline` action `verify` cross-checking local metadata, git tag, Gitea tag/release/commit, npm latest, GitHub release, doctor, engines.dsh, and optional production verification.

### Fixed
- `scripts/dsh-plugin-check.mjs` / `scripts/kit/check.mjs` parse both npm pack JSON array and object-keyed output shapes.
- Audit fixes (#454–#458): PR brief treats policy/conflict blockers as merge blockers and fails closed on policy errors; automation rules reject symlink escapes and preserve existing label IDs; persistent cache env overrides use per-namespace files and clear() flushes to disk; provenance verifier blocks unsafe registry URLs/redirects and formats results accurately; task-service shares cache/governor and loader config updates invalidate cached clients.
- Rate-limit governor retry timer no longer unrefs while a request is waiting on Retry-After/sliding-window delay (#459); Node 22 and 24 tests both pass.
- Silent comment-only catch blocks in `lib/` now record `bestEffort` traces so the preflight AST gate passes without changing recovery semantics (#460).

## 0.7.66 (2026-12-24)

### Added
- Vendored internal dsh-plugin-kit 0.2.0 into lib/kit/ (no runtime package dependency).
- Standard files and scripts/dsh-plugin-check.mjs; npm run check:self.

## 0.7.65 (2026-12-22)

### Fixed
- Updater CLI working directory fallback honors DSH_HOME instead of always using ~/.dsh.

## 0.7.64 (2026-12-22)

### Fixed
- `/dsh-gitea/webhook` declares `auth: 'anonymous'` for DSH 0.3 (#448).

# Changelog
## 0.7.63 (2026-12-19)

- DSH 0.3 Desktop (#444): one-click updater honors the admitted owner Peer from DSH 0.3 WebServer for shell-forwarded requests; legacy checks remain.
- Hygiene (#445): replaced two silent catch blocks in lib/client.js with debug logging.


## [0.7.62] - 2026-12-17

### Security & input hardening (#433, #434, #435, #436, #441)
- `gitea_code_search` and mirror sync validate branch and remote names before `git` is invoked, rejecting option-like values (`--open-files-in-pager`, `--force`, etc.); shared `lib/git-args.js` also backs `pr-rebase`.
- `gitea_worktree_gc` requires explicit `confirm: true` together with `prune: true`; the tool schema exposes `confirm`, and Hub `clean`/`gc` now performs the real prune in the pinned repository directory.
- Hub POST destructive actions (`merge`, `close`, `clean`/`gc`, `stack-rebase`, `webhook-clear`) require explicit boolean `confirm: true`; the Web UI sends it on an explicit button click, `stack-rebase` no longer defaults to confirmed, and `gitea_issue_comment_delete` requires strict boolean confirmation.
- Conflict resolution mutations and mirror git pushes require a configured `gitWrapper`; Hub mirror sync passes the wrapper/settings through.
- `task-service` validates `externalRef` (safe identifier, no `--`) before writing the hidden idempotency marker.

### UI, compatibility & docs (#437, #438, #439, #440)
- Action cards are self-contained HTML: inline DSH theme styles replace the external gstatic.com script, Hub requests resolve the DSH mount path at runtime, and destructive card buttons send explicit confirmation.
- Remaining dead/test-only exports were removed or wired (`compareSemver` now backs SemVer validation); test hooks are documented and guarded by `test/export-hygiene.test.mjs`.
- Windows portability: npm invocations resolve `cmd.exe` on Windows, bash-backed deploy/publish tests locate Git Bash or skip explicitly, and the test suite passes on Windows.
- Documentation: package.json description, README EN/RU/ZH (`gitea_labels`, `gitea_code_search`, SSE reconnect wording, confirm/wrapper/card security notes, externalRef validation), and webhook-signature comment are synchronized with actual behavior.

## [0.7.61] - 2026-12-17

- Fix: `deploy.sh verify` and `post_install_checks` poll `WEB_BASE` for up to 30 seconds after service restart instead of a single immediate fetch, so the canonical install/verify gate no longer fails while DSH is still binding its port (#425).

## [0.7.60] - 2026-12-17

- Fix: `deploy.sh verify` and `post_install_checks` accept DSH's HTTP 401 authentication challenge as a live response instead of requiring 2xx; HTTP 5xx and unreachable endpoints still fail the probe (#425).
- Docs: README EN/RU/ZH Requirements show the exact declared `engines.dsh` range (`>=0.1.7 <0.4.0-0 || >=0.3.0-alpha.1 <0.4.0-0`) so `dsh-plugin doctor` passes on the release candidate; docs-consistency test allows host-range literals from `package.json`.

## [0.7.59] - 2026-12-17

### Security & path hardening (#418, #419, #420)
- Session-pinned cwd allowlist now canonicalizes both pinned roots and requested paths (`realpath` + `path.resolve`) before comparison: `..` and symlink traversal can no longer escape a pinned repository; hub mutations with such a cwd return 403.
- `resolveMergeConflicts` validates every target path before writing, rejects absolute/traversal targets, confines writes to the repository, and reports `git add`/`git commit` failures instead of returning `applied: true`.
- `POST /dsh-gitea/release-assistant` rejects `cwd` outside session-pinned repositories and requires `confirm: true` before `checkTests` runs `npm test`.

### Tool surface, routing & analytics (#421, #422, #423, #427)
- Compatibility aliases use their canonical tool's own parameter schema (instead of the whole facade union) and register with `deferLoading: true`. The `tool-surface` test now measures actual `apply()` output: 135 default tools and ~100 KB schemas, bounded by 140 tools / 110 KB; eager facades remain within 20 tools / 24 KB. README and DESIGN document 136 aliases (123 active by default).
- `gitea_usage_report` counts facade calls made through the registered `execute` path.
- `gitea_release_mgmt` facade actions are disambiguated: `release_now` routes to `gitea_releases` action `plan`, while `release_plan` routes to `gitea_release_plan`; `buildFacadeRoutes` now throws on duplicate action names.
- `GiteaClient` validates label/release/webhook/milestone/actions ids and returns a validation error instead of requesting `/null`.

### Operations & hygiene (#424, #425, #426, #428)
- Removed dead exports `buildAliasManifest`, `matchRouteTemplates`, and `isWorktreeTool`.
- `deploy.sh verify` probes `WEB_BASE` over HTTP with a 5-second timeout and fails on non-2xx responses.
- Release pipeline uses npm's real `--allow-same-version` flag instead of the unknown `--allow-same-root`.
- `publish-github.sh` FORBIDDEN guard checks raw tree entries that are both allowed and forbidden, making the refusal branch reachable.

## [0.7.58] - 2026-12-14

- Release: 0.7.57 cannot be published on npm ? the registry permanently reserves a version that was published and then unpublished ("Cannot stage previously published version"). 0.7.58 carries the same changes so users can install a version that admits DSH 0.3.0-rc.1 (GitHub #10).
- Fix: `engines.dsh` and DSH peers cover the 0.3 prerelease line; suppressed failures leave a trace (see 0.7.57 entries).

## [0.7.57] - 2026-12-14

- Fix: подавленные ошибки больше не исчезают. Фоновый планировщик логирует сбой задачи (`bestEffort(..., 'warn')`), упавший подписчик событий, отказ API в conflict-assistant, fallback merge-file, запись audit-store, mirror-проверки chip и скан package.json оставляют запись с причиной; 8 пустых promise-catch заменены маркером (#413).
- Fix: `engines.dsh` и четыре DSH-peer-а теперь покрывают 0.3 prerelease-line (`>=0.1.7 <0.4.0-0 || >=0.3.0-alpha.1 <0.4.0-0`), добавлен semver-гейт (#415).
- Chore: удалён worktree `dsh-gitea-wt-0.8.0` вне `.worktrees` и смерженная ветка `audit-0.7.56` (#414).

## [0.7.56] - 2026-12-06

### Repository Link: Configured Instance for the Default Repository (#411)
- **Dead link over an ssh Host alias**:
  - An `origin` like `ssh://git@gitbox/owner/repo.git` uses an ssh Host alias, which never matches the configured instance by hostname - the drawer link pointed at `https://gitbox/...` and was dead. Found in the final check of 0.7.55 on this repository's own checkout.
  - An origin naming the configured default repository (`defaultOwner`/`defaultRepo`, compared without case, the way Gitea and Forgejo look repositories up) now opens on that instance: its scheme, port and sub-path. Any other remote keeps the 0.7.55 behavior.

## [0.7.55] - 2026-12-06

### Repository Link in the Git Drawer (#407, external contribution by @pvlb-dev via GH PR 9)
- **Drawer header link**:
  - A Gitea/Forgejo mark next to the repository name opens the repository page of the checkout in a new tab. Sources live in `assets/logos/` with attribution; the client embeds the exact file bytes and a test keeps the two in sync.
  - The URL is resolved from the `origin` remote (`ssh://`, scp-like, `http(s)`, `git://`). When the remote lives on the configured instance (same hostname, ports ignored) the link uses that instance's scheme, port and sub-path; otherwise an explicit `http(s)` remote is kept as is and an ssh or git remote gets `https` (`http` on loopback). `defaultOwner`/`defaultRepo` are the fallback.
  - New `repoLinkIcon` setting: `gitea` (default), `forgejo` or `none` to hide the link. `/git-status` carries an additive `repoLink` field, so the drawer needs no second request.
- **Hardening of the contribution** (review commit):
  - The git snapshot no longer carries the credentials of the origin: `redactRemoteUrl` strips the userinfo before the remote is serialized into `/git-status`. Checkouts made by credential helpers keep `https://oauth2:TOKEN@host/...` as their origin.
  - URL resolution fixes from review: an scp-like origin never matched an instance URL with a port (the link lost its port), an ssh port leaked into the web link, sub-path installs linked to the wrong path, and an explicit `http` remote was upgraded to `https`.
  - README EN/RU/ZH document the setting (the docs-consistency guard failed without the RU/ZH rows); the Gitea logo attribution follows the notice Gitea publishes.

### Post-Merge Audit: Origin Credentials in Tool Output (#409)
- `pr-rebase.js` echoed the raw origin in its mismatch error; the origin now enters redacted. `readGitOrigin` hands `deps.remoteUrl` to every tool layer without userinfo.
- `repo-link`: a drive letter before the colon (`C:/srv/repo.git`) is no longer read as a host.

## [0.7.54] - 2026-12-03

### Executor Compatibility: git_graph Hang Fix (#405, external report by @AltracasysHC)
- **Promisified vs callback executors**:
  - `gitea_worktrees action: git_graph` hung forever when the injected executor was promisified (production shape: `promisify(execFile)`, arity 3) because `lib/graph.js` called it callback-style - the callback never fired and the promise never settled, with no error and no timeout. The same silent-hang class existed in `lib/reviewer-matcher.js` (`analyzeGitContributors`, used by reviewer suggestions).
  - New `lib/exec-compat.js` (`runExecCompat`) accepts both executor shapes: callback-style (arity >= 4) is wrapped in a Promise, promise-returning executors are awaited, synchronous returns are normalized, and errors reject with `.stdout`/`.stderr` attached so the existing empty-repository and unknown-revision handling keeps working.
  - `graph.js` and `reviewer-matcher.js` now use the shared helper; `lib/handlers/repos.js` already supported both shapes.
- **Coverage**:
  - 9 new tests: both executor shapes, hybrid arity+promise, error propagation with stderr, and no-hang race guards for `fetchCommitGraph` and `analyzeGitContributors`.
  - The tool-surface dispatch test no longer skips `git_graph` (the route now completes), and the `#362` windowsHide pins reflect the new call shape.


## [0.7.53] - 2026-11-30

### Security Hardening: Plaintext Warning, Webhook Flood Guard, Cache Hygiene (#399, #400, #401)
- **Plaintext Transport Warning (#399)**:
  - `insecureTransportWarning(baseUrl)` in the client: fires for `http://` to non-loopback hosts, silent for HTTPS and loopback.
  - Every tool result and the settings config payload carry `transportWarning` when the configured transport would ship the Gitea token unencrypted; README EN/RU/ZH security sections document it.
- **Webhook Flood Guard (#400)**:
  - The unauthenticated webhook endpoint rejects oversized payloads by `Content-Length` with HTTP 413 before buffering.
  - Per-source sliding-window rate limit (60 req/min) answers floods with HTTP 429; the source map self-prunes.
- **Client Cache Hygiene (#401)**:
  - The cache key is a sha256 digest of `baseUrl#token#timeoutMs` - the raw bearer token never appears in any key string, memory dump or diagnostics snapshot.
  - Eviction is LRU (hits refresh recency) instead of FIFO, keeping hot instances alive under multi-instance configurations.
- **Alias Schema Regression Fix (0.7.49 follow-up)**:
  - Compatibility aliases registered from facade parameters inherited the facade's required `action` flag, so calling any single-action historical tool name failed validation with "missing required property action" in production since 0.7.49. Alias schemas now strip the flag (both the manifest and LEGACY_MAP registration loops); the regression is covered by the security-hardening suite executing registered alias tools.


## [0.7.52] - 2026-11-30

### Reverse Proxy Support (#402, external contribution by @lj5645 via GH PR 7)
- **Mount-aware plugin URLs**:
  - The Web UI resolves the mount the app is served from (`window.__DSH_BOOT__.baseUrl` when the host publishes one, otherwise `document.baseURI`) and prefixes root-relative plugin URLs (`/dsh-gitea/config`, `/git-status`, `/hub`, `/events`, `/sse`) with it, so deployments behind reverse proxies with a mount path (fnOS app gateway, nginx, Caddy, tunnels) stop leaving the app mount.
  - The config fetch tries the prefixed URL first, falls back to the root path, reports the attempted URLs on failure and no longer renders the settings form without a draft (fixes the `Cannot read properties of null` crash).
- **Trusted connection gate**:
  - `http-guard.js` now treats the DSH connection service as the authoritative authentication: same-origin Host/Origin/Referer heuristics are relaxed only for requests the service has authenticated (the gate runs first and rejects before them), and cross-site requests remain strictly rejected.
  - Standalone mode (no connection service) keeps the strict fail-closed behavior established by #346/#347: loopback callers only, strict same-origin, unknown peer address fails closed.
  - Unix-socket peers (no peer address) count as the local reverse-proxy hop for connection-authenticated requests.
- **Hardening of the contribution** (review commit): the relaxation is limited to connection-authenticated requests - a bare loopback hop no longer bypasses the same-origin checks in standalone mode; 4 new guard tests cover the relaxed and preserved paths.


## [0.7.51] - 2026-11-27

### Self-Release Pipeline, Usage Analytics & Platform Matrix (#395, #396, #397)
- **Self-Release Pipeline (#395)**:
  - New `gitea_release_pipeline` tool (facade action `pipeline` in `gitea_release_mgmt`): codifies the release cycle - gates (size budget, leak scan, optional npm test), version bump, CHANGELOG entry, git commit, npm publish, sanitized mirror publish with tag.
  - `action: plan` lists the full step list without executing; `action: execute` requires `confirm: true`, refuses foreign repositories (package identity guard) and aborts before any mutating stage when a gate fails.
- **Durable Audit & Usage Analytics (#396)**:
  - Hub mutation audit entries persist to jsonl (`storages/dsh-gitea/hub-audit.jsonl`), surviving service restarts; explicit `DSH_GITEA_AUDIT` override supported.
  - `getToolUsageSnapshot()` separates facade call counters from legacy alias counters; new ecosystem tool `gitea_usage_report` (gated by `enableEcosystemTools`) exposes usage plus the latest hub mutations.
- **Adaptive Platform Matrix (#397)**:
  - `scripts/build-route-map.mjs` distills the vendored Gitea 1.27.1 / Forgejo specs into `assets/route-map.json` (482 / 537 routes, 44 KB, ships in the package).
  - New `gitea_capabilities` tool: detects instance flavor, builds the facade/action matrix for the detected platform and flags known capability gaps (repository code search absent on both platforms; unversioned package lookup Gitea-only); `check-route` mode probes single method+path.
  - Consistency test: the shipped route map must mirror the vendored fixtures exactly in both directions.
- **Follow-up fix**: `gitea_capabilities` dispatch restored pre-config (missed in the feature commit, caught by CI on a clean checkout).


## [0.7.50] - 2026-11-21

### Hub Security: Session-Pinned cwd Allowlist, Honest HTTP Codes, Mutation Audit (#382)
- **Session-pinned cwd allowlist**:
  - POST /dsh-gitea/hub no longer accepts arbitrary `cwd` values: a request-supplied directory is honored only when it is a session-pinned repository root (verified git dir remembered by agent sessions) or a directory nested inside one (nested worktrees).
  - Foreign directories are rejected with HTTP 403 and an audit entry; actions without an explicit cwd keep the trusted host working directory.
  - New `pinnedRepoDirFor` helper in `lib/session-git.js`.
- **Honest HTTP status codes**:
  - Handler failures no longer return HTTP 200: generic failure -> 400, merge conflicts -> 409, unexpected dispatcher exceptions -> 500, upstream PR fetch failure -> 502. Unconfigured-instance GET polling responses are intentionally unchanged.
- **Mutation audit trail**:
  - Every mutating hub action is recorded (action, owner/repo, cwd, result/rejection; last 100 entries) and exposed in the hub GET payload under `audit` plus `getHubAuditLog()`.


## [0.7.49] - 2026-11-21

### Tool Surface Facades, Product Boundaries & API Contract Guard (#376, #385, #386)
- **Resource Facades & Surface Budget (#376)**:
  - The registered agent surface shrank from 133 tools to **12 resource facades** (plus an opt-in ecosystem facade) with an `action` parameter: `gitea_issues`, `gitea_label_milestones`, `gitea_pulls`, `gitea_reviews`, `gitea_release_mgmt`, `gitea_repos`, `gitea_branches_tags`, `gitea_notify`, `gitea_actions`, `gitea_worktrees`, `gitea_webhooks_security`, `gitea_hub`, `gitea_ecosystem`.
  - The internal per-action registry (96 actions) and all handler implementations stay unchanged; every historical tool name remains functional through manifest-generated compatibility aliases carrying a deprecation date (`0.11.0`), a removal target (`1.0.0`, planned 2027-06-01) and per-alias call counters.
  - New `lib/tool-facades.js` builds facade definitions, routes and the alias manifest; unknown actions return a structured error listing known actions.
  - CI budget (`test/tool-surface.test.mjs`): default surface ≤ 20 tools, facade schemas ≤ 24 KB (23.8 KB), full routing coverage of all 96 actions.
- **Product Boundaries & Honest Naming (#385)**:
  - `gitea_ai_review` renamed to **`gitea_pr_static_review`** — the tool performs heuristic static analysis (secrets, Conventional Commits, path traversal, suggestion blocks), not LLM review; the old name stays as a compatibility alias.
  - Ecosystem tools (task tracker, memory brain, incident report, duty report, triage digest, project health, analytics, public mirror telemetry, package registry) are **off by default** and register only with `enableEcosystemTools: true`.
  - DESIGN.md defines the product levels (Core / Ops / Ecosystem / UI) and the delegation boundaries to dsh-drives / dsh-kanban / dsh-pulse.
- **OpenAPI Route Contract (#386)**:
  - Vendored the Gitea 1.27.1 and Forgejo API specifications (`test/fixtures/`).
  - New `test/openapi-contract.test.mjs` intercepts `GiteaClient.request()` and validates every client method's method+path against BOTH specifications (~80 distinct routes), with an explicit, reasoned allowlist for documented divergences (the deliberate code-search probe that degrades to local git grep, and the Forgejo unversioned package lookup).
  - Verified against a live Gitea 1.27.1 instance: the probed code-search route returns 404, matching the vendored spec.


## [0.7.48] - 2026-11-19

> Originally published as 0.10.0 (unapproved minor bump) and recalled the same day; re-released as 0.7.48.

### Documentation Truth & UI Behavioral Coverage (#374, #375, #383, #390)
- **README EN/RU/ZH Modernization (#374)**:
  - Removed the frozen v0.7.6 "What's New" journals and "Added in vX" headers (history lives in CHANGELOG.md only).
  - Tool claims updated to the real surface: 96 canonical tools plus 37 legacy aliases (was "20+").
  - Settings table now lists exactly the 17 Config schema fields; the removed `webhookSecret` row is gone.
  - Restored the lost subject in the security routes section (EN/RU).
  - New `docs-consistency` guard: journal sections, stale "20+" claims, tool counts, every Config field, version literals and Requirements sections are validated against the code on every test run.
- **DESIGN.md Split Into Contract + Decision Log (#375)**:
  - Remediation-package journals (sections 13-19) moved verbatim to `docs/design/DECISIONS.md`; DESIGN.md keeps only the current product contract.
  - Stale manual metrics (base version 0.7.21, ~1390/~805/~756/~611 line counts, 57-tool claims) removed; sizes are owned by `scripts/size-budget.mjs`, counts by the docs-consistency test.
- **Behavioral Client UI Tests (#383)**:
  - Extracted and exported pure DOM-free derivations from the client factory: `resolveStatusPhase` (loading/unavailable/ready), `deriveSyncBadges` (dirty/clean, ahead/behind, writable), `configToDraft` (settings mapping) and `DRAWER_TAB_IDS`; the settings form and drawer tab bar consume the shared helpers.
  - New `test/client-behavior.test.mjs` executes the factory in a DOM-free VM and covers chip phases, badges, settings draft, drawer tabs and en/zh dictionary parity.
  - Fixed a stale updater initial state: `currentVersion` no longer starts as a hardcoded `0.7.6` and renders only once known.
  - Static "file contains string" UI assertions replaced by the behavioral tests; only compliance guards remain static (design tokens, data-dsh-plugin marker, no-cyrillic, no hardcoded colors, regression pins).
- **Packaging Metadata (#390)**:
  - `engines.dsh: >=0.1.7` declared in package.json and documented in the new README Requirements sections, closing the dsh-plugin doctor findings.


## [0.7.47] - 2026-11-19

> Originally published as 0.9.0 (unapproved minor bump) and recalled the same day; re-released as 0.7.47.

### CI Quality: Lint Guard, Node 20/22/24 Matrix & Size Budget (#380, #381, #384)
- **Single `submitPullReview` Declaration (#380)**:
  - Removed the shadowed duplicate declaration in `GiteaClient` (`lib/gitea-client.js`); the delegating method with the `body = {}` default is now the only one. Both bodies were semantically identical (`POST /pulls/{number}/reviews`).
- **Lint Guard, Node Matrix, Deterministic Installs (#381)**:
  - Added ESLint 9 (devDependency) with a correctness-only flat config: `no-undef`, `no-unused-vars`, `no-dupe-class-members`; browser globals declared for `lib/client.js`, Node globals for the rest; caught errors exempt.
  - CI now runs a Node 20/22/24 matrix (fail-fast off), uses `npm ci` against the committed lockfile with npm cache, runs `node --check` over every `lib/**/*.js` module, and executes the lint step before tests.
  - Added `engines.node >= 20` to `package.json`.
  - Fixed all 79 pre-existing `no-unused-vars` findings with no behavior changes: unused imports removed (including the dead `scheduler` import in `lib/index.js`), unused arguments prefixed with underscore, write-only locals (`capturedInit`, `resHeaders`) and the dead `var exports` shim line in `lib/client.js` removed (client factory test updated accordingly).
- **Package Size Budget (#384)**:
  - New `scripts/size-budget.mjs`: package file WARN at 50% (131072 B) and BLOCK at 80% (209715 B) of the 256 KiB hard limit; `lib/` source files WARN above 600 lines; prints current headroom.
  - Integrated into CI and `deploy.sh check` (budget runs before the hard pack gate; a block-level finding fails the run).
  - DESIGN §12.2: outdated line counts replaced by the budget reference; escalation rule recorded — a file entering the 80% zone must be decomposed (or receive an owner-approved DESIGN rationale) before the next release.

## [0.7.46] - 2026-11-19

> Originally published as 0.8.0 (unapproved minor bump) and recalled the same day; re-released as 0.7.46.

### Single Canonical Publisher, Whole-Tree Leak Scan & Unified Install Policy (#377, #378, #379)
- **Single Canonical Allowlist Publisher (#377)**:
  - `publish.sh` is now a thin compatibility wrapper delegating to the canonical allowlist publisher `scripts/publish-github.sh`; the legacy denylist tree builder is removed.
  - Extended the FORBIDDEN list (`publish.sh`, `scripts`, `docs`, `dist`) so service paths are refused even if the allowlist changes later.
  - Added contract test `test/publish-tree.test.mjs`: the published GitHub tree must equal `package.json` `files` plus reader-facing root files, must contain no forbidden paths, and must keep required product files.
  - `AGENTS.md` and `index.md` now name `scripts/publish-github.sh` as the only canonical publication path.
- **Whole-Tree Leak Scan Coverage (#378)**:
  - `scripts/leak-scan.mjs` now scans every git-tracked file (filesystem walk fallback for non-git fixtures) instead of four product directories; `docs/`, `scripts/`, `deploy.sh`, `publish.sh` and `CHANGELOG.md` are covered.
  - Depersonalized all findings the extended scanner reports on the tree: real LAN IP replaced with an RFC 5737 documentation address, developer home path / username / internal mount and leaked SHA literals removed from `docs/plans`, `docs/superpowers` and `CHANGELOG.md`.
  - Added fixture regression tests: the scanner must report LAN addresses and developer paths inside `docs/plans`, and must scan `scripts/`, `deploy.sh` and root markdown files.
- **Unified Installer Flag Builder & Release-Age Quarantine (#379)**:
  - New `lib/install-args.js` (`buildPluginInstallArgs`) is the single source of the install flag set for both `deploy.sh` and the one-click updater (`lib/plugin-updater.js`).
  - `deploy.sh install` no longer passes `--config.minimumReleaseAge=0`: production installs now honor the npm release-age quarantine exactly like the UI updater; a freshly published version may need to wait out the quarantine window.
  - New `deploy.sh install-args` mode resolves flags through the shared helper; parity tests assert both paths emit identical flag sets and no path disables the quarantine.
- **Hub POST Body-Read Race Fix (#388)**:
  - Fixed a hang in `/dsh-gitea/hub` POST handling: the route awaited a dynamic `import()` and the token resolver before reading the request body, letting request events pass before listeners were attached on Node 22 — CI had been red on every push since at least 0.7.45.
  - `handleHubRequest` is imported statically; the POST body is read immediately after the write guard, before token resolution; `readBody` resolves an empty buffer for already-ended streams; a hang-guard regression test pins the behavior.
  - CI (`CI / test`, Node 22) is green again on push and PR.

## [0.7.45] - 2026-11-12

### Canonical Deployment Script & Standardized Delivery Entry Point (#372, #373)
- **Canonical Delivery Script (`deploy.sh`) (#372)**:
  - Added project-specific executable `deploy.sh` supporting three canonical modes:
    - `check`: quality gate running full test suite (`npm test`), memory leak scan (`npm run test:leaks`), 4-place package identity invariant checks, and package file size gate (<= 256 KiB per file). Generates candidate tarball in `dist/`.
    - `install <exact-version>`: production deployment guarded by explicit owner approval variable (`DSH_GITEA_APPROVED=yes`), installing immutable published package into the DSH web profile, restarting `dsh-web.service`, and executing post-install smoke checks.
    - `verify [exact-version]`: runtime verification of installed package version and service responsiveness.
- **Documentation & Packaging Hygiene (#372)**:
  - Documented deployment lifecycle in `AGENTS.md` and `index.md`.
  - Updated design contract `docs/design/DESIGN.md` (section 19.26).
  - Added `dist/` to `.gitignore`.
  - Excluded delivery script and development documentation from published npm package via explicit `files` whitelist in `package.json`.

## [0.7.44] - 2026-11-10

### Audit Remediation: Webhook Security, Suggestion Indentation, Lockfile & Dead Export Cleanup (#366, #367, #368, #369)
- **Webhook Sandbox Security Hardening (#366)**:
  - Buffer incoming webhooks in `lib/webhook-sandbox.js` only when `signatureStatus === 'valid'`, preventing unauthenticated flood attacks and cache eviction of legitimate webhook events.
  - Reject replay in `replayWebhook` if the stored entry or target payload has an invalid signature.
  - Added `untrustedPayloadWarning` to `gitea_webhook_sandbox(action: "get")`.
- **PR Line Comment Indentation Auto-Alignment (#367)**:
  - Added `original_line` parameter to `gitea_pr_line_comment` tool definition.
  - Automatically aligns replacement code indentation to match `original_line` using `alignIndentation` before validation.
  - Purged unused dead export `extractSuggestionBlocks` from `lib/ai-review.js`.
- **Ecosystem & Deterministic Dependency Lockfile (#368)**:
  - Added `@deepseek-ai/schemastery: ^3.18.1` to `devDependencies` in `package.json`.
  - Added `package-lock.json` to the git repository, enabling deterministic `npm ci` and passing `npm audit` with 0 vulnerabilities.
- **Dead Export Privatization (#369)**:
  - Privatized `isTrustedRequest` in `lib/http-guard.js`, updating tests to evaluate `rejectUntrustedRequest`.
  - Removed dead export `getSnapshotCacheSize()` in `lib/git-local.js` and updated `clearSnapshotCache()` to return `{ ok: true, cleared: count }`.

## [0.7.43] - 2026-11-10

### CI Actions Job Logs Plain-Text Formatting (#364)
- **CI Job Logs Plain-Text Rendering (`formatToolResult`) (#364)**:
  - Fixed an issue where calling `gitea_ci` with `action: "logs"` returned the literal string `OK` instead of the fetched job logs.
  - Added dedicated string payload handling in `formatToolResult` (`lib/handlers/formatters.js`), ensuring plain-text responses from `/actions/jobs/{id}/logs` and other text endpoints render properly.
  - Added smart tail-truncation to 16,000 characters when log length exceeds 16KB, preserving compiler errors and stack traces at the end of the log while keeping token usage within budget.
- **Automated Tests**:
  - Added `test/ci-logs-formatter.test.mjs` (6 unit tests) verifying verbatim rendering for logs <= 16KB, tail truncation for large logs, empty string handling, and non-regression for `OK` fallbacks.

## [0.7.42] - 2026-11-09

### Windows Git Console Window Suppression & Background Polling Optimization (#362)
- **Windows Console Window Suppression (`windowsHide: true`) (#362)**:
  - Added `windowsHide: true` to all `child_process.execFile` and `child_process.spawn` options across all modules executing `git` or external binaries (`lib/git-local.js`, `lib/worktree-gc.js`, `lib/conflict-assistant.js`, `lib/release-assistant.js`, `lib/graph.js`, `lib/reviewer-matcher.js`, `lib/mirror-dashboard.js`, `lib/pr-stack.js`, `lib/pr-rebase.js`, `lib/handlers/repos.js`, `lib/index.js`).
  - Eliminates transient console window flashes and focus stealing on Windows during periodic git status polling and background git operations.
- **Client Background Polling Optimization (#362)**:
  - Updated `useCrossTabGitStatus` in `lib/client.js` to pause status interval polling when `document.hidden` is true, resuming immediately on tab reactivation via `visibilitychange`.
- **Automated Tests**:
  - Added `test/windows-hide.test.mjs` (10 tests) covering `windowsHide: true` enforcement across all git utilities, `document.hidden` poll suspension, and a static audit across all production source files in `lib/`.

## [0.7.41] - 2026-11-05

### Chat Header Button Visibility & Persistence Polish (#360)
- **Primary Discoverability & Zero-Flicker Persistence (#360)**:
  - Moved the `showChatHeaderButton` setting toggle out of the collapsed Advanced settings accordion into the primary "Core Defaults" section of the Gitea settings form for immediate discoverability in DSH Desktop and Web.
  - Implemented synchronous `localStorage` caching (`dsh_gitea_show_chat_header_button`) in `GitStrip`, ensuring the button stays hidden on the very first render frame upon opening new chats, switching sessions, or restarting DSH Desktop without any visual flicker before the async `/dsh-gitea/git-status` HTTP poll returns.
  - Added direct inspection of `configForms` service on `props.ctx` in `GitStrip` to immediately reflect runtime config document updates.
  - Enhanced automated test coverage in `test/chat-header-button.test.mjs` verifying primary placement before advanced accordion, synchronous zero-flicker suppression when cached, and runtime state synchronizations.

## [0.7.40] - 2026-11-05

### Chat Header Button Visibility Toggle (#358)
- **Chat Header Button Visibility Toggle (`showChatHeaderButton`) (#358)**:
  - Added `showChatHeaderButton` configuration setting (default `true`) allowing users to show or hide the Gitea git status chip in the conversation chat header (`conversation.session.header.utilities`).
  - Implemented real-time reactive toggle updates across windows and tabs via `BroadcastChannel('dsh_gitea_sync')` (`config-change`) and window custom events (`dsh-gitea:config-change`), applying instantaneously without page reloads or process restarts.
  - Returns `null` when disabled, leaving zero DOM footprint in the header utilities toolbar.
  - Preserved full operational access to all Gitea surfaces (Action Cards, Settings card/form, Events, Hub API, agent tools).
  - Main navigation buttons (Remote, "Задачи", Kanban, or "Задачи по расписанию") remain untouched and always visible.
  - Added comprehensive automated unit test suite covering configuration persistence, reactive visibility, and zero regression across other plugin slots.

## [0.7.39] - 2026-10-21

### Public Mirror Bidirectional Sync Dashboard & Webhook Sandbox (#343, #345)
- **Public Mirror Bidirectional Sync Dashboard & Monitoring (#343)**:
  - Implemented `lib/mirror-dashboard.js` with client methods in `lib/gitea-client.js` (`listPushMirrors`, `syncPushMirrors`, `syncPullMirror`).
  - Added agent tool `gitea_mirror_sync_status` to inspect Gitea push mirror statuses, error reports, and commit lag between local `main` and remote mirrors (`github`, `mirror`).
  - Supports dry-run protected forced mirror synchronization (`action: sync` gated by `confirm: true`).
  - Integrated mirror synchronization status and commit lag alerting into `lib/chip-pr-ci.js` (`enrichChip`) and Git status chip in `lib/client.js` with non-blocking timeout protection.
  - Added hub actions `mirror-status` and `mirror-sync` in `lib/routes-hub.js`.
- **Webhook Sandbox & Event Replayer (#345)**:
  - Implemented `lib/webhook-sandbox.js` featuring an isolated 20-entry FIFO ring buffer of raw incoming webhook requests.
  - Automatically captures incoming POST requests on `/dsh-gitea/webhook` with timestamp, event type, action, raw byte size, client IP, delivery headers, and HMAC-SHA256 signature validation status (`valid`, `invalid`, `unsigned`, `unconfigured`).
  - Automatically sanitizes sensitive tokens, API keys, passwords, and private keys from buffered payloads (`sanitizeWebhookPayload`).
  - Added event replay functionality (`replayWebhook`) to re-inject buffered or simulated events into `eventsStore`, `giteaEventsService` event bus, and push notification dispatcher without contacting external Gitea or GitHub servers.
  - Added agent tool `gitea_webhook_sandbox` (`list`, `get`, `replay`, `clear` with `confirm: true` gate).
  - Added hub actions `webhook-sandbox`, `webhook-sandbox-get`, `webhook-replay`, and `webhook-clear` in `lib/routes-hub.js`.
- **Route Architecture Modularization**:
  - Extracted Gitea Hub endpoint execution into dedicated modular handler `lib/routes-hub.js` (287 lines), reducing `lib/routes.js` to 435 lines to strictly enforce the < 600 line limit across all route modules.

## [0.7.38] - 2026-10-21

### Intelligent Reviewer Auto-Assignment, Branch Protection & Deploy Keys Security Audit (#339, #342)
- **Intelligent Reviewer Matcher & CODEOWNERS Auto-Assignment (#339)**:
  - Implemented `lib/reviewer-matcher.js` supporting multi-location discovery across `CODEOWNERS`, `.gitea/CODEOWNERS`, `.github/CODEOWNERS`, and `docs/CODEOWNERS`.
  - Implemented glob pattern matching (`*`, `**`, file extensions, directory prefixes) with standard git precedence (later matching rules override earlier ones).
  - Integrated git blame / commit log contributor ranking fallback when explicit CODEOWNERS rules are absent for modified files.
  - Automatically filters out PR author to prevent self-assignment and provides confidence metrics (`high`, `medium`) with rationale.
  - Added agent tool `gitea_suggest_reviewers` (in `lib/tool-defs/reviews.js` and `lib/handlers/reviews.js`) and integrated automated reviewer recommendations into PR creation (`lib/issue-to-pr.js`).
- **Branch Protection Governance & Deploy Keys Security Audit (#342)**:
  - Extended `lib/gitea-client.js` with comprehensive branch protection and deploy key administration endpoints.
  - Implemented `lib/branch-protection.js` with policy inspection, enforcement (`required_approvals`, `block_force_push`, branch deletion rules), and dry-run preview before mutations (`confirm: true` gate).
  - Implemented deploy keys management (`gitea_deploy_keys`) with read-only/write access inspection, creation, and secure deletion.
  - Implemented automated repository security audit (`gitea_security_audit`) assessing branch protections, deploy key risks, and push rules.
  - Integrated branch protection audit checks into repository health diagnostics (`lib/project-health.js`).
  - Added agent tools `gitea_branch_protection_get`, `gitea_branch_protection_set`, `gitea_deploy_keys`, and `gitea_security_audit` (in `lib/tool-defs/repos.js` and `lib/handlers/repos.js`).

## [0.7.37] - 2026-10-21

### Domain Handlers & Tool Definitions Architecture, Conventional Commits SemVer & Packages Registry (#354, #344, #337)
- **Domain Handlers & Tool Definitions Decomposition (#354)**:
  - Decomposed monolithic `lib/handlers.js` (1538 lines) and `lib/tool-defs.js` (940 lines) into dedicated domain submodules (`lib/handlers/` and `lib/tool-defs/` for issues, prs, releases, repos, reviews, worktrees, formatters, and common helpers).
  - Enforced strict < 600 lines per file architecture constraint across all hand-written source code (every decomposed module is between 25 and 281 lines).
  - Preserved 100% public contracts, legacy tool aliases, and export signatures via root facades `lib/handlers.js` (~115 lines) and `lib/tool-defs.js` (1 line).
- **Conventional Commits SemVer Analyzer & Release Generator (#344)**:
  - Implemented `lib/release-generator.js` with automated commit parsing according to Conventional Commits specification.
  - Automatically calculates next SemVer version (`calculateSemverBump`, `bumpVersion`) based on breaking change markers (`!`, `BREAKING CHANGE:` footer), new features (`feat:`), and fixes/chores.
  - Generates structured, grouped Markdown changelogs with scopes, PR links, and author attribution.
  - Integrated automated security scanner (`scanReleaseTextForSecrets`) to detect and sanitize private IPs and leaked credential tokens from release notes.
  - Added agent tool `gitea_release_plan` and wired into release assistant workflow.
- **Gitea Package Registry Integration (#337)**:
  - Implemented `lib/package-registry.js` with client methods in `lib/gitea-client.js` (`listPackages`, `getPackage`, `deletePackageVersion`).
  - Added agent tools `gitea_packages_list`, `gitea_package_get`, `gitea_package_delete` (gated by `confirm: true` with dry-run preview), and `gitea_package_config`.
  - Supports client configuration generation for npm (`.npmrc`), PyPI (`~/.pypirc`), OCI/Docker (`docker login`), and Generic packages.

## [0.7.31] - 2026-10-19

### DSH Connection Authentication & Route Security Boundary (#346, #347)
- **Host Connection Authentication (#346, #347)**: Integrated DSH Host Connection Service (`ctx.connection.requestRejection(req)`) across all read and write routes (`/dsh-gitea/config`, `/events`, `/git-status`, `/git-graph`, `/sse`, `/release-assistant`, `/hub`), enforcing strict authentication for external LAN/WAN clients and rejecting unauthenticated requests with HTTP 401 Unauthorized or 403 Forbidden.
- **Write Guard Bypass Remediation (#346)**: Eliminated reliance on spoofable client headers (`Host`, `Origin`, `Sec-Fetch-Site`) for write route authorization, preventing unauthenticated remote tampering with `baseUrl` and `tokenEnv` on `POST /dsh-gitea/config` and securing `GITEA_TOKEN` against exfiltration.
- **Fail-Closed Socket Gating (#346, #347)**: Requests on active network sockets with missing or unknown `remoteAddress` strictly fail closed with HTTP 403.
- **Loopback Fallback Isolation (#347)**: In test/standalone environments without the Connection service, endpoints fall back strictly to local loopback (`127.0.0.1`, `::1`), denying non-loopback network access.

## [0.7.30] - 2026-10-15

### Security Hardening & Settings Deserialization (#333)
- **Hub Actions Write Guard (#333)**: Enforced `rejectUntrustedWrite` fail-closed guard on POST `/dsh-gitea/hub` endpoint (`lib/routes.js`) for PR approval, merging, closing, and worktree garbage collection actions, preventing cross-site request forgery and same-site cross-origin traversal.
- **Settings Describe Row Status Resilience (#333)**: Treated `row.status` as optional in `readServedConfig` (`lib/index.js`), ensuring valid configuration documents returned by `settingsSvc.describe()` on DSH host startup are successfully restored and applied to `dynamicConfig`.

## [0.7.29] - 2026-10-11

### Event Timestamp Resolution & Webhook Secret Persistence (#309, #331)
- **Events Drawer Timestamp Contract (#309)**: Updated event age resolution in `lib/client.js` (`resolveEventEpochSeconds`) to adhere strictly to the canonical `EventStore` contract field `ev.at`. Normalizes ISO-8601 strings, millisecond timestamps, and second timestamps. Falls back gracefully to `ev.timestamp` when `ev.at` is omitted, and safely defaults to `Date.now()` on missing or malformed inputs without producing `NaN` or invalid relative age labels.
- **Webhook Secret Credential Reference Exclusivity & Persistence (#331)**:
  - Eliminated deprecated inline `webhookSecret` declaration from `Config` schema in `lib/index.js` in favor of `webhookSecretEnv` (`role: 'credential-ref'`).
  - Updated `/dsh-gitea/webhook` route in `lib/routes.js` to validate HMAC signatures exclusively via `webhookSecretEnv` resolved from DSH credentials; returns HTTP 401 (`webhook secret not configured`) when `webhookSecretEnv` is unconfigured.
  - Updated `POST /dsh-gitea/config` in `lib/routes.js` and `servedScope.update` in `lib/index.js` to preserve existing `webhookSecret` in settings documents if present when UI forms submit without it, preventing silent document corruption.

## [0.7.28] - 2026-10-08

### Audit Round 2 Remediation & Security Hardening (#279)
- **Hub Write Authorization Guard (#327)**: Enforced `rejectUntrustedWrite` fail-closed guard on POST `/dsh-gitea/hub` endpoint (`lib/routes.js`) to block unauthorized cross-site and non-loopback write requests.
- **Incident Logs Secret Sanitization (#323)**: Sanitized JSON-quoted `"password": "..."` and `"api_key": "..."` in incident report logs and metadata (`lib/incident-report.js`).
- **Merge Gate CI Fail-Closed (#283)**: Guaranteed fail-closed behavior in `checkMergeReadiness` (`lib/merge-gate.js`) when either commit statuses or workflow runs endpoints encounter API errors.
- **PR Rebase Remote & Commit Divergence Guard (#285)**: Added git origin hostname verification against configured Gitea host, origin repository path matching, and verified local branch commit SHA matches PR head SHA before rebasing (`lib/pr-rebase.js`).
- **Task Service ExternalRef Pagination (#299)**: Paginated external reference issue search up to 10 pages when `hasMore` or total count exceeds page capacity (`lib/task-service.js`).
- **Review Event APPROVED Enum (#328)**: Corrected review event submission in `lib/ai-review.js` and `/dsh-gitea/hub` to standard Gitea `APPROVED` enum.
- **Issue-to-PR Draft Verification & Parameter (#329, #306)**: Left draft checklist items unchecked when isolated worktrees are pending creation, and exposed `create_pr` parameter in `gitea_issue_to_pr` tool definition (`lib/issue-to-pr.js`, `lib/tool-defs.js`).
- **Release Notes Multi-Page Fail-Closed & Target Base Branch (#300)**: Fails closed on page 2+ API failures during release notes compilation and filters merged PRs strictly by target `base` branch (`lib/release-notes.js`).
- **Legacy Tool Aliases Parameter Cleanliness (#305)**: Stripped `action.required: true` parameter from registered legacy alias schemas (`lib/index.js`).
- **Truncation Metadata Evaluation (#307, #312)**: Evaluated `truncated: true` and inspection metrics in triage digest and project health when results reach sample limit or response headers indicate `hasMore` (`lib/triage-digest.js`, `lib/project-health.js`).
- **Commit Graph Pagination Race Prevention (#308)**: Sequenced graph request global sequence IDs (`_graphGlobalSeq`) in `lib/client.js` to prevent late responses from overwriting newer offsets.
- **Hub Worktrees Workspace Wiring (#252)**: Passed workspace `cwd` and `sessionId` into worktree action dispatchers in `/dsh-gitea/hub` (`lib/routes.js`).
- **AI Review Diff Hunk Line Tracking (#253)**: Accurately tracked diff hunk line numbers for inline review comments and handled inaccessible diffs gracefully (`lib/ai-review.js`).
- **Ecosystem Service Dispatch Contracts (#254)**: Added `sync_card` and `remember` action enums in tool definitions, with fail-closed error handling when services fail (`lib/memory-brain-sync.js`, `lib/task-tracker-sync.js`, `lib/tool-defs.js`).
- **Release Preflight Patch Version Derivation (#255)**: Auto-derives patch version when target version is omitted, and enforces GitHub mirror remote requirement (`lib/release-assistant.js`).

## [0.7.27] - 2026-10-08

### Audit Remediation, Safety Contracts & Lifecycle Hardening
- **Incident Reporting Secret Masking (#323)**: Strengthened regex sanitization in `gitea_incident_report` (`lib/incident-report.js`) to support quotes in JSON field keys (e.g. `"apiKey": "..."`, `"api_key": "..."`) and strictly mask OpenSSH, EC, and RSA private key header blocks, certificates, and auth credentials.
- **PR Rebase Target & Origin Validation (#285)**: Added upstream PR state validation in `runRebase` (`lib/pr-rebase.js`) to reject closed or merged PRs fail-closed, verified `remote.origin.url` against target `owner/repo`, and blocked rebasing on detached `HEAD`.
- **API Search & Slim Record Field Preservation (#280, #292)**: Handled dual promise/callback execution in `deps.execFile` within `gitea_code_search` (`lib/handlers.js`). Preserved `filename`, `changes`, and `patch` in `slimRecord` across diff payloads. Formatted health API error messages cleanly as `'unknown (API error)'`.
- **Project Health Metrics & Truncation (#307, #312)**: Preserved numeric metric counters in `lib/project-health.js` while recording API failures in `data.errors`. Added explicit truncation indicators (`truncated: true`, `sampleLimit`, `inspectedCount`) in analytics and triage digests.
- **Release Notes Multi-Page Pagination (#300)**: Paginated tags and pull requests up to 5 pages in `buildReleaseNotes` (`lib/release-notes.js`). Fail closed when tags are queried on tag-capable clients but missing; graceful fallback for minimal clients lacking `listTags`.
- **Release Assistant SemVer & Preflight (#325, #255)**: Integrated `semver` library for strict SemVer comparison in `lib/release-assistant.js`. Dynamically resolved current version from `package.json`. Added test-suite and mirror-pipeline readiness preflight checks. Handled error in `readPackageVersion` catch block.
- **Interactive Gitea Hub & Drawer Actions (#252, #255)**: Implemented action dispatcher in `POST /dsh-gitea/hub` (`lib/routes.js`) for approving, merging, and closing PRs, closing issues, switching worktrees, and cleaning merged worktrees. Added runner inspection and assignee filtering to `GET /dsh-gitea/hub`. Localized action controls in `lib/client.js`.
- **Real-Time SSE Lifecycle & Tab Deduplication (#324)**: Wired SSE client cleanup on tab unload and reconnection to prevent event listener leakage in `lib/client.js`. Integrated SSE broadcast with `giteaEventsService` in `lib/routes.js`.
- **Autonomous AI PR Review Submissions (#253)**: Extended `gitea_ai_review` (`lib/ai-review.js`) to submit formal PR reviews with inline line diff comments via `client.createPullReview` and `client.submitPullReview`. Wired background worktree GC inspection into `BgScheduler.onTick`.
- **Ecosystem Sync Bridges (#254)**: Implemented `action: 'remember'` / `sync: true` in `gitea_memory_brain_sync` (`lib/memory-brain-sync.js`) dispatching to `deps.memoryBrain.remember`. Implemented `action: 'sync_card'` in `gitea_task_tracker_sync` (`lib/task-tracker-sync.js`) adhering to `dsh-drives.task-provision.v1`.
- **Extended Gitea Client Endpoints**: Added `createPullReview`, `submitPullReview`, `editPull`, `listRunners`, and `editIssue` alias to `GiteaClient` (`lib/gitea-client.js`).

## [0.7.26] - 2026-10-07

### Test Infrastructure, Ecosystem & Agent Lifecycles (Package 6)
- **Task service numeric label IDs resolution (#298)**: Allowed both numeric label IDs (`int64`) and string label names in `normalizePayload` (`lib/task-service.js`). Resolved string label names to numeric IDs via `client.listLabels(owner, repo)` before API submission, failing closed with `labels-not-found` on unknown labels.
- **ExternalRef cross-repository identity isolation (#299)**: Scoped issue searches by `repo` and `owner` in `lib/task-service.js` and strictly verified repository identity (`issue.repository.name === payload.repo` and matching owner), preventing cross-repository task collision and leakage.
- **Interactive action cards and Gitea Hub view (#252)**: Added Gitea Hub tab in drawer backed by `/dsh-gitea/hub` route to display assigned issues and open PRs with one-click actions. Enriched tool output formatting (`formatToolResult`).
- **Autonomous agent lifecycle & worktree GC (#253)**: Implemented `gitea_worktree_gc` (`lib/worktree-gc.js`) with safe detection of merged worktrees via `merge-base --is-ancestor` and protections for main, current, and dirty trees. Added `gitea_issue_to_pr` (`lib/issue-to-pr.js`) and automated `gitea_ai_review` (`lib/ai-review.js`) with secret leak and path traversal checks.
- **Ecosystem sync & incident automation (#254)**: Implemented bidirectional Task Tracker kanban sync bridge `gitea_task_tracker_sync` (`lib/task-tracker-sync.js`) conforming to `dsh-drives.task-provision.v1`. Added Memory Brain long-term facts indexing `gitea_memory_brain_sync` (`lib/memory-brain-sync.js`) and sanitized incident ticket generator `gitea_incident_report` (`lib/incident-report.js`).
- **One-Click Release Assistant & SSE streaming (#255)**: Added `gitea_release_assistant` (`lib/release-assistant.js`) with SemVer bump validation, multilingual changelog generator, and preflight runner. Implemented `/dsh-gitea/sse` real-time event streaming route with keepalive ping and tab deduplication in `lib/client.js`.

## [0.7.25] - 2026-10-07

### Routing, UI/UX, Git Status Chip & Data Serialization (Package 5)
- **Response field retention (#280)**: Expanded `RECORD_KEYS` and `slimRecord` in `lib/handlers.js` to preserve `labels`, `milestone`, `assignees`, `diff`, `stat`, `filesCount`, `sha`, `download_url`, `encoding`, `target`, `commit`, `author`, `committer`, `parents`, `stats`, `files`, `tag_name`, `metrics`, `summary`, `healthScore`, `issues`, `pulls`, `runs`, `truncated`, `sampleSize`, `inspectedCount`, `reactions`, etc.
- **Lossless non-circular object reuse (#281)**: Replaced global `WeakSet` in `toLossless` with a recursion-stack `Set`, preserving shared non-circular objects across sibling fields without dropping data while safely breaking circular references.
- **Auto-merge CI status verification (#283)**: Integrated commit status and actions runs checks for head SHA in `checkMergeReadiness` (`lib/merge-gate.js`); blocks auto-merge when CI is pending or failing.
- **Review order and changes requested gate (#284)**: Evaluates latest chronological review per reviewer in `checkMergeReadiness`; `REQUEST_CHANGES` blocks approval, `DISMISSED` revokes prior decision.
- **Target PR state and branch verification (#285)**: Added PR status and local branch validation in `runRebase` (`lib/pr-rebase.js`); rebases onto actual target base branch.
- **Multi-instance routing & parameter declaration (#286)**: Declared `instance` parameter across all 71 tools in `TOOL_DEFS`; rejects unknown instance with explicit error in `makeDeps` and `runHandler`.
- **Fail-closed label resolution in batch ops (#288)**: Validates label names against repository catalog in `applyBatch` (`lib/batch-ops.js`), returning an error on missing labels instead of wiping all issue labels.
- **Milestone parameter in batch issue ops (#289)**: Exposed `milestone` parameter in `gitea_batch_issue_ops` (`lib/tool-defs.js`) and wired to `planBatch` / `applyBatch` dispatch in `lib/handlers.js`.
- **Release notes tag timestamp filtering (#300)**: Resolved tag and release dates in `buildReleaseNotes` (`lib/release-notes.js`), strictly filtering PRs within the `(fromTagDate, toTagDate]` range.
- **Scoped BroadcastChannel and Web Lock (#302)**: Scoped cross-tab Git status broadcasts and leader Web Lock in `lib/client.js` by `cwd` and `sessionId` to prevent cross-workspace state leakage.
- **Referentially stable fallback snapshots (#303)**: Replaced inline object literals in `useSyncExternalStore` fallback callbacks with frozen static constants (`UNAVAILABLE_SNAPSHOT`, `LOADING_SNAPSHOT`) in `lib/client.js`.
- **Robust git repository detection (#304)**: Returns error in `buildGitSnapshot` (`lib/git-local.js`) when git commands fail instead of reporting a clean repository on `main`.
- **Legacy tool aliases registration (#305)**: Exported `LEGACY_MAP` and registered all 36 legacy aliases in `ctx.tools.register` (`lib/index.js`).
- **PR template generator section compliance (#306)**: Updated `templateForBranch` (`lib/pr-templates-branch.js`) so that all branch types satisfy all 6 mandatory sections required by `checkPrTemplate`.
- **Rich human-readable tool result formatting (#307)**: Added structured output formatters in `formatToolResult` (`lib/handlers.js`) for merge readiness, health, triage, inbox, analytics, impact, and labels.
- **Commit graph pagination via skip/offset (#308)**: Supported `skip` / `offset` in `fetchCommitGraph` (`lib/graph.js`) and `/dsh-gitea/git-graph` route (`lib/routes.js`), allowing "Load more" to fetch subsequent commits past the 500 limit clamp.
- **Events drawer timestamp resolution (#309)**: Updated event timestamp parsing in `lib/client.js` to prefer `ev.at` over `ev.timestamp`.
- **Explicit truncation metadata in reports (#312)**: Added `truncated: true`, `sampleLimit`, and `inspectedCount` in `lib/analytics.js`, `lib/project-health.js`, and `lib/triage-digest.js` when reaching sample caps.
- **Header utilities slot localization and UI strings (#313)**: Registered header slot with `locale: NS` in `lib/client.js`; localized "CI Failed", "Active", and "changed" in both `en` and `zh` dictionaries.

## [0.7.24] - 2026-10-07

### API Routes & Network Contracts (Package 4)
- **Real Issue search route & scope filtering (#290)**: Switched `searchIssues` in `lib/gitea-client.js` from non-existent `/search/issues` to Gitea Swagger v1 endpoint `/repos/issues/search`, with client-side filtering by `query.repo`.
- **PR review line comment submission protocol (#291)**: Replaced unsupported `POST /repos/{owner}/{repo}/pulls/{number}/comments` (HTTP 405) with Gitea review creation protocol `POST /repos/{owner}/{repo}/pulls/{number}/reviews` (`event: 'COMMENT'`), mapping line numbers to `new_position`.
- **Local git grep search capability gate (#292)**: Added local `git grep` execution in `gitea_code_search` (`lib/handlers.js`) when `cwd` and `execFile` are present; returns structured matches `{ path, line, text }` and informative capability error when remote search is requested without local workspace. Updated tool description in `lib/tool-defs.js`.
- **Notification read state route & HTTP 205 handling (#293)**: Switched `markNotificationsRead` in `lib/gitea-client.js` to `PUT /notifications` and handled HTTP 205 Reset Content responses without serialization errors.
- **Actions workflow run and job rerun routes (#294)**: Fixed job rerun endpoint to `/repos/{owner}/{repo}/actions/runs/{run}/jobs/{job_id}/rerun` in `lib/gitea-client.js`; added automatic `run_id` lookup for backward compatibility and implemented `rerunActionsRun`. Added `run_id` parameter to `gitea_ci` in `lib/tool-defs.js`.
- **Branch creation option mapping (#295)**: Aligned `createBranch` payload with Gitea `CreateBranchRepoOption` schema (`{ new_branch_name, old_ref_name }`) in `lib/gitea-client.js` and `lib/handlers.js`, accepting both standard and legacy field names.
- **Merge state vs mergeability distinction (#296)**: Clarified `getPullMergeStatus` (204 = merged, 404 = not merged); combined with `getPull` in `gitea_pr_merge_status` to report both `merged` and `mergeable`. Extended `RECORD_KEYS` to preserve `mergeable`, `has_issues`, and `has_conflicts` in `slimRecord`. Updated human-readable messages in `formatToolResult`.
- **Plaintext logs & strict JSON parser integrity (#297)**: Enhanced `request` response parser in `lib/gitea-client.js` to return raw plaintext for job logs (`getJobLogs`), diffs, and octet streams. Flagged malformed JSON on HTTP 200 as structured parsing errors instead of masking them into `undefined`.

## [0.7.23] - 2026-10-06

### Tools, Data Integrity & Resource Lifecycle (Package 3)
- **Logger routing & host stderr protection (#263)**: Passed `logger: ctx.logger` in `makeDeps` (`lib/index.js`); `getLoggerWarn` in `lib/handlers.js` routes warnings to `logger.warn`, preventing stderr pollution in the host DSH process.
- **Restore timeline query parameters (#264)**: Removed duplicate `parameters` block in `gitea_issue_timeline` (`lib/tool-defs.js`), restoring pagination and time filter fields (`since`, `before`, `limit`, `page`).
- **Safe PR rebase execution & refspec validation (#267, #268)**: `runRebase` in `lib/pr-rebase.js` checks exit codes for `fetch`, `rebase`, and `push`, returning detailed error diagnostics on failure; enforces configured `gitWrapper` and sanitizes branch names against refspec injection.
- **Repository template bootstrap file creation (#269)**: Added `createFile` and `updateFile` to `GiteaClient` (`lib/gitea-client.js`); `applyBootstrap` in `lib/repo-bootstrap.js` actually creates and updates all generated template files (`README.md`, `.gitignore`, workflows, issue/PR templates).
- **Mutating tool confirm safety gates (#272)**: Added `confirm: true` requirement (with dry-run plan by default) to `gitea_batch_issue_ops`, `gitea_label_bootstrap`, and `gitea_org create_repo`.
- **Eliminate dead formatters (#273)**: Removed unreachable duplicate formatting blocks in `formatToolResult` (`lib/handlers.js`) for `gitea_pr_diff`, `gitea_reactions`, and `gitea_issue_timeline`.
- **Lifecycle-managed middleware registration (#274)**: Registered `ctx.on('tools/execute', ...)` in `lib/index.js` via `ctx.effect(...)` so tool interception listeners are cleanly unbound on plugin reload or dispose.
- **Bounded snapshot cache & LRU eviction (#275)**: Capped `snapshotCache` in `lib/git-local.js` to `MAX_SNAPSHOT_ENTRIES = 50` with LRU eviction to prevent memory leaks from arbitrary `?cwd=` requests.
- **Worktree verification & session pinning (#276)**: `runWorktreeAction('use')` verifies target directory validity with `isGitDir` and pins it to the agent session via `pinGitFromExec`.
- **Accurate file list truncation (#277)**: Sliced `files` array to 50 in `buildImpactMap` (`lib/impact-map.js`) when `truncated: true` is reported.
- **Code cleanliness & formatting polish (#278)**: Flexible client resolution in `detectFlavor`, aggregated review errors in `review-inbox`, static constant sets in `isForbiddenPath`, directory containment in `issue-templates`, and entity numbers in `formatToolResult`.

## [0.7.22] - 2026-10-06

### Network, Resilience & Settings (Package 2)
- **Transactional settings updates (#301)**: `servedScope.update` in `lib/index.js` now awaits `settingsSvc.update(...)` persistence before mutating in-memory `dynamicConfig` and invalidating client cache. Retains pristine previous configuration if persistence fails.
- **Preserve webhook secrets on UI form submit (#314)**: Removed `delete merged.webhookSecret` in `POST /dsh-gitea/config` (`lib/routes.js`) so that saving settings from the DSH UI preserves the existing webhook secret.
- **Remove redundant Schemastery prototype monkeypatch (#315)**: Removed `schemaProto.volatile` patch in `lib/index.js`; relies natively on `@deepseek-ai/schemastery` v3.18.4 `.volatile()`.
- **Fresh AbortSignal on HTTP retries (#266)**: `GiteaClient.prototype.request` in `lib/gitea-client.js` now dynamically instantiates a new `AbortSignal.timeout(this.timeoutMs)` inside `attempt()` on each retry, preventing aborted signals from terminating subsequent attempts early.
- **Idempotent HTTP retry policy (#282)**: Restricted automatic retries in `GiteaClient` to idempotent methods (`GET`, `HEAD`, `OPTIONS`, `PUT`, `DELETE`). Mutations via `POST` default to `retries: 0` unless `allowNonIdempotentRetry: true` is explicitly provided.
- **Reusable GiteaClient instance cache (#287)**: Implemented `getCachedClient` in `lib/index.js` keyed by `baseUrl#token#timeoutMs` to preserve HTTP ETag and TTL caches across tool calls; automatically cleared on configuration updates.
- **Resilient web client timeouts (#316)**: Added `clientFetch(url, options, timeoutMs = 15000)` helper in `lib/client.js` and wrapped all 8 frontend fetch operations to prevent UI hangs.

## [0.7.21] - 2026-10-06

### Security & Reliability (Package 1)
- **Path traversal prevention in getContents (#265)**: Strictly validates `filePath` in `lib/gitea-client.js`. Rejects any traversal sequences containing `..`, `.`, or `\0` segments with status 0 before making any network requests.
- **Safe RegExp compilation and recursive glob matching in PR policies (#270)**: Implemented safe `globToRegex` compiler in `lib/policy-code.js` escaping regex metacharacters and using collision-free placeholders for `**` and `*`. Protects against SyntaxError and ReDoS attacks.
- **Developer privacy and generic sanitisation for public mirroring (#262, #271)**: Cleaned a hardcoded developer username, private mount paths, and a commit SHA literal from `lib/mirror-public.js`. Replaced with generic pattern redaction (`/home/user`, `/path/to`, `127.0.0.1`).
- **Guarded immutable release tag publishing (#310)**: Removed `--force` flag from `scripts/publish-github.sh`. Added remote tag existence check (`git ls-remote`): identical target SHA is an immutable no-op, while differing remote SHA aborts with exit code 5.
- **Fail-closed repository leak scanner in CI (#311)**: Replaced external `rg` invocation in `.gitea/workflows/ci.yml` with dedicated Node.js scanner `scripts/leak-scan.mjs` (`npm run test:leaks`). Guarantees fail-closed execution on any CI runner.

## 0.7.20

### Fixed
- **Peer gate on DSH 0.2.0-rc.1** (#58): DSH skips a profile bundle whose `peerDependencies` exclude the running version, so this plugin was absent from the profile with no error in the UI. Every `@deepseek-ai/dsh-*` peer now names both the 0.1.7-rc.2 and 0.2.0-rc.1 lines, because semver does not admit a prerelease of the next minor into a range that does not name it.

## 0.7.19

### Fixed
- **Peer gate on DSH 0.2.0-rc.1** (#58): DSH skips a profile bundle whose `peerDependencies` exclude the running version, so this plugin was absent from the profile with no error in the UI. Every `@deepseek-ai/dsh-*` peer now names both the 0.1.7-rc.2 and 0.2.0-rc.1 lines, because semver does not admit a prerelease of the next minor into a range that does not name it.

## [0.7.18] - 2026-09-28

### Security & Reliability
- **AbortSignal.timeout for external webhook and scheduler fetch requests (#256)**: Added 5,000ms `AbortSignal.timeout` to `pushNotify` in `lib/push-notify.js` to prevent unresponsive external notification endpoints from blocking the `/dsh-gitea/webhook` route. Added 10,000ms `AbortSignal.timeout` to `bgScheduler` digest delivery in `lib/index.js` to ensure background scheduler ticks never hang indefinitely with an unreleased `running` lock.

### Tech Debt & Hygiene
- **Dead code removal and export scope narrowing (#257)**: Removed uncalled export `flushPersistedDirsSync` and scoped internal helpers (`scheduleSavePersistedDirs`, `gitDashCPath`, `absoluteUnixPaths`, `execsFromSessionJsonl`) as local module functions in `lib/session-git.js`.
- **Documentation cleanup (#257)**: Removed stale duplicates `docs/README.ru.md` and `docs/README.zh.md` (root multi-lingual READMEs serve as canonical sources). Updated `docs/design/DESIGN.md` version and tool count specifications.
- **Worktree repository hygiene (#258)**: Cleaned up 6 merged/abandoned worktrees in `.worktrees/` and pruned obsolete remote branches.

## [0.7.17] - 2026-09-25

### Fixed
- **Schemastery 3.18.4 Volatile wrapper unwrapping on activation (#250)**: Fixed plugin startup crash `ValidationError: $.baseUrl expected string but got [object Object]` in DSH 0.1.7 environments. Added recursive `unwrapVolatile` in `lib/secrets.js` to extract underlying primitive values from Cosmokit / Schemastery `Volatile<T>` reference objects. Updated `parseConfig` to clean volatile wrappers before and after schema validation, and dynamically evaluate configuration in `apply()` to track live volatile updates without fiber restart.

## [0.7.16] - 2026-09-25

### Security
- **HTTP read route protection and Host validation (#217)**: Added `isTrustedHost` in `lib/http-guard.js` enforcing DNS-rebinding protection by restricting allowed hosts to loopback (`127.0.0.1`, `localhost`, `::1`, `[::1]`), private RFC1918 networks (`10.*`, `192.168.*`, `172.16-31.*`), and `.local` hostnames. Added `isTrustedRequest` and `rejectUntrustedRequest` to guard read routes (`/dsh-gitea/config` GET, `/dsh-gitea/events` GET, `/dsh-gitea/git-status` GET, `/dsh-gitea/git-graph` GET) against `sec-fetch-site: cross-site` attacks, missing Host headers, and unauthenticated remote access.
- **Filesystem boundary validation for session-git (#217)**: Added `isForbiddenPath` in `lib/session-git.js` blocking root `/`, system paths (`/etc`, `/root`, `/sys`, `/proc`, `/dev`, `/boot`, `/var/run`, `/run`, `/bin`, `/sbin`, `/usr/bin`, `/var/log`), Windows system directories, and directory traversal sequences (`/../`). `selectChipRepoDir` and `resolveSessionGitDir` strictly reject forbidden paths.

### Fixed
- **DSH 0.1.7 settingsForms compatibility and volatile Config schema (#230)**: Guarded `settings.register` against `TypeError` in environments where modern DSH cores omit the legacy registration method. Implemented an in-memory `fallbackScope` with `get()` and `update(patch)` so POST `/dsh-gitea/config` continues to update settings cleanly without 503 errors. Subscribed to `loader/volatile-update`, `config`, and `settings/document-updated` events. Marked all live configurable fields in `Config` schema with `.volatile()` for full exposure in DSH SettingsForms UI.
- **GitHub mirror tag and release synchronization (#215)**: Enhanced `scripts/publish-github.sh` with `--tag <tag>` argument to force-point mirror tags to sanitized commits and automatically publish GitHub Releases marked as `--latest`. Synchronized tags and releases on `GooDAnDReaDY/dsh-gitea`.

## [0.7.15] - 2026-09-23

### Fixed
- **Client hook lifecycle and BroadcastChannel cleanup (#239)**: `useCrossTabGitStatus` in `lib/client.js` previously instantiated, posted to, and closed a new `BroadcastChannel` every 4 seconds. It now persists and reuses the open instance via `channelRef`. Additionally, `AbortError` thrown by `navigator.locks.request` when `abortController.abort()` runs on component unmount is now caught and ignored, preventing parasitic background fetch requests and state updates on unmounted React components (`aliveRef.current`).
- **Standardized logging in comment annotation (#240)**: `annotateCommentsWithMine` in `lib/handlers.js` previously used direct `console.warn` calls when `client.getUser` returned non-ok or threw. It now routes warnings through `logger?.warn` (receiving `deps.logger` from `runHandler`), eliminating direct unmanaged console output from the server handlers while preserving a fallback when no logger is injected.

## [0.7.14] - 2026-09-23

### Performance
- **Debounced disk persistence and memory capacity cap for session-git (#236)**: `rememberSessionGitDir` previously executed a blocking `fs.writeFileSync` on every invocation of any tool, and unbounded Map growth allowed `session-git.json` to grow indefinitely. It now includes dirty checking (`dirs.get(id) === dir`), an asynchronous debounced writer (`fs.promises.writeFile`), and a strict memory cap (`MAX_SESSION_DIRS = 300`) with FIFO eviction.
- **Parallelized review lookups and elimination of redundant getPull calls (#237)**: Added `mapConcurrent` helper in `lib/retry.js` with bounded concurrency. `buildReviewInbox` and `buildTriageDigest` now query PR reviews concurrently with a pool limit of 8 instead of sequential loops. In `review-escalation.js`, existing `pr.labels` from `listPulls` are reused to eliminate redundant `client.getPull` HTTP calls per PR.
- **Client response cache capacity cap, LRU eviction, and structuredClone (#238)**: `GiteaClient` now enforces `maxCacheEntries = 150` with LRU eviction to prevent unbounded memory growth during continuous read operations. Expired entries without ETags are purged immediately on access, and object cloning for cache hits and HTTP 304 revalidations has been updated from `JSON.parse(JSON.stringify(...))` to native `structuredClone`.

## [0.7.13] - 2026-09-23

### Fixed
- **Merge readiness gate strictly blocks database migrations (#241)**: `checkMergeReadiness` in `lib/merge-gate.js` previously evaluated migration detection to `status: 'pass'` regardless of whether migrations were present. It now evaluates to `status: 'fail'` and `ready: false` unless a rollback plan is verified (via `args.allowMigrations`, `args.hasRollbackPlan`, or a rollback plan description in the PR body).
- **Batch issue operations milestone reporting (#242)**: `applyBatch` in `lib/batch-ops.js` now updates milestones via `client.updateIssue` and only records `milestone` in `applied` upon actual success. Unapplied or failed milestone updates are excluded from `applied`, mark `perIssue.ok = false`, and report diagnostic details in `perIssue.errors`.
- **Direct fetch for explicit issue numbers in batch ops (#243)**: `planBatch` and `applyBatch` in `lib/batch-ops.js` now fetch explicit issue numbers directly via `client.getIssue`, removing the 200 open-issue page limit and properly including closed issues. Missing issue numbers return an explicit error instead of an empty success.

## 0.7.12

### Fixed
- Settings no longer wait on the removed settingsScope service. The client uses configForms (#244).

## [0.7.11] - 2026-09-19

### Fixed
- **Settings reachable again on the plugin's own page**: the current DSH core
  (0.1.6-alpha.2) renders a plugin's configuration page only for entries registered
  in the plugin-list seat `plugins.item` — that is how `dsh-agentrouter` and
  `dsh-agent-orchestrator` show their settings, while the row seat and the legacy
  card alone leave the page without the form. The view-aware `GiteaPluginCard` is now
  registered there too (`id: 'dsh-gitea'`, order 60, static label); the row seat and
  `settings.plugin.item` stay as fallbacks.
- Both client-settings tests now expect the three seats in order.

## [0.7.10] - 2026-09-19

### Fixed
- **`gitea_pr_merge` no longer reports a false failure (#231)**: Gitea answers the
  merge endpoint with an empty body, so `wrap()` returned `{ ok: true, data: undefined }`.
  JSON drops an `undefined` key, and the harness rejects a tool result that does not
  survive serialization — the call was reported as `invalid output: value is not
  lossless JSON` **although the merge had succeeded**. `wrap()` now omits the field
  when there is no payload, and `lib/gitea-client.js` handles empty bodies and
  `204` explicitly instead of relying on a swallowed JSON parse error.
- **Tool results are serializable by construction**: new `toLossless()` in
  `lib/handlers.js` is applied to every tool result in `lib/index.js`; it drops
  `undefined` keys, replaces non-finite numbers with `null`, converts `Date` to ISO
  strings and `BigInt` to strings, and cuts cycles. Any endpoint that answers with
  no payload can no longer produce a rejected tool result.

### Added
- **Settings open on the plugin's own page**: the client registers the settings
  surface into the Plugins page row seat `plugins.row.config`, keyed
  `@goodandready/dsh-gitea#dsh-gitea` (`rowConfigKey(package, rowId)`), rendering a
  one-line description for `view: 'summary'` and the settings form without card
  chrome for `view: 'page'`. The legacy `settings.plugin.item` seat is kept as a
  fallback, newest first.
- Guards: `test/lossless-output.test.mjs` (JSON round-trip for `undefined` keys,
  `NaN`, dates, bigints, cycles; row-seat key and seat order) and updated client
  tests that assert the row seat is registered first.

## [0.7.9] - 2026-09-18

### Fixed
- **Robust Comment Ownership Annotation (`annotateCommentsWithMine`)**:
  - Replaced empty `catch {}` block with diagnostic warning logging (`console.warn`) and explicit intent annotation (`/* bestEffort: mine is not critical for reading comments */`).
  - Added non-ok response handling when `getUser()` returns an error payload.
  - Guarded ownership annotation: when `getUser()` fails or is unreachable, comments retain `mine: undefined` rather than falsely marking own comments as foreign (`mine: false`).

## [0.7.8] - 2026-09-17

### Added
- **Safe Issue Comment Deletion (`gitea_issue_comment_delete`)**:
  - Implemented safe comment deletion tool requiring explicit `confirm: true` (`lib/handlers.js`, `lib/tool-defs.js`).
  - Without `confirm: true`, returns a safe dry-run preview with comment ID, owner/repo, author, creation timestamp, and first 80 characters of body.
  - Strict author protection: enforces that only comments authored by the current token user (`getUser()`) can be deleted; foreign comments are rejected with an explicit error.
- **Comment Ownership Annotation (`mine: true/false`)**:
  - Annotated comments in `gitea_issue_comments` and `gitea_issue_get` with `mine: true` or `false` based on authenticated user comparison.
  - Updated result formatter to render `**<author>** (you)` for rapid distinction by LLM agents.
- **Dedicated Comment Deletion Test Suite**:
  - Added `test/comment-delete.test.mjs` with 8 comprehensive test cases covering dry-run previews, cross-author deletion rejection, confirmed deletion, 404s, and `mine` flags.
- **Documentation**:
  - Updated `README.md`, `README.ru.md`, `README.zh.md`, and added Section 13 to `docs/design/DESIGN.md`.

## [0.7.7] - 2026-09-17

### Changed
- **Server Entrypoint Decomposition**:
  - Extracted all HTTP route handlers (`/dsh-gitea/config`, `/webhook`, `/events`, `/git-status`, `/git-graph`) and transport helpers (`writeJson`, `readBody`) into a dedicated `lib/routes.js` module.
  - Reduced `lib/index.js` from 611 lines to 380 lines (comfortably below the 600-line guideline).
  - Decoupled `lib/routes.js` from DSH harness peer dependencies via dependency injection (`tokenConfigured`, `resolveToken`, `execFile`), allowing independent unit testing in pure Node.js.

### Added
- **Client Bundle Architecture Documentation**:
  - Added Section 12 to `docs/design/DESIGN.md` establishing the architectural rationale for retaining `lib/client.js` as a unified runtime bundle without external bundlers per Ponytail / YAGNI and DSH `window.__ModuleLoader__.load` contracts (following the precedent of `dsh-context-lens` #69).
  - Documented line count justifications for specialized modules `lib/handlers.js`, `lib/tool-defs.js`, and `lib/gitea-client.js`.
- **Route Unit Test Suite**:
  - Added `test/routes.test.mjs` covering route registration, streaming body parser limits, and status responses.

## [0.7.6] - 2026-09-17

### Added
- **One-Click Plugin Auto-Updater**:
  - Implemented `/api/dsh-gitea/update` endpoint (`lib/plugin-updater.js`) with background CLI updater and loopback origin validation.
  - Added native auto-updater section to settings card (`lib/client.js`) using DSH theme CSS variables.
  - Safe dependencies: respects pnpm release quarantine rules and handles prerelease progression.
- **Public Composition Services**:
  - `dshGitea` task provisioning service supporting idempotent issue creation (`lib/task-service.js`, contract `dsh-drives.task-provision.v1`).
  - `giteaEvents` producer-owned telemetry composition service for `@goodandready/dsh-pulse` with complete redaction and subscriber error isolation (`lib/gitea-events.js`).
- **Sanitized Release Export Pipeline**:
  - Added `.gitattributes` (`export-ignore`) and sanitized release export script (`publish.sh`) to exclude internal metadata from GitHub mirrors.

### Changed
- **Entrypoint Modularization**:
  - Extracted 70 tool schema definitions into `lib/tool-defs.js`, reducing `lib/index.js` to 587 lines while keeping client bundle single-file per DSH runtime.

### Fixed
- **Git Mutation Invalidation & Dead Code Pruning**:
  - Connected `clearSnapshotCache()` to local git write operations and PR rebases, with `refresh=1` cache-busting on `/dsh-gitea/git-snapshot`.
  - Pruned unused internal exports and dead functions.
- **Security & Origin Validation**:
  - Hardened POST `/dsh-gitea/config` using `lib/http-guard.js` loopback verification and strict origin/host validation.
- **UI & Settings Robustness**:
  - Fallback status to `unavailable` and `writable = false` when `settingsScope` is missing.
  - Replaced all hardcoded colors with DSH theme CSS tokens in Git panel and commit graph.
  - Resolved `IconChevronDownOutline14` from `@deepseek-ai/dsh-client-ui-primitives` with fallback.
  - Declared missing client inject dependencies `@deepseek-ai/dsh-client-locale` and `@deepseek-ai/dsh-client-ui-settings` in `package.json`.
- **Repository Hygiene**:
  - Added `.worktrees/` to `.gitignore`.

## [0.7.4] - 2026-09-13

### Fixed
- **Localization Compliance with DSH Plugin Standard**:
  - Embedded first-class Chinese (`zh`) dictionary in client bundle covering all settings, drawer, git inspector, and commit graph strings.
  - Removed embedded Russian (`ru`) dictionary from plugin codebase to strictly follow standard (Russian strings are provided exclusively via `dsh-russian-lang`).
  - Registered both English and Chinese locales: `ctx.locale.register(NS, { en, zh })`.
  - Added unit test to verify zero hardcoded Russian Cyrillic characters in client bundle and full `zh` dictionary coverage.

## [0.7.3] - 2026-09-13

### Added
- **Inbound Webhook Gateway & Event Ingestion (Phase 4)**:
  - Enhanced webhook event parser in `EventStore.fromWebhook` supporting `push` (branch, commits count, message), `issue_comment` (PR comments, issue discussions), and `release` events.
  - Comprehensive unit test suite `test/webhook-route.test.mjs` verifying HMAC-SHA256 signature verification, event mapping, and event store ingestion (total: 403 tests).

## [0.7.2] - 2026-09-13

### Added
- **HTTP 304 Conditional Request Caching (Phase 3)**:
  - `GiteaClient` now captures upstream `ETag` headers on successful GET responses.
  - Subsequent requests to the same endpoint send `If-None-Match: <etag>`.
  - On receiving `304 Not Modified`, `GiteaClient` refreshes cache TTL and serves cached data directly, saving bandwidth and serialization time.
- Unit tests verifying ETag header transmission and 304 response recovery (total: 399 tests).

## [0.7.1] - 2026-09-13

### Added
- **New Agent Tools (Phase 2)**:
  - `gitea_pr_diff`: Fetch raw pull request unified diff or parsed file-level change statistics (`stat: true`, additions, deletions, changed files list).
  - `gitea_reactions`: Manage emoji reactions on issues and comments (`list`, `add`, `delete` for `+1`, `-1`, `laugh`, `confused`, `heart`, `hooray`, `rocket`, `eyes`).
  - `gitea_issue_timeline`: Chronological timeline of events, state transitions, and comments on issues.
- **Client Methods**: `getPullDiff`, `listIssueReactions`, `addIssueReaction`, `deleteIssueReaction`, `listCommentReactions`, `addCommentReaction`, `deleteCommentReaction`, `getIssueTimeline`.
- Rich CLI and chat formatting for PR diff stats, reaction counts, and event timelines.
- Unit tests covering all Phase 2 agent tools and output formatters.

## [0.7.0] - 2026-09-13

### Added
- **Native DSH Sidebar Drawer (Phase 1)**: Replaced popup panel and modal commit graph with a smooth, collapsible `GitSidebarDrawer` docked to the right edge.
- **3 Tabbed Inspector Sections**:
  - **Status**: Live branch info, upstream sync indicators (ahead/behind), active PR badge, formatted working tree changes, clean/dirty indicator, and one-click manual refresh button.
  - **Graph & CI**: Topological commit graph with lane characters, commit author, relative timestamp, direct OID links to Gitea, and live Actions CI status badges (`CI ✓`, `CI ✗`, `CI ●`).
  - **Events & PRs**: Real-time webhook events stream and PR tracking.
- **Enhanced Keyboard & Accessibility**: Full `Esc` key navigation, `aria-modal`, `role="dialog"`, smooth cubic-bezier drawer transition, and backdrop blur.
- Tests covering `GitSidebarDrawer` tabs and accessibility attributes.

## [0.6.4] - 2026-09-13

### Added
- Issue comments inspection: `listIssueComments`, `getIssueComment`, `updateIssueComment`, and `deleteIssueComment` in `GiteaClient` with in-memory TTL cache support and automatic invalidation.
- New tool `gitea_issue_comments` for retrieving issue discussions with pagination (`limit`, `page`).
- Support for `include_comments` parameter in `gitea_issue_get` to retrieve issue details and comments in a single query.
- Slim comment projection in `RECORD_KEYS` / `slimRecord` (`id`, `user`, `body`, `created_at`, `updated_at`).
- Rich text formatting in `formatToolResult` for `gitea_issue_get` (rendering title, state, description, and comments) and `gitea_issue_comments`.
- Handlers for `gitea_issue_comment_update` and `gitea_issue_comment_delete`.
- 7 new unit tests covering comment methods, TTL cache invalidation, and tool result formatting (total: 394 tests).
- Acknowledged community contribution and proposal from GitHub PR #1 by @madalee-com.

## [0.6.3] - 2026-09-12

### Added
- In-memory TTL cache (`cacheTtlMs: 15_000`) in `GiteaClient` with automatic cache invalidation on mutating requests (POST/PATCH/DELETE/PUT).
- Parallelized independent git inspection commands (`status`, `rev-parse`, `log`, `remote`) via `Promise.allSettled` in `buildGitSnapshot`.
- Visibility-aware polling via Page Visibility API in `useCrossTabGitStatus` and `EventsPanel`: pauses redundant background polling when tab is hidden, immediate sync on tab focus.
- Canonical style tag isolation using `data-dsh-plugin="dsh-gitea"` compliant with `dsh-plugin-authoring` standard.
- Tests covering TTL cache behavior, style tag attribute, and visibility-aware polling.

## [0.6.2] - 2026-09-10

### Added
- React `ErrorBoundary` wrapping `GiteaPluginCard` and `GiteaSettingsForm` inspired by `dsh-clinebot`.
- Native SVG `Chevron` icon in `GiteaPluginCard` with smooth 180-degree rotation on toggle.
- Host status badge (`badgeOnline` / `badgeOffline`) and token status badge in settings header.
- Connected `gitea_ci` with `action: 'run'` (`client.getActionsRun`) and `action: 'logs'` (`client.getJobLogs`).
- Connected `gitea_labels` with `action: 'add_to_issue'` (`client.addIssueLabels`).
- Tests covering `ErrorBoundary`, `Chevron`, and the new `gitea_ci` / `gitea_labels` actions.

### Fixed
- Replaced hardcoded Russian strings in `EventsPanel` with localized keys (`eventsTitle`, `eventsEmptyHint`).
- Aligned UI design tokens and badge styles (`.dgt-badgeOk`, `.dgt-badgeWarn`, `.dgt-badgeBad`, `.dgt-badgesRow`) with DSH styling standards.

## 0.6.1 — 2026-09-10

- Client Stability, Safe Locale & Full Settings Card Suite (#192):
  - **Safe Locale Registration (`lib/client.js`)**: Wrapped `locale.register` in an isolated `try/catch` with `console.warn` logging, ensuring duplicate locale registration attempts ("already has locale") never crash client UI slots.
  - **Context Service Access (`lib/client.js`, `lib/index.js`)**: Standardized service resolution via `ctx.get('service')` helper (`locale`, `settingsScope`, `slots`, `credentials`, `settings`), preventing `undefined` lookups on Cordis proxies.
  - **Comprehensive Settings Card (`lib/client.js`)**: Extended `GiteaSettingsForm` to cover all 17 schema configuration fields grouped into Core and Advanced sections (`defaultOwner`, `defaultRepo`, `gitWrapper`, `dodReminder`, `forceHttpsUrls`, `timeoutMs`, `webhookSecretEnv`, `notifyWebhook`, `bgScheduler*`, `instances`).
  - **Deprecation & Security**: Explicitly documented `webhookSecret` as deprecated in favor of `webhookSecretEnv` credential references, keeping sensitive values out of browser DOM.
  - **Documentation**: Updated Settings Reference Tables in English, Russian, and Chinese documentation.

## 0.6.0 — 2026-09-07

- Tool Consolidation, Architecture Decoupling & Stability Release:
  - **Tool Consolidation & Facades**: Consolidated repetitive CRUD micro-tools into 9 facade tools (`gitea_labels`, `gitea_milestones`, `gitea_releases`, `gitea_ci`, `gitea_branches`, `gitea_tags`, `gitea_webhooks`, `gitea_org`, `gitea_wiki`), reducing schema registry definitions from 95 to ~30 while keeping clean semantic actions.
  - **100% Backward Compatibility**: Added automatic legacy tool mapping in `runHandler` (`lib/handlers.js`) so that all legacy tool calls (e.g. `gitea_label_list`, `gitea_release_now`, `gitea_ci_explain`, etc.) map transparently to the corresponding facade actions without breaking existing workflows or agents.
  - **Architectural Decoupling & Feature Creep Removal**:
    - Removed `lib/sprint-plan.js` (delegated to `@goodandready/dsh-kanban`).
    - Removed `lib/digest-delivery.js` (delegated to `@goodandready/dsh-plugin-notify`).
    - Removed `lib/auto-actions.js` & `lib/dep-watch.js`.
  - **Performance & Concurrency Hardening**:
    - `lib/git-local.js`: Implemented a 3-second TTL cache for `buildGitSnapshot` to prevent repetitive subshell `git` executions on chat/session polling.
    - `lib/duty-officer.js`: Optimized PR review lookups with `Promise.all` batching and capped queries.
    - `lib/pr-templates.js`: Added bilingual (EN/RU) template detection for PR checklist verification.
    - `lib/bg-scheduler.js`: Added in-flight concurrency guard to prevent overlapping ticks when external requests lag.


- Authoring, Quality & Security Bugfix Suite (#181, #182, #183, #184, #185, #186, #187):
  - **#181 (`lib/index.js`)**: Updated server entry `export const name = '@goodandready/dsh-gitea'` to match `package.json` and client bundle registration.
  - **#182 (`lib/index.js`)**: Merged incoming payload with existing configuration in `/dsh-gitea/config` POST handler, preventing partial updates from wiping other `Config` fields.
  - **#183 (`lib/client.js`)**: Bound `settingsScope` in `GiteaSettingsForm`, gating on snapshot status (`loading`, `unavailable`, `ready`) and respecting `writable` status.
  - **#184 (`lib/index.js`, `lib/secrets.js`)**: Replaced plaintext `webhookSecret` in `Config` with `webhookSecretEnv` credential ref with `.role('credential-ref')`. Stripped `webhookSecret` from `/dsh-gitea/config` GET responses.
  - **#185 (`lib/webhook-signature.js`)**: Fixed `verifySignature` to return `false` when secret or signature is empty.
  - **#186 (`lib/issue-templates.js`, `lib/handlers.js`, `lib/index.js`)**: Wired `lib/issue-templates.js` into `gitea_issue_templates` tool in `TOOL_DEFS` and `runHandler`.
  - **#187 (`lib/client.js`)**: Removed `settings.section` sidebar fallback to adhere to DSH plugin slot standards (`settings.plugin.item` only).

## 0.5.0 — 2026-09-03

- Topological Commit Graph & Remote Sync in Chat Chip (#176):
  - Added topological commit graph engine (`lib/graph.js`) with `computeLanes` algorithm for monospace lane visualization (`●`, `◆`, `│`).
  - Added `gitea_git_graph` agent tool and `/dsh-gitea/git-graph` HTTP route with Gitea Actions CI statuses.
  - Enhanced Git status chat chip with live ahead/behind badges (`↑ahead`, `↓behind`) and dirty files count.
  - Interactive Commit Graph Modal with monospace branch/merge lanes, commit links to Gitea Web UI, branch/tag badges, and CI badges.
  - Cross-tab coordination via `navigator.locks` leader election and `BroadcastChannel`, eliminating duplicate network polling.
  - Created `docs/design/DESIGN.md` design contract.

## 0.4.3 — 2026-09-02

- Bugfix suite & stability improvements (#173):
  - `GiteaClient`: added `addIssueLabels` method for adding issue labels via POST `/issues/{number}/labels`
  - Webhooks & push notifications: fixed `deliverDigest` and `push-notify` default `fetch` handler to send JSON payloads via HTTP POST
  - Repository analytics: fixed `pullsMerged` metric to recognize Gitea REST API `merged: true` / `merged_at` closed PR states
  - Policy parser: fixed `parseSimpleYaml` section tracking so `requiredChecks` list items are correctly parsed
  - DoD reminder: removed stateful `/g` flag from module-level regex to ensure reliable, deterministic reminder triggering
  - Tool routing: added `gitea_repo_create_org`, `gitea_repo_bootstrap`, and `gitea_digest_delivery` to `NO_REPO` so they can execute outside a repository context
  - Cross-platform path handling: unified Windows and POSIX path resolution in `session-git` and `gitea-client`
  - Tool output schema: relaxed `OUTPUT_SCHEMA` to allow rich data structures from all 57 tools
  - Local git snapshot: resilient inspection on brand new repositories without commits
  - HTTP retry handler: retry on transient status 0 (network interruptions / timeouts)

## 0.4.2 — 2026-09-02

- Per-branch PR templates (#159)
- Review escalations for stale high-priority PRs (#160)
- Issue sprint planning (#161)
- Forgejo-aware mode (#162)

## 0.4.1 — 2026-09-02

- Auto-rebase PR branch on fresh main (#155)
- Server-side code search across a repo (#156)
- One-command release plan (#157)
- Performance metrics in health report (#158)

All notable changes to dsh-gitea.

## 0.4.0 — 2026-09-01

- Hybrid AI-style PR review (#141)
- Auto-merge gate (#142)
- Push notifications on critical events (#143)
- Public GitHub mirror plan (#144)
- Auto-actions rules (#145)
- Repository analytics (#146)

## 0.3.1 — 2026-08-31

- Repair npm packument (empty from 0.3.0)
- Public scope `@goodandready/dsh-gitea`

## 0.3.0 — 2026-08-31

- First public release
- 3-language README (EN/RU/ZH)