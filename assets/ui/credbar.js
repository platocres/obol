/*!
 * obol ui - credbar.js - the credential switcher.
 * Collects every credential the engagement has picked up (logged in engagement.credentials +
 * proven in facts) and surfaces them as an always-visible sidebar bar. Activating one fills the
 * engagement params (user / secret / domain), which is what the command templater reads - so a
 * single click re-populates every command preview across the console with that identity.
 * The full cred×host reuse matrix (routes/creds.js) shares this module's gather().
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};
  var U = OBOL.util;
  function esc(s) { return U.esc(s); }

  // Identity key for dedupe + active-match: who + which secret.
  function keyOf(c) {
    if (c.id && OBOL.context) return c.id;
    return String(c.user || '').toLowerCase() + '|' + String(c.domain || '').toLowerCase()
      + '|' + (c.secret || c.nthash || '');
  }

  function normType(raw, nthash, secret) {
    if (nthash && !secret) return 'NT';
    var u = String(raw || '').toUpperCase();
    if (u === 'NT' || u === 'NTHASH') return 'NT';
    if (u === 'PW' || u === 'PASSWORD') return 'PW';
    if (u === 'OT' || u === 'OTHER') return 'OT';
    return nthash ? 'NT' : (secret ? 'PW' : '?');
  }

  function _isVaultUnlockCred(c) {
    if (!c) return false;
    var u = normUser(c.user || c.username || c.principal || '');
    if (/^(?:dpapi_(?:machinekey|userkey)|nl\$km|keepass_master|cloudbase-init)$/i.test(u)) return true;
    return !!(c.vaultUnlockOnly || c.secretPurpose === 'vault_unlock' || c.secret_purpose === 'vault_unlock'
      || c.kind === 'keepass_master' || c.method === 'keepass' || c.via === 'keepass'
      || c.hash_type === 'keepass' || c.hash_type === 'archive');
  }

  // Gather deduped credentials from the engagement ledger + proven facts.
  function gather(eng, fs) {
    eng = eng || (OBOL.store && OBOL.store.active());
    if (OBOL.context) return OBOL.context.credentials(eng);
    fs = fs || (OBOL.store && OBOL.store.factSet());
    var out = [], seen = {};
    function push(c) {
      var k = keyOf(c);
      if (!c.user) return;
      if (seen[k]) {
        if (c.source === 'proven') seen[k].source = 'proven';
        if (!seen[k].scope && c.scope) seen[k].scope = c.scope;
        return;
      }
      seen[k] = c;
      out.push(c);
    }
    ((eng && eng.credentials) || []).forEach(function (c) {
      var sec = c.secret || c.password || '';
      var nth = c.nthash || c.hash || '';
      push({ user: c.user || c.username || '', domain: c.domain || '', secret: sec,
        nthash: nth, type: normType(c.secretType, nth, sec),
        source: c.source || 'logged', scope: c.scope || '' });
    });
    ((fs && fs.facts) || []).forEach(function (f) {
      if (f.state !== 'supported') return;
      if (f.kind !== 'credential.available' && f.kind !== 'credential.plaintext') return;
      var v = f.value || {}; if (!v.user) return;
      var dom = v.domain || ((String(f.scope || '').indexOf('domain:') === 0 && f.scope !== 'domain:domain') ? f.scope.slice(7) : '');
      var sec = v.password || '';
      var nth = v.nthash || v.hash || '';
      push({ user: v.user, domain: dom, secret: sec, nthash: nth,
        type: normType(v.secretType, nth, sec), source: 'proven', scope: f.scope });
    });
    return out;
  }

  // The key of the credential currently filling commands (matches the engagement params).
  function activeKey(eng) {
    eng = eng || (OBOL.store && OBOL.store.active());
    if (OBOL.context && eng) return OBOL.context.selectedId(eng, (eng.params || {}).target) || '';
    var p = (eng && eng.params) || {};
    if (!p.username) return '';
    var exact = keyOf({ user: p.username, domain: p.domain, secret: p.password, nthash: p.nthash });
    var list = gather(eng);
    for (var i = 0; i < list.length; i++) {
      if (keyOf(list[i]) === exact) return exact;
    }
    if (p.domain) {
      var noDom = keyOf({ user: p.username, domain: '', secret: p.password, nthash: p.nthash });
      for (var j = 0; j < list.length; j++) {
        if (keyOf(list[j]) === noDom) return noDom;
      }
    }
    return exact;
  }

  // Add a manually-entered credential (a hash or any other secret) to the engagement ledger, so it
  // joins the switcher and can fill commands. Type: 'PW' password, 'NT' NT hash, 'OT' other secret.
  function add(c) {
    OBOL.store.update(function (eng) {
      eng.credentials = eng.credentials || [];
      var sec = c.type === 'NT' ? '' : (c.secret || '');
      var nth = c.type === 'NT' ? (c.secret || '') : '';
      var mat = (OBOL.context && OBOL.context.material)
        ? OBOL.context.material({ user: c.user, domain: c.domain || '', password: sec, nthash: nth, secretType: c.type })
        : null;
      eng.credentials.push({ id: mat ? mat.id : undefined, user: c.user, domain: c.domain || '', source: 'logged', secretType: c.type,
        secret: sec, nthash: nth });
    }, 'credentials');
  }

  // Remove a manually-added (logged) credential; proven-fact creds are managed via the Facts panel.
  function remove(cred) {
    if (!cred) return;
    var targetLegacyKey = String(cred.user || '').toLowerCase() + '|' + String(cred.domain || '').toLowerCase()
      + '|' + (cred.secret || cred.nthash || '');
    var targetId = cred.id || (OBOL.context && OBOL.context.material ? OBOL.context.material(cred, cred.scope).id : '');
    OBOL.store.update(function (eng) {
      eng.credentials = (eng.credentials || []).filter(function (c) {
        var cLegacyKey = String(c.user || c.username || '').toLowerCase() + '|' + String(c.domain || '').toLowerCase()
          + '|' + (c.secret || c.password || c.nthash || c.hash || '');
        var cId = c.id || (OBOL.context && OBOL.context.material ? OBOL.context.material(c, c.scope).id : '');
        if (targetId && cId && targetId === cId) return false;
        return cLegacyKey !== targetLegacyKey;
      });
      if (OBOL.context && targetId) {
        var activeTarget = String((eng.params && eng.params.target) || eng.activeTarget || '').trim();
        if (eng.contextSelections && eng.contextSelections.byTarget) {
          Object.keys(eng.contextSelections.byTarget).forEach(function (t) {
            if (eng.contextSelections.byTarget[t] === targetId) delete eng.contextSelections.byTarget[t];
          });
        }
        if (OBOL.context.pin && OBOL.context.pin(eng) === targetId && OBOL.context.setPin) {
          OBOL.context.setPin(eng, false);
        }
        if (activeTarget && OBOL.context.applySelection) {
          OBOL.context.applySelection(eng, activeTarget);
        }
      }
    }, 'credentials');
  }

  // Make this credential the active one: push it into params so every command re-fills.
  function activate(cred) {
    if (!cred) return;
    if (OBOL.context && OBOL.store.selectCredential) {
      OBOL.store.selectCredential(cred.id || OBOL.context.material(cred, cred.scope).id);
      if (OBOL.coach && OBOL.coach.selectValidation) OBOL.coach.selectValidation();
      if (OBOL.app && OBOL.app.renderSidebar) OBOL.app.renderSidebar();
      if (OBOL.router) OBOL.router.render();
      U.toast('Selected ' + (cred.domain ? cred.domain + '\\' : '') + cred.user + '; authentication remains evidence-specific');
      return;
    }
    var sec = cred.secret || cred.password || '';
    var nth = cred.nthash || cred.hash || '';
    OBOL.store.update(function (eng) {
      eng.params = eng.params || {};
      eng.params.username = cred.user || '';
      if (sec) { eng.params.password = sec; eng.params.nthash = ''; }
      else if (nth) { eng.params.nthash = nth; eng.params.password = ''; }
      else { eng.params.password = ''; eng.params.nthash = ''; }
      if (cred.domain) eng.params.domain = cred.domain;
    }, 'params');
    if (OBOL.app && OBOL.app.renderSidebar) OBOL.app.renderSidebar();
    if (OBOL.router) OBOL.router.render();
    U.toast('Using ' + (cred.domain ? cred.domain + '\\' : '') + cred.user);
  }

  function typeLabel(t) { return t === 'NT' ? 'nthash' : (t === 'PW' ? 'password' : (t === 'OT' ? 'secret' : 'no secret')); }
  function typeClass(t) { return t === 'NT' ? 'ct-nt' : (t === 'OT' ? 'ct-ot' : 'ct-pw'); }
  // Redaction is opt-in (the report's per-engagement Redact Secrets toggle). Off by default, so the
  // switcher shows the credential you actually recovered rather than dots.
  function redactOn() { try { return !!(OBOL.store.active().ui || {}).reportRedact; } catch (e) { return false; } }
  function maskSecret(c, redact) {
    var s = c.secret || c.nthash || '';
    if (!s) return '';
    if (redact) return (c.type === 'NT' || c.type === 'OT') ? (s.slice(0, 8) + (s.length > 8 ? '…' : '')) : '••••••••';
    // Not redacting: show the real secret. A long hash is truncated ONLY for the narrow sidebar -
    // never masked - with the full value in the row's title tooltip and the copy button.
    if ((c.type === 'NT' || c.type === 'OT') && s.length > 14) return s.slice(0, 14) + '…';
    return s.length > 20 ? (s.slice(0, 20) + '…') : s;
  }

  var addOpen = false;
  var _dismissedPendingKey = null;
  function clearNotice() {
    var eng = OBOL.store && OBOL.store.active && OBOL.store.active();
    if (eng && OBOL.context) {
      var target = (eng.params || {}).target;
      var ctx = target ? OBOL.store.resolvedContext({ target: target, locus: 'overview' }) : null;
      if (ctx && ctx.credentialId) _dismissedPendingKey = ctx.credentialId;
    }
    if (OBOL.store && typeof OBOL.store.update === 'function') {
      OBOL.store.update(function (e) {
        e.ui = e.ui || {};
        delete e.ui.credentialNotice;
      }, 'credential-notice-clear');
    }
  }
  function normUser(u) {
    return String(u || '').toLowerCase().replace(/^.*\\/, '').replace(/@.*$/, '').trim();
  }
  function sameCredSecret(a, b) {
    var aSec = String((a && (a.secret || a.password)) || '');
    var bSec = String((b && (b.secret || b.password)) || '');
    var aHash = String((a && (a.nthash || a.hash)) || '').toLowerCase();
    var bHash = String((b && (b.nthash || b.hash)) || '').toLowerCase();
    if (aSec && bSec) return aSec === bSec;
    if (aHash && bHash) return aHash === bHash;
    if ((aSec && bHash && !aHash && !bSec) || (aHash && bSec && !aSec && !bHash)) return false;
    return true;
  }
  function credIdsOf(cred) {
    var out = {};
    if (!cred) return out;
    if (cred.id) out[cred.id] = 1;
    if (Array.isArray(cred.altIds)) {
      for (var i = 0; i < cred.altIds.length; i++) {
        if (cred.altIds[i]) out[cred.altIds[i]] = 1;
      }
    }
    return out;
  }
  function credFpsOf(cred) {
    var out = {};
    if (!cred) return out;
    var fp = cred.credentialFingerprint || cred.fingerprint;
    if (fp) out[fp] = 1;
    if (Array.isArray(cred.altFingerprints)) {
      for (var i = 0; i < cred.altFingerprints.length; i++) {
        if (cred.altFingerprints[i]) out[cred.altFingerprints[i]] = 1;
      }
    }
    return out;
  }
  function credSecretFpOf(cred) {
    if (!cred) return '';
    if (cred.secretFingerprint) return String(cred.secretFingerprint);
    var raw = String((cred.secret || cred.password || cred.nthash || cred.hash) || '');
    if (raw && OBOL.facts && typeof OBOL.facts.fingerprint === 'function') {
      return OBOL.facts.fingerprint(raw);
    }
    return '';
  }
  function credMatchesObservation(cred, v) {
    if (!cred || !v) return false;
    var ids = credIdsOf(cred);
    if (v.credentialId && ids[v.credentialId]) return true;
    var fps = credFpsOf(cred);
    if (v.credentialFingerprint && fps[v.credentialFingerprint]) return true;
    var cUser = normUser(cred.user || cred.username || cred.principal);
    var vUser = normUser(v.user || v.username || v.principal || v.identity);
    if (!cUser || !vUser || cUser !== vUser) return false;
    if (v.secretFingerprint) {
      var cSecFp = credSecretFpOf(cred);
      if (cSecFp) return cSecFp === String(v.secretFingerprint);
    }
    if (v.credentialFingerprint && Object.keys(fps).length && !fps[v.credentialFingerprint]) return false;
    return sameCredSecret(cred, v);
  }
  function isCandidateValidatedOnTarget(eng, cred, target) {
    if (!cred || !target) return false;
    if (Array.isArray(cred.verified) && cred.verified.indexOf(target) >= 0) return true;
    var credIds = credIdsOf(cred);
    var credFps = credFpsOf(cred);
    var credUser = normUser(cred.user || cred.username || cred.principal);
    var rawCreds = (eng && eng.credentials) || [];
    for (var j = 0; j < rawCreds.length; j++) {
      var rc = rawCreds[j];
      if (!rc) continue;
      var rcUser = normUser(rc.user || rc.username);
      var rcFp = rc.credentialFingerprint || rc.fingerprint;
      var sameEntry = (rc.id && credIds[rc.id])
        || (rcFp && credFps[rcFp])
        || (credUser && rcUser === credUser && sameCredSecret(cred, rc));
      if (sameEntry && Array.isArray(rc.verified) && rc.verified.indexOf(target) >= 0) return true;
    }
    var authRe = /^(?:credential\.validated|(?:smb|ldap|winrm|ssh|rdp|mssql|ftp|wmi)\.authenticated|access\.(?:admin|system|root)|foothold\.(?:windows|linux))$/;
    var hostScope = 'host:' + target;
    var allFacts = (eng && eng.facts) || [];
    var verifiedIds = {};
    var verifiedUsers = [];
    for (var k = 0; k < allFacts.length; k++) {
      var f = allFacts[k];
      if (!f || f.state === 'refuted' || f.scope !== hostScope) continue;
      if (!authRe.test(String(f.kind || ''))) continue;
      var v = f.value || {};
      if (credMatchesObservation(cred, v)) return true;
      if (v.credentialId) verifiedIds[v.credentialId] = 1;
      var fUser = normUser(v.user || v.username || v.principal || v.identity);
      if (fUser) verifiedUsers.push({ user: fUser, val: v });
    }
    if (credUser && (Object.keys(verifiedIds).length || verifiedUsers.length)) {
      var gathered = gather(eng);
      for (var g = 0; g < gathered.length; g++) {
        var gc = gathered[g];
        if (!gc) continue;
        var gcIds = credIdsOf(gc);
        var gcVerified = Array.isArray(gc.verified) && gc.verified.indexOf(target) >= 0;
        if (!gcVerified) {
          for (var vid in verifiedIds) {
            if (gcIds[vid]) { gcVerified = true; break; }
          }
        }
        if (!gcVerified) continue;
        if (normUser(gc.user || gc.username || gc.principal) === credUser && sameCredSecret(cred, gc)) return true;
      }
    }
    return false;
  }
  function isCandidateTestedOnTarget(eng, cred, target) {
    if (!cred || !target) return false;
    if (isCandidateValidatedOnTarget(eng, cred, target)) return true;
    var hostScope = 'host:' + target;
    var allFacts = (eng && eng.facts) || [];
    var rejRe = /^(?:credential\.validation|credential\.authorization|blocker\.(?:logon_failure|account_restricted|password_change|lockout))$/;
    for (var i = 0; i < allFacts.length; i++) {
      var f = allFacts[i];
      if (!f || f.scope !== hostScope || !rejRe.test(String(f.kind || ''))) continue;
      var v = f.value || {};
      if (f.kind === 'credential.validation' && f.state !== 'refuted' && v.outcome !== 'rejected' && v.outcome !== 'accepted') continue;
      if (f.kind === 'credential.authorization' && v.outcome !== 'denied') continue;
      if (f.kind.indexOf('blocker.') === 0 && f.state === 'refuted') continue;
      if (credMatchesObservation(cred, v)) return true;
    }
    var ids = credIdsOf(cred);
    var cUserLow = normUser(cred.user || cred.username || cred.principal);
    var cSecLow = String((cred.secret || cred.password || cred.nthash || cred.hash) || '').toLowerCase();
    var acts = (eng && eng.activities) || [];
    for (var a = 0; a < acts.length; a++) {
      var act = acts[a];
      if (!act) continue;
      var aTgt = act.target || (/^host:/.test(act.scope || '') ? act.scope.slice(5) : '');
      var cmdStr = String(act.command || act.dispatch || '');
      var hitTgt = aTgt === target || (Array.isArray(act.targets) && act.targets.indexOf(target) >= 0) || (cmdStr.indexOf(target) >= 0);
      if (!hitTgt) continue;
      var sig = (act.outcome && act.outcome.signals) || {};
      if (sig.environment) continue;
      var isAuthAct = act.action_id === 'validate-credential' || !!sig.authentication || /\bn(?:xc|etexec)\s+(?:smb|winrm|ldap|rdp|mssql|ssh|wmi)\b/i.test(cmdStr);
      if (!isAuthAct) continue;
      var actCid = act.context && act.context.credentialId;
      if (actCid && ids[actCid]) return true;
      if (cUserLow && cSecLow && cmdStr.indexOf(target) >= 0) {
        var cmdLow = cmdStr.toLowerCase();
        if (cmdLow.indexOf(cUserLow) >= 0 && cmdLow.indexOf(cSecLow) >= 0) {
          var actIsLocal = /(?:^|\s)--local-auth\b/i.test(cmdLow);
          var credIsLocal = !!(cred.accountType === 'local' || cred.forHost);
          var credIsExplDom = !!(cred.domain && !cred.inferredDomain && cred.accountType !== 'local' && !cred.forHost);
          if (credIsLocal && !actIsLocal) continue;
          if (credIsExplDom && actIsLocal) continue;
          return true;
        }
      }
    }
    return false;
  }
  function isCredValidatedOnTarget(eng, ctx, target) {
    if (!ctx || !ctx.credential) return false;
    if (ctx.facts && typeof ctx.facts.has === 'function') {
      var kinds = ['credential.validated', 'smb.authenticated', 'ldap.authenticated', 'winrm.authenticated', 'ssh.authenticated', 'rdp.authenticated', 'mssql.authenticated', 'ftp.authenticated', 'wmi.authenticated'];
      for (var i = 0; i < kinds.length; i++) {
        if (ctx.facts.has(kinds[i])) return true;
      }
    }
    var cred = Object.assign({}, ctx.credential, ctx.credentialId ? { id: ctx.credentialId } : {});
    return isCandidateValidatedOnTarget(eng, cred, target);
  }
  function prompt(target, opts) {
    var eng = OBOL.store.active();
    if (!eng || !OBOL.context) return '';
    var suppressValidatePrompt = !!(opts && (opts.suppressValidatePrompt || opts.topActionId === 'validate-credential'));
    target = target || (eng.params || {}).target;
    if (!target) return '';
    var hostScopePrompt = 'host:' + target;
    var allFactsPrompt = (eng && eng.facts) || [];
    var hostAlreadyOwned = allFactsPrompt.some(function (f) {
      if (!f || f.state !== 'supported' || f.scope !== hostScopePrompt) return false;
      var fk = String(f.kind || '');
      if (/^(?:access\.(?:admin|system|root)|objective\.root_flag)$/.test(fk)) return true;
      return !!(f.value && f.value.admin === true && /^(?:credential\.validated|(?:smb|winrm|ldap|rdp|ssh|mssql|wmi)\.authenticated)$/.test(fk));
    });
    if (hostAlreadyOwned) {
      if (eng.ui && eng.ui.credentialNotice && eng.ui.credentialNotice.target === target) {
        delete eng.ui.credentialNotice;
      }
      return '';
    }
    var ctx = OBOL.store.resolvedContext({target:target,locus:'overview'});
    var ctxValid = !!(ctx.credential && isCredValidatedOnTarget(eng, ctx, target));
    var notice = (eng.ui || {}).credentialNotice || {};
    var ids = notice.target === target ? notice.ids || [] : [];
    var allCreds = gather(eng);
    var adminFactUsers = {};
    for (var afi = 0; afi < allFactsPrompt.length; afi++) {
      var af = allFactsPrompt[afi];
      if (!af || af.state !== 'supported' || af.scope !== hostScopePrompt) continue;
      if (!af.value || !af.value.admin) continue;
      var afu = normUser(af.value.user || af.value.username || af.value.principal || af.value.identity || '');
      if (afu) adminFactUsers[afu] = af.value;
    }
    var unvalidatedIds = ids.filter(function (id) {
      var cand = null;
      for (var ci = 0; ci < allCreds.length; ci++) {
        if (allCreds[ci] && allCreds[ci].id === id) { cand = allCreds[ci]; break; }
      }
      if (!cand) return false;
      var candUserNorm = normUser(cand.user || cand.principal);
      if (_isVaultUnlockCred(cand)) return false;
      if (candUserNorm && adminFactUsers[candUserNorm] && sameCredSecret(cand, adminFactUsers[candUserNorm])) return false;
      if (ctxValid && ctx.credential && candUserNorm === normUser(ctx.credential.user || ctx.credential.principal)) {
        if (sameCredSecret(cand, ctx.credential)) return false;
        if (ctx.credential.password && !cand.password && (cand.nthash || cand.method === 'global-entity-bind' || cand.via === 'global-entity-bind')) return false;
      }
      if (cand.method === 'global-entity-bind' || cand.via === 'global-entity-bind') {
        var hasValidatedPlainSameUser = allCreds.some(function (oc) {
          return oc && oc.id !== cand.id && oc.password && normUser(oc.user || oc.principal) === candUserNorm && isCandidateValidatedOnTarget(eng, oc, target);
        });
        if (hasValidatedPlainSameUser) return false;
      }
      return !isCandidateTestedOnTarget(eng, cand, target);
    });
    if (notice.target === target && eng.ui && eng.ui.credentialNotice) {
      if (!unvalidatedIds.length) delete eng.ui.credentialNotice;
      else if (unvalidatedIds.length !== ids.length) eng.ui.credentialNotice.ids = unvalidatedIds;
    }
    var choices = allCreds.filter(function (c) {
      if (unvalidatedIds.indexOf(c.id) < 0) return false;
      if (c.id === ctx.credentialId) return false;
      if (ctx.credential && credMatchesObservation(c, ctx.credential)) return false;
      return true;
    });
    var ctxCredObj = null;
    if (ctx.credential) {
      for (var mci = 0; mci < allCreds.length; mci++) {
        if (allCreds[mci] && allCreds[mci].id === ctx.credentialId) { ctxCredObj = allCreds[mci]; break; }
      }
      if (!ctxCredObj) ctxCredObj = Object.assign({}, ctx.credential, ctx.credentialId ? { id: ctx.credentialId } : {});
    }
    var ctxTested = !!(ctxCredObj && isCandidateTestedOnTarget(eng, ctxCredObj, target));
    var pending = !suppressValidatePrompt && ctx.credential && !ctxValid && !ctxTested && !_isVaultUnlockCred(ctxCredObj || ctx.credential) && ctx.credentialId !== _dismissedPendingKey;
    if (pending) choices.unshift(ctx.credential);
    if (!choices.length) return '';
    return '<div class="credential-next" role="status">'
      + '<div class="credential-next-head"><strong>' + (pending ? 'Validate Your Selected Credential' : 'New Credential Recovered') + '</strong>'
      + '<button type="button" class="cred-next-close" data-dismiss-cred-notice aria-label="Dismiss notification" title="Dismiss">&times;</button></div>'
      + '<p>' + (pending ? 'Commands now use ' + esc(ctx.principal) + '. Confirm this identity on ' + esc(target) + ' before relying on its access.'
        : 'Keep your current identity, or select the recovered account to test its access. You can also switch identities in Parameters.') + '</p>'
      + choices.slice(0, 4).map(function (c) { return '<button type="button" class="btn-mini" data-select-validate="' + U.attr(c.id) + '" data-credential-target="' + U.attr(target) + '">'
        + (c.id === ctx.credentialId ? 'Validate ' : 'Select and Validate ') + esc(c.principal || c.user) + '</button>'; }).join(' ') + '</div>';
  }
  function addForm() {
    return '<div class="cred-add-form">'
      + '<input class="cf-fld cf-user" type="text" placeholder="user" autocomplete="off" spellcheck="false">'
      + '<input class="cf-fld cf-domain" type="text" placeholder="domain (optional)" autocomplete="off" spellcheck="false">'
      + '<div class="cf-row">'
      + '<select class="cf-type" aria-label="Secret type"><option value="PW">password</option><option value="NT">NT hash</option><option value="OT">other secret</option></select>'
      + '<input class="cf-fld cf-secret" type="text" placeholder="secret / hash" autocomplete="off" spellcheck="false">'
      + '</div>'
      + '<div class="cf-actions"><button class="cf-save btn-mini" type="button">Add</button>'
      + '<button class="cf-cancel btn-ghost-mini" type="button">Cancel</button></div>'
      + '</div>';
  }

  function credScopeKind(c) {
    if (!c) return 'unknown';
    var isLocal = !!(c.accountType === 'local' || (!c.domain && (c.targetBinding || c.forHost || /^host:/i.test(c.scope || ''))));
    if (isLocal) return 'local';
    if (c.domain || c.accountType === 'domain' || /^domain:/i.test(c.scope || '')) return 'domain';
    return 'unknown';
  }

  function credHostLabel(c) {
    if (!c) return '';
    return String(c.targetBinding || c.forHost || c.originHost || (/^host:/i.test(c.scope || '') ? String(c.scope).slice(5) : '') || '').trim();
  }

  function credTwinKey(c) {
    if (!c || !c.user) return '';
    var sec = String(c.secret || c.password || '');
    var nth = String(c.nthash || c.hash || '').toLowerCase();
    if (!sec && !nth) return '';
    var t = normType(c.type || c.secretType, nth, sec);
    return normUser(c.user) + '|' + t + '|' + (sec ? ('pw:' + sec) : ('nt:' + nth));
  }

  function groupDisplayCreds(creds, eng) {
    eng = eng || (OBOL.store && OBOL.store.active && OBOL.store.active());
    var active = activeKey(eng);
    var activeTgt = String(((eng && eng.params && eng.params.target) || (eng && eng.activeTarget) || '')).trim();
    var groups = [];
    var byTwinKey = Object.create(null);

    (creds || []).forEach(function (c) {
      if (!c) return;
      var kind = credScopeKind(c);
      var tk = credTwinKey(c);
      var existingList = tk ? (byTwinKey[tk] || []) : [];
      var targetGroup = null;
      var cHost = credHostLabel(c);
      var cDomLow = String(c.domain || '').trim().toLowerCase();
      if (tk) {
        for (var gi = 0; gi < existingList.length; gi++) {
          var g0 = existingList[gi];
          if (kind === 'local') {
            var locHost0 = credHostLabel(g0.localCred);
            if ((g0.domainCred && !g0.localCred)
                || (g0.localCred && (!locHost0 || !cHost || locHost0 === cHost))
                || (g0.fallbackCred && !g0.localCred)) {
              targetGroup = g0;
              break;
            }
          } else if (kind === 'domain') {
            var domLow0 = String((g0.domainCred && g0.domainCred.domain) || '').trim().toLowerCase();
            if ((g0.localCred && !g0.domainCred)
                || (g0.domainCred && (!domLow0 || !cDomLow || domLow0 === cDomLow))
                || (g0.fallbackCred && !g0.domainCred)) {
              targetGroup = g0;
              break;
            }
          } else {
            targetGroup = g0;
            break;
          }
        }
      }
      if (!targetGroup) {
        targetGroup = {
          twinKey: tk,
          localCred: kind === 'local' ? c : null,
          domainCred: kind === 'domain' ? c : null,
          fallbackCred: (kind !== 'local' && kind !== 'domain') ? c : null
        };
        groups.push(targetGroup);
        if (tk) {
          if (!byTwinKey[tk]) byTwinKey[tk] = [];
          byTwinKey[tk].push(targetGroup);
        }
      } else {
        if (kind === 'local') {
          if (!targetGroup.localCred || (!credHostLabel(targetGroup.localCred) && cHost)) targetGroup.localCred = c;
          else if (active && keyOf(c) === active) targetGroup.localCred = c;
        } else if (kind === 'domain') {
          if (!targetGroup.domainCred || (targetGroup.domainCred.inferredDomain && !c.inferredDomain) || (!targetGroup.domainCred.domain && c.domain)) {
            targetGroup.domainCred = c;
          } else if (active && keyOf(c) === active) {
            targetGroup.domainCred = c;
          }
        } else if (!targetGroup.fallbackCred) {
          targetGroup.fallbackCred = c;
        }
      }
    });

    return groups.map(function (g) {
      var loc = g.localCred;
      var dom = g.domainCred;
      var primary = dom || loc || g.fallbackCred;
      var isDual = !!(loc && dom);
      var localActive = !!(active && loc && keyOf(loc) === active);
      var domainActive = !!(active && dom && keyOf(dom) === active);
      if (localActive) primary = loc;
      else if (domainActive) primary = dom;
      else if (isDual && activeTgt && credHostLabel(loc) === activeTgt) primary = loc;
      var isActive = !!(active && (localActive || domainActive || (primary && keyOf(primary) === active)));
      return {
        primary: primary,
        localCred: loc,
        domainCred: dom,
        isDual: isDual,
        scopeKind: isDual ? 'dual' : credScopeKind(primary),
        localActive: localActive,
        domainActive: domainActive,
        isActive: isActive
      };
    });
  }

  function credScopeBadgeStyle(kind, isActive) {
    var base = 'font-size:11px;font-weight:700;letter-spacing:.03em;padding:1px 5px;border-radius:8px;flex:0 0 auto;line-height:1.3;color:var(--text);';
    if (kind === 'local') {
      base += 'background:rgba(210,153,34,0.18);border:1px solid ' + (isActive ? 'var(--accent)' : 'rgba(210,153,34,0.55)') + ';';
    } else {
      base += 'background:rgba(56,139,253,0.18);border:1px solid ' + (isActive ? 'var(--accent)' : 'rgba(56,139,253,0.55)') + ';';
    }
    if (isActive) base += 'box-shadow:0 0 0 1px var(--accent);';
    return base;
  }

  // Render the switcher into the sidebar container.
  function render() {
    var el = document.getElementById('cred-switch');
    if (!el) return;
    var eng = OBOL.store && OBOL.store.active && OBOL.store.active();
    var creds = gather(eng);
    var displayRows = groupDisplayCreds(creds, eng);
    render._creds = displayRows.map(function (r) { return r.primary; });
    render._twins = displayRows.map(function (r) { return { local: r.localCred, domain: r.domainCred }; });
    var active = activeKey(eng);
    var redact = redactOn();
    var rows = displayRows.map(function (row, i) {
      var c = row.primary;
      var on = row.isActive;
      var secret = c.secret || c.nthash || '';
      var secretLabel = c.type === 'NT' ? 'hash' : (c.type === 'OT' ? 'secret' : 'password');
      var locHost = credHostLabel(row.localCred || (row.scopeKind === 'local' ? c : null));
      var domLabel = (row.domainCred && row.domainCred.domain) || c.domain || 'domain';
      var scopeHtml = '';
      if (row.isDual) {
        scopeHtml = '<button type="button" class="cred-scope cs-local' + (row.localActive ? ' is-on' : '') + '" data-cred-twin="' + i + ':local" title="' + U.attr('Select local SAM scope' + (locHost ? (' (' + locHost + ')') : '')) + '" style="' + credScopeBadgeStyle('local', row.localActive) + 'cursor:pointer">LOCAL</button>'
          + '<button type="button" class="cred-scope cs-domain' + (row.domainActive ? ' is-on' : '') + '" data-cred-twin="' + i + ':domain" title="' + U.attr('Select domain scope (' + domLabel + ')') + '" style="' + credScopeBadgeStyle('domain', row.domainActive) + 'cursor:pointer">DOMAIN</button>';
      } else if (row.scopeKind === 'local') {
        scopeHtml = '<span class="cred-scope cs-local" title="' + U.attr('Local account' + (locHost ? (' on ' + locHost) : '')) + '" style="' + credScopeBadgeStyle('local', false) + '">LOCAL</span>';
      } else if (row.scopeKind === 'domain') {
        scopeHtml = '<span class="cred-scope cs-domain" title="' + U.attr('Domain account (' + domLabel + ')') + '" style="' + credScopeBadgeStyle('domain', false) + '">DOMAIN</span>';
      }
      var subDom = '';
      if (row.isDual) {
        subDom = row.localActive && locHost ? locHost : ((row.domainCred && row.domainCred.domain) || c.domain || locHost || '');
      } else {
        subDom = c.domain || (row.scopeKind === 'local' ? locHost : '');
      }
      // Layout: the two value rows read cleanly (name, then domain\secret), and a dedicated action row
      // carries two LABELLED copy buttons so it is obvious which one lifts the username vs. the secret -
      // no more two bare icons stacked in the corner. Clicking the card body still selects the credential.
      return '<div class="cred-row' + (on ? ' active' : '') + '" data-cred="' + i + '" role="button" tabindex="0"'
        + ' aria-pressed="' + (on ? 'true' : 'false') + '" title="Click to fill commands with ' + esc(c.user) + '">'
        + '<div class="cred-top">'
        + '<span class="cred-dot" aria-hidden="true"></span>'
        + '<span class="cred-user">' + esc(c.user) + '</span>'
        + scopeHtml
        + '<span class="cred-type ' + typeClass(c.type) + '">' + esc(typeLabel(c.type)) + '</span>'
        + (c.source === 'logged' ? '<button class="cred-del" type="button" data-cred="' + i + '" title="Remove credential" aria-label="Remove credential">×</button>' : '')
        + '</div>'
        + '<div class="cred-sub">'
        + (subDom ? '<span class="cred-dom">' + esc(subDom) + '\\</span>' : '')
        + '<span class="cred-secret"' + (!redact && secret ? ' title="' + U.attr(secret) + '"' : '') + '>' + esc(maskSecret(c, redact)) + '</span>'
        + '</div>'
        + '<div class="cred-actions">'
        + (c.user ? '<button class="cred-copy cred-copy-user" type="button" data-copy="' + U.attr(c.user) + '" data-what="Username" title="Copy username"><span class="cc-ico" aria-hidden="true">⧉</span> user</button>' : '')
        + (secret ? '<button class="cred-copy cred-copy-secret" type="button" data-copy="' + U.attr(secret) + '" data-what="Secret" title="Copy ' + secretLabel + '"><span class="cc-ico" aria-hidden="true">⧉</span> ' + secretLabel + '</button>' : '')
        + '</div>'
        + '</div>';
    }).join('');
    var empty = displayRows.length ? '' : '<div class="cred-empty">None yet, recover material from Evidence, or add one below.</div>';
    var adder = addOpen ? addForm()
      : '<button class="cred-add-btn" type="button">+ Add Credential</button>';
    var selection = '';
    if (OBOL.context) {
      var pinned = OBOL.store.credentialPin();
      selection = '<div class="cred-selection"><button type="button" class="btn-mini cred-none" aria-pressed="' + (!active ? 'true' : 'false') + '">Use no credential</button>'
        + '<label class="cred-pin"><input type="checkbox" class="cred-pin-toggle"' + (pinned.enabled ? ' checked' : '') + '> Keep this credential across targets</label>'
        + '<div class="cred-empty">' + (pinned.enabled ? 'Temporary override for this session. Target memories are preserved.' : 'Selection is remembered for this target. Material is not proof of access.') + '</div></div>';
    }
    el.innerHTML = selection + empty + rows + adder;
    var credsCountEl = document.getElementById('creds-count');
    if (credsCountEl) credsCountEl.textContent = displayRows.length ? String(displayRows.length) : '';
  }

  var selectionPromptWired = false;
  // The document survives sidebar renders, so its handler must survive them too.
  function mount() {
    var el = document.getElementById('cred-switch');
    if (!el || el._wired) return;
    el._wired = true;
    if (!selectionPromptWired) {
      selectionPromptWired = true;
      U.on(document, 'click', '[data-select-validate]', function (e, t) {
        var id = t.getAttribute('data-select-validate'), target = t.getAttribute('data-credential-target');
        if (!gather().some(function (c) { return c.id === id; })) return;
        OBOL.store.setActiveTarget(target);
        OBOL.store.selectCredential(id, target);
        // Clear the card selection so the newly ranked credential test opens.
        if (OBOL.coach && OBOL.coach.selectValidation) OBOL.coach.selectValidation();
        if (OBOL.quickpaste && OBOL.quickpaste.close) OBOL.quickpaste.close();
        if (OBOL.router.current().name === 'path') OBOL.router.render(); else OBOL.router.go('path');
      });
    }
    U.on(el, 'click', '.cred-none', function () { OBOL.store.selectCredential(null); if (OBOL.router) OBOL.router.render(); });
    U.on(el, 'change', '.cred-pin-toggle', function (e, t) { OBOL.store.setCredentialPin(t.checked); if (OBOL.router) OBOL.router.render(); });
    U.on(el, 'click', '.cred-copy', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var what = t.getAttribute('data-what') || 'Value';
      U.copy(t.getAttribute('data-copy'), t).then(function (ok) { U.toast(ok ? (what + ' copied') : 'Copy failed', ok ? '' : 'err'); });
    });
    U.on(el, 'click', '.cred-del', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      remove((render._creds || [])[+t.getAttribute('data-cred')]);
    });
    U.on(el, 'click', '[data-cred-twin]', function (e, t) {
      if (e.stopPropagation) e.stopPropagation();
      var parts = String(t.getAttribute('data-cred-twin') || '').split(':');
      var idx = +parts[0], kind = parts[1];
      var pair = (render._twins || [])[idx];
      var chosen = pair && pair[kind];
      if (chosen) activate(chosen);
    });
    U.on(el, 'click', '.cred-row', function (e, t) {
      if (e.target && (e.target.closest('.cred-copy') || e.target.closest('.cred-del') || e.target.closest('[data-cred-twin]'))) return;
      activate((render._creds || [])[+t.getAttribute('data-cred')]);
    });
    el.addEventListener('keydown', function (e) {
      var row = e.target && e.target.classList && e.target.classList.contains('cred-row') ? e.target : null;
      if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); activate((render._creds || [])[+row.getAttribute('data-cred')]); }
    });
    // add-credential form: open / cancel / save (store change re-renders the whole sidebar)
    U.on(el, 'click', '.cred-add-btn', function () { addOpen = true; render(); var u = el.querySelector('.cf-user'); if (u) u.focus(); });
    U.on(el, 'click', '.cf-cancel', function () { addOpen = false; render(); });
    U.on(el, 'click', '.cf-save', function () {
      var user = (el.querySelector('.cf-user') || {}).value, secret = (el.querySelector('.cf-secret') || {}).value;
      var domain = (el.querySelector('.cf-domain') || {}).value, type = (el.querySelector('.cf-type') || {}).value || 'PW';
      user = (user || '').trim(); secret = String(secret || '');
      if (!user) { U.toast('Enter a username', 'err'); return; }
      if (!secret) { U.toast('Enter the secret / hash', 'err'); return; }
      addOpen = false; // close before add() so the store-change re-render draws the collapsed state
      add({ user: user, domain: (domain || '').trim(), secret: secret, type: type });
      U.toast('Credential added: ' + user);
    });
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target && e.target.classList && e.target.classList.contains('cf-fld')) {
        e.preventDefault(); var b = el.querySelector('.cf-save'); if (b) b.click();
      }
    });
  }

  OBOL.creds = { keyOf: keyOf, gather: gather, activeKey: activeKey, activate: activate, add: add, remove: remove };
  OBOL.credbar = { render: render, mount: mount, prompt: prompt, clearNotice: clearNotice, groupDisplayCreds: groupDisplayCreds };
})(typeof globalThis !== 'undefined' ? globalThis : this);
