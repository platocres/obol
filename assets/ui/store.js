/*!
 * obol ui - store.js
 * The browser database layer. IndexedDB is the primary store (async, structured, roomy),
 * fronted by an in-memory cache so reads are synchronous for the UI and writes never block
 * paint. localStorage holds only tiny per-viewer prefs (skin, last route) + a boot hint.
 *
 * Model: an engagement library. Each engagement holds params, targets,
 * credentials, activities, checklist ticks, a bloodhound summary, and a facts array. Large
 * binaries (screenshots, raw evidence blobs) live in a separate `blobs` store as Blobs.
 *
 * Degrades: if IndexedDB is unavailable (rare/private-mode), falls back to an in-memory store
 * + best-effort localStorage snapshot so the app still runs (smaller capacity).
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};
  var DB_NAME = 'obol-db';
  var DB_VERSION = 2;
  var LS_PREFS = 'obol-prefs';
  var LS_SNAPSHOT = 'obol-idb-fallback';

  var _db = null;
  var _mem = { engagements: {}, blobs: {}, settings: {} }; // in-memory cache / fallback
  var _activeId = null;
  var _useIDB = true;
  var _listeners = [];

  function uid(prefix) {
    return (prefix || 'e') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  // ---- IndexedDB primitives (promise-wrapped) ----
  function openDB() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') { reject(new Error('no-indexeddb')); return; }
      var settled = false;
      function done(fn, arg) { if (!settled) { settled = true; fn(arg); } }
      var req;
      try { req = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
      // Another obol tab holding an older DB version open - or a pending deleteDatabase from a Full
      // Reset - BLOCKS this open, which then fires onblocked and NEVER fires success/error. Without a
      // handler the boot Promise hangs forever (the 2-minute blank page). Bail so init() falls back to
      // the localStorage snapshot and the app still boots; closing the other tab + reload restores IDB.
      req.onblocked = function () { done(reject, new Error('idb-open-blocked')); };
      req.onupgradeneeded = function (e) {
        var db = e.target.result;
        if (!db.objectStoreNames.contains('engagements')) db.createObjectStore('engagements', { keyPath: 'id' });
        var blobs = db.objectStoreNames.contains('blobs') ? e.target.transaction.objectStore('blobs') : db.createObjectStore('blobs', { keyPath: 'id' });
        if (!blobs.indexNames.contains('engagementId')) blobs.createIndex('engagementId', 'engagementId', { unique: false });
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
      };
      req.onsuccess = function () {
        var db = req.result;
        // Never be the tab that blocks ANOTHER tab's upgrade/reset - close this connection on demand.
        try { db.onversionchange = function () { try { db.close(); } catch (e) {} }; } catch (e2) {}
        done(resolve, db);
      };
      req.onerror = function () { done(reject, req.error || new Error('idb-open-failed')); };
      // Hard safety net: if IndexedDB fires nothing at all (some private-mode/locked states), don't
      // hang boot - reject after a bounded wait so the snapshot fallback + default seed still run.
      setTimeout(function () { done(reject, new Error('idb-open-timeout')); }, 8000);
    });
  }

  function idbPut(storeName, value) {
    return new Promise(function (resolve, reject) {
      try {
        var tx = _db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(value);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error); };
      } catch (err) { reject(err); }
    });
  }

  function idbGetAll(storeName) {
    return new Promise(function (resolve, reject) {
      try {
        var tx = _db.transaction(storeName, 'readonly');
        var req = tx.objectStore(storeName).getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error); };
      } catch (err) { reject(err); }
    });
  }

  function idbGet(storeName, key) {
    return new Promise(function (resolve, reject) {
      try {
        var tx = _db.transaction(storeName, 'readonly');
        var req = tx.objectStore(storeName).get(key);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error); };
      } catch (err) { reject(err); }
    });
  }

  function idbDelete(storeName, key) {
    return new Promise(function (resolve, reject) {
      try {
        var tx = _db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error); };
      } catch (err) { reject(err); }
    });
  }

  // ---- prefs (localStorage, tiny, synchronous, safe) ----
  function readPrefs() {
    try { return JSON.parse(localStorage.getItem(LS_PREFS) || '{}') || {}; } catch (e) { return {}; }
  }
  function writePref(key, val) {
    try { var p = readPrefs(); p[key] = val; localStorage.setItem(LS_PREFS, JSON.stringify(p)); } catch (e) {}
  }

  // A record left behind by the removed legacy auto-migration. Matches either the internal
  // `migratedFrom` marker, or - for a marker-less straggler - the unmistakable legacy fingerprint:
  // the exact "Imported engagement" name, the old seed target, and zero user work (no facts,
  // activities, or credentials). Anything a person actually built is never touched.
  function isLegacyImport(e) {
    if (!e || typeof e !== 'object') return false;
    if (e.migratedFrom) return true;
    var name = String(e.name || '').trim().toLowerCase();
    if (name !== 'imported engagement') return false;
    var untouched = !(e.facts && e.facts.length) && !(e.activities && e.activities.length)
      && !(e.credentials && e.credentials.length);
    var seeded = !!(e.params && e.params.target === '10.129.85.48');
    return untouched && seeded;
  }

  // ---- engagement shape ----
  // A brand-new draft carries an EMPTY name on purpose: the UI shows it as "No Run Yet" and never a
  // fake "Untitled Run" placeholder. The launch flow fills in a real name when the operator sets up.
  function newEngagement(name) {
    var seedParams = {};
    try {
      var ar = JSON.parse(localStorage.getItem('obol.arsenal-profile') || 'null');
      if (ar && typeof ar === 'object') {
        if (ar.lhost) {
          seedParams.lhost = ar.lhost;
          seedParams.lhost_iface = ar.lhost_iface || 'tun0';
        }
        if (ar.tooldir) seedParams.toolsDir = ar.tooldir;
      }
    } catch (e) {}
    return {
      id: uid('eng'),
      name: name == null ? '' : name,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      schema: 3,
      profile: { platform: 'custom', machine_type: '', candidate: '', osid: '', scope: [] }, // engagement profile
      params: seedParams,  // target/domain/username/password/lhost/...
      targets: [],         // [{id, ip, hostname, os, ...}]
      credentials: [],     // [{user, secret, secretType, ...}]
      activities: [],      // recorded outcomes (paste-back)
      checklist: {},       // {actionId: true}
      bloodhound: null,    // domain analysis summary
      facts: [],           // serialized OBOL.facts
      ports: (OBOL.ports && OBOL.ports.defaultPortsState) ? OBOL.ports.defaultPortsState() : {
        schema: 1, entries: {}, clearedPorts: {}, manualReleaseAt: {}, closedPorts: {}, targetLports: {}, pinnedStagingPort: '',
        preferInBandGlobal: false, preferInBandByTarget: {}, lastSsSyncAt: 0
      },
      ui: {},              // per-engagement UI state (active target, path zoom/pan, ...)
      _rev: 1,
    };
  }

  function normalizeEngagement(raw) {
    var base = newEngagement(raw && raw.name != null ? String(raw.name) : '');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
    var e = Object.assign(base, raw);
    e.name = e.name == null ? '' : String(e.name);
    e.profile = (e.profile && typeof e.profile === 'object' && !Array.isArray(e.profile))
      ? Object.assign({ platform: 'custom', machine_type: '', candidate: '', osid: '', scope: [] }, e.profile)
      : { platform: 'custom', machine_type: '', candidate: '', osid: '', scope: [] };
    if (!Array.isArray(e.profile.scope)) e.profile.scope = [];
    e.params = (e.params && typeof e.params === 'object' && !Array.isArray(e.params)) ? e.params : {};
    e.targets = Array.isArray(e.targets) ? e.targets.filter(function (t) { return t && typeof t === 'object'; }) : [];
    e.credentials = Array.isArray(e.credentials) ? e.credentials.filter(function (c) { return c && typeof c === 'object'; }) : [];
    e.activities = Array.isArray(e.activities) ? e.activities.filter(function (a) { return a && typeof a === 'object'; }) : [];
    var knownTargetIps = {};
    e.targets.forEach(function (t) { if (t && t.ip) knownTargetIps[t.ip] = true; });
    e.activities.forEach(function (a) {
      if (!a) return;
      if (typeof a.command === 'string') {
        var nm = /^#?\s*Nmap\s+[\d.]+\s+scan\s+initiated\b.*?\bas:\s*(\S.*)$/i.exec(a.command.trim());
        if (nm) {
          a.command = nm[1].trim().replace(/^\/[^\s]*\/nmap\b/i, 'nmap').replace(/\s+--privileged\b/g, '');
        }
      }
      var tSet = {}, tList = [];
      function addT(ip) {
        if (ip && knownTargetIps[ip] && !tSet[ip]) { tSet[ip] = true; tList.push(ip); }
      }
      if (Array.isArray(a.targets)) a.targets.forEach(addT);
      if (a.target) addT(a.target);
      var cmdStr = String(a.command || a.dispatch || '');
      (cmdStr.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) || []).forEach(addT);
      var outStr = String(a.stdout || a.raw || a.text || '');
      var nmRepRe = /Nmap scan report for (?:[^\r\n(]+\((\d{1,3}(?:\.\d{1,3}){3})\)|(\d{1,3}(?:\.\d{1,3}){3}))/g, nmM;
      while ((nmM = nmRepRe.exec(outStr)) !== null) {
        addT(nmM[1] || nmM[2]);
      }
      if (tList.length > 0) a.targets = tList;
      if (/^\s*(?:sudo\s+)?(?:nmap|masscan|rustscan)\b/i.test(cmdStr) && a.outcome && a.outcome.context && a.outcome.context.principal) {
        a.outcome.context.principal = '';
      }
    });
    e.checklist = (e.checklist && typeof e.checklist === 'object' && !Array.isArray(e.checklist)) ? e.checklist : {};
    e.facts = Array.isArray(e.facts) ? e.facts.filter(function (f) {
      if (!f || typeof f !== 'object' || !f.kind) return false;
      if (f.scope) f.scope = _normDomainScopeStr(f.scope);
      return true;
    }) : [];
    var localFlagMap = {};
    e.facts.forEach(function (f) {
      if (f.kind === 'proof.captured' && f.value && f.value.flag) {
        var fl = String(f.value.flag).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        var reLocal = f.value.block ? new RegExp('(?:===FLAG:|---\\s*)[^\\r\\n]*(?:user|local)\\.txt(?:\\s*---|::)[\\s\\S]{0,160}?' + fl, 'i') : null;
        var pathIsLocal = /(?:^|[\\/])(?:local|user)\.txt$/i.test(String(f.value.path || f.value.name || '').trim());
        if (pathIsLocal || (reLocal && reLocal.test(f.value.block))) {
          localFlagMap[f.scope + '|' + String(f.value.flag).toLowerCase()] = f;
          f.value.kind = 'objective.local_flag';
          f.value.slot = 'local';
          if (f.value.name === 'proof.txt') f.value.name = 'local.txt';
          if (f.value.path === 'proof.txt') f.value.path = 'local.txt';
        }
      }
    });
    if (Object.keys(localFlagMap).length > 0) {
      e.facts = e.facts.filter(function (f) {
        if (f && f.kind === 'objective.root_flag' && f.value && f.value.flag) {
          var key = f.scope + '|' + String(f.value.flag).toLowerCase();
          if (localFlagMap[key] && !/[\\/]/.test(String(f.value.path || ''))) {
            f.kind = 'objective.local_flag';
            f.value.slot = 'local';
            f.value.name = localFlagMap[key].value.name || 'local.txt';
            f.value.path = localFlagMap[key].value.path || 'local.txt';
          }
        }
        return true;
      });
    }
    function archiveLegacy(f, reason) {
      e.unresolvedLegacyFacts = e.unresolvedLegacyFacts || [];
      if (!e.unresolvedLegacyFacts.some(function (old) { return old.fact && old.fact.kind === f.kind && old.fact.scope === f.scope && JSON.stringify(old.fact.value) === JSON.stringify(f.value); })) {
        e.unresolvedLegacyFacts.push({fact:JSON.parse(JSON.stringify(f)),reason:reason});
      }
    }
    e.credentials = e.credentials.filter(function (c) {
      if (!c) return false;
      if (/^\(Pwn3d!\)$/i.test(String(c.password || c.secret || '').trim())) return false;
      if (/:/.test(String(c.user || c.username || '').replace(/^.*\\/, ''))) return false;
      return true;
    });
    e.credentials.forEach(function(c) {
      var origin = String(c.method || c.via || c.notes || '');
      if ((/\blaps\b/i.test(origin) && !c.computer && !c.targetBinding) || (/gpp-decrypt/i.test(origin) && c.association !== 'single-gpp-source')) {
        c.unresolved = true;
        c.unresolvedReason = 'Legacy material lacks an unambiguous computer or principal association. Original material is retained.';
      }
    });
    e.facts = e.facts.filter(function (f) {
      var legacyValue = f.value || {}, legacyMethod = String(legacyValue.method || legacyValue.via || '');
      if (/^credential\./.test(f.kind || '')) {
        if (/^\(Pwn3d!\)$/i.test(String(legacyValue.password || legacyValue.secret || legacyValue.material || '').trim())) return false;
        if (/:/.test(String(legacyValue.user || legacyValue.username || '').replace(/^.*\\/, ''))) return false;
      }
      if (/^credential\.(available|plaintext)$/.test(f.kind) && ((/laps/i.test(legacyMethod) && !legacyValue.targetBinding && !legacyValue.computer)
        || (legacyMethod === 'gpp-decrypt' && legacyValue.association !== 'single-gpp-source'))) {
        archiveLegacy(f, 'Recovered legacy material had no reliable identity or computer binding. It remains an unresolved candidate.');
        f.kind = 'credential.candidate';
        f.value = Object.assign({}, legacyValue, {kind:'legacy-unresolved-material',association:'unresolved'});
      }
      var nxc = /^(nxc|pth)$/i.test(legacyMethod) && /^(smb|ldap|winrm|ssh|rdp|mssql|wmi)$/i.test(legacyValue.service || '');
      var loginOnlyShell = nxc && /^(?:foothold\.(?:windows|linux)|access\.shell)$/.test(f.kind);
      var unprovenAdmin = nxc && f.kind === 'access.admin' && legacyValue.authorizationProof !== 'nxc-pwn3d';
      if (unprovenAdmin) {
        var host = String(f.scope || '').replace(/^host:/,''), user = String(legacyValue.user || '').toLowerCase();
        var pwnProof = e.activities.some(function(a) {
          return activityTarget(a) === host && String(a.stdout || '').split(/\r?\n/).some(function(line) {
            var observed = /^\s*(SMB|LDAP|WINRM|SSH|RDP|MSSQL|WMI)\s+(\S+)\s+\d+\s+\S+\s+\[\+\]\s+(?:([^\s\\:]+)\\)?([^\s:]+):([\s\S]*?)\s+\(Pwn3d!\)/i.exec(line);
            if (!observed || observed[1].toLowerCase() !== String(legacyValue.service).toLowerCase() || observed[2] !== host || observed[4].toLowerCase() !== user) return false;
            if (String(observed[3] || '').toLowerCase() !== String(legacyValue.domain || legacyValue.realm || '').toLowerCase()) return false;
            var expected = legacyValue.nthash || legacyValue.hash || legacyValue.password || legacyValue.secret;
            return !!expected && (legacyValue.nthash || legacyValue.hash ? observed[5].toLowerCase() === String(expected).toLowerCase() : observed[5] === String(expected));
          });
        });
        if (pwnProof && legacyValue.service !== 'mssql') { f.value = Object.assign({}, legacyValue, {authorizationProof:'nxc-pwn3d'}); unprovenAdmin = false; }
        else if (pwnProof) {
          archiveLegacy(f, 'Database sysadmin authorization is separate from operating-system administrative access.');
          f.kind = 'db.admin'; f.value = Object.assign({}, legacyValue, {engine:'mssql',role:'sysadmin',authorizationProof:'nxc-pwn3d'}); unprovenAdmin = false;
        }
      }
      var materialOnly = /(?:^|[-_ ])(?:laps|gmsa|sam|ntds|dcsync|credential.dump|certipy.auth|gpp.decrypt)(?:$|[-_ ])/i.test(legacyMethod);
      var offlineProof = /^credential\.(validated|admin)$/.test(f.kind) && /^(john|hashcat|hashcat_ntlm)$/.test(legacyMethod);
      var inferredProof = materialOnly && /^(credential\.(validated|admin)|access\.(admin|system|root)|foothold\.)/.test(f.kind);
      if (offlineProof || inferredProof || loginOnlyShell || unprovenAdmin) {
        archiveLegacy(f, 'Recovered material, login alone, or an inferred role did not establish this access claim. Original evidence is retained.');
        return false;
      }
      // Older builds incorrectly promoted offline cracks to authenticated/admin proof.
      if (/^credential\.(validated|admin)$/.test(f.kind) && /^(john|hashcat|hashcat_ntlm)$/.test((f.value || {}).via || (f.value || {}).method || '')) return false;
      if (f.kind === 'objective.root_flag' && f.value && f.value.flag && localFlagMap[f.value.flag]) {
        f.kind = 'objective.local_flag';
        f.value.slot = 'local';
        if (f.value.name === 'proof.txt') f.value.name = 'user.txt';
        if (f.value.path === 'proof.txt') f.value.path = 'user.txt';
      }
      if ((f.kind === 'pivot.candidate' || f.kind === 'scan.local.routes' || f.kind === 'scan.local.interfaces') && f.value && Array.isArray(f.value.subnets)) {
        if (f.value.subnets.indexOf('0.0.0.0/3') >= 0) {
          f.value.subnets = f.value.subnets.filter(function (s) { return s !== '0.0.0.0/3' && s !== '10.0.0.0/8'; });
          if (f.kind === 'pivot.candidate' && (!Array.isArray(f.value.interfaces) || f.value.interfaces.length < 2) && f.value.subnets.length <= 1) {
            return false;
          }
        }
      }
      return true;
    });
    e.ui = (e.ui && typeof e.ui === 'object' && !Array.isArray(e.ui)) ? e.ui : {};
    if (!e.activeTarget && e.params && typeof e.params === 'object') {
      delete e.params.target;
      var normHasPin = !!(OBOL.context && typeof OBOL.context.pin === 'function' && OBOL.context.pin(e) !== undefined);
      if (!normHasPin) {
        delete e.params.username;
        delete e.params.user;
        delete e.params.password;
        delete e.params.nthash;
        delete e.params.credentialId;
        delete e.params.authRealm;
        delete e.params.auth_realm;
        delete e.params.accountType;
      }
    }
    // Auto-heal imported snapshots from prior builds:
    // 1) Re-classify multi-user bloodyAD get writable loops that succeeded with distinguishedName output (0 ACL leads)
    //    when a secondary invalid credential produced a trailing invalidCredentials failure.
    // 2) Purge false nxc mssql credential.validated facts when the batch stdout explicitly rejected that user on MSSQL.
    var hasAclLeadInEng = e.facts.some(function (f) {
      return f && f.state === 'supported' && (f.kind === 'ad.acl_lead' || f.kind === 'ad.control_paths');
    });
    var healedBloodyAd = false;
    var mssqlPosByHost = Object.create(null);
    var mssqlNegByHost = Object.create(null);
    e.activities.forEach(function (a) {
      if (!a) return;
      var aCmd = String(a.command || a.dispatch || '');
      var aOut = String(a.stdout || a.raw || a.text || '');
      if (!hasAclLeadInEng && (a.action_id === 'bloodyad-acl' || a.actionId === 'bloodyad-acl') && a.outcome && a.outcome.kind === 'rejected') {
        if (/\bbloodyad\b[\s\S]*\bget\s+writable\b/i.test(aCmd)
            && (/=== \[USER:/i.test(aOut) || /\bfor\s+__c\s+in\b/i.test(aCmd))
            && /^\s*distinguishedName:/im.test(aOut)) {
          a.outcome.kind = 'completed-negative';
          a.outcome.status = 'complete';
          a.outcome.next = 'continue';
          a.outcome.conclusive = true;
          a.outcome.retireCommand = true;
          a.outcome.retireMove = true;
          a.outcome.retryable = false;
          a.outcome.title = 'Operation completed; no abusable writable objects';
          a.outcome.summary = 'bloodyAD get writable completed without finding abusable writable objects for validated domain accounts.';
          if (a.outcome.signals) {
            a.outcome.signals.rejected = false;
            a.outcome.signals.completed = true;
            a.outcome.signals.negative = true;
          }
          healedBloodyAd = true;
        }
      }
      if (/^\s*MSSQL\b/im.test(aOut)) {
        aOut.split(/\r?\n/).forEach(function (ln) {
          var mm = /^\s*MSSQL\s+(\d{1,3}(?:\.\d{1,3}){3})\s+\d+\s+\S+\s+(\[\+\]|\[-\])\s+(?:([^\s\\:]+)\\)?([^\s:]+):/i.exec(ln);
          if (!mm) return;
          var mKey = mm[1] + '|' + String(mm[4] || '').trim().toLowerCase();
          if (mm[2] === '[+]') mssqlPosByHost[mKey] = 1;
          else if (mm[2] === '[-]') mssqlNegByHost[mKey] = 1;
        });
      }
    });
    if (Object.keys(mssqlNegByHost).length > 0) {
      e.facts = e.facts.filter(function (f) {
        if (!f || f.kind !== 'credential.validated' || !f.value) return true;
        var fv = f.value;
        if (fv.service !== 'mssql' || fv.tool !== 'nxc' || fv.outcome !== 'accepted' || !fv.user) return true;
        var ip = String(fv.target || (/^host:(.+)$/.exec(f.scope || '') || ['', ''])[1] || '').trim();
        if (!ip) return true;
        var mKey = ip + '|' + String(fv.user).trim().toLowerCase().replace(/^.*[\\/]/, '').split('@')[0];
        if (mssqlNegByHost[mKey] && !mssqlPosByHost[mKey]) return false;
        return true;
      });
    }
    if (healedBloodyAd) {
      if (e.ui.methodStepByAction && e.ui.methodStepByAction['bloodyad-acl']) {
        delete e.ui.methodStepByAction['bloodyad-acl'];
      }
      if (Array.isArray(e.ui.copiedQueue)) {
        e.ui.copiedQueue = e.ui.copiedQueue.filter(function (q) { return !q || q.actionId !== 'bloodyad-acl'; });
      }
    }
    // 3) Auto-heal SNMP nsExtend + Vesta/panel unverified credentials, failed panel auth false-successes,
    //    and command-echo poisoned placeholders ({orig}, {u}, {P}, [[secret]], unsubstantiated vuln.usermin).
    var _POISON_PH_RE = /\{(?:orig|vtag|u|P|prod|mode|host|tok)\}|\{\{[^}]+\}\}|\[\[[^\]\r\n]+\]\]|^\{[A-Za-z][A-Za-z0-9_]*\}$|^(?:itspassword|your_?pass(?:word)?|your_?secret|somepass(?:word)?|foobar|str)$/i;
    var isPoisonVal = function (v) {
      var s = String(v || '').trim();
      return !!s && _POISON_PH_RE.test(s);
    };
    var _VESTA_TEMPLATE_RE = /^(?:\/usr\/local\/vesta\/data\/(?:templates|skel)\/|\/etc\/profile\.d\/vesta\.sh$)/i;
    var _STOCK_ARCHIVE_RE = /(?:^|\/)(?:var\/softaculous\/(?:wp_plugins|plugins|themes)|softaculous\/(?:wp_plugins|plugins|themes)|wp-content\/(?:plugins|themes))\/|backuply(?:-pro)?\.zip$/i;
    var isLinuxOnlyScope = Object.create(null);
    e.facts.forEach(function (f) {
      if (!f || f.state === 'refuted' || !f.scope || f.scope.indexOf('host:') !== 0) return;
      if (f.kind === 'foothold.linux' || f.kind === 'os.linux' || (f.kind === 'host.os_family' && f.value && String(f.value.family || '').toLowerCase() === 'linux')) {
        isLinuxOnlyScope[f.scope] = (isLinuxOnlyScope[f.scope] === false) ? false : true;
      }
      if (f.kind === 'foothold.windows' || f.kind === 'os.windows' || (f.kind === 'host.os_family' && f.value && String(f.value.family || '').toLowerCase() === 'windows')) {
        isLinuxOnlyScope[f.scope] = false;
      }
    });
    var rejectedPanelSources = Object.create(null);
    var poisonedPanelSources = Object.create(null);
    var hostPanelHealScopes = Object.create(null);
    e.activities.forEach(function (a) {
      if (!a) return;
      var aid = a.action_id || a.actionId || '';
      var cmdS = String(a.command || a.dispatch || '');
      var outS = String(a.stdout || a.raw || a.text || a.output || '');
      var aSc = a.scope || (a.target ? ('host:' + a.target) : '');
      var isPanelAct = aid === 'vestacp-auth-rce' || aid === 'usermin-auth-rce' || aid === 'validate-web-panel'
        || /\/api\/v1\/login\/|:(?:8083|20000|10000)\/login|vesta-rce-exploit|if\s+mode==["']v1_json/i.test(cmdS + '\n' + outS);
      if (isPanelAct) {
        var hasRealLoginOk = /\[\+\]\s*(?:Web\s+auth\s+succeeded\s*\([^)]*origin=https?:\/\/[^\s{)]+|\bLogged\s+in\s+as\s+[A-Za-z0-9_.-]+)|\buid=\d+\([A-Za-z0-9_.-]+\)/i.test(outS)
          && !/\{orig\}|\{u\}|\{P\}|\{vtag\}/.test(outS);
        var hasExplicitLoginFail = /"error"\s*:\s*"Invalid username or password\.?"|\[[!-]\]\s*(?:\[[!-]\]\s*)?Login\s+failed(?::|\s|$)|Invalid username or password/i.test(outS);
        var hasPanelEnvFail = /curl:\s*\(\d+\)|Could not resolve host|\[-\]\s*(?:Request failed|Missing CSRF token|No active Vesta session|VestaCP trigger failed)\b|<div id=["']root["']>|webpackJsonpreact-control-panel|HTTP\/[12](?:\.\d)?\s+(?:40[013]|50\d)/i.test(outS);
        var hasPoisonEcho = /\{(?:orig|vtag|u|P|prod|mode)\}|elif\s+mode==["']usermin["']|\bprint\s*\(\s*f["']\[\+\]/.test(outS);
        if (!hasRealLoginOk && (hasExplicitLoginFail || hasPanelEnvFail || hasPoisonEcho)) {
          if (cmdS) {
            if (hasExplicitLoginFail) rejectedPanelSources[cmdS] = 1;
            else poisonedPanelSources[cmdS] = 1;
          }
          if (aSc) hostPanelHealScopes[aSc] = 1;
          if (a.outcome) {
            a.outcome.kind = hasExplicitLoginFail ? 'rejected' : 'environment-error';
            a.outcome.status = (hasExplicitLoginFail ? 'complete' : 'blocked');
            a.outcome.retireMove = false;
            a.outcome.retireCommand = false;
            a.outcome.retryable = true;
            if (a.outcome.signals) {
              if (hasExplicitLoginFail) { a.outcome.signals.rejected = true; a.outcome.signals.negative = true; }
              else { a.outcome.signals.environment = true; a.outcome.signals.negative = true; }
            }
          }
        }
      }
    });
    // Purge placeholder-poisoned facts and unsubstantiated vuln.usermin facts (where host lacks 20000/MiniServ).
    var userminEvScopes = Object.create(null);
    e.facts.forEach(function (f) {
      if (!f || f.state === 'refuted' || !f.scope || f.scope.indexOf('host:') !== 0) return;
      var sc = f.scope;
      if (f.kind === 'port:20000' || f.kind === 'service.usermin') { userminEvScopes[sc] = 1; return; }
      if (f.kind === 'ports.open' && f.value && Array.isArray(f.value.ports)) {
        if (f.value.ports.some(function (p) { return Number(typeof p === 'object' ? p.port : p) === 20000; })) {
          userminEvScopes[sc] = 1; return;
        }
      }
      if ((f.kind === 'exploit.versioned_banner' || f.kind === 'service.version' || f.kind === 'http.headers' || f.kind === 'http.response' || f.kind === 'web.server') && f.value) {
        var bStr = JSON.stringify(f.value);
        if (/\b(?:MiniServ|Usermin)\b/i.test(bStr) && !/mode==["']usermin["']|\{orig\}/.test(bStr)) {
          userminEvScopes[sc] = 1;
        }
      }
    });
    e.facts = e.facts.filter(function (f) {
      if (!f) return false;
      var fv = f.value || {};
      var sc = f.scope || '';
      if (f.kind === 'host.local_enum' && f.value && f.value.tool === 'winpeas' && sc.indexOf('host:') === 0 && isLinuxOnlyScope[sc] === true) {
        return false;
      }
      if (f.kind === 'loot.material' && f.value) {
        if (Array.isArray(fv.files)) {
          fv.files = fv.files.filter(function (fp) { return fp && !_STOCK_ARCHIVE_RE.test(String(fp)); });
          if (fv.file && _STOCK_ARCHIVE_RE.test(String(fv.file))) fv.file = fv.files[0] || '';
          if (!fv.files.length && !fv.file) return false;
        } else if (fv.file && _STOCK_ARCHIVE_RE.test(String(fv.file))) {
          return false;
        }
      }
      if ((f.kind === 'privesc.writable_script' || f.kind === 'privesc.suspicious_script' || f.kind === 'privesc.custom_binary') && f.value) {
        if (Array.isArray(fv.candidates)) {
          fv.candidates = fv.candidates.filter(function (cand) {
            var cp = String((cand && (cand.path || cand.script_path || cand.custom_bin)) || '');
            return cp && !_VESTA_TEMPLATE_RE.test(cp) && !/\.tpl$|\.stpl$/i.test(cp);
          });
        }
        var p0 = String(fv.path || fv.script_path || fv.custom_bin || '');
        if (_VESTA_TEMPLATE_RE.test(p0) || /\.tpl$|\.stpl$/i.test(p0)) {
          if (!Array.isArray(fv.candidates) || !fv.candidates.length) {
            if (sc) hostPanelHealScopes[sc] = 1;
            return false;
          }
          var nextC = fv.candidates[0];
          fv.path = nextC.path || nextC.script_path || nextC.custom_bin || '';
          if (fv.script_path) fv.script_path = nextC.script_path || fv.path;
          if (fv.custom_bin) fv.custom_bin = nextC.custom_bin || fv.path;
          if (fv.script && nextC.script) fv.script = nextC.script;
          if (fv.binary && nextC.binary) fv.binary = nextC.binary;
          if (fv.dir && nextC.dir) fv.dir = nextC.dir;
        }
      }
      if ((f.kind === 'vuln.usermin' || f.kind === 'vuln.usermin_rce') && sc.indexOf('host:') === 0 && !userminEvScopes[sc]) {
        if (sc) hostPanelHealScopes[sc] = 1;
        return false;
      }
      if (f.source && poisonedPanelSources[f.source] && (/^(?:web\.(?:authenticated|panel_profile|login_form|parameterized)|credential\.(?:validated|available|plaintext)|host\.users|vuln\.usermin|blocker\.rate_limited)$/.test(f.kind || '') || (f.kind === 'http.reachable' && fv.via === 'http-auth-surface'))) {
        return false;
      }
      if (/^(?:web\.authenticated|web\.panel_profile|credential\.(?:validated|validation|available|plaintext|password|candidate))$/.test(f.kind || '')) {
        if (isPoisonVal(fv.origin) || isPoisonVal(fv.vhost) || isPoisonVal(fv.user) || isPoisonVal(fv.username) || isPoisonVal(fv.password) || isPoisonVal(fv.secret)
            || (fv.source === 'source-disclosure' && (fv.password === 'None,' || fv.password === 'test'))
            || (fv.via === 'context-atom' && /\)$/.test(String(fv.password || '')))) {
          if (sc) hostPanelHealScopes[sc] = 1;
          return false;
        }
      }
      if (f.kind === 'host.users' && Array.isArray(fv.users) && fv.users.length && fv.users.every(isPoisonVal)) {
        return false;
      }
      if (f.kind === 'host.users' && Array.isArray(fv.users) && fv.users.some(isPoisonVal)) {
        fv.users = fv.users.filter(function (u) { return !isPoisonVal(u); });
      }
      return true;
    });
    e.credentials = e.credentials.filter(function (c) {
      if (!c) return false;
      if (isPoisonVal(c.user) || isPoisonVal(c.username) || isPoisonVal(c.password) || isPoisonVal(c.secret) || isPoisonVal(c.origin) || isPoisonVal(c.vhost)) {
        var cSc = c.scope || (c.originHost ? ('host:' + c.originHost) : '');
        if (cSc) hostPanelHealScopes[cSc] = 1;
        return false;
      }
      return true;
    });
    if (e.ui.copiedQueue && Array.isArray(e.ui.copiedQueue)) {
      e.ui.copiedQueue = e.ui.copiedQueue.filter(function (q) {
        if (!q || q.actionId !== 'vestacp-auth-rce') return true;
        var qCmd = String(q.cmd || '');
        return !(/name="token"|vesta-rce-exploit|\{(?:orig|u|P|vtag)\}/.test(qCmd));
      });
    }
    var snmpHostsInfo = Object.create(null);
    e.facts.forEach(function (f) {
      if (!f || f.state === 'refuted' || !f.scope || f.scope.indexOf('host:') !== 0) return;
      var sc = f.scope;
      if (!snmpHostsInfo[sc]) snmpHostsInfo[sc] = { contactUsers: [], hasFail2ban: false, hasSnmpExtend: false, hasValidated: false, extendCreds: [] };
      var info = snmpHostsInfo[sc];
      if (f.kind === 'snmp.info' && f.value) {
        var cStr = String(f.value.contact || '');
        var em = /<([^>\s@]+)(?:@[^>\s]+)?>|\b([A-Za-z0-9._-]+)@[A-Za-z0-9.-]+/.exec(cStr);
        var cu = (em && (em[1] || em[2])) || '';
        if (cu && !/^(?:root|admin|administrator|me|support|info|webmaster|hostmaster|postmaster|localhost|example|nobody)$/i.test(cu) && info.contactUsers.indexOf(cu) < 0) {
          info.contactUsers.push(cu);
        }
        var swArr = Array.isArray(f.value.installed_software) ? f.value.installed_software : [];
        swArr.forEach(function (sw) {
          var swS = String(sw || '');
          var f2m = /^fail2ban(?:-(.+))?$/i.exec(swS.trim());
          if (f2m) { info.hasFail2ban = f2m[1] || true; }
        });
      }
      if (f.kind === 'snmp.process_daemon' && f.value && Array.isArray(f.value.daemons)) {
        f.value.daemons.forEach(function (d) {
          if (d && /fail2ban/i.test(String(d.name || d.path || ''))) info.hasFail2ban = info.hasFail2ban || true;
        });
      }
      if ((f.kind === 'exploit.versioned_banner' || f.kind === 'service.version') && f.value) {
        if (/fail2ban/i.test(String(f.value.product || f.value.raw || ''))) info.hasFail2ban = f.value.version || info.hasFail2ban || true;
        (Array.isArray(f.value.all) ? f.value.all : []).forEach(function (item) {
          if (item && /fail2ban/i.test(String(item.product || item.raw || ''))) info.hasFail2ban = item.version || info.hasFail2ban || true;
        });
      }
      if (/^credential\.(?:available|plaintext)$/.test(f.kind) && f.value && (f.value.method === 'snmp-extend' || f.value.via === 'snmp-extend')) {
        info.hasSnmpExtend = true;
        info.extendCreds.push(f);
      }
      if ((f.kind === 'credential.validated' || f.kind === 'web.authenticated') && f.state === 'supported') {
        info.hasValidated = true;
      }
    });
    var unverifiedSnmpScopes = Object.create(null);
    var unverifiedSnmpUsers = Object.create(null);
    Object.keys(snmpHostsInfo).forEach(function (sc) {
      var info = snmpHostsInfo[sc];
      if (info.contactUsers.length) {
        var hasUsersFact = e.facts.some(function (f) {
          return f && f.kind === 'host.users' && f.scope === sc && f.value && Array.isArray(f.value.users)
            && info.contactUsers.every(function (u) { return f.value.users.indexOf(u) >= 0; });
        });
        if (!hasUsersFact) {
          var cvs = [];
          info.contactUsers.forEach(function (u) {
            if (cvs.indexOf(u) < 0) cvs.push(u);
            if (cvs.indexOf(u.toLowerCase()) < 0) cvs.push(u.toLowerCase());
          });
          e.facts.push({
            kind: 'host.users',
            scope: sc,
            state: 'supported',
            source: 'store-normalize-snmp',
            value: { users: info.contactUsers.slice(), via: 'snmp-syscontact', case_variants: cvs }
          });
        }
      }
      if (info.hasFail2ban) {
        var hasF2bFact = e.facts.some(function (f) {
          return f && f.kind === 'defense.control' && f.scope === sc && f.value && /fail2ban|rate_limit/i.test(String(f.value.control || f.value.kind || ''));
        });
        if (!hasF2bFact) {
          e.facts.push({
            kind: 'defense.control',
            scope: sc,
            state: 'supported',
            source: 'store-normalize-snmp',
            value: {
              kind: 'rate_limit',
              control: 'fail2ban',
              product: 'fail2ban',
              version: typeof info.hasFail2ban === 'string' ? info.hasFail2ban : '',
              rate_limited: true,
              via: 'snmp'
            }
          });
        }
      }
      if (info.hasSnmpExtend && !info.hasValidated) {
        var contactMap = Object.create(null);
        info.contactUsers.forEach(function (u) { contactMap[u.toLowerCase()] = u; });
        var needsDowngrade = !!hostPanelHealScopes[sc];
        if (!needsDowngrade) {
          needsDowngrade = info.extendCreds.some(function (cf) {
            var cv = cf.value || {};
            if (cv.requires_validation || cv.unverified_script_arg || cv.unverified) return true;
            var cuLow = String(cv.user || '').toLowerCase();
            return !!(cuLow && contactMap[cuLow] && contactMap[cuLow] !== cv.user);
          });
        }
        if (needsDowngrade) {
          unverifiedSnmpScopes[sc] = contactMap;
          info.extendCreds.forEach(function (cf) {
            var u = cf.value && String(cf.value.user || '').trim();
            if (u) unverifiedSnmpUsers[sc + '|' + u.toLowerCase()] = 1;
          });
        }
      }
    });
    if (Object.keys(unverifiedSnmpScopes).length > 0 || Object.keys(rejectedPanelSources).length > 0 || Object.keys(hostPanelHealScopes).length > 0) {
      e.facts = e.facts.filter(function (f) {
        if (!f) return false;
        if (f.source && rejectedPanelSources[f.source] && (/^web\.(?:login_form|parameterized)$/.test(f.kind || '') || (f.kind === 'http.reachable' && f.value && f.value.via === 'http-auth-surface'))) {
          return false;
        }
        var sc = f.scope || '';
        if (unverifiedSnmpScopes[sc] && f.value) {
          var isSnmpCred = (f.value.method === 'snmp-extend' || f.value.via === 'snmp-extend');
          if (f.kind === 'credential.available' && isSnmpCred) return false;
          if (f.kind === 'credential.plaintext' && isSnmpCred) {
            var uRaw = String(f.value.user || '').trim();
            var cMap = unverifiedSnmpScopes[sc];
            var vars = [];
            if (uRaw) vars.push(uRaw);
            if (uRaw && cMap[uRaw.toLowerCase()] && vars.indexOf(cMap[uRaw.toLowerCase()]) < 0) vars.push(cMap[uRaw.toLowerCase()]);
            if (uRaw && vars.indexOf(uRaw.toLowerCase()) < 0) vars.push(uRaw.toLowerCase());
            f.value = Object.assign({}, f.value, {
              unverified: true,
              unverified_script_arg: true,
              requires_validation: true,
              case_variants: vars
            });
          }
        }
        return true;
      });
      e.credentials = e.credentials.filter(function (c) {
        if (!c) return true;
        var sc = c.scope || (c.originHost ? ('host:' + c.originHost) : '');
        var uLow = String(c.user || c.username || '').toLowerCase();
        if (unverifiedSnmpScopes[sc] && (c.method === 'snmp-extend' || c.via === 'snmp-extend') && unverifiedSnmpUsers[sc + '|' + uLow]) {
          return false;
        }
        return true;
      });
      Object.keys(unverifiedSnmpScopes).concat(Object.keys(hostPanelHealScopes)).forEach(function (sc) {
        var ipHeal = sc.replace(/^host:/, '');
        if (e.contextSelections && e.contextSelections.byTarget && ipHeal in e.contextSelections.byTarget) {
          delete e.contextSelections.byTarget[ipHeal];
        }
        if (e.contextSelections && e.contextSelections.manualByTarget && ipHeal in e.contextSelections.manualByTarget) {
          delete e.contextSelections.manualByTarget[ipHeal];
        }
        if (e.ui.copiedQueue && Array.isArray(e.ui.copiedQueue)) {
          e.ui.copiedQueue = e.ui.copiedQueue.filter(function (q) {
            return !q || !(q.actionId === 'vestacp-auth-rce' && (!q.target || q.target === ipHeal));
          });
        }
        if (e.ui.methodStepByAction && e.ui.methodStepByAction['vestacp-auth-rce'] && e.ui.methodStepByAction['vestacp-auth-rce'].target === ipHeal) {
          delete e.ui.methodStepByAction['vestacp-auth-rce'];
        }
        if (e.ui.methodKeyByAction && e.ui.methodKeyByAction['vestacp-auth-rce'] && e.ui.methodKeyByAction['vestacp-auth-rce'].method === 'classic-curl'
            && (!e.ui.methodKeyByAction['vestacp-auth-rce'].target || e.ui.methodKeyByAction['vestacp-auth-rce'].target === ipHeal)) {
          var hasV1Snap = e.facts.some(function (pf) {
            return pf && pf.scope === sc && pf.kind === 'web.panel_profile' && pf.value && /^(?:v1_form|v1_json)$/i.test(String(pf.value.mode || pf.value.api_style || ''));
          });
          if (hasV1Snap) delete e.ui.methodKeyByAction['vestacp-auth-rce'];
        }
      });
    }
    // 4) Heal partial linux-enum retireCommand, stale credentialNotice banners, false cron on Vesta v-* scripts, and privesc.leads caches.
    var healedPrivescLeadScopes = Object.create(null);
    e.facts = e.facts.filter(function (f) {
      if (!f) return false;
      if ((f.kind === 'privesc.cron' || f.kind === 'privesc.cron_writable') && f.value) {
        var evArr = Array.isArray(f.value.evidence) ? f.value.evidence : (Array.isArray(f.value.jobs) ? f.value.jobs : []);
        if (evArr.length && evArr.every(function (line) {
          var ls = String(line || '');
          return /(?:-rwxrwx---\s+\d+\s+root\s+root\s+.*\bv-|\/dev\/tcp\/|\bfind\s+\/usr\/local\/vesta\b[^\r\n]*-writable)/i.test(ls);
        })) {
          if (f.scope) healedPrivescLeadScopes[f.scope] = 1;
          return false;
        }
      }
      return true;
    });
    Object.keys(hostPanelHealScopes).forEach(function (sc) { healedPrivescLeadScopes[sc] = 1; });
    Object.keys(healedPrivescLeadScopes).forEach(function (sc) {
      var remainingPrivescKinds = [];
      e.facts.forEach(function (f) {
        if (!f || f.state === 'refuted' || f.scope !== sc) return;
        if (/^privesc\./.test(f.kind || '') && f.kind !== 'privesc.leads' && remainingPrivescKinds.indexOf(f.kind) < 0) {
          remainingPrivescKinds.push(f.kind);
        }
      });
      e.facts.forEach(function (f) {
        if (f && f.scope === sc && f.kind === 'privesc.leads' && f.value) {
          f.value = Object.assign({}, f.value, { kinds: remainingPrivescKinds.slice(), count: remainingPrivescKinds.length });
        }
      });
    });
    e.activities.forEach(function (a) {
      if (!a || !a.outcome) return;
      var aid = a.action_id || a.actionId || '';
      if (aid === 'linux-enum' && a.outcome.kind === 'partial' && a.outcome.retireCommand) {
        a.outcome.retireCommand = false;
        a.outcome.retireMove = false;
        a.outcome.conclusive = false;
      }
    });
    if (e.ui && e.ui.credentialNotice && Array.isArray(e.ui.credentialNotice.ids)) {
      var validCredKeys = Object.create(null);
      e.credentials.forEach(function (c) {
        if (c && c.id) validCredKeys[c.id] = 1;
      });
      if (OBOL.context && typeof OBOL.context.credentials === 'function') {
        try {
          OBOL.context.credentials(e).forEach(function (c) { if (c && c.id) validCredKeys[c.id] = 1; });
        } catch (_ce) {}
      }
      var remNoticeIds = e.ui.credentialNotice.ids.filter(function (id) { return !!validCredKeys[id]; });
      if (!remNoticeIds.length) delete e.ui.credentialNotice;
      else e.ui.credentialNotice.ids = remNoticeIds;
    }
    e._rev = (e._rev || 0) + 1;
    if (!e.params.target && e.targets.length === 1 && (e.targets[0].ip || e.targets[0].id)) {
      e.params.target = e.targets[0].ip || e.targets[0].id;
    }
    backfillZeroPortNmapSweeps(e);
    migrateChecklist(e);
    if (OBOL.ports && OBOL.ports.ensure) OBOL.ports.ensure(e);
    if (OBOL.context) OBOL.context.normalize(e);
    if (!e.activeTarget && e.targets.length > 1 && e.params && typeof e.params === 'object') {
      delete e.params.target;
      var postNormHasPin = !!(OBOL.context && typeof OBOL.context.pin === 'function' && OBOL.context.pin(e) !== undefined);
      if (!postNormHasPin) {
        delete e.params.username;
        delete e.params.user;
        delete e.params.password;
        delete e.params.nthash;
        delete e.params.credentialId;
        delete e.params.authRealm;
        delete e.params.auth_realm;
        delete e.params.accountType;
      }
    }
    return e;
  }

  var _STORE_GENERIC_HOST_RE = /^(?:localhost|ip6-localhost|kali|parrot|pentoo|blackarch|commando|exegol|slingshot|attacker|pwnbox|workgroup|mshome|oscp|unknown|none|null)$/i;
  var _STORE_OFFSEC_HOST_RE = /^lab-(?:[a-z0-9]+-)+\d+-(?:ubuntu|debian|kali|centos|fedora|rhel|rocky|alma|almalinux|alpine|arch|suse|opensuse|freebsd|openbsd|win|windows)[a-z0-9._-]*-([a-z][a-z0-9_-]*?)(?:-\d+)+$/i;
  var _STORE_CLIENT_SESSION_SRC_RE = /\breg\s+query\b|PuTTY\\Sessions|SimonTatham|\bcmdkey\b|known_hosts|\.ssh\/config|WinSCP/i;
  var _STORE_REMOTE_BATCH_SRC_RE = /^\s*(?:sudo\s+)?(?:proxychains4?\s+(?:-[^\s]+\s+)*)?(?:nxc|netexec|crackmapexec|cme|impacket-[A-Za-z0-9_-]+|xfreerdp3?|rdesktop|smbclient|rpcclient|ldapsearch|bloodhound-python|certipy(?:-ad)?|hydra|medusa|kerbrute)\b/i;

  function _normDomainScopeStr(sc) {
    var s = String(sc || '').trim();
    if (/^domain:/i.test(s)) return 'domain:' + s.slice(7).trim().replace(/\.$/, '').toLowerCase();
    return s;
  }

  function _cleanStoreHostname(rawHost) {
    if (OBOL._parserCommon && typeof OBOL._parserCommon._clean_target_hostname === 'function') {
      return OBOL._parserCommon._clean_target_hostname(rawHost);
    }
    var raw = String(rawHost || '').trim().replace(/^['"\[\s]+|['"\]\s.]+$/g, '');
    if (!raw || raw.length > 96) return null;
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(raw) || raw.indexOf(':') >= 0 || raw.indexOf('/') >= 0 || raw.indexOf('\\') >= 0) return null;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/.test(raw)) return null;
    var shortRaw = raw.split('.')[0];
    if (!shortRaw || _STORE_GENERIC_HOST_RE.test(shortRaw)) return null;
    var offM = _STORE_OFFSEC_HOST_RE.exec(shortRaw);
    if (offM && offM[1] && !_STORE_GENERIC_HOST_RE.test(offM[1])) {
      return { name: offM[1].toLowerCase(), raw: raw };
    }
    return { name: shortRaw, raw: raw };
  }

  function _computeMultihomedScopes(factsList) {
    var mh = {};
    (factsList || []).forEach(function (f) {
      if (!f || f.state === 'refuted' || !f.scope) return;
      if (f.kind === 'host.multihomed' || f.kind === 'pivot.candidate') {
        mh[f.scope] = true;
      } else if ((f.kind === 'scan.local.interfaces' || f.kind === 'scan.local.routes') && f.value) {
        var subs = Array.isArray(f.value.subnets) ? f.value.subnets.filter(function (s) {
          return s && !/^127\.|^169\.254\.|^0\.0\.0\.0/.test(String(s));
        }) : [];
        if (subs.length >= 2) mh[f.scope] = true;
      }
    });
    return mh;
  }

  var _STORE_NMAP_ARG_FLAGS_RE = /^-(?:p|oN|oX|oG|oA|iL|S|e|D|g|b|PS|PA|PU|PY|PO|--source-port|--datadir|--stylesheet|--min-rate|--max-rate|--min-parallelism|--max-parallelism|--min-hostgroup|--max-hostgroup|--max-retries|--host-timeout|--scan-delay|--max-scan-delay|--top-ports|--port-ratio|--script|--script-args|--script-args-file|--exclude|--excludefile)$/i;
  function extractNmapCmdTargets(rawCmd) {
    if (OBOL.parsers && typeof OBOL.parsers._extract_nmap_cmd_targets === 'function') {
      return OBOL.parsers._extract_nmap_cmd_targets(rawCmd);
    }
    var s = String(rawCmd || '');
    if (!/\bnmap\b/i.test(s)) return [];
    var toks = s.trim().split(/\s+/).filter(Boolean);
    var out = [], seen = {};
    var inNmap = false;
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i].replace(/^['"]+|['";]+$/g, '');
      if (!t) continue;
      if (/^(?:sudo|proxychains4?|time)$/i.test(t)) continue;
      if (/^(?:\/usr\/bin\/)?nmap$/i.test(t)) { inNmap = true; continue; }
      if (!inNmap) continue;
      if (_STORE_NMAP_ARG_FLAGS_RE.test(t)) { i++; continue; }
      if (t.charAt(0) === '-') continue;
      if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(t)) {
        var octs = t.split('.').map(Number);
        if (octs.every(function (n) { return n >= 0 && n <= 255; }) && t !== '0.0.0.0' && t !== '255.255.255.255' && t !== '127.0.0.1') {
          if (!seen[t]) { seen[t] = true; out.push(t); }
        }
      }
    }
    return out;
  }

  function backfillZeroPortNmapSweeps(eng) {
    if (!eng || !Array.isArray(eng.facts)) return;
    var acts = Array.isArray(eng.activities) ? eng.activities : [];
    var hasScanByScope = {};
    var openPortByScope = {};
    var blackholeByScope = {};
    var degByScope = {};
    var sweepSources = [];
    var seenSrc = {};
    eng.facts.forEach(function (f) {
      if (!f || f.state !== 'supported') return;
      if ((f.kind === 'host.os_hint' || f.kind === 'host.os_family' || f.kind === 'host.os') && f.value && /^Ubuntu(?:\s+\d(?:\b|$))?$/i.test(String(f.value.os || '').trim())) {
        f.value.os = 'Ubuntu Linux';
      }
      if (f.scope && (f.kind === 'scan.nmap.quick' || f.kind === 'scan.nmap.full' || f.kind === 'ports.open')) {
        hasScanByScope[f.scope] = true;
      }
      if (f.scope && (f.kind === 'ports.open' || /^port:\d+$/.test(f.kind || ''))) {
        openPortByScope[f.scope] = true;
      }
      if (f.scope && f.kind === 'blocker.pivot_route_blackhole') {
        blackholeByScope[f.scope] = true;
      }
      if (f.scope && f.kind === 'scan.nmap.degraded') {
        degByScope[f.scope] = f;
      }
      if (f.kind === 'scan.nmap.quick' && f.source && !seenSrc[f.source] && /\bnmap\b/i.test(f.source)) {
        seenSrc[f.source] = true;
        sweepSources.push({ cmd: f.source, at: f.created_at || 1 });
      }
    });
    var provenAdDomains = {};
    var linuxScopes = {}, winScopesEarly = {};
    eng.facts.forEach(function (f) {
      if (!f || f.state === 'refuted') return;
      if (f.scope) f.scope = _normDomainScopeStr(f.scope);
      if ((f.kind === 'ad.domain_known' || f.kind === 'ad.domain' || f.kind === 'host.domain') && f.value) {
        var dn = String(f.value.domain || f.value.name || '').trim().replace(/\.$/, '').toLowerCase();
        if (dn && dn.indexOf('.') > 0) provenAdDomains[dn] = true;
      }
      if (f.scope && (f.kind === 'os.linux' || (f.kind === 'host.os_hint' && f.value && f.value.family === 'linux'))) linuxScopes[f.scope] = true;
      if (f.scope && (f.kind === 'os.windows' || (f.kind === 'host.os_hint' && f.value && f.value.family === 'windows'))) winScopesEarly[f.scope] = true;
    });
    if (eng.bloodhound && eng.bloodhound.domain) {
      provenAdDomains[String(eng.bloodhound.domain).trim().replace(/\.$/, '').toLowerCase()] = true;
    }
    var provenAdShortNames = {};
    Object.keys(provenAdDomains).forEach(function (dn) {
      var shortDn = String(dn || '').split('.')[0];
      if (shortDn) provenAdShortNames[shortDn] = true;
    });
    var localHostIpsByShort = {};
    function _regLocalHostAlias(rawName, rawIp) {
      var ipClean = String(rawIp || '').trim();
      var nm = String(rawName || '').trim().toLowerCase().split('.')[0];
      if (!ipClean || !nm || /^\d+$/.test(nm) || /^(?:localhost|workgroup|mshome|target|unknown|dc\d*)$/i.test(nm)) return;
      if (!localHostIpsByShort[nm]) localHostIpsByShort[nm] = [];
      if (localHostIpsByShort[nm].indexOf(ipClean) < 0) localHostIpsByShort[nm].push(ipClean);
    }
    (Array.isArray(eng.targets) ? eng.targets : []).forEach(function (t) {
      if (t && (t.ip || t.id)) {
        _regLocalHostAlias(t.hostname || t.label || '', t.ip || t.id);
      }
    });
    eng.facts.forEach(function (f) {
      if (!f || f.state === 'refuted' || f.kind !== 'host.hostname' || !f.scope || f.scope.indexOf('host:') !== 0 || !f.value) return;
      _regLocalHostAlias(f.value.name || f.value.hostname || '', f.scope.slice(5));
    });
    var localHostIpByShort = {};
    Object.keys(localHostIpsByShort).forEach(function (nm) {
      if (localHostIpsByShort[nm].length === 1 && !provenAdDomains[nm] && !provenAdShortNames[nm]) {
        localHostIpByShort[nm] = localHostIpsByShort[nm][0];
      }
    });
    var linuxOnlyScopes = {};
    Object.keys(linuxScopes).forEach(function (sc) { if (!winScopesEarly[sc]) linuxOnlyScopes[sc] = true; });
    var emailDomainsOnLinux = {};
    var emailUserRe = /^([A-Za-z0-9._+-]{1,64})@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)$/;
    eng.facts.forEach(function (f) {
      if (!f || !f.value) return;
      var em = emailUserRe.exec(String(f.value.user || f.value.email || '').trim());
      if (em && !provenAdDomains[em[2].toLowerCase()] && (linuxOnlyScopes[f.scope] || f.value.method === 'git-diff' || f.value.isEmailLiteral)) {
        emailDomainsOnLinux[em[2].toLowerCase()] = f.scope && f.scope.indexOf('host:') === 0 ? f.scope : '';
      }
      if (f.scope && f.scope.indexOf('domain:') === 0) {
        var fDom = f.scope.slice(7).toLowerCase();
        if (!provenAdDomains[fDom] && f.value.target && linuxOnlyScopes['host:' + f.value.target]) {
          emailDomainsOnLinux[fDom] = 'host:' + f.value.target;
        }
      }
    });
    var mhScopes = _computeMultihomedScopes(eng.facts);
    eng.facts = eng.facts.filter(function (f) {
      if (!f) return false;
      var v = f.value || {};
      if (f.kind === 'host.hostname') {
        var ch = _cleanStoreHostname(v.name || v.hostname || '');
        if (!ch || !ch.name) return false;
        if (v.name && v.name !== ch.name) { v.raw_hostname = v.raw_hostname || v.name; v.name = ch.name; }
        if (v.hostname && v.hostname !== ch.name) { v.raw_hostname = v.raw_hostname || v.hostname; v.hostname = ch.name; }
      }
      if (f.kind === 'host.custom_artifact' && /^[A-Za-z]:\\(?:AM|PM)(?:\s|$)/i.test(String(v.path || v.dir || ''))) {
        return false;
      }
      if ((f.kind === 'access.shell' || f.kind === 'foothold.linux') && v.user) {
        v.user = String(v.user).replace(/^(?:\d{2,4}[_-])+\d+-/, '');
        if (/^(?:\d{2,4}[_-])+\d+$/.test(v.user)) delete v.user;
      }
      if (f.kind === 'privesc.privileged_group' && (v.os === 'linux' || linuxOnlyScopes[f.scope])) {
        v.os = 'linux';
        if (Array.isArray(v.groups)) {
          v.groups = v.groups.filter(function (g) { return g === 'disk' || g === 'shadow'; });
          if (!v.groups.length) return false;
        }
      }
      if (f.kind === 'web.cmdi_confirmed') {
        var cmdiSrc = String(f.source || '');
        if (cmdiSrc && !/\bhttps?:\/\/[^\s'"]+/i.test(cmdiSrc) && !/\b(?:curl|wget|httpie|sqlmap|burp|ysoserial)\b/i.test(cmdiSrc)
            && /\b(?:pty\.spawn|sudo\s+|su\s+-|evil-winrm|nxc\s+|netexec\s+|impacket-)\b/i.test(cmdiSrc)) {
          return false;
        }
      }
      if ((f.kind === 'foothold.windows' || f.kind === 'host.os_hint' || f.kind === 'host.os_family')
          && (v.method === 'xp_cmdshell' || /xp_cmdshell command execution/i.test(String(v.evidence || '')))) {
        var xpIdent = String(v.identity || v.evidence || '');
        if (/\bname\s*:|\\(?:SQLEXPRESS|MSSQLSERVER)\b/i.test(xpIdent) && !/mssql\$(?:sqlexpress|mssqlserver)\b/i.test(xpIdent)) {
          return false;
        }
      }
      if (/^(?:credential\.validated|(?:smb|winrm|rdp|wmi|mssql)\.authenticated)$/.test(f.kind || '') && (v.method === 'pth' || v.nthash || /(?:^|\s)(?:-H|--hashes?)\s+['"]?(?:[0-9a-fA-F]{32}:)?[0-9a-fA-F]{32}\b/i.test(String(f.source || '')))) {
        v.auth_method = 'ntlm_hash';
      }
      if ((f.kind === 'network.subnet_candidate' || f.kind === 'host.arp_neighbor') && v.via === 'context-phase-pivot' && ((_STORE_CLIENT_SESSION_SRC_RE.test(String(f.source || '')) && !mhScopes[f.scope]) || _STORE_REMOTE_BATCH_SRC_RE.test(String(f.source || '')))) {
        return false;
      }
      if (/^(?:credential\.|db\.creds$|ssh\.authenticated$)/.test(f.kind || '')) {
        var uEm = emailUserRe.exec(String(v.user || '').trim());
        if (uEm && !provenAdDomains[uEm[2].toLowerCase()] && f.kind !== 'credential.candidate') {
          v.email = v.email || uEm[0];
          v.isEmailLiteral = true;
          v.user = uEm[1];
        }
        var dCheck = String(v.domain || v.realm || v.authRealm || (f.scope && f.scope.indexOf('domain:') === 0 ? f.scope.slice(7) : '') || '').trim().toLowerCase();
        if (dCheck && !provenAdDomains[dCheck] && (emailDomainsOnLinux[dCheck] !== undefined || (v.target && linuxOnlyScopes['host:' + v.target]))) {
          if (f.scope && f.scope.indexOf('domain:') === 0) {
            f.scope = v.target ? ('host:' + v.target) : (emailDomainsOnLinux[dCheck] || 'engagement');
          }
          delete v.domain;
          delete v.realm;
          delete v.authRealm;
        }
        var scHostDom = (f.scope && f.scope.indexOf('domain:') === 0) ? f.scope.slice(7).toLowerCase() : '';
        var vDomLow = String(v.domain || '').trim().toLowerCase().replace(/\.$/, '');
        var localHostKey = (scHostDom && localHostIpByShort[scHostDom] && !provenAdDomains[scHostDom] && !provenAdShortNames[scHostDom])
          ? scHostDom
          : ((vDomLow && vDomLow.indexOf('.') < 0 && localHostIpByShort[vDomLow] && !provenAdDomains[vDomLow] && !provenAdShortNames[vDomLow] && (!f.scope || f.scope === 'domain:' + vDomLow || f.scope === 'host:' + (v.target || v.originHost || localHostIpByShort[vDomLow]))) ? vDomLow : '');
        if (localHostKey) {
          var healHostIp = String(v.target || v.originHost || localHostIpByShort[localHostKey] || '').trim();
          if (healHostIp) {
            f.scope = 'host:' + healHostIp;
            v.accountType = 'local';
            v.targetBinding = v.targetBinding || healHostIp;
            v.originHost = v.originHost || healHostIp;
            if (!v.realm) v.realm = localHostKey;
            delete v.domain;
          }
        }
      }
      return true;
    });
    if (Array.isArray(eng.credentials)) {
      var dedupCreds = [], seenCredKey = {};
      eng.credentials.forEach(function (c) {
        if (!c) return;
        if (c.scope) c.scope = _normDomainScopeStr(c.scope);
        var cEm = emailUserRe.exec(String(c.user || '').trim());
        if (cEm && !provenAdDomains[cEm[2].toLowerCase()]) {
          c.email = c.email || cEm[0];
          c.isEmailLiteral = true;
          c.user = cEm[1];
        }
        var cdLow = String(c.domain || '').trim().toLowerCase().replace(/\.$/, '');
        if (cdLow && !provenAdDomains[cdLow] && emailDomainsOnLinux[cdLow] !== undefined) {
          c.domain = '';
          c.realmHint = '';
          c.inferredDomain = false;
          if (c.scope && c.scope.indexOf('domain:') === 0 && emailDomainsOnLinux[cdLow]) {
            c.scope = emailDomainsOnLinux[cdLow];
          }
        }
        var csDomLow = (c.scope && c.scope.indexOf('domain:') === 0) ? c.scope.slice(7).toLowerCase() : '';
        var cdHealKey = (csDomLow && localHostIpByShort[csDomLow] && !provenAdDomains[csDomLow] && !provenAdShortNames[csDomLow])
          ? csDomLow
          : ((cdLow && cdLow.indexOf('.') < 0 && localHostIpByShort[cdLow] && !provenAdDomains[cdLow] && !provenAdShortNames[cdLow]) ? cdLow : '');
        if (cdHealKey) {
          var healCredIp = String(c.originHost || c.targetBinding || localHostIpByShort[cdHealKey] || '').trim();
          if (healCredIp) {
            c.scope = 'host:' + healCredIp;
            c.originHost = healCredIp;
            c.targetBinding = c.targetBinding || healCredIp;
            c.accountType = 'local';
            c.realm = c.realm || cdHealKey;
            c.domain = '';
            c.inferredDomain = false;
          }
        }
        var ck = [String(c.user || '').toLowerCase(), String(c.domain || '').toLowerCase(), String(c.secret || c.password || ''), String(c.nthash || ''), String(c.targetBinding || c.computer || '')].join('|');
        if (seenCredKey[ck]) return;
        seenCredKey[ck] = true;
        dedupCreds.push(c);
      });
      eng.credentials = dedupCreds;
    }
    ((eng.targets) || []).forEach(function (t) {
      if (!t) return;
      if (t.os && /^Ubuntu(?:\s+\d(?:\b|$))?$/i.test(String(t.os).trim())) {
        t.os = 'Ubuntu Linux';
      }
      if (t.hostname) {
        var cleanTh = _cleanStoreHostname(t.hostname);
        t.hostname = cleanTh ? cleanTh.name : '';
      }
    });
    function hasScopedFact(sc, kind) {
      return eng.facts.some(function (f) { return f && f.state === 'supported' && f.scope === sc && f.kind === kind; });
    }
    var nmapAeroSources = {};
    var reportedInActsByScope = {};
    var openFlagCmdByScope = {};
    acts.forEach(function (a) {
      if (!a) return;
      var cmd = String(a.command || a.dispatch || '');
      var out = String(a.output || a.stdout || '');
      if (/\bnmap\b/i.test(cmd)) {
        delete a.errorFix;
        if (Array.isArray(a.produced)) {
          a.produced = a.produced.filter(function (pk) { return pk !== 'blocker.name_resolution' && pk !== 'blocker.dns' && pk !== 'blocker.service_unavailable'; });
        }
        if (a.outcome) {
          delete a.outcome.errorFix;
          a.outcome.errorFixes = [];
          if (Array.isArray(a.outcome.established)) {
            a.outcome.established = a.outcome.established.filter(function (ek) { return ek !== 'blocker.name_resolution' && ek !== 'blocker.dns' && ek !== 'blocker.service_unavailable'; });
          }
          var hasOmittedOpenOutcome = !!(a.outcome && a.outcome.kind === 'partial' && /Nmap --open hid/i.test(String(a.outcome.title || '')));
          var isDegNmapAct = hasOmittedOpenOutcome || (Array.isArray(a.produced) && a.produced.indexOf('scan.nmap.degraded') >= 0 && a.produced.indexOf('ports.open') < 0 && a.produced.indexOf('scan.nmap.version') < 0);
          if (!isDegNmapAct && a.outcome.kind === 'partial' && ((a.outcome.signals && a.outcome.signals.completed) || /\bNmap scan report for\s+/i.test(out))) {
            a.outcome.kind = 'success';
            a.outcome.status = 'complete';
            a.outcome.conclusive = true;
            a.outcome.retireCommand = true;
            a.outcome.retryable = false;
            a.outcome.title = 'Supported observations recognized';
            a.outcome.summary = 'The output supports the recorded observations.';
            a.outcome.detail = 'Only the listed observations are established. Unreported capabilities remain unproven.';
            a.outcome.next = 'continue';
            if (a.outcome.signals) a.outcome.signals.environment = false;
          }
        }
      }
      if ((a.action_id === 'mssql-linked-server' || /\b(?:sys\.servers|is_linked)\b/i.test(cmd))
          && /\b(?:sys\.servers|is_linked)\b/i.test(cmd + '\n' + out)
          && !/\bis_linked['"]?\s*[:=|]\s*['"]?(?:True|1)\b/i.test(out)
          && (!Array.isArray(a.produced) || (a.produced.indexOf('mssql.linked_servers') < 0 && a.produced.indexOf('db.linked_server') < 0))
          && !/SQLNCLI|MSOLEDBSQL|SQLOLEDB/i.test(out)) {
        if (Array.isArray(a.produced)) {
          a.produced = a.produced.filter(function (pk) { return pk !== 'foothold.windows'; });
        }
        if (a.outcome && a.outcome.kind === 'success') {
          a.outcome.kind = 'completed-negative';
          a.outcome.status = 'complete';
          a.outcome.conclusive = true;
          a.outcome.retireCommand = true;
          a.outcome.retireMove = true;
          a.outcome.retryable = false;
          a.outcome.title = 'Authenticated to MSSQL; no linked servers configured';
          a.outcome.summary = 'The sys.servers / enum_links query returned no remote linked servers for this identity.';
          a.outcome.detail = 'MSSQL login succeeded, but no trusted linked-server pivot exists on this instance.';
          if (Array.isArray(a.outcome.established)) {
            a.outcome.established = a.outcome.established.filter(function (ek) { return ek !== 'foothold.windows'; });
          }
        }
      }
      if (/\bnmap\b/i.test(cmd) && /\baerospike\b/i.test(out)) {
        nmapAeroSources[cmd] = true;
      }
      if (/\bNmap scan report for\s+/i.test(out)) {
        var hasSvOut = /(?:^|\s)-s[A-Za-z]*V|\s-A\b/i.test(cmd) || /\bService detection performed\b/i.test(out);
        var vChunks = out.split(/(?=^\s*Nmap scan report for\s+)/im).filter(function (c) { return /^\s*Nmap scan report for\s+/i.test(c); });
        vChunks.forEach(function (vc) {
          var vFirstLn = vc.split(/\r?\n/, 1)[0] || '';
          var vIpM = /\b((?:\d{1,3}\.){3}\d{1,3})\b/.exec(vFirstLn);
          var vIp = vIpM ? vIpM[1] : (vChunks.length === 1 ? String(a.target || '') : '');
          if (!vIp) return;
          var vSc = 'host:' + vIp;
          var vcHasOpen = /^[ \t]*\d{1,5}\/(?:tcp|udp)[ \t]+open(?:\|\S+)?\b/im.test(vc);
          if (!vcHasOpen) return;
          if ((hasSvOut || /^\s*3000\/tcp\s+open\s+ppp\?/im.test(vc)) && !hasScopedFact(vSc, 'scan.nmap.version')) {
            eng.facts.push({ kind: 'scan.nmap.version', scope: vSc, state: 'supported', source: cmd || 'nmap', created_at: a.at || 1, value: { profile: 'service-version' } });
          }
        });
      }
    });
    eng.facts = eng.facts.filter(function (f) {
      if (!f) return false;
      var k = String(f.kind || '');
      var src = String(f.source || '');
      var v = f.value || {};
      if (k === 'ad.acl_lead' && v.principal && /^(?:HKLM|HKCU|HKCR|HKU|HKCC|HKEY_[A-Z_]+)\\/i.test(String(v.principal))) {
        return false;
      }
      if (k === 'http.methods' && Array.isArray(v.methods) && v.methods.some(function (m) { return /[\\/:.]/.test(String(m || '')); })) {
        return false;
      }
      if ((k === 'smb.shares' || k === 'smb.readable_share' || k === 'smb.writable_share') && v.via === 'shape' && /winpeas|windows-enum|tee-object/i.test(src)) {
        return false;
      }
      if ((k === 'blocker.name_resolution' || k === 'blocker.dns' || k === 'blocker.service_unavailable') && (/\bnmap\b/i.test(src) || v.domain === '.' || v.hostname === '.')) {
        return false;
      }
      var hasVerOnScope = !!(f.scope && hasScopedFact(f.scope, 'scan.nmap.version'));
      var isNmapNoAero = /\bnmap\b/i.test(src) && !nmapAeroSources[src];
      if (!hasVerOnScope) {
        if (k === 'vuln.aerospike' || k === 'aerospike.reachable' || k === 'service.aerospike' || k === 'service.aerospike-fabric' || k === 'service.aerospike-info') {
          if (v.via === 'nmap-port-triad' || isNmapNoAero) return false;
        }
        if ((k === 'port:3000' || k === 'port:3001' || k === 'port:3003') && v) {
          if (/^aerospike/i.test(String(v.service || '')) || /Aerospike/i.test(String(v.version || ''))) {
            if (k === 'port:3000') { v.service = 'ppp'; v.version = ''; }
            else if (k === 'port:3001') { v.service = 'nessus'; v.version = ''; }
            else if (k === 'port:3003') { v.service = 'cgms'; v.version = ''; }
          }
        }
      }
      return true;
    });
    var winScopes = {};
    eng.facts.forEach(function (f) {
      if (f && f.state === 'supported' && f.scope && (f.kind === 'os.windows' || (f.kind === 'host.os_hint' && f.value && f.value.family === 'windows'))) {
        winScopes[f.scope] = true;
      }
    });
    if (Object.keys(winScopes).length) {
      eng.facts = eng.facts.filter(function (f) {
        if (!f || !winScopes[f.scope]) return true;
        var src = String(f.source || '');
        if (!/\bnxc\s+ssh\b/i.test(src)) return true;
        var hIp = f.scope.slice(5);
        var sshPart = (src.split(/;|\n/).filter(function (s) { return /\bnxc\s+ssh\b/i.test(s); })[0]) || '';
        if (sshPart && sshPart.indexOf(hIp) >= 0) return true;
        if (f.kind === 'os.linux' || f.kind === 'ssh.reachable' || f.kind === 'ssh.banner' || f.kind === 'port:22' || f.kind === 'service.version' || f.kind === 'exploit.versioned_banner') return false;
        if ((f.kind === 'host.os_hint' || f.kind === 'host.os_family' || f.kind === 'host.os') && f.value && f.value.family === 'linux') return false;
        return true;
      });
      Object.keys(winScopes).forEach(function (wSc) {
        if (!hasScopedFact(wSc, 'os.windows')) {
          eng.facts.push({ kind: 'os.windows', scope: wSc, state: 'supported', source: 'nmap', created_at: 1, value: { family: 'windows' } });
        }
      });
    }
    acts.forEach(function (a) {
      if (!a) return;
      var cmd = String(a.command || a.dispatch || '');
      var out = String(a.output || a.stdout || '');
      var aid = String(a.action_id || a.actionId || '');
      if (/(?:^|\s)(?:-H|--hashes?)\s+['"]?(?:[0-9a-fA-F]{32}:)?[0-9a-fA-F]{32}\b/i.test(cmd)) {
        var nxcPthRe = /^\s*(SMB|WINRM|RDP|MSSQL|WMI|LDAP)\s+(\d{1,3}(?:\.\d{1,3}){3})\s+\d+\s+\S+\s+\[\+\]\s+(?:([^\s\\:]+)\\)?([^\s:]+):([0-9a-fA-F]{32})(?:\s+\(Pwn3d!\))?/gim;
        var pm;
        while ((pm = nxcPthRe.exec(out)) !== null) {
          var pSc = 'host:' + pm[2];
          var pAdmin = /\(Pwn3d!\)/i.test(pm[0]);
          if (!eng.facts.some(function (ef) { return ef && ef.kind === 'auth.pass_the_hash' && ef.scope === pSc && ef.value && String(ef.value.user || '').toLowerCase() === pm[4].toLowerCase(); })) {
            eng.facts.push({ kind: 'auth.pass_the_hash', scope: pSc, state: 'supported', source: cmd, created_at: a.at || 1, value: { user: pm[4], domain: pm[3] || '', service: pm[1].toLowerCase(), admin: pAdmin, method: 'pth' } });
          }
        }
        if (/\bevil-winrm\b/i.test(cmd) && a.target && /\*Evil-WinRM\*\s+PS\s+/i.test(out)) {
          var ewSc = 'host:' + a.target;
          var ewU = (/(?:^|\s)-u\s+['"]?([^\s'"]+)/i.exec(cmd) || [])[1] || 'Administrator';
          var ewAdmin = /PS\s+[A-Za-z]:\\Users\\Administrator\b/i.test(out) || /^administrator$/i.test(ewU);
          if (!eng.facts.some(function (ef) { return ef && ef.kind === 'auth.pass_the_hash' && ef.scope === ewSc; })) {
            eng.facts.push({ kind: 'auth.pass_the_hash', scope: ewSc, state: 'supported', source: cmd, created_at: a.at || 1, value: { user: ewU, service: 'winrm', tool: 'evil-winrm', admin: ewAdmin, method: 'pth' } });
          }
        }
      }
      if (/\bNmap scan report for\s+/i.test(out)) {
        var rChunks = out.split(/(?=^\s*Nmap scan report for\s+)/im).filter(function (c) { return /^\s*Nmap scan report for\s+/i.test(c); });
        rChunks.forEach(function (rc) {
          var firstLn = rc.split(/\r?\n/, 1)[0] || '';
          var ipM = /\b((?:\d{1,3}\.){3}\d{1,3})\b/.exec(firstLn);
          var hIp = ipM ? ipM[1] : (rChunks.length === 1 ? String(a.target || '') : '');
          if (!hIp) return;
          var sc = 'host:' + hIp;
          if (/^\|\s*http-git:/im.test(rc) && /Git repository found!/i.test(rc) && !hasScopedFact(sc, 'http.exposed')) {
            var gitUrl = 'http://' + hIp + '/.git/';
            eng.facts.push({ kind: 'http.exposed', scope: sc, state: 'supported', source: cmd || 'nmap', created_at: a.at || 1, value: { kind: 'git', url: gitUrl, path: '/.git/', port: 80, tool: 'nmap' } });
            eng.facts.push({ kind: 'web.exposed_artifact', scope: sc, state: 'supported', source: cmd || 'nmap', created_at: a.at || 1, value: { paths: ['/.git/'], urls: [gitUrl], count: 1 } });
          }
          var cnHostFound = '';
          var cnHostVia = '';
          var nbStM = /^\s*\|?_?\s*nbstat:\s*NetBIOS name:\s*([A-Za-z0-9_.-]+)/im.exec(rc);
          if (nbStM && nbStM[1]) {
            var nbCl = _cleanStoreHostname(nbStM[1]);
            if (nbCl && nbCl.name) { cnHostFound = nbCl.name; cnHostVia = 'nbstat'; }
          }
          if (!cnHostFound) {
            var rptHdrM = /^\s*Nmap scan report for\s+([A-Za-z0-9][A-Za-z0-9_-]{0,62})\s+\(\d{1,3}(?:\.\d{1,3}){3}\)/im.exec(firstLn);
            if (rptHdrM && rptHdrM[1]) {
              var rptCl = _cleanStoreHostname(rptHdrM[1]);
              if (rptCl && rptCl.name) { cnHostFound = rptCl.name; cnHostVia = 'nmap-report'; }
            }
          }
          if (!cnHostFound) {
            var cnM = /\bcommonName=([^\/\r\n"']+?)(?:\/|\s*(?:countryName|stateOrProvinceName|localityName|organizationName|organizationalUnitName|emailAddress|Subject Alternative Name|Not valid|=)|\r|\n|"|'|$)/i.exec(rc);
            var rawCnVal = cnM ? cnM[1].trim() : '';
            var isPoisonCn = !rawCnVal;
            if (!isPoisonCn && OBOL._parserCommon && typeof OBOL._parserCommon._isPoisonSslCertHost === 'function') {
              var rcSvcTokens = {};
              rc.replace(/^\s*\d+\/(?:tcp|udp)\s+open\s+([^\r\n]+)/gim, function (_, rest) {
                rest.toLowerCase().split(/[^a-z0-9-]+/).forEach(function (tok) { if (tok.length >= 2) rcSvcTokens[tok] = true; });
                return '';
              });
              isPoisonCn = OBOL._parserCommon._isPoisonSslCertHost(rawCnVal, rcSvcTokens);
            } else if (!isPoisonCn) {
              isPoisonCn = /[\s(),@_]/.test(rawCnVal) || /^[^.]+\.$/.test(rawCnVal);
            }
            var cnClean = !isPoisonCn ? _cleanStoreHostname(rawCnVal) : null;
            if (cnClean && cnClean.name && !/^(?:localhost|ubuntu\d*|debian\d*|kali\d*|centos\d*|fedora\d*|redhat|windows|server|admin|root|test|example|default|docker|traefik.*|ingress|kubernetes|pfsense|opnsense|fortinet|plesk|cpanel|proxmox|truenas|synology|qnap|cloudbase-init|ims|appmanager|applicationsmanager|freeswitch|splunkserverdefaultcert|minikube|htb|local|wmsvc(?:-.*)?|sharepoint|common)$/i.test(cnClean.name)) {
              cnHostFound = cnClean.name.toLowerCase();
              cnHostVia = 'tls-cert';
            }
          }
          if (cnHostFound && !hasScopedFact(sc, 'host.hostname')) {
            eng.facts.push({ kind: 'host.hostname', scope: sc, state: 'supported', source: cmd || 'nmap', created_at: a.at || 1, value: { hostname: cnHostFound, source: cnHostVia, via: cnHostVia } });
            ((eng.targets) || []).forEach(function (t) { if ((t.ip || t.id) === hIp && !t.hostname) t.hostname = cnHostFound; });
          }
          var pvM = /\bProduct_Version:\s*(10\.0\.(\d+)|6\.([123])\.(\d+))\b/i.exec(rc);
          if (pvM) {
            var bNum = pvM[2] ? parseInt(pvM[2], 10) : 0;
            var osLabel = '';
            if (bNum >= 22000) osLabel = 'Windows 11 / Server 2022 (Build ' + bNum + ')';
            else if (bNum >= 19041) osLabel = 'Windows 10 / Server 2019 (Build ' + bNum + ')';
            else if (bNum >= 17763) osLabel = 'Windows Server 2019 / Win 10 (Build ' + bNum + ')';
            else if (bNum >= 14393) osLabel = 'Windows Server 2016 / Win 10 (Build ' + bNum + ')';
            else if (bNum > 0) osLabel = 'Windows 10 / Server (Build ' + bNum + ')';
            else if (pvM[3] === '3') osLabel = 'Windows 8.1 / Server 2012 R2';
            else if (pvM[3] === '2') osLabel = 'Windows 8 / Server 2012';
            else if (pvM[3] === '1') osLabel = 'Windows 7 / Server 2008 R2';
            if (osLabel) {
              var hasRichOs = eng.facts.some(function (f) { return f && f.state === 'supported' && f.scope === sc && (f.kind === 'host.os_hint' || f.kind === 'host.os') && f.value && /\(Build\s+\d+\)/i.test(String(f.value.os || '')); });
              if (!hasRichOs) {
                eng.facts.push({ kind: 'host.os_hint', scope: sc, state: 'supported', source: cmd || 'nmap', created_at: a.at || 1, value: { family: 'windows', os: osLabel } });
              }
              ((eng.targets) || []).forEach(function (t) {
                if ((t.ip || t.id) === hIp && (!t.os || t.os === 'Windows' || (winScopes[sc] && /Ubuntu|Linux/i.test(t.os)))) t.os = osLabel;
              });
            }
          }
          var nbDomM = /\bNetBIOS_Domain_Name:\s*([^\r\n]+)/i.exec(rc);
          var nbCompM = /\bNetBIOS_Computer_Name:\s*([^\r\n]+)/i.exec(rc);
          var dnsDomM = /\bDNS_Domain_Name:\s*([^\r\n]+)/i.exec(rc);
          var dnsCompM = /\bDNS_Computer_Name:\s*([^\r\n]+)/i.exec(rc);
          var wgLineM = /\bWorkgroup:\s*([A-Za-z0-9._-]+)\b/i.exec(rc);
          var nbDom = nbDomM ? nbDomM[1].trim() : '';
          var nbComp = nbCompM ? nbCompM[1].trim() : '';
          var dnsDom = dnsDomM ? dnsDomM[1].trim().replace(/\.$/, '') : '';
          var dnsComp = dnsCompM ? dnsCompM[1].trim().replace(/\.$/, '') : '';
          var isStandaloneNtlm = (nbDom && nbComp && nbDom.toLowerCase() === nbComp.toLowerCase() && (!dnsDom || dnsDom.indexOf('.') < 0))
            || (dnsDom && dnsComp && dnsDom.toLowerCase() === dnsComp.toLowerCase() && dnsDom.indexOf('.') < 0)
            || (/^workgroup$/i.test(nbDom))
            || (wgLineM && /^workgroup$/i.test(wgLineM[1]));
          if (isStandaloneNtlm && !hasScopedFact(sc, 'host.domain') && !hasScopedFact(sc, 'ad.domain_known') && !hasScopedFact(sc, 'host.workgroup')) {
            eng.facts.push({ kind: 'host.workgroup', scope: sc, state: 'supported', source: cmd || 'nmap', created_at: a.at || 1, value: { workgroup: 'WORKGROUP', label: 'WORKGROUP (Standalone)', standalone: true } });
          }
          if (/^\s*1978\/tcp\s+open\b/im.test(rc) && /\bsystem\s+windows\s+\d+\.\d+\b/i.test(rc) && !hasScopedFact(sc, 'vuln.wifi_mouse')) {
            eng.facts.push({ kind: 'vuln.wifi_mouse', scope: sc, state: 'supported', source: cmd || 'nmap', created_at: a.at || 1, value: { cve: 'EDB-50972', product: 'WiFi Mouse Server', port: 1978 } });
          }
          if (hasScopedFact(sc, 'scan.nmap.version') && /^\s*3000\/tcp\s+open\b/im.test(rc) && /^\s*3001\/tcp\s+open\b/im.test(rc) && /^\s*3003\/tcp\s+open\b/im.test(rc)) {
            if (!hasScopedFact(sc, 'port:3000')) eng.facts.push({ kind: 'port:3000', scope: sc, state: 'supported', source: cmd || 'nmap', created_at: a.at || 1, value: { port: 3000, protocol: 'tcp', service: 'aerospike', version: 'Aerospike cluster service (port triad 3000/3001/3003)' } });
            if (!hasScopedFact(sc, 'port:3001')) eng.facts.push({ kind: 'port:3001', scope: sc, state: 'supported', source: cmd || 'nmap', created_at: a.at || 1, value: { port: 3001, protocol: 'tcp', service: 'aerospike-fabric', version: 'Aerospike fabric port' } });
            if (!hasScopedFact(sc, 'port:3003')) eng.facts.push({ kind: 'port:3003', scope: sc, state: 'supported', source: cmd || 'nmap', created_at: a.at || 1, value: { port: 3003, protocol: 'tcp', service: 'aerospike-info', version: 'Aerospike info port' } });
          }
        });
      }
      var lgAddActM = /\bnet(?:\.exe)?\s+localgroup\s+['"]?Administrators['"]?\s+['"]?([^\s'"]+)['"]?\s+\/add\b/i.exec(cmd + '\n' + out);
      var stPc = OBOL && OBOL._parserCommon;
      var stAdmCheck = (stPc && typeof stPc._verify_local_admin_stage === 'function')
        ? stPc._verify_local_admin_stage(out, cmd, lgAddActM ? lgAddActM[1] : '')
        : null;
      var hasPotatoLgSuccess = false;
      if (stAdmCheck) {
        if (stAdmCheck.hasListing) {
          hasPotatoLgSuccess = !!(stAdmCheck.memberConfirmed && !stAdmCheck.hardDenial);
        } else {
          hasPotatoLgSuccess = !!(stAdmCheck.verifiedOk
            && ((lgAddActM && !/\/domain\b/i.test(lgAddActM[0])) || stAdmCheck.hasCreateProcessOk || /===\s*OBOL_SYSTEM_SWEEP_COMPLETE\s*===/i.test(out)));
        }
      } else {
        var lgHasExplicitDenial = /\b(?:Access is denied|Access to the path\b[^\r\n]*\bis denied|is not recognized as|CommandNotFoundException|The term\s+['"][^'"]+['"]\s+is not recognized|System error\s+(?:5|1317|1387|2221|2224)|CreateNamedPipe\s+failed|ImpersonateNamedPipeClient\s+failed|CreateProcess(?:WithTokenW|AsUser\w*)\s*\(?\)?\s*(?:\[\-\]|failed|error)|Cannot\s+create\s+(?:process|named pipe)|Operation failed or timed out)\b/i.test(out)
          || (stPc && typeof stPc._has_obol_local_admin_failed === 'function' ? stPc._has_obol_local_admin_failed(out) : /^[ \t]*OBOL_LOCAL_ADMIN_FAILED[ \t]*$/im.test(out));
        var lgHdrM = /\bAlias name\s+administrators\b[\s\S]*?\bMembers\b\s*\r?\n[-\s]+\r?\n([\s\S]*?)(?:\r?\n\s*The command completed successfully\.|$)/i.exec(out);
        var lgMemberConfirmed = false;
        if (lgHdrM && lgAddActM) {
          var normActPrin = String(lgAddActM[1] || '').trim().replace(/^.*\\/, '').split('@')[0].toLowerCase();
          var memberLines = String(lgHdrM[1] || '').split(/\r?\n/).map(function (ln) {
            return ln.trim().replace(/^.*\\/, '').split('@')[0].toLowerCase();
          }).filter(Boolean);
          lgMemberConfirmed = !!(normActPrin && memberLines.indexOf(normActPrin) >= 0);
        }
        if (lgHdrM) {
          hasPotatoLgSuccess = lgMemberConfirmed && !lgHasExplicitDenial;
        } else {
          hasPotatoLgSuccess = (/The command completed successfully\./i.test(out) || /System error\s+1378\b/i.test(out))
            && !lgHasExplicitDenial
            && !/FullyQualifiedErrorId\s*:\s*NativeCommandError|\bRemoteException\b/i.test(out)
            && ((lgAddActM && !/\/domain\b/i.test(lgAddActM[0])) || /\[\+\]\s*CreateProcess(?:WithTokenW|AsUser\w*)\s*(?:\(\))?\s*OK\b|===\s*OBOL_SYSTEM_SWEEP_COMPLETE\s*===/i.test(out));
        }
      }
      if (hasPotatoLgSuccess) {
        var lgScope = a.scope && a.scope.indexOf('host:') === 0 ? a.scope : (a.target ? ('host:' + a.target) : '');
        if (lgScope) {
          var rawLgPrin = lgAddActM ? lgAddActM[1].trim() : String((eng.params && (eng.params.user || eng.params.username)) || 'system').trim();
          var cleanLgPrin = rawLgPrin.replace(/^.*\\/, '').split('@')[0] || 'system';
          var hasLgAdminFact = eng.facts.some(function (f) {
            return f && f.state === 'supported' && f.scope === lgScope && f.kind === 'access.admin' && f.value && f.value.authorizationProof === 'net-localgroup-administrators';
          });
          if (!hasLgAdminFact) {
            var admBackfillVal = { user: cleanLgPrin, username: cleanLgPrin, principal: rawLgPrin, domain: '', method: 'seimpersonate', authorizationProof: 'net-localgroup-administrators', localgroupAdded: true };
            var uAddStM = /\bnet(?:\.exe)?\s+user\s+["']?([A-Za-z0-9_.-]+)["']?\s+([^\s"'&|;]+)\s+(?:\/domain\s+)?\/add/i.exec(cmd + '\n' + out);
            if (uAddStM && uAddStM[1] && uAddStM[2] && uAddStM[1].toLowerCase() === cleanLgPrin.toLowerCase() && OBOL.facts && typeof OBOL.facts.fingerprint === 'function') {
              admBackfillVal.credentialFingerprint = OBOL.facts.fingerprint(JSON.stringify(['', cleanLgPrin.toLowerCase(), 'password', String(uAddStM[2])]));
              admBackfillVal.secretFingerprint = OBOL.facts.fingerprint('pw:' + String(uAddStM[2]));
            }
            eng.facts.push({ kind: 'access.admin', scope: lgScope, state: 'supported', source: cmd || 'seimpersonate', created_at: a.at || 1, value: admBackfillVal });
          }
        }
      }
      var actIp = (a.scope && String(a.scope).indexOf('host:') === 0) ? String(a.scope).slice(5) : String(a.target || (Array.isArray(a.targets) && a.targets.length === 1 ? a.targets[0] : '') || '');
      if (actIp && !hasScopedFact('host:' + actIp, 'host.hostname')) {
        var unM = /\bLinux\s+([A-Za-z0-9][A-Za-z0-9._-]{0,95})\s+[2-6]\.\d+\.\d+/i.exec(out)
          || /(?:^|\r?\n)\s*[A-Za-z0-9_.-]+@([A-Za-z0-9][A-Za-z0-9._-]{1,95}):[^\r\n$#]*[$#]/.exec(out);
        if (unM && unM[1]) {
          var chAct = _cleanStoreHostname(unM[1]);
          if (chAct && chAct.name) {
            var hnVal = { name: chAct.name, hostname: chAct.name, via: 'shell-enum' };
            if (chAct.raw && chAct.raw.toLowerCase() !== chAct.name.toLowerCase()) hnVal.raw_hostname = chAct.raw;
            eng.facts.push({ kind: 'host.hostname', scope: 'host:' + actIp, state: 'supported', source: cmd || 'shell-enum', created_at: a.at || 1, value: hnVal });
            ((eng.targets) || []).forEach(function (t) { if ((t.ip || t.id) === actIp && !t.hostname) t.hostname = chAct.name; });
          }
        }
      }
      if (/\(\s*name\s*:/i.test(out) && /\(\s*domain\s*:/i.test(out)) {
        var nxcWgRe = /^\s*(?:SMB|WINRM|RDP|LDAP|MSSQL|WMI|SSH|FTP)\s+(\d{1,3}(?:\.\d{1,3}){3})\b[^\r\n]*/gim, nxcM;
        while ((nxcM = nxcWgRe.exec(out)) !== null) {
          var nxcIp = nxcM[1];
          var nxcLine = nxcM[0];
          var nxcNameM = /\(name:([^)\s]+)\)/i.exec(nxcLine);
          var nxcDomM = /\(domain:([^)]+)\)/i.exec(nxcLine);
          var nxcName = nxcNameM ? nxcNameM[1].trim() : '';
          var nxcDom = nxcDomM ? nxcDomM[1].trim() : '';
          var isWgBanner = !!(nxcDom && nxcDom !== 'None' && nxcDom !== '-'
            && ((nxcName && nxcName.toLowerCase() === nxcDom.toLowerCase()) || /^workgroup$/i.test(nxcDom)));
          if (isWgBanner) {
            var nxcSc = 'host:' + nxcIp;
            if (!hasScopedFact(nxcSc, 'host.domain') && !hasScopedFact(nxcSc, 'ad.domain_known') && !hasScopedFact(nxcSc, 'host.workgroup')) {
              eng.facts.push({ kind: 'host.workgroup', scope: nxcSc, state: 'supported', source: cmd || 'nxc', created_at: a.at || 1, value: { workgroup: nxcDom, label: 'WORKGROUP (Standalone)', standalone: true } });
            }
          }
        }
      }
      if (!/\bnmap\b/i.test(cmd)) return;
      if (/(?:^|\s)--open\b/i.test(cmd)) {
        extractNmapCmdTargets(cmd).forEach(function (tIp) { openFlagCmdByScope['host:' + tIp] = true; });
      }
      if (/\bNmap scan report for\s+/i.test(out)) {
        var rRepRe = /^\s*Nmap scan report for\s+(?:[^\r\n(]+\((\d{1,3}(?:\.\d{1,3}){3})\)|(\d{1,3}(?:\.\d{1,3}){3}))/gim, rrm;
        while ((rrm = rRepRe.exec(out)) !== null) {
          var rIp = rrm[1] || rrm[2];
          if (rIp) reportedInActsByScope['host:' + rIp] = true;
        }
      }
      if ((aid === 'nmap-fast-open-ports' || /(?:^|\s)(?:-p-|--top-ports\b|-F\b|--open\b)/i.test(cmd))
        && (/\bNmap done:\s*\d+\s+IP\s+address/i.test(out) || seenSrc[cmd])) {
        if (!seenSrc[cmd]) {
          seenSrc[cmd] = true;
          sweepSources.push({ cmd: cmd, at: a.at || 1 });
        }
      }
    });
    var aeroScopes = {};
    eng.facts.forEach(function (f) {
      if (f && f.state === 'supported' && f.scope && f.scope.indexOf('host:') === 0 && f.kind === 'scan.nmap.version') {
        aeroScopes[f.scope] = true;
      }
    });
    Object.keys(aeroScopes).forEach(function (sc) {
      if (!hasScopedFact(sc, 'port:3000') || !hasScopedFact(sc, 'port:3001') || !hasScopedFact(sc, 'port:3003')) return;
      eng.facts.forEach(function (f) {
        if (!f || f.state !== 'supported' || f.scope !== sc || !f.value) return;
        var fv = f.value;
        if (f.kind === 'port:3000' && (!fv.service || /^(?:ppp\??|aerospike|unknown|hbci\??)$/i.test(fv.service))) {
          fv.service = 'aerospike';
          if (!fv.version) fv.version = 'Aerospike cluster service (port triad 3000/3001/3003)';
        } else if (f.kind === 'port:3001' && (!fv.service || /^(?:nessus\??|aerospike[a-z-]*|unknown)$/i.test(fv.service))) {
          fv.service = 'aerospike-fabric';
          if (!fv.version) fv.version = 'Aerospike fabric port';
        } else if (f.kind === 'port:3003' && (!fv.service || /^(?:cgms\??|aerospike[a-z-]*|unknown)$/i.test(fv.service))) {
          fv.service = 'aerospike-info';
          if (!fv.version) fv.version = 'Aerospike info port';
        }
      });
      if (!hasScopedFact(sc, 'aerospike.reachable')) {
        eng.facts.push({ kind: 'aerospike.reachable', scope: sc, state: 'supported', source: 'nmap', created_at: 1, value: { port: 3000, ports: [3000, 3001, 3003], protocol: 'tcp', service: 'aerospike', via: 'nmap-port-triad' } });
      }
      if (!hasScopedFact(sc, 'service.aerospike')) {
        eng.facts.push({ kind: 'service.aerospike', scope: sc, state: 'supported', source: 'nmap', created_at: 1, value: { port: 3000, protocol: 'tcp', service: 'aerospike', version: 'Aerospike cluster service (port triad 3000/3001/3003)', via: 'nmap-port-triad' } });
      }
      if (!hasScopedFact(sc, 'vuln.aerospike')) {
        eng.facts.push({ kind: 'vuln.aerospike', scope: sc, state: 'supported', source: 'nmap', created_at: 1, value: { port: 3000, via: 'nmap-port-triad', cve: 'CVE-2020-13151', product: 'Aerospike Server', lead: true } });
      }
      if (!hasScopedFact(sc, 'os.linux') && !hasScopedFact(sc, 'os.windows')) {
        eng.facts.push({ kind: 'os.linux', scope: sc, state: 'supported', source: 'nmap', created_at: 1, value: { family: 'linux' } });
      }
    });
    function _isStoreOmittedNmapReachable(cIp, cmdStr) {
      if (!cIp) return false;
      if (/\bproxychains/i.test(String(cmdStr || ''))) return true;
      if (OBOL.pack && typeof OBOL.pack.isPivotRoutedTarget === 'function' && OBOL.pack.isPivotRoutedTarget(null, eng, cIp)) return true;
      var cParts = String(cIp).split('.');
      if (cParts.length !== 4) return false;
      var c24 = cParts[0] + '.' + cParts[1] + '.' + cParts[2];
      var c16 = cParts[0] + '.' + cParts[1];
      var isPivRange = (Number(cParts[0]) === 10) || (Number(cParts[0]) === 172 && Number(cParts[1]) >= 16 && Number(cParts[1]) <= 31);
      var openIps = Object.keys(openPortByScope).map(function (sc) { return sc.replace(/^host:/, ''); }).filter(Boolean);
      if (openIps.some(function (oIp) { var p = oIp.split('.'); return p.length === 4 && (p[0] + '.' + p[1] + '.' + p[2]) === c24; })) return true;
      if (!isPivRange && openIps.some(function (oIp) { var p = oIp.split('.'); return p.length === 4 && (p[0] + '.' + p[1]) === c16; })) return true;
      if (openIps.length > 0 && (isPivRange || !openIps.some(function (oIp) { var p = oIp.split('.'); return p.length === 4 && (p[0] + '.' + p[1]) === c16; }))) return false;
      if (OBOL.pack && typeof OBOL.pack.isUnreachedPivotHost === 'function' && OBOL.pack.isUnreachedPivotHost(eng, cIp)) return false;
      return /(?:^|\s)--open\b/i.test(String(cmdStr || ''));
    }
    var healedQuickScopes = {};
    for (var qhi = 0; qhi < eng.facts.length; qhi++) {
      var qhf = eng.facts[qhi];
      if (!qhf || qhf.state !== 'supported' || qhf.kind !== 'scan.nmap.quick' || !qhf.scope || qhf.scope.indexOf('host:') !== 0) continue;
      if (!qhf.value || qhf.value.noOpenPorts !== true) continue;
      var qSc = qhf.scope;
      var qIp = qSc.slice(5);
      if (!qIp || openPortByScope[qSc] || blackholeByScope[qSc] || degByScope[qSc]) continue;
      if (/proxychains/i.test(String(qhf.source || ''))) continue;
      var hasOpenFlagEvidence = /(?:^|\s)--open\b/i.test(String(qhf.source || '')) || !!openFlagCmdByScope[qSc] || !reportedInActsByScope[qSc];
      if (hasOpenFlagEvidence && _isStoreOmittedNmapReachable(qIp, qhf.source || (openFlagCmdByScope[qSc] ? '--open' : ''))) {
        var healedDeg = {
          kind: 'scan.nmap.degraded',
          scope: qSc,
          state: 'supported',
          source: qhf.source || 'nmap',
          created_at: qhf.created_at || 1,
          value: {
            profile: 'open-port-discovery',
            openCount: 0,
            reason: 'omitted-with-open-flag',
            omittedWithOpenFlag: true,
            degradedAt: qhf.created_at || 1,
            quickRecovered: false
          }
        };
        eng.facts[qhi] = healedDeg;
        degByScope[qSc] = healedDeg;
        healedQuickScopes[qSc] = true;
        delete hasScanByScope[qSc];
      }
    }
    sweepSources.forEach(function (sw) {
      var cmdTargets = extractNmapCmdTargets(sw.cmd);
      if (cmdTargets.length < 2) return;
      cmdTargets.forEach(function (cIp) {
        var sc = 'host:' + cIp;
        if (hasScanByScope[sc] || degByScope[sc]) return;
        if (/(?:^|\s)--open\b/i.test(sw.cmd) && _isStoreOmittedNmapReachable(cIp, sw.cmd)) {
          var newDeg = {
            kind: 'scan.nmap.degraded',
            scope: sc,
            state: 'supported',
            source: sw.cmd,
            created_at: sw.at || 1,
            value: {
              profile: 'open-port-discovery',
              openCount: 0,
              reason: 'omitted-with-open-flag',
              omittedWithOpenFlag: true,
              degradedAt: sw.at || 1,
              quickRecovered: false
            }
          };
          degByScope[sc] = newDeg;
          eng.facts.push(newDeg);
          return;
        }
        hasScanByScope[sc] = true;
        eng.facts.push({
          kind: 'scan.nmap.quick',
          scope: sc,
          state: 'supported',
          source: sw.cmd,
          created_at: sw.at || 1,
          value: { profile: 'open-port-discovery', openCount: 0, noOpenPorts: true }
        });
      });
    });
    // Backfill host.workgroup from host.os_hint evidence when saved nxc output was abbreviated out of activities
    eng.facts.forEach(function (f) {
      if (!f || f.state !== 'supported' || !f.scope || f.scope.indexOf('host:') !== 0) return;
      if (f.kind !== 'host.os_hint' || !f.value || typeof f.value.evidence !== 'string') return;
      var ev = f.value.evidence;
      var evNameM = /\(name:([^)\s]+)\)/i.exec(ev);
      var evDomM = /\(domain:([^)]+)\)/i.exec(ev);
      var evName = evNameM ? evNameM[1].trim() : '';
      var evDom = evDomM ? evDomM[1].trim() : '';
      if (evDom && evDom !== 'None' && evDom !== '-' && ((evName && evName.toLowerCase() === evDom.toLowerCase()) || /^workgroup$/i.test(evDom))) {
        if (!hasScopedFact(f.scope, 'host.domain') && !hasScopedFact(f.scope, 'ad.domain_known') && !hasScopedFact(f.scope, 'host.workgroup')) {
          eng.facts.push({ kind: 'host.workgroup', scope: f.scope, state: 'supported', source: f.source || 'nxc', created_at: f.created_at || 1, value: { workgroup: evDom, label: 'WORKGROUP (Standalone)', standalone: true } });
        }
      }
    });
    // Cleanup false host.workgroup on hosts that also hold a dotted AD domain, and false 5985 entailment when only 5986 is open
    var adDomainScopes = {}, scopesWithReal5985 = {}, scopesWith5986 = {};
    eng.facts.forEach(function (f) {
      if (!f || f.state !== 'supported' || !f.scope || f.scope.indexOf('host:') !== 0) return;
      var v = f.value || {};
      if (f.kind === 'ad.domain_controller') {
        adDomainScopes[f.scope] = true;
      } else if (f.kind === 'host.domain') {
        var hdStr = String(v.domain || v.name || '').trim().toLowerCase();
        if (hdStr && hdStr !== 'workgroup' && hdStr.indexOf('.') > 0) adDomainScopes[f.scope] = true;
      }
      if (f.kind === 'port:5985' && v.via !== 'causal-entailment') scopesWithReal5985[f.scope] = true;
      if (f.kind === 'winrm.reachable' && Number(v.port) === 5985 && v.via !== 'causal-entailment') scopesWithReal5985[f.scope] = true;
      if (f.kind === 'port:5986' || (f.kind === 'winrm.reachable' && Number(v.port) === 5986)) scopesWith5986[f.scope] = true;
    });
    eng.facts = eng.facts.filter(function (f) {
      if (!f || !f.scope || f.scope.indexOf('host:') !== 0) return true;
      var v = f.value || {};
      if (f.kind === 'host.workgroup' && adDomainScopes[f.scope]) return false;
      if (f.kind === 'port:5985' && v.via === 'causal-entailment' && scopesWith5986[f.scope] && !scopesWithReal5985[f.scope]) return false;
      return true;
    });
    eng.facts.forEach(function (f) {
      if (!f || !f.scope || f.kind !== 'winrm.reachable' || !f.value) return;
      if (f.value.via === 'causal-entailment' && Number(f.value.port) === 5985 && scopesWith5986[f.scope] && !scopesWithReal5985[f.scope]) {
        f.value.port = 5986;
      }
    });
    // Auto-heal stale false enumeration artifacts (bogus SysWOW64 blocker, linpeas on Windows, wp.exe custom_binary, bogus service permissions, spurious DC entailment)
    var enumSvcMapByScope = {}, hasRealWow64ByScope = {}, hasScannedNonDcByScope = {}, linUnameByScope = {};
    var cmdkeyPositiveByScope = {}, winpeasSourcesByScope = {}, healedWinEnumScopes = Object.create(null), healedStoredCredScopes = Object.create(null);
    var tcpLoopbackPortsByScope = {}, udpWinpeasSourcesByScope = Object.create(null);
    var enumIgnoredToolRe = /(?:^|\\)(?:wp|winpeas[A-Za-z0-9_-]*)\.(?:exe|bat|ps1)$/i;
    acts.forEach(function (a) {
      if (!a) return;
      var aSc = (a.scope && a.scope.indexOf('host:') === 0) ? a.scope : (a.target ? ('host:' + a.target) : '');
      var aOut = String(a.output || a.stdout || '');
      if (/\bPROCESSOR_ARCHITEW6432\s*=\s*(?:AMD64|IA64|ARM64)\b|\bIs64BitProcess\s*[:=]\s*False\b[\s\S]{0,160}?\bIs64BitOperatingSystem\s*[:=]\s*True\b|\bOBOL_WOW64:x86_on_x64\b/i.test(aOut)) {
        if (aSc) hasRealWow64ByScope[aSc] = true;
      }
      if (/^\s*Linux\s+\S+\s+[2-6]\.\d+\.\d+|PRETTY_NAME=|Linux Privilege Escalation Awesome Script/im.test(aOut) && aSc) {
        linUnameByScope[aSc] = true;
      }
      if (aSc && /(?:cmdkey(?:\.exe)?\s+\/list|Currently stored credentials:)/i.test(aOut)
          && /^\s*Target:\s*(?!LegacyGeneric:target=(?:XboxLive|WindowsLive|SSO_POP|OneDrive|MicrosoftOffice)|MicrosoftAccount:target=|WindowsLive:(?:target=)?virtualapp\/didlogical)\S+/im.test(aOut)) {
        cmdkeyPositiveByScope[aSc] = true;
      }
      if (aOut && /winpeas|Do you like PEASS\?/i.test(aOut + ' ' + String(a.command || '') + ' ' + String(a.source || ''))) {
        if (aSc) {
          winpeasSourcesByScope[aSc] = winpeasSourcesByScope[aSc] || Object.create(null);
          if (a.source) winpeasSourcesByScope[aSc][String(a.source)] = 1;
          if (a.fileName) winpeasSourcesByScope[aSc][String(a.fileName)] = 1;
          if (/Current UDP Listening Ports/i.test(aOut)) {
            udpWinpeasSourcesByScope[aSc] = udpWinpeasSourcesByScope[aSc] || Object.create(null);
            if (a.source) udpWinpeasSourcesByScope[aSc][String(a.source)] = 1;
            if (a.fileName) udpWinpeasSourcesByScope[aSc][String(a.fileName)] = 1;
          }
          aOut.split(/\r?\n/).forEach(function (ln) {
            var tcpLm = /^\s*(?:tcp[46]?|tcpv6)\s+\[?(?:127\.\d{1,3}\.\d{1,3}\.\d{1,3}|::1|::ffff:127\.\d{1,3}\.\d{1,3}\.\d{1,3})\]?(?::|\s+)(\d{1,5})\b/i.exec(ln);
            if (tcpLm) {
              tcpLoopbackPortsByScope[aSc] = tcpLoopbackPortsByScope[aSc] || Object.create(null);
              tcpLoopbackPortsByScope[aSc][+tcpLm[1]] = 1;
            }
          });
        }
        if (Array.isArray(a.produced)) a.produced = a.produced.filter(function (pk) { return pk !== 'blocker.wow64_shell' && pk !== 'blocker.access_denied' && pk !== 'blocker.egress_blocked'; });
        if (a.outcome && Array.isArray(a.outcome.established)) a.outcome.established = a.outcome.established.filter(function (ek) { return ek !== 'blocker.wow64_shell' && ek !== 'blocker.access_denied' && ek !== 'blocker.egress_blocked'; });
      }
      var actIdH = a.action_id || a.actionId || '';
      if (actIdH === 'windows-custom-binary-triage' && a.outcome && (
        /The token '(?:&&|\|\|)' is not a valid statement separator/i.test(aOut)
        || /\b(?:strings|ilspycmd|monodis|file):[^\r\n]*:\s*No such file\b/i.test(aOut)
        || /(?:ThreadingHTTPServer|impacket-smbserver|Invoke-WebRequest[^\r\n]*-Method\s+Post|\bCopy-Item\b|\bdownload\s+)/i.test(String(a.command || ''))
      )) {
        a.outcome.retireMove = false;
        a.outcome.retireCommand = false;
        if (a.outcome.kind === 'completed-negative') a.outcome.kind = 'environment-error';
      }
      if (actIdH === 'windows-schtask-abuse' && a.outcome && a.outcome.retireMove && /^\s*schtasks\s+\/query\b/i.test(String(a.command || '')) && !hasScopedFact(aSc, 'privesc.scheduled_task')) {
        a.outcome.retireMove = false;
        a.outcome.retireCommand = false;
      }
    });
    eng.facts.forEach(function (f) {
      if (!f || f.state !== 'supported' || !f.scope || !f.value) return;
      if (f.kind === 'config.review' && f.value.kind === 'windows_service_map' && Array.isArray(f.value.services)) {
        enumSvcMapByScope[f.scope] = enumSvcMapByScope[f.scope] || {};
        f.value.services.forEach(function (sv) {
          if (!sv) return;
          if (sv.service) enumSvcMapByScope[f.scope]['svc:' + String(sv.service).toLowerCase()] = String(sv.binary_path || '').toLowerCase();
          if (sv.binary_path) enumSvcMapByScope[f.scope]['bin:' + String(sv.binary_path).toLowerCase()] = String(sv.service || '').toLowerCase();
        });
      }
    });
    var hasScannedNonDcMultiPortByScope = {};
    Object.keys(winScopes).forEach(function (sc) {
      var hasDcPrt = ['port:88', 'port:389', 'port:636', 'port:3268', 'port:3269', 'port:9389', 'ad.domain_controller'].some(function (dk) {
        return eng.facts.some(function (f) { return f && f.state === 'supported' && f.scope === sc && f.kind === dk && !(f.value && f.value.via === 'causal-entailment'); });
      });
      if (!hasDcPrt && (hasScopedFact(sc, 'ports.open') || hasScopedFact(sc, 'scan.nmap.quick') || hasScopedFact(sc, 'scan.nmap.version'))) {
        hasScannedNonDcByScope[sc] = true;
        var openPortMax = 0;
        eng.facts.forEach(function (f) {
          if (f && f.state === 'supported' && f.scope === sc && f.kind === 'ports.open' && f.value && Array.isArray(f.value.ports)) {
            openPortMax = Math.max(openPortMax, f.value.ports.length);
          }
        });
        var hasDcShareOrName = eng.facts.some(function (f) {
          if (!f || f.state !== 'supported' || f.scope !== sc || !f.value) return false;
          if (f.kind === 'smb.shares' && Array.isArray(f.value.shares)) {
            return f.value.shares.some(function (el) { return /^(?:sysvol|netlogon)$/i.test(String((el && (el.name || el.share)) || el || '')); });
          }
          if (f.kind === 'host.hostname') {
            return /^(?:[a-z0-9]+[-_])?dc\d*(?:[-_][a-z0-9]+)?$/i.test(String(f.value.name || f.value.hostname || '').trim());
          }
          return false;
        });
        if (openPortMax >= 3 && !hasDcShareOrName) hasScannedNonDcMultiPortByScope[sc] = true;
      }
    });
    eng.facts = eng.facts.filter(function (f) {
      if (!f) return false;
      var k = String(f.kind || ''), sc = String(f.scope || ''), v = f.value || {};
      if ((k === 'blocker.wow64_shell' || k === 'host.wow64_shell') && !hasRealWow64ByScope[sc]) {
        if (/winpeas|windows-enum|\.txt$/i.test(String(f.source || '')) || hasScopedFact(sc, 'host.local_enum')) return false;
      }
      if (k === 'host.local_enum' && v.tool === 'linpeas' && winScopes[sc] && !linUnameByScope[sc]) return false;
      if (k === 'host.custom_artifact' && v && v.custom_bin && /^[A-Za-z]:\\(?:inetpub|setup|xampp|wamp\d*|laragon|windows\.old)(?:\\)?$/i.test(String(v.custom_bin))) {
        delete v.custom_bin;
      }
      if (k === 'privesc.custom_binary') {
        if (Array.isArray(v.candidates)) {
          v.candidates = v.candidates.filter(function (c) {
            var cp = String((c && (c.custom_bin || c.path || c.binary)) || '');
            return cp && !enumIgnoredToolRe.test(cp);
          });
        }
        var curCb = String(v.custom_bin || v.path || v.binary || '');
        if (enumIgnoredToolRe.test(curCb)) {
          if (Array.isArray(v.candidates) && v.candidates.length > 0) {
            var replCb = v.candidates[0];
            v.custom_bin = replCb.custom_bin || replCb.path;
            v.path = replCb.path || v.custom_bin;
            v.binary = replCb.binary || v.path.split(/[\\/]/).pop();
          } else {
            return false;
          }
        }
      }
      if ((k === 'blocker.access_denied' || k === 'blocker.egress_blocked')
          && (/winpeas|linpeas|seatbelt|windows-enum/i.test(String(f.source || '')) || (winpeasSourcesByScope[sc] && winpeasSourcesByScope[sc][String(f.source || '')]))) {
        return false;
      }
      if ((k === 'privesc.weak_service_permission' || k === 'privesc.writable_service_binary') && !v.manual) {
        var svcMap = enumSvcMapByScope[sc];
        var wbPath = String(v.binary_path || v.binary || v.path || '').toLowerCase();
        var wbSvc = String(v.service || '').toLowerCase();
        var evJoin = Array.isArray(v.evidence) ? v.evidence.join('\n').toLowerCase() : String(v.evidence || '').toLowerCase();
        if (!wbSvc && !wbPath && Array.isArray(v.evidence) && v.evidence.length > 0
            && v.evidence.every(function (evLn) { return /^\s*(?:Reason|Handle(?:\s+Owner)?|File Path|File Owner)\s*:/i.test(String(evLn || '')); })) {
          healedWinEnumScopes[sc] = 1;
          return false;
        }
        if (enumIgnoredToolRe.test(wbPath)) { healedWinEnumScopes[sc] = 1; return false; }
        if (/^[a-z]:\\users\\/i.test(wbPath) && (!svcMap || !svcMap['bin:' + wbPath])) { healedWinEnumScopes[sc] = 1; return false; }
        if (!wbSvc && !v.dacl_writable && evJoin) {
          var fpMatches = evJoin.match(/file permissions\s+"([a-z]:\\[^"\r\n]+)"/gi) || [];
          var nonSvcUserEv = fpMatches.length > 0
            && fpMatches.every(function (mLine) {
              var pm = /file permissions\s+"([a-z]:\\[^"\r\n]+)"/i.exec(mLine);
              var pLower = pm ? pm[1].toLowerCase() : '';
              var inSvcMap = !!(svcMap && pLower && svcMap['bin:' + pLower]);
              return !inSvcMap && (/^[a-z]:\\users\\/i.test(pLower) || enumIgnoredToolRe.test(pLower));
            })
            && !/(?:service\s+name|binarypathname|modifiableservices|you can modify this service)/i.test(evJoin);
          if (nonSvcUserEv) { healedWinEnumScopes[sc] = 1; return false; }
        }
        if (svcMap && wbSvc && !v.dacl_writable) {
          var mappedPath = svcMap['svc:' + wbSvc];
          if (mappedPath && wbPath === mappedPath && evJoin && evJoin.indexOf('.exe') >= 0 && evJoin.indexOf(mappedPath) < 0) {
            healedWinEnumScopes[sc] = 1;
            return false;
          }
        }
      }
      if (k === 'privesc.stored_credentials' && !v.manual
          && Array.isArray(v.kinds) && v.kinds.length === 1 && String(v.kinds[0]).toLowerCase() === 'cmdkey'
          && !(Array.isArray(v.cmdkey_targets) && v.cmdkey_targets.length > 0)
          && !cmdkeyPositiveByScope[sc]
          && (/winpeas|windows-enum/i.test(String(f.source || '')) || hasScopedFact(sc, 'host.local_enum'))) {
        healedStoredCredScopes[sc] = 1;
        healedWinEnumScopes[sc] = 1;
        return false;
      }
      if ((k === 'privesc.path_hijack' || k === 'privesc.path_hijack_candidate') && !v.manual) {
        var phBin = String(v.hijack_bin || v.command || v.relative_cmd || '').trim().toLowerCase();
        var phCall = String(v.call || '');
        if (/^(?:assertion|attempt|called|internal|panicked|thread|expected|unexpected|overflow|underflow|divide|index|indices|capacity|buffer|memory|pointer|reference|entered|unreachable|wrong)$/.test(phBin)
            || /^(?:assertion\s+failed:|internal\s+error:|fatal\s+(?:internal\s+)?error|panicked\s+at\b|called\s+`?Result::unwrap)/i.test(phCall)
            || /\/rustc\/|\.cargo\/registry|\\library\\(?:core|alloc|std)\\/i.test(phCall)) {
          healedWinEnumScopes[sc] = 1;
          return false;
        }
      }
      if (k === 'pivot.portforward_candidate' && !v.manual && !v.process) {
        var pfPorts = Array.isArray(v.ports) ? v.ports : (v.local_port ? [v.local_port] : []);
        var udpNoiseOnly = pfPorts.length > 0 && pfPorts.every(function (pp) {
          return /^(?:123|137|138|500|1900|4500|5353|5355)$/.test(String(pp)) && !(tcpLoopbackPortsByScope[sc] && tcpLoopbackPortsByScope[sc][pp]);
        });
        if (udpNoiseOnly && ((udpWinpeasSourcesByScope[sc] && udpWinpeasSourcesByScope[sc][String(f.source || '')]) || /winpeas|windows-enum|\.txt$/i.test(String(f.source || '')))) {
          return false;
        }
      }
      if (v.via === 'causal-entailment' && hasScannedNonDcByScope[sc] && /^(?:ad\.dc_candidate|ad\.domain_controller|ldap\.reachable|kerberos\.reachable|port:(?:88|389|636|3268|3269|9389))$/.test(k)) {
        return false;
      }
      if (k === 'ad.dc_candidate' && !v.manual && hasScannedNonDcMultiPortByScope[sc]) {
        return false;
      }
      return true;
    });
    if (Object.keys(healedStoredCredScopes).length > 0) {
      eng.facts = eng.facts.filter(function (f) {
        if (!f || f.kind !== 'credential.candidate' || !f.scope || !healedStoredCredScopes[f.scope]) return true;
        var vCand = f.value || {};
        if (vCand.kind !== 'stored_windows_credentials') return true;
        var hasRealStored = eng.facts.some(function (sf) { return sf && sf.state === 'supported' && sf.scope === f.scope && sf.kind === 'privesc.stored_credentials'; });
        return hasRealStored || !/winpeas|windows-enum/i.test(String(f.source || ''));
      });
    }
    Object.keys(healedWinEnumScopes).forEach(function (sc) {
      var remKinds = [];
      eng.facts.forEach(function (f) {
        if (!f || f.state === 'refuted' || f.scope !== sc) return;
        if (/^privesc\./.test(f.kind || '') && f.kind !== 'privesc.leads' && remKinds.indexOf(f.kind) < 0) {
          remKinds.push(f.kind);
        }
      });
      eng.facts.forEach(function (f) {
        if (f && f.scope === sc && f.kind === 'privesc.leads' && f.value) {
          f.value = Object.assign({}, f.value, { kinds: remKinds.slice(), count: remKinds.length });
        }
      });
    });
    // Chronological degraded -sV detection and recovery reconciliation
    var chronoNmapActs = acts.slice().reverse().filter(function (a) {
      if (!a) return false;
      var c = String(a.command || a.dispatch || '');
      var o = String(a.output || a.stdout || '');
      return /\bnmap\b/i.test(c) || /\bNmap scan report for\s+/i.test(o);
    }).map(function (a, idx) {
      return { a: a, idx: idx };
    }).sort(function (x, y) {
      var ax = Number(x.a.at || x.a.created_at || 0);
      var ay = Number(y.a.at || y.a.created_at || 0);
      return (ax - ay) || (x.idx - y.idx);
    });
    var sawPriorOpenNmap = {};
    eng.facts.forEach(function (f) {
      if (f && f.state === 'supported' && f.scope && f.scope.indexOf('host:') === 0 && (f.kind === 'ports.open' || /^port:\d+$/.test(f.kind || ''))) {
        sawPriorOpenNmap[f.scope] = true;
      }
    });
    var degradedMap = {}, cleanSvMap = {};
    eng.facts.forEach(function (f) {
      if (!f || f.state !== 'supported' || !f.scope || f.kind !== 'scan.nmap.degraded') return;
      var dv = f.value || {};
      degradedMap[f.scope] = {
        at: Number(dv.degradedAt || f.created_at || 1) || 1,
        quickRecovered: !!dv.quickRecovered,
        profile: dv.profile || 'service-version',
        reason: dv.reason || '',
        omittedWithOpenFlag: !!dv.omittedWithOpenFlag,
        allNonOpen: !!dv.allNonOpen,
        allIgnored: !!dv.allIgnored
      };
    });
    chronoNmapActs.forEach(function (item) {
      var a = item.a;
      var cmd = String(a.command || a.dispatch || '');
      var out = String(a.output || a.stdout || '');
      if (!/\bnmap\b/i.test(out)) return;
      var aAt = Number(a.at || a.created_at || 1) || 1;
      var isSvCmd = /(?:^|\s)-s[A-Za-z]*[VvCc]|\s-A\b/i.test(cmd) || /\bService detection performed\b/i.test(out);
      var explicitPortsCmd = /\s-p\s+[0-9,\-]+\b/i.test(cmd) && !/(?:^|\s)-p-(?:\s|$)/i.test(cmd);
      var chunks = out.split(/(?=^\s*Nmap scan report for\s+)/im).filter(function (c) { return /^\s*Nmap scan report for\s+/i.test(c); });
      chunks.forEach(function (vc) {
        var firstLn = vc.split(/\r?\n/, 1)[0] || '';
        var ipM = /\b((?:\d{1,3}\.){3}\d{1,3})\b/.exec(firstLn);
        var vIp = ipM ? ipM[1] : (chunks.length === 1 ? String(a.target || '') : '');
        if (!vIp) return;
        var sc = 'host:' + vIp;
        var vcHasOpen = /^[ \t]*\d{1,5}\/(?:tcp|udp)[ \t]+open(?:\|\S+)?\b/im.test(vc);
        var vcHasNonOpen = /^[ \t]*\d{1,5}\/(?:tcp|udp)[ \t]+(?:closed|filtered|unfiltered)\b/im.test(vc);
        var vcIgnored = /(?:All\s+\d+\s+scanned\s+ports\b[\s\S]{0,80}\bignored\s+states|Not\s+shown:\s*\d+\s+filtered)/i.test(vc);
        var hasVerSvc = isSvCmd || /^[ \t]*\d{1,5}\/(?:tcp|udp)[ \t]+open\S*[ \t]+\S+[ \t]+\S/im.test(vc) || /^[ \t]*\|[_ ]/m.test(vc);
        if (vcHasOpen) {
          sawPriorOpenNmap[sc] = true;
          if (hasVerSvc) {
            if (!degradedMap[sc] || aAt >= degradedMap[sc].at) {
              cleanSvMap[sc] = aAt;
              delete degradedMap[sc];
            }
          } else if (degradedMap[sc] && aAt >= degradedMap[sc].at) {
            degradedMap[sc].quickRecovered = true;
          }
        } else {
          var isDegChunk = sawPriorOpenNmap[sc]
            ? (vcHasNonOpen || vcIgnored)
            : (isSvCmd && (vcHasNonOpen || (vcIgnored && explicitPortsCmd)));
          if (isDegChunk) {
            degradedMap[sc] = { at: aAt, quickRecovered: false, allNonOpen: vcHasNonOpen, allIgnored: vcIgnored };
            delete cleanSvMap[sc];
          }
        }
      });
    });
    if (Object.keys(degradedMap).length || Object.keys(cleanSvMap).length) {
      eng.facts = eng.facts.filter(function (f) {
        if (!f || !f.scope) return true;
        if (f.kind === 'scan.nmap.version' && degradedMap[f.scope]) return false;
        if (f.kind === 'scan.nmap.degraded' && cleanSvMap[f.scope] && !degradedMap[f.scope]) return false;
        return true;
      });
      Object.keys(degradedMap).forEach(function (sc) {
        var info = degradedMap[sc];
        var existingDeg = eng.facts.find(function (f) { return f && f.state === 'supported' && f.scope === sc && f.kind === 'scan.nmap.degraded'; });
        if (existingDeg) {
          existingDeg.value = Object.assign({}, existingDeg.value || {}, {
            profile: (existingDeg.value && existingDeg.value.profile) || info.profile || 'service-version',
            openCount: 0,
            degradedAt: info.at,
            quickRecovered: !!(info.quickRecovered || (existingDeg.value && existingDeg.value.quickRecovered))
          });
        } else {
          eng.facts.push({
            kind: 'scan.nmap.degraded',
            scope: sc,
            state: 'supported',
            source: 'nmap',
            created_at: info.at,
            value: {
              profile: info.profile || 'service-version',
              openCount: 0,
              reason: info.reason || undefined,
              omittedWithOpenFlag: !!info.omittedWithOpenFlag,
              allNonOpen: !!info.allNonOpen,
              allIgnored: !!info.allIgnored,
              hadPriorOpenPorts: true,
              degradedAt: info.at,
              quickRecovered: !!info.quickRecovered
            }
          });
        }
      });
    }
    // Auto-heal feroxbuster completion signals on completed progress-bar snapshots and
    // unretire stale pre-fix vestacp-auth-rce attempts that hit React SPA HTML or API rejection.
    acts.forEach(function (a) {
      if (!a || !a.outcome) return;
      var aCmd = String(a.command || a.dispatch || '');
      var aOut = String(a.output || a.stdout || '');
      if (/\bferoxbuster\b/i.test(aCmd) && a.outcome.signals && !a.outcome.signals.completed) {
        var fBars = aOut.match(/^\[[#>.-]{6,}\]\s*-\s*\S+\s+\d+\/\d+\b[^\r\n]*/gm);
        if (fBars && fBars.length && /^\[#{6,}\]\s*-\s*\S+\s+(\d+)\/\1\b/.test(fBars[fBars.length - 1])) {
          a.outcome.signals.completed = true;
        }
      }
      if ((a.action_id || a.actionId) === 'vestacp-auth-rce' && a.outcome.retireMove) {
        var hasRootAct = a.produced && (a.produced.indexOf('access.root') >= 0 || a.produced.indexOf('foothold.linux') >= 0);
        if (!hasRootAct && (/<div id=["']root["']>|webpackJsonpreact-control-panel|"error"\s*:\s*"Invalid username|curl:\s*\(\d+\)|Could not resolve host|\[-\]\s*(?:Request failed|Missing CSRF token|No active Vesta session|VestaCP trigger failed)/i.test(aOut) || !aOut.trim())) {
          a.outcome.retireMove = false;
          a.outcome.retireCommand = false;
        }
      }
    });
  }

  function checklistKey(actionId, target) { return JSON.stringify([target || '*', actionId]); }
  function activityTarget(a) { return a.target || (/^host:/.test(a.scope || '') ? a.scope.slice(5) : ''); }
  function migrateChecklist(eng) {
    eng.checklist = eng.checklist || {};
    var hadLegacyKey = false;
    Object.keys(eng.checklist).forEach(function (id) {
      if (id.charAt(0) === '[') return;
      hadLegacyKey = true;
      var hosts = {};
      (eng.activities || []).forEach(function (a) {
        if ((a.action_id || a.actionId) === id && activityTarget(a)) hosts[activityTarget(a)] = true;
      });
      var ips = Object.keys(hosts);
      // Legacy manual ticks have no origin. Anchor them to their saved focus, never every host.
      var target = ips.length === 1 ? ips[0] : (eng.activeTarget || (eng.params && eng.params.target) || '*');
      var key = checklistKey(id, target);
      var state = eng.checklist[id];
      if (state === 'empty') state = 'empty:anon';
      if (!eng.checklist[key]) eng.checklist[key] = state;
      delete eng.checklist[id];
    });
    var runLegacyCheck = eng.checklistVersion !== 2 || hadLegacyKey;
    eng.checklistVersion = 2;
    if (runLegacyCheck && OBOL.context) Object.keys(eng.checklist).forEach(function(key) {
      if (!/^empty(?::|$)/.test(String(eng.checklist[key]))) return;
      var pair; try { pair = JSON.parse(key); } catch (e) { return; }
      var supported = (eng.activities || []).some(function(a) { return activityTarget(a) === pair[0] && (a.action_id || a.actionId) === pair[1] && a.outcome && a.outcome.retireMove; });
      if (!supported) {
        eng.unresolvedLegacyChecklist = eng.unresolvedLegacyChecklist || {};
        eng.unresolvedLegacyChecklist[key] = {state:eng.checklist[key],reason:'Legacy automatic retirement had no scoped, conclusive outcome. The move remains available.'};
        delete eng.checklist[key];
      }
    });
  }

  var STORE_DIR_METADATA_FACT_RE = /^ad\.(?:domain_known|base_dn|domain_sid|trusts|user_list)$/;
  function normalizeDomain(name) { return String(name || '').trim().toLowerCase().replace(/\.$/, ''); }
  function storeHasConflictingNonAdEvidence(hostFacts, targetObj) {
    if (targetObj) {
      if (targetObj.role && /^standalone$/i.test(String(targetObj.role))) return true;
      if (targetObj.os && /\b(?:linux|unix|ubuntu|debian|centos|freebsd|openbsd|netbsd)\b/i.test(String(targetObj.os))) return true;
      var tDom = normalizeDomain(targetObj.domain);
      if (tDom && (tDom === 'workgroup' || tDom.indexOf('.') < 0)) return true;
    }
    var hasWinOrAd = false, hasAdOrSmbPort = false, hasLin = false, hasWg = false, hasScan = false, hasSshOrNixPort = false;
    for (var i = 0; i < hostFacts.length; i++) {
      var f = hostFacts[i];
      if (!f || f.state !== 'supported') continue;
      var v = f.value || {};
      if (/^(?:foothold\.windows|os\.windows|ad\.dc_candidate|ad\.domain_known|(?:kerberos|ldap|winrm|rdp|mssql|smb)\.reachable|port:(?:88|135|139|389|445|636|1433|3268|3269|3389|5985|5986))$/.test(f.kind)) hasWinOrAd = true;
      if (/^(?:ad\.dc_candidate|ad\.domain_known|(?:kerberos|ldap|winrm|mssql|smb)\.reachable|port:(?:88|135|139|389|445|636|1433|3268|3269|5985|5986))$/.test(f.kind)) hasAdOrSmbPort = true;
      if ((f.kind === 'host.os_family' || f.kind === 'host.os_hint' || f.kind === 'host.os') && /windows/i.test(String(v.family || v.os || ''))) hasWinOrAd = true;
      if (/^(?:foothold\.linux|os\.linux)$/.test(f.kind)) hasLin = true;
      if ((f.kind === 'host.os_family' || f.kind === 'host.os_hint' || f.kind === 'host.os') && /\b(?:linux|unix|ubuntu|debian|centos|freebsd|openbsd|netbsd)\b/i.test(String(v.family || v.os || ''))) hasLin = true;
      if (/^(?:ports\.open|scan\.nmap\.)/.test(f.kind)) hasScan = true;
      if (/^(?:ssh\.reachable|port:(?:22|2222|20000))$/.test(f.kind)) hasSshOrNixPort = true;
      if ((f.kind === 'smb.signing' && v.workgroup === true) || (f.kind === 'host.workgroup' && v && (v.standalone === true || (v.workgroup && String(v.workgroup).indexOf('.') < 0)))) hasWg = true;
      if (f.kind === 'host.domain') {
        var hd = normalizeDomain(v.domain || v.name);
        if (hd && (hd === 'workgroup' || hd.indexOf('.') < 0)) hasWg = true;
      }
    }
    return hasWg || ((hasLin || (hasScan && hasSshOrNixPort)) && !hasWinOrAd) || (hasScan && !hasAdOrSmbPort);
  }
  function cleanStoreAdDomain(name) { return normalizeDomain(String(name || '').trim().replace(/0\.$/, '')); }
  function storeTargetAliases(eng, ip, allFacts) {
    var out = [String(ip || '').trim().toLowerCase()];
    function add(v) {
      if (!v) return;
      var lv = String(v).trim().toLowerCase().replace(/\.$/, '').replace(/\$$/, '');
      if (lv && out.indexOf(lv) < 0) out.push(lv);
      var sh = lv.split('.')[0];
      if (sh && out.indexOf(sh) < 0) out.push(sh);
    }
    ((eng && eng.targets) || []).forEach(function (t) {
      if ((t.ip || t.id) === ip) { add(t.hostname); add(t.fqdn); }
    });
    var hostScope = 'host:' + String(ip || '').trim().toLowerCase();
    (allFacts || []).forEach(function (f) {
      if (!f || f.state !== 'supported') return;
      var fScope = String(f.scope || '').toLowerCase();
      if (fScope && fScope !== hostScope) {
        var fHostKey = fScope.indexOf('host:') === 0 ? fScope.slice(5).replace(/\$$/, '') : '';
        if (!fHostKey || out.indexOf(fHostKey) < 0) return;
      }
      var v = f.value || {};
      if (f.kind === 'host.hostname' || f.kind === 'host.fqdn') {
        add(v.hostname || v.name);
        add(v.fqdn);
      }
    });
    return out;
  }
  function domainsForTarget(eng, ip, hostFacts, allFacts) {
    var domains = {};
    function take(name) { name = cleanStoreAdDomain(name); if (name && name !== 'domain' && name !== 'workgroup') domains[name] = true; }
    if (eng && eng.contextSelections && eng.contextSelections.targetDomains && eng.contextSelections.targetDomains[ip]) {
      take(eng.contextSelections.targetDomains[ip]);
    }
    var targetObj = null;
    ((eng && eng.targets) || []).forEach(function (t) { if ((t.ip || t.id) === ip) targetObj = t; });
    var nonAd = storeHasConflictingNonAdEvidence(hostFacts, targetObj);
    if (!nonAd && targetObj && targetObj.domain) take(targetObj.domain);
    hostFacts.forEach(function (f) {
      if (f.state !== 'supported') return;
      var v = f.value || {};
      if (f.kind === 'ad.domain_known' || (!nonAd && /^(host\.domain|dns\.zone)$/.test(f.kind))) take(v.domain || v.name || v.zone);
      if (!nonAd && f.kind === 'host.fqdn' && String(v.fqdn || v.name || '').indexOf('.') >= 0) take(String(v.fqdn || v.name).split('.').slice(1).join('.'));
    });
    if (!Object.keys(domains).length) {
      hostFacts.forEach(function (f) {
        if (f.state !== 'supported') return;
        var v = f.value || {};
        if (/^(?:access\.(?:admin|system)|(?:smb|ldap|winrm|rdp|mssql)\.authenticated|credential\.validated)$/.test(f.kind)
          && String(v.domain || '').indexOf('.') > 0) {
          take(v.domain);
        }
      });
    }
    // A configured domain applies to its configured host, not every host in the engagement.
    if (!Object.keys(domains).length && eng && (eng.targets || []).length <= 1 && eng.params && eng.params.target === ip) take(eng.params.domain);
    return domains;
  }
  function storeProjectDirMetadataFacts(allFacts, domainMap) {
    if (!Array.isArray(allFacts) || !domainMap || !Object.keys(domainMap).length) return [];
    var hostDom = {};
    allFacts.forEach(function (f) {
      if (!f || f.state !== 'supported' || f.kind !== 'ad.domain_known' || String(f.scope || '').indexOf('host:') !== 0) return;
      var d = cleanStoreAdDomain(f.value && (f.value.domain || f.value.name));
      if (d && d.indexOf('.') > 0) hostDom[String(f.scope).toLowerCase()] = d;
    });
    var out = [];
    allFacts.forEach(function (f) {
      if (!f || f.state !== 'supported') return;
      var isDirMeta = STORE_DIR_METADATA_FACT_RE.test(f.kind || '');
      var fv0 = f.value || {};
      var isSamDump = !!(fv0.accountType === 'local' || fv0.local || fv0.method === 'sam-dump' || fv0.via === 'sam' || fv0.kind === 'sam_hash');
      var isDomCred = /^credential\.(?:available|plaintext|ntlm_hash)$/.test(f.kind || '') && !isSamDump && !fv0.forHost;
      if (!isDirMeta && !isDomCred) return;
      var sc = String(f.scope || ''), v = f.value || {}, fDom = '';
      if (sc.indexOf('domain:') === 0) fDom = cleanStoreAdDomain(sc.slice(7));
      if (!fDom || fDom === 'domain') fDom = cleanStoreAdDomain(v.domain || v.name);
      if (!fDom && f.kind === 'ad.base_dn' && (v.basedn || v.dn)) {
        var dcs = [], m, re = /\bDC=([A-Za-z0-9-]+)/gi, bdn = String(v.basedn || v.dn);
        while ((m = re.exec(bdn))) dcs.push(m[1].toLowerCase());
        if (dcs.length >= 2) fDom = dcs.join('.');
      }
      if (!fDom && sc.indexOf('host:') === 0) fDom = hostDom[sc.toLowerCase()] || '';
      if (fDom && !domainMap[fDom]) {
        var matchedDom = Object.keys(domainMap).find(function (dk) { return dk.split('.')[0] === fDom; });
        if (matchedDom) fDom = matchedDom;
      }
      if (!fDom || !domainMap[fDom]) return;
      var valOut = (sc.indexOf('host:') === 0 && sc !== 'host:target' && !v.originHost)
        ? Object.assign({}, v, { originHost: sc.slice(5) })
        : v;
      if (sc.indexOf('domain:') === 0) {
        out.push(f);
      } else {
        out.push({ kind: f.kind, scope: 'domain:' + fDom, state: 'supported', source: f.source || 'domain-metadata', value: valOut, created_at: f.created_at || 1 });
      }
    });
    return out;
  }

  var STORE_AUTH_SURFACE_RE = /^(?:port:(?:21|22|23|25|80|88|110|135|139|143|389|443|445|465|587|636|993|995|1433|1521|2222|3268|3269|3306|3389|5432|5900|5901|5985|5986|6379|8000|8080|8443|8888|27017)|(?:http|https|smb|ssh|winrm|rdp|ldap|kerberos|ftp|mssql|mysql|postgres|postgresql|redis|oracle|vnc|mail|imap|pop3|smtp)\.reachable|web\.login_form|http\.(?:login|basic_auth)|ad\.dc_candidate)$/;

  function parseIpv4Bits(ipStr) {
    var m = /^\s*(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\s*$/.exec(String(ipStr || ''));
    if (!m) return null;
    var a = +m[1], b = +m[2], c = +m[3], d = +m[4];
    if (a > 255 || b > 255 || c > 255 || d > 255) return null;
    return ((a * 16777216) + (b * 65536) + (c * 256) + d) >>> 0;
  }

  function parseCidrSpec(cidrStr) {
    var m = /^\s*(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})\s*$/.exec(String(cidrStr || ''));
    if (!m) return null;
    var bits = parseIpv4Bits(m[1]), pfx = +m[2];
    if (bits === null || pfx < 1 || pfx > 32) return null;
    var mask = pfx === 32 ? 0xFFFFFFFF : ((0xFFFFFFFF << (32 - pfx)) >>> 0);
    var net = (bits & mask) >>> 0;
    return {
      cidr: [(net >>> 24) & 255, (net >>> 16) & 255, (net >>> 8) & 255, net & 255].join('.') + '/' + pfx,
      net: net,
      mask: mask,
      pfx: pfx
    };
  }

  function ipMatchesCidr(ipStr, cidrStr) {
    var ipBits = parseIpv4Bits(ipStr);
    if (ipBits === null) return false;
    var spec = parseCidrSpec(cidrStr);
    if (!spec) return false;
    return ((ipBits & spec.mask) >>> 0) === spec.net;
  }

  function findPivotRoute(arr, ip) {
    var ipBits = parseIpv4Bits(ip);
    if (ipBits === null || !Array.isArray(arr) || !arr.length) return null;
    function ipv4Slash24(bits) {
      return bits === null ? '' : [((bits >>> 24) & 255), ((bits >>> 16) & 255), ((bits >>> 8) & 255)].join('.');
    }
    var ip24 = ipv4Slash24(ipBits);
    var byHost = Object.create(null);
    var directScannedHosts = [];
    var explicitTunnelCidrs = [];
    var explicitInternalCidrs = [];
    function ensureHost(h) {
      if (!byHost[h]) byHost[h] = { cidrs: Object.create(null), peers: Object.create(null), active: false, activatedAt: 0, hasRoute: false, hasSocks: false, multihomed: false, explicitPeer: false, via: '' };
      return byHost[h];
    }
    function recordCidr(rec, raw, explicitTunnel, explicitDiscovered) {
      var spec = parseCidrSpec(raw);
      if (!spec) return;
      var prev = rec.cidrs[spec.cidr];
      if (!prev) {
        rec.cidrs[spec.cidr] = { cidr: spec.cidr, pfx: spec.pfx, explicitTunnel: !!explicitTunnel, explicitDiscovered: !!explicitDiscovered };
      } else {
        if (explicitTunnel) prev.explicitTunnel = true;
        if (explicitDiscovered) prev.explicitDiscovered = true;
      }
      if (explicitTunnel && explicitTunnelCidrs.indexOf(spec.cidr) < 0) explicitTunnelCidrs.push(spec.cidr);
      if ((explicitTunnel || explicitDiscovered) && explicitInternalCidrs.indexOf(spec.cidr) < 0) explicitInternalCidrs.push(spec.cidr);
    }
    function recordPeer(rec, rawIp) {
      var s = String(rawIp || '').trim();
      if (parseIpv4Bits(s) !== null) rec.peers[s] = true;
    }
    for (var i = 0; i < arr.length; i++) {
      var f = arr[i];
      if (!f || f.state !== 'supported' || !f.scope || f.scope.indexOf('host:') !== 0) continue;
      var pHost = f.scope.slice(5);
      if (!pHost || pHost === 'target') continue;
      var k = f.kind || '', v = f.value || {};
      if ((k === 'ports.open' || (k === 'scan.nmap.quick' && (!v || v.noOpenPorts !== true))) && !/proxychains/i.test(String(f.source || ''))) {
        if (parseIpv4Bits(pHost) !== null && directScannedHosts.indexOf(pHost) < 0) directScannedHosts.push(pHost);
      }
      if (pHost === ip) continue;
      if (/^(?:pivot\.active|tunnel\.(?:route|socks|established|dns))$/.test(k)) {
        var r1 = ensureHost(pHost);
        r1.active = true;
        var fTs = Number(f.created_at || 0);
        if (fTs > 0 && (!r1.activatedAt || fTs < r1.activatedAt)) r1.activatedAt = fTs;
        var viaHint = String(v.via || v.tool || '');
        if (!r1.via && viaHint) r1.via = viaHint;
        if (k === 'tunnel.route' || /\b(?:ligolo|sshuttle)\b/i.test(viaHint)) r1.hasRoute = true;
        else if (k === 'tunnel.socks' || /\b(?:chisel|socks|ssh-dynamic)\b|ssh\s+-D/i.test(viaHint)) r1.hasSocks = true;
        if (v.subnet) recordCidr(r1, v.subnet, true, false);
        if (v.cidr) recordCidr(r1, v.cidr, true, false);
        if (Array.isArray(v.subnets)) v.subnets.forEach(function (s) { recordCidr(r1, s, true, false); });
        if (Array.isArray(v.cidrs)) v.cidrs.forEach(function (s) { recordCidr(r1, s, true, false); });
      } else if (/^(?:pivot\.(?:subnet_discovered|candidate)|network\.subnet_candidate)$/.test(k)) {
        var r2 = ensureHost(pHost);
        var isExplicitSub = k === 'pivot.subnet_discovered' || k === 'network.subnet_candidate';
        if (v.subnet) recordCidr(r2, v.subnet, false, isExplicitSub);
        if (v.cidr) recordCidr(r2, v.cidr, false, isExplicitSub);
        if (Array.isArray(v.subnets)) v.subnets.forEach(function (s) { recordCidr(r2, s, false, isExplicitSub); });
        if (Array.isArray(v.cidrs)) v.cidrs.forEach(function (s) { recordCidr(r2, s, false, isExplicitSub); });
      } else if (/^(?:scan\.local\.(?:routes|interfaces)|host\.route)$/.test(k)) {
        var r3 = ensureHost(pHost);
        if (v.subnet) recordCidr(r3, v.subnet, false, false);
        if (v.cidr) recordCidr(r3, v.cidr, false, false);
        if (v.destination) recordCidr(r3, v.destination, false, false);
        if (Array.isArray(v.subnets)) v.subnets.forEach(function (s) { recordCidr(r3, s, false, false); });
        if (Array.isArray(v.cidrs)) v.cidrs.forEach(function (s) { recordCidr(r3, s, false, false); });
        if (Array.isArray(v.routes)) v.routes.forEach(function (rt) { recordCidr(r3, typeof rt === 'string' ? rt : (rt && (rt.cidr || rt.subnet || rt.destination)), false, false); });
        if (Array.isArray(v.interfaces)) v.interfaces.forEach(function (ifc) {
          if (ifc && ifc.cidr) recordCidr(r3, ifc.cidr, false, false);
          else if (ifc && ifc.ip && ifc.prefix) recordCidr(r3, ifc.ip + '/' + ifc.prefix, false, false);
        });
      } else if (k === 'host.multihomed') {
        ensureHost(pHost).multihomed = true;
      } else if (/^(?:host\.arp_(?:peer|neighbor)|scan\.local\.neighbors)$/.test(k)) {
        var r4 = ensureHost(pHost);
        if (/^host\.arp_(?:peer|neighbor)$/.test(k)) r4.explicitPeer = true;
        if (v.ip) recordPeer(r4, v.ip);
        if (v.peer) recordPeer(r4, v.peer);
        if (v.host) recordPeer(r4, v.host);
        if (Array.isArray(v.hosts)) v.hosts.forEach(function (p) { recordPeer(r4, p); });
        if (Array.isArray(v.peers)) v.peers.forEach(function (p) { recordPeer(r4, p); });
        if (Array.isArray(v.neighbors)) v.neighbors.forEach(function (p) { recordPeer(r4, typeof p === 'string' ? p : (p && p.ip)); });
      }
    }
    var directExternal24s = Object.create(null);
    var anyActiveTunnel = false;
    function isInsideAnyCidr(candIp, cidrList) {
      for (var ci = 0; ci < cidrList.length; ci++) {
        if (ipMatchesCidr(candIp, cidrList[ci])) return true;
      }
      return false;
    }
    Object.keys(byHost).forEach(function (pHost) {
      var rec = byHost[pHost];
      if (rec.active) anyActiveTunnel = true;
      var hasPivotCidrs = Object.keys(rec.cidrs).some(function (ck) { return rec.cidrs[ck].explicitTunnel || rec.cidrs[ck].explicitDiscovered; });
      if ((rec.active || rec.multihomed || hasPivotCidrs) && !isInsideAnyCidr(pHost, explicitTunnelCidrs)) {
        var ph24 = ipv4Slash24(parseIpv4Bits(pHost));
        if (ph24) directExternal24s[ph24] = true;
      }
    });
    for (var dsi = 0; dsi < directScannedHosts.length; dsi++) {
      var dsIp = directScannedHosts[dsi];
      if (!isInsideAnyCidr(dsIp, explicitInternalCidrs)) {
        var ds24 = ipv4Slash24(parseIpv4Bits(dsIp));
        if (ds24) directExternal24s[ds24] = true;
      }
    }
    var best = null;
    Object.keys(byHost).forEach(function (pHost) {
      var rec = byHost[pHost];
      Object.keys(rec.cidrs).forEach(function (cidrKey) {
        var entry = rec.cidrs[cidrKey];
        if (!ipMatchesCidr(ip, entry.cidr)) return;
        if (ipMatchesCidr(pHost, entry.cidr) && !entry.explicitTunnel && !entry.explicitDiscovered) return;
        if (directExternal24s[ip24] && !entry.explicitTunnel) return;
        var score = (rec.active ? 1000 : 0) + entry.pfx;
        if (!best || score > best.score) {
          var tKind1 = rec.hasRoute ? 'route' : (rec.hasSocks ? 'socks' : (rec.active ? 'route' : 'none'));
          best = { pivotHost: pHost, subnet: entry.cidr, via: rec.via || (rec.active ? 'tunnel' : 'route'), tunnelKind: tKind1, active: !!rec.active, activatedAt: rec.activatedAt || 1, peerMatch: false, score: score };
        }
      });
      if (rec.peers[ip]) {
        if (directExternal24s[ip24]) return;
        var pHostBits = parseIpv4Bits(pHost);
        var cross24 = pHostBits === null || ((pHostBits & 0xFFFFFF00) >>> 0) !== ((ipBits & 0xFFFFFF00) >>> 0);
        if (!cross24 && (rec.multihomed || rec.active)) return;
        if (anyActiveTunnel && !rec.active && !isInsideAnyCidr(pHost, explicitTunnelCidrs)) return;
        if (rec.active || rec.multihomed || rec.explicitPeer || cross24) {
          var peerSpec = parseCidrSpec(ip + '/24');
          var matchedSub = (best && best.pivotHost === pHost && best.subnet) ? best.subnet : (peerSpec ? peerSpec.cidr : ip + '/24');
          var peerScore = (rec.active ? 1000 : 0) + 32;
          if (!best || peerScore >= best.score) {
            var tKind2 = rec.hasRoute ? 'route' : (rec.hasSocks ? 'socks' : (rec.active ? 'route' : 'none'));
            best = { pivotHost: pHost, subnet: matchedSub, via: rec.via || (rec.active ? 'tunnel' : 'arp'), tunnelKind: tKind2, active: !!rec.active, activatedAt: rec.activatedAt || 1, peerMatch: true, score: peerScore };
          }
        }
      }
    });
    if (!best) return null;
    return { pivotHost: best.pivotHost, subnet: best.subnet, via: best.via, tunnelKind: best.tunnelKind || 'none', active: best.active, activatedAt: best.activatedAt || 1, peerMatch: best.peerMatch };
  }

  function extractCredMaterial(raw, scope) {
    if (OBOL.context && OBOL.context.material) return OBOL.context.material(raw, scope);
    raw = raw || {};
    var user = String(raw.user || raw.username || '').trim();
    var domain = String(raw.domain || raw.realm || '').trim();
    if (user.indexOf('\\') >= 0) { var up = user.split('\\'); domain = domain || up.shift(); user = up.join('\\'); }
    if (user.indexOf('@') > 0 && !domain) { domain = user.slice(user.indexOf('@') + 1); user = user.slice(0, user.indexOf('@')); }
    var password = raw.password != null ? String(raw.password) : raw.secret != null ? String(raw.secret) : '';
    var nthash = String(raw.nthash || raw.hash || '').trim();
    var type = String(raw.secretType || raw.secret_type || raw.type || '').trim().toUpperCase();
    if (/^(NT|NTHASH|NTLM)$/.test(type) && !nthash) { nthash = password; password = ''; }
    var isSamLocal = !!(raw.local || raw.accountType === 'local' || raw.method === 'sam-dump' || raw.via === 'sam' || raw.kind === 'sam_hash') && (!domain || domain.indexOf('.') < 0);
    var accountType = isSamLocal ? 'local' : (raw.accountType || (domain ? 'domain' : 'unknown'));
    var rawScope = String(scope || raw.scope || '').trim();
    var originHost = String(raw.originHost || raw.reuseFrom || (/^host:/i.test(rawScope) && rawScope.toLowerCase() !== 'host:target' ? rawScope.slice(5) : '')).trim();
    var binding = String(raw.targetBinding || raw.computer || (accountType === 'local' ? raw.host || raw.target || '' : '')).trim();
    if (accountType === 'local' && !binding) binding = originHost || (/^host:/.test(scope || '') ? scope.slice(5) : '');
    var key = JSON.stringify([user.toLowerCase(), domain.toLowerCase(), password, nthash.toLowerCase(), accountType, binding.toLowerCase()]);
    var fp = (OBOL.facts && OBOL.facts.fingerprint) ? OBOL.facts.fingerprint(key) : key;
    return {
      id: 'cred-' + fp,
      user: user,
      domain: domain,
      password: password,
      nthash: nthash,
      accountType: accountType,
      targetBinding: binding,
      method: raw.method || raw.via || ''
    };
  }

  function isStoreLapsBoundElsewhere(v, originHost, aliases) {
    v = v || {};
    var tag = String(v.method || v.via || v.kind || v.source || '').trim();
    if (!/\blaps\b/i.test(tag) && !v.machineBound) return false;
    var bound = String(v.targetBinding || v.computer || originHost || '').trim().toLowerCase().replace(/\.$/, '').replace(/\$$/, '');
    if (!bound) return true;
    return aliases.indexOf(bound) < 0 && aliases.indexOf(bound.split('.')[0]) < 0;
  }

  function isStoreSshPassphraseOnly(v) {
    v = v || {};
    if (String(v.user || v.username || '').trim()) return false;
    return /ssh/i.test(String(v.kind || v.via || v.method || v.format || '')) || /^id_(?:rsa|ed25519|ecdsa|dsa)/i.test(String(v.file || v.path || '').trim());
  }

  function referencesBlob(value, id) {
    if (value === id) return true;
    if (!value || typeof value !== 'object') return false;
    return Object.keys(value).some(function (key) { return referencesBlob(value[key], id); });
  }
  // Also repairs legacy blob ownership and removes previously orphaned binary evidence.
  function reconcileBlobs(deletedIds, clearAll) {
    deletedIds = deletedIds || [];
    function ownerOf(rec) {
      if (rec.engagementId && deletedIds.indexOf(rec.engagementId) < 0 && _mem.engagements[rec.engagementId]) return rec.engagementId;
      return Object.keys(_mem.engagements).find(function (id) {
        return deletedIds.indexOf(id) < 0 && referencesBlob(_mem.engagements[id], rec.id);
      }) || '';
    }
    Object.keys(_mem.blobs).forEach(function (id) {
      var owner = clearAll ? '' : ownerOf(_mem.blobs[id]);
      if (owner) _mem.blobs[id].engagementId = owner; else delete _mem.blobs[id];
    });
    if (!_useIDB || !_db) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      try {
        var tx = _db.transaction(['engagements', 'blobs'], 'readwrite');
        var engagements = tx.objectStore('engagements'), blobs = tx.objectStore('blobs');
        if (clearAll) { engagements.clear(); blobs.clear(); }
        else {
          deletedIds.forEach(function (id) { engagements.delete(id); });
          var req = blobs.openCursor();
          req.onsuccess = function () {
            var cursor = req.result; if (!cursor) return;
            var rec = cursor.value, owner = ownerOf(rec);
            if (!owner) cursor.delete();
            else if (rec.engagementId !== owner) { rec.engagementId = owner; cursor.update(rec); }
            cursor.continue();
          };
        }
        tx.oncomplete = function () { resolve(); };
        tx.onerror = tx.onabort = function () { reject(tx.error || new Error('Evidence cleanup failed')); };
      } catch (err) { reject(err); }
    });
  }

  // ---- change notification ----
  function onChange(fn) { _listeners.push(fn); }
  function emit(reason) { _listeners.forEach(function (fn) { try { fn(reason); } catch (e) {} }); }

  // ---- persistence of the active engagement (debounced) ----
  var _saveTimer = null;
  var _dirtyIds = {};

  function flushSave() {
    if (_saveTimer) {
      clearTimeout(_saveTimer);
      _saveTimer = null;
    }
    var ids = Object.keys(_dirtyIds);
    _dirtyIds = {};
    if (!ids.length) return Promise.resolve();
    var promises = [];
    ids.forEach(function (id) {
      var eng = _mem.engagements[id];
      if (!eng) return;
      eng.updatedAt = Date.now();
      if (_useIDB && _db) {
        promises.push(idbPut('engagements', eng).catch(function () { snapshotFallback(); }));
      } else {
        snapshotFallback();
      }
    });
    return Promise.all(promises);
  }

  function scheduleSave(id) {
    var targetId = id || _activeId;
    if (targetId) {
      _dirtyIds[targetId] = true;
      var eng = _mem.engagements[targetId];
      if (eng) {
        eng.updatedAt = Date.now();
        eng._rev = (eng._rev || 0) + 1;
      }
    }
    if (_saveTimer) return;
    _saveTimer = setTimeout(function () {
      flushSave();
    }, 250);
  }
  function snapshotFallback() {
    // Best-effort: only used when IndexedDB is unavailable. May exceed quota on huge state.
    try { localStorage.setItem(LS_SNAPSHOT, JSON.stringify({ activeId: _activeId, engagements: _mem.engagements })); } catch (e) {}
  }

  // ---- public API ----
  var Store = {
    async init() {
      try {
        try { if (_db) _db.close(); } catch (e0) {} // never leak a prior connection (would block a reset)
        _db = await openDB();
        _useIDB = true;
        var list = await idbGetAll('engagements');
        list.forEach(function (e) { if (e && e.id) _mem.engagements[e.id] = normalizeEngagement(e); });
        var act = await idbGet('settings', 'activeEngagement');
        _activeId = (act && act.value) || null;
      } catch (e) {
        _useIDB = false;
        try {
          var snap = JSON.parse(localStorage.getItem(LS_SNAPSHOT) || 'null');
          if (snap) {
            var rawMap = snap.engagements || {};
            _mem.engagements = {};
            Object.keys(rawMap).forEach(function (k) {
              if (rawMap[k] && typeof rawMap[k] === 'object') {
                var ne = normalizeEngagement(rawMap[k]);
                ne.id = rawMap[k].id || k;
                _mem.engagements[ne.id] = ne;
              }
            });
            _activeId = snap.activeId || null;
          }
        } catch (e2) {}
      }
      // One-time cleanup: the removed legacy auto-migration left auto-imported engagements in
      // some browsers (never user-created). A first-time visitor should never land in an
      // "Imported engagement" - we don't import anything by default. Purge them so a fresh,
      // empty run is what loads. User-created engagements are untouched.
      Object.keys(_mem.engagements).forEach(function (id) {
        if (isLegacyImport(_mem.engagements[id])) {
          delete _mem.engagements[id];
          if (_useIDB && _db) idbDelete('engagements', id).catch(function () {});
          if (_activeId === id) _activeId = null;
        }
      });

      // ensure at least one (clean, empty) engagement exists as a starting point - unnamed, so it
      // shows as "No Run Yet" until the operator actually sets up a run (never a fake "Untitled Run").
      if (!Object.keys(_mem.engagements).length) {
        var eng = newEngagement('');
        _mem.engagements[eng.id] = eng;
        _activeId = eng.id;
        await this._persistEngagement(eng);
        await this.setSetting('activeEngagement', eng.id);
      }
      if (!_activeId || !_mem.engagements[_activeId]) {
        _activeId = Object.keys(_mem.engagements)[0];
      }
      await reconcileBlobs();
      return this;
    },

    usingIndexedDB() { return _useIDB; },

    // engagements
    listEngagements() {
      return Object.keys(_mem.engagements).map(function (k) { return _mem.engagements[k]; })
        .sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    },
    active() { return _mem.engagements[_activeId] || null; },
    activeId() { return _activeId; },
    // One source of truth for how a run's name is shown. An unnamed draft, or a legacy placeholder
    // name from before this change, reads as "Set Up Engagement..." everywhere (chip, selector, library).
    runLabel(eng) {
      var n = eng && eng.name != null ? String(eng.name).trim() : '';
      return (!n || /^(untitled run|new engagement|no run yet|set up engagement\.{0,3})$/i.test(n)) ? 'Set Up Engagement...' : n;
    },
    isConfigured(eng) {
      var e = eng === undefined ? this.active() : eng;
      if (!e) return false;
      var n = e.name != null ? String(e.name).trim() : '';
      return !!n && !/^(untitled run|new engagement|no run yet|set up engagement\.{0,3})$/i.test(n);
    },
    async setActive(id) {
      if (_mem.engagements[id]) {
        await flushSave();
        _activeId = id;
        await this.setSetting('activeEngagement', id);
        emit('active');
      }
    },
    async createEngagement(name, profile) {
      var eng = newEngagement(name);
      if (profile && typeof profile === 'object') {
        eng.profile = Object.assign(eng.profile, profile);
        if (profile.platform) eng.params.platform = profile.platform;
      }
      _mem.engagements[eng.id] = eng;
      _activeId = eng.id;
      await this._persistEngagement(eng);
      await this.setSetting('activeEngagement', eng.id);
      emit('active');
      return eng;
    },
    async deleteEngagement(id) {
      await flushSave();
      await reconcileBlobs([id]);
      delete _mem.engagements[id];
      var remaining = Object.keys(_mem.engagements);
      if (!remaining.length) {
        var fresh = newEngagement('');
        _mem.engagements[fresh.id] = fresh;
        _activeId = fresh.id;
        await this._persistEngagement(fresh);
      } else if (_activeId === id || !_mem.engagements[_activeId]) {
        _activeId = remaining[0];
      }
      await this.setSetting('activeEngagement', _activeId).catch(function () {});
      if (!_useIDB || !_db) snapshotFallback();
      emit('active');
    },
    // Delete every engagement (keeps appearance prefs). The caller reloads; init() then seeds a
    // fresh, empty "Untitled Run".
    async clearEngagements() {
      await flushSave();
      await reconcileBlobs([], true);
      _mem.engagements = {}; _mem.blobs = {}; _activeId = null;
      if (_useIDB && _db) {
        await this.setSetting('activeEngagement', null).catch(function () {});
      } else { snapshotFallback(); }
      emit('active');
    },
    // Full factory reset: erase ALL obol data in this browser - the IndexedDB database (engagements,
    // blobs, settings) plus every obol localStorage/sessionStorage key. The caller reloads afterward.
    async resetAll() {
      if (_saveTimer) clearTimeout(_saveTimer);
      _saveTimer = null; _dirtyIds = {};
      _mem = { engagements: {}, blobs: {}, settings: {} }; _activeId = null;
      try {
        for (var i = localStorage.length - 1; i >= 0; i--) {
          var k = localStorage.key(i);
          if (k && (/^obol(?:[.:-]|$)/i.test(k) || k === LS_PREFS || k === LS_SNAPSHOT)) localStorage.removeItem(k);
        }
      } catch (e) {}
      try {
        for (var si = sessionStorage.length - 1; si >= 0; si--) {
          var sk = sessionStorage.key(si);
          if (sk && /^obol(?:[.:-]|$)/i.test(sk)) sessionStorage.removeItem(sk);
        }
      } catch (e2) {}
      try { if (_db) { _db.close(); _db = null; } } catch (e3) {}
      await new Promise(function (resolve) {
        try {
          if (typeof indexedDB === 'undefined') { resolve(); return; }
          var req = indexedDB.deleteDatabase(DB_NAME);
          req.onsuccess = req.onerror = req.onblocked = function () { resolve(); };
        } catch (e4) { resolve(); }
      });
    },
    async _persistEngagement(eng) {
      if (_useIDB && _db) { try { await idbPut('engagements', eng); return; } catch (e) {} }
      snapshotFallback();
    },

    // ---- export / import (workspace portability) ----
    exportEngagement(id) {
      var e = _mem.engagements[id || _activeId];
      if (!e) return null;
      return { format: 'obol-engagement', version: 1, exportedAt: Date.now(), engagement: JSON.parse(JSON.stringify(e)) };
    },
    exportAll() {
      return {
        format: 'obol-workspace', version: 1, exportedAt: Date.now(),
        engagements: Object.keys(_mem.engagements).map(function (k) { return JSON.parse(JSON.stringify(_mem.engagements[k])); }),
      };
    },
    // Accepts a single engagement, {engagement}, or {engagements:[...]}. Always assigns fresh ids
    // (never clobbers existing engagements). Returns the count imported.
    async importData(data) {
      var list = [];
      if (!data || typeof data !== 'object') return 0;
      if (Array.isArray(data)) list = data;
      else if (Array.isArray(data.engagements)) list = data.engagements;
      else if (data.engagement && typeof data.engagement === 'object' && !Array.isArray(data.engagement)) list = [data.engagement];
      else if (data.id || Array.isArray(data.facts) || Array.isArray(data.targets) || typeof data.name === 'string') list = [data];   // a bare engagement object
      var added = 0;
      for (var i = 0; i < list.length; i++) {
        var raw = list[i];
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)
          || (typeof raw.name !== 'string' && !raw.id && !Array.isArray(raw.facts) && !Array.isArray(raw.targets))) continue;
        var cloned;
        try { cloned = JSON.parse(JSON.stringify(raw)); } catch (err) { continue; }
        var e = normalizeEngagement(cloned);
        e.id = uid('eng');
        e.importedAt = Date.now();
        e.updatedAt = Date.now();
        delete e.migratedFrom;
        _mem.engagements[e.id] = e;
        await this._persistEngagement(e);
        _activeId = e.id;
        added++;
      }
      if (added) { await this.setSetting('activeEngagement', _activeId); emit('active'); }
      return added;
    },
    importEngagement(data) {
      return this.importData(data);
    },

    // mutate the active engagement then persist + notify
    update(mutator, reason) {
      var eng = _mem.engagements[_activeId];
      if (!eng) return;
      var skipReconcile = (reason === 'activity-only' || reason === 'checklist');
      var contextBefore = (!skipReconcile && OBOL.context) ? OBOL.context.beforeUpdate(eng) : null;
      mutator(eng);
      Object.defineProperty(eng, '_nmapZeroPortBackfilled', { value: false, configurable: true, writable: true, enumerable: false });
      if (eng._fsCache) Object.defineProperty(eng, '_fsCache', { value: null, configurable: true, writable: true, enumerable: false });
      if (!skipReconcile && OBOL.context) OBOL.context.reconcile(eng, contextBefore);
      scheduleSave();
      emit(reason === 'activity-only' ? 'activity' : (reason || 'update'));
    },

    // ---- facts (as OBOL.facts, stored serialized on the engagement) ----
    factSet() {
      var eng = this.active();
      if (eng && !eng._nmapZeroPortBackfilled) {
        Object.defineProperty(eng, '_nmapZeroPortBackfilled', { value: true, configurable: true, writable: true, enumerable: false });
        backfillZeroPortNmapSweeps(eng);
      }
      var arr = ((eng && eng.facts) || []).filter(function (f) { return f && typeof f === 'object' && f.kind; });
      var fs = new OBOL.facts.FactSet(arr.map(OBOL.facts.factFromJson));
      return fs;
    },
    // Active target focus for multi-target engagements: null / '' means engagement-wide ('all'),
    // while an IP string focuses the coach and command templating on that specific box.
    activeTarget() {
      var eng = this.active();
      return (eng && eng.activeTarget) || null;
    },
    setActiveTarget(ip) {
      this.update(function (eng) {
        var clean = ip ? String(ip).trim() : null;
        eng.activeTarget = clean;
        eng.params = eng.params || {};
        if (clean) {
          eng.params.target = clean;
        } else {
          delete eng.params.target;
          var hasPin = !!(OBOL.context && typeof OBOL.context.pin === 'function' && OBOL.context.pin(eng) !== undefined);
          if (!hasPin) {
            delete eng.params.username;
            delete eng.params.user;
            delete eng.params.password;
            delete eng.params.nthash;
            delete eng.params.credentialId;
            delete eng.params.authRealm;
            delete eng.params.auth_realm;
            delete eng.params.accountType;
          }
        }
      }, 'active-target');
    },
    removeTarget(ipOrId) {
      var key = String(ipOrId || '').trim();
      if (!key) return null;
      var removedIp = null;
      this.update(function (eng) {
        var removed = (eng.targets || []).find(function (x) { return x && (x.id === key || x.ip === key); });
        removedIp = removed ? String(removed.ip || removed.id || key).trim() : key;
        eng.targets = (eng.targets || []).filter(function (x) { return x && x.id !== key && x.ip !== key && x.ip !== removedIp; });
        if (removedIp) {
          var remScope = 'host:' + removedIp;
          eng.facts = (eng.facts || []).filter(function (f) { return !f || f.scope !== remScope; });
          if (eng.checklist && typeof eng.checklist === 'object') {
            migrateChecklist(eng);
            Object.keys(eng.checklist).forEach(function (ck) {
              var pair; try { pair = JSON.parse(ck); } catch (err) { return; }
              if (Array.isArray(pair) && pair[0] === removedIp) delete eng.checklist[ck];
            });
          }
          if (eng.checklistByTarget && typeof eng.checklistByTarget === 'object') {
            delete eng.checklistByTarget[removedIp];
          }
          if (eng.contextSelections && typeof eng.contextSelections === 'object') {
            if (eng.contextSelections.byTarget) delete eng.contextSelections.byTarget[removedIp];
            if (eng.contextSelections.targetDomains) delete eng.contextSelections.targetDomains[removedIp];
            if (eng.contextSelections.anonymousByTarget) delete eng.contextSelections.anonymousByTarget[removedIp];
          }
          if (eng.webRequests && typeof eng.webRequests === 'object') {
            delete eng.webRequests[removedIp];
          }
          if (Array.isArray(eng.screenshots)) {
            eng.screenshots = eng.screenshots.filter(function (s) { return !s || s.target !== removedIp; });
          }
          if (Array.isArray(eng.credentials)) {
            eng.credentials = eng.credentials.filter(function (c) {
              return !c || (c.scope !== remScope && c.targetBinding !== removedIp);
            });
          }
          if (Array.isArray(eng.activities)) {
            eng.activities = eng.activities.filter(function (a) {
              return !a || (a.target !== removedIp && a.scope !== remScope);
            });
          }
          eng.params = eng.params || {};
          if (eng.params.target === removedIp || eng.activeTarget === removedIp) {
            var nextIp = eng.targets[0] ? (eng.targets[0].ip || eng.targets[0].id) : '';
            if (nextIp) { eng.params.target = nextIp; eng.activeTarget = nextIp; }
            else { delete eng.params.target; eng.activeTarget = null; }
          }
        }
      }, 'targets');
      return removedIp;
    },
    // In-place Target Edit & Atomic Re-IP Migration:
    // Updates IP, hostname, domain, OS (and optional LHOST) for a target. When the IP changes
    // (e.g., lab instance respawned on a new address), migrates all scoped facts, checklist progress,
    // credentials, context selections, screenshots, and Run Log activities (rewriting commands to the
    // new IP while preserving originalCommand and keeping raw stdout untouched).
    editTarget(oldIpOrId, patch) {
      patch = patch || {};
      var eng = this.active();
      if (!eng) return { ok: false, error: 'No active engagement' };
      var key = String(oldIpOrId || '').trim();
      if (!key) return { ok: false, error: 'Missing target identifier' };

      function replaceIpExact(str, fromIp, toIp) {
        if (!str || !fromIp || !toIp || fromIp === toIp) return str;
        var escIp = String(fromIp).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        var re = new RegExp('(^|[^0-9.])' + escIp + '(?![0-9.])', 'g');
        return String(str).replace(re, '$1' + toIp);
      }

      var result = {
        ok: true,
        reIp: false,
        oldIp: key,
        newIp: key,
        hostname: '',
        domain: '',
        os: '',
        lhostChanged: false,
        oldLhost: '',
        newLhost: '',
        rewrittenCommands: 0,
      };

      this.update(function (e) {
        e.targets = e.targets || [];
        e.params = e.params || {};
        var t = e.targets.find(function (x) { return x && (x.ip === key || x.id === key); });
        if (!t) {
          t = { id: uid('t'), ip: key, hostname: '', domain: '', os: '' };
          e.targets.push(t);
        }
        var oldIp = String(t.ip || t.id || key).trim();
        var newIp = patch.ip != null && String(patch.ip).trim() ? String(patch.ip).trim() : oldIp;
        var reIp = newIp !== oldIp;

        var oldLhost = String(e.params.lhost || '').trim();
        var newLhost = patch.lhost !== undefined ? String(patch.lhost || '').trim() : oldLhost;
        var lhostChanged = !!(newLhost && oldLhost && newLhost !== oldLhost);
        if (patch.lhost !== undefined && newLhost) {
          e.params.lhost = newLhost;
        }

        // If newIp already exists as another target record in scope, merge cleanly into `t`
        if (reIp) {
          var dupIdx = e.targets.findIndex(function (x) { return x && x !== t && (x.ip === newIp || x.id === newIp); });
          if (dupIdx >= 0) {
            var dup = e.targets[dupIdx];
            if (!t.hostname && dup.hostname) t.hostname = dup.hostname;
            if (!t.domain && dup.domain) t.domain = dup.domain;
            if (!t.os && dup.os) t.os = dup.os;
            if (Array.isArray(dup.previousIps)) {
              t.previousIps = (t.previousIps || []).concat(dup.previousIps);
            }
            e.targets.splice(dupIdx, 1);
          }
          var prevList = Array.isArray(t.previousIps) ? t.previousIps.slice() : [];
          if (prevList.indexOf(oldIp) < 0) prevList.push(oldIp);
          prevList = prevList.filter(function (p) { return p && p !== newIp; });
          t.previousIps = prevList;
          t.lastReIpAt = Date.now();
          t.ip = newIp;
        }

        if (patch.hostname !== undefined) t.hostname = String(patch.hostname || '').trim();
        if (patch.domain !== undefined) t.domain = String(patch.domain || '').trim().replace(/\.$/, '');
        if (patch.os !== undefined) t.os = String(patch.os || '').trim();

        var oldScope = 'host:' + oldIp;
        var newScope = 'host:' + newIp;

        // 1. Migrate facts scope & host bindings
        if (reIp && Array.isArray(e.facts)) {
          e.facts.forEach(function (f) {
            if (!f || typeof f !== 'object') return;
            if (f.scope === oldScope) f.scope = newScope;
            if (f.value && typeof f.value === 'object' && !Array.isArray(f.value)) {
              if (f.value.host === oldIp) f.value.host = newIp;
              if (f.value.ip === oldIp) f.value.ip = newIp;
              if (f.value.target === oldIp) f.value.target = newIp;
              if (f.value.targetBinding === oldIp) f.value.targetBinding = newIp;
              if (f.value.forHost === oldIp) f.value.forHost = newIp;
              if (f.value.originHost === oldIp) f.value.originHost = newIp;
              if (f.value.reuseFrom === oldIp) f.value.reuseFrom = newIp;
              if (f.value.pivotHost === oldIp) f.value.pivotHost = newIp;
            }
          });
        }

        // 2. Sync edited identity fields (hostname, domain, os) into facts for newScope
        if (OBOL.facts) {
          var SUP = OBOL.facts.ProofState ? OBOL.facts.ProofState.SUPPORTED : 'supported';
          var fs = new OBOL.facts.FactSet((e.facts || []).filter(Boolean).map(OBOL.facts.factFromJson).filter(Boolean));
          if (patch.hostname !== undefined) {
            fs.facts = fs.facts.filter(function (f) { return !(f.scope === newScope && f.kind === 'host.hostname'); });
            if (t.hostname) {
              var hParts = t.hostname.split('.');
              fs.add(OBOL.facts.makeFact({
                kind: 'host.hostname',
                scope: newScope,
                value: { name: hParts[0], fqdn: hParts.length > 1 ? t.hostname : (t.domain ? hParts[0] + '.' + t.domain : '') },
                state: SUP,
                source: 'target-edit',
              }));
            }
          }
          if (patch.domain !== undefined) {
            fs.facts = fs.facts.filter(function (f) { return !(f.scope === newScope && f.kind === 'host.domain'); });
            if (t.domain) {
              fs.add(OBOL.facts.makeFact({
                kind: 'host.domain',
                scope: newScope,
                value: { domain: t.domain },
                state: SUP,
                source: 'target-edit',
              }));
            }
          }
          if (patch.os !== undefined) {
            fs.facts = fs.facts.filter(function (f) { return !(f.scope === newScope && (f.kind === 'host.os' || f.kind === 'host.os_hint') && f.source === 'target-edit'); });
            if (t.os) {
              var fam = /win/i.test(t.os) ? 'windows' : (/linux|ubuntu|debian|centos|redhat|rhel|fedora|arch|kali|freebsd|unix/i.test(t.os) ? 'linux' : '');
              fs.add(OBOL.facts.makeFact({
                kind: 'host.os',
                scope: newScope,
                value: { os: t.os, family: fam },
                state: SUP,
                source: 'target-edit',
              }));
            }
          }
          fs.add(OBOL.facts.makeFact({ kind: 'target.configured', scope: newScope, source: 'targets' }));
          e.facts = fs.facts.map(OBOL.facts.factToJson);
        }

        // 3. Migrate checklist keys
        if (reIp && e.checklist && typeof e.checklist === 'object') {
          migrateChecklist(e);
          Object.keys(e.checklist).forEach(function (ck) {
            var pair; try { pair = JSON.parse(ck); } catch (err) { return; }
            if (!Array.isArray(pair) || pair[0] !== oldIp) return;
            var newCk = checklistKey(pair[1], newIp);
            if (!e.checklist[newCk] || e.checklist[ck] === 'done') {
              e.checklist[newCk] = e.checklist[ck];
            }
            delete e.checklist[ck];
          });
        }

        // 4. Migrate credentials & contextSelections
        if (reIp && Array.isArray(e.credentials)) {
          e.credentials.forEach(function (c) {
            if (!c || typeof c !== 'object') return;
            if (c.scope === oldScope) c.scope = newScope;
            if (c.targetBinding === oldIp) c.targetBinding = newIp;
          });
        }
        if (e.contextSelections && typeof e.contextSelections === 'object') {
          var cs = e.contextSelections;
          if (reIp) {
            if (cs.byTarget && cs.byTarget[oldIp] !== undefined) {
              if (cs.byTarget[newIp] === undefined) cs.byTarget[newIp] = cs.byTarget[oldIp];
              delete cs.byTarget[oldIp];
            }
            if (cs.targetDomains && cs.targetDomains[oldIp] !== undefined) {
              if (cs.targetDomains[newIp] === undefined) cs.targetDomains[newIp] = cs.targetDomains[oldIp];
              delete cs.targetDomains[oldIp];
            }
            if (cs.anonymousByTarget && cs.anonymousByTarget[oldIp] !== undefined) {
              if (cs.anonymousByTarget[newIp] === undefined) cs.anonymousByTarget[newIp] = cs.anonymousByTarget[oldIp];
              delete cs.anonymousByTarget[oldIp];
            }
          }
          if (patch.domain !== undefined) {
            cs.targetDomains = cs.targetDomains || {};
            if (t.domain) cs.targetDomains[newIp] = t.domain;
            else delete cs.targetDomains[newIp];
          }
        }

        // 5. Migrate Run Log activities & rewrite commands (keeping stdout untouched)
        var rewritten = 0;
        (e.activities || []).forEach(function (a) {
          if (!a || typeof a !== 'object') return;
          var isTargetAct = (a.target === oldIp || a.target === newIp || a.scope === oldScope || a.scope === newScope);
          if (reIp && (a.target === oldIp || a.scope === oldScope)) {
            a.target = newIp;
            a.scope = newScope;
          }
          if (a.command) {
            var nextCmd = a.command;
            if (reIp && isTargetAct) {
              nextCmd = replaceIpExact(nextCmd, oldIp, newIp);
            }
            if (lhostChanged) {
              nextCmd = replaceIpExact(nextCmd, oldLhost, newLhost);
            }
            if (nextCmd !== a.command) {
              if (!a.originalCommand) a.originalCommand = a.command;
              a.command = nextCmd;
              if (reIp && isTargetAct) a.reIpFrom = a.reIpFrom || oldIp;
              if (lhostChanged) a.reLhostFrom = a.reLhostFrom || oldLhost;
              rewritten++;
            }
          }
        });

        // 6. Migrate screenshots, webRequests, sweepScopeByAction, and reportNotes
        if (reIp && Array.isArray(e.screenshots)) {
          e.screenshots.forEach(function (s) {
            if (s && s.target === oldIp) s.target = newIp;
          });
        }
        if (reIp && e.webRequests && typeof e.webRequests === 'object' && e.webRequests[oldIp]) {
          e.webRequests[newIp] = (e.webRequests[newIp] || []).concat(e.webRequests[oldIp]).slice(0, 8);
          delete e.webRequests[oldIp];
        }
        if (reIp && e.sweepScopeByAction && typeof e.sweepScopeByAction === 'object') {
          Object.keys(e.sweepScopeByAction).forEach(function (ak) {
            if (e.sweepScopeByAction[ak] === oldIp) e.sweepScopeByAction[ak] = newIp;
          });
        }
        if (reIp && e.reportNotes && typeof e.reportNotes === 'object') {
          Object.keys(e.reportNotes).forEach(function (rk) {
            if (rk.indexOf(oldIp) >= 0) {
              var nextRk = replaceIpExact(rk, oldIp, newIp);
              if (nextRk !== rk) {
                if (!e.reportNotes[nextRk]) e.reportNotes[nextRk] = e.reportNotes[rk];
                delete e.reportNotes[rk];
              }
            }
          });
        }

        // 7. Update active target & params
        if (reIp) {
          if (e.params.target === oldIp || !e.params.target) e.params.target = newIp;
          if (e.activeTarget === oldIp || !e.activeTarget) e.activeTarget = newIp;
          try {
            var oldLsKey = 'obol.apath:' + e.id + ':' + oldIp;
            var newLsKey = 'obol.apath:' + e.id + ':' + newIp;
            var remembered = localStorage.getItem(oldLsKey);
            if (remembered != null) {
              localStorage.setItem(newLsKey, remembered);
              localStorage.removeItem(oldLsKey);
            }
          } catch (err) {}
        }
        if (patch.domain !== undefined && (e.params.target === newIp || e.targets.length <= 1)) {
          e.params.domain = t.domain || '';
        }

        result.reIp = reIp;
        result.oldIp = oldIp;
        result.newIp = newIp;
        result.hostname = t.hostname || '';
        result.domain = t.domain || '';
        result.os = t.os || '';
        result.lhostChanged = lhostChanged;
        result.oldLhost = oldLhost;
        result.newLhost = newLhost;
        result.rewrittenCommands = rewritten;
      }, 'targets');

      return result;
    },
    resolvedContext(opts) {
      return OBOL.context.resolve(Object.assign({ engagement: this.active() }, opts || {}));
    },
    selectCredential(id, target, opts) {
      var selOpts = (opts && typeof opts === 'object') ? opts : { manual: true };
      this.update(function (eng) { OBOL.context.select(eng, id, target, selOpts); }, 'credential-selection');
    },
    setCredentialPin(enabled) {
      this.update(function (eng) { OBOL.context.setPin(eng, !!enabled); }, 'credential-pin');
    },
    credentialPin() {
      var selected = OBOL.context && OBOL.context.pin(this.active());
      return { enabled: selected !== undefined, credentialId: selected === undefined ? null : selected };
    },
    checklistKey: checklistKey,
    setChecklist(actionId, state, target) {
      this.update(function (eng) {
        migrateChecklist(eng);
        var tgt = target || eng.activeTarget || (eng.params && eng.params.target);
        eng.checklist[checklistKey(actionId, tgt)] = state;
        if (target === '*') {
          ((eng.targets) || []).forEach(function (t) {
            var ip = t && (t.ip || t.id);
            if (ip) eng.checklist[checklistKey(actionId, ip)] = state;
          });
        }
      }, 'done');
    },
    doneIdsForTarget(target, facts, engagement) {
      var eng = engagement || this.active() || {}, out = {};
      migrateChecklist(eng);
      target = target || eng.activeTarget || (eng.params && eng.params.target) || '*';
      var targetFacts = this.factSetForTarget ? this.factSetForTarget(target) : null;
      var tf = targetFacts || facts;
      var epochTarget = targetFacts ? OBOL.pack.accessEpoch(targetFacts) : null;
      var epochFacts = facts ? OBOL.pack.accessEpoch(facts) : epochTarget;
      Object.keys(eng.checklist).forEach(function (key) {
        var pair; try { pair = JSON.parse(key); } catch (e) { return; }
        if (!Array.isArray(pair) || (pair[0] !== target && pair[0] !== '*')) return;
        var state = eng.checklist[key], id = pair[1];
        if (state === 'done'
          || (epochFacts && state === 'empty:' + epochFacts)
          || (epochTarget && state === 'empty:' + epochTarget)) {
          if (state === 'done' && (id === 'flag-hunt-windows' || id === 'flag-hunt-linux')) {
            var localSatisfied = !!(tf && tf.has && (tf.has('objective.local_flag') || tf.has('objective.flag') || tf.has('host.user_flag_sweep_empty') || tf.has('host.system_flag_sweep_complete')));
            if (!localSatisfied) return;
          }
          if (state === 'done' && (id === 'flag-hunt-root-windows' || id === 'flag-hunt-root-linux')) {
            var rootSatisfied = !!(tf && tf.has && (tf.has('objective.root_flag') || tf.has('host.system_flag_sweep_complete') || tf.has('host.root_flag_sweep_complete')));
            if (!rootSatisfied) return;
          }
          out[id] = true;
        }
        if (state === 'empty' && !(eng.activities || []).some(function (a) {
          return (a.action_id || a.actionId) === id && activityTarget(a) === target && (a.addedCount > 0 || (a.produced || []).some(function (k) { return !/^(blocker\.|credential\.validation$)/.test(k); }));
        })) out[id] = true;
      });
      return out;
    },
    pivotRouteForTarget(ip) {
      var targetIp = String(ip || '').trim();
      if (!targetIp) return null;
      var eng = this.active();
      var arr = ((eng && eng.facts) || []).filter(function (f) { return f && typeof f === 'object' && f.kind; });
      return findPivotRoute(arr, targetIp);
    },
    // A per-target FactSet: this host's facts + applicable domain-/engagement-scoped facts.
    // Unscanned targets in multi-target engagements do not inherit other hosts' domain credentials/loot
    // until they have been scanned, and non-AD Linux hosts do not inherit Windows AD/DC compromise facts.
    factSetForTarget(ip) {
      var eng = this.active();
      if (eng && !eng._nmapZeroPortBackfilled) {
        Object.defineProperty(eng, '_nmapZeroPortBackfilled', { value: true, configurable: true, writable: true, enumerable: false });
        backfillZeroPortNmapSweeps(eng);
      }
      var rawFacts = (eng && eng.facts) || [];
      var cacheVer = eng ? (
        (eng._rev || 0) + ':' + rawFacts.length + ':' + ((eng.targets && eng.targets.length) || 0)
        + ':' + (eng.contextSelections ? JSON.stringify(eng.contextSelections) : '')
        + ':' + (OBOL.context && OBOL.context.pin ? String(OBOL.context.pin(eng)) : '')
      ) : '';
      if (eng) {
        if (!eng._fsCache || eng._fsCache.ver !== cacheVer || eng._fsCache.factsRef !== rawFacts || eng._fsCache.lastFact !== rawFacts[rawFacts.length - 1]) {
          Object.defineProperty(eng, '_fsCache', {
            value: { ver: cacheVer, factsRef: rawFacts, lastFact: rawFacts[rawFacts.length - 1], map: Object.create(null) },
            configurable: true,
            writable: true,
            enumerable: false
          });
        } else if (eng._fsCache.map[ip]) {
          var hit = eng._fsCache.map[ip];
          var view = Object.create(OBOL.facts.FactSet.prototype);
          view.facts = hit.facts.slice();
          view.state_changed = [];
          return view;
        }
      }
      var arr = rawFacts.filter(function (f) { return f && typeof f === 'object' && f.kind; });
      var hostScope = 'host:' + ip;
      var aliases = storeTargetAliases(eng, ip, arr);
      function isOwnHostScope(sc) {
        if (!sc || sc.indexOf('host:') !== 0) return false;
        if (sc === hostScope) return true;
        var hKey = sc.slice(5).toLowerCase().replace(/\$$/, '');
        return aliases.indexOf(hKey) >= 0;
      }
      var targetList = (eng && eng.targets) || [];
      var multiTarget = targetList.length > 1 || arr.some(function (f) {
        return f && f.scope && f.scope.indexOf('host:') === 0 && !isOwnHostScope(f.scope) && f.scope !== 'host:target';
      });
      var hostFacts = arr.filter(function (f) { return f && (isOwnHostScope(f.scope) || (!multiTarget && f.scope === 'host:target')); });
      var directPivTs = 0;
      for (var dpi = 0; dpi < hostFacts.length; dpi++) {
        var dpf = hostFacts[dpi];
        if (dpf && dpf.state === 'supported' && dpf.source === 'pivot-projection' && (dpf.kind === 'pivot.active' || dpf.kind === 'tunnel.route' || dpf.kind === 'tunnel.socks' || (dpf.kind === 'tunnel.reachable_via_pivot' && dpf.value && dpf.value.active === true))) {
          var dts = Number(dpf.created_at || 0) || 1;
          if (!directPivTs || dts < directPivTs) directPivTs = dts;
        }
      }
      var pivPre = multiTarget ? findPivotRoute(arr, ip) : null;
      var activePivAt = (pivPre && pivPre.activatedAt) || directPivTs || 0;
      var hasOpenPortsNow = hostFacts.some(function (f) { return f && f.state === 'supported' && (f.kind === 'ports.open' || /^port:\d+$/.test(f.kind)); });
      var stripPrePivotQuick = ((pivPre && pivPre.active) || directPivTs > 0) && !hasOpenPortsNow;
      if (stripPrePivotQuick) {
        hostFacts = hostFacts.filter(function (f) {
          if (f && f.kind === 'scan.nmap.quick') {
            if (f.value && f.value.noOpenPorts === true && !/proxychains/i.test(String(f.source || ''))) return false;
            if (activePivAt > 1 && Number(f.created_at || 0) > 0 && Number(f.created_at) < activePivAt) return false;
          }
          return true;
        });
      }
      var hasZeroPortScan = hostFacts.some(function (f) {
        return f && f.state === 'supported' && f.kind === 'scan.nmap.quick' && f.value && f.value.noOpenPorts === true;
      }) && !hostFacts.some(function (f) {
        return f && f.state === 'supported' && (f.kind === 'ports.open' || /^port:\d+$/.test(f.kind));
      });
      var hasHostActivity = hostFacts.some(function (f) {
        return f.state === 'supported' && f.kind.indexOf('target.') !== 0
          && f.kind !== 'host.hostname' && f.kind !== 'host.domain' && f.kind !== 'host.fqdn'
          && !((f.kind === 'host.os' || f.kind === 'host.os_hint') && f.source === 'target-edit')
          && !(f.kind === 'scan.nmap.quick' && f.value && f.value.noOpenPorts === true);
      });
      if (multiTarget && !hasHostActivity) {
        var isRegTarget = targetList.some(function (t) { return (t.ip || t.id) === ip; });
        var extraUnscanned = [];
        if (pivPre && OBOL.facts && OBOL.facts.makeFact && !hostFacts.some(function (f) { return f && f.state === 'supported' && f.kind === 'tunnel.reachable_via_pivot'; })) {
          extraUnscanned.push({
            kind: 'tunnel.reachable_via_pivot',
            scope: hostScope,
            state: 'supported',
            source: 'pivot-projection',
            created_at: pivPre.activatedAt || 1,
            value: { pivotHost: pivPre.pivotHost, subnet: pivPre.subnet, via: pivPre.via, tunnelKind: pivPre.tunnelKind || 'none', active: pivPre.active }
          });
        }
        if (isRegTarget) {
          var unscannedDomains = domainsForTarget(eng, ip, hostFacts, arr);
          if (Object.keys(unscannedDomains).length) {
            extraUnscanned = extraUnscanned.concat(storeProjectDirMetadataFacts(arr, unscannedDomains));
          }
          var selByTgt = eng && eng.contextSelections && eng.contextSelections.byTarget && eng.contextSelections.byTarget[ip];
          var anonByTgt = eng && eng.contextSelections && eng.contextSelections.anonymousByTarget && eng.contextSelections.anonymousByTarget[ip];
          if (selByTgt && !anonByTgt && !hasZeroPortScan) {
            arr.forEach(function (f) {
              if (!f || f.state !== 'supported') return;
              if (!/^credential\.(?:available|plaintext|password|ntlm_hash)$|^hash\.ntlm$/.test(f.kind)) return;
              var fv = f.value || {};
              if (fv.method !== 'briefing') return;
              if (!hostFacts.some(function (hf) { return hf && hf.kind === f.kind && hf.state === 'supported'; })) {
                extraUnscanned.push(Object.assign({}, f, { scope: hostScope }));
              }
            });
          }
        }
          var unFs = new OBOL.facts.FactSet(hostFacts.concat(extraUnscanned).map(OBOL.facts.factFromJson));
          if (eng && eng._fsCache) eng._fsCache.map[ip] = unFs;
          return unFs;
        }
      var isLinux = storeHasConflictingNonAdEvidence(hostFacts, null) || (hostFacts.some(function (f) {
        if (f.state !== 'supported') return false;
        if (f.kind === 'foothold.linux' || f.kind === 'os.linux') return true;
        if (f.kind === 'host.os_family' || f.kind === 'host.os_hint' || f.kind === 'host.os') {
          var fam = String((f.value && (f.value.family || f.value.os)) || '').toLowerCase();
          return /\b(?:linux|unix|ubuntu|debian|centos|freebsd|openbsd|netbsd)\b/.test(fam);
        }
        return false;
      }) && !hostFacts.some(function (f) {
        return f.state === 'supported' && (f.kind === 'foothold.windows' || f.kind === 'os.windows'
          || ((f.kind === 'host.os_family' || f.kind === 'host.os_hint' || f.kind === 'host.os') && /windows/i.test(String((f.value && (f.value.family || f.value.os)) || ''))));
      }));
      var hasAdOrSmb = hostFacts.some(function (f) {
        return f.state === 'supported' && /^(smb|ldap|kerberos|winrm)\.reachable$|^ad\.dc_candidate$|^port:(445|389|636|88|5985|5986)$/.test(f.kind);
      });
      var isDc = !multiTarget || hostFacts.some(function (f) {
        return f.state === 'supported' && /^(kerberos\.reachable|ad\.dc_candidate|port:(88|3268|3269))$/.test(f.kind);
      });
      var hostHasPortScan = hostFacts.some(function (f) {
        return f && f.state === 'supported' && (f.kind === 'ports.open' || f.kind === 'scan.nmap.quick' || f.kind === 'scan.nmap.full');
      });
      var hostHasDcPort = hostFacts.some(function (f) {
        return f && f.state === 'supported' && /^port:(88|389|636|3268|3269|9389)$/.test(f.kind);
      });
      var isNonDcMemberScan = hostHasPortScan && !hostHasDcPort;
      if (isNonDcMemberScan) isDc = false;
      var DC_ONLY_DOMAIN_RE = /^(access\.admin|loot\.ntds|hash\.krbtgt|persistence\.domain|ad\.(dc_candidate|domain_controller|anonymous_bind|acl_lead|control_paths|attack_paths|group_joined|domain_control)|adcs\.vulnerable)$/;
      var targetDomains = domainsForTarget(eng, ip, hostFacts, arr);
      var sel = arr.filter(function (f) {
        var s = f.scope || '';
        if (isOwnHostScope(s) || (!multiTarget && s === 'host:target')) {
          if (stripPrePivotQuick && f.kind === 'scan.nmap.quick') {
            if (f.value && f.value.noOpenPorts === true && !/proxychains/i.test(String(f.source || ''))) return false;
            if (activePivAt > 1 && Number(f.created_at || 0) > 0 && Number(f.created_at) < activePivAt) return false;
          }
          if (isNonDcMemberScan && f.source === 'entailment' && /^(ad\.dc_candidate|ldap\.reachable|kerberos\.reachable)$/.test(f.kind)) return false;
          return true;
        }
        if (s === '' || s.indexOf('scope:') === 0) return !multiTarget || hasHostActivity;
        if (s.indexOf('domain:') === 0) {
          if (/^(?:foothold\.|(?:smb|ldap|winrm|ssh|rdp|mssql)\.authenticated$|credential\.(?:validated|validation|admin)$)/.test(f.kind)) return false;
          if (!multiTarget && s === 'domain:domain' && /^(credential\.|dns\.)/.test(f.kind)) return true;
          if (!targetDomains[normalizeDomain(s.slice(7))]) return false;
          if (isLinux && !hasAdOrSmb) {
            return f.kind.indexOf('credential.') === 0 || f.kind.indexOf('dns.') === 0;
          }
          if (!isDc && DC_ONLY_DOMAIN_RE.test(f.kind)) return false;
          return true;
        }
        return false;
      });
      var mapped = sel.map(OBOL.facts.factFromJson);
      if (multiTarget && hasHostActivity && !(isLinux && !hasAdOrSmb) && Object.keys(targetDomains).length) {
        var projDir = storeProjectDirMetadataFacts(arr, targetDomains);
        for (var pdi = 0; pdi < projDir.length; pdi++) {
          var pdf = OBOL.facts.factFromJson(projDir[pdi]);
          if (pdf && !mapped.some(function (mf) { return mf && mf.state === 'supported' && mf.kind === pdf.kind; })) {
            mapped.push(pdf);
          }
        }
      }
      if (multiTarget && hasHostActivity && !storeHasConflictingNonAdEvidence(hostFacts, null) && !mapped.some(function (mf) { return mf && mf.state === 'supported' && mf.kind === 'ad.user_list'; })) {
        var hasBruteSurface = hostFacts.some(function (f) { return f && f.state === 'supported' && /^(?:ssh|ftp|http|https|rdp)\.reachable$|^port:(?:21|22|80|443|2222|3389)$/.test(f.kind); });
        if (hasBruteSurface) {
          var domKeysForUl = Object.keys(targetDomains);
          var ulFact = arr.find(function (f) {
            if (!f || f.state !== 'supported' || f.kind !== 'ad.user_list') return false;
            var ulSc = String(f.scope || '');
            if (ulSc.indexOf('host:') === 0) return isOwnHostScope(ulSc);
            if (ulSc.indexOf('domain:') === 0) return !!targetDomains[normalizeDomain(ulSc.slice(7))];
            var ulDom = normalizeDomain((f.value && (f.value.domain || f.value.name)) || '');
            if (ulDom) return !!targetDomains[ulDom];
            return domKeysForUl.length > 0;
          });
          if (ulFact) {
            var ulf = OBOL.facts.factFromJson(ulFact);
            if (ulf) mapped.push(ulf);
          }
        }
      }
      if (multiTarget && hasHostActivity && OBOL.facts && OBOL.facts.makeFact) {
        var piv = findPivotRoute(arr, ip);
        if (piv && !mapped.some(function (f) { return f && f.state === 'supported' && f.kind === 'tunnel.reachable_via_pivot'; })) {
          mapped.push(OBOL.facts.makeFact({
            kind: 'tunnel.reachable_via_pivot',
            scope: hostScope,
            state: 'supported',
            source: 'pivot-projection',
            created_at: piv.activatedAt || 1,
            value: { pivotHost: piv.pivotHost, subnet: piv.subnet, via: piv.via, tunnelKind: piv.tunnelKind || 'none', active: piv.active }
          }));
        }
        var aliases = storeTargetAliases(eng, ip, hostFacts);
        var otherSources = [];
        for (var oi = 0; oi < arr.length; oi++) {
          var of = arr[oi];
          if (!of || of.state !== 'supported' || !of.scope) continue;
          var ohost = '';
          if (of.scope.indexOf('host:') === 0 && of.scope !== 'host:target') {
            ohost = of.scope.slice(5);
            if (ohost === ip || aliases.indexOf(ohost.toLowerCase().replace(/\$$/, '')) >= 0) continue;
          } else if (of.scope.indexOf('domain:') === 0 && of.scope !== 'domain:domain') {
            var odom = of.scope.slice(7);
            if (targetDomains[normalizeDomain(odom)]) continue;
            ohost = (of.value && (of.value.originHost || of.value.host)) || odom;
          } else {
            continue;
          }
          if (/^credential\.(?:available|plaintext|ntlm_hash|ssh_key|certificate)$|^loot\.ssh_key$|^ssh\.private_key$/.test(of.kind)) {
            otherSources.push({ fact: of, originHost: ohost });
          }
        }
        if (otherSources.length) {
          var hasAuthSurface = hostFacts.some(function (f) { return f && f.state === 'supported' && STORE_AUTH_SURFACE_RE.test(f.kind); });
          var hasSshSurface = hostFacts.some(function (f) { return f && f.state === 'supported' && /^(?:port:(?:22|2222)|ssh\.reachable)$/.test(f.kind); });
          var destIsLinux = isLinux || (hostFacts.some(function (f) {
            if (!f || f.state !== 'supported') return false;
            if (/^(?:foothold\.linux|os\.linux)$/.test(f.kind)) return true;
            if ((f.kind === 'host.os_family' || f.kind === 'host.os_hint' || f.kind === 'host.os') && f.value && /\b(?:linux|unix|ubuntu|debian|centos|freebsd|openbsd|netbsd)\b/i.test(String(f.value.family || f.value.os || ''))) return true;
            return false;
          }) && !hostFacts.some(function (f) {
            return f && f.state === 'supported' && /^(?:foothold\.windows|os\.windows|winrm\.reachable|port:5985)$/.test(f.kind);
          }));
          var destHasAdSurface = !destIsLinux && (Object.keys(targetDomains).some(function (dk) { return dk.indexOf('.') > 0 && dk !== 'workgroup' && dk !== 'domain'; }) || hostFacts.some(function (f) {
            if (!f || f.state !== 'supported') return false;
            if (/^(?:kerberos\.reachable|ldap\.reachable|ad\.dc_candidate|ad\.domain_controller|port:(?:88|389|636|3268|3269))$/.test(f.kind)) return true;
            if (f.kind === 'ad.domain_known' && f.value && String(f.value.name || '').indexOf('.') > 0) return true;
            if (f.kind === 'host.domain' && f.value && String(f.value.domain || f.value.name || '').indexOf('.') > 0 && String(f.value.domain || f.value.name || '').toLowerCase() !== 'workgroup') return true;
            return false;
          }));
          var destIsWorkgroupWin = !destHasAdSurface && !destIsLinux && hostFacts.some(function (f) {
            if (!f || f.state !== 'supported') return false;
            var fv = f.value;
            if (f.kind === 'host.workgroup' && fv && (fv.standalone === true || (fv.workgroup && String(fv.workgroup).indexOf('.') < 0))) return true;
            if (f.kind === 'host.domain' && fv) {
              var hd = String(fv.domain || fv.name || '').trim();
              if (hd && (hd.toLowerCase() === 'workgroup' || hd.indexOf('.') < 0)) return true;
            }
            if (f.kind === 'smb.signing' && fv && fv.workgroup === true) return true;
            return false;
          });
          var tgtObjForReuse = ((eng && eng.targets) || []).find(function (t) { return t && (t.ip || t.id) === ip; }) || null;
          var destIsStandaloneNonAd = !destHasAdSurface && storeHasConflictingNonAdEvidence(hostFacts, tgtObjForReuse);
          var hasNativeCred = mapped.some(function (f) {
            if (!f || f.state !== 'supported' || f.scope !== hostScope || !/^credential\.(?:available|plaintext|ntlm_hash)$/.test(f.kind)) return false;
            var fv = f.value || {};
            if (fv.unvalidatedOnTarget) return false;
            return !!(String(fv.user || fv.username || '').trim() && (fv.password || fv.secret || fv.nthash || fv.hash));
          });
          var isAnon = !!(((eng && eng.contextSelections && eng.contextSelections.anonymousByTarget) || {})[ip]);
          var hasPinnedOrSelected = (OBOL.context && OBOL.context.pin(eng) !== undefined)
            || !!(OBOL.context && OBOL.context.selectedId(eng, ip))
            || isAnon
            || hasNativeCred;
          var seenReuse = Object.create(null), seenAvail = Object.create(null), seenKey = Object.create(null);
          mapped.forEach(function (bf) {
            if (!bf || bf.state !== 'supported') return;
            var bv = bf.value || {};
            if (bf.kind === 'credential.reuse_candidate') {
              seenReuse[[String(bv.user || '').toLowerCase(), bv.password || bv.secret || '', String(bv.nthash || '').toLowerCase(), String(bv.keyPath || '').trim()].join('|')] = 1;
            } else if (bf.kind === 'credential.available') {
              seenAvail[extractCredMaterial(bv, bf.scope).id] = 1;
            } else if (bf.kind === 'loot.ssh_key') {
              seenKey[String(bv.keyPath || bv.path || bv.file || '').trim()] = 1;
            }
          });
          var adHostSet = Object.create(null);
          for (var ahi = 0; ahi < arr.length; ahi++) {
            var ahf = arr[ahi];
            if (ahf && ahf.state === 'supported' && ahf.scope && ahf.scope.indexOf('host:') === 0 && /^(?:ad\.domain_known|ad\.dc_candidate|kerberos\.reachable|ldap\.reachable|os\.windows|foothold\.windows|winrm\.reachable|smb\.reachable|port:(?:88|389|445|5985))$/.test(ahf.kind)) {
              adHostSet[ahf.scope.slice(5)] = 1;
            }
          }
          var hasCertKey = mapped.some(function (bf) { return bf && bf.state === 'supported' && bf.kind === 'credential.certificate'; });
          for (var si = 0; si < otherSources.length; si++) {
            var srcFact = otherSources[si].fact, srcHost = otherSources[si].originHost, sv = srcFact.value || {};
            if (/^credential\.(?:available|plaintext|ntlm_hash)$/.test(srcFact.kind)) {
              if (sv.unresolved || sv.association === 'unresolved') continue;
              if (isStoreLapsBoundElsewhere(sv, srcHost, aliases) || isStoreSshPassphraseOnly(sv)) continue;
              var mat = extractCredMaterial(sv, srcFact.scope);
              if (!mat.password && !mat.nthash) continue;
              var srcProvenAdDoms = [];
              arr.forEach(function (af) {
                if (!af || af.state !== 'supported' || af.scope !== ('host:' + srcHost) || af.kind !== 'ad.domain_known') return;
                var adn = cleanStoreAdDomain(af.value && (af.value.domain || af.value.name));
                if (adn && adn.indexOf('.') > 0) {
                  srcProvenAdDoms.push(adn);
                  srcProvenAdDoms.push(adn.split('.')[0]);
                }
              });
              var isSamOrLocal = !!(sv.accountType === 'local' || sv.local || sv.method === 'sam-dump' || sv.via === 'sam' || sv.kind === 'sam_hash');
              var domMatchesProvenAd = !!(mat.domain && (mat.domain.indexOf('.') > 0 || srcProvenAdDoms.indexOf(String(mat.domain).toLowerCase()) >= 0) && String(mat.domain).toLowerCase() !== 'workgroup');
              var svForHost = String(sv.forHost || mat.forHost || '').trim().toLowerCase().replace(/\$$/, '');
              var boundToThisTarget = !!(svForHost && (aliases.indexOf(svForHost) >= 0 || (svForHost.indexOf('.') > 0 && aliases.indexOf(svForHost.split('.')[0]) >= 0)));
              var localHostOnly = isSamOrLocal && !domMatchesProvenAd && !boundToThisTarget;
              if (localHostOnly || (boundToThisTarget && sv.accountType === 'local')) mat.accountType = 'local';
              var srcHasAdFact = !!adHostSet[srcHost];
              var srcIsAdDomainCred = !localHostOnly && !boundToThisTarget && ((!!mat.domain && String(mat.domain).toLowerCase() !== 'workgroup')
                || /^domain:/i.test(srcFact.scope || '')
                || (srcHasAdFact && mat.accountType !== 'local'));
              var srcIsOtherStandaloneHost = !srcIsAdDomainCred && srcHost && srcHost !== ip && !boundToThisTarget;
              var specCrossDomain = !boundToThisTarget && !!(localHostOnly || (srcIsAdDomainCred && ((destIsLinux && !destHasAdSurface) || destIsWorkgroupWin || destIsStandaloneNonAd)) || (srcIsOtherStandaloneHost && !piv && !destHasAdSurface));
              var rKey = [String(mat.user || '').toLowerCase(), mat.password, String(mat.nthash || '').toLowerCase(), ''].join('|');
              if (!seenReuse[rKey]) {
                seenReuse[rKey] = 1;
                mapped.push(OBOL.facts.makeFact({
                  kind: 'credential.reuse_candidate',
                  scope: hostScope,
                  state: 'supported',
                  source: 'cross-host-reuse',
                  created_at: srcFact.created_at || 1,
                  value: {
                    user: mat.user,
                    password: mat.password,
                    secret: mat.password,
                    nthash: mat.nthash,
                    keyPath: '',
                    domain: mat.domain,
                    originHost: srcHost,
                    forHost: mat.forHost || sv.forHost || '',
                    realm_hint: mat.realmHint || sv.realm_hint || '',
                    accountType: mat.accountType,
                    localHostOnly: localHostOnly,
                    credentialId: mat.id,
                    reuseHypothesis: true,
                    speculativeCrossDomainReuse: specCrossDomain
                  }
                }));
              }
              if (hasAuthSurface && (!hasPinnedOrSelected || boundToThisTarget) && !localHostOnly && mat.user && !seenAvail[mat.id]) {
                seenAvail[mat.id] = 1;
                mapped.push(OBOL.facts.makeFact({
                  kind: 'credential.available',
                  scope: hostScope,
                  state: 'supported',
                  source: 'cross-host-reuse',
                  created_at: srcFact.created_at || 1,
                  value: {
                    user: mat.user,
                    domain: mat.domain,
                    password: mat.password,
                    secret: mat.password,
                    nthash: mat.nthash,
                    accountType: mat.accountType,
                    targetBinding: mat.targetBinding,
                    forHost: mat.forHost || sv.forHost || '',
                    realm_hint: mat.realmHint || sv.realm_hint || '',
                    credentialId: mat.id,
                    method: mat.method,
                    originHost: srcHost,
                    reuseFrom: srcHost,
                    unvalidatedOnTarget: true,
                    speculativeCrossDomainReuse: specCrossDomain
                  }
                }));
              }
            } else {
              if (srcFact.kind === 'credential.certificate' && sv.kind !== 'private_key' && !sv.ssh_key_path && !sv.keyPath && !sv.key_path && !sv.keyfile) continue;
              var kp = String(sv.ssh_key_path || sv.sshKeyPath || sv.keyPath || sv.key_path || sv.keyfile || sv.path || sv.file || 'id_rsa').trim();
              var ku = String(sv.user || sv.username || sv.owner || '').trim();
              var allowCrossSsh = !!(eng && eng.ui && eng.ui.allowCrossHostSshKeyReuse);
              if (!allowCrossSsh) {
                var skForHost = String(sv.forHost || '').trim().toLowerCase().replace(/\$$/, '');
                var matchesAlias = !!(skForHost && aliases.indexOf(skForHost) >= 0);
                var srcIsMatchingDom = /^domain:/i.test(srcFact.scope || '') && !!targetDomains[normalizeDomain(srcFact.scope.slice(7))];
                var sameAdLink = destHasAdSurface && !!adHostSet[srcHost] && Object.keys(targetDomains).some(function (dk) { return dk.indexOf('.') > 0 && dk !== 'workgroup' && dk !== 'domain'; });
                var pivSshLink = !!(piv && (piv.pivotHost === srcHost || piv.pivotHost === ip));
                if (!matchesAlias && !srcIsMatchingDom && !sameAdLink && !pivSshLink) continue;
              }
              var rkKey = [ku.toLowerCase(), '', '', kp].join('|');
              if (!seenReuse[rkKey]) {
                seenReuse[rkKey] = 1;
                mapped.push(OBOL.facts.makeFact({
                  kind: 'credential.reuse_candidate',
                  scope: hostScope,
                  state: 'supported',
                  source: 'cross-host-reuse',
                  created_at: srcFact.created_at || 1,
                  value: {
                    user: ku,
                    password: '',
                    secret: '',
                    nthash: '',
                    keyPath: kp,
                    originHost: srcHost,
                    accountType: sv.accountType || 'local',
                    reuseHypothesis: true
                  }
                }));
              }
              if (hasAuthSurface && !hasPinnedOrSelected) {
                if (!seenKey[kp]) {
                  seenKey[kp] = 1;
                  mapped.push(OBOL.facts.makeFact({
                    kind: 'loot.ssh_key',
                    scope: hostScope,
                    state: 'supported',
                    source: 'cross-host-reuse',
                    created_at: srcFact.created_at || 1,
                    value: {
                      path: kp,
                      file: kp,
                      keyPath: kp,
                      user: ku,
                      originHost: srcHost,
                      reuseFrom: srcHost,
                      unvalidatedOnTarget: true
                    }
                  }));
                }
                if (hasSshSurface && !hasCertKey) {
                  hasCertKey = true;
                  mapped.push(OBOL.facts.makeFact({
                    kind: 'credential.certificate',
                    scope: hostScope,
                    state: 'supported',
                    source: 'cross-host-reuse',
                    created_at: srcFact.created_at || 1,
                    value: {
                      kind: 'private_key',
                      path: kp,
                      file: kp,
                      keyPath: kp,
                      user: ku,
                      encrypted: !!sv.encrypted,
                      originHost: srcHost,
                      reuseFrom: srcHost,
                      unvalidatedOnTarget: true
                    }
                  }));
                }
              }
            }
          }
        }
      }
      if (OBOL.facts && OBOL.facts.makeFact) {
        var hasLoopbackAccess = mapped.some(function (f) {
          return f && f.state === 'supported' && (f.kind === 'foothold.linux' || f.kind === 'foothold.windows' || f.kind === 'pivot.ports');
        });
        if (hasLoopbackAccess) {
          var loopbackPorts = {};
          for (var lbi = 0; lbi < mapped.length; lbi++) {
            var lbf = mapped[lbi];
            if (!lbf || lbf.state !== 'supported' || (lbf.kind !== 'scan.local.listeners' && lbf.kind !== 'pivot.ports')) continue;
            var lbv = lbf.value || {};
            var lbList = Array.isArray(lbv.ports) ? lbv.ports : [];
            for (var lbp = 0; lbp < lbList.length; lbp++) {
              var pNum = parseInt(lbList[lbp] && typeof lbList[lbp] === 'object' ? lbList[lbp].port : lbList[lbp], 10);
              if (pNum === 3306 || pNum === 5432) loopbackPorts[pNum] = true;
            }
            if (Array.isArray(lbv.forwards)) {
              for (var lbfw = 0; lbfw < lbv.forwards.length; lbfw++) {
                var fwObj = lbv.forwards[lbfw] || {};
                var fwP = parseInt(fwObj.rport || fwObj.remotePort || fwObj.port, 10);
                if (fwP === 3306 || fwP === 5432) loopbackPorts[fwP] = true;
              }
            }
            var singleLbP = parseInt(lbv.port, 10);
            if (singleLbP === 3306 || singleLbP === 5432) loopbackPorts[singleLbP] = true;
          }
          var projectLoopbackKind = function (kName, portVal) {
            if (!mapped.some(function (f) { return f && f.state === 'supported' && f.kind === kName; })) {
              mapped.push(OBOL.facts.makeFact({
                kind: kName,
                scope: hostScope,
                state: 'supported',
                source: 'loopback-db-projection',
                created_at: 1,
                value: { port: portVal, proto: 'tcp', loopback: true }
              }));
            }
          };
          if (loopbackPorts[3306]) {
            projectLoopbackKind('port:3306', 3306);
            projectLoopbackKind('service.mysql', 3306);
          }
          if (loopbackPorts[5432]) {
            projectLoopbackKind('port:5432', 5432);
            projectLoopbackKind('service.postgresql', 5432);
          }
        }
      }
      var builtFs = new OBOL.facts.FactSet(mapped);
      if (eng && eng._fsCache) eng._fsCache.map[ip] = builtFs;
      return builtFs;
    },
    // The identity of a target at a glance: IP + the hostname and AD domain obol has proven for it (or
    // the domain the operator scoped). Both the target page and the engagement Attack Path render this,
    // so "Hostname: FOREST / Domain: corp.local" fills in the moment the fact is captured. Empty strings
    // for anything not yet known - the caller decides whether to show the slot or hide it.
    targetIdentity(ip) {
      var eng = this.active() || {};
      var params = eng.params || {};
      var tgt = (eng.targets || []).find(function (t) { return t.ip === ip || t.id === ip; }) || {};
      var realIp = tgt.ip || ip;
      var fs = this.factSetForTarget(realIp);
      function first(kind, keys) {
        var vals = fs.values(kind) || [];
        for (var i = 0; i < vals.length; i++) {
          for (var k = 0; k < keys.length; k++) { var v = vals[i] && vals[i][keys[k]]; if (v) return String(v).trim(); }
        }
        return '';
      }
      var fqdn = first('host.fqdn', ['fqdn', 'name']);
      var domain = (tgt.domain || first('host.domain', ['domain', 'name']) || first('ad.domain_known', ['name', 'domain']) || ((eng.targets || []).length <= 1 ? params.domain || '' : '')).trim();
      var workgroup = (!domain && first('host.workgroup', ['label', 'workgroup'])) || '';
      var rawFactHostname = first('host.hostname', ['name', 'hostname']);
      var cleanFactHn = _cleanStoreHostname(rawFactHostname);
      var factHostname = cleanFactHn ? cleanFactHn.name : '';
      var cleanTgtHn = _cleanStoreHostname(tgt.hostname || '');
      var validTgtHn = cleanTgtHn ? cleanTgtHn.name : '';
      var domFirstLabel = domain ? domain.split('.')[0].toLowerCase() : '';
      var tgtHostIsDomPrefix = !!(validTgtHn && domFirstLabel && validTgtHn.toLowerCase() === domFirstLabel && factHostname && factHostname.toLowerCase() !== domFirstLabel);
      var fqdnShortClean = (fqdn && fqdn.toLowerCase() !== domain.toLowerCase()) ? _cleanStoreHostname(fqdn.split('.')[0]) : null;
      var hostname = ((tgtHostIsDomPrefix ? '' : validTgtHn) || factHostname || (fqdnShortClean ? fqdnShortClean.name : '')).trim();
      var rawOs = ((OBOL.targets && OBOL.targets.hostOs ? OBOL.targets.hostOs(fs, tgt) : '') || tgt.os || '').trim();
      var os = (OBOL.targets && OBOL.targets.cleanOs) ? OBOL.targets.cleanOs(rawOs) : rawOs;
      return { ip: realIp, hostname: hostname, domain: domain, workgroup: workgroup, fqdn: fqdn, os: os };
    },
    addFacts(facts, reason, observedTarget) {
      // facts: array of OBOL.facts (or serialized). Returns count actually added (deduped).
      if (!facts || !facts.length) return 0;
      var eng = this.active();
      if (!eng) return 0;
      var fs = new OBOL.facts.FactSet((eng.facts || []).filter(Boolean).map(OBOL.facts.factFromJson).filter(Boolean));
      var added = 0, addedKinds = [], normalizedInput = [];
      var curMhScopes = _computeMultihomedScopes((eng.facts || []).concat(facts || []));
      var degradedInBatch = {}, cleanVerInBatch = {}, cleanQuickInBatch = {};
      (facts || []).forEach(function (f) {
        if (!f) return;
        var fact = f.kind ? (f.state ? f : OBOL.facts.factFromJson(f)) : null;
        if (fact) {
          if (fact.scope) fact.scope = _normDomainScopeStr(fact.scope);
          if (fact.kind === 'host.hostname' && fact.value) {
            var chIn = _cleanStoreHostname(fact.value.name || fact.value.hostname || '');
            if (!chIn || !chIn.name) return;
            if (fact.value.name && fact.value.name !== chIn.name) { fact.value.raw_hostname = fact.value.raw_hostname || fact.value.name; fact.value.name = chIn.name; }
            if (fact.value.hostname && fact.value.hostname !== chIn.name) { fact.value.raw_hostname = fact.value.raw_hostname || fact.value.hostname; fact.value.hostname = chIn.name; }
          }
          if (fact.kind === 'host.custom_artifact' && fact.value && /^[A-Za-z]:\\(?:AM|PM)(?:\s|$)/i.test(String(fact.value.path || fact.value.dir || ''))) return;
          if ((fact.kind === 'network.subnet_candidate' || fact.kind === 'host.arp_neighbor') && fact.value && fact.value.via === 'context-phase-pivot' && ((_STORE_CLIENT_SESSION_SRC_RE.test(String(fact.source || '')) && !curMhScopes[fact.scope]) || _STORE_REMOTE_BATCH_SRC_RE.test(String(fact.source || '')))) return;
          if (fact.state === OBOL.facts.ProofState.SUPPORTED && fact.scope) {
            if (fact.kind === 'scan.nmap.degraded') degradedInBatch[fact.scope] = true;
            else if (fact.kind === 'scan.nmap.version') cleanVerInBatch[fact.scope] = true;
            else if (fact.kind === 'scan.nmap.quick' && (!fact.value || !fact.value.noOpenPorts)) cleanQuickInBatch[fact.scope] = true;
          }
          normalizedInput.push(fact);
          if (fs.add(fact)) { added++; addedKinds.push(fact.kind); }
        }
      });
      if (Object.keys(degradedInBatch).length || Object.keys(cleanVerInBatch).length || Object.keys(cleanQuickInBatch).length) {
        var beforeDegFilter = fs.facts.length;
        fs.facts = fs.facts.filter(function (f) {
          if (!f || !f.scope) return true;
          if (f.kind === 'scan.nmap.version' && degradedInBatch[f.scope] && !cleanVerInBatch[f.scope]) return false;
          if (f.kind === 'scan.nmap.degraded' && cleanVerInBatch[f.scope] && !degradedInBatch[f.scope]) return false;
          return true;
        });
        if (fs.facts.length !== beforeDegFilter) added++;
        Object.keys(cleanQuickInBatch).forEach(function (qSc) {
          if (degradedInBatch[qSc] || cleanVerInBatch[qSc]) return;
          fs.facts.forEach(function (df) {
            if (df && df.state === OBOL.facts.ProofState.SUPPORTED && df.scope === qSc && df.kind === 'scan.nmap.degraded') {
              df.value = Object.assign({}, df.value || {}, { quickRecovered: true });
              added++;
            }
          });
        });
      }
      // Reflect a proven hostname onto its target record, so the UI can show "IP · HOSTNAME"
      // (the header/list already render target.hostname when set; nothing populated it before).
      if (added) {
        var SUP = OBOL.facts.ProofState.SUPPORTED;
        fs.facts.forEach(function (f) {
          if ((f.kind === 'ad.domain_known' || f.kind === 'ad.domain' || f.kind === 'host.domain') && f.state === SUP) {
            var dv = f.value || {};
            var dName = String(dv.domain || dv.name || '').trim().replace(/0\.$/, '').replace(/\.$/, '');
            if (dName && dName.toLowerCase() !== 'domain' && dName.toLowerCase() !== 'workgroup' && dName.indexOf('.') > 0) {
              eng.params = eng.params || {};
              var domainHost = /^host:/.test(f.scope || '') ? f.scope.slice(5) : '';
              if (domainHost) {
                (eng.targets || []).forEach(function (tg) { if (tg.ip === domainHost && !tg.domain) tg.domain = dName; });
              }
              if (!eng.params.domain && (domainHost === eng.params.target || (!domainHost && (eng.targets || []).length <= 1))) eng.params.domain = dName;
            }
          }
        });
        fs.facts.forEach(function (f) {
          if ((f.kind === 'host.hostname' || f.kind === 'host.fqdn') && f.state === SUP && String(f.scope).indexOf('host:') === 0) {
            var ip = f.scope.slice(5), v = f.value || {};
            var rawFq = String(v.fqdn || '').trim().toLowerCase();
            var rawNameCand = String(v.name || v.hostname || v.fqdn || '').split('.')[0];
            var cleanedCand = _cleanStoreHostname(rawNameCand);
            var name = cleanedCand ? cleanedCand.name : '';
            if (!name) return;
            (eng.targets || []).forEach(function (tg) {
              if (tg.ip !== ip) return;
              var tgDom = String(tg.domain || (eng.params && eng.params.domain) || '').trim().toLowerCase();
              var domLabel = tgDom ? tgDom.split('.')[0] : '';
              if (f.kind === 'host.fqdn' && tgDom && rawFq === tgDom) return;
              var isTlsOnlySrc = (v.via === 'ssl-cert' || v.source === 'tls-cert');
              var prevWasWeakTls = Boolean(tg._hostnameViaTls && !isTlsOnlySrc);
              if (!tg.hostname || prevWasWeakTls) {
                tg.hostname = name;
                tg._hostnameViaTls = isTlsOnlySrc;
              } else if (f.kind === 'host.hostname' && domLabel && tg.hostname.toLowerCase() === domLabel && name.toLowerCase() !== domLabel) {
                tg.hostname = name;
                tg._hostnameViaTls = isTlsOnlySrc;
              }
            });
          }
          if ((f.kind === 'host.os_hint' || f.kind === 'host.os' || f.kind === 'host.os_family') && f.state === SUP && String(f.scope).indexOf('host:') === 0) {
            var ipOs = f.scope.slice(5), ov = f.value || {};
            var rawOs = ov.os || ov.family || ov.name || '';
            var clean = (OBOL.targets && OBOL.targets.cleanOs) ? OBOL.targets.cleanOs(rawOs) : rawOs;
            if (clean && clean.toLowerCase() !== 'windows' && clean.toLowerCase() !== 'linux') {
              (eng.targets || []).forEach(function (tg) { if (tg.ip === ipOs) tg.os = clean; });
            } else if (clean) {
              (eng.targets || []).forEach(function (tg) { if (tg.ip === ipOs && !tg.os) tg.os = clean.charAt(0).toUpperCase() + clean.slice(1); });
            }
          }
          if (f.kind === 'web.http_request_captured' && f.state === SUP && f.value && typeof f.value === 'object') {
            var reqIp = (f.scope && String(f.scope).indexOf('host:') === 0) ? String(f.scope).slice(5) : String(observedTarget || (eng.params && eng.params.target) || 'default');
            if (reqIp && reqIp !== 'target') {
              eng.webRequests = eng.webRequests || {};
              var list = Array.isArray(eng.webRequests[reqIp]) ? eng.webRequests[reqIp] : [];
              var rv = f.value;
              var key = String(rv.method || 'GET').toUpperCase() + ' ' + String(rv.path || '/');
              var filtered = list.filter(function (item) {
                return (String(item.method || 'GET').toUpperCase() + ' ' + String(item.path || '/')) !== key;
              });
              filtered.unshift({
                id: rv.id || uid('req'),
                capturedAt: Date.now(),
                method: rv.method || 'GET',
                path: rv.path || '/',
                host: rv.host || reqIp,
                scheme: rv.scheme || 'http',
                origin: rv.origin || '',
                url: rv.url || '',
                contentType: rv.contentType || '',
                cookies: rv.cookies || '',
                headers: rv.headers || {},
                params: Array.isArray(rv.params) ? rv.params : [],
                raw: String(rv.raw || '').slice(0, 16384)
              });
              eng.webRequests[reqIp] = filtered.slice(0, 8);
            }
          }
          var isCredFact = (f.kind === 'credential.available' || f.kind === 'credential.plaintext' || f.kind === 'credential.ntlm_hash'
            || f.type === 'credential.available' || f.type === 'credential.plaintext');
          if (isCredFact && f.state === SUP) {
            var cv = f.value || {};
            var u = String(cv.user || cv.username || '').trim();
            var rawH = String(cv.nthash || cv.hash || '').trim();
            var rawP = String(cv.secret || cv.password || '');
            var isNT = (cv.secret_type === 'NT' || cv.secretType === 'NT' || cv.hash_type === 'ntlm' || (!!rawH && !rawP));
            var h = String(rawH || (isNT ? rawP : '') || '').trim();
            var p = isNT ? '' : rawP;
            var d = String(cv.domain || '').trim() || ((f.scope && f.scope.indexOf('domain:') === 0 && f.scope !== 'domain:domain') ? f.scope.slice(7) : '');
            var st = isNT ? 'NT' : (cv.secretType || cv.secret_type || 'password');
            if (u && (p || h)) {
              eng.credentials = eng.credentials || [];
              var exists = eng.credentials.some(function (c) {
                return (c.user || '').toLowerCase() === u.toLowerCase()
                  && String(c.domain || '').toLowerCase() === d.toLowerCase()
                  && (c.secret || c.password || '') === (p || '')
                  && (c.nthash || '') === (h || '')
                  && String(c.targetBinding || c.computer || '') === String(cv.targetBinding || cv.computer || '');
              });
              if (!exists) {
                eng.credentials.push({
                  id: uid('cred'),
                  user: u,
                  domain: d,
                  secret: p || '',
                  nthash: h || '',
                  secretType: st,
                  source: 'recovered',
                  scope: f.scope || '',
                  originHost: cv.originHost || ((f.scope && f.scope.indexOf('host:') === 0 && f.scope !== 'host:target') ? f.scope.slice(5) : ''),
                  forHost: cv.forHost || '',
                  realmHint: cv.realm_hint || cv.realmHint || '',
                  inferredDomain: !!cv.inferredDomain,
                  method: cv.method || cv.via || '',
                  targetBinding: cv.targetBinding || '',
                  computer: cv.computer || '',
                  accountType: cv.accountType || '',
                  association: cv.association || '',
                  notes: 'Discovered via ' + (cv.method || f.source || 'evidence')
                });
              }
              // New material is offered as a candidate. Selection is deliberate and target-specific.
            }
          }
        });
        var shouldRecomputeBh = reason !== 'bloodhound' && reason !== 'bloodhound-preset' && reason !== 'bloodhound-recompute'
          && eng.bloodhound && eng.bloodhound._graph
          && addedKinds.some(function (k) { return /^(?:credential\.(?:available|plaintext|ntlm_hash|validated)|(?:smb|ldap|winrm|rdp|ssh|mssql)\.authenticated|ad\.group_joined)$/.test(k || ''); });
        var collectBhOwned = function (targetEng) {
          var list = [];
          ((targetEng && targetEng.credentials) || []).forEach(function (c) { if (c && c.user) list.push(String(c.user).toUpperCase()); });
          if (targetEng && targetEng.params && targetEng.params.username) list.push(String(targetEng.params.username).toUpperCase());
          (((targetEng && targetEng.bloodhound) && targetEng.bloodhound.ownedExtra) || []).forEach(function (x) {
            if (!x) return;
            var sx = String(x).trim();
            list.push(sx.indexOf('@') >= 0 ? sx.toUpperCase() : sx.split('@')[0].toUpperCase());
          });
          (fs.facts || []).forEach(function (ff) {
            if (!ff || ff.state !== SUP || !ff.value) return;
            if (ff.kind === 'ad.group_joined') {
              if (ff.value.group) list.push(String(ff.value.group).toUpperCase());
              if (ff.value.user) list.push(String(ff.value.user).toUpperCase());
            } else if (ff.kind === 'credential.validated' || /^(?:smb|ldap|winrm|rdp|mssql)\.authenticated$/.test(ff.kind || '')) {
              if (ff.value.user) list.push(String(ff.value.user).replace(/^.*\\/, '').split('@')[0].toUpperCase());
            }
          });
          return list.filter(function (v, i, a) { return v && a.indexOf(v) === i; });
        };
        if (shouldRecomputeBh) {
          if (OBOL.bloodhound && typeof OBOL.bloodhound.ownedPaths === 'function' && typeof OBOL.bloodhound.toFacts === 'function') {
            try {
              var bhOwned = collectBhOwned(eng);
              if (bhOwned.length) {
                var bhPaths = OBOL.bloodhound.ownedPaths(eng.bloodhound, bhOwned);
                var bhFacts = OBOL.bloodhound.toFacts(eng.bloodhound, bhPaths, _normDomainScopeStr('domain:' + (eng.bloodhound.domain || 'domain')));
                (bhFacts || []).forEach(function (bf) {
                  if (!bf) return;
                  var bFact = bf.kind ? (bf.state ? bf : OBOL.facts.factFromJson(bf)) : null;
                  if (bFact && fs.add(bFact)) { added++; addedKinds.push(bFact.kind); }
                });
              }
            } catch (_bhErr) {}
          } else if (OBOL.lazy && typeof OBOL.lazy.loadGroup === 'function') {
            var targetEngId = eng.id;
            OBOL.lazy.loadGroup('domain').then(function () {
              var liveEng = Store.active();
              if (!liveEng || liveEng.id !== targetEngId || !liveEng.bloodhound || !liveEng.bloodhound._graph) return;
              if (!OBOL.bloodhound || typeof OBOL.bloodhound.ownedPaths !== 'function' || typeof OBOL.bloodhound.toFacts !== 'function') return;
              try {
                var asyncOwned = collectBhOwned(liveEng);
                if (!asyncOwned.length) return;
                var asyncPaths = OBOL.bloodhound.ownedPaths(liveEng.bloodhound, asyncOwned);
                var asyncFacts = OBOL.bloodhound.toFacts(liveEng.bloodhound, asyncPaths, _normDomainScopeStr('domain:' + (liveEng.bloodhound.domain || 'domain')));
                if (asyncFacts && asyncFacts.length) Store.addFacts(asyncFacts, 'bloodhound-recompute');
              } catch (_bhAsyncErr) {}
            });
          }
        }
      }
      if (added || normalizedInput.length) {
        eng.facts = fs.facts.map(OBOL.facts.factToJson);
        backfillZeroPortNmapSweeps(eng);
        Object.defineProperty(eng, '_nmapZeroPortBackfilled', { value: true, configurable: true, writable: true, enumerable: false });
        if (eng._fsCache) Object.defineProperty(eng, '_fsCache', { value: null, configurable: true, writable: true, enumerable: false });
        var activeIp = String((eng.params || {}).target || eng.activeTarget || '').trim();
        var selected = OBOL.context && OBOL.context.selectedId(eng, activeIp);
        if (OBOL.context && activeIp && (!selected || !OBOL.context.credentials(eng).some(function (c) { return c.id === selected; })) && OBOL.context.pin(eng) === undefined
          && !((eng.contextSelections || {}).anonymousByTarget || {})[activeIp]) {
          var applicable = this.factSetForTarget(activeIp).facts;
          var domainUnknown = !Object.keys(domainsForTarget(eng, activeIp, applicable.filter(function (f) { return f.scope === 'host:' + activeIp; }))).length;
          var candidateFacts = normalizedInput.filter(function (f) {
            return f && f.state === 'supported' && /^credential\.(available|plaintext|ntlm_hash)$/.test(f.kind)
              && ((observedTarget === activeIp && domainUnknown && /^domain:/.test(f.scope || ''))
                || applicable.some(function (a) { return a.kind === f.kind && a.scope === f.scope && OBOL.facts.valuesEqual(a.value, f.value); }));
          });
          candidateFacts.sort(function (a, b) {
            var aUser = String((a.value && (a.value.user || a.value.username || a.value.principal)) || '').replace(/^.*\\/, '');
            var bUser = String((b.value && (b.value.user || b.value.username || b.value.principal)) || '').replace(/^.*\\/, '');
            var aAdm = /^(?:administrator|admin|root|krbtgt)$/i.test(aUser) ? 1 : 0;
            var bAdm = /^(?:administrator|admin|root|krbtgt)$/i.test(bUser) ? 1 : 0;
            return bAdm - aAdm;
          });
          var candidateFact = candidateFacts[0];
          if (candidateFact) {
            var materialValue = Object.assign({}, candidateFact.value);
            if (!materialValue.domain && /^domain:/.test(candidateFact.scope || '') && candidateFact.scope !== 'domain:domain') materialValue.domain = candidateFact.scope.slice(7);
            var candidateId = OBOL.context.material(materialValue, candidateFact.scope).id;
            if (OBOL.context.credentials(eng).some(function (c) { return c.id === candidateId; })) OBOL.context.select(eng, candidateId, activeIp);
          }
        }
        scheduleSave();
        emit(reason || 'facts');
      }
      // celebrate genuine milestone proof (foothold/admin/flag/loot) - presentation only.
      if (addedKinds.length && OBOL.coins) { try { OBOL.coins.burstForFactKinds(addedKinds); } catch (e) {} }
      return added;
    },
    setFacts(factset, reason) {
      var eng = this.active();
      if (!eng) return;
      eng.facts = factset.facts.map(OBOL.facts.factToJson);
      backfillZeroPortNmapSweeps(eng);
      Object.defineProperty(eng, '_nmapZeroPortBackfilled', { value: true, configurable: true, writable: true, enumerable: false });
      if (eng._fsCache) Object.defineProperty(eng, '_fsCache', { value: null, configurable: true, writable: true, enumerable: false });
      scheduleSave();
      emit(reason || 'facts');
    },
    retractFactKind(kind, scope) {
      if (typeof scope !== 'string') throw new Error('A fact scope is required for retraction');
      var eng = this.active();
      if (!eng) return;
      var fs = this.factSet();
      fs.facts = fs.facts.filter(function (f) { return f.kind !== kind || f.scope !== scope; });
      this.setFacts(fs, 'retract');
    },

    // ---- blobs (screenshots / large evidence) ----
    async putBlob(blob, meta) {
      var id = uid('blob');
      if (!_activeId) throw new Error('An engagement is required for binary evidence');
      var rec = Object.assign({ at: Date.now() }, meta || {}, { id: id, engagementId: _activeId, blob: blob });
      _mem.blobs[id] = rec;
      if (_useIDB && _db) { try { await idbPut('blobs', rec); } catch (e) {} }
      return id;
    },
    async getBlob(id) {
      if (_mem.blobs[id]) return _mem.blobs[id];
      if (_useIDB && _db) { try { return await idbGet('blobs', id); } catch (e) {} }
      return null;
    },

    // ---- settings ----
    async setSetting(key, value) {
      _mem.settings[key] = value;
      if (_useIDB && _db) { try { await idbPut('settings', { key: key, value: value }); } catch (e) {} }
      else { writePref(key, value); }
    },
    getSetting(key) {
      if (key in _mem.settings) return _mem.settings[key];
      var p = readPrefs();
      return p[key];
    },

    // prefs (sync, tiny) - for pre-paint skin/route
    pref: readPrefs,
    setPref: writePref,

    onChange: onChange,
    _newEngagement: newEngagement,
  };

  OBOL.store = Store;
})(typeof globalThis !== 'undefined' ? globalThis : this);
