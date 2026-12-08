/*!
 * obol ui - quickpaste.js - the one global paste.
 *
 * A header-reachable overlay (the trigger lives in the sticky appbar, so it is available from any
 * surface, Learn included) that runs the SAME ingest pipeline as the Evidence route: conservative
 * parsers mint only proven facts, each command's facts auto-route to the host it names, and any new
 * host is registered automatically. This is purely an additional entry point; the full Evidence
 * surface (file-attach, proof screenshots, the import panel) is unchanged.
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};
  var U = OBOL.util;
  function esc(s) { return U.esc(String(s == null ? '' : s)); }

  var _overlay = null, _lastFocus = null, _boundStep = null, _qpDebounce = null;
  var QP_FILE_MAX = 25 * 1024 * 1024;

  function scheduleUpdateBinding() {
    clearTimeout(_qpDebounce);
    _qpDebounce = setTimeout(updateBinding, 150);
  }

  function routeOptions() {
    var eng = OBOL.store.active() || {};
    var ts = (eng.targets || []).map(function (t) { return t.ip || ''; }).filter(Boolean);
    return '<option value="auto" selected>Auto-route by the IP in the output (recommended)</option>'
      + ts.map(function (ip) { return '<option value="' + U.attr(ip) + '">Force everything onto ' + esc(ip) + '</option>'; }).join('');
  }

  function build() {
    var ov = document.createElement('div');
    ov.className = 'qp-overlay';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', 'Paste evidence');
    ov.innerHTML = '<div class="qp-panel">'
      + '<div class="qp-head"><span class="qp-title">Paste evidence</span>'
      + '<button type="button" class="qp-x" data-qp-close aria-label="Close">×</button></div>'
      + '<p class="qp-sub">Paste one command’s output, drop a saved .txt output file, or paste a whole terminal session. Conservative parsers mint only the facts the output actually proves, and each lands on the host it names.</p>'
      + '<textarea id="qp-text" class="qp-text" placeholder="Paste or drop nmap, nxc, snmpwalk, ffuf, secretsdump… output here" spellcheck="false" aria-label="Pasted output"></textarea>'
      + '<input type="file" id="qp-file" accept=".txt,.log,.out,.json,.xml" hidden>'
      + '<div id="qp-binding" class="qp-sub" role="status" aria-live="polite"></div>'
      + '<div class="qp-row"><label class="qp-route">Route facts to <select id="qp-route" aria-label="Route facts to">' + routeOptions() + '</select></label>'
      + '<button type="button" class="btn-ghost qp-file-btn" id="qp-file-btn" title="Load a saved .txt or .log output file">Load .txt File</button>'
      + '<button type="button" class="btn-primary" id="qp-go">Analyze &amp; Save Output</button></div>'
      + '<div class="qp-result" id="qp-result" role="status" aria-live="polite"></div>'
      + '</div>';
    // focus trap: keep Tab within the panel while the dialog is open
    ov.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      var f = ov.querySelectorAll('button, textarea, select, a[href]');
      f = Array.prototype.filter.call(f, function (el) { return !el.disabled && el.offsetParent !== null; });
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    document.body.appendChild(ov);
    var qpTa = ov.querySelector('#qp-text');
    var qpFileInp = ov.querySelector('#qp-file');
    var qpFileBtn = ov.querySelector('#qp-file-btn');
    function loadQpFile(file) {
      if (!file) return;
      var resEl = ov.querySelector('#qp-result');
      if (file.size > QP_FILE_MAX) {
        if (resEl) resEl.innerHTML = '<span class="qp-err">File too large (' + Math.round(file.size / 1048576) + ' MB, max 25 MB).</span>';
        return;
      }
      var rdr = new FileReader();
      rdr.onload = function () {
        qpTa.value = String(rdr.result || '');
        updateBinding();
        var kb = Math.max(1, Math.round(file.size / 1024));
        if (resEl) resEl.innerHTML = '<span class="qp-ok">Loaded <code>' + esc(file.name) + '</code> (' + kb + ' KB). Click Analyze &amp; Save Output.</span>';
      };
      rdr.onerror = function () { if (resEl) resEl.innerHTML = '<span class="qp-err">Could not read that file.</span>'; };
      rdr.readAsText(file);
    }
    qpTa.addEventListener('input', scheduleUpdateBinding);
    ov.querySelector('#qp-route').addEventListener('change', updateBinding);
    if (qpFileBtn && qpFileInp) {
      qpFileBtn.addEventListener('click', function () { qpFileInp.value = ''; qpFileInp.click(); });
      qpFileInp.addEventListener('change', function () {
        var f = qpFileInp.files && qpFileInp.files[0];
        if (f) loadQpFile(f);
        qpFileInp.value = '';
      });
    }
    qpTa.addEventListener('dragover', function (e) { e.preventDefault(); qpTa.classList.add('is-dragover'); });
    qpTa.addEventListener('dragleave', function () { qpTa.classList.remove('is-dragover'); });
    qpTa.addEventListener('drop', function (e) {
      qpTa.classList.remove('is-dragover');
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      e.preventDefault();
      loadQpFile(f);
    });
    return ov;
  }
  function updateBinding() {
    if (!_overlay || !OBOL.ingest || !OBOL.ingest.preview) return;
    var text = _overlay.querySelector('#qp-text').value || '', route = _overlay.querySelector('#qp-route').value || 'auto';
    var el = _overlay.querySelector('#qp-binding');
    if (!text.trim()) {
      el.textContent = 'Paste terminal output below - OBOL will automatically detect the tool and target.';
      return;
    }
    var segments = OBOL.ingest.splitSession(text);
    if (segments.length > 1) {
      el.textContent = segments.length + ' commands: ' + (route === 'auto' ? 'each result is associated with its own observed host and command.' : 'explicitly file all results under ' + route + '; original source hosts stay in the record.');
      return;
    }
    var preview = OBOL.ingest.preview({ text: text, scope: route !== 'auto' ? 'host:' + route : undefined, forceTarget: route !== 'auto' });
    var labels = { 'pasted-command': 'pasted command', 'supplied-command': 'specified command', 'copied-command': 'last copied command', output: 'observed output', 'selected-target': 'selected target', 'forced-target': 'explicit forced destination' };
    el.textContent = 'Association: ' + (preview.target || 'target unresolved') + ' / ' + (preview.principal || 'identity unresolved')
      + (preview.service ? ' / ' + preview.service : '') + ' / ' + (preview.locus === 'onhost' ? 'target shell' : 'local tool')
      + ' (from ' + (labels[preview.source] || preview.source) + ').'
      + (preview.conflicts && preview.conflicts.length ? ' Context differs from the visible selection; check the pasted command and route.' : '');
  }

  function open(opts) {
    _lastFocus = document.activeElement;
    _boundStep = (opts && typeof opts === 'object' && (opts.command || opts.actionId)) ? opts : null;
    if (_boundStep && OBOL.ingest && typeof OBOL.ingest.setLastCopied === 'function') {
      OBOL.ingest.setLastCopied({
        command: _boundStep.command || '',
        actionId: _boundStep.actionId || '',
        locus: _boundStep.locus || 'remote',
        target: _boundStep.target || ''
      });
    }
    if (!_overlay) _overlay = build();
    var titleEl = _overlay.querySelector('.qp-title');
    if (titleEl) {
      titleEl.textContent = (_boundStep && _boundStep.label) ? ('Paste Output · ' + _boundStep.label) : 'Paste evidence';
    }
    var sel = _overlay.querySelector('#qp-route'); if (sel) sel.innerHTML = routeOptions();
    _overlay.querySelector('#qp-result').innerHTML = '';
    _overlay.querySelector('#qp-text').value = '';
    _overlay.classList.add('open');
    updateBinding();
    setTimeout(function () { var t = _overlay && _overlay.querySelector('#qp-text'); if (t) t.focus(); }, 30);
  }
  function close() {
    _boundStep = null;
    if (_overlay) _overlay.classList.remove('open');
    try { if (_lastFocus && _lastFocus.focus) _lastFocus.focus(); } catch (e) {}
  }

  // A raw, output-only paste (no shell prompt to segment on) is a single command's result: route it by
  // the host the output names, register that host if new, and run it through the same parser pipeline.
  function rawPaste(text, route) {
    var eng = OBOL.store.active() || {};
    var known = (eng.targets || []).map(function (t) { return t.ip; }).filter(Boolean);
    var binding = OBOL.ingest.preview({
      text: text,
      command: (_boundStep && _boundStep.command) || undefined,
      actionId: (_boundStep && _boundStep.actionId) || undefined,
      locus: (_boundStep && _boundStep.locus) || undefined,
      scope: route && route !== 'auto' ? 'host:' + route : undefined,
      forceTarget: route && route !== 'auto'
    });
    var tip = binding.target || (_boundStep && _boundStep.target) || '';
    if (tip && known.indexOf(tip) < 0) {
      OBOL.store.update(function (e) {
        e.targets = e.targets || [];
        if (!e.targets.some(function (t) { return t.ip === tip; })) e.targets.push({ id: 't-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), ip: tip, hostname: '', os: '', source: 'paste' });
        if (!e.params) e.params = {};
        if (!e.params.target) {
          e.params.target = tip;
          e.activeTarget = tip;
        }
      }, 'targets');
      if (OBOL.facts) OBOL.store.addFacts([OBOL.facts.makeFact({ kind: 'target.configured', scope: 'host:' + tip, source: 'paste' })], 'facts');
    }
    var rr = OBOL.ingest.run({
      text: text,
      command: (_boundStep && _boundStep.command) || undefined,
      actionId: (_boundStep && _boundStep.actionId) || undefined,
      locus: (_boundStep && _boundStep.locus) || undefined,
      scope: tip ? ('host:' + tip) : undefined,
      forceTarget: route && route !== 'auto',
      source: 'paste'
    });
    return Object.assign({}, rr || {}, { ok: !!(rr && rr.ok), imported: 1, hosts: tip ? [tip] : [] });
  }

  function mint() {
    var text = (_overlay.querySelector('#qp-text').value || '');
    var route = _overlay.querySelector('#qp-route').value || 'auto';
    var resEl = _overlay.querySelector('#qp-result');
    if (!text.trim()) { resEl.innerHTML = '<span class="qp-err">Paste some output first.</span>'; return; }
    updateBinding();
    resEl.innerHTML = '<span class="qp-wait">Reading...</span>';
    OBOL.ingest.ensureParsers().then(function (okp) {
      if (!okp) { resEl.innerHTML = '<span class="qp-err">Parsers are unavailable right now.</span>'; return; }
      var boundCmd = (_boundStep && _boundStep.command) || '';
      var boundActId = (_boundStep && _boundStep.actionId) || '';
      var boundLocus = (_boundStep && _boundStep.locus) || '';
      var boundTgt = (_boundStep && _boundStep.target) || '';
      var r;
      try {
        r = OBOL.ingest.importSession(text, {
          target: route,
          fileName: '',
          source: 'quickpaste',
          fallbackCommand: boundCmd,
          fallbackActionId: boundActId,
          fallbackLocus: boundLocus,
          fallbackTarget: boundTgt
        });
      }
      catch (e) { r = { ok: false, reason: (e && e.message) || 'error' }; }
      // No prompt-anchored commands found: it is a single raw output paste, not a full session.
      if (r && r.ok && r.imported === 0 && !r.arsenal) { try { r = rawPaste(text, route); } catch (e) { r = { ok: false, reason: (e && e.message) || 'error' }; } }
      if (!r || !r.ok) { resEl.innerHTML = '<span class="qp-err">Could not read that (' + esc((r && r.reason) || 'error') + ').</span>'; return; }
      if (r.arsenal && r.arsenal.ok && !r.added) {
        resEl.innerHTML = '<div class="qp-ok"><b>Loadout synced:</b> ' + r.arsenal.present + ' tools ready, ' + r.arsenal.staged + ' staged, ' + (r.arsenal.wordlists || 0) + ' wordlists mapped. <a href="#/loadout" data-qp-close>Open Loadout -></a></div>';
        if (OBOL.app && OBOL.app.renderSidebar) OBOL.app.renderSidebar();
        if (OBOL.router) OBOL.router.render();
        try { U.toast('Loadout stocked ' + r.arsenal.present + ' tools, ' + r.arsenal.staged + ' staged'); } catch (e) {}
        return;
      }
      if (r.workspaceSync && r.workspaceSync.ok && !r.added) {
        resEl.innerHTML = '<div class="qp-ok"><b>Workspace synced:</b> ' + r.workspaceSync.confirmed + ' confirmed, ' + r.workspaceSync.adopted + ' new file' + (r.workspaceSync.adopted === 1 ? '' : 's') + ' adopted. <a href="#/home" data-qp-close>Open Hub -></a></div>';
        if (OBOL.app && OBOL.app.renderSidebar) OBOL.app.renderSidebar();
        if (OBOL.router) OBOL.router.render();
        try { U.toast(r.workspaceSync.confirmed + ' confirmed · ' + r.workspaceSync.adopted + ' new file' + (r.workspaceSync.adopted === 1 ? '' : 's') + ' adopted'); } catch (e) {}
        return;
      }
      var configured = !OBOL.store || typeof OBOL.store.isConfigured !== 'function' || OBOL.store.isConfigured();
      if (r.targetsImported && r.targetsImported.ok) {
        var ti = r.targetsImported;
        var tgtDest = configured ? '#/targets' : '#/home';
        var tgtLabel = configured ? 'Open Targets ->' : 'Finish Engagement Setup ->';
        var tiParts = [];
        if (ti.added) tiParts.push(ti.added + ' target' + (ti.added === 1 ? '' : 's') + ' added');
        if (ti.updated) tiParts.push(ti.updated + ' updated');
        if (ti.credsAdded) tiParts.push(ti.credsAdded + ' starting cred' + (ti.credsAdded === 1 ? '' : 's') + ' armed');
        if (!tiParts.length) tiParts.push('scope updated');
        resEl.innerHTML = '<div class="qp-ok"><b>Scope imported:</b> ' + tiParts.join(', ') + '. <a href="' + tgtDest + '" data-qp-close>' + tgtLabel + '</a></div>';
        if (OBOL.app && OBOL.app.renderSidebar) OBOL.app.renderSidebar();
        if (!configured && OBOL.router && OBOL.router.go) {
          close();
          OBOL.router.go('home');
          try { U.toast(tiParts.join(', ') + ' - choose a Platform Profile to launch'); } catch (e) {}
          return;
        }
        if (OBOL.router) OBOL.router.render();
        try { U.toast(tiParts.join(', ')); } catch (e) {}
        return;
      }
      var hosts = r.hosts || [];
      var evDest = configured ? '#/evidence' : '#/home';
      var evLabel = configured ? 'Open Evidence ->' : 'Finish Engagement Setup ->';
      var isAlreadyOnPath = (typeof location !== 'undefined' && String(location.hash || '').indexOf('#/path') === 0)
        || (OBOL.router && OBOL.router.current && OBOL.router.current() === 'path');
      var cockpitBtn = configured
        ? (isAlreadyOnPath
          ? '<button type="button" class="btn-mini" data-qp-close style="margin-right:8px">Back to Cockpit</button>'
          : '<a class="btn-mini" href="#/path" data-qp-close style="margin-right:8px">Open Cockpit (Next Steps) -></a>')
        : '';
      resEl.innerHTML = OBOL.ingest.renderOutcome(r.outcome)
        + '<div class="qp-sub">' + r.added + ' new fact' + (r.added === 1 ? '' : 's')
        + (hosts.length ? ', filed under ' + hosts.map(function (h) { return '<code>' + esc(h) + '</code>'; }).join(', ') : '')
        + '.</div><div class="qp-actions">' + cockpitBtn + '<a href="' + evDest + '" data-qp-close>' + evLabel + '</a></div>';
      if (OBOL.app && OBOL.app.renderSidebar) OBOL.app.renderSidebar();
      if (!configured && OBOL.router && OBOL.router.go) {
        close();
        OBOL.router.go('home');
        try { U.toast('Output staged (' + r.added + ' fact' + (r.added === 1 ? '' : 's') + ') - choose a Platform Profile to launch'); } catch (e) {}
        return;
      }
      if (OBOL.router) OBOL.router.render();
      try { U.toast(OBOL.ingest.outcomeMessage(r)); } catch (e) {}
    });
  }

  function wire() {
    document.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('#nav-paste')) { open(); return; }
      if (!_overlay || !_overlay.classList.contains('open')) return;
      if (e.target.closest('[data-qp-close]')) { close(); return; }
      if (e.target === _overlay) { close(); return; }
      if (e.target.closest('#qp-go')) { mint(); return; }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && _overlay && _overlay.classList.contains('open')) close();
    });
  }

  OBOL.quickpaste = { open: open, close: close };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})(typeof globalThis !== 'undefined' ? globalThis : this);
