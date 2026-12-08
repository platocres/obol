/*!
 * obol engine - cloud-bridge.js
 * Connects the Public Static Web UI to the Private Cloudflare Worker Engine (`/api/engine`).
 * Keeps the Ingest/Parsers, 7-Tier Hypergraph Ranker, and Report/Narrative engines
 * strictly on the server while preserving 100% synchronous + asynchronous UI compatibility.
 */
(function (root) {
  "use strict";
  var OBOL = root.OBOL = root.OBOL || {};

  // Configurable Worker URL: uses "/api/engine" on obol.platocres.workers.dev, or full Worker URL from GitHub Pages / localhost.
  function getWorkerUrl() {
    if (root && root.OBOL_WORKER_URL) return root.OBOL_WORKER_URL;
    if (root && root.location && root.location.hostname === "obol.platocres.workers.dev") return "/api/engine";
    return "https://obol.platocres.workers.dev/api/engine";
  }

  // Fast FNV-1a string fingerprint for in-memory LRU caching
  function hashStr(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h.toString(36);
  }

  var _cache = Object.create(null);
  var _cacheKeys = [];
  var MAX_CACHE = 96;
  function cacheGet(k) { return _cache[k]; }
  function cacheSet(k, v) {
    if (!(k in _cache)) {
      if (_cacheKeys.length >= MAX_CACHE) {
        var oldest = _cacheKeys.shift();
        delete _cache[oldest];
      }
      _cacheKeys.push(k);
    }
    _cache[k] = v;
    return v;
  }

  // Call the Cloudflare Worker (uses direct handler in local Node tests or synchronous XHR in browser)
  function callWorker(payload, cacheKey) {
    if (cacheKey && cacheGet(cacheKey) !== undefined) {
      return cacheGet(cacheKey);
    }
    var resObj = null;
    if (typeof OBOL._localCloudWorkerHandler === "function") {
      resObj = OBOL._localCloudWorkerHandler(JSON.parse(JSON.stringify(payload)));
    } else if (typeof XMLHttpRequest !== "undefined") {
      var xhr = new XMLHttpRequest();
      xhr.open("POST", getWorkerUrl(), false);
      xhr.setRequestHeader("Content-Type", "application/json");
      xhr.send(JSON.stringify(payload));
      if (xhr.status >= 200 && xhr.status < 300) {
        resObj = JSON.parse(xhr.responseText);
      } else {
        throw new Error("OBOL Cloud Engine HTTP " + xhr.status);
      }
    } else {
      throw new Error("No OBOL Cloud Engine transport available");
    }
    if (cacheKey && resObj && !resObj.error) {
      cacheSet(cacheKey, resObj);
    }
    return resObj;
  }

  function serializeEngSnapshot(eng) {
    if (!eng) eng = (OBOL.store && OBOL.store.active && OBOL.store.active()) || null;
    if (!eng) return null;
    return {
      id: eng.id || "",
      name: eng.name || "",
      activeTarget: eng.activeTarget || "",
      scope: eng.scope || [],
      profile: eng.profile || {},
      params: eng.params || {},
      targets: eng.targets || [],
      facts: eng.facts || [],
      credentials: eng.credentials || [],
      contextSelections: eng.contextSelections || {},
      checklist: eng.checklist || {},
      ports: eng.ports || null,
      bloodhound: eng.bloodhound ? { loaded: true, domain: eng.bloodhound.domain || "" } : null,
      ui: Object.assign({}, eng.ui || {}),
      activities: (eng.activities || []).map(function (a) {
        if (!a) return null;
        var rawOut = a.stdout || a.output || a.sample || "";
        if (typeof rawOut === "string" && rawOut.length > 65536) {
          rawOut = rawOut.slice(0, 32768) + "\n...\n" + rawOut.slice(-32768);
        }
        return {
          at: a.at,
          created_at: a.created_at,
          epoch: a.epoch,
          addedCount: a.addedCount,
          source: a.source,
          targets: a.targets,
          command: a.command,
          dispatch: a.dispatch,
          sequenceCommands: a.sequenceCommands,
          target: a.target,
          scope: a.scope,
          action_id: a.action_id,
          actionId: a.actionId || a.action_id,
          tool: a.tool,
          produced: a.produced,
          outcome: a.outcome,
          outcomeKind: a.outcomeKind,
          blockers: a.blockers,
          stdout: rawOut,
          context: a.context
        };
      }).filter(Boolean)
    };
  }

  // -- 1. Minimal string helpers for ingest.js, pack.js, store.js + OBOL.parsers Cloud Bridge --
  var _WIN_ADM_ERR_RE = /\b(?:Access is denied|Access to the path\b[^\r\n]*\bis denied|is not recognized as|CommandNotFoundException|The term\s+['"][^'"]+['"]\s+is not recognized|System error\s+(?:5|1317|1387|2221|2224)|The user name could not be found\.?|The operation did not complete successfully|CreateNamedPipe\s*(?:\([^)]*\))?\s*failed|ImpersonateNamedPipeClient\s*(?:\([^)]*\))?\s*failed|(?:ConnectNamedPipe|WaitForSingleObject|OpenThreadToken|RpcOpenPrinter)\s*\([^)]*\)\s*failed|CreateProcess(?:WithTokenW|AsUser\w*)\s*\(?\)?\s*(?:\[\-\]|failed|error)|Cannot\s+create\s+(?:process|named pipe)\b|Named pipe wait timed out|bad\s+stub\s+data|the handle is invalid|CoGetInstanceFromIStorage|RpcServerRegisterIf[^\r\n]*failed|Operation failed or timed out)\b|\[-\]\s*(?:Operation failed|[^\r\n]*\b(?:failed|timed out|error)\b)/i;
  var _GEN_HOST_RE = /^(?:localhost|ip6-localhost|kali|parrot|pentoo|blackarch|commando|exegol|slingshot|attacker|pwnbox|workgroup|mshome|oscp|unknown|none|null)$/i;
  var _OFFSEC_SLUG_RE = /^lab-(?:[a-z0-9]+-)+\d+-(?:ubuntu|debian|kali|centos|fedora|rhel|rocky|alma|almalinux|alpine|arch|suse|opensuse|freebsd|openbsd|win|windows)[a-z0-9._-]*-([a-z][a-z0-9_-]*?)(?:-\d+)+$/i;
  var _SSL_SINGLE_RE = /^(?:localhost|localdomain|example|invalid|test|domain|server|workgroup|unknown|none|default|admin|root|user|www|web|http|https|ssl|tls|cert|ca|mail|smtp|ftp|ssh|rdp|winrm|ldap|ldaps|smb|sql|mssql|mysql|postgres|postgresql|oracle|jenkins|gitlab|grafana|kibana|docker|kubernetes|traefik|nginx|apache|httpd|iis|tomcat|wildfly|jboss|splunk|splunkserverdefaultcert|freeswitch|proxmox|truenas|synology|qnap|pfsense|opnsense|fortinet|plesk|cpanel|cloudbase-init|minikube|htb|local|internal|ubuntu|debian|kali|centos|fedora|redhat|windows|wmsvc|sharepoint|common|snakeoil)$/i;
  var _SSL_MULTI_RE = /(?:^|\.)(?:localhost|ip6-localhost|localdomain|in-addr\.arpa|ip6\.arpa|invalid|test|minikube\.internal|traefik\.default|kubernetes\.default(?:\.svc(?:\.cluster\.local)?)?|example\.(?:com|org|net|edu)|letsencrypt\.org|digicert\.com|sectigo\.com|comodoca\.com|godaddy\.com|globalsign\.com|cloudflare\.com|amazonaws\.com|cloudfront\.net|aka(?:mai|maiedge)\.net|windows\.net|office\.com|microsoft\.com|entrust\.net|verisign\.com|identrust\.com|google(?:trustservices)?\.com|apple\.com|ubuntu\.com|debian\.org|kali\.org)$/i;
  var _NMAP_FLAG_ARGS_RE = /^-(?:p|oN|oX|oG|oA|iL|S|e|D|g|b|PS|PA|PU|PY|PO|--source-port|--datadir|--stylesheet|--min-rate|--max-rate|--min-parallelism|--max-parallelism|--min-hostgroup|--max-hostgroup|--max-retries|--host-timeout|--scan-delay|--max-scan-delay|--top-ports|--port-ratio|--script|--script-args|--script-args-file|--exclude|--excludefile)$/i;
  OBOL._parserCommon = OBOL._parserCommon || {
    _SUID_INTERESTING: /^(?:bash|sh|dash|zsh|ksh|csh|tcsh|ash|python[0-9.]*|perl[0-9.]*|ruby[0-9.]*|php[0-9.]*|node|nodejs|lua[0-9.]*|find|vim|vi|nvim|nano|emacs|ed|less|more|man|awk|gawk|mawk|nawk|sed|tar|zip|unzip|gzip|bzip2|xz|7z|cp|mv|dd|cat|head|tail|tee|cut|sort|uniq|base64|xxd|od|strings|readelf|file|grep|egrep|fgrep|rsync|scp|sftp|ftp|curl|wget|nc|netcat|ncat|socat|openssl|ssh-keygen|git|gdb|strace|ltrace|tcpdump|nmap|docker|lxc|lxd|kubectl|systemctl|journalctl|service|env|time|timeout|watch|xargs|stdbuf|setarch|ionice|nice|taskset|flock|chroot|unshare|nsenter|capsh|pkexec|doas|screen(?:-[0-9.]+)?|tmux|exim4?|sendmail|aria2c|restic|borg|kopia|rclone)$/i,
    _normalize_cr: function (s) {
      return String(s || "").replace(/\r+\n/g, "\n").replace(/^[^\n]*\r(?!\n)/gm, "");
    },
    _normalize_utf16_text: function (text) {
      var s = String(text == null ? "" : text);
      if (!s) return "";
      if (s.indexOf("\uFEFF") >= 0) s = s.replace(/\uFEFF/g, "");
      if (s.indexOf("\x00") >= 0) s = s.replace(/\x00/g, "");
      return s;
    },
    _strip_proxychains: function (s) {
      var str = String(s || "");
      if (str.indexOf("[proxychains]") < 0) return str;
      return str
        .replace(/^\s*\[proxychains\][^\r\n]*?\b(?:OK|timeout|closed|denied)[ \t]*(?=\S)/gim, "")
        .replace(/^\s*\[proxychains\][^\r\n]*$/gim, "")
        .replace(/\[proxychains\][^\r\n]*/gi, "");
    },
    _parse_auth_material: function (tail) {
      var m = /^([^\s:]+):([^\s]+)(?:\s|$)/.exec(String(tail || "").trim());
      if (!m) return ["", "", ""];
      var domUser = m[1], sec = m[2], dom = "", usr = domUser;
      if (domUser.indexOf("\\") >= 0) {
        var idx = domUser.indexOf("\\");
        dom = domUser.slice(0, idx);
        usr = domUser.slice(idx + 1);
      }
      return [dom, usr, sec];
    },
    _clean_target_hostname: function (rawHost) {
      var raw = String(rawHost || "").trim().replace(/^['"\[\s]+|['"\]\s.]+$/g, "");
      if (!raw || raw.length > 96) return null;
      if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(raw) || raw.indexOf(":") >= 0 || raw.indexOf("/") >= 0 || raw.indexOf("\\") >= 0) return null;
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/.test(raw)) return null;
      var shortRaw = raw.split(".")[0];
      if (!shortRaw || _GEN_HOST_RE.test(shortRaw)) return null;
      var offM = _OFFSEC_SLUG_RE.exec(shortRaw);
      if (offM && offM[1] && !_GEN_HOST_RE.test(offM[1])) return { name: offM[1].toLowerCase(), raw: raw };
      return { name: shortRaw, raw: raw };
    },
    _isPoisonSslCertHost: function (rawHost, openSvcTokens) {
      var raw = String(rawHost || "").trim();
      if (!raw || /[\s(),@_]/.test(raw)) return true;
      var noWild = raw.replace(/^\*\./, "");
      if (/^[^.]+\.$/.test(noWild)) return true;
      var cand = noWild.replace(/\.$/, "").toLowerCase();
      if (!cand || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(cand) || /^\d+(?:\.\d+)+$/.test(cand) || cand.indexOf(":") >= 0) return true;
      if (cand.indexOf(".") < 0) {
        if (!/^[a-z0-9][a-z0-9-]{1,30}$/.test(cand) || _SSL_SINGLE_RE.test(cand)) return true;
        if (openSvcTokens && openSvcTokens[cand]) return true;
        return false;
      }
      if (_SSL_MULTI_RE.test(cand)) return true;
      if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(cand)) return true;
      return !/\.[a-z][a-z0-9-]{1,}$/.test(cand);
    },
    _has_win_admin_stage_failure: function (text) {
      var clean = String(text || "").replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "");
      var stripped = clean.replace(/\b(?:Write-Output|echo)[ \t]+['"]?OBOL_LOCAL_ADMIN_FAILED['"]?/gi, "").replace(/['"]OBOL_LOCAL_ADMIN_FAILED['"]/gi, "");
      if (_WIN_ADM_ERR_RE.test(clean) || /^[ \t]*OBOL_LOCAL_ADMIN_FAILED[ \t]*$/im.test(stripped)) return true;
      if (/FullyQualifiedErrorId\s*:\s*NativeCommandError|\bRemoteException\b|\+\s*CategoryInfo\s*:\s*NotSpecified:/i.test(clean) && !/\[\+\]\s*CreateProcess(?:WithTokenW|AsUser\w*)\s*(?:\(\))?\s*OK\b/i.test(clean)) return true;
      return false;
    }
  };

  function serializeParseOpts(opts) {
    opts = opts || {};
    var ctx = opts.context || {};
    var seed = [];
    if (ctx.facts) seed = Array.isArray(ctx.facts) ? ctx.facts : (ctx.facts.facts || []);
    else if (opts.seedFacts || opts.facts || opts.existingFacts) {
      var sf = opts.seedFacts || opts.facts || opts.existingFacts;
      seed = Array.isArray(sf) ? sf : (sf.facts || []);
    } else if (opts._inferenceContext && (opts._inferenceContext.factSet || opts._inferenceContext.globalFacts)) {
      var infFs = opts._inferenceContext.factSet || opts._inferenceContext.globalFacts;
      seed = Array.isArray(infFs) ? infFs : (infFs.facts || []);
    } else if (OBOL.store && OBOL.store.active && OBOL.store.active()) {
      seed = OBOL.store.active().facts || [];
    }
    var frame = ctx.attentionFrame || {};
    var cleanCtx = {
      target: ctx.target || "",
      targetDomain: ctx.targetDomain || "",
      forceTarget: ctx.forceTarget || "",
      credUser: ctx.credUser || "",
      credentialId: ctx.credentialId || null,
      promptLine: ctx.promptLine || "",
      followPrompt: ctx.followPrompt || "",
      facts: seed,
      attentionFrame: {
        matchedCopy: frame.matchedCopy || null,
        matchedCatalogMove: frame.matchedCatalogMove || null,
        recentActivities: (frame.recentActivities || []).slice(0, 2).map(function (a) {
          return a ? { command: a.command || "", target: a.target || "", stdout: a.stdout || "" } : null;
        }).filter(Boolean)
      }
    };
    return {
      actionId: opts.actionId || "",
      command: opts.command || "",
      stdout: opts.stdout || "",
      stderr: opts.stderr || "",
      source: opts.source,
      scope: opts.scope || "",
      domain: opts.domain || "",
      observedAt: opts.observedAt,
      seedFacts: seed,
      context: cleanCtx,
      _inferenceContext: opts._inferenceContext ? { attention: opts._inferenceContext.attention || null } : undefined
    };
  }

  OBOL.parsers = {
    parseActionOutput: function (opts, arg2, arg3) {
      if (typeof opts === "string") {
        opts = Object.assign({}, arg3 || {}, { actionId: opts, stdout: String(arg2 || "") });
      }
      var cleanOpts = serializeParseOpts(opts);
      return callWorker({ op: "parse", opts: cleanOpts });
    },
    analyzeTerminal: function (text, opts) {
      var cleanOpts = serializeParseOpts(opts || {});
      return callWorker({ op: "parse", analyzeTerminal: true, text: String(text || ""), opts: cleanOpts });
    },
    _extract_nmap_cmd_targets: function (rawCmd) {
      var s = String(rawCmd || "");
      if (!/\bnmap\b/i.test(s)) return [];
      var toks = s.trim().split(/\s+/).filter(Boolean), out = [], seen = {}, inNmap = false;
      for (var i = 0; i < toks.length; i++) {
        var t = toks[i].replace(/^['"]+|['";]+$/g, "");
        if (!t || /^(?:sudo|proxychains4?|time)$/i.test(t)) continue;
        if (/^(?:\/usr\/bin\/)?nmap$/i.test(t)) { inNmap = true; continue; }
        if (!inNmap) continue;
        if (_NMAP_FLAG_ARGS_RE.test(t)) { i++; continue; }
        if (t.charAt(0) === "-") continue;
        if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(t)) {
          var octs = t.split(".").map(Number);
          if (octs.every(function (n) { return n >= 0 && n <= 255; }) && t !== "0.0.0.0" && t !== "255.255.255.255" && t !== "127.0.0.1") {
            if (!seen[t]) { seen[t] = true; out.push(t); }
          }
        }
      }
      return out;
    }
  };
  OBOL.parsers.parse_action_output = OBOL.parsers.parseActionOutput;

  // -- 2. Calculation & 7-Tier Hypergraph Ranker Bridge --------------------------------------
  function buildRankPayload(facts, opts, extra) {
    opts = opts || {};
    var rc = facts && facts._resolvedContext;
    var factsArr = (facts && Array.isArray(facts.facts)) ? facts.facts : (Array.isArray(facts) ? facts : []);
    var payload = Object.assign({
      op: "rank",
      facts: factsArr,
      targetIp: (facts && facts._targetIp) || (rc && rc.target) || "",
      opts: {
        doneIds: opts.doneIds || {},
        focusPrefixes: opts.focusPrefixes || [],
        noFlags: !!(opts.noFlags || opts.flagsEnabled === false),
        goals: opts.goals
      }
    }, extra || {});
    if (rc) {
      payload.eng = serializeEngSnapshot(rc.engagement);
      if (Array.isArray(rc.allScopedFacts) && rc.allScopedFacts.length) {
        payload.allScopedFacts = rc.allScopedFacts;
      }
      var isExplicitSel = rc.selectionSource === "explicit" || rc.selectionSource === "session-pin";
      payload.resolveOpts = {
        target: rc.target || "",
        locus: rc.locus || "overview",
        params: (rc.engagement && rc.engagement.params) ? rc.engagement.params : (rc.params || {})
      };
      if (isExplicitSel) {
        payload.resolveOpts.credentialId = rc.credentialId;
      }
    } else if (OBOL.store && OBOL.store.active && OBOL.store.active()) {
      payload.eng = serializeEngSnapshot(OBOL.store.active());
    }
    var refEng = (rc && rc.engagement) || (OBOL.store && OBOL.store.active && OBOL.store.active()) || null;
    if (refEng && Array.isArray(refEng.targets) && refEng.targets.length && OBOL.store && typeof OBOL.store.factSetForTarget === "function") {
      var engFactsArr = Array.isArray(refEng.facts) ? refEng.facts : [];
      var factIdxMap = typeof Map === "function" ? new Map() : null;
      for (var efi = 0; efi < engFactsArr.length; efi++) {
        if (factIdxMap && engFactsArr[efi]) factIdxMap.set(engFactsArr[efi], efi);
      }
      var targetRefs = Object.create(null);
      for (var eti = 0; eti < refEng.targets.length; eti++) {
        var et = refEng.targets[eti];
        var eIp = et && (et.ip || et.id);
        if (!eIp) continue;
        var tFs = OBOL.store.factSetForTarget(eIp);
        var tArr = (tFs && Array.isArray(tFs.facts)) ? tFs.facts : [];
        targetRefs[eIp] = tArr.map(function (tf) {
          if (!tf) return null;
          if (factIdxMap && factIdxMap.has(tf)) return factIdxMap.get(tf);
          if (tf.id) {
            for (var fi2 = 0; fi2 < engFactsArr.length; fi2++) {
              if (engFactsArr[fi2] && engFactsArr[fi2].id === tf.id && engFactsArr[fi2].scope === tf.scope) return fi2;
            }
          }
          return tf;
        }).filter(function (x) { return x !== null; });
      }
      payload.targetFactRefs = targetRefs;
    }
    return payload;
  }

  function getRankBundle(facts, pack, opts, includePlan) {
    var payload = buildRankPayload(facts, opts, {
      legacyV1: !!(OBOL.pack && OBOL.pack.ranker === "v1"),
      includePlan: !!includePlan
    });
    var key = "rank:" + hashStr(JSON.stringify(payload));
    var res = callWorker(payload, key);
    if (facts && typeof facts === "object" && res && res.cmdOrder) {
      try { Object.defineProperty(facts, "_cloudCmdOrder", { value: res.cmdOrder, configurable: true }); } catch (_e) {}
    }
    return res;
  }

  function mapIdsToPack(ids, pack) {
    var byId = Object.create(null);
    (pack || []).forEach(function (a) { if (a && a.id) byId[a.id] = a; });
    var out = [];
    (ids || []).forEach(function (id) { if (byId[id]) out.push(byId[id]); });
    return out;
  }

  if (OBOL.pack) {
    OBOL.pack._cloudRankActions = function (facts, pack, opts) {
      pack = pack || (OBOL.packs && OBOL.packs.actions ? OBOL.packs.actions() : []);
      var bundle = getRankBundle(facts, pack, opts, false);
      return mapIdsToPack(bundle.rankedIds, pack);
    };
    OBOL.pack._cloudLockedActions = function (facts, pack, opts) {
      pack = pack || (OBOL.packs && OBOL.packs.actions ? OBOL.packs.actions() : []);
      var bundle = getRankBundle(facts, pack, opts, false);
      var byId = Object.create(null);
      pack.forEach(function (a) { if (a && a.id) byId[a.id] = a; });
      return (bundle.locked || []).map(function (it) {
        return byId[it.id] ? { action: byId[it.id], reason: it.reason } : null;
      }).filter(Boolean);
    };
    OBOL.pack._cloudOpensUpNext = function (facts, pack, opts) {
      pack = pack || (OBOL.packs && OBOL.packs.actions ? OBOL.packs.actions() : []);
      var bundle = getRankBundle(facts, pack, opts, false);
      var byId = Object.create(null);
      pack.forEach(function (a) { if (a && a.id) byId[a.id] = a; });
      return (bundle.opens || []).map(function (it) {
        var act = byId[it.id];
        if (!act) return null;
        var needs = Array.isArray(it.needs) ? it.needs : null;
        var steps = typeof it.steps === "number" ? it.steps : 0;
        if (!needs) {
          needs = [];
          steps = 0;
          var hasFn = function (k) { return !!(facts && typeof facts.has === "function" && facts.has(k)); };
          (act.requires_all || []).forEach(function (k) { if (!hasFn(k)) { needs.push(k); steps++; } });
          var anyGroup = act.requires_any || [];
          if (anyGroup.length && !anyGroup.some(hasFn)) {
            anyGroup.forEach(function (k) { if (needs.indexOf(k) < 0) needs.push(k); });
            steps++;
          }
          steps = Math.max(1, steps);
        }
        return { action: act, needs: needs, steps: steps };
      }).filter(Boolean);
    };
    OBOL.pack._cloudPlanPath = function (facts, pack, opts) {
      pack = pack || (OBOL.packs && OBOL.packs.actions ? OBOL.packs.actions() : []);
      var bundle = getRankBundle(facts, pack, opts, true);
      if (bundle.plan && bundle.plan.cost === null) bundle.plan.cost = Infinity;
      return bundle.plan || { path: null, cost: Infinity, reachable: false };
    };
    OBOL.pack._cloudPreferredCommandIndex = function (move, locus, facts, skipFn, triedFn) {
      var cs = (move && move.commands) || [];
      if (cs.length <= 1) return 0;
      var loc = locus || "remote";
      var order = facts && facts._cloudCmdOrder && move && move.id && facts._cloudCmdOrder[move.id] && facts._cloudCmdOrder[move.id][loc];
      if (Array.isArray(order) && order.length) {
        for (var i = 0; i < order.length; i++) {
          var idx = order[i];
          if (skipFn && skipFn(cs[idx], idx)) continue;
          if (triedFn && triedFn(cs[idx], idx)) continue;
          if (OBOL.pack.commandLocus(cs[idx]) === loc && !OBOL.pack.commandSettled(cs[idx], facts) && OBOL.pack.commandIsEligible(cs[idx], facts, move)) {
            return idx;
          }
        }
      }
      var skipMask = cs.map(function (c, idx) { return !!(skipFn && skipFn(c, idx)); });
      var triedMask = cs.map(function (c, idx) { return !!(triedFn && triedFn(c, idx)); });
      var payload = buildRankPayload(facts, {}, {
        op: "prefCmd",
        moveId: move.id,
        locus: loc,
        skipMask: skipMask,
        triedMask: triedMask
      });
      var key = "prefCmd:" + hashStr(JSON.stringify(payload));
      var res = callWorker(payload, key);
      return (res && typeof res.index === "number") ? res.index : 0;
    };
  }

  // -- 3. Findings & Attack Chain Bridge -----------------------------------------------------
  function getFindingsBundle(factset, opts) {
    var factsArr = (factset && Array.isArray(factset.facts)) ? factset.facts : (Array.isArray(factset) ? factset : []);
    var dom = (opts && opts.domain) || "";
    var payload = { op: "findings", facts: factsArr, domain: dom };
    var key = "fnd:" + hashStr(JSON.stringify(payload));
    return callWorker(payload, key);
  }

  OBOL.findings = {
    assess: function (factset) {
      var res = getFindingsBundle(factset);
      return (res && res.findings) || [];
    },
    narratives: function (factset, domain) {
      var res = getFindingsBundle(factset, { domain: domain || "" });
      return (res && res.narratives) || [];
    }
  };

  OBOL.chain = {
    FLAG_KINDS: { "objective.local_flag": "user.txt / local.txt", "objective.root_flag": "root.txt / proof.txt", "objective.flag": "flag" },
    build: function (opts) {
      opts = opts || {};
      var factsArr = (opts.facts && Array.isArray(opts.facts.facts)) ? opts.facts.facts : (Array.isArray(opts.facts) ? opts.facts : []);
      var acts = (opts.activities || []).map(function (a) {
        return a ? { at: a.at, command: a.command, target: a.target, scope: a.scope, action_id: a.action_id, produced: a.produced } : null;
      }).filter(Boolean);
      var payload = { op: "chain", facts: factsArr, activities: acts, host: opts.host || "" };
      var key = "chain:" + hashStr(JSON.stringify(payload));
      var res = callWorker(payload, key);
      return (res && res.steps) || [];
    }
  };

  // -- 4. Report & Narrative Synthesis Bridge (`OBOL.report.*`) ------------------------------
  var PROFILES = {
    oscp: { id: "oscp", name: "OSCP Exam Report", title: "Offensive Security OSCP Exam Penetration Test Report", subtitle: "PEN-200 Certification Exam Deliverable", filename_pattern: "OSCP-{osid}-Exam-Report", screenshots_required: true, no_flags: false },
    cpts: { id: "cpts", name: "HTB CPTS Exam Report", title: "Hack The Box CPTS Penetration Test Report", subtitle: "Certified Penetration Testing Specialist Deliverable", filename_pattern: "CPTS-{name}-Report", screenshots_required: false, no_flags: false },
    pnpt: { id: "pnpt", name: "TCM PNPT Assessment Report", title: "Practical Network Penetration Tester (PNPT) Security Assessment", subtitle: "External & Internal Network Penetration Test Report", filename_pattern: "PNPT-{name}-Report", screenshots_required: false, no_flags: true },
    walkthrough: { id: "walkthrough", name: "Lab / Box Walkthrough", title: "Technical Box Walkthrough & Exploitation Notes", subtitle: "Step-by-Step Reproduction & Evidence Log", filename_pattern: "{name}-walkthrough", screenshots_required: false, no_flags: false },
    executive: { id: "executive", name: "Executive Summary", title: "Executive Penetration Testing Summary", subtitle: "High-Level Risk Posture & Remediation Roadmap", filename_pattern: "{name}-executive-summary", screenshots_required: false, no_flags: true },
    technical: { id: "technical", name: "Client Technical Deliverable", title: "Penetration Test Technical Report", subtitle: "Comprehensive Findings, Attack Path & Remediation Guide", filename_pattern: "{name}-technical-report", screenshots_required: false, no_flags: true }
  };

  function escHtml(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function slugify(text) {
    return String(text || "").toLowerCase().split("").filter(function (c) {
      return /[a-z0-9]/.test(c) || c === "-" || c === " ";
    }).join("").trim().replace(/ /g, "-");
  }
  function termPrompt(b) {
    if (b.style !== "target") return null;
    if ((b.os || "linux") === "windows") {
      var wd = (b.dir && b.dir !== "~") ? b.dir : "C:\\";
      return wd + ">";
    }
    var sym = b.root ? "#" : "$";
    var uh = (b.user && b.host) ? (b.user + "@" + b.host) : (b.host || b.user || "");
    var d = b.dir || "~";
    return (uh ? (uh + ":" + d) : d) + sym;
  }
  function mdInline(text) {
    var s = escHtml(text || "");
    var stash = [];
    function hold(html) { var id = "\u0000" + stash.length + "\u0000"; stash.push(html); return id; }
    s = s.replace(/`([^`]+)`/g, function (_, c) { return hold("<code>" + c + "</code>"); });
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, function (_, lbl, url) { return hold("<a href=\"" + url + "\">" + lbl + "</a>"); });
    s = s.replace(/\b(https?:\/\/[^\s<)]+)/g, function (url) {
      var clean = url.replace(/[.,;:]+$/, "");
      var trail = url.slice(clean.length);
      return hold("<a href=\"" + clean + "\">" + clean + "</a>") + trail;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[\s(])_([^_\r\n]+)_($|[\s).,;:!?])/g, "$1<em>$2</em>$3");
    return s.replace(/\u0000(\d+)\u0000/g, function (_, idx) { return stash[Number(idx)] || ""; });
  }

  // AST Block -> HTML serializer used by `routes/report.js:paginateBlocks` to render paper sheets
  function toHtml(blocks) {
    var out = [];
    (blocks || []).forEach(function (b) {
      switch (b.t) {
        case "heading": {
          var a = b.level <= 3 ? (" id=\"" + (b.anchor || slugify(b.text)) + "\"") : "";
          out.push("<h" + b.level + a + ">" + escHtml(b.text) + "</h" + b.level + ">"); break;
        }
        case "para": out.push("<p>" + mdInline(b.text) + "</p>"); break;
        case "bullets": {
          var tag = b.ordered ? "ol" : "ul";
          out.push("<" + tag + ">" + (b.items || []).map(function (it) { return "<li>" + mdInline(it) + "</li>"; }).join("") + "</" + tag + ">");
          break;
        }
        case "kv": {
          var rows = (b.pairs || []).map(function (kv) { return "<tr><th>" + escHtml(kv[0]) + "</th><td>" + mdInline(kv[1]) + "</td></tr>"; }).join("");
          out.push("<table class=\"kv\">" + rows + "</table>"); break;
        }
        case "table": {
          var head = (b.headers || []).map(function (h) {
            var hName = String(h || "").toLowerCase();
            var isWrapCol = /command|ports|path|local\.txt|proof\.txt|what it is|initial|domain|privilege|finding|technique|operating system/.test(hName);
            return "<th" + (isWrapCol ? " class=\"th-wrap\"" : " class=\"th-compact\"") + ">" + escHtml(h) + "</th>";
          }).join("");
          var body = (b.rows || []).map(function (row) {
            return "<tr>" + row.map(function (c, ci) {
              var hName = String((b.headers && b.headers[ci]) || "").toLowerCase();
              var isWrapCol = /command|ports|path|local\.txt|proof\.txt|what it is|initial|domain|privilege|finding|technique|operating system/.test(hName) || String(c).length > 24;
              return "<td" + (isWrapCol ? " class=\"td-wrap\"" : " class=\"td-compact\"") + ">" + mdInline(String(c)) + "</td>";
            }).join("") + "</tr>";
          }).join("");
          var cap = b.caption ? "<caption>" + escHtml(b.caption) + "</caption>" : "";
          out.push("<table class='data'>" + cap + "<thead><tr>" + head + "</tr></thead><tbody>" + body + "</tbody></table>");
          break;
        }
        case "code": out.push("<pre class=\"rep-code" + (b.lang ? " lang-" + escHtml(b.lang) : "") + "\"><code>" + escHtml(b.text) + "</code></pre>"); break;
        case "terminal": {
          var htp = termPrompt(b);
          var oHtml = b.output ? ("\n<span class=\"kt-o\">" + escHtml(String(b.output).replace(/\n+$/, "")) + "</span>") : "";
          if (htp) {
            var pr = "<span class=\"kt-u\">" + escHtml(htp) + "</span> <span class=\"kt-c\">" + escHtml(b.command) + "</span>";
            out.push("<pre class=\"kali-term term-target\">" + pr + oHtml + "</pre>");
          } else {
            var pTop = "<span class=\"kt-b\">┌──(</span><span class=\"kt-u\">" + escHtml(b.user) + "</span><span class=\"kt-b\">)-[" + escHtml(b.dir) + "]</span>";
            var pCmd = "<span class=\"kt-b\">└─$</span> <span class=\"kt-c\">" + escHtml(b.command) + "</span>";
            out.push("<pre class=\"kali-term\">" + pTop + "\n" + pCmd + oHtml + "</pre>");
          }
          break;
        }
        case "callout": out.push("<div class=\"callout " + escHtml(b.kind) + "\">" + mdInline(b.text) + "</div>"); break;
        case "proof": {
          var rws = [];
          if (b.flag) rws.push("<tr><th>Flag Value</th><td><code>" + escHtml(b.flag) + "</code></td></tr>");
          if (b.path) rws.push("<tr><th>File Path</th><td><code>" + escHtml(b.path) + "</code></td></tr>");
          if (b.command) rws.push("<tr><th>Command</th><td><code>" + escHtml(b.command) + "</code></td></tr>");
          var shot = b.screenshot ? escHtml(b.screenshot) : (b.compliant ? "Interactive terminal proof capture (below)" : "<em>none captured</em>");
          rws.push("<tr><th>Verification</th><td>" + shot + "</td></tr>");
          var extra = "";
          if (b.block) extra += "<div class=\"prooflabel\">" + escHtml(b.block_label || "Interactive Shell Proof Capture") + "</div><pre class=\"proofblk\">" + escHtml(b.block) + "</pre>";
          if (b.shot_data_uri) extra += "<img class=\"shot\" alt=\"operator screenshot\" src=\"" + escHtml(b.shot_data_uri) + "\">";
          var status = b.gap ? "<div class=\"callout gap\">Proof gap: " + mdInline(b.gap) + "</div>" : (b.compliant ? "<div class=\"callout ok\">OSCP-compliant: interactive shell with host identity and target IP visible</div>" : "");
          out.push("<div class=\"proof-item\"><h4>" + escHtml(b.label) + "</h4><table class=\"kv\">" + rws.join("") + "</table>" + extra + status + "</div>");
          break;
        }
        case "image": {
          var src = b.data_uri || b.path;
          var icap = b.caption ? "<figcaption>" + mdInline(b.caption) + "</figcaption>" : "";
          var cls = b.is_render ? "shot termshot" : "shot";
          var figCls = b.is_render ? "ev-fig termshot-fig" : "ev-fig";
          out.push("<figure class=\"" + figCls + "\"><img class=\"" + cls + "\" alt=\"" + escHtml(b.caption || "screenshot") + "\" src=\"" + escHtml(src) + "\">" + icap + "</figure>");
          break;
        }
        case "divider": out.push("<hr>"); break;
        case "pagebreak": out.push("<div class=\"page-break\"></div>"); break;
        case "toc": {
          if (b.items && b.items.length) {
            var tRows = b.items.map(function (it) { return "<li class=\"toc-item toc-lvl-" + it.level + "\"><a href=\"#" + escHtml(it.anchor) + "\">" + escHtml(it.text) + "</a></li>"; }).join("");
            out.push("<nav class=\"toc\"><div class=\"toc-hdr\">Table of Contents</div><ol class=\"toc-list\">" + tRows + "</ol></nav>");
          } else { out.push("<nav class=\"toc\"></nav>"); }
          break;
        }
        default: break;
      }
    });
    return out.join("\n");
  }

  var STANDALONE_CSS = ':root{color-scheme:light}*{box-sizing:border-box}body{margin:0;background:#eef0f3;color:#16181d;font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}.rep-doc{max-width:820px;margin:32px auto;background:#fff;padding:44px 54px;border:1px solid #e2e5ea;border-radius:6px;box-shadow:0 1px 4px rgba(0,0,0,.06);overflow:hidden}h1,h2,h3,h4,h5,h6{line-height:1.25;color:#12161c}h1{font-size:26px;margin:0 0 14px;padding-bottom:10px;border-bottom:2px solid #1f2a37}h2{font-size:20px;margin:28px 0 10px;padding-bottom:5px;border-bottom:1px solid #dfe3ea}h3{font-size:16px;margin:22px 0 8px}h4{font-size:14px;margin:16px 0 6px;color:#2b3440}p{margin:8px 0}ul,ol{padding-left:22px;margin:8px 0}li{margin:3px 0}table{border-collapse:collapse;width:100%;margin:11px 0;font-size:13px}th,td{border:1px solid #d7dce3;padding:6px 10px;text-align:left;vertical-align:top;background:#fff}th{background:#f1f5f9;font-weight:700}code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}pre{background:#f4f6f9;border:1px solid #cbd5e1;border-left:3px solid #16a34a;border-radius:6px;padding:10px 14px;margin:10px 0;font:12px/1.52 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre-wrap;word-break:break-word}';
  function htmlDocument(bodyHtml, title) {
    return "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>" + escHtml(title || "obol-report") + "</title><style>" + STANDALONE_CSS + "</style></head><body><main class=\"rep-doc\">" + bodyHtml + "</main></body></html>";
  }

  // Keep operator proof screenshots 100% local in the browser: replace data_uri with local tokens before calling Worker
  var _localShotMap = Object.create(null);
  function stripScreenshotBytes(screenshots) {
    return (screenshots || []).map(function (s, idx) {
      if (!s) return null;
      var copy = Object.assign({}, s);
      if (copy.data_uri) {
        var tok = "__OBOL_LOCAL_SHOT_" + idx + "__";
        _localShotMap[tok] = copy.data_uri;
        copy.data_uri = tok;
      }
      return copy;
    }).filter(Boolean);
  }
  function restoreScreenshotBytesInBlocks(blocks) {
    return (blocks || []).map(function (b) {
      if (!b) return b;
      if (b.shot_data_uri && _localShotMap[b.shot_data_uri]) {
        b = Object.assign({}, b, { shot_data_uri: _localShotMap[b.shot_data_uri] });
      }
      if (b.data_uri && _localShotMap[b.data_uri]) {
        b = Object.assign({}, b, { data_uri: _localShotMap[b.data_uri] });
      }
      return b;
    });
  }
  function restoreScreenshotBytesInText(str) {
    var out = String(str || "");
    for (var tok in _localShotMap) {
      if (Object.prototype.hasOwnProperty.call(_localShotMap, tok) && out.indexOf(tok) >= 0) {
        out = out.split(tok).join(_localShotMap[tok]);
      }
    }
    return out;
  }

  function isRestrictedMsfActivity(actRow) {
    if (!actRow) return false;
    var cmd = String(actRow.command || "");
    var out = String(actRow.stdout || "");
    var combined = cmd + "\n" + out;
    if (/^\s*msfvenom\b/i.test(cmd) && !/\bmsfconsole\b/i.test(cmd)) return false;
    var modMatches = combined.match(/\b(?:use\s+)?((?:exploit|auxiliary|post)\/[a-z0-9_\/-]+)/gi) || [];
    var nonHandler = modMatches.filter(function (m) { return m.replace(/^use\s+/i, "").toLowerCase() !== "exploit/multi/handler"; });
    if (nonHandler.length > 0) return true;
    if (/\bexploit\/multi\/handler\b/i.test(combined) && !/\b(?:meterpreter\s*>|run\s+post\/|load\s+kiwi|hashdump|getsystem)\b/i.test(combined)) return false;
    if (/\bmeterpreter\b/i.test(combined) && !/\bmsfvenom\b[^\n]*meterpreter/i.test(cmd)) return true;
    return /\bmsfconsole\b/i.test(cmd);
  }
  function scanRestrictedTools(activities) {
    var msfTargets = [], seenMsf = {}, sqlmapRows = [];
    (activities || []).forEach(function (actRow) {
      if (!actRow) return;
      var cmd = String(actRow.command || "");
      if (/\bsqlmap\b/i.test(cmd)) sqlmapRows.push(actRow);
      if (isRestrictedMsfActivity(actRow)) {
        var tgt = String(actRow.target || "").trim();
        if (!tgt) {
          var rhostM = ((actRow.command || "") + "\n" + (actRow.stdout || "")).match(/\bRHOSTS?\s*(?:=>|=|\s)\s*(\d{1,3}(?:\.\d{1,3}){3})\b/i);
          if (rhostM) tgt = rhostM[1];
        }
        if (tgt && !seenMsf[tgt]) { seenMsf[tgt] = 1; msfTargets.push(tgt); }
      }
    });
    return { msfTargets: msfTargets, sqlmapRows: sqlmapRows };
  }
  function tableColWidths(headers) {
    var hdrs = (headers || []).map(function (h) { return String(h || "").trim().toLowerCase(); });
    var n = hdrs.length;
    if (!n) return [];
    if (n === 8 && hdrs[0] === "target" && hdrs[4] === "local.txt") return [17, 13, 19, 13, 8, 8, 13, 9];
    if (n === 6 && hdrs[0] === "target" && hdrs[5] === "flags captured") return [10, 20, 12, 22, 21, 15];
    if (n === 5 && hdrs[0] === "finding" && hdrs[1] === "severity") return [21, 10, 14, 24, 31];
    if (n === 4 && hdrs[0].indexOf("principal") >= 0) return [26, 22, 29, 23];
    if (n === 5 && hdrs[0] === "host" && hdrs[1] === "objective") return [19, 13, 23, 27, 18];
    if (n === 5 && hdrs[0] === "target" && hdrs[1] === "operating system") return [18, 18, 24, 18, 22];
    if (n === 4 && hdrs[0] === "severity" && hdrs[1] === "observation") return [11, 25, 24, 40];
    if (n === 4 && hdrs[0] === "#" && hdrs[3] === "command") return [7, 25, 16, 52];
    if (n === 3 && hdrs[0] === "tool" && hdrs[1] === "command") return [17, 69, 14];
    if (n === 3 && hdrs[1] === "local.txt" && hdrs[2] === "proof.txt") return [32, 34, 34];
    if (n === 3 && hdrs[0] === "path" && hdrs[1] === "state") return [36, 16, 48];
    if (n === 2 && hdrs[0] === "server ip address") return [26, 74];
    if (n === 2 && hdrs[0] === "severity" && hdrs[1] === "count") return [50, 50];
    var base = Math.floor(100 / n), rem = 100 - base * n, out = [];
    for (var i = 0; i < n; i++) out.push(base + (i === n - 1 ? rem : 0));
    return out;
  }

  function serializeReportOpts(opts) {
    opts = opts || {};
    var fs = opts.factset || opts.facts || [];
    var factsArr = Array.isArray(fs) ? fs : (fs.facts || []);
    return {
      facts: factsArr,
      activities: (opts.activities || []).map(function (a) {
        return a ? {
          at: a.at,
          command: a.command,
          dispatch: a.dispatch,
          tool: a.tool,
          target: a.target,
          host: a.host,
          scope: a.scope,
          status: a.status,
          action_id: a.action_id || a.actionId,
          actionId: a.actionId || a.action_id,
          move_id: a.move_id,
          phase: a.phase,
          report: a.report,
          targets: a.targets,
          produced: a.produced,
          minted_facts: a.minted_facts,
          facts: a.facts,
          outcome: a.outcome,
          outcomeKind: a.outcomeKind,
          blockers: a.blockers,
          stdout: a.stdout
        } : null;
      }).filter(Boolean),
      targets: opts.targets || [],
      credentials: opts.credentials || [],
      profile: opts.profile || {},
      platform: opts.platform || "",
      candidate: opts.candidate || "",
      osid: opts.osid || "",
      client: opts.client || "",
      engagement: opts.engagement || "",
      name: opts.name || opts.engagement || "",
      assessor: opts.assessor || "",
      execSummary: opts.execSummary || "",
      dates: opts.dates || {},
      scope: opts.scope || [],
      includeSecrets: !!opts.includeSecrets,
      hideUnreached: !!opts.hideUnreached,
      notes: opts.notes || opts.hostNotes || {},
      hostNotes: opts.hostNotes || opts.notes || {},
      screenshots: stripScreenshotBytes(opts.screenshots || []),
      workspace: opts.workspace || null,
      engId: opts.engId || "",
      params: opts.params || {}
    };
  }

  function fetchReportBundle(profileName, ctxOrReportOpts, includeDocx) {
    var rOpts = (ctxOrReportOpts && ctxOrReportOpts._rawReportOpts) ? ctxOrReportOpts._rawReportOpts : serializeReportOpts(ctxOrReportOpts);
    var prof = typeof profileName === "string" ? profileName : ((profileName && profileName.id) || "");
    var payload = {
      op: "report",
      profile: prof,
      includeDocx: !!includeDocx,
      reportOpts: rOpts
    };
    var key = "rep:" + hashStr(JSON.stringify(payload));
    return callWorker(payload, key);
  }

  OBOL.report = {
    PROFILES: PROFILES,
    DEFAULT_PROFILE: "oscp",
    isExamProfile: function (id) {
      var p = PROFILES[String(id || "").toLowerCase()];
      return !!(p && /\{osid\}/.test(p.filename_pattern || ""));
    },
    buildContext: function (opts) {
      var rawOpts = serializeReportOpts(opts);
      var activeEng = (OBOL.store && OBOL.store.active && OBOL.store.active()) || {};
      var uiProf = (activeEng.ui && activeEng.ui.reportProfile) || "";
      var bundle = fetchReportBundle(uiProf, { _rawReportOpts: rawOpts }, false);
      var ctx = Object.assign({}, bundle.ctx || {});
      Object.defineProperty(ctx, "_rawReportOpts", { value: rawOpts, configurable: true });
      Object.defineProperty(ctx, "_bundle", { value: bundle, configurable: true });
      return ctx;
    },
    defaultFor: function (ctx) {
      return (ctx && ctx._bundle && ctx._bundle.defaultProfile) || "oscp";
    },
    resolve: function (profileName, ctx) {
      var id = typeof profileName === "string" ? profileName.toLowerCase() : ((profileName && profileName.id) || "");
      if (ctx && ctx._bundle && ctx._bundle.profileObj && (!id || ctx._bundle.profileObj.id === id)) {
        return ctx._bundle.profileObj;
      }
      var bundle = fetchReportBundle(id, ctx, false);
      return bundle.profileObj || PROFILES[id] || PROFILES.oscp;
    },
    document: function (profileName, ctx) {
      var id = typeof profileName === "string" ? profileName.toLowerCase() : ((profileName && profileName.id) || "oscp");
      var bundle = fetchReportBundle(id, ctx, false);
      var blocks = (bundle && bundle.blocks) ? restoreScreenshotBytesInBlocks(bundle.blocks) : [];
      Object.defineProperty(blocks, "_bundle", { value: bundle, configurable: true });
      Object.defineProperty(blocks, "_profileId", { value: id, configurable: true });
      Object.defineProperty(blocks, "_ctx", { value: ctx, configurable: true });
      return blocks;
    },
    outline: function (blocks) {
      if (blocks && blocks._bundle && blocks._bundle.outline) return blocks._bundle.outline;
      var items = [];
      (blocks || []).forEach(function (b) {
        if (b && b.t === "heading" && b.level >= 1 && b.level <= 3) {
          items.push({ level: b.level, text: String(b.text || ""), anchor: b.anchor || slugify(b.text || "") });
        }
      });
      return items;
    },
    filenameStem: function (profile, ctx) {
      var id = typeof profile === "string" ? profile : ((profile && profile.id) || "oscp");
      var bundle = fetchReportBundle(id, ctx, false);
      return (bundle && bundle.stem) || ("obol-report-" + id);
    },
    validate: function (profileName, ctx) {
      var id = typeof profileName === "string" ? profileName : ((profileName && profileName.id) || "oscp");
      var bundle = fetchReportBundle(id, ctx, false);
      return (bundle && bundle.gaps) || [];
    },
    preflightCheck: function (ctx) {
      if (ctx && ctx._bundle && ctx._bundle.preflight) return ctx._bundle.preflight;
      var bundle = fetchReportBundle("oscp", ctx, false);
      return (bundle && bundle.preflight) || { ok: true, warnings: [] };
    },
    submissionHelper: function (profileName, ctx) {
      var id = typeof profileName === "string" ? profileName : ((profileName && profileName.id) || "oscp");
      var bundle = fetchReportBundle(id, ctx, false);
      return (bundle && bundle.subHelper) || null;
    },
    toMarkdown: function (blocks) {
      if (blocks && blocks._bundle && typeof blocks._bundle.markdown === "string") {
        return restoreScreenshotBytesInText(blocks._bundle.markdown);
      }
      return "";
    },
    activeFindingsForProfile: function (ctx, profileObj) {
      if (ctx && ctx._bundle && ctx._bundle.activeFindings) return ctx._bundle.activeFindings;
      var id = typeof profileObj === "string" ? profileObj : ((profileObj && profileObj.id) || "oscp");
      var bundle = fetchReportBundle(id, ctx, false);
      return (bundle && bundle.activeFindings) || { total: 0, counts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 }, isExamOnly: false };
    },
    scanRestrictedTools: scanRestrictedTools,
    tableColWidths: tableColWidths,
    toHtml: toHtml,
    htmlDocument: htmlDocument,
    docxFiles: function (blocks) {
      var profId = (blocks && blocks._profileId) || "oscp";
      var ctx = (blocks && blocks._ctx) || {};
      var bundle = fetchReportBundle(profId, ctx, true);
      return (bundle && bundle.docxFiles) || [];
    },
    splitFindingsByPhase: function (fList, t) {
      return [[], []];
    },
    autoHostSummary: function (t) {
      var host = t && t.host;
      var activeEng = (OBOL.store && OBOL.store.active && OBOL.store.active()) || {};
      var bundle = fetchReportBundle((activeEng.ui && activeEng.ui.reportProfile) || "oscp", {
        factset: OBOL.store && OBOL.store.factSet ? OBOL.store.factSet() : [],
        activities: activeEng.activities || [],
        targets: activeEng.targets || []
      }, false);
      return (bundle && bundle.autoDraft && host && bundle.autoDraft[host] && bundle.autoDraft[host].summary) || "";
    },
    describeCommandStep: function (ev) {
      var s = String(ev || "");
      var activeEng = (OBOL.store && OBOL.store.active && OBOL.store.active()) || {};
      var bundle = fetchReportBundle((activeEng.ui && activeEng.ui.reportProfile) || "oscp", {
        factset: OBOL.store && OBOL.store.factSet ? OBOL.store.factSet() : [],
        activities: activeEng.activities || [],
        targets: activeEng.targets || []
      }, false);
      return (bundle && bundle.autoDraftSteps && bundle.autoDraftSteps[s]) || s;
    }
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
