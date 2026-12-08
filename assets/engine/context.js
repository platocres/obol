/*!
 * OBOL resolved context. Selection is a material reference, never proof of access.
 * Target identity, authentication identity, and service remain separate.
 */
(function (root) {
  'use strict';
  var O = root.OBOL = root.OBOL || {}, pins = Object.create(null);
  function clean(v) { return String(v == null ? '' : v).trim(); }
  function lower(v) { return clean(v).toLowerCase().replace(/\.$/, ''); }
  function owns(o, k) { return Object.prototype.hasOwnProperty.call(o || {}, k); }
  function list(fs) { return Array.isArray(fs) ? fs : (fs && fs.facts) || []; }
  function digest(text) {
    if (O.facts && O.facts.fingerprint) return O.facts.fingerprint(text);
    var a = 2166136261, b = 5381;
    for (var i = 0; i < text.length; i++) { a = Math.imul(a ^ text.charCodeAt(i), 16777619); b = Math.imul(b, 33) ^ text.charCodeAt(i); }
    return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
  }
  function material(raw, scope) {
    raw = raw || {};
    var user = clean(raw.user || raw.username), domain = clean(raw.domain || raw.realm);
    if (user.indexOf('\\') >= 0) { var up = user.split('\\'); domain = domain || up.shift(); user = up.join('\\'); }
    if (user.indexOf('@') > 0 && !domain) { domain = user.slice(user.indexOf('@') + 1); user = user.slice(0, user.indexOf('@')); }
    var password = raw.password != null ? String(raw.password) : raw.secret != null ? String(raw.secret) : '';
    var nthash = clean(raw.nthash || raw.hash), type = clean(raw.secretType || raw.secret_type || raw.type).toUpperCase();
    if (/^(NT|NTHASH|NTLM)$/.test(type) && !nthash) { nthash = password; password = ''; }
    var isBuiltInHostSvc = /^cloudbase-init$/i.test(user);
    var isSamLocal = !!(isBuiltInHostSvc || raw.local || raw.accountType === 'local' || raw.method === 'sam-dump' || raw.method === 'local-admin-create' || raw.source === 'backdoor-created' || raw.via === 'sam' || raw.kind === 'sam_hash') && (!domain || domain.indexOf('.') < 0);
    var accountType = isSamLocal ? 'local' : (raw.accountType || (domain ? 'domain' : 'unknown'));
    var rawScope = clean(scope || raw.scope || '');
    var originHost = clean(raw.originHost || raw.reuseFrom || (/^host:/i.test(rawScope) && lower(rawScope) !== 'host:target' ? rawScope.slice(5) : ''));
    var binding = clean(raw.targetBinding || raw.computer || (accountType === 'local' ? raw.host || raw.target : ''));
    if (accountType === 'local' && !binding) binding = originHost || (/^host:/.test(scope || '') ? scope.slice(5) : '');
    var key = JSON.stringify([lower(user), lower(domain), password, lower(nthash), accountType, lower(binding)]);
    var fingerprint = O.facts && O.facts.fingerprint ? O.facts.fingerprint(JSON.stringify([lower(domain),lower(user),nthash ? 'nthash' : 'password',String(nthash || password)])) : digest(key);
    var isVaultOnly = !!(raw.vaultUnlockOnly || raw.secret_purpose === 'vault_unlock' || raw.method === 'keepass' || raw.via === 'keepass' || raw.kind === 'keepass_master' || raw.hash_type === 'keepass' || raw.method === 'archive' || raw.kind === 'archive_crack' || raw.hash_type === 'archive' || /^keepass_master$/i.test(user));
    var rawForHost = raw.forHost || (raw.realm_hint && !domain ? String(raw.realm_hint).split('.')[0] : '')
      || ((raw.method === 'briefing' || raw.source === 'briefing') && Array.isArray(raw.hosts) && raw.hosts.length === 1 && !domain ? raw.hosts[0] : '')
      || '';
    return { id: 'cred-' + digest(key), credentialFingerprint:fingerprint, altIds: [], altFingerprints: [], user: user, principal: domain ? domain + '\\' + user : user,
      domain: domain, realm: domain, password: password, secret: password, nthash: nthash,
      type: nthash && !password ? 'NT' : password ? 'PW' : type || '?', secretType: nthash && !password ? 'NT' : password ? 'PW' : type || 'USER',
      scope: scope || raw.scope || '', originHost: originHost, reuseFrom: clean(raw.reuseFrom || ''),
      forHost: lower(rawForHost),
      realmHint: clean(raw.realm_hint || raw.realmHint || ''),
      inferredDomain: !!raw.inferredDomain,
      unvalidatedOnTarget: !!raw.unvalidatedOnTarget, targetBinding: binding, computer: raw.computer || '', accountType: accountType,
      vaultUnlockOnly: isVaultOnly, secretPurpose: raw.secret_purpose || raw.secretPurpose || (isVaultOnly ? 'vault_unlock' : ''),
      source: raw.source || 'recovered', sourceId: raw.id || '', method: raw.method || raw.via || '' };
  }
  function findCredById(listArr, id) {
    if (!id || !Array.isArray(listArr)) return null;
    for (var i = 0; i < listArr.length; i++) {
      var x = listArr[i];
      if (!x) continue;
      if (x.id === id || (Array.isArray(x.altIds) && x.altIds.indexOf(id) >= 0)) return x;
    }
    return null;
  }
  function credentials(eng) {
    eng = eng || {}; var found = [], seen = Object.create(null);
    function add(raw, scope) {
      var c = material(raw, scope); if (raw.unresolved || !c.user || /:/.test(c.user) || /^\(Pwn3d!\)$/i.test(c.password || '') || (!c.password && !c.nthash && c.secretType !== 'USER')) return;
      if (seen[c.id]) {
        if (!seen[c.id].scope && c.scope && !(raw && raw.unvalidatedOnTarget)) seen[c.id].scope = c.scope;
        if (!seen[c.id].originHost && c.originHost) seen[c.id].originHost = c.originHost;
        if (!seen[c.id].forHost && c.forHost) seen[c.id].forHost = c.forHost;
        if (!seen[c.id].realmHint && c.realmHint) seen[c.id].realmHint = c.realmHint;
        if (!seen[c.id].inferredDomain && c.inferredDomain) seen[c.id].inferredDomain = true;
        if ((!seen[c.id].method && c.method) || c.method === 'local-admin-create') seen[c.id].method = c.method;
        if ((!seen[c.id].source || seen[c.id].source === 'recovered') && c.source) seen[c.id].source = c.source;
        if (c.source === 'backdoor-created') seen[c.id].source = 'backdoor-created';
        if (!seen[c.id].targetBinding && c.targetBinding) seen[c.id].targetBinding = c.targetBinding;
        return;
      }
      if (c.password || c.nthash) {
        for (var fi = 0; fi < found.length; fi++) {
          var prev = found[fi];
          if (!prev) continue;
          if (lower(prev.user) !== lower(c.user)) continue;
          if (prev.password !== c.password || lower(prev.nthash) !== lower(c.nthash)) continue;
          var sameHostNoDom = !prev.domain && !c.domain && (prev.originHost || prev.scope || '') === (c.originHost || c.scope || '') && (prev.targetBinding || '') === (c.targetBinding || '');
          var domUpgrade = prev.accountType !== 'local' && c.accountType !== 'local' && ((!prev.domain && c.domain) || (prev.domain && !c.domain));
          if (domUpgrade || sameHostNoDom) {
            if (!prev.domain && c.domain) {
              prev.domain = c.domain;
              prev.realm = c.domain;
              prev.principal = c.domain + '\\' + prev.user;
              if (prev.accountType === 'unknown') prev.accountType = c.accountType;
            }
            if (prev.altIds.indexOf(c.id) < 0) prev.altIds.push(c.id);
            if (prev.altFingerprints.indexOf(c.credentialFingerprint) < 0) prev.altFingerprints.push(c.credentialFingerprint);
            if (!prev.scope && c.scope && !(raw && raw.unvalidatedOnTarget)) prev.scope = c.scope;
            if (!prev.originHost && c.originHost) prev.originHost = c.originHost;
            if (!prev.forHost && c.forHost) prev.forHost = c.forHost;
            if (!prev.realmHint && c.realmHint) prev.realmHint = c.realmHint;
            if (!prev.inferredDomain && c.inferredDomain) prev.inferredDomain = true;
            if (!prev.method && c.method) prev.method = c.method;
            seen[c.id] = prev;
            return;
          }
        }
      }
      seen[c.id] = c; found.push(c);
    }
    (eng.credentials || []).forEach(function (c) { add(c, c.scope); });
    list(eng.facts).forEach(function (f) {
      if (f && f.state === 'supported' && /^credential\.(available|plaintext|ntlm_hash)$/.test(f.kind)) {
        var v = Object.assign({}, f.value || {});
        if (!v.domain && /^domain:/.test(f.scope || '') && f.scope !== 'domain:domain' && v.accountType !== 'local') v.domain = f.scope.slice(7);
        if (!v.user && v.password && !v.file) { var huFacts = list(eng.facts).filter(function (hf) { return hf && hf.state === 'supported' && hf.kind === 'host.users' && hf.scope === f.scope && hf.value && Array.isArray(hf.value.users); }); var candUsers = []; huFacts.forEach(function (hf) { hf.value.users.forEach(function (u) { if (u && !/^(?:root|admin|nobody|www-data|daemon|postgres|mysql)$/i.test(u) && candUsers.indexOf(u) < 0) candUsers.push(u); }); }); var pwLow = String(v.password).toLowerCase(); var subMatch = candUsers.filter(function (u) { return u.length >= 3 && pwLow.indexOf(u.toLowerCase()) >= 0; }); if (subMatch.length === 1) v.user = subMatch[0]; else if (candUsers.length === 1) v.user = candUsers[0]; }
        add(v, f.scope);
      }
    });
    return found;
  }
  function shape(eng) {
    if (!eng) return { version: 1, byTarget: {}, targetDomains: {}, anonymousByTarget: {} };
    if (!eng.contextSelections || eng.contextSelections.version !== 1) eng.contextSelections = { version: 1, byTarget: {}, targetDomains: {} };
    var s = eng.contextSelections; s.byTarget = s.byTarget || {}; s.targetDomains = s.targetDomains || {};
    return s;
  }
  function identityParams(p) { return JSON.stringify([p && p.username || p && p.user || '', p && p.password || '', p && p.nthash || '', p && p.authRealm || '']); }
  function rememberMaterial(eng, p, target) {
    if (!p || !(p.username || p.user)) return null;
    var candidates = credentials(eng), known = findCredById(candidates, p.credentialId);
    if (known && lower(known.user) === lower(p.username || p.user) && known.password === (p.password || '') && lower(known.nthash) === lower(p.nthash || '') && lower(known.domain) === lower(owns(p,'authRealm') ? p.authRealm : known.domain)) return known.id;
    var ambiguous = (eng.credentials || []).filter(function(x){return x.unresolved;}).concat(list(eng.facts).filter(function(f){return f.kind === 'credential.candidate' && (f.value || {}).association === 'unresolved';}).map(function(f){return f.value;}));
    if (ambiguous.some(function(x) {
      var v = material(x, x.scope), username = lower(p.username || p.user);
      return (!v.user || lower(v.user) === username) && ((v.password && v.password === p.password) || (v.nthash && lower(v.nthash) === lower(p.nthash)));
    })) return null;
    var c = material({ user: p.username || p.user, domain: owns(p,'authRealm') ? p.authRealm : p.domain || '', password: p.password || '', nthash: p.nthash || '',
      accountType:known && known.accountType, targetBinding:known && known.targetBinding, computer:known && known.computer });
    var exact = findCredById(candidates, c.id);
    if (exact) return exact.id;
    eng.credentials = eng.credentials || [];
    eng.credentials.push({ id: c.id, user: c.user, domain: c.domain, secret: c.password, nthash: c.nthash,
      secretType: c.secretType, source: 'configured', scope: target ? 'host:' + target : '', accountType:c.accountType,targetBinding:c.targetBinding,computer:c.computer });
    return c.id;
  }
  function normalize(eng) {
    if (!eng) return eng;
    var legacy = !eng.contextSelections || eng.contextSelections.version !== 1, s = shape(eng), p = eng.params || {}, target = clean(eng.activeTarget || p.target);
    if (legacy && target) {
      s.byTarget[target] = rememberMaterial(eng, p, target);
      if (p.domain) s.targetDomains[target] = p.domain;
      s.legacyAssociation = 'Only the saved active target was associated. Other legacy associations remain unresolved.';
      if (!s.byTarget[target] && (p.username || p.password || p.nthash)) s.unresolvedLegacyParams = Object.assign({}, p);
      applySelection(eng, target);
    }
    if (Array.isArray(eng.facts) && eng._aclHygieneRev !== 8) {
      try {
        delete eng._selfWriteAclCleaned;
        Object.defineProperty(eng, '_aclHygieneRev', { value: 8, configurable: true, writable: true, enumerable: false });
      } catch (_e) { eng._aclHygieneRev = 8; }
      var prevLen = eng.facts.length;
      var factsMutated = false;
      var credsMutated = false;
      var removedSamTwinKeys = Object.create(null);
      var removedCredIds = Object.create(null);
      var remappedCredIds = Object.create(null);
      var poisonedSecRe = /^(?:setuid|setgid|sticky)$/i;
      var fileDescEvRe = /^\s*(?:\/[^\r\n:]{1,240}|[^:\r\n/]{1,120}):\s+(?:(?:setuid|setgid|sticky)(?:,\s*(?:setuid|setgid|sticky))*\s*,?\s+)?(?:ELF\s+\d+-bit\b|PE32\+?\b|Mach-O\b)/i;
      var sudoPromptOsRe = /^\s*\[sudo\]\s+password\s+for\b/i;
      var selfNorms = Object.create(null), joinedNorms = Object.create(null), realCmdkeyScope = Object.create(null);
      var builtinPrivAclRe = /^(?:domain admins|enterprise admins|schema admins|administrators|account operators|key admins|enterprise key admins|cert publishers|group policy creator owners|enterprise domain controllers|domain controllers|read-only domain controllers|enterprise read-only domain controllers|cloneable domain controllers|ras and ias servers)$/i;
      var stockWinBinRe = /^[A-Za-z]:\\(?:Windows\\|(?:Program Files(?: \(x86\))?|ProgramData)\\(?:Windows Defender(?: Advanced Threat Protection)?|Windows Mail|Windows Media Player|Windows NT|Windows Photo Viewer|Windows Portable Devices|Windows Security|Windows Sidebar|WindowsPowerShell|PowerShell|Microsoft(?:\b|\s|\.)[^\\]*|Common Files\\Microsoft Shared|Internet Explorer|MSBuild|Reference Assemblies|dotnet|PackageManagement|VMware\\VMware Tools|Oracle\\VirtualBox Guest Additions|Amazon\\(?:EC2ConfigService|SSM|Xen|PV Drivers)|Google\\Compute Engine|QEMU-GA|Virtio-Win|Spice Agent|Cloudbase Solutions)\\)|(?:^|[\\/])(?:blnsvr|vdservice|virtiofs|qemu-ga|vmtoolsd|vboxservice|openstackservice)\.exe$/i;
      var cmdkeyNoneScope = Object.create(null);
      var wgetSavedByScope = Object.create(null);
      var _cleanHygieneToken = function (raw) {
        var s = String(raw || '').replace(/^[\s'"`\u2018\u2019\u201c\u201d]+|[\s'"`\u2018\u2019\u201c\u201d]+$/g, '').trim();
        return s.replace(/\s+\.\.\.\s+done\.?\s*$/i, '').trim();
      };
      var _recordWgetSaved = function (scope, rawP) {
        var cp = _cleanHygieneToken(rawP);
        if (!cp || /(?:^|[\\/])\.listing$/i.test(cp)) return;
        var baseLow = cp.replace(/^.*[\\/]/, '').toLowerCase();
        if (!baseLow) return;
        if (!wgetSavedByScope[scope]) wgetSavedByScope[scope] = Object.create(null);
        if (!wgetSavedByScope[scope][baseLow] || (/[\\/]/.test(cp) && !/[\\/]/.test(wgetSavedByScope[scope][baseLow]))) {
          wgetSavedByScope[scope][baseLow] = cp;
        }
      };
      if (Array.isArray(eng.activities)) {
        var latestCmdkeyByScope = Object.create(null);
        eng.activities.forEach(function (act) {
          var rawOut = act && (act.output || act.stdout || act.sample);
          if (!rawOut) return;
          var aScope = act.scope || (act.target ? ('host:' + act.target) : '');
          if (!aScope) return;
          var outStr = String(rawOut || '');
          if (/\bsaved\s+\[\d/i.test(outStr) || /=>\s+[`'"\u2018\u201c]/.test(outStr)) {
            var mSaved;
            var reArrow = /=>\s+[`'"\u2018\u201c]([^`'"\u2018\u2019\u201c\u201d\r\n]+)[`'"\u2019\u201d]/g;
            while ((mSaved = reArrow.exec(outStr)) !== null) _recordWgetSaved(aScope, mSaved[1]);
            var reSaved = /[`'"\u2018\u201c]([^`'"\u2018\u2019\u201c\u201d\r\n]+)[`'"\u2019\u201d]\s+saved\s+\[\d/gi;
            while ((mSaved = reSaved.exec(outStr)) !== null) _recordWgetSaved(aScope, mSaved[1]);
          }
          var isNoneCmdkey = false;
          var isPosCmdkey = false;
          if (/Currently stored credentials:[\s\S]{0,160}?\*\s*(?:NONE|NINGUNO|KEINE|AUCUN)\s*\*/i.test(outStr)) {
            isNoneCmdkey = true;
          } else if (/Currently stored credentials:/i.test(outStr) || /^\s*Target:\s*(?:LegacyGeneric|MicrosoftAccount|WindowsLive|Domain|Generic):/im.test(outStr) || /\bSaved\s+[A-Z0-9_.-]+\s+credentials\b/i.test(outStr)) {
            var tMatches = outStr.match(/^\s*Target:\s*([^\r\n]+)/gim) || [];
            if (tMatches.length > 0 && tMatches.every(function (ln) { return /LegacyGeneric:target=(?:XboxLive|WindowsLive|SSO_POP|OneDrive|MicrosoftOffice)|MicrosoftAccount:target=|WindowsLive:(?:target=)?virtualapp\/didlogical|sso\./i.test(ln); })) {
              isNoneCmdkey = true;
            } else if (tMatches.length > 0 || /\bSaved\s+[A-Z0-9_.-]+\s+credentials\b/i.test(outStr)) {
              isPosCmdkey = true;
            }
          }
          if (isPosCmdkey) {
            latestCmdkeyByScope[aScope] = 'positive';
          } else if (isNoneCmdkey && latestCmdkeyByScope[aScope] !== 'positive') {
            latestCmdkeyByScope[aScope] = 'none';
          }
        });
        Object.keys(latestCmdkeyByScope).forEach(function (sc) {
          if (latestCmdkeyByScope[sc] === 'none') cmdkeyNoneScope[sc] = 1;
          else if (latestCmdkeyByScope[sc] === 'positive') realCmdkeyScope[sc] = 1;
        });
      }
      eng.facts.forEach(function (f) {
        if (!f || f.state === 'refuted' || !f.value) return;
        if (/^(?:credential\.(?:available|validated)|(?:smb|winrm|ldap|kerberos|rdp|mssql)\.authenticated)$/.test(f.kind || '')) {
          var u = String(f.value.user || f.value.username || f.value.principal || '').toLowerCase().replace(/^.*[\\/]/, '').replace(/@.*$/, '').replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
          if (u && u !== 'administrator' && u !== 'admin') selfNorms[u] = 1;
        } else if (f.kind === 'ad.group_joined' && f.value.group) {
          var g = String(f.value.group || '').toLowerCase().replace(/@.*$/, '').trim();
          if (g) joinedNorms[g] = 1;
        }
        if (/^credential\./.test(f.kind || '') && /cmdkey/i.test(String(f.value.method || f.value.via || f.value.kind || '')) && f.scope) {
          realCmdkeyScope[f.scope] = 1;
        }
        if (f.kind === 'privesc.stored_credentials' && Array.isArray(f.value.cmdkey_targets) && f.value.cmdkey_targets.length > 0 && f.scope) {
          realCmdkeyScope[f.scope] = 1;
        }
      });
      var removedCustomBinScope = Object.create(null), removedStoredCredScope = Object.create(null);
      var seenHygieneKeys = Object.create(null);
      var _recoverSavedFtpPath = function (rawPath, scope, srcStr) {
        var cl = _cleanHygieneToken(rawPath);
        if (!cl) return '';
        if (/[\\/]/.test(cl)) return cl;
        var baseLow = cl.toLowerCase();
        var map = scope && wgetSavedByScope[scope];
        if (map && map[baseLow]) return map[baseLow];
        if (srcStr && /\bwget\b/i.test(srcStr) && /\s(?:-m|--mirror)\b/i.test(srcStr) && !/\s(?:-nH|--no-host-directories|-P\s|--directory-prefix)/i.test(srcStr)) {
          var hostM = /\bftps?:\/\/([A-Za-z0-9_.-]+)/i.exec(srcStr);
          if (hostM && hostM[1]) return hostM[1] + '/' + cl;
        }
        return cl;
      };
      eng.facts = eng.facts.filter(function (f) {
        if (!f || !f.value) return true;
        if ((f.kind === 'host.os_family' || f.kind === 'host.os_hint' || f.kind === 'os.guess')
            && sudoPromptOsRe.test(String(f.value.evidence || ''))) {
          factsMutated = true;
          return false;
        }
        if (/^credential\./.test(f.kind || '')) {
          var fvSec = String(f.value.password || f.value.secret || f.value.raw_secret || '').trim();
          var fvEv = String(f.value.evidence || f.value.sourceLine || '');
          if (poisonedSecRe.test(fvSec) || (fileDescEvRe.test(fvEv) && /^(?:setuid|setgid|sticky|elf|pe32)$/i.test(fvSec))) {
            if (f.value.credentialId) removedCredIds[f.value.credentialId] = 1;
            factsMutated = true;
            return false;
          }
        }
        if (/^domain:/i.test(f.scope || '')) {
          var fvDomClean = f.value;
          if ((f.kind === 'credential.available' || f.kind === 'credential.ntlm_hash') && fvDomClean.method === 'sam-dump') {
            var twinUser = lower(fvDomClean.user || fvDomClean.username || '');
            var twinNt = lower(fvDomClean.nthash || fvDomClean.hash || '');
            if (twinUser && twinNt) removedSamTwinKeys[twinUser + '|' + twinNt + '|' + lower(f.scope)] = 1;
            factsMutated = true;
            return false;
          }
          if ((f.kind === 'credential.available' || f.kind === 'credential.plaintext' || f.kind === 'credential.password' || f.kind === 'credential.ntlm_hash')
              && /^cloudbase-init$/i.test(String(fvDomClean.user || fvDomClean.username || ''))
              && fvDomClean.originHost) {
            f.scope = 'host:' + fvDomClean.originHost;
            delete fvDomClean.domain;
            fvDomClean.accountType = 'local';
            fvDomClean.targetBinding = fvDomClean.originHost;
            factsMutated = true;
            return true;
          }
        }
        if (f.kind === 'host.tool_staged') {
          var rawStg = String(f.value.file || '');
          var clStg = _cleanHygieneToken(rawStg);
          if (!clStg || /(?:^|[\\/])\.listing$/i.test(clStg)) {
            factsMutated = true;
            return false;
          }
          if (clStg !== rawStg) {
            f.value.file = clStg;
            factsMutated = true;
          }
          return true;
        }
        if (f.kind === 'loot.ssh_key' || f.kind === 'credential.ssh_key' || f.kind === 'ssh.private_key') {
          var rawPath = f.value.path || f.value.file || f.value.keyfile || '';
          var cleanPath = _recoverSavedFtpPath(rawPath, f.scope, f.source || '');
          var cleanBase = cleanPath ? cleanPath.replace(/^.*[\\/]/, '') : '';
          if (!cleanBase || /\.pub(?:\s|$)/i.test(cleanBase) || /(?:^|[\\/])\.listing$/i.test(cleanBase)) {
            factsMutated = true;
            return false;
          }
          if (f.value.file !== cleanBase || f.value.path !== cleanPath) {
            f.value.file = cleanBase;
            f.value.path = cleanPath;
            if (f.value.keyfile) f.value.keyfile = cleanPath;
            if (f.value.ssh_key_path) f.value.ssh_key_path = cleanPath;
            factsMutated = true;
          }
          var skDedupKey = f.kind + '|' + (f.scope || '') + '|' + cleanPath.toLowerCase();
          if (seenHygieneKeys[skDedupKey]) {
            factsMutated = true;
            return false;
          }
          seenHygieneKeys[skDedupKey] = 1;
          return true;
        }
        if (f.kind === 'loot.files' && (f.value.via === 'ftp-download' || (Array.isArray(f.value.files) && f.value.files.some(function (x) { return /\s+\.\.\.\s+done\.?|(?:^|[\\/])\.listing/i.test(String(x || '')); })))) {
          var cleanFiles = [], seenLf = Object.create(null), lfChanged = false;
          var rawArr = Array.isArray(f.value.files) ? f.value.files : [];
          for (var lfi = 0; lfi < rawArr.length; lfi++) {
            var rItem = String(rawArr[lfi] || '');
            var cItem = _recoverSavedFtpPath(rItem, f.scope, f.source || '');
            if (!cItem || /(?:^|[\\/])\.listing$/i.test(cItem)) { lfChanged = true; continue; }
            if (cItem !== rItem) lfChanged = true;
            if (!seenLf[cItem.toLowerCase()]) {
              seenLf[cItem.toLowerCase()] = 1;
              cleanFiles.push(cItem);
            } else {
              lfChanged = true;
            }
          }
          if (!cleanFiles.length && rawArr.length) {
            factsMutated = true;
            return false;
          }
          if (lfChanged) {
            f.value.files = cleanFiles;
            f.value.count = cleanFiles.length;
            if (Array.isArray(f.value.entries)) {
              f.value.entries = cleanFiles.map(function (cfp) { return { share: '', path: cfp, size: '' }; });
            }
            if (Array.isArray(f.value.sensitive)) {
              var nextSens = [], seenSens = Object.create(null);
              f.value.sensitive.forEach(function (sv) {
                var cs = _recoverSavedFtpPath(String(sv || ''), f.scope, f.source || '');
                if (cs && !/(?:^|[\\/])\.listing$/i.test(cs) && !seenSens[cs.toLowerCase()]) {
                  seenSens[cs.toLowerCase()] = 1;
                  nextSens.push(cs);
                }
              });
              f.value.sensitive = nextSens;
            }
            factsMutated = true;
          }
          return true;
        }
        if (f.kind === 'privesc.custom_binary') {
          var p0 = String(f.value.path || f.value.custom_bin || f.value.binary || '');
          if (Array.isArray(f.value.candidates) && f.value.candidates.length) {
            var keptCands = f.value.candidates.filter(function (c) {
              var cp = String((c && (c.path || c.custom_bin || c.binary)) || '');
              return !stockWinBinRe.test(cp);
            });
            if (!keptCands.length && (!p0 || stockWinBinRe.test(p0))) {
              if (f.scope) removedCustomBinScope[f.scope] = 1;
              return false;
            }
            if (keptCands.length !== f.value.candidates.length) {
              f.value.candidates = keptCands;
              if (stockWinBinRe.test(p0) && keptCands[0]) {
                f.value.custom_bin = keptCands[0].custom_bin || keptCands[0].path;
                f.value.path = keptCands[0].path || keptCands[0].custom_bin;
                f.value.binary = keptCands[0].binary || f.value.binary;
              }
            }
          } else if (p0 && stockWinBinRe.test(p0)) {
            if (f.scope) removedCustomBinScope[f.scope] = 1;
            return false;
          }
          return true;
        }
        if (f.kind === 'privesc.stored_credentials' && Array.isArray(f.value.kinds) && f.value.kinds.indexOf('cmdkey') >= 0 && f.scope && cmdkeyNoneScope[f.scope] && !realCmdkeyScope[f.scope]) {
          var nextKinds = f.value.kinds.filter(function (k) { return k !== 'cmdkey'; });
          if (!nextKinds.length) {
            removedStoredCredScope[f.scope] = 1;
            return false;
          }
          f.value.kinds = nextKinds;
          f.value.count = nextKinds.length;
          return true;
        }
        if ((f.kind === 'privesc.ps_history' || (f.kind === 'config.review' && f.value && f.value.kind === 'ps_history'))
            && f.value && String(f.value.path || '') === 'ConsoleHost_history.txt'
            && /Get-Content[^\r\n]*ConsoleHost_history\.txt/i.test(String(f.source || ''))) {
          if (f.kind === 'privesc.ps_history' && f.scope) removedStoredCredScope[f.scope + '|ps_history'] = 1;
          factsMutated = true;
          return false;
        }
        if (f.kind !== 'ad.acl_lead') return true;
        if (f.value.principal) {
          var pClean = String(f.value.principal || '').replace(/@.*$/, '').trim();
          var pNorm = pClean.toLowerCase().replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
          if (builtinPrivAclRe.test(pClean) && !joinedNorms[pClean.toLowerCase()] && !selfNorms[pNorm]) {
            return false;
          }
        }
        if (f.value.method !== 'bloodyad' || !Object.keys(selfNorms).length) return true;
        var tgts = Array.isArray(f.value.targets) ? f.value.targets : [];
        if (!tgts.length) return true;
        var allSelf = tgts.every(function (t) {
          var tn = String(t || '').toLowerCase().replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
          return !!selfNorms[tn];
        });
        return !allSelf;
      });
      if (Object.keys(removedCustomBinScope).length || Object.keys(removedStoredCredScope).length) {
        eng.facts = eng.facts.filter(function (f) {
          if (!f || f.kind !== 'privesc.leads' || !f.value || !Array.isArray(f.value.kinds) || !f.scope) return true;
          var lk = f.value.kinds.filter(function (k) {
            if (k === 'privesc.custom_binary' && removedCustomBinScope[f.scope]) return false;
            if (k === 'privesc.stored_credentials' && removedStoredCredScope[f.scope]) return false;
            if (k === 'privesc.ps_history' && removedStoredCredScope[f.scope + '|ps_history']) return false;
            return true;
          });
          if (!lk.length) return false;
          f.value.kinds = lk;
          f.value.count = lk.length;
          return true;
        });
      }
      if (Object.keys(removedSamTwinKeys).length) {
        eng.facts = eng.facts.filter(function (f) {
          if (!f || f.kind !== 'hash.ntlm' || !/^domain:/i.test(f.scope || '') || !f.value || f.value.via) return true;
          var ents = Array.isArray(f.value.entries) ? f.value.entries : [];
          if (ents.length === 1 && ents[0] && Number(ents[0].rid) >= 1000) {
            var tk = lower(ents[0].user || '') + '|' + lower(ents[0].nthash || '') + '|' + lower(f.scope);
            if (removedSamTwinKeys[tk]) {
              factsMutated = true;
              return false;
            }
          }
          return true;
        });
      }
      if (Array.isArray(eng.credentials) && eng.credentials.length) {
        var seenNormCredIds = Object.create(null);
        var seenNormCredKeys = Object.create(null);
        eng.credentials = eng.credentials.filter(function (c) {
          if (!c) return false;
          var cSecVal = String(c.secret || c.password || '').trim();
          var cEvVal = String(c.evidence || c.sourceLine || '');
          if (poisonedSecRe.test(cSecVal) || (fileDescEvRe.test(cEvVal) && /^(?:setuid|setgid|sticky|elf|pe32)$/i.test(cSecVal))) {
            if (c.id) removedCredIds[c.id] = 1;
            credsMutated = true;
            return false;
          }
          var isSpecSamTwin = c.source !== 'logged' && c.method === 'sam-dump' && c.accountType !== 'local'
            && (/^domain:/i.test(c.scope || '') || (c.domain && String(c.domain).indexOf('.') > 0));
          if (isSpecSamTwin) {
            if (c.id) removedCredIds[c.id] = 1;
            credsMutated = true;
            return false;
          }
          if (c.source !== 'logged' && /^cloudbase-init$/i.test(String(c.user || c.username || ''))) {
            var cOldId = c.id || '';
            var hadDomOrNotLocal = !!(c.domain || /^domain:/i.test(c.scope || '') || c.accountType !== 'local' || (c.originHost && !c.targetBinding));
            if (hadDomOrNotLocal) {
              c.domain = '';
              c.inferredDomain = false;
              c.accountType = 'local';
              if (c.originHost) {
                c.scope = 'host:' + c.originHost;
                if (!c.targetBinding) c.targetBinding = c.originHost;
              }
              var cMat = material(c, c.scope);
              if (cMat && cMat.id && cOldId && cMat.id !== cOldId) {
                removedCredIds[cOldId] = 1;
                remappedCredIds[cOldId] = cMat.id;
                c.id = cMat.id;
              }
              credsMutated = true;
            }
          }
          var normCKey = [lower(c.user || c.username || ''), lower(c.domain || ''), String(c.secret || c.password || ''), lower(c.nthash || ''), String(c.targetBinding || c.computer || '')].join('|');
          if (seenNormCredKeys[normCKey]) {
            if (c.id) {
              removedCredIds[c.id] = 1;
              remappedCredIds[c.id] = seenNormCredKeys[normCKey];
            }
            credsMutated = true;
            return false;
          }
          if (c.id) seenNormCredKeys[normCKey] = c.id;
          if (c.id) {
            if (seenNormCredIds[c.id]) {
              credsMutated = true;
              return false;
            }
            seenNormCredIds[c.id] = 1;
          }
          return true;
        });
        if (Object.keys(removedCredIds).length) {
          if (eng.contextSelections) {
            ['byTarget', 'manualByTarget'].forEach(function (mapKey) {
              var mp = eng.contextSelections[mapKey];
              if (!mp) return;
              Object.keys(mp).forEach(function (tKey) {
                var cid = mp[tKey];
                if (cid && removedCredIds[cid]) {
                  if (remappedCredIds[cid]) mp[tKey] = remappedCredIds[cid];
                  else delete mp[tKey];
                  credsMutated = true;
                }
              });
            });
          }
          if (eng.ui && eng.ui.credentialNotice && Array.isArray(eng.ui.credentialNotice.ids)) {
            var nextNoticeIds = eng.ui.credentialNotice.ids.map(function (nid) {
              return removedCredIds[nid] ? (remappedCredIds[nid] || '') : nid;
            }).filter(Boolean);
            if (nextNoticeIds.length !== eng.ui.credentialNotice.ids.length) {
              if (nextNoticeIds.length) eng.ui.credentialNotice.ids = nextNoticeIds;
              else delete eng.ui.credentialNotice;
              credsMutated = true;
            }
          }
        }
      }
      if (eng.params && poisonedSecRe.test(String(eng.params.password || eng.params.secret || '').trim())) {
        delete eng.params.password;
        delete eng.params.secret;
        delete eng.params.username;
        delete eng.params.user;
        delete eng.params.credentialId;
        credsMutated = true;
      }
      if (credsMutated && target && !legacy) {
        applySelection(eng, target);
      }
    }
    if (Array.isArray(eng.facts) && eng._dbHygieneRev !== 1) {
      try {
        Object.defineProperty(eng, '_dbHygieneRev', { value: 1, configurable: true, writable: true, enumerable: false });
      } catch (_e3) { eng._dbHygieneRev = 1; }
      var dbPrevLen = eng.facts.length;
      var dbMutated = false;
      var lsassOriginActs = Array.isArray(eng.activities) ? eng.activities.filter(function (a) {
        return a && a.target && (a.action_id === 'dump-secrets' || /-M\s+(?:lsassy|nanodump|procdump|handlekatz)|sekurlsa::logonpasswords/i.test(String(a.command || a.dispatch || '')));
      }) : [];
      eng.facts = eng.facts.filter(function (f) {
        if (!f || !f.value) return true;
        var fvN = f.value;
        var isLsassOrLsa = (fvN.via === 'lsassy' || fvN.method === 'lsassy' || fvN.via === 'mimikatz' || fvN.via === 'pypykatz' || fvN.via === 'lsa-secrets' || fvN.method === 'lsa-secrets');
        if (isLsassOrLsa && !fvN.originHost) {
          if (/^host:/i.test(f.scope || '') && lower(f.scope) !== 'host:target') {
            fvN.originHost = String(f.scope).slice(5);
            dbMutated = true;
          } else if (/^domain:/i.test(f.scope || '') && lsassOriginActs.length) {
            var needle = lower(fvN.nthash || fvN.hash || fvN.user || '');
            for (var li = 0; li < lsassOriginActs.length; li++) {
              var la = lsassOriginActs[li];
              if (needle && String(la.stdout || '').toLowerCase().indexOf(needle) >= 0) {
                fvN.originHost = la.target;
                dbMutated = true;
                break;
              }
            }
          }
        }
        var isFalseDbFact = (
          (f.kind === 'loot.material' && fvN.kind === 'db_hashes' && fvN.via === 'database')
          || f.kind === 'db.hashes'
          || (f.kind === 'credential.candidate' && fvN.kind === 'database_hash' && fvN.via === 'database')
          || ((f.kind === 'hash.candidate' || f.kind === 'hash.crackable') && fvN.via === 'database')
        );
        if (isFalseDbFact && f.source && /\b(?:nxc|netexec|crackmapexec|cme)\b/i.test(f.source) && !/\s-[qQxX]\b|--query\b|\bSELECT\b/i.test(f.source)) {
          dbMutated = true;
          return false;
        }
        return true;
      });
      var dbProofByScope = Object.create(null);
      eng.facts.forEach(function (f) {
        if (!f || f.state !== 'supported' || !f.scope || f.scope.indexOf('host:') !== 0) return;
        if (/^(?:port:(?:1433|3306|5432|1521|27017|6379)|(?:mssql|mysql|psql|postgres|mongo|redis|oracle)\.(?:reachable|authenticated)|db\.(?:session|hashes))$/.test(f.kind || '')) {
          dbProofByScope[f.scope] = 1;
        }
      });
      eng.facts = eng.facts.filter(function (f) {
        if (f && f.kind === 'db.reachable' && f.value && f.value.via === 'causal-entailment' && f.scope && f.scope.indexOf('host:') === 0 && !dbProofByScope[f.scope]) {
          dbMutated = true;
          return false;
        }
        return true;
      });
      if (eng.ui && Array.isArray(eng.ui.copiedQueue) && eng.ui.copiedQueue.length) {
        var hasAnyKeepassFact = eng.facts.some(function (f) {
          if (!f || f.state !== 'supported') return false;
          if (f.kind === 'loot.keepass_dump') return true;
          var s = JSON.stringify(f.value || {});
          return /\.(?:kdbx|kdb|dmp)\b|\$keepass\$|keepass/i.test(s);
        });
        if (!hasAnyKeepassFact) {
          var nextCq = eng.ui.copiedQueue.filter(function (q) { return !q || q.actionId !== 'keepass-dump-recover'; });
          if (nextCq.length !== eng.ui.copiedQueue.length) {
            eng.ui.copiedQueue = nextCq;
            dbMutated = true;
          }
        }
      }
      if ((eng.facts.length !== dbPrevLen || dbMutated) && eng._fsCache) {
        try { Object.defineProperty(eng, '_fsCache', { value: null, configurable: true, writable: true, enumerable: false }); } catch (_e4) {}
      }
    }
    if (Array.isArray(eng.facts) && eng._webHygieneRev !== 1) {
      try {
        Object.defineProperty(eng, '_webHygieneRev', { value: 1, configurable: true, writable: true, enumerable: false });
      } catch (_eWeb) { eng._webHygieneRev = 1; }
      var whPrevLen = eng.facts.length;
      var whMutated = false;
      var whPc = root.OBOL && root.OBOL._parserCommon;
      var badStatusPathsByScope = Object.create(null);
      if (Array.isArray(eng.activities)) {
        eng.activities.forEach(function (act) {
          if (!act) return;
          var aScope = act.scope || (act.target ? ('host:' + act.target) : '');
          var aOut = String(act.stdout || act.output || act.sample || '');
          if (!aOut) return;
          aOut.split(/\r?\n/).forEach(function (ln) {
            var bm = /^\s*(?:400|404)\s+(?:[A-Za-z]+\s+)?\d+l\s+\d+w(?:\s+\d+c)?\s+(https?:\/\/\S+|\/\S*)/i.exec(ln)
              || /(https?:\/\/[^/\s]+|)(\/\S*)\s+\(?Status:\s*(?:400|404)\)?/i.exec(ln);
            if (!bm) return;
            var rawBad = bm[1] || bm[2] || '';
            var badPath = whPc && whPc._url_path ? whPc._url_path(rawBad) : rawBad;
            if (!badPath) return;
            var scKey = aScope || 'global';
            if (!badStatusPathsByScope[scKey]) badStatusPathsByScope[scKey] = Object.create(null);
            badStatusPathsByScope[scKey][badPath.toLowerCase()] = 1;
          });
        });
      }
      eng.facts = eng.facts.filter(function (f) {
        if (!f) return true;
        if (f.source === 'cross-host-reuse' && /^(?:loot\.ssh_key|credential\.ssh_key|ssh\.private_key|credential\.certificate)$/.test(f.kind || '')) {
          whMutated = true;
          return false;
        }
        if (f.kind === 'web.tech' && f.value && Array.isArray(f.value.items) && f.value.items.length > 0
            && f.value.items.every(function (it) { return it && it.name === 'content-type'; })) {
          whMutated = true;
          return false;
        }
        if ((f.kind === 'web.content_map' || f.kind === 'web.paths') && f.value && Array.isArray(f.value.paths)) {
          var fv = f.value;
          var scBad = badStatusPathsByScope[f.scope || ''] || badStatusPathsByScope.global || null;
          var pCodes = (fv.path_codes && typeof fv.path_codes === 'object') ? fv.path_codes : null;
          var cleanPaths = fv.paths.filter(function (p) {
            var ps = String(p || '').trim();
            if (!ps) return false;
            if (whPc && whPc._isValidWebPath && !whPc._isValidWebPath(ps)) return false;
            if (pCodes && pCodes[ps] && whPc && whPc._IGNORED_WEB_STATUS_RE && whPc._IGNORED_WEB_STATUS_RE.test(String(pCodes[ps]))) return false;
            if (scBad && scBad[ps.toLowerCase()]) return false;
            return true;
          });
          if (!cleanPaths.length) {
            whMutated = true;
            return false;
          }
          if (cleanPaths.length !== fv.paths.length || !Array.isArray(fv.interesting)) {
            var nextInterRaw = cleanPaths.filter(function (p) { return whPc && whPc._WEB_INTERESTING_RE ? whPc._WEB_INTERESTING_RE.test(p) : false; });
            var nextInter = (whPc && whPc._rankWebPaths) ? whPc._rankWebPaths(nextInterRaw, pCodes) : nextInterRaw;
            var nextVal = Object.assign({}, fv, { paths: cleanPaths, count: cleanPaths.length });
            if (nextInter.length) nextVal.interesting = nextInter.slice(0, 200);
            else delete nextVal.interesting;
            f.value = nextVal;
            whMutated = true;
          }
        }
        return true;
      });
      if ((eng.facts.length !== whPrevLen || whMutated) && eng._fsCache) {
        try { Object.defineProperty(eng, '_fsCache', { value: null, configurable: true, writable: true, enumerable: false }); } catch (_eWeb2) {}
      }
    }
    if (Array.isArray(eng.facts) && eng._eslHygieneRev !== 1) {
      try {
        Object.defineProperty(eng, '_eslHygieneRev', { value: 1, configurable: true, writable: true, enumerable: false });
      } catch (_eEsl) { eng._eslHygieneRev = 1; }
      var eslPrevLen = eng.facts.length;
      var eslMutated = false;
      var eslPc = root.OBOL && root.OBOL._parserCommon;
      var isInteractiveShellSessionText = function (txt, cmd) {
        var s = String(txt || '');
        var c = String(cmd || '');
        if (!s && !c) return false;
        if (eslPc && eslPc._is_oneshot_esl_output && eslPc._is_oneshot_esl_output(s, c)) return false;
        return /(?:connect\s+to\s+\[[^\]]+\]\s+from\b|Connection\s+(?:received\s+on|from)\s+\S+|Ncat:\s*Connection\s+from|\[New\s+Reverse\s+Shell\]|Interacting\s+with\s+session|\.penelope\/sessions\/|Microsoft\s+Windows\s+\[Version\s+[0-9.]+|^\s*(?:PS\s+)?[A-Za-z]:\\[^>\r\n]*>\s*\S|^\s*PS>\s*\S|^\s*(?:[A-Za-z0-9_.-]+@[A-Za-z0-9_.-]+:[^\r\n#$]*[#$]|root@[A-Za-z0-9_.-]+[^#\r\n]*#)\s*\S)/im.test(s);
      };
      var interactiveScopes = Object.create(null);
      var oneShotEslByScope = Object.create(null);
      if (Array.isArray(eng.activities)) {
        eng.activities.forEach(function (act) {
          if (!act) return;
          var aScope = act.scope || (act.target ? ('host:' + act.target) : '');
          if (!aScope) return;
          var aCmd = String(act.command || act.dispatch || '');
          var aOut = String(act.stdout || act.output || act.sample || '');
          if (eslPc && eslPc._is_oneshot_esl_output && eslPc._is_oneshot_esl_output(aOut, aCmd)
              && /Content-Type:\s*api\/response\b/i.test(aOut)
              && !/\bFreeSWITCH\s*\(Version\b/i.test(aOut)) {
            if (!oneShotEslByScope[aScope]) oneShotEslByScope[aScope] = { os: '', identity: '', user: '' };
            var osRec = oneShotEslByScope[aScope];
            var linM = /\buid=\d+\(([^)\r\n]+)\)/i.exec(aOut);
            var winM = !linM && (/^\s*([A-Za-z0-9_.-]+\\[A-Za-z0-9_.$-]+)\s*$/m.exec(aOut) || (eslPc._WHOAMI_ID_RE && eslPc._WHOAMI_ID_RE.exec(aOut)));
            if (linM && linM[1]) {
              osRec.os = 'linux';
              osRec.user = linM[1];
            } else if (winM) {
              var wRaw = String((winM.groups && winM.groups.id) || winM[1] || winM[0] || '').trim();
              if (wRaw) {
                osRec.os = 'windows';
                osRec.identity = wRaw;
                osRec.user = wRaw.replace(/^.*\\/, '');
              }
            }
          } else if (isInteractiveShellSessionText(aOut, aCmd)
              || (/^(?:flag-hunt-|windows-enum|linux-enum|seimpersonate|weak-service|sudo-|suid-)/.test(act.action_id || '')
                  && !(act.outcome && /^(?:environment-error|rejected|authorization-denied)$/.test(act.outcome.kind || ''))
                  && Array.isArray(act.produced) && act.produced.length > 0)) {
            interactiveScopes[aScope] = 1;
          }
        });
      }
      eng.facts.forEach(function (f) {
        if (!f || f.state !== 'supported' || !f.scope) return;
        var fv = f.value || {};
        var isEslFoot = (f.source === 'freeswitch-esl' || fv.via === 'freeswitch-esl');
        if (!isEslFoot && /^(?:foothold\.|access\.(?:shell|admin_shell|desktop)|objective\.(?:local_flag|root_flag)|privesc\.|host\.local_enum)/.test(f.kind || '')) {
          if (f.kind !== 'access.command_exec') interactiveScopes[f.scope] = 1;
        }
        if (isEslFoot && /^(?:foothold\.(?:windows|linux)|access\.(?:shell|system|root|admin))$/.test(f.kind || '')) {
          if (!oneShotEslByScope[f.scope]) {
            oneShotEslByScope[f.scope] = {
              os: (/linux/.test(f.kind) || fv.os === 'linux') ? 'linux' : 'windows',
              identity: fv.identity || '',
              user: fv.user || ''
            };
          }
        }
      });
      var cleanedEslScopes = Object.create(null);
      eng.facts = eng.facts.filter(function (f) {
        if (!f || !f.scope || interactiveScopes[f.scope] || !oneShotEslByScope[f.scope]) return true;
        if (/^(?:foothold\.(?:windows|linux)|access\.(?:shell|system|root|admin))$/.test(f.kind || '')) {
          cleanedEslScopes[f.scope] = 1;
          eslMutated = true;
          return false;
        }
        return true;
      });
      Object.keys(oneShotEslByScope).forEach(function (scKey) {
        if (interactiveScopes[scKey]) return;
        var info = oneShotEslByScope[scKey];
        var scIp = scKey.indexOf('host:') === 0 ? scKey.slice(5) : '';
        var hasCmdExec = eng.facts.some(function (f) { return f && f.state === 'supported' && f.scope === scKey && f.kind === 'access.command_exec'; });
        if (!hasCmdExec) {
          var cmdVal = { via: 'freeswitch-esl', port: 8021, oneShot: true };
          if (info.os) cmdVal.os = info.os;
          if (info.identity) cmdVal.identity = info.identity;
          if (info.user) cmdVal.user = info.user;
          eng.facts.push({ kind: 'access.command_exec', scope: scKey, value: cmdVal, state: 'supported', source: 'freeswitch-esl' });
          eslMutated = true;
        }
        if (cleanedEslScopes[scKey]) {
          if (Array.isArray(eng.activities)) {
            eng.activities.forEach(function (act) {
              if (!act) return;
              var aScope = act.scope || (act.target ? ('host:' + act.target) : '');
              if (aScope === scKey && Array.isArray(act.produced)) {
                var filteredProd = act.produced.filter(function (k) { return !/^(?:foothold\.|access\.(?:shell|system|root|admin))$/.test(k || ''); });
                if (filteredProd.length !== act.produced.length) {
                  act.produced = filteredProd;
                  if (filteredProd.indexOf('access.command_exec') < 0) filteredProd.push('access.command_exec');
                  eslMutated = true;
                }
              }
            });
          }
          if (eng.ui) {
            if (eng.ui.seqStepByAction && 'freeswitch-esl' in eng.ui.seqStepByAction) {
              delete eng.ui.seqStepByAction['freeswitch-esl'];
              eslMutated = true;
            }
            if (eng.ui.methodStepByAction && 'freeswitch-esl' in eng.ui.methodStepByAction) {
              delete eng.ui.methodStepByAction['freeswitch-esl'];
              eslMutated = true;
            }
            if (!eng.ui.methodKeyByAction) eng.ui.methodKeyByAction = {};
            if (!eng.ui.methodKeyByAction['freeswitch-esl'] || eng.ui.methodKeyByAction['freeswitch-esl'].method === 'esl-revshell') {
              eng.ui.methodKeyByAction['freeswitch-esl'] = { method: 'esl-socket', target: scIp };
              eslMutated = true;
            }
          }
          if (eng.checklist && scIp) {
            var ckKey = JSON.stringify([scIp, 'freeswitch-esl']);
            if (ckKey in eng.checklist) {
              delete eng.checklist[ckKey];
              eslMutated = true;
            }
          }
        }
      });
      if ((eng.facts.length !== eslPrevLen || eslMutated) && eng._fsCache) {
        try { Object.defineProperty(eng, '_fsCache', { value: null, configurable: true, writable: true, enumerable: false }); } catch (_eEsl2) {}
      }
    }
    if (Array.isArray(eng.facts) && eng._potatoHygieneRev !== 1) {
      try {
        Object.defineProperty(eng, '_potatoHygieneRev', { value: 1, configurable: true, writable: true, enumerable: false });
      } catch (_ePot) { eng._potatoHygieneRev = 1; }
      var potPrevLen = eng.facts.length;
      var potMutated = false;
      var detachedPotatoScopes = Object.create(null);
      var confirmedSystemScopes = Object.create(null);
      eng.facts.forEach(function (f) {
        if (!f || f.state !== 'supported' || !f.scope) return;
        var fv = f.value || {};
        if (f.kind === 'objective.root_flag') { confirmedSystemScopes[f.scope] = 1; return; }
        if ((f.kind === 'access.system' || f.kind === 'access.admin') && !(fv.via === 'shape' && fv.method === 'token-impersonation')) {
          confirmedSystemScopes[f.scope] = 1;
        }
      });
      if (Array.isArray(eng.activities)) {
        eng.activities.forEach(function (act) {
          if (!act) return;
          var aScope = act.scope || (act.target ? ('host:' + act.target) : '');
          if (!aScope) return;
          var aCmd = String(act.command || act.dispatch || '');
          var aOut = String(act.stdout || act.output || act.sample || '');
          var isConfirmedSysOut = /\b(?:connect\s+to\s+\[[^\]]+\]\s+from\b|Connection\s+(?:received\s+on|from)\s+\S+|Ncat:\s*Connection\s+from|\[New\s+Reverse\s+Shell\]|Interacting\s+with\s+session|Microsoft\s+Windows\s+\[Version\s+[0-9.]+|Windows\s+IP\s+Configuration|The\s+command\s+completed\s+successfully\.?|Alias\s+name\s+administrators)\b/i.test(aOut)
            || (/^\s*nt\s+authority\\system\s*$/im.test(aOut) && !/\[\*\]\s*process\s+start\s+with\s+pid\s+\d+\b/i.test(aOut));
          if (isConfirmedSysOut && /NT AUTHORITY\\SYSTEM|nt authority\\system|Alias\s+name\s+administrators/i.test(aOut)) {
            confirmedSystemScopes[aScope] = 1;
            return;
          }
          if ((/\[\*\]\s*Find\s+System\s+Token\s*:\s*True\b/i.test(aOut) && /\[\*\]\s*process\s+start\s+with\s+pid\s+\d+\b/i.test(aOut))
              || (/\[\+\]\s*CreateProcess\w*(?:\(\))?\s*OK\b/i.test(aOut) && /(?:-e\s+[A-Za-z0-9+/=]{16,}|--revshell\b|\bnc(?:at|64)?(?:\.exe)?\b)/i.test(aCmd + '\n' + aOut))) {
            detachedPotatoScopes[aScope] = 1;
          }
        });
      }
      var cleanedPotatoScopes = Object.create(null);
      eng.facts = eng.facts.filter(function (f) {
        if (!f || !f.scope || confirmedSystemScopes[f.scope] || !detachedPotatoScopes[f.scope]) return true;
        var fv = f.value || {};
        if ((f.kind === 'access.system' || f.kind === 'access.admin') && fv.via === 'shape' && fv.method === 'token-impersonation') {
          cleanedPotatoScopes[f.scope] = 1;
          potMutated = true;
          return false;
        }
        return true;
      });
      Object.keys(cleanedPotatoScopes).forEach(function (scKey) {
        var scIp = scKey.indexOf('host:') === 0 ? scKey.slice(5) : '';
        if (Array.isArray(eng.activities)) {
          eng.activities.forEach(function (act) {
            if (!act) return;
            var aScope = act.scope || (act.target ? ('host:' + act.target) : '');
            if (aScope === scKey && Array.isArray(act.produced)) {
              var nextProd = act.produced.filter(function (k) { return k !== 'access.system' && k !== 'access.admin'; });
              if (nextProd.length !== act.produced.length) {
                act.produced = nextProd;
                potMutated = true;
              }
            }
          });
        }
        if (eng.ui) {
          ['seqStepByAction', 'methodStepByAction', 'methodKeyByAction'].forEach(function (mName) {
            if (eng.ui[mName] && 'seimpersonate' in eng.ui[mName]) {
              delete eng.ui[mName].seimpersonate;
              potMutated = true;
            }
          });
        }
        if (eng.checklist && scIp) {
          ['seimpersonate', 'flag-hunt-root-windows'].forEach(function (aid) {
            var ckKey = JSON.stringify([scIp, aid]);
            if (ckKey in eng.checklist) {
              delete eng.checklist[ckKey];
              potMutated = true;
            }
          });
        }
      });
      if ((eng.facts.length !== potPrevLen || potMutated) && eng._fsCache) {
        try { Object.defineProperty(eng, '_fsCache', { value: null, configurable: true, writable: true, enumerable: false }); } catch (_ePot2) {}
      }
    }
    if (Array.isArray(eng.facts) && eng._backdoorStageHygieneRev !== 1) {
      try {
        Object.defineProperty(eng, '_backdoorStageHygieneRev', { value: 1, configurable: true, writable: true, enumerable: false });
      } catch (_eBd) { eng._backdoorStageHygieneRev = 1; }
      var bdPrevLen = eng.facts.length;
      var bdMutated = false;
      var bdPc = root.OBOL && root.OBOL._parserCommon;
      var bdConfirmedByKey = Object.create(null);
      var bdConfirmedLatfpScopes = Object.create(null);
      var bdFailedByScope = Object.create(null);
      if (Array.isArray(eng.activities)) {
        eng.activities.forEach(function (act) {
          if (!act) return;
          var aScope = act.scope || (act.target ? ('host:' + act.target) : '');
          if (!aScope) return;
          var aCmd = String(act.command || act.dispatch || '');
          var aOut = String(act.stdout || act.output || act.sample || '');
          var aHay = aCmd + '\n' + aOut;
          var hasUserOrLgAdd = /\bnet(?:\.exe)?\s+user\s+["']?[A-Za-z0-9_.-]+["']?\s+[^\s"'&|;]+\s+(?:\/domain\s+)?\/add\b/i.test(aHay)
            || /\bnet(?:\.exe)?\s+localgroup\s+\\?['"]?Administrators\\?['"]?\s+\\?['"]?[^\s'"]+\\?['"]?\s+\/add\b/i.test(aHay);
          var hasLatfpWrite = /\bLocalAccountTokenFilterPolicy\b[^\r\n]*(?:\/d\s+1\b|-Value\s+1\b|\s1\b)/i.test(aHay);
          if (!hasUserOrLgAdd && !hasLatfpWrite) {
            return;
          }
          var uAddM = /\bnet(?:\.exe)?\s+user\s+["']?([A-Za-z0-9_.-]+)["']?\s+[^\s"'&|;]+\s+(?:\/domain\s+)?\/add/i.exec(aHay);
          var lgM = /\bnet(?:\.exe)?\s+localgroup\s+\\?['"]?Administrators\\?['"]?\s+\\?['"]?([^\s'"]+?)\\?['"]?\s+\/add\b/i.exec(aHay);
          var bPrin = (uAddM && uAddM[1]) || (lgM && lgM[1]) || '';
          var normBdPrin = bPrin.replace(/^.*[\\/]/, '').split('@')[0].toLowerCase();
          var bdFailed = bdPc && typeof bdPc._has_win_admin_stage_failure === 'function'
            ? bdPc._has_win_admin_stage_failure(aOut, aCmd, bPrin)
            : (/\bOperation failed or timed out\b|CreateNamedPipe\s*\(?[^)]*\)?\s*failed|ImpersonateNamedPipeClient\s*\(?[^)]*\)?\s*failed/i.test(aOut)
              || /^[ \t]*OBOL_LOCAL_ADMIN_FAILED[ \t]*$/im.test(aOut));
          if (!bdFailed && hasUserOrLgAdd) {
            var stCheck = bdPc && typeof bdPc._verify_local_admin_stage === 'function'
              ? bdPc._verify_local_admin_stage(aOut, aCmd, bPrin)
              : null;
            if (stCheck && !stCheck.verifiedOk) bdFailed = true;
          }
          if (!bdFailed) {
            if (/The (?:command|operation) completed successfully\.|\[\+\]\s*CreateProcess(?:WithTokenW|AsUser\w*)\s*(?:\(\))?\s*OK\b|\[\+\]\s*Executed command/i.test(aOut)) {
              if (normBdPrin) bdConfirmedByKey[aScope + '|' + normBdPrin] = 1;
              if (hasLatfpWrite) bdConfirmedLatfpScopes[aScope] = 1;
            }
          } else {
            if (!bdFailedByScope[aScope]) bdFailedByScope[aScope] = { users: Object.create(null), acts: [], hasPotato: false };
            if (normBdPrin) bdFailedByScope[aScope].users[normBdPrin] = 1;
            if (/Found privilege:\s*Se(?:Impersonate|AssignPrimaryToken)Privilege\b|Operation failed or timed out|CoGetInstanceFromIStorage|CreateNamedPipe|ImpersonateNamedPipeClient/i.test(aOut)) {
              bdFailedByScope[aScope].hasPotato = true;
            }
            bdFailedByScope[aScope].acts.push(act);
          }
        });
        eng.activities.forEach(function (act) {
          if (!act) return;
          var aScope = act.scope || (act.target ? ('host:' + act.target) : '');
          if (!aScope || !bdFailedByScope[aScope]) return;
          var aCmd = String(act.command || act.dispatch || '');
          var aOut = String(act.stdout || act.output || act.sample || '');
          var lgClean = aOut.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
          var lgFailed = bdPc && typeof bdPc._has_win_admin_stage_failure === 'function'
            ? bdPc._has_win_admin_stage_failure(lgClean, aCmd, '')
            : (/^[ \t]*OBOL_LOCAL_ADMIN_FAILED[ \t]*$/im.test(lgClean) || /\b(?:Access is denied|Operation failed or timed out)\b/i.test(lgClean));
          if (lgFailed) return;
          var lgHdrRe = bdPc && bdPc._NET_LOCALGROUP_HDR_RE ? bdPc._NET_LOCALGROUP_HDR_RE : /^\s*Alias name\s+administrators\b/im;
          var lgM = lgHdrRe.exec(lgClean);
          if (lgM && bdPc && typeof bdPc._net_block_lines === 'function' && typeof bdPc._norm_principal_name === 'function') {
            bdPc._net_block_lines(lgClean.slice(lgM.index)).forEach(function (mLine) {
              var mNorm = bdPc._norm_principal_name(mLine);
              if (mNorm && bdFailedByScope[aScope].users[mNorm]) {
                bdConfirmedByKey[aScope + '|' + mNorm] = 1;
              }
            });
          }
        });
      }
      eng.facts.forEach(function (f) {
        if (!f || f.state !== 'supported' || !f.scope) return;
        if (f.kind === 'config.review' && f.value && f.value.kind === 'uac_token_filter_policy' && /reg\s+query/i.test(String(f.source || ''))) {
          bdConfirmedLatfpScopes[f.scope] = 1;
        }
      });
      var bdDroppedCredIds = Object.create(null);
      var bdDroppedUsers = Object.create(null);
      Object.keys(bdFailedByScope).forEach(function (scKey) {
        var info = bdFailedByScope[scKey];
        var unconfirmedUsers = Object.create(null);
        Object.keys(info.users).forEach(function (uk) {
          if (!bdConfirmedByKey[scKey + '|' + uk]) {
            unconfirmedUsers[uk] = 1;
            bdDroppedUsers[uk] = 1;
          }
        });
        var hasUnconfirmed = Object.keys(unconfirmedUsers).length > 0;
        var hasUnconfirmedLatfp = !bdConfirmedLatfpScopes[scKey] && info.acts.some(function (a) {
          return /LocalAccountTokenFilterPolicy/i.test(String((a && (a.command || a.dispatch)) || ''));
        });
        if (!hasUnconfirmed && !hasUnconfirmedLatfp) return;
        var scIp = scKey.indexOf('host:') === 0 ? scKey.slice(5) : '';
        if (hasUnconfirmed && Array.isArray(eng.credentials)) {
          eng.credentials = eng.credentials.filter(function (c) {
            if (!c) return false;
            var cu = lower(c.user || c.username || '').replace(/^.*[\\/]/, '').split('@')[0];
            var matchSc = !c.scope || c.scope === scKey || c.scope === 'engagement';
            if (matchSc && cu && unconfirmedUsers[cu] && (!c.source || /^(?:recovered|backdoor-created|local-admin-create)$/i.test(String(c.source)))) {
              if (c.id) bdDroppedCredIds[c.id] = 1;
              if (Array.isArray(c.altIds)) c.altIds.forEach(function (aid) { if (aid) bdDroppedCredIds[aid] = 1; });
              try {
                var matDrop = material(c, c.scope || scKey);
                if (matDrop && matDrop.id) bdDroppedCredIds[matDrop.id] = 1;
              } catch (_eMat) {}
              bdMutated = true;
              return false;
            }
            return true;
          });
        }
        eng.facts = eng.facts.filter(function (f) {
          if (!f || f.scope !== scKey) return true;
          var fv = f.value || {};
          var fu = lower(fv.user || fv.username || fv.principal || '').replace(/^.*[\\/]/, '').split('@')[0];
          if (hasUnconfirmed && /^credential\.(?:available|password|plaintext)$/.test(f.kind)) {
            if (fu && unconfirmedUsers[fu] && (!fv.source || fv.source === 'backdoor-created')) {
              try {
                var matFactDrop = material(fv, f.scope);
                if (matFactDrop && matFactDrop.id) bdDroppedCredIds[matFactDrop.id] = 1;
              } catch (_eMatF) {}
              bdMutated = true;
              return false;
            }
          }
          if (hasUnconfirmed && f.kind === 'credential.validated' && fu && unconfirmedUsers[fu]) {
            bdMutated = true;
            return false;
          }
          if (hasUnconfirmed && f.kind === 'access.admin' && fu && unconfirmedUsers[fu]) {
            bdMutated = true;
            return false;
          }
          if (f.kind === 'config.review' && fv.kind === 'uac_token_filter_policy' && !bdConfirmedLatfpScopes[scKey]) {
            bdMutated = true;
            return false;
          }
          return true;
        });
        if (info.hasPotato && !eng.facts.some(function (f) { return f && f.state !== 'refuted' && f.scope === scKey && f.kind === 'blocker.potato'; })) {
          eng.facts.push({ kind: 'blocker.potato', scope: scKey, state: 'supported', source: 'backdoor-hygiene', value: { reason: 'Token impersonation failed or timed out during local-admin staging.' } });
          bdMutated = true;
        }
        info.acts.forEach(function (act) {
          var actCmd = String(act.command || act.dispatch || '');
          var actOut = String(act.stdout || act.output || act.sample || '');
          if (Array.isArray(act.produced)) {
            var np = act.produced.filter(function (k) {
              return k !== 'access.admin' && k !== 'credential.available' && k !== 'credential.password' && k !== 'credential.plaintext' && k !== 'credential.validated' && k !== 'config.review';
            });
            if (np.length !== act.produced.length) {
              act.produced = np;
              bdMutated = true;
            }
          }
          if (info.hasPotato) {
            if (!Array.isArray(act.blockers)) act.blockers = [];
            if (act.blockers.indexOf('blocker.potato') < 0) act.blockers.push('blocker.potato');
          }
          if (act.outcome && act.outcome.kind === 'success') {
            var nextEst = (act.blockers || []).slice();
            var healedOut = (root.OBOL && root.OBOL.outcomes && typeof root.OBOL.outcomes.classify === 'function')
              ? root.OBOL.outcomes.classify({
                  command: actCmd,
                  text: actOut,
                  facts: nextEst.map(function (b) { return { kind: b, scope: scKey, state: 'supported', value: {} }; }),
                  context: act.context || {},
                  actionId: act.action_id || act.actionId || 'seimpersonate'
                })
              : null;
            if (healedOut && healedOut.kind && healedOut.kind !== 'success') {
              act.outcome = healedOut;
            } else {
              act.outcome = Object.assign({}, act.outcome, {
                kind: 'completed-negative',
                status: 'complete',
                retryable: false,
                conclusive: true,
                retireCommand: true,
                retireMove: false,
                title: 'Token impersonation attempt did not yield SYSTEM session',
                summary: 'The impersonation binary ran or aborted without establishing an elevated SYSTEM session.',
                detail: 'Rotate to an alternate Potato implementation (such as GodPotato) for this Windows build.',
                established: nextEst,
                next: 'continue',
                signals: Object.assign({}, act.outcome.signals || {}, { authentication: false, completed: true, negative: true })
              });
            }
            bdMutated = true;
          }
        });
        if (eng.ui) {
          ['seqStepByAction', 'methodStepByAction'].forEach(function (mName) {
            if (eng.ui[mName] && 'seimpersonate' in eng.ui[mName]) {
              delete eng.ui[mName].seimpersonate;
              bdMutated = true;
            }
          });
          if (eng.ui.selectedCredByTarget && scIp) {
            var selId = eng.ui.selectedCredByTarget[scIp];
            if (selId && bdDroppedCredIds[selId]) {
              delete eng.ui.selectedCredByTarget[scIp];
              bdMutated = true;
            }
          }
          var csByTgt = eng.contextSelections && eng.contextSelections.byTarget;
          if (csByTgt && scIp) {
            var csSelId = csByTgt[scIp];
            var csCredList = credentials(eng);
            var csMatched = csSelId ? findCredById(csCredList, csSelId) : null;
            var csSelUser = csMatched ? lower(csMatched.user || '').replace(/^.*[\\/]/, '').split('@')[0] : '';
            if (csSelId && (bdDroppedCredIds[csSelId] || (csSelUser && unconfirmedUsers[csSelUser]) || !csMatched)) {
              delete csByTgt[scIp];
              if (eng.contextSelections.manualByTarget && eng.contextSelections.manualByTarget[scIp] === csSelId) {
                delete eng.contextSelections.manualByTarget[scIp];
              }
              if (pins[eng.id] === csSelId) delete pins[eng.id];
              if (clean(eng.activeTarget || (eng.params && eng.params.target)) === scIp) {
                applySelection(eng, scIp);
              }
              bdMutated = true;
            }
          }
          if (Array.isArray(eng.ui.copiedQueue)) {
            var nextCq = eng.ui.copiedQueue.filter(function (q) {
              if (!q) return false;
              var qCtx = q.context || {};
              var qTgt = q.target || qCtx.target || '';
              if (scIp && qTgt && qTgt !== scIp) return true;
              var qPrin = lower(qCtx.principal || '').replace(/^.*[\\/]/, '').split('@')[0];
              if (q.actionId === 'flag-hunt-root-windows' && ((qCtx.credentialId && bdDroppedCredIds[qCtx.credentialId]) || (qPrin && unconfirmedUsers[qPrin]))) {
                return false;
              }
              return true;
            });
            if (nextCq.length !== eng.ui.copiedQueue.length) {
              eng.ui.copiedQueue = nextCq;
              bdMutated = true;
            }
          }
        }
        if (hasUnconfirmed && eng.params && eng.params.user && unconfirmedUsers[lower(eng.params.user)] && (!scIp || !eng.activeTarget || eng.activeTarget === scIp)) {
          delete eng.params.user;
          delete eng.params.password;
          bdMutated = true;
        }
        if (hasUnconfirmed && eng.checklist && scIp) {
          ['seimpersonate', 'flag-hunt-root-windows'].forEach(function (aid) {
            var ckKey = JSON.stringify([scIp, aid]);
            if (ckKey in eng.checklist) {
              delete eng.checklist[ckKey];
              bdMutated = true;
            }
          });
        }
      });
      if ((eng.facts.length !== bdPrevLen || bdMutated) && eng._fsCache) {
        try { Object.defineProperty(eng, '_fsCache', { value: null, configurable: true, writable: true, enumerable: false }); } catch (_eBd2) {}
      }
    }
    if (Array.isArray(eng.facts) && eng._refreshWallHygieneRev !== 1) {
      try {
        Object.defineProperty(eng, '_refreshWallHygieneRev', { value: 1, configurable: true, writable: true, enumerable: false });
      } catch (_e5) { eng._refreshWallHygieneRev = 1; }
      var rwPrevLen = eng.facts.length;
      var rwMutated = false;
      var rwShape = shape(eng);
      var rwJoined = Object.create(null);
      eng.facts.forEach(function (f) {
        if (f && f.state !== 'refuted' && f.kind === 'ad.group_joined' && f.value && f.value.group) {
          var g = lower(String(f.value.group || '').replace(/^.*\\/, '').replace(/@.*$/, '')).trim();
          if (g) rwJoined[g] = 1;
        }
      });
      var rwHasGroupJoined = Object.keys(rwJoined).length > 0;
      var rwPc = root.OBOL && root.OBOL._parserCommon;
      var rwValidDaclLeads = Object.create(null);
      var rwHasDaclreadAct = false;
      if (Array.isArray(eng.activities) && rwPc && typeof rwPc._extractDaclreadLeads === 'function') {
        eng.activities.forEach(function (act) {
          if (!act) return;
          var acmd = String(act.command || act.dispatch || '');
          var aout = String(act.stdout || act.output || act.sample || '');
          if (/\bdaclread\b/i.test(acmd) || /\bDACLREAD\b|ACE\[\d+\]\s*info/i.test(aout)) {
            rwHasDaclreadAct = true;
            rwPc._extractDaclreadLeads(aout, { facts: eng.facts }, acmd).forEach(function (ld) {
              if (ld && ld.principal) {
                rwValidDaclLeads[lower(ld.principal) + '|' + lower(ld.right || '') + '|' + lower(ld.target || '')] = 1;
              }
            });
          }
        });
      }
      var rwNormAclTok = function (sv) {
        return String(sv || '').trim().replace(/^CN=/i, '').replace(/,.*$/, '').replace(/^.*\\/, '').split('@')[0].replace(/[\s._-]+/g, ' ').trim().toLowerCase();
      };
      var rwDeniedTargets = Object.create(null);
      var rwDeniedAllGeneric = false;
      var rwAclWriteRe = /\bbloodyad\b[\s\S]*\b(?:add\s+(?:groupmember|genericall|dcsync|rbcd|writeowner|shadow|user|computer|acl|member)|set\s+(?:owner|password|object)|remove\s+uac)\b|\b(?:impacket-)?dacledit(?:\.py)?\b|\bowneredit(?:\.py)?\b|\brpcclient\b[\s\S]*\bsetuserinfo2?\b|\bnet\s+rpc\s+(?:group\s+addmem|password)\b/i;
      var rwAclDenyMsgRe = /\b(?:LDAPModifyException|LDAPAddException|LDAPDeleteException|LDAPInsufficientAccessRightsException|insufficientAccessRights|ERROR_DS_INSUFF_ACCESS_RIGHTS|INSUFF_ACCESS_RIGHTS|NT_STATUS_ACCESS_DENIED|STATUS_ACCESS_DENIED)\b/i;
      if (Array.isArray(eng.activities)) {
        eng.activities.forEach(function (act) {
          if (!act) return;
          var acmd = String(act.command || act.dispatch || '');
          var aout = String(act.stdout || act.output || act.sample || '');
          if (!rwAclWriteRe.test(acmd) || !rwAclDenyMsgRe.test(aout)) return;
          if (!rwHasGroupJoined) {
            if (Array.isArray(act.blockers) && act.blockers.indexOf('blocker.acl_reauth') >= 0) {
              act.blockers = act.blockers.filter(function (b) { return b !== 'blocker.acl_reauth'; });
              rwMutated = true;
            }
          }
          if (act.outcome && act.outcome.kind === 'environment-error') {
            act.outcome = Object.assign({}, act.outcome, {
              kind: 'authorization-denied',
              status: 'blocked',
              next: 'alternate-context',
              conclusive: true,
              retireCommand: true,
              retryable: true,
              title: 'Operation denied; authentication unproven',
              signals: Object.assign({}, act.outcome.signals || {}, {
                environment: false,
                authorizationDenied: true
              })
            });
            rwMutated = true;
          }
          rwDeniedAllGeneric = true;
          var tm = /\b(?:add\s+(?:groupmember|genericall|rbcd|writeowner|shadow)|set\s+(?:owner|password)|remove\s+uac)\s+(?:"([^"]+)"|'([^']+)'|(\S+))/i.exec(acmd)
            || /(?:\s|^)-target(?:-dn)?\s+(?:'([^']+)'|"([^"]+)"|(\S+))/i.exec(acmd);
          if (tm) {
            var dnTok = rwNormAclTok(tm[1] || tm[2] || tm[3] || '');
            if (dnTok) rwDeniedTargets[dnTok] = 1;
          }
        });
      }
      eng.facts = eng.facts.filter(function (f) {
        if (!f || f.state === 'refuted') return true;
        if (!rwHasGroupJoined && f.kind === 'blocker.acl_reauth') {
          rwMutated = true;
          return false;
        }
        if (f.kind !== 'ad.acl_lead') return true;
        var fv = f.value || {};
        if (fv.principal && rwPc && rwPc._isBuiltinPrivilegedAclTrustee && rwPc._isBuiltinPrivilegedAclTrustee(fv.principal, { facts: eng.facts })) {
          rwMutated = true;
          return false;
        }
        var isDaclLead = fv.method === 'nxc-daclread' || fv.tool === 'nxc' || /\bdaclread\b/i.test(String(fv.detail || f.source || ''));
        if (isDaclLead) {
          if (!fv.principal) {
            rwMutated = true;
            return false;
          }
          var dKey = lower(fv.principal || '') + '|' + lower(fv.right || '') + '|' + lower(fv.target || '');
          if (rwHasDaclreadAct && !rwValidDaclLeads[dKey]) {
            rwMutated = true;
            return false;
          }
        }
        if (rwDeniedAllGeneric) {
          var fpNorm = rwNormAclTok(fv.principal || fv.from || fv.user || '');
          if (!fpNorm && !fv.target && !fv.to && !fv.object && !(Array.isArray(fv.targets) && fv.targets.length) && f.source !== 'bloodhound ingest') {
            rwMutated = true;
            return false;
          }
          if (Array.isArray(fv.targets) && fv.targets.length) {
            var keptT = fv.targets.filter(function (tg) { return !rwDeniedTargets[rwNormAclTok(tg)]; });
            if (!keptT.length) { rwMutated = true; return false; }
            if (keptT.length !== fv.targets.length) {
              f.value = Object.assign({}, fv, { targets: keptT, target: keptT[0] });
              rwMutated = true;
            }
          } else if (fv.target && rwDeniedTargets[rwNormAclTok(fv.target)]) {
            rwMutated = true;
            return false;
          }
        }
        return true;
      });
      var rwHasRemainingAclLead = eng.facts.some(function (f) {
        return f && f.state === 'supported' && /^(?:ad\.acl_lead|ad\.control_paths|ad\.attack_paths)$/.test(f.kind || '');
      });
      var rwRetiredAclMove = false;
      if (Array.isArray(eng.activities) && !rwHasRemainingAclLead) {
        eng.activities.forEach(function (act) {
          if (!act || !act.outcome || !act.outcome.conclusive) return;
          var aid = act.action_id || act.actionId || '';
          if (aid !== 'bloodyad-acl' && aid !== 'ad-acl-abuse') return;
          var acmd = String(act.command || act.dispatch || '');
          var aout = String(act.stdout || act.output || act.sample || '');
          if (act.outcome.retireMove === true) { rwRetiredAclMove = true; return; }
          if (act.outcome.kind === 'authorization-denied' && (rwAclWriteRe.test(acmd) || rwAclDenyMsgRe.test(aout))) {
            var aTgt = act.target || (/^host:/.test(act.scope || '') ? act.scope.slice(5) : '');
            var writableRan = aid === 'ad-acl-abuse' || eng.activities.some(function (pa) {
              if (!pa || !pa.outcome || !pa.outcome.conclusive) return false;
              if ((pa.action_id || pa.actionId) !== 'bloodyad-acl') return false;
              var pTgt = pa.target || (/^host:/.test(pa.scope || '') ? pa.scope.slice(5) : '');
              if (aTgt && pTgt && pTgt !== aTgt) return false;
              return /\bbloodyad\b[\s\S]*\bget\s+writable\b/i.test(String(pa.command || pa.dispatch || ''))
                && (pa.outcome.kind === 'completed-negative' || pa.outcome.retireMove === true);
            });
            if (writableRan) {
              act.outcome.retireMove = true;
              rwRetiredAclMove = true;
              rwMutated = true;
            }
          }
        });
      }
      if (rwRetiredAclMove && !rwHasRemainingAclLead && eng.ui && Array.isArray(eng.ui.copiedQueue) && eng.ui.copiedQueue.length) {
        var nextAclQueue = eng.ui.copiedQueue.filter(function (q) {
          return !q || (q.actionId !== 'bloodyad-acl' && q.actionId !== 'ad-acl-abuse');
        });
        if (nextAclQueue.length !== eng.ui.copiedQueue.length) {
          eng.ui.copiedQueue = nextAclQueue;
          rwMutated = true;
        }
      }
      if (Array.isArray(eng.targets) && !pins[eng.id]) {
        var rwCredList = credentials(eng);
        eng.targets.forEach(function (tg) {
          var tIp = clean((tg && (tg.ip || tg.id)) || '');
          if (!tIp) return;
          if (rwShape.manualByTarget && rwShape.manualByTarget[tIp]) return;
          var bestId = bestHostCredentialId(eng, tIp, { minTier: 'proven-shell-or-admin' });
          if (!bestId) return;
          var bestCredObj = findCredById(rwCredList, bestId);
          var isAnonHost = !!(rwShape.anonymousByTarget && rwShape.anonymousByTarget[tIp]);
          if (isAnonHost && !(bestCredObj && (bestCredObj.method === 'local-admin-create' || bestCredObj.source === 'backdoor-created'))) return;
          if (isAnonHost) {
            delete rwShape.anonymousByTarget[tIp];
            rwMutated = true;
          }
          var curId = rwShape.byTarget[tIp];
          if (!curId) {
            rwShape.byTarget[tIp] = bestId;
            rwMutated = true;
            return;
          }
          if (curId !== bestId) {
            var curRank = _hostCredRank(eng, tIp, findCredById(rwCredList, curId));
            var bestRank = _hostCredRank(eng, tIp, findCredById(rwCredList, bestId));
            if (bestRank.provenAdmin > curRank.provenAdmin
              || (bestRank.isLocalAdminCreate > curRank.isLocalAdminCreate && bestRank.provenAdmin >= curRank.provenAdmin)
              || (curRank.provenAdmin === 0 && bestRank.provenShell > curRank.provenShell)) {
              rwShape.byTarget[tIp] = bestId;
              rwMutated = true;
            }
          }
        });
      }
      if (Array.isArray(eng.targets) && eng.targets.length >= 2 && target) {
        var curScopeStr = 'host:' + target;
        var curSupFacts = eng.facts.filter(function (f) { return f && f.state === 'supported'; });
        var curHostFacts = curSupFacts.filter(function (f) { return f.scope === curScopeStr; });
        var curTgtObj = eng.targets.find(function (t) { return clean((t && (t.ip || t.id)) || '') === target; }) || null;
        var curDomStr = lower(rwShape.targetDomains[target] || (curTgtObj && curTgtObj.domain) || '');
        var curHasFootholdOrAdmin = curHostFacts.some(function (f) {
          return /^(?:access\.(?:admin|system|root|shell)|foothold\.(?:windows|linux|webshell)|(?:winrm|ssh|rdp)\.authenticated|mssql\.sysadmin)$/.test(f.kind || '')
            || (f.kind === 'db.admin' && (!f.value || !f.value.engine || f.value.engine === 'mssql'))
            || /^(?:objective\.(?:root_flag|local_flag)|host\.(?:system_flag_sweep_complete|root_flag_sweep_complete))$/.test(f.kind || '');
        });
        var rwPlaintextUsers = Object.create(null);
        credentials(eng).forEach(function (cr) {
          if (cr && cr.user && cr.password) {
            var uCr = lower(String(cr.user).replace(/^.*[\\/]/, '').split('@')[0]);
            if (uCr) rwPlaintextUsers[uCr] = 1;
          }
        });
        var _isUncrackedKerberosLead = function (kf) {
          if (!kf || (kf.kind !== 'hash.tgs' && kf.kind !== 'hash.asrep')) return false;
          var kv = kf.value || {};
          var hUsers = [];
          if (kv.user) hUsers.push(String(kv.user));
          if (Array.isArray(kv.users)) kv.users.forEach(function (u) { if (u) hUsers.push(String(u)); });
          var hArr = Array.isArray(kv.hashes) ? kv.hashes : (kv.hash ? [kv.hash] : []);
          hArr.forEach(function (hs) {
            var hm = /\$krb5(?:tgs|asrep)\$\d+\$(?:\*([^$*]+)\$|([^@:$]+)[@:])/i.exec(String(hs || ''));
            if (hm && (hm[1] || hm[2])) hUsers.push(hm[1] || hm[2]);
          });
          if (!hUsers.length) return !Object.keys(rwPlaintextUsers).length;
          return hUsers.some(function (hu) {
            var huLow = lower(String(hu || '').replace(/^.*[\\/]/, '').split('@')[0]);
            return huLow && !rwPlaintextUsers[huLow];
          });
        };
        var curHasActionableLead = curSupFacts.some(function (f) {
          if (f.scope !== curScopeStr && !(curDomStr && f.scope === ('domain:' + curDomStr))) return false;
          if (f.kind === 'exploit.versioned_banner') return false;
          if (/^(?:ad\.(?:acl_lead|control_paths|attack_paths)|adcs\.vulnerable|vuln\.|exploit\.)/.test(f.kind || '')) return true;
          return _isUncrackedKerberosLead(f);
        });
        if (!curHasFootholdOrAdmin && !curHasActionableLead) {
          var anySiblingUnowned = false;
          var incompleteHosts = [];
          eng.targets.forEach(function (tg) {
            var oIp = clean((tg && (tg.ip || tg.id)) || '');
            if (!oIp || oIp === target) return;
            var oScope = 'host:' + oIp;
            var oFacts = curSupFacts.filter(function (f) { return f.scope === oScope; });
            var oHasFlags = oFacts.some(function (f) {
              return f.kind === 'objective.root_flag' || f.kind === 'host.system_flag_sweep_complete' || f.kind === 'host.root_flag_sweep_complete';
            });
            var oHasAdmin = oFacts.some(function (f) { return /^access\.(?:admin|system|root)$/.test(f.kind || ''); });
            var oHasInteractiveShell = oHasAdmin || oFacts.some(function (f) {
              return /^(?:foothold\.(?:windows|linux)|access\.shell|(?:winrm|ssh|rdp)\.authenticated)$/.test(f.kind || '');
            });
            var oIsWin = oFacts.some(function (f) {
              return f.kind === 'os.windows' || f.kind === 'foothold.windows' || f.kind === 'winrm.authenticated'
                || (f.kind === 'host.os_family' && f.value && lower(f.value.family) === 'windows');
            });
            if (!oHasFlags) anySiblingUnowned = true;
            var oHasDumpLoot = oFacts.some(function (f) {
              return f.kind === 'loot.sam' || f.kind === 'loot.ntds'
                || (f.value && /^(?:lsassy|lsa-secrets|mimikatz|pypykatz|sam-dump)$/i.test(String(f.value.via || f.value.method || '')));
            }) || curSupFacts.some(function (f) {
              return f.value && f.value.originHost === oIp && /^(?:lsassy|lsa-secrets|mimikatz|pypykatz)$/i.test(String(f.value.via || f.value.method || ''));
            }) || (Array.isArray(eng.activities) && eng.activities.some(function (a) {
              if (!a || !a.outcome || !a.outcome.conclusive || !a.outcome.retireCommand) return false;
              if ((a.action_id || a.actionId) !== 'dump-secrets') return false;
              var aT = a.target || (/^host:/.test(a.scope || '') ? a.scope.slice(5) : '');
              return aT === oIp && (a.outcome.kind === 'success' || a.outcome.kind === 'duplicate' || a.outcome.kind === 'completed-negative');
            }));
            var oHasDomainEvidence = curSupFacts.some(function (f) { return /^(?:ad\.(?:domain_known|dc_candidate)|host\.multihomed)$/.test(f.kind || '') || /^domain:/i.test(f.scope || ''); });
            if (oHasInteractiveShell && (!oHasFlags || (oIsWin && oHasAdmin && !oHasDumpLoot && oHasDomainEvidence))) {
              incompleteHosts.push({ ip: oIp, score: (oHasAdmin ? 200 : 100) + (!oHasFlags ? 20 : 10) });
            }
          });
          if (incompleteHosts.length) {
            incompleteHosts.sort(function (a, b) { return b.score - a.score; });
            var nextFocusIp = incompleteHosts[0].ip;
            eng.activeTarget = nextFocusIp;
            eng.params = eng.params || {};
            eng.params.target = nextFocusIp;
            target = nextFocusIp;
            rwMutated = true;
          }
        }
      }
      if (rwMutated && target && !legacy) {
        applySelection(eng, target);
      }
      if ((eng.facts.length !== rwPrevLen || rwMutated) && eng._fsCache) {
        try { Object.defineProperty(eng, '_fsCache', { value: null, configurable: true, writable: true, enumerable: false }); } catch (_e6) {}
      }
    }
    if (Array.isArray(eng.facts) && eng._winSvcHygieneRev !== 1) {
      try {
        Object.defineProperty(eng, '_winSvcHygieneRev', { value: 1, configurable: true, writable: true, enumerable: false });
      } catch (_eWs) { eng._winSvcHygieneRev = 1; }
      var wsPrevLen = eng.facts.length;
      var wsMutated = false;
      var wsPc = root.OBOL && root.OBOL._parserCommon;
      var wsRowRe = /^([A-Za-z][A-Za-z0-9_.-]{1,64})\s+(Running|Stopped|Paused)\s+(Auto|Manual|Disabled)(?:\s+(?!["']?[A-Za-z]:\\)([^\r\n]+?))?\s+(["']?[A-Za-z]:\\[^"\r\n]+?\.exe)(?=["'\s]|$)/i;
      var winSvcMetaByBin = Object.create(null);
      var parsedSvcRowsByScope = Object.create(null);
      var defenderRunningByScope = Object.create(null);
      var nonAdminUsersByScope = Object.create(null);
      eng.facts.forEach(function (f) {
        if (!f || f.state !== 'supported' || !f.scope || !f.value) return;
        if (f.kind === 'foothold.windows' || f.kind === 'host.users') {
          if (!nonAdminUsersByScope[f.scope]) nonAdminUsersByScope[f.scope] = Object.create(null);
          var addNu = function (u) {
            var nu = String(u || '').trim().replace(/^.*\\/, '').split('@')[0].toLowerCase();
            if (nu && !/^(?:system|administrator|administrators|local service|network service)$/i.test(nu)) nonAdminUsersByScope[f.scope][nu] = 1;
          };
          if (f.kind === 'host.users' && Array.isArray(f.value.users)) f.value.users.forEach(addNu);
          else addNu(f.value.user || f.value.username || f.value.identity || f.value.principal);
        }
      });
      if (Array.isArray(eng.activities)) {
        eng.activities.forEach(function (act) {
          if (!act) return;
          var aScope = act.scope || (act.target ? ('host:' + act.target) : '');
          if (!aScope) return;
          var aOut = String(act.stdout || act.output || act.sample || '');
          if (!/\bPathName\b|\bStartName\b/i.test(aOut)) return;
          aOut.split(/\r?\n/).forEach(function (rawLn) {
            var rm = wsRowRe.exec(rawLn.trim());
            if (!rm) return;
            var svcName = rm[1].trim(), st = rm[2].trim(), sm = rm[3].trim(), sn = String(rm[4] || '').trim();
            var bp = rm[5].replace(/^["']|["']$/g, '').trim();
            if (/^(?:Name|ServiceName|State|StartMode|StartName|DisplayName)$/i.test(svcName)) return;
            if (!parsedSvcRowsByScope[aScope]) parsedSvcRowsByScope[aScope] = [];
            var entry = { service: svcName, state: st, start_mode: sm, start_name: sn, binary_path: bp };
            parsedSvcRowsByScope[aScope].push(entry);
            winSvcMetaByBin[aScope + '|' + bp.toLowerCase()] = entry;
            if (/^(?:WinDefend|MDCoreSvc|MsMpEng|Sense)$/i.test(svcName) && /^running$/i.test(st)) {
              if (!defenderRunningByScope[aScope]) defenderRunningByScope[aScope] = entry;
            }
          });
        });
      }
      Object.keys(parsedSvcRowsByScope).forEach(function (scKey) {
        var hasSvcMap = eng.facts.some(function (f) { return f && f.state === 'supported' && f.scope === scKey && f.kind === 'config.review' && f.value && f.value.kind === 'windows_service_map'; });
        if (!hasSvcMap && parsedSvcRowsByScope[scKey].length) {
          var firstSvc = parsedSvcRowsByScope[scKey][0];
          eng.facts.push({ kind: 'config.review', scope: scKey, state: 'supported', source: 'windows-enum', value: { kind: 'windows_service_map', services: parsedSvcRowsByScope[scKey].slice(0, 20), service: firstSvc.service, binary_path: firstSvc.binary_path } });
          wsMutated = true;
        }
        var defEnt = defenderRunningByScope[scKey];
        if (defEnt && !eng.facts.some(function (f) { return f && f.state === 'supported' && f.scope === scKey && f.kind === 'host.defender_active'; })) {
          eng.facts.push({ kind: 'host.defender_active', scope: scKey, state: 'supported', source: 'windows-enum', value: { service: defEnt.service, state: defEnt.state, via: 'win32-service' } });
          wsMutated = true;
        }
      });
      eng.facts.forEach(function (f) {
        if (!f || f.state !== 'supported' || !f.value || !f.scope) return;
        if (f.kind === 'privesc.unquoted_service_path') {
          var rawSvcs = Array.isArray(f.value.services) ? f.value.services : [];
          var cleanedSvcs = [], cleanedEntries = [], changedUq = false;
          rawSvcs.forEach(function (s) {
            if (typeof s === 'string') {
              var rm = wsRowRe.exec(s.trim());
              if (rm) {
                var bp = rm[5].replace(/^["']|["']$/g, '').trim();
                cleanedSvcs.push(bp);
                cleanedEntries.push({ service: rm[1].trim(), binary_path: bp, start_name: String(rm[4] || '').trim() });
                changedUq = true;
                return;
              }
            }
            cleanedSvcs.push(s);
          });
          if (changedUq && cleanedSvcs.length) {
            f.value.services = cleanedSvcs;
            f.value.count = cleanedSvcs.length;
            if (cleanedEntries[0]) {
              if (!f.value.service && cleanedEntries[0].service) f.value.service = cleanedEntries[0].service;
              if (!f.value.binary_path && cleanedEntries[0].binary_path) f.value.binary_path = cleanedEntries[0].binary_path;
              if (!f.value.start_name && cleanedEntries[0].start_name) f.value.start_name = cleanedEntries[0].start_name;
              if (!f.value.entries) f.value.entries = cleanedEntries;
            }
            wsMutated = true;
          }
        } else if (f.kind === 'privesc.custom_binary') {
          var stockWinSvcBinRe = /^[A-Za-z]:\\(?:Windows\\|Users\\[^\\]+\\AppData\\Local\\(?:Microsoft\\|Programs\\Microsoft VS Code\\)|(?:Program Files(?: \(x86\))?|ProgramData)\\(?:Windows Defender(?: Advanced Threat Protection)?|Windows Mail|Windows Media Player|Windows NT|Windows Photo Viewer|Windows Portable Devices|Windows Security|Windows Sidebar|WindowsApps|WindowsPowerShell|PowerShell|Microsoft(?:\b|\s|\.)[^\\]*|OneDrive|Bing Bar|Common Files\\Microsoft Shared|Internet Explorer|MSBuild|Reference Assemblies|dotnet|PackageManagement|VMware|Oracle\\VirtualBox Guest Additions|Red Hat\\VirtIO|Virtio-Win|Qemu-ga|Spice Agent|Amazon\\|Google\\Compute Engine|Cloudbase Solutions)\\)/i;
          var nonAdm = nonAdminUsersByScope[f.scope] || Object.create(null);
          if (!Array.isArray(f.value.candidates)) {
            var pSingle = String(f.value.path || f.value.custom_bin || '').trim();
            f.value.candidates = pSingle ? [{ custom_bin: pSingle, path: pSingle, binary: pSingle.split('\\').pop() || pSingle, context: f.value.context || 'service', os: 'windows' }] : [];
          }
          var seenCandPaths = Object.create(null);
          f.value.candidates.forEach(function (c) {
            if (!c) return;
            var cp = String(c.path || c.custom_bin || '').toLowerCase();
            if (cp) seenCandPaths[cp] = 1;
            var meta = winSvcMetaByBin[f.scope + '|' + cp];
            if (meta) {
              if (!c.service && meta.service) c.service = meta.service;
              if (!c.run_as && meta.start_name) c.run_as = meta.start_name;
            }
          });
          (parsedSvcRowsByScope[f.scope] || []).forEach(function (svRow) {
            if (!svRow || !svRow.binary_path) return;
            if (stockWinSvcBinRe.test(svRow.binary_path)) return;
            var kSv = svRow.binary_path.toLowerCase();
            if (seenCandPaths[kSv]) return;
            seenCandPaths[kSv] = 1;
            f.value.candidates.push({
              custom_bin: svRow.binary_path,
              path: svRow.binary_path,
              binary: svRow.binary_path.split('\\').pop() || svRow.binary_path,
              service: svRow.service,
              run_as: svRow.start_name,
              context: 'service',
              os: 'windows'
            });
            wsMutated = true;
          });
          if (f.value.candidates.length > 1) {
            var scoredSort = function (c) {
              if (!c) return 100;
              var ra = String(c.run_as || '').trim();
              var ru = ra.toLowerCase().replace(/^.*\\/, '').split('@')[0];
              if (/^(?:localsystem|system|nt authority\\system)$/i.test(ra) || /^nt service\\/i.test(ra)) return -20;
              if (ru && nonAdm[ru]) return 50;
              if (c.context === 'dir-q-owner' || c.context === 'powerup-service') return -10;
              return 0;
            };
            var origTop = String(f.value.path || f.value.custom_bin || '');
            f.value.candidates.sort(function (a, b) { return scoredSort(a) - scoredSort(b); });
            var newTop = f.value.candidates[0];
            if (newTop && String(newTop.path || newTop.custom_bin || '') !== origTop) {
              f.value.custom_bin = newTop.custom_bin || newTop.path;
              f.value.path = newTop.path || newTop.custom_bin;
              f.value.binary = newTop.binary || f.value.binary;
              if (newTop.service) f.value.service = newTop.service;
              if (newTop.run_as) f.value.run_as = newTop.run_as;
              wsMutated = true;
            }
          }
        }
      });
      if ((eng.facts.length !== wsPrevLen || wsMutated) && eng._fsCache) {
        try { Object.defineProperty(eng, '_fsCache', { value: null, configurable: true, writable: true, enumerable: false }); } catch (_eWs2) {}
      }
    }
    if (Array.isArray(eng.targets) && eng._localSamCredHygieneRev !== 1) {
      try {
        Object.defineProperty(eng, '_localSamCredHygieneRev', { value: 1, configurable: true, writable: true, enumerable: false });
      } catch (_eLs) { eng._localSamCredHygieneRev = 1; }
      if (!pins[eng.id]) {
        var lsShape = shape(eng);
        var lsCredList = credentials(eng);
        var lsMutated = false;
        eng.targets.forEach(function (tg) {
          var tIp = clean((tg && (tg.ip || tg.id)) || '');
          if (!tIp) return;
          if ((lsShape.manualByTarget && lsShape.manualByTarget[tIp]) || (lsShape.anonymousByTarget && lsShape.anonymousByTarget[tIp])) return;
          var curId = lsShape.byTarget[tIp];
          if (!curId) return;
          var curCred = findCredById(lsCredList, curId);
          var bestId = bestHostCredentialId(eng, tIp, { minTier: 'proven-shell-or-admin' });
          if (!bestId || bestId === curId || !curCred) return;
          var bestCred = findCredById(lsCredList, bestId);
          var curRank = _hostCredRank(eng, tIp, curCred);
          var bestRank = _hostCredRank(eng, tIp, bestCred);
          var shouldReplaceCred = (bestRank.provenAdmin > curRank.provenAdmin)
            || (bestRank.provenAdmin >= curRank.provenAdmin && bestRank.rejected < curRank.rejected)
            || (curCred.inferredDomain && bestCred && bestCred.accountType === 'local'
                && bestRank.provenAdmin >= curRank.provenAdmin && bestRank.rejected <= curRank.rejected);
          if (shouldReplaceCred) {
            lsShape.byTarget[tIp] = bestId;
            lsMutated = true;
          }
        });
        if (lsMutated && target && !legacy) {
          applySelection(eng, target);
        }
      }
    }
    return eng;
  }
  function _hostCredRank(eng, target, cred) {
    var out = { provenAdmin: 0, isLocalAdminCreate: 0, provenShell: 0, provenAuth: 0, exactDomain: 0, rejected: 0, hostBound: 0, hasPlaintext: 0, isAdminName: 0 };
    if (!eng || !target || !cred) return out;
    var uLow = lower(cred.user || '').replace(/^.*[\\/]/, '').split('@')[0];
    if (!uLow) return out;
    out.hasPlaintext = cred.password ? 1 : 0;
    out.isAdminName = /^(?:administrator|admin|root)$/i.test(uLow) ? 1 : 0;
    var hScope = 'host:' + target;
    var aliases = targetAliases(eng, target);
    var cDom = lower(cred.domain || '').replace(/\.$/, '');
    var tgObj = (eng.targets || []).find(function (t) { return clean((t && (t.ip || t.id)) || '') === target; }) || null;
    var hostDom = lower(shape(eng).targetDomains[target] || (tgObj && tgObj.domain) || '').replace(/\.$/, '');
    if (!cred.inferredDomain && cred.accountType !== 'local' && hostDom && cDom && (cDom === hostDom || cDom.split('.')[0] === hostDom.split('.')[0])) out.exactDomain = 1;
    out.hostBound = (cred.originHost === target || cred.targetBinding === target
      || (cred.forHost && aliases.indexOf(lower(cred.forHost)) >= 0)
      || (cred.scope === hScope && !cred.unvalidatedOnTarget)) ? 1 : 0;
    out.isLocalAdminCreate = ((cred.method === 'local-admin-create' || cred.source === 'backdoor-created')
      && (!cred.forHost || aliases.indexOf(lower(cred.forHost)) >= 0 || cred.scope === hScope || cred.originHost === target || !cred.forHost)) ? 1 : 0;
    var cIds = Object.create(null);
    if (cred.id) cIds[cred.id] = 1;
    (cred.altIds || []).forEach(function (aid) { if (aid) cIds[aid] = 1; });
    var cFps = Object.create(null);
    if (cred.credentialFingerprint) cFps[cred.credentialFingerprint] = 1;
    (cred.altFingerprints || []).forEach(function (afp) { if (afp) cFps[afp] = 1; });
    var effNt = effectiveNtHash(cred);
    var secFps = Object.create(null);
    if (O.facts && O.facts.fingerprint) {
      if (cred.password) secFps[O.facts.fingerprint('pw:' + String(cred.password))] = 1;
      if (cred.nthash) {
        secFps[O.facts.fingerprint('nt:' + lower(cred.nthash))] = 1;
        secFps[O.facts.fingerprint('pw:' + lower(cred.nthash))] = 1;
      }
      if (effNt) {
        secFps[O.facts.fingerprint('nt:' + effNt)] = 1;
        secFps[O.facts.fingerprint('pw:' + effNt)] = 1;
      }
    }
    var factsArr = eng.facts || [];
    for (var i = 0; i < factsArr.length; i++) {
      var f = factsArr[i];
      if (!f || f.scope !== hScope) continue;
      var fv = f.value || {};
      var fUser = lower(fv.user || fv.username || fv.principal || fv.identity || '').replace(/^.*[\\/]/, '').split('@')[0];
      var fDom = lower(fv.domain || '').replace(/\.$/, '');
      if (cred.accountType === 'local' && fDom && fDom !== '.' && aliases.indexOf(fDom) < 0) continue;
      if (cred.accountType !== 'local' && cDom && fDom === '.') continue;
      if (fDom && fDom !== '.' && aliases.indexOf(fDom) < 0 && cDom && cDom !== fDom && cDom.split('.')[0] !== fDom.split('.')[0]) continue;
      var match = false;
      if (fv.credentialId) {
        match = !!cIds[fv.credentialId];
      } else if (fv.credentialFingerprint) {
        match = !!cFps[fv.credentialFingerprint];
      } else if (fv.secretFingerprint) {
        match = !!secFps[fv.secretFingerprint] && (!fUser || fUser === uLow);
      } else if (fv.password || fv.nthash || fv.hash) {
        if (fUser && fUser === uLow) {
          var fvEff = (O.facts && O.facts.effectiveNtHash) ? O.facts.effectiveNtHash(fv) : '';
          match = (fv.password && cred.password && String(fv.password) === String(cred.password))
            || ((fv.nthash || fv.hash) && cred.nthash && lower(fv.nthash || fv.hash) === lower(cred.nthash))
            || (effNt && fvEff && effNt === fvEff);
        }
      } else if (fUser && fUser === uLow) {
        if (fDom && fDom !== '.' && aliases.indexOf(fDom) < 0 && !cDom && cred.originHost && cred.originHost !== target && aliases.indexOf(lower(cred.originHost)) < 0) {
          match = false;
        } else {
          match = true;
        }
      }
      if (!match) continue;
      if (f.state === 'supported') {
        if (/^access\.(?:admin|system|root)$/.test(f.kind || '') || f.kind === 'mssql.sysadmin' || fv.admin === true || fv.authorizationProof === 'net-localgroup-administrators') {
          out.provenAdmin = 1;
        } else if (/^(?:winrm|ssh|rdp|mssql)\.authenticated$|^foothold\.(?:linux|windows)$/.test(f.kind || '')) {
          out.provenShell = 1;
        } else if (/^(?:credential\.validated|(?:smb|ldap)\.authenticated)$/.test(f.kind || '')) {
          out.provenAuth = 1;
        }
      } else if (f.state === 'refuted' && f.kind === 'credential.validation') {
        out.rejected = 1;
      }
      if (f.state === 'supported' && /^blocker\.(?:logon_failure|account_disabled|account_locked|password_expired)$/.test(f.kind || '')) {
        out.rejected = 1;
      }
    }
    return out;
  }
  function bestHostCredentialId(eng, target, opts) {
    target = clean(target);
    if (!eng || !target) return '';
    var minTier = (opts && opts.minTier) || '';
    var listC = credentials(eng).filter(function (c) {
      return c && c.user && (c.password || c.nthash) && !c.vaultUnlockOnly && !/^cloudbase-init$/i.test(c.user);
    });
    if (!listC.length) return '';
    var ranked = listC.map(function (c, idx) {
      var rk = _hostCredRank(eng, target, c);
      return { cred: c, rank: rk, idx: idx };
    }).filter(function (item) {
      if (item.rank.rejected > 0 && item.rank.provenAdmin === 0 && item.rank.provenShell === 0) return false;
      if (minTier === 'admin-or-local-create') return item.rank.provenAdmin > 0 || item.rank.isLocalAdminCreate > 0;
      if (minTier === 'proven-shell-or-admin') return item.rank.provenAdmin > 0 || item.rank.provenShell > 0 || item.rank.isLocalAdminCreate > 0;
      return true;
    });
    if (!ranked.length) return '';
    ranked.sort(function (a, b) {
      if (b.rank.provenAdmin !== a.rank.provenAdmin) return b.rank.provenAdmin - a.rank.provenAdmin;
      if (b.rank.isLocalAdminCreate !== a.rank.isLocalAdminCreate) return b.rank.isLocalAdminCreate - a.rank.isLocalAdminCreate;
      if (b.rank.provenShell !== a.rank.provenShell) return b.rank.provenShell - a.rank.provenShell;
      if (b.rank.provenAuth !== a.rank.provenAuth) return b.rank.provenAuth - a.rank.provenAuth;
      if (a.rank.rejected !== b.rank.rejected) return a.rank.rejected - b.rank.rejected;
      if (b.rank.exactDomain !== a.rank.exactDomain) return b.rank.exactDomain - a.rank.exactDomain;
      if (b.rank.hostBound !== a.rank.hostBound) return b.rank.hostBound - a.rank.hostBound;
      if (b.rank.hasPlaintext !== a.rank.hasPlaintext) return b.rank.hasPlaintext - a.rank.hasPlaintext;
      if (b.rank.isAdminName !== a.rank.isAdminName) return b.rank.isAdminName - a.rank.isAdminName;
      return a.idx - b.idx;
    });
    return ranked[0].cred.id || '';
  }
  function pin(eng) { return eng && owns(pins, eng.id) ? pins[eng.id] : undefined; }
  function selectedId(eng, target) {
    if (!eng) return undefined;
    normalize(eng);
    target = clean(target || eng.activeTarget || (eng.params || {}).target);
    var pinned = pin(eng);
    return pinned !== undefined ? pinned : shape(eng).byTarget[target];
  }
  function applySelection(eng, target) {
    if (!eng) return;
    target = clean(target || eng.activeTarget || (eng.params || {}).target);
    var p = eng.params = eng.params || {}, id = selectedId(eng, target), c = findCredById(credentials(eng), id);
    p.username = c ? c.user : ''; p.user = c ? c.user : ''; p.password = c ? c.password : ''; p.nthash = c ? c.nthash : ''; p.authRealm = c ? c.domain : ''; p.accountType = c ? (c.accountType || '') : '';
    var td = shape(eng).targetDomains[target];
    var tg = (eng.targets || []).find(function (t) { return (t.ip || t.id) === target; });
    p.domain = td || (tg && tg.domain) || '';
    p.credentialId = c ? c.id : '';
  }
  function manualSelectedId(eng, target) {
    if (!eng) return '';
    normalize(eng);
    target = clean(target || eng.activeTarget || (eng.params || {}).target);
    var s = shape(eng);
    return (s.manualByTarget && s.manualByTarget[target]) || '';
  }
  function select(eng, id, target, opts) {
    normalize(eng); target = clean(target || eng.activeTarget || (eng.params || {}).target);
    var matched = id != null ? findCredById(credentials(eng), id) : null;
    if (id != null && !matched) throw new Error('Credential selection is no longer available');
    if (matched) id = matched.id;
    var active = clean((eng.params || {}).target || eng.activeTarget);
    var selections = shape(eng); selections.anonymousByTarget = selections.anonymousByTarget || {};
    selections.manualByTarget = selections.manualByTarget || {};
    if (id == null) { selections.anonymousByTarget[target] = true; delete selections.manualByTarget[target]; }
    else {
      delete selections.anonymousByTarget[target];
      if (opts && opts.manual === true) selections.manualByTarget[target] = id;
      else delete selections.manualByTarget[target];
    }
    if (pin(eng) !== undefined && target === active) pins[eng.id] = id; else shape(eng).byTarget[target] = id;
    if (target === active) applySelection(eng, target);
    return id;
  }
  function setPin(eng, enabled) {
    normalize(eng); var target = clean(eng.activeTarget || (eng.params || {}).target);
    if (enabled) pins[eng.id] = selectedId(eng, target) || null; else delete pins[eng.id];
    applySelection(eng, target);
  }
  function beforeUpdate(eng) { normalize(eng); return { target: clean((eng.params || {}).target), params: Object.assign({}, eng.params || {}) }; }
  function reconcile(eng, before) {
    if (!before) return normalize(eng);
    var p = eng.params || {}, target = clean(p.target), s = shape(eng), changed = identityParams(p) !== identityParams(before.params);
    if (target !== before.target) {
      if (p.domain && p.domain !== before.params.domain) s.targetDomains[target] = p.domain;
      if (changed) s.byTarget[target] = rememberMaterial(eng, p, target);
      if (!owns(s.byTarget, target)) s.byTarget[target] = null;
      applySelection(eng, target);
    } else if (changed) {
      if ((p.username || p.user) !== (before.params.username || before.params.user) && p.password === before.params.password && p.nthash === before.params.nthash && p.credentialId === before.params.credentialId) { p.password = ''; p.nthash = ''; }
      if (p.password !== before.params.password && p.nthash === before.params.nthash) p.nthash = '';
      else if (p.nthash !== before.params.nthash && p.password === before.params.password) p.password = '';
      var id = rememberMaterial(eng, p, target);
      if (pin(eng) !== undefined) pins[eng.id] = id; else s.byTarget[target] = id;
      p.credentialId = id || '';
    }
    if (p.domain !== before.params.domain && target === before.target) s.targetDomains[target] = p.domain || '';
  }
  function serviceOf(command, explicit) {
    if (explicit) return lower(explicit);
    var c = lower(command), nx = c.match(/\b(?:nxc|netexec|crackmapexec)\s+(smb|ldap|winrm|ssh|rdp|mssql|ftp)\b/);
    if (nx) return nx[1];
    if (/\b(?:ldapsearch|windapsearch|bloodyad)\b/.test(c)) return 'ldap';
    if (/\b(?:smbclient|smbmap|rpcclient)\b/.test(c)) return 'smb';
    if (/\bevil-winrm\b/.test(c)) return 'winrm';
    if (/\b(?:xfreerdp3?|rdesktop)\b/.test(c)) return 'rdp';
    if (/\b(?:ssh|scp)\b/.test(c)) return 'ssh';
    if (/\b(?:curl|wget|ffuf|gobuster|feroxbuster)\b/.test(c)) return 'http';
    return '';
  }
  var DIR_METADATA_FACT_RE = /^(?:ad\.(?:domain_known|base_dn|domain_sid|trusts|user_list)|hash\.ntlm)$/;
  function hasConflictingNonAdEvidence(hostFacts, targetObj) {
    if (targetObj) {
      if (targetObj.role && /^standalone$/i.test(String(targetObj.role))) return true;
      if (targetObj.os && /\b(?:linux|unix|ubuntu|debian|centos|freebsd|openbsd|netbsd)\b/i.test(String(targetObj.os))) return true;
      var tDom = clean(targetObj.domain);
      if (tDom && (lower(tDom) === 'workgroup' || tDom.indexOf('.') < 0)) return true;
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
        var hd = clean(v.domain || v.name);
        if (hd && (lower(hd) === 'workgroup' || hd.indexOf('.') < 0)) hasWg = true;
      }
    }
    return hasWg || ((hasLin || (hasScan && hasSshOrNixPort)) && !hasWinOrAd) || (hasScan && !hasAdOrSmbPort);
  }
  function cleanAdDom(v) {
    return lower(String(v == null ? '' : v).trim().replace(/0\.$/, ''));
  }
  function uniqueProvenAdDomains(allFacts) {
    var seen = Object.create(null), out = [];
    list(allFacts).forEach(function (f) {
      if (!f || f.state !== 'supported' || f.kind !== 'ad.domain_known') return;
      var sc = clean(f.scope);
      var raw = clean(((f.value || {}).name || (f.value || {}).domain || (/^domain:/i.test(sc) ? sc.slice(7) : ''))).replace(/0\.$/, '').replace(/\.$/, '');
      var key = lower(raw);
      if (!key || key === 'domain' || key === 'workgroup' || key.indexOf('.') < 0 || seen[key]) return;
      seen[key] = 1;
      out.push(raw);
    });
    return out;
  }
  function projectDirMetadataFacts(allFacts, domainName) {
    var domKey = cleanAdDom(domainName);
    if (!domKey || domKey === 'domain' || domKey === 'workgroup' || domKey.indexOf('.') < 0) return [];
    var domShort = domKey.split('.')[0];
    var all = list(allFacts), hostDom = Object.create(null);
    all.forEach(function (f) {
      if (!f || f.state !== 'supported' || f.kind !== 'ad.domain_known' || !/^host:/i.test(f.scope || '')) return;
      var d = cleanAdDom((f.value || {}).domain || (f.value || {}).name);
      if (d && d.indexOf('.') > 0) hostDom[lower(f.scope)] = d;
    });
    var out = [];
    all.forEach(function (f) {
      if (!f || f.state !== 'supported') return;
      var isDirMeta = DIR_METADATA_FACT_RE.test(f.kind || '');
      var fv0 = f.value || {};
      var isSamDump = !!(fv0.accountType === 'local' || fv0.local || fv0.method === 'sam-dump' || fv0.via === 'sam' || fv0.kind === 'sam_hash');
      var isDomCred = /^credential\.(?:available|plaintext|ntlm_hash)$/.test(f.kind || '') && !isSamDump && !fv0.forHost;
      if (!isDirMeta && !isDomCred) return;
      var sc = clean(f.scope), v = f.value || {}, fDom = '';
      if (/^domain:/i.test(sc)) fDom = cleanAdDom(sc.slice(7));
      if (!fDom || fDom === 'domain') fDom = cleanAdDom(v.domain || v.name);
      if (!fDom && f.kind === 'ad.base_dn' && (v.basedn || v.dn)) {
        var dcs = [], m, re = /\bDC=([A-Za-z0-9-]+)/gi, bdn = String(v.basedn || v.dn);
        while ((m = re.exec(bdn))) dcs.push(m[1].toLowerCase());
        if (dcs.length >= 2) fDom = dcs.join('.');
      }
      if ((!fDom || fDom === domShort) && /^host:/i.test(sc)) fDom = hostDom[lower(sc)] || fDom;
      if (fDom !== domKey) return;
      var vOut = (/^host:/i.test(sc) && lower(sc) !== 'host:target' && !v.originHost)
        ? Object.assign({}, v, { originHost: sc.slice(5) })
        : v;
      if (/^domain:/i.test(sc)) {
        out.push(f);
      } else if (O.facts && O.facts.makeFact) {
        out.push(O.facts.makeFact({ kind: f.kind, scope: 'domain:' + domKey, state: 'supported', source: f.source || 'domain-metadata', created_at: f.created_at || 1, value: vOut }));
      } else {
        out.push(Object.assign({}, f, { scope: 'domain:' + domKey, value: vOut }));
      }
    });
    return out;
  }
  function targetDomain(eng, target, facts, params) {
    var configured = eng && shape(eng).targetDomains[target], tg = ((eng && eng.targets) || []).find(function (t) { return (t.ip || t.id) === target; });
    if (configured) return clean(configured);
    var host = list(facts).filter(function (f) { return f.state === 'supported' && f.scope === 'host:' + target; });
    var nonAd = hasConflictingNonAdEvidence(host, tg);
    if (!nonAd && tg && tg.domain) return clean(tg.domain);
    var fallbackShortDom = '';
    for (var i = 0; i < host.length; i++) {
      var f = host[i], v = f.value || {};
      if ((f.kind === 'ad.domain_known' || (!nonAd && /^(host\.domain|dns\.zone)$/.test(f.kind))) && (v.domain || v.name || v.zone)) {
        var candDom = clean(v.domain || v.name || v.zone).replace(/\.+$/, '');
        if (candDom.indexOf('.') > 0 && lower(candDom) !== 'workgroup') return candDom;
        if (!fallbackShortDom && candDom) fallbackShortDom = candDom;
      }
      if (!nonAd && f.kind === 'host.fqdn' && String(v.fqdn || v.name || '').indexOf('.') > 0) return String(v.fqdn || v.name).split('.').slice(1).join('.');
    }
    if (fallbackShortDom && lower(fallbackShortDom) !== 'workgroup') {
      var adNames = uniqueProvenAdDomains(facts);
      var matchingAdFqdn = adNames.find(function (adn) { return adn.split('.')[0].toLowerCase() === lower(fallbackShortDom); });
      if (matchingAdFqdn && !nonAd) return matchingAdFqdn;
      return fallbackShortDom;
    }
    for (var j = 0; j < host.length; j++) {
      var fj = host[j], vj = fj.value || {};
      if (/^(?:access\.(?:admin|system)|(?:smb|ldap|winrm|rdp|mssql)\.authenticated|credential\.validated)$/.test(fj.kind)
        && String(vj.domain || '').indexOf('.') > 0 && lower(vj.domain) !== 'workgroup') {
        return clean(vj.domain).replace(/\.+$/, '');
      }
    }
    if (!eng && params.domain) return clean(params.domain);
    return '';
  }
  function targetAliases(eng, target, allFacts) {
    var out = [lower(target)], t = ((eng && eng.targets) || []).find(function (x) { return (x.ip || x.id) === target; });
    function add(v) {
      if (!v) return;
      var lv = lower(v).replace(/\.$/, '').replace(/\$$/, '');
      if (lv && out.indexOf(lv) < 0) out.push(lv);
      var sh = lv.split('.')[0];
      if (sh && out.indexOf(sh) < 0) out.push(sh);
    }
    if (t) [t.hostname, t.fqdn].forEach(add);
    var hostScope = 'host:' + lower(target);
    list(allFacts || (eng && eng.facts)).forEach(function (f) {
      if (!f || f.state !== 'supported' || lower(f.scope || '') !== hostScope) return;
      var v = f.value || {};
      if (f.kind === 'host.hostname') add(v.hostname || v.name);
      if (f.kind === 'host.fqdn') add(v.fqdn || v.name);
    });
    return out;
  }
  var AUTH_SURFACE_RE = /^(?:port:(?:21|22|23|25|80|88|110|135|139|143|389|443|445|465|587|636|993|995|1433|1521|2222|3268|3269|3306|3389|5432|5900|5901|5985|5986|6379|8000|8080|8443|8888|27017)|(?:http|https|smb|ssh|winrm|rdp|ldap|kerberos|ftp|mssql|mysql|postgres|postgresql|redis|oracle|vnc|mail|imap|pop3|smtp)\.reachable|web\.login_form|http\.(?:login|basic_auth)|ad\.dc_candidate)$/;
  function hasScannedActivity(hostFacts) {
    for (var i = 0; i < hostFacts.length; i++) {
      var f = hostFacts[i];
      if (!f || f.state !== 'supported') continue;
      if (f.kind.indexOf('target.') === 0 || f.kind === 'host.hostname' || f.kind === 'host.domain' || f.kind === 'host.fqdn') continue;
      if ((f.kind === 'host.os' || f.kind === 'host.os_hint') && f.source === 'target-edit') continue;
      return true;
    }
    return false;
  }
  function isLapsBoundElsewhere(v, originHost, aliases) {
    v = v || {};
    var tag = clean(v.method || v.via || v.kind || v.source || '');
    if (!/\blaps\b/i.test(tag) && !v.machineBound) return false;
    var bound = lower(v.targetBinding || v.computer || originHost || '').replace(/\$$/, '');
    if (!bound) return true;
    return aliases.indexOf(bound) < 0 && aliases.indexOf(bound.split('.')[0]) < 0;
  }
  function isSshPassphraseOnly(v) {
    v = v || {};
    if (clean(v.user || v.username)) return false;
    return /ssh/i.test(clean(v.kind || v.via || v.method || v.format || '')) || /^id_(?:rsa|ed25519|ecdsa|dsa)/i.test(clean(v.file || v.path || ''));
  }
  var SSH_SYSTEM_USER_RE = /^(?:root|admin|administrator|guest|nobody|www-data|daemon|bin|sys|sync|games|man|lp|mail|news|uucp|proxy|backup|list|irc|gnats|syslog|_apt|messagebus|sshd|systemd-[a-z0-9-]+|nt authority\\system)$/i;
  function inferSshKeyUser(scopedFacts, keyVal) {
    var v = keyVal || {};
    var explicitU = clean(v.user || v.username || v.owner);
    if (explicitU && !SSH_SYSTEM_USER_RE.test(explicitU)) return explicitU;
    var kp = clean(v.ssh_key_path || v.sshKeyPath || v.keyPath || v.key_path || v.keyfile || v.path || v.file || '');
    if (kp) {
      var pm = /(?:\/home\/|\/Users\/|\\Users\\)([A-Za-z0-9._-]+)(?:[\/\\]\.ssh\b|[\/\\])/i.exec(kp);
      if (pm && pm[1] && !SSH_SYSTEM_USER_RE.test(pm[1])) return pm[1];
    }
    var arr = Array.isArray(scopedFacts) ? scopedFacts : [];
    for (var fi = 0; fi < arr.length; fi++) {
      var f = arr[fi];
      if (!f || f.state !== 'supported' || !f.value) continue;
      if (/^(?:loot\.files|snmp\.info|config\.review|credential\.candidate)$/.test(f.kind)) {
        var fStr = JSON.stringify(f.value);
        var fm = /(?:\/home\/|\/Users\/|\\Users\\)([A-Za-z0-9._-]+)(?:[\/\\]\.ssh\b|"|,|\\)/i.exec(fStr);
        if (fm && fm[1] && !SSH_SYSTEM_USER_RE.test(fm[1])) return fm[1];
      }
    }
    for (var ui = arr.length - 1; ui >= 0; ui--) {
      var uf = arr[ui];
      if (!uf || uf.state !== 'supported' || uf.kind !== 'host.users' || !uf.value) continue;
      var uList = Array.isArray(uf.value.users) ? uf.value.users : (uf.value.user ? [uf.value.user] : []);
      for (var uj = 0; uj < uList.length; uj++) {
        var uRaw = clean(typeof uList[uj] === 'object' ? (uList[uj].user || uList[uj].username || uList[uj].name) : uList[uj]);
        if (uRaw && !SSH_SYSTEM_USER_RE.test(uRaw)) return uRaw;
      }
    }
    for (var ci = 0; ci < arr.length; ci++) {
      var cf = arr[ci];
      if (!cf || cf.state !== 'supported' || cf.kind !== 'credential.candidate' || !cf.value) continue;
      var cu = clean(cf.value.user || cf.value.username);
      if (cu && !SSH_SYSTEM_USER_RE.test(cu)) return cu;
    }
    return explicitU || '';
  }
  function enrichSshKeyFacts(scopedFacts) {
    if (!Array.isArray(scopedFacts) || !scopedFacts.length) return scopedFacts;
    var needsEnrich = scopedFacts.some(function (f) {
      return f && f.state === 'supported'
        && (/^(?:loot\.ssh_key|credential\.ssh_key|ssh\.private_key)$/.test(f.kind)
          || (f.kind === 'credential.certificate' && f.value && (f.value.kind === 'private_key' || f.value.ssh_key_path || f.value.sshKeyPath || f.value.keyPath || f.value.key_path || f.value.keyfile)))
        && !(f.value && clean(f.value.user || f.value.username || f.value.owner));
    });
    if (!needsEnrich) return scopedFacts;
    return scopedFacts.map(function (f) {
      if (!f || f.state !== 'supported') return f;
      var isKey = /^(?:loot\.ssh_key|credential\.ssh_key|ssh\.private_key)$/.test(f.kind)
        || (f.kind === 'credential.certificate' && f.value && (f.value.kind === 'private_key' || f.value.ssh_key_path || f.value.sshKeyPath || f.value.keyPath || f.value.key_path || f.value.keyfile));
      if (!isKey || (f.value && clean(f.value.user || f.value.username || f.value.owner))) return f;
      var iu = inferSshKeyUser(scopedFacts, f.value);
      if (!iu) return f;
      var cloned = Object.assign({}, f);
      cloned.value = Object.assign({}, f.value || {}, { user: iu });
      return cloned;
    });
  }
  function scopeFacts(eng, target, facts, domain) {
    var all = list(facts), multi = ((eng && eng.targets) || []).length > 1 || all.some(function (f) { return /^host:/.test(f.scope || '') && f.scope !== 'host:target' && f.scope !== 'host:' + target; });
    var aliases = targetAliases(eng, target);
    var ownHostFacts = [];
    for (var hi = 0; hi < all.length; hi++) {
      var hf = all[hi];
      if (!hf) continue;
      var hsc = clean(hf.scope);
      if (/^host:/.test(hsc) && (aliases.indexOf(lower(hsc.slice(5)).replace(/\$$/, '')) >= 0 || (!multi && hsc === 'host:target'))) {
        ownHostFacts.push(hf);
      }
    }
    var directPivTs = 0;
    for (var dpi = 0; dpi < ownHostFacts.length; dpi++) {
      var dpf = ownHostFacts[dpi];
      if (dpf && dpf.state === 'supported' && dpf.source === 'pivot-projection' && (dpf.kind === 'pivot.active' || dpf.kind === 'tunnel.route' || dpf.kind === 'tunnel.socks' || (dpf.kind === 'tunnel.reachable_via_pivot' && dpf.value && dpf.value.active === true))) {
        var dts = Number(dpf.created_at || 0) || 1;
        if (!directPivTs || dts < directPivTs) directPivTs = dts;
      }
    }
    var pivPre = (multi && target && O.store && O.store.pivotRouteForTarget && (!eng || !O.store.active || O.store.active() === eng))
      ? O.store.pivotRouteForTarget(target) : null;
    var activePivAt = (pivPre && pivPre.activatedAt) || directPivTs || 0;
    if ((pivPre && pivPre.active) || directPivTs > 0) {
      var hasOpenPortsNow = ownHostFacts.some(function (f) { return f && f.state === 'supported' && (f.kind === 'ports.open' || /^port:\d+$/.test(f.kind)); });
      if (!hasOpenPortsNow) {
        var filterPrePivotQuick = function (f) {
          if (!f || f.scope !== ('host:' + target) || f.kind !== 'scan.nmap.quick') return true;
          if (f.value && f.value.noOpenPorts === true && !/proxychains/i.test(String(f.source || ''))) return false;
          if (activePivAt > 1 && Number(f.created_at || 0) > 0 && Number(f.created_at) < activePivAt) return false;
          return true;
        };
        ownHostFacts = ownHostFacts.filter(filterPrePivotQuick);
        all = all.filter(filterPrePivotQuick);
      }
    }
    if (pivPre && O.facts && O.facts.makeFact && !ownHostFacts.some(function (f) { return f && f.state === 'supported' && f.kind === 'tunnel.reachable_via_pivot'; })) {
      var pivFactPre = O.facts.makeFact({
        kind: 'tunnel.reachable_via_pivot',
        scope: 'host:' + target,
        state: 'supported',
        source: 'pivot-projection',
        created_at: pivPre.activatedAt || 1,
        value: { pivotHost: pivPre.pivotHost, subnet: pivPre.subnet, via: pivPre.via, active: pivPre.active, tunnelKind: pivPre.tunnelKind || 'none' }
      });
      ownHostFacts.push(pivFactPre);
      all = all.concat([pivFactPre]);
    }
    if (multi && target && !hasScannedActivity(ownHostFacts)) {
      var isRegisteredTarget = ((eng && eng.targets) || []).some(function (t) { return (t.ip || t.id) === target; });
      if (domain && isRegisteredTarget) {
        var dirMeta = projectDirMetadataFacts(all, domain);
        if (dirMeta.length) return ownHostFacts.concat(dirMeta);
      }
      return ownHostFacts;
    }
    var ownHasPortScan = ownHostFacts.some(function (f) {
      return f && f.state === 'supported' && (f.kind === 'ports.open' || f.kind === 'scan.nmap.quick' || f.kind === 'scan.nmap.full');
    });
    var ownHasDcPort = ownHostFacts.some(function (f) {
      return f && f.state === 'supported' && /^port:(?:88|389|636|3268|3269|9389)$/.test(f.kind);
    });
    var ownIsNonDcMember = ownHasPortScan && !ownHasDcPort;
    var ownIsDc = !multi || (!ownIsNonDcMember && ownHostFacts.some(function (f) {
      return f && f.state === 'supported' && /^(?:kerberos\.reachable|ad\.dc_candidate|ad\.domain_controller|port:(?:88|3268|3269))$/.test(f.kind);
    }));
    var CTX_DC_ONLY_DOMAIN_RE = /^(?:access\.admin|loot\.ntds|hash\.krbtgt|persistence\.domain|ad\.(?:dc_candidate|domain_controller|anonymous_bind|acl_lead|control_paths|attack_paths|group_joined|domain_control)|adcs\.vulnerable)$/;
    var baseScoped = all.filter(function (f) {
      if (!f) return false; var sc = clean(f.scope);
      if (/^host:/.test(sc)) {
        if (ownIsNonDcMember && f.source === 'entailment' && /^(?:ad\.dc_candidate|ldap\.reachable|kerberos\.reachable)$/.test(f.kind)) return false;
        return aliases.indexOf(lower(sc.slice(5)).replace(/\$$/, '')) >= 0 || (!multi && sc === 'host:target');
      }
      if (/^domain:/.test(sc)) {
        if (/^(?:access\.|foothold\.|(?:smb|ldap|winrm|ssh|rdp|mssql)\.authenticated$|credential\.(?:validated|validation|admin)$)/.test(f.kind)) return false;
        if (!ownIsDc && CTX_DC_ONLY_DOMAIN_RE.test(f.kind)) return false;
        return !!domain && (lower(sc.slice(7)) === lower(domain) || (!multi && sc === 'domain:domain'));
      }
      if (multi && !sc && /^(?:access\.|foothold\.|credential\.|blocker\.|loot\.)/.test(f.kind)) return false;
      return !multi || /^scope:/.test(sc) || !sc;
    });
    if (multi && domain) {
      var extraDirMeta = projectDirMetadataFacts(all, domain);
      for (var dmi = 0; dmi < extraDirMeta.length; dmi++) {
        var dmf = extraDirMeta[dmi];
        if (!baseScoped.some(function (ef) { return ef && ef.state === 'supported' && ef.kind === dmf.kind; })) {
          baseScoped.push(dmf);
        }
      }
    }
    if (multi && !baseScoped.some(function (ef) { return ef && ef.state === 'supported' && ef.kind === 'ad.user_list'; })) {
      var tgObjForUl = ((eng && eng.targets) || []).find(function (t) { return t && (t.ip || t.id) === target; }) || null;
      var hasCtxBruteSurface = !hasConflictingNonAdEvidence(ownHostFacts, tgObjForUl)
        && ownHostFacts.some(function (f) { return f && f.state === 'supported' && /^(?:ssh|ftp|http|https|rdp)\.reachable$|^port:(?:21|22|80|443|2222|3389)$/.test(f.kind); });
      if (hasCtxBruteSurface) {
        var domKeyForUl = cleanAdDom(domain);
        var ctxUl = all.find(function (f) {
          if (!f || f.state !== 'supported' || f.kind !== 'ad.user_list') return false;
          var ulSc = clean(f.scope);
          if (/^host:/i.test(ulSc)) {
            return aliases.indexOf(lower(ulSc.slice(5)).replace(/\$$/, '')) >= 0;
          }
          if (/^domain:/i.test(ulSc)) {
            return !!domKeyForUl && cleanAdDom(ulSc.slice(7)) === domKeyForUl;
          }
          var ulValDom = cleanAdDom((f.value && (f.value.domain || f.value.name)) || '');
          if (ulValDom) return !!domKeyForUl && ulValDom === domKeyForUl;
          return !!domKeyForUl;
        });
        if (ctxUl) baseScoped.push(ctxUl);
      }
    }
    if (multi && target && O.facts && O.facts.makeFact) {
      var hostScope = 'host:' + target;
      if (O.store && O.store.pivotRouteForTarget && (!eng || !O.store.active || O.store.active() === eng)
        && !baseScoped.some(function (f) { return f && f.state === 'supported' && f.kind === 'tunnel.reachable_via_pivot'; })) {
        var piv = O.store.pivotRouteForTarget(target);
        if (piv) {
          baseScoped.push(O.facts.makeFact({
            kind: 'tunnel.reachable_via_pivot',
            scope: hostScope,
            state: 'supported',
            source: 'pivot-projection',
            created_at: piv.activatedAt || 1,
            value: { pivotHost: piv.pivotHost, subnet: piv.subnet, via: piv.via, active: piv.active, tunnelKind: pivPre && pivPre.tunnelKind ? pivPre.tunnelKind : (piv.tunnelKind || 'none') }
          }));
        }
      }
      var otherSources = [];
      for (var oi = 0; oi < all.length; oi++) {
        var of = all[oi];
        if (!of || of.state !== 'supported') continue;
        var osc = clean(of.scope);
        var ohost = '';
        if (/^host:/.test(osc) && osc !== 'host:target') {
          ohost = osc.slice(5);
          if (aliases.indexOf(lower(ohost).replace(/\$$/, '')) >= 0) continue;
        } else if (/^domain:/.test(osc) && osc !== 'domain:domain') {
          var odom = osc.slice(7);
          if (domain && lower(odom) === lower(domain)) continue;
          ohost = (of.value && (of.value.originHost || of.value.host)) || odom;
        } else {
          continue;
        }
        if (/^credential\.(?:available|plaintext|ntlm_hash|ssh_key|certificate)$|^loot\.ssh_key$|^ssh\.private_key$/.test(of.kind)) {
          otherSources.push({ fact: of, originHost: ohost });
        }
      }
      var hasPivotReach = baseScoped.some(function (f) { return f && f.state === 'supported' && f.kind === 'tunnel.reachable_via_pivot'; });
      var hasAuthSurface = hasPivotReach || ownHostFacts.some(function (f) { return f && f.state === 'supported' && AUTH_SURFACE_RE.test(f.kind); });
      var hasSshSurface = hasPivotReach || ownHostFacts.some(function (f) { return f && f.state === 'supported' && /^(?:port:(?:22|2222)|ssh\.reachable)$/.test(f.kind); });
      var destIsLinux = (ownHostFacts.some(function (f) {
        if (!f || f.state !== 'supported') return false;
        if (/^(?:foothold\.linux|os\.linux)$/.test(f.kind)) return true;
        if ((f.kind === 'host.os_family' || f.kind === 'host.os_hint' || f.kind === 'host.os') && f.value && /\b(?:linux|unix|ubuntu|debian|centos|freebsd|openbsd|netbsd)\b/i.test(String(f.value.family || f.value.os || ''))) return true;
        return false;
      }) || (ownHasPortScan && hasSshSurface && !ownHostFacts.some(function (f) {
        return f && f.state === 'supported' && /^(?:port:(?:88|135|139|389|445|636|1433|3268|3269|3389|5985|5986)|(?:smb|winrm|ldap|kerberos|rdp|mssql)\.reachable)$/.test(f.kind);
      }))) && !ownHostFacts.some(function (f) {
        return f && f.state === 'supported' && /^(?:foothold\.windows|os\.windows|winrm\.reachable|port:5985)$/.test(f.kind);
      });
      var destHasAdSurface = !destIsLinux && (!!(domain && domain.indexOf('.') > 0 && lower(domain) !== 'workgroup') || ownHostFacts.some(function (f) {
        if (!f || f.state !== 'supported') return false;
        if (/^(?:kerberos\.reachable|ldap\.reachable|ad\.dc_candidate|ad\.domain_controller|port:(?:88|389|636|3268|3269))$/.test(f.kind)) return true;
        if (f.kind === 'ad.domain_known' && f.value && String(f.value.name || '').indexOf('.') > 0) return true;
        if (f.kind === 'host.domain' && f.value && String(f.value.domain || f.value.name || '').indexOf('.') > 0 && lower(f.value.domain || f.value.name) !== 'workgroup') return true;
        return false;
      }));
      var tgObjForReuse = ((eng && eng.targets) || []).find(function (t) { return t && (t.ip || t.id) === target; }) || null;
      var destIsWinSurface = !destIsLinux && (destHasAdSurface
        || (tgObjForReuse && tgObjForReuse.os === 'windows')
        || ownHostFacts.some(function (f) {
          return f && f.state === 'supported' && /^(?:os\.windows|foothold\.windows|winrm\.reachable|smb\.reachable|rdp\.reachable|mssql\.reachable|port:(?:135|139|445|1433|3389|5985|5986))$/.test(f.kind);
        }));
      var tgObjMetaAd = !!(tgObjForReuse && (tgObjForReuse.role === 'ad' || tgObjForReuse.role === 'dc' || (tgObjForReuse.domain && String(tgObjForReuse.domain).indexOf('.') > 0 && lower(tgObjForReuse.domain) !== 'workgroup')) && !hasConflictingNonAdEvidence(ownHostFacts, tgObjForReuse));
      if (tgObjMetaAd) destHasAdSurface = true;
      var engFactsPool = (eng && Array.isArray(eng.facts) && eng.facts.length) ? eng.facts : all;
      var isCrossDomainStandaloneLinuxSrc = function (srcHost, sv, matObj) {
        if (!srcHost || !(destIsWinSurface || destHasAdSurface)) return false;
        var domVal = (matObj && matObj.domain) || (sv && sv.domain) || '';
        var fhVal = (matObj && matObj.forHost) || (sv && sv.forHost) || '';
        var isBriefOrDom = !!(sv && (sv.method === 'briefing' || sv.source === 'briefing')
          || (domVal && String(domVal).indexOf('.') > 0 && lower(domVal) !== 'workgroup')
          || (fhVal && aliases.indexOf(lower(fhVal).replace(/\$$/, '')) >= 0));
        if (isBriefOrDom) return false;
        var sTarget = ((eng && eng.targets) || []).find(function (t) { return t && (t.ip || t.id) === srcHost; }) || null;
        var sIsLin = !!((sTarget && sTarget.os === 'linux') || engFactsPool.some(function (af) {
          if (!af || af.state !== 'supported' || af.scope !== ('host:' + srcHost)) return false;
          if (/^(?:foothold\.linux|os\.linux)$/.test(af.kind)) return true;
          return /^(?:host\.os_family|host\.os_hint|host\.os)$/.test(af.kind) && af.value && /\b(?:linux|unix|ubuntu|debian|centos|freebsd|openbsd|netbsd)\b/i.test(String(af.value.family || af.value.os || ''));
        }));
        if (!sIsLin) return false;
        var sHasAd = !!((sTarget && (sTarget.role === 'ad' || sTarget.role === 'dc' || (sTarget.domain && String(sTarget.domain).indexOf('.') > 0 && lower(sTarget.domain) !== 'workgroup'))) || engFactsPool.some(function (af) {
          if (!af || af.state !== 'supported' || af.scope !== ('host:' + srcHost)) return false;
          if (/^(?:ad\.domain_known|ad\.dc_candidate|ad\.domain_controller|kerberos\.reachable|port:88)$/.test(af.kind)) return true;
          return af.kind === 'host.domain' && af.value && String(af.value.domain || af.value.name || '').indexOf('.') > 0 && lower(af.value.domain || af.value.name) !== 'workgroup';
        }));
        return !sHasAd;
      };
      if (multi && target) {
        baseScoped = baseScoped.map(function (bf) {
          if (!bf || bf.state !== 'supported' || bf.source !== 'cross-host-reuse' || !bf.value) return bf;
          if (bf.kind !== 'credential.available' && bf.kind !== 'credential.reuse_candidate') return bf;
          var bSrc = bf.value.originHost || bf.value.reuseFrom || '';
          if (bSrc && isCrossDomainStandaloneLinuxSrc(bSrc, bf.value, null) && !bf.value.speculativeCrossDomainReuse) {
            var cl = Object.assign({}, bf);
            cl.value = Object.assign({}, bf.value, { speculativeCrossDomainReuse: true });
            return cl;
          }
          return bf;
        });
      }
      if (otherSources.length) {
        var destIsWorkgroupWin = !destHasAdSurface && !destIsLinux && ownHostFacts.some(function (f) {
          if (!f || f.state !== 'supported') return false;
          var fv = f.value;
          if (f.kind === 'host.workgroup' && fv && (fv.standalone === true || (fv.workgroup && String(fv.workgroup).indexOf('.') < 0))) return true;
          if (f.kind === 'host.domain' && fv) {
            var hd = clean(fv.domain || fv.name);
            if (hd && (lower(hd) === 'workgroup' || hd.indexOf('.') < 0)) return true;
          }
          if (f.kind === 'smb.signing' && fv && fv.workgroup === true) return true;
          return false;
        });
        var destHasAdOrSmbPort = destHasAdSurface || ownHostFacts.some(function (f) {
          return f && f.state === 'supported' && /^(?:(?:smb|ldap|kerberos)\.reachable|port:(?:88|139|389|445|636|3268|3269))$/.test(f.kind);
        });
        var engHasAdDomainForReuse = uniqueProvenAdDomains(all).length > 0 || list(all).some(function (f) {
          return f && f.state === 'supported' && /^(?:ad\.domain_known|ad\.dc_candidate|ad\.domain_controller)$/.test(f.kind);
        });
        var destIsStandaloneNonAd = !destHasAdSurface && (
          hasConflictingNonAdEvidence(ownHostFacts, tgObjForReuse)
          || (ownHasPortScan && !destHasAdOrSmbPort && engHasAdDomainForReuse)
        );
        var hasNativeCred = baseScoped.some(function (f) {
          if (!f || f.state !== 'supported' || f.scope !== hostScope || !/^credential\.(?:available|plaintext|ntlm_hash)$/.test(f.kind)) return false;
          var fv = f.value || {};
          if (fv.unvalidatedOnTarget) return false;
          return !!(clean(fv.user || fv.username) && (fv.password || fv.secret || fv.nthash || fv.hash));
        });
        var isAnon = !!(eng && shape(eng).anonymousByTarget && shape(eng).anonymousByTarget[target]);
        var hasPinnedOrSelected = (eng && (pin(eng) !== undefined || !!selectedId(eng, target))) || isAnon || hasNativeCred;
        var seenReuse = Object.create(null), seenAvail = Object.create(null), seenKey = Object.create(null);
        baseScoped.forEach(function (bf) {
          if (!bf || bf.state !== 'supported') return;
          var bv = bf.value || {};
          if (bf.kind === 'credential.reuse_candidate') {
            seenReuse[[lower(bv.user), bv.password || bv.secret || '', lower(bv.nthash), clean(bv.keyPath)].join('|')] = 1;
          } else if (bf.kind === 'credential.available') {
            seenAvail[material(bv, bf.scope).id] = 1;
          } else if (bf.kind === 'loot.ssh_key') {
            seenKey[clean(bv.keyPath || bv.path || bv.file)] = 1;
          }
        });
        var hasCertKey = baseScoped.some(function (bf) { return bf && bf.state === 'supported' && bf.kind === 'credential.certificate'; });
        var hasNtlmSurface = !ownHasPortScan || hasPivotReach || ownHostFacts.some(function (f) {
          return f && f.state === 'supported' && /^(?:port:(?:88|135|139|389|445|636|1433|3268|3269|3389|5985|5986)|(?:smb|winrm|ldap|kerberos|rdp|mssql)\.reachable|os\.windows|foothold\.windows)$/.test(f.kind);
        });
        for (var si = 0; si < otherSources.length; si++) {
          var srcFact = otherSources[si].fact, srcHost = otherSources[si].originHost, sv = srcFact.value || {};
          if (/^credential\.(?:available|plaintext|ntlm_hash)$/.test(srcFact.kind)) {
            if (sv.unresolved || sv.association === 'unresolved') continue;
            if (isLapsBoundElsewhere(sv, srcHost, aliases) || isSshPassphraseOnly(sv) || /^cloudbase-init$/i.test(clean(sv.user || sv.username || ''))) continue;
            var mat = material(sv, srcFact.scope);
            if (!mat.password && (!mat.nthash || !hasNtlmSurface)) continue;
            var srcProvenAdDoms = [];
            all.forEach(function (af) {
              if (!af || af.state !== 'supported' || af.scope !== ('host:' + srcHost) || af.kind !== 'ad.domain_known') return;
              var adn = cleanAdDom((af.value || {}).domain || (af.value || {}).name);
              if (adn && adn.indexOf('.') > 0) {
                srcProvenAdDoms.push(adn);
                srcProvenAdDoms.push(adn.split('.')[0]);
              }
            });
            var isSamOrLocal = !!(sv.accountType === 'local' || sv.local || sv.method === 'sam-dump' || sv.via === 'sam' || sv.kind === 'sam_hash');
            var domMatchesProvenAd = !!(mat.domain && (mat.domain.indexOf('.') > 0 || srcProvenAdDoms.indexOf(lower(mat.domain)) >= 0) && lower(mat.domain) !== 'workgroup');
            var svForHost = lower(clean(sv.forHost || mat.forHost || '')).replace(/\$$/, '');
            var boundToThisTarget = !!(svForHost && (aliases.indexOf(svForHost) >= 0 || (svForHost.indexOf('.') > 0 && aliases.indexOf(svForHost.split('.')[0]) >= 0)));
            var localHostOnly = isSamOrLocal && !domMatchesProvenAd && !boundToThisTarget;
            if (localHostOnly || (boundToThisTarget && sv.accountType === 'local')) mat.accountType = 'local';
            var srcHasAdFact = all.some(function (af) {
              return af && af.state === 'supported' && af.scope === ('host:' + srcHost) && /^(?:ad\.domain_known|ad\.dc_candidate|ad\.domain_controller|kerberos\.reachable|ldap\.reachable|os\.windows|foothold\.windows|winrm\.reachable|smb\.reachable|port:(?:88|389|445|5985))$/.test(af.kind);
            });
            var srcIsStandaloneLinuxToWinOrAd = isCrossDomainStandaloneLinuxSrc(srcHost, sv, mat);
            var srcIsAdDomainCred = !localHostOnly && !boundToThisTarget && ((!!mat.domain && lower(mat.domain) !== 'workgroup')
              || /^domain:/i.test(srcFact.scope || '')
              || (srcHasAdFact && mat.accountType !== 'local'));
            var srcIsOtherStandaloneHost = !srcIsAdDomainCred && srcHost && srcHost !== target && !boundToThisTarget;
            var specCrossDomain = !boundToThisTarget && !!(localHostOnly || srcIsStandaloneLinuxToWinOrAd || (srcIsAdDomainCred && ((destIsLinux && !destHasAdSurface) || destIsWorkgroupWin || destIsStandaloneNonAd)) || (srcIsOtherStandaloneHost && !hasPivotReach && !destHasAdSurface));
            var rKey = [lower(mat.user), mat.password, lower(mat.nthash), ''].join('|');
            if (!seenReuse[rKey]) {
              seenReuse[rKey] = 1;
              baseScoped.push(O.facts.makeFact({
                kind: 'credential.reuse_candidate',
                scope: hostScope,
                state: 'supported',
                source: 'cross-host-reuse',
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
              baseScoped.push(O.facts.makeFact({
                kind: 'credential.available',
                scope: hostScope,
                state: 'supported',
                source: 'cross-host-reuse',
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
            var kp = clean(sv.ssh_key_path || sv.sshKeyPath || sv.keyPath || sv.key_path || sv.keyfile || sv.path || sv.file || 'id_rsa');
            var ku = clean(sv.user || sv.username || sv.owner || '');
            var allowCrossSsh = !!(eng && eng.ui && eng.ui.allowCrossHostSshKeyReuse);
            if (!allowCrossSsh) {
              var skForHost = lower(clean(sv.forHost || '')).replace(/\$$/, '');
              var matchesSshAlias = !!(skForHost && aliases.indexOf(skForHost) >= 0);
              var srcDomScopeMatch = /^domain:/i.test(srcFact.scope || '') && !!domain && lower(srcFact.scope.slice(7)) === lower(domain);
              var srcIsSameAdHost = !!(destHasAdSurface && domain && domain.indexOf('.') > 0 && lower(domain) !== 'workgroup' && all.some(function (af) {
                if (!af || af.state !== 'supported' || af.scope !== ('host:' + srcHost)) return false;
                if (af.kind === 'host.domain' && af.value) {
                  var adH = cleanAdDom(af.value.domain || af.value.name);
                  return !!adH && (adH === cleanAdDom(domain) || adH.split('.')[0] === cleanAdDom(domain).split('.')[0]);
                }
                return af.kind === 'ad.domain_known' && af.value && cleanAdDom(af.value.domain || af.value.name) === cleanAdDom(domain);
              }));
              var pivSshLink = !!(hasPivotReach && pivPre && (pivPre.pivotHost === srcHost || pivPre.pivotHost === target));
              if (!matchesSshAlias && !srcDomScopeMatch && !srcIsSameAdHost && !pivSshLink) continue;
            }
            var rkKey = [lower(ku), '', '', kp].join('|');
            if (!seenReuse[rkKey]) {
              seenReuse[rkKey] = 1;
              baseScoped.push(O.facts.makeFact({
                kind: 'credential.reuse_candidate',
                scope: hostScope,
                state: 'supported',
                source: 'cross-host-reuse',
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
                baseScoped.push(O.facts.makeFact({
                  kind: 'loot.ssh_key',
                  scope: hostScope,
                  state: 'supported',
                  source: 'cross-host-reuse',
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
                baseScoped.push(O.facts.makeFact({
                  kind: 'credential.certificate',
                  scope: hostScope,
                  state: 'supported',
                  source: 'cross-host-reuse',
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
    return enrichSshKeyFacts(baseScoped);
  }
  function resolve(opts) {
    opts = opts || {}; var eng = opts.engagement || null;
    // Reuse work only within this resolution. A new paste or selection gets a fresh
    // frame, so cached projections never outlive the evidence/identity snapshot.
    var frame = opts._frame;
    if (eng && !frame) normalize(eng);
    var p = Object.assign({}, opts.params || (eng && eng.params) || {}), target = clean(opts.target || p.target || (eng && eng.activeTarget)), allFacts = opts.facts || (eng && eng.facts) || [];
    var domain = frame ? frame.domain : targetDomain(eng, target, allFacts, p), selected, source = 'none', registry = frame ? frame.registry : credentials(eng || { facts: list(allFacts) });
    if (owns(opts, 'credentialId')) { selected = opts.credentialId; source = 'explicit'; }
    else if (eng) { selected = selectedId(eng, target); source = pin(eng) !== undefined ? 'session-pin' : 'target-memory'; }
    var c = findCredById(registry, selected);
    if (!eng && selected === undefined && (p.username || p.user)) { c = material({ user:p.username || p.user, domain:p.authRealm || '', password:p.password || '', nthash:p.nthash || '' }); source = 'explicit-params'; }
    if (!frame) {
      var retirableActInfos = null;
      var actPwByEffNt = Object.create(null);
      if (eng && Array.isArray(eng.activities)) {
        retirableActInfos = [];
        for (var rai = 0; rai < eng.activities.length; rai++) {
          var rAct = eng.activities[rai];
          if (!rAct) continue;
          var rCmdStr = String(rAct.command || rAct.dispatch || '');
          if (rCmdStr && O.facts && O.facts.ntHashFromCleartext) {
            var pwRe = /(?:^|\s)-p\s+(?:'([^']*)'|"([^"]*)"|(\S+))/g;
            var pm;
            while ((pm = pwRe.exec(rCmdStr)) !== null) {
              var pwArg = pm[1] != null ? pm[1] : (pm[2] != null ? pm[2] : (pm[3] || ''));
              if (!pwArg || /^(?:<redacted>|\[redacted\]|\{\{password\}\})$/i.test(pwArg)) continue;
              var pwNt = O.facts.ntHashFromCleartext(pwArg);
              if (pwNt && pwNt !== '31d6cfe0d16ae931b73c59d7e0c089c0') {
                (actPwByEffNt[pwNt] = actPwByEffNt[pwNt] || []).push(pwArg);
              }
            }
          }
          if (!rAct.outcome) continue;
          var rAo = rAct.outcome;
          if (!rAo.retireCommand && !(rAo.kind === 'success' && /(?:^|\s)--host\b/i.test(rAct.command || ''))) continue;
          retirableActInfos.push({
            actionId: rAct.action_id || rAct.actionId || '',
            hay: (String(rAct.command || '') + '\n' + String(rAct.dispatch || '') + '\n' + (Array.isArray(rAct.sequenceCommands) ? rAct.sequenceCommands.join('\n') : '')).toLowerCase()
          });
        }
      }
      var frameScoped = scopeFacts(eng, target, allFacts, domain);
      var frameHostIsDc = frameScoped.some(function (f) {
        return f && f.state === 'supported' && f.scope === ('host:' + target)
          && /^(?:ad\.domain_controller|ad\.dc_candidate|kerberos\.reachable|port:88)$/.test(f.kind);
      });
      frame = { domain:domain, registry:registry, scoped:frameScoped,
        materials:new Map(), projections:Object.create(null), contexts:Object.create(null), attempts:Object.create(null),
        retirableActInfos:retirableActInfos, actPwByEffNt:actPwByEffNt, equivByKey:Object.create(null),
        hostIsDc:frameHostIsDc, tAliases:targetAliases(eng, target) };
    }
    function equivForCred(cred) {
      if (!cred) return null;
      var effNt = (O.facts && O.facts.effectiveNtHash) ? O.facts.effectiveNtHash(cred) : '';
      var uLow = lower(cred.user || '').replace(/^.*\\/, '').split('@')[0];
      var cacheKey = uLow + '|' + (effNt || cred.id || '');
      if (frame.equivByKey && frame.equivByKey[cacheKey]) return frame.equivByKey[cacheKey];
      var secFps = Object.create(null), ids = Object.create(null), fps = Object.create(null);
      if (cred.id) ids[cred.id] = 1;
      (cred.altIds || []).forEach(function (aid) { if (aid) ids[aid] = 1; });
      if (cred.credentialFingerprint) fps[cred.credentialFingerprint] = 1;
      (cred.altFingerprints || []).forEach(function (afp) { if (afp) fps[afp] = 1; });
      if (O.facts && O.facts.fingerprint) {
        if (cred.password) {
          secFps[O.facts.fingerprint('pw:' + String(cred.password))] = 1;
          var tp = String(cred.password).trim();
          if (tp !== String(cred.password)) secFps[O.facts.fingerprint('pw:' + tp)] = 1;
        }
        if (cred.nthash) {
          var ntLow = lower(cred.nthash);
          secFps[O.facts.fingerprint('nt:' + ntLow)] = 1;
          secFps[O.facts.fingerprint('pw:' + ntLow)] = 1;
        }
        if (effNt) {
          secFps[O.facts.fingerprint('nt:' + effNt)] = 1;
          secFps[O.facts.fingerprint('pw:' + effNt)] = 1;
          var actPws = (frame.actPwByEffNt && frame.actPwByEffNt[effNt]) || [];
          for (var api = 0; api < actPws.length; api++) {
            secFps[O.facts.fingerprint('pw:' + actPws[api])] = 1;
          }
        }
      }
      if (effNt && uLow && Array.isArray(registry)) {
        for (var si = 0; si < registry.length; si++) {
          var sc = registry[si];
          if (!sc || !sc.user) continue;
          if (lower(sc.user).replace(/^.*\\/, '').split('@')[0] !== uLow) continue;
          var scEff = (O.facts && O.facts.effectiveNtHash) ? O.facts.effectiveNtHash(sc) : '';
          if (!scEff || scEff !== effNt) continue;
          if (sc.id) ids[sc.id] = 1;
          (sc.altIds || []).forEach(function (aid2) { if (aid2) ids[aid2] = 1; });
          if (sc.credentialFingerprint) fps[sc.credentialFingerprint] = 1;
          (sc.altFingerprints || []).forEach(function (afp2) { if (afp2) fps[afp2] = 1; });
          if (O.facts && O.facts.fingerprint) {
            if (sc.password) {
              secFps[O.facts.fingerprint('pw:' + String(sc.password))] = 1;
              var stp = String(sc.password).trim();
              if (stp !== String(sc.password)) secFps[O.facts.fingerprint('pw:' + stp)] = 1;
            }
            if (sc.nthash) {
              var snt = lower(sc.nthash);
              secFps[O.facts.fingerprint('nt:' + snt)] = 1;
              secFps[O.facts.fingerprint('pw:' + snt)] = 1;
            }
          }
        }
      }
      var outEq = { effNt: effNt, secFps: secFps, ids: ids, fps: fps };
      if (frame.equivByKey) frame.equivByKey[cacheKey] = outEq;
      return outEq;
    }
    function sameRealmForFact(cred, f, vObj) {
      if (!cred || !f || !domain || domain.indexOf('.') <= 0 || frame.hostIsDc) return true;
      var fk = String(f.kind || '');
      if (!(/^credential\.(?:validated|validation|authorization)$/.test(fk) || /\.authenticated$/.test(fk) || /^blocker\./.test(fk))) return true;
      var vDom = lower((vObj && vObj.domain) || '').replace(/\.$/, '');
      if (!vDom) return true;
      var domShort = lower(domain).split('.')[0];
      var aliases = frame.tAliases || [];
      var isLocalRealmCred = !!(cred.accountType === 'local' || (cred.forHost && cred.method !== 'briefing' && cred.source !== 'briefing' && (!cred.domain || cred.inferredDomain)));
      if (isLocalRealmCred) {
        if (vDom !== '.' && aliases.indexOf(vDom) < 0 && (vDom.indexOf('.') > 0 || vDom === domShort)) return false;
      } else if (cred.domain && !cred.inferredDomain) {
        var cDomShort = lower(cred.domain).split('.')[0];
        if (vDom === '.' || (vDom.indexOf('.') < 0 && vDom !== cDomShort && vDom !== domShort)) return false;
      }
      return true;
    }
    function frameMaterial(factObj, rawVal, scopeStr) {
      if (factObj && frame.materials.has(factObj)) return frame.materials.get(factObj);
      var m = material(rawVal, scopeStr);
      if (factObj) frame.materials.set(factObj, m);
      return m;
    }
    var scoped = frame.scoped, conflicts = [], unresolved = [];
    if (!eng && selected === undefined && !c) {
      var scopedRegistry = credentials({facts:scoped});
      if (scopedRegistry.length === 1) { c = scopedRegistry[0]; source = 'single-scoped-candidate'; }
    }
    var isValidateMove = opts.actionId === 'validate-credential';
    if (!owns(opts, 'credentialId') && source !== 'explicit' && pin(eng) === undefined && !(eng && shape(eng).anonymousByTarget && shape(eng).anonymousByTarget[target])) {
      var rScan = frame._reuseScan;
      if (!rScan) {
        var ptf = scoped.filter(function (f) {
          return f && f.state === 'supported' && f.scope === ('host:' + target)
            && /^(?:credential\.validated|(?:smb|ldap|winrm|rdp|ssh)\.authenticated|foothold\.(?:linux|windows)|access\.(?:admin|system|root))$/.test(f.kind);
        });
        var khus = Object.create(null);
        scoped.forEach(function (f) {
          if (!f || f.state !== 'supported' || f.scope !== ('host:' + target) || f.kind !== 'host.users' || !f.value) return;
          var uList = Array.isArray(f.value.users) ? f.value.users : (f.value.user ? [f.value.user] : []);
          uList.forEach(function (u) {
            var lu = lower(String((u && (u.user || u.username || u.name)) || u || '')).trim();
            if (lu) khus[lu] = 1;
          });
        });
        var thns = !scoped.some(function (f) {
          return f && f.state === 'supported' && f.scope === ('host:' + target) && (f.kind === 'ports.open' || f.kind === 'scan.nmap.quick' || f.kind === 'scan.nmap.full');
        }) || scoped.some(function (f) {
          return f && f.state === 'supported' && f.scope === ('host:' + target) && /^(?:port:(?:88|135|139|389|445|636|1433|3268|3269|3389|5985|5986)|(?:smb|winrm|ldap|kerberos|rdp|mssql)\.reachable|os\.windows|foothold\.windows|tunnel\.reachable_via_pivot)$/.test(f.kind);
        });
        var ffIdx = -1;
        for (var ffi = 0; ffi < scoped.length; ffi++) {
          var fff = scoped[ffi];
          if (fff && fff.state === 'supported' && fff.scope === ('host:' + target) && /^(?:foothold\.(?:linux|windows)|(?:ssh|winrm|smb)\.authenticated)$/.test(fff.kind)) {
            ffIdx = ffi;
            break;
          }
        }
        var blks = scoped.filter(function (f) {
          return f && ((f.state === 'supported' && /^blocker\.(?:logon_failure|account_disabled|account_locked|password_expired)$/.test(f.kind))
            || (f.state === 'refuted' && f.kind === 'credential.validation'));
        });
        var tActs = (eng && Array.isArray(eng.activities)) ? eng.activities.filter(function (act) {
          if (!act || !act.outcome || !act.outcome.conclusive) return false;
          var okind = act.outcome.kind;
          if (okind !== 'rejected' && okind !== 'authorization-denied') return false;
          var actTgt = act.target || (/^host:/.test(act.scope || '') ? act.scope.slice(5) : '');
          return !target || actTgt === target;
        }) : [];
        var availFacts = scoped.filter(function (f) {
          if (!f || f.state !== 'supported' || !f.value) return false;
          if (f.kind === 'credential.available') return true;
          return f.kind === 'credential.plaintext' && f.scope === ('host:' + target) && (f.value.password || f.value.secret);
        });
        rScan = frame._reuseScan = {
          provenTargetFacts: ptf,
          knownHostUserSet: khus,
          targetHasNtlmSurface: thns,
          firstFootholdScopedIdx: ffIdx,
          blockers: blks,
          targetActs: tActs,
          availFacts: availFacts
        };
      }
      var provenTargetFacts = rScan.provenTargetFacts;
      var knownHostUserSet = rScan.knownHostUserSet;
      var targetHasNtlmSurface = rScan.targetHasNtlmSurface;
      var firstFootholdScopedIdx = rScan.firstFootholdScopedIdx;
      var allowVaultUnlockCred = opts.actionId === 'keepass-dump-recover' || opts.actionId === 'crack-archive' || opts.actionId === 'crack-identify';
      var reuseFacts = rScan.availFacts.filter(function (f) {
        var fm = frameMaterial(f, f.value, f.scope);
        if (fm.vaultUnlockOnly && !allowVaultUnlockCred) return false;
        if (/^cloudbase-init$/i.test(fm.user || '')) return false;
        return !!(fm.user && (fm.password || (fm.nthash && targetHasNtlmSurface)));
      });
      if (reuseFacts.length) {
        var svcHint = serviceOf(opts.command, opts.service);
        var isLocalAuthCmd = /(?:^|\s)--local-auth\b/i.test(opts.command || '');
        var hostIsDc = frame.hostIsDc;
        var blockers = rScan.blockers;
        var reuseAliases = frame.tAliases || targetAliases(eng, target);
        var targetActs = rScan.targetActs;
        var scoredReuse = reuseFacts.map(function (rf, idx) {
          var mat = frameMaterial(rf, rf.value || {}, rf.scope);
          var regMatch = findCredById(registry, mat.id) || mat;
          var regDom = lower(regMatch.domain || '');
          var isBoundOrNative = !!((regMatch.forHost && reuseAliases.indexOf(lower(regMatch.forHost)) >= 0) || regMatch.originHost === target || (rf.scope === ('host:' + target) && !(rf.value && rf.value.unvalidatedOnTarget)));
          var canTryLocalSam = !regMatch.domain || !!(rf.value && rf.value.inferredDomain) || /^(?:administrator|admin)$/i.test(regMatch.user);
          var ignoreDomainOnlyRej = isLocalAuthCmd || !!(isValidateMove && domain && domain.indexOf('.') > 0 && !hostIsDc && canTryLocalSam && isBoundOrNative);
          var ignoreLocalOnlyRej = !isLocalAuthCmd && !!(regDom && !(rf.value && rf.value.inferredDomain) && regMatch.accountType !== 'local' && reuseAliases.indexOf(regDom) < 0);
          var regEquiv = equivForCred(regMatch);
          var isNativeProven = provenTargetFacts.some(function (pf) {
            if (!sameRealmForFact(regMatch, pf, pf.value)) return false;
            var pv = pf.value || {};
            if (pv.credentialId && (pv.credentialId === regMatch.id || (regEquiv && regEquiv.ids[pv.credentialId]))) return true;
            if (pv.secretFingerprint && regEquiv && regEquiv.secFps[pv.secretFingerprint]) {
              var pu0 = lower(pv.user || pv.principal || pv.username || pv.identity || '').replace(/^.*\\/, '').split('@')[0];
              return !pu0 || pu0 === lower(regMatch.user);
            }
            if ((pv.password || pv.nthash || pv.hash) && regEquiv && regEquiv.effNt && O.facts && O.facts.effectiveNtHash) {
              var pvEff = O.facts.effectiveNtHash(pv);
              if (pvEff) {
                var pu1 = lower(pv.user || pv.principal || pv.username || pv.identity || '').replace(/^.*\\/, '').split('@')[0];
                return pvEff === regEquiv.effNt && (!pu1 || pu1 === lower(regMatch.user));
              }
            }
            var pu = lower(pv.user || pv.principal || pv.username || pv.identity || '').replace(/^.*\\/, '').split('@')[0];
            return !pv.credentialId && !pv.secretFingerprint && pu && pu === lower(regMatch.user);
          }) ? 1 : 0;
          var _factMatchesCredStrict = function (pf, allowRealmCheck) {
            if (!pf || !pf.value) return false;
            if (allowRealmCheck && !sameRealmForFact(regMatch, pf, pf.value)) return false;
            var pv = pf.value || {};
            if (pv.credentialId) return pv.credentialId === regMatch.id || !!(regEquiv && regEquiv.ids[pv.credentialId]);
            if (pv.credentialFingerprint) return pv.credentialFingerprint === regMatch.credentialFingerprint || !!(regEquiv && regEquiv.fps[pv.credentialFingerprint]);
            if (pv.secretFingerprint) {
              var puSf = lower(pv.user || pv.principal || pv.username || pv.identity || '').replace(/^.*\\/, '').split('@')[0];
              return !!(regEquiv && regEquiv.secFps[pv.secretFingerprint] && (!puSf || puSf === lower(regMatch.user)));
            }
            if (pv.password || pv.nthash || pv.hash) {
              var puSec = lower(pv.user || pv.principal || pv.username || pv.identity || '').replace(/^.*\\/, '').split('@')[0];
              if (puSec && puSec !== lower(regMatch.user)) return false;
              var pvEffStrict = (O.facts && O.facts.effectiveNtHash) ? O.facts.effectiveNtHash(pv) : '';
              return (pv.password && regMatch.password && String(pv.password) === String(regMatch.password))
                || ((pv.nthash || pv.hash) && regMatch.nthash && lower(pv.nthash || pv.hash) === lower(regMatch.nthash))
                || !!(regEquiv && regEquiv.effNt && pvEffStrict && pvEffStrict === regEquiv.effNt);
            }
            var puPlain = lower(pv.user || pv.principal || pv.username || pv.identity || '').replace(/^.*\\/, '').split('@')[0];
            return !!(puPlain && puPlain === lower(regMatch.user));
          };
          var isProvenShell = provenTargetFacts.some(function (pf) {
            if (!/^(?:(?:winrm|ssh|rdp|mssql)\.authenticated|foothold\.(?:linux|windows))$/.test(pf.kind)) return false;
            return _factMatchesCredStrict(pf, true);
          }) ? 1 : 0;
          var isProvenAdmin = provenTargetFacts.some(function (pf) {
            if (!/^access\.(?:admin|system|root)$/.test(pf.kind) && !(pf.value && pf.value.admin === true)) return false;
            return _factMatchesCredStrict(pf, true);
          }) ? 1 : 0;
          var crossDomAdmin = (!regMatch.inferredDomain && regDom && domain && (regDom === lower(domain) || regDom === lower(domain).split('.')[0]) && list(allFacts).some(function (af) {
            if (!af || af.state !== 'supported') return false;
            var afk = String(af.kind || '');
            var isAdm = /^(?:access\.(?:admin|system)|credential\.admin)$/.test(afk) || (af.value && af.value.admin === true);
            if (!isAdm || !af.value) return false;
            if (af.value.accountType === 'local' || af.value.local_auth === true || af.value.localAuth === true) return false;
            return _factMatchesCredStrict(af, false);
          })) ? 1 : 0;
          var inferredDomAdRej = (!isLocalAuthCmd && regMatch.inferredDomain && regDom && domain && (regDom === lower(domain) || regDom === lower(domain).split('.')[0]) && list(allFacts).some(function (rf) {
            if (!rf || !rf.value) return false;
            var isDomRej = (rf.state === 'refuted' && rf.kind === 'credential.validation')
              || (rf.state === 'supported' && rf.kind === 'blocker.logon_failure');
            if (!isDomRej || rf.value.local_auth === true || rf.value.localAuth === true) return false;
            var rDom = lower(rf.value.domain || '').replace(/\.$/, '');
            if (!rDom || (rDom !== regDom && rDom !== regDom.split('.')[0])) return false;
            var rReason = lower(rf.value.reason || '');
            if (rReason && rReason !== 'logon_failure') return false;
            return _factMatchesCredStrict(rf, false);
          })) ? 1 : 0;
          var blockerRej = blockers.filter(function (bf) {
            if (!sameRealmForFact(regMatch, bf, bf.value)) return false;
            var bv = bf.value || {};
            var bvUser = lower(bv.user || bv.principal || '').replace(/^.*\\/, '');
            var bvDom = lower(bv.domain || '');
            if (ignoreDomainOnlyRej && bvDom && domain && bvDom === lower(domain) && reuseAliases.indexOf(bvDom) < 0) return false;
            if (ignoreLocalOnlyRej && bvDom && reuseAliases.indexOf(bvDom) >= 0 && bvDom !== regDom && (!domain || (bvDom !== lower(domain) && bvDom !== lower(domain).split('.')[0]))) return false;
            var sameOrLocalRealm = !bvDom || !regDom || bvDom === regDom || (domain && (bvDom === lower(domain) || bvDom.split('.')[0] === lower(domain).split('.')[0])) || (!ignoreLocalOnlyRej && reuseAliases.indexOf(bvDom) >= 0);
            var aliasFpMatch = false;
            if (!regDom && bvDom && reuseAliases.indexOf(bvDom) >= 0 && bv.credentialFingerprint && O.facts && O.facts.fingerprint) {
              var aliasFp = O.facts.fingerprint(JSON.stringify([bvDom, lower(regMatch.user), regMatch.nthash ? 'nthash' : 'password', String(regMatch.nthash || regMatch.password)]));
              aliasFpMatch = aliasFp === bv.credentialFingerprint;
            }
            var secretFpMatch = !!(bv.secretFingerprint && regEquiv && regEquiv.secFps[bv.secretFingerprint]);
            var effNtMatch = false;
            if (!secretFpMatch && regEquiv && regEquiv.effNt && (bv.password || bv.nthash || bv.hash) && O.facts && O.facts.effectiveNtHash) {
              var bvEff = O.facts.effectiveNtHash(bv);
              if (bvEff) effNtMatch = bvEff === regEquiv.effNt;
            }
            var sameSecret = aliasFpMatch || secretFpMatch || effNtMatch
              || (bv.password && String(bv.password) === regMatch.password)
              || ((bv.nthash || bv.hash || (regMatch.nthash && bv.password && /^[0-9a-f]{32}$/i.test(bv.password))) && lower(bv.nthash || bv.hash || bv.password) === lower(regMatch.nthash))
              || (!bv.password && !bv.nthash && !bv.hash && !bv.credentialFingerprint && !bv.secretFingerprint);
            var idMatch = (bv.credentialId && (bv.credentialId === regMatch.id || (regEquiv && regEquiv.ids[bv.credentialId])))
              || (bv.credentialFingerprint && (bv.credentialFingerprint === regMatch.credentialFingerprint || (regEquiv && regEquiv.fps[bv.credentialFingerprint])))
              || (bvUser && bvUser === lower(regMatch.user) && sameSecret && sameOrLocalRealm);
            if (!idMatch) return false;
            if (svcHint && bv.service && lower(bv.service) !== svcHint) return false;
            return true;
          }).length;
          var actRej = targetActs.filter(function (act) {
            if (ignoreDomainOnlyRej && !/(?:^|\s)--local-auth\b/i.test(String(act.command || act.dispatch || ''))) return false;
            if (ignoreLocalOnlyRej && /(?:^|\s)--local-auth\b/i.test(String(act.command || act.dispatch || ''))) return false;
            var isLocAct = /(?:^|\s)--local-auth\b/i.test(String(act.command || act.dispatch || ''));
            if (domain && domain.indexOf('.') > 0 && !frame.hostIsDc) {
              var regIsLoc = !!(regMatch.accountType === 'local' || (regMatch.forHost && regMatch.method !== 'briefing' && regMatch.source !== 'briefing' && (!regMatch.domain || regMatch.inferredDomain)));
              if (regIsLoc && !isLocAct) return false;
              if (regMatch.domain && !regMatch.inferredDomain && !regIsLoc && isLocAct) return false;
            }
            var pc = act.context || (act.outcome && act.outcome.context) || {};
            if (pc.credentialId && pc.credentialId !== regMatch.id && !(regEquiv && regEquiv.ids[pc.credentialId])) return false;
            if (!pc.credentialId && pc.credentialFingerprint && pc.credentialFingerprint !== regMatch.credentialFingerprint && !(regEquiv && regEquiv.fps[pc.credentialFingerprint])) return false;
            if (!pc.credentialId && !pc.credentialFingerprint) return false;
            if (svcHint && pc.service && lower(pc.service) !== svcHint) return false;
            return true;
          }).length;
          var rejectedHere = Math.max(blockerRej, actRej, inferredDomAdRej);
          var specCross = !!(rf.value && rf.value.speculativeCrossDomainReuse) ? 1 : 0;
          var credForHost = lower(regMatch.forHost || (rf.value && rf.value.forHost) || '');
          var hostMatch = (credForHost && reuseAliases.indexOf(credForHost) >= 0) ? 2
            : ((rf.scope === ('host:' + target) && !(rf.value && rf.value.unvalidatedOnTarget)) ? 1 : 0);
          var domCompat = (!regMatch.domain || !domain || lower(regMatch.domain) === lower(domain)) ? 1 : 0;
          var isDefaultPlaceholder = (lower(regMatch.user) === 'admin' && regMatch.password === 'admin') ? 1 : 0;
          var isAdminName = (!isDefaultPlaceholder && /^(?:administrator|admin|root)$/i.test(regMatch.user)) ? 1 : 0;
          var postFoothold = (firstFootholdScopedIdx >= 0 && hostMatch >= 1 && scoped.indexOf(rf) > firstFootholdScopedIdx) ? 1 : 0;
          var knownHostUser = knownHostUserSet[lower(regMatch.user)] ? 1 : 0;
          var untestedHere = (!isNativeProven && rejectedHere === 0) ? 1 : 0;
          var hasPlaintext = regMatch.password ? 1 : 0;
          return { cred: regMatch, proven: isNativeProven, provenShell: isProvenShell, provenAdmin: isProvenAdmin, crossDomAdmin: crossDomAdmin, hasPlaintext: hasPlaintext, untested: untestedHere, rejected: rejectedHere, specCross: specCross, hostMatch: hostMatch, postFoothold: postFoothold, knownHostUser: knownHostUser, placeholder: isDefaultPlaceholder, domCompat: domCompat, admin: isAdminName, idx: idx };
        });
        scoredReuse.sort(function (a, b) {
          if (isValidateMove) {
            if (b.untested !== a.untested) return b.untested - a.untested;
            if (a.specCross !== b.specCross) return a.specCross - b.specCross;
            if (a.rejected !== b.rejected) return a.rejected - b.rejected;
            if (b.crossDomAdmin !== a.crossDomAdmin) return b.crossDomAdmin - a.crossDomAdmin;
            if (b.hostMatch !== a.hostMatch) return b.hostMatch - a.hostMatch;
            if (b.postFoothold !== a.postFoothold) return b.postFoothold - a.postFoothold;
            if (b.knownHostUser !== a.knownHostUser) return b.knownHostUser - a.knownHostUser;
            if (a.placeholder !== b.placeholder) return a.placeholder - b.placeholder;
            if (b.admin !== a.admin) return b.admin - a.admin;
            if (b.domCompat !== a.domCompat) return b.domCompat - a.domCompat;
            return a.idx - b.idx;
          }
          if (b.provenAdmin !== a.provenAdmin) return b.provenAdmin - a.provenAdmin;
          if (b.provenShell !== a.provenShell) return b.provenShell - a.provenShell;
          if (b.proven !== a.proven) return b.proven - a.proven;
          if (a.rejected !== b.rejected) return a.rejected - b.rejected;
          if (a.specCross !== b.specCross) return a.specCross - b.specCross;
          if (b.hostMatch !== a.hostMatch) return b.hostMatch - a.hostMatch;
          if (a.placeholder !== b.placeholder) return a.placeholder - b.placeholder;
          if (b.domCompat !== a.domCompat) return b.domCompat - a.domCompat;
          if (b.admin !== a.admin) return b.admin - a.admin;
          if (b.hasPlaintext !== a.hasPlaintext) return b.hasPlaintext - a.hasPlaintext;
          return a.idx - b.idx;
        });
        var curEntry = c ? scoredReuse.filter(function (e) { return e.cred && e.cred.id === c.id; })[0] : null;
        var curStillUntested = !!(c && selected && curEntry && curEntry.untested && curEntry.rejected === 0);
        var shouldUpgradeAutoSelected = !!(c && !isValidateMove && curEntry && scoredReuse[0] && scoredReuse[0].cred.id !== c.id && scoredReuse[0].rejected === 0 && (
          scoredReuse[0].provenAdmin > curEntry.provenAdmin
          || (curEntry.rejected > 0 && scoredReuse[0].provenAdmin >= curEntry.provenAdmin && scoredReuse[0].provenShell >= curEntry.provenShell)
          || (curEntry.cred && curEntry.cred.inferredDomain && scoredReuse[0].cred && scoredReuse[0].cred.accountType === 'local' && scoredReuse[0].provenAdmin >= curEntry.provenAdmin && scoredReuse[0].provenShell >= curEntry.provenShell)
          || (curEntry.proven > 0 && scoredReuse[0].provenAdmin === curEntry.provenAdmin && scoredReuse[0].provenShell > curEntry.provenShell)
          || (curEntry.proven > 0 && scoredReuse[0].proven >= curEntry.proven && scoredReuse[0].provenAdmin >= curEntry.provenAdmin && scoredReuse[0].provenShell >= curEntry.provenShell && lower(scoredReuse[0].cred.user) === lower(c.user) && scoredReuse[0].hasPlaintext > curEntry.hasPlaintext)
        ));
        if (((!c && !selected) || shouldUpgradeAutoSelected || (isValidateMove && !curStillUntested && scoredReuse[0].untested))
            && !(scoredReuse[0].rejected > 0 && scoredReuse[0].proven === 0)
            && (isValidateMove || !scoredReuse[0].specCross || scoredReuse[0].proven > 0 || scoredReuse[0].hostMatch > 0)) {
          c = scoredReuse[0].cred;
          source = scoredReuse[0].proven ? 'validated-on-target' : 'cross-host-reuse';
          var sCurSel = shape(eng);
          if (eng && target && (shouldUpgradeAutoSelected || (!c && selected === undefined && !isValidateMove && (scoredReuse[0].provenAdmin > 0 || scoredReuse[0].provenShell > 0) && !(sCurSel.manualByTarget && sCurSel.manualByTarget[target]) && !(sCurSel.anonymousByTarget && sCurSel.anonymousByTarget[target])))) {
            sCurSel.byTarget[target] = c.id;
            if (clean(eng.activeTarget || (eng.params || {}).target) === target) applySelection(eng, target);
          }
        }
      }
      if ((opts.actionId === 'bloodyad-acl' || opts.actionId === 'ad-acl-abuse' || opts.actionId === 'shadow-credentials' || opts.actionId === 'delegation-abuse')
          && !(eng && manualSelectedId(eng, target))) {
        var aclLeadFacts = scoped.filter(function (f) {
          return f && f.state === 'supported' && f.kind === 'ad.acl_lead' && f.value && f.value.principal;
        });
        if (aclLeadFacts.length) {
          var aclEdgePref = opts.actionId === 'shadow-credentials'
            ? /^(?:AddKeyCredentialLink|GenericAll|WriteDACL|WriteOwner|GenericWrite)$/i
            : (opts.actionId === 'delegation-abuse'
              ? /^(?:RBCD|AllowedToAct|AllowedToDelegateTo|GenericAll|WriteDACL|WriteOwner|GenericWrite)$/i
              : /^(?:GenericAll|WriteDACL|WriteOwner|ForceChangePassword|WriteMembers|AddMember|AddSelf|AllExtendedRights)$/i);
          var aclBest = null, aclBestScore = -1;
          aclLeadFacts.forEach(function (af, afIdx) {
            var av = af.value || {};
            var pRaw = String(av.principal || '').trim();
            var pNorm = lower(pRaw).replace(/^.*[\\/]/, '').split('@')[0];
            if (!pNorm) return;
            var edges = Array.isArray(av.rights) ? av.rights.slice() : [];
            if (av.edge) edges.push(av.edge);
            if (av.right) edges.push(av.right);
            var edgeMatched = aclEdgePref.test(edges.join(' ')) || !edges.length;
            registry.forEach(function (rc) {
              if (!rc || (!rc.password && !rc.nthash) || rc.vaultUnlockOnly) return;
              if (lower(rc.user) !== pNorm) return;
              var rcDom = lower(rc.domain || '');
              var domScore = (!domain || !rcDom || rcDom === lower(domain) || rcDom === lower(domain).split('.')[0]) ? 10 : 0;
              var sc = (edgeMatched ? 100 : 20) + domScore + (rc.password ? 2 : 0) - (afIdx * 0.01);
              if (sc > aclBestScore) {
                aclBestScore = sc;
                aclBest = rc;
              }
            });
          });
          if (aclBest) {
            c = aclBest;
            source = 'acl-lead-principal';
          }
        }
      }
    }
    if (selected && !c) unresolved.push('selected-credential-unavailable');
    if (!target) unresolved.push('target');
    if (!domain) unresolved.push('target-domain');
    var svc = serviceOf(opts.command, opts.service), realm = c ? c.domain || (c.accountType === 'local' ? (source === 'cross-host-reuse' ? '.' : c.targetBinding.replace(/\$$/, '')) : (!domain ? '.' : '')) : '', locus = opts.locus || 'remote';
    if (c && c.targetBinding && targetAliases(eng, target).indexOf(lower(c.targetBinding).replace(/\$$/, '')) < 0) conflicts.push('credential-target-binding-differs');
    if (c && realm && domain && lower(realm) !== lower(domain)) conflicts.push('authentication-realm-differs-from-target-domain');
    var principal = c ? c.principal : '';
    var projectionKey = JSON.stringify([c && c.id, svc, locus]);
    var projection = frame.projections[projectionKey];
    if (!projection) {
    function factMaterial(f) {
      if (!frame.materials.has(f)) frame.materials.set(f, material(f.value || {}, f.scope));
      return frame.materials.get(f);
    }
    var projTargetAliases = targetAliases(eng, target);
    function matchesSelectedCred(cred, vObj, fmObj, allowCrossType, factObj) {
      if (!cred) return false;
      if (allowCrossType && factObj && !sameRealmForFact(cred, factObj, vObj)) return false;
      var altIds = cred.altIds || [];
      var altFps = cred.altFingerprints || [];
      var equiv = allowCrossType ? equivForCred(cred) : null;
      if (vObj && vObj.credentialId && (vObj.credentialId === cred.id || altIds.indexOf(vObj.credentialId) >= 0 || (equiv && equiv.ids[vObj.credentialId]))) return true;
      if (vObj && vObj.credentialFingerprint && (vObj.credentialFingerprint === cred.credentialFingerprint || altFps.indexOf(vObj.credentialFingerprint) >= 0 || (equiv && equiv.fps[vObj.credentialFingerprint]))) return true;
      if (fmObj && (fmObj.id === cred.id || altIds.indexOf(fmObj.id) >= 0 || fmObj.credentialFingerprint === cred.credentialFingerprint || altFps.indexOf(fmObj.credentialFingerprint) >= 0 || (equiv && (equiv.ids[fmObj.id] || equiv.fps[fmObj.credentialFingerprint])))) return true;
      var vUser = lower((fmObj && fmObj.user) || (vObj && (vObj.user || vObj.principal || vObj.username)) || '').replace(/^.*\\/, '').split('@')[0];
      if (vUser && vUser === lower(cred.user)) {
        var hasMatchingSecret = !!(fmObj && ((cred.password && fmObj.password && String(fmObj.password) === String(cred.password))
          || (cred.nthash && (fmObj.nthash || (fmObj.password && /^[0-9a-f]{32}$/i.test(fmObj.password))) && lower(fmObj.nthash || fmObj.password) === lower(cred.nthash))));
        if (!hasMatchingSecret && allowCrossType && equiv && equiv.effNt && O.facts && O.facts.effectiveNtHash) {
          var vEff = O.facts.effectiveNtHash(vObj) || O.facts.effectiveNtHash(fmObj);
          if (vEff && vEff === equiv.effNt) hasMatchingSecret = true;
        }
        if (!hasMatchingSecret && vObj && vObj.secretFingerprint && O.facts && O.facts.fingerprint) {
          if (equiv && equiv.secFps[vObj.secretFingerprint]) {
            hasMatchingSecret = true;
          } else {
            var credSecFp = O.facts.fingerprint(cred.nthash ? ('nt:' + lower(cred.nthash)) : ('pw:' + String(cred.password || '')));
            var credSecFpAlt = cred.nthash ? O.facts.fingerprint('pw:' + lower(cred.nthash)) : '';
            if (credSecFp === vObj.secretFingerprint || (credSecFpAlt && credSecFpAlt === vObj.secretFingerprint)) hasMatchingSecret = true;
          }
        }
        var vDom = lower((fmObj && fmObj.domain) || (vObj && vObj.domain) || '').replace(/\$$/, '');
        var cDom = lower(cred.domain || '').replace(/\$$/, '');
        if (!hasMatchingSecret && !cDom && vDom && projTargetAliases.indexOf(vDom) >= 0 && vObj && vObj.credentialFingerprint && O.facts && O.facts.fingerprint) {
          var aliasFp2 = O.facts.fingerprint(JSON.stringify([vDom, lower(cred.user), cred.nthash ? 'nthash' : 'password', String(cred.nthash || cred.password)]));
          if (aliasFp2 === vObj.credentialFingerprint) hasMatchingSecret = true;
        }
        if (hasMatchingSecret) {
          var domOk = !cDom || !vDom || cDom === vDom || cDom.split('.')[0] === vDom.split('.')[0] || (domain && (vDom === lower(domain) || vDom.split('.')[0] === lower(domain).split('.')[0])) || projTargetAliases.indexOf(vDom) >= 0;
          if (domOk) return true;
        }
      }
      return false;
    }
    scoped = scoped.filter(function (f) {
      var v = f.value || {};
      if (/^access\.(admin|system|root)$/.test(f.kind) && locus !== 'onhost' && locus !== 'overview') {
        if (!c) return false;
        var fmAdmin = factMaterial(f);
        var vAdminUser = lower((fmAdmin && fmAdmin.user) || v.user || v.principal || v.identity || '').replace(/^.*\\/, '').split('@')[0];
        var isLocalGroupGrant = f.kind === 'access.admin' && v.authorizationProof === 'net-localgroup-administrators'
          && ((vAdminUser && vAdminUser === lower(c.user)) || (v.localgroupAdded === true && vAdminUser === 'system'));
        var isUnattributedSvcAdmin = f.kind === 'access.admin' && v.service && !vAdminUser && !v.credentialId && !v.credentialFingerprint && scoped.some(function (af) {
          return af && af.state === 'supported' && af.scope === f.scope && af.kind === (lower(v.service) + '.authenticated') && matchesSelectedCred(c, af.value || {}, factMaterial(af), true, af);
        });
        if (!isLocalGroupGrant && !isUnattributedSvcAdmin && !matchesSelectedCred(c, v, fmAdmin, true, f)) return false;
        var winAdminSvc = { smb: 1, wmi: 1, winrm: 1, rdp: 1 };
        if (svc && v.service && lower(v.service) !== svc && !(winAdminSvc[svc] && winAdminSvc[lower(v.service)])) return false;
      }
      if (/^credential\.(available|plaintext|ntlm_hash)$/.test(f.kind)) {
        var fm = factMaterial(f);
        if (c && matchesSelectedCred(c, v, fm, false, f)) return true;
        var isAnonPin = (source === 'explicit' && !selected) || !!(eng && shape(eng).anonymousByTarget && shape(eng).anonymousByTarget[target]);
        if (!isAnonPin && ((!fm.user && (fm.password || fm.nthash) && (!c || (!c.password && !c.nthash))) || (!c && f.kind === 'credential.plaintext' && f.scope === ('host:' + target) && (fm.password || fm.nthash)))) return true;
        return false;
      }
      if (/^credential\.(validated|validation|authorization|admin)$/.test(f.kind) || /^(smb|ldap|winrm|ssh|rdp|mssql)\.authenticated$/.test(f.kind) || (/^blocker\./.test(f.kind) && (v.credentialId || v.user || v.principal))) {
        var isKeySshSession = source !== 'explicit' && f.kind === 'ssh.authenticated' && f.scope === ('host:' + target) && (!svc || svc === 'ssh') && !v.password && !v.nthash && !v.credentialId;
        if (!c) {
          if (isKeySshSession) return true;
          return false;
        }
        if (isKeySshSession) return true;
        if (!sameRealmForFact(c, f, v)) return false;
        var fmVal = factMaterial(f);
        if (!matchesSelectedCred(c, v, fmVal, true, f)) {
          if (v.credentialId || v.credentialFingerprint || v.secretFingerprint) return false;
          if (!v.user && !v.principal) return false;
          if (lower(v.user || v.principal).replace(/^.*\\/, '') !== lower(c.user)) return false;
          if (v.domain && c.domain && lower(v.domain) !== lower(c.domain)) return false;
          if (!v.password && !v.nthash && !v.hash) return false;
          if (v.password && String(v.password) !== c.password) return false;
          if ((v.nthash || v.hash) && lower(v.nthash || v.hash) !== lower(c.nthash)) return false;
        }
        var winAuthSvc = { smb: 1, wmi: 1, winrm: 1, rdp: 1, ldap: 1 };
        if (svc && v.service && lower(v.service) !== svc && !(f.kind === 'credential.validated' && f.state === 'supported' && winAuthSvc[svc] && winAuthSvc[lower(v.service)])) return false;
        if (svc && /\.authenticated$/.test(f.kind) && f.kind.split('.')[0] !== svc) return false;
      }
      return true;
    });
    if (c) {
      var hasPositiveCredProofOnTarget = scoped.some(function (pf) {
        return pf && pf.state === 'supported' && pf.scope === ('host:' + target)
          && /^(?:credential\.validated|(?:smb|ldap|winrm|rdp|ssh|mssql)\.authenticated|foothold\.(?:windows|linux|webshell)|access\.(?:shell|admin|system|root))$/.test(pf.kind);
      });
      if (hasPositiveCredProofOnTarget) {
        scoped = scoped.filter(function (f) {
          if (!f || f.kind !== 'blocker.logon_failure' || f.scope !== ('host:' + target)) return true;
          var fv = f.value || {};
          var fSvc = lower(fv.service || '');
          return !scoped.some(function (pf) {
            if (!pf || pf.state !== 'supported' || pf.scope !== ('host:' + target)) return false;
            if (/^(?:foothold\.(?:windows|linux|webshell)|access\.(?:shell|admin|system|root))$/.test(pf.kind)) return true;
            if (!/^(?:credential\.validated|(?:smb|ldap|winrm|rdp|ssh|mssql)\.authenticated)$/.test(pf.kind)) return false;
            var pfv = pf.value || {};
            var pSvc = lower(pfv.service || (/\.authenticated$/.test(pf.kind) ? pf.kind.split('.')[0] : ''));
            return !fSvc || !pSvc || fSvc === pSvc;
          });
        });
      }
    }
    var isSpecCrossReuse = !!(c && (c.speculativeCrossDomainReuse || scoped.some(function (rf) {
      return rf && rf.state === 'supported' && rf.kind === 'credential.reuse_candidate' && rf.value
        && rf.value.speculativeCrossDomainReuse && (rf.value.credentialId === c.id || lower(rf.value.user) === lower(c.user));
    })));
    var isUnvalCrossHost = !!(c && (c.unvalidatedOnTarget || (c.originHost && projTargetAliases.indexOf(lower(c.originHost).replace(/\$$/, '')) < 0 && !scoped.some(function (pf) {
      return pf && pf.state === 'supported' && pf.scope === ('host:' + target) && /^(?:credential\.validated|(?:smb|ldap|winrm|rdp|ssh)\.authenticated|access\.(?:admin|system|root))$/.test(pf.kind);
    }))));
    var isUnverifiedPlaintextOnly = !!(c && (c.password || c.nthash) && scoped.some(function (pf) {
      return pf && pf.state === 'supported' && pf.kind === 'credential.plaintext' && pf.value
        && (pf.value.requires_validation || pf.value.unverified_script_arg || pf.value.unverified)
        && (!pf.value.user || lower(pf.value.user) === lower(c.user))
        && (!pf.value.password || String(pf.value.password) === String(c.password || ''));
    }) && !scoped.some(function (pf) {
      return pf && pf.state === 'supported' && (pf.kind === 'credential.available' || pf.kind === 'credential.validated')
        && (!pf.value || !pf.value.user || lower(pf.value.user) === lower(c.user));
    }));
    if (c && (c.password || c.nthash) && !isUnverifiedPlaintextOnly && !scoped.some(function (f) { return f.state === 'supported' && f.kind === 'credential.available'; }) && O.facts) scoped.push(O.facts.makeFact({kind:'credential.available',scope:'host:' + target,state:'supported',created_at:1,value:{user:c.user,domain:c.domain,password:c.password,nthash:c.nthash,credentialId:c.id,targetBinding:c.targetBinding,accountType:c.accountType,originHost:c.originHost || '',reuseFrom:isUnvalCrossHost ? (c.originHost || c.reuseFrom || '') : '',unvalidatedOnTarget:isUnvalCrossHost,selectedMaterial:true,speculativeCrossDomainReuse:isSpecCrossReuse}}));
    projection = frame.projections[projectionKey] = O.facts ? new O.facts.FactSet(scoped) : {facts:scoped};
    Object.defineProperty(projection, '_projBase', { value: projection, configurable: true });
    }
    ['username','user','ssh_user','password','nthash','credentialId','authRealm','auth_realm','accountType'].forEach(function (k) { delete p[k]; });
    p.target = target; p.domain = domain; p.target_domain = domain; p.authRealm = realm; p.auth_realm = realm;
    if (c) { p.username = c.user; p.user = c.user; p.password = c.password; p.nthash = c.nthash; p.credentialId = c.id; p.accountType = c.accountType || ''; }
    var resolvedSshKeyUser = '';
    var sshKeyFacts = scoped.filter(function (f) {
      if (!f || f.state !== 'supported') return false;
      if (/^(?:loot\.ssh_key|credential\.ssh_key|ssh\.private_key)$/.test(f.kind)) return true;
      return f.kind === 'credential.certificate' && f.value && (f.value.kind === 'private_key' || f.value.ssh_key_path || f.value.sshKeyPath || f.value.keyPath || f.value.key_path || f.value.keyfile);
    });
    if (sshKeyFacts.length) {
      var nativeSshKeys = sshKeyFacts.filter(function (f) { return !f.value || (!f.value.unvalidatedOnTarget && !f.value.reuseHypothesis); });
      var keyPool = nativeSshKeys.length ? nativeSshKeys : sshKeyFacts;
      for (var ski = 0; ski < keyPool.length && !resolvedSshKeyUser; ski++) {
        resolvedSshKeyUser = inferSshKeyUser(scoped, keyPool[ski].value);
      }
      if (resolvedSshKeyUser) {
        p.ssh_user = resolvedSshKeyUser;
        if (!c || opts.actionId === 'ssh-key-login' || opts.actionId === 'ssh-key-troubleshoot') {
          p.username = resolvedSshKeyUser;
          p.user = resolvedSshKeyUser;
        }
      }
    }
    if (source !== 'explicit' && (!svc || svc === 'ssh')) {
      for (var sai = 0; sai < scoped.length; sai++) {
        var saf = scoped[sai];
        if (!saf || saf.state !== 'supported' || saf.kind !== 'ssh.authenticated' || saf.scope !== ('host:' + target) || !saf.value) continue;
        var sshAuthUser = clean(saf.value.user || saf.value.username || saf.value.principal);
        if (sshAuthUser && (!c || !c.password && !c.nthash || (!saf.value.password && !saf.value.nthash && (!p.user || svc === 'ssh')))) {
          var cMatchedSsh = c && lower(c.user) === lower(sshAuthUser);
          if (!c || (svc === 'ssh' && !cMatchedSsh && !saf.value.password && !saf.value.nthash)) {
            p.username = sshAuthUser; p.user = sshAuthUser;
            if (!p.ssh_user) p.ssh_user = sshAuthUser;
            break;
          } else if (!p.user) {
            p.username = sshAuthUser; p.user = sshAuthUser;
            if (!p.ssh_user) p.ssh_user = sshAuthUser;
            break;
          }
        }
      }
    }
    // The projection is already deduplicated. Give each action its own context
    // and array without rebuilding the ledger with quadratic FactSet.add calls.
    var view = Object.create(projection); view.facts = projection.facts.slice(); view.state_changed = [];
    if (locus === 'overview' && !svc && !frame.overviewFacts) frame.overviewFacts = view;
    var result = { target:target,targetDomain:domain,authRealm:realm,principal:principal,credentialId:c ? c.id : null,credentialFingerprint:c ? c.credentialFingerprint : '',credential:c,
      service:svc,locus:locus,facts:view,allScopedFacts:frame.scoped,params:p,engagement:eng,_frame:frame,
      selectionSource:source,conflicts:conflicts,unresolved:unresolved,actionId:opts.actionId || '' };
    result.attemptKey = JSON.stringify([target,result.credentialId,svc,result.locus,result.actionId]);
    Object.defineProperty(result.facts, '_resolvedContext', {value:result});
    result.facts.context = snapshot(result);
    result.facts.forAction = function (action, command) {
      var commands = action.commands || [], cmd = command || commands[0] || {};
      var actionLocus = commands.length && O.pack && O.pack.commandExecutionLocus
        ? O.pack.commandExecutionLocus(cmd) : action.locus === 'F' || action.locus === 'I' ? 'onhost' : 'remote';
      var commandText = cmd.web || cmd.run || action.command || '';
      var isLocalAuth = /(?:^|\s)--local-auth\b/i.test(commandText) ? 'local' : '';
      var isAclAction = action.id === 'bloodyad-acl' || action.id === 'ad-acl-abuse' || action.id === 'shadow-credentials' || action.id === 'delegation-abuse';
      var isPinnedOrExplicit = result.selectionSource === 'session-pin' || result.selectionSource === 'explicit';
      var hasManualCred = false;
      if (eng && target) {
        if (frame._manualSelId === undefined) frame._manualSelId = (shape(eng).manualByTarget && shape(eng).manualByTarget[target]) || '';
        hasManualCred = !!frame._manualSelId;
      }
      var passForActCred = (result.credentialId !== null && (
        action.id === 'validate-credential'
          ? isPinnedOrExplicit
          : (isAclAction ? (isPinnedOrExplicit || hasManualCred) : true)
      )) || result.selectionSource === 'explicit';
      var key = JSON.stringify([action.id, actionLocus, serviceOf(commandText), isLocalAuth, passForActCred ? (result.credentialId || '') : 'auto']);
      if (!frame.contexts[key]) {
        var forActOpts = {engagement:eng,target:target,facts:allFacts,params:p,locus:actionLocus,
          command:commandText,actionId:action.id,_frame:frame};
        if (passForActCred) {
          forActOpts.credentialId = result.credentialId;
        }
        frame.contexts[key] = resolve(forActOpts).facts;
      }
      return frame.contexts[key];
    };
    result.facts.forActionContexts = function (action) {
      var seen = Object.create(null), candidates = [];
      ((action.commands && action.commands.length) ? action.commands : [null]).forEach(function (cmd) {
        var candidate = result.facts.forAction(action, cmd), key = candidate.context.attemptKey;
        if (!seen[key]) { seen[key] = true; candidates.push(candidate); }
      });
      return candidates;
    };
    result.facts.applicableCommands = function (action) {
      var applicable = [];
      ((action && action.commands) || []).forEach(function (cmd, index) {
        var commandFacts = result.facts.forAction(action, cmd);
        var isElig = (!action.eligible || action.eligible(commandFacts))
          && (!O.pack || !O.pack.commandIsEligible || O.pack.commandIsEligible(cmd, commandFacts, action))
          && (!O.command || !O.command.commandPortFeasible || O.command.commandPortFeasible(cmd, commandFacts).feasible !== false);
        if (isElig) applicable.push({ cmd: cmd, index: index });
      });
      return applicable;
    };
    var pivotActivatedAt = 0;
    var scopedHasOpenPorts = false;
    for (var pvi = 0; pvi < frame.scoped.length; pvi++) {
      var pvf = frame.scoped[pvi];
      if (!pvf || pvf.state !== 'supported') continue;
      if (pvf.scope === ('host:' + target) && (pvf.kind === 'ports.open' || /^port:\d+$/.test(pvf.kind))) {
        scopedHasOpenPorts = true;
      }
      if ((pvf.source === 'pivot-projection' && (pvf.kind === 'pivot.active' || pvf.kind === 'tunnel.route' || pvf.kind === 'tunnel.socks'))
        || (pvf.kind === 'tunnel.reachable_via_pivot' && pvf.value && pvf.value.active === true)) {
        var pvTs = Number(pvf.created_at || 0);
        if (pvTs <= 1 && pvf.value && pvf.value.pivotHost) {
          var pivScope = 'host:' + pvf.value.pivotHost;
          var allList = list(allFacts);
          for (var pai = 0; pai < allList.length; pai++) {
            var paf = allList[pai];
            if (paf && paf.state === 'supported' && paf.scope === pivScope && /^(?:pivot\.active|tunnel\.(?:route|socks|established|dns))$/.test(paf.kind) && Number(paf.created_at || 0) > 0) {
              if (pvTs <= 1 || Number(paf.created_at) < pvTs) pvTs = Number(paf.created_at);
            }
          }
        }
        if (pvTs > 0 && (!pivotActivatedAt || pvTs < pivotActivatedAt)) pivotActivatedAt = pvTs;
      }
    }
    var degNmapFact = (result.facts.values ? result.facts.values('scan.nmap.degraded')[0] : null) || null;
    var degQuickRecovered = !!(degNmapFact && degNmapFact.quickRecovered);
    var degNmapAt = (degNmapFact && Number(degNmapFact.degradedAt || 0)) || 0;
    var degActIdx = -1;
    if (degNmapFact && eng && Array.isArray(eng.activities) && eng.activities.length) {
      for (var dai = 0; dai < eng.activities.length; dai++) {
        var da = eng.activities[dai];
        if (!da) continue;
        var daTgt = da.target || (/^host:/.test(da.scope || '') ? da.scope.slice(5) : '');
        var daOut = String(da.output || da.stdout || '');
        var daCmd = String(da.command || da.dispatch || '');
        if (target && daTgt && daTgt !== target && daOut.indexOf(target) < 0 && daCmd.indexOf(target) < 0) continue;
        var isExplicitDeg = Array.isArray(da.produced) && da.produced.indexOf('scan.nmap.degraded') >= 0;
        if (isExplicitDeg) { degActIdx = dai; break; }
        if (degNmapFact.reason === 'omitted-with-open-flag' && /\bnmap\b/i.test(daCmd) && /(?:^|\s)--open\b/i.test(daCmd) && target && daCmd.indexOf(target) >= 0 && daOut.indexOf(target) < 0) {
          degActIdx = dai;
          break;
        }
        if (/\bnmap\b/i.test(daCmd) && /(?:^|\s)-s[A-Za-z]*[VvCc]|\s-A\b/i.test(daCmd) && target && daOut.indexOf(target) >= 0) {
          var dChunks = daOut.split(/(?=^\s*Nmap scan report for\s+)/im);
          var matchedZeroChunk = dChunks.some(function (dc) {
            return dc.indexOf(target) >= 0 && !/^[ \t]*\d{1,5}\/(?:tcp|udp)[ \t]+open(?:\|\S+)?\b/im.test(dc);
          });
          if (matchedZeroChunk) { degActIdx = dai; break; }
        }
      }
    }
    function _isPreDegradedNmapActivity(actIdStr, actPos, actObj) {
      if (!degNmapFact) return false;
      if (!(actIdStr === 'nmap-version-scripts' || (actIdStr === 'nmap-fast-open-ports' && !degQuickRecovered))) return false;
      if (degActIdx >= 0 && actPos >= 0) return actPos >= degActIdx;
      var ats = Number((actObj && (actObj.at || actObj.created_at)) || 0);
      if (degNmapAt > 0 && ats > 0) return ats <= degNmapAt;
      return true;
    }
    function _privEpochKey(e, ignoreCredList) {
      if (!e) return '';
      var s = String(e).replace(/(?:^|\|)h:[^|]*/g, '');
      if (ignoreCredList) s = s.replace(/(?:^|\|)cred:[^|]*/g, '');
      return s.replace(/^\|+|\|+$/g, '') || 'anon';
    }
    function _bloodyadTestedUsersFromCmd(actCmd, actCtx) {
      var tested = Object.create(null);
      var cmdStr = String(actCmd || '');
      if (/\bfor\s+__c\s+in\b/.test(cmdStr)) {
        var head = cmdStr.split(/;\s*do\b/)[0];
        var inPos = head.indexOf(' in ');
        var listPart = inPos >= 0 ? head.slice(inPos + 4) : head;
        var reTok = /'([^']*)'|"([^"]*)"|(\S+)/g, tm;
        while ((tm = reTok.exec(listPart)) !== null) {
          var raw = tm[1] || tm[2] || tm[3] || '';
          if (raw.indexOf(':::') < 0) continue;
          var u = raw.split(':::')[0].trim().replace(/^.*\\/, '').split('@')[0].toLowerCase();
          if (u) tested[u] = 1;
        }
      }
      var uFlagRe = /(?:^|\s)(?:-u|--user)\s+(?:'([^']+)'|"([^"]+)"|(\S+))/gi, um;
      while ((um = uFlagRe.exec(cmdStr)) !== null) {
        var uf = (um[1] || um[2] || um[3] || '').trim().replace(/^.*\\/, '').split('@')[0].toLowerCase();
        if (uf && uf !== '$u' && uf !== '${u}') tested[uf] = 1;
      }
      if (actCtx && actCtx.principal) {
        var pu = String(actCtx.principal).trim().replace(/^.*\\/, '').split('@')[0].toLowerCase();
        if (pu) tested[pu] = 1;
      }
      return tested;
    }
    function _hasUntestedValidatedDomainUserForBloodyAd(testedUsers, curCtx) {
      if (!eng) return false;
      var domHint = lower((curCtx && (curCtx.targetDomain || curCtx.authRealm)) || (p && p.domain) || '');
      if (!domHint && Array.isArray(frame.scoped)) {
        for (var di = 0; di < frame.scoped.length; di++) {
          var df = frame.scoped[di];
          if (df && df.state === 'supported' && df.kind === 'ad.domain_known' && df.value) {
            domHint = lower(df.value.domain || df.value.name);
            if (domHint) break;
          }
        }
      }
      var allPool = Array.isArray(eng.facts) ? eng.facts : (Array.isArray(frame.scoped) ? frame.scoped : []);
      var validatedUsers = Object.create(null), strongValUsers = Object.create(null), refuteIdxUsers = Object.create(null);
      var domShort = domHint ? domHint.split('.')[0] : '';
      for (var vi = 0; vi < allPool.length; vi++) {
        var vf = allPool[vi];
        if (!vf || !vf.value) continue;
        var vv = vf.value;
        if (vv.localAuth || vv.local || vv.accountType === 'local') continue;
        var vDom = lower(vv.domain || vv.realm || '');
        if (!vDom && /^domain:/i.test(vf.scope || '')) vDom = lower(vf.scope.slice(7));
        if (domHint && vDom && vDom !== domHint && vDom.split('.')[0] !== domShort) continue;
        var vu = String(vv.user || vv.username || vv.principal || '').trim().replace(/^.*[\\/]/, '').split('@')[0].toLowerCase();
        if (!vu || vu === 'guest' || vu === 'krbtgt') continue;
        if (vf.state === 'refuted' && vf.kind === 'credential.validation' && /^(?:smb|winrm|ldap|kerberos|rdp)$/.test(lower(vv.service || ''))) {
          if (vDom || (target && vf.scope === ('host:' + target))) {
            refuteIdxUsers[vu] = vi;
          }
          continue;
        }
        if (vf.state !== 'supported') continue;
        if (!/^(?:credential\.validated|(?:smb|winrm|ldap|kerberos|rdp|mssql)\.authenticated)$/.test(vf.kind || '')) continue;
        if ((lower(vv.service || '') === 'mssql' || vf.kind === 'mssql.authenticated') && !vDom) continue;
        if (!vDom && vf.scope && /^host:/i.test(vf.scope) && target && vf.scope !== ('host:' + target)) continue;
        validatedUsers[vu] = vi;
        if (!(vv.proof === 'interactive-prompt' && vv.association === 'attempt')) {
          strongValUsers[vu] = vi;
        }
      }
      var allCreds = frame.registry || credentials(eng) || [];
      for (var ci = 0; ci < allCreds.length; ci++) {
        var cr = allCreds[ci];
        if (!cr || !cr.user || (!cr.password && !cr.nthash)) continue;
        if (cr.accountType === 'local' || cr.localAuth || cr.method === 'sam-dump') continue;
        var cu = String(cr.user).trim().replace(/^.*[\\/]/, '').split('@')[0].toLowerCase();
        if (!cu || cu === 'guest' || cu === 'krbtgt') continue;
        var vIdx = cr.inferredDomain ? (strongValUsers[cu] != null ? strongValUsers[cu] : -1) : (validatedUsers[cu] != null ? validatedUsers[cu] : -1);
        var rIdx = refuteIdxUsers[cu] != null ? refuteIdxUsers[cu] : -1;
        if (vIdx < 0 || rIdx > vIdx) continue;
        var cDom = lower(cr.domain || '');
        if (domHint && cDom && cDom !== domHint && cDom.split('.')[0] !== domShort) continue;
        if (!cDom && !domHint) continue;
        if (!testedUsers[cu]) return true;
      }
      return false;
    }
    function _actionDryState(action, curCtx, epoch, cleanOnly) {
      var acts = (eng && eng.activities) || [];
      if (!action || !acts.length || action.id === 'nmap-vuln-scripts') return { retireAll: false, hasNegativeProbe: false };
      if (action.id === 'linux-enum' || action.id === 'windows-enum') return { retireAll: false, hasNegativeProbe: false };
      if ((action.id === 'bloodyad-acl' || action.id === 'ad-acl-abuse')
          && result.facts.has && (result.facts.has('ad.acl_lead') || result.facts.has('ad.control_paths'))) {
        return { retireAll: false, hasNegativeProbe: false };
      }
      var privEp = _privEpochKey(epoch);
      var isFlagHunt = !!(O.pack && O.pack.isFlagHuntAction && O.pack.isFlagHuntAction(action));
      var FLAG_SEARCH_CMD_RE = /local\.txt|user\.txt|proof\.txt|root\.txt|\*local\*|\*user\*|\*proof\*|\*root\*|--spider|get-childitem|\bgci\b|dir\s+\/b|find\s+\//i;
      var retireAll = false, hasNegativeProbe = false;
      for (var ai = 0; ai < acts.length; ai++) {
        var act = acts[ai];
        if (!act || (act.action_id || act.actionId) !== action.id) continue;
        if (_isPreDegradedNmapActivity(action.id, ai, act)) continue;
        var actTarget = act.target || (/^host:/.test(act.scope || '') ? act.scope.slice(5) : '');
        if (target && actTarget && actTarget !== target) continue;
        if (pivotActivatedAt > 0 && !scopedHasOpenPorts) {
          var dryTs = Number(act.at || act.created_at || 0);
          if (dryTs > 0 && dryTs < pivotActivatedAt) continue;
        }
        var prevCtx = act.context || (act.outcome && act.outcome.context);
        if (curCtx && prevCtx) {
          var prevCredNull = !(prevCtx.credentialId || null);
          var curCredNull = !(curCtx.credentialId || null);
          var actLoopCmd = String(act.command || act.dispatch || '');
          var curU = String((curCtx.credential && (curCtx.credential.user || curCtx.credential.username)) || curCtx.principal || '').trim().replace(/^.*\\/, '').split('@')[0].toLowerCase();
          var prevU = String(prevCtx.principal || '').trim().replace(/^.*\\/, '').split('@')[0].toLowerCase();
          var loopCovers = prevCredNull && curU && /\bfor\s+__c\s+in\b/.test(actLoopCmd)
            && (actLoopCmd.split(/;\s*do\b/)[0].toLowerCase().indexOf("'" + curU + ':') >= 0
              || actLoopCmd.split(/;\s*do\b/)[0].toLowerCase().indexOf('"' + curU + ':') >= 0);
          if ((prevCtx.credentialId || null) !== (curCtx.credentialId || null)) {
            if (!loopCovers) continue;
          } else if (prevCredNull && curCredNull && !loopCovers && curU && prevU && curU !== prevU) {
            continue;
          }
        }
        var hasCtxMatch = !!(curCtx && prevCtx);
        if (privEp && act.epoch && _privEpochKey(act.epoch, hasCtxMatch) !== _privEpochKey(epoch, hasCtxMatch)) continue;
        var hasGroupJoined = !!(result.facts.has && result.facts.has('ad.group_joined'));
        var hasActiveBlocker = Array.isArray(act.blockers) && act.blockers.length && result.facts.has
          && act.blockers.some(function (b) {
            if (b === 'blocker.acl_reauth' && !hasGroupJoined) return false;
            if (b === 'blocker.access_denied' && act.outcome && (act.outcome.retireMove === true || (act.outcome.retireCommand && action && !action.credential_probe && !/^(?:bloodyad-acl|ad-acl-abuse)$/.test(action.id)))) return false;
            return result.facts.has(b);
          });
        var isFlagSearchAttempt = isFlagHunt && FLAG_SEARCH_CMD_RE.test(String(act.command || act.dispatch || ''));
        var hasProdList = Array.isArray(act.produced) && act.produced.length > 0;
        var isProductive = isFlagSearchAttempt
          ? (Array.isArray(act.produced) && act.produced.some(function (k) { return /^objective\./.test(String(k || '')); }))
          : (hasProdList
            ? act.produced.some(function (k) { return k && !/^(?:blocker\.|credential\.validation$)/.test(k); })
            : (typeof act.addedCount === 'number' && act.addedCount > 0));
        var ao = act.outcome;
        var isFlagPrivBlockedAct = !!(isFlagHunt && ao && ao.kind === 'authorization-denied'
          && !(result.facts && result.facts.has && (result.facts.has('access.root') || result.facts.has('access.admin') || result.facts.has('access.system') || result.facts.has('objective.local_flag'))));
        if (!hasActiveBlocker && ao && ao.conclusive && ao.retireCommand && ao.retireMove === true
            && !isFlagPrivBlockedAct
            && !(cleanOnly && (ao.kind === 'rejected' || (ao.kind === 'authorization-denied' && ao.retireMove !== true)))) {
          if (action.id === 'bloodyad-acl' && _hasUntestedValidatedDomainUserForBloodyAd(_bloodyadTestedUsersFromCmd(act.command || act.dispatch, prevCtx), curCtx)) {
            continue;
          }
          retireAll = true;
          hasNegativeProbe = true;
          break;
        }
        if (hasActiveBlocker || isProductive) break;
        if (!ao || !ao.conclusive || !ao.retireCommand) continue;
        if (cleanOnly && (ao.kind === 'rejected' || ao.kind === 'authorization-denied') && ao.retireMove !== true) continue;
        if (!isFlagPrivBlockedAct && (ao.retireMove === true || (ao.kind === 'completed-negative' && !clean(act.command)))) {
          if (action.id === 'bloodyad-acl' && _hasUntestedValidatedDomainUserForBloodyAd(_bloodyadTestedUsersFromCmd(act.command || act.dispatch, prevCtx), curCtx)) {
            continue;
          }
          retireAll = true;
          hasNegativeProbe = true;
          break;
        }
        if (ao.kind === 'completed-negative' || (ao.kind === 'authorization-denied' && (action.id === 'bloodyad-acl' || action.id === 'ad-acl-abuse') && !hasGroupJoined)) {
          hasNegativeProbe = true;
        }
      }
      return { retireAll: retireAll, hasNegativeProbe: hasNegativeProbe };
    }
    function _isSubCmdTokenBlocked(filledObj) {
      if (!filledObj || filledObj.blocked) return true;
      if (O.command.unfilledTokens && O.command.EARNED_TOKENS) {
        var un = O.command.unfilledTokens(filledObj.filled || '');
        for (var ui = 0; ui < un.length; ui++) {
          if (O.command.EARNED_TOKENS[un[ui]]) return true;
        }
      }
      return false;
    }
    function _checkCompleted(action, cmd, index, cleanOnly) {
      if (!eng || !O.command || !O.command.commandTriedInEpoch || !O.command.fillCommand) return false;
      var isDegResetAction = !!(degNmapFact && action && (action.id === 'nmap-version-scripts' || (action.id === 'nmap-fast-open-ports' && !degQuickRecovered)));
      var cacheKey = (cleanOnly ? '__clean:' : '__all:') + (target || '') + ':' + pivotActivatedAt + ':' + (scopedHasOpenPorts ? 1 : 0) + ':' + (isDegResetAction ? ('deg:' + degActIdx + ':' + degQuickRecovered) : '0') + ':' + (eng.activities ? eng.activities.length : 0);
      var attempts = frame.attempts[cacheKey];
      if (!attempts) attempts = frame.attempts[cacheKey] = (eng.activities || []).filter(function (activity, actIdx) {
        if (!activity) return false;
        if (isDegResetAction && _isPreDegradedNmapActivity(action.id, actIdx, activity)) return false;
        if (target) {
          var actTgt = activity.target || (/^host:/.test(activity.scope || '') ? activity.scope.slice(5) : '');
          if (actTgt && actTgt !== target) return false;
        }
        if (pivotActivatedAt > 0 && !scopedHasOpenPorts) {
          var actTs = Number(activity.at || activity.created_at || 0);
          if (actTs > 0 && actTs < pivotActivatedAt) return false;
        }
        var o = activity.outcome;
        if (o && !o.retireCommand && o.kind === 'success' && /(?:^|\s)--host\b/i.test(activity.command || '') && O.outcomes && O.outcomes.completion) {
          var compMap = frame._compByAct || (frame._compByAct = new WeakMap());
          var comp = compMap.get(activity);
          if (comp === undefined) {
            comp = O.outcomes.completion(activity.stdout || '', activity.command);
            compMap.set(activity, comp || null);
          }
          if (comp && comp.complete) { o.conclusive = true; o.retireCommand = true; }
        }
        if (!o || !o.conclusive || !o.retireCommand) return false;
        if (cleanOnly && (o.kind === 'rejected' || (o.kind === 'authorization-denied' && o.retireMove !== true))) return false;
        return true;
      });
      if (!attempts.length) return false;
      var memoMap = frame.completedMemo || (frame.completedMemo = Object.create(null));
      var memoKey = action.id + ':' + index + ':' + ((cmd && (cmd.web || cmd.run)) || '') + ':' + (cleanOnly ? 1 : 0) + ':' + (result.credentialId || '') + ':' + attempts.length;
      if (memoMap[memoKey] !== undefined) return memoMap[memoKey];
      if (!attempts._fastIdx) {
        var byId = Object.create(null), hayParts = [];
        for (var fi = 0; fi < attempts.length; fi++) {
          var fa = attempts[fi];
          if (!fa) continue;
          var fid = fa.action_id || fa.actionId || '';
          if (fid) byId[fid] = 1;
          hayParts.push(fa.command || '', fa.dispatch || '', Array.isArray(fa.sequenceCommands) ? fa.sequenceCommands.join('\n') : '');
        }
        attempts._fastIdx = { byId: byId, hay: hayParts.join('\n').toLowerCase() };
      }
      if (!frame._allActIds) {
        var allIds = Object.create(null);
        var eActs = eng.activities || [];
        for (var eai = 0; eai < eActs.length; eai++) {
          var eAid = eActs[eai] && (eActs[eai].action_id || eActs[eai].actionId);
          if (eAid) allIds[eAid] = 1;
        }
        frame._allActIds = allIds;
      }
      if (!attempts._fastIdx.byId[action.id] && !frame._allActIds[action.id]
          && action.id !== 'flag-hunt-windows' && action.id !== 'flag-hunt-linux' && action.id !== 'kerberoast') {
        var rawRun0 = String((cmd && (cmd.web || cmd.run)) || action.command || '').trim();
        var binM0 = /^(?:sudo\s+)?(\S+)/.exec(rawRun0);
        var bin0 = binM0 ? binM0[1].replace(/^.*[\\/]/, '').toLowerCase().replace(/\.(py|exe)$/, '') : '';
        if (bin0.indexOf('impacket-') === 0) bin0 = bin0.slice(9);
        if (bin0 && bin0.length >= 2 && !/^(?:for|while|if|echo|sudo|bash|sh|python|python3|powershell|pwsh|cmd|env|nxc|netexec|crackmapexec|cme|curl|wget)$/.test(bin0)
            && bin0.indexOf('{{') < 0 && attempts._fastIdx.hay.indexOf(bin0) < 0) {
          memoMap[memoKey] = false;
          return false;
        }
      }
      var commandFacts = result.facts.forAction(action, cmd);
      var filled = O.command.fillCommand(action, commandFacts, { params:p, target:target }, index);
      var epoch = result._epoch !== undefined ? result._epoch : (result._epoch = (O.pack && O.pack.accessEpoch ? O.pack.accessEpoch(result.facts) : ''));
      if (O.command.commandTriedInEpoch(action, cmd, filled.blocked ? '' : filled.filled, attempts, epoch, target, commandFacts._resolvedContext)) {
        memoMap[memoKey] = true;
        return true;
      }
      var dryState = _actionDryState(action, commandFacts._resolvedContext, epoch, cleanOnly);
      if (dryState.retireAll) {
        memoMap[memoKey] = true;
        return true;
      }
      if (dryState.hasNegativeProbe && _isSubCmdTokenBlocked(filled)) {
        var appList = result.facts.applicableCommands(action);
        var anyRunnableTried = false;
        for (var ai = 0; ai < appList.length; ai++) {
          var entry = appList[ai];
          var subFacts = result.facts.forAction(action, entry.cmd);
          var subFilled = O.command.fillCommand(action, subFacts, { params:p, target:target }, entry.index);
          if (_isSubCmdTokenBlocked(subFilled)) continue;
          if (!O.command.commandTriedInEpoch(action, entry.cmd, subFilled.filled, attempts, epoch, target, subFacts._resolvedContext)) {
            memoMap[memoKey] = false;
            return false;
          }
          anyRunnableTried = true;
        }
        memoMap[memoKey] = anyRunnableTried;
        return anyRunnableTried;
      }
      memoMap[memoKey] = false;
      return false;
    }
    result.facts.commandCompleted = function (action, cmd, index) {
      return _checkCompleted(action, cmd, index, false);
    };
    result.facts.commandCompletedClean = function (action, cmd, index) {
      return _checkCompleted(action, cmd, index, true);
    };
    return result;
  }
  function snapshot(c) {
    if (!c) return null;
    return {target:c.target || '',targetDomain:c.targetDomain || '',authRealm:c.authRealm || '',principal:c.principal || '',credentialId:c.credentialId || null,credentialFingerprint:c.credentialFingerprint || '',
      service:c.service || '',locus:c.locus || 'remote',actionId:c.actionId || '',attemptKey:c.attemptKey || '',selectionSource:c.selectionSource || '',
      conflicts:(c.conflicts || []).slice(),unresolved:(c.unresolved || []).slice()};
  }
  function ntHashFromCleartext(s) {
    return (O.facts && typeof O.facts.ntHashFromCleartext === 'function') ? O.facts.ntHashFromCleartext(s) : '';
  }
  function normNtHash(s) {
    return (O.facts && typeof O.facts.normNtHash === 'function') ? O.facts.normNtHash(s) : '';
  }
  function effectiveNtHash(cred) {
    return (O.facts && typeof O.facts.effectiveNtHash === 'function') ? O.facts.effectiveNtHash(cred) : '';
  }
  O.context = {resolve:resolve,snapshot:snapshot,credentials:credentials,normalize:normalize,select:select,setPin:setPin,pin:pin,
    selectedId:selectedId,manualSelectedId:manualSelectedId,bestHostCredentialId:bestHostCredentialId,applySelection:applySelection,beforeUpdate:beforeUpdate,reconcile:reconcile,serviceOf:serviceOf,material:material,
    ntHashFromCleartext:ntHashFromCleartext,normNtHash:normNtHash,effectiveNtHash:effectiveNtHash};
})(typeof globalThis !== 'undefined' ? globalThis : this);
