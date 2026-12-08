/*!
 * obol engine - facts.js
 * The fact layer: obol's single source of truth. A Fact is one thing the operator
 * has *proven* (or refuted, or found inconclusive) about a target, always tied to the
 * command/evidence that established it. Actions are gated on facts; the report is
 * narrated from them. Nothing becomes "true" unless a Fact records it, scoped to
 * exactly what the evidence supports.
 *
 * Faithful JS port of  Environment-agnostic: attaches to
 * `self` so it works in both the window and inside a Web Worker (importScripts).
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};

  // How strongly the evidence backs a fact. Deliberately small: "we ran a command"
  // is never the same as "it worked".
  var ProofState = {
    SUPPORTED: 'supported',       // evidence affirmatively established this
    REFUTED: 'refuted',           // evidence establishes this is NOT so
    INCONCLUSIVE: 'inconclusive', // attempted, ambiguous - no claim earned
  };

  function now() { return Date.now() / 1000; }

  // Synchronous SHA-256 for stable, secret-free identifiers in browser/worker/Node.
  // This is an identity digest, never a password-storage or authentication mechanism.
  var _SHA256_K = [], _SHA256_H0 = [];
  (function () {
    var prime = 2, j;
    while (_SHA256_K.length < 64) {
      var isPrime = true;
      for (j = 2; j * j <= prime; j++) if (prime % j === 0) { isPrime = false; break; }
      if (isPrime) {
        if (_SHA256_H0.length < 8) _SHA256_H0.push((Math.sqrt(prime) % 1 * 0x100000000) | 0);
        _SHA256_K.push((Math.pow(prime, 1 / 3) % 1 * 0x100000000) | 0);
      }
      prime++;
    }
  })();
  var _FP_CACHE = typeof Map !== 'undefined' ? new Map() : null;
  var _NT_CACHE = typeof Map !== 'undefined' ? new Map() : null;

  function fingerprint(value) {
    var text = String(value);
    if (_FP_CACHE && text.length <= 512) {
      var cachedFp = _FP_CACHE.get(text);
      if (cachedFp !== undefined) return cachedFp;
    }
    var wellFormed = '';
    for (var u = 0; u < text.length; u++) {
      var unit = text.charCodeAt(u);
      if (unit >= 0xd800 && unit <= 0xdbff) {
        var next = text.charCodeAt(u + 1);
        if (next >= 0xdc00 && next <= 0xdfff) { wellFormed += text.charAt(u) + text.charAt(++u); }
        else wellFormed += '\ufffd';
      } else wellFormed += unit >= 0xdc00 && unit <= 0xdfff ? '\ufffd' : text.charAt(u);
    }
    var bytes = unescape(encodeURIComponent(wellFormed)), words = [], i, j;
    for (i = 0; i < bytes.length; i++) words[i >> 2] = (words[i >> 2] || 0) | bytes.charCodeAt(i) << (24 - (i % 4) * 8);
    words[bytes.length >> 2] = (words[bytes.length >> 2] || 0) | 0x80 << (24 - (bytes.length % 4) * 8);
    var end = (((bytes.length + 8) >> 6) + 1) * 16;
    words[end - 2] = Math.floor(bytes.length / 0x20000000);
    words[end - 1] = bytes.length * 8;
    var k = _SHA256_K, h = _SHA256_H0.slice();
    function rr(x, n) { return (x >>> n) | (x << (32 - n)); }
    for (i = 0; i < end; i += 16) {
      var w = [], a = h.slice();
      for (j = 0; j < 64; j++) {
        var x = w[j - 15], y = w[j - 2];
        w[j] = j < 16 ? (words[i + j] | 0) : ((w[j - 16] + (rr(x, 7) ^ rr(x, 18) ^ (x >>> 3)) + w[j - 7] + (rr(y, 17) ^ rr(y, 19) ^ (y >>> 10))) | 0);
        var t1 = (a[7] + (rr(a[4], 6) ^ rr(a[4], 11) ^ rr(a[4], 25)) + ((a[4] & a[5]) ^ (~a[4] & a[6])) + k[j] + w[j]) | 0;
        var t2 = ((rr(a[0], 2) ^ rr(a[0], 13) ^ rr(a[0], 22)) + ((a[0] & a[1]) ^ (a[0] & a[2]) ^ (a[1] & a[2]))) | 0;
        a = [(t1 + t2) | 0, a[0], a[1], a[2], (a[3] + t1) | 0, a[4], a[5], a[6]];
      }
      for (j = 0; j < 8; j++) h[j] = (h[j] + a[j]) | 0;
    }
    var outFp = h.map(function (n) { return ('00000000' + (n >>> 0).toString(16)).slice(-8); }).join('');
    if (_FP_CACHE && text.length <= 512) {
      if (_FP_CACHE.size >= 8192) _FP_CACHE.clear();
      _FP_CACHE.set(text, outFp);
    }
    return outFp;
  }

  var EMPTY_NT_HASH = '31d6cfe0d16ae931b73c59d7e0c089c0';

  // Pure-JS UTF-16LE MD4 producing lowercase 32-hex NTLM hash for credential equivalence.
  function ntHashFromCleartext(str) {
    var s = String(str == null ? '' : str);
    if (_NT_CACHE && s.length <= 256) {
      var cachedNt = _NT_CACHE.get(s);
      if (cachedNt !== undefined) return cachedNt;
    }
    var bytes = [];
    for (var ci = 0; ci < s.length; ci++) {
      var code = s.charCodeAt(ci);
      bytes.push(code & 0xff, (code >>> 8) & 0xff);
    }
    var bitLen = bytes.length * 8;
    bytes.push(0x80);
    while ((bytes.length % 64) !== 56) bytes.push(0);
    var lo = bitLen >>> 0, hi = Math.floor(bitLen / 0x100000000) >>> 0;
    bytes.push(lo & 0xff, (lo >>> 8) & 0xff, (lo >>> 16) & 0xff, (lo >>> 24) & 0xff);
    bytes.push(hi & 0xff, (hi >>> 8) & 0xff, (hi >>> 16) & 0xff, (hi >>> 24) & 0xff);
    var A = 0x67452301, B = 0xefcdab89, C = 0x98badcfe, D = 0x10325476;
    function rl(x, n) { return ((x << n) | (x >>> (32 - n))) >>> 0; }
    var r1 = [[0,3],[1,7],[2,11],[3,19],[4,3],[5,7],[6,11],[7,19],[8,3],[9,7],[10,11],[11,19],[12,3],[13,7],[14,11],[15,19]];
    var r2 = [[0,3],[4,5],[8,9],[12,13],[1,3],[5,5],[9,9],[13,13],[2,3],[6,5],[10,9],[14,13],[3,3],[7,5],[11,9],[15,13]];
    var r3 = [[0,3],[8,9],[4,11],[12,15],[2,3],[10,9],[6,11],[14,15],[1,3],[9,9],[5,11],[13,15],[3,3],[11,9],[7,11],[15,15]];
    for (var o = 0; o < bytes.length; o += 64) {
      var X = [];
      for (var xi = 0; xi < 16; xi++) {
        var b0 = o + xi * 4;
        X[xi] = (bytes[b0] | (bytes[b0 + 1] << 8) | (bytes[b0 + 2] << 16) | (bytes[b0 + 3] << 24)) >>> 0;
      }
      var a = A, b = B, c = C, d = D, t, ri;
      for (ri = 0; ri < 16; ri++) {
        t = rl((a + (((b & c) | ((~b) & d)) >>> 0) + X[r1[ri][0]]) >>> 0, r1[ri][1]);
        a = d; d = c; c = b; b = t;
      }
      for (ri = 0; ri < 16; ri++) {
        t = rl((a + (((b & c) | (b & d) | (c & d)) >>> 0) + X[r2[ri][0]] + 0x5a827999) >>> 0, r2[ri][1]);
        a = d; d = c; c = b; b = t;
      }
      for (ri = 0; ri < 16; ri++) {
        t = rl((a + ((b ^ c ^ d) >>> 0) + X[r3[ri][0]] + 0x6ed9eba1) >>> 0, r3[ri][1]);
        a = d; d = c; c = b; b = t;
      }
      A = (A + a) >>> 0; B = (B + b) >>> 0; C = (C + c) >>> 0; D = (D + d) >>> 0;
    }
    var words = [A, B, C, D], hex = '';
    for (var wi = 0; wi < 4; wi++) {
      var w = words[wi];
      for (var bi = 0; bi < 4; bi++) {
        var hv = ((w >>> (bi * 8)) & 0xff).toString(16);
        hex += hv.length < 2 ? ('0' + hv) : hv;
      }
    }
    if (_NT_CACHE && s.length <= 256) {
      if (_NT_CACHE.size >= 4096) _NT_CACHE.clear();
      _NT_CACHE.set(s, hex);
    }
    return hex;
  }

  function normNtHash(rawNt) {
    var s = String(rawNt == null ? '' : rawNt).trim().toLowerCase();
    if (!s) return '';
    if (/^[0-9a-f]{32}:[0-9a-f]{32}$/.test(s)) s = s.slice(33);
    if (!/^[0-9a-f]{32}$/.test(s) || s === EMPTY_NT_HASH) return '';
    return s;
  }

  function effectiveNtHash(cred) {
    if (!cred || typeof cred !== 'object') return '';
    var rawPw = (cred.password != null && cred.password !== '')
      ? cred.password
      : ((!cred.nthash && !cred.hash && !cred.ntlm && cred.secret != null) ? cred.secret : '');
    var pw = String(rawPw == null ? '' : rawPw).trim();
    if (pw) {
      var derived = ntHashFromCleartext(pw);
      return (derived && derived !== EMPTY_NT_HASH) ? derived : '';
    }
    return normNtHash(cred.nthash || cred.hash || cred.ntlm || '');
  }

  function credentialIdentity(value, scope) {
    value = value || {};
    return fingerprint(JSON.stringify([
      String(value.domain || '').toLowerCase().replace(/\.$/, ''),
      String(value.user || value.username || '').toLowerCase().trim(),
      String(scope || value.scope || ''), String(value.service || value.protocol || ''),
      String(value.password || value.secret || ''), String(value.nthash || value.hash || value.ntlm || '').toLowerCase()
    ]));
  }

  // One proven/refuted/inconclusive claim about a target, tied to the evidence that
  // established it.
  //   kind    e.g. "ldap.reachable", "ad.user", "credential.available"
  //   scope   "host:10.10.10.10" | "domain:corp.local"
  //   value   kind-specific payload (object)
  //   state   ProofState
  //   source  the command / run that produced it (lineage)
  function makeFact(opts) {
    opts = opts || {};
    return {
      kind: opts.kind,
      scope: opts.scope || '',
      value: opts.value ? Object.assign({}, opts.value) : {},
      state: opts.state || ProofState.SUPPORTED,
      source: opts.source || '',
      created_at: (typeof opts.created_at === 'number') ? opts.created_at : now(),
    };
  }

  function factToJson(f) {
    return {
      kind: f.kind, scope: f.scope, value: f.value,
      state: f.state, source: f.source, created_at: f.created_at,
    };
  }

  function factFromJson(d) {
    d = d || {};
    return makeFact({
      kind: d.kind,
      scope: d.scope || '',
      // copy the value dict so a Fact never aliases the payload it was decoded from
      value: (d.value && typeof d.value === 'object') ? Object.assign({}, d.value) : {},
      state: d.state || ProofState.SUPPORTED,
      source: d.source || '',
      created_at: (typeof d.created_at === 'number') ? d.created_at : now(),
    });
  }

  function valuesEqual(a, b) {
    // Structural equality of two plain fact-value payloads (order-independent).
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return a === b;
    var ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (var i = 0; i < ka.length; i++) {
      var k = ka[i];
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      var va = a[k], vb = b[k];
      if (va && vb && typeof va === 'object' && typeof vb === 'object') {
        if (!valuesEqual(va, vb)) return false;
      } else if (va !== vb) {
        return false;
      }
    }
    return true;
  }

  var FLAG_FACT_KINDS = {
    'objective.local_flag': 1,
    'objective.root_flag': 1,
    'objective.flag': 1,
    'proof.captured': 1,
  };

  function mergeFlagFactIfDuplicate(list, fact) {
    if (!fact || !FLAG_FACT_KINDS[fact.kind] || !fact.value || typeof fact.value !== 'object') return -1;
    var fHash = String(fact.value.flag || '').trim().toLowerCase();
    var fSlot = String(fact.value.slot || '').trim().toLowerCase();
    for (var i = 0; i < list.length; i++) {
      var ex = list[i];
      if (!ex || ex.kind !== fact.kind || ex.scope !== fact.scope || !ex.value || typeof ex.value !== 'object') continue;
      var exHash = String(ex.value.flag || '').trim().toLowerCase();
      var exSlot = String(ex.value.slot || '').trim().toLowerCase();
      var sameHash = !!(fHash && exHash && fHash === exHash);
      var sameSlot = !!(fact.kind !== 'objective.flag' && fact.kind !== 'proof.captured' && fSlot && exSlot && fSlot === exSlot && (!fHash || !exHash || fHash === exHash));
      if (sameHash || sameSlot) {
        if (fact.created_at < ex.created_at) return i;
        var newPath = String(fact.value.path || '');
        var oldPath = String(ex.value.path || '');
        if ((/[\/\\]/.test(newPath) && !/[\/\\]/.test(oldPath)) || (newPath.length > oldPath.length && !/[\/\\]/.test(oldPath))) {
          ex.value.path = fact.value.path;
          if (fact.value.name) ex.value.name = fact.value.name;
          if (fact.value.slot) ex.value.slot = fact.value.slot;
          if (fact.value.kind) ex.value.kind = fact.value.kind;
        }
        if (fact.value.on_host === true) {
          ex.value.on_host = true;
        } else if (ex.value.on_host === undefined && fact.value.on_host !== undefined) {
          ex.value.on_host = fact.value.on_host;
        }
        if (fact.value.block && (!ex.value.block || String(fact.value.block).length > String(ex.value.block).length)) {
          ex.value.block = fact.value.block;
        }
        if (fact.source && (!ex.source || /\.log$/i.test(ex.source)) && !/\.log$/i.test(fact.source)) {
          ex.source = fact.source;
        }
        return i;
      }
    }
    return -1;
  }

  // A small queryable collection of facts. Actions ask two questions of it:
  // "is this kind proven?" and "what are the proven values for this kind?".
  function FactSet(facts) {
    this.facts = [];
    // (kind, scope, value) of facts whose PROOF STATE this session changed in place.
    this.state_changed = [];
    var src = facts || [];
    for (var i = 0; i < src.length; i++) {
      if (src[i]) this.add(src[i]);
    }
  }

  FactSet.prototype.has = function (kind) {
    // True if at least one SUPPORTED fact of this kind exists.
    for (var i = 0; i < this.facts.length; i++) {
      var f = this.facts[i];
      if (f.kind === kind && f.state === ProofState.SUPPORTED) return true;
    }
    return false;
  };

  FactSet.prototype.values = function (kind) {
    // The payloads of every SUPPORTED fact of this kind.
    var out = [];
    for (var i = 0; i < this.facts.length; i++) {
      var f = this.facts[i];
      if (f.kind === kind && f.state === ProofState.SUPPORTED) out.push(f.value);
    }
    return out;
  };

  FactSet.prototype.kinds = function () {
    // The set of kinds with at least one SUPPORTED fact.
    var s = {};
    for (var i = 0; i < this.facts.length; i++) {
      var f = this.facts[i];
      if (f.state === ProofState.SUPPORTED) s[f.kind] = true;
    }
    return s; // plain object used as a set
  };

  FactSet.prototype.kindSet = function () {
    // Same as kinds() but returns a real Set (for callers that prefer it).
    return new Set(Object.keys(this.kinds()));
  };

  function isKnownFalsePositiveFact(fact) {
    if (!fact || !fact.value || typeof fact.value !== 'object') return false;
    var v = fact.value;
    if (fact.kind === 'host.notable_program' && String(v.name || '').toLowerCase() === 'runner.run') return true;
    if (fact.kind === 'loot.keepass_dump' && String(v.file || '').toUpperCase() === 'PATTERN.KDBX' && !v.has_hash) return true;
    if ((fact.kind === 'ad.rbcd' || fact.kind === 'ad.delegation') && Array.isArray(v.evidence) && v.evidence.length > 0 && v.evidence.every(function (e) {
      return /:\s*(?:WRITE|READ|CREATE_CHILD)\s*$/i.test(String(e || ''));
    })) return true;
    return false;
  }

  FactSet.prototype.add = function (fact) {
    // Add a fact unless an identical (kind, scope, value) one is present.
    // Returns true if it was actually new. A correction (same key, different state)
    // supersedes the old one in place so a mis-proven fact stops gating the planner.
    if (isKnownFalsePositiveFact(fact)) return false;
    for (var i = 0; i < this.facts.length; i++) {
      var existing = this.facts[i];
      if (existing.kind === fact.kind && existing.scope === fact.scope
          && valuesEqual(existing.value, fact.value)) {
        if (fact.created_at < existing.created_at) return false;
        if (existing.state !== fact.state) {
          existing.state = fact.state;
          existing.source = fact.source;
          existing.created_at = fact.created_at;
          this.state_changed.push([existing.kind, existing.scope, Object.assign({}, existing.value)]);
          return true;
        }
        if (fact.created_at > existing.created_at) {
          existing.created_at = fact.created_at;
          existing.source = fact.source;
        }
        return false;
      }
    }
    if ((fact.kind === 'objective.local_flag' || fact.kind === 'objective.root_flag') && fact.value && fact.value.flag) {
      var oppKind = fact.kind === 'objective.local_flag' ? 'objective.root_flag' : 'objective.local_flag';
      var fFlagLow = String(fact.value.flag || '').trim().toLowerCase();
      var fHasDir = /[\/\\]/.test(String(fact.value.path || ''));
      for (var oi = this.facts.length - 1; oi >= 0; oi--) {
        var oppF = this.facts[oi];
        if (!oppF || oppF.kind !== oppKind || oppF.scope !== fact.scope || !oppF.value) continue;
        var oppFlagLow = String(oppF.value.flag || '').trim().toLowerCase();
        if (!oppFlagLow || oppFlagLow !== fFlagLow) continue;
        var oppHasDir = /[\/\\]/.test(String(oppF.value.path || ''));
        if (fHasDir && !oppHasDir) {
          this.facts.splice(oi, 1);
        } else if (!fHasDir && oppHasDir) {
          return false;
        }
      }
    }
    var flagIdx = mergeFlagFactIfDuplicate(this.facts, fact);
    if (flagIdx >= 0) {
      var exFlag = this.facts[flagIdx];
      if (fact.created_at < exFlag.created_at) return false;
      if (exFlag.state !== fact.state) {
        exFlag.state = fact.state;
        exFlag.created_at = fact.created_at;
        this.state_changed.push([exFlag.kind, exFlag.scope, Object.assign({}, exFlag.value)]);
        return true;
      }
      if (fact.created_at > exFlag.created_at) exFlag.created_at = fact.created_at;
      return false;
    }
    this.facts.push(fact);
    return true;
  };

  OBOL.facts = {
    fingerprint: fingerprint,
    ntHashFromCleartext: ntHashFromCleartext,
    normNtHash: normNtHash,
    effectiveNtHash: effectiveNtHash,
    credentialIdentity: credentialIdentity,
    ProofState: ProofState,
    makeFact: makeFact,
    factToJson: factToJson,
    factFromJson: factFromJson,
    valuesEqual: valuesEqual,
    FactSet: FactSet,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
