/*!
 * obol ui - palette.js - the Cmd+K / Ctrl+K command palette. Fuzzy-searches every methodology
 * command (across all pack actions) plus nav routes; Enter copies the command with {{tokens}}
 * filled from the active engagement's params + facts + profile, or navigates for a route.
 * Always available (global keydown); the index builds lazily on first open.
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};
  var U = OBOL.util;

  var overlay = null, input = null, list = null, sel = 0, items = [], filtered = [];
  var cmdIndex = null;

  function esc(s) { return U.esc(s); }

  function shortNote(note) {
    var s = String(note || '').replace(/\{\{[^}]+\}\}/g, '').replace(/\s+/g, ' ').trim();
    if (s.length > 105) s = s.slice(0, 102).trim() + '...';
    return s;
  }

  function formatVariantLabel(c) {
    if (!c) return '';
    var parts = [];
    if (c.method_label) parts.push(String(c.method_label).trim());
    var stepTxt = c.step_label ? String(c.step_label).trim() : '';
    if (c.method_step && stepTxt) parts.push('Step ' + c.method_step + ': ' + stepTxt);
    else if (stepTxt) parts.push(stepTxt);
    else if (c.method_step) parts.push('Step ' + c.method_step);
    else if (!c.method_label && c.method) parts.push(String(c.method).trim());
    return parts.join(' · ');
  }

  function buildIndex() {
    if (cmdIndex && cmdIndex.length > 20) return cmdIndex;
    var out = [{ kind: 'action', label: 'Ports & Firewall Drawer', hint: 'open drawer', action: 'portfw' }];
    // nav routes
    document.querySelectorAll('header nav a[href^="#/"]').forEach(function (a) {
      out.push({ kind: 'nav', label: a.textContent.trim(), hint: 'go to', href: a.getAttribute('href') });
    });
    // every pack action command variant
    (OBOL.packs ? OBOL.packs.actions() : []).forEach(function (act) {
      var cmds = (act.commands && act.commands.length) ? act.commands : [{ run: act.command, tool: act.tool }];
      cmds.forEach(function (c, ci) {
        if (!c || !c.run) return;
        out.push({
          kind: 'cmd',
          actionId: act.id,
          cmdIndex: ci,
          label: act.title,
          hint: (c.tool || act.tool || 'cmd'),
          methodLabel: c.method_label || '',
          methodStep: c.method_step || 0,
          stepLabel: c.step_label || '',
          variant: formatVariantLabel(c),
          note: shortNote(c.note || ''),
          run: c.run,
          lane: OBOL.phases.phaseOfAction(act)
        });
      });
    });
    // arsenal tools that need setup (not Kali-default) - Ctrl+K to find a tool + copy its install one-liner
    var A = OBOL.ARSENAL || {}, seenTool = {};
    Object.keys(A).forEach(function (k) {
      var e = A[k]; if (!e || seenTool[e.key] || e.class === 'kali' || e.class === 'builtin') return;
      seenTool[e.key] = 1;
      out.push({ kind: 'tool', label: e.label || e.key, hint: e.install ? 'install' : 'stage', run: e.install || '', href: '#/loadout' });
    });
    cmdIndex = out;
    return out;
  }

  // score: all query tokens present; earlier + prefix wins. -Infinity = no match.
  function score(text, q) {
    text = text.toLowerCase();
    var toks = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!toks.length) return 0;
    var s = 0;
    for (var i = 0; i < toks.length; i++) {
      var idx = text.indexOf(toks[i]);
      if (idx < 0) return -Infinity;
      s -= idx; if (idx === 0) s += 50;
    }
    return s;
  }

  function refresh(q) {
    var idx = buildIndex();
    if (!q) { filtered = idx.slice(0, 40); }
    else {
      filtered = idx.map(function (it) {
        var hay = it.label + ' ' + it.hint + ' ' + (it.variant || '') + ' ' + (it.note || '') + ' ' + (it.actionId || '') + ' ' + (it.run || '');
        return { it: it, s: score(hay, q) };
      })
        .filter(function (x) { return isFinite(x.s); })
        .sort(function (a, b) { return b.s - a.s; })
        .slice(0, 40).map(function (x) { return x.it; });
    }
    sel = 0;
    renderList();
  }

  function fill(run) {
    try {
      var eng = OBOL.store.active() || {};
      var ws = (OBOL.workspace && OBOL.workspace.tokens) ? OBOL.workspace.tokens(eng) : null;
      return OBOL.command.fillTemplate(run, OBOL.store.factSet(), {
        params: eng.params,
        profile: eng.profile,
        target: (eng.params || {}).target,
        workspace: ws,
      });
    } catch (e) { return run; }
  }

  function renderList() {
    list.innerHTML = filtered.map(function (it, i) {
      var tag = it.kind === 'cmd' ? '<span class="ph-chip ph-' + esc(it.lane) + '">' + esc(it.hint) + '</span>'
        : it.kind === 'tool' ? '<span class="pal-navtag pal-tooltag">' + esc(it.hint) + '</span>'
        : '<span class="pal-navtag">nav</span>';
      if (it.kind === 'cmd') {
        var varBadge = it.variant ? '<span class="pal-variant">' + esc(it.variant) + '</span>' : '';
        var noteLine = it.note ? '<div class="pal-note">' + esc(it.note) + '</div>' : '';
        return '<li class="pal-item pal-item-cmd' + (i === sel ? ' sel' : '') + '" data-i="' + i + '"'
          + (it.actionId ? (' data-action="' + esc(it.actionId) + '" data-cmd-index="' + it.cmdIndex + '"') : '') + '>'
          + tag
          + '<div class="pal-main">'
          + '<div class="pal-top"><span class="pal-label">' + esc(it.label) + '</span>' + varBadge + '</div>'
          + noteLine
          + '<code class="pal-run">' + esc(fill(it.run)) + '</code>'
          + '</div>'
          + '</li>';
      }
      var right = it.kind === 'tool' ? (it.run ? '<code class="pal-run">' + esc(it.run) + '</code>' : '<span class="pal-go">Loadout -></span>')
        : '<span class="pal-go">' + esc(it.href || it.hint || '') + '</span>';
      return '<li class="pal-item' + (i === sel ? ' sel' : '') + '" data-i="' + i + '">' + tag
        + '<span class="pal-label">' + esc(it.label) + '</span>' + right + '</li>';
    }).join('') || '<li class="pal-empty">No matches</li>';
    var s = list.querySelector('.pal-item.sel'); if (s && s.scrollIntoView) s.scrollIntoView({ block: 'nearest' });
  }

  function open() {
    if (!overlay) build();
    overlay.classList.add('show');
    input.value = ''; refresh('');
    setTimeout(function () { input.focus(); }, 0);
  }
  function close() { if (overlay) overlay.classList.remove('show'); }
  function isOpen() { return overlay && overlay.classList.contains('show'); }

  function activate(i) {
    var it = filtered[i]; if (!it) return;
    if (it.kind === 'action' && it.action === 'portfw') { close(); if (OBOL.portDrawer) OBOL.portDrawer.open(); return; }
    if (it.kind === 'nav') { close(); OBOL.router.go(it.href); return; }
    if (it.kind === 'tool' && !it.run) { close(); OBOL.router.go(it.href); return; }  // staged tool -> open Loadout
    var text = it.kind === 'tool' ? it.run : fill(it.run);
    U.copy(text).then(function (ok) { U.toast(ok ? (it.kind === 'tool' ? 'Install command copied' : 'Command copied') : 'Copy failed', ok ? '' : 'err'); });
    close();
    if (it.kind === 'cmd' && it.actionId && OBOL.routes && OBOL.routes.path && typeof OBOL.routes.path.focusCommand === 'function') {
      OBOL.routes.path.focusCommand(it.actionId, it.cmdIndex);
    }
  }

  function build() {
    overlay = document.createElement('div');
    overlay.className = 'pal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.innerHTML = '<div class="pal-box"><input class="pal-input" type="text" placeholder="Search commands &amp; pages…  (Enter copies with your target/creds filled)" aria-label="Command search" spellcheck="false">'
      + '<ul class="pal-list" role="listbox"></ul>'
      + '<div class="pal-foot">↑↓ move · Enter copy/go · Esc close</div></div>';
    document.body.appendChild(overlay);
    input = overlay.querySelector('.pal-input');
    list = overlay.querySelector('.pal-list');
    input.addEventListener('input', function () { refresh(input.value); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, filtered.length - 1); renderList(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); renderList(); }
      else if (e.key === 'Enter') { e.preventDefault(); activate(sel); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) { close(); return; }
      var li = e.target.closest('.pal-item'); if (li) activate(+li.getAttribute('data-i'));
    });
  }

  function init() {
    document.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); isOpen() ? close() : open(); }
    });
  }

  OBOL.palette = { init: init, open: open, close: close };
})(typeof globalThis !== 'undefined' ? globalThis : this);
