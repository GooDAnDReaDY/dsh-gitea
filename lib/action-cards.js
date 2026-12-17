/**
 * Interactive Generative UI Action Cards generator for DSH session chat.
 * Self-contained HTML: inline theme-only styles, no external network
 * resources, and Hub requests resolve the DSH mount path at runtime.
 */

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

function safeJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c')
}

const CARD_STYLES = `<style>
.dgt-card{font-family:inherit;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:12px;padding:16px;max-width:36rem;box-sizing:border-box}
.dgt-card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.dgt-card-main{min-width:0;flex:1}
.dgt-card-badges{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px}
.dgt-card-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2)}
.dgt-card-badgeOk{color:var(--dsw-alias-state-success-primary);border-color:currentColor}
.dgt-card-badgeWarn{color:var(--dsw-alias-state-warning-primary);border-color:currentColor}
.dgt-card-badgeErr{color:var(--dsw-alias-state-error-primary);border-color:currentColor}
.dgt-card-badgeMuted{color:var(--dsw-alias-label-secondary);border-color:currentColor}
.dgt-card-title{font-size:14px;font-weight:600;line-height:1.35;margin:4px 0 0;overflow-wrap:anywhere}
.dgt-card-labels{display:flex;gap:4px;flex-wrap:wrap;margin-top:8px}
.dgt-card-meta{font-size:11px;color:var(--dsw-alias-label-secondary);margin-top:4px}
.dgt-card-link{font-size:12px;color:var(--dsw-alias-label-secondary);text-decoration:none;padding:4px;white-space:nowrap}
.dgt-card-link:hover{color:var(--dsw-alias-label-primary)}
.dgt-card-actions{display:flex;gap:8px;margin-top:12px;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l2);flex-wrap:wrap}
.dgt-card-btn{appearance:none;font:inherit;font-size:12px;font-weight:500;padding:4px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer}
.dgt-card-btn:hover{background:var(--dsw-alias-bg-layer-2)}
.dgt-card-btn:disabled{opacity:.5;cursor:default}
.dgt-card-btnPrimary{background:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base)}
.dgt-card-btnDanger{color:var(--dsw-alias-state-error-primary);border-color:currentColor}
.dgt-card-btnWarn{color:var(--dsw-alias-state-warning-primary);border-color:currentColor}
.dgt-card-status{display:none;margin-top:10px;padding:6px 10px;border-radius:6px;font-size:12px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dgt-card-status.is-visible{display:block}
.dgt-card-status.is-ok{color:var(--dsw-alias-state-success-primary)}
.dgt-card-status.is-err{color:var(--dsw-alias-state-error-primary)}
</style>`

function renderActionScript({ basePayload, onSuccessJs = '' }) {
  return `<script>
    var DGT_CONFIRM_ACTIONS = ['merge', 'close', 'stack-rebase', 'conflict-resolve', 'mirror-sync', 'webhook-clear', 'clean', 'gc'];
    function dgtAppBasePath() {
      try {
        var boot = (typeof window !== 'undefined' && window.__DSH_BOOT__) || {};
        if (typeof boot.baseUrl === 'string' && boot.baseUrl) {
          var bootPath = new URL(boot.baseUrl, location.href).pathname.replace(/\\/+$/, '');
          return bootPath === '/' ? '' : bootPath;
        }
        var doc = new URL((typeof document !== 'undefined' && document.baseURI) || location.href, 'http://localhost/').pathname;
        if (doc.charAt(doc.length - 1) === '/') return doc.replace(/\\/+$/, '');
        var cut = doc.lastIndexOf('/');
        return cut > 0 ? doc.slice(0, cut) : '';
      } catch (err) {
        return '';
      }
    }
    function dgtHubUrl() {
      var url = '/dsh-gitea/hub';
      var base = dgtAppBasePath();
      if (!base) return url;
      if (url === base || url.indexOf(base + '/') === 0) return url;
      return base + url;
    }
    async function sendAction(act) {
      var statusBar = document.getElementById('status-bar');
      var btns = document.querySelectorAll('button');
      btns.forEach(function (b) { b.disabled = true; });
      statusBar.className = 'dgt-card-status is-visible';
      statusBar.innerText = 'Processing action: ' + act + '...';
      var payload = Object.assign({}, ${safeJson(basePayload)}, { action: act }, DGT_CONFIRM_ACTIONS.indexOf(act) >= 0 ? { confirm: true } : {});
      try {
        var res = await fetch(dgtHubUrl(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        var data = await res.json();
        if (data && data.ok) {
          statusBar.className = 'dgt-card-status is-visible is-ok';
          statusBar.innerText = 'Action ' + act + ' completed successfully!';
          ${onSuccessJs}
        } else {
          statusBar.className = 'dgt-card-status is-visible is-err';
          statusBar.innerText = 'Action failed: ' + ((data && data.error) || 'Unknown error');
        }
      } catch (err) {
        statusBar.className = 'dgt-card-status is-visible is-err';
        statusBar.innerText = 'Network error: ' + String((err && err.message) || err);
      } finally {
        btns.forEach(function (b) { b.disabled = false; });
      }
    }
  </script>`
}

function renderCardDocument({ body, script }) {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  ${CARD_STYLES}
</head>
<body style="margin:0;padding:8px;background:transparent;color:var(--dsw-alias-label-primary)">
${body}
${script}
</body>
</html>`
}

export function renderIssueCardHtml({ number, title, state = 'open', labels = [], assignee = null, owner = '', repo = '', html_url = '' } = {}) {
  const num = Number(number) || 0
  const cleanTitle = escapeHtml(title || 'Untitled Issue')
  const cleanState = escapeHtml(state.toUpperCase())
  const stateClass = state === 'closed' ? 'dgt-card-badge dgt-card-badgeMuted' : 'dgt-card-badge dgt-card-badgeOk'

  const labelsHtml = (Array.isArray(labels) ? labels : [])
    .map((lbl) => {
      const name = typeof lbl === 'object' ? lbl.name : String(lbl)
      return `<span class="dgt-card-badge">${escapeHtml(name)}</span>`
    })
    .join(' ')

  const assigneeBadge = assignee
    ? `<span class="dgt-card-meta">👤 ${escapeHtml(typeof assignee === 'object' ? (assignee.login || assignee.username) : assignee)}</span>`
    : ''

  const body = `  <div id="card" class="dgt-card">
    <div class="dgt-card-head">
      <div class="dgt-card-main">
        <div class="dgt-card-badges">
          <span class="${stateClass}">${cleanState}</span>
          <span class="dgt-card-meta">#${num}</span>
          ${assigneeBadge}
        </div>
        <h3 class="dgt-card-title">${cleanTitle}</h3>
        ${labelsHtml ? `<div class="dgt-card-labels">${labelsHtml}</div>` : ''}
      </div>
      ${html_url ? `<a href="${escapeHtml(html_url)}" target="_blank" rel="noopener noreferrer" class="dgt-card-link" title="Open in Gitea">↗</a>` : ''}
    </div>
    <div id="status-bar" class="dgt-card-status"></div>
    <div class="dgt-card-actions">
      <button type="button" onclick="sendAction('worktree-open')" id="btn-worktree" class="dgt-card-btn dgt-card-btnPrimary">Open Worktree</button>
      <button type="button" onclick="sendAction('assign-me')" id="btn-assign" class="dgt-card-btn">Assign to Me</button>
      <button type="button" onclick="sendAction('close')" id="btn-close" class="dgt-card-btn dgt-card-btnDanger">Close Issue</button>
    </div>
  </div>`

  const script = renderActionScript({
    basePayload: { number: num, type: 'issue', owner, repo },
    onSuccessJs: "if (act === 'close') { var closeBtn = document.getElementById('btn-close'); if (closeBtn) closeBtn.style.display = 'none'; }",
  })

  return renderCardDocument({ body, script })
}

export function renderPullCardHtml({ number, title, state = 'open', ci_status = 'pending', ci_step = '', reviews = [], needs_rebase = false, mergeable = true, has_conflicts = false, owner = '', repo = '', html_url = '' } = {}) {
  const num = Number(number) || 0
  const cleanTitle = escapeHtml(title || 'Untitled Pull Request')
  const cleanState = escapeHtml(state.toUpperCase())
  const stateClass = state === 'merged'
    ? 'dgt-card-badge dgt-card-badgeMuted'
    : (state === 'closed' ? 'dgt-card-badge dgt-card-badgeMuted' : 'dgt-card-badge dgt-card-badgeOk')

  const isCiPass = ci_status === 'success' || ci_status === 'passing'
  const isCiFail = ci_status === 'failure' || ci_status === 'error'
  const ciBadge = isCiPass
    ? '<span class="dgt-card-badge dgt-card-badgeOk">✓ CI: Passing</span>'
    : (isCiFail
      ? `<span class="dgt-card-badge dgt-card-badgeErr">✗ CI: Failed${ci_step ? ` (${escapeHtml(ci_step)})` : ''}</span>`
      : '<span class="dgt-card-badge dgt-card-badgeWarn">○ CI: Running</span>')

  const reviewCount = Array.isArray(reviews) ? reviews.length : Number(reviews) || 0
  const reviewBadge = reviewCount > 0
    ? `<span class="dgt-card-badge">${reviewCount} Approved</span>`
    : ''

  const body = `  <div id="card" class="dgt-card">
    <div class="dgt-card-head">
      <div class="dgt-card-main">
        <div class="dgt-card-badges">
          <span class="${stateClass}">${cleanState}</span>
          <span class="dgt-card-meta">PR #${num}</span>
          ${ciBadge}
          ${reviewBadge}
          ${needs_rebase ? '<span class="dgt-card-badge dgt-card-badgeWarn">🥞 Rebase Needed</span>' : ''}
          ${(!mergeable || has_conflicts) ? '<span class="dgt-card-badge dgt-card-badgeErr">⚔️ Conflicts</span>' : ''}
        </div>
        <h3 class="dgt-card-title">${cleanTitle}</h3>
      </div>
      ${html_url ? `<a href="${escapeHtml(html_url)}" target="_blank" rel="noopener noreferrer" class="dgt-card-link" title="Open in Gitea">↗</a>` : ''}
    </div>
    <div id="status-bar" class="dgt-card-status"></div>
    <div class="dgt-card-actions">
      ${state === 'open' ? `<button type="button" onclick="sendAction('merge')" id="btn-merge" class="dgt-card-btn dgt-card-btnPrimary">Merge PR</button>` : ''}
      <button type="button" onclick="sendAction('approve')" id="btn-approve" class="dgt-card-btn">Approve</button>
      ${(!mergeable || has_conflicts) && state === 'open' ? `<button type="button" onclick="sendAction('conflict-analyze')" id="btn-conflict" class="dgt-card-btn dgt-card-btnDanger">Analyze Conflicts</button>` : ''}
      ${needs_rebase && state === 'open' ? `<button type="button" onclick="sendAction('stack-rebase')" id="btn-stack-rebase" class="dgt-card-btn dgt-card-btnWarn">Rebase Stack</button>` : ''}
      ${isCiFail ? `<button type="button" onclick="sendAction('ci-analyze')" id="btn-ci" class="dgt-card-btn dgt-card-btnDanger">Explain CI</button>` : ''}
      <button type="button" onclick="sendAction('close')" id="btn-close" class="dgt-card-btn">Close PR</button>
    </div>
  </div>`

  const script = renderActionScript({
    basePayload: { number: num, type: 'pr', owner, repo },
    onSuccessJs: "if (act === 'merge') { var mergeBtn = document.getElementById('btn-merge'); if (mergeBtn) mergeBtn.style.display = 'none'; }",
  })

  return renderCardDocument({ body, script })
}

export function renderBranchCardHtml({ branch = 'main', dirty = false, dirtyFiles = 0, ahead = 0, behind = 0, head = '', owner = '', repo = '', cwd = '' } = {}) {
  const cleanBranch = escapeHtml(branch || 'main')
  const cleanHead = escapeHtml(head ? head.slice(0, 7) : '')
  const statusBadge = dirty
    ? `<span class="dgt-card-badge dgt-card-badgeWarn">${dirtyFiles || 1} modified file(s)</span>`
    : '<span class="dgt-card-badge dgt-card-badgeOk">Clean tree</span>'

  const syncBadge = (ahead > 0 || behind > 0)
    ? `<span class="dgt-card-meta">↑${ahead} ↓${behind}</span>`
    : ''

  const body = `  <div id="card" class="dgt-card">
    <div class="dgt-card-head">
      <div class="dgt-card-main">
        <div class="dgt-card-badges">
          <span class="dgt-card-badge">🌿 ${cleanBranch}</span>
          ${cleanHead ? `<span class="dgt-card-meta">@${cleanHead}</span>` : ''}
          ${syncBadge}
        </div>
        <div class="dgt-card-meta">${statusBadge}</div>
      </div>
    </div>
    <div id="status-bar" class="dgt-card-status"></div>
    <div class="dgt-card-actions">
      <button type="button" onclick="sendAction('branch-commit')" id="btn-commit" class="dgt-card-btn dgt-card-btnPrimary">Quick Commit</button>
      <button type="button" onclick="sendAction('branch-push')" id="btn-push" class="dgt-card-btn">Push Branch</button>
    </div>
  </div>`

  const script = renderActionScript({
    basePayload: { branch, cwd, owner, repo },
  })

  return renderCardDocument({ body, script })
}

export function buildActionCardHtml(type, data = {}) {
  const normType = String(type || '').toLowerCase()
  if (normType === 'issue') return renderIssueCardHtml(data)
  if (normType === 'pr' || normType === 'pull') return renderPullCardHtml(data)
  if (normType === 'branch' || normType === 'git') return renderBranchCardHtml(data)
  throw new Error(`Unsupported card type: ${type}`)
}
