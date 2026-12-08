/*!
 * obol ui - routes/home.js - THE ENGAGEMENT HUB (command center & launchpad).
 * Two distinct lifecycle modes:
 *   1. Pre-Engagement (!configured) -> Clean single-screen Launchpad (Platform, Scope, Box Settings).
 *   2. Active Engagement (configured) -> Unified Mission Header + 2-Column Operations Grid:
 *        - Left Column: Collapsible Target Rows & Attack Paths (capped at 10, with inline Bulk Nmap/IP Import)
 *        - Right Column: Clear-Interior Workspace + Pivot Connectivity + Recent Activity
 *      Engagement Library, In-Place Run Editor, and New Engagement Setup live in top command bar drawers.
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};
  var U = OBOL.util;
  function esc(s) { return U.esc(s); }

  var _tunnelSel = 'ligolo';
  var _ptrSym = null;
  var _showNewSetup = false;
  var _showEditRun = false;
  var _showBulkTarget = false;
  var _targetFilter = 'all';
  var _lastEngId = null;

  function troubleKey() { var e = OBOL.store.active() || {}; return 'obol.pivotTrouble:' + (e.id || 'x'); }
  function troubleOn() { try { return localStorage.getItem(troubleKey()) === '1'; } catch (e) { return false; } }
  function setTrouble(on) { try { if (on) localStorage.setItem(troubleKey(), '1'); else localStorage.removeItem(troubleKey()); } catch (e) {} }

  // Extract IPs and CIDRs from arbitrary pasted text.
  var IP_RE = /\b(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?\b/g;
  function isValidIp(v) {
    var parts = String(v || '').split('/');
    if (parts.length > 2) return false;
    var base = parts[0];
    var octs = base.split('.');
    if (octs.length !== 4) return false;
    if (!octs.every(function (o) { return /^\d+$/.test(o) && +o >= 0 && +o <= 255; })) return false;
    if (parts.length === 2) {
      if (!/^\d{1,2}$/.test(parts[1])) return false;
      var mask = +parts[1];
      if (mask < 0 || mask > 32) return false;
    }
    return true;
  }
  function isIgnoredSelfOrBroadcast(ip, lhost) {
    var base = String(ip || '').split('/')[0];
    if (!base) return true;
    var octs = base.split('.').map(Number);
    if (base === '0.0.0.0' || base === '255.255.255.255' || octs[0] === 127 || octs[0] === 255 || octs[0] === 0) return true;
    if (octs[0] === 169 && octs[1] === 254) return true;
    if (lhost && base === lhost) return true;
    return false;
  }
  function extractScope(text, lhost) {
    text = String(text || '').replace(/\bhttps?:\/\/([^\s\/:]+)(?::\d+)?(?:\/[^\s]*)?/gi, '$1').replace(/\b((?:\d{1,3}\.){3}\d{1,3}):\d+(?:\/[^\s]*)?/g, '$1');
    var out = [], m, seen = {};
    IP_RE.lastIndex = 0;
    while ((m = IP_RE.exec(text || '')) !== null) {
      var v = m[0];
      // Ignore SNMP OIDs and 5+ segment dotted numbers like 1.3.6.1.2.1
      var before = m.index > 0 ? text.charAt(m.index - 1) : '';
      var after = text.charAt(m.index + v.length) || '';
      if (before === '.' || after === '.' || /[\/A-Za-z_-]/.test(before)) continue;
      if (isValidIp(v) && !isIgnoredSelfOrBroadcast(v, lhost) && !seen[v]) {
        seen[v] = 1;
        out.push(v);
      }
    }
    return out;
  }
  function isCidr(s) { return s.indexOf('/') >= 0; }

  function expandSmallCidr(cidr, lhost) {
    var parts = String(cidr || '').split('/');
    if (parts.length !== 2) return [];
    var mask = parseInt(parts[1], 10);
    if (isNaN(mask) || mask < 28 || mask > 32) return [];
    var octs = parts[0].split('.').map(Number);
    var baseInt = ((octs[0] << 24) | (octs[1] << 16) | (octs[2] << 8) | octs[3]) >>> 0;
    if (mask === 32) return isIgnoredSelfOrBroadcast(parts[0], lhost) ? [] : [parts[0]];
    var count = 1 << (32 - mask);
    var netInt = (baseInt & (~(count - 1) >>> 0)) >>> 0;
    var out = [];
    for (var i = 1; i < count - 1; i++) {
      var n = (netInt + i) >>> 0;
      var ip = [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
      if (!isIgnoredSelfOrBroadcast(ip, lhost)) out.push(ip);
    }
    return out;
  }

  // Smart Bulk Target / Nmap / /etc/hosts / CIDR / Briefing parser shared by the Hub and the Targets tab.
  var NOISE_HOST_WORDS = {
    junk: 1, open: 1, closed: 1, filtered: 1, tcp: 1, udp: 1, host: 1, is: 1, up: 1, down: 1,
    status: 1, ports: 1, ignored: 1, states: 1, nmap: 1, scan: 1, report: 1, for: 1, latency: 1,
    seconds: 1, raw: 1, packets: 1, syn: 1, stealth: 1, service: 1, version: 1, starting: 1,
    credentials: 1, credential: 1, objectives: 1, objective: 1, challenge: 1, challenge0: 1,
    challenge1: 1, challenge2: 1, challenge3: 1, challenge4: 1, challenge5: 1, challenge6: 1,
    challenge7: 1, challenge8: 1, challenge9: 1, machine: 1, provided: 1, username: 1, password: 1,
    login: 1, assumed: 1, breach: 1, vm: 1, vm1: 1, vm2: 1, vm3: 1, vm4: 1, vm5: 1, os: 1,
    ip: 1, copy: 1, copied: 1, revert: 1, briefing: 1, issue: 1, elapsed: 1, mykali: 1,
    details: 1, close: 1, lab: 1,
  };
  var NON_CRED_SLASH_WORDS = {
    credentials: 1, objectives: 1, switch: 1, library: 1, manage: 1, reset: 1,
    edit: 1, 're-ip': 1, yes: 1, no: 1, true: 1, false: 1, read: 1, write: 1,
    local: 1, proof: 1, user: 1, root: 1, pass: 1, username: 1, password: 1,
    tcp: 1, udp: 1, http: 1, https: 1, linux: 1, windows: 1, client: 1, server: 1,
    active: 1, passive: 1, auto: 1, optional: 1, inbound: 1, outbound: 1, n: 1, a: 1,
    none: 1, null: 1, open: 1, closed: 1, filtered: 1, up: 1, down: 1,
    copy: 1, copied: 1, issue: 1, briefing: 1, revert: 1, stop: 1, mykali: 1,
  };
  var VALID_HOST_TLD_RE = /\.(?:local|htb|thm|internal|lan|corp|domain|com|net|org|io|gov|edu|mil|int|box|lab|offsec|oscp|ad|loc|priv|home|test|invalid|example|[a-z]{2})$/i;
  var PORTAL_NOISE_RE = /^(?:report\s+an\s+issue|view\s+briefing|lab\s+briefing|note,?\s+the\s+lab\s+briefing\b.*|elapsed\s+lab\s+time\b.*|open\s+mykali|revert|stop|details|lab|credentials|objectives|close|copy|copied|connected\s+via\s+vpn|\d+\s+active\s+instance|\d{1,2}:\d{2}:\d{2})$/i;
  var PORTAL_HDR_RE = /^(?:IP|VM|Host|Machine|Target)(?:\s+#?\d+)?\s*[-:]\s*(.+)$/i;

  function cleanHostToken(tok, credTokens) {
    tok = String(tok || '').trim().replace(/^[(\["']+|[)\]"',;:]+$/g, '');
    tok = tok.replace(/^https?:\/\//i, '').replace(/(?::\d+)?(?:\/.*)?$/, '');
    if (!tok || tok.length < 2 || tok.length > 90) return '';
    if (/^\d+$/.test(tok) || isValidIp(tok) || /[\/\\:]/.test(tok)) return '';
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*[a-zA-Z0-9]$/.test(tok)) return '';
    var low = tok.toLowerCase();
    if (NOISE_HOST_WORDS[low] || /^(?:vm|challenge)\d*$/i.test(low)) return '';
    if (credTokens && credTokens[low]) return '';
    return tok;
  }

  function normalizeHostIpList(rawHosts) {
    var arr = Array.isArray(rawHosts)
      ? rawHosts
      : String(rawHosts || '').split(/[\s,;]+/).filter(Boolean);
    var out = [], seen = {};
    arr.forEach(function (v) {
      var s = String(v == null ? '' : v).trim().replace(/^host:/i, '');
      if (s && isValidIp(s) && !isCidr(s) && !seen[s]) {
        seen[s] = 1;
        out.push(s);
      }
    });
    return out;
  }

  function buildHostAliasLookup(hostsList) {
    var byAlias = {}, ipList = [];
    (hostsList || []).forEach(function (h) {
      var ip = (h && typeof h === 'object') ? String(h.ip || h.id || '').trim() : String(h || '').trim();
      if (!ip || !isValidIp(ip) || isCidr(ip)) return;
      if (ipList.indexOf(ip) < 0) ipList.push(ip);
      byAlias[ip.toLowerCase()] = ip;
      var hn = (h && typeof h === 'object') ? String(h.hostname || '').trim() : '';
      if (hn) {
        byAlias[hn.toLowerCase()] = ip;
        if (hn.indexOf('.') > 0) {
          var shortHn = hn.split('.')[0].toLowerCase();
          if (shortHn && !byAlias[shortHn]) byAlias[shortHn] = ip;
        }
      }
    });
    return { byAlias: byAlias, ipList: ipList };
  }

  // Extract engagement briefing metadata (OffSec Challenge Lab / Exam Credentials & Objectives modals,
  // OffSec Portal machine cards, HTB / CPTS / THM / PNPT Assumed-Breach notes): provided credentials,
  // per-VM IP association, engagement name, platform preset, and machine focus.
  function parseBriefingMetadata(text, lhost) {
    var raw = String(text || '');
    var isBriefing = false;
    var engagementName = '';
    var platform = '';
    var machineType = '';
    var creds = [];
    var credByKey = {};
    var credTokens = {};
    var briefingHostMap = {};
    var pendingCardHostname = '';

    function markCredTokens(u, dom, sec) {
      if (u) {
        credTokens[u.toLowerCase()] = 1;
        if (dom) {
          credTokens[(dom + '\\' + u).toLowerCase()] = 1;
          credTokens[(u + '@' + dom).toLowerCase()] = 1;
        }
      }
      if (sec) credTokens[sec.toLowerCase()] = 1;
    }

    function addBriefingCred(rawUser, rawSecret, hostIp, secretType) {
      var u = String(rawUser || '').trim().replace(/^['"`]+|['"`;,]+$/g, '');
      var s = String(rawSecret || '').trim().replace(/^['"`]+|['"`]+$/g, '');
      if (!u || !s) return;
      if (/^(?:none|n\/a|nil|null|-|no)$/i.test(u) || /^(?:none|n\/a|nil|null|-|no)$/i.test(s)) return;
      var dom = '';
      if (u.indexOf('\\') >= 0) {
        var up = u.split('\\');
        dom = up.shift();
        u = up.join('\\');
      } else if (u.indexOf('@') > 0) {
        dom = u.slice(u.indexOf('@') + 1);
        u = u.slice(0, u.indexOf('@'));
      }
      if (!u || u.length > 80 || s.length > 180) return;
      markCredTokens(u, dom, s);
      var st = secretType || (/^[0-9a-fA-F]{32}$/.test(s) ? 'NT' : 'PW');
      var hostList = normalizeHostIpList(hostIp);
      var key = u.toLowerCase() + '|' + dom.toLowerCase() + '|' + s + '|' + st;
      if (credByKey[key]) {
        var existingHosts = credByKey[key].hosts || normalizeHostIpList(credByKey[key].host);
        hostList.forEach(function (hip) {
          if (existingHosts.indexOf(hip) < 0) existingHosts.push(hip);
        });
        credByKey[key].hosts = existingHosts;
        credByKey[key].host = existingHosts.join(', ');
        if (!credByKey[key].domain && dom) credByKey[key].domain = dom;
        return;
      }
      var rec = {
        user: u,
        username: u,
        domain: dom,
        password: st === 'NT' ? '' : s,
        nthash: st === 'NT' ? s : '',
        secret: s,
        secretType: st,
        host: hostList.join(', '),
        hosts: hostList,
      };
      credByKey[key] = rec;
      creds.push(rec);
    }

    // 1. Engagement title & lab/exam platform detection
    var mChalTitle = /^\s*(Challenge\s*\d+\s*[-:]\s*(?!VM\s*\d+\b)(?!.+\bCredentials\s*:)[A-Za-z0-9][A-Za-z0-9 _.-]{1,50}?)(?:\s*[^\w\r\n]+)?\s*$/im.exec(raw);
    if (mChalTitle) {
      engagementName = mChalTitle[1].replace(/\s+/g, ' ').trim();
      isBriefing = true;
    }
    var mNetName = /\bpenetration\s+test\s+on\s+(?:the\s+network\s+of\s+)?([A-Z][A-Za-z0-9_-]{1,40}?)(?:[.,\s]|$)/i.exec(raw);
    var mChalVm = /\bChallenge\s*(\d+)\s*-\s*VM\s+\d+/i.exec(raw);
    if (mNetName || mChalVm) isBriefing = true;
    if (!engagementName) {
      if (mChalVm && mNetName) engagementName = 'Challenge ' + mChalVm[1] + ' - ' + mNetName[1];
      else if (mNetName) engagementName = mNetName[1];
      else if (mChalVm) engagementName = 'Challenge ' + mChalVm[1];
    }

    if (/\bChallenge\s*\d+\b|\bOSCP\s*[A-C]\b|\bVM\s+\d+\s+OS\s+Credentials\s*:|\bOS\s+Credentials\s*:|\bNo credentials were provided for this machine\b|\bPEN-200\b|\bLab\s+Briefing\b|\bOpen\s+MyKali\b|\bElapsed\s+lab\s+time\b/i.test(raw)) {
      isBriefing = true;
      platform = /\bExam\s+Control\s+Panel\b|\bOS-\d{4,}\b/i.test(raw) ? 'oscp' : 'pwk';
    } else if (/\bAssumed\s+Breach\b/i.test(raw)) {
      isBriefing = true;
      if (/\bOSCP\+?\b/i.test(raw)) platform = 'pwk';
      else if (/\bCPTS\b/i.test(raw)) platform = 'cpts';
      else if (/\bPNPT\b/i.test(raw)) platform = 'pnpt';
    }

    if (isBriefing && /\bActive\s+Directory\b|\bDomain\s+Controller\b/i.test(raw)) {
      machineType = 'dc';
    }

    // 2. Line-by-line scan for OffSec Portal / VM credential cards & Assumed-Breach credential pairs
    var lines = raw.split(/\r?\n/);
    var cardIp = '';
    var credExpectLines = 0;
    var pendingCredLabel = '';
    var pendingUser = '';

    for (var idx = 0; idx < lines.length; idx++) {
      var line = lines[idx].trim();
      if (!line) continue;

      if (/^no\s+credentials\b/i.test(line)) {
        isBriefing = true;
        pendingCredLabel = '';
        pendingUser = '';
        credExpectLines = 0;
        continue;
      }

      if (PORTAL_NOISE_RE.test(line)) {
        if (/briefing|mykali|elapsed\s+lab\s+time/i.test(line)) isBriefing = true;
        pendingCredLabel = '';
        continue;
      }

      // OffSec Portal machine card header: "IP 1 - DC01", "VM 2 - MS01", "Host 3 - MS02", etc.
      if (!/\bcredentials\s*:/i.test(line) && !/^Host:\s*(?:\d{1,3}\.){3}\d{1,3}\s*(?:\(|Status:|$)/i.test(line) && !/\bPorts:\s+\d+\//i.test(line)) {
        var mPortalHdr = PORTAL_HDR_RE.exec(line);
        if (mPortalHdr) {
          var hdrTail = mPortalHdr[1].trim();
          var mTailIp = /\b((?:\d{1,3}\.){3}\d{1,3})\b/.exec(hdrTail);
          var inlineIp = (mTailIp && isValidIp(mTailIp[1]) && !isCidr(mTailIp[1]) && !isIgnoredSelfOrBroadcast(mTailIp[1], lhost)) ? mTailIp[1] : '';
          var tailWithoutIp = inlineIp ? hdrTail.replace(inlineIp, ' ').replace(/[()\[\]]/g, ' ').trim() : hdrTail;
          var portalHn = cleanHostToken(tailWithoutIp.split(/\s+/)[0], credTokens);
          if (portalHn || inlineIp) {
            isBriefing = true;
            pendingCredLabel = '';
            pendingUser = '';
            credExpectLines = 0;
            if (inlineIp) {
              cardIp = inlineIp;
              pendingCardHostname = '';
              if (portalHn && !briefingHostMap[cardIp]) briefingHostMap[cardIp] = portalHn;
            } else {
              cardIp = '';
              pendingCardHostname = portalHn;
            }
            continue;
          }
        }
      }

      // Standalone IPv4 header on a VM card (tolerates trailing copy-icon glyphs or "Copy" button label)
      var mStandaloneIp = /^((?:\d{1,3}\.){3}\d{1,3})(?:\s+(?:copy|copied))?(?:\s*[^\w.\r\n/:]+)?$/i.exec(line);
      if (mStandaloneIp && isValidIp(mStandaloneIp[1]) && !isCidr(mStandaloneIp[1]) && !isIgnoredSelfOrBroadcast(mStandaloneIp[1], lhost)) {
        cardIp = mStandaloneIp[1];
        if (pendingCardHostname && !briefingHostMap[cardIp]) {
          briefingHostMap[cardIp] = pendingCardHostname;
        }
        pendingCardHostname = '';
        credExpectLines = 0;
        pendingCredLabel = '';
        pendingUser = '';
        continue;
      }

      // OffSec "... Credentials:" card header (e.g. "Challenge 4 - DC01 OS Credentials:" or "Challenge0 - VM 3 OS Credentials:")
      var mCredHdr = /\bcredentials\s*:\s*(.*)$/i.exec(line);
      if (mCredHdr) {
        isBriefing = true;
        pendingCredLabel = '';
        pendingUser = '';
        var hdrPrefix = line.slice(0, mCredHdr.index).trim();
        var mCardBox = /^(?:(?:Challenge\s*\d+|OSCP\s*[A-C0-9]*|Set\s*[A-C0-9]*)\s*[-:]\s*)?([A-Za-z0-9][A-Za-z0-9._-]{1,62}?)(?:\s+OS)?$/i.exec(hdrPrefix);
        if (mCardBox) {
          var boxHn = cleanHostToken(mCardBox[1], credTokens);
          if (boxHn) {
            if (cardIp && !briefingHostMap[cardIp]) briefingHostMap[cardIp] = boxHn;
            else if (!cardIp) pendingCardHostname = boxHn;
          }
        }
        var rest = (mCredHdr[1] || '').trim();
        if (!rest) {
          credExpectLines = 3;
        } else if (/^no\s+credentials\b|^(?:none|n\/a|nil|-)\s*$/i.test(rest)) {
          credExpectLines = 0;
        } else {
          var mRestPair = /^([A-Za-z0-9_.\\@-]{1,80})\s+(?:\/|:)\s+(\S{1,160})$/.exec(rest);
          if (mRestPair && !NON_CRED_SLASH_WORDS[mRestPair[1].toLowerCase()] && !NON_CRED_SLASH_WORDS[mRestPair[2].toLowerCase()]) {
            addBriefingCred(mRestPair[1], mRestPair[2], cardIp);
          }
          credExpectLines = 0;
        }
        continue;
      }

      // Bare standalone multi-line labels ("User\n\n<user>\nPass\n\n<pass>", "Password", "NTLM Hash", "Hash")
      if (/^(?:username|user\s*name|user|login)\s*[:=]?\s*$/i.test(line)) {
        pendingCredLabel = 'user';
        pendingUser = '';
        isBriefing = true;
        continue;
      }
      if (/^(?:ntlm(?:\s+hash)?|nt\s+hash|hash)\s*[:=]?\s*$/i.test(line)) {
        pendingCredLabel = 'nt';
        isBriefing = true;
        continue;
      }
      if (/^(?:password|pass|pwd)\s*[:=]?\s*$/i.test(line)) {
        pendingCredLabel = 'pass';
        isBriefing = true;
        continue;
      }

      // Inline "Username: <user> Password: <password>" (OffSec Objectives tab, HTB/CPTS/PNPT briefings)
      var inlineRe = /\b(?:username|user\s*name|user|login)\s*[:=]\s*['"`]?([A-Za-z0-9_.\\@-]{1,80})['"`]?(?:[\s,;\/|]+|\s+and\s+)\b(password|pass|pwd|ntlm(?:\s+hash)?|nt\s+hash|hash)\s*[:=]\s*['"`]?([^\s'"`,;]{1,160})['"`]?/gi;
      var mIn;
      var matchedInline = false;
      while ((mIn = inlineRe.exec(line)) !== null) {
        var isNt = /hash|ntlm/i.test(mIn[2]) && /^(?:[0-9a-fA-F]{32}:)?[0-9a-fA-F]{32}$/.test(mIn[3]);
        var secretVal = isNt ? mIn[3].split(':').pop() : mIn[3];
        addBriefingCred(mIn[1], secretVal, cardIp, isNt ? 'NT' : 'PW');
        isBriefing = true;
        matchedInline = true;
      }
      if (matchedInline) {
        pendingCredLabel = '';
        pendingUser = '';
        continue;
      }

      // Single-line "Username: <user>" -> captures pendingUser for subsequent Pass/Password/Hash label or line
      var mUserOnly = /^(?:.*?\b)?(?:username|user\s*name|user|login)\s*[:=]\s*['"`]?([A-Za-z0-9_.\\@-]{1,80})['"`]?\s*$/i.exec(line);
      if (mUserOnly && !/\b(?:password|pass|pwd|hash)\b/i.test(line)) {
        pendingUser = mUserOnly[1];
        pendingCredLabel = '';
        isBriefing = true;
        continue;
      }

      // Single-line "Password: <pass>" / "NTLM Hash: <hash>" paired with pendingUser
      var mPassVal = /^(?:password|pass|pwd|ntlm(?:\s+hash)?|nt\s+hash|hash)\s*[:=]\s*['"`]?([^\s'"`,;]{1,160})['"`]?\s*$/i.exec(line);
      if (mPassVal && pendingUser) {
        var isNtInline = (/hash|ntlm/i.test(line) && /^(?:[0-9a-fA-F]{32}:)?[0-9a-fA-F]{32}$/.test(mPassVal[1])) || /^[0-9a-fA-F]{32}:[0-9a-fA-F]{32}$/.test(mPassVal[1]);
        var secInline = isNtInline ? mPassVal[1].split(':').pop() : mPassVal[1];
        addBriefingCred(pendingUser, secInline, cardIp, isNtInline ? 'NT' : 'PW');
        pendingUser = '';
        pendingCredLabel = '';
        isBriefing = true;
        continue;
      }

      // Value line immediately following a bare standalone label ("User\n\n<user>\nPass\n\n<pass>")
      if (pendingCredLabel === 'user') {
        pendingUser = line.replace(/\s+(?:copy|copied)$/i, '').trim();
        pendingCredLabel = '';
        isBriefing = true;
        continue;
      }
      if (pendingCredLabel === 'pass' || pendingCredLabel === 'nt') {
        if (pendingUser) {
          var rawVal = line.replace(/\s+(?:copy|copied)$/i, '').trim();
          var isNtVal = (pendingCredLabel === 'nt' && /^(?:[0-9a-fA-F]{32}:)?[0-9a-fA-F]{32}$/.test(rawVal))
            || /^[0-9a-fA-F]{32}:[0-9a-fA-F]{32}$/.test(rawVal);
          var secVal = isNtVal ? rawVal.split(':').pop() : rawVal;
          addBriefingCred(pendingUser, secVal, cardIp, isNtVal ? 'NT' : 'PW');
          pendingUser = '';
        }
        pendingCredLabel = '';
        isBriefing = true;
        continue;
      }

      if (credExpectLines > 0) {
        credExpectLines--;
        if (/^no\s+credentials\b|^(?:none|n\/a|nil|-)\s*$/i.test(line)) {
          credExpectLines = 0;
          continue;
        }
        var mCardPair = /^([A-Za-z0-9_.\\@-]{1,80})\s+(?:\/|:)\s+(\S{1,160})$/.exec(line);
        if (mCardPair && !NON_CRED_SLASH_WORDS[mCardPair[1].toLowerCase()] && !NON_CRED_SLASH_WORDS[mCardPair[2].toLowerCase()]) {
          addBriefingCred(mCardPair[1], mCardPair[2], cardIp);
          continue;
        }
      }

      // Standalone "<user> / <password>" line copied from a card
      var mSlashPair = /^([A-Za-z0-9_.\\@-]{2,80})\s+\/\s+(\S{3,160})$/.exec(line);
      if (mSlashPair) {
        var uCand = mSlashPair[1], pCand = mSlashPair[2];
        var uLow = uCand.toLowerCase(), pLow = pCand.toLowerCase();
        if (!NON_CRED_SLASH_WORDS[uLow] && !NON_CRED_SLASH_WORDS[pLow]
          && !isValidIp(uCand) && !isValidIp(pCand) && !/^\d+$/.test(uCand) && !/^\d+$/.test(pCand)) {
          var looksLikeUserOrPass = /[._\\@-]/.test(uCand) || (/[a-z]/.test(pCand) && /[A-Z0-9!@#$%^&*_-]/.test(pCand));
          if (looksLikeUserOrPass) {
            addBriefingCred(uCand, pCand, cardIp);
            isBriefing = true;
          }
        }
      }
    }

    return {
      isBriefing: isBriefing,
      engagementName: engagementName,
      platform: platform,
      machineType: machineType,
      credentials: creds,
      credTokens: credTokens,
      hostMap: briefingHostMap,
    };
  }

  function isBriefingPaste(text) {
    var b = parseBriefingMetadata(text, '');
    return !!(b.isBriefing || (b.credentials && b.credentials.length));
  }

  function parseBulkInput(text, lhost) {
    text = String(text || '');
    var briefing = parseBriefingMetadata(text, lhost);
    var credTokens = briefing.credTokens || {};
    var isNmapScan = /Nmap scan report for|<nmaprun\b|^\s*\d+\/(?:tcp|udp)\s+open\b|\bPorts:\s+\d+\/open\//im.test(text);
    var isOtherToolScan = /^\s*(?:SMB|WINRM|SSH|LDAP|WMI|MSSQL|RDP|FTP)\s+(?:\d{1,3}\.){3}\d{1,3}\s+\d+\b|={3,}\s*OBOL STEP\s+\d+:|\benum4linux\b|Discovered open port\s+\d+\/|(?:\d{1,3}\.){3}\d{1,3}\s+is alive/im.test(text)
      || !!(OBOL.ingest && typeof OBOL.ingest.recognizesTool === 'function' && OBOL.ingest.recognizesTool('', text));
    var hasScanOutput = isNmapScan || isOtherToolScan;
    var hostMap = Object.assign({}, briefing.hostMap || {});
    var scanIps = [], scanIpSeen = {};
    function pushScanIp(ip, hn) {
      if (!isValidIp(ip) || isCidr(ip) || isIgnoredSelfOrBroadcast(ip, lhost)) return;
      if (!scanIpSeen[ip]) { scanIpSeen[ip] = 1; scanIps.push(ip); }
      if (hn && !hostMap[ip]) hostMap[ip] = hn;
    }

    var lines = text.split(/\r?\n/);
    lines.forEach(function (line) {
      if (/\[host down\]|Status:\s*Down/i.test(line)) return;
      var mNmapParen = /Nmap scan report for\s+([^\s()]+)\s+\(((?:\d{1,3}\.){3}\d{1,3})\)/i.exec(line);
      if (mNmapParen) {
        pushScanIp(mNmapParen[2], cleanHostToken(mNmapParen[1], credTokens));
        return;
      }
      var mNmapBare = /Nmap scan report for\s+((?:\d{1,3}\.){3}\d{1,3})\b/i.exec(line);
      if (mNmapBare) {
        pushScanIp(mNmapBare[1], '');
        return;
      }
      var mGrep = /Host:\s+((?:\d{1,3}\.){3}\d{1,3})\s+\(([^)]*)\)/i.exec(line);
      if (mGrep) {
        pushScanIp(mGrep[1], cleanHostToken(mGrep[2], credTokens));
        return;
      }
      var mNxc = /^\s*(?:SMB|WINRM|SSH|LDAP|WMI|MSSQL|RDP|FTP)\s+((?:\d{1,3}\.){3}\d{1,3})\s+\d+\s+([^\s\[*+-]+)/i.exec(line);
      if (mNxc) {
        var nxcHn = cleanHostToken(mNxc[2], credTokens);
        var mDom = /\(domain:([^)\s]+)\)/i.exec(line);
        if (nxcHn && mDom && nxcHn.indexOf('.') < 0 && mDom[1].indexOf('.') > 0) nxcHn = nxcHn + '.' + mDom[1];
        pushScanIp(mNxc[1], nxcHn);
        return;
      }
      // /etc/hosts or "<ip> <hostname>" or "<hostname> <ip>" on a simple non-scan, non-briefing line
      if (/^\s*#/.test(line) || /Nmap|PORT\s+STATE|Host is up|^\s*\d+\/(?:tcp|udp)\b|^\s*\|/i.test(line)) return;
      var trimmed = line.trim();
      if (!trimmed || PORTAL_NOISE_RE.test(trimmed) || PORTAL_HDR_RE.test(trimmed)) return;
      if (/\b(?:credentials|username|password|no credentials were provided|report an issue|view briefing|lab briefing|elapsed lab time|open mykali)\b/i.test(trimmed)) return;
      var tokens = trimmed.split(/[\s,]+/).filter(Boolean);
      if (tokens.length >= 2 && tokens.length <= 6 && tokens.indexOf('/') < 0) {
        var ipTok = '';
        for (var i = 0; i < tokens.length; i++) {
          if (isValidIp(tokens[i]) && !isCidr(tokens[i]) && !isIgnoredSelfOrBroadcast(tokens[i], lhost)) {
            ipTok = tokens[i];
            break;
          }
        }
        if (ipTok && !hostMap[ipTok]) {
          for (var j = 0; j < tokens.length; j++) {
            if (tokens[j] === ipTok) continue;
            var cand = cleanHostToken(tokens[j], credTokens);
            if (cand && (cand.indexOf('.') > 0 || tokens.length <= 3)) {
              hostMap[ipTok] = cand;
              break;
            }
          }
        }
      }
    });

    // XML <host> support
    if (/<nmaprun\b/i.test(text)) {
      var hostBlocks = text.split(/<\/host>/i);
      hostBlocks.forEach(function (hb) {
        if (/<status[^>]*state=["']down["']/i.test(hb)) return;
        var mAddr = /<address[^>]*addr=["']((?:\d{1,3}\.){3}\d{1,3})["'][^>]*addrtype=["']ipv4["']/i.exec(hb)
          || /<address[^>]*addrtype=["']ipv4["'][^>]*addr=["']((?:\d{1,3}\.){3}\d{1,3})["']/i.exec(hb);
        if (mAddr) {
          var mHn = /<hostname[^>]*name=["']([^"']+)["']/i.exec(hb);
          pushScanIp(mAddr[1], mHn ? cleanHostToken(mHn[1], credTokens) : '');
        }
      });
    }

    var allExtracted = extractScope(text, lhost);
    var cidrs = allExtracted.filter(isCidr);
    var hostIps = (hasScanOutput && scanIps.length)
      ? scanIps
      : allExtracted.filter(function (s) { return !isCidr(s); });

    // If user pasted small CIDRs (/28-/32) and no individual IPs, expand them into host IPs
    if (!hostIps.length && cidrs.length) {
      cidrs.forEach(function (c) {
        expandSmallCidr(c, lhost).forEach(function (ip) {
          if (hostIps.indexOf(ip) === -1) hostIps.push(ip);
        });
      });
    }

    var hosts = hostIps.map(function (ip) {
      var hn = hostMap[ip] || '';
      var dom = '';
      if (hn && hn.indexOf('.') > 0) {
        dom = hn.split('.').slice(1).join('.');
      }
      return { ip: ip, hostname: hn, domain: dom };
    });

    // If user pasted a larger subnet CIDR (e.g. 10.10.10.0/24) with no individual host IPs, keep the CIDR as a target scope entry
    if (!hosts.length && cidrs.length) {
      cidrs.forEach(function (c) {
        hosts.push({ ip: c, hostname: '', domain: '' });
      });
    }

    // If user entered standalone hostname(s) (e.g. dc01.corp.local or box.htb) with no IPs/CIDRs
    if (!hosts.length && !cidrs.length && !hasScanOutput) {
      var seenHn = {};
      lines.forEach(function (line) {
        if (/^\s*#/.test(line)) return;
        var trimmed = line.trim();
        if (!trimmed || PORTAL_NOISE_RE.test(trimmed) || PORTAL_HDR_RE.test(trimmed)) return;
        if (/\b(?:credentials|objectives|username|password|assumed\s+breach|penetration\s+test|report an issue|view briefing|lab briefing|elapsed lab time|open mykali)\b/i.test(trimmed)) return;
        var lineToks = trimmed.split(/[\s,]+/).filter(Boolean);
        if (!lineToks.length || lineToks.length > 4) return;
        lineToks.forEach(function (tok) {
          var hn = cleanHostToken(tok, credTokens);
          if (!hn) return;
          if (briefing.isBriefing && !VALID_HOST_TLD_RE.test(hn)) return;
          if ((hn.indexOf('.') > 0 || (lines.length === 1 && !briefing.isBriefing)) && !seenHn[hn.toLowerCase()]) {
            seenHn[hn.toLowerCase()] = 1;
            var dom = hn.indexOf('.') > 0 ? hn.split('.').slice(1).join('.') : '';
            hosts.push({ ip: hn, hostname: hn, domain: dom });
          }
        });
      });
    }

    var creds = briefing.credentials || [];
    if (creds.length === 1 && !creds[0].host && !(creds[0].hosts && creds[0].hosts.length) && hostIps.length === 1) {
      creds[0].host = hostIps[0];
      creds[0].hosts = [hostIps[0]];
    }
    var focusHost = '';
    for (var ci = 0; ci < creds.length; ci++) {
      var cHosts = (creds[ci].hosts && creds[ci].hosts.length) ? creds[ci].hosts : normalizeHostIpList(creds[ci].host);
      for (var chi = 0; chi < cHosts.length; chi++) {
        if (hostIps.indexOf(cHosts[chi]) >= 0) {
          focusHost = cHosts[chi];
          break;
        }
      }
      if (focusHost) break;
    }
    if (!focusHost && hostIps.length) focusHost = hostIps[0];

    var scope = hostIps.concat(cidrs);
    if (!scope.length && hosts.length) {
      scope = hosts.map(function (h) { return h.ip; });
    }
    return {
      scope: scope,
      hosts: hosts,
      cidrs: cidrs,
      hasScanOutput: hasScanOutput,
      isBriefing: briefing.isBriefing,
      engagementName: briefing.engagementName,
      platform: briefing.platform,
      machineType: briefing.machineType,
      credentials: creds,
      focusHost: focusHost,
    };
  }

  // Seed Assumed-Breach / briefing credentials as possessed material (credential.plaintext + credential.available,
  // never faking service login or admin proof), bind them to their target host(s), and arm the console.
  function seedBriefingCredentials(creds, hosts, sourceLabel) {
    if (!Array.isArray(creds) || !creds.length) return { added: 0, focusHost: '', credentials: [] };
    var SUP = (OBOL.facts && OBOL.facts.ProofState && OBOL.facts.ProofState.SUPPORTED) || 'supported';
    var hostList = Array.isArray(hosts) ? hosts : [];
    var lookup = buildHostAliasLookup(hostList);
    var hostIpList = lookup.ipList;
    var firstHostIp = hostIpList[0] || '';

    function resolveCredTargetIps(c) {
      var rawList = (c && Array.isArray(c.hosts) && c.hosts.length)
        ? c.hosts
        : String((c && c.host) || '').split(/[\s,;]+/).filter(Boolean);
      var out = [], seen = {};
      rawList.forEach(function (tok) {
        var cleanTok = String(tok || '').trim().replace(/^host:/i, '');
        if (!cleanTok) return;
        var resolved = lookup.byAlias[cleanTok.toLowerCase()] || (isValidIp(cleanTok) && !isCidr(cleanTok) ? cleanTok : '');
        if (resolved && !seen[resolved]) {
          seen[resolved] = 1;
          out.push(resolved);
        }
      });
      if (!out.length && c && c.allHosts && hostIpList.length) return hostIpList.slice();
      if (!out.length && c && !c.domain && hostIpList.length) return hostIpList.slice();
      return out;
    }

    var focusHost = '';
    creds.forEach(function (c) {
      if (focusHost || !c) return;
      var cIps = resolveCredTargetIps(c);
      for (var i = 0; i < cIps.length; i++) {
        if (!hostIpList.length || hostIpList.indexOf(cIps[i]) >= 0) {
          focusHost = cIps[i];
          break;
        }
      }
    });
    if (!focusHost) focusHost = firstHostIp;

    var factsToAdd = [];
    var credRecords = [];
    creds.forEach(function (c) {
      if (!c || !c.user || (!c.password && !c.nthash)) return;
      var boundIps = resolveCredTargetIps(c);
      var primaryIp = boundIps[0] || '';
      var effectiveForHost = c.forHost || ((boundIps.length === 1 && !c.allHosts) ? primaryIp : '');
      var primaryScope = primaryIp ? ('host:' + primaryIp) : (c.domain ? ('domain:' + c.domain) : 'host:target');
      var factScopes = boundIps.length
        ? boundIps.map(function (ip) { return 'host:' + ip; })
        : (c.domain ? ['domain:' + c.domain] : ['host:target']);
      var val = {
        user: c.user,
        method: 'briefing',
      };
      if (effectiveForHost) val.forHost = effectiveForHost;
      if (c.domain) val.domain = c.domain;
      if (c.nthash && !c.password) {
        val.nthash = c.nthash;
        val.hash = c.nthash;
      } else {
        val.password = c.password;
      }
      factScopes.forEach(function (scope) {
        if (c.nthash && !c.password) {
          factsToAdd.push(OBOL.facts.makeFact({ kind: 'credential.ntlm_hash', scope: scope, value: val, state: SUP, source: sourceLabel || 'briefing' }));
          factsToAdd.push(OBOL.facts.makeFact({ kind: 'hash.ntlm', scope: scope, value: { user: c.user, domain: c.domain || '', nthash: c.nthash, hash: c.nthash, entries: [{ user: c.user, domain: c.domain || '', nthash: c.nthash }] }, state: SUP, source: sourceLabel || 'briefing' }));
          factsToAdd.push(OBOL.facts.makeFact({ kind: 'credential.available', scope: scope, value: val, state: SUP, source: sourceLabel || 'briefing' }));
        } else {
          factsToAdd.push(OBOL.facts.makeFact({ kind: 'credential.plaintext', scope: scope, value: val, state: SUP, source: sourceLabel || 'briefing' }));
          factsToAdd.push(OBOL.facts.makeFact({ kind: 'credential.password', scope: scope, value: val, state: SUP, source: sourceLabel || 'briefing' }));
          factsToAdd.push(OBOL.facts.makeFact({ kind: 'credential.available', scope: scope, value: val, state: SUP, source: sourceLabel || 'briefing' }));
        }
      });
      var mat = (OBOL.context && OBOL.context.material)
        ? OBOL.context.material({ user: c.user, domain: c.domain || '', password: c.password || '', nthash: c.nthash || '', secretType: c.secretType || (c.nthash ? 'NT' : 'PW'), method: 'briefing', forHost: effectiveForHost || undefined }, primaryScope)
        : null;
      credRecords.push({
        id: mat ? mat.id : ('cred-' + Date.now().toString(36) + '-' + credRecords.length),
        user: c.user,
        domain: c.domain || '',
        secret: c.password || '',
        nthash: c.nthash || '',
        secretType: c.secretType || (c.nthash ? 'NT' : 'PW'),
        source: 'briefing',
        method: 'briefing',
        scope: primaryScope,
        forHost: effectiveForHost || undefined,
        host: boundIps.join(', '),
        hosts: boundIps,
        allHosts: !!c.allHosts,
      });
    });

    if (!credRecords.length) return { added: 0, focusHost: focusHost, credentials: [] };

    OBOL.store.update(function (e) {
      e.credentials = e.credentials || [];
      credRecords.forEach(function (cr) {
        var existing = e.credentials.find(function (x) {
          return (x.id && x.id === cr.id) || (
            String(x.user || '').toLowerCase() === cr.user.toLowerCase()
            && String(x.domain || '').toLowerCase() === cr.domain.toLowerCase()
            && String(x.secret || x.password || '') === cr.secret
            && String(x.nthash || '') === cr.nthash
          );
        });
        if (existing) {
          if (cr.forHost && !existing.forHost) existing.forHost = cr.forHost;
          if (cr.hosts && cr.hosts.length) {
            var mergedHosts = Array.isArray(existing.hosts) ? existing.hosts.slice() : normalizeHostIpList(existing.host);
            cr.hosts.forEach(function (hip) { if (mergedHosts.indexOf(hip) < 0) mergedHosts.push(hip); });
            existing.hosts = mergedHosts;
          }
        } else {
          e.credentials.push({
            id: cr.id,
            user: cr.user,
            domain: cr.domain,
            secret: cr.secret,
            nthash: cr.nthash,
            secretType: cr.secretType,
            source: 'briefing',
            method: 'briefing',
            scope: cr.scope,
            forHost: cr.forHost || undefined,
            hosts: cr.hosts && cr.hosts.length ? cr.hosts.slice() : undefined,
          });
        }
      });
      if (focusHost) {
        e.params = e.params || {};
        e.params.target = focusHost;
        var unscannedCount = (e.targets || []).filter(function (t) {
          var tip = t && (t.ip || t.id);
          if (!tip) return false;
          return !(e.facts || []).some(function (f) {
            return f && f.state === 'supported' && f.scope === 'host:' + tip && (f.kind === 'ports.open' || f.kind === 'scan.nmap.quick');
          });
        }).length;
        e.activeTarget = ((e.targets || []).length >= 2 && unscannedCount >= 2) ? null : focusHost;
      }
    }, sourceLabel || 'briefing');

    if (factsToAdd.length && OBOL.store && OBOL.store.addFacts) {
      OBOL.store.addFacts(factsToAdd, sourceLabel || 'briefing', focusHost || undefined);
    }

    OBOL.store.update(function (e) {
      if (OBOL.context && OBOL.context.select) {
        e.contextSelections = e.contextSelections || { version: 1, byTarget: {}, targetDomains: {} };
        var byTgt = e.contextSelections.byTarget = e.contextSelections.byTarget || {};
        credRecords.forEach(function (cr) {
          var selHosts = (cr.hosts && cr.hosts.length) ? cr.hosts : (hostIpList.length ? hostIpList : (focusHost ? [focusHost] : []));
          selHosts.forEach(function (hip) {
            if (!byTgt[hip]) {
              try { OBOL.context.select(e, cr.id, hip); } catch (err) {}
            }
          });
        });
        var activeIp = String((e.params && e.params.target) || e.activeTarget || focusHost || '').trim();
        var focusCred = credRecords.find(function (cr) {
          return (cr.hosts && cr.hosts.indexOf(activeIp) >= 0) || cr.host === activeIp || !cr.host;
        }) || credRecords[0];
        if (activeIp && focusCred && !byTgt[activeIp]) {
          try { OBOL.context.select(e, focusCred.id, activeIp); } catch (err) {}
        } else if (!hostIpList.length && focusCred) {
          try { OBOL.context.select(e, focusCred.id); } catch (err) {}
        }
      } else if (credRecords[0]) {
        e.params = e.params || {};
        e.params.username = credRecords[0].user;
        if (credRecords[0].domain) e.params.domain = credRecords[0].domain;
        if (credRecords[0].secret) { e.params.password = credRecords[0].secret; e.params.nthash = ''; }
        else if (credRecords[0].nthash) { e.params.nthash = credRecords[0].nthash; e.params.password = ''; }
      }
    }, 'briefing-credential-selection');

    return { added: credRecords.length, credsAdded: credRecords.length, focusHost: focusHost, credentials: credRecords };
  }

  function parseAssumedBreachInputs(userRaw, secretRaw, scopeRaw, fallbackOrOpts, hostsArg) {
    var u = String(userRaw == null ? '' : userRaw).trim();
    var s = String(secretRaw == null ? '' : secretRaw).trim();
    var sc = String(scopeRaw == null ? '' : scopeRaw).trim();
    if (!u || !s) return [];
    var fallbackHost = '';
    var hostsList = [];
    if (Array.isArray(fallbackOrOpts)) {
      hostsList = fallbackOrOpts;
    } else if (fallbackOrOpts && typeof fallbackOrOpts === 'object') {
      hostsList = Array.isArray(fallbackOrOpts.hosts) ? fallbackOrOpts.hosts : [];
      fallbackHost = String(fallbackOrOpts.fallbackHost || '').trim();
    } else {
      fallbackHost = String(fallbackOrOpts || '').trim();
      hostsList = Array.isArray(hostsArg) ? hostsArg : [];
    }
    if (!hostsList.length && OBOL.store && typeof OBOL.store.active === 'function') {
      var actEng = OBOL.store.active();
      if (actEng && Array.isArray(actEng.targets)) hostsList = actEng.targets;
    }
    var lookup = buildHostAliasLookup(hostsList);

    var domFromUser = '';
    if (u.indexOf('\\') >= 0) {
      var up = u.split('\\');
      domFromUser = up.shift().trim();
      u = up.join('\\').trim();
    } else if (u.indexOf('@') > 0) {
      domFromUser = u.slice(u.indexOf('@') + 1).trim();
      u = u.slice(0, u.indexOf('@')).trim();
    }
    if (!u) return [];
    var mLmNt = /^(?:[0-9a-fA-F]{32})?:([0-9a-fA-F]{32})$/.exec(s);
    var isBareNt = !mLmNt && /^[0-9a-fA-F]{32}$/.test(s);
    var isNt = Boolean(mLmNt || isBareNt);
    var ntVal = mLmNt ? mLmNt[1].toLowerCase() : (isBareNt ? s.toLowerCase() : '');
    var pwVal = isNt ? '' : s;

    var boundHosts = [], seenHost = {};
    var domain = '';
    var allHosts = false;
    function pushBoundHost(ip) {
      if (ip && !seenHost[ip]) { seenHost[ip] = 1; boundHosts.push(ip); }
    }

    if (sc) {
      var scopeTokens = sc.split(/[\s,;]+/).filter(Boolean);
      scopeTokens.forEach(function (rawTok) {
        var tok = rawTok.replace(/^(?:host|domain):/i, '').trim();
        if (!tok) return;
        if (/^(?:all|\*)$/i.test(tok)) {
          allHosts = true;
          return;
        }
        if (isValidIp(tok) && !isCidr(tok)) {
          pushBoundHost(tok);
          return;
        }
        var mappedIp = lookup.byAlias[tok.toLowerCase()];
        if (mappedIp) {
          pushBoundHost(mappedIp);
          return;
        }
        if (!domain) domain = tok;
      });
      if (allHosts && lookup.ipList.length) {
        lookup.ipList.forEach(pushBoundHost);
      }
    } else if (!domFromUser) {
      if (lookup.ipList.length > 1) {
        allHosts = true;
        lookup.ipList.forEach(pushBoundHost);
      } else if (lookup.ipList.length === 1) {
        pushBoundHost(lookup.ipList[0]);
      } else if (fallbackHost && isValidIp(fallbackHost) && !isCidr(fallbackHost)) {
        pushBoundHost(fallbackHost);
      }
    }

    if (!domain && domFromUser) domain = domFromUser;

    return [{
      user: u,
      username: u,
      domain: domain,
      password: pwVal,
      nthash: ntVal,
      secret: isNt ? ntVal : pwVal,
      secretType: isNt ? 'NT' : 'PW',
      host: boundHosts.join(', '),
      hosts: boundHosts,
      allHosts: allHosts,
      source: 'briefing'
    }];
  }

  function mergeCredentialLists(baseList, extraList) {
    var out = [], seen = {};
    (baseList || []).concat(extraList || []).forEach(function (c) {
      if (!c) return;
      var u = String(c.user || c.username || '').trim();
      var sec = String(c.nthash || c.password || c.secret || '').trim();
      if (!u || !sec) return;
      var st = (c.nthash || c.secretType === 'NT') ? 'NT' : 'PW';
      var dom = String(c.domain || '').trim();
      var cHosts = (Array.isArray(c.hosts) && c.hosts.length) ? normalizeHostIpList(c.hosts) : normalizeHostIpList(c.host);
      var k = u.toLowerCase() + '\x00' + dom.toLowerCase() + '\x00' + (st === 'NT' ? sec.toLowerCase() : sec) + '\x00' + st;
      if (seen[k]) {
        var prevHosts = seen[k].hosts || normalizeHostIpList(seen[k].host);
        cHosts.forEach(function (hip) { if (prevHosts.indexOf(hip) < 0) prevHosts.push(hip); });
        seen[k].hosts = prevHosts;
        seen[k].host = prevHosts.join(', ');
        if (c.allHosts) seen[k].allHosts = true;
        if (!seen[k].domain && dom) seen[k].domain = dom;
        return;
      }
      var rec = {
        user: u,
        username: u,
        domain: dom,
        password: st === 'NT' ? '' : (c.password || sec),
        nthash: st === 'NT' ? (c.nthash || sec).toLowerCase() : '',
        secret: st === 'NT' ? (c.nthash || sec).toLowerCase() : (c.password || sec),
        secretType: st,
        host: cHosts.join(', '),
        hosts: cHosts,
        allHosts: !!c.allHosts,
        source: c.source || 'briefing'
      };
      seen[k] = rec;
      out.push(rec);
    });
    return out;
  }

  function buildKaliPrepCmd(workdirRaw, nameRaw, scopeRaw, lhostRaw) {
    var cleanWd = (OBOL.workspace && OBOL.workspace.sanitizeRoot)
      ? OBOL.workspace.sanitizeRoot(workdirRaw || '')
      : String(workdirRaw || '').trim();
    if (!cleanWd) {
      var trimmedName = String(nameRaw || '').trim();
      if (trimmedName) {
        cleanWd = (OBOL.workspace && OBOL.workspace.join)
          ? OBOL.workspace.join(OBOL.workspace.DEFAULT_BASE, OBOL.workspace.slugify(trimmedName) || 'engagement')
          : ('~/engagements/' + trimmedName.toLowerCase().replace(/[^a-z0-9._-]+/g, '-'));
      } else {
        cleanWd = workdirHint();
      }
    }
    var cmd = (OBOL.workspace && OBOL.workspace.scaffold)
      ? OBOL.workspace.scaffold({ workspace: { root: cleanWd } })
      : ('mkdir -p ' + cleanWd + '/{scans,loot,exploit,www,proof} && cd ' + cleanWd);
    var parsed = parseBulkInput(String(scopeRaw || ''), String(lhostRaw || ''));
    var namesByIp = {}, ipOrder = [];
    function addPair(ip, hn) {
      if (!ip || !isValidIp(ip) || isCidr(ip) || isIgnoredSelfOrBroadcast(ip, lhostRaw)) return;
      var safeHn = cleanHostToken(hn);
      if (!safeHn || safeHn.toLowerCase() === ip.toLowerCase()) return;
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]*[A-Za-z0-9]$/.test(safeHn)) return;
      if (!namesByIp[ip]) {
        namesByIp[ip] = [];
        ipOrder.push(ip);
      }
      var exists = namesByIp[ip].some(function (x) { return x.toLowerCase() === safeHn.toLowerCase(); });
      if (!exists) namesByIp[ip].push(safeHn);
    }
    (parsed.hosts || []).forEach(function (h) {
      if (h && h.ip && h.hostname) addPair(h.ip, h.hostname);
    });
    String(scopeRaw || '').split(/\r?\n/).forEach(function (line) {
      if (/^\s*#/.test(line) || /Nmap|PORT\s+STATE|Host is up|^\s*\d+\/(?:tcp|udp)\b|^\s*\|/i.test(line)) return;
      var trimmed = line.trim();
      if (!trimmed || PORTAL_NOISE_RE.test(trimmed) || PORTAL_HDR_RE.test(trimmed)) return;
      if (/\b(?:credentials|username|password|no credentials were provided|report an issue|view briefing|lab briefing|elapsed lab time|open mykali)\b/i.test(trimmed)) return;
      var toks = trimmed.split(/[\s,]+/).filter(Boolean);
      if (toks.length < 2 || toks.length > 6) return;
      var lineIp = '';
      for (var i = 0; i < toks.length; i++) {
        if (isValidIp(toks[i]) && !isCidr(toks[i]) && !isIgnoredSelfOrBroadcast(toks[i], lhostRaw)) {
          lineIp = toks[i];
          break;
        }
      }
      if (!lineIp) return;
      for (var j = 0; j < toks.length; j++) {
        if (toks[j] === lineIp) continue;
        addPair(lineIp, toks[j]);
      }
    });
    ipOrder.forEach(function (ip) {
      var hns = namesByIp[ip];
      if (!hns || !hns.length) return;
      var entry = ip + ' ' + hns.join(' ');
      cmd += " && (grep -qF '" + entry + "' /etc/hosts || echo '" + entry + "' | sudo tee -a /etc/hosts >/dev/null)";
    });
    return cmd;
  }

  function renderScopePreviewHtml(parsed, overrideCreds) {
    if (!parsed) return '';
    var hosts = parsed.hosts || [];
    var cidrs = parsed.cidrs || [];
    var creds = Array.isArray(overrideCreds) && overrideCreds.length ? overrideCreds : (parsed.credentials || []);
    if (!hosts.length && !cidrs.length && !creds.length && !parsed.hasScanOutput && !parsed.engagementName && !parsed.platform) {
      return '';
    }
    var chips = [];
    if (hosts.length) {
      var shownHosts = hosts.slice(0, 4).map(function (h) {
        return h.hostname && h.hostname !== h.ip ? (h.ip + ' (' + h.hostname + ')') : h.ip;
      }).join(', ');
      if (hosts.length > 4) shownHosts += ' +' + (hosts.length - 4) + ' more';
      chips.push('<span class="eng-prev-chip is-ok"><strong>' + hosts.length + ' Target' + (hosts.length === 1 ? '' : 's') + ':</strong> ' + esc(shownHosts) + '</span>');
    } else if (parsed.isBriefing) {
      chips.push('<span class="eng-prev-chip is-warn"><strong>No Target IPs Yet:</strong> Paste the Credentials tab or machine IPs here too</span>');
    }
    if (creds.length) {
      var credDesc = creds.map(function (c) {
        var who = (c.domain ? (c.domain + '\\') : '') + c.user;
        var sec = c.nthash ? ('NT:' + c.nthash.slice(0, 8) + '...') : c.password;
        var hostStr = (c.hosts && c.hosts.length) ? c.hosts.join(', ') : (c.host || '');
        var bind = c.allHosts && (!hostStr || hostStr.split(',').length > 1)
          ? (' -> All Scope Hosts (' + (c.hosts ? c.hosts.length : hosts.length) + ')')
          : (hostStr ? (' -> ' + hostStr) : (c.domain ? (' -> ' + c.domain) : ''));
        return who + ' / ' + sec + bind;
      }).join('; ');
      chips.push('<span class="eng-prev-chip is-cred"><strong>' + creds.length + ' Starting Cred' + (creds.length === 1 ? '' : 's') + ' (Auto-Armed):</strong> <code>' + esc(credDesc) + '</code></span>');
    }
    if (parsed.focusHost && creds.some(function (c) {
      var ch = (c.hosts && c.hosts.length) ? c.hosts : normalizeHostIpList(c.host);
      return ch.indexOf(parsed.focusHost) >= 0;
    })) {
      chips.push('<span class="eng-prev-chip is-focus"><strong>Initial Focus:</strong> ' + esc(parsed.focusHost) + '</span>');
    }
    if (parsed.hasScanOutput) {
      chips.push('<span class="eng-prev-chip is-scan"><strong>Scan Output Detected:</strong> Open ports &amp; services will mint on launch</span>');
    }
    if (parsed.engagementName) {
      chips.push('<span class="eng-prev-chip"><strong>Run:</strong> ' + esc(parsed.engagementName) + '</span>');
    }
    if (parsed.platform && OBOL.profile && OBOL.profile.PRESETS && OBOL.profile.PRESETS[parsed.platform]) {
      chips.push('<span class="eng-prev-chip"><strong>Profile:</strong> ' + esc(OBOL.profile.PRESETS[parsed.platform].name) + '</span>');
    }
    return '<span class="eng-prev-kicker">Detected from paste:</span>' + chips.join('');
  }

  function ingestScanBlocks(text, defaultIp, doneCb) {
    if (!(OBOL.ingest && OBOL.ingest.ensureParsers)) { if (doneCb) doneCb(0); return; }
    OBOL.ingest.ensureParsers().then(function (okp) {
      if (!okp || !OBOL.ingest.run) { if (doneCb) doneCb(0); return; }
      var totalAdded = 0;
      var raw = String(text || '');
      var isPureNmap = /Nmap scan report for|<nmaprun\b|^\s*\d+\/(?:tcp|udp)\s+open\b|\bPorts:\s+\d+\/open\//im.test(raw)
        && !/={3,}\s*OBOL STEP\s+\d+:/i.test(raw);
      if (!isPureNmap && OBOL.ingest.importSession) {
        var sRes = OBOL.ingest.importSession(raw, { target: defaultIp || 'auto' });
        if (doneCb) doneCb((sRes && sRes.added) || 0, sRes);
        return;
      }
      var reportChunks = raw.split(/(?=^Nmap scan report for\b)/im);
      var hostBlocks = [];
      if (reportChunks.length > 1) {
        var preamble = '';
        reportChunks.forEach(function (chunk) {
          if (!/^Nmap scan report for\b/i.test(chunk.trim())) {
            preamble += chunk;
            return;
          }
          if (/^Nmap scan report for[^\r\n]*\[host down\]/i.test(chunk.trim())) return;
          var mIp = /Nmap scan report for\s+(?:[^\s()]+\s+\()?((?:\d{1,3}\.){3}\d{1,3})\)?/i.exec(chunk);
          var bip = mIp ? mIp[1] : defaultIp;
          hostBlocks.push({ ip: bip, text: (preamble ? (preamble + '\n' + chunk) : chunk) });
          preamble = '';
        });
      }
      if (!hostBlocks.length) {
        hostBlocks.push({ ip: defaultIp, text: raw });
      }
      hostBlocks.forEach(function (b) {
        var r = OBOL.ingest.run({
          text: b.text,
          command: 'nmap',
          scope: b.ip ? ('host:' + b.ip) : undefined,
          source: 'paste',
          quiet: true,
        });
        totalAdded += (r && r.added) || 0;
      });
      if (doneCb) doneCb(totalAdded);
    }).catch(function () { if (doneCb) doneCb(0); });
  }

  function importBulkTargets(text, doneCb) {
    if (/OBOL-ARSENAL|OBOL-WS-SNAPSHOT/i.test(String(text || '')) && OBOL.ingest && OBOL.ingest.ensureParsers) {
      OBOL.ingest.ensureParsers().then(function (okp) {
        var sRes = (okp && OBOL.ingest.importSession) ? OBOL.ingest.importSession(text, { target: 'auto' }) : OBOL.ingest.run({ text: text });
        if (sRes && sRes.ok && ((sRes.arsenal && sRes.arsenal.ok) || (sRes.workspaceSync && sRes.workspaceSync.ok) || sRes.added > 0)) {
          if (doneCb) doneCb({ ok: true, added: (sRes.hosts || []).length, updated: 0, cidrs: 0, scanFacts: sRes.added || 0, arsenal: sRes.arsenal, workspaceSync: sRes.workspaceSync });
          return;
        }
        if (doneCb) doneCb({ ok: false, added: 0, updated: 0 });
      });
      return;
    }
    var eng = OBOL.store.active() || {};
    var lhost = (eng.params && eng.params.lhost) || '';
    var parsed = parseBulkInput(text, lhost);
    if (!parsed.hosts.length && !parsed.cidrs.length && !(parsed.credentials && parsed.credentials.length)) {
      if (OBOL.ingest && OBOL.ingest.ensureParsers) {
        OBOL.ingest.ensureParsers().then(function (okp) {
          var sRes = (okp && OBOL.ingest.importSession) ? OBOL.ingest.importSession(text, { target: 'auto' }) : null;
          if (sRes && sRes.ok && (sRes.added > 0 || (sRes.arsenal && sRes.arsenal.ok) || (sRes.workspaceSync && sRes.workspaceSync.ok))) {
            if (doneCb) doneCb({ ok: true, added: (sRes.hosts || []).length, updated: 0, cidrs: 0, scanFacts: sRes.added || 0, arsenal: sRes.arsenal, workspaceSync: sRes.workspaceSync });
            return;
          }
          if (doneCb) doneCb({ ok: false, added: 0, updated: 0 });
        });
        return;
      }
      if (doneCb) doneCb({ ok: false, added: 0, updated: 0 });
      return;
    }
    var added = 0, updated = 0;
    var factsToAdd = [];
    var SUP = (OBOL.facts && OBOL.facts.ProofState && OBOL.facts.ProofState.SUPPORTED) || 'supported';
    OBOL.store.update(function (e) {
      e.targets = e.targets || [];
      e.params = e.params || {};
      if (parsed.scope.length) e.params.scope_defined = true;
      if (!isConfigured(e)) {
        e.profile = e.profile || {};
        if (parsed.engagementName && !e.profile.staged_name) e.profile.staged_name = parsed.engagementName;
        if (parsed.platform && (!e.profile.platform || e.profile.platform === 'custom')) {
          e.profile.platform = parsed.platform;
          e.params.platform = parsed.platform;
        }
      }
      parsed.hosts.forEach(function (h, idx) {
        var existing = e.targets.find(function (t) { return (t.ip || t.id) === h.ip; });
        if (existing) {
          if (h.hostname && !existing.hostname) { existing.hostname = h.hostname; updated++; }
        } else {
          e.targets.push({ id: 't-' + Date.now().toString(36) + '-' + idx, ip: h.ip, hostname: h.hostname || '', os: '' });
          added++;
        }
        if (!e.params.target) {
          e.params.target = h.ip;
          e.activeTarget = h.ip;
        }
        var sc = 'host:' + h.ip;
        factsToAdd.push(OBOL.facts.makeFact({ kind: 'target.configured', scope: sc, source: 'targets' }));
        if (h.hostname) {
          factsToAdd.push(OBOL.facts.makeFact({ kind: 'host.hostname', scope: sc, value: { name: h.hostname.split('.')[0], fqdn: h.hostname }, state: SUP, source: 'targets' }));
        }
        if (h.domain) {
          factsToAdd.push(OBOL.facts.makeFact({ kind: 'host.domain', scope: sc, value: { domain: h.domain }, state: SUP, source: 'targets' }));
        }
      });
      if (parsed.focusHost) {
        e.params.target = parsed.focusHost;
        e.activeTarget = (e.targets.length >= 2 && !parsed.hasNmapReport) ? null : parsed.focusHost;
      } else if (e.targets.length >= 2 && !parsed.hasNmapReport) {
        e.activeTarget = null;
      }
    }, 'targets');
    if (factsToAdd.length) OBOL.store.addFacts(factsToAdd, 'facts');

    var credRes = seedBriefingCredentials(parsed.credentials, parsed.hosts.length ? parsed.hosts : (OBOL.store.active().targets || []), 'targets');

    var finish = function (scanFactsAdded) {
      if (OBOL.app && OBOL.app.renderSidebar) OBOL.app.renderSidebar();
      if (OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
      if (doneCb) doneCb({
        ok: true,
        added: added,
        updated: updated,
        cidrs: parsed.cidrs.length,
        scanFacts: scanFactsAdded || 0,
        credsAdded: credRes.credsAdded || 0,
        focusHost: credRes.focusHost || parsed.focusHost || '',
        engagementName: parsed.engagementName || '',
        platform: parsed.platform || '',
      });
    };

    if (parsed.hasScanOutput) {
      var defIp = (parsed.hosts[0] && parsed.hosts[0].ip) || ((OBOL.store.active().params || {}).target) || '';
      ingestScanBlocks(text, defIp, finish);
    } else {
      finish(0);
    }
  }

  function platformCards(selected) {
    return OBOL.profile.listPresets().map(function (p) {
      var badgeCls = p.exam ? 'exam' : (p.id === 'client' ? 'client' : 'lab');
      var badgeTxt = p.exam ? 'EXAM' : (p.id === 'client' ? 'CLIENT' : 'LAB');
      var objText = p.objective_label || (p.flag_names && p.flag_names.length ? p.flag_names.join(', ') : 'Full Compromise');
      return '<label class="pf-card' + (p.id === selected ? ' sel' : '') + '">'
        + '<input type="radio" name="pf-platform" value="' + esc(p.id) + '"' + (p.id === selected ? ' checked' : '') + '>'
        + '<span class="pf-card-top">'
        + '  <span class="pf-name">' + esc(p.name) + '</span>'
        + '  <span class="pf-badge ' + badgeCls + '">' + badgeTxt + '</span>'
        + '</span>'
        + '<span class="pf-flags">' + esc(objText) + '</span>'
        + '</label>';
    }).join('');
  }

  function oscpScoringOptions(selected) {
    var sel = selected === 'legacy_all_or_nothing' ? 'legacy_all_or_nothing' : 'oscp_plus';
    return '<option value="oscp_plus"' + (sel === 'oscp_plus' ? ' selected' : '') + '>OSCP+ Partial AD (10 + 10 + 20)</option>'
      + '<option value="legacy_all_or_nothing"' + (sel === 'legacy_all_or_nothing' ? ' selected' : '') + '>Legacy AD (40 All-or-Nothing)</option>';
  }

  function workdirHint() {
    var sel = ((OBOL.store.active() || {}).profile || {}).platform || 'custom';
    return OBOL.workspace.join(OBOL.workspace.DEFAULT_BASE, OBOL.profile.isExamPlatform(sel) ? 'exam' : 'box');
  }

  function isConfigured(eng) {
    if (OBOL.store && typeof OBOL.store.isConfigured === 'function') return OBOL.store.isConfigured(eng);
    if (!eng) return false;
    var n = eng.name != null ? String(eng.name).trim() : '';
    return !!n && !/^(untitled run|new engagement|no run yet|set up engagement\.{0,3})$/i.test(n);
  }

  function ago(at) {
    if (!at) return '';
    var s = Math.max(0, Math.floor((Date.now() - at) / 1000));
    if (s < 60) return 'Just Now';
    var m = Math.floor(s / 60); if (m < 60) return m + 'm ago';
    var h = Math.floor(m / 60); if (h < 24) return h + 'h ago';
    return Math.floor(h / 24) + 'd ago';
  }

  // Compact Loadout readiness pill for the Hub command bar
  function loadoutStatusPill() {
    var p; try { p = JSON.parse(localStorage.getItem('obol.arsenal-profile') || 'null'); } catch (e) { p = null; }
    var sum = OBOL._arsenalSummary ? OBOL._arsenalSummary(p) : null;
    var total = sum ? sum.total : 0, ready = sum ? sum.ready : 0;
    if (!sum) {
      var A = OBOL.ARSENAL || {}, seen = {};
      Object.keys(A).forEach(function (k) {
        var e = A[k]; if (!e || seen[e.key] || e.manual) return; seen[e.key] = 1;
        total++;
        var pres = e.class === 'builtin' || (p && ((p.tools && p.tools[e.key] && p.tools[e.key].present)
          || (p.staged || []).indexOf(e.dest || '') >= 0 || (p.digests && p.digests[e.key])));
        if (pres) ready++;
      });
    }
    if (p) {
      return '<a class="hb-lo-pill is-ok" href="#/loadout" title="Attack box Loadout synced - click to inspect">'
        + '<span class="hb-lo-dot">●</span> Loadout Stocked (' + ready + '/' + total + ')</a>';
    }
    return '<a class="hb-lo-pill is-warn" href="#/loadout" title="Stock or sync your Kali attack box">'
      + '<span class="hb-lo-dot">●</span> Step 0: Sync Loadout &rarr;</a>';
  }

  // Top Command Bar: houses the Engagement Library drawer, In-Place Run Editor toggle, New Run toggle, and Manage/Reset disclosure.
  function topCommandBar(configured) {
    var engs = (OBOL.store.listEngagements && OBOL.store.listEngagements()) || [];
    return '<div class="eng-library hb-cmdbar">'
      + '<div class="hb-cmdbar-left">'
      + '  <h1 class="route-h1 hb-route-h1">' + (configured ? 'Engagement Hub' : 'Launch Engagement') + '</h1>'
      + loadoutStatusPill()
      + '</div>'
      + '<div class="hb-cmdbar-right">'
      + '  <details class="eng-lib-drawer">'
      + '    <summary class="cr-btn-glass small hb-cmd-sum">&#8644; Switch / Library <span class="hb-cmd-count">' + engs.length + '</span></summary>'
      + '    <div class="eng-lib-popover">'
      + '      <div class="eng-lib-pop-h"><strong>Saved Engagements</strong><span class="muted small">Stored locally in this browser</span></div>'
      +        libraryList()
      + '    </div>'
      + '  </details>'
      + '  <button type="button" class="cr-btn-glass small" id="hb-import-json" title="Import saved engagement or workspace .json file">' + (OBOL.ic ? OBOL.ic('upload') + ' ' : '') + 'Import .json</button>'
      + '  <input type="file" id="hb-import-file" accept=".json,application/json" hidden>'
      + (configured
          ? '<button type="button" class="cr-btn-glass small' + (_showEditRun ? ' is-open' : '') + '" id="hb-toggle-edit">&#9881; Edit Run / LHOST</button>'
            + '<button type="button" class="cr-btn-neon neon-emerald small" id="hb-toggle-new">' + (_showNewSetup ? 'Close Setup ✕' : '+ New Engagement') + '</button>'
          : '')
      + '  <details class="eng-danger-toggle">'
      + '    <summary class="cr-btn-glass small hb-cmd-sum hb-danger-sum">Manage / Reset</summary>'
      + '    <div class="eng-danger">'
      + '      <div class="eng-danger-item"><div class="eng-danger-txt"><strong>Delete All Engagements</strong>'
      + '      <span>Remove every saved run and its evidence. Keeps your skin &amp; appearance settings.</span></div>'
      + '      <button class="btn-danger" id="eng-clear">Delete All Engagements</button></div>'
      + '      <div class="eng-danger-item"><div class="eng-danger-txt"><strong>Full Reset</strong>'
      + '      <span>Erase <em>everything</em> OBOL saved in this browser (engagements, screenshots, and settings) and start completely fresh. A hard refresh (Ctrl+F5) does not do this.</span></div>'
      + '      <button class="btn-danger btn-danger-strong" id="eng-reset">Full Reset, Erase All Data</button></div>'
      + '    </div>'
      + '  </details>'
      + '</div>'
      + '</div>';
  }

  // In-Place Run Editor Drawer (edit active engagement name, working dir, LHOST, interface, default ports & OSCP scoring without creating a new run)
  function editRunDrawer(eng) {
    if (!eng) return '';
    var prof = eng.profile || {};
    var params = eng.params || {};
    var root = (eng.workspace && eng.workspace.root) || '';
    var iface = params.lhost_iface || 'tun0';
    var curLport = (eng.ports && eng.ports.defaultLport) || params.lport || '443';
    var curHttpPort = (eng.ports && eng.ports.pinnedStagingPort) || params.http_port || params.lhttp_port || '80';
    var showScoring = prof.platform === 'oscp' || prof.platform === 'pwk';
    return '<div id="hb-edit-drawer" class="hb-drawer station-card neon-lane-cyan"' + (_showEditRun ? '' : ' hidden') + '>'
      + '<div class="hb-drawer-head">'
      + '  <div><span class="hb-drawer-kicker">ACTIVE RUN CONFIGURATION</span><h3 class="hb-drawer-title">Edit Engagement Settings In Place</h3></div>'
      + '  <button type="button" class="cr-btn-glass small" id="hb-edit-close">Close ✕</button>'
      + '</div>'
      + '<div class="hb-edit-grid">'
      + '  <label class="eng-field"><span>Engagement Name</span><input id="hb-edit-name" value="' + U.attr(eng.name || '') + '" autocomplete="off"></label>'
      + '  <label class="eng-field"><span>Working Directory (Kali)</span><input id="hb-edit-workdir" value="' + U.attr(root) + '" placeholder="~/engagements/box" autocomplete="off" spellcheck="false"></label>'
      + '  <label class="eng-field"><span>Your VPN IP (LHOST)</span><input id="hb-edit-lhost" value="' + U.attr(params.lhost || '') + '" placeholder="e.g. 10.10.14.9" autocomplete="off" spellcheck="false"></label>'
      + '  <label class="eng-field"><span>Interface</span><select id="hb-edit-iface">'
      +    ['tun0', 'tun1', 'tap0', 'eth0', 'wlan0', 'vpn0', 'wg0'].map(function (i) { return '<option value="' + i + '"' + (i === iface ? ' selected' : '') + '>' + i + '</option>'; }).join('')
      + '  <option value="">other / none</option></select></label>'
      + '  <label class="eng-field"><span>Default Callback LPORT</span><input id="hb-edit-lport" type="number" min="1" max="65535" value="' + U.attr(curLport) + '" placeholder="443" autocomplete="off"></label>'
      + '  <label class="eng-field"><span>HTTP Staging Port</span><input id="hb-edit-http-port" type="number" min="1" max="65535" value="' + U.attr(curHttpPort) + '" placeholder="80" autocomplete="off"></label>'
      + (showScoring ? '  <label class="eng-field"><span>OSCP Scoring Mode</span><select id="hb-edit-oscp-scoring">' + oscpScoringOptions(prof.oscpScoringMode) + '</select></label>' : '')
      + '</div>'
      + '<div class="hb-drawer-foot">'
      + '  <button type="button" class="cr-btn-neon neon-emerald small" id="hb-edit-save">Save Run Settings</button>'
      + '</div>'
      + '</div>';
  }

  // Unified Mission Header: Active Run Identity + Phase Spine + 4 Neon Vitals + Integrated Next-Move Terminal Bar
  function activePanel() {
    var eng = OBOL.store.active();
    if (!eng) return '';
    var prof = eng.profile || {};
    var preset = (OBOL.profile.PRESETS[prof.platform] || OBOL.profile.PRESETS.custom);
    var exam = OBOL.profile.isExamPlatform(prof.platform);
    var flagsOn = OBOL.profile.hasFlags ? OBOL.profile.hasFlags(prof) : true;
    var facts = OBOL.store.factSet();
    var started = Object.keys(facts.kinds()).length > 0;
    var reached = started ? OBOL.phases.phaseIndex(OBOL.phases.targetPhase(facts)) : -1;
    var frontier = started ? OBOL.phases.frontierIndex(facts) : 0;
    var spine = OBOL.phases.PHASES.map(function (p, i) {
      return '<span class="spine-node ph-' + p + (i <= reached ? ' reached' : '') + (i === frontier ? ' frontier' : '') + '">' + U.titleCase(p) + '</span>';
    }).join('<span class="spine-sep">›</span>');
    var mt = prof.machine_type ? (OBOL.profile.MACHINE_TYPES[prof.machine_type] || {}).name : '';
    var nf = Object.keys(facts.kinds()).length;
    var isCustom = !prof.platform || prof.platform === 'custom';
    var infos = targetInfos(eng);
    var owned = infos.filter(function (i) { return i.lvl === 'privileged'; }).length;
    var totFlags = infos.reduce(function (a, i) { return a + i.flags; }, 0);
    var creds = (OBOL.creds && OBOL.creds.gather()) || [];

    function stat(href, cls, val, label, sub) {
      var inner = '<span class="eng-stat-v ' + cls + '">' + val + '</span>'
        + '<span class="eng-stat-k">' + esc(label) + (sub ? '<span class="eng-stat-sub">' + esc(sub) + '</span>' : '') + '</span>';
      return href ? '<a class="eng-stat" href="' + href + '">' + inner + '</a>' : '<span class="eng-stat">' + inner + '</span>';
    }
    var secondStat = flagsOn
      ? stat('#/scoreboard', 'es-flags', totFlags, totFlags === 1 ? 'Flag' : 'Flags', '')
      : stat('#/scoreboard', 'es-flags', owned, owned === 1 ? 'Host Owned' : 'Hosts Owned', '');
    var stats = '<div class="eng-stats">'
      + stat('#/targets', 'es-targets', infos.length, infos.length === 1 ? 'Target' : 'Targets', owned ? (owned + ' Owned') : '')
      + secondStat
      + stat('#/creds', 'es-creds', creds.length, creds.length === 1 ? 'Credential' : 'Credentials', '')
      + stat('#/findings', 'es-facts', nf, nf === 1 ? 'Fact' : 'Facts', '')
      + '</div>';

    // Integrated Next Move Strip
    var pack = OBOL.packs.actions();
    var focus = (OBOL.profile && eng.profile) ? OBOL.profile.profileFocus(eng.profile) : [];
    var allDone = infos.length > 0 && owned === infos.length && (!flagsOn || infos.every(function (i) { return i.flags >= 2; }));
    var nm = allDone ? null : ((OBOL.coach && OBOL.coach.topMove) ? OBOL.coach.topMove()
      : OBOL.pack.rankActions(facts, pack, { focusPrefixes: focus, noFlags: !flagsOn })[0]);
    var activeTgt = (eng.params && eng.params.target) || (infos[0] && infos[0].ip) || '';
    var wsConfiguredHub = !!(OBOL.workspace && OBOL.workspace.isConfigured && OBOL.workspace.isConfigured(eng));
    var hasScanOrExecHub = !!(facts && (
      facts.has('ports.open') || facts.has('scan.nmap.quick') || facts.has('scan.nmap.full') ||
      facts.has('foothold.windows') || facts.has('foothold.linux') || facts.has('access.shell') ||
      facts.has('access.admin') || facts.has('access.system') || facts.has('access.root')
    )) || !!((eng.workspace && Array.isArray(eng.workspace.files) && eng.workspace.files.length > 0));
    var wsPendingHub = wsConfiguredHub && !((eng.ui || {}).wsScaffoldDone) && !((eng.workspace || {}).setupDone) && !hasScanOrExecHub;
    var nmHtml;
    if (allDone) {
      nmHtml = '<div class="hb-anchor">'
        + '<div class="hb-anchor-main">'
        + '  <span class="hb-anchor-l">Objectives Complete' + (activeTgt ? ' &middot; ' + esc(activeTgt) : '') + '</span>'
        + '  <span class="hb-anchor-t">All targets compromised' + (flagsOn ? ' and all flags secured' : '') + '</span>'
        + '  <span class="hb-anchor-body">Review your attack path, verify proof screenshots, and export your engagement report.</span>'
        + '</div>'
        + '<div class="hb-anchor-actions">'
        + '  <a class="cr-btn-neon neon-emerald small" href="#/report">Open Report &amp; Export &rarr;</a>'
        + '  <a class="cr-btn-neon neon-cyan small" href="#/evidence">Verify Proof &rarr;</a>'
        + '</div>'
        + '</div>';
    } else if (wsPendingHub) {
      var hubScaffoldCmd = OBOL.workspace.scaffold(eng);
      var hubWsRoot = (OBOL.workspace.tokens(eng) || {}).root || '~/ctf';
      nmHtml = '<div class="hb-anchor">'
        + '<div class="hb-anchor-main">'
        + '  <span class="hb-anchor-l">Step 0 &middot; Run First on Kali &middot; ' + esc(hubWsRoot) + '</span>'
        + '  <span class="hb-anchor-t">Set Up Working Directory Folders (scans, loot, exploit, www, proof)</span>'
        + '  <code class="hb-anchor-cmd">' + esc(hubScaffoldCmd) + '</code>'
        + '</div>'
        + '<div class="hb-anchor-actions">'
        + '  <button type="button" class="cr-btn-neon neon-cyan small ws-copyval" data-ws-init="1" data-copy="' + U.attr(hubScaffoldCmd) + '">Copy Setup &amp; Unlock</button>'
        + '  <a class="cr-btn-neon neon-emerald small" href="#/path">Open Cockpit &rarr;</a>'
        + '  <a class="cr-btn-neon neon-amber small" href="#/cruise">Cruise &rarr;</a>'
        + '</div>'
        + '</div>';
    } else if (nm) {
      var nmTgt = (nm && nm.contextTarget) || activeTgt;
      var nmFacts = (nmTgt && OBOL.store && OBOL.store.factSetForTarget) ? OBOL.store.factSetForTarget(nmTgt) : facts;
      var nmParams = Object.assign({}, eng.params || {});
      if (nmTgt) nmParams.target = nmTgt;
      if (OBOL.context && OBOL.context.resolve && nmTgt) {
        var nmResolved = OBOL.context.resolve({ engagement: eng, target: nmTgt, facts: nmFacts, params: nmParams, locus: 'overview' });
        if (nmResolved) {
          nmFacts = nmResolved.facts || nmFacts;
          nmParams = nmResolved.params || nmParams;
        }
      }
      var sweepInfo = (OBOL.coach && OBOL.coach.computeSweepScope) ? OBOL.coach.computeSweepScope(nm, eng, nmParams, nmTgt) : null;
      var fillOpts = {
        params: (sweepInfo && sweepInfo.overrideCredParams) ? Object.assign({}, nmParams, sweepInfo.overrideCredParams) : nmParams,
        profile: eng.profile,
        workspace: OBOL.workspace ? OBOL.workspace.tokens(eng) : {},
        extra: (sweepInfo && sweepInfo.targetArg) ? { target: sweepInfo.targetArg, nmap_ports: sweepInfo.unionPortsStr || undefined, _sweepHosts: sweepInfo.hosts } : undefined
      };
      var variants = (OBOL.command && OBOL.command.fillAll) ? OBOL.command.fillAll(nm, nmFacts, fillOpts) : [];
      var nmLocus = (OBOL.pack && typeof OBOL.pack.defaultLocus === 'function') ? OBOL.pack.defaultLocus(nm, nmFacts) : 'remote';
      var bestIdx = (OBOL.pack && typeof OBOL.pack.preferredCommandIndex === 'function') ? OBOL.pack.preferredCommandIndex(nm, nmLocus, nmFacts) : 0;
      var v = (nm.id === 'nmap-vuln-scripts' && sweepInfo && sweepInfo.nseAllDone && !sweepInfo.vulnAllDone && variants[1])
        ? variants[1]
        : ((variants[bestIdx] && !variants[bestIdx].gated)
            ? variants[bestIdx]
            : (variants.filter(function (x) { return !x.gated; })[0] || variants[0] || OBOL.command.fillCommand(nm, nmFacts, fillOpts, 0)));
      var nmTargetLabel = (sweepInfo && sweepInfo.selectedTokens && sweepInfo.selectedTokens.length > 1)
        ? ('All Targets (' + sweepInfo.selectedTokens.length + ')')
        : nmTgt;
      nmHtml = '<div class="hb-anchor">'
        + '<div class="hb-anchor-main">'
        + '  <span class="hb-anchor-l">Next Move' + (nmTargetLabel ? ' &middot; ' + esc(nmTargetLabel) : '') + '</span>'
        + '  <span class="hb-anchor-t">' + esc(nm.title) + '</span>'
        + '  <code class="hb-anchor-cmd">' + esc(v.filled) + '</code>'
        + '</div>'
        + '<div class="hb-anchor-actions">'
        + '  <button type="button" class="cr-btn-neon neon-cyan small btn-copy hb-copy" data-copy="' + U.attr(v.filled) + '">Copy Cmd</button>'
        + '  <a class="cr-btn-neon neon-emerald small" href="#/path">Open Cockpit &rarr;</a>'
        + '  <a class="cr-btn-neon neon-amber small" href="#/cruise">Cruise &rarr;</a>'
        + '</div>'
        + '</div>';
    } else {
      nmHtml = '<div class="hb-anchor hb-anchor-empty">'
        + '<div class="hb-anchor-main">'
        + '  <span class="hb-anchor-l">Next Move</span>'
        + '  <span class="hb-anchor-body">Add a target or paste scan evidence to rank your next command here.</span>'
        + '</div>'
        + '<div class="hb-anchor-actions">'
        + '  <a class="cr-btn-neon neon-emerald small" href="#/evidence">Paste Evidence &rarr;</a>'
        + '  <a class="cr-btn-neon neon-amber small" href="#/cruise">Open Cruise &rarr;</a>'
        + '</div>'
        + '</div>';
    }

    var lhostBadge = (eng.params && eng.params.lhost)
      ? '<span class="pill hb-lhost-pill">' + esc((eng.params.lhost_iface || 'tun0') + ': ' + eng.params.lhost) + '</span>'
      : '';

    return '<div class="eng-active station-card neon-lane-emerald">'
      + '<div class="eng-active-top">'
      + '  <div class="eng-active-id">'
      + '    <div class="eng-active-title-row">'
      + '      <span class="eng-active-name">' + esc(OBOL.store.runLabel(eng)) + '</span>'
      + '      <div class="eng-badges">'
      +          (isCustom ? '' : '<span class="pf-badge ' + (exam ? 'exam' : 'lab') + '">' + esc(preset.name) + (exam ? ' · exam' : '') + '</span>')
      +          (prof.osid ? '<span class="pill">OSID ' + esc(prof.osid) + '</span>' : '')
      +          (prof.client ? '<span class="pill">' + esc(prof.client) + '</span>' : '')
      +          lhostBadge
      + '      </div>'
      + '    </div>'
      + '    <div class="home-spine">' + spine + '</div>'
      + '  </div>'
      +    stats
      + '</div>'
      + nmHtml
      + '</div>';
  }

  // ── Virtual Workspace: clear dark interior, 1-click Kali init & serve bar, collapsed empty folders ──
  function factLine(kinds) {
    if (!kinds || !kinds.length) return '';
    var names = kinds.slice(0, 6).map(function (k) { return esc(U.titleCase(OBOL.pack.friendly(k))); });
    return '<div class="ws-file-facts"><span class="mini-label">Proved</span>' + names.join(', ')
      + (kinds.length > 6 ? ' +' + (kinds.length - 6) : '') + '</div>';
  }
  function fsize(n) { n = +n || 0; if (n <= 0) return ''; if (n < 1024) return n + ' B'; if (n < 1048576) return (n / 1024).toFixed(1) + ' kB'; return (n / 1048576).toFixed(1) + ' MB'; }
  function captureHref(f) { return f.actionId ? ('#/evidence/' + encodeURIComponent(f.actionId)) : '#/evidence'; }

  function fileRow(f, root) {
    var rel = OBOL.vfs.relOf(f.path, root);
    var badge = f.facts.length ? ('<span class="ws-badge">' + f.facts.length + ' Fact' + (f.facts.length === 1 ? '' : 's') + '</span>') : '';
    var suggested = f.status === 'expected' && f.origin === 'suggested';
    var credsLink = (f.facts || []).some(function (k) { return /^(credential\.|hash\.)/.test(k); })
      ? '<a class="ws-file-link" href="#/creds">Use these in Creds &rarr;</a>' : '';
    var tag = f.status === 'captured' ? '' : suggested ? '<span class="ws-tag ws-tag-sugg">Suggested</span>'
      : f.unknown ? '<span class="ws-tag ws-tag-unk">On Disk</span>'
      : f.manual ? '<span class="ws-tag ws-tag-man">Added</span>'
      : f.confirmed ? '<span class="ws-tag ws-tag-conf">On Disk</span>' : '<span class="ws-tag ws-tag-exp">Expected</span>';
    var cmdBlock = f.command ? '<div class="ws-file-cmd"><span class="mini-label">Command</span><code>' + esc(f.command) + '</code></div>' : '';
    var body;
    if (f.image) {
      body = '<img class="ws-shot" src="' + esc(f.image) + '" alt="proof screenshot">';
    } else if (f.status === 'captured') {
      var out = String(f.output || '').replace(/\s+$/, '');
      var capped = out.length > 4000 ? out.slice(0, 4000) + '\n... (truncated, full output in the Run Log)' : out;
      body = cmdBlock
        + (capped ? '<pre class="ws-mini-term">' + esc(capped) + '</pre>' : '<div class="ws-file-note">Captured, no text body.</div>')
        + factLine(f.facts)
        + '<div class="ws-file-links"><a class="ws-file-link" href="#/history">Review in the Run Log &rarr;</a>' + credsLink + '</div>';
    } else if (suggested) {
      body = '<div class="ws-file-note">The Cockpit is suggesting a move that creates this file'
        + (f.title ? ' (<strong>' + esc(f.title) + '</strong>)' : '') + '. Pencilled in, run it, then paste the output to capture it.</div>'
        + cmdBlock
        + '<div class="ws-file-links"><a class="ws-file-link" href="#/path">Open the move in Cockpit &rarr;</a>'
        + '<a class="ws-file-link" href="' + captureHref(f) + '">Capture its output &rarr;</a></div>';
    } else if (f.unknown) {
      body = '<div class="ws-file-note">Found on your disk by a workspace sync. OBOL doesn\'t know this one yet'
        + (f.size ? ' (' + esc(fsize(f.size)) + ')' : '') + '. Paste its contents and the parsers will read whatever they recognize.</div>'
        + '<a class="ws-file-link" href="#/evidence">Paste its contents on Evidence &rarr;</a>';
    } else if (f.manual) {
      body = '<div class="ws-file-note">You added this file by hand. Paste its contents on Evidence to mint any facts it proves.</div>'
        + '<a class="ws-file-link" href="#/evidence">Capture it on Evidence &rarr;</a>';
    } else if (f.confirmed) {
      body = '<div class="ws-file-note">This file is on your disk, but OBOL hasn\'t received its output. Paste it on Evidence to capture what it proves.</div>'
        + cmdBlock
        + '<a class="ws-file-link" href="' + captureHref(f) + '">Capture it on Evidence &rarr;</a>';
    } else {
      body = '<div class="ws-file-note">OBOL handed you a command that writes this file, but hasn\'t received its output yet.</div>'
        + cmdBlock
        + '<a class="ws-file-link" href="' + captureHref(f) + '">Paste its output on Evidence to capture it &rarr;</a>';
    }
    var desc = OBOL.vfs.describe ? ('<div class="ws-file-desc">' + esc(OBOL.vfs.describe(f)) + '</div>') : '';
    var cls = 'ws-file ws-' + f.status + (suggested ? ' ws-suggested' : '') + (f.confirmed ? ' ws-confirmed' : '')
      + (f.unknown ? ' ws-unknown' : '') + (f.manual ? ' ws-manual' : '') + (f.flag ? ' ws-flag' : '');
    var fromTag = (suggested && f.title) ? '<span class="ws-from" title="' + U.attr('Created by: ' + f.title) + '">&#8618; ' + esc(f.title) + '</span>' : '';
    var copyPath = '<button type="button" class="ws-copy-path" data-copy="' + U.attr(f.path || rel) + '" title="Copy path">&#10697;</button>';
    return '<details class="' + cls + '" data-rel="' + U.attr(rel) + '">'
      + '<summary><span class="ws-dot"></span><span class="ws-file-name">' + esc(f.name) + '</span>' + tag + badge + fromTag
      + (f.at ? '<span class="ws-when">' + esc(ago(f.at)) + '</span>' : '')
      + copyPath
      + '<button type="button" class="ws-rm" data-rel="' + U.attr(rel) + '" title="Remove from workspace" aria-label="Remove ' + U.attr(f.name) + '">×</button>'
      + '</summary>'
      + '<div class="ws-file-body">' + desc + body + '</div></details>';
  }

  function syncBlock(eng) {
    var cmd = (OBOL.workspace && OBOL.workspace.snapshotCmd) ? OBOL.workspace.snapshotCmd(eng) : '';
    if (!cmd) return '';
    return '<details class="ws-sync"><summary>Sync From Your Disk <span class="ws-sync-tag">Bulk-Match Working Folder</span></summary>'
      + '<p class="ws-sync-hint">Run this in your working directory and paste the output back. OBOL confirms the files it predicted and adopts any it didn\'t know about.</p>'
      + '<div class="ws-sync-cmd"><code id="ws-snap-code">' + esc(cmd) + '</code>'
      + '<button type="button" class="btn-copy ws-snap-copy" data-copy="ws-snap-code">copy</button></div>'
      + '<textarea id="ws-sync-paste" class="ws-sync-paste" rows="3" placeholder="Paste the file list here..." spellcheck="false"></textarea>'
      + '<button type="button" class="cr-btn-neon neon-cyan small ws-sync-run">Sync Workspace</button>'
      + '</details>';
  }

  function workspacePanel() {
    var eng = OBOL.store.active();
    if (!eng || !OBOL.vfs) return '';
    var ov = (eng.workspace && eng.workspace.overrides) || {};
    var started = (eng.activities || []).length > 0 || (eng.screenshots || []).length > 0 || ((ov.added || []).length > 0);
    var vfs = OBOL.vfs.build(eng, started ? {} : { suggested: [] });
    var hidden = Object.keys(ov.removed || {}).length;
    var rootStr = (vfs.root && vfs.root !== '.') ? vfs.root : ((OBOL.workspace && OBOL.workspace.defaultRoot) ? OBOL.workspace.defaultRoot(OBOL.workspace.DEFAULT_BASE, eng) : '~/engagements/run');
    var syncedStamp = ov.syncedAt ? '<span class="ws-synced-at">Synced ' + esc(ago(ov.syncedAt)) + '</span>' : '';

    var head = '<div class="ws-panel-head">'
      + '<div><h2 class="coach-sec-h">Workspace</h2><div class="ws-root"><code>' + esc(rootStr) + '</code>' + syncedStamp + '</div></div>'
      + '<div class="ws-counts">'
      + '  <span class="ws-c-cap">' + vfs.captured + ' Captured</span>'
      + (vfs.expected ? ' <span class="ws-c-exp">' + vfs.expected + ' Pending</span>' : '')
      + '</div>'
      + '</div>';

    // 1-Click Kali Workspace Init & Serve Payloads Bar
    var scaffoldCmd = (OBOL.workspace && OBOL.workspace.scaffold) ? OBOL.workspace.scaffold(eng) : ('mkdir -p ' + rootStr + '/{scans,loot,exploit,www,proof} && cd ' + rootStr);
    var stPortObj = (OBOL.ports && OBOL.ports.resolveStagingPort) ? OBOL.ports.resolveStagingPort(eng, OBOL.store.factSet(), { servesArsenal: true }) : null;
    var stPortStr = String((stPortObj && stPortObj.port) || (eng.ports && eng.ports.pinnedStagingPort) || (eng.params && eng.params.http_port) || '80');
    var serveCmd = (parseInt(stPortStr, 10) < 1024 ? 'sudo ' : '') + 'python3 -m http.server ' + stPortStr + ' --directory ~/.obol/arsenal/www';
    var quickBar = '<div class="ws-quick-cmds ws-clear-box">'
      + '<div class="ws-qcmd-row">'
      + '  <span class="ws-qcmd-lbl">1. Init Kali Dir</span>'
      + '  <code class="ws-qcmd-code" title="' + U.attr(scaffoldCmd) + '">' + esc(scaffoldCmd) + '</code>'
      + '  <button type="button" class="ws-copyval cr-btn-glass tiny" data-ws-init="1" data-copy="' + U.attr(scaffoldCmd) + '">Copy</button>'
      + '</div>'
      + '<div class="ws-qcmd-row">'
      + '  <span class="ws-qcmd-lbl">2. Serve Payloads</span>'
      + '  <code class="ws-qcmd-code" title="' + U.attr(serveCmd) + '">' + esc(serveCmd) + '</code>'
      + '  <button type="button" class="ws-copyval cr-btn-glass tiny" data-copy="' + U.attr(serveCmd) + '">Copy</button>'
      + '</div>'
      + '</div>';

    // Separate populated folders from empty folders so empty folders don't bloat the height!
    var populatedFolders = vfs.folders.filter(function (fo) { return fo.files && fo.files.length > 0; });
    var emptyFolders = vfs.folders.filter(function (fo) { return !fo.files || fo.files.length === 0; });

    var populatedHtml = populatedFolders.map(function (fo) {
      var files = fo.files.map(function (f) { return fileRow(f, vfs.root); }).join('');
      return '<div class="ws-folder">'
        + '<div class="ws-folder-h"><span class="ws-folder-name">' + esc(fo.label) + '</span>'
        + '<span class="ws-folder-count">' + fo.files.length + '</span>'
        + '<button type="button" class="ws-add" data-folder="' + U.attr(fo.key) + '" title="Add a file to ' + esc(fo.label) + '" aria-label="Add a file to ' + esc(fo.label) + '">+</button></div>'
        + files + '</div>';
    }).join('');

    var emptyNotice = !populatedFolders.length
      ? '<div class="ws-zero-note">No files captured yet. Run your first move in Cockpit or Cruise and paste output back to populate <code>scans/</code>, <code>loot/</code>, and <code>proof/</code> automatically.</div>'
      : '';

    var emptyStrip = emptyFolders.length
      ? '<div class="ws-empty-strip"><span class="ws-empty-lbl">Empty folders (click to add file):</span>'
        + emptyFolders.map(function (fo) {
            return '<button type="button" class="ws-empty-chip ws-add" data-folder="' + U.attr(fo.key) + '" title="Add a file to ' + esc(fo.label) + '">+ ' + esc(fo.label) + '</button>';
          }).join('')
        + '</div>'
      : '';

    var loInsight = loadoutInsight();
    var footer = hidden ? ('<div class="ws-foot"><button type="button" class="ws-restore" data-x>' + hidden + ' Hidden · Restore</button></div>') : '';

    return '<aside class="ws-panel station-card neon-lane-violet">'
      + head
      + quickBar
      + '<div class="ws-tree ws-clear-box">'
      + populatedHtml
      + emptyNotice
      + emptyStrip
      + '</div>'
      + loInsight
      + footer
      + syncBlock(eng)
      + '</aside>';
  }

  function loadoutInsight() {
    var p; try { p = JSON.parse(localStorage.getItem('obol.arsenal-profile') || 'null'); } catch (e) { p = null; }
    if (!p) return '';
    var staged = (p.staged || []).slice(0, 8), wl = Object.keys(p.wordlists || {});
    if (!staged.length && !wl.length) return '';
    var chips = staged.map(function (f) { return '<span class="ws-lo-chip">' + esc(f) + '</span>'; }).join('');
    return '<details class="ws-lo"><summary class="ws-lo-sum"><span>Staged in Loadout (' + (p.staged || []).length + ' payloads, ' + wl.length + ' wordlists)</span><a class="ws-lo-h" href="#/loadout">Loadout &nearr;</a></summary>'
      + '<div class="ws-lo-body">'
      + (staged.length ? '<div class="ws-lo-grp"><span class="ws-lo-lbl">Ready in ~/.obol/arsenal/www</span>' + chips + '</div>' : '')
      + (wl.length ? '<div class="ws-lo-grp"><span class="ws-lo-lbl">Wordlists</span>' + wl.map(function (w) { return '<span class="ws-lo-chip">' + esc(w) + '</span>'; }).join('') + '</div>' : '')
      + '</div></details>';
  }

  function loadoutSetupCard() {
    var p; try { p = JSON.parse(localStorage.getItem('obol.arsenal-profile') || 'null'); } catch (e) { p = null; }
    var sum = OBOL._arsenalSummary ? OBOL._arsenalSummary(p) : null;
    var total = sum ? sum.total : 0, ready = sum ? sum.ready : 0;
    if (!sum) {
      var A = OBOL.ARSENAL || {}, seen = {};
      Object.keys(A).forEach(function (k) {
        var e = A[k]; if (!e || seen[e.key] || e.manual) return; seen[e.key] = 1;
        total++;
        var pres = e.class === 'builtin' || (p && ((p.tools && p.tools[e.key] && p.tools[e.key].present)
          || (p.staged || []).indexOf(e.dest || '') >= 0 || (p.digests && p.digests[e.key])));
        if (pres) ready++;
      });
    }
    if (p) {
      var stagedN = (p.staged || []).length;
      var wlN = Object.keys(p.wordlists || {}).length;
      var vpnStr = p.lhost ? (' · VPN ' + (p.lhost_iface || 'tun0') + ': ' + p.lhost) : '';
      var syncStr = p.savedAt ? (' · Synced ' + ago(p.savedAt)) : '';
      return '<div class="lo-strip lo-strip-ok eng-lo-strip">'
        + '<span class="lo-strip-ico">✓</span>'
        + '<span class="lo-strip-txt"><strong>Attack Box Loadout Stocked</strong> · ' + ready + '/' + total + ' tools ready'
        + (stagedN ? (', ' + stagedN + ' payloads staged') : '')
        + (wlN ? (', ' + wlN + ' wordlists') : '')
        + esc(vpnStr + syncStr) + '</span>'
        + '<a class="lo-strip-go" href="#/loadout">Manage Loadout &rarr;</a>'
        + '</div>';
    }
    var runCmd = 'cd ~/Downloads && chmod +x download-loadout.sh && ./download-loadout.sh';
    var checkCmd = 'cd ~/Downloads && chmod +x download-loadout.sh && ./download-loadout.sh --check-only';
    var promptStampOn = true;
    try {
      var sv = localStorage.getItem('obol.arsenal-promptstamp');
      if (sv === null) sv = localStorage.getItem('obol.arsenal-stamp');
      if (sv !== null) promptStampOn = sv !== '0';
    } catch (e) {}
    return '<div class="eng-lo-card">'
      + '<div class="eng-lo-head">'
      + '<div><span class="eng-lo-kicker">Step 0 · Fresh Or Existing Kali</span><h3 class="eng-lo-title">Stock Or Sync Your Attack Box Loadout</h3></div>'
      + '<a class="eng-lo-full" href="#/loadout">Open Full Loadout &amp; Arsenal (' + total + ' tools) &rarr;</a>'
      + '</div>'
      + '<p class="eng-lo-sub">Works on a brand-new Kali VM or a customized box. It <strong>leaves your existing tools, git repos, and wordlists where they are</strong>, copies or fetches missing payloads into <code>~/.obol/arsenal/www</code>, and prints an inventory block so OBOL adapts commands to your exact paths (or pass <code>--check-only</code> for <strong>zero downloads</strong>).</p>'
      + '<div class="eng-lo-grid">'
      + '<div class="eng-lo-step eng-lo-step-1"><span class="eng-lo-n">1</span><div class="eng-lo-step-b"><strong>Download Setup Script</strong><p>Maps your existing tools and stages any missing payloads into <code>~/.obol/arsenal/www</code> without touching your current setup.</p>'
      + '<div class="eng-lo-optin-box">'
      + '  <label class="eng-lo-optin"><input type="checkbox" class="eng-lo-stamp-opt"' + (promptStampOn ? ' checked' : '') + '><span>Format terminal prompt</span><span class="eng-lo-optin-rec">Recommended</span></label>'
      + '  <p class="eng-lo-optin-why">Prepends a dim <code>[UTC · tun0 IP]</code> line (plus <code>[exit:N]</code> on non-zero exits) in <code>~/.zshrc</code> (<strong>your prompt stays intact</strong>) so OBOL auto-fills <code>LHOST</code>, stitches timelines, and flags silent command aborts.</p>'
      + '  <div class="eng-lo-meta-pills"><span>Non-destructive</span><span>Safe to re-run</span><span>Reversible</span></div>'
      + '</div>'
      + '<div class="eng-lo-actions"><button type="button" class="cr-btn-neon neon-amber small eng-lo-dl">Download download-loadout.sh</button></div></div></div>'
      + '<div class="eng-lo-step eng-lo-step-2"><span class="eng-lo-n">2</span><div class="eng-lo-step-b"><strong>Run On Your Kali Box</strong><p>Copy either 1-click mode below (use <code>--check-only</code> for <strong>zero downloads</strong>):</p>'
      + '<div class="eng-lo-actions eng-lo-cmds">'
      + '  <div class="eng-lo-cmd-grp"><span class="eng-lo-cmd-lbl">Full Stock / Auto-Fetch <em>(fetches only what is missing)</em></span>'
      + '  <div class="eng-lo-cmd"><code>' + esc(runCmd) + '</code><button type="button" class="btn-copy" data-copy="' + U.attr(runCmd) + '">Copy</button></div></div>'
      + '  <div class="eng-lo-cmd-grp"><span class="eng-lo-cmd-lbl">Map Existing Box Only <em>(<code>--check-only</code> - zero downloads or installs)</em></span>'
      + '  <div class="eng-lo-cmd"><code>' + esc(checkCmd) + '</code><button type="button" class="btn-copy" data-copy="' + U.attr(checkCmd) + '">Copy</button></div></div>'
      + '</div></div></div>'
      + '<div class="eng-lo-step eng-lo-step-3"><span class="eng-lo-n">3</span><div class="eng-lo-step-b"><strong>Paste The OBOL-ARSENAL Block Back</strong><p>Paste the inventory block printed at the end of the script (or full output) so OBOL learns your exact paths and staged binaries.</p>'
      + '<div class="eng-lo-actions eng-lo-paste-stack"><textarea class="eng-lo-paste" rows="5" aria-label="Paste OBOL-ARSENAL inventory block" placeholder="Paste the OBOL-ARSENAL block printed at the end of the script..." spellcheck="false"></textarea>'
      + '<button type="button" class="cr-btn-neon neon-emerald small eng-lo-ingest">Stock Loadout</button>'
      + '<span class="eng-lo-msg" role="status"></span></div></div></div>'
      + '</div></div>';
  }

  function lastActivityAt(ip, acts) {
    var t = 0;
    (acts || []).forEach(function (a) {
      if (a && a.at && a.at > t && (a.target === ip || a.scope === 'host:' + ip)) t = a.at;
    });
    return t;
  }

  // Collapsible Target Board & Attack Paths on the Hub (Capped at 10 targets, with Bulk Nmap/IP Import & Filter Pills)
  var HUB_TARGET_CAP = 10;
  function engagementPath() {
    var eng = OBOL.store.active(); if (!eng) return '';
    var allInfos = targetInfos(eng);
    var acts = eng.activities || [];
    var engId = OBOL.store.activeId();
    var activeTarget = (eng.params && eng.params.target) || (allInfos[0] && allInfos[0].ip) || '';

    // Sort so the active target is first, then Foothold -> Creds -> Enum -> Scan -> Owned -> Pivot-Blocked
    var PRIORITY = { foothold: 5, credentialed: 4, enumerated: 3, discovered: 2, scan_retry: 2, privileged: 1, pivot_blocked: 0 };
    var sortedInfos = allInfos.slice().sort(function (a, b) {
      var aAct = a.ip === activeTarget ? 1 : 0;
      var bAct = b.ip === activeTarget ? 1 : 0;
      if (aAct !== bAct) return bAct - aAct;
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return (PRIORITY[b.lvl] || 0) - (PRIORITY[a.lvl] || 0);
    });

    var counts = {
      all: sortedInfos.length,
      foothold: sortedInfos.filter(function (i) { return i.lvl === 'foothold' || i.lvl === 'credentialed'; }).length,
      privileged: sortedInfos.filter(function (i) { return i.lvl === 'privileged'; }).length,
      recon: sortedInfos.filter(function (i) { return i.lvl === 'discovered' || i.lvl === 'scan_retry' || i.lvl === 'enumerated' || i.lvl === 'pivot_blocked'; }).length,
    };

    var filteredInfos = sortedInfos.filter(function (i) {
      if (_targetFilter === 'foothold') return i.lvl === 'foothold' || i.lvl === 'credentialed';
      if (_targetFilter === 'privileged') return i.lvl === 'privileged';
      if (_targetFilter === 'recon') return i.lvl === 'discovered' || i.lvl === 'scan_retry' || i.lvl === 'enumerated' || i.lvl === 'pivot_blocked';
      return true;
    });

    var shownInfos = filteredInfos.slice(0, HUB_TARGET_CAP);
    var single = allInfos.length === 1;

    function filterPill(key, label, n) {
      var on = _targetFilter === key;
      return '<button type="button" class="hb-tf-pill' + (on ? ' on' : '') + '" data-tf="' + key + '">'
        + esc(label) + ' <span class="hb-tf-n">' + n + '</span></button>';
    }

    var filterBar = allInfos.length > 0
      ? '<div class="hb-tf-bar">'
        + filterPill('all', 'All', counts.all)
        + (counts.foothold ? filterPill('foothold', 'Foothold / Creds', counts.foothold) : '')
        + (counts.privileged ? filterPill('privileged', 'Owned', counts.privileged) : '')
        + (counts.recon ? filterPill('recon', 'Recon / Enum', counts.recon) : '')
        + '</div>'
      : '';

    var showBulk = _showBulkTarget || allInfos.length === 0;
    var bulkBox = '<div id="hb-bulk-target-box" class="hb-bulk-box ws-clear-box"' + (showBulk ? '' : ' hidden') + '>'
      + '<div class="hb-bulk-head">'
      + '  <span class="hb-bulk-title">Add Single Target or Bulk-Paste Scope / Lab Briefing / Nmap</span>'
      + '  <span class="muted small">Extracts IPs, hostnames, CIDRs, starting lab credentials &amp; Nmap ports automatically</span>'
      + '</div>'
      + '<textarea id="hb-bulk-input" class="hb-bulk-ta" rows="3" placeholder="Examples:&#10;10.10.10.20 sql01.corp.local&#10;10.10.10.30 dc01.corp.local&#10;Or paste an OffSec / lab Credentials or Objectives tab, raw `nmap -sn`, or /etc/hosts..." spellcheck="false" autocorrect="off" autocapitalize="off" aria-describedby="hb-bulk-preview"></textarea>'
      + '<div id="hb-bulk-preview" class="eng-scope-preview" role="status" aria-live="polite" hidden></div>'
      + '<div class="hb-bulk-foot">'
      + (allInfos.length ? '<button type="button" class="cr-btn-glass small" id="hb-bulk-cancel">Close</button>' : '')
      + '  <button type="button" class="cr-btn-neon neon-emerald small" id="hb-bulk-go">Import &amp; Seed Recon Moves</button>'
      + '</div>'
      + '</div>';

    var rows = shownInfos.map(function (info) {
      var ip = info.ip, b = info.badge;
      var isFocused = ip === activeTarget;
      var idn = OBOL.store.targetIdentity ? OBOL.store.targetIdentity(ip) : { ip: ip, hostname: info.host, domain: info.domain };
      var host = idn.hostname || info.host || '';
      var dom = idn.domain || idn.workgroup || info.domain || '';
      var acc = '<span class="hb-acc ' + b.cls + '">' + b.label + '</span>';

      // Compact at-a-glance summary line (keeps collapsed rows clean and scannable)
      var pInfo = info.pInfo || null;
      var realLen = (pInfo && pInfo.realPorts) ? pInfo.realPorts.length : info.ports.length;
      var rpcLen = (pInfo && pInfo.ephemeralRpc) ? pInfo.ephemeralRpc.length : 0;
      var custLen = (pInfo && pInfo.customPorts) ? pInfo.customPorts.length : 0;
      var portPillHtml = '';
      if (info.ports.length) {
        var pLbl = realLen + ' port' + (realLen === 1 ? '' : 's') + (rpcLen ? ' (+' + rpcLen + ' RPC)' : '');
        portPillHtml = '<span class="apath-port-pill">' + esc(pLbl) + '</span>'
          + (custLen ? '<span class="apath-port-pill is-custom" title="Custom / non-standard ports (' + U.attr((pInfo.customPorts || []).join(', ')) + ')">&#9733; ' + custLen + ' custom</span>' : '');
      } else if (info.lvl === 'pivot_blocked') {
        portPillHtml = '<span class="apath-port-pill">0 ports &middot; Behind Pivot</span>';
      } else if (info.lvl === 'scan_retry') {
        portPillHtml = '<span class="apath-port-pill">0 ports &middot; Retry Scan</span>';
      }
      var rowFacts = OBOL.store.factSetForTarget(ip);
      var rowLeads = explainHostLeads(ip, rowFacts, eng);
      var leadPillsHtml = rowLeads.map(function (ld) {
        var tip = ld.title + ' - Signature: ' + (ld.signature || '').replace(/\s*\n\s*/g, ' | ') + ' - ' + ld.meaning;
        return '<span class="apath-port-pill is-custom" title="' + U.attr(tip) + '">' + esc(ld.badge) + '</span>';
      }).join('');
      var fwBadgeHtml = (OBOL.ports && OBOL.ports.targetFirewallBadge) ? OBOL.ports.targetFirewallBadge(ip, rowFacts, eng) : '';
      var sumLeft = '<span class="apath-row-id">'
        + acc
        + '<span class="apath-ip">' + esc(ip) + '</span>'
        + (host ? '<span class="apath-host-lbl">' + esc(host) + '</span>' : '')
        + (info.os ? '<span class="apath-os-pill">' + esc(info.os) + '</span>' : '')
        + portPillHtml
        + fwBadgeHtml
        + leadPillsHtml
        + '</span>';

      var showFlags = !OBOL.profile || !OBOL.profile.hasFlags || OBOL.profile.hasFlags((eng || {}).profile) || info.flags > 0;
      var flags = showFlags ? ('<span class="apath-row-flags' + (info.flags ? '' : ' none') + '">' + OBOL.ic('flag') + ' ' + (info.flags || 0) + '</span>') : '';
      var next = (!isFocused && info.next) ? '<span class="apath-row-next" title="' + U.attr(info.next) + '">&rarr; ' + esc(info.next) + '</span>'
        : (info.lvl === 'privileged' ? '<span class="apath-row-next done">Owned</span>' : '');
      var focusCtrl = isFocused
        ? '<span class="hb-focus-chip is-on" title="Active target for Cockpit &amp; Cruise">● Active</span>'
        : '<button type="button" class="hb-focus-btn" data-focus-ip="' + U.attr(ip) + '" title="Set ' + U.attr(ip) + ' as active target">Focus</button>';
      var dossierLink = '<a class="hb-dossier-btn" href="#/target/' + U.attr(ip) + '" title="Open full Target Dossier for ' + U.attr(ip) + '">Target Dossier &rarr;</a>';

      var sumRight = '<span class="apath-row-meta">' + flags + next + focusCtrl + dossierLink + '</span>';

      // Expanded details: full identity pairs, all open port badges, service chips, and Attack Path ribbon
      function idPair(k, v) { return '<span class="apath-id-pair"><span class="apath-id-k">' + k + '</span><span class="apath-id-v">' + esc(v) + '</span></span>'; }
      var portsHtml = info.ports.length
        ? '<span class="apath-id-pair apath-ports"><span class="apath-id-k">Open Ports</span>'
            + ((pInfo && pInfo.realPorts && pInfo.realPorts.length)
                ? pInfo.realPorts.map(function (r) {
                    var tag = (!/^custom-/.test(r.short || '') && r.short) ? (' ' + r.short) : (r.isCustom ? ' ★' : '');
                    return '<span class="apath-port" title="' + U.attr(r.port + '/' + r.protocol + ' · ' + r.serviceTitle) + '">' + esc(r.port + tag) + '</span>';
                  }).join('')
                  + (rpcLen ? '<span class="apath-port" title="Windows Ephemeral RPC Ports">+' + rpcLen + ' RPC</span>' : '')
                : info.ports.map(function (p) { return '<span class="apath-port">' + esc(p) + '</span>'; }).join(''))
            + '</span>'
        : '<span class="apath-id-pair"><span class="apath-id-k">Open Ports</span><span class="muted small">' + (info.lvl === 'pivot_blocked' ? '0 open TCP ports from Kali (likely behind internal pivot)' : (info.lvl === 'scan_retry' ? '0 open ports reported (retry without --open)' : 'None recorded yet')) + '</span></span>';
      var la = lastActivityAt(ip, acts);
      var prevIps = (info.t && Array.isArray(info.t.previousIps) && info.t.previousIps.length) ? info.t.previousIps : [];
      var detailStrip = '<div class="apath-detail-strip">'
        + (host ? idPair('Hostname', host) : '')
        + idPair('IP', ip)
        + (prevIps.length ? idPair('Was', prevIps[prevIps.length - 1]) : '')
        + (dom ? idPair('Domain', dom) : '')
        + (info.os ? idPair('OS', info.os) : '')
        + portsHtml
        + (la ? idPair('Last Activity', ago(la)) : '')
        + '<button type="button" class="cr-btn-glass small apath-edit-btn" data-edit-target="' + U.attr(ip) + '" title="Edit target identity or Re-IP after a lab respawn">&#9998; Edit / Re-IP</button>'
        + '</div>';

      var editDrawer = (OBOL.targets && OBOL.targets.renderEditDrawer) ? OBOL.targets.renderEditDrawer(ip) : '';
      var hostLeadsHtml = renderHostLeadsCompact(ip, OBOL.store.factSetForTarget(ip), eng);
      var flow = OBOL.chainview ? OBOL.chainview.hostFlow(ip, acts) : '';
      var body = detailStrip
        + editDrawer
        + hostLeadsHtml
        + (flow
            ? '<h3 class="apath-body-h">Attack Path: What Led to What</h3>' + flow
            : '<div class="apath-empty">No moves recorded on this box yet. Run a move from Cockpit or Cruise and paste output back to build its Attack Path.</div>')
        + '<div class="apath-body-foot">'
        + (!isFocused ? '<button type="button" class="cr-btn-glass small" data-focus-ip="' + U.attr(ip) + '">Set As Active Target</button>' : '')
        + '  <button type="button" class="cr-btn-glass small" data-edit-target="' + U.attr(ip) + '">&#9998; Edit / Re-IP Target</button>'
        + '  <a class="cr-btn-neon neon-cyan small" href="#/target/' + U.attr(ip) + '">Open Target Dossier &amp; Path Graph &rarr;</a>'
        + '</div>';

      var key = 'obol.apath:' + engId + ':' + ip;
      var remembered = null; try { remembered = localStorage.getItem(key); } catch (e) {}
      // Open by default only for a single-target run or the currently focused target
      var open = remembered == null ? (single || isFocused) : remembered === '1';
      return '<details class="apath-host apath-row hb-lvl-' + info.lvl + (isFocused ? ' is-focused' : '') + '"' + (open ? ' open' : '') + ' data-apath-key="' + U.attr(key) + '">'
        + '<summary class="apath-row-sum">' + sumLeft + sumRight + '</summary>'
        + '<div class="apath-row-body">' + body + '</div></details>';
    }).join('');

    var capFooter = '';
    if (filteredInfos.length > HUB_TARGET_CAP) {
      capFooter = '<div class="hb-target-cap-bar">'
        + '<span>Showing top <strong>' + HUB_TARGET_CAP + '</strong> of <strong>' + filteredInfos.length + '</strong> targets on Hub.</span>'
        + '<a class="cr-btn-neon neon-cyan small" href="#/targets">View All ' + allInfos.length + ' Targets on Targets Tab &rarr;</a>'
        + '</div>';
    } else if (allInfos.length > 0) {
      capFooter = '<div class="hb-target-foot-link">'
        + '<span class="muted small">Click any row to expand its Attack Path, or open its Target Dossier for scoped moves &amp; graph.</span>'
        + '<a class="hb-sec-more" href="#/targets">All Targets Tab (' + allInfos.length + ') &rarr;</a>'
        + '</div>';
    }

    return '<div class="eng-apath station-card neon-lane-cyan">'
      + '<div class="hb-board-head">'
      + '  <div class="hb-board-title-wrap"><h2 class="coach-sec-h">Targets &amp; Attack Paths</h2></div>'
      + '  <button type="button" class="cr-btn-neon neon-cyan small" id="hb-toggle-bulk">' + (showBulk && allInfos.length ? 'Hide Target Import' : '+ Add / Paste Targets') + '</button>'
      + '</div>'
      + (filterBar ? '<div class="hb-board-filter-row">' + filterBar + '</div>' : '')
      + bulkBox
      + (rows ? '<div class="apath-rows ws-clear-box">' + rows + '</div>' : '')
      + capFooter
      + '</div>';
  }

  function libraryList() {
    var rows = OBOL.store.listEngagements().map(function (e) {
      var prof = e.profile || {};
      var preset = (OBOL.profile.PRESETS[prof.platform] || OBOL.profile.PRESETS.custom);
      var active = e.id === OBOL.store.activeId();
      return '<li class="lib-row' + (active ? ' active' : '') + '">'
        + '<button class="lib-open" data-eng="' + esc(e.id) + '"><span class="lib-name">' + esc(OBOL.store.runLabel(e)) + '</span>'
        + '<span class="pill">' + esc(preset.name) + '</span>'
        + '<span class="lib-meta">' + (e.targets || []).length + ' Targets · ' + (e.facts || []).length + ' Facts</span></button>'
        + '<button class="lib-del" data-eng="' + esc(e.id) + '" title="Delete">×</button></li>';
    }).join('');
    return '<ul class="lib-list">' + rows + '</ul>';
  }

  var ACC_BADGE = {
    privileged: { label: 'OWNED', cls: 'hb-acc-root', rank: 4 },
    foothold: { label: 'FOOTHOLD', cls: 'hb-acc-foot', rank: 3 },
    credentialed: { label: 'CREDS', cls: 'hb-acc-cred', rank: 2 },
    enumerated: { label: 'ENUM', cls: 'hb-acc-enum', rank: 1 },
    discovered: { label: 'SCAN', cls: 'hb-acc-disc', rank: 0 },
    scan_retry: { label: 'RETRY', cls: 'hb-acc-disc', rank: 0 },
    pivot_blocked: { label: 'PIVOT', cls: 'hb-acc-disc', rank: -1 },
  };
  function _inferHostIpFromFacts(f) {
    if (!f || !Array.isArray(f.facts)) return '';
    for (var i = 0; i < f.facts.length; i++) {
      var sc = f.facts[i] && f.facts[i].scope;
      if (sc && sc.indexOf('host:') === 0 && sc !== 'host:target') return sc.slice(5);
    }
    return '';
  }
  function isZeroPortPivotHost(f, eng) {
    if (!f || !f.facts) return false;
    var hasZeroScan = f.facts.some(function (x) {
      return x && x.state === 'supported' && x.kind === 'scan.nmap.quick' && x.value && x.value.noOpenPorts === true;
    });
    if (!hasZeroScan) return false;
    var hasAnyOpenPort = f.facts.some(function (x) {
      return x && x.state === 'supported' && (x.kind === 'ports.open' || /^port:\d+$/.test(x.kind));
    });
    if (hasAnyOpenPort) return false;
    var hasActivePivot = f.facts.some(function (x) {
      return x && x.state === 'supported' && x.kind === 'tunnel.reachable_via_pivot' && x.value && x.value.active;
    });
    if (hasActivePivot) return false;
    var hIp = _inferHostIpFromFacts(f);
    if (hIp && eng && OBOL.pack && typeof OBOL.pack.isUnreachedPivotHost === 'function') {
      return OBOL.pack.isUnreachedPivotHost(eng, hIp);
    }
    return false;
  }
  function isZeroPortRetryHost(f) {
    if (!f || !f.facts) return false;
    var hasAnyOpenPort = f.facts.some(function (x) {
      return x && x.state === 'supported' && (x.kind === 'ports.open' || /^port:\d+$/.test(x.kind));
    });
    if (hasAnyOpenPort) return false;
    return f.facts.some(function (x) {
      return x && x.state === 'supported' && (
        (x.kind === 'scan.nmap.degraded' && !(x.value && x.value.quickRecovered))
        || (x.kind === 'scan.nmap.quick' && x.value && x.value.noOpenPorts === true)
      );
    });
  }
  function hostLevel(f, eng) {
    if (f.has('access.system') || f.has('access.admin') || f.has('access.root')) return 'privileged';
    if (f.has('foothold.windows') || f.has('foothold.linux') || f.has('access.shell') || f.has('winrm.authenticated') || f.has('foothold.webshell')) return 'foothold';
    var curEng = eng || (OBOL.store && OBOL.store.active && OBOL.store.active()) || {};
    var isMulti = Array.isArray(curEng.targets) && curEng.targets.length > 1;
    if (f.facts.some(function (x) {
      if (!x || x.state !== 'supported') return false;
      if (/^(?:credential\.validated|(?:smb|ldap|winrm|rdp|ssh|ftp|mssql|mysql|postgres|http|wmi)\.authenticated)$/.test(x.kind)) return true;
      if (/^credential\.(?:available|plaintext|password|ntlm_hash)$/.test(x.kind)) {
        var xv = x.value || {};
        if (x.source === 'cross-host-reuse' || xv.unvalidatedOnTarget) return false;
        if (isMulti && (xv.method === 'briefing' || x.source === 'launch' || x.source === 'briefing' || x.source === 'params' || x.source === 'targets')) return false;
        return String(x.scope || '').indexOf('host:') === 0;
      }
      return false;
    })) return 'credentialed';
    if (isZeroPortPivotHost(f, curEng)) return 'pivot_blocked';
    if (isZeroPortRetryHost(f)) return 'scan_retry';
    if (f.facts.some(function (x) { return x.state === 'supported' && x.kind.indexOf('target.') !== 0 && x.kind.indexOf('host.') !== 0; })) return 'enumerated';
    return 'discovered';
  }
  function hostPorts(f) {
    var seen = {}, out = [];
    f.facts.forEach(function (x) { if (x.state !== 'supported') return; var p = (x.value || {}).port; if (p != null && !seen[p]) { seen[p] = 1; out.push(+p); } });
    return out.sort(function (a, b) { return a - b; });
  }
  function hostFlags(f) {
    var seen = {}, n = 0;
    ['objective.root_flag', 'objective.local_flag', 'objective.flag'].forEach(function (k) {
      (f.values(k) || []).forEach(function (v, idx) {
        var key = k + '|' + ((v && v.flag) ? String(v.flag).trim().toLowerCase() : idx);
        if (!seen[key]) { seen[key] = 1; n++; }
      });
    });
    return n;
  }
  function fval(f, k) { try { return (f.values(k) || [])[0] || null; } catch (e) { return null; } }
  function cleanOsDisplay(str) {
    if (!str) return '';
    str = String(str).trim();
    var cpeM = str.match(/cpe:\/o:([a-z0-9_-]+):([a-z0-9_.:-]+)/i);
    if (cpeM) {
      var prodParts = cpeM[2].split(':');
      var decoded = prodParts.join(' ')
        .replace(/_/g, ' ')
        .replace(/\bwindows\b/gi, 'Windows')
        .replace(/\bserver\b/gi, 'Server')
        .replace(/\br2\b/gi, 'R2')
        .replace(/\bsp(\d+)\b/gi, 'SP$1')
        .replace(/\bsp\b/gi, 'SP')
        .replace(/\s{2,}/g, ' ')
        .trim();
      if (/windows/i.test(decoded)) return decoded.indexOf('Windows') === 0 ? decoded : ('Windows ' + decoded);
      if (/ubuntu/i.test(decoded)) return decoded.indexOf('Ubuntu') === 0 ? decoded : ('Ubuntu ' + decoded);
      if (/debian/i.test(decoded)) return decoded.indexOf('Debian') === 0 ? decoded : ('Debian ' + decoded);
    }
    var cleaned = str.replace(/;\s*CPE:.*$/i, '').trim();
    if (/^Ubuntu(?:\s+\d(?:\b|$))?$/i.test(cleaned)) return 'Ubuntu Linux';
    return cleaned;
  }
  function hostOs(f, t) {
    var tgtOs = (t && t.os) ? cleanOsDisplay(t.os).trim() : '';
    if (tgtOs && !/^(?:Windows|Linux)$/i.test(tgtOs)) return tgtOs;
    var specific = '', fam = '';
    ['host.os_hint', 'host.os', 'host.os_family'].forEach(function (k) {
      (f.values(k) || []).forEach(function (v) {
        v = v || {};
        var os = cleanOsDisplay(v.os || '').trim();
        if (!specific && os && /[\s\d]/.test(os)) specific = os;
        if (!fam) fam = (v.family || v.name || (/^(windows|linux)$/i.test(os) ? os : '')).trim();
      });
    });
    if (specific) return specific;
    if (tgtOs) return tgtOs;
    if (fam) return fam.charAt(0).toUpperCase() + fam.slice(1);
    if (f && f.has && f.has('ports.open') && (f.has('port:22') || f.has('ssh.reachable'))) {
      var hasWinIndicator = (f.facts || []).some(function (x) {
        if (!x || x.state !== 'supported') return false;
        if (/^(?:smb|winrm|rdp|kerberos|mssql)\.reachable$|^ad\.dc_candidate$/.test(x.kind)) return true;
        var pm = /^port:(\d+)$/.exec(x.kind);
        if (pm) {
          var p = +pm[1];
          if (p === 88 || p === 135 || p === 139 || p === 389 || p === 445 || p === 593 || p === 636 || p === 1433 || p === 3268 || p === 3269 || p === 3389 || p === 5040 || p === 5985 || p === 5986 || p === 7680 || p === 9389 || p === 47001 || p >= 49152) return true;
        }
        return false;
      });
      if (!hasWinIndicator) return 'Linux (likely)';
    }
    return '';
  }
  function hostDomain(f) {
    var v = fval(f, 'ad.domain_known') || fval(f, 'host.domain') || fval(f, 'ad.dc_candidate') || fval(f, 'host.workgroup') || {};
    return (v && (v.domain || v.name || v.fqdn || v.dns_domain || v.label || v.workgroup)) || '';
  }
  function hostServices(f) {
    var out = [], seen = {};
    (f.facts || []).forEach(function (x) {
      if (x.state !== 'supported') return;
      var m = /^([a-z0-9]+)\.reachable$/.exec(x.kind);
      if (m) { var s = m[1].toUpperCase(); if (!seen[s]) { seen[s] = 1; out.push(s); } }
    });
    return out;
  }

  var WELL_KNOWN_PORTS = {
    21:    { short: 'ftp',      label: 'FTP File Transfer',             role: 'File Transfer',    cat: 'core' },
    22:    { short: 'ssh',      label: 'SSH Remote Shell',              role: 'Remote Shell',     cat: 'remote' },
    23:    { short: 'telnet',   label: 'Telnet Remote Shell',           role: 'Remote Shell',     cat: 'remote' },
    25:    { short: 'smtp',     label: 'SMTP Mail Transfer',            role: 'Mail',             cat: 'core' },
    53:    { short: 'dns',      label: 'DNS Name Server',               role: 'AD / Naming',      cat: 'ad' },
    69:    { short: 'tftp',     label: 'TFTP File Transfer',            role: 'File Transfer',    cat: 'core' },
    80:    { short: 'http',     label: 'HTTP Web Server',               role: 'Web App',          cat: 'web' },
    88:    { short: 'kerberos', label: 'Kerberos KDC',                  role: 'Active Directory', cat: 'ad' },
    110:   { short: 'pop3',     label: 'POP3 Mail',                     role: 'Mail',             cat: 'core' },
    111:   { short: 'rpcbind',  label: 'RPCBind / Portmapper',          role: 'RPC / NFS',        cat: 'core' },
    135:   { short: 'msrpc',    label: 'MS-RPC Endpoint Mapper',        role: 'Windows RPC',      cat: 'core' },
    139:   { short: 'netbios',  label: 'NetBIOS Session Service',       role: 'SMB / NetBIOS',    cat: 'smb' },
    143:   { short: 'imap',     label: 'IMAP Mail',                     role: 'Mail',             cat: 'core' },
    161:   { short: 'snmp',     label: 'SNMP Management',               role: 'Management',       cat: 'core' },
    389:   { short: 'ldap',     label: 'LDAP Directory',                role: 'Active Directory', cat: 'ad' },
    443:   { short: 'https',    label: 'HTTPS Web Server (TLS)',        role: 'Web App (TLS)',    cat: 'web' },
    445:   { short: 'smb',      label: 'SMB (Microsoft-DS)',            role: 'SMB / Shares',     cat: 'smb' },
    464:   { short: 'kpasswd',  label: 'Kerberos kpasswd5',             role: 'Active Directory', cat: 'ad' },
    465:   { short: 'smtps',    label: 'SMTPS (TLS)',                   role: 'Mail',             cat: 'core' },
    587:   { short: 'smtp-sub', label: 'SMTP Submission',               role: 'Mail',             cat: 'core' },
    593:   { short: 'rpc-http', label: 'RPC over HTTP',                 role: 'Windows RPC',      cat: 'core' },
    636:   { short: 'ldaps',    label: 'LDAPS Directory (TLS)',         role: 'Active Directory', cat: 'ad' },
    873:   { short: 'rsync',    label: 'Rsync File Sync Daemon',        role: 'File Transfer',    cat: 'core' },
    993:   { short: 'imaps',    label: 'IMAPS (TLS)',                   role: 'Mail',             cat: 'core' },
    995:   { short: 'pop3s',    label: 'POP3S (TLS)',                   role: 'Mail',             cat: 'core' },
    1433:  { short: 'mssql',    label: 'Microsoft SQL Server',          role: 'Database',         cat: 'db' },
    1521:  { short: 'oracle',   label: 'Oracle TNS Listener',           role: 'Database',         cat: 'db' },
    2049:  { short: 'nfs',      label: 'NFS Network File System',       role: 'File Share',       cat: 'core' },
    3268:  { short: 'gc-ldap',  label: 'AD Global Catalog',             role: 'Active Directory', cat: 'ad' },
    3269:  { short: 'gc-ldaps', label: 'AD Global Catalog (TLS)',       role: 'Active Directory', cat: 'ad' },
    3306:  { short: 'mysql',    label: 'MySQL / MariaDB',               role: 'Database',         cat: 'db' },
    3389:  { short: 'rdp',      label: 'Remote Desktop (RDP)',          role: 'GUI Desktop',      cat: 'remote' },
    5432:  { short: 'postgres', label: 'PostgreSQL Database',           role: 'Database',         cat: 'db' },
    5900:  { short: 'vnc',      label: 'VNC Remote Desktop',            role: 'GUI Desktop',      cat: 'remote' },
    5985:  { short: 'winrm',    label: 'WinRM (WS-Man HTTP)',           role: 'Remote Shell',     cat: 'remote' },
    5986:  { short: 'winrms',   label: 'WinRM (WS-Man HTTPS)',          role: 'Remote Shell',     cat: 'remote' },
    6379:  { short: 'redis',    label: 'Redis Key-Value Store',         role: 'Database',         cat: 'db' },
    9389:  { short: 'adws',     label: 'AD Web Services (ADWS)',        role: 'Active Directory', cat: 'ad' },
    27017: { short: 'mongodb',  label: 'MongoDB Database',              role: 'Database',         cat: 'db' }
  };

  var OS_BG_PORTS = {
    5040:  { short: 'cdpsvc',    label: 'Windows CDPSvc (Connected Devices)',       role: 'OS Background', cat: 'os-bg' },
    7680:  { short: 'wudo',      label: 'Windows Delivery Optimization (DoSvc)',    role: 'OS Background', cat: 'os-bg' },
    47001: { short: 'winrm-sys', label: 'Windows HTTP.sys Internal WinRM Listener', role: 'OS Background', cat: 'os-bg' }
  };

  var NMAP_TABLE_GUESS_RE = /^(?:unknown|commplex-link|cce4x|cognex-dataman|pando-pub|https?-alt|http-proxy|tcpwrapped|afs3-[a-z0-9-]+|ndsconnect|blackice-[a-z0-9-]+|sun-sr-[a-z0-9-]+|omniorb|jetdirect|ppp|socks|hosts2-ns|opsession-prxy|nessus|cgms|unisql)$/i;

  function stripRealmUser(u) {
    var s = String(u || '').trim();
    if (!s) return '';
    if (s.indexOf('\\') >= 0) s = s.split('\\').pop();
    if (s.indexOf('@') > 0) s = s.slice(0, s.indexOf('@'));
    return s.trim().toLowerCase();
  }

  function hostCredStatuses(ip, facts, eng) {
    eng = eng || (OBOL.store && OBOL.store.active && OBOL.store.active()) || {};
    facts = facts || (OBOL.store && OBOL.store.factSetForTarget ? OBOL.store.factSetForTarget(ip) : null);
    if (!facts) return [];
    var idn = (OBOL.store && OBOL.store.targetIdentity) ? OBOL.store.targetIdentity(ip) : { hostname: '' };
    var hostBare = String((idn && idn.hostname) || '').split('.')[0].toLowerCase();

    var creds = (OBOL.context && OBOL.context.credentials) ? OBOL.context.credentials(eng) : [];
    if (!creds.length) {
      var seenU = {};
      ['credential.plaintext', 'credential.password', 'credential.nt_hash', 'credential.available'].forEach(function (k) {
        (facts.values(k) || []).forEach(function (v) {
          v = v || {};
          var u = String(v.user || v.username || '').trim();
          var b = stripRealmUser(u);
          if (!b || seenU[b]) return;
          seenU[b] = 1;
          creds.push({
            user: u,
            domain: v.domain || '',
            password: v.password || (v.secret_type !== 'nt_hash' ? v.secret : '') || '',
            nthash: v.nthash || v.nt_hash || (v.secret_type === 'nt_hash' ? v.secret : '') || '',
            secretType: (v.nthash || v.nt_hash || v.secret_type === 'nt_hash') ? 'NT' : 'PW',
            forHost: v.forHost || '',
            host: v.host || ''
          });
        });
      });
    }

    var adminUsers = {}, validUsers = {}, rejectedUsers = {};
    (facts.values('access.admin') || []).forEach(function (v) {
      var bu = stripRealmUser(v && (v.user || v.username));
      if (bu) adminUsers[bu] = 1;
    });
    ['winrm.authenticated', 'rdp.authenticated', 'ssh.authenticated', 'smb.authenticated', 'credential.validated', 'mssql.authenticated', 'mysql.authenticated', 'postgres.authenticated', 'ftp.authenticated'].forEach(function (k) {
      (facts.values(k) || []).forEach(function (v) {
        var bu = stripRealmUser(v && (v.user || v.username));
        if (bu) validUsers[bu] = 1;
      });
    });
    (facts.values('credential.rejected') || []).forEach(function (v) {
      var bu = stripRealmUser(v && (v.user || v.username));
      if (bu) rejectedUsers[bu] = 1;
    });

    var out = creds.map(function (c) {
      var bu = stripRealmUser(c.user || c.username);
      var forHostBare = String(c.forHost || '').split('.')[0].toLowerCase();
      var isAdmin = Boolean(bu && adminUsers[bu]);
      var isValid = isAdmin || Boolean(bu && validUsers[bu]);
      var isForHost = Boolean(hostBare && forHostBare && hostBare === forHostBare);
      var isRej = !isValid && Boolean(bu && rejectedUsers[bu]);
      var status = isAdmin ? 'admin' : isValid ? 'valid' : isForHost ? 'for-host' : isRej ? 'rejected' : 'untested';
      var badgeLabel = isAdmin ? 'ADMIN (Pwn3d!)' : isValid ? 'Valid' : isForHost ? ('Local Cred (' + hostBare.toUpperCase() + ')') : isRej ? 'Rejected' : 'Untested';
      var badgeCls = isAdmin ? 'cred-st-admin' : isValid ? 'cred-st-valid' : isForHost ? 'cred-st-hint' : isRej ? 'cred-st-rej' : 'cred-st-untested';
      return {
        user: c.user || c.username || '',
        domain: c.domain || '',
        password: c.password || '',
        nthash: c.nthash || '',
        secretType: c.secretType || 'PW',
        forHost: c.forHost || '',
        status: status,
        badgeLabel: badgeLabel,
        badgeCls: badgeCls
      };
    });

    var ORDER = { admin: 0, valid: 1, 'for-host': 2, untested: 3, rejected: 4 };
    out.sort(function (a, b) { return (ORDER[a.status] || 9) - (ORDER[b.status] || 9); });
    return out;
  }

  function classifyHostPorts(ip, facts, eng) {
    eng = eng || (OBOL.store && OBOL.store.active && OBOL.store.active()) || {};
    facts = facts || (OBOL.store && OBOL.store.factSetForTarget ? OBOL.store.factSetForTarget(ip) : null);
    if (!facts) return { realPorts: [], ephemeralRpc: [], customPorts: [], unprobedCustomPorts: [], probedCustomPorts: [], allRealScanCmd: '', customScanCmd: '' };

    var portMap = {};
    function ensurePort(p) {
      p = +p;
      if (!(p >= 1 && p <= 65535)) return null;
      if (!portMap[p]) portMap[p] = { port: p, protocol: 'tcp', service: '', rawService: '', version: '', banners: [], versionProbed: false, httpConfirmed: false };
      return portMap[p];
    }

    var hasManageEngine = facts.has('web.fingerprint.manageengine_am') || facts.has('vuln.manageengine_am');

    (facts.facts || []).forEach(function (x) {
      if (!x || x.state !== 'supported') return;
      var v = x.value || {};
      var mPort = /^port:(\d+)$/.exec(x.kind);
      if (mPort) {
        var entry = ensurePort(+mPort[1]);
        if (entry) {
          if (v.protocol) entry.protocol = String(v.protocol).toLowerCase();
          if (v.service) {
            var rawSvc = String(v.service).trim();
            if (/\?$/.test(rawSvc)) {
              entry.versionProbed = true;
              entry.rawService = rawSvc;
            }
            var cleanSvc = rawSvc.replace(/\?$/, '');
            if (!entry.service || entry.service === 'unknown' || cleanSvc.indexOf('ssl/') === 0) {
              entry.service = cleanSvc;
            }
          }
          if (v.versionProbed) entry.versionProbed = true;
          if (v.version) {
            entry.version = String(v.version);
            entry.versionProbed = true;
            if (entry.banners.indexOf(entry.version) < 0) entry.banners.push(entry.version);
          }
        }
      } else if (v.port != null) {
        var e2 = ensurePort(+v.port);
        if (e2) {
          if (v.service) {
            var rawSvc2 = String(v.service).trim();
            if (/\?$/.test(rawSvc2)) e2.versionProbed = true;
            var cleanSvc2 = rawSvc2.replace(/\?$/, '');
            if (!e2.service || e2.service === 'unknown') e2.service = cleanSvc2;
          }
          if (x.kind === 'service.http') {
            e2.httpConfirmed = true;
            e2.versionProbed = true;
            if (v.version && /^appmanager$/i.test(String(v.version).trim())) hasManageEngine = true;
          }
          if (x.kind === 'service.version' || x.kind.indexOf('service.') === 0) {
            var verStr = v.raw || [v.product, v.version].filter(Boolean).join(' ') || v.version || '';
            if (verStr) {
              e2.version = String(verStr);
              e2.versionProbed = true;
              if (e2.banners.indexOf(e2.version) < 0) e2.banners.push(e2.version);
              if (/^appmanager$/i.test(e2.version.trim())) hasManageEngine = true;
            }
          }
        }
      }
    });

    ((eng && eng.activities) || []).forEach(function (act) {
      if (!act || (!act.stdout && !act.output)) return;
      var txt = String(act.stdout || act.output || '');
      var hostTxt = txt;
      if (/^\s*Nmap scan report for\s+/im.test(txt)) {
        var chunks = txt.split(/(?=^\s*Nmap scan report for\s+)/im);
        var reportChunks = chunks.filter(function (c) { return /^\s*Nmap scan report for\s+/i.test(c); });
        var matchedChunks = reportChunks.filter(function (c) {
          var firstLn = c.split(/\r?\n/, 1)[0] || '';
          if (firstLn.indexOf(ip) >= 0) return true;
          var anyIpInHdr = /\b(?:\d{1,3}\.){3}\d{1,3}\b/.test(firstLn);
          return !anyIpInHdr && reportChunks.length === 1 && act.target === ip;
        });
        if (!matchedChunks.length) return;
        hostTxt = matchedChunks.join('\n');
      } else if (act.target !== ip) {
        return;
      }
      if (/(?:Server|_?http-server-header):\s*AppManager\b|Set-Cookie:\s*JSESSIONID_APM_|commonName=APPLICATIONSMANAGER/i.test(hostTxt)) {
        hasManageEngine = true;
      }
      var didSv = /Service detection performed/i.test(txt) || /\b-s[A-Za-z]*V\b/i.test(String(act.command || ''));
      var curP = 0, curBlk = '';
      function flushBlk(pNum, blk) {
        if (!pNum || !portMap[pNum]) return;
        var ent = portMap[pNum];
        if (didSv) ent.versionProbed = true;
        if (!blk) return;
        if (/HTTP\/1\.[01]\s+[1-5]\d{2}\b/i.test(blk)) {
          ent.httpConfirmed = true;
          ent.versionProbed = true;
        }
        var msM = /MAINSERVER_RESPONSE:<serverinfo[^>]*?\bwebserver="(\d+)"/i.exec(blk);
        if (msM && !ent.version) {
          ent.version = 'ManageEngine MainServer HTTP XML (webserver:' + msM[1] + ')';
        }
        if ((/Server:\s*AppManager\b/i.test(blk) || /JSESSIONID_APM_/i.test(blk)) && (!ent.version || /^appmanager$/i.test(ent.version))) {
          ent.version = 'AppManager';
        }
        if (pNum === 1978 && /\bsystem\s+windows\s+\d+\.\d+\b/i.test(blk)) {
          ent.version = 'WiFi Mouse Server (Unauthenticated RCE - EDB-50972)';
          ent.service = 'wifi-mouse';
          ent.versionProbed = true;
        }
      }
      hostTxt.split(/\r?\n/).forEach(function (ln) {
        var pm = /^\s*(\d{1,5})\/(tcp|udp)\s+open\s+(\S+)(?:\s+(.*))?$/i.exec(ln);
        if (pm) {
          flushBlk(curP, curBlk);
          curP = +pm[1];
          curBlk = '';
          var ent = ensurePort(curP);
          if (ent) {
            if (/\?$/.test(pm[3]) || didSv) ent.versionProbed = true;
            if (/\?$/.test(pm[3])) ent.rawService = pm[3];
            var vCol = String(pm[4] || '').trim();
            if (vCol && !ent.version) {
              ent.version = vCol;
              ent.versionProbed = true;
            }
          }
          return;
        }
        if (curP && /^\s*\|/.test(ln)) {
          curBlk += ln + '\n';
        } else if (!/^\s*$/.test(ln)) {
          flushBlk(curP, curBlk);
          curP = 0;
          curBlk = '';
        }
      });
      flushBlk(curP, curBlk);
    });
    if (portMap[3000] && portMap[3001] && portMap[3003] && (facts.has('vuln.aerospike') || facts.has('aerospike.reachable') || (/^(?:ppp\??|aerospike|unknown)$/i.test(portMap[3000].rawService || portMap[3000].service || '') && /^(?:nessus\??|aerospike.*|unknown)$/i.test(portMap[3001].rawService || portMap[3001].service || '')))) {
      if (!portMap[3000].version) portMap[3000].version = 'Aerospike Server (service - CVE-2020-13151)';
      if (!portMap[3001].version) portMap[3001].version = 'Aerospike Server (fabric)';
      if (!portMap[3003].version) portMap[3003].version = 'Aerospike Server (info)';
      portMap[3000].service = 'aerospike';
      portMap[3001].service = 'aerospike-fabric';
      portMap[3003].service = 'aerospike-info';
    }
    if (portMap[1978] && facts.has('vuln.wifi_mouse') && !portMap[1978].version) {
      portMap[1978].version = 'WiFi Mouse Server (Unauthenticated RCE - EDB-50972)';
      portMap[1978].service = 'wifi-mouse';
    }

    var creds = hostCredStatuses(ip, facts, eng);
    var bestCred = creds.find(function (c) { return c.status === 'admin' || c.status === 'valid' || c.status === 'for-host'; }) || creds[0] || null;
    var idn = (OBOL.store && OBOL.store.targetIdentity) ? OBOL.store.targetIdentity(ip) : { domain: '' };
    var dom = (bestCred && bestCred.domain) || (idn && idn.domain) || (eng.params && eng.params.domain) || '';
    var uStr = bestCred ? bestCred.user : ((eng.params && eng.params.user) || '');
    var pStr = bestCred ? (bestCred.password || '') : ((eng.params && eng.params.password) || '');

    var hasAdmin = facts.has('access.admin') || facts.has('access.system');
    var hasSmbAuth = hasAdmin || facts.has('smb.authenticated');
    var hasSmbNull = facts.has('smb.null_session');
    var hasWinrmAuth = hasAdmin || facts.has('winrm.authenticated');
    var hasRdpAuth = hasAdmin || facts.has('rdp.authenticated');
    var hasWinFoothold = hasAdmin || facts.has('foothold.windows') || facts.has('winrm.authenticated');

    var allNums = Object.keys(portMap).map(Number).sort(function (a, b) { return a - b; });
    var realPorts = [], ephemeralRpc = [], customPorts = [], unprobedCustomPorts = [], probedCustomPorts = [];

    allNums.forEach(function (p) {
      var raw = portMap[p];
      var svcLow = String(raw.service || '').toLowerCase();
      var isEphemeral = p >= 49152 && (!raw.version || /^Microsoft Windows RPC$/i.test(raw.version)) && (!svcLow || svcLow === 'unknown' || svcLow === 'msrpc' || svcLow === 'dynamic' || svcLow === 'tcpwrapped');
      if (isEphemeral) {
        ephemeralRpc.push(p);
        return;
      }

      var wk = WELL_KNOWN_PORTS[p] || null;
      var osBg = (!wk && OS_BG_PORTS[p] && (!raw.version || /^(?:Microsoft HTTPAPI httpd|Windows Delivery Optimization)/i.test(raw.version))) ? OS_BG_PORTS[p] : null;
      var isCustom = !wk && !osBg;
      var isTableGuess = !raw.version && !raw.httpConfirmed && ((isCustom && !raw.versionProbed) || !svcLow || NMAP_TABLE_GUESS_RE.test(svcLow));
      var needsVersionScan = !raw.version && !raw.versionProbed && !raw.httpConfirmed && (isCustom || isTableGuess);
      var isSilentAfterSv = Boolean(raw.versionProbed && !raw.version && !raw.httpConfirmed && (isCustom || isTableGuess));
      var isManageEnginePort = Boolean(hasManageEngine && (p === 44444 || p === 8443 || p === 9090 || /^appmanager$/i.test(raw.version || '')));

      var shortName = isManageEnginePort
        ? 'appmanager'
        : (/mainserver/i.test(raw.version || '')
            ? 'http-xml'
            : (wk ? wk.short : osBg ? osBg.short : (raw.httpConfirmed ? 'http' : (svcLow && !isTableGuess ? svcLow : ('custom-' + p)))));
      var role = isManageEnginePort
        ? 'Web App / RCE Lead'
        : (/mainserver/i.test(raw.version || '')
            ? 'AppManager Sync'
            : (wk ? wk.role : osBg ? osBg.role : (isSilentAfterSv ? 'Silent Listener' : (raw.version || raw.httpConfirmed ? 'Custom HTTP / App' : 'Custom / Needs -sV'))));
      var cat = (isManageEnginePort || raw.httpConfirmed) ? 'web' : (wk ? wk.cat : osBg ? osBg.cat : (isCustom ? 'custom' : 'core'));

      var serviceTitle = raw.version
        ? raw.version
        : wk
          ? (wk.label + (svcLow && svcLow !== wk.short ? ' (' + raw.service + ')' : ''))
          : osBg
            ? osBg.label
            : isSilentAfterSv
              ? ('Silent TCP Listener - No banner returned to Nmap -sV' + (raw.rawService ? ' (' + raw.rawService + ')' : '') + ' · Check PID on-host')
              : raw.httpConfirmed
                ? ('HTTP Service (Confirmed via Nmap fingerprint' + (raw.service ? ' · ' + raw.service : '') + ')')
                : (raw.service && raw.service !== 'unknown'
                    ? (raw.service + ' - Nmap port-table guess (needs -sV or local check)')
                    : 'Unfingerprinted custom port (run -sV or inspect locally)');

      if (isManageEnginePort) {
        serviceTitle = p === 44444
          ? 'ManageEngine Applications Manager HTTP (Web Console · /webclient/common/jsp/home.jsp)'
          : (p === 8443 ? 'ManageEngine Applications Manager HTTPS (AppManager TLS · /webclient/common/jsp/home.jsp)' : serviceTitle);
      }

      var authLabel = 'Open', authCls = 'port-st-open';
      if (p === 445 || p === 139) {
        if (hasAdmin) { authLabel = 'ADMIN (Pwn3d!)'; authCls = 'port-st-admin'; }
        else if (hasSmbAuth) { authLabel = 'Authenticated'; authCls = 'port-st-valid'; }
        else if (hasSmbNull) { authLabel = 'Null Session'; authCls = 'port-st-warn'; }
      } else if (p === 5985 || p === 5986) {
        if (hasWinrmAuth) { authLabel = hasAdmin ? 'Admin Shell Ready' : 'WinRM Shell Ready'; authCls = hasAdmin ? 'port-st-admin' : 'port-st-valid'; }
      } else if (p === 3389) {
        if (hasRdpAuth) { authLabel = 'RDP Desktop Ready'; authCls = hasAdmin ? 'port-st-admin' : 'port-st-valid'; }
      } else if (p === 3306) {
        if (hasWinFoothold) { authLabel = 'Test Local Root On-Host'; authCls = 'port-st-warn'; }
      } else if (osBg) {
        authLabel = 'OS Listener'; authCls = 'port-st-muted';
      } else if (isManageEnginePort) {
        authLabel = 'AppManager (Try admin:admin)'; authCls = 'port-st-valid';
      } else if (/mainserver/i.test(raw.version || '') || raw.httpConfirmed) {
        authLabel = 'HTTP 200 OK (-sV)'; authCls = 'port-st-valid';
      } else if (isSilentAfterSv) {
        authLabel = '-sV Probed (Silent)'; authCls = 'port-st-muted';
      } else if (needsVersionScan) {
        authLabel = 'Needs -sV Probe'; authCls = 'port-st-warn';
      } else if (raw.versionProbed) {
        authLabel = 'Fingerprinted (-sV)'; authCls = 'port-st-valid';
      }

      var probeCmd = '';
      var probeLabel = 'Probe';
      if (p === 445) {
        probeCmd = (uStr && pStr)
          ? ("nxc smb " + ip + " -u '" + uStr + "' -p '" + pStr + "' --shares")
          : ("nxc smb " + ip + " -u '' -p '' --shares");
        probeLabel = 'Shares';
      } else if (p === 5985 || p === 5986) {
        probeCmd = (uStr && pStr)
          ? ("evil-winrm -i " + ip + (p === 5986 ? " -S" : "") + " -u '" + uStr + "' -p '" + pStr + "'")
          : ("nxc winrm " + ip);
        probeLabel = (uStr && pStr) ? 'WinRM Shell' : 'Check WinRM';
      } else if (p === 3389) {
        probeCmd = (uStr && pStr)
          ? ("xfreerdp /v:" + ip + " /u:'" + uStr + "' /p:'" + pStr + "'" + (dom ? " /d:'" + dom + "'" : "") + " /cert:ignore /tls:seclevel:0 +clipboard /dynamic-resolution /drive:share,.")
          : ("nxc rdp " + ip);
        probeLabel = (uStr && pStr) ? 'RDP + Share' : 'Check RDP';
      } else if (p === 3306) {
        probeCmd = hasWinFoothold
          ? 'cmd /c "if exist C:\\xampp\\mysql\\bin\\mysqldump.exe (C:\\xampp\\mysql\\bin\\mysqldump.exe -u root --all-databases) else (mysqldump -u root --all-databases)"'
          : ('nmap -Pn -sV -p 3306 --script mysql-info,mysql-empty-password ' + ip);
        probeLabel = hasWinFoothold ? 'Dump Local DB' : 'Probe MySQL';
      } else if (isManageEnginePort) {
        var meScheme = (p === 8443 || svcLow.indexOf('ssl') >= 0 || svcLow.indexOf('https') >= 0) ? 'https' : 'http';
        probeCmd = 'curl -kILs ' + meScheme + '://' + ip + ':' + p + '/webclient/common/jsp/home.jsp | head -n 25';
        probeLabel = 'Check Console';
      } else if (p === 80 || p === 443 || p === 8080 || p === 8443 || cat === 'web' || raw.httpConfirmed) {
        var scheme = (p === 443 || p === 8443 || svcLow.indexOf('ssl') >= 0 || svcLow.indexOf('https') >= 0) ? 'https' : 'http';
        probeCmd = 'curl -kILs ' + scheme + '://' + ip + ':' + p + '/ | head -n 30';
        probeLabel = 'Headers';
      } else if (p === 389 || p === 636 || p === 3268) {
        probeCmd = (uStr && pStr)
          ? ("nxc ldap " + ip + " -u '" + uStr + "' -p '" + pStr + "' --users")
          : ('nmap -Pn -sV -p ' + p + ' --script ldap-rootdse ' + ip);
        probeLabel = 'LDAP Enum';
      } else if (isSilentAfterSv && hasWinFoothold) {
        probeCmd = 'cmd /c "for /f \\"tokens=5\\" %a in (\'netstat -ano ^| findstr :' + p + '\') do @tasklist /fi \\"pid eq %a\\""';
        probeLabel = 'Find PID (On-Host)';
      } else if (raw.versionProbed || raw.version) {
        var portNse = (OBOL.command && typeof OBOL.command.buildNmapNseScripts === 'function')
          ? OBOL.command.buildNmapNseScripts([p], null)
          : 'default,safe';
        probeCmd = 'nmap -Pn -sV -p ' + p + ' --script ' + portNse + ' ' + ip;
        probeLabel = 'NSE Probe';
      } else {
        probeCmd = 'nmap -Pn -sC -sV -p ' + p + ' ' + ip;
        probeLabel = '-sC -sV';
      }

      if (isCustom) {
        customPorts.push(p);
        if (needsVersionScan) unprobedCustomPorts.push(p);
        else probedCustomPorts.push(p);
      }

      realPorts.push({
        port: p,
        protocol: raw.protocol || 'tcp',
        service: raw.rawService || raw.service || (wk ? wk.short : 'unknown'),
        short: shortName,
        serviceTitle: serviceTitle,
        version: raw.version || '',
        role: role,
        cat: cat,
        isCustom: isCustom,
        isOsBg: Boolean(osBg),
        needsVersionScan: needsVersionScan,
        isSilentAfterSv: isSilentAfterSv,
        versionProbed: Boolean(raw.versionProbed || raw.version || raw.httpConfirmed),
        authLabel: authLabel,
        authCls: authCls,
        probeCmd: probeCmd,
        probeLabel: probeLabel
      });
    });

    var nonBgRealPorts = realPorts.filter(function (r) { return !r.isOsBg; });
    var realPortNums = nonBgRealPorts.map(function (r) { return r.port; });
    if (!realPortNums.length) realPortNums = realPorts.map(function (r) { return r.port; });
    var allRealProbed = nonBgRealPorts.length > 0 && nonBgRealPorts.every(function (r) { return r.versionProbed; });
    var allRealNse = (allRealProbed && OBOL.command && typeof OBOL.command.buildNmapNseScripts === 'function')
      ? OBOL.command.buildNmapNseScripts(realPortNums, facts)
      : '';
    var allRealScanCmd = realPortNums.length
      ? (allRealProbed && allRealNse
          ? ('nmap -Pn -sV -p ' + realPortNums.join(',') + ' --script ' + allRealNse + ' -oN scans/nmap-nse-' + ip + '.txt ' + ip)
          : ('nmap -Pn -sC -sV -p ' + realPortNums.join(',') + ' -oN scans/nmap-services-' + ip + '.txt ' + ip))
      : '';
    var customScanCmd = unprobedCustomPorts.length
      ? ('nmap -Pn -sC -sV -p ' + unprobedCustomPorts.join(',') + ' -oN scans/nmap-custom-' + ip + '.txt ' + ip)
      : '';

    return {
      realPorts: realPorts,
      ephemeralRpc: ephemeralRpc,
      customPorts: customPorts,
      unprobedCustomPorts: unprobedCustomPorts,
      probedCustomPorts: probedCustomPorts,
      allRealProbed: allRealProbed,
      allRealScanCmd: allRealScanCmd,
      customScanCmd: customScanCmd
    };
  }

  function _hostRawText(ip, eng) {
    var chunksOut = [];
    ((eng && eng.activities) || []).forEach(function (act) {
      if (!act || (!act.stdout && !act.output)) return;
      var txt = String(act.stdout || act.output || '');
      if (/^\s*Nmap scan report for\s+/im.test(txt)) {
        var rChunks = txt.split(/(?=^\s*Nmap scan report for\s+)/im).filter(function (c) { return /^\s*Nmap scan report for\s+/i.test(c); });
        rChunks.forEach(function (c) {
          var firstLn = c.split(/\r?\n/, 1)[0] || '';
          if (firstLn.indexOf(ip) >= 0 || (!/\b(?:\d{1,3}\.){3}\d{1,3}\b/.test(firstLn) && rChunks.length === 1 && act.target === ip)) {
            chunksOut.push(c);
          }
        });
      } else if (act.target === ip || act.scope === 'host:' + ip) {
        chunksOut.push(txt);
      }
    });
    return chunksOut.join('\n');
  }

  function _extractSigLines(rawTxt, lineRes, maxLines, fallback) {
    if (!rawTxt) return fallback || '';
    var lines = rawTxt.split(/\r?\n/);
    var matched = [], seenNorm = {}, portIdxMap = {};
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i].replace(/\s+$/, '');
      if (!ln.trim()) continue;
      for (var r = 0; r < lineRes.length; r++) {
        if (lineRes[r].test(ln)) {
          var clean = ln.trim();
          var norm = clean.replace(/\s+/g, ' ').toLowerCase();
          if (seenNorm[norm]) break;
          seenNorm[norm] = true;
          var pm = /^(\d+\/(?:tcp|udp))\s+open\s+(.*)$/i.exec(clean);
          if (pm) {
            var pKey = pm[1].toLowerCase();
            if (portIdxMap[pKey] !== undefined) {
              if (clean.length > matched[portIdxMap[pKey]].length) {
                matched[portIdxMap[pKey]] = clean;
              }
              break;
            }
            if (matched.length < (maxLines || 4)) {
              portIdxMap[pKey] = matched.length;
              matched.push(clean);
            }
          } else if (matched.length < (maxLines || 4)) {
            matched.push(clean);
          }
          break;
        }
      }
    }
    return matched.length ? matched.join('\n') : (fallback || '');
  }

  function explainHostLeads(ip, facts, eng) {
    eng = eng || (OBOL.store && OBOL.store.active && OBOL.store.active()) || {};
    facts = facts || (OBOL.store && OBOL.store.factSetForTarget ? OBOL.store.factSetForTarget(ip) : null);
    if (!facts || !facts.has) return [];
    var rawTxt = _hostRawText(ip, eng);
    var pack = (OBOL.packs && OBOL.packs.actions) ? OBOL.packs.actions() : [];
    var wsTokens = (OBOL.workspace && OBOL.workspace.tokens) ? OBOL.workspace.tokens(eng) : {};
    var fillParams = Object.assign({}, eng.params || {}, { target: ip });

    function resolveMove(moveId, factKind) {
      var act = null;
      if (moveId) {
        act = pack.find(function (a) { return a && a.id === moveId; }) || null;
      }
      if (!act && factKind) {
        act = pack.find(function (a) {
          if (!a) return false;
          var reqs = a.gates || a.requires || [];
          return reqs.some(function (r) {
            if (typeof r === 'string') return r === factKind;
            if (r && Array.isArray(r.kinds)) return r.kinds.indexOf(factKind) >= 0;
            return false;
          });
        }) || null;
      }
      if (!act) return { moveId: moveId || '', moveTitle: '', command: '' };
      var cmd = '';
      var bestIdx = (OBOL.pack && typeof OBOL.pack.preferredCommandIndex === 'function')
        ? OBOL.pack.preferredCommandIndex(act, 'remote', facts)
        : 0;
      try {
        if (OBOL.command && typeof OBOL.command.fillCommand === 'function') {
          var fc = OBOL.command.fillCommand(act, facts, { params: fillParams, profile: eng.profile, workspace: wsTokens }, bestIdx);
          cmd = (fc && (fc.filled || fc.run)) || '';
        }
      } catch (e) {}
      if (!cmd && act.commands && act.commands[bestIdx]) cmd = act.commands[bestIdx].run || '';
      if (!cmd && act.commands && act.commands[0]) cmd = act.commands[0].run || '';
      return { moveId: act.id, moveTitle: act.title || act.id, command: cmd };
    }

    var leads = [], handledKinds = {};

    if (facts.has('vuln.aerospike') || facts.has('aerospike.reachable')) {
      handledKinds['vuln.aerospike'] = true;
      handledKinds['aerospike.reachable'] = true;
      var aeroSig = _extractSigLines(rawTxt, [
        /^\s*300[013]\/tcp\s+open\b/i,
        /Aerospike/i
      ], 4, '3000/tcp open ppp?  | 3001/tcp open nessus?  | 3003/tcp open cgms? (Aerospike cluster port triad)');
      var aeroMv = resolveMove('aerospike-udf-rce', 'vuln.aerospike');
      leads.push({
        id: 'vuln.aerospike',
        factKind: 'vuln.aerospike',
        badge: 'Aerospike RCE Lead',
        title: 'Aerospike Database Unauthenticated Lua UDF RCE (CVE-2020-13151)',
        severity: 'high',
        port: '3000, 3001, 3003/tcp',
        signature: aeroSig,
        meaning: 'Ports 3000 (service), 3001 (fabric), and 3003 (info) form the signature port triad of an Aerospike NoSQL cluster. Unauthenticated Aerospike clusters in versions <= 5.1.0.3 allow any client to register a custom Lua User-Defined Function (UDF) and execute OS commands via os.execute().',
        moveId: aeroMv.moveId,
        moveTitle: aeroMv.moveTitle || 'Aerospike Database Unauthenticated Lua UDF Remote Code Execution (CVE-2020-13151)',
        command: aeroMv.command
      });
    }

    if (facts.has('vuln.wifi_mouse')) {
      handledKinds['vuln.wifi_mouse'] = true;
      var wmSig = _extractSigLines(rawTxt, [
        /^\s*1978\/tcp\s+open\b/i,
        /\bsystem\s+windows\s+\d+\.\d+\b/i
      ], 3, '1978/tcp open remotelyanywhere? -> greeting: "system windows 6.2"');
      var wmMv = resolveMove('wifi-mouse-rce', 'vuln.wifi_mouse');
      leads.push({
        id: 'vuln.wifi_mouse',
        factKind: 'vuln.wifi_mouse',
        badge: 'WiFi Mouse RCE Lead',
        title: 'WiFi Mouse Server Unauthenticated Remote Code Execution (EDB-50972)',
        severity: 'high',
        port: '1978/tcp',
        signature: wmSig,
        meaning: 'Port 1978/tcp returned the Necta WiFi Mouse Server desktop-control handshake ("system windows ..."). WiFi Mouse Server accepts unauthenticated mouse/keyboard packet commands over TCP 1978, allowing you to remotely open cmd.exe or trigger a payload download for an immediate shell.',
        moveId: wmMv.moveId,
        moveTitle: wmMv.moveTitle || 'WiFi Mouse Server Unauthenticated RCE (EDB-50972)',
        command: wmMv.command
      });
    }

    if (facts.has('http.exposed') || facts.has('web.exposed_artifact')) {
      handledKinds['http.exposed'] = true;
      handledKinds['web.exposed_artifact'] = true;
      var expVals = (facts.values('http.exposed') || []).concat(facts.values('web.exposed_artifact') || []);
      function isGitExpVal(v) {
        return !!(v && (v.kind === 'git' || /\.git(?:\/|$)/i.test(String(v.path || v.url || (v.paths && v.paths[0]) || (v.urls && v.urls[0]) || ''))));
      }
      var gitVal = expVals.find(isGitExpVal) || null;
      var nonDirVal = expVals.find(function (v) { return v && v.kind !== 'directory_listing' && !isGitExpVal(v); }) || null;
      if (gitVal) {
        var gitPort = (gitVal.port || 80) + '/tcp';
        var gitSig = _extractSigLines(rawTxt, [
          /^\s*\d+\/tcp\s+open\s+http/i,
          /http-git:/i,
          /Git repository found!/i,
          /Repository description:/i,
          /Remotes:/i,
          /https?:\/\/[^\s@]+@/i
        ], 6, (gitVal.url || ('http://' + ip + '/.git/')) + ' (http-git: Git repository found!)');
        var gitMv = resolveMove('git-exposed', 'http.exposed');
        var vcsCand = (facts.values('credential.candidate') || []).find(function (c) { return c && c.kind === 'vcs_token' && c.token; }) || null;
        var hasRemoteToken = !!(vcsCand || (gitVal.remote && /https?:\/\/[^\/@\s]+@/i.test(gitVal.remote)));
        var gitMeaning = hasRemoteToken
          ? ('Nmap\'s http-git script confirmed a live .git directory is publicly readable over HTTP and already extracted an embedded VCS token/credential from .git/config (' + (vcsCand ? vcsCand.token : gitVal.remote) + '). Reconstructing the Git repository with git-dumper exposes the full source code, commit history, configuration files, and any credentials committed or later removed.')
          : 'Nmap\'s http-git script confirmed a live .git directory is publicly readable over HTTP. Reconstructing the Git repository with git-dumper exposes the application\'s source code, commit history, configuration files, and any credentials committed or later removed.';
        leads.push({
          id: 'http.exposed.git',
          factKind: 'http.exposed',
          badge: '.git Exposed',
          title: hasRemoteToken ? 'Exposed .git Repository + Leaked VCS Token in .git/config' : 'Exposed .git Repository on Web Root',
          severity: 'high',
          port: gitPort,
          signature: gitSig,
          meaning: gitMeaning,
          moveId: gitMv.moveId,
          moveTitle: gitMv.moveTitle || 'Exposed .git Directory Reconstruction (git-dumper)',
          command: gitMv.command
        });
      }
      if (nonDirVal) {
        var artPortNum = nonDirVal.port || 80;
        var artPort = artPortNum + '/tcp';
        var artPath = nonDirVal.path || (nonDirVal.paths && nonDirVal.paths[0]) || nonDirVal.url || '/exposed';
        var artLabel = nonDirVal.label || (nonDirVal.kind === 'database_dir' ? 'Database Directory' : 'Web Artifact');
        var escArtPath = String(artPath).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        var artSig = _extractSigLines(rawTxt, [
          new RegExp(escArtPath + ':', 'i'),
          /BlogWorx|Database|Backup|Config/i
        ], 3, (nonDirVal.url || (nonDirVal.urls && nonDirVal.urls[0]) || (artPort + ' -> ' + artPath + (nonDirVal.label ? (' (' + nonDirVal.label + ')') : ''))));
        var artMv = resolveMove('exposed-files', 'web.exposed_artifact');
        var artScheme = (artPortNum === 443 || artPortNum === 8443) ? 'https' : 'http';
        var artPortSuf = (artPortNum === 80 || artPortNum === 443) ? '' : (':' + artPortNum);
        var artCmd = (artPath && artPath.charAt(0) === '/')
          ? ('curl -ksL ' + artScheme + '://' + ip + artPortSuf + artPath + ' | head -n 40')
          : artMv.command;
        leads.push({
          id: 'web.exposed_artifact',
          factKind: 'web.exposed_artifact',
          badge: nonDirVal.kind === 'database_dir' ? 'Exposed Database Dir' : 'Exposed Web Artifact',
          title: 'Exposed ' + artLabel + ' (' + artPath + ')',
          severity: nonDirVal.kind === 'database_dir' ? 'high' : 'med',
          port: artPort,
          signature: artSig,
          meaning: nonDirVal.kind === 'database_dir'
            ? ('Nmap\'s http-enum script discovered an unauthenticated database directory (' + artPath + ' - ' + artLabel + ') with directory indexing enabled on ' + artPort + '. Download and inspect the database files for user tables, password hashes, or cleartext credentials.')
            : 'Sensitive configuration, backup, or source files are directly readable over HTTP without authentication, often leaking database credentials, API keys, or internal endpoints.',
          moveId: artMv.moveId,
          moveTitle: artMv.moveTitle || ('Inspect Exposed ' + artLabel + ' (' + artPath + ')'),
          command: artCmd
        });
      }
    }

    if (facts.has('exploit.candidate') && !facts.has('smb.ms17_010')) {
      handledKinds['exploit.candidate'] = true;
      var ecVal = (facts.values('exploit.candidate') || [])[0] || {};
      var ecCves = Array.isArray(ecVal.cves) ? ecVal.cves : [];
      var ecScripts = Array.isArray(ecVal.scripts) ? ecVal.scripts : [];
      var ecTitles = Array.isArray(ecVal.titles) ? ecVal.titles : [];
      var ecSig = _extractSigLines(rawTxt, [
        /VULNERABLE:/i,
        /State:\s*(?:LIKELY\s+)?VULNERABLE/i,
        ecCves[0] ? new RegExp(ecCves[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : /IDs:\s*CVE/i
      ], 4, 'Nmap NSE State: VULNERABLE' + (ecCves.length ? (' (' + ecCves.join(', ') + ')') : ''));
      var ecMv = resolveMove('', 'exploit.candidate');
      leads.push({
        id: 'exploit.candidate',
        factKind: 'exploit.candidate',
        badge: ecCves[0] ? (ecCves[0] + ' Vulnerable') : 'NSE Vuln Confirmed',
        title: (ecTitles[0] || ('Active NSE Vulnerability Check Confirmed' + (ecScripts[0] ? (' (' + ecScripts[0] + ')') : ''))) + (ecCves.length ? (' [' + ecCves.slice(0, 3).join(', ') + ']') : ''),
        severity: 'high',
        port: ecVal.port ? (ecVal.port + '/tcp') : '',
        signature: ecSig,
        meaning: 'An active Nmap NSE vulnerability probe confirmed the target service is in a VULNERABLE state (filtered of passive CPE guesses and DoS-only checks). Verify and exploit the matching CVE or service backdoor.',
        moveId: ecMv.moveId,
        moveTitle: ecMv.moveTitle || ('Search & Stage Exploit for ' + (ecCves[0] || ecScripts[0] || 'Confirmed NSE Vulnerability')),
        command: ecMv.command || (ecCves[0] ? ('searchsploit --cve ' + ecCves[0]) : '')
      });
    }

    if (facts.has('web.sqli_candidate')) {
      handledKinds['web.sqli_candidate'] = true;
      var sqVal = (facts.values('web.sqli_candidate') || [])[0] || {};
      var sqUrl = sqVal.url || (sqVal.urls && sqVal.urls[0]) || ('http://' + ip + '/');
      var sqPort = (sqVal.port || 80) + '/tcp';
      var sqSig = _extractSigLines(rawTxt, [
        /http-sql-injection:/i,
        /Possible sqli for queries:/i,
        /sqlspider/i
      ], 4, 'http-sql-injection: Possible sqli for ' + sqUrl);
      var sqMv = resolveMove('sqli-probe', 'web.sqli_candidate');
      leads.push({
        id: 'web.sqli_candidate',
        factKind: 'web.sqli_candidate',
        badge: 'SQLi Candidate',
        title: 'Parameterized SQL Injection Candidate (' + (sqVal.paths && sqVal.paths[0] ? sqVal.paths[0] : sqUrl) + ')',
        severity: 'high',
        port: sqPort,
        signature: sqSig,
        meaning: 'Nmap\'s http-sql-injection spider identified a query parameter that responded anomalously to boolean SQL injection probes (after filtering out Apache autoindex column-sort links). Test the parameter with curl or sqlmap to dump database tables and credentials.',
        moveId: sqMv.moveId,
        moveTitle: sqMv.moveTitle || 'Probe & Dump SQL Injection Candidate',
        command: sqMv.command || ('sqlmap -u "' + sqUrl + '" --batch --dbs')
      });
    }

    if (facts.has('web.lfi_confirmed')) {
      handledKinds['web.lfi_confirmed'] = true;
      var lfiVal = (facts.values('web.lfi_confirmed') || [])[0] || {};
      var lfiPort = (lfiVal.port || 80) + '/tcp';
      var lfiSig = _extractSigLines(rawTxt, [
        /http-passwd|http-vmware-path-vuln/i,
        /root:[x*]:0:0:|\[boot loader\]/i
      ], 4, lfiPort + ' Local File Inclusion / Path Traversal confirmed');
      var lfiMv = resolveMove('lfi-probe', 'web.lfi_confirmed');
      leads.push({
        id: 'web.lfi_confirmed',
        factKind: 'web.lfi_confirmed',
        badge: 'LFI / Path Traversal',
        title: 'Local File Inclusion / Path Traversal Confirmed',
        severity: 'high',
        port: lfiPort,
        signature: lfiSig,
        meaning: 'Active probing confirmed arbitrary file read via directory traversal or Local File Inclusion. Read /etc/passwd, application configuration files, SSH keys, or escalate via log/session poisoning.',
        moveId: lfiMv.moveId,
        moveTitle: lfiMv.moveTitle || 'Exploit Local File Inclusion (LFI)',
        command: lfiMv.command
      });
    }

    if (facts.has('ftp.anonymous_login')) {
      handledKinds['ftp.anonymous_login'] = true;
      var ftpSig = _extractSigLines(rawTxt, [
        /^\s*21\/tcp\s+open\s+ftp/i,
        /ftp-anon:\s*Anonymous FTP login allowed/i,
        /^\|\s*[-d][rwx-]{9}\b/i
      ], 4, '21/tcp open ftp | ftp-anon: Anonymous FTP login allowed (FTP code 230)');
      var ftpMv = resolveMove('recon-ftp', 'ftp.anonymous_login');
      leads.push({
        id: 'ftp.anonymous_login',
        factKind: 'ftp.anonymous_login',
        badge: 'FTP Anon',
        title: 'Anonymous FTP Login Allowed (FTP Code 230)',
        severity: 'med',
        port: '21/tcp',
        signature: ftpSig,
        meaning: 'The FTP daemon accepted anonymous login (anonymous : anonymous) with FTP code 230. Anonymous FTP shares frequently expose backup archives, configuration files, scripts, or writable directories mapped to a web root.',
        moveId: ftpMv.moveId,
        moveTitle: ftpMv.moveTitle || 'Mirror & Inspect Anonymous FTP Share',
        command: ftpMv.command
      });
    }

    if (facts.has('vuln.manageengine_am') || facts.has('web.fingerprint.manageengine_am')) {
      handledKinds['vuln.manageengine_am'] = true;
      handledKinds['web.fingerprint.manageengine_am'] = true;
      var meVal = (facts.values('vuln.manageengine_am')[0] || facts.values('web.fingerprint.manageengine_am')[0] || {});
      var meSig = _extractSigLines(rawTxt, [
        /AppManager/i,
        /JSESSIONID_APM_/i,
        /MAINSERVER_RESPONSE/i,
        /commonName=APPLICATIONSMANAGER/i
      ], 4, 'Server: AppManager / Set-Cookie: JSESSIONID_APM_');
      var meMv = resolveMove('', 'vuln.manageengine_am');
      leads.push({
        id: 'vuln.manageengine_am',
        factKind: 'vuln.manageengine_am',
        badge: 'ManageEngine RCE Lead',
        title: 'ManageEngine Applications Manager Console / Servlet Lead',
        severity: 'high',
        port: (meVal.port || 44444) + '/tcp',
        signature: meSig,
        meaning: 'HTTP headers and TLS/XML fingerprints identify ManageEngine Applications Manager, which exposes default operator credentials (admin:admin) and unauthenticated SQLi / deserialization RCE surfaces.',
        moveId: meMv.moveId,
        moveTitle: meMv.moveTitle || 'ManageEngine Applications Manager Exploit',
        command: meMv.command
      });
    }

    if (facts.has('smb.ms17_010') || facts.has('vuln.ms17_010')) {
      handledKinds['smb.ms17_010'] = true;
      handledKinds['vuln.ms17_010'] = true;
      var ebSig = _extractSigLines(rawTxt, [
        /smb-vuln-ms17-010/i,
        /State:\s*VULNERABLE/i,
        /Remote Code Execution vulnerability in Microsoft SMBv1/i
      ], 4, '445/tcp | smb-vuln-ms17-010: State: VULNERABLE');
      var ebMv = resolveMove('smb-ms17-010', 'smb.ms17_010');
      leads.push({
        id: 'smb.ms17_010',
        factKind: 'smb.ms17_010',
        badge: 'MS17-010 RCE',
        title: 'SMBv1 EternalBlue Remote Code Execution (MS17-010)',
        severity: 'high',
        port: '445/tcp',
        signature: ebSig,
        meaning: 'The SMBv1 service is vulnerable to MS17-010 (EternalBlue), allowing unauthenticated remote kernel pool corruption for an immediate SYSTEM shell.',
        moveId: ebMv.moveId,
        moveTitle: ebMv.moveTitle || 'Exploit MS17-010 (EternalBlue)',
        command: ebMv.command
      });
    }

    if (facts.has('smb.null_session') || facts.has('smb.readable_share')) {
      handledKinds['smb.null_session'] = true;
      handledKinds['smb.readable_share'] = true;
      var smbSig = _extractSigLines(rawTxt, [
        /smb-security-mode|smb2-security-mode/i,
        /account_used:\s*guest|<blank>/i,
        /READ|READ\/WRITE/i
      ], 3, '445/tcp SMB anonymous / null session or readable share confirmed');
      var smbMv = resolveMove('recon-smb-anon', 'smb.null_session');
      leads.push({
        id: 'smb.null_session',
        factKind: facts.has('smb.readable_share') ? 'smb.readable_share' : 'smb.null_session',
        badge: facts.has('smb.readable_share') ? 'SMB Readable Share' : 'SMB Null Session',
        title: 'Unauthenticated / Null-Session SMB Share & RPC Access',
        severity: 'med',
        port: '445/tcp',
        signature: smbSig,
        meaning: 'The SMB server permits unauthenticated session setup or share access, allowing you to spider non-default shares for files/credentials and query domain/local user lists over RPC.',
        moveId: smbMv.moveId,
        moveTitle: smbMv.moveTitle || 'SMB Anonymous / Null-Session Share & RPC Enumeration',
        command: smbMv.command
      });
    }

    if (facts.has('web.upload_form') || facts.has('web.upload_point')) {
      handledKinds['web.upload_form'] = true;
      handledKinds['web.upload_point'] = true;
      var upVals = (facts.values('web.upload_form') || []).concat(facts.values('web.upload_point') || []);
      var firstUp = upVals[0] || {};
      var upPath = firstUp.path || (firstUp.paths && firstUp.paths[0]) || '/upload';
      var upPortNum = firstUp.port || 80;
      var upPort = upPortNum + '/tcp';
      var upSig = _extractSigLines(rawTxt, [
        /fckeditor|file\s+upload|uploadtest/i
      ], 3, upPort + ' -> ' + upPath + ' (File upload endpoint)');
      var upMv = resolveMove('file-upload', 'web.upload_form');
      var upScheme = (upPortNum === 443 || upPortNum === 8443) ? 'https' : 'http';
      var upPortSuffix = (upPortNum === 80 || upPortNum === 443) ? '' : (':' + upPortNum);
      var upCmd = (upPath && upPath !== '/upload')
        ? ('curl -kILs ' + upScheme + '://' + ip + upPortSuffix + upPath + ' | head -n 25')
        : upMv.command;
      leads.push({
        id: 'web.upload_form',
        factKind: 'web.upload_form',
        badge: 'Web Upload Lead',
        title: 'Exposed File Upload / Connector Endpoint (' + upPath + ')',
        severity: 'high',
        port: upPort,
        signature: upSig,
        meaning: 'Service enumeration identified an exposed file-upload connector or form on ' + upPort + '. Test uploading an executable script or web shell (and inspect sibling admin/login portals on the same port) to gain code execution.',
        moveId: upMv.moveId,
        moveTitle: upMv.moveTitle || 'Test File Upload for Web Shell Execution',
        command: upCmd
      });
    }

    // Dynamic fallback: surface any other vuln.* or high-signal anonymous service fact proven on this host
    (facts.facts || []).forEach(function (f) {
      if (!f || f.state !== 'supported' || !f.kind || handledKinds[f.kind]) return;
      if (f.kind === 'vuln.vulners_summary' || f.kind === 'vuln.nse_dos') return;
      if (!/^vuln\.|^(?:redis\.noauth|nfs\.export_readable|rsync\.anon_listable|ldap\.anonymous_bind)$/.test(f.kind)) return;
      handledKinds[f.kind] = true;
      var v = f.value || {};
      var slug = f.kind.replace(/^vuln\./, '').replace(/_/g, ' ');
      var cve = v.cve || v.id || '';
      var prod = v.product || v.service || slug;
      var pStr = v.port ? (v.port + '/tcp') : '';
      var dynSig = _extractSigLines(rawTxt, [
        cve ? new RegExp(cve.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : /State:\s*VULNERABLE/i,
        /State:\s*VULNERABLE/i
      ], 3, (cve ? (cve + ' · ') : '') + prod + (pStr ? (' on ' + pStr) : ''));
      var dynMv = resolveMove('', f.kind);
      leads.push({
        id: f.kind,
        factKind: f.kind,
        badge: cve ? (cve + ' Lead') : (prod.slice(0, 22) + ' Lead'),
        title: (v.title || (prod + (cve ? (' (' + cve + ')') : ' Vulnerability Lead'))),
        severity: /^vuln\./.test(f.kind) ? 'high' : 'med',
        port: pStr,
        signature: dynSig,
        meaning: v.summary || v.description || ('Nmap or service enumeration matched signature ' + f.kind + (cve ? (' (' + cve + ')') : '') + ', unlocking targeted verification and exploitation moves.'),
        moveId: dynMv.moveId,
        moveTitle: dynMv.moveTitle || ('Investigate ' + (cve || prod)),
        command: dynMv.command
      });
    });

    return leads;
  }

  function renderHostLeadsCompact(ip, facts, eng) {
    var leads = explainHostLeads(ip, facts, eng);
    if (!leads.length) return '';
    var cards = leads.map(function (ld) {
      return '<div class="td-lead-card is-compact" style="background:rgba(245,158,11,0.06);border:1px solid rgba(245,158,11,0.28);border-radius:8px;padding:10px 12px;margin-bottom:8px">'
        + '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px">'
        + '  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">'
        + '    <span class="tgt-posture-pill is-warn" style="margin:0">' + esc(ld.badge) + '</span>'
        + '    <strong style="color:#f8fafc;font-size:13px">' + esc(ld.title) + '</strong>'
        + (ld.port ? '<span class="mono muted small">(' + esc(ld.port) + ')</span>' : '')
        + '  </div>'
        + '  <a class="cr-btn-glass small" href="#/target/' + U.attr(ip) + '">Full Lead Breakdown &rarr;</a>'
        + '</div>'
        + '<div class="small" style="color:#cbd5e1;margin-bottom:6px"><strong>Signature Matched:</strong> <code style="color:#fcd34d;background:rgba(0,0,0,0.35);padding:1px 5px;border-radius:4px">' + esc(ld.signature.replace(/\s*\n\s*/g, ' | ')) + '</code></div>'
        + '<div class="small muted" style="margin-bottom:' + (ld.command ? '8px' : '0') + '">' + esc(ld.meaning) + '</div>'
        + (ld.command
            ? '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;background:rgba(0,0,0,0.35);padding:5px 8px;border-radius:6px">'
              + '<code class="mono small" style="color:#67e8f9;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + U.attr(ld.command) + '">&rarr; ' + esc(ld.moveTitle ? (ld.moveTitle + ': ') : '') + esc(ld.command) + '</code>'
              + '<button type="button" class="btn-copy small" data-copy="' + U.attr(ld.command) + '">Copy</button>'
              + '</div>'
            : '')
        + '</div>';
    }).join('');
    return '<div class="apath-leads-wrap" style="margin:10px 0 14px">'
      + '<h3 class="apath-body-h" style="color:#fbbf24">Matched Signatures &amp; Active Leads (' + leads.length + ')</h3>'
      + cards
      + '</div>';
  }
  function pinnedSet(eng) { return ((eng.ui || {}).pinnedTargets) || []; }

  var _targetInfosCache = { key: '', list: [] };

  function targetInfos(eng) {
    if (!eng) return [];
    var pack = OBOL.packs.actions();
    var pins = pinnedSet(eng);
    var tSig = (eng.targets || []).map(function (t) { return (t.ip || t.id || '') + ':' + (t.hostname || '') + ':' + (t.domain || '') + ':' + (t.os || '') + ':' + ((t.previousIps || []).join(',')); }).join('|');
    var supCount = 0;
    (eng.facts || []).forEach(function (f) { if (f && f.state === 'supported') supCount++; });
    var cacheKey = [
      eng.id || '',
      eng._rev || 0,
      eng.updatedAt || 0,
      (eng.facts || []).length,
      supCount,
      (eng.targets || []).length,
      pack.length,
      (eng.profile && eng.profile.platform) || '',
      (eng.profile && eng.profile.workflow) || '',
      pins.join(','),
      tSig,
    ].join('::');
    if (_targetInfosCache.key === cacheKey) {
      return _targetInfosCache.list;
    }
    var focus = (OBOL.profile && eng.profile) ? OBOL.profile.profileFocus(eng.profile) : [];
    var flagsOn = (!OBOL.profile || !OBOL.profile.hasFlags || !eng) ? true : OBOL.profile.hasFlags(eng.profile);
    var anyTargetZeroOpenPorts = (eng.targets || []).length > 1 && (eng.targets || []).some(function (ot) {
      var oIp = ot && (ot.ip || ot.id);
      if (!oIp) return false;
      var of = OBOL.store.factSetForTarget(oIp);
      return !hostPorts(of).length;
    });
    var list = (eng.targets || []).map(function (t) {
      var ip = t.ip || t.id;
      var f = OBOL.store.factSetForTarget(ip);
      var lvl = hostLevel(f, eng);
      var isPivotBlocked = lvl === 'pivot_blocked';
      var pInfo = classifyHostPorts(ip, f, eng);
      var ligPending = OBOL.pack && OBOL.pack.ligoloAwaitingKernelRoute && OBOL.pack.ligoloAwaitingKernelRoute(f, eng, ip);
      var hasEstTunnel = f.has('tunnel.socks') || (f.has('tunnel.route') && !ligPending);
      var needsPivotSetup = anyTargetZeroOpenPorts && f.has('host.multihomed') && !hasEstTunnel;
      var hasHostRoot = f.has('objective.root_flag') || f.has('host.system_flag_sweep_complete') || f.has('host.root_flag_sweep_complete');
      var hasHostLocal = f.has('objective.local_flag') || f.has('host.user_flag_sweep_empty') || f.has('host.system_flag_sweep_complete');
      var hasHostAllFlags = hasHostRoot && hasHostLocal;
      var flagCount = hostFlags(f);
      var flagsSweptEmpty = Boolean(!flagCount && (f.has('host.system_flag_sweep_complete') || f.has('host.root_flag_sweep_complete')));
      var targetOwnedAndDone = !needsPivotSetup && lvl === 'privileged' && (!flagsOn || hasHostAllFlags);
      var rankedCoach = (!targetOwnedAndDone && !isPivotBlocked && OBOL.coach && typeof OBOL.coach.rankFor === 'function')
        ? OBOL.coach.rankFor(f, { target: ip })
        : null;
      var moves = (targetOwnedAndDone || isPivotBlocked)
        ? []
        : (rankedCoach
            ? (rankedCoach.onFlow || []).concat(rankedCoach.comingUp || [])
            : OBOL.pack.rankActions(f, pack, { focusPrefixes: focus, noFlags: !flagsOn })
                .filter(function (a) { return !(OBOL.pack.isReportOnly && OBOL.pack.isReportOnly(a, pack)); }));
      var nextMove = (targetOwnedAndDone || isPivotBlocked)
        ? null
        : (rankedCoach
            ? ((rankedCoach.onFlow && rankedCoach.onFlow[0]) || moves[0] || null)
            : (moves.filter(function (a) { return OBOL.phases.prematurity(a, f) === 0; })[0] || moves[0]));
      return {
        t: t, ip: ip, host: t.hostname || '', os: hostOs(f, t),
        lvl: lvl, badge: ACC_BADGE[lvl] || ACC_BADGE.discovered, ports: hostPorts(f), pInfo: pInfo, flags: flagCount, flagsSweptEmpty: flagsSweptEmpty,
        domain: hostDomain(f), svcs: hostServices(f),
        next: isPivotBlocked ? 'Reach via Pivot (after foothold)' : (nextMove ? nextMove.title : ''), pinned: pins.indexOf(t.id) >= 0,
      };
    });
    _targetInfosCache = { key: cacheKey, list: list };
    return list;
  }
  function hostsFixCmd(oldIp, newIp, host, dom) {
    if (!oldIp || !newIp || oldIp === newIp) return '';
    return "sudo sed -i 's/" + oldIp.replace(/\./g, '\\.') + "/" + newIp + "/g' /etc/hosts";
  }

  function renderEditDrawer(ip) {
    var eng = (OBOL.store && OBOL.store.active && OBOL.store.active()) || {};
    var t = ((eng.targets || []).find(function (x) { return x && (x.ip === ip || x.id === ip); })) || {};
    var idn = (OBOL.store && OBOL.store.targetIdentity) ? OBOL.store.targetIdentity(ip) : { ip: ip, hostname: t.hostname || '', domain: t.domain || '', os: t.os || '' };
    var curLhost = (eng.params && eng.params.lhost) || '';
    var prevIps = Array.isArray(t.previousIps) ? t.previousIps : [];
    var lastOldIp = prevIps.length ? prevIps[prevIps.length - 1] : '';
    var sedCmd = lastOldIp ? hostsFixCmd(lastOldIp, idn.ip || ip, idn.hostname, idn.domain) : '';

    return '<div class="tgt-edit-drawer ws-clear-box" data-te-drawer="' + U.attr(ip) + '" hidden>'
      + '<div class="tgt-edit-head">'
      + '  <div>'
      + '    <span class="tgt-edit-kicker">TARGET IDENTITY &amp; RESPAWN RE-IP</span>'
      + '    <div class="tgt-edit-title">Edit Target or Migrate to Respawned Lab IP</div>'
      + '  </div>'
      + '  <button type="button" class="cr-btn-glass small" data-te-cancel="' + U.attr(ip) + '">Close ✕</button>'
      + '</div>'
      + '<p class="tgt-edit-sub">Lab timed out and assigned a new IP? Enter the new IP below. OBOL migrates all proven facts, credentials, checklist states, and rewrites your Run Log commands to the new address so you can pick right back up.</p>'
      + '<div class="tgt-edit-grid">'
      + '  <label class="tgt-edit-field"><span>Target IP Address</span><input type="text" class="ev-cmd" data-te-field="ip" value="' + U.attr(idn.ip || ip) + '" placeholder="e.g. 10.129.204.88" autocomplete="off" spellcheck="false" inputmode="decimal"></label>'
      + '  <label class="tgt-edit-field"><span>Hostname <span class="targets-add-opt">(Optional)</span></span><input type="text" class="ev-cmd" data-te-field="hostname" value="' + U.attr(idn.hostname || '') + '" placeholder="e.g. dc01 or forest" autocomplete="off" spellcheck="false"></label>'
      + '  <label class="tgt-edit-field"><span>Domain <span class="targets-add-opt">(Optional)</span></span><input type="text" class="ev-cmd" data-te-field="domain" value="' + U.attr(idn.domain || '') + '" placeholder="e.g. htb.local" autocomplete="off" spellcheck="false"></label>'
      + '  <label class="tgt-edit-field"><span>OS <span class="targets-add-opt">(Optional)</span></span><input type="text" class="ev-cmd" data-te-field="os" value="' + U.attr(idn.os || '') + '" placeholder="e.g. Windows Server 2019 or Ubuntu 22.04" autocomplete="off" spellcheck="false"></label>'
      + '  <label class="tgt-edit-field"><span>Your VPN IP / LHOST <span class="targets-add-opt">(If VPN Changed)</span></span><input type="text" class="ev-cmd" data-te-field="lhost" value="' + U.attr(curLhost) + '" placeholder="e.g. 10.10.14.9" autocomplete="off" spellcheck="false" inputmode="decimal"></label>'
      + '</div>'
      + (sedCmd
          ? '<div class="tgt-edit-hosts-tip">'
            + '<span class="tgt-edit-hosts-l">Previous IP: <code>' + esc(lastOldIp) + '</code> &rarr; <code>' + esc(idn.ip || ip) + '</code> · Update <code>/etc/hosts</code> on Kali:</span>'
            + '<div class="tgt-edit-hosts-cmd"><code>' + esc(sedCmd) + '</code><button type="button" class="btn-copy small" data-copy="' + U.attr(sedCmd) + '">Copy</button></div>'
            + '</div>'
          : '')
      + '<div class="tgt-edit-foot">'
      + '  <button type="button" class="cr-btn-glass small" data-te-cancel="' + U.attr(ip) + '">Cancel</button>'
      + '  <button type="button" class="cr-btn-neon neon-cyan small" data-te-save="' + U.attr(ip) + '" data-te-mode="stay">Save Target</button>'
      + '  <button type="button" class="cr-btn-neon neon-emerald small" data-te-save="' + U.attr(ip) + '" data-te-mode="replay">Save &amp; Replay in Run Log &rarr;</button>'
      + '</div>'
      + '</div>';
  }

  function bindEditDrawer(mount, opts) {
    if (!mount || mount._obolTargetEditBound) return;
    mount._obolTargetEditBound = true;
    opts = opts || {};

    U.on(mount, 'click', '[data-edit-target]', function (e, btn) {
      e.preventDefault();
      e.stopPropagation();
      var ip = btn.getAttribute('data-edit-target');
      if (!ip) return;
      var detailsParent = btn.closest('details.apath-row');
      if (detailsParent && !detailsParent.open) detailsParent.open = true;
      var drawer = mount.querySelector('[data-te-drawer="' + CSS.escape(ip) + '"]')
        || Array.prototype.find.call(mount.querySelectorAll('[data-te-drawer]'), function (el) { return el.getAttribute('data-te-drawer') === ip; });
      if (!drawer) return;
      var isHidden = drawer.hasAttribute('hidden');
      if (isHidden) {
        drawer.removeAttribute('hidden');
        var ipInput = drawer.querySelector('[data-te-field="ip"]');
        if (ipInput) {
          setTimeout(function () {
            try { ipInput.focus(); ipInput.select(); } catch (err) {}
          }, 20);
        }
      } else {
        drawer.setAttribute('hidden', '');
      }
    });

    U.on(mount, 'click', '[data-te-cancel]', function (e, btn) {
      e.preventDefault();
      e.stopPropagation();
      var drawer = btn.closest('[data-te-drawer]');
      if (drawer) drawer.setAttribute('hidden', '');
    });

    U.on(mount, 'click', '[data-te-save]', function (e, btn) {
      e.preventDefault();
      e.stopPropagation();
      var oldIp = btn.getAttribute('data-te-save');
      var mode = btn.getAttribute('data-te-mode') || 'stay';
      var drawer = btn.closest('[data-te-drawer]');
      if (!drawer || !oldIp || !OBOL.store || !OBOL.store.editTarget) return;

      function val(name) {
        var el = drawer.querySelector('[data-te-field="' + name + '"]');
        return el ? String(el.value || '').trim() : '';
      }
      var newIp = val('ip');
      if (!newIp) {
        U.toast('Target IP cannot be empty', 'err');
        return;
      }
      var res = OBOL.store.editTarget(oldIp, {
        ip: newIp,
        hostname: val('hostname'),
        domain: val('domain'),
        os: val('os'),
        lhost: val('lhost'),
      });
      if (!res || !res.ok) {
        U.toast((res && res.error) || 'Failed to update target', 'err');
        return;
      }
      if (OBOL.app && OBOL.app.renderSidebar) OBOL.app.renderSidebar();
      if (OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();

      var msgParts = [];
      if (res.reIp) {
        msgParts.push('Re-IP ' + res.oldIp + ' -> ' + res.newIp);
        if (res.rewrittenCommands) msgParts.push(res.rewrittenCommands + ' Run Log cmd' + (res.rewrittenCommands === 1 ? '' : 's') + ' updated');
      } else {
        msgParts.push('Target ' + res.newIp + ' updated');
      }
      if (res.lhostChanged) {
        msgParts.push('LHOST -> ' + res.newLhost);
      }
      U.toast(msgParts.join(' · '));

      if (mode === 'replay') {
        try {
          sessionStorage.setItem('obol.history.mode', 'replay');
          sessionStorage.setItem('obol.history.target', res.newIp);
        } catch (err) {}
        location.hash = '#/history';
        return;
      }
      if (typeof opts.onSaved === 'function') {
        opts.onSaved(res);
        return;
      }
      OBOL.router.render();
    });
  }

  OBOL.targets = OBOL.targets || {};
  OBOL.targets.all = function (eng) { return targetInfos(eng || OBOL.store.active() || { targets: [] }); };
  OBOL.targets.hostOs = hostOs;
  OBOL.targets.cleanOs = cleanOsDisplay;
  OBOL.targets.ACC_BADGE = ACC_BADGE;
  OBOL.targets.classifyHostPorts = classifyHostPorts;
  OBOL.targets.hostCredStatuses = hostCredStatuses;
  OBOL.targets.parseBulkInput = parseBulkInput;
  OBOL.targets.parseAssumedBreachInputs = parseAssumedBreachInputs;
  OBOL.targets.buildKaliPrepCmd = buildKaliPrepCmd;
  OBOL.targets.isBriefingPaste = isBriefingPaste;
  OBOL.targets.seedBriefingCredentials = seedBriefingCredentials;
  OBOL.targets.renderScopePreviewHtml = renderScopePreviewHtml;
  OBOL.targets.importBulk = importBulkTargets;
  OBOL.targets.renderEditDrawer = renderEditDrawer;
  OBOL.targets.bindEditDrawer = bindEditDrawer;
  OBOL.targets.hostsFixCmd = hostsFixCmd;
  OBOL.targets.explainHostLeads = explainHostLeads;
  OBOL.targets.renderHostLeadsCompact = renderHostLeadsCompact;

  // ── Connectivity: pivots + tunnel-setup chooser + symptom-first troubleshooter ──
  function connData(eng) {
    var fs = OBOL.store.factSet();
    var SUP = OBOL.facts.ProofState.SUPPORTED;
    var names = {};
    (eng.targets || []).forEach(function (t) { names[t.ip || t.id] = t.hostname || ''; });
    var byHost = {};
    function host(ip) { return byHost[ip] || (byHost[ip] = { ip: ip, hostname: names[ip] || '', subnets: {}, multihomed: false, tunnels: [] }); }
    (fs.facts || []).forEach(function (f) {
      if (f.state !== SUP) return;
      var ip = (f.scope || '').indexOf('host:') === 0 ? f.scope.slice(5) : '';
      if (!ip) return;
      if (f.kind === 'scan.local.interfaces' || f.kind === 'scan.local.routes') {
        var h = host(ip); (f.value.subnets || []).forEach(function (s) { h.subnets[s] = 1; });
      } else if (f.kind === 'host.multihomed') {
        host(ip).multihomed = true;
      } else if (f.kind === 'tunnel.socks' || f.kind === 'tunnel.route' || f.kind === 'tunnel.dns') {
        host(ip).tunnels.push({ kind: f.kind.split('.')[1], via: f.value.via || '' });
      }
    });
    return Object.keys(byHost).map(function (ip) {
      var h = byHost[ip]; h.subnetList = Object.keys(h.subnets); return h;
    }).filter(function (h) { return h.subnetList.length || h.tunnels.length || h.multihomed; });
  }

  function tunnelChooser(params) {
    var tools = OBOL.TUNNELS || [];
    if (!tools.length || !OBOL.renderTunnelSteps) return '';
    var sel = tools.filter(function (t) { return t.key === _tunnelSel; })[0] || tools[0];
    var tabs = tools.map(function (t) {
      var on = t.key === sel.key;
      return '<button type="button" class="conn-tool' + (on ? ' on' : '') + '" data-tunnel-sel="' + esc(t.key) + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
        + '<span class="conn-tool-n">' + esc(t.name) + '</span>'
        + (t.rec ? '<span class="conn-rec">Recommended</span>' : '')
        + '</button>';
    }).join('');
    return '<div class="conn-chooser">'
      + '<div class="conn-tool-row" role="group" aria-label="Choose a tunnel tool">' + tabs + '</div>'
      + '<div class="conn-sel"><p class="conn-sel-when">' + esc(sel.when || sel.summary) + '</p>'
      + (sel.prereq ? '<p class="stage-prereq"><span class="stage-prereq-l">Before You Start:</span> ' + esc(sel.prereq) + '</p>' : '')
      + '<details class="conn-steps"><summary><span class="stage-sum-l">Setup Steps</span>'
      + '<span class="stage-sum-d">step by step, on your box and the host</span></summary>'
      + OBOL.renderTunnelSteps(sel, params) + '</details>'
      + '</div></div>';
  }

  function connMap(pivots, params) {
    var lhost = (params && params.lhost) || 'your box';
    return '<div class="conn-map" role="group" aria-label="Pivot connectivity map">' + pivots.map(function (h) {
      var label = h.hostname || h.ip;
      var subs = h.subnetList.length ? h.subnetList.join(', ') : 'Subnet Unknown';
      var via = h.tunnels.length ? ('Via ' + h.tunnels.map(function (t) { return t.via || t.kind; }).join(', ')) : '';
      var live = h.tunnels.length;
      return '<div class="conn-row">'
        + '<span class="conn-node conn-you">' + OBOL.ic('box') + '<span class="conn-node-l">You</span><span class="conn-node-s">' + esc(lhost) + '</span></span>'
        + '<span class="conn-edge' + (live ? ' conn-edge-live' : '') + '"><span class="conn-edge-line" aria-hidden="true"></span>'
        + '<span class="conn-edge-tag' + (live ? '' : ' conn-edge-off') + '">' + esc(via || 'No Tunnel Yet') + '</span>'
        + '<span class="conn-edge-warntag" aria-hidden="true">Needs Attention</span></span>'
        + '<span class="conn-node conn-pivot">' + OBOL.ic('host') + '<span class="conn-node-l">' + esc(label) + '</span>'
        + (h.hostname ? '<span class="conn-node-s">' + esc(h.ip) + '</span>' : '') + (h.multihomed ? '<span class="conn-tag-mh">Multihomed</span>' : '') + '</span>'
        + '<span class="conn-edge"><span class="conn-edge-line" aria-hidden="true"></span></span>'
        + '<span class="conn-node conn-net">' + OBOL.ic('disk') + '<span class="conn-node-l">' + esc(subs) + '</span><span class="conn-node-s">Reachable Subnet</span></span>'
        + '</div>';
    }).join('') + '</div>';
  }

  function troubleProbe(p, params) {
    var cmd = OBOL.pivotDoctor.fill(p.cmd, params);
    var whereLbl = p.where === 'host' ? 'On The Target Host' : 'On Your Kali Box';
    return '<li class="stage-step stage-' + (p.where === 'host' ? 'host' : 'local') + '">'
      + '<div class="stage-body" style="margin-left:0"><div class="stage-wl">'
      + '<span class="stage-where stage-where-' + (p.where === 'host' ? 'host' : 'local') + '">' + esc(whereLbl) + '</span>'
      + '<span class="stage-title">' + esc(p.label) + '</span></div>'
      + '<div class="stage-why">' + esc(p.why) + '</div>'
      + '<div class="stage-cmd"><code>' + esc(cmd) + '</code><button class="btn-copy stage-copy" data-copy="' + U.attr(cmd) + '" title="Copy command">copy</button></div>'
      + '</div></li>';
  }
  function troublePanel(params) {
    if (!OBOL.pivotDoctor) return '';
    var syms = OBOL.pivotDoctor.symptoms();
    var chips = syms.map(function (s) {
      var on = s.key === _ptrSym;
      return '<button type="button" class="ptr-sym' + (on ? ' on' : '') + '" data-ptr-sym="' + esc(s.key) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(s.symptom) + '</button>';
    }).join('');
    var body = '';
    var sel = _ptrSym ? OBOL.pivotDoctor.get(_ptrSym) : null;
    if (sel) {
      var probes = '<ol class="stage-steps ptr-probes">' + sel.probes.map(function (p) { return troubleProbe(p, params); }).join('') + '</ol>';
      body = '<div class="ptr-body">'
        + '<p class="ptr-hint">' + esc(sel.hint) + '</p>'
        + '<div class="ptr-probe-h">Run one of these, then paste what it prints:</div>'
        + probes
        + '<textarea class="ptr-paste" data-ptr-paste placeholder="Paste the probe output here. OBOL reads it and tells you what is wrong and how to fix it." spellcheck="false"></textarea>'
        + '<div class="ptr-row"><button type="button" class="btn-primary ptr-go" data-ptr-go="' + esc(sel.key) + '">Diagnose</button>'
        + '<button type="button" class="btn-ghost ptr-clear" data-ptr-clear>Clear</button></div>'
        + '<div class="ptr-verdict" role="status" aria-live="polite"></div>'
        + '</div>';
    }
    return '<details class="conn-trouble"' + (_ptrSym ? ' open' : '') + '><summary><span class="ct-sum-l">Pivot Not Working?</span>'
      + '<span class="ct-sum-d">Describe what you see - OBOL diagnoses it.</span></summary>'
      + '<p class="ptr-lead">Pick what you are seeing. You do not need to know the cause.</p>'
      + '<div class="ptr-syms" role="group" aria-label="What are you seeing?">' + chips + '</div>'
      + body + '</details>';
  }

  function verdictHtml(res) {
    if (!res) return '';
    if (res.empty) return '<div class="ptr-v ptr-v-note">' + esc(res.verdict) + '</div>';
    if (!res.matched) {
      var items = (res.checklist || []).map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('');
      return '<div class="ptr-v ptr-v-note"><p class="ptr-v-say">' + esc(res.verdict) + '</p>'
        + (items ? '<ul class="ptr-checklist">' + items + '</ul>' : '') + '</div>';
    }
    var cls = res.healthy ? 'ptr-v-ok' : 'ptr-v-bad';
    var lbl = res.healthy ? 'Looks healthy' : 'Likely cause';
    var line = res.line ? '<div class="ptr-line"><span class="ptr-line-l">From Your Output</span> <code>' + esc(res.line) + '</code></div>' : '';
    var fix = res.fix ? '<div class="ptr-fix"><span class="ptr-fix-l">' + (res.healthy ? 'Next' : 'Try This Fix') + '</span>'
      + '<div class="stage-cmd"><code>' + esc(res.fix) + '</code><button class="btn-copy stage-copy" data-copy="' + U.attr(res.fix) + '" title="Copy command">copy</button></div></div>' : '';
    return '<div class="ptr-v ' + cls + '"><div class="ptr-v-h">' + esc(lbl) + '</div>'
      + '<p class="ptr-v-say">' + esc(res.verdict) + '</p>' + line + fix + '</div>';
  }
  function setConnWarn(mount, on) { var hb = mount.querySelector('.hb-conn'); if (hb) hb.classList.toggle('hb-conn--warn', on); }

  function connPanel() {
    var eng = OBOL.store.active();
    var params = eng.params || {};
    var pivots = connData(eng);
    if (!pivots.length) {
      return '<div class="hb-conn station-card neon-lane-amber"><div class="hb-sec-h"><h2>Connectivity &amp; Pivots</h2></div>'
        + '<div class="conn-empty ws-clear-box">No Pivots Charted Yet. Paste <code>ip a</code> or <code>ip route</code> from a foothold and OBOL maps the subnets it can reach - a tunnel chooser appears here once there is a pivot to set up.</div></div>';
    }
    return '<div class="hb-conn station-card neon-lane-amber' + (troubleOn() ? ' hb-conn--warn' : '') + '"><div class="hb-sec-h"><h2>Connectivity &amp; Pivots</h2>'
      + '<span class="hb-sec-n">' + pivots.length + ' pivot' + (pivots.length > 1 ? 's' : '') + '</span>'
      + '<span class="conn-warnchip">' + OBOL.ic('bolt') + 'Needs Attention</span>'
      + '</div>' + connMap(pivots, params)
      + '<div class="conn-chooser-h"><h3>Set Up A Tunnel</h3><span class="conn-chooser-sub">Pick a tool, then follow the steps on each machine.</span></div>'
      + tunnelChooser(params)
      + troublePanel(params)
      + '</div>';
  }

  function parsePortOrDefault(val, fb) {
    var n = parseInt(String(val == null ? '' : val).trim(), 10);
    return (!isNaN(n) && n >= 1 && n <= 65535) ? String(n) : String(fb);
  }

  function credRowHtml(idx, vals, autoFilled) {
    vals = vals || {};
    var uId = idx === 0 ? ' id="eng-cred-user"' : '';
    var sId = idx === 0 ? ' id="eng-cred-secret"' : '';
    var scId = idx === 0 ? ' id="eng-cred-scope"' : '';
    var rowAttr = autoFilled ? ' data-auto-filled="1"' : '';
    var inpAttr = autoFilled ? ' data-auto-filled="1"' : '';
    var akAttr = vals.autoKey ? (' data-auto-key="' + U.attr(vals.autoKey) + '"') : '';
    return '<div class="eng-cred-row"' + rowAttr + akAttr + '>'
      + '<div class="eng-cred-grid">'
      + '  <label class="eng-field"><span>Username</span><input' + uId + ' class="eng-neon-input eng-cred-user"' + inpAttr + ' value="' + U.attr(vals.user || '') + '" autocomplete="off" spellcheck="false" placeholder="e.g. j.doe"></label>'
      + '  <label class="eng-field"><span>Password or NT Hash</span><input' + sId + ' class="eng-neon-input eng-cred-secret"' + inpAttr + ' value="' + U.attr(vals.secret || '') + '" autocomplete="off" spellcheck="false" placeholder="Password, 32-hex NT hash, or LM:NT"></label>'
      + '  <label class="eng-field"><span>Domain or Target IP <span class="eng-field-opt">(Optional)</span></span><input' + scId + ' class="eng-neon-input eng-cred-scope"' + inpAttr + ' list="eng-cred-scope-list" value="' + U.attr(vals.scope || '') + '" autocomplete="off" spellcheck="false" placeholder="e.g. corp.local, MS01, or IPs (blank = All)"></label>'
      + '</div>'
      + (idx > 0
          ? '<button type="button" class="cr-btn-glass small eng-cred-rm" title="Remove credential row" aria-label="Remove credential row">&times;</button>'
          : '<span class="eng-cred-rm-spacer" aria-hidden="true"></span>')
      + '</div>';
  }

  // New Engagement / Pre-Engagement Launchpad Form (Neon-Glass Lane Cards matching Step 0)
  function setupDrawerHtml(configured, sel, prof) {
    var hiddenAttr = (configured && !_showNewSetup) ? ' hidden' : '';
    var active = OBOL.store.active() || {};
    var actP = active.params || {};
    var preName = !configured ? (prof.staged_name || '') : '';
    var setupSel = !configured ? (sel || 'custom') : 'custom';
    var preOsid = !configured ? (prof.osid || '') : '';
    var preCand = !configured ? (prof.candidate || '') : '';
    var preClient = !configured ? (prof.client || '') : '';
    var preScoring = !configured ? (prof.oscpScoringMode || 'oscp_plus') : 'oscp_plus';
    var preWorkdir = !configured ? ((active.workspace && active.workspace.root) || '') : '';
    var preScopeLines = [];
    if (!configured) {
      var seenScope = {};
      (active.targets || []).forEach(function (t) {
        var ip = (t && (t.ip || t.id)) || '';
        if (!ip || seenScope[ip]) return;
        seenScope[ip] = 1;
        preScopeLines.push(t.hostname && t.hostname !== ip ? (ip + ' ' + t.hostname) : ip);
      });
      if (actP.target && !seenScope[actP.target]) {
        seenScope[actP.target] = 1;
        preScopeLines.push(actP.target + (actP.domain && actP.target.indexOf(actP.domain) < 0 ? (' ' + actP.domain) : ''));
      }
      ((prof && prof.scope) || []).forEach(function (s) {
        if (s && !seenScope[s]) { seenScope[s] = 1; preScopeLines.push(s); }
      });
    }
    var preScope = preScopeLines.join('\n');
    var stagedFactCount = !configured ? Object.keys(OBOL.store.factSet().kinds()).length : 0;
    var stagedCredCount = (!configured && OBOL.creds && OBOL.creds.gather) ? OBOL.creds.gather().length : 0;
    var stagedParts = [];
    if (preScopeLines.length) stagedParts.push(preScopeLines.length + ' target' + (preScopeLines.length === 1 ? '' : 's'));
    if (stagedCredCount) stagedParts.push(stagedCredCount + ' starting credential' + (stagedCredCount === 1 ? '' : 's'));
    if (stagedFactCount) stagedParts.push(stagedFactCount + ' fact' + (stagedFactCount === 1 ? '' : 's'));
    var stagedBanner = (!configured && stagedParts.length > 0)
      ? '<div class="eng-staged-notice ws-clear-box"><strong>Staged data ready:</strong> '
        + stagedParts.join(', ')
        + ' pre-filled below. Choose your Platform Profile and click <em>Create &amp; Launch Engagement</em> to begin.</div>'
      : '';

    var topHeader = configured
      ? '<div class="hb-drawer-head station-card neon-lane-cyan eng-drawer-bar">'
        + '  <div><span class="hb-drawer-kicker">NEW RUN</span><h2 class="coach-sec-h">Create New Engagement</h2></div>'
        + '  <button type="button" class="cr-btn-glass small" id="hb-setup-close">Close ✕</button>'
        + '</div>'
      : stagedBanner;

    var arP = null; try { arP = JSON.parse(localStorage.getItem('obol.arsenal-profile') || 'null'); } catch (e) {}
    var defLh = (!configured ? actP.lhost : '') || (arP && arP.lhost) || '';
    var defIf = (!configured ? actP.lhost_iface : '') || (arP && arP.lhost_iface) || 'tun0';
    var defLport = (!configured && ((active.ports && active.ports.defaultLport) || actP.lport)) || '443';
    var defHttpPort = (!configured && ((active.ports && active.ports.pinnedStagingPort) || actP.http_port || actP.lhttp_port)) || '80';
    var initialPrepCmd = buildKaliPrepCmd(preWorkdir, preName, preScope, defLh);

    return '<div id="eng-setup-drawer" class="eng-setup-drawer"' + hiddenAttr + '>'
      + '<div class="eng-setup-stack" id="eng-setup">'
      + topHeader
      + loadoutSetupCard()
      + '<section class="eng-setup-sec station-card neon-lane-cyan" aria-labelledby="eng-sec1-h">'
      + '  <div class="eng-sec-head"><span class="eng-lo-n">1</span><div><span class="eng-sec-kicker">Step 1 · Mission &amp; Ruleset</span><h3 id="eng-sec1-h" class="eng-sec-title">Identity &amp; Platform Profile</h3></div></div>'
      + '  <label class="eng-field eng-field-name"><span>Engagement Name</span><input id="eng-name" class="eng-neon-input" value="' + U.attr(preName) + '" placeholder="e.g. OSCP Prep Set A or Lab Run 01" autocomplete="off"></label>'
      + '  <div class="eng-field"><span>Platform Profile <span class="eng-field-opt">(9 presets - decides flag objectives, exam constraints &amp; report template)</span></span><div class="pf-grid" id="pf-grid">' + platformCards(setupSel) + '</div></div>'
      + '  <div class="eng-meta-row" id="pf-meta-row" style="display:none">'
      + '    <label class="eng-field pf-osid" id="pf-scoring-wrap" style="display:none"><span>OSCP Scoring Mode</span><select id="eng-oscp-scoring" class="eng-neon-select">' + oscpScoringOptions(preScoring) + '</select></label>'
      + '    <label class="eng-field pf-osid" id="pf-osid-wrap" style="display:none"><span>OSID (OffSec Exam)</span><input id="eng-osid" class="eng-neon-input" value="' + U.attr(preOsid) + '" placeholder="OS-XXXXX"></label>'
      + '    <label class="eng-field pf-osid" id="pf-cand-wrap" style="display:none"><span>Candidate / Assessor</span><input id="eng-cand" class="eng-neon-input" value="' + U.attr(preCand) + '" placeholder="Your name"></label>'
      + '    <label class="eng-field pf-osid" id="pf-client-wrap" style="display:none"><span>Client / Organization</span><input id="eng-client" class="eng-neon-input" value="' + U.attr(preClient) + '" placeholder="e.g. Acme Corp"></label>'
      + '  </div>'
      + '</section>'
      + '<section class="eng-setup-sec station-card neon-lane-emerald" aria-labelledby="eng-sec2-h">'
      + '  <div class="eng-sec-head"><span class="eng-lo-n is-emerald">2</span><div><span class="eng-sec-kicker is-emerald">Step 2 · Scope &amp; Starting Access</span><h3 id="eng-sec2-h" class="eng-sec-title">Scope, Briefing Paste &amp; Assumed-Breach Credentials</h3></div></div>'
      + '  <label class="eng-field"><span>Target Scope or Briefing Paste <span class="eng-field-opt">(paste IPs, CIDRs, /etc/hosts lines, Nmap output, or OffSec Credentials / Objectives tabs)</span></span>'
      + '  <textarea id="eng-scope" class="ev-textarea eng-neon-ta" rows="4" spellcheck="false" autocorrect="off" autocapitalize="off" aria-describedby="eng-scope-preview" placeholder="10.10.10.10 dc01.corp.local&#10;10.10.10.11 web01.corp.local&#10;10.10.10.0/24&#10;Or paste an OffSec Credentials / Objectives tab or raw Nmap scan directly...">' + esc(preScope) + '</textarea>'
      + '  <div id="eng-scope-preview" class="eng-scope-preview" role="status" aria-live="polite" hidden></div></label>'
      + '  <div class="eng-ab-box">'
      + '    <div class="eng-ab-head"><span class="eng-ab-title">Starting Credentials <span class="eng-field-opt">(Optional - Assumed Breach)</span></span><span class="eng-ab-hint">Auto-detects cleartext password vs 32-hex NT hash (or <code>LM:NT</code>) and arms <code>OBOL.creds</code> + <code>OBOL.context</code> on launch</span></div>'
      + '    <div id="eng-cred-rows" class="eng-cred-rows">'
      +        credRowHtml(0, {}, false)
      + '    </div>'
      + '    <datalist id="eng-cred-scope-list"></datalist>'
      + '    <div class="eng-ab-actions">'
      + '      <button type="button" id="eng-cred-add" class="cr-btn-glass small eng-cred-add">+ Add Credential</button>'
      + '    </div>'
      + '  </div>'
      + '</section>'
      + '<section class="eng-setup-sec station-card neon-lane-violet" aria-labelledby="eng-sec3-h">'
      + '  <div class="eng-sec-head"><span class="eng-lo-n is-violet">3</span><div><span class="eng-sec-kicker is-violet">Step 3 · Kali Box &amp; Listeners</span><h3 id="eng-sec3-h" class="eng-sec-title">Attack Box, Default Ports &amp; Kali Workspace Prep</h3></div></div>'
      + '  <div class="eng-box-grid">'
      + '    <label class="eng-field"><span>Working Directory (Kali)</span><input id="eng-workdir" class="eng-neon-input" value="' + U.attr(preWorkdir) + '" autocomplete="off" spellcheck="false" placeholder="' + esc(workdirHint()) + '"></label>'
      + '    <label class="eng-field"><span>Your VM IP (LHOST)</span><input id="eng-lhost" class="eng-neon-input" value="' + U.attr(defLh) + '" autocomplete="off" spellcheck="false" inputmode="decimal" placeholder="e.g. 10.10.14.9"></label>'
      + '    <label class="eng-field"><span>Interface</span><select id="eng-iface" class="eng-neon-select">'
      +      ['tun0', 'tun1', 'tap0', 'eth0', 'wlan0', 'vpn0', 'wg0'].map(function (i) { return '<option value="' + i + '"' + (i === defIf ? ' selected' : '') + '>' + i + '</option>'; }).join('')
      + '    <option value="">other / none</option></select></label>'
      + '    <label class="eng-field"><span>Default Callback LPORT</span><input id="eng-lport" class="eng-neon-input" type="number" min="1" max="65535" value="' + U.attr(defLport) + '" autocomplete="off" placeholder="443"></label>'
      + '    <label class="eng-field"><span>HTTP Staging Port</span><input id="eng-http-port" class="eng-neon-input" type="number" min="1" max="65535" value="' + U.attr(defHttpPort) + '" autocomplete="off" placeholder="80"></label>'
      + '  </div>'
      + '  <div class="eng-kali-prep">'
      + '    <div class="eng-kali-prep-head"><span class="eng-kali-prep-lbl">Kali Workspace &amp; <code>/etc/hosts</code> Prep</span><span class="eng-kali-prep-sub">Idempotent one-liner: scaffolds folders and appends any discovered <code>IP hostname</code> pairs to <code>/etc/hosts</code></span></div>'
      + '    <div class="eng-lo-cmd eng-kali-prep-row"><code id="eng-kali-prep-cmd">' + esc(initialPrepCmd) + '</code><button type="button" class="btn-copy" id="eng-kali-prep-copy" data-copy="' + U.attr(initialPrepCmd) + '">Copy</button></div>'
      + '  </div>'
      + '  <div class="eng-launch-row">'
      + '    <button id="eng-launch" class="cr-btn-neon neon-emerald">Create &amp; Launch Engagement &rarr;</button>'
      + '  </div>'
      + '</section>'
      + '</div>'
      + '</div>';
  }

  var _hubConfirmPort = '';

  function kaliPortsPanel() {
    if (!OBOL.ports || !OBOL.store || !OBOL.store.active) return '';
    var eng = OBOL.store.active();
    if (!eng) return '';
    var p = OBOL.ports.ensure(eng);
    var entries = p.entries || {};
    var keys = Object.keys(entries).filter(function (k) {
      return entries[k] && entries[k].status !== 'free' && entries[k].status !== 'closed';
    }).sort(function (a, b) { return Number(a) - Number(b); });
    var ssCmd = 'echo "=== OBOL KALI PORTS ==="; ss -tulnp 2>/dev/null || ss -tuln';
    var rows = keys.length ? keys.map(function (pt) {
      var e = entries[pt];
      var isProt = Boolean(e.protected);
      var confirming = (_hubConfirmPort === pt);
      var tagCls = isProt ? 'pfw-tag-prot' : (e.status === 'conflict' ? 'pfw-tag-warn' : 'pfw-tag-ok');
      var tagLbl = isProt ? 'Protected' : (e.status === 'conflict' ? 'Conflict' : (e.servesArsenal ? 'Arsenal HTTP' : 'Active'));
      var actBtn = confirming
        ? '<button type="button" class="btn-sm pfw-btn-confirm" data-hb-port-confirm="' + U.attr(pt) + '">Confirm Closed?</button>'
          + '<button type="button" class="btn-sm pfw-btn-cancel" data-hb-port-cancel="1">Keep</button>'
        : '<button type="button" class="btn-sm pfw-btn-free" data-hb-port-free="' + U.attr(pt) + '">' + (isProt ? 'Release...' : 'Mark Free') + '</button>';
      return '<li class="hb-port-row">'
        + '<span class="hb-port-num">:' + esc(pt) + '</span>'
        + '<span class="pfw-tag ' + tagCls + '">' + esc(tagLbl) + '</span>'
        + '<span class="hb-port-lbl">' + esc(e.label || e.owner || e.role || 'Occupied') + '</span>'
        + '<span class="hb-port-act">' + actBtn + '</span>'
        + '</li>';
    }).join('') : '<li class="hb-port-empty">No occupied Kali ports recorded yet. Active shells, Arsenal HTTP, and tunnels appear here automatically.</li>';

    return '<div class="hb-ports station-card neon-lane-cyan">'
      + '<div class="hb-sec-h"><h2>Kali Ports (' + keys.length + ')</h2>'
      + '<button type="button" class="hb-sec-more btn-link" data-open-portfw-drawer="1">Drawer &amp; Firewall &rarr;</button></div>'
      + '<ul class="hb-port-list ws-clear-box">' + rows + '</ul>'
      + '<form class="hb-port-add" data-hb-port-form="1">'
      + '<input type="number" min="1" max="65535" name="port" class="pfw-input pfw-input-port" placeholder="Port" aria-label="Reserve Kali port" required>'
      + '<select name="role" class="pfw-select" aria-label="Port role">'
      + '<option value="manual">Busy / Other</option>'
      + '<option value="shell-listener">Live Shell (Protected)</option>'
      + '<option value="pivot-tunnel">Pivot Relay (Protected)</option>'
      + '<option value="http-staging">Arsenal HTTP Server</option>'
      + '</select>'
      + '<button type="submit" class="btn-sm pfw-btn-add">+ Reserve Port</button>'
      + '</form>'
      + '<details class="hb-port-sync">'
      + '<summary>Sync from Kali <code>ss -tulnp</code></summary>'
      + '<div class="hb-port-sync-body">'
      + '<div class="hb-port-sync-top"><span>Run on Kali and paste below:</span><button type="button" class="btn-copy pfw-copy-btn" data-copy="' + U.attr(ssCmd) + '">Copy Command</button></div>'
      + '<textarea class="pfw-textarea" rows="2" id="hb-ss-paste" placeholder="Paste ss -tulnp output..."></textarea>'
      + '<button type="button" class="btn-sm pfw-btn-sync" id="hb-ss-sync-go">Sync Ports</button>'
      + '</div></details>'
      + '</div>';
  }

  function hubDashboard() {
    var eng = OBOL.store.active();
    var acts = (eng.activities || []).slice(-5).reverse().map(function (a) {
      return '<li><span class="hb-log-t">' + esc(ago(a.at) || '') + '</span><span class="hb-log-c">' + esc(a.title || a.summary || a.command || a.cmd || 'activity') + '</span></li>';
    }).join('');

    return '<section class="hub" aria-label="Engagement hub">'
      + activePanel()
      + '<div class="hb-grid">'
      + '  <section class="hb-col-main" aria-label="Targets and attack paths">'
      +      engagementPath()
      + '  </section>'
      + '  <aside class="hb-col-rail" aria-label="Workspace and connectivity">'
      +      workspacePanel()
      +      connPanel()
      +      kaliPortsPanel()
      + '    <div class="hb-recent station-card neon-lane-emerald">'
      + '      <div class="hb-sec-h"><h2>Recent Activity</h2><a class="hb-sec-more" href="#/history">Full Run Log &rarr;</a></div>'
      +        (acts ? '<ul class="hb-log ws-clear-box">' + acts + '</ul>' : '<div class="hb-log-empty ws-clear-box">Nothing logged yet. Your commands and proofs will appear here.</div>')
      + '    </div>'
      + '  </aside>'
      + '</div>'
      + '</section>';
  }

  function render() {
    var active = OBOL.store.active();
    if (active && active.id !== _lastEngId) {
      if (_lastEngId !== null) {
        _showNewSetup = false;
        _showEditRun = false;
        _showBulkTarget = false;
        _targetFilter = 'all';
      }
      _lastEngId = active.id;
    }
    var prof = (active || {}).profile || {};
    var sel = prof.platform || 'custom';
    var factCount = Object.keys(OBOL.store.factSet().kinds()).length;
    var configured = isConfigured(active, factCount);
    return '<section class="engscreen">'
      + topCommandBar(configured)
      + (configured ? editRunDrawer(active) : '')
      + setupDrawerHtml(configured, sel, prof)
      + (configured ? hubDashboard() : '')
      + '</section>';
  }

  function syncOsidVisibility() {
    var sel = (document.querySelector('input[name="pf-platform"]:checked') || {}).value || 'custom';
    var preset = OBOL.profile.listPresets().find(function (p) { return p.id === sel; }) || {};
    var row = document.getElementById('pf-meta-row');
    var sc = document.getElementById('pf-scoring-wrap');
    var o = document.getElementById('pf-osid-wrap'), c = document.getElementById('pf-cand-wrap'), cl = document.getElementById('pf-client-wrap');
    var oVal = ((document.getElementById('eng-osid') || {}).value || '').trim();
    var cVal = ((document.getElementById('eng-cand') || {}).value || '').trim();
    var clVal = ((document.getElementById('eng-client') || {}).value || '').trim();
    var showScoring = (sel === 'oscp' || sel === 'pwk') ? '' : 'none';
    var showOsid = (preset.osid || oVal) ? '' : 'none';
    var showCand = (preset.osid || preset.client_field || sel === 'client' || sel === 'cpts' || sel === 'pnpt' || cVal) ? '' : 'none';
    var showClient = (preset.client_field || sel === 'client' || sel === 'pnpt' || clVal) ? '' : 'none';
    if (sc) sc.style.display = showScoring;
    if (o) o.style.display = showOsid;
    if (c) c.style.display = showCand;
    if (cl) cl.style.display = showClient;
    if (row) row.style.display = (showScoring === '' || showOsid === '' || showCand === '' || showClient === '') ? '' : 'none';
  }

  function ensureArsenal() {
    if (OBOL.arsenal && OBOL.arsenal.buildScript && OBOL.arsenal.ingestInventory) return Promise.resolve(true);
    if (OBOL.lazy && OBOL.lazy.loadGroup) return OBOL.lazy.loadGroup('loadout');
    return Promise.resolve(false);
  }

  function mounted(ctx) {
    var mount = ctx.mount;

    function updateKaliPrepBar() {
      var cmdEl = document.getElementById('eng-kali-prep-cmd');
      if (!cmdEl) return;
      var wdVal = ((document.getElementById('eng-workdir') || {}).value || '');
      var nmVal = ((document.getElementById('eng-name') || {}).value || '');
      var scVal = ((document.getElementById('eng-scope') || {}).value || '');
      var lhVal = ((document.getElementById('eng-lhost') || {}).value || '');
      var nextCmd = buildKaliPrepCmd(wdVal, nmVal, scVal, lhVal);
      cmdEl.textContent = nextCmd;
      var copyBtn = document.getElementById('eng-kali-prep-copy');
      if (copyBtn) copyBtn.setAttribute('data-copy', nextCmd);
    }

    // 1-Click Import .json workspace/engagement button in topCommandBar
    U.on(mount, 'click', '#hb-import-json', function (e) {
      if (e && e.preventDefault) e.preventDefault();
      var fi = mount.querySelector('#hb-import-file') || document.getElementById('hb-import-file');
      if (fi && typeof fi.click === 'function') fi.click();
    });
    U.on(mount, 'change', '#hb-import-file', function (e, fi) {
      var f = fi && fi.files && fi.files[0];
      if (!f) return;
      var handleJsonText = function (rawText) {
        var data;
        try { data = JSON.parse(rawText); } catch (err) { U.toast('Invalid JSON file', 'err'); return; }
        var fn = (OBOL.store && (OBOL.store.importEngagement || OBOL.store.importData))
          ? (OBOL.store.importEngagement || OBOL.store.importData).bind(OBOL.store)
          : null;
        if (!fn) return;
        fn(data).then(function (n) {
          try { fi.value = ''; } catch (err2) {}
          if (n) {
            _showNewSetup = false;
            _showEditRun = false;
            var activeAfter = OBOL.store.active && OBOL.store.active();
            var label = (n === 1 && activeAfter && activeAfter.name)
              ? ('Imported engagement: ' + activeAfter.name)
              : ('Imported ' + n + ' engagement' + (n === 1 ? '' : 's'));
            U.toast(label);
            if (OBOL.app && OBOL.app.renderSidebar) OBOL.app.renderSidebar();
            if (OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
            if (OBOL.router) OBOL.router.render();
          } else {
            U.toast('No engagements found in that file', 'err');
          }
        });
      };
      if (typeof FileReader !== 'undefined') {
        var reader = new FileReader();
        reader.onload = function () { handleJsonText(reader.result); };
        reader.readAsText(f);
      } else if (typeof f.text === 'function') {
        f.text().then(handleJsonText);
      }
    });

    // Platform card selection styling + OSID / Scoring reveal
    U.on(mount, 'change', 'input[name="pf-platform"]', function (e, t) {
      if (e && e.isTrusted) t.dataset.userPicked = '1';
      mount.querySelectorAll('.pf-card').forEach(function (el) { el.classList.remove('sel'); });
      var card = t.closest('.pf-card'); if (card) card.classList.add('sel');
      syncOsidVisibility();
      updateKaliPrepBar();
    });
    function canAutoFillField(el) {
      return Boolean(el && !el.dataset.userEdited && (!String(el.value || '').trim() || el.dataset.autoFilled === '1'));
    }

    function syncAutoWorkdirFromName() {
      var wdEl = document.getElementById('eng-workdir');
      if (!wdEl || wdEl.dataset.userEdited) return;
      if (String(wdEl.value || '').trim() && wdEl.dataset.autoFilled !== '1') return;
      var nameEl = document.getElementById('eng-name');
      var nm = String((nameEl && nameEl.value) || '').trim();
      if (nm) {
        var slug = (OBOL.workspace && OBOL.workspace.slugify)
          ? (OBOL.workspace.slugify(nm) || 'engagement')
          : nm.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');
        wdEl.value = (OBOL.workspace && OBOL.workspace.join)
          ? OBOL.workspace.join(OBOL.workspace.DEFAULT_BASE, slug)
          : ('~/engagements/' + slug);
        wdEl.dataset.autoFilled = '1';
      } else if (wdEl.dataset.autoFilled === '1') {
        wdEl.value = '';
        delete wdEl.dataset.autoFilled;
      }
    }

    U.on(mount, 'input', '#eng-name', function (e, t) {
      if (e && e.isTrusted) {
        t.dataset.userEdited = '1';
        delete t.dataset.autoFilled;
      }
      syncAutoWorkdirFromName();
      updateKaliPrepBar();
    });
    U.on(mount, 'input', '#eng-workdir', function (e, t) {
      if (e && e.isTrusted && t) {
        t.dataset.userEdited = '1';
        delete t.dataset.autoFilled;
      }
      updateKaliPrepBar();
    });
    U.on(mount, 'input', '#eng-lhost', function () {
      updateKaliPrepBar();
    });
    syncOsidVisibility();
    syncAutoWorkdirFromName();
    updateKaliPrepBar();

    function credKeyOf(c) {
      if (!c) return '';
      var u = String(c.user || c.username || '').trim().toLowerCase();
      var d = String(c.domain || '').trim().toLowerCase();
      var st = (c.nthash || c.secretType === 'NT') ? 'NT' : 'PW';
      var sec = String(c.nthash || c.password || c.secret || '').trim();
      return u + '|' + d + '|' + (st === 'NT' ? sec.toLowerCase() : sec) + '|' + st;
    }

    function syncCredRowIdsAndButtons(rowsEl) {
      if (!rowsEl) return;
      var rows = Array.prototype.slice.call(rowsEl.querySelectorAll('.eng-cred-row'));
      rows.forEach(function (row, idx) {
        var uEl = row.querySelector('.eng-cred-user');
        var sEl = row.querySelector('.eng-cred-secret');
        var scEl = row.querySelector('.eng-cred-scope');
        if (uEl) {
          if (idx === 0) { uEl.id = 'eng-cred-user'; uEl.setAttribute('id', 'eng-cred-user'); }
          else { uEl.id = ''; uEl.removeAttribute('id'); }
        }
        if (sEl) {
          if (idx === 0) { sEl.id = 'eng-cred-secret'; sEl.setAttribute('id', 'eng-cred-secret'); }
          else { sEl.id = ''; sEl.removeAttribute('id'); }
        }
        if (scEl) {
          if (idx === 0) { scEl.id = 'eng-cred-scope'; scEl.setAttribute('id', 'eng-cred-scope'); }
          else { scEl.id = ''; scEl.removeAttribute('id'); }
        }
        var oldRm = row.querySelector('.eng-cred-rm');
        var oldSp = row.querySelector('.eng-cred-rm-spacer');
        if (idx === 0) {
          if (oldRm) oldRm.remove();
          if (!oldSp) {
            var sTmp = document.createElement('div');
            sTmp.innerHTML = '<span class="eng-cred-rm-spacer" aria-hidden="true"></span>';
            if (sTmp.children[0]) row.appendChild(sTmp.children[0]);
          }
        } else {
          if (oldSp) oldSp.remove();
          if (!oldRm) {
            var bTmp = document.createElement('div');
            bTmp.innerHTML = '<button type="button" class="cr-btn-glass small eng-cred-rm" title="Remove credential row" aria-label="Remove credential row">&times;</button>';
            if (bTmp.children[0]) row.appendChild(bTmp.children[0]);
          }
        }
      });
    }

    function syncCredScopeDatalist(hostsList) {
      var dl = document.getElementById('eng-cred-scope-list');
      if (!dl) return;
      var opts = [], seen = {};
      function addOpt(val, label) {
        var v = String(val || '').trim();
        if (!v || seen[v.toLowerCase()]) return;
        seen[v.toLowerCase()] = 1;
        opts.push('<option value="' + U.attr(v) + '">' + esc(label || v) + '</option>');
      }
      (hostsList || []).forEach(function (h) {
        if (!h) return;
        if (h.ip) addOpt(h.ip, h.hostname && h.hostname !== h.ip ? (h.ip + ' - ' + h.hostname) : h.ip);
        if (h.hostname && h.hostname !== h.ip) addOpt(h.hostname, h.hostname + (h.ip ? (' (' + h.ip + ')') : ''));
        if (h.domain) addOpt(h.domain, h.domain);
      });
      dl.innerHTML = opts.join('');
    }

    function readCredRows(hostsList) {
      var rowsEl = document.getElementById('eng-cred-rows');
      var collected = [];
      var overriddenKeys = {};
      if (rowsEl) {
        var rows = Array.prototype.slice.call(rowsEl.querySelectorAll('.eng-cred-row'));
        rows.forEach(function (row) {
          var uVal = ((row.querySelector('.eng-cred-user') || {}).value || '');
          var sVal = ((row.querySelector('.eng-cred-secret') || {}).value || '');
          var scVal = ((row.querySelector('.eng-cred-scope') || {}).value || '');
          var ak = (row.dataset && row.dataset.autoKey) || '';
          var isEdited = Boolean(row.dataset && row.dataset.userEdited === '1');
          if (ak && isEdited) overriddenKeys[ak] = 1;
          parseAssumedBreachInputs(uVal, sVal, scVal, { hosts: hostsList }).forEach(function (c) {
            collected.push(c);
          });
        });
      } else {
        var abUser = ((document.getElementById('eng-cred-user') || {}).value || '');
        var abSec = ((document.getElementById('eng-cred-secret') || {}).value || '');
        var abSc = ((document.getElementById('eng-cred-scope') || {}).value || '');
        collected = parseAssumedBreachInputs(abUser, abSec, abSc, { hosts: hostsList });
      }
      return {
        creds: mergeCredentialLists([], collected),
        overriddenKeys: overriddenKeys,
      };
    }

    function syncCredRowsFromBriefing(parsedCreds, clearAll) {
      var rowsEl = document.getElementById('eng-cred-rows');
      if (!rowsEl) return;
      var dismissed = mount._dismissedBriefingCredKeys || {};
      var rows = Array.prototype.slice.call(rowsEl.querySelectorAll('.eng-cred-row'));
      var protectedRows = [];
      var reusableRows = [];
      var protectedKeys = {};

      rows.forEach(function (row) {
        var uEl = row.querySelector('.eng-cred-user');
        var sEl = row.querySelector('.eng-cred-secret');
        var scEl = row.querySelector('.eng-cred-scope');
        var hasVal = Boolean(((uEl && uEl.value) || '').trim() || ((sEl && sEl.value) || '').trim() || ((scEl && scEl.value) || '').trim());
        var inpEdited = Boolean((uEl && uEl.dataset && uEl.dataset.userEdited === '1')
          || (sEl && sEl.dataset && sEl.dataset.userEdited === '1')
          || (scEl && scEl.dataset && scEl.dataset.userEdited === '1'));
        var inpAuto = Boolean((uEl && uEl.dataset && uEl.dataset.autoFilled === '1')
          || (sEl && sEl.dataset && sEl.dataset.autoFilled === '1')
          || (scEl && scEl.dataset && scEl.dataset.autoFilled === '1'));
        var isProtected = Boolean((row.dataset && (row.dataset.userEdited === '1' || row.dataset.userAdded === '1'))
          || inpEdited || (hasVal && (!row.dataset || row.dataset.autoFilled !== '1') && !inpAuto));
        if (isProtected) {
          protectedRows.push(row);
          if (row.dataset && row.dataset.autoKey) protectedKeys[row.dataset.autoKey] = 1;
          var parsedRow = parseAssumedBreachInputs(uEl ? uEl.value : '', sEl ? sEl.value : '', scEl ? scEl.value : '', []);
          if (parsedRow[0]) protectedKeys[credKeyOf(parsedRow[0])] = 1;
        } else {
          reusableRows.push(row);
        }
      });

      var toPopulate = clearAll ? [] : (parsedCreds || []).filter(function (c) {
        var ck = credKeyOf(c);
        return ck && !protectedKeys[ck] && !dismissed[ck];
      });

      toPopulate.forEach(function (c, i) {
        var mirroredUser = (c.domain && c.host) ? (c.domain + '\\' + c.user) : (c.user || '');
        var mirroredSec = c.nthash || c.password || c.secret || '';
        var mirroredScope = c.host || c.domain || '';
        var ck = credKeyOf(c);
        if (i < reusableRows.length) {
          var row = reusableRows[i];
          var uEl = row.querySelector('.eng-cred-user');
          var sEl = row.querySelector('.eng-cred-secret');
          var scEl = row.querySelector('.eng-cred-scope');
          if (uEl) { uEl.value = mirroredUser; if (mirroredUser) uEl.dataset.autoFilled = '1'; else delete uEl.dataset.autoFilled; }
          if (sEl) { sEl.value = mirroredSec; if (mirroredSec) sEl.dataset.autoFilled = '1'; else delete sEl.dataset.autoFilled; }
          if (scEl) { scEl.value = mirroredScope; if (mirroredScope) scEl.dataset.autoFilled = '1'; else delete scEl.dataset.autoFilled; }
          row.dataset.autoFilled = '1';
          if (ck) row.dataset.autoKey = ck;
        } else {
          var tmp = document.createElement('div');
          tmp.innerHTML = credRowHtml(rowsEl.querySelectorAll('.eng-cred-row').length, {
            user: mirroredUser,
            secret: mirroredSec,
            scope: mirroredScope,
            autoKey: ck,
          }, true);
          if (tmp.children[0]) rowsEl.appendChild(tmp.children[0]);
        }
      });

      var minKeepReusable = (protectedRows.length === 0 && toPopulate.length === 0) ? 1 : 0;
      for (var ri = toPopulate.length; ri < reusableRows.length; ri++) {
        var exRow = reusableRows[ri];
        if (ri < toPopulate.length + minKeepReusable) {
          var euEl = exRow.querySelector('.eng-cred-user');
          var esEl = exRow.querySelector('.eng-cred-secret');
          var escEl = exRow.querySelector('.eng-cred-scope');
          [euEl, esEl, escEl].forEach(function (fel) {
            if (!fel) return;
            fel.value = '';
            delete fel.dataset.autoFilled;
          });
          delete exRow.dataset.autoFilled;
          delete exRow.dataset.autoKey;
        } else {
          exRow.remove();
        }
      }
      syncCredRowIdsAndButtons(rowsEl);
    }

    // Live scope / briefing detection preview + Assumed-Breach live merge + non-destructive Launchpad auto-fill
    function updateScopePreview(ta, isLaunchpad) {
      if (!ta && isLaunchpad) ta = document.getElementById('eng-scope');
      if (!ta) return;
      var lhostEl = document.getElementById('eng-lhost') || document.getElementById('hb-edit-lhost');
      var lhost = (lhostEl && lhostEl.value) ? String(lhostEl.value).trim() : (((OBOL.store.active() || {}).params || {}).lhost || '');
      var raw = String(ta.value || '');
      var parsed = parseBulkInput(raw, lhost);

      var abCreds = [];
      if (isLaunchpad) {
        if (!raw.trim()) {
          mount._stagedBriefingHosts = null;
          mount._stagedBriefingCreds = null;
          mount._dismissedBriefingCredKeys = null;
          ['eng-name', 'eng-workdir'].forEach(function (fid) {
            var fel = document.getElementById(fid);
            if (fel && !fel.dataset.userEdited && fel.dataset.autoFilled === '1') {
              fel.value = '';
              delete fel.dataset.autoFilled;
            }
          });
          syncCredRowsFromBriefing([], true);
          syncCredScopeDatalist([]);
          syncAutoWorkdirFromName();
        } else {
          if (parsed.hosts && parsed.hosts.length) {
            mount._stagedBriefingHosts = parsed.hosts.slice();
          } else if (!parsed.hosts.length && !parsed.cidrs.length && mount._stagedBriefingHosts && mount._stagedBriefingHosts.length && isBriefingPaste(raw)) {
            // User pasted the 0-IP Objectives tab right after pasting the Credentials tab: preserve concrete target IPs!
            var keepLines = mount._stagedBriefingHosts.map(function (h) {
              return h.hostname && h.hostname !== h.ip ? (h.ip + ' ' + h.hostname) : h.ip;
            });
            ta.value = keepLines.join('\n') + '\n\n' + raw;
            parsed = parseBulkInput(ta.value, lhost);
          }

          if (parsed.credentials && parsed.credentials.length) {
            var prevCreds = (!parsed.hosts || !parsed.hosts.length) ? (mount._stagedBriefingCreds || []) : [];
            var mergedCreds = mergeCredentialLists(prevCreds, parsed.credentials);
            mount._stagedBriefingCreds = mergedCreds;
            parsed.credentials = mergedCreds;
          } else if ((!parsed.hosts || !parsed.hosts.length) && mount._stagedBriefingCreds && mount._stagedBriefingCreds.length) {
            parsed.credentials = mount._stagedBriefingCreds.slice();
          } else {
            mount._stagedBriefingCreds = [];
          }
          syncCredRowsFromBriefing(parsed.credentials, false);
          syncCredScopeDatalist((parsed.hosts && parsed.hosts.length) ? parsed.hosts : (mount._stagedBriefingHosts || []));
        }

        var activeHostsForCreds = (parsed.hosts && parsed.hosts.length) ? parsed.hosts : (mount._stagedBriefingHosts || []);
        var abInfo = readCredRows(activeHostsForCreds);
        abCreds = abInfo.creds;
        var dismissedMap = mount._dismissedBriefingCredKeys || {};
        var baseBriefCreds = (parsed.credentials || []).filter(function (c) {
          var ck = credKeyOf(c);
          return !abInfo.overriddenKeys[ck] && !dismissedMap[ck];
        });
        parsed.credentials = mergeCredentialLists(baseBriefCreds, abCreds);
        if (!parsed.focusHost && parsed.credentials && parsed.credentials.length) {
          for (var fi = 0; fi < parsed.credentials.length; fi++) {
            var cIps = (parsed.credentials[fi].hosts && parsed.credentials[fi].hosts.length)
              ? parsed.credentials[fi].hosts
              : normalizeHostIpList(parsed.credentials[fi].host);
            if (cIps.length) { parsed.focusHost = cIps[0]; break; }
          }
        }

        if (parsed.engagementName) {
          var nameEl = document.getElementById('eng-name');
          if (canAutoFillField(nameEl)) {
            nameEl.value = parsed.engagementName;
            nameEl.dataset.autoFilled = '1';
            syncAutoWorkdirFromName();
          }
        }
        if (parsed.platform) {
          var checkedPf = document.querySelector('input[name="pf-platform"]:checked');
          var anyUserPicked = !!mount.querySelector('input[name="pf-platform"][data-user-picked="1"]');
          if (!anyUserPicked && (!checkedPf || checkedPf.value === 'custom' || checkedPf.dataset.autoFilled === '1')) {
            var targetRadio = mount.querySelector('input[name="pf-platform"][value="' + parsed.platform + '"]');
            if (targetRadio) {
              targetRadio.checked = true;
              targetRadio.dataset.autoFilled = '1';
              mount.querySelectorAll('.pf-card').forEach(function (el) { el.classList.remove('sel'); });
              var pCard = targetRadio.closest('.pf-card');
              if (pCard) pCard.classList.add('sel');
              syncOsidVisibility();
            }
          }
        }
        updateKaliPrepBar();
      }

      var prevId = isLaunchpad ? 'eng-scope-preview' : 'hb-bulk-preview';
      var prevEl = document.getElementById(prevId);
      if (prevEl) {
        var showAny = Boolean(raw.trim() || abCreds.length);
        var html = showAny ? renderScopePreviewHtml(parsed) : '';
        prevEl.innerHTML = html;
        prevEl.hidden = !html;
      }
    }

    U.on(mount, 'input', '#eng-scope', function (e, t) {
      updateScopePreview(t, true);
    });
    U.on(mount, 'input', '.eng-cred-user, .eng-cred-secret, .eng-cred-scope', function (e, t) {
      if (e && e.isTrusted && t) {
        t.dataset.userEdited = '1';
        delete t.dataset.autoFilled;
        var row = t.closest ? t.closest('.eng-cred-row') : null;
        if (row) {
          row.dataset.userEdited = '1';
          delete row.dataset.autoFilled;
        }
      }
      updateScopePreview(document.getElementById('eng-scope'), true);
    });
    U.on(mount, 'click', '#eng-cred-add', function () {
      var rowsEl = document.getElementById('eng-cred-rows');
      if (!rowsEl) return;
      var curCount = rowsEl.querySelectorAll('.eng-cred-row').length;
      var tmp = document.createElement('div');
      tmp.innerHTML = credRowHtml(curCount, {}, false);
      var newRow = tmp.children[0];
      if (newRow) {
        newRow.dataset.userAdded = '1';
        rowsEl.appendChild(newRow);
        syncCredRowIdsAndButtons(rowsEl);
        var uInp = newRow.querySelector('.eng-cred-user');
        if (uInp && typeof uInp.focus === 'function') { try { uInp.focus(); } catch (err) {} }
      }
    });
    U.on(mount, 'click', '.eng-cred-rm', function (e, btn) {
      var rowsEl = document.getElementById('eng-cred-rows');
      var row = btn && btn.closest ? btn.closest('.eng-cred-row') : null;
      if (!rowsEl || !row) return;
      if (row.dataset && row.dataset.autoKey) {
        mount._dismissedBriefingCredKeys = mount._dismissedBriefingCredKeys || {};
        mount._dismissedBriefingCredKeys[row.dataset.autoKey] = 1;
      }
      var allRows = rowsEl.querySelectorAll('.eng-cred-row');
      if (allRows.length > 1) {
        row.remove();
      } else {
        ['.eng-cred-user', '.eng-cred-secret', '.eng-cred-scope'].forEach(function (sel) {
          var fel = row.querySelector(sel);
          if (fel) { fel.value = ''; delete fel.dataset.autoFilled; delete fel.dataset.userEdited; }
        });
        delete row.dataset.autoFilled;
        delete row.dataset.userEdited;
        delete row.dataset.userAdded;
        delete row.dataset.autoKey;
      }
      syncCredRowIdsAndButtons(rowsEl);
      updateScopePreview(document.getElementById('eng-scope'), true);
    });
    U.on(mount, 'input', '#hb-bulk-input', function (e, t) {
      updateScopePreview(t, false);
    });
    var initScopeEl = document.getElementById('eng-scope');
    if (initScopeEl && initScopeEl.value && initScopeEl.value.trim()) {
      updateScopePreview(initScopeEl, true);
    }

    // Toggle New Engagement setup drawer on an active engagement
    U.on(mount, 'click', '#hb-toggle-new, #hb-setup-close', function (e, t) {
      _showNewSetup = (t.id === 'hb-setup-close') ? false : !_showNewSetup;
      if (_showNewSetup) _showEditRun = false;
      OBOL.router.render();
      if (_showNewSetup) {
        setTimeout(function () {
          var nm = document.getElementById('eng-name');
          if (nm) { try { nm.focus(); } catch (err) {} }
        }, 50);
      }
    });

    // Toggle In-Place Edit Run drawer
    U.on(mount, 'click', '#hb-toggle-edit, #hb-edit-close', function (e, t) {
      _showEditRun = (t.id === 'hb-edit-close') ? false : !_showEditRun;
      if (_showEditRun) _showNewSetup = false;
      OBOL.router.render();
    });

    // Sanitize LHOST (strip CIDR suffix) and Scope (strip URL scheme/port/path) on change
    U.on(mount, 'change', '#hb-edit-lhost, #eng-lhost', function (e, t) {
      var v = String(t.value || '').trim().replace(/\/\d{1,2}$/, '').trim();
      if (v !== t.value) t.value = v;
      updateKaliPrepBar();
    });
    U.on(mount, 'change', '#eng-scope, #hb-bulk-input', function (e, t) {
      var v = String(t.value || '');
      var cleaned = v.replace(/\bhttps?:\/\/([^\s\/:]+)(?::\d+)?(?:\/[^\s]*)?/gi, '$1').replace(/\b((?:\d{1,3}\.){3}\d{1,3}):\d+(?:\/[^\s]*)?/g, '$1');
      if (cleaned !== v) t.value = cleaned;
      if (t.id === 'eng-scope') updateKaliPrepBar();
    });

    // Save In-Place Edit Run changes
    U.on(mount, 'click', '#hb-edit-save', function () {
      var name = ((document.getElementById('hb-edit-name') || {}).value || '').trim();
      var wd = OBOL.workspace.sanitizeRoot(((document.getElementById('hb-edit-workdir') || {}).value || '').trim());
      var lhostEl = document.getElementById('hb-edit-lhost');
      var lhostRaw = ((lhostEl || {}).value || '').trim().replace(/\/\d{1,2}$/, '').trim();
      if (lhostEl && lhostRaw) lhostEl.value = lhostRaw;
      var lhost = /^(\d{1,3}\.){3}\d{1,3}$/.test(lhostRaw) ? lhostRaw : '';
      var iface = ((document.getElementById('hb-edit-iface') || {}).value || '').trim();
      var editLport = parsePortOrDefault((document.getElementById('hb-edit-lport') || {}).value, '443');
      var editHttpPort = parsePortOrDefault((document.getElementById('hb-edit-http-port') || {}).value, '80');
      var editScoringEl = document.getElementById('hb-edit-oscp-scoring');
      if (lhostRaw && !lhost) {
        U.toast('That VM IP does not look like a valid IPv4 address', 'err');
        return;
      }
      OBOL.store.update(function (e) {
        if (name) e.name = name;
        e.workspace = e.workspace || {};
        if (wd) e.workspace.root = wd;
        e.params = e.params || {};
        e.params.lhost = lhost;
        e.params.lhost_iface = iface;
        e.params.lport = editLport;
        e.params.http_port = editHttpPort;
        e.params._stagingHttpPort = true;
        if (OBOL.ports && OBOL.ports.ensure) {
          var ps = OBOL.ports.ensure(e);
          ps.defaultLport = editLport;
          ps.pinnedStagingPort = editHttpPort;
        }
        e.profile = e.profile || {};
        e.profile.workflow = 'balanced';
        if (editScoringEl && (e.profile.platform === 'oscp' || e.profile.platform === 'pwk')) {
          e.profile.oscpScoringMode = editScoringEl.value === 'legacy_all_or_nothing' ? 'legacy_all_or_nothing' : 'oscp_plus';
        }
      }, 'edit-run');
      _showEditRun = false;
      if (OBOL.app && OBOL.app.renderSidebar) OBOL.app.renderSidebar();
      if (OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
      U.toast('Engagement settings updated');
      OBOL.router.render();
    });

    // Target Board: Kali Ports release / confirm / cancel
    U.on(mount, 'click', '[data-hb-port-free]', function (e, t) {
      if (e && e.preventDefault) e.preventDefault();
      if (e && e.stopPropagation) e.stopPropagation();
      if (!OBOL.ports) return;
      var pt = OBOL.ports.cleanPort ? OBOL.ports.cleanPort(t.getAttribute('data-hb-port-free')) : String(t.getAttribute('data-hb-port-free') || '').trim();
      if (!pt) return;
      var curEng = OBOL.store.active ? OBOL.store.active() : null;
      var curPs = curEng ? OBOL.ports.ensure(curEng) : null;
      var curEnt = (curPs && curPs.entries) ? curPs.entries[pt] : null;
      if (curEnt && curEnt.protected) {
        _hubConfirmPort = pt;
        OBOL.router.render();
        return;
      }
      OBOL.store.update(function (eng) {
        OBOL.ports.markFree(eng, pt, { confirmed: false, force: true });
      }, 'ports');
      OBOL.router.render();
    });
    U.on(mount, 'click', '[data-hb-port-confirm]', function (e, t) {
      if (e && e.preventDefault) e.preventDefault();
      if (e && e.stopPropagation) e.stopPropagation();
      if (!OBOL.ports) return;
      var pt = OBOL.ports.cleanPort ? OBOL.ports.cleanPort(t.getAttribute('data-hb-port-confirm')) : String(t.getAttribute('data-hb-port-confirm') || '').trim();
      _hubConfirmPort = '';
      if (pt) {
        OBOL.store.update(function (eng) { OBOL.ports.markFree(eng, pt, { confirmed: true, force: true }); }, 'ports');
        if (U && typeof U.toast === 'function') U.toast('Released port :' + pt);
      }
      if (OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
      OBOL.router.render();
    });
    U.on(mount, 'click', '[data-hb-port-cancel]', function (e) {
      if (e && e.preventDefault) e.preventDefault();
      if (e && e.stopPropagation) e.stopPropagation();
      _hubConfirmPort = '';
      OBOL.router.render();
    });
    U.on(mount, 'submit', '[data-hb-port-form]', function (e, form) {
      e.preventDefault();
      if (!OBOL.ports) return;
      var pEl = form.querySelector('[name="port"]');
      var rEl = form.querySelector('[name="role"]');
      var pt = pEl ? pEl.value : '';
      var rl = rEl ? rEl.value : 'manual';
      if (!pt) return;
      OBOL.store.update(function (eng) {
        OBOL.ports.reservePort(eng, pt, {
          status: 'in_use',
          role: rl,
          servesArsenal: rl === 'http-staging',
          protected: (rl === 'shell-listener' || rl === 'pivot-tunnel'),
          label: rl === 'shell-listener' ? 'Live Shell' : (rl === 'pivot-tunnel' ? 'Pivot Relay' : (rl === 'http-staging' ? 'Arsenal HTTP Server' : ('Reserved :' + pt)))
        });
      }, 'ports');
      OBOL.router.render();
    });
    U.on(mount, 'click', '#hb-ss-sync-go', function () {
      if (!OBOL.ports) return;
      var ta = document.getElementById('hb-ss-paste');
      var raw = ta ? String(ta.value || '') : '';
      if (!raw.trim()) { U.toast('Paste ss -tulnp output first', 'err'); return; }
      var synced = 0;
      OBOL.store.update(function (eng) {
        var r = OBOL.ports.syncFromSsSnapshot(eng, raw);
        synced = r ? r.synced : 0;
      }, 'ports');
      U.toast('Synced ' + synced + ' active Kali socket(s)');
      OBOL.router.render();
    });
    U.on(mount, 'click', '#hb-toggle-bulk, #hb-bulk-cancel', function (e, t) {
      _showBulkTarget = (t.id === 'hb-bulk-cancel') ? false : !_showBulkTarget;
      OBOL.router.render();
      if (_showBulkTarget) {
        setTimeout(function () {
          var ta = document.getElementById('hb-bulk-input');
          if (ta) { try { ta.focus(); } catch (err) {} }
        }, 40);
      }
    });

    // Target Board: run Bulk Target Import
    U.on(mount, 'click', '#hb-bulk-go', function () {
      var ta = document.getElementById('hb-bulk-input');
      var text = (ta && ta.value) || '';
      if (!text.trim()) { U.toast('Paste one or more IPs, hostnames, lab credentials, or Nmap output first', 'err'); return; }
      importBulkTargets(text, function (res) {
        if (!res.ok) {
          U.toast('No valid target IPs, CIDRs, or lab credentials found in that paste', 'err');
          return;
        }
        _showBulkTarget = false;
        var parts = [];
        if (res.arsenal && res.arsenal.ok) parts.push('Loadout stocked (' + res.arsenal.present + ' tools)');
        if (res.workspaceSync && res.workspaceSync.ok) parts.push('Workspace synced (' + res.workspaceSync.confirmed + ' confirmed)');
        if (res.added) parts.push(res.added + ' target' + (res.added === 1 ? '' : 's') + ' added');
        if (res.updated) parts.push(res.updated + ' updated');
        if (res.credsAdded) parts.push(res.credsAdded + ' starting cred' + (res.credsAdded === 1 ? '' : 's') + ' armed');
        if (res.scanFacts) parts.push(res.scanFacts + ' scan fact' + (res.scanFacts === 1 ? '' : 's') + ' minted');
        U.toast(parts.join(', ') || 'Scope updated');
        OBOL.router.render();
      });
    });

    // Target Board: filter pills
    U.on(mount, 'click', '[data-tf]', function (e, t) {
      _targetFilter = t.getAttribute('data-tf') || 'all';
      OBOL.router.render();
    });

    // Target Board: Focus button (sets active target without toggling parent <details>)
    U.on(mount, 'click', '[data-focus-ip]', function (e, t) {
      if (e && e.preventDefault) e.preventDefault();
      if (e && e.stopPropagation) e.stopPropagation();
      var ip = t.getAttribute('data-focus-ip');
      if (!ip) return;
      if (OBOL.store.setActiveTarget) OBOL.store.setActiveTarget(ip);
      else OBOL.store.update(function (eng) {
        eng.params = eng.params || {};
        eng.params.target = ip;
        eng.activeTarget = ip;
      }, 'params');
      if (OBOL.app && OBOL.app.renderSidebar) OBOL.app.renderSidebar();
      U.toast('Active target set to ' + ip);
      OBOL.router.render();
    });

    // Target Dossier link inside <summary>: prevent toggling <details> when clicking the link
    U.on(mount, 'click', '.hb-dossier-btn', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
    });

    // Step 0 Loadout setup card inside Engagement setup: download script & ingest inventory
    U.on(mount, 'change', '.eng-lo-stamp-opt', function (ev, cb) {
      try { localStorage.setItem('obol.arsenal-promptstamp', cb.checked ? '1' : '0'); } catch (e) {}
    });

    U.on(mount, 'click', '.eng-lo-dl', function () {
      var stampBox = mount.querySelector('.eng-lo-stamp-opt');
      ensureArsenal().then(function () {
        if (!OBOL.arsenal || !OBOL.arsenal.buildScript) { U.toast('Arsenal module still loading, try again', 'err'); return; }
        var promptStamp = true;
        if (stampBox) {
          promptStamp = !!stampBox.checked;
          try { localStorage.setItem('obol.arsenal-promptstamp', promptStamp ? '1' : '0'); } catch (e) {}
        } else {
          try {
            var v = localStorage.getItem('obol.arsenal-promptstamp');
            if (v === null) v = localStorage.getItem('obol.arsenal-stamp');
            if (v !== null) promptStamp = v !== '0';
          } catch (e) {}
        }
        var blob = new Blob([OBOL.arsenal.buildScript({ promptStamp: promptStamp })], { type: 'text/x-shellscript' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = 'download-loadout.sh';
        document.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
        U.toast('download-loadout.sh downloaded');
      });
    });

    U.on(mount, 'click', '.eng-lo-ingest', function () {
      var box = mount.querySelector('.eng-lo-paste'), msg = mount.querySelector('.eng-lo-msg');
      var text = (box && box.value) || '';
      if (!text.trim()) { if (msg) { msg.textContent = 'Paste the script output first.'; msg.className = 'lo-paste-msg eng-lo-msg err'; } return; }
      ensureArsenal().then(function () {
        if (!OBOL.arsenal || !OBOL.arsenal.ingestInventory) { U.toast('Arsenal module still loading, try again', 'err'); return; }
        var r = OBOL.arsenal.ingestInventory(text);
        if (r.ok) {
          if (OBOL.ingest && OBOL.ingest.ensureParsers && (/={3,}\s*OBOL STEP\s+\d+:/i.test(text) || (OBOL.ingest.splitSession && OBOL.ingest.splitSession(text).some(function (s) { return s && s.command && !/download-loadout|setup-kali/i.test(s.command); })))) {
            OBOL.ingest.ensureParsers().then(function (okp) {
              var sRes = okp ? OBOL.ingest.importSession(text, { target: 'auto' }) : null;
              var extra = (sRes && sRes.added) ? (' + ' + sRes.added + ' fact' + (sRes.added === 1 ? '' : 's') + ' minted') : '';
              U.toast('Loadout stocked ' + r.present + ' tools, ' + r.staged + ' staged' + extra);
              OBOL.router.render();
            });
            return;
          }
          U.toast('Loadout stocked ' + r.present + ' tools, ' + r.staged + ' staged');
          OBOL.router.render();
          return;
        }
        if (OBOL.ingest && OBOL.ingest.ensureParsers) {
          OBOL.ingest.ensureParsers().then(function (okp) {
            var sRes = okp ? OBOL.ingest.importSession(text, { target: 'auto' }) : null;
            if (sRes && sRes.ok && (sRes.added > 0 || (sRes.workspaceSync && sRes.workspaceSync.ok) || (sRes.targetsImported && sRes.targetsImported.ok))) {
              if (sRes.workspaceSync && sRes.workspaceSync.ok && !sRes.added) U.toast('Workspace synced: ' + sRes.workspaceSync.confirmed + ' confirmed');
              else if (sRes.targetsImported && sRes.targetsImported.ok) U.toast((sRes.targetsImported.added || 0) + ' target(s) imported');
              else U.toast('Minted ' + sRes.added + ' fact' + (sRes.added === 1 ? '' : 's') + ' from paste');
              OBOL.router.render();
              return;
            }
            if (msg) { msg.textContent = r.reason; msg.className = 'lo-paste-msg eng-lo-msg err'; }
          });
          return;
        }
        if (msg) { msg.textContent = r.reason; msg.className = 'lo-paste-msg eng-lo-msg err'; }
      });
    });

    // Copy buttons
    U.on(mount, 'click', '.btn-copy', function (e, b) {
      U.copy(b.getAttribute('data-copy'), b).then(function (ok) { U.toast(ok ? 'Command copied' : 'Copy failed', ok ? '' : 'err'); });
    });

    if (OBOL.targets && OBOL.targets.bindEditDrawer) {
      OBOL.targets.bindEditDrawer(mount);
    }

    // Remember each per-target Attack Path row's open/closed state per browser
    Array.prototype.forEach.call(mount.querySelectorAll('details[data-apath-key]'), function (d) {
      if (d._apathBound) return; d._apathBound = true;
      d.addEventListener('toggle', function () {
        try { localStorage.setItem(d.getAttribute('data-apath-key'), d.open ? '1' : '0'); } catch (e) {}
      });
    });

    // Connectivity handlers (bound once on persistent #view)
    if (!mount._obolConnBound) {
      mount._obolConnBound = true;
      U.on(mount, 'click', '[data-tunnel-sel]', function (e, t) {
        _tunnelSel = t.getAttribute('data-tunnel-sel');
        OBOL.router.render();
      });
      U.on(mount, 'click', '[data-stage]', function (e, t) {
        var id = t.getAttribute('data-stage'), i = t.getAttribute('data-stage-i'), key = 'obol.stage:' + id + ':' + i;
        var was; try { was = localStorage.getItem(key) === '1'; localStorage.setItem(key, was ? '0' : '1'); } catch (x) { was = false; }
        var on = !was;
        t.setAttribute('aria-checked', on ? 'true' : 'false');
        t.innerHTML = on ? '✓' : '';
        var li = t.closest('.stage-step'); if (li) li.classList.toggle('done', on);
      });
      U.on(mount, 'click', '[data-ptr-sym]', function (e, t) {
        var k = t.getAttribute('data-ptr-sym');
        _ptrSym = (_ptrSym === k) ? null : k;
        OBOL.router.render();
      });
      U.on(mount, 'click', '[data-ptr-go]', function (e, t) {
        var key = t.getAttribute('data-ptr-go');
        var body = t.closest('.ptr-body'); if (!body) return;
        var ta = body.querySelector('[data-ptr-paste]'), out = body.querySelector('.ptr-verdict');
        var res = OBOL.pivotDoctor.diagnose(key, ta ? ta.value : '', (OBOL.store.active() || {}).params || {});
        if (out) out.innerHTML = verdictHtml(res);
        if (res && res.matched && !res.healthy) { setTrouble(true); setConnWarn(mount, true); }
        else if (res && res.matched && res.healthy) { setTrouble(false); setConnWarn(mount, false); }
      });
      U.on(mount, 'click', '[data-ptr-clear]', function () {
        setTrouble(false);
        OBOL.router.render();
      });
    }

    // Library: open / delete
    U.on(mount, 'click', '.lib-open', function (e, t) {
      var drawer = t.closest('details.eng-lib-drawer');
      if (drawer) drawer.open = false;
      OBOL.store.setActive(t.getAttribute('data-eng')).then(function () { OBOL.app.renderSidebar(); OBOL.router.render(); });
    });
    U.on(mount, 'click', '.lib-del', function (e, t) {
      if (!confirm('Delete this engagement? This cannot be undone.')) return;
      OBOL.store.deleteEngagement(t.getAttribute('data-eng')).then(function () { OBOL.app.renderSidebar(); OBOL.router.render(); });
    });

    // Danger zone: delete all engagements / full reset
    U.on(mount, 'click', '#eng-clear', function () {
      if (!confirm('Delete ALL engagements and their evidence?\n\nThis cannot be undone. Your appearance settings are kept.')) return;
      OBOL.store.clearEngagements().then(function () { try { U.toast('All engagements deleted, reloading'); } catch (e) {} setTimeout(function () { location.reload(); }, 150); });
    });
    U.on(mount, 'click', '#eng-reset', function () {
      if (!confirm('FULL RESET\n\nErase everything OBOL saved in this browser (every engagement, screenshot, and setting) and start completely fresh.\n\nThis cannot be undone. Continue?')) return;
      OBOL.store.resetAll().then(function () { try { U.toast('All data cleared, reloading fresh'); } catch (e) {} setTimeout(function () { location.reload(); }, 200); });
    });

    // Virtual workspace handlers
    function updateOverrides(fn, label) {
      OBOL.store.update(function (e) {
        e.workspace = e.workspace || {};
        var ov = e.workspace.overrides = e.workspace.overrides || {};
        ov.added = ov.added || []; ov.removed = ov.removed || {}; ov.onDisk = ov.onDisk || {};
        fn(ov, e);
      }, label || 'workspace');
      OBOL.router.render();
    }
    U.on(mount, 'click', '.ws-rm', function (e, t) {
      e.preventDefault(); e.stopPropagation();
      var rel = t.getAttribute('data-rel'); if (!rel) return;
      updateOverrides(function (ov) {
        ov.removed[rel] = true;
        ov.added = (ov.added || []).filter(function (a) { return OBOL.vfs.relOf((typeof a === 'string' ? a : a.path), (OBOL.store.active().workspace || {}).root) !== rel; });
      }, 'ws-remove');
    });
    U.on(mount, 'click', '.ws-add', function (e, t) {
      e.preventDefault();
      var folder = t.getAttribute('data-folder') || 'other';
      var raw = (window.prompt('Add a file to ' + folder + '/, name it exactly as it is on your disk:', '') || '').trim();
      if (!raw) return;
      var lay = (OBOL.workspace && OBOL.workspace.LAYOUT) || {};
      var name = raw.replace(/^\/+/, '');
      var rel = /[\/]/.test(name) ? name : ((lay[folder] || (folder !== 'other' ? folder : '')) ? ((lay[folder] || folder) + '/' + name) : name);
      updateOverrides(function (ov) {
        delete ov.removed[rel];
        if (!(ov.added || []).some(function (a) { return (typeof a === 'string' ? a : a.path) === rel; })) {
          ov.added.push({ path: rel, source: 'manual', at: Date.now() });
        }
      }, 'ws-add');
      U.toast('Added ' + rel + '. Paste its contents on Evidence to mint facts');
    });
    U.on(mount, 'click', '.ws-restore', function (e) {
      e.preventDefault();
      updateOverrides(function (ov) { ov.removed = {}; }, 'ws-restore');
    });
    U.on(mount, 'click', '.ws-copyval, .ws-copy-path', function (e, t) {
      if (e && e.preventDefault) e.preventDefault();
      if (e && e.stopPropagation) e.stopPropagation();
      var isInit = t.getAttribute('data-ws-init') === '1';
      U.copy(t.getAttribute('data-copy'), t).then(function (ok) {
        if (isInit) {
          OBOL.store.update(function (eng) { eng.ui = eng.ui || {}; eng.ui.wsScaffoldDone = true; }, 'ui');
          U.toast(ok ? 'Working directory command copied - moves unlocked!' : 'Moves unlocked', ok ? '' : 'err');
          OBOL.router.render();
        } else {
          U.toast(ok ? 'Copied' : 'Copy failed', ok ? '' : 'err');
        }
      });
    });
    U.on(mount, 'click', '.ws-snap-copy', function (e, t) {
      var el = document.getElementById(t.getAttribute('data-copy'));
      if (el) U.copy(el.textContent, t).then(function (ok) { U.toast(ok ? 'Command copied' : 'Copy failed', ok ? '' : 'err'); });
    });

    // Hover preview card for Workspace files
    (function wireWorkspacePreview() {
      if (!OBOL.vfs || matchMedia('(hover: none)').matches) return;
      var byRel = {};
      try { var vt = OBOL.vfs.build(OBOL.store.active()); (vt.files || []).forEach(function (f) { byRel[OBOL.vfs.relOf(f.path, vt.root)] = f; }); } catch (e) { return; }
      var card = document.getElementById('ws-preview'), fresh = false;
      if (!card) { card = document.createElement('div'); card.id = 'ws-preview'; card.className = 'ws-preview'; card.hidden = true; document.body.appendChild(card); fresh = true; }
      function previewHtml(f) {
        var tag = f.status === 'captured' ? 'Captured' : f.origin === 'suggested' ? 'Suggested'
          : f.unknown ? 'On Disk' : f.manual ? 'Added' : f.confirmed ? 'On Disk' : 'Expected';
        var head = '<div class="ws-pv-head"><span class="ws-pv-name">' + esc(f.name) + '</span><span class="ws-pv-tag ws-pv-' + esc(tag.replace(/\s+/g, '').toLowerCase()) + '">' + esc(tag) + '</span></div>'
          + '<div class="ws-pv-desc">' + esc(OBOL.vfs.describe(f)) + '</div>';
        var cta = '<a class="ws-pv-cta" href="' + captureHref(f) + '">Paste Its Contents On Evidence &rarr;</a>';
        var body;
        if (f.image) body = '<img class="ws-pv-img" src="' + esc(f.image) + '" alt="">';
        else if (f.status === 'captured' && f.output) {
          var lines = String(f.output).replace(/\s+$/, '').split(/\n/);
          var shown = lines.slice(0, 16).join('\n') + (lines.length > 16 ? '\n... ' + (lines.length - 16) + ' more line' + (lines.length - 16 === 1 ? '' : 's') : '');
          body = '<pre class="ws-pv-term">' + esc(shown) + '</pre>';
        } else if (f.status === 'captured') {
          body = '<div class="ws-pv-note">Captured evidence file' + (f.size ? ' (' + esc(fsize(f.size)) + ')' : '') + (f.tool ? ' via ' + esc(f.tool) : '') + '. Saved to your Kali working directory.</div>';
        } else if (f.origin === 'suggested') body = '<div class="ws-pv-note">Pencilled in by the Cockpit, run the move, then paste its output to capture it.</div>' + (f.command ? '<code class="ws-pv-cmd">' + esc(f.command) + '</code>' : '') + cta;
        else if (f.unknown) body = '<div class="ws-pv-note">Found on your disk by a sync. OBOL knows it exists but not what\'s inside.</div>' + cta;
        else if (f.manual) body = '<div class="ws-pv-note">Added by hand. Syncing only confirms it exists, to mint facts, paste what\'s inside.</div>' + cta;
        else body = '<div class="ws-pv-note">OBOL expects this file but hasn\'t received its output yet.</div>' + (f.command ? '<code class="ws-pv-cmd">' + esc(f.command) + '</code>' : '') + cta;
        return head + body;
      }
      function place(row) {
        card.style.visibility = 'hidden'; card.hidden = false;
        var cw = card.offsetWidth, ch = card.offsetHeight;
        var r = row.getBoundingClientRect();
        var panel = row.closest('.ws-panel');
        var left, top;
        if (panel) {
          var pr = panel.getBoundingClientRect();
          left = pr.left - cw - 12;
          if (left < 8) left = pr.right - cw - 16;
          if (left < 8) left = 8;
          top = Math.min(Math.max(8, r.top - 2), window.innerHeight - ch - 8);
        } else {
          left = r.left - cw - 12;
          if (left < 8) left = Math.min(r.right + 12, window.innerWidth - cw - 8);
          top = Math.min(Math.max(8, r.top), window.innerHeight - ch - 8);
        }
        card.style.left = Math.max(8, left) + 'px'; card.style.top = top + 'px';
        card.style.visibility = '';
      }
      function show(row) {
        var rel = row.getAttribute('data-rel'); var f = byRel[rel];
        if (!f) return;
        clearTimeout(card._hideT);
        card.innerHTML = previewHtml(f);
        place(row);
      }
      U.on(mount, 'mouseover', '.ws-file > summary', function (e, t) { show(t.closest('.ws-file')); });
      U.on(mount, 'mouseout', '.ws-file > summary', function () { card._hideT = setTimeout(function () { card.hidden = true; }, 90); });
      if (fresh) {
        card.addEventListener('mouseenter', function () { clearTimeout(card._hideT); });
        card.addEventListener('mouseleave', function () { card.hidden = true; });
      }
    })();

    // Paste-back workspace snapshot sync
    U.on(mount, 'click', '.ws-sync-run', function () {
      var ta = document.getElementById('ws-sync-paste');
      var text = ta ? ta.value : '';
      var entries = OBOL.vfs.parseSnapshot(text);
      if (!entries.length) {
        if (OBOL.ingest && OBOL.ingest.ensureParsers && text.trim()) {
          OBOL.ingest.ensureParsers().then(function (okp) {
            var sRes = (okp && OBOL.ingest.importSession) ? OBOL.ingest.importSession(text, { target: 'auto' }) : null;
            if (sRes && sRes.ok && (sRes.added > 0 || (sRes.arsenal && sRes.arsenal.ok) || (sRes.targetsImported && sRes.targetsImported.ok))) {
              if (sRes.arsenal && sRes.arsenal.ok && !sRes.added) U.toast('Loadout stocked ' + sRes.arsenal.present + ' tools, ' + sRes.arsenal.staged + ' staged');
              else if (sRes.targetsImported && sRes.targetsImported.ok) U.toast((sRes.targetsImported.added || 0) + ' target(s) imported');
              else U.toast('Minted ' + sRes.added + ' fact' + (sRes.added === 1 ? '' : 's') + ' from paste');
              OBOL.router.render();
              return;
            }
            U.toast('No file list found in that paste', 'err');
          });
          return;
        }
        U.toast('No file list found in that paste', 'err');
        return;
      }
      var r = OBOL.vfs.reconcile(OBOL.store.active(), entries);
      OBOL.store.update(function (e) { e.workspace = e.workspace || {}; e.workspace.overrides = r.overrides; }, 'ws-sync');
      OBOL.router.render();
      U.toast(r.confirmed + ' confirmed · ' + r.adopted + ' new file' + (r.adopted === 1 ? '' : 's') + ' adopted');
    });

    // Create & Launch Engagement
    var launch = document.getElementById('eng-launch');
    if (launch) launch.addEventListener('click', function () {
      var name = ((document.getElementById('eng-name') || {}).value || '').trim();
      var platform = (document.querySelector('input[name="pf-platform"]:checked') || {}).value || 'custom';
      var mt = '';
      var wf = 'balanced';
      var osid = (document.getElementById('eng-osid') || {}).value || '';
      var cand = (document.getElementById('eng-cand') || {}).value || '';
      var client = (document.getElementById('eng-client') || {}).value || '';
      var scoringEl = document.getElementById('eng-oscp-scoring');
      var scopeText = ((document.getElementById('eng-scope') || {}).value || '');
      var lhostEl = document.getElementById('eng-lhost');
      var lhostRaw = ((lhostEl || {}).value || '').trim().replace(/\/\d{1,2}$/, '').trim();
      if (lhostEl && lhostRaw) lhostEl.value = lhostRaw;
      var lhost = /^(\d{1,3}\.){3}\d{1,3}$/.test(lhostRaw) ? lhostRaw : '';
      var iface = ((document.getElementById('eng-iface') || {}).value || '').trim();
      var lport = parsePortOrDefault((document.getElementById('eng-lport') || {}).value, '443');
      var httpPort = parsePortOrDefault((document.getElementById('eng-http-port') || {}).value, '80');
      if (lhostRaw && !lhost) { U.toast('That VM IP doesn\'t look like an IPv4 address, ignoring it', 'err'); }

      var parsedScope = parseBulkInput(scopeText, lhost);
      if (!parsedScope.hosts.length && mount._stagedBriefingHosts && mount._stagedBriefingHosts.length) {
        parsedScope.hosts = mount._stagedBriefingHosts.slice();
        parsedScope.scope = parsedScope.hosts.map(function (h) { return h.ip; }).concat(parsedScope.cidrs || []);
      }
      if (!parsedScope.credentials.length && mount._stagedBriefingCreds && mount._stagedBriefingCreds.length) {
        parsedScope.credentials = mergeCredentialLists(mount._stagedBriefingCreds, parsedScope.credentials);
      }
      var abInfoLaunch = readCredRows(parsedScope.hosts || []);
      var dismissedLaunch = mount._dismissedBriefingCredKeys || {};
      var baseLaunchCreds = (parsedScope.credentials || []).filter(function (c) {
        var ck = credKeyOf(c);
        return !abInfoLaunch.overriddenKeys[ck] && !dismissedLaunch[ck];
      });
      parsedScope.credentials = mergeCredentialLists(baseLaunchCreds, abInfoLaunch.creds);

      if (!name && parsedScope.engagementName) name = parsedScope.engagementName;
      if ((!platform || platform === 'custom') && parsedScope.platform) platform = parsedScope.platform;
      if (!name) { name = (OBOL.profile.PRESETS[platform] || {}).name || 'Engagement'; }

      var oscpScoringMode = (platform === 'oscp' || platform === 'pwk')
        ? (((scoringEl && scoringEl.value) === 'legacy_all_or_nothing') ? 'legacy_all_or_nothing' : 'oscp_plus')
        : '';

      var scope = parsedScope.scope;

      var active = OBOL.store.active();
      var reuse = active && !isConfigured(active, Object.keys(OBOL.store.factSet().kinds()).length);

      var typed = OBOL.workspace.sanitizeRoot((document.getElementById('eng-workdir') || {}).value || '');
      if (!typed && scopeText) {
        var mScopeWd = /\[([~\/][^\[\]\r\n]+)\]/.exec(scopeText) || /^\s*(?:cd\s+)?((?:~\/|\/home\/|\/root\/)[A-Za-z0-9._\/-]+)\s*$/m.exec(scopeText);
        if (mScopeWd) typed = OBOL.workspace.sanitizeRoot(mScopeWd[1]);
      }
      var root = typed || OBOL.workspace.join(OBOL.workspace.DEFAULT_BASE, OBOL.workspace.slugify(name) || 'engagement');

      var seed = function () {
        var hosts = parsedScope.hosts;
        var facts = [];
        var SUP = (OBOL.facts && OBOL.facts.ProofState && OBOL.facts.ProofState.SUPPORTED) || 'supported';
        var initialTarget = parsedScope.focusHost || (hosts[0] ? hosts[0].ip : null);
        if (!initialTarget && parsedScope.credentials && parsedScope.credentials.length) {
          for (var ci = 0; ci < parsedScope.credentials.length; ci++) {
            if (parsedScope.credentials[ci].host) { initialTarget = parsedScope.credentials[ci].host; break; }
          }
        }
        OBOL.store.update(function (e) {
          e.profile = e.profile || {};
          if (reuse) {
            e.name = name;
            e.profile = Object.assign(e.profile, { platform: platform, machine_type: mt, workflow: wf, osid: osid.trim(), candidate: cand.trim(), client: client.trim(), scope: scope });
            delete e.profile.staged_name;
            e.params = e.params || {}; e.params.platform = platform;
          }
          if (oscpScoringMode) e.profile.oscpScoringMode = oscpScoringMode;
          else delete e.profile.oscpScoringMode;
          if (OBOL.profile && OBOL.profile.defaultLens) {
            e.ui = e.ui || {};
            e.ui.pathLens = OBOL.profile.defaultLens(e.profile);
          }
          if (OBOL.profile && OBOL.profile.reportProfileFor) {
            e.ui = e.ui || {};
            e.ui.reportProfile = OBOL.profile.reportProfileFor(e.profile);
          }
          var prevTargetsByIp = {};
          if (reuse && Array.isArray(e.targets)) {
            e.targets.forEach(function (t) { if (t && t.ip) prevTargetsByIp[t.ip] = t; });
          }
          e.workspace = { root: root };
          e.targets = [];
          hosts.forEach(function (h, i) {
            var prev = prevTargetsByIp[h.ip] || {};
            e.targets.push({ id: prev.id || ('t' + i + '-' + Date.now().toString(36)), ip: h.ip, hostname: h.hostname || prev.hostname || '', os: prev.os || '' });
            var sc = 'host:' + h.ip;
            facts.push(OBOL.facts.makeFact({ kind: 'target.configured', scope: sc, source: 'engagement' }));
            if (h.hostname) {
              facts.push(OBOL.facts.makeFact({ kind: 'host.hostname', scope: sc, value: { name: h.hostname.split('.')[0], fqdn: h.hostname.indexOf('.') > 0 ? h.hostname : '' }, state: SUP, source: 'engagement' }));
            }
            if (h.domain) {
              facts.push(OBOL.facts.makeFact({ kind: 'host.domain', scope: sc, value: { domain: h.domain }, state: SUP, source: 'engagement' }));
            }
          });
          if (!e.params) e.params = {};
          e.activeTarget = (e.targets.length >= 2 && !parsedScope.hasNmapReport) ? null : initialTarget;
          if (initialTarget) e.params.target = initialTarget;
          else delete e.params.target;
          if (scope.length) e.params.scope_defined = true;
          if (lhost) { e.params.lhost = lhost; if (iface) e.params.lhost_iface = iface; }
          e.params.lport = lport;
          e.params.http_port = httpPort;
          e.params._stagingHttpPort = true;
          if (OBOL.ports && OBOL.ports.ensure) {
            var ps = OBOL.ports.ensure(e);
            ps.defaultLport = lport;
            ps.pinnedStagingPort = httpPort;
          }
        }, 'launch');
        if (facts.length) OBOL.store.addFacts(facts, 'launch');

        var credSeedRes = seedBriefingCredentials(parsedScope.credentials, hosts, 'launch');
        mount._stagedBriefingHosts = null;
        mount._stagedBriefingCreds = null;
        mount._dismissedBriefingCredKeys = null;

        _showNewSetup = false;
        var finishLaunch = function () {
          if (OBOL.app && OBOL.app.renderSidebar) OBOL.app.renderSidebar();
          if (OBOL.ctxbar && OBOL.ctxbar.render) OBOL.ctxbar.render();
          var launchParts = [];
          if (hosts.length) launchParts.push(hosts.length + ' target' + (hosts.length === 1 ? '' : 's') + ' scoped');
          if (credSeedRes && credSeedRes.credsAdded) launchParts.push(credSeedRes.credsAdded + ' starting cred' + (credSeedRes.credsAdded === 1 ? '' : 's') + ' armed');
          U.toast(launchParts.length ? ('Launched: ' + launchParts.join(', ')) : 'Engagement created, add targets to begin');
          if (OBOL.router.current && OBOL.router.current().name === 'home') {
            OBOL.router.render();
            try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) {}
          } else {
            OBOL.router.go('home');
          }
        };
        if (parsedScope.hasScanOutput && OBOL.ingest && OBOL.ingest.ensureParsers) {
          ingestScanBlocks(scopeText, initialTarget || (hosts[0] && hosts[0].ip), finishLaunch);
        } else {
          finishLaunch();
        }
      };

      var createProf = { platform: platform, machine_type: mt, workflow: wf, osid: osid.trim(), candidate: cand.trim(), client: client.trim(), scope: scope };
      if (oscpScoringMode) createProf.oscpScoringMode = oscpScoringMode;
      if (reuse) { seed(); }
      else { OBOL.store.createEngagement(name, createProf).then(seed); }
    });
  }

  OBOL.routes = OBOL.routes || {};
  OBOL.routes.home = {
    render: render,
    mounted: mounted,
    openNewSetup: function () { _showNewSetup = true; _showEditRun = false; },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
