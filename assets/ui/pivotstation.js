/*!
 * obol ui - pivotstation.js - the shared Pivot Station card (OBOL.pivotStationUI), used by the Tools
 * tab AND the Cruise tab. A downloadable local-half tunnel .sh plus the on-host copy-chips, filled from
 * the engagement (LHOST, foothold host, the discovered internal subnet) by OBOL.pivotkit. obol writes
 * both halves; you run them. Nothing executes here. House style: no em or en dashes.
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};
  var U = OBOL.util;
  function esc(s) { return U.esc(s); }
  function attr(s) { return U.attr ? U.attr(s) : esc(s); }

  function downloadText(filename, text) {
    try {
      var blob = new Blob([text], { type: 'text/x-shellscript' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a'); a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      return true;
    } catch (e) { return false; }
  }
  function factKinds() { try { return OBOL.store.factSet().kinds(); } catch (e) { return {}; } }
  function pivotSubnets() {
    try {
      var fs = OBOL.store.factSet(), subs = [];
      (fs.facts || []).forEach(function (f) { if ((f.kind === 'scan.local.routes' || f.kind === 'scan.local.interfaces') && f.state === 'supported' && f.value && f.value.subnets) subs = subs.concat(f.value.subnets); });
      return subs.filter(function (v, i, a) { return a.indexOf(v) === i; });
    } catch (e) { return []; }
  }
  function tunnelKindFor(transportId) {
    if (transportId === 'chisel') return 'chisel';
    if (transportId === 'ssh-dynamic') return 'socks';
    return 'ligolo';
  }
  function targetFactsFor(tgt) {
    try {
      if (tgt && OBOL.store && typeof OBOL.store.factSetForTarget === 'function') return OBOL.store.factSetForTarget(tgt);
      return OBOL.store.factSet();
    } catch (e) { return { facts: [] }; }
  }
  function pivotCtx(transportOverride) {
    var activeEng = OBOL.store.active() || null;
    var manual = OBOL.bind && OBOL.bind.isManual && OBOL.bind.isManual();
    var p = (activeEng && activeEng.params) || {};
    var id = (OBOL.bind && OBOL.bind.effectiveIdentity) ? OBOL.bind.effectiveIdentity() : null;
    var subs = pivotSubnets();
    var ui = (activeEng && activeEng.ui) || {};
    var chosen = ui.pivotSubnet;
    var chosenPort = ui.pivotPort;
    var pivotHost = manual ? '' : (p.target || p.rhost || (activeEng && activeEng.activeTarget) || '');
    var sshUser = (id && id.user) || (manual ? '' : p.username) || (manual ? '' : 'user');
    var fk = factKinds();
    var savedMode = transportOverride || ui.pivotTransport || 'auto';
    var effectiveTransport = (savedMode === 'auto' && OBOL.pivotkit && OBOL.pivotkit.selectTransport)
      ? OBOL.pivotkit.selectTransport(fk)
      : savedMode;
    var kind = tunnelKindFor(effectiveTransport);
    var tFacts = targetFactsFor(pivotHost);
    var resolvedRelay = OBOL.ports ? OBOL.ports.resolveTunnelPort(activeEng, kind, tFacts, pivotHost) : (kind === 'chisel' ? '8080' : (kind === 'socks' ? '1080' : '11601'));
    var resolvedSocks = OBOL.ports ? OBOL.ports.resolveTunnelPort(activeEng, 'socks', tFacts, pivotHost) : '1080';
    var resolvedStage = (OBOL.ports && OBOL.ports.resolveStagingPort) ? OBOL.ports.resolveStagingPort(activeEng, tFacts, { target: pivotHost, servesArsenal: true }).port : '80';
    var finalPort = chosenPort || resolvedRelay;
    var pEntries = (activeEng && activeEng.ports && activeEng.ports.entries) || {};
    var portEntry = pEntries[String(finalPort)] || null;
    var portProtectedConflict = Boolean(portEntry && portEntry.protected && portEntry.role !== 'pivot-tunnel' && portEntry.role !== 'Pivot Relay');
    var detOs = (OBOL.pivotkit && OBOL.pivotkit.detectTargetOs) ? OBOL.pivotkit.detectTargetOs(fk) : 'auto';
    return {
      lhost: p.lhost || '',
      pivotHost: pivotHost,
      sshUser: sshUser || (manual ? '' : 'user'),
      subnet: chosen || subs[0] || '',
      port: finalPort,
      relayPort: finalPort,
      resolvedRelay: resolvedRelay,
      socksPort: resolvedSocks,
      stagePort: resolvedStage,
      portProtectedConflict: portProtectedConflict,
      portOwnerLabel: portEntry ? (portEntry.label || portEntry.owner || portEntry.role || '') : '',
      os: detOs === 'windows' ? 'windows' : 'linux',
      detectedOs: detOs,
    };
  }

  // card(open) -> the pivot station card HTML (same markup the Tools tab uses).
  function card(open) {
    return '<article class="tool-card station-card pivot-station lane-pivot' + (open ? ' open' : '') + '" data-station-id="pivot">'
      + '<div class="tool-card-head" role="button" tabindex="0" aria-expanded="' + (open ? 'true' : 'false') + '">'
      + '<div class="tool-card-title"><span class="station-badge">Kit</span><span class="tool-card-name">Pivot &amp; Tunnel</span><span class="tool-card-chev" aria-hidden="true">▾</span></div>'
      + '<p class="tool-card-sum">Zero-config local tunnel launcher: auto-detects tun0, picks a free port, and negotiates the best available tunnel (sshuttle, Ligolo-ng, or Chisel) for your discovered internal subnet.</p></div>'
      + '<div class="tool-body"></div></article>';
  }

  // mount(body) -> render and wire the pivot station into a .tool-body element.
  function mount(body) {
    if (!OBOL.pivotkit) { body.innerHTML = '<p class="tb-hint">Pivot kit engine still loading, try again in a moment.</p>'; return; }
    if (body.parentNode && body._obolMounted) {
      var fresh = body.cloneNode(false);
      body.parentNode.replaceChild(fresh, body);
      body = fresh;
    }
    body._obolMounted = true;
    var PK = OBOL.pivotkit;
    function draw() {
      var c = pivotCtx();
      var fk = factKinds();
      var savedMode = ((OBOL.store.active() || {}).ui || {}).pivotTransport;
      var cur = savedMode || 'auto';
      if (cur !== 'auto' && !PK.transportById(cur)) cur = 'auto';
      var effectiveId = (cur === 'auto') ? PK.selectTransport(fk) : cur;
      var subs = pivotSubnets();

      var subnetChips = (subs.length
        ? subs.map(function (s) { return '<button type="button" class="bind-chip pv-sub' + (s === c.subnet ? ' on' : '') + '" data-sub="' + attr(s) + '">' + esc(s) + '</button>'; }).join('')
        : '<span class="bind-note">Run Stage 3 On-Host Triage (or paste <code>ip route</code> / <code>ipconfig</code>) to auto-detect, or enter a CIDR:</span>')
        + '<input type="text" class="bind-input pv-subnet-input" value="' + attr(c.subnet) + '" placeholder="10.10.10.0/24" spellcheck="false" autocomplete="off" aria-label="Internal subnet CIDR">';

      var autoLabel = (cur === 'auto')
        ? ('Auto-Negotiate (prefers ' + ((PK.transportById(effectiveId) || {}).label || 'Ligolo-ng') + ', falls back automatically)')
        : ('Pinned: ' + ((PK.transportById(cur) || {}).label || cur));

      var onhostLin = PK.onHostLines(effectiveId, c, 'linux');
      var onhostWin = PK.onHostLines(effectiveId, c, 'windows');
      var ohRows = '';
      if (onhostLin.length || onhostWin.length) {
        var showLin = (c.detectedOs !== 'windows');
        var showWin = (c.detectedOs !== 'linux');
        ohRows = '<div class="tb-gloss"><div class="tb-gloss-lab">On The Target (if using Ligolo-ng / Chisel agent)</div>'
          + (showLin ? onhostLin.map(function (l) { return '<div class="shk-pay"><div class="shk-pay-h"><span class="shk-pay-os linux">linux</span><button type="button" class="bind-chip pv-copy" data-copy="' + attr(l) + '">copy</button></div><code class="shk-pay-cmd">' + esc(l) + '</code></div>'; }).join('') : '')
          + (showWin ? onhostWin.map(function (l) { return '<div class="shk-pay"><div class="shk-pay-h"><span class="shk-pay-os windows">windows</span><button type="button" class="bind-chip pv-copy" data-copy="' + attr(l) + '">copy</button></div><code class="shk-pay-cmd">' + esc(l) + '</code></div>'; }).join('') : '')
          + '</div>';
      } else {
        ohRows = '<p class="tb-hint">SSH tunnel mode is all-local on Kali - nothing needs to run on the target.</p>';
      }

      var tchips = '<button type="button" class="tb-engine' + (cur === 'auto' ? ' on' : '') + '" data-transport="auto">Auto (Best Available)</button>'
        + PK.transports().map(function (t) {
          return '<button type="button" class="tb-engine' + (t.id === cur ? ' on' : '') + '" data-transport="' + esc(t.id) + '" title="' + attr(t.teach) + '">' + esc(t.label) + '</button>';
        }).join('');
      var ports = ['11601', '443', '8443', '80', '53'];
      var portChips = ports.map(function (p) {
        return '<button type="button" class="bind-chip pv-port' + (String(p) === String(c.port) ? ' on' : '') + '" data-port="' + attr(p) + '">' + esc(p) + '</button>';
      }).join('')
      + '<input type="text" class="bind-input pv-port-input" value="' + attr(c.port) + '" placeholder="11601" style="width:78px;" spellcheck="false" autocomplete="off" aria-label="Egress port">';

      var overridesOpen = (cur !== 'auto' || c.portProtectedConflict) ? ' open' : '';
      var protWarn = c.portProtectedConflict
        ? '<div class="tb-warn">Port <code>:' + esc(c.port) + '</code> is locked as <strong>Protected</strong> in the Kali Port Ledger (' + esc(c.portOwnerLabel || 'active session') + '). Recommended free tunnel port: <code>:' + esc(c.resolvedRelay) + '</code>.</div>'
        : '';
      var overridesHtml = '<details class="pv-overrides"' + overridesOpen + '>'
        + '<summary class="pv-overrides-sum">Manual transport / port override <span>(' + esc(autoLabel) + ' &middot; SOCKS :' + esc(c.socksPort) + ' &middot; HTTP :' + esc(c.stagePort) + ')</span></summary>'
        + '<div class="pv-overrides-body">'
        + protWarn
        + '<div class="station-engines"><span class="tb-engines-lab">Transport</span>' + tchips + '</div>'
        + '<div class="bind-row"><span class="bind-lab">Preferred Port</span><div class="bind-chips">' + portChips + '</div></div>'
        + '</div></details>';

      var ingestDrawer = '<details class="tb-ingest-drawer pv-ingest-drawer">'
        + '<summary class="tb-ingest-sum">Paste Output -&gt; Ingest to Target</summary>'
        + '<div class="tb-ingest-body">'
        + '<textarea class="tb-input pv-ingest-text" rows="3" placeholder="Paste ip route, ipconfig, ligolo session output, or obol:fact:pivot_active line here..."></textarea>'
        + '<div class="tb-ingest-actions">'
        + '<button type="button" class="btn-primary pv-ingest-btn">Ingest to Target</button>'
        + '<span class="tb-hint pv-ingest-receipt"></span>'
        + '</div></div></details>';

      var ligExtrasHtml = '';
      if (effectiveId === 'ligolo' && PK.ligoloExtras) {
        var lx = PK.ligoloExtras(c);
        ligExtrasHtml = '<details class="pv-overrides"><summary class="pv-overrides-sum">Ligolo-ng Loopback (240.0.0.1/4) &amp; Double-Pivot</summary>'
          + '<div class="pv-overrides-body"><div class="bind-row"><span class="bind-lab">Loopback</span><button type="button" class="bind-chip pv-sub" data-sub="240.0.0.1/4">240.0.0.1/4</button><code class="shk-pay-cmd">' + esc(lx.loopbackRouteCmd) + '</code></div>'
          + lx.doublePivot.map(function (ln) { return '<div class="shk-pay"><div class="shk-pay-h"><span class="shk-pay-os linux">hop-2</span><button type="button" class="bind-chip pv-copy" data-copy="' + attr(ln) + '">copy</button></div><code class="shk-pay-cmd">' + esc(ln) + '</code></div>'; }).join('')
          + '</div></details>';
      }

      body.innerHTML = '<div class="shk">'
        + '<div class="bind-row"><span class="bind-lab">Internal Subnet</span><div class="bind-chips">' + subnetChips + '</div></div>'
        + '<div class="shk-actions">'
        + '<button type="button" class="btn-primary pv-dl">' + (cur === 'auto' ? 'Download Auto-Pivot (.sh)' : 'Download Local Half (.sh)') + '</button>'
        + '<a class="bind-chip" href="#/workbench/pivot">Open Pivot Planner in Workbench -&gt;</a>'
        + '<span class="tb-hint">LHOST <code>' + esc(c.lhost || 'auto-detect tun0') + '</code> &middot; via <code>' + esc(c.pivotHost || 'foothold') + '</code> &middot; SOCKS <code>:' + esc(c.socksPort) + '</code> &middot; Stage HTTP <code>:' + esc(c.stagePort) + '</code>.</span>'
        + '</div>'
        + ohRows
        + ligExtrasHtml
        + overridesHtml
        + ingestDrawer
        + '</div>';
    }
    function updateCommands() {
      var c = pivotCtx();
      var fk = factKinds();
      var savedMode = ((OBOL.store.active() || {}).ui || {}).pivotTransport || 'auto';
      var effectiveId = (savedMode === 'auto' || !PK.transportById(savedMode)) ? PK.selectTransport(fk) : savedMode;
      var showLin = (c.detectedOs !== 'windows');
      var showWin = (c.detectedOs !== 'linux');
      var all = (showLin ? PK.onHostLines(effectiveId, c, 'linux') : []).concat(showWin ? PK.onHostLines(effectiveId, c, 'windows') : []);
      var rows = body.querySelectorAll('.shk-pay');
      for (var i = 0; i < rows.length && i < all.length; i++) {
        var cmdEl = rows[i].querySelector('.shk-pay-cmd');
        var btnEl = rows[i].querySelector('.pv-copy');
        if (cmdEl) cmdEl.textContent = all[i];
        if (btnEl) btnEl.setAttribute('data-copy', all[i]);
      }
    }
    draw();
    U.on(body, 'click', '.tb-engine', function (e, t) {
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.pivotTransport = t.getAttribute('data-transport');
        eng.ui.pivotPort = '';
      }, 'pivot-transport');
      draw();
    });
    U.on(body, 'click', '.pv-sub', function (e, t) { OBOL.store.update(function (eng) { eng.ui = eng.ui || {}; eng.ui.pivotSubnet = t.getAttribute('data-sub'); }, 'pivot-subnet'); draw(); });
    U.on(body, 'input', '.pv-subnet-input', function (e, t) {
      OBOL.store.update(function (eng) { eng.ui = eng.ui || {}; eng.ui.pivotSubnet = t.value.trim(); }, 'pivot-subnet');
      updateCommands();
    });
    U.on(body, 'click', '.pv-port', function (e, t) {
      OBOL.store.update(function (eng) { eng.ui = eng.ui || {}; eng.ui.pivotPort = t.getAttribute('data-port'); }, 'pivot-port');
      draw();
    });
    U.on(body, 'input', '.pv-port-input', function (e, t) {
      OBOL.store.update(function (eng) { eng.ui = eng.ui || {}; eng.ui.pivotPort = t.value.trim(); }, 'pivot-port');
      updateCommands();
    });
    U.on(body, 'click', '.pv-copy', function (e, t) {
      var cmd = t.getAttribute('data-copy') || '';
      var c = pivotCtx();
      if (OBOL.ingest && typeof OBOL.ingest.setLastCopied === 'function') {
        OBOL.ingest.setLastCopied({ command: cmd, actionId: 'pivot-station', target: c.pivotHost || '', source: 'tools:pivot-station' });
      }
      U.copy(cmd, t).then(function (ok) { U.toast(ok ? 'Copied' : 'Copy failed', ok ? '' : 'err'); });
    });
    U.on(body, 'click', '.pv-ingest-btn', function () {
      var ta = body.querySelector('.pv-ingest-text');
      var rc = body.querySelector('.pv-ingest-receipt');
      var txt = ta ? ta.value : '';
      if (!txt || !txt.trim()) { U.toast('Paste terminal output first.', 'err'); return; }
      var c = pivotCtx();
      var runIngest = function () {
        var res = OBOL.ingest.run({
          text: txt,
          command: (OBOL.ingest.getLastCopied && OBOL.ingest.getLastCopied().command) || '',
          actionId: 'pivot-station',
          scope: c.pivotHost ? ('host:' + c.pivotHost) : '',
          source: 'tools:pivot-station'
        });
        var n = (res && res.newFacts) ? res.newFacts.length : 0;
        var summary = n > 0
          ? ('Minted ' + n + ' new fact' + (n === 1 ? '' : 's') + (c.pivotHost ? (' on ' + c.pivotHost) : '') + ': ' + res.newFacts.slice(0, 4).map(function (f) { return f.kind; }).join(', '))
          : 'Output recorded in Evidence (0 net-new facts).';
        if (rc) rc.textContent = summary;
        if (ta) ta.value = '';
        U.toast(summary);
      };
      if (OBOL.ingest && typeof OBOL.ingest.ensureParsers === 'function') {
        OBOL.ingest.ensureParsers().then(runIngest);
      } else if (OBOL.ingest && typeof OBOL.ingest.run === 'function') {
        runIngest();
      }
    });
    U.on(body, 'click', '.pv-dl', function () {
      var c = pivotCtx();
      var fk = factKinds();
      var cur = ((OBOL.store.active() || {}).ui || {}).pivotTransport || 'auto';
      if (cur === 'auto' || !PK.transportById(cur)) {
        if (!c.subnet) { U.toast('Enter or select the internal subnet CIDR first.', 'err'); return; }
        var okAuto = downloadText('obol-pivot-auto.sh', PK.autoKit(c, fk));
        U.toast(okAuto ? 'Auto-pivot script downloaded' : 'Download blocked by the browser', okAuto ? '' : 'err');
        return;
      }
      var needsSubnet = ((PK.transportById(cur) || {}).requires || []).indexOf('SUBNET') >= 0;
      if (needsSubnet && !c.subnet) { U.toast('This tunnel needs the internal subnet. Pick or type a CIDR first.', 'err'); return; }
      var okd = downloadText('obol-pivot-' + cur + '.sh', PK.localKit(cur, c));
      U.toast(okd ? 'Pivot local half downloaded' : 'Download blocked by the browser', okd ? '' : 'err');
    });
  }

  OBOL.pivotStationUI = { card: card, mount: mount, downloadText: downloadText };
})(typeof globalThis !== 'undefined' ? globalThis : this);
