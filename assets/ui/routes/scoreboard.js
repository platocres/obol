/*!
 * obol ui - routes/scoreboard.js - flag / objective scoreboard with OSCP-style scoring.
 * Per-target local/root flag slots (from captured-flag facts), plus the profile's points model
 * (points per slot, pass threshold, and the OSCP AD-set all-or-nothing block). Honest: a slot is
 * "captured" only when a flag fact was recorded; proof-required platforms show the requirement.
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};
  var U = OBOL.util;
  function esc(s) { return U.esc(s); }

  function slotState(facts, slot) {
    if (slot === 'local') return facts.has('objective.local_flag') || facts.has('objective.flag');
    if (slot === 'root') return facts.has('objective.root_flag');
    return facts.has('objective.flag');
  }
  function slotSweptEmpty(facts, slot) {
    if (!facts || typeof facts.has !== 'function') return false;
    if (slot === 'local') {
      return !slotState(facts, 'local') && (facts.has('host.user_flag_sweep_empty') || facts.has('host.system_flag_sweep_complete'));
    }
    if (slot === 'root') {
      return !slotState(facts, 'root') && (facts.has('host.system_flag_sweep_complete') || facts.has('host.root_flag_sweep_complete'));
    }
    return false;
  }
  function resolveHostname(h, facts) {
    if (h && h.hostname) return String(h.hostname);
    var ip = h && (h.ip || h.id);
    if (ip && OBOL.store && typeof OBOL.store.targetIdentity === 'function') {
      var idn = OBOL.store.targetIdentity(ip);
      if (idn && idn.hostname) return String(idn.hostname);
    }
    if (facts && typeof facts.values === 'function') {
      var hv = facts.values('host.hostname') || [];
      for (var i = 0; i < hv.length; i++) {
        var name = hv[i] && (hv[i].hostname || hv[i].name || hv[i].value);
        if (name) return String(name);
      }
    }
    return '';
  }
  function renderTargetCells(h, hostLabel, inAd) {
    var ip = (h && (h.ip || h.id)) || '';
    var hostCell = hostLabel
      ? '<span class="score-host-name">' + esc(hostLabel) + '</span>'
      : '<span class="score-host-empty">-</span>';
    if (inAd) hostCell += ' <span class="pill">AD Set</span>';
    return '<td class="score-col-ip"><a class="score-ip-link" href="#/target/' + esc(ip) + '">' + esc(ip) + '</a></td>'
      + '<td class="score-col-host">' + hostCell + '</td>';
  }
  // The captured flag's actual value (hash), so the scoreboard shows the real token, copy-pasteable,
  // not just a "captured" pill. Returns '' when the slot was located but never read on-host.
  function slotFlag(facts, slot) {
    var kinds = slot === 'local' ? ['objective.local_flag', 'objective.flag'] : (slot === 'root' ? ['objective.root_flag'] : ['objective.flag']);
    for (var i = 0; i < kinds.length; i++) {
      var vs = facts.values(kinds[i]) || [];
      for (var j = 0; j < vs.length; j++) { if (vs[j] && vs[j].flag) return String(vs[j].flag); }
    }
    return '';
  }
  function flagCell(hash, got, label, sweptEmpty, ip, isWin) {
    if (got && hash) {
      return '<span class="score-flag got">' + OBOL.ic('flag') + ' <code class="score-flag-h" data-copy="' + U.attr(hash) + '" title="Click to copy">' + esc(hash) + '</code></span>';
    }
    if (got) return '<span class="score-chip got">' + OBOL.ic('flag') + ' ' + esc(label) + ' <span class="score-flag-note">read on host</span></span>';
    if (sweptEmpty) {
      var slotFile = label === 'root' ? 'proof.txt / root.txt' : 'local.txt / user.txt';
      return '<span class="score-chip swept" title="Flag sweep completed with no ' + esc(slotFile) + ' present on this host">' + OBOL.ic('check') + ' N/A - Swept</span>';
    }
    return '<button type="button" class="score-chip miss score-open-flag" data-open-flag-host="' + esc(ip || '') + '" data-open-flag-slot="' + esc(label) + '" title="' + U.attr('Open Cockpit on ' + (ip || 'target') + ' to capture ' + label + ' flag') + '">Pending: ' + esc(label) + ' -&gt;</button>';
  }

  function render() {
    var eng = OBOL.store.active();
    var hosts = eng.targets || [];
    var proof = OBOL.profile.resolveProofConfig(eng.profile);
    var pts = proof.points || { local: 10, root: 10, flag: 10 };
    var adSet = (proof.ad_set || []).map(function (h) { return h.toLowerCase(); });

    if (proof.no_flags) {
      var objRows = hosts.map(function (h) {
        var f = OBOL.store.factSetForTarget(h.ip);
        var hostLabel = resolveHostname(h, f);
        var fh = f.has('foothold.windows') || f.has('foothold.linux') || f.has('access.shell') || f.has('winrm.authenticated') || f.has('foothold.webshell');
        var adm = f.has('access.system') || f.has('access.admin') || f.has('access.root');
        var dom = f.has('loot.ntds') || f.has('ad.domain_admin') || f.has('ad.domain_control');
        var cell = function (ok, lbl) {
          return ok ? '<span class="score-chip got">' + OBOL.ic('check') + ' ' + esc(lbl) + '</span>'
                    : '<span class="score-chip miss">Pending</span>';
        };
        return '<tr>' + renderTargetCells(h, hostLabel, false)
          + '<td>' + cell(fh || adm, 'Foothold') + '</td>'
          + '<td>' + cell(adm, 'Admin / Root') + '</td>'
          + '<td>' + (f.has('ad.dc_candidate') || dom ? cell(dom, 'Domain Admin / NTDS') : '<span class="score-chip swept">N/A</span>') + '</td></tr>';
      }).join('');
      return '<section class="score-route"><h1 class="route-h1">Objectives &amp; Compromise Matrix</h1>'
        + '<p class="route-sub">' + (proof.platform_name ? esc(proof.platform_name) + ' · ' : '') + 'This engagement profile does not use local.txt / proof.txt flags. Progress is tracked by host compromise, privilege escalation, and domain takeover.'
        + '</p>'
        + (hosts.length ? '<table class="score-table"><thead><tr><th>IP Address</th><th>Hostname</th><th>Initial Access</th><th>Admin / Root</th><th>Domain Objective</th></tr></thead><tbody>' + objRows + '</tbody></table>'
          : '<div class="coach-empty">No targets yet, launch an engagement.</div>')
        + (proof.points_note ? '<p class="route-sub score-note">' + esc(proof.points_note) + '</p>' : '')
        + '</section>';
    }

    var total = 0, flagCount = 0, sweptCount = 0, pendingCount = 0, rootedMap = {};
    if (!adSet.length && proof.ad_set_points > 0 && hosts.length >= 3) {
      var autoAd = hosts.filter(function (h) {
        var f = OBOL.store.factSetForTarget(h.ip);
        var mt = String(h.role || h.machine_type || '').toLowerCase();
        return mt === 'dc' || mt === 'member' || mt === 'workstation' || f.has('ad.dc_candidate') || f.has('ad.domain_controller') || f.has('ad.domain') || f.has('domain.joined');
      });
      if (autoAd.length >= 3) adSet = autoAd.map(function (h) { return String(h.ip || '').toLowerCase(); }).filter(Boolean);
    }
    var adHosts = [];
    var rows = hosts.map(function (h) {
      var f = OBOL.store.factSetForTarget(h.ip);
      var hostLabel = resolveHostname(h, f);
      var local = slotState(f, 'local'), rooted = slotState(f, 'root');
      var localSwept = slotSweptEmpty(f, 'local'), rootSwept = slotSweptEmpty(f, 'root');
      var adAdminSwept = (f.has('access.system') || f.has('access.admin') || f.has('access.root')) && rootSwept;
      if (local) flagCount++;
      else if (localSwept) sweptCount++;
      else pendingCount++;
      if (rooted) flagCount++;
      else if (rootSwept) sweptCount++;
      else pendingCount++;
      var inAd = adSet.indexOf(String(h.ip).toLowerCase()) >= 0 || (hostLabel && adSet.indexOf(hostLabel.toLowerCase()) >= 0);
      if (inAd) adHosts.push(Object.assign({}, h, { hostname: hostLabel || h.hostname }));
      if (rooted || adAdminSwept) {
        if (h.ip) rootedMap[String(h.ip).toLowerCase()] = true;
        if (hostLabel) rootedMap[hostLabel.toLowerCase()] = true;
      }
      if (!inAd) { if (local) total += pts.local || 10; if (rooted) total += pts.root || 10; }
      var isWin = !!(f.has('os.windows') || f.has('foothold.windows') || f.has('smb.reachable') || f.has('winrm.authenticated') || f.has('ad.dc_candidate') || f.has('port:445') || f.has('port:5985'));
      return '<tr' + (inAd ? ' class="ad-row"' : '') + '>'
        + renderTargetCells(h, hostLabel, inAd)
        + '<td>' + flagCell(slotFlag(f, 'local'), local, 'local', localSwept, h.ip, isWin) + '</td>'
        + '<td>' + flagCell(slotFlag(f, 'root'), rooted, 'root', rootSwept, h.ip, isWin) + '</td></tr>';
    }).join('');

    var summaryHtml = hosts.length
      ? '<div class="score-summary-bar" role="status" aria-label="Flag slot summary">'
        + '<span class="score-sum-pill got">' + OBOL.ic('flag') + ' <strong>' + flagCount + '</strong> Captured</span>'
        + (sweptCount > 0 ? '<span class="score-sum-pill swept">' + OBOL.ic('check') + ' <strong>' + sweptCount + '</strong> N/A - Swept</span>' : '')
        + '<span class="score-sum-pill miss"><strong>' + pendingCount + '</strong> Pending</span>'
        + '</div>'
      : '';

    var oscpMode = ((eng.profile && eng.profile.oscpScoringMode) || proof.oscpScoringMode || 'oscp_plus');
    var adScoreRes = (adSet.length && OBOL.profile && typeof OBOL.profile.computeOscpAdScore === 'function')
      ? OBOL.profile.computeOscpAdScore(adHosts, rootedMap, {
          mode: oscpMode,
          adSet: adSet,
          maxPoints: proof.ad_set_points || 40,
          getFacts: function (h) { return OBOL.store.factSetForTarget(h.ip); }
        })
      : { mode: oscpMode, points: (adSet.length >= 3 && adSet.every(function (ip) { return !!rootedMap[ip]; })) ? (proof.ad_set_points || 0) : 0 };
    var adPoints = adScoreRes.points || 0;
    total += adPoints;
    var threshold = proof.pass_threshold || 0;
    var passing = threshold ? total >= threshold : null;

    var exam = OBOL.profile.isExamPlatform((eng.profile || {}).platform);
    var isOscp = OBOL.profile.normalizePlatform((eng.profile || {}).platform) === 'oscp';
    var isCpts = ((eng.profile || {}).platform === 'cpts');
    var modeToggleHtml = isOscp
      ? '<label class="score-mode-toggle" style="margin-left:12px;font-size:12px;font-weight:normal;">Scoring: '
        + '<select data-oscp-scoring-mode aria-label="OSCP AD scoring mode">'
        + '<option value="oscp_plus"' + (oscpMode !== 'legacy_all_or_nothing' ? ' selected' : '') + '>OSCP+ Progressive (10 + 10 + 20 = 40)</option>'
        + '<option value="legacy_all_or_nothing"' + (oscpMode === 'legacy_all_or_nothing' ? ' selected' : '') + '>Legacy All-or-Nothing (40)</option>'
        + '</select></label>'
      : '';
    var scoreLine = !exam ? ''
      : threshold
        ? '<div class="score-total ' + (passing ? 'pass' : 'fail') + '"><span class="score-n">' + total + '</span> / ' + threshold + (isCpts ? ' flags to pass' : ' to pass') + (passing ? ' · passing ✓' : '') + modeToggleHtml + '</div>'
        : '<div class="score-total"><span class="score-n">' + total + '</span> points captured' + modeToggleHtml + '</div>';

    var pfHtml = '';
    if (OBOL.report && typeof OBOL.report.buildContext === 'function' && typeof OBOL.report.preflightCheck === 'function') {
      try {
        var repCtx = OBOL.report.buildContext({
          facts: OBOL.store.factSet(),
          targets: (hosts || []).map(function (t) { return Object.assign({}, t, { host: t.host || t.ip }); }),
          activities: eng.activities || [],
          params: eng.params || {},
          profile: eng.profile || {},
        });
        var pf = OBOL.report.preflightCheck(repCtx);
        if (pf && pf.warnings && pf.warnings.length > 0) {
          pfHtml = '<div class="score-preflight warn">Pre-Flight: ' + pf.warnings.length + ' report readiness warning' + (pf.warnings.length === 1 ? '' : 's') + ' (<a href="#/report">view report</a>)</div>';
        } else if (pf && repCtx.proofs && repCtx.proofs.length > 0) {
          pfHtml = '<div class="score-preflight clean">Pre-Flight Clean: all captured flags have proof context and reproduction chains</div>';
        }
      } catch (e) {}
    }

    return '<section class="score-route"><h1 class="route-h1">Flags</h1>'
      + '<p class="route-sub">' + (proof.platform_name ? esc(proof.platform_name) + ' · ' : '') + 'Captured flags per target. Click a flag to copy its value.'
      + (proof.required ? ' This platform requires a compliant proof screenshot (flag + host-identity in one frame) for each slot, capture it in your report.' : '')
      + (adSet.length ? (oscpMode === 'legacy_all_or_nothing'
          ? ' The AD set (' + esc(adSet.join(', ')) + ') scores all-or-nothing (' + (proof.ad_set_points || 40) + ').'
          : ' The AD set (' + esc(adSet.join(', ')) + ') scores progressively (' + adPoints + ' / ' + (proof.ad_set_points || 40) + ' pts: 10 + 10 + 20 DC).') : '')
      + '</p>'
      + scoreLine
      + summaryHtml
      + pfHtml
      + (hosts.length ? '<table class="score-table"><thead><tr><th>IP Address</th><th>Hostname</th><th>Local</th><th>Root</th></tr></thead><tbody>' + rows + '</tbody></table>'
        : '<div class="coach-empty">No targets yet, launch an engagement.</div>')
      + (proof.points_note ? '<p class="route-sub score-note">' + esc(proof.points_note) + '</p>' : '')
      + '</section>';
  }

  function mounted(ctx) {
    U.on(ctx.mount, 'click', '[data-copy]', function (e, t) {
      U.copy(t.getAttribute('data-copy'), t).then(function (ok) { U.toast(ok ? 'Flag copied' : 'Copy failed', ok ? '' : 'err'); });
    });
    U.on(ctx.mount, 'change', '[data-oscp-scoring-mode]', function (e, t) {
      var val = t.value === 'legacy_all_or_nothing' ? 'legacy_all_or_nothing' : 'oscp_plus';
      OBOL.store.update(function (eng) {
        eng.profile = eng.profile || {};
        eng.profile.oscpScoringMode = val;
      }, 'profile');
      if (OBOL.router && OBOL.router.render) OBOL.router.render();
    });
    U.on(ctx.mount, 'click', '[data-open-flag-host]', function (e, t) {
      var ip = t.getAttribute('data-open-flag-host') || '';
      if (!ip) return;
      OBOL.store.update(function (eng) {
        if (eng && eng.checklist && typeof eng.checklist === 'object') {
          ['flag-hunt-windows', 'flag-hunt-linux', 'flag-hunt-root-windows', 'flag-hunt-root-linux'].forEach(function (fid) {
            var ck = (typeof OBOL.store.checklistKey === 'function')
              ? OBOL.store.checklistKey(fid, ip)
              : JSON.stringify([ip, fid]);
            if (eng.checklist[ck] === 'done') delete eng.checklist[ck];
          });
        }
      }, 'ui');
      if (OBOL.store.setActiveTarget) OBOL.store.setActiveTarget(ip);
      if (OBOL.router && typeof OBOL.router.go === 'function') OBOL.router.go('path');
      else if (typeof window !== 'undefined') window.location.hash = '#/path';
    });
  }

  OBOL.routes = OBOL.routes || {};
  OBOL.routes.scoreboard = { render: render, mounted: mounted };
})(typeof globalThis !== 'undefined' ? globalThis : this);
