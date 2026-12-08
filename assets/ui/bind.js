/*!
 * obol ui - bind.js - the shared ENGAGEMENT-BINDING bar (reused by Tools and the Library Commands lens).
 *
 * One calm neon-glass band that answers "what will these commands fill with?": the target, the active
 * identity (every credential the ledger and the facts know, masked with hover-reveal), the open ports,
 * and a wordlist. It writes the engagement params the rest of obol already reads, and exposes
 * OBOL.bind.context() in the nested shape the Tool Builder autofill consumes (target.* / context.* /
 * workspace.*). Identity selection is LOCAL by default (it only steers the previews here); "Make
 * Active" is the explicit, engagement-wide pin via OBOL.creds.activate. A manual-fill toggle turns all
 * autofill off so a standalone user supplies every parameter. Presentation only, one store, one filler.
 * House style: no em or en dashes.
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};
  var U = OBOL.util;
  function esc(s) { return U.esc(s); }
  function attr(s) { return U.attr ? U.attr(s) : esc(s); }

  // Kept as the engagement's content-discovery default (feeds the Tools workspace context), but no longer
  // a binding-bar row: {{wordlist}} serves both content discovery and password work, so one global slot was
  // ambiguous. The per-tool dropdowns own the per-tool choice now, and the coach picks a context-appropriate
  // default per move (OBOL.loot), so there is nothing left for a single engagement wordlist to set.
  var DEFAULT_WORDLIST = '/usr/share/seclists/Discovery/Web-Content/raft-small-words.txt';

  // ---- state (per engagement, under eng.ui.bind) ----
  function eng() { try { return OBOL.store.active(); } catch (e) { return null; } }
  function params() { var e = eng(); return (e && e.params) || {}; }
  function state() { var e = eng(); return (e && e.ui && e.ui.bind) || {}; }
  function setState(patch, reason) {
    OBOL.store.update(function (e) { e.ui = e.ui || {}; e.ui.bind = Object.assign({}, e.ui.bind || {}, patch); }, reason || 'bind');
  }
  function setParam(key, val) {
    OBOL.store.update(function (e) {
      e.params = e.params || {};
      e.params[key] = val;
      if (key === 'target') e.activeTarget = val ? String(val).trim() : null;
    }, 'params');
  }
  function isManual() { return !!state().manual; }
  function facts() { try { return OBOL.store.factSet(); } catch (e) { return new OBOL.facts.FactSet([]); } }
  function targetFacts(tgt) {
    try {
      if (tgt && OBOL.store && typeof OBOL.store.factSetForTarget === 'function') {
        return OBOL.store.factSetForTarget(tgt);
      }
    } catch (e) {}
    return facts();
  }

  function cleanPort(val) {
    var n = parseInt(String(val == null ? '' : val).trim(), 10);
    return (!isNaN(n) && n >= 1 && n <= 65535) ? String(n) : '';
  }

  function cleanNtHash(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    if (s.indexOf(':') >= 0) {
      var parts = s.split(':');
      var cand = parts[parts.length - 1].trim();
      if (/^[0-9a-fA-F]{32}$/.test(cand)) return cand;
    }
    return s.replace(/^:+/, '');
  }

  function isExamMode(e) {
    if (!e) return false;
    if (e.examMode === false || (e.params && e.params.examMode === false)) return false;
    if (e.examMode === true || (e.params && e.params.examMode === true)) return true;
    var plat = String(e.platform || (e.profile && typeof e.profile === 'object' ? e.profile.platform : e.profile) || '');
    if (OBOL.profile && typeof OBOL.profile.isExamPlatform === 'function' && OBOL.profile.isExamPlatform(plat)) return true;
    return /oscp/i.test(plat);
  }

  function detectLocalRealm(c, realmOverride) {
    if (realmOverride === 'local') return true;
    if (realmOverride === 'domain') return false;
    if (!c) return false;
    var dom = String(c.domain || '').trim();
    var rlm = String(c.realm || '').trim();
    if (c.local === true || c.accountType === 'local') return true;
    if (dom === '.' || dom.toLowerCase() === 'local' || rlm === '.' || rlm.toLowerCase() === 'local') return true;
    if (/^(?:sam|sam-dump|sam_hash|local)$/i.test(String(c.method || c.via || c.kind || ''))) return true;
    if (!dom && c.targetBinding) return true;
    return false;
  }

  function enrichIdentity(c) {
    if (!c) return null;
    var ov = state().realmOverride || '';
    var isLocal = detectLocalRealm(c, ov);
    var rawDom = String(c.domain || '').trim();
    var cleanDom = (rawDom === '.' || rawDom.toLowerCase() === 'local') ? '' : rawDom;
    var copy = Object.assign({}, c);
    copy.nthash = cleanNtHash(c.nthash || c.hash || '');
    copy.secret = c.secret != null ? String(c.secret) : (c.password != null ? String(c.password) : '');
    copy.realm = isLocal ? 'local' : (cleanDom ? 'domain' : '');
    if (isLocal) copy.domain = cleanDom ? cleanDom : '.';
    return copy;
  }

  // The selected (local) identity, resolved from the stored key against the live credential set.
  function identities() { try { return OBOL.creds.gather(); } catch (e) { return []; } }
  function selectedIdentity() {
    var key = state().identityKey;
    if (!key) return null;
    var list = identities();
    for (var i = 0; i < list.length; i++) { if (OBOL.creds.keyOf(list[i]) === key) return list[i]; }
    return null;
  }
  // The identity actually driving the previews: the local selection if any, else the engagement's
  // active credential (the one in params). Used to autofill a tool's username AND its secret field.
  function effectiveIdentity() {
    if (state().manual) return null;
    var sel = selectedIdentity();
    if (sel) return enrichIdentity(sel);
    var active = ''; try { active = OBOL.creds.activeKey(); } catch (e) {}
    var list = identities();
    if (active) {
      for (var i = 0; i < list.length; i++) { if (OBOL.creds.keyOf(list[i]) === active) return enrichIdentity(list[i]); }
    }
    var p = params();
    if (p.username && (p.password || p.nthash || p.ccache)) {
      for (var j = 0; j < list.length; j++) {
        if (String(list[j].user || '').toLowerCase() === String(p.username).toLowerCase() &&
            ((p.nthash && cleanNtHash(list[j].nthash).toLowerCase() === cleanNtHash(p.nthash).toLowerCase()) ||
             (p.password && list[j].secret === p.password))) {
          return enrichIdentity(list[j]);
        }
      }
      return enrichIdentity({
        user: p.username,
        domain: p.authRealm !== undefined ? p.authRealm : (p.domain || ''),
        secret: p.password || '',
        nthash: p.nthash || '',
        ccache: p.ccache || '',
        accountType: p.accountType || ((p.authRealm === '.' || p.authRealm === 'local') ? 'local' : '')
      });
    }
    return null;
  }

  function resolveDcIp(activeEng, allFacts, tFacts, p, tgtIp) {
    var explicit = String(p.dc_ip || p.dcIp || '').trim();
    if (explicit) return explicit;
    var flist = (allFacts && allFacts.facts) || (activeEng && activeEng.facts) || [];
    for (var i = 0; i < flist.length; i++) {
      var f = flist[i];
      if (!f || (f.state && f.state !== 'supported')) continue;
      var k = f.kind || '', v = f.value || {};
      if (k === 'ad.dc_candidate' || k === 'ad.dc_discovered' || k === 'ad.domain_controller' || k === 'kerberos.kdc') {
        var cand = String(v.ip || v.dcIp || v.dc_ip || v.host || '').trim();
        if (cand) return cand;
        if (f.scope && f.scope.indexOf('host:') === 0 && f.scope !== 'host:target') return f.scope.slice(5);
      }
    }
    // Check if any host in engagement has port 88 (Kerberos) open
    for (var j = 0; j < flist.length; j++) {
      var sf = flist[j];
      if (!sf || (sf.state && sf.state !== 'supported')) continue;
      if ((sf.kind === 'service.open' || sf.kind === 'service.kerberos') && sf.value && Number(sf.value.port) === 88) {
        if (sf.scope && sf.scope.indexOf('host:') === 0 && sf.scope !== 'host:target') return sf.scope.slice(5);
      }
    }
    return tgtIp || '';
  }

  function resolveSubnet(activeEng, allFacts, tFacts, tgtIp) {
    var uiSub = activeEng && activeEng.ui && activeEng.ui.pivotSubnet;
    if (uiSub) return String(uiSub).trim();
    var flist = (tFacts && tFacts.facts) || (allFacts && allFacts.facts) || [];
    for (var i = 0; i < flist.length; i++) {
      var f = flist[i];
      if (!f || (f.state && f.state !== 'supported')) continue;
      var v = f.value || {};
      if ((f.kind === 'network.subnet_candidate' || f.kind === 'pivot.candidate_subnet') && (v.cidr || v.subnet)) return String(v.cidr || v.subnet);
    }
    var m = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/.exec(String(tgtIp || '').trim());
    return m ? (m[1] + '.0/24') : '';
  }

  function resolveWebUrl(p, ti, tgt, tgtIp, tFacts, selPort) {
    var flist = (tFacts && tFacts.facts) || [];
    var hasDnsOrVhost = false;
    var factWebPorts = [];
    var tlsPorts = { '443': 1, '8443': 1, '9443': 1 };
    for (var i = 0; i < flist.length; i++) {
      var f = flist[i];
      if (!f || (f.state && f.state !== 'supported')) continue;
      var k = f.kind || '', v = f.value || {};
      if (/^(?:dns\.|web\.vhost|host\.fqdn)/.test(k)) hasDnsOrVhost = true;
      var pt = cleanPort(v.port);
      if (pt && (/^service\.https$/i.test(k) || (v.ssl || v.tls || /https|ssl|tls/i.test(String(v.service || v.name || ''))))) {
        tlsPorts[pt] = 1;
        if (factWebPorts.indexOf(pt) < 0) factWebPorts.push(pt);
      } else if (pt && (/^service\.http/i.test(k) || /^web\./i.test(k) || /http/i.test(String(v.service || v.name || '')))) {
        if (factWebPorts.indexOf(pt) < 0) factWebPorts.push(pt);
      }
    }
    var openMap = {};
    try {
      (OBOL.command.openPorts(tFacts) || []).forEach(function (n) {
        var cp = cleanPort(n);
        if (cp) openMap[cp] = 1;
      });
    } catch (e) {}
    factWebPorts.forEach(function (wp) { openMap[wp] = 1; });

    // Prefer FQDN/vhost only when it is a dotted name with DNS/vhost backing (or explicit dotted hostname),
    // never a bare unresolved short NetBIOS hostname like "ms02" when tgtIp is available.
    var candHost = String(p.hostname || '').trim();
    var candFqdn = String(ti.fqdn || '').trim();
    var host = '';
    if (candHost && (candHost.indexOf('.') >= 0 || !tgtIp)) {
      host = candHost;
    } else if (candFqdn && candFqdn.indexOf('.') >= 0 && hasDnsOrVhost) {
      host = candFqdn;
    } else {
      host = tgtIp || tgt || candFqdn || candHost || String(ti.hostname || '').trim();
    }
    if (!host) return { url: '', webPort: '', httpPorts: [] };

    var commonWebOrder = ['80', '443', '8080', '8000', '8443', '8081', '8888', '8008', '3000', '5000', '9000'];
    var httpPorts = [];
    commonWebOrder.forEach(function (wp) { if (openMap[wp] && httpPorts.indexOf(wp) < 0) httpPorts.push(wp); });
    factWebPorts.forEach(function (wp) { if (httpPorts.indexOf(wp) < 0) httpPorts.push(wp); });

    var chosenPort = cleanPort(selPort || (!p._stagingHttpPort ? p.http_port : '') || '');
    if (!chosenPort) {
      if (openMap['80']) chosenPort = '80';
      else if (openMap['443']) chosenPort = '443';
      else if (httpPorts.length > 0) chosenPort = httpPorts[0];
    }

    var isHttps = chosenPort ? Boolean(tlsPorts[chosenPort]) : Boolean((openMap['443'] || openMap['8443']) && !openMap['80'] && !openMap['8080'] && !openMap['8000']);
    var scheme = isHttps ? 'https://' : 'http://';
    var omitPort = !chosenPort || (isHttps && chosenPort === '443') || (!isHttps && chosenPort === '80');
    var url = scheme + host + (omitPort ? '' : (':' + chosenPort));
    return { url: url, webPort: chosenPort, httpPorts: httpPorts };
  }

  // ---- the context the Tool Builder autofill reads ----
  // Manual mode returns an empty context (nothing autofills, the operator types every field). Otherwise
  // target/domain/username/port/wordlist flow from the engagement, with the effective identity and OBOL.ports
  // driving all callback, staging, pivot, and authentication fields consistently across Tools and Workbench.
  function context() {
    var activeEng = eng();
    if (state().manual) return { unbound: true, manual: true, target: {}, context: {}, workspace: {} };
    var p = params(), id = effectiveIdentity();
    var tgt = String(p.target || p.rhost || (activeEng && activeEng.activeTarget) || '').trim();
    var tgtIp = String(p.rhost || p.ip || tgt || '').trim();
    var allFacts = facts();
    var tFacts = targetFacts(tgtIp || tgt);
    var ti = {}; try { ti = OBOL.store.targetIdentity && OBOL.store.targetIdentity(tgt) || {}; } catch (e) {}

    var selPort = cleanPort(state().port || '');
    var web = resolveWebUrl(p, ti, tgt, tgtIp, tFacts, selPort);
    var url = web.url;

    // Ports & egress posture via OBOL.ports
    var portsApi = OBOL.ports || null;
    var lpInfo = (portsApi && portsApi.resolveLport)
      ? portsApi.resolveLport(activeEng, tFacts, { target: tgtIp || tgt, paramLport: p.lport })
      : { port: p.lport || '443', needsSudo: true, rotatedFrom: '' };
    var stInfo = (portsApi && portsApi.resolveStagingPort)
      ? portsApi.resolveStagingPort(activeEng, tFacts, { target: tgtIp || tgt, servesArsenal: true })
      : { port: '80', needsSudo: true, reusingActive: false, rotatedFrom: '' };
    var socksPort = (portsApi && portsApi.resolveTunnelPort)
      ? portsApi.resolveTunnelPort(activeEng, 'socks', tFacts, tgtIp || tgt)
      : '1080';
    var ligoloPort = (portsApi && portsApi.resolveTunnelPort)
      ? portsApi.resolveTunnelPort(activeEng, 'ligolo', tFacts, tgtIp || tgt)
      : '11601';
    var chiselPort = (portsApi && portsApi.resolveTunnelPort)
      ? portsApi.resolveTunnelPort(activeEng, 'chisel', tFacts, tgtIp || tgt)
      : '8080';
    var preferInBand = Boolean(portsApi && portsApi.shouldPreferInBand && portsApi.shouldPreferInBand(activeEng, tFacts, tgtIp || tgt));

    // Credential & realm projection
    var idDom = (id && id.domain && id.domain !== '.' && String(id.domain).toLowerCase() !== 'local') ? String(id.domain) : '';
    var paramDom = (p.domain && p.domain !== '.' && String(p.domain).toLowerCase() !== 'local') ? String(p.domain) : '';
    var adDomain = idDom || paramDom || String(ti.domain || '') || '';
    if (!adDomain) {
      var af = (allFacts && allFacts.facts) || [];
      for (var di = 0; di < af.length; di++) {
        var df = af[di];
        if (df && (!df.state || df.state === 'supported') && (df.kind === 'ad.domain' || df.kind === 'ad.domain_known' || df.kind === 'host.domain' || df.kind === 'domain.info') && df.value && (df.value.domain || df.value.name)) {
          adDomain = String(df.value.domain || df.value.name);
          break;
        }
      }
    }
    var realm = id ? (id.realm || (adDomain ? 'domain' : '')) : (state().realmOverride || (adDomain ? 'domain' : ''));
    var isLocal = realm === 'local';
    var dom = isLocal ? '' : adDomain;

    var sec = id ? (id.secret || '') : (p.password || '');
    var nth = id ? cleanNtHash(id.nthash || '') : cleanNtHash(p.nthash || '');
    var ccache = (id && (id.ccache || id.ticket)) || p.ccache || '';
    if (!ccache) {
      var kfList = (tFacts && tFacts.facts) || (allFacts && allFacts.facts) || [];
      for (var ki = 0; ki < kfList.length; ki++) {
        var kf = kfList[ki];
        if (kf && (!kf.state || kf.state === 'supported') && /^kerberos\.(?:ticket|ccache)$/.test(kf.kind || '') && kf.value) {
          ccache = String(kf.value.path || kf.value.ccache || kf.value.file || '');
          if (ccache) break;
        }
      }
    }
    var hasPassword = Boolean(sec);
    var hasNtHash = Boolean(nth);
    var hasKerberos = Boolean(ccache || (id && /^kerb/i.test(String(id.type || id.secretType || ''))));
    var authType = (hasNtHash && !hasPassword) ? 'ntlm' : ((hasKerberos && !hasPassword && !hasNtHash) ? 'kerberos' : (hasPassword ? 'password' : ''));

    var dcIp = resolveDcIp(activeEng, allFacts, tFacts, p, tgtIp);
    var subnet = resolveSubnet(activeEng, allFacts, tFacts, tgtIp);
    var examMode = isExamMode(activeEng);
    var isUnbound = Boolean(!activeEng || (!tgt && !p.lhost && !id && !(activeEng.targets && activeEng.targets.length)));

    return {
      unbound: isUnbound,
      examMode: examMode,
      target: {
        value: tgt,
        ip: tgtIp,
        hostname: p.hostname || ti.fqdn || ti.hostname || '',
        fqdn: ti.fqdn || '',
        url: url,
        fuzzurl: url ? (url + '/FUZZ') : '',
        httpPort: web.webPort || '',
        httpPorts: web.httpPorts || [],
        subnet: subnet
      },
      context: {
        domain: dom,
        adDomain: adDomain,
        baseDn: adDomain ? ('DC=' + adDomain.split('.').join(',DC=')) : '',
        dcIp: dcIp,
        subnet: subnet,
        username: (id && id.user) || p.username || '',
        secret: sec,
        password: sec,
        nthash: nth,
        ccache: ccache,
        authType: authType,
        realm: realm,
        hasPassword: hasPassword,
        hasNtHash: hasNtHash,
        hasKerberos: hasKerberos,
        port: selPort || '',
        lhost: p.lhost || '',
        lport: lpInfo.port || '443',
        lportRotatedFrom: lpInfo.rotatedFrom || '',
        lportNeedsSudo: Boolean(lpInfo.needsSudo),
        httpPort: stInfo.port || '80',
        httpPortNeedsSudo: Boolean(stInfo.needsSudo),
        httpPortReusing: Boolean(stInfo.reusingActive),
        socksPort: socksPort || '1080',
        ligoloPort: ligoloPort || '11601',
        chiselPort: chiselPort || '8080',
        preferInBand: preferInBand,
        examMode: examMode
      },
      workspace: {
        wordlist: state().wordlist || p.wordlist || DEFAULT_WORDLIST,
        outputDir: p.outputDir || 'loot',
        hashfile: p.hashfile || 'hashes.txt',
        arsenalDir: '~/.obol/arsenal/www',
        proxychainsConf: '~/.obol/proxychains.conf'
      }
    };
  }

  // ---- render ----
  function chip(txt, dataAttrs, cls) { return '<button type="button" class="bind-chip' + (cls ? ' ' + cls : '') + '"' + (dataAttrs || '') + '>' + esc(txt) + '</button>'; }

  function identityRow() {
    var list = identities();
    var selKey = state().identityKey;
    var activeKey = ''; try { activeKey = OBOL.creds.activeKey(); } catch (e) {}
    if (!list.length) {
      return '<div class="bind-row"><span class="bind-lab">Identity</span>'
        + '<span class="bind-note">No credentials yet. Prove one from Evidence, or add one in the sidebar, and it appears here.</span></div>';
    }
    var chips = list.map(function (c) {
      var k = OBOL.creds.keyOf(c);
      var on = k === selKey || (!selKey && k === activeKey);
      var isKerb = Boolean(c.ccache || c.ticket || /^kerb/i.test(String(c.type || c.secretType || '')));
      var tcls = c.type === 'NT' ? 'bt-nt' : (isKerb ? 'bt-ot' : (c.type === 'OT' ? 'bt-ot' : 'bt-pw'));
      var tLabel = c.type === 'NT' ? 'hash' : (isKerb ? 'kerberos' : (c.type === 'OT' ? 'secret' : 'pw'));
      var isLoc = detectLocalRealm(c, '');
      var who = (isLoc ? '.\\' : (c.domain ? c.domain + '\\' : '')) + c.user;
      return '<button type="button" class="bind-id' + (on ? ' on' : '') + '" data-id-key="' + attr(k) + '"'
        + ' aria-pressed="' + (on ? 'true' : 'false') + '" title="Use ' + attr(who) + ' in these commands">'
        + '<span class="bind-id-who">' + esc(who) + '</span>'
        + '<span class="bind-id-type ' + tcls + '">' + esc(tLabel) + '</span>'
        + (k === activeKey ? '<span class="bind-id-act" title="Active engagement-wide">active</span>' : '')
        + '</button>';
    }).join('');
    var eff = effectiveIdentity();
    var realmToggle = '';
    if (eff) {
      var curRealm = eff.realm || 'domain';
      realmToggle = '<span class="bind-realm-group" role="group" aria-label="Authentication realm">'
        + '<button type="button" class="bind-chip bind-realm' + (curRealm !== 'local' ? ' on' : '') + '" data-realm="domain" title="Domain authentication">Domain</button>'
        + '<button type="button" class="bind-chip bind-realm' + (curRealm === 'local' ? ' on' : '') + '" data-realm="local" title="Local SAM authentication (--local-auth / .\\user)">Local (--local-auth)</button>'
        + '</span>';
    }
    var sel = selectedIdentity();
    var secretBox = '';
    if (sel) {
      var secret = sel.secret || sel.nthash || '';
      secretBox = '<div class="bind-secret br-id">'
        + '<span class="bind-lab">Secret</span>'
        + (secret
          ? '<code class="bind-mask" data-secret="' + attr(secret) + '" title="Hover to reveal">' + esc('*'.repeat(Math.min(12, secret.length))) + '</code>'
            + '<button type="button" class="bind-chip bind-reveal">Reveal</button>'
            + '<button type="button" class="bind-chip bind-copy-secret" data-copy="' + attr(secret) + '">Copy</button>'
          : '<span class="bind-note">No secret stored for this identity.</span>')
        + (OBOL.creds.keyOf(sel) !== activeKey ? '<button type="button" class="bind-chip bind-makeactive">Make Active</button>' : '<span class="bind-note">This identity is active engagement-wide.</span>')
        + '</div>';
    }
    return '<div class="bind-row br-id"><span class="bind-lab">Identity</span><div class="bind-ids">' + chips + realmToggle + '</div></div>' + secretBox;
  }

  function portsRow(tgt) {
    var open = [];
    try { open = OBOL.command.openPorts(targetFacts(tgt)) || []; } catch (e) {}
    if (!open.length) return '';
    var cur = String(state().port || '');
    var chips = open.map(function (p) {
      return '<button type="button" class="bind-chip bind-port' + (String(p) === cur ? ' on' : '') + '" data-port="' + attr(p) + '">' + esc(p) + '</button>';
    }).join('');
    return '<div class="bind-row br-ports"><span class="bind-lab">Open Ports</span><div class="bind-chips">' + chips
      + (cur ? '<button type="button" class="bind-chip bind-port-clear">clear</button>' : '') + '</div></div>';
  }

  // render(opts) -> the band HTML. opts.compact shrinks it for the Library/Workbench lens bar.
  function render(opts) {
    opts = opts || {};
    var activeEng = eng(), p = params(), st = state();
    var tgt = String(p.target || p.rhost || (activeEng && activeEng.activeTarget) || '').trim();
    var manual = !!st.manual;
    var ctx = context();
    var c = ctx.context || {};
    var unboundBadge = (manual || ctx.unbound)
      ? ' <span class="tb-badge tb-badge-unbound" title="No active target/engagement bound; displaying RFC 5737 preview placeholders">Unbound Example Preview</span>'
      : '';
    var portPills = '';
    if (!manual && !ctx.unbound) {
      portPills = ' <span class="tb-badge" title="Resolved callback LPORT via OBOL.ports">LPORT :' + esc(c.lport || '443') + (c.lportRotatedFrom ? ' (rot :' + esc(c.lportRotatedFrom) + ')' : '') + '</span>'
        + ' <span class="tb-badge" title="Resolved HTTP staging port via OBOL.ports">HTTP :' + esc(c.httpPort || '80') + '</span>'
        + (c.preferInBand ? ' <span class="tb-badge tb-badge-warn" title="Outbound TCP egress blocked on target">In-Band (Zero Outbound)</span>' : '')
        + (ctx.examMode ? ' <span class="tb-badge" title="OSCP+ Exam Mode active">OSCP+ Guard</span>' : '');
    }
    var head = '<div class="bind-head"><span class="bind-title">Engagement Binding' + unboundBadge + portPills + '</span>'
      + '<div class="bind-mode" role="group" aria-label="Fill mode">'
      + '<button type="button" class="bind-modebtn' + (manual ? '' : ' on') + '" data-manual="0" aria-pressed="' + (manual ? 'false' : 'true') + '">Autofill</button>'
      + '<button type="button" class="bind-modebtn' + (manual ? ' on' : '') + '" data-manual="1" aria-pressed="' + (manual ? 'true' : 'false') + '">Manual Fill</button>'
      + '</div></div>'
      + '<p class="bind-modehint">' + (manual ? 'Manual: autofill is paused, you type every parameter.' : 'Autofill: commands fill from this engagement. Switch to Manual to type everything yourself.') + '</p>';
    var targetRow = '<div class="bind-row br-target"><span class="bind-lab">Target</span>'
      + '<input type="text" class="bind-target" value="' + attr(tgt) + '" placeholder="10.10.10.10 or host.domain" autocomplete="off" spellcheck="false"' + (manual ? ' disabled' : '') + '></div>';
    var body = manual ? '' : (targetRow + identityRow() + portsRow(tgt));
    return '<section class="bind' + (opts.compact ? ' bind-compact' : '') + ' cv-shead cv-sh-teal">' + head + body + '</section>';
  }

  // ---- mount ----
  // mount(el, opts): wire delegated handlers on the band's container. opts.onChange() fires after any
  // binding change so the host can re-render its command previews. The band re-renders itself in place.
  function mount(el, opts) {
    if (typeof opts === 'function') opts = { onChange: opts };
    opts = opts || {};
    if (!el) return;
    function changed() { try { el.innerHTML = render(opts); } catch (e) {} if (opts.onChange) try { opts.onChange(); } catch (e) {} }

    U.on(el, 'click', '.bind-modebtn', function (e, t) { setState({ manual: t.getAttribute('data-manual') === '1' }, 'bind-manual'); changed(); });
    U.on(el, 'input', '.bind-target', function (e, t) { setParam('target', t.value.trim()); if (opts.onChange) opts.onChange(); });
    U.on(el, 'change', '.bind-target', function (e, t) { setParam('target', t.value.trim()); changed(); });
    U.on(el, 'click', '.bind-id', function (e, t) {
      var key = t.getAttribute('data-id-key');
      setState({ identityKey: state().identityKey === key ? '' : key, realmOverride: '' }, 'bind-id'); changed();
    });
    U.on(el, 'click', '.bind-realm', function (e, t) {
      var r = t.getAttribute('data-realm') || '';
      setState({ realmOverride: state().realmOverride === r ? '' : r }, 'bind-realm'); changed();
    });
    U.on(el, 'click', '.bind-makeactive', function () { var id = selectedIdentity(); if (id) OBOL.creds.activate(id); changed(); });
    U.on(el, 'click', '.bind-reveal', function (e, t) {
      var mask = el.querySelector('.bind-mask'); if (!mask) return;
      var showing = mask.getAttribute('data-shown') === '1';
      mask.textContent = showing ? '*'.repeat(Math.min(12, (mask.getAttribute('data-secret') || '').length)) : (mask.getAttribute('data-secret') || '');
      mask.setAttribute('data-shown', showing ? '0' : '1');
      t.textContent = showing ? 'Reveal' : 'Hide';
    });
    U.on(el, 'click', '.bind-copy-secret', function (e, t) { U.copy(t.getAttribute('data-copy'), t).then(function (ok) { U.toast(ok ? 'Secret copied' : 'Copy failed', ok ? '' : 'err'); }); });
    U.on(el, 'click', '.bind-port', function (e, t) { setState({ port: t.getAttribute('data-port') }, 'bind-port'); changed(); });
    U.on(el, 'click', '.bind-port-clear', function () { setState({ port: '' }, 'bind-port'); changed(); });
  }

  OBOL.bind = { render: render, mount: mount, context: context, state: state, isManual: isManual, selectedIdentity: selectedIdentity, effectiveIdentity: effectiveIdentity, DEFAULT_WORDLIST: DEFAULT_WORDLIST };
})(typeof globalThis !== 'undefined' ? globalThis : this);
