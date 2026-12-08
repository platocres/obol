/*!
 * obol ui - portdrawer.js
 * Slide-out drawer for local port ledger inspection and target firewall posture controls.
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};

  var _isOpen = false;
  var _pendingConfirmPort = '';
  var _lastTriggerEl = null;
  var _syncMsg = '';
  var _wiredGlobal = false;

  function esc(s) {
    if (OBOL.util && OBOL.util.esc) return OBOL.util.esc(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function attr(s) {
    if (OBOL.util && OBOL.util.attr) return OBOL.util.attr(s);
    return esc(s);
  }

  function ic(name) {
    return (OBOL.ic && typeof OBOL.ic === 'function') ? OBOL.ic(name) : '';
  }

  function refreshHostViews() {
    if (OBOL.ctxbar && typeof OBOL.ctxbar.render === 'function') {
      try { OBOL.ctxbar.render(); } catch (_e) {}
    }
    if (OBOL.router && typeof OBOL.router.render === 'function') {
      try { OBOL.router.render(); return; } catch (_e2) {}
    }
    var viewEl = typeof document !== 'undefined' ? document.getElementById('view') : null;
    var hash = (typeof location !== 'undefined' && location.hash) ? location.hash : '';
    if (!viewEl || !OBOL.routes) return;
    var scrollY = (typeof window !== 'undefined') ? window.scrollY : 0;
    try {
      var mountRoute = function (def, ctx) {
        var out = def.render(ctx);
        var host = viewEl;
        if (typeof out === 'string') {
          viewEl.innerHTML = '<div class="route-host">' + out + '</div>';
          host = viewEl.firstElementChild || viewEl;
        }
        if (def.mounted) def.mounted(Object.assign({}, ctx, { mount: host }));
      };
      if (hash.indexOf('#/home') === 0 && OBOL.routes.home) {
        mountRoute(OBOL.routes.home, { name: 'home', args: [], mount: viewEl });
      } else if ((hash === '' || hash === '#/' || hash.indexOf('#/path') === 0) && OBOL.routes.path) {
        mountRoute(OBOL.routes.path, { name: 'path', args: [], mount: viewEl });
      } else if ((hash === '' || hash === '#/') && OBOL.routes.home) {
        mountRoute(OBOL.routes.home, { name: 'home', args: [], mount: viewEl });
      } else if (hash.indexOf('#/targets') === 0 && OBOL.routes.targets) {
        mountRoute(OBOL.routes.targets, { name: 'targets', args: [], mount: viewEl });
      } else if (hash.indexOf('#/target/') === 0 && OBOL.routes.target) {
        var ip = decodeURIComponent(hash.slice('#/target/'.length).split('?')[0]);
        mountRoute(OBOL.routes.target, { name: 'target', args: [ip], ip: ip, mount: viewEl });
      }
      if (typeof window !== 'undefined' && window.scrollTo) window.scrollTo(0, scrollY);
    } catch (_e3) {}
  }

  function buildProbeSnippet(isWin, lhost) {
    var hostStr = lhost || 'LHOST';
    if (isWin) {
      return [
        '443,80,8080,8443,53,4445 | ForEach-Object {',
        ' $t = New-Object Net.Sockets.TcpClient;',
        ' if ($t.BeginConnect("' + hostStr + '", $_, $null, $null).AsyncWaitHandle.WaitOne(700, $false) -and $t.Connected)',
        ' { "OBOL_EGRESS_OPEN:$_"; $t.Close() } else { "OBOL_EGRESS_CLOSED:$_" } }'
      ].join('');
    }
    return [
      'for p in 443 80 8080 8443 53 4445; do',
      ' (timeout 1 bash -c "</dev/tcp/' + hostStr + '/$p") 2>/dev/null',
      ' && echo "OBOL_EGRESS_OPEN:$p" || echo "OBOL_EGRESS_CLOSED:$p"; done'
    ].join('');
  }

  function renderDrawerHtml() {
    var eng = (OBOL.store && OBOL.store.active) ? OBOL.store.active() : null;
    var P = OBOL.ports;
    var pState = (P && eng) ? P.ensure(eng) : { entries: {}, preferInBandGlobal: false, preferInBandByTarget: {} };
    var entries = pState.entries || {};
    var targetIp = String((eng && eng.activeTarget) || (eng && eng.params && eng.params.target) || '').trim();
    var targetFacts = (eng && OBOL.store && OBOL.store.factSetForTarget && targetIp)
      ? OBOL.store.factSetForTarget(targetIp)
      : ((eng && eng.facts) || []);
    var lhost = (eng && eng.params && eng.params.lhost) || (eng && eng.arsenal && eng.arsenal.lhost) || '';

    var quickPorts = (P && P.QUICK_PORTS) ? P.QUICK_PORTS : ['80', '443', '8000', '8080', '8443', '53', '4444', '4445', '1080', '11601'];
    var matrixHtml = quickPorts.map(function (pt) {
      var ent = entries[pt];
      var owner = (P && typeof P.describePortOwner === 'function') ? P.describePortOwner(eng, targetFacts, pt, {}) : null;
      var busy = Boolean(ent && ent.status !== 'free' && ent.status !== 'closed');
      var isLing = Boolean(busy && (ent.reclaimable || (owner && owner.lingering)));
      var prot = Boolean(ent && ent.protected && !isLing);
      var cls = 'pfw-chip' + (prot ? ' is-protected' : (busy ? ' is-busy' : ' is-free')) + (isLing ? ' is-lingering' : '');
      var sub = 'Free';
      if (busy) {
        if (isLing) {
          var shortT = (owner && owner.tool === 'Penelope') ? 'Pen.' : ((owner && owner.tool && owner.tool !== 'Shell Listener') ? owner.tool : '');
          sub = (owner && owner.shortHost) ? (owner.shortHost + (shortT ? (' · ' + shortT) : '')) : 'Lingering';
        } else if (prot) {
          sub = (owner && owner.shortHost) ? (owner.shortHost + ' (Live)') : 'Protected';
        } else {
          sub = (owner && owner.pillTag && owner.pillTag !== 'busy') ? owner.pillTag : (ent.role || 'Busy');
        }
      }
      var chipTitle = (owner && owner.tooltip) ? owner.tooltip : ('Toggle port :' + pt + ' (' + sub + ')');
      return '<button type="button" class="' + cls + '" data-pfw-quick="' + attr(pt) + '" title="' + attr(chipTitle) + '">'
        + '<span class="pfw-chip-p">:' + esc(pt) + '</span>'
        + '<span class="pfw-chip-s">' + esc(sub) + '</span>'
        + '</button>';
    }).join('');

    var activeKeys = Object.keys(entries).filter(function (k) {
      return entries[k] && entries[k].status !== 'free' && entries[k].status !== 'closed';
    }).sort(function (a, b) { return Number(a) - Number(b); });

    var rowsHtml = activeKeys.length ? activeKeys.map(function (pt) {
      var e = entries[pt];
      var owner = (P && typeof P.describePortOwner === 'function') ? P.describePortOwner(eng, targetFacts, pt, {}) : null;
      var isLing = Boolean(e.reclaimable || (owner && owner.lingering));
      var isProt = Boolean(e.protected && !isLing);
      var confirming = (_pendingConfirmPort === pt);
      var badgeCls = isProt ? 'pfw-tag-prot' : ((e.status === 'conflict' || isLing) ? 'pfw-tag-warn' : 'pfw-tag-ok');
      var badgeTxt = isProt ? 'Protected' : (isLing ? 'Lingering (Done)' : (e.status === 'conflict' ? 'Conflict' : (e.servesArsenal ? 'Arsenal HTTP' : 'Active')));
      var rowLbl = e.label || e.owner || e.role || 'Occupied';
      if (isLing) {
        var whoLing = (owner && owner.fullHost) ? owner.fullHost : (e.target || '');
        var tLing = (owner && owner.tool) || 'Shell Listener';
        rowLbl = tLing + (whoLing ? (' -> ' + whoLing) : '') + ' - host completed, safe to close';
      } else if (owner && owner.fullHost && owner.tool && (e.role === 'shell-listener' || e.role === 'Shell Listener')) {
        rowLbl = owner.tool + ' -> ' + owner.fullHost;
      }
      var btnHtml = confirming
        ? '<button type="button" class="btn-sm pfw-btn-confirm" data-pfw-confirm-free="' + attr(pt) + '">Confirm Closed?</button>'
          + '<button type="button" class="btn-sm pfw-btn-cancel" data-pfw-cancel-free="1">Keep</button>'
        : '<button type="button" class="btn-sm pfw-btn-free" data-pfw-free="' + attr(pt) + '">' + (isProt ? 'Release...' : 'Mark Free') + '</button>';
      return '<div class="pfw-row' + (isProt ? ' is-protected' : '') + (isLing ? ' is-lingering' : '') + '">'
        + '<div class="pfw-row-main">'
        + '<span class="pfw-row-port">:' + esc(pt) + '</span>'
        + '<span class="pfw-tag ' + badgeCls + '">' + esc(badgeTxt) + '</span>'
        + '<span class="pfw-row-lbl">' + esc(rowLbl) + '</span>'
        + '</div>'
        + '<div class="pfw-row-act">' + btnHtml + '</div>'
        + '</div>';
    }).join('') : '<div class="pfw-empty">No occupied Kali ports recorded yet. Listeners, HTTP servers, and tunnels register automatically as you work.</div>';

    var fwSum = (P && targetIp) ? P.targetFirewallSummary(targetIp, targetFacts, eng) : { state: 'unknown', label: 'No Active Target Selected', preferInBand: Boolean(pState.preferInBandGlobal), egress: { allowedPorts: null, inboundBlocked: [] } };
    var inBandOn = Boolean(targetIp ? (pState.preferInBandByTarget[targetIp] || pState.preferInBandGlobal || fwSum.preferInBand) : pState.preferInBandGlobal);
    var isWinTarget = false;
    var fArr = Array.isArray(targetFacts) ? targetFacts : (targetFacts && targetFacts.facts) || [];
    for (var fi = 0; fi < fArr.length; fi++) {
      if (fArr[fi] && (fArr[fi].kind === 'foothold.windows' || (fArr[fi].kind === 'host.os_family' && /win/i.test(String((fArr[fi].value || {}).os || (fArr[fi].value || {}).family || ''))))) {
        isWinTarget = true;
        break;
      }
    }
    var probeCmd = buildProbeSnippet(isWinTarget, lhost);
    var ssOneLiner = 'echo "=== OBOL KALI PORTS ==="; ss -tulnp 2>/dev/null || ss -tuln';

    return '<div class="pfw-scrim' + (_isOpen ? ' open' : '') + '" data-pfw-close="1"></div>'
      + '<aside id="portfw-drawer" class="pfw-drawer' + (_isOpen ? ' open' : '') + '" role="dialog" aria-modal="true" aria-label="Ports and Firewall Manager">'
      + '<header class="pfw-head">'
      + '<div class="pfw-title-wrap">' + ic('ports') + '<h2 class="pfw-title">Ports &amp; Firewall</h2></div>'
      + '<button type="button" class="pfw-close" data-pfw-close="1" aria-label="Close Ports and Firewall Drawer">&times;</button>'
      + '</header>'
      + '<div class="pfw-body">'
      + '<section class="pfw-sec">'
      + '<div class="pfw-sec-h"><span class="pfw-sec-t">Quick Port Matrix (Kali)</span><span class="pfw-sec-sub">Click a free port to reserve or an unprotected port to free</span></div>'
      + '<div class="pfw-matrix">' + matrixHtml + '</div>'
      + '</section>'
      + '<section class="pfw-sec">'
      + '<div class="pfw-sec-h"><span class="pfw-sec-t">Active Kali Ledger (' + activeKeys.length + ')</span></div>'
      + '<div class="pfw-rows">' + rowsHtml + '</div>'
      + '<form class="pfw-reserve-form" data-pfw-reserve-form="1">'
      + '<input type="number" min="1" max="65535" name="port" class="pfw-input pfw-input-port" placeholder="Port (e.g. 9001)" aria-label="Port number" required>'
      + '<select name="role" class="pfw-select" aria-label="Port role">'
      + '<option value="manual">Busy / Other</option>'
      + '<option value="shell-listener">Live Shell (Protected)</option>'
      + '<option value="pivot-tunnel">Pivot Relay (Protected)</option>'
      + '<option value="http-staging">Arsenal HTTP Server</option>'
      + '</select>'
      + '<input type="text" name="label" class="pfw-input" placeholder="Note (optional)" aria-label="Port note">'
      + '<button type="submit" class="btn-sm pfw-btn-add">Reserve Port</button>'
      + '</form>'
      + '</section>'
      + '<section class="pfw-sec">'
      + '<div class="pfw-sec-h"><span class="pfw-sec-t">Sync Kali Listeners (Optional)</span>'
      + '<button type="button" class="btn-copy pfw-copy-btn" data-copy="' + attr(ssOneLiner) + '">Copy ss Command</button></div>'
      + '<div class="pfw-sync-wrap">'
      + '<textarea class="pfw-textarea" rows="2" data-pfw-ss-input="1" placeholder="Paste ss -tulnp output here to sync open Kali sockets..."></textarea>'
      + '<button type="button" class="btn-sm pfw-btn-sync" data-pfw-ss-apply="1">Sync Snapshot</button>'
      + '</div>'
      + (_syncMsg ? '<div class="pfw-sync-msg">' + esc(_syncMsg) + '</div>' : '')
      + '</section>'
      + '<section class="pfw-sec">'
      + '<div class="pfw-sec-h"><span class="pfw-sec-t">Target Firewall &amp; Egress' + (targetIp ? ' (' + esc(targetIp) + ')' : '') + '</span></div>'
      + '<div class="pfw-posture-box">'
      + '<div class="pfw-posture-status">' + esc(fwSum.label || 'Outbound Egress Unverified (Assuming Open)') + '</div>'
      + '<div class="pfw-toggle-row">'
      + '<div class="pfw-toggle-copy"><strong>Prefer In-Band Transfer</strong><span>Promote zero-outbound Base64 / SMB / WinRM staging to Method 1</span></div>'
      + '<button type="button" class="pfw-switch' + (inBandOn ? ' on' : '') + '" role="switch" aria-checked="' + (inBandOn ? 'true' : 'false') + '" data-pfw-inband-toggle="1">'
      + '<span class="pfw-switch-knob"></span></button>'
      + '</div>'
      + '<div class="pfw-probe-row">'
      + '<span class="pfw-probe-lbl">' + (isWinTarget ? 'Windows Outbound Probe' : 'Linux Outbound Probe') + '</span>'
      + '<button type="button" class="btn-copy pfw-copy-btn" data-copy="' + attr(probeCmd) + '">Copy Outbound Probe</button>'
      + '</div>'
      + '</div>'
      + '</section>'
      + '</div>'
      + '</aside>';
  }

  function ensureHostNode() {
    if (typeof document === 'undefined' || !document.body) return null;
    var host = document.getElementById('portfw-drawer-root');
    if (!host) {
      host = document.createElement('div');
      host.id = 'portfw-drawer-root';
      document.body.appendChild(host);
    }
    return host;
  }

  function render() {
    var host = ensureHostNode();
    if (!host) return '';
    if (!_isOpen) {
      host.innerHTML = '';
      return '';
    }
    host.innerHTML = renderDrawerHtml();
    return host.innerHTML;
  }

  function open(triggerEl) {
    _lastTriggerEl = triggerEl || (typeof document !== 'undefined' ? document.activeElement : null);
    _isOpen = true;
    _pendingConfirmPort = '';
    render();
    var host = ensureHostNode();
    if (host) {
      var closeBtn = host.querySelector('.pfw-close');
      if (closeBtn && closeBtn.focus) closeBtn.focus();
    }
  }

  function close() {
    if (!_isOpen) return;
    _isOpen = false;
    _pendingConfirmPort = '';
    _syncMsg = '';
    render();
    if (_lastTriggerEl && typeof _lastTriggerEl.focus === 'function') {
      try { _lastTriggerEl.focus(); } catch (_e) {}
    }
  }

  function toggle(triggerEl) {
    if (_isOpen) close();
    else open(triggerEl);
  }

  function wireGlobalEvents() {
    if (_wiredGlobal || typeof document === 'undefined' || !document.addEventListener) return;
    _wiredGlobal = true;

    document.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || typeof t.closest !== 'function') return;

      var openBtn = t.closest('[data-open-portfw-drawer]');
      if (openBtn) {
        ev.preventDefault();
        toggle(openBtn);
        return;
      }

      if (!_isOpen) return;

      var drawerHost = ensureHostNode();
      var copyBtn = (drawerHost && drawerHost.contains(t))
        ? t.closest('.pfw-copy-btn, .btn-copy, [data-copy]')
        : null;
      if (copyBtn) {
        ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        var copyText = copyBtn.getAttribute('data-copy') || '';
        if (copyText && OBOL.util && typeof OBOL.util.copy === 'function') {
          OBOL.util.copy(copyText, copyBtn);
        } else if (OBOL.util && typeof OBOL.util.toast === 'function') {
          OBOL.util.toast('Nothing to copy', 'err');
        }
        return;
      }

      if (t.closest('[data-pfw-close]')) {
        ev.preventDefault();
        close();
        return;
      }

      var quickBtn = t.closest('[data-pfw-quick]');
      if (quickBtn && OBOL.store && OBOL.ports) {
        ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        var qPort = OBOL.ports.cleanPort ? OBOL.ports.cleanPort(quickBtn.getAttribute('data-pfw-quick')) : String(quickBtn.getAttribute('data-pfw-quick') || '').trim();
        var curEng = OBOL.store.active ? OBOL.store.active() : null;
        var curState = (curEng && OBOL.ports) ? OBOL.ports.ensure(curEng) : null;
        var curEntry = (curState && curState.entries && qPort) ? curState.entries[qPort] : null;
        if (curEntry && curEntry.protected && curEntry.status !== 'free' && curEntry.status !== 'closed') {
          _pendingConfirmPort = qPort;
          render();
          return;
        }
        OBOL.store.update(function (e) {
          var ps = OBOL.ports.ensure(e);
          var cur = ps.entries[qPort];
          if (!cur || cur.status === 'free' || cur.status === 'closed') {
            OBOL.ports.reservePort(e, qPort, {
              status: 'reserved',
              role: qPort === '80' || qPort === '8000' ? 'http-staging' : 'manual',
              servesArsenal: qPort === '80',
              label: qPort === '80' ? 'Arsenal HTTP Server' : ('Reserved :' + qPort)
            });
          } else {
            OBOL.ports.markFree(e, qPort, { confirmed: true, force: true });
          }
        }, 'ports');
        render();
        refreshHostViews();
        return;
      }

      var freeBtn = t.closest('[data-pfw-free]');
      if (freeBtn && OBOL.store && OBOL.ports) {
        ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        var fPort = OBOL.ports.cleanPort ? OBOL.ports.cleanPort(freeBtn.getAttribute('data-pfw-free')) : String(freeBtn.getAttribute('data-pfw-free') || '').trim();
        var fEng = OBOL.store.active ? OBOL.store.active() : null;
        var fState = (fEng && OBOL.ports) ? OBOL.ports.ensure(fEng) : null;
        var fEnt = (fState && fState.entries && fPort) ? fState.entries[fPort] : null;
        if (fEnt && fEnt.protected) {
          _pendingConfirmPort = fPort;
          render();
          return;
        }
        OBOL.store.update(function (e) {
          OBOL.ports.markFree(e, fPort, { confirmed: false, force: true });
        }, 'ports');
        render();
        refreshHostViews();
        return;
      }

      var confBtn = t.closest('[data-pfw-confirm-free]');
      if (confBtn && OBOL.store && OBOL.ports) {
        ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        var cPort = OBOL.ports.cleanPort ? OBOL.ports.cleanPort(confBtn.getAttribute('data-pfw-confirm-free')) : String(confBtn.getAttribute('data-pfw-confirm-free') || '').trim();
        _pendingConfirmPort = '';
        if (cPort) {
          OBOL.store.update(function (e) {
            OBOL.ports.markFree(e, cPort, { confirmed: true, force: true });
          }, 'ports');
          if (OBOL.util && typeof OBOL.util.toast === 'function') {
            OBOL.util.toast('Released port :' + cPort);
          }
        }
        render();
        refreshHostViews();
        return;
      }

      if (t.closest('[data-pfw-cancel-free]')) {
        ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        _pendingConfirmPort = '';
        render();
        return;
      }

      var ssBtn = t.closest('[data-pfw-ss-apply]');
      if (ssBtn && OBOL.store && OBOL.ports) {
        ev.preventDefault();
        var host = ensureHostNode();
        var ta = host ? host.querySelector('[data-pfw-ss-input]') : null;
        var rawSs = ta ? String(ta.value || '') : '';
        if (rawSs.trim()) {
          var syncedCount = 0;
          OBOL.store.update(function (e) {
            var r = OBOL.ports.syncFromSsSnapshot(e, rawSs);
            syncedCount = r ? r.synced : 0;
          }, 'ports');
          _syncMsg = 'Synced ' + syncedCount + ' active socket(s) from snapshot.';
          render();
          refreshHostViews();
        }
        return;
      }

      var ibBtn = t.closest('[data-pfw-inband-toggle]');
      if (ibBtn && OBOL.store && OBOL.ports) {
        ev.preventDefault();
        var isChecked = ibBtn.getAttribute('aria-checked') === 'true';
        OBOL.store.update(function (e) {
          var ip = String(e.activeTarget || (e.params && e.params.target) || '').trim();
          OBOL.ports.setPreferInBand(e, !isChecked, ip || '*');
        }, 'ports');
        render();
        refreshHostViews();
      }
    });

    document.addEventListener('submit', function (ev) {
      var form = ev.target && ev.target.closest ? ev.target.closest('[data-pfw-reserve-form]') : null;
      if (!form || !OBOL.store || !OBOL.ports) return;
      ev.preventDefault();
      var pInput = form.querySelector('[name="port"]');
      var rInput = form.querySelector('[name="role"]');
      var lInput = form.querySelector('[name="label"]');
      var portVal = pInput ? pInput.value : '';
      var roleVal = rInput ? rInput.value : 'manual';
      var lblVal = lInput ? String(lInput.value || '').trim() : '';
      if (!portVal) return;
      OBOL.store.update(function (e) {
        var isProt = (roleVal === 'shell-listener' || roleVal === 'pivot-tunnel');
        OBOL.ports.reservePort(e, portVal, {
          status: 'in_use',
          role: roleVal,
          servesArsenal: roleVal === 'http-staging',
          protected: isProt,
          label: lblVal || (roleVal === 'shell-listener' ? 'Live Shell' : (roleVal === 'pivot-tunnel' ? 'Pivot Relay' : (roleVal === 'http-staging' ? 'Arsenal HTTP Server' : ('Reserved :' + portVal))))
        });
      }, 'ports');
      render();
      refreshHostViews();
    });

    document.addEventListener('keydown', function (ev) {
      if (_isOpen && ev.key === 'Escape') {
        ev.preventDefault();
        close();
      }
    });
  }

  wireGlobalEvents();

  OBOL.portDrawer = {
    open: open,
    close: close,
    toggle: toggle,
    render: render,
    renderDrawerHtml: renderDrawerHtml,
    refreshHostViews: refreshHostViews,
    isOpen: function () { return _isOpen; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
