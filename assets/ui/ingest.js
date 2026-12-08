/*!
 * obol ui - ingest.js - the shared evidence-ingest core (no DOM).
 * Parses a paste/file with the conservative parsers, mints only proven facts, and records the
 * command+output (capped) as verbatim report evidence. Both the Evidence route and the coach's
 * inline per-command ingestion call this, so paste-anywhere behaves identically.
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};

  function _normalizeUtf16Text(s) {
    if (OBOL._parserCommon && typeof OBOL._parserCommon._normalize_utf16_text === 'function') {
      return OBOL._parserCommon._normalize_utf16_text(s);
    }
    var str = String(s == null ? '' : s);
    if (!str) return '';
    if (str.indexOf('\uFEFF') >= 0) str = str.replace(/\uFEFF/g, '');
    if (str.indexOf('\x00') >= 0) str = str.replace(/\x00/g, '');
    return str;
  }
  function decodeTextFileBytes(buf) {
    if (typeof buf === 'string') return _normalizeUtf16Text(buf);
    if (!buf) return '';
    var u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (!u8.length) return '';
    var enc = 'utf-8';
    if (u8.length >= 2 && u8[0] === 0xff && u8[1] === 0xfe) enc = 'utf-16le';
    else if (u8.length >= 2 && u8[0] === 0xfe && u8[1] === 0xff) enc = 'utf-16be';
    else {
      var probeLen = Math.min(u8.length, 512), oddZero = 0, evenZero = 0;
      for (var bi = 0; bi < probeLen; bi++) {
        if (u8[bi] === 0) { if (bi % 2 === 1) oddZero++; else evenZero++; }
      }
      if (probeLen >= 8 && oddZero > (probeLen * 0.25) && evenZero < (probeLen * 0.1)) enc = 'utf-16le';
      else if (probeLen >= 8 && evenZero > (probeLen * 0.25) && oddZero < (probeLen * 0.1)) enc = 'utf-16be';
    }
    var decoded = '';
    if (typeof TextDecoder === 'function') {
      try { decoded = new TextDecoder(enc, { fatal: false }).decode(u8); } catch (_tdErr) {}
    }
    if (!decoded) {
      var step = (enc === 'utf-16le' || enc === 'utf-16be') ? 2 : 1, chunks = [];
      for (var i = 0; i < u8.length; i += step) {
        if (enc === 'utf-16le' && i + 1 < u8.length) chunks.push(String.fromCharCode(u8[i] | (u8[i + 1] << 8)));
        else if (enc === 'utf-16be' && i + 1 < u8.length) chunks.push(String.fromCharCode((u8[i] << 8) | u8[i + 1]));
        else chunks.push(String.fromCharCode(u8[i]));
      }
      decoded = chunks.join('');
    }
    return _normalizeUtf16Text(decoded);
  }
  function _stripAnsi(s) {
    return String(s || '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]/g, '');
  }
  function _stripProxychains(s) {
    var str = String(s || '');
    if (OBOL._parserCommon && typeof OBOL._parserCommon._strip_proxychains === 'function') {
      return OBOL._parserCommon._strip_proxychains(str);
    }
    if (str.indexOf('[proxychains]') < 0) return str;
    return str
      .replace(/^\s*\[proxychains\][^\r\n]*?\b(?:OK|timeout|closed|denied)[ \t]*(?=\S)/gim, '')
      .replace(/^\s*\[proxychains\][^\r\n]*$/gim, '')
      .replace(/\[proxychains\][^\r\n]*/gi, '');
  }

  var _PROMPT_LINE = [
    /^\s*(?:[┌╭]──.*)?[└╰]─\s*[#$%>]\s+(\S.*)$/,                         // Kali/Parrot two-line prompt (cmd on └─$ or ╰─$)
    /^\s*(?:\([^)]+\)\s*)?\[?[\w.\-]+@[\w.\-]+(?::[^\s#$%\]]*|\s+[^\r\n#$%\]]*)\]?\s*[#$%]\s+(\S.*)$/, // user@host:cwd$ or [user@host cwd]$ cmd
    /^\s*(?:\*?Evil-WinRM\*?\s+)?PS(?:\s+[A-Za-z]:[^>\r\n]*)?>\s+(\S.*)$/,        // PowerShell PS> or PS C:\...> cmd, incl. *Evil-WinRM* PS prefix
    /^\s*(?![^\r\n]*(?:[-=]|\.(?:exe|dll|bat|cmd|ps1|vbs|js|py|msc|sys|msi|txt|log|ini|cfg|conf|xml)\b[^>\r\n]*)>)[A-Za-z]:\\(?:[^\\/:*?"<>|\r\n]+\\)*[^\\/:*?"<>|\r\n]*>\s*(\S.*)$/, // Windows cmd.exe C:\Users\bob>cmd or C:\Users\bob> cmd
    /^\s*(?:[A-Za-z0-9_.-]+\\)?[A-Za-z0-9_.$-]+@[A-Za-z0-9_.-]+\s+[A-Za-z]:\\[^*?<>|\r\n]*>\s*(\S.*)$/, // Windows OpenSSH user@HOST C:\path>cmd
    /^\s*(?:sh|bash|zsh|dash|ksh)-[\d.]+\s*[#$]\s+(\S.*)$/,              // sh-5.1$ / bash-5.1# cmd
    /^\s*SQL\s*\([^)]*\)\s*>\s*(\S.*)$/i,                                // impacket-mssqlclient: SQL (sa dbo@master)> cmd
    /^\s*(?:mysql|MariaDB\s*\[[^\]]*\])\s*>\s*(\S.*)$/i,                 // mysql> or MariaDB [db]> cmd
    /^\s*[a-zA-Z_][a-zA-Z0-9_]*=[#>-]\s+(?![{"'\[])(\S.*)$/,             // psql: postgres=# cmd or app=> cmd
    /^\s*smb:\s*\\[^>]*>\s*(\S.*)$/i,                                    // smbclient: smb: \> cmd
    /^\s*rpcclient\s*\$>\s*(\S.*)$/i,                                    // rpcclient $> cmd
    /^\s*ftp>\s*(\S.*)$/i,                                               // ftp> cmd
    /^\s*meterpreter\s*>\s*(\S.*)$/i,                                    // meterpreter > cmd
  ];
  var _PROMPT_PREFIX = [
    null, null, null, null, null, null,
    'mssqlclient', 'mysql', 'psql', 'smbclient', 'rpcclient', 'ftp', 'meterpreter'
  ];
  var _SESSION_LAUNCHER_HEAD_RE = /^(?:evil-winrm|impacket-(?:mssqlclient|psexec|wmiexec|smbexec)|(?:mssqlclient|psexec|wmiexec|smbexec)(?:\.py)?|ssh|ftp|lftp|mysql|mariadb|psql|penelope|nc|ncat|netcat|pwncat(?:-cs)?|socat|msfconsole)$/i;
  var _TARGET_OR_REPL_PROMPT_HEAD_RE = /^(?:\s*(?:\*?Evil-WinRM\*?\s*)?PS(?:\s+[A-Za-z]:[^>\r\n]*)?>|\s*(?![^\r\n]*(?:[-=]|\.(?:exe|dll|bat|cmd|ps1|vbs|js|py|msc|sys|msi|txt|log|ini|cfg|conf|xml)\b[^>\r\n]*)>)[A-Za-z]:\\(?:[^\\/:*?"<>|\r\n]*\\)*[^\\/:*?"<>|\r\n]*>|\s*(?:[A-Za-z0-9_.-]+\\)?[A-Za-z0-9_.$-]+@[A-Za-z0-9_.-]+\s+[A-Za-z]:\\[^*?<>|\r\n]*>|\s*SQL(?:\s*\([^)]*\))?\s*>|\s*(?:mysql|MariaDB\s*\[[^\]]*\])\s*>|\s*[a-zA-Z_][a-zA-Z0-9_]*=[#>-](?=\s|$)|\s*smb:\s*\\[^>]*>|\s*ftp>|\s*meterpreter\s*>|\s*(?:sh|bash|zsh|dash|ksh)-[\d.]+\s*[#$]|\s*(?:\([^)]+\)\s*)?\[?[\w.\-]+@(?!kali\b|hacky\b|parrot\b|attacker\b|localhost\b|bt\b|siunam\b|pwnbox\b|offsec\b)[\w.\-]+(?::[^\s#$%\]]*|\s+[^\r\n#$%\]]*)?\]?\s*[#$%])/i;
  var _EMPTY_TARGET_OR_REPL_PROMPT_RE = /^(?:\s*(?:\*?Evil-WinRM\*?\s*)?PS(?:\s+[A-Za-z]:[^>\r\n]*)?>|\s*(?![^\r\n]*(?:[-=]|\.(?:exe|dll|bat|cmd|ps1|vbs|js|py|msc|sys|msi|txt|log|ini|cfg|conf|xml)\b[^>\r\n]*)>)[A-Za-z]:\\(?:[^\\/:*?"<>|\r\n]*\\)*[^\\/:*?"<>|\r\n]*>|\s*(?:[A-Za-z0-9_.-]+\\)?[A-Za-z0-9_.$-]+@[A-Za-z0-9_.-]+\s+[A-Za-z]:\\[^*?<>|\r\n]*>|\s*SQL(?:\s*\([^)]*\))?\s*>|\s*(?:mysql|MariaDB\s*\[[^\]]*\])\s*>|\s*[a-zA-Z_][a-zA-Z0-9_]*=[#>-]|\s*smb:\s*\\[^>]*>|\s*ftp>|\s*meterpreter\s*>|\s*(?:sh|bash|zsh|dash|ksh)-[\d.]+\s*[#$]|\s*(?:\([^)]+\)\s*)?\[?[\w.\-]+@(?!kali\b|hacky\b|parrot\b|attacker\b|localhost\b|bt\b|siunam\b|pwnbox\b|offsec\b)[\w.\-]+(?::[^\s#$%\]]*|\s+[^\r\n#$%\]]*)?\]?\s*[#$%])\s*$/i;
  var _PATH_PRINTING_VERBS_RE = /^(?:pwd|which|whereis|find|locate|realpath|readlink)$/i;

  function _isSessionLauncherCmd(cmd) {
    var s = String(cmd || '').trim();
    if (!s) return false;
    var changed = true;
    while (changed) {
      changed = false;
      var next = s
        .replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=(?:'[^']*'|"[^"]*"|\S+)\s+)+/, '')
        .replace(/^(?:sudo(?:\s+-(?:u\s+\S+|E|H|n))?(?!\s+(?:-[A-Za-z]*l\b|--list\b))|proxychains4?(?:\s+-q|\s+-f\s+\S+)*|time|rlwrap(?:\s+-\S+)*|sshpass\s+-[pPf]\s+\S+|python[23]?(?:\.\d+)?)\s+/i, '');
      if (next !== s) { s = next.trim(); changed = true; }
    }
    var head = (s.split(/[\s|;&><]+/)[0] || '').replace(/^["']|["']$/g, '').split(/[\\/]/).pop();
    return _SESSION_LAUNCHER_HEAD_RE.test(head);
  }

  function _stripPromptPrefixOnly(rawLine) {
    var clean = _stripAnsi(rawLine).trim();
    var m = _TARGET_OR_REPL_PROMPT_HEAD_RE.exec(clean);
    return m ? m[0].trim() : '';
  }

  function _unclosedQuoteChar(str) {
    var s = String(str || ''), q = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch === '\\' && q === '"') { i++; continue; }
      if (!q && (ch === '"' || ch === "'")) q = ch;
      else if (q && ch === q) q = '';
    }
    return q;
  }

  function _isWrappedPathContinuation(cmdStr, curRawLine, nextRawLine, rawLines, nextIdx) {
    var curClean = _stripAnsi(curRawLine);
    if (!cmdStr) return false;
    var nextClean = _stripAnsi(nextRawLine);
    if (!nextClean || /^[ \t]/.test(nextClean)) return false;
    if (/^\s*[┌╭]──/.test(nextClean) || /^\s*[└╰]─\s*[#$%>]/.test(nextClean) || _promptCmd(nextRawLine) || _EMPTY_TARGET_OR_REPL_PROMPT_RE.test(nextClean)) {
      return false;
    }
    if (curClean.length >= 60) {
      var openQ = _unclosedQuoteChar(cmdStr);
      if (openQ && nextClean.indexOf(openQ) >= 0) return true;
      if (openQ && /^(?:@for\b|Users\\|[A-Za-z]:\\|%[a-zA-Z]\b|[A-Za-z]*SilentlyContinue\b)/.test(nextClean)) return true;
      if (openQ && curClean.length >= 60 && nextClean.length >= 60 && Array.isArray(rawLines) && typeof nextIdx === 'number') {
        var probeCmd = cmdStr;
        for (var k = nextIdx; k < rawLines.length && k < nextIdx + 6; k++) {
          var kc = _stripAnsi(rawLines[k]);
          if (!kc || /^[ \t]/.test(kc) || /^\s*[┌╭]──/.test(kc) || /^\s*[└╰]─\s*[#$%>]/.test(kc) || _promptCmd(rawLines[k]) || _EMPTY_TARGET_OR_REPL_PROMPT_RE.test(kc)) break;
          probeCmd = _joinWrappedLine(probeCmd, kc);
          if (!_unclosedQuoteChar(probeCmd)) return true;
          if (kc.length < 60) break;
        }
      }
      if (/^[A-Za-z]*\s*SilentlyContinue\b|\|\s*(?:Select-Object|ForEach-Object|Where-Object)\b/i.test(nextClean)) return true;
    }
    if (/[ \t]$/.test(curClean)) return false;
    var toks = String(cmdStr).trim().split(/\s+/).filter(Boolean);
    if (toks.length < 2) return false;
    var firstVerb = toks[0].replace(/^["']|["']$/g, '').split(/[\\/]/).pop();
    if (_PATH_PRINTING_VERBS_RE.test(firstVerb)) return false;
    var lastTok = toks[toks.length - 1].replace(/^['"]/, '');
    if (!/[A-Za-z0-9_.-]$/.test(lastTok)) return false;
    if (/(?:^|>)\/dev\/(?:null|zero|stdout|stderr|fd\/\d+)$/i.test(lastTok)) return false;
    if (/(?:^[A-Za-z]:\\|^\.\.?\\|^\\\\|\\)/.test(lastTok)) {
      if (curClean.length < 68) return false;
      return /^\\[A-Za-z0-9_.-]+(?:\\[A-Za-z0-9_.-]+)*(?:\s+.*)?$/.test(nextClean);
    }
    if (/(?:^\/|^\.\.?\/|^~\/|^https?:\/\/)/.test(lastTok)) {
      if (curClean.length < 68) return false;
      if (/^\/[^\s:]+:\d+:|^\/(?:bin|usr|sbin|lib)\/\S+:\s/i.test(nextClean)) return false;
      if (/^\/(?:usr\/)?lib(?:32|64|x32)?\//i.test(nextClean)) return false;
      return /^\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*(?:\s+.*)?$/.test(nextClean);
    }
    return false;
  }

  function _joinWrappedLine(ln, nextRaw) {
    var a = _stripAnsi(ln), b = _stripAnsi(nextRaw);
    if (/\b(?:do|type|echo|in|and|or)$/i.test(a) && /^[@%("']/.test(b)) return ln + ' ' + nextRaw;
    return ln + nextRaw;
  }

  function _joinWrappedPromptLines(rawLines) {
    var out = [];
    for (var i = 0; i < rawLines.length; i++) {
      var ln = rawLines[i];
      var pc = _promptCmd(ln);
      while (pc && i + 1 < rawLines.length && _isWrappedPathContinuation(pc, ln, rawLines[i + 1], rawLines, i + 1)) {
        ln = _joinWrappedLine(ln, rawLines[i + 1]);
        i++;
        pc = _promptCmd(ln);
      }
      out.push(ln);
    }
    return out;
  }

  // Unwrap FreeRDP / Windows conhost.exe clipboard captures where console rows were padded to fixed
  // column widths (e.g. 120 or 80 columns) with spaces instead of line breaks.
  function _unwrapSpacePaddedConsoleLine(line) {
    if (!line || line.length < 240 || line.indexOf('            ') < 0) return line;
    if (/^\s*[<[{]/.test(line)) return line;
    var candidates = [120, 80, 100, 132, 160];
    var bestCols = 0, bestScore = -1e9;
    var hasConsoleCue = /^(?:PS\s+)?[A-Za-z]:\\[^>\r\n]{0,100}>|Windows IP Configuration|IPv4 Address|(?:---|===)\s*[A-Za-z]:\\|\bHost Name\s*\.\s*\.|\bOS Name:/i.test(line);
    for (var ci = 0; ci < candidates.length; ci++) {
      var cols = candidates[ci];
      if (line.length <= cols * 2) continue;
      var totalRows = Math.ceil(line.length / cols);
      var fullRows = totalRows - 1;
      var paddedRows = 0, blankRows = 0, wrappedRows = 0, misalignedRows = 0;
      for (var r = 0; r < fullRows; r++) {
        var chunk = line.slice(r * cols, (r + 1) * cols);
        var trimR = chunk.replace(/ +$/, '');
        var trail = cols - trimR.length;
        var lead = chunk.length - chunk.replace(/^ +/, '').length;
        if (trimR.length === 0) {
          blankRows++;
        } else if (lead >= 8) {
          misalignedRows++;
        } else if (trail >= 8) {
          paddedRows++;
        } else if (trail === 0) {
          wrappedRows++;
        }
      }
      var lastChunk = line.slice(fullRows * cols);
      var lastLead = lastChunk.length - lastChunk.replace(/^ +/, '').length;
      if (lastChunk.trim().length > 0 && lastLead >= 8) misalignedRows++;
      var minPadded = (fullRows === 2 && hasConsoleCue) ? 2 : (hasConsoleCue ? 3 : 4);
      if (paddedRows < minPadded) continue;
      if (misalignedRows > Math.floor(paddedRows / 5)) continue;
      if ((paddedRows + blankRows + wrappedRows) / fullRows < 0.85) continue;
      if ((paddedRows + blankRows) / fullRows < 0.5) continue;
      var score = ((paddedRows * 3 + blankRows) / fullRows) - (misalignedRows * 2);
      if (score > bestScore) {
        bestScore = score;
        bestCols = cols;
      }
    }
    if (!bestCols) return line;
    var nRows = Math.ceil(line.length / bestCols);
    var outRows = [], acc = '';
    for (var ri = 0; ri < nRows; ri++) {
      var sl = line.slice(ri * bestCols, (ri + 1) * bestCols);
      var isLast = (ri === nRows - 1);
      var tr = sl.replace(/ +$/, '');
      var trailS = sl.length - tr.length;
      if (!isLast && sl.length === bestCols) {
        if (tr.length === 0) {
          if (acc) { outRows.push(acc); acc = ''; }
          outRows.push('');
          continue;
        }
        var candAcc = acc + sl;
        var pc = _promptCmd(candAcc);
        var hasOpenQuote = pc ? Boolean(_unclosedQuoteChar(pc)) : false;
        if (trailS === 0 || (hasOpenQuote && trailS <= 2)) {
          acc = candAcc;
          continue;
        }
      }
      outRows.push(acc + tr);
      acc = '';
    }
    if (acc) outRows.push(acc.replace(/ +$/, ''));
    return outRows.join('\n');
  }

  function _unwrapSpacePaddedConsole(text) {
    if (!text || text.length < 240 || text.indexOf('            ') < 0) return text;
    if (text.indexOf('\n') < 0) return _unwrapSpacePaddedConsoleLine(text);
    var rawLines = text.split(/\r?\n/);
    var changed = false;
    for (var i = 0; i < rawLines.length; i++) {
      if (rawLines[i].length >= 240 && rawLines[i].indexOf('            ') >= 0) {
        var u = _unwrapSpacePaddedConsoleLine(rawLines[i]);
        if (u !== rawLines[i]) {
          rawLines[i] = u;
          changed = true;
        }
      }
    }
    return changed ? rawLines.join('\n') : text;
  }

  function _joinWrappedPromptLinesIndexed(rawLines) {
    var out = [];
    for (var i = 0; i < rawLines.length; i++) {
      var startIdx = i;
      var ln = rawLines[i];
      var pc = _promptCmd(ln);
      while (pc && i + 1 < rawLines.length && _isWrappedPathContinuation(pc, ln, rawLines[i + 1], rawLines, i + 1)) {
        ln = _joinWrappedLine(ln, rawLines[i + 1]);
        i++;
        pc = _promptCmd(ln);
      }
      out.push({ text: ln, lineIdx: startIdx });
    }
    return out;
  }
  function _promptCmd(raw) {
    var clean = _stripAnsi(raw);
    for (var i = 0; i < _PROMPT_LINE.length; i++) {
      var m = _PROMPT_LINE[i].exec(clean);
      if (m) {
        var cmd = m[1].trim();
        var pfx = _PROMPT_PREFIX[i];
        if (pfx && !new RegExp('^' + pfx + '\\b', 'i').test(cmd)) {
          cmd = pfx + ' ' + cmd;
        }
        return cmd;
      }
    }
    return null;
  }

  // Derive the command line from a full-terminal paste when the operator didn't type one.
  var TOOL_HEAD = /^(?:(?:sudo|proxychains4?(?:\s+-q|\s+-f\s+\S+)*|time|rlwrap(?:\s+-\S+)*)\s+)*(nmap|rustscan|masscan|netexec|nxc|crackmapexec|cme|smbclient|smbmap|rpcclient|enum4linux[\w-]*|ldapsearch|kerbrute|impacket[\w.-]*|GetNPUsers[\w.]*|GetUserSPNs[\w.]*|secretsdump[\w.]*|evil-winrm|ffuf|feroxbuster|gobuster|wfuzz|dirsearch|nikto|whatweb|curl|wget|sqlmap|hydra|john|hashcat|responder|bloodhound[\w.-]*|sharphound[\w.-]*|bloodyad|dacledit|certipy[\w-]*|rubeus[\w.]*|pywhisker[\w.]*|sccmhunter[\w.]*|sharpsccm|wmiexec[\w.]*|psexec[\w.]*|smbexec[\w.]*|atexec[\w.]*|dcomexec[\w.]*|getst[\w.]*|gettgt[\w.]*|lookupsid[\w.]*|addcomputer[\w.]*|gpp-decrypt|getnpusers[\w.]*|getuserspns[\w.]*|dig|host|snmpwalk|ssh|ftp|mssqlclient[\w.-]*|mysql|psql|meterpreter|penelope|nc|ncat|netcat|pwncat(?:-cs)?|socat|msfconsole|powershell|pwsh|cmd)\b/i;
  function _normPromptCmd(s) {
    return String(s || '').trim().replace(/\s+/g, ' ');
  }
  function _consumeMultilineQuotedCommand(cmd, items, curIdx, getLine) {
    if (!cmd || !_unclosedQuoteChar(cmd)) return { cmd: cmd, endIdx: curIdx };
    var acc = cmd;
    var limit = Math.min(items.length, curIdx + 400);
    for (var j = curIdx + 1; j < limit; j++) {
      var nextRaw = getLine(items[j]);
      var nextClean = _stripAnsi(nextRaw);
      if (/^\s*[┌╭]──/.test(nextClean) || /^\s*[└╰]─\s*[#$%>]/.test(nextClean) || _promptCmd(nextRaw) || _EMPTY_TARGET_OR_REPL_PROMPT_RE.test(nextClean)) {
        break;
      }
      var bodyLine = nextClean.replace(/^(?:dquote|quote|cmdsubst|heredoc)>\s?/, '');
      acc += '\n' + bodyLine;
      if (!_unclosedQuoteChar(acc)) {
        return { cmd: acc, endIdx: j };
      }
    }
    return { cmd: cmd, endIdx: curIdx };
  }
  function _extractPrompts(text) {
    var indexed = _joinWrappedPromptLinesIndexed(String(text || '').split(/\r?\n/)), out = [];
    for (var i = 0; i < indexed.length && i < 600; i++) {
      var raw = _stripAnsi(indexed[i].text), t = raw.trim(), found = '';
      var startLineIdx = indexed[i].lineIdx;
      var nmInit = /^\s*#\s*Nmap\s+[\d.]+\s+scan\s+initiated\b.*?\bas:\s*(\S.*)$/i.exec(raw);
      if (nmInit) {
        found = nmInit[1].trim().replace(/^\/[^\s]*\/nmap\b/i, 'nmap').replace(/\s+--privileged\b/g, '');
      }
      var pc = !found ? _promptCmd(raw) : '';
      if (pc) found = pc;
      if (!found && !/^\s*#\s*Nmap\s+[\d.]+\s+scan\s+/i.test(raw)) {
        var pm = raw.replace(/^.*?[$#]\s+/, '').trim();
        if (pm !== t && TOOL_HEAD.test(pm)) found = pm;
      }
      if (!found) {
        var ps = raw.replace(/^\s*PS[^>]*>\s+/i, '').trim();
        if (ps !== t && TOOL_HEAD.test(ps)) found = ps;
      }
      if (found) {
        var mq = _consumeMultilineQuotedCommand(found, indexed, i, function (it) { return it.text; });
        found = mq.cmd;
        i = mq.endIdx;
        out.push({ cmd: found, lineIdx: startLineIdx });
      }
    }
    return out;
  }
  function deriveCommand(text, preferredCmd) {
    var prompts = _extractPrompts(text);
    if (!prompts.length) {
      var lead = _findCaptionedLeadCommand(String(text || '').split(/\r?\n/));
      return lead ? lead.command : '';
    }
    if (preferredCmd) {
      var normPref = _normPromptCmd(preferredCmd);
      for (var i = prompts.length - 1; i >= 0; i--) {
        var normP = _normPromptCmd(prompts[i].cmd);
        if (normP === normPref) return prompts[i].cmd;
        if (preferredCmd.indexOf('\n') >= 0 && normP.length >= 24 && normPref.indexOf(normP + ' ') === 0) {
          return preferredCmd;
        }
      }
    }
    return prompts[prompts.length - 1].cmd;
  }
  function _promptWasInActivities(cmd, activities) {
    var norm = _normPromptCmd(cmd);
    if (!norm || !Array.isArray(activities) || !activities.length) return false;
    return activities.some(function (a) {
      if (!a) return false;
      if (_normPromptCmd(a.command) === norm) return true;
      if (Array.isArray(a.sequenceCommands) && a.sequenceCommands.some(function (sc) { return _normPromptCmd(sc) === norm; })) return true;
      return false;
    });
  }
  function _trimPriorScrollback(text, preferredCmd, activities) {
    var prompts = _extractPrompts(text);
    if (prompts.length <= 1) return text;
    var targetIdx = -1;
    if (Array.isArray(activities) && activities.length) {
      var k = 0;
      while (k < prompts.length - 1 && _promptWasInActivities(prompts[k].cmd, activities)) {
        k++;
      }
      if (k > 0) targetIdx = k;
    }
    if (targetIdx <= 0) return text;
    var lines = String(text || '').split(/\r?\n/);
    var startLine = prompts[targetIdx].lineIdx;
    while (startLine > 0 && startLine > prompts[targetIdx].lineIdx - 3) {
      var prev = _stripAnsi(lines[startLine - 1]).trim();
      if (/^(?:[┌╭]──|\[\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})/.test(prev)) startLine--;
      else break;
    }
    return lines.slice(startLine).join('\n');
  }

  // The parser dispatch keys on the command that produced the output - which tool ran, with which
  // flags. When the operator pastes raw output with NO command (a redirected file, a screenshot's text,
  // any tool run out of obol's suggested order, or a paste dropped on a move whose tool it isn't),
  // recover a routing hint from the paste itself: every command-ish line (a shell-prompt line, OR a line
  // that leads with a tool obol parses) plus content signatures for output that names its own tool. What
  // is recovered is only ADDED to the dispatch label - never to lineage - and every parser stays
  // content/proof-bound, so a recovered token can ENABLE the right parser but can never manufacture a
  // fact the output doesn't support.
  var TOOL_HINTS = {};
  ('nmap rustscan masscan nxc netexec crackmapexec cme ldapsearch smbclient smbmap rpcclient '
    + 'enum4linux enum4linux-ng gpp-decrypt wpscan kerbrute getnpusers getnpusers.py getuserspns '
    + 'getuserspns.py secretsdump secretsdump.py certipy certipy-ad bloodyad bloodhound '
    + 'bloodhound-python sharphound evil-winrm hashcat john responder ntlmrelayx ntlmrelayx.py getst '
    + 'getst.py gettgt gettgt.py wmiexec wmiexec.py psexec psexec.py smbexec atexec dcomexec lookupsid '
    + 'lookupsid.py rubeus pywhisker sccmhunter sharpsccm impacket-secretsdump impacket-getuserspns '
    + 'impacket-getnpusers impacket-rpcdump rpcdump rpcdump.py impacket-samrdump samrdump samrdump.py '
    + 'impacket-lookupsid impacket-wmiexec impacket-psexec impacket-smbexec impacket-atexec impacket-dcomexec '
    + 'impacket-mssqlclient impacket-getst impacket-gettgt impacket-addcomputer impacket-ntlmrelayx '
    + 'impacket-dacledit impacket-owneredit impacket-finddelegation finddelegation finddelegation.py '
    + 'nikto nuclei feroxbuster ffuf gobuster dirb dirsearch whatweb httpx curl wget sqlmap '
    + 'hydra dig host fierce dnsrecon volatility vol.py git-dumper ike-scan penelope ftp lftp snmpwalk '
    + 'onesixtyone showmount rpcinfo id whoami sudo uname hostname ipconfig ifconfig systeminfo net '
    + 'wevtutil enable_xp_cmdshell xp_cmdshell exec sp_configure reconfigure select show use describe '
    + 'tables get mget put upload download ls dir cd pwd enumdomusers enumalsgroups querydispinfo queryuser getdompwinfo '
    + 'lookupnames mssqlclient mysql psql meterpreter cmd type cat powershell pwsh find findstr grep '
    + 'xfreerdp xfreerdp3 rdesktop chisel ligolo-ng ligolo-proxy ligolo-agent agent '
    + 'mimikatz printspoofer printspoofer64 godpotato sweetpotato juicypotato sharpup seatbelt certify '
    + 'powerview powerup lazagne plink pscp procdump nanodump diskshadow '
    + 'nc ncat netcat rlwrap pwncat pwncat-cs socat msfconsole').split(' ').forEach(function (t) { TOOL_HINTS[t] = 1; });
  var _CAPTION_CLI_EXTRA = {};
  ('python python2 python3 perl ruby php node java gcc g++ make go cargo dotnet mono wine bash sh zsh '
    + 'gpupdate runas icacls sc reg schtasks wmic tasklist quser qwinsta klist certreq wevtutil '
    + 'zip2john rar2john 7z2john keepass2john pfx2john ssh2john iwr irm iex more less head tail '
    + 'cp mv rm chmod chown tar unzip zip base64 certutil msfvenom msfconsole searchsploit '
    + 'linpeas winpeas pspy socat nc ncat netcat rlwrap sqlite3 redis-cli').split(' ').forEach(function (t) { _CAPTION_CLI_EXTRA[t] = 1; });

  function _isCaptionFollowCliLine(line) {
    var trimmed = _stripAnsi(line).trim();
    if (!trimmed || trimmed.indexOf('#') === 0 || trimmed.indexOf('//') === 0 || trimmed.indexOf('/*') === 0) return false;
    if (/^(?:Nmap\s+(?:scan\s+report\s+for|done:)|Starting\s+(?:Nmap|gobuster|feroxbuster|masscan|enum4linux|rustscan|nikto|sqlmap|dirb|wpscan))\b/i.test(trimmed)) return false;
    var s = trimmed.replace(/^(?:sudo(?:\s+-\S+)*|proxychains4?(?:\s+-\S+)*|time|rlwrap(?:\s+-\S+)*|&)\s+/i, '').trim();
    if (!s) return false;
    var first = (s.split(/[\s|;&><]+/)[0] || '').replace(/^["']|["']$/g, '');
    if (!first) return false;
    if (/^(?:\.\/|\.\\|\/usr\/|\/bin\/|\/sbin\/|\/opt\/|[A-Za-z]:\\)/.test(first)) return true;
    if (/^(?:Invoke|Get|Set|New|Import|Start|Stop|Enter|Add|Enable|Disable|Test|Select|Out|ConvertTo|ConvertFrom)-[A-Za-z0-9]+$/i.test(first)) return true;
    var base = first.split(/[\\/]/).pop().toLowerCase();
    var stem = base.replace(/\.(?:py|exe|sh|ps1|pl|rb|bin)$/i, '');
    return !!(TOOL_HINTS[base] || TOOL_HINTS[stem] || _CAPTION_CLI_EXTRA[base] || _CAPTION_CLI_EXTRA[stem]);
  }

  function _isPlainEnglishCaptionLine(line) {
    var t = _stripAnsi(line).trim();
    if (!t || t.length > 80) return false;
    if (!/^[A-Z][A-Za-z0-9 '",._():\/-]*$/.test(t)) return false;
    if (!/[a-z]/.test(t)) return false;
    if (_promptCmd(t) || _isCaptionFollowCliLine(t)) return false;
    if (/(?:^|\s)--?[A-Za-z0-9]/.test(t)) return false;
    if (/\b(?:\d{1,3}\.){3}\d{1,3}\b/.test(t)) return false;
    if (/[A-Za-z]+:\/\//.test(t)) return false;
    if (/[A-Za-z]:\\|(?:^|\s)(?:\.\.?\/|~\/|\/(?:etc|var|usr|opt|tmp|home|root|bin|sbin|dev|proc|sys|mnt|srv)\b)/i.test(t)) return false;
    if (/[|;&><=$`]/.test(t)) return false;
    if (/[*]{2,}|={2,}|-{3,}/.test(t)) return false;
    return true;
  }

  function _findCaptionedLeadCommand(rawLines) {
    var sawCaption = false;
    for (var i = 0; i < rawLines.length && i < 12; i++) {
      var clean = _stripAnsi(rawLines[i]).trim();
      if (!clean) continue;
      if (clean.charAt(0) === '#') {
        if (_isPlainEnglishCaptionLine(clean.replace(/^#+\s*/, ''))) sawCaption = true;
        continue;
      }
      if (!sawCaption && _isPlainEnglishCaptionLine(clean)) {
        sawCaption = true;
        continue;
      }
      if (sawCaption && !_promptCmd(clean) && _isCaptionFollowCliLine(clean)) {
        return { command: clean, lineIdx: i };
      }
      return null;
    }
    return null;
  }

  var PROMPT_SIGIL_RE = /(?<![A-Z0-9_])[#$][ \t]+(\S.*\S|\S)\s*$/;
  function sniffCommand(text) {
    var lines = _joinWrappedPromptLines(String(text || '').split(/\r?\n/)), hits = [], seen = {};
    var lead = _findCaptionedLeadCommand(lines);
    if (lead && lead.command) {
      seen[lead.command] = 1;
      hits.push(lead.command);
    }
    var headSample = _stripAnsi(lines.slice(0, 120).join('\n'));
    var isMultiSectionEnumBody = /(?:\u2554\u2550+\u2563|\u2560\u2550+\u2563|^\s*\u2550+\u2563\s+\S|Linux Privilege Escalation Awesome Script|\bLinPEAS\b|\bWinPEAS\b|\bLinEnum\b|\bSUID3NUM\b|\bSuidEnum\b|-~>\s*https?:\/\/gtfobins\.github\.io\/gtfobins\/|\[(?:~|#)\]\s*(?:(?:Default|Custom)\s+)?(?:SUID\s+Binaries|SUIDs)\b|Available information:[\s\S]{0,320}?Kernel version:\s*[2-6]\.\d|^\s*\[!\]\s*[a-z]{3}\d{3}\s+Can we\b)/im.test(headSample);
    for (var i = 0; i < lines.length && i < 600 && hits.length < 12; i++) {
      var raw = _stripAnsi(lines[i]), line = raw.trim();
      if (!line) continue;
      var nmHdr = /^\s*#\s*Nmap\s+[\d.]+\s+scan\s+initiated\b.*?\bas:\s*(\S.*)$/i.exec(raw);
      if (nmHdr) {
        var nmCmd = nmHdr[1].trim().replace(/^\/[^\s]*\/nmap\b/i, 'nmap').replace(/\s+--privileged\b/g, '');
        if (nmCmd && !seen[nmCmd]) { seen[nmCmd] = 1; hits.push(nmCmd); }
        continue;
      }
      var pc = _promptCmd(raw);
      var m = !pc && PROMPT_SIGIL_RE.exec(raw), cand = '';
      if (pc) { cand = pc; }
      else if (m) {
        var sigBody = m[1].trim();
        if (!(raw.trim().charAt(0) === '#' && (_isPlainEnglishCaptionLine(sigBody) || /^Nmap\s+[\d.]+\s+scan\s+/i.test(sigBody)))) cand = sigBody;
      }
      else if (!isMultiSectionEnumBody
          && !/\$(?:URL|LFILE|RFILE|LHOST|RHOST|PORT|LPORT|RPORT|TF|IP)\b|\$\{[A-Za-z_][A-Za-z0-9_]*\}|<\s*(?:target|url|ip|host|port|lhost|rhost)\s*>|-~>|https?:\/\/gtfobins\.github\.io/i.test(line)) {
        var first = line.split(/\s+/)[0], base = first.split(/[\\/]/).pop().toLowerCase();
        if (TOOL_HINTS[base] || TOOL_HINTS[first.toLowerCase()]) cand = line;
      }
      if (!cand || seen[cand]) continue;
      var tok = cand.split(/\s+/)[0].split(/[\\/]/).pop().toLowerCase();
      if (TOOL_HINTS[tok] || TOOL_HINTS[tok.replace(/\.(?:py|exe|sh|ps1)$/, '')]) { seen[cand] = 1; hits.push(cand); }
    }
    return hits.join('  ');
  }
  // Each pattern is specific enough that a match means "this really is that tool's output". The token is
  // shaped to the dispatcher's gate (nmap/nxc gates require a trailing space, so tokens carry one).
  // A token is a string, OR a function of the regex match returning the token - so a signature can carry
  // through what it captured (the nxc PROTOCOL) instead of guessing. Emitting a fixed 'nxc smb' for every
  // protocol banner was the bug: `nxc ldap` output wrongly recovered as `nxc smb`, which then marked the
  // unrun `nxc smb` credential-check as ran.
  var CONTENT_SIGNATURES = [
    [/Nmap scan report for|Starting Nmap|^PORT\s+STATE\s+SERVICE/im, 'nmap scan'],
    [/^(SMB|LDAP|WINRM|MSSQL|RDP|SSH|FTP|WMI)\s+\d{1,3}(?:\.\d{1,3}){3}\s+\d+\s+\S+\s+\[[-*+]\]/m, function (m) { return 'nxc ' + m[1].toLowerCase(); }],
    [/^\S+:\d+:[0-9a-fA-F]{32}:[0-9a-fA-F]{32}:::/m, 'secretsdump'],
    [/\$krb5tgs\$/, 'getuserspns'],
    [/\$krb5asrep\$/, 'getnpusers'],
    [/SCCMHunter|NetworkAccess(?:Username|Password|Account)\s*[:=]/i, 'sccmhunter'],
    // bloodyAD `get writable` dump - a distinguishedName block followed by a bare WRITE/CREATE_CHILD attr.
    // Recovering it lets the coach mark the get-writable enumeration ran once you attach its 50k-line file.
    [/distinguishedName:[\s\S]{0,4000}?\n[A-Za-z][\w-]*:[ \t]*(?:WRITE|CREATE_CHILD)[ \t]*(?:\r?\n|$)/i, 'bloodyad get writable'],
    [/(?:-~>\s*https?:\/\/gtfobins\.github\.io\/gtfobins\/|\[(?:~|#)\]\s*(?:(?:Default|Custom)\s+)?(?:SUID\s+Binaries|SUIDs)\b|\bSUID3NUM\b|\bSuidEnum\b|Available information:[\s\S]{0,320}?Kernel version:\s*[2-6]\.\d|^\s*\[!\]\s*[a-z]{3}\d{3}\s+Can we\b|Linux Privilege Escalation Awesome Script|\bLinPEAS(?:-ng)?\b)/im, 'linpeas'],
    [/(?:\bWinPEAS(?:-ng)?\b|ADVISORY:\s*winpeas\b|\[\+\]\s*WinPEAS\b|Windows local PE Checklist|\bWindows Privilege Escalation Awesome Script\b)/im, 'winpeas'],
    [/(?:\[INFO\]\s*(?:Writing output to file:\s*\S+_bloodhound\.zip|Found ADWS|Done in \d+m\s*\d+s)|Using\s+BloodHound|SharpHound\s+v?\d)/im, 'bloodhound'],
    [/(?:Starting enum4linux(?:-ng)?|ENUM4LINUX\s*-\s*next generation)/im, 'enum4linux'],
    [/Info:\s*Uploading\s+.+?\s+to\s+.+?(?:\r?\n|$)|Info:\s*Upload successful!/i, 'evil-winrm upload'],
    [/\[New Reverse Shell\]\s*(?:->|=>|[\u2192\u21e8\u2794\u279c\u27a1])|got reverse shell from|\.penelope\/sessions\//i, 'penelope'],
    [/connect to \[[^\]]+\] from [^\r\n]*?\[\d{1,3}(?:\.\d{1,3}){3}\]|(?:Ncat:\s*)?Connection (?:received )?(?:from|on)\s+\[?\d{1,3}(?:\.\d{1,3}){3}\]?|(?:\[\+\]|\[\*\]|\[\d{2}:\d{2}:\d{2}\])\s*(?:received|got|accepted)\s+connection\s+from\s+\S+|\b\d{1,3}(?:\.\d{1,3}){3}:\d+:\s*registered new host w\/\s*db\b|\bsocat\[\d+\][^\r\n]*\baccepting connection from|\b(?:ba|da|z|k|a)?sh:\s*(?:\d+:\s*)?(?:cannot set terminal process group|no job control in this shell|can't access tty;\s*job control turned off)\b/i, 'nc -lvnp'],
  ];
  function contentSignatures(text) {
    var body = _stripAnsi(_stripProxychains(text)), out = [], seenSig = {};
    function pushSig(tok) {
      if (tok && !seenSig[tok]) { seenSig[tok] = 1; out.push(tok); }
    }
    for (var i = 0; i < CONTENT_SIGNATURES.length; i++) {
      var m = CONTENT_SIGNATURES[i][0].exec(body);
      if (m) {
        var tok = CONTENT_SIGNATURES[i][1];
        pushSig(typeof tok === 'function' ? tok(m) : tok);
      }
    }
    var nxcRe = /^(SMB|LDAP|WINRM(?:-SSL)?|MSSQL|RDP|SSH|FTP|WMI)\s+\d{1,3}(?:\.\d{1,3}){3}\s+\d+\s+\S+\s+\[[-*+]\]/gim, nm;
    while ((nm = nxcRe.exec(body)) !== null) {
      var svc = nm[1].toLowerCase().replace(/-ssl$/, '');
      pushSig('nxc ' + svc);
    }
    return out.join('  ');
  }
  // The command actually passed to the dispatch: the honest command, widened with anything the paste
  // reveals about which tool(s) it came from. Never narrows, only adds.
  function dispatchLabel(cmd, text) {
    var recovered = [sniffCommand(text), contentSignatures(text)].filter(Boolean).join('  ');
    var full = cmd ? (cmd + '  ' + recovered) : recovered;
    if (/\bxp_cmdshell\b/i.test(full) && !/\bmssqlclient\b/i.test(full)) {
      full += '  mssqlclient';
    }
    return full;
  }

  // Did this paste come from a tool obol recognizes actually RUNNING (vs. junk or an unrelated blob)?
  // The move's own command names the tool; failing that, the paste's own signatures do. Used to tell a
  // "the tool ran and simply found nothing" result apart from "you pasted something unparseable".
  function extractTool(cmd) {
    if (!cmd) return '';
    var toks = String(cmd).trim().split(/\s+/);
    var i = 0;
    while (i < toks.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(toks[i])) i++;
    if (i >= toks.length) return '';
    var first = toks[i].split(/[\\/]/).pop().toLowerCase().replace(/;+$/, '').replace(/\.(py|exe|ps1)$/, '');
    if (first.charAt(0) === '[') return 'powershell';
    if (first === 'for' || first === 'while') {
      var doMatch = String(cmd).match(/\bdo\s+([A-Za-z0-9_./-]+)/i);
      if (doMatch && doMatch[1]) {
        return doMatch[1].split(/[\\/]/).pop().toLowerCase().replace(/;+$/, '').replace(/\.(py|exe|ps1)$/, '');
      }
    }
    if (first === 'sudo' || first === 'proxychains' || first === 'proxychains4' || first === 'time' || first === 'rlwrap') {
      while (i < toks.length) {
        var w = toks[i].split(/[\\/]/).pop().toLowerCase().replace(/;+$/, '');
        if (w === 'sudo') {
          i++;
          while (i < toks.length) {
            var t = toks[i];
            if (t === '-l' || t === '--list' || t === '-V' || t === '--version') return 'sudo';
            if (t === '-u' || t === '-g' || t === '-U' || t === '-h') { i += 2; continue; }
            if (/^--?[a-zA-Z]/.test(t)) { i++; continue; }
            break;
          }
        } else if (w === 'proxychains' || w === 'proxychains4') {
          i++;
          while (i < toks.length) {
            var pt = toks[i];
            if (pt === '-f') { i += 2; continue; }
            if (/^--?[a-zA-Z]/.test(pt)) { i++; continue; }
            break;
          }
        } else if (w === 'rlwrap') {
          i++;
          while (i < toks.length) {
            var rt = toks[i];
            if (rt === '-f' || rt === '-H' || rt === '-D' || rt === '-b' || rt === '-p' || rt === '-s' || rt === '-t') { i += 2; continue; }
            if (/^--?[a-zA-Z]/.test(rt)) { i++; continue; }
            break;
          }
        } else if (w === 'time') {
          i++;
        } else {
          return w.replace(/\.(py|exe|ps1)$/, '');
        }
      }
      return first;
    }
    if (/^[a-z0-9]+(?:-[a-z0-9]+)+$/i.test(first) && !TOOL_HINTS[first] && i + 1 < toks.length) {
      var second = toks[i + 1].split(/[\\/]/).pop().toLowerCase().replace(/;+$/, '').replace(/\.(py|exe|ps1)$/, '');
      if (TOOL_HINTS[second]) return second;
    }
    return first;
  }
  function firstToolToken(cmd) {
    return extractTool(cmd);
  }
  function recognizesTool(cmd, text) {
    var f = firstToolToken(cmd);
    if (f && TOOL_HINTS[f]) return true;
    return !!(sniffCommand(text) || contentSignatures(text));
  }
  // Markers that mean the command did NOT complete cleanly (a usage/error/auth/network failure), so an
  // empty result is "it broke", not "it ran and found nothing" - obol must not retire the move on these.
  // Kept specific so a benign "Container not found" / "No results found" is NOT read as an error.
  var ERR_MARKERS = /\busage:|\btraceback\b|command not found|event not found|no such file|unrecognized option|invalid option|\bmissing option\b|permission denied|access is denied|status_access_denied|status_logon_failure|nt_status_[a-z0-9_]+|error enumerating|ldaperr:|operationserror|successful bind must be completed|\bunauthorized\b|logon failure|connection refused|could not connect|connection reset|name or service not known|\berror:/i;
  function looksLikeError(text) {
    var cleaned = String(text || '').replace(/^\s*(?:#+|\/\/+|\/\*+|\*+)[^\r\n]*?\busage:[^\r\n]*$/gim, '');
    return ERR_MARKERS.test(cleaned);
  }

  var _NXC_VALIDATE_MOD_RE = /\s-(?:M|x|X)\s|\s--(?:ntds|sam|lsa|shares|users|groups|rid-brute|bloodhound|spider_plus|laps|gmsa|kerberoasting|asreproast)\b/i;
  function _isNxcValidateCmd(cmd, minHits) {
    var c = String(cmd || '').trim();
    var nxcHits = c.match(/\b(?:nxc|netexec|crackmapexec|cme)\s+(?:smb|winrm|mssql|ldap|ldaps|rdp|ssh|ftp|wmi)\b/gi) || [];
    return nxcHits.length >= (minHits || 1) && !_NXC_VALIDATE_MOD_RE.test(c);
  }
  function _isSingleNxcValidateCmd(cmd) { return _isNxcValidateCmd(cmd, 1); }
  function _isBatchValidateCmd(cmd) { return _isNxcValidateCmd(cmd, 2); }
  function _batchContainsSegment(batchCmd, segCmd) {
    var bc = String(batchCmd || '');
    var sc = _normPromptCmd(segCmd);
    if (!bc || !sc) return false;
    var segs = /[;\n]|&&/.test(bc) ? bc.split(/\s*(?:;|&&|\r?\n)\s*/).filter(Boolean) : [bc];
    var looseSeg = _normCmdLoose(segCmd);
    return segs.some(function (sg) {
      return _normPromptCmd(sg) === sc || (looseSeg.length >= 12 && _normCmdLoose(sg) === looseSeg);
    });
  }
  function _extractCommandBatchMeta(command, fallbackTarget) {
    var cmd = String(command || '');
    var targets = [], services = [], principals = [];
    var seenT = {}, seenS = {}, seenP = {};
    function addT(ip) { if (ip && !seenT[ip]) { seenT[ip] = 1; targets.push(ip); } }
    function addS(svc) { var sl = String(svc || '').toLowerCase().replace(/-ssl$/, ''); if (sl && !seenS[sl]) { seenS[sl] = 1; services.push(sl); } }
    function addP(pr) {
      var clean = principalName(pr);
      if (!clean) return;
      if (!seenP[clean]) { seenP[clean] = 1; principals.push(clean); }
      var bare = clean.split(/[\\/@]/).pop();
      if (bare && !seenP[bare]) { seenP[bare] = 1; principals.push(bare); }
    }
    if (fallbackTarget) addT(String(fallbackTarget));
    var ipRe = /\b(\d{1,3}(?:\.\d{1,3}){3})\b/g, im;
    while ((im = ipRe.exec(cmd)) !== null) addT(im[1]);
    var segs = /[;\n]|&&/.test(cmd) ? cmd.split(/\s*(?:;|&&|\r?\n)\s*/).filter(Boolean) : (cmd ? [cmd] : []);
    segs.forEach(function (seg) {
      var svc = OBOL.context && OBOL.context.serviceOf ? OBOL.context.serviceOf(seg) : '';
      if (svc) addS(svc);
      var cc = credFromCommand(seg);
      if (cc && cc.user) {
        addP(cc.user);
        if (cc.domain) addP(cc.domain + '\\' + cc.user);
      }
    });
    return {
      targets: targets,
      services: services,
      principals: principals,
      isBatch: targets.length > 1 || services.length > 1 || principals.length > 1 || _isBatchValidateCmd(cmd)
    };
  }
  function _allOutputIdentities(text) {
    var clean = _stripProxychains(text);
    var targets = [], services = [], principals = [];
    var seenT = {}, seenS = {}, seenP = {};
    var re = /^\s*(SMB|LDAP|LDAPS|WINRM(?:-SSL)?|SSH|RDP|FTP|MSSQL|WMI)\s+(\d{1,3}(?:\.\d{1,3}){3})\s+\d+\s+\S+\s+\[[+-]\]\s+([^\r\n]+)/gim, m;
    while ((m = re.exec(clean)) !== null) {
      var svc = m[1].toLowerCase().replace(/-ssl$/, '');
      if (svc === 'ldaps') svc = 'ldap';
      if (!seenS[svc]) { seenS[svc] = 1; services.push(svc); }
      if (!seenT[m[2]]) { seenT[m[2]] = 1; targets.push(m[2]); }
      var auth = /^([^\s:]+)(?::|\s)/.exec(m[3]);
      if (auth && auth[1]) {
        var pn = principalName(auth[1]);
        var bare = pn.split(/[\\/@]/).pop();
        if (pn && !seenP[pn]) { seenP[pn] = 1; principals.push(pn); }
        if (bare && !seenP[bare]) { seenP[bare] = 1; principals.push(bare); }
      }
    }
    return { targets: targets, services: services, principals: principals };
  }
  function _isBoundStepCompat(fallbackCmd, fallbackActId, text) {
    if (!fallbackCmd) return false;
    var out = _stripAnsi(_stripProxychains(text || '')).trim();
    if (!out) return false;
    var sniffed = sniffCommand(out);
    if (sniffed && extractTool(sniffed) && extractTool(fallbackCmd) && extractTool(sniffed) !== extractTool(fallbackCmd)) return false;
    var sigs = contentSignatures(out);
    if (fallbackActId === 'validate-credential' && /\b(?:nxc|netexec|crackmapexec|cme)\b/i.test(fallbackCmd)) {
      if (/\b(?:nmap scan|secretsdump|getuserspns|getnpusers|sccmhunter|bloodyad|linpeas)\b/i.test(sigs)) return false;
      return true;
    }
    if (sigs && extractTool(fallbackCmd)) {
      var ft = extractTool(fallbackCmd);
      if (sigs.indexOf(ft) < 0 && sigs.indexOf('nxc ') < 0) return false;
    }
    return true;
  }

  function outputIdentity(text) {
    var clean = _stripProxychains(text);
    var m = /^\s*(SMB|LDAP|WINRM|SSH|RDP|FTP|MSSQL|WMI)\s+(\d{1,3}(?:\.\d{1,3}){3})\s+\d+\s+\S+\s+\[\+\]\s+([^\r\n]+)/im.exec(clean)
      || /^\s*(SMB|LDAP|WINRM|SSH|RDP|FTP|MSSQL|WMI)\s+(\d{1,3}(?:\.\d{1,3}){3})\s+\d+\s+\S+\s+\[[+-]\]\s+([^\r\n]+)/im.exec(clean);
    if (!m) return null;
    var auth = /^([^\s:]+):/.exec(m[3]);
    if (!auth) return { target: m[2], service: m[1].toLowerCase(), principal: '' };
    var result = { target: m[2], service: m[1].toLowerCase(), principal: auth[1] };
    if (OBOL._parserCommon && OBOL._parserCommon._parse_auth_material) {
      var material = OBOL._parserCommon._parse_auth_material(m[3]);
      if (material[1] && material[2] && !/^(?:\*{3,}|<redacted>|\[redacted\])$/i.test(material[2])) {
        result.credential = { user: material[1], domain: material[0] || '' };
        if (/^(?:[a-f0-9]{32}:)?[a-f0-9]{32}$/i.test(material[2])) result.credential.nthash = material[2].split(':').pop();
        else result.credential.password = material[2];
      }
    }
    return result;
  }
  function principalName(value) { return String(value || '').toLowerCase().replace(/\.$/, ''); }
  function executionLocus(command, cmdObj, fallback) {
    if (OBOL.pack && OBOL.pack.commandExecutionLocus && (command || cmdObj)) {
      return OBOL.pack.commandExecutionLocus(cmdObj || { tool: extractTool(command), run: command });
    }
    return fallback || 'remote';
  }
  var _STRICT_ENUM_SIG_MATCHERS = [
    { token: 'linpeas', actionId: 'linux-enum', test: function (cmd, actId) { return actId === 'linux-enum' || /\blinpeas\b/i.test(cmd); } },
    { token: 'winpeas', actionId: 'windows-enum', test: function (cmd, actId) { return actId === 'windows-enum' || /\bwinpeas\b/i.test(cmd); } },
    { token: 'nmap scan', actionId: '', test: function (cmd, actId) { return /^nmap-/i.test(actId) || /\bnmap\b/i.test(cmd); } },
    { token: 'bloodhound', actionId: 'bloodhound-collect', test: function (cmd, actId) { return actId === 'bloodhound-collect' || /\b(?:bloodhound|sharphound)\b/i.test(cmd); } },
    { token: 'enum4linux', actionId: 'recon-smb', test: function (cmd, actId) { return actId === 'recon-smb' || /\benum4linux\b/i.test(cmd); } },
    { token: 'secretsdump', actionId: 'dump-secrets', test: function (cmd, actId) { return actId === 'dump-secrets' || actId === 'dcsync' || /\bsecretsdump\b/i.test(cmd); } },
    { token: 'getuserspns', actionId: 'kerberoast', test: function (cmd, actId) { return actId === 'kerberoast' || /\bgetuserspns\b/i.test(cmd); } },
    { token: 'getnpusers', actionId: 'asrep-roast', test: function (cmd, actId) { return actId === 'asrep-roast' || /\bgetnpusers\b/i.test(cmd); } },
    { token: 'sccmhunter', actionId: '', test: function (cmd, actId) { return /^sccm-/.test(actId) || /\bsccmhunter\b/i.test(cmd); } },
    { token: 'bloodyad get writable', actionId: 'bloodyad-acl', test: function (cmd, actId) { return actId === 'bloodyad-acl' || /\bbloodyad\b/i.test(cmd); } }
  ];
  function _isSignatureCompatibleWithCopy(signature, item) {
    if (!signature || !item) return true;
    var sigLower = String(signature).toLowerCase();
    var itemCmd = String(item.command || '');
    var itemAct = String(item.actionId || '');
    for (var i = 0; i < _STRICT_ENUM_SIG_MATCHERS.length; i++) {
      var rule = _STRICT_ENUM_SIG_MATCHERS[i];
      if (sigLower.indexOf(rule.token) >= 0) {
        return rule.test(itemCmd, itemAct);
      }
    }
    return true;
  }
  function _enumActionForSignature(signature) {
    if (!signature) return '';
    var sigLower = String(signature).toLowerCase();
    for (var i = 0; i < _STRICT_ENUM_SIG_MATCHERS.length; i++) {
      var rule = _STRICT_ENUM_SIG_MATCHERS[i];
      if (sigLower.indexOf(rule.token) >= 0 && rule.actionId) return rule.actionId;
    }
    return '';
  }

  function sourceBinding(opts, eng) {
    opts = opts || {}; eng = eng || {};
    var text = String(opts.text || ''), params = eng.params || {}, explicit = String(opts.command || '').trim();
    if (OBOL._parserCommon && OBOL._parserCommon._normalize_cr) text = OBOL._parserCommon._normalize_cr(text);
    var derived = deriveCommand(text, explicit);
    if (!derived && !explicit && !text.trim() && opts.promptLine) {
      derived = deriveCommand(String(opts.promptLine), '');
    }
    var revealed = sniffCommand(text), signature = contentSignatures(text);
    var observed = outputIdentity(text), observedAll = _allOutputIdentities(text), known = (eng.targets || []).map(function (t) { return t.ip || t.id; }).filter(Boolean);
    var observedTarget = detectTarget('', text, { known: known, lhost: params.lhost || '' });
    var observedService = observed && observed.service || (OBOL.context && OBOL.context.serviceOf ? OBOL.context.serviceOf(signature) : '');
    var scopeTarget = /^host:/.test(opts.scope || '') ? opts.scope.slice(5) : '';
    var promptProbeText = opts.promptLine ? (opts.promptLine + '\n' + text) : text;
    var promptMeta = (OBOL.inference && OBOL.inference.extractPromptTelemetry)
      ? OBOL.inference.extractPromptTelemetry(promptProbeText, { target: scopeTarget || params.target || '', context: { params: params } })
      : null;
    var selfHostTarget = _detectSelfHostTarget(derived || explicit, text, opts.promptLine || '', promptMeta, eng, { known: known, lhost: params.lhost || '' });
    var last = !derived && !explicit && !revealed && !opts.actionId ? getLastCopied() : null;
    function isCopyCompatible(item) {
      if (!item) return false;
      if (!_isSignatureCompatibleWithCopy(signature, item)) return false;
      var meta = _extractCommandBatchMeta(item.command, item.target);
      var itemTargets = (Array.isArray(item.targets) && item.targets.length) ? item.targets : meta.targets;
      var itemServices = (Array.isArray(item.services) && item.services.length) ? item.services : meta.services;
      var itemPrincipals = (Array.isArray(item.principals) && item.principals.length) ? item.principals : meta.principals;
      var hasTargetMatch = function (tIp) {
        if (!tIp) return true;
        if (itemTargets.length) return itemTargets.indexOf(tIp) >= 0;
        return !item.target || tIp === item.target;
      };
      if (observedTarget && !hasTargetMatch(observedTarget)) return false;
      if (selfHostTarget && !hasTargetMatch(selfHostTarget)) return false;
      if (scopeTarget && !opts.fromSession && !hasTargetMatch(scopeTarget)) return false;
      var obsSvcs = observedAll.services.length ? observedAll.services : (observedService ? [observedService] : []);
      if (obsSvcs.length) {
        var ctxSvc = item.context && item.context.service ? String(item.context.service).toLowerCase() : '';
        var allSvcOk = obsSvcs.every(function (os) {
          return itemServices.length ? (itemServices.indexOf(os) >= 0) : (ctxSvc && os === ctxSvc);
        });
        if (!allSvcOk) return false;
      }
      var obsPrins = observedAll.principals.length ? observedAll.principals : (observed && observed.principal ? [principalName(observed.principal)] : []);
      if (obsPrins.length) {
        var ctxPrin = item.context && item.context.principal ? principalName(item.context.principal) : '';
        var ctxBare = ctxPrin ? ctxPrin.split(/[\\/@]/).pop() : '';
        var anyPrinMatch = obsPrins.some(function (op) {
          var ob = op.split(/[\\/@]/).pop();
          if (itemPrincipals.length) return itemPrincipals.indexOf(op) >= 0 || itemPrincipals.indexOf(ob) >= 0;
          return !ctxPrin || op === ctxPrin || (ctxBare && ob === ctxBare);
        });
        if (!anyPrinMatch && (itemPrincipals.length || ctxPrin)) return false;
      }
      return true;
    }
    if (last && !isCopyCompatible(last)) last = null;
    var queue = getCopiedQueue().filter(isCopyCompatible);
    var matchedCopy = last || queue[0] || null;
    if (matchedCopy && (derived || explicit)) {
      var pasteTool = extractTool(derived || explicit);
      var copyTool = extractTool(matchedCopy.command);
      var pasteSvc = observedService || (OBOL.context && OBOL.context.serviceOf ? OBOL.context.serviceOf(derived || explicit) : '');
      var copySvc = (matchedCopy.context && matchedCopy.context.service) || (OBOL.context && OBOL.context.serviceOf ? OBOL.context.serviceOf(matchedCopy.command) : '');
      var copySvcs = (Array.isArray(matchedCopy.services) && matchedCopy.services.length) ? matchedCopy.services : (copySvc ? [copySvc] : []);
      if (pasteSvc && copySvcs.length && copySvcs.indexOf(pasteSvc) < 0) matchedCopy = null;
      else if (pasteTool && copyTool && pasteTool !== copyTool) matchedCopy = null;
    }
    var command = derived || explicit || (last && last.command) || (!derived && !explicit && matchedCopy && matchedCopy.command) || '';
    if (!selfHostTarget && command && command !== (derived || explicit)) {
      selfHostTarget = _detectSelfHostTarget(command, text, opts.promptLine || '', promptMeta, eng, { known: known, lhost: params.lhost || '' });
    }
    var isLocalTargetPrompt = !!(promptMeta && promptMeta.locus === 'local' && !/\b(?:ssh|evil-winrm|wmiexec|psexec|smbexec|atexec|dcomexec|xfreerdp|rdesktop)\b/i.test(command));
    var exactCopy = command ? _matchCopiedCommand(command, {
      selfHostTarget: selfHostTarget,
      scopeTarget: scopeTarget,
      observedTarget: observedTarget,
      fromSession: !!opts.fromSession
    }) : null;
    if (exactCopy) matchedCopy = exactCopy;
    var target = opts.forceTarget
      ? (scopeTarget || (typeof opts.forceTarget === 'string' ? opts.forceTarget : params.target || ''))
      : isLocalTargetPrompt
        ? (scopeTarget || selfHostTarget || (exactCopy && exactCopy.target) || params.target || observedTarget || detectTarget(command, text, { known: known, lhost: params.lhost || '' }) || '')
        : (observedTarget || selfHostTarget || (last && last.target) || scopeTarget
          || detectTarget(command, text, { known: known, lhost: params.lhost || '' }) || (exactCopy && exactCopy.target) || params.target || '');
    var catalogMatch = (!opts.actionId && !(matchedCopy && matchedCopy.actionId) && command && OBOL.inference && OBOL.inference.matchCatalogMove)
      ? OBOL.inference.matchCatalogMove(command, null, { target: target }) : null;
    var attentionFrame = {
      copiedQueue: queue,
      matchedCopy: matchedCopy,
      matchedCatalogMove: catalogMatch,
      recentActivities: ((eng && eng.activities) || []).slice(0, 3)
    };
    var sigFallbackAction = (!opts.actionId && !last && !matchedCopy && !derived && !explicit)
      ? _enumActionForSignature(signature)
      : '';
    return { command: command, derived: derived, last: last, observed: observed, target: target,
      service: observedService || (OBOL.context && OBOL.context.serviceOf ? OBOL.context.serviceOf(command) : ''),
      actionId: opts.actionId || (last && last.actionId) || (exactCopy && exactCopy.actionId) || (matchedCopy && (!derived || matchedCopy.actionId === 'validate-credential') && matchedCopy.actionId) || sigFallbackAction || (_isBatchValidateCmd(command) ? 'validate-credential' : '') || '',
      attentionFrame: attentionFrame,
      locus: opts.executionLocus || (last && last.locus) || (exactCopy && exactCopy.locus) || (isLocalTargetPrompt ? 'onhost' : '') || executionLocus(command, opts.commandObj, opts.locus),
      source: opts.forceTarget ? 'forced-target' : derived ? 'pasted-command' : explicit ? 'supplied-command' : last ? 'copied-command' : (observedTarget || selfHostTarget || signature) ? 'output' : 'selected-target',
      conflicts: scopeTarget && (observedTarget || selfHostTarget) && scopeTarget !== (observedTarget || selfHostTarget) && !opts.forceTarget ? ['observed-host-differs-from-selected-target'] : [] };
  }
  function resolveInputContext(binding, opts, eng, params) {
    if (opts.context && (!binding.target || opts.context.target === binding.target)
      && (!binding.observed || !binding.observed.principal || principalName(binding.observed.principal) === principalName(opts.context.principal))
      && (!binding.service || !opts.context.service || binding.service === opts.context.service)) return opts.context;
    if (!(OBOL.context && OBOL.context.resolve)) return { target: binding.target, targetDomain: params.domain || '', params: params, service: binding.service, locus: binding.locus, attentionFrame: binding.attentionFrame };
    var options = { engagement: eng, target: binding.target, params: params, command: binding.command,
      actionId: binding.actionId, service: binding.service, locus: binding.locus };
    var priorCredId = (binding.last && binding.last.context && binding.last.context.credentialId)
      || (opts.context && (!binding.target || opts.context.target === binding.target) && opts.context.credentialId)
      || null;
    if (priorCredId) options.credentialId = priorCredId;
    var cmdCred = credFromCommand(binding.command);
    var obsCred = binding.observed && binding.observed.credential;
    var rawCmdUser = String((cmdCred && cmdCred.user) || '');
    var isUserListArg = !!(cmdCred && rawCmdUser && (/\/|^[A-Za-z]:\\|^\.\\|\\.*\\|\.(?:txt|lst|list|dic|csv|words?|out|log)$/i.test(rawCmdUser)));
    var actual = isUserListArg ? (obsCred || null) : (cmdCred || obsCred), candidates = [];
    if (isUserListArg && !actual && cmdCred && OBOL.context.credentials && OBOL.context.material) {
      var sprayMat = OBOL.context.material(cmdCred);
      var secretMatches = OBOL.context.credentials(eng).filter(function (c) {
        return (!sprayMat.domain || !c.domain || principalName(c.domain) === principalName(sprayMat.domain))
          && (sprayMat.nthash ? principalName(c.nthash) === principalName(sprayMat.nthash) : c.password === sprayMat.password);
      });
      if (options.credentialId && secretMatches.some(function (c) { return c.id === options.credentialId; })) {
        // retain matching priorCredId
      } else if (secretMatches.length === 1) {
        options.credentialId = secretMatches[0].id;
      } else if (secretMatches.length > 1) {
        var defSprayCtx = OBOL.context.resolve(Object.assign({}, options, { credentialId: undefined }));
        if (defSprayCtx && defSprayCtx.credentialId && secretMatches.some(function (c) { return c.id === defSprayCtx.credentialId; })) {
          options.credentialId = defSprayCtx.credentialId;
        } else {
          options.credentialId = secretMatches[0].id;
        }
      } else {
        options.credentialId = null;
      }
    } else if (actual && OBOL.context.credentials && OBOL.context.material) {
      var actualMaterial = OBOL.context.material(actual);
      var observedRealm = binding.observed && binding.observed.principal.indexOf('\\') > 0 ? binding.observed.principal.split('\\')[0] : '';
      candidates = OBOL.context.credentials(eng).filter(function (c) {
        return principalName(c.user) === principalName(actualMaterial.user)
          && (!(actualMaterial.domain || observedRealm) || !c.domain || principalName(c.domain) === principalName(actualMaterial.domain || observedRealm))
          && (actualMaterial.nthash ? principalName(c.nthash) === principalName(actualMaterial.nthash) : c.password === actualMaterial.password);
      });
      if (candidates.length === 1) {
        options.credentialId = candidates[0].id;
      } else if (candidates.length > 1) {
        var nonEmptyDomains = {};
        candidates.forEach(function (c) { if (c && c.domain) nonEmptyDomains[principalName(c.domain)] = 1; });
        if (Object.keys(nonEmptyDomains).length <= 1) {
          var defCtx = OBOL.context.resolve(Object.assign({}, options));
          if (defCtx && defCtx.credentialId && candidates.some(function (c) { return c.id === defCtx.credentialId; })) {
            options.credentialId = defCtx.credentialId;
          } else {
            var domQualified = candidates.filter(function (c) { return !!(c && c.domain); });
            options.credentialId = (domQualified[0] || candidates[0]).id;
          }
        } else {
          options.credentialId = null;
        }
      } else {
        options.credentialId = null;
      }
    } else if (binding.observed && binding.observed.principal) {
      var user = binding.observed.principal;
      candidates = OBOL.context.credentials(eng).filter(function (c) { return principalName(c.principal) === principalName(user); });
      // A username without a matching bound command cannot establish which secret version was used.
      if (!binding.last) options.credentialId = null;
    }
    var result = OBOL.context.resolve(options);
    result.selectionSource = binding.source;
    result.attentionFrame = binding.attentionFrame;
    result.conflicts = (result.conflicts || []).concat(binding.conflicts || []);
    if (!result.credentialId && binding.observed && binding.observed.principal) {
      result.principal = binding.observed.principal;
      var split = result.principal.split('\\');
      if (split.length > 1) result.authRealm = split[0];
    }
    return result;
  }
  function observedTargets(text) {
    var clean = _stripProxychains(text);
    var found = [], re = /^(?:\s*(?:SMB|LDAP|WINRM|SSH|RDP|FTP|MSSQL|WMI)\s+(\d{1,3}(?:\.\d{1,3}){3})\s+\d+|Nmap scan report for (?:[^\n(]+\()?((?:\d{1,3}\.){3}\d{1,3})\)?\s*$)/gmi, m;
    while ((m = re.exec(clean))) { var ip = m[1] || m[2]; if (found.indexOf(ip) < 0) found.push(ip); }
    return found;
  }
  function preview(opts) {
    var eng = OBOL.store.active() || {}, binding = sourceBinding(opts, eng);
    var ctx = resolveInputContext(binding, opts || {}, eng, Object.assign({}, eng.params || {}, { target: binding.target }));
    var result = OBOL.context && OBOL.context.snapshot ? OBOL.context.snapshot(ctx) : { target: binding.target, service: binding.service, locus: binding.locus };
    result.source = binding.source; result.conflicts = (ctx.conflicts || []).slice();
    return result;
  }

  // The operator's own attacker IP, read from a terminal prompt like the Kali/HTB `[tun0:10.10.14.191]`
  // (also tap/vpn/wg/eth). This is YOUR listener/LHOST - obol fills {{lhost}} with it so coercion, relay
  // and reverse-shell commands form without hand-typing your VPN address on every box.
  var _LHOST_RE = /\[(?:tun|tap|vpn|wg|eth|wlan)\d*[:\/ ]\s*(\d{1,3}(?:\.\d{1,3}){3})\]/i;
  function detectLhost(text) {
    var m = _LHOST_RE.exec(String(text || ''));
    return m ? m[1] : '';
  }

  // Which HOST a command/output is about - so a whole-session import can route each command's facts to the
  // right target instead of dumping them all on the active one. The RHOST is almost always a positional
  // argument of the command (`nxc smb 10.0.0.5`, `bloodyAD --host 10.0.0.5`, `secretsdump ...@10.0.0.5`); we
  // fall back to the host the tool NAMES in its output (`Nmap scan report for X`, an `SMB X 445 ...` banner).
  // The operator's OWN machine is never a target: its LHOST (from the [tun0:...] stamp), any IP in a
  // listener/interface flag, loopback, and any address its interface dumps reveal (opts.self) are excluded.
  // Returns '' when nothing routable is found - the caller then leaves the command on the active target.
  var _IPV4_G = /(?<![\d.A-Za-z])(?:\d{1,3}\.){3}\d{1,3}(?![\d.]|\/(?:[0-9]|[12][0-9]|3[0-2])(?![0-9A-Za-z._-]))/g;
  var _LISTENER_FLAG = /^(?:-l|--lhost|-lh|lhost|--listener|--interface-ip|--local-ip|--lip|--lhost=.*)$/i;
  var _OUT_HOST_RE = [
    /Nmap scan report for (?:\S+ \()?(\d{1,3}(?:\.\d{1,3}){3})/i,   // nmap: "...report for host (10.0.0.5)"
    /^(?:SMB|LDAP|WINRM|MSSQL|RDP|SSH|FTP|WMI)\s+(\d{1,3}(?:\.\d{1,3}){3})\s+\d+\s+\S+\s+\[\+\]/im,  // nxc/cme positive hit first
    /^(?:SMB|LDAP|WINRM|MSSQL|RDP|SSH|FTP|WMI)\s+(\d{1,3}(?:\.\d{1,3}){3})\s+\d+/im,  // nxc/cme banner
    /^\[\+\]\s*WinRM\s+(\d{1,3}(?:\.\d{1,3}){3})\b/im,
    /connect to \[[^\]]+\] from [^\r\n]*?\[(\d{1,3}(?:\.\d{1,3}){3})\]/i,
    /(?:Ncat:\s*)?Connection (?:received )?(?:from|on)\s+\[?(\d{1,3}(?:\.\d{1,3}){3})\]?\b/i,
    /\[New Reverse Shell\]\s*(?:->|=>|[\u2192\u21e8\u2794\u279c\u27a1])+\s*\S+\s+(\d{1,3}(?:\.\d{1,3}){3})\b/i,
    /got reverse shell from\s+[A-Za-z0-9][\w.-]{0,63}~(\d{1,3}(?:\.\d{1,3}){3})\b/i,
    /\.penelope\/sessions\/[^\s\/]*?[~-](\d{1,3}(?:\.\d{1,3}){3})-[A-Za-z0-9_]+/i,
    /(?:\[\+\]|\[\*\]|\[\d{2}:\d{2}:\d{2}\])\s*(?:received|got|accepted)\s+connection\s+from\s+(\d{1,3}(?:\.\d{1,3}){3})\b/i,
    /\b(\d{1,3}(?:\.\d{1,3}){3}):\d+:\s*registered new host w\/\s*db\b/i,
    /\bsocat\[\d+\][^\r\n]*\baccepting connection from\s+(?:AF=\d+\s+)?(\d{1,3}(?:\.\d{1,3}){3})(?::\d+|\b)/i,
    /\[\*\]\s*(?:Meterpreter|Command shell) session \d+ opened\s*\([^)\r\n]*->\s*(\d{1,3}(?:\.\d{1,3}){3}):\d+\)/i,
  ];
  var _PUBLIC_DNS_IPS = { '8.8.8.8': 1, '8.8.4.4': 1, '1.1.1.1': 1, '1.0.0.1': 1, '9.9.9.9': 1, '208.67.222.222': 1, '208.67.220.220': 1 };
  function _isRoutableIp(ip) {
    if (_PUBLIC_DNS_IPS[ip]) return false;
    var o = String(ip).split('.'); if (o.length !== 4) return false;
    for (var i = 0; i < 4; i++) { var n = +o[i]; if (!(o[i] !== '' && n >= 0 && n <= 255)) return false; }
    // reject loopback (127/8), link-local (169.254/16), 0/8, multicast/reserved (>=224), and network/broadcast (.0/.255)
    var o0 = +o[0], o1 = +o[1], o3 = +o[3];
    if (o0 === 0 || o0 === 127 || o0 >= 224 || (o0 === 169 && o1 === 254) || o3 === 0 || o3 === 255) return false;
    return true;
  }
  // Commands that dump the operator's OWN interfaces - their output is the Kali box's addresses, never a
  // target. Used to widen the self-IP exclusion so `nmap <my-own-ip>` etc. can't mint a Kali "target".
  var _IFACE_CMD = /^(?:sudo\s+)?(?:ip\s+(?:-\d\s+)?a(?:ddr)?\b|ifconfig\b|hostname\s+-I\b|ipconfig\b)/i;
  var _INET_RE = /\binet6?\s+(\d{1,3}(?:\.\d{1,3}){3})/gi;
  function selfIpsFromInterfaceDump(command, stdout) {
    if (!_IFACE_CMD.test(String(command || '').trim())) return [];
    var out = String(stdout || ''), ips = {}, m;
    _INET_RE.lastIndex = 0;
    while ((m = _INET_RE.exec(out))) { if (_isRoutableIp(m[1])) ips[m[1]] = 1; }
    // `hostname -I` prints a bare space-separated list of the box's addresses (no "inet" prefix)
    if (/hostname\s+-I\b/i.test(command)) (out.match(_IPV4_G) || []).forEach(function (ip) { if (_isRoutableIp(ip)) ips[ip] = 1; });
    return Object.keys(ips);
  }
  function _unwrapPenelopeSessionPath(s) {
    var out = String(s || '');
    for (var pass = 0; pass < 3; pass++) {
      var next = out.replace(/(\.penelope\/sessions\/[^\s\r\n]+)\r?\n([A-Za-z0-9_~./()-]+)/g, '$1$2');
      if (next === out) break;
      out = next;
    }
    return out;
  }
  function detectTarget(command, stdout, opts) {
    opts = opts || {};
    var known = opts.known || [], excl = {};
    if (opts.lhost) excl[opts.lhost] = 1;
    (opts.self || []).forEach(function (ip) { if (ip) excl[ip] = 1; });   // the Kali box's own addresses
    var cmd = String(command || '');
    // exclude any IP that sits right after a listener/interface flag (coercer -l <ip>, msfvenom LHOST=...)
    var toks = cmd.split(/[\s=]+/);
    for (var i = 0; i < toks.length - 1; i++) { if (_LISTENER_FLAG.test(toks[i]) && _isRoutableIp(toks[i + 1] || '')) excl[toks[i + 1]] = 1; }
    var cip = (cmd.match(_IPV4_G) || []).filter(function (ip) { return _isRoutableIp(ip) && !excl[ip]; });
    // prefer a command IP that is already a known engagement target (strongest signal it's a real host)
    for (var k = 0; k < cip.length; k++) { if (known.indexOf(cip[k]) >= 0) return cip[k]; }
    if (cip.length) return cip[0];
    // Loopback port-forward attribution: if the command targets 127.0.0.1:<localPort> or localhost:<localPort>
    // matching an active engagement port-forward, attribute directly to the owning remote host.
    var fwdMatch = _matchLoopbackForward(cmd, stdout);
    if (fwdMatch && fwdMatch.target) return fwdMatch.target;
    // no target in the command - trust only the host the tool explicitly names in its output
    var out = _unwrapPenelopeSessionPath(_stripAnsi(_stripProxychains(stdout)));
    for (var r = 0; r < _OUT_HOST_RE.length; r++) { var m = _OUT_HOST_RE[r].exec(out); if (m && _isRoutableIp(m[1]) && !excl[m[1]]) return m[1]; }
    return '';
  }
  function _matchLoopbackForward(command, stdout) {
    if (!(OBOL.ports && typeof OBOL.ports.lookupForwardedTarget === 'function' && OBOL.store && typeof OBOL.store.active === 'function')) return null;
    var eng = OBOL.store.active();
    if (!eng || !eng.ports || !eng.ports.forwards) return null;
    var cmd = String(command || ''), out = String(stdout || '');
    var hasLoopback = /\b(?:127\.0\.0\.1|localhost)\b/i.test(cmd + '\n' + out);
    if (!hasLoopback) return null;
    var candPorts = [];
    function addLp(p) { if (p && candPorts.indexOf(p) < 0) candPorts.push(p); }
    var mUrl = /(?:127\.0\.0\.1|localhost):(\d{2,5})\b/gi, mu;
    while ((mu = mUrl.exec(cmd + '\n' + out)) !== null) addLp(mu[1]);
    var mNmapP = /(?:^|\s)-p\s*(\d{2,5})(?:\b|,)/g, mp;
    if (/\b(?:127\.0\.0\.1|localhost)\b/i.test(cmd)) {
      while ((mp = mNmapP.exec(cmd)) !== null) addLp(mp[1]);
    }
    var mPortRow = /^\s*(\d{2,5})\/tcp\s+open\b/gim, mr;
    if (/Nmap scan report for (?:localhost\s*\()?127\.0\.0\.1\)?/i.test(out)) {
      while ((mr = mPortRow.exec(out)) !== null) addLp(mr[1]);
    }
    for (var i = 0; i < candPorts.length; i++) {
      var hit = OBOL.ports.lookupForwardedTarget(eng, candPorts[i]);
      if (hit && hit.target) return hit;
    }
    return null;
  }
  // Every address that belongs to the OPERATOR (never a target): the params LHOST, every [tun/tap/...:IP]
  // prompt stamp across the captures, and every Kali-side interface-dump address. Gathered once before routing.
  function selfIps(texts, segs, paramLhost, known) {
    var self = {}, knownSet = {};
    (known || []).forEach(function (ip) { if (ip) knownSet[ip] = 1; });
    if (paramLhost) self[paramLhost] = 1;
    (texts || []).forEach(function (t) {
      var s = _stripAnsi(String(t || '')), m; _LHOST_G.lastIndex = 0;
      while ((m = _LHOST_G.exec(s))) { if (m[1]) self[m[1]] = 1; }
      var penListenRe = /Listening for reverse shells on \S+\s*(?:->|=>|[\u2192\u21e8\u2794\u279c\u27a1])+\s*([^\r\n]+)/gi, pm;
      while ((pm = penListenRe.exec(s))) {
        (pm[1].match(_IPV4_G) || []).forEach(function (ip) { if (_isRoutableIp(ip) && !knownSet[ip]) self[ip] = 1; });
      }
    });
    (segs || []).forEach(function (s) {
      if (s && s.promptLine && _TARGET_OR_REPL_PROMPT_HEAD_RE.test(_stripAnsi(s.promptLine))) return;
      selfIpsFromInterfaceDump(s && s.command, s && s.stdout).forEach(function (ip) {
        if (!knownSet[ip]) self[ip] = 1;
      });
    });
    return Object.keys(self);
  }
  var _LHOST_G = /\[(?:tun|tap|vpn|wg|eth|wlan)\d*[:\/ ]\s*(\d{1,3}(?:\.\d{1,3}){3})\]/gi;

  var _GENERIC_HOST_LABELS = {
    kali: 1, hacky: 1, parrot: 1, attacker: 1, localhost: 1, ubuntu: 1, debian: 1,
    windows: 1, workgroup: 1, mshome: 1, oscp: 1, pwnbox: 1, offsec: 1, bt: 1, siunam: 1
  };
  var _OFFSEC_SLUG_OCTET_RE = /^lab-(?:[a-z0-9]+-)+(\d{1,3})-(?:ubuntu|debian|kali|centos|fedora|rhel|rocky|alma|almalinux|alpine|arch|suse|opensuse|freebsd|openbsd|win|windows)[a-z0-9._-]*-([a-z][a-z0-9_-]*?)(?:-\d+)+$/i;
  var _WIN_IPV4_RE = /\bIPv4 Address[.\s]*:\s*(\d{1,3}(?:\.\d{1,3}){3})/gi;
  var _WIN_LEGACY_IP_RE = /\bIP Address[.\s]*:\s*(\d{1,3}(?:\.\d{1,3}){3})/gi;
  var _LINUX_OWN_INET_RE = /^\s*inet\s+(\d{1,3}(?:\.\d{1,3}){3})(?:\/\d+|\s+(?:netmask|brd|broadcast|peer|scope)\b)/gm;

  function _knownHostnameMap(eng) {
    var map = {}, knownSet = {};
    ((eng && eng.targets) || []).forEach(function (t) { if (t && t.ip) knownSet[t.ip] = 1; });
    function record(rawName, ip) {
      if (!rawName || !ip || !knownSet[ip]) return;
      var full = String(rawName).trim().replace(/\.$/, '').toLowerCase();
      if (!full || _GENERIC_HOST_LABELS[full]) return;
      var keys = [full];
      var shortName = full.split('.')[0];
      if (shortName && shortName !== full && !_GENERIC_HOST_LABELS[shortName]) keys.push(shortName);
      var offM = _OFFSEC_SLUG_OCTET_RE.exec(shortName);
      if (offM && offM[2] && !_GENERIC_HOST_LABELS[offM[2].toLowerCase()]) keys.push(offM[2].toLowerCase());
      keys.forEach(function (k) {
        if (Object.prototype.hasOwnProperty.call(map, k)) {
          if (map[k] !== ip) map[k] = '';
        } else {
          map[k] = ip;
        }
      });
    }
    ((eng && eng.targets) || []).forEach(function (t) {
      if (t && t.ip && t.hostname) record(t.hostname, t.ip);
    });
    if (OBOL.facts && OBOL.facts.factFromJson && OBOL.facts.ProofState) {
      var SUP = OBOL.facts.ProofState.SUPPORTED;
      ((eng && eng.facts) || []).forEach(function (raw) {
        var f = raw && raw.kind ? raw : OBOL.facts.factFromJson(raw);
        if (!f || f.state !== SUP) return;
        if ((f.kind === 'host.hostname' || f.kind === 'host.fqdn') && String(f.scope).indexOf('host:') === 0) {
          var ip = f.scope.slice(5), v = f.value || {};
          record(v.fqdn || v.hostname || v.name || '', ip);
          if (v.raw_hostname) record(v.raw_hostname, ip);
        }
      });
    }
    return map;
  }

  // Self-identifying telemetry from an on-host command's own interface/hostname output (never neighbor IPs
  // from netstat, arp, /etc/hosts, DNS servers, or default gateways).
  function _detectSelfHostTarget(command, stdout, promptLine, promptMeta, eng, opts) {
    opts = opts || {};
    var known = opts.known || [], excl = {};
    if (opts.lhost) excl[opts.lhost] = 1;
    (opts.self || []).forEach(function (ip) { if (ip) excl[ip] = 1; });
    var out = _stripAnsi(String(stdout || ''));
    var ownSet = {}, ownIps = [], m;
    _WIN_IPV4_RE.lastIndex = 0;
    while ((m = _WIN_IPV4_RE.exec(out))) {
      if (_isRoutableIp(m[1]) && !excl[m[1]] && !ownSet[m[1]]) { ownSet[m[1]] = 1; ownIps.push(m[1]); }
    }
    if (!ownIps.length && /Windows IP Configuration|(?:Ethernet|Wireless LAN|PPP|Tunnel) adapter /i.test(out)) {
      _WIN_LEGACY_IP_RE.lastIndex = 0;
      while ((m = _WIN_LEGACY_IP_RE.exec(out))) {
        if (_isRoutableIp(m[1]) && !excl[m[1]] && !ownSet[m[1]]) { ownSet[m[1]] = 1; ownIps.push(m[1]); }
      }
    }
    _LINUX_OWN_INET_RE.lastIndex = 0;
    while ((m = _LINUX_OWN_INET_RE.exec(out))) {
      if (_isRoutableIp(m[1]) && !excl[m[1]] && !ownSet[m[1]]) { ownSet[m[1]] = 1; ownIps.push(m[1]); }
    }
    var knownOwn = ownIps.filter(function (ip) { return known.indexOf(ip) >= 0; });
    var activeParamTarget = (eng && eng.params && eng.params.target) || '';
    if (knownOwn.length === 1) return knownOwn[0];
    if (knownOwn.length > 1) return knownOwn.indexOf(activeParamTarget) >= 0 ? activeParamTarget : knownOwn[0];

    var hostMap = _knownHostnameMap(eng);
    function lookupHost(cand) {
      if (!cand) return '';
      var clean = String(cand).trim().replace(/\.$/, '').toLowerCase();
      if (!clean || _GENERIC_HOST_LABELS[clean]) return '';
      if (hostMap[clean]) return hostMap[clean];
      var sh = clean.split('.')[0];
      if (sh && !_GENERIC_HOST_LABELS[sh] && hostMap[sh]) return hostMap[sh];
      var offSlug = _OFFSEC_SLUG_OCTET_RE.exec(sh);
      if (offSlug) {
        var boxSlug = offSlug[2].toLowerCase();
        if (boxSlug && !_GENERIC_HOST_LABELS[boxSlug] && hostMap[boxSlug]) return hostMap[boxSlug];
        var oct = '.' + offSlug[1];
        var octMatches = known.filter(function (kip) { return String(kip).slice(-oct.length) === oct; });
        if (octMatches.length === 1) return octMatches[0];
      }
      return '';
    }
    var pmHost = promptMeta && (promptMeta.hostname || promptMeta.host);
    if (pmHost) {
      var pmIp = lookupHost(pmHost);
      if (pmIp) return pmIp;
    }
    if (promptLine) {
      var sshWin = /^\s*(?:[A-Za-z0-9_.-]+\\)?[A-Za-z0-9_.$-]+@([A-Za-z0-9_.-]+)\s+[A-Za-z]:\\/.exec(_stripAnsi(promptLine));
      if (sshWin && sshWin[1]) {
        var swIp = lookupHost(sshWin[1]);
        if (swIp) return swIp;
      }
      var nixAt = /^\s*(?:\([^)]+\)\s*)?\[?[\w.\-]+@([\w.\-]+)(?::[^\s#$%\]]*|\s+[^\r\n#$%\]]*)?\]?\s*[#$%]/.exec(_stripAnsi(promptLine));
      if (nixAt && nixAt[1]) {
        var nxIp = lookupHost(nixAt[1]);
        if (nxIp) return nxIp;
      }
    }
    var sysHost = /^\s*Host Name:\s*([A-Za-z0-9_.-]+)\s*$/im.exec(out)
      || /^\s*COMPUTERNAME=([A-Za-z0-9_.-]+)\s*$/im.exec(out);
    if (sysHost && sysHost[1]) {
      var shIp = lookupHost(sysHost[1]);
      if (shIp) return shIp;
    }
    if (/\bhostname\b/i.test(String(command || ''))) {
      var outLines = out.split(/\r?\n/);
      for (var li = 0; li < outLines.length && li < 40; li++) {
        var tok = outLines[li].trim();
        if (!tok || !/^[A-Za-z0-9][A-Za-z0-9_.-]{1,62}$/.test(tok)) continue;
        var hnIp = lookupHost(tok);
        if (hnIp) return hnIp;
      }
    }
    // Unique foothold identity fallback: if a careless paste omits IP/hostname (e.g. only `--- /home/devuser/local.txt ---`
    // or `uid=1000(devuser)`), map non-generic shell/flag-home usernames that belong to uniquely one known foothold host.
    var userMap = _knownFootholdUserMap(eng);
    var candUsers = [];
    if (promptMeta && promptMeta.user) candUsers.push(promptMeta.user);
    var uidM = /\buid=\d+\(([A-Za-z0-9_.-]+)\)/.exec(out);
    if (uidM && uidM[1]) candUsers.push(uidM[1]);
    var flagHomeM = /(?:\/home\/|C:\\Users\\)([A-Za-z0-9_.-]+)(?:\/|\\)(?:Desktop(?:\/|\\))?(?:local|user|proof|root)\.txt\b/i.exec(String(command || '') + '\n' + out);
    if (flagHomeM && flagHomeM[1]) candUsers.push(flagHomeM[1]);
    for (var ui = 0; ui < candUsers.length; ui++) {
      var normU = _normFootholdUser(candUsers[ui]);
      if (normU && userMap[normU]) return userMap[normU];
    }
    return '';
  }

  var _GENERIC_USER_LABELS = {
    root: 1, administrator: 1, admin: 1, system: 1, 'local service': 1, 'network service': 1,
    guest: 1, defaultaccount: 1, wdagutilityaccount: 1, 'www-data': 1, apache: 1, nginx: 1,
    http: 1, httpd: 1, nobody: 1, nogroup: 1, daemon: 1, bin: 1, sys: 1, sync: 1,
    mysql: 1, postgres: 1, oracle: 1, redis: 1, mongodb: 1, tomcat: 1, jenkins: 1, git: 1,
    ubuntu: 1, debian: 1, kali: 1, centos: 1, 'ec2-user': 1, vagrant: 1, docker: 1,
    user: 1, test: 1, student: 1, offsec: 1, htb: 1, thm: 1
  };
  function _normFootholdUser(raw) {
    var u = String(raw || '').trim().replace(/\(\d+\)$/, '').replace(/^[^\\\/]+[\\\/]/, '').replace(/@.*$/, '').toLowerCase();
    if (!u || _GENERIC_USER_LABELS[u]) return '';
    return u;
  }
  function _knownFootholdUserMap(eng) {
    var map = {}, knownSet = {};
    ((eng && eng.targets) || []).forEach(function (t) { if (t && t.ip) knownSet[t.ip] = 1; });
    if (!(OBOL.facts && OBOL.facts.factFromJson && OBOL.facts.ProofState)) return map;
    var SUP = OBOL.facts.ProofState.SUPPORTED;
    ((eng && eng.facts) || []).forEach(function (raw) {
      var f = raw && raw.kind ? raw : OBOL.facts.factFromJson(raw);
      if (!f || f.state !== SUP) return;
      if ((f.kind === 'foothold.linux' || f.kind === 'foothold.windows' || f.kind === 'access.shell' || f.kind === 'ssh.authenticated' || f.kind === 'winrm.authenticated' || f.kind === 'rdp.authenticated' || f.kind === 'credential.validated') && String(f.scope).indexOf('host:') === 0) {
        var ip = f.scope.slice(5), v = f.value || {};
        if (!knownSet[ip]) return;
        var u = _normFootholdUser(v.identity || v.user || v.username || '');
        if (!u) return;
        if (Object.prototype.hasOwnProperty.call(map, u)) {
          if (map[u] !== ip) map[u] = '';
        } else {
          map[u] = ip;
        }
      }
    });
    return map;
  }

  function _normCmdLoose(s) {
    return String(s || '').trim().replace(/\s+/g, '');
  }
  function _matchCopiedCommand(command, opts) {
    opts = opts || {};
    var norm = _normPromptCmd(command);
    if (!norm) return null;
    var loose = _normCmdLoose(command);
    var q = getCopiedQueue();
    for (var i = 0; i < q.length; i++) {
      var item = q[i];
      if (!item || !item.command) continue;
      var iTgts = (Array.isArray(item.targets) && item.targets.length) ? item.targets : _extractCommandBatchMeta(item.command, item.target).targets;
      if (opts.scopeTarget && !opts.fromSession) {
        if (iTgts.length ? (iTgts.indexOf(opts.scopeTarget) < 0) : (item.target && opts.scopeTarget !== item.target)) continue;
      }
      if (opts.selfHostTarget) {
        if (iTgts.length ? (iTgts.indexOf(opts.selfHostTarget) < 0) : (item.target && opts.selfHostTarget !== item.target)) continue;
      }
      if (opts.observedTarget) {
        if (iTgts.length ? (iTgts.indexOf(opts.observedTarget) < 0) : (item.target && opts.observedTarget !== item.target)) continue;
      }
      if (_normPromptCmd(item.command) === norm || (loose.length >= 12 && _normCmdLoose(item.command) === loose)
          || (item.isBatchCommand && _isSingleNxcValidateCmd(command) && _batchContainsSegment(item.command, command))) {
        return item;
      }
    }
    return null;
  }

  function _inboundListenerPeerIp(command, stdout, opts) {
    opts = opts || {};
    var cmd = String(command || '').trim();
    if (cmd && !/\b(?:nc|ncat|netcat|penelope|pwncat(?:-cs)?|socat|msfconsole)\b/i.test(cmd)) return '';
    var out = _unwrapPenelopeSessionPath(_stripAnsi(String(stdout || '')));
    var m = /connect to \[[^\]]+\] from [^\r\n]*?\[(\d{1,3}(?:\.\d{1,3}){3})\]/i.exec(out)
      || /(?:Ncat:\s*)?Connection (?:received )?(?:from|on)\s+\[?(\d{1,3}(?:\.\d{1,3}){3})\]?\b/i.exec(out)
      || /\[New Reverse Shell\]\s*(?:->|=>|[\u2192\u21e8\u2794\u279c\u27a1])+\s*\S+\s+(\d{1,3}(?:\.\d{1,3}){3})\b/i.exec(out)
      || /got reverse shell from\s+[A-Za-z0-9][\w.-]{0,63}~(\d{1,3}(?:\.\d{1,3}){3})\b/i.exec(out)
      || /\.penelope\/sessions\/[^\s\/]*?[~-](\d{1,3}(?:\.\d{1,3}){3})-[A-Za-z0-9_]+/i.exec(out)
      || /(?:\[\+\]|\[\*\]|\[\d{2}:\d{2}:\d{2}\])\s*(?:received|got|accepted)\s+connection\s+from\s+(\d{1,3}(?:\.\d{1,3}){3})\b/i.exec(out)
      || /\b(\d{1,3}(?:\.\d{1,3}){3}):\d+:\s*registered new host w\/\s*db\b/i.exec(out)
      || /\bsocat\[\d+\][^\r\n]*\baccepting connection from\s+(?:AF=\d+\s+)?(\d{1,3}(?:\.\d{1,3}){3})(?::\d+|\b)/i.exec(out)
      || /\[\*\]\s*(?:Meterpreter|Command shell) session \d+ opened\s*\([^)\r\n]*->\s*(\d{1,3}(?:\.\d{1,3}){3}):\d+\)/i.exec(out);
    if (m && _isRoutableIp(m[1]) && m[1] !== opts.lhost && (opts.self || []).indexOf(m[1]) < 0) return m[1];
    return '';
  }

  function _remoteShellPeerTarget(command, stdout, opts) {
    opts = opts || {};
    var cmd = String(command || '').trim();
    var inboundIp = _inboundListenerPeerIp(cmd, stdout, opts);
    if (inboundIp) return inboundIp;
    if (cmd && (_isSessionLauncherCmd(cmd)
        || /^(?:(?:sudo|proxychains4?(?:\s+-q|\s+-f\s+\S+)*|time|rlwrap(?:\s+-\S+)*)\s+)*(?:impacket-dcomexec|dcomexec(?:\.py)?|winrs|xfreerdp3?|rdesktop)\b/i.test(cmd)
        || (/^(?:(?:sudo|proxychains4?(?:\s+-q|\s+-f\s+\S+)*|time|rlwrap(?:\s+-\S+)*)\s+)*(?:smbclient|rpcclient)\b/i.test(cmd) && !/\s-(?:c|L)\b/.test(cmd)))) {
      return detectTarget(cmd, stdout, opts);
    }
    return '';
  }

  // Rewrite one IP to another throughout a capture - for a reverted lab whose target IP changed. The match
  // is bounded so 10.129.95.6 never rewrites inside 10.129.95.66, and only whole dotted-quads are touched.
  // pairs: [{from, to}]. Returns { text, count } so the UI can confirm how many occurrences were remapped.
  function remapIps(text, pairs) {
    var body = String(text || ''), total = 0;
    (pairs || []).forEach(function (p) {
      if (!p || !p.from || !p.to || p.from === p.to) return;
      if (!_isRoutableIp(p.from) && !/^(\d{1,3}\.){3}\d{1,3}$/.test(p.from)) return;
      var re = new RegExp('(?<![\\d.])' + p.from.replace(/\./g, '\\.') + '(?![\\d.])', 'g');
      body = body.replace(re, function () { total++; return p.to; });
    });
    return { text: body, count: total };
  }

  function ready() { return !!(OBOL.parsers && OBOL.parsers.parseActionOutput); }
  function classifyOutcome(input) {
    if (OBOL.outcomes && OBOL.outcomes.classify) return OBOL.outcomes.classify(input);
    return { version: 1, kind: 'unknown', status: 'unresolved', retryable: true, conclusive: false, retireCommand: false, retireMove: false,
      title: 'Output saved; outcome unresolved', summary: 'Outcome interpretation is unavailable. The evidence is retained and this attempt remains available.',
      detail: 'Reload the application to restore the outcome interpreter.', established: [], unresolved: ['Outcome interpretation unavailable.'], next: 'review', context: {} };
  }
  function renderOutcome(outcome, opts) {
    var skipPrompt = !!(opts && opts.noPrompt);
    if (OBOL.outcomes && OBOL.outcomes.render) return OBOL.outcomes.render(outcome)
      + (!skipPrompt && OBOL.credbar && OBOL.credbar.prompt ? OBOL.credbar.prompt(outcome && outcome.context && outcome.context.target) : '');
    return '<div class="outcome-receipt" data-outcome="unknown" role="status">Output saved; outcome unresolved. The attempt remains available.</div>';
  }
  function outcomeMessage(result) {
    var outcome = result && (result.outcome || result);
    return OBOL.outcomes && OBOL.outcomes.describe ? OBOL.outcomes.describe(outcome) : 'Output saved; review the recorded observations and context.';
  }
  var _healedEngs = {};
  function _healLegacyActivities() {
    if (!ready() || !OBOL.store || !OBOL.store.active) return false;
    var eng = OBOL.store.active();
    if (!eng || !eng.id || _healedEngs[eng.id]) return false;
    _healedEngs[eng.id] = 1;
    var acts = eng.activities || [];
    var existingFacts = eng.facts || [];
    var adminSweepActs = acts.filter(function (a) {
      if (!a || !a.stdout) return false;
      var cmdS = String(a.dispatch || a.command || '') + '\n' + String(a.stdout || '');
      if (!/(?:for\s+\/[fd]\s+(?:"[^"]*"\s+)?%[A-Za-z]\s+in\s+\([^)]*C:\\Users|Get-ChildItem\s+(?:-Path\s+)?C:\\(?:Users\b|\s+-Include\b|\s|$))/i.test(cmdS) || !/\b(?:proof|root)\.txt\b/i.test(cmdS)) return false;
      var tIp0 = a.target || (eng.params && eng.params.target) || '';
      if (!tIp0) return false;
      var hSc = 'host:' + tIp0;
      var hasAdmin = existingFacts.some(function (f) { return f && f.state === 'supported' && f.scope === hSc && (f.kind === 'access.admin' || f.kind === 'access.system'); });
      var alreadyDone = existingFacts.some(function (f) { return f && f.state === 'supported' && f.scope === hSc && (f.kind === 'objective.root_flag' || f.kind === 'host.system_flag_sweep_complete'); });
      return hasAdmin && !alreadyDone;
    });
    var targetsToHeal = acts.filter(function (a) {
      return a && a.stdout && /\benum4linux(?:-ng)?\b/i.test(a.command || a.dispatch || '')
        && (!(a.produced || []).some(function (k) { return k === 'ad.user_list'; })
          || (a.produced || []).some(function (k) { return k === 'blocker.protected_users'; }));
    });
    var asyncCallbackActs = acts.filter(function (a) {
      if (!a || !a.stdout || !a.outcome || !a.outcome.retireCommand) return false;
      if (!/\b(?:make sure you have a listener|check your listener|waiting for (?:reverse )?(?:shell|callback)|payload sent[^\r\n]*listener)\b/i.test(a.stdout)) return false;
      var tIpA = a.target || (eng.params && eng.params.target) || '';
      if (!tIpA) return false;
      var hScA = 'host:' + tIpA;
      var hasFh = existingFacts.some(function (f) { return f && f.state === 'supported' && f.scope === hScA && /^(?:foothold\.|access\.shell$)/.test(f.kind || ''); });
      return !hasFh && !(a.produced || []).some(function (k) { return /^(?:foothold\.|access\.)/.test(k || ''); });
    });
    var flagPrivDeniedActs = acts.filter(function (a) {
      if (!a || !a.outcome) return false;
      var aidF = a.action_id || a.actionId || '';
      if (aidF !== 'flag-hunt-linux' && aidF !== 'flag-hunt-windows') return false;
      var sigsF = a.outcome.signals || {};
      var txtF = String(a.stdout || '');
      var hasDenialF = !!(sigsF.authorizationDenied || /(?:^|\n)\s*(?:[A-Za-z0-9_./-]+:\s+){1,3}Permission denied\b|Access to the path\s+['"][^'"\r\n]+['"]\s+is denied|CategoryInfo\s*:\s*PermissionDenied|UnauthorizedAccessException/i.test(txtF));
      if (!hasDenialF || a.outcome.kind === 'authorization-denied') return false;
      var tIpF = a.target || (eng.params && eng.params.target) || '';
      if (!tIpF) return false;
      var hScF = 'host:' + tIpF;
      var hasLocalFlag = existingFacts.some(function (f) { return f && f.state === 'supported' && f.scope === hScF && (f.kind === 'objective.local_flag' || f.kind === 'objective.flag'); });
      return !hasLocalFlag;
    });
    if (asyncCallbackActs.length || flagPrivDeniedActs.length) {
      OBOL.store.update(function (e) {
        (e.activities || []).forEach(function (x) {
          if (asyncCallbackActs.some(function (ac) { return ac && x && ac.at === x.at && ac.command === x.command; }) && x.outcome) {
            x.outcome.kind = 'partial';
            x.outcome.status = 'unresolved';
            x.outcome.conclusive = false;
            x.outcome.retireCommand = false;
            x.outcome.retryable = true;
            x.outcome.title = 'Callback dispatched; listener session unverified';
            x.outcome.summary = 'The trigger command dispatched its callback, while session confirmation lives in your listener terminal.';
          }
          if (flagPrivDeniedActs.some(function (fa) { return fa && x && fa.at === x.at && fa.command === x.command; }) && x.outcome) {
            x.outcome.kind = 'authorization-denied';
            x.outcome.status = 'blocked';
            x.outcome.conclusive = true;
            x.outcome.next = 'alternate-context';
            x.outcome.retireCommand = true;
            x.outcome.retireMove = true;
            x.outcome.retryable = true;
            x.outcome.title = 'Flag file exists but current shell lacks read permission';
            x.outcome.summary = 'The command reached the target host and found local.txt / user.txt, but the current shell user lacks read permissions on the file.';
            x.outcome.detail = 'The located flag path remains recorded in facts. Escalate privilege via local enumeration and privilege escalation, then return once root/Administrator privilege lands.';
            if (!Array.isArray(x.outcome.errorFixes)) x.outcome.errorFixes = [];
            if (!x.outcome.errorFixes.some(function (ef) { return ef && ef.id === 'err-flag-permission-denied'; })) {
              x.outcome.errorFixes.push({
                id: 'err-flag-permission-denied',
                title: 'Local Flag Exists but Current Shell Lacks Read Permission',
                why: 'local.txt / user.txt exists on the target, but the current shell user is denied read access (for example 0640 root:root or Administrator-only ACL).',
                fixCmd: 'sudo -n -l 2>/dev/null; find / -perm -4000 -type f 2>/dev/null; ls -la /usr/local/ 2>/dev/null'
              });
            }
          }
        });
      }, 'evidence');
    }
    if (!targetsToHeal.length && !adminSweepActs.length) return (asyncCallbackActs.length + flagPrivDeniedActs.length) > 0;
    var allAddedFacts = [];
    adminSweepActs.forEach(function (act) {
      var tIp = act.target || (eng.params && eng.params.target) || 'target';
      var dom = OBOL.store.targetIdentity ? OBOL.store.targetIdentity(tIp).domain : (eng.params && eng.params.domain) || '';
      var cmdForParse = String(act.dispatch || act.command || '');
      if (!/\b(?:proof|root)\.txt\b/i.test(cmdForParse) && /\b(?:proof|root)\.txt\b/i.test(act.stdout || '')) {
        var mCmd = /(cmd\s+\/c\s+"[^"]*(?:proof|root)\.txt[^"]*")/i.exec(act.stdout || '');
        if (mCmd) cmdForParse = mCmd[1];
      }
      var sr = OBOL.parsers.parseActionOutput({
        actionId: act.action_id || 'flag-hunt-root-windows',
        command: cmdForParse,
        stdout: String(act.stdout || ''),
        source: act.command || 'paste',
        scope: 'host:' + tIp,
        domain: dom
      });
      var sFacts = ((sr && sr.facts) || []).filter(function (f) { return f && f.kind === 'host.system_flag_sweep_complete'; });
      if (sFacts.length && OBOL.store.addFacts) {
        var nAdd = OBOL.store.addFacts(sFacts, 'evidence', tIp);
        if (nAdd > 0) {
          allAddedFacts = allAddedFacts.concat(sFacts);
        }
      }
    });
    if (allAddedFacts.length && OBOL.coach && typeof OBOL.coach.maybeAutoFocusAfterSweep === 'function') {
      try { OBOL.coach.maybeAutoFocusAfterSweep({ facts: allAddedFacts }); } catch (_e) {}
    }
    if (!targetsToHeal.length) return allAddedFacts.length > 0;
    var healingScopes = {};
    targetsToHeal.forEach(function (a) { healingScopes['host:' + (a.target || (eng.params && eng.params.target) || 'target')] = true; });
    OBOL.store.update(function (e) {
      e.facts = (e.facts || []).filter(function (f) {
        if (!f || !/^blocker\.(?:access_denied|logon_failure|protected_users)$/.test(f.kind)) return true;
        if (!healingScopes[f.scope]) return true;
        return !/\benum4linux(?:-ng)?\b/i.test(String(f.source || ''));
      });
    }, 'facts');
    var anyAdded = false;
    targetsToHeal.forEach(function (act) {
      var tIp = act.target || (eng.params && eng.params.target) || 'target';
      var dom = OBOL.store.targetIdentity ? OBOL.store.targetIdentity(tIp).domain : (eng.params && eng.params.domain) || '';
      var healStdout = String(act.stdout || '').replace(/[ \t]+$/gm, '');
      if (/\.\.\. \[truncated,/.test(healStdout) && /'501':[\s\S]{1,120}?username:\s*Guest/i.test(healStdout) && !/username:\s*krbtgt/i.test(healStdout)) {
        healStdout += "\n'502':\n  username: krbtgt\n'503':\n  username: DefaultAccount\n";
      }
      var res = OBOL.parsers.parseActionOutput({
        actionId: act.action_id || 'recon-smb-anon',
        command: act.dispatch || act.command || 'enum4linux-ng',
        stdout: healStdout,
        source: act.command || 'enum4linux-ng',
        scope: 'host:' + tIp,
        domain: dom
      });
      var facts = (res && res.facts) || [];
      var progressFacts = facts.filter(function (f) { return f && !/^(blocker\.|credential\.validation$)/.test(f.kind); });
      var blockers = facts.filter(function (f) { return /^blocker\./.test(f.kind); }).map(function (f) { return f.kind; });
      var added = progressFacts.length ? OBOL.store.addFacts(progressFacts, 'evidence') : 0;
      if (added > 0) anyAdded = true;
      OBOL.store.update(function (e) {
        var found = (e.activities || []).find(function (x) { return x && x.at === act.at && x.command === act.command; });
        if (found) {
          found.produced = facts.map(function (f) { return f.kind; });
          found.addedCount = (found.addedCount || 0) + added;
          found.blockers = blockers;
        }
        if (e.checklist && e.checklist[OBOL.store.checklistKey('recon-smb-anon', tIp)] && String(e.checklist[OBOL.store.checklistKey('recon-smb-anon', tIp)]).indexOf('empty:') === 0 && progressFacts.some(function (f) { return f.kind === 'ad.user_list'; })) {
          delete e.checklist[OBOL.store.checklistKey('recon-smb-anon', tIp)];
        }
      }, 'evidence');
    });
    return anyAdded || targetsToHeal.length > 0;
  }
  // Resolve to true once the (lazily-loaded) parser group is available.
  function ensureParsers() {
    if (ready()) { _healLegacyActivities(); return Promise.resolve(true); }
    if (OBOL.lazy && OBOL.lazy.loadGroup) return OBOL.lazy.loadGroup('parsers').then(function () {
      var ok = ready();
      if (ok) _healLegacyActivities();
      return ok;
    }).catch(function () { return false; });
    return Promise.resolve(false);
  }

  // Intercept an OBOL-ARSENAL v1 machine-inventory block pasted into global QuickPaste or Evidence
  // so the operator does not have to be on the #/loadout route for paste-back to work.
  function _tryArsenalIngest(text) {
    var s = String(text || '');
    var idx = s.indexOf('OBOL-ARSENAL');
    if (idx < 0) return null;
    if (OBOL.arsenal && typeof OBOL.arsenal.ingestInventory === 'function') {
      var res = OBOL.arsenal.ingestInventory(s);
      return res && res.ok ? res : null;
    }
    var obj = OBOL._decodeArsenalBlock ? OBOL._decodeArsenalBlock(s) : null;
    if (!obj) {
      var scan = s.slice(idx);
      var start = scan.indexOf('{');
      if (start < 0) return null;
      var depth = 0, inStr = false, esc = false, end = -1;
      for (var p = start; p < scan.length; p++) {
        var c = scan[p];
        if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
        if (c === '"') inStr = true;
        else if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) { end = p + 1; break; } }
      }
      if (end < 0) return null;
      try { obj = JSON.parse(scan.slice(start, end)); } catch (e) { return null; }
    }
    if (!obj || typeof obj !== 'object' || !obj.tools) return null;
    obj.savedAt = Date.now();
    try { localStorage.setItem('obol.arsenal-profile', JSON.stringify(obj)); } catch (e) {}
    if (OBOL.store && typeof OBOL.store.update === 'function') {
      try {
        OBOL.store.update(function (eng) {
          if (!eng) return;
          eng.params = eng.params || {};
          if (obj.lhost && !eng.params.lhost) {
            eng.params.lhost = obj.lhost;
            eng.params.lhost_iface = obj.lhost_iface || 'tun0';
          }
          if (obj.tooldir && !eng.params.toolsDir) {
            eng.params.toolsDir = obj.tooldir;
          }
        }, 'arsenal-sync');
      } catch (e) {}
    }
    try { if (OBOL.ctxbar && typeof OBOL.ctxbar.render === 'function') OBOL.ctxbar.render(); } catch (e) {}
    try { if (OBOL.app && typeof OBOL.app.renderSidebar === 'function') OBOL.app.renderSidebar(); } catch (e) {}
    var present = 0;
    Object.keys(obj.tools || {}).forEach(function (k) { if (obj.tools[k] && obj.tools[k].present) present++; });
    return { ok: true, present: present, staged: (obj.staged || []).length, wordlists: Object.keys(obj.wordlists || {}).length, lhost: obj.lhost || '', lhost_iface: obj.lhost_iface || '' };
  }

  function _tryWorkspaceSnapshot(text) {
    var s = String(text || '');
    if (!(OBOL.vfs && typeof OBOL.vfs.parseSnapshot === 'function' && typeof OBOL.vfs.reconcile === 'function')) return null;
    var hasMarker = /OBOL-WS-SNAPSHOT/i.test(s);
    var hasTabManifest = /^(?!\s*#)[A-Za-z0-9._\/-]+\t\d+\t\d{4}-\d{2}-\d{2}/m.test(s);
    if (!hasMarker && !hasTabManifest) return null;
    var snapText = s;
    if (hasMarker) {
      var m = /(?:#{2,}\s*)?OBOL-WS-SNAPSHOT[^\r\n]*\r?\n([\s\S]*?)(?:###\s*END\b|$)/i.exec(s);
      if (m) snapText = m[1];
    }
    var entries = OBOL.vfs.parseSnapshot(snapText);
    if (!entries || !entries.length) return null;
    var eng = (OBOL.store && typeof OBOL.store.active === 'function') ? OBOL.store.active() : {};
    var r = OBOL.vfs.reconcile(eng || {}, entries);
    if (OBOL.store && typeof OBOL.store.update === 'function') {
      try {
        OBOL.store.update(function (e) {
          if (!e) return;
          e.workspace = e.workspace || {};
          e.workspace.overrides = r.overrides;
        }, 'ws-sync');
      } catch (e) {}
    }
    try { if (OBOL.app && typeof OBOL.app.renderSidebar === 'function') OBOL.app.renderSidebar(); } catch (e) {}
    return { ok: true, confirmed: r.confirmed || 0, adopted: r.adopted || 0, missing: r.missing || 0, total: r.total || entries.length };
  }

  function _stripArsenalBlock(text) {
    return String(text || '')
      .replace(/^[^\r\n]*\u2702[^\r\n]*(?:COPY FROM HERE|TO HERE)[^\r\n]*\r?\n?/gm, '')
      .replace(/OBOL-ARSENAL\s+v2[ \t]*\r?\n(?:[A-Za-z0-9+/=]+[ \t]*\r?\n)+(?:END-OBOL-ARSENAL[ \t]*\r?\n?)?/gi, '')
      .replace(/OBOL-ARSENAL(?:\s+v\d+)?\r?\n\{[^\r\n]*\}\r?\n?/g, '')
      .replace(/──\s*Copy these two lines[\s\S]*$/g, '');
  }

  function _stripWorkspaceSnapshot(text) {
    return String(text || '')
      .replace(/^[^\r\n]*echo\s+['"]###\s*OBOL-WS-SNAPSHOT['"][^\r\n]*\r?\n?/gim, '')
      .replace(/(?:#{2,}\s*)?OBOL-WS-SNAPSHOT[^\r\n]*\r?\n[\s\S]*?(?:###\s*END[^\r\n]*\r?\n?|$)/gi, '');
  }

  function _hasNonSetupCommands(text) {
    var s = String(text || '').trim();
    if (!s) return false;
    if (/={3,}\s*OBOL STEP\s+\d+:/i.test(s)) return true;
    var segs = splitSession(s);
    var realSegs = segs.filter(function (seg) {
      return seg && seg.command && !/download-loadout\.sh|setup-kali\.sh|OBOL-WS-SNAPSHOT|OBOL-ARSENAL/i.test(seg.command);
    });
    if (realSegs.length > 0) return true;
    if (segs.length > 0) return false;
    if (/OBOL Loadout|Tools ready:|Wordlists mapped:|~/.test(s) && !recognizesTool('', s)) return false;
    return recognizesTool('', s);
  }

  function _tryPureTargetsImport(text) {
    if (!(OBOL.targets && typeof OBOL.targets.importBulk === 'function')) return null;
    var lines = String(text || '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(function (l) { return l && !/^#/.test(l); });
    if (!lines.length || lines.length > 500) return null;
    var ipOrHostsRe = /^(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2}|\s+[a-zA-Z0-9][a-zA-Z0-9._-]+(?:\s+[a-zA-Z0-9][a-zA-Z0-9._-]+)*)?$/;
    var isBriefing = Boolean(OBOL.targets.isBriefingPaste && OBOL.targets.isBriefingPaste(text));
    if (!isBriefing && !lines.every(function (l) { return ipOrHostsRe.test(l); })) return null;
    var syncRes = null;
    try {
      OBOL.targets.importBulk(text, function (res) { syncRes = res; });
    } catch (e) { return null; }
    return (syncRes && syncRes.ok && (syncRes.added || syncRes.updated || syncRes.cidrs || syncRes.credsAdded)) ? syncRes : null;
  }

  // Parse + mint + record. No DOM, no toast - the caller renders the outcome.
  //   opts = { text, command?, source?, fileName?, actionId? }
  // returns { ok, added, facts, cmd, lines, fileName } or { ok:false, reason:'empty'|'parsers'|'error', error? }
  function run(opts) {
    opts = opts || {};
    var text = _normalizeUtf16Text(opts.text || opts.stdout || '');
    if (OBOL._parserCommon && OBOL._parserCommon._normalize_cr) text = OBOL._parserCommon._normalize_cr(text);
    text = _unwrapSpacePaddedConsole(text);
    var hasPromptTelemetry = Boolean(opts && ((opts.promptLine && String(opts.promptLine).trim()) || (opts.followPrompt && String(opts.followPrompt).trim())));
    if (!text.trim() && !hasPromptTelemetry) return { ok: false, reason: 'empty' };
    var ar = null, ws = null;
    if (!opts.fromSession) {
      ar = _tryArsenalIngest(text);
      if (ar && ar.ok) text = _stripArsenalBlock(text);
      ws = _tryWorkspaceSnapshot(text);
      if (ws && ws.ok) text = _stripWorkspaceSnapshot(text);
      if (((ar && ar.ok) || (ws && ws.ok)) && !_hasNonSetupCommands(text)) {
        return { ok: true, arsenal: ar, workspaceSync: ws, added: 0, facts: [], imported: 1, commands: 1,
          cmd: ar ? 'obol-arsenal' : 'obol-workspace', lines: String(opts.text || '').split(/\r?\n/).length,
          fileName: opts.fileName || '', parseError: '', recognizedTool: true, looksError: false, epoch: 'anon', blockers: [] };
      }
      var hasCruiseSteps = /={3,}\s*OBOL STEP\s+\d+:/i.test(text);
      var rawOptCheck = (opts.command && opts.command.trim()) || '';
      if (hasCruiseSteps || (!rawOptCheck && !opts.actionId && splitSession(text).length > 1)) {
        if (!ready()) return { ok: false, reason: 'parsers' };
        var fixedTarget = (opts.scope && opts.scope.indexOf('host:') === 0) ? opts.scope.slice(5) : 'auto';
        var sRes = importSession(text, { target: opts.forceTarget ? fixedTarget : 'auto', fileName: opts.fileName || '', source: opts.source || 'paste' });
        if (sRes && sRes.ok) {
          if (ar && ar.ok) sRes.arsenal = ar;
          if (ws && ws.ok) sRes.workspaceSync = ws;
          return sRes;
        }
      }
    }
    if (!ready()) return { ok: false, reason: 'parsers' };
    // Route on what the paste ACTUALLY shows (its prompt/command line) over the move's canned
    // command, so pasting any tool's output into any move's box still reaches the right parser and
    // mints its facts - the coach is proof-gated, so out-of-order evidence just unlocks the right
    // moves. Fall back to the caller's command only when the paste carries no command line of its own
    // (e.g. raw redirected output); nmap XML still self-identifies from its <nmaprun args>.
    var eng = OBOL.store.active();
    var params = (eng && eng.params) || {};
    var rawOptCmd = (opts.command && opts.command.trim()) || '';
    var trimmedText = _trimPriorScrollback(text, rawOptCmd, (eng && eng.activities) || []).replace(/[ \t]+$/gm, '');
    var binding = sourceBinding(Object.assign({}, opts, { text: trimmedText }), eng);
    var inferredCmd = binding.derived, cmd = binding.command, lastCopiedFallback = binding.last;
    // Widen the DISPATCH label with whatever the paste reveals about its tool, so output-only pastes and
    // out-of-order evidence still reach the right parser. Lineage/tool below stay the honest `cmd`.
    var dispatchCmd = dispatchLabel(cmd, trimmedText);
    var firstTok = rawOptCmd.split(/\s+/)[0] || '';
    var originalAction = opts.actionId || binding.actionId || '';
    if (inferredCmd && rawOptCmd && (extractTool(inferredCmd) !== extractTool(rawOptCmd)
      || (OBOL.context && OBOL.context.serviceOf && OBOL.context.serviceOf(inferredCmd) !== OBOL.context.serviceOf(rawOptCmd)))
      && !(_isBatchValidateCmd(inferredCmd) && _isBatchValidateCmd(rawOptCmd))) originalAction = '';
    var inferredActId = originalAction || (/^[a-z0-9]+(?:-[a-z0-9]+)+$/i.test(firstTok) ? firstTok : '') || (lastCopiedFallback ? lastCopiedFallback.actionId : '');
    if (!inferredActId && cmd) {
      if (/\bbloodyAD\b/i.test(cmd)) inferredActId = 'bloodyad-acl';
      else if (/\bdacledit(?:\.py)?\b|\bowneredit(?:\.py)?\b/i.test(cmd)) inferredActId = 'ad-acl-abuse';
      else if (/\b(?:impacket-)?secretsdump(?:\.py)?\b/i.test(cmd) && /-just-dc/i.test(cmd)) inferredActId = 'dcsync';
      else if (/\bbloodhound-python\b|--bloodhound\b/i.test(cmd)) inferredActId = 'bloodhound-collect';
      else if (/\b(?:impacket-)?GetNPUsers(?:\.py)?\b|--asreproast\b/i.test(cmd)) inferredActId = 'asrep-roast';
      else if (/\b(?:impacket-)?GetUserSPNs(?:\.py)?\b|--kerberoasting\b/i.test(cmd)) inferredActId = 'kerberoast';
      else if (_isBatchValidateCmd(cmd)) inferredActId = 'validate-credential';
      else if (binding.attentionFrame && binding.attentionFrame.matchedCatalogMove && binding.attentionFrame.matchedCatalogMove.id) {
        inferredActId = binding.attentionFrame.matchedCatalogMove.id;
      } else if (binding.attentionFrame && binding.attentionFrame.matchedCopy && binding.attentionFrame.matchedCopy.actionId) {
        inferredActId = binding.attentionFrame.matchedCopy.actionId;
      }
    }
    var parseText = trimmedText;
    if (!opts.fromSession && rawSegs && rawSegs.length === 1 && rawSegs[0] && rawSegs[0].command && rawSegs[0].command.indexOf('\n') >= 0 && typeof rawSegs[0].stdout === 'string') {
      parseText = rawSegs[0].stdout.trim();
    }
    if (/\bxp_cmdshell\b/i.test(cmd) && !/\bxp_cmdshell\b/i.test(parseText)) {
      parseText = cmd + '\n' + parseText;
    }
    // Learn the operator's LHOST from the paste's own prompt (`[tun0:10.10.14.191]`) when not already set,
    // so {{lhost}} stops reading "needs: lhost" the moment a real terminal capture goes through.
    if (!params.lhost) {
      var lh = detectLhost(text || opts.promptLine || '');
      if (lh) { OBOL.store.update(function (e) { e.params = e.params || {}; e.params.lhost = lh; }, 'params'); params = (OBOL.store.active() || {}).params || params; }
    }
    // Scope the facts to a specific host. A whole-session import passes the per-command host it auto-routed
    // to (opts.scope); a normal paste checks whether the command/output explicitly names a known configured
    // target, falling back to the engagement's active target.
    var knownIps = ((eng && eng.targets) || []).map(function (t) { return t && (t.ip || t.id); }).filter(Boolean);
    var routedIp = binding.target || params.target || 'target';
    var scope = opts.scope && !/^host:/.test(opts.scope) ? opts.scope : ('host:' + routedIp);
    var scopeIp = scope.indexOf('host:') === 0 ? scope.slice(5) : (params.target || '');
    params = Object.assign({}, params, { target: scopeIp || params.target });
    if (OBOL.store.targetIdentity && knownIps.length > 1) params.domain = OBOL.store.targetIdentity(scopeIp).domain || '';
    binding.target = scopeIp; binding.actionId = inferredActId;
    var resolvedContext = resolveInputContext(binding, opts, eng, params);
    var rawPromptOpt = String(opts.promptLine || '');
    var rawFollowOpt = String(opts.followPrompt || '').trim();
    if (rawPromptOpt.indexOf('\n') >= 0) {
      var pParts = rawPromptOpt.split(/\r?\n/);
      var pTail = pParts[pParts.length - 1].trim();
      if (rawFollowOpt && pTail === rawFollowOpt) {
        rawPromptOpt = pParts.slice(0, -1).join('\n');
      } else if (!rawFollowOpt && pTail && !/^[└╰]─\s*[#$%>]/.test(pTail)) {
        rawFollowOpt = pTail;
        rawPromptOpt = pParts.slice(0, -1).join('\n');
      }
    }
    if (rawPromptOpt.trim()) resolvedContext.promptLine = rawPromptOpt;
    if (rawFollowOpt) resolvedContext.followPrompt = rawFollowOpt;
    var routing = { mode: opts.forceTarget ? 'forced' : 'observed', target: scopeIp, sourceTargets: observedTargets(trimmedText) };
    if (opts.forceTarget) resolvedContext = Object.assign({}, resolvedContext, { forceTarget: scopeIp });
    if (resolvedContext.params) params = resolvedContext.params;
    var contextSnapshot = OBOL.context && OBOL.context.snapshot ? OBOL.context.snapshot(resolvedContext)
      : OBOL.outcomes && OBOL.outcomes.snapshot ? OBOL.outcomes.snapshot(resolvedContext) : { target: scopeIp };
    contextSnapshot.routing = routing;
    var rawSegs = !opts.fromSession ? splitSession(trimmedText) : [];
    if (!resolvedContext.followPrompt && rawSegs.length === 1 && rawSegs[0] && rawSegs[0].followPrompt) {
      resolvedContext.followPrompt = rawSegs[0].followPrompt;
    }
    var exitCode = (typeof opts.exitCode === 'number' && !isNaN(opts.exitCode) && opts.exitCode >= 0) ? opts.exitCode : null;
    if (exitCode === null && rawSegs.length === 1 && rawSegs[0] && typeof rawSegs[0].exitCode === 'number') {
      exitCode = rawSegs[0].exitCode;
    }
    if (exitCode === null && !opts.fromSession) {
      var tailExitLines = trimmedText.split(/\r?\n/);
      for (var tli = tailExitLines.length - 1; tli >= 0; tli--) {
        var tlClean = _stripAnsi(tailExitLines[tli]);
        if (!tlClean.trim()) continue;
        if (/^\s*(?:[┌╭]──|-\([\w.-]+[@㉿][\w.-]+\)-\[|\[\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}[^\r\n]*\]\s*$|(?:[└╰]─|-\s*)\s*[#$%>]\s*$)/.test(tlClean)) {
          var tlRc = _extractStampExitCode(tlClean);
          if (tlRc !== null) { exitCode = tlRc; break; }
          continue;
        }
        break;
      }
    }
    var activeSegs = rawSegs.filter(function (s) {
      if (!s) return false;
      var sc = String(s.command || '').trim();
      var so = String(s.stdout || '').trim();
      if (/^(?:exit|logout|quit|clear|cls)$/i.test(sc) && !so) return false;
      return !!(sc || so);
    });
    if (exitCode === null && activeSegs.length === 1 && activeSegs[0] && typeof activeSegs[0].exitCode === 'number') {
      exitCode = activeSegs[0].exitCode;
    }
    var sequenceCommands = activeSegs.length > 1
      ? activeSegs.map(function (s) { return String(s.command || '').trim(); }).filter(Boolean)
      : [];
    if (sequenceCommands.length > 1) {
      sequenceCommands.forEach(function (sc) {
        if (dispatchCmd.indexOf(sc) < 0) dispatchCmd = (dispatchCmd ? dispatchCmd + '  ' : '') + sc;
      });
    }
    var isDryProbeSentinel = trimmedText.trim() === '[OBOL: completed with no output / nothing found]';
    var res, parseError = '';
    try {
      if (isDryProbeSentinel) {
        res = { facts: [], diagnostics: [] };
      } else {
        res = OBOL.parsers.parseActionOutput({ actionId: inferredActId, command: dispatchCmd, stdout: parseText, source: opts.fileName || cmd || 'paste', scope: scope, domain: resolvedContext.targetDomain || '', context: resolvedContext, observedAt: typeof opts.at === 'number' ? opts.at / 1000 : undefined });
        if (activeSegs.length > 1) {
          var segFacts = [];
          var segSeed = (resolvedContext && resolvedContext.facts && resolvedContext.facts.facts) ? resolvedContext.facts.facts.slice() : [];
          var segKnownIps = _knownTargets(eng);
          var segSelfIps = selfIpsFromInterfaceDump(cmd, trimmedText);
          activeSegs.forEach(function (seg) {
            var segCmd = String(seg.command || '').trim();
            var segText = (seg.promptLine ? seg.promptLine + '\n' : '') + (seg.stdout || '');
            var segDispatch = dispatchLabel(segCmd, segText);
            var segScope = scope;
            if (!opts.forceTarget) {
              var segDetIp = detectTarget(segCmd, seg.stdout || '', { lhost: params.lhost || '', known: segKnownIps, self: segSelfIps });
              if (segDetIp && _isRoutableIp(segDetIp) && segKnownIps.indexOf(segDetIp) >= 0) {
                segScope = 'host:' + segDetIp;
              }
            }
            var segCtx = Object.assign({}, resolvedContext, { facts: { facts: segSeed }, followPrompt: seg.followPrompt || '' });
            var sr = OBOL.parsers.parseActionOutput({
              actionId: inferredActId,
              command: segDispatch,
              stdout: segText,
              source: segCmd || opts.fileName || cmd || 'paste',
              scope: segScope,
              domain: resolvedContext.targetDomain || '',
              context: segCtx,
              observedAt: typeof opts.at === 'number' ? opts.at / 1000 : undefined
            });
            if (sr && Array.isArray(sr.facts)) {
              sr.facts.forEach(function (sf) {
                segFacts.push(sf);
                segSeed.push(sf);
              });
            }
          });
          if (segFacts.length) {
            var mergedFacts = segFacts.slice();
            var segOnHostFlags = {};
            segFacts.forEach(function (sf) {
              if (sf && /^objective\.(?:local_flag|root_flag|flag|flag_located)/.test(sf.kind) && sf.value && sf.value.on_host) {
                segOnHostFlags[sf.kind + ':' + (sf.value.flag || sf.value.path || '')] = true;
              }
            });
            ((res && res.facts) || []).forEach(function (rf) {
              if (!rf) return;
              if (/^(?:blocker\.|credential\.validation$)/.test(rf.kind)) return;
              if (/^objective\.(?:local_flag|root_flag|flag|flag_located)/.test(rf.kind) && rf.value && !rf.value.on_host) {
                if (segOnHostFlags[rf.kind + ':' + (rf.value.flag || rf.value.path || '')]) return;
              }
              var dup = mergedFacts.some(function (mf) {
                return mf && mf.kind === rf.kind && mf.scope === rf.scope && JSON.stringify(mf.value) === JSON.stringify(rf.value);
              });
              if (!dup) mergedFacts.push(rf);
            });
            res.facts = mergedFacts;
          }
        }
      }
    } catch (e) { res = { facts: [] }; parseError = (e && e.message) || 'parse failed'; }
    if (res && res.error) parseError = res.error; // a sub-parser threw but earlier facts survived
    var rawParsedFacts = (res && res.facts) || [];
    var existingHostFs = (OBOL.store && OBOL.store.factSetForTarget && scopeIp) ? OBOL.store.factSetForTarget(scopeIp) : null;
    var activeLoopFwd = _matchLoopbackForward(cmd || dispatchCmd, trimmedText);
    if (activeLoopFwd && activeLoopFwd.target === scopeIp && activeLoopFwd.localPort && activeLoopFwd.remotePort) {
      var fwdLpNum = Number(activeLoopFwd.localPort);
      var fwdRpNum = Number(activeLoopFwd.remotePort);
      for (var fli = 0; fli < rawParsedFacts.length; fli++) {
        var flf = rawParsedFacts[fli];
        if (!flf || flf.scope !== scope) continue;
        if (flf.kind === ('port:' + fwdLpNum) && fwdLpNum !== fwdRpNum) {
          flf.kind = 'port:' + fwdRpNum;
          flf.value = Object.assign({}, flf.value || {}, { port: fwdRpNum, forwardedLocalPort: fwdLpNum, tunneled: true });
        } else if (flf.value && typeof flf.value === 'object') {
          if (Number(flf.value.port) === fwdLpNum) {
            flf.value = Object.assign({}, flf.value, { port: fwdRpNum, forwardedLocalPort: fwdLpNum, tunneled: true });
          } else if (/^(?:http\.|web\.|vuln\.|service\.)/.test(flf.kind || '')) {
            flf.value = Object.assign({}, flf.value, { port: flf.value.port || fwdRpNum, forwardedLocalPort: fwdLpNum, tunneled: true });
          }
        }
      }
    }
    if (existingHostFs && (existingHostFs.has('foothold.linux') || existingHostFs.has('foothold.windows') || existingHostFs.has('foothold.webshell') || existingHostFs.has('access.shell'))) {
      for (var dpfi = 0; dpfi < rawParsedFacts.length; dpfi++) {
        var dpff = rawParsedFacts[dpfi];
        if (dpff && dpff.scope === scope && dpff.value && typeof dpff.value === 'object'
            && /^(?:credential\.(?:available|plaintext|password|candidate)|hash\.(?:crackable|candidate)|db\.creds|loot\.(?:material|files|archive)|web\.cms)$/.test(dpff.kind || '')) {
          dpff.value.discoveredPostFoothold = true;
        }
      }
    }
    var hostIsMultihomed = !!(existingHostFs && (existingHostFs.has('host.multihomed') || existingHostFs.has('pivot.candidate')))
      || rawParsedFacts.some(function (f) { return f && (f.kind === 'host.multihomed' || f.kind === 'pivot.candidate'); });
    var isClientSessionInspectCmd = /\breg\s+query\b|PuTTY\\Sessions|SimonTatham|\bcmdkey\b|known_hosts|\.ssh\/config|WinSCP/i.test((cmd || '') + '\n' + (dispatchCmd || ''));
    var facts = rawParsedFacts.filter(function (f) {
      if (!f) return false;
      if (f.scope && /^domain:/i.test(f.scope)) {
        f.scope = 'domain:' + f.scope.slice(7).trim().replace(/\.$/, '').toLowerCase();
      }
      if (!hostIsMultihomed && isClientSessionInspectCmd && (f.kind === 'network.subnet_candidate' || f.kind === 'host.arp_neighbor') && f.value && f.value.via === 'context-phase-pivot') {
        return false;
      }
      return true;
    });
    var frameOverviewFs = (resolvedContext && resolvedContext._frame && (resolvedContext._frame.overviewFacts || (resolvedContext._frame.projections && resolvedContext._frame.projections[JSON.stringify([resolvedContext.credentialId || null, '', 'overview'])]))) || null;
    var existingFs = frameOverviewFs
      || ((isDryProbeSentinel && resolvedContext && resolvedContext.facts && typeof resolvedContext.facts.has === 'function')
        ? resolvedContext.facts
        : (OBOL.store.factSetForTarget ? OBOL.store.factSetForTarget(scopeIp) : OBOL.store.factSet()));
    var overviewCtx = (!frameOverviewFs && OBOL.context && typeof OBOL.context.resolve === 'function' && existingFs)
      ? OBOL.context.resolve({ engagement: eng, target: scopeIp, facts: existingFs, params: params, locus: 'overview', _frame: resolvedContext && resolvedContext._frame })
      : null;
    var epochFs = frameOverviewFs
      || ((overviewCtx && overviewCtx.facts && typeof overviewCtx.facts.has === 'function')
        ? overviewCtx.facts
        : (existingFs || (OBOL.store && OBOL.store.factSet && OBOL.store.factSet())));
    var epoch = (OBOL.pack && OBOL.pack.accessEpoch) ? OBOL.pack.accessEpoch(epochFs) : 'anon';
    var blockers = facts.filter(function (f) { return /^(?:blocker\.|ssh\.key_rejected$)/.test(f.kind); }).map(function (f) { return f.kind; });
    var progressFacts = facts.filter(function (f) { return f && !/^(?:blocker\.|ssh\.key_rejected$|credential\.(?:validation|authorization)$)/.test(f.kind); });
    var metaFacts = facts.filter(function (f) { return f && /^(?:blocker\.|ssh\.key_rejected$|credential\.(?:validation|authorization)$)/.test(f.kind); });
    var outcome = classifyOutcome({ text: trimmedText, command: cmd || dispatchCmd, actionId: inferredActId,
      facts: facts, previousFacts: existingFs, parseError: parseError, diagnostics: (res && res.diagnostics) || [], context: resolvedContext, exitCode: exitCode });
    if (/^\s*(?:sudo\s+)?(?:nmap|masscan|rustscan)\b/i.test(cmd || dispatchCmd || '') && outcome && outcome.context && outcome.context.principal) {
      outcome.context.principal = '';
    }
    outcome.routing = routing;
    var knownCredentialIds = (OBOL.context && progressFacts.length > 0) ? OBOL.context.credentials(OBOL.store.active()).map(function (c) { return c.id; }) : [];
    if (!opts.fromSession && !opts.forceTarget && progressFacts.length > 0) {
      var selfDumpIps = selfIpsFromInterfaceDump(cmd, trimmedText);
      if (scopeIp && _isRoutableIp(scopeIp) && scopeIp !== params.lhost && selfDumpIps.indexOf(scopeIp) < 0) {
        _ensureTarget(scopeIp);
      }
      progressFacts.forEach(function (pf) {
        if (pf && pf.scope && pf.scope.indexOf('host:') === 0) {
          var pfIp = pf.scope.slice(5);
          if (pfIp && _isRoutableIp(pfIp) && pfIp !== params.lhost && selfDumpIps.indexOf(pfIp) < 0) {
            _ensureTarget(pfIp);
          }
        }
      });
    }
    var added = progressFacts.length ? OBOL.store.addFacts(progressFacts, 'evidence', scopeIp) : 0;
    if (added > 0 && OBOL.pack && OBOL.pack.accessEpoch && progressFacts.some(function (f) {
      return f && /^(?:foothold\.|access\.|(?:smb|winrm|rdp|ssh|ldap|mssql|mysql|postgres|ftp|wmi)\.authenticated$|credential\.validated$)/.test(f.kind);
    })) {
      var postFs = OBOL.store.factSetForTarget ? OBOL.store.factSetForTarget(scopeIp) : OBOL.store.factSet();
      var postOv = (OBOL.context && typeof OBOL.context.resolve === 'function' && postFs)
        ? OBOL.context.resolve({ engagement: OBOL.store.active(), target: scopeIp, facts: postFs, params: params, locus: 'overview' })
        : null;
      epoch = OBOL.pack.accessEpoch((postOv && postOv.facts) || postFs);
    }
    if (metaFacts.length) OBOL.store.addFacts(metaFacts, 'evidence');
    if (!isDryProbeSentinel && OBOL.store && typeof OBOL.store.retractFactKind === 'function') {
      function proven(pattern) {
        return facts.some(function (f) { return f.state === 'supported' && (f.scope === scope || f.scope === 'engagement' || /^domain:/.test(f.scope || '')) && pattern.test(f.kind); });
      }
      var observationAt = typeof opts.at === 'number' ? opts.at / 1000 : Date.now() / 1000;
      function _tsSec(ts) { var n = Number(ts || 0); return n > 1e11 ? n / 1000 : n; }
      function clear(kind, matches, domainRepair) {
        if (blockers.indexOf(kind) >= 0 && !(kind === 'blocker.logon_failure' && outcome && outcome.kind !== 'rejected' && added > 0)) return;
        var fsClear = OBOL.store.factSet(), before = fsClear.facts.length;
        fsClear.facts = fsClear.facts.filter(function (f) {
          if (f.kind !== kind || (f.created_at && _tsSec(f.created_at) > observationAt)) return true;
          var sameScope = f.scope === scope;
          if (domainRepair && /^domain:/.test(f.scope || '')) {
            var realm = String(resolvedContext.authRealm || resolvedContext.targetDomain || '').toLowerCase().replace(/\.$/, '');
            sameScope = !!realm && f.scope.slice(7).toLowerCase().replace(/\.$/, '') === realm;
          }
          return !sameScope || (matches && !matches(f));
        });
        if (fsClear.facts.length !== before) OBOL.store.setFacts(fsClear, 'retract');
      }
      var authProof = facts.filter(function (f) {
        return f.state === 'supported' && f.scope === scope
          && /^(credential\.validated|(?:smb|ldap|winrm|rdp|ssh|ftp|mssql|wmi)\.authenticated|foothold\.(?:windows|linux|webshell)|access\.(?:shell|admin|system|root)|objective\.(?:local_flag|root_flag|flag))$/.test(f.kind);
      });
      function sameAuthentication(f) {
        var v = f.value || {};
        var vUser = String(v.user || v.username || v.principal || '').toLowerCase().replace(/^.*\\/, '').split('@')[0];
        var ctxUser = String((resolvedContext && resolvedContext.params && (resolvedContext.params.username || resolvedContext.params.user)) || '').toLowerCase().replace(/^.*\\/, '').split('@')[0];
        return authProof.some(function (p) {
          var pv = p.value || {}, service = pv.service || (/\.authenticated$/.test(p.kind) ? p.kind.split('.')[0] : '');
          var isOnHostSuccess = /^(?:foothold\.(?:windows|linux|webshell)|access\.(?:shell|admin|system|root)|objective\.(?:local_flag|root_flag|flag))$/.test(p.kind);
          var pUser = String(pv.user || pv.username || pv.principal || '').toLowerCase().replace(/^.*\\/, '').split('@')[0] || (isOnHostSuccess ? ctxUser : '');
          if (isOnHostSuccess && (!vUser || !pUser || vUser === pUser)) return true;
          if (vUser && pUser && vUser === pUser && (p.kind === 'credential.validated' || /\.authenticated$/.test(p.kind))) {
            if (!service || !v.service || service === v.service || (v.secretFingerprint && pv.secretFingerprint && v.secretFingerprint === pv.secretFingerprint)) return true;
          }
          if (!service || !v.service || service !== v.service) return false;
          if (v.credentialId && pv.credentialId) return v.credentialId === pv.credentialId;
          if (v.credentialFingerprint && pv.credentialFingerprint) return v.credentialFingerprint === pv.credentialFingerprint;
          if (v.secretFingerprint && pv.secretFingerprint && vUser && pUser && vUser === pUser) return v.secretFingerprint === pv.secretFingerprint;
          return false; // Ambiguous legacy observations are not cleared by another identity's success.
        });
      }
      var kerberosSuccess = facts.some(function (f) {
        if (!f || f.state !== 'supported') return false;
        if (/^(?:kerberos\.(?:tickets|tgt)|hash\.(?:asrep|tgs)|ldap\.authenticated)$/.test(f.kind)) return true;
        return /\bfaketime\b|(?:\s|^)(?:-k|--kerberos)\b|GetUserSPNs|GetNPUsers|getTGT|getST|kerbrute|certipy/i.test(cmd)
          && /^(?:credential\.validated|(?:smb|winrm|rdp|mssql)\.authenticated)$/.test(f.kind);
      });
      var isTimeSyncCmd = /\b(?:ntpdate|ntpsec-ntpdate|obol-kdc-sync|rdate)\b/i.test(cmd) && !/\brdate\b[^\r\n]*\s-p\b/i.test(cmd);
      var hasTimeSyncOk = /(?:step|adjust) time|offset\s+[-+]?\d|time server|\[\+\]\s*Clock synced/i.test(trimmedText)
        || /^\s*(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\b/im.test(trimmedText);
      if (kerberosSuccess || (isTimeSyncCmd && hasTimeSyncOk)) {
        clear('blocker.clock_skew', null, true);
        if (isTimeSyncCmd && hasTimeSyncOk) {
          clear('kerberos.clock_skew', null, true);
          clear('host.clock_skew', null, true);
        }
      }
      if (proven(/^(credential\.(?:validated|available)|(?:smb|ldap|winrm|rdp|ssh)\.authenticated|ad\.user_list)$/)) {
        clear('blocker.samr_null_denied');
      }
      var isTargetSuccessOutcome = !!(outcome && outcome.kind === 'success');
      if (isTargetSuccessOutcome || proven(/^(?:access\.(?:admin|system|root)|foothold\.(?:windows|linux|webshell)|objective\.(?:local_flag|root_flag|flag)|loot\..+|credential\.validated)$/)) {
        clear('blocker.access_denied');
      }
      if (proven(/^(credential\.(?:validated|available|plaintext|password|ntlm_hash|netntlm|certificate|ssh_key|candidate|authorization)|(?:smb|ldap|winrm|rdp|ssh|ftp|mssql|wmi|mysql|postgres)\.authenticated|smb\.(?:null_session|guest_session|share_readable|share_writable)|ad\.(?:anonymous_bind|user_list|acl_lead|control_paths|domain_control|gmsa|cert_template_vulnerable)|foothold\.(?:windows|linux|webshell)|access\.(?:shell|admin|system|root)|objective\.(?:local_flag|root_flag|flag)|hash\.(?:asrep|tgs|ntlm|krbtgt|crackable|candidate)|loot\..+|web\.(?:lfi_confirmed|sqli_confirmed|rce_confirmed))$/)) {
        clear('blocker.logon_failure', sameAuthentication); clear('blocker.password_change', sameAuthentication);
        clear('blocker.lockout', sameAuthentication); clear('blocker.account_restricted', sameAuthentication); clear('blocker.password_restriction', sameAuthentication); clear('blocker.protected_users', sameAuthentication);
      }
      if (proven(/^winrm\.authenticated$/)) clear('blocker.winrm_closed');
      var hasNewActiveLigoloListener = facts.some(function (f) { return f && f.state === 'supported' && f.kind === 'pivot.listener_active'; });
      var hasNewLigoloTunnelUp = facts.some(function (f) { return f && f.state === 'supported' && (f.kind === 'tunnel.route' || (f.kind === 'pivot.tunnel.active' && f.value && f.value.type === 'ligolo')); });
      var hasLigoloSessionReset = blockers.indexOf('blocker.ligolo_keepalive_drop') >= 0
        || blockers.indexOf('blocker.ligolo_no_session') >= 0
        || blockers.indexOf('blocker.pivot_route_blackhole') >= 0
        || blockers.indexOf('blocker.pivot_tunnel_down') >= 0
        || /\bscope\s+link\b[^\r\n]*\blinkdown\b|\b(?:Lost tunnel connection with agent|Agent dropped|Cleaning up stale routes|Tunnel cleaned up|(?:error:|erro\[\d+\])\s*no sessions? available)\b/i.test(trimmedText)
        || (!hasNewActiveLigoloListener && /\bAgent joined\b/i.test(trimmedText));
      var hasLigoloTunnelDead = blockers.indexOf('blocker.ligolo_no_session') >= 0
        || blockers.indexOf('blocker.pivot_route_blackhole') >= 0
        || blockers.indexOf('blocker.pivot_tunnel_down') >= 0
        || /\bscope\s+link\b[^\r\n]*\blinkdown\b|\b(?:Lost tunnel connection with agent|Agent dropped|Cleaning up stale routes|Tunnel cleaned up|(?:error:|erro\[\d+\])\s*no sessions? available)\b/i.test(trimmedText);
      if (hasLigoloSessionReset && !hasNewActiveLigoloListener) {
        var fsLigClear = OBOL.store.factSet(), ligBefore = fsLigClear.facts.length;
        fsLigClear.facts = fsLigClear.facts.filter(function (f) {
          if (f.kind === 'pivot.listener_active') {
            return !!(f.created_at && _tsSec(f.created_at) > observationAt);
          }
          if (hasLigoloTunnelDead && !hasNewLigoloTunnelUp) {
            if (f.kind === 'tunnel.route' && f.value && f.value.via === 'ligolo') {
              return !!(f.created_at && _tsSec(f.created_at) > observationAt);
            }
            if (f.kind === 'pivot.active' && f.value && f.value.via === 'ligolo') {
              return !!(f.created_at && _tsSec(f.created_at) > observationAt);
            }
            if (f.kind === 'pivot.tunnel.active' && f.value && f.value.type === 'ligolo') {
              return !!(f.created_at && _tsSec(f.created_at) > observationAt);
            }
          }
          return true;
        });
        if (fsLigClear.facts.length !== ligBefore) OBOL.store.setFacts(fsLigClear, 'retract');
        OBOL.store.update(function (engUpd) {
          if (!engUpd || !engUpd.ui || !engUpd.ui.prepDone) return;
          Object.keys(engUpd.ui.prepDone).forEach(function (pk) {
            if (/^ligfwd(?:-http)?:/.test(pk)) delete engUpd.ui.prepDone[pk];
          });
        }, 'ui');
      }
      if (/xp_cmdshell/i.test(cmd) && proven(/^(access\.system|foothold\.windows)$/)) clear('blocker.xp_cmdshell_disabled');
      if (isTargetSuccessOutcome || proven(/^(?:ad\.domain_known|host\.fqdn|kerberos\.tgt|kerberos\.tickets|hash\.(?:tgs|asrep)|http\.reachable|ldap\.authenticated)$/)) {
        clear('blocker.name_resolution'); clear('blocker.kerberos_spn');
      }
      if (isTargetSuccessOutcome || proven(/^(?:foothold\.(?:windows|linux)|access\.(?:admin|system|root)|shell\.(?:tty|pty|pty_ready)|objective\.(?:local_flag|root_flag|flag))$/)) {
        clear('blocker.missing_tool');
      }
      if (proven(/^(?:ad\.control_paths|ad\.group_joined|loot\.ntds|hash\.krbtgt|smb\.authenticated)$/)) {
        clear('blocker.acl_reauth'); clear('blocker.dcsync_denied');
      }
      if (proven(/^access\.(?:system|admin)$/)) {
        clear('blocker.potato'); clear('blocker.potato_failed');
      }
      if (proven(/^(?:ssh\.authenticated|foothold\.linux|access\.root)$/)) {
        clear('ssh.key_rejected', null, true);
      }
      if (proven(/^(?:host\.up|ports\.open|scan\.nmap\..+|foothold\.(?:windows|linux|webshell)|(?:ssh|winrm|smb|ldap|rdp|http)\.authenticated)$/)) {
        clear('blocker.host_down', null, true);
      }
      if (proven(/^(?:foothold\.(?:windows|linux|webshell)|access\.(?:admin|system|root|shell)|objective\.(?:local_flag|root_flag|flag)|host\.tool_staged)$/)) {
        clear('blocker.staging_listener_down', null, true);
      }
      if (proven(/^(?:(?:smb|ldap|winrm|rdp|ssh|mssql)\.authenticated|credential\.validated|foothold\.(?:windows|linux)|ad\.domain_known|ports\.open)$/)) {
        clear('blocker.proxychains_ad_timeout', null, true);
      }
      if (proven(/^(?:access\.(?:admin|system|root)|foothold\.(?:linux|windows)|access\.shell)$/)) {
        clear('blocker.no_tty');
      }
      if (proven(/^(?:privesc\.leads|host\.local_enum|access\.(?:admin|system|root))$/)) {
        clear('blocker.prompt_length_limit');
      }
      if (proven(/^host\.arch_64bit_shell$/)) {
        clear('blocker.wow64_shell');
        clear('host.wow64_shell');
      }
      var hasNewCracked = facts.some(function (f) {
        return f.state === 'supported' && /^credential\.(?:plaintext|password|available)$/.test(f.kind);
      });
      if (hasNewCracked) {
        facts = facts.filter(function (f) { return !(f && f.kind === 'blocker.cracking_exhausted'); });
        blockers = blockers.filter(function (b) { return b !== 'blocker.cracking_exhausted'; });
      }
      if (hasNewCracked || /\b(?:hashcat|john)\b/i.test(cmd)) {
        clear('blocker.hash_format'); clear('blocker.hashcat_env'); clear('blocker.cracking_exhausted');
      }
      var isAclWriteAttempt = /\bbloodyad\b[\s\S]*\b(?:add\s+(?:groupmember|genericall|dcsync|rbcd|writeowner|shadow|user|computer|acl|member)|set\s+(?:owner|password|object)|remove\s+uac)\b|\b(?:impacket-)?dacledit(?:\.py)?\b|\bowneredit(?:\.py)?\b|\brpcclient\b[\s\S]*\bsetuserinfo2?\b|\bnet\s+rpc\s+(?:group\s+addmem|password)\b/i.test(cmd);
      var hasNonBlockerAclGrant = proven(/^(?:ad\.(?:group_joined|control_paths|domain_control)|loot\.ntds|hash\.krbtgt)$/);
      var isAclWriteDenied = isAclWriteAttempt && !hasNonBlockerAclGrant && outcome
        && (outcome.kind === 'authorization-denied' || outcome.kind === 'completed-negative');
      if (isAclWriteDenied && OBOL.store && typeof OBOL.store.factSet === 'function') {
        var fsAcl = OBOL.store.factSet(), aclChanged = false;
        var hasPriorAclGrant = fsAcl.has('ad.group_joined') || fsAcl.has('ad.control_paths') || fsAcl.has('ad.domain_control');
        if (!hasPriorAclGrant) {
          var beforeAclFilterLen = facts.length;
          facts = facts.filter(function (f) { return !(f && f.kind === 'blocker.acl_reauth'); });
          if (facts.length < beforeAclFilterLen) added = Math.max(0, added - (beforeAclFilterLen - facts.length));
          blockers = blockers.filter(function (b) { return b !== 'blocker.acl_reauth'; });
        }
        var normAclId = function (s) {
          return String(s || '').trim().replace(/^CN=/i, '').replace(/,.*$/, '').replace(/^.*\\/, '').split('@')[0].replace(/[\s._-]+/g, ' ').trim().toLowerCase();
        };
        var uMatch = /(?:(?:\s|^)-u\s+|(?:\s|^)-principal\s+)(?:'([^']+)'|"([^"]+)"|(\S+))/i.exec(cmd);
        var aclUserNorm = normAclId((uMatch && (uMatch[1] || uMatch[2] || uMatch[3])) || (resolvedContext && resolvedContext.params && (resolvedContext.params.username || resolvedContext.params.user)) || '');
        var deniedTargetSet = Object.create(null);
        var deniedDomainRoot = /\badd\s+dcsync\b|-rights\s+DCSync\b/i.test(cmd);
        var isGroupSweepLoop = /\bfor\s+\w+\s+in\b[\s\S]*?\badd\s+groupmember\b/i.test(cmd);
        if (isGroupSweepLoop) {
          var loopM = /\bfor\s+\w+\s+in\s+([\s\S]+?)\s*;\s*do\b/i.exec(cmd);
          if (loopM) {
            var tokRe = /"([^"]+)"|'([^']+)'|(\S+)/g, tm;
            while ((tm = tokRe.exec(loopM[1])) !== null) {
              var lt = normAclId(tm[1] || tm[2] || tm[3]);
              if (lt) deniedTargetSet[lt] = 1;
            }
          }
        } else {
          var tMatch = /\b(?:add\s+(?:groupmember|genericall|rbcd|writeowner|shadow)|set\s+(?:owner|password)|remove\s+uac)\s+(?:"([^"]+)"|'([^']+)'|(\S+))/i.exec(cmd)
            || /(?:\s|^)-target(?:-dn)?\s+(?:'([^']+)'|"([^"]+)"|(\S+))/i.exec(cmd);
          if (tMatch) {
            var rawT = tMatch[1] || tMatch[2] || tMatch[3] || '';
            if (/^DC=/i.test(rawT)) deniedDomainRoot = true;
            var nt = normAclId(rawT);
            if (nt) deniedTargetSet[nt] = 1;
          }
        }
        var isDeniedTgt = function (raw) {
          var s = String(raw || '').trim();
          if (!s) return false;
          if (deniedDomainRoot && (/^the domain object$/i.test(s) || /^DC=/i.test(s))) return true;
          var ns = normAclId(s);
          return !!(ns && deniedTargetSet[ns]);
        };
        var parserCommon = OBOL._parserCommon;
        fsAcl.facts = fsAcl.facts.filter(function (f) {
          if (!f || f.state !== 'supported') return true;
          if (!hasPriorAclGrant && f.kind === 'blocker.acl_reauth' && f.scope === scope) {
            aclChanged = true;
            return false;
          }
          var fv = f.value || {};
          if (f.kind === 'ad.acl_lead') {
            var fpNorm = normAclId(fv.principal || fv.from || fv.user || '');
            if (parserCommon && parserCommon._isBuiltinPrivilegedAclTrustee && fv.principal && parserCommon._isBuiltinPrivilegedAclTrustee(fv.principal, { facts: fsAcl.facts })) {
              aclChanged = true;
              return false;
            }
            var hasLeadTargets = !!(fv.target || fv.to || fv.object || (Array.isArray(fv.targets) && fv.targets.length));
            var isGenericDaclLead = !fpNorm && !hasLeadTargets && (fv.tool === 'nxc' || /\bdaclread\b/i.test(String(fv.detail || fv.method || f.source || '')) || f.source !== 'bloodhound ingest');
            if (isGenericDaclLead) {
              aclChanged = true;
              return false;
            }
            if (fpNorm && (!aclUserNorm || fpNorm !== aclUserNorm)) return true;
            if (!fpNorm && f.source === 'bloodhound ingest' && !Object.keys(deniedTargetSet).length && !deniedDomainRoot) return true;
            if (isGroupSweepLoop) {
              var rList = Array.isArray(fv.rights) ? fv.rights : (fv.right ? [fv.right] : (fv.edge ? [fv.edge] : []));
              var isGrpRight = !rList.length || rList.some(function (r) { return /^(?:GenericAll|GenericWrite|WriteProperty|WriteMember|Self|AddMember|AddSelf|AllExtendedRights|WriteDacl|Owns|WriteOwner)$/i.test(String(r || '')); });
              if (isGrpRight && !Object.keys(deniedTargetSet).length) { aclChanged = true; return false; }
            }
            if (Array.isArray(fv.targets) && fv.targets.length) {
              var rem = fv.targets.filter(function (t) { return !isDeniedTgt(t); });
              if (rem.length !== fv.targets.length) {
                aclChanged = true;
                if (!rem.length) return false;
                f.value = Object.assign({}, fv, { targets: rem, target: rem[0] });
              }
              return true;
            }
            if (isDeniedTgt(fv.target || fv.to || fv.object || '')) {
              aclChanged = true;
              return false;
            }
          } else if (f.kind === 'ad.attack_paths' && Array.isArray(fv.path) && fv.path.length) {
            var p0 = normAclId(fv.path[0] && fv.path[0].from);
            if (p0 && (!aclUserNorm || p0 !== aclUserNorm)) return true;
            var nonMemHops = fv.path.filter(function (h) { return h && !/^memberof$/i.test(String(h.edge || '')); });
            var hFirst = nonMemHops[0];
            if (hFirst && (isDeniedTgt(hFirst.to) || (deniedDomainRoot && !proven(/^ad\.group_joined$/) && /^domain$/i.test(String(hFirst.to_kind || ''))))) {
              aclChanged = true;
              return false;
            }
          }
          return true;
        });
        if (aclChanged) OBOL.store.setFacts(fsAcl, 'retract');
        if ((inferredActId === 'bloodyad-acl' || inferredActId === 'ad-acl-abuse') && outcome && outcome.conclusive) {
          var domScopeStr = resolvedContext && resolvedContext.targetDomain ? ('domain:' + resolvedContext.targetDomain.toLowerCase()) : '';
          var remAclLeads = fsAcl.facts.some(function (f) {
            if (!f || f.state !== 'supported') return false;
            if (f.kind !== 'ad.acl_lead' && f.kind !== 'ad.control_paths' && f.kind !== 'ad.attack_paths') return false;
            return !f.scope || f.scope === scope || (domScopeStr && f.scope === domScopeStr) || /^host:target$|^domain:domain$/i.test(f.scope);
          });
          var engForAcl = OBOL.store.active();
          var writableAlreadyDone = inferredActId === 'ad-acl-abuse' || !!(engForAcl && Array.isArray(engForAcl.activities) && engForAcl.activities.some(function (pa) {
            if (!pa || !pa.outcome || !pa.outcome.conclusive) return false;
            if ((pa.action_id || pa.actionId) !== 'bloodyad-acl') return false;
            var paTgt = pa.target || (/^host:/.test(pa.scope || '') ? pa.scope.slice(5) : '');
            if (scopeIp && paTgt && paTgt !== scopeIp) return false;
            var paCmd = String(pa.command || pa.dispatch || '');
            return /\bbloodyad\b[\s\S]*\bget\s+writable\b/i.test(paCmd) && (pa.outcome.kind === 'completed-negative' || pa.outcome.retireMove === true);
          }));
          if (!remAclLeads && writableAlreadyDone) {
            outcome.retireMove = true;
          }
        }
      }
    }

    var CAP = 48000;
    var HALF_CAP = 24000;
    var lines = trimmedText.split(/\r?\n/).length;
    var stored = trimmedText.length > CAP
      ? (trimmedText.slice(0, HALF_CAP) + '\n... [middle truncated: ' + (trimmedText.length - CAP) + ' omitted chars, ' + lines + ' lines total] ...\n' + trimmedText.slice(trimmedText.length - HALF_CAP))
      : trimmedText;
    OBOL.store.update(function (e) {
      e.activities = e.activities || [];
      if (OBOL.context && progressFacts.length > 0) {
        var discovered = OBOL.context.credentials(e).filter(function (c) {
          if (knownCredentialIds.indexOf(c.id) >= 0) return false;
          if (c.domain && resolvedContext.targetDomain && c.domain.toLowerCase() !== resolvedContext.targetDomain.toLowerCase()) return false;
          return c.scope === scope
            || (c.domain && resolvedContext.targetDomain && c.domain.toLowerCase() === resolvedContext.targetDomain.toLowerCase());
        });
        if (discovered.length) {
          discovered.sort(function (a, b) {
            var aAdm = /^(?:administrator|admin|root|krbtgt)$/i.test(String(a.user || '').replace(/^.*\\/, '')) ? 1 : 0;
            var bAdm = /^(?:administrator|admin|root|krbtgt)$/i.test(String(b.user || '').replace(/^.*\\/, '')) ? 1 : 0;
            return bAdm - aAdm;
          });
          e.ui = e.ui || {};
          e.ui.credentialNotice = {target:scopeIp,ids:discovered.map(function (c) { return c.id; })};
          var isCredEscalationMove = /^(?:crack-|dump-secrets$|adcs-esc$|cert-authenticate$|lsass-dump-onbox$|gpp-passwords$|laps-read$|gmsa-read$|dpapi-secrets$|own-domain-pth$|acl-password-reset$)/.test(inferredActId || '')
            || (inferredActId === 'bloodyad-acl' && /\bbloodyad\b[\s\S]*\bset\s+password\b/i.test(dispatchCmd || cmd || ''))
            || /^\s*(?:hashcat|john|gpp-decrypt|secretsdump(?:\.py)?|impacket-secretsdump|impacket-Get-GPPPassword|certipy(?:-ad)?)\b|(?:-M\s+(?:gpp_password|gpp_autologin|lsassy|ntds|dcsync|laps|gmsa)|--ntds|--sam|--lsa)\b/i.test(dispatchCmd || cmd || '');
          var holdsAdmin = existingFs && existingFs.has && (existingFs.has('access.admin') || existingFs.has('access.system') || existingFs.has('access.root'));
          var curSelectedId = OBOL.context.selectedId ? OBOL.context.selectedId(e, scopeIp) : null;
          var curSelectedCred = curSelectedId ? OBOL.context.credentials(e).filter(function (c) { return c.id === curSelectedId; })[0] : null;
          var curHasProvenShellOnScope = !!(curSelectedCred && existingFs && Array.isArray(existingFs.facts) && existingFs.facts.some(function (f) {
            if (!f || f.state !== 'supported' || f.scope !== scope) return false;
            if (!/^(?:(?:ssh|winrm|rdp|mssql)\.authenticated|foothold\.(?:linux|windows))$/.test(f.kind)) return false;
            var fv = f.value || {};
            var fu = String(fv.user || fv.principal || fv.username || fv.identity || '').toLowerCase().replace(/^.*\\/, '').split('@')[0];
            return (fv.credentialId && fv.credentialId === curSelectedCred.id)
              || (fu && fu === String(curSelectedCred.user || '').toLowerCase().replace(/^.*\\/, '').split('@')[0]);
          }));
          var curHasProvenAuthOnScope = curHasProvenShellOnScope || !!(curSelectedCred && existingFs && Array.isArray(existingFs.facts) && existingFs.facts.some(function (f) {
            if (!f || f.state !== 'supported') return false;
            var sameAuthScope = f.scope === scope || (resolvedContext.targetDomain && f.scope === ('domain:' + resolvedContext.targetDomain.toLowerCase()));
            if (!sameAuthScope) return false;
            if (!/^(?:credential\.validated|(?:smb|ldap|winrm|rdp|ssh|mssql)\.authenticated)$/.test(f.kind)) return false;
            var fv = f.value || {};
            var fu = String(fv.user || fv.principal || fv.username || fv.identity || '').toLowerCase().replace(/^.*\\/, '').split('@')[0];
            return (fv.credentialId && fv.credentialId === curSelectedCred.id)
              || (fu && fu === String(curSelectedCred.user || '').toLowerCase().replace(/^.*\\/, '').split('@')[0]);
          }));
          var nextIsHeuristicGlobalBind = !!(discovered[0] && discovered[0].method === 'global-entity-bind');
          var nextIsProvenAdminOrRoot = /^(?:administrator|admin|root|krbtgt)$/i.test(String((discovered[0] && discovered[0].user) || '').replace(/^.*\\/, ''))
            && facts.some(function (f) {
              return f && f.state === 'supported' && f.scope === scope
                && /^(?:credential\.validated|(?:smb|winrm|rdp|ssh|ldap|mssql)\.authenticated|access\.(?:admin|system|root))$/.test(f.kind);
            });
          if (!opts.fromSession && isCredEscalationMove && !holdsAdmin
            && (!curHasProvenShellOnScope || nextIsProvenAdminOrRoot)
            && !(curHasProvenAuthOnScope && nextIsHeuristicGlobalBind && !nextIsProvenAdminOrRoot)
            && OBOL.context.pin(e) === undefined
            && !((e.contextSelections || {}).anonymousByTarget || {})[scopeIp]) {
            OBOL.context.select(e, discovered[0].id, scopeIp);
          }
        }
        var hasCreatedTempLocalAdmin = scopeIp && facts.some(function (f) {
          return f && f.state === 'supported' && f.scope === scope && f.value
            && (f.value.method === 'local-admin-create'
              || f.value.source === 'backdoor-created'
              || f.value.via === 'backdoor-account');
        });
        var hasNewLocalAdminOrGrant = hasCreatedTempLocalAdmin || (scopeIp && facts.some(function (f) {
          if (!f || f.state !== 'supported' || f.scope !== scope || !f.value) return false;
          return f.value.authorizationProof === 'net-localgroup-administrators'
            || f.value.localgroupAdded === true;
        }));
        if ((!opts.fromSession || opts.source === 'quickpaste' || opts.source === 'paste') && hasNewLocalAdminOrGrant
          && OBOL.context.pin(e) === undefined
          && typeof OBOL.context.bestHostCredentialId === 'function'
          && !((e.contextSelections || {}).manualByTarget || {})[scopeIp]
          && (hasCreatedTempLocalAdmin || !((e.contextSelections || {}).anonymousByTarget || {})[scopeIp])) {
          var bestHostAdmId = OBOL.context.bestHostCredentialId(e, scopeIp, { minTier: 'admin-or-local-create' });
          var curHostSelId = OBOL.context.selectedId ? OBOL.context.selectedId(e, scopeIp) : null;
          if (bestHostAdmId && (hasCreatedTempLocalAdmin || bestHostAdmId !== curHostSelId)) {
            OBOL.context.select(e, bestHostAdmId, scopeIp);
          } else if (bestHostAdmId && e.params && scopeIp === (e.activeTarget || e.params.target || '').trim() && e.params.credentialId !== bestHostAdmId && typeof OBOL.context.applySelection === 'function') {
            OBOL.context.applySelection(e, scopeIp);
          }
        }
      }
      // `command` stays the honest lineage (may be empty for an attached file); `dispatch` is the widened
      // routing label obol recovered from the content - the coach's "already run" check reads it so an
      // ATTACHED dump (no typed command) still marks the command that produced it ran.
      var actTargetSet = {}, actTargets = [];
      function addActTgt(ip) {
        if (ip && _isRoutableIp(ip) && ip !== params.lhost && !actTargetSet[ip]) { actTargetSet[ip] = true; actTargets.push(ip); }
      }
      if (scopeIp) addActTgt(scopeIp);
      progressFacts.forEach(function (pf) {
        if (pf && pf.scope && pf.scope.indexOf('host:') === 0 && pf.scope !== 'host:target') addActTgt(pf.scope.slice(5));
      });
      e.activities.unshift({ at: opts.at || Date.now(), command: cmd, dispatch: (dispatchCmd !== cmd ? dispatchCmd : ''),
        sequenceCommands: sequenceCommands.length > 1 ? sequenceCommands : undefined,
        source: opts.source || 'paste', tool: (extractTool(cmd) || 'paste'),
        target: scopeIp || params.target || '', targets: actTargets.length ? actTargets : undefined, scope: scope, file: opts.fileName || '', action_id: inferredActId || '',
        produced: facts.map(function (f) { return f.kind; }), addedCount: added, epoch: epoch, blockers: blockers,
        parseError: parseError, parseDiagnostics: (res && res.diagnostics) || [], outcome: outcome, context: contextSnapshot, routing: routing,
        stdout: stored, sample: trimmedText.slice(0, 400) });
      var portEventAt = opts.at != null ? opts.at : (rawSegs.length === 1 && rawSegs[0] && rawSegs[0].ts ? rawSegs[0].ts : undefined);
      if (OBOL.ports && OBOL.ports.reconcileFromIngest) {
        OBOL.ports.reconcileFromIngest(e, facts, cmd || dispatchCmd, trimmedText, scopeIp || params.target || '', {
          at: portEventAt,
          fromHistory: Boolean(opts.fromSession)
        });
      }
    }, progressFacts.length > 0 ? 'activity' : 'activity-only');
    var recognized = recognizesTool(cmd, trimmedText) || /===\s*OBOL KALI PORTS\s*===/i.test(trimmedText);
    var looksErr = looksLikeError(trimmedText);
    var localFlagSkipped = false;
    if ((inferredActId === 'flag-hunt-windows' || inferredActId === 'flag-hunt-linux'
         || inferredActId === 'flag-hunt-root-windows' || inferredActId === 'flag-hunt-root-linux')
        && !looksErr
        && ((existingFs && existingFs.has && existingFs.has('objective.root_flag'))
          || facts.some(function (f) { return f && f.kind === 'objective.root_flag'; }))
        && !(existingFs && existingFs.has && existingFs.has('objective.local_flag'))
        && !facts.some(function (f) { return f && (f.kind === 'objective.local_flag' || f.kind === 'objective.flag_located_local' || (f.kind === 'objective.flag_located' && f.value && f.value.slot === 'local')); })
        && /(?:\*?(?:user|local)\*?\.txt|flag_inames|flag_names|Get-ChildItem|find\s+\/)/i.test(cmd || dispatchCmd || '')) {
      if (OBOL.store && typeof OBOL.store.setChecklist === 'function') {
        var localActId = /linux/.test(inferredActId) ? 'flag-hunt-linux' : 'flag-hunt-windows';
        OBOL.store.setChecklist(localActId, 'done', scopeIp);
        localFlagSkipped = true;
      }
    }
    // The outcome belongs to this attempt. Never exhaust an entire move because a paste added
    // no facts, looked clean, or happened to have two lines. Command suppression consults the
    // conclusive outcome and the exact resolved context instead.
    if (!opts.fromSession && added === 0 && !facts.length && !recognized && !looksErr && !rawOptCmd && !opts.actionId) {
      var tImp = _tryPureTargetsImport(trimmedText);
      if (tImp && tImp.ok) {
        if (!opts.quiet && OBOL.app && OBOL.app.renderSidebar) OBOL.app.renderSidebar();
        return { ok: true, arsenal: ar || null, workspaceSync: ws || null, targetsImported: tImp, added: tImp.added || 0,
          facts: [], imported: 1, commands: 1, cmd: 'targets-import', lines: lines, fileName: opts.fileName || '',
          parseError: '', recognizedTool: true, looksError: false, epoch: epoch, blockers: [] };
      }
    }
    // `quiet` - a batch session import re-renders ONCE at the end instead of per command.
    if ((added > 0 || (outcome && outcome.conclusive)) && (!(blockers && blockers.length) || (added > 0 && outcome && outcome.kind === 'success')) && OBOL.coach && typeof OBOL.coach.selectValidation === 'function') {
      OBOL.coach.selectValidation();
    }
    if ((added > 0 || (outcome && outcome.conclusive) || localFlagSkipped) && !opts.fromSession && !opts.forceTarget && !isDryProbeSentinel && OBOL.coach && typeof OBOL.coach.maybeAutoFocusAfterSweep === 'function') {
      OBOL.coach.maybeAutoFocusAfterSweep({ quiet: !!opts.quiet, facts: facts, actionId: inferredActId });
    }
    if (!opts.quiet && OBOL.app && OBOL.app.renderSidebar) OBOL.app.renderSidebar();
    // Signals for the caller's "this move ran but proved nothing" decision: did a tool obol knows about
    // actually run (recognized), and did it fail rather than simply come up empty (looksError)?
    return { ok: true, arsenal: ar || null, workspaceSync: ws || null, added: added, facts: facts, imported: 1,
      commands: sequenceCommands.length > 1 ? sequenceCommands.length : 1,
      sequenceCommands: sequenceCommands.length > 1 ? sequenceCommands : undefined,
      cmd: cmd, lines: lines, fileName: opts.fileName || '',
      parseError: parseError, diagnostics: (res && res.diagnostics) || [], recognizedTool: recognized, looksError: looksErr,
      epoch: epoch, blockers: blockers, outcome: outcome, context: contextSnapshot };
  }

  // -- Whole-session import ------------------------------------------------------------------------
  // Split a full terminal capture (many commands + their output) into per-command segments, so obol can
  // catch up on an entire box at once - the "get me un-stuck" path. A segment begins at a prompt/command
  // line and runs until the next one; the timestamp on a Kali prompt (`[2026-09-27 17:17:38 UTC]`) is
  // captured so multiple tabs/files can be stitched into one chronological history.
  var _BARE_PROMPT = /^\s*([#$])\s+(\S.*)$/;                            // bare "$ cmd" / "# cmd" (last resort)
  var _PROSE_COMMENT_HEAD = /^(?:get|select|show|use|describe|tables|host|net|id|dir|for|run|edit|see)$/i;
  // A Cruise batch script fences each command's output with an echo marker ("===== OBOL STEP n: <id> =====").
  // The script runs non-interactively (no shell prompt to split on), so the marker IS the segment boundary:
  // it starts a new segment whose command is the move id, so each move's output parses in isolation (correct
  // per-move facts, no cross-command misattribution) with no dependence on the Loadout prompt stamp.
  var _CRUISE_MARK = /^\s*(?:(?:SMB|WINRM|SSH|LDAP|WMI|MSSQL|RDP|FTP)\s+\S+\s+\d+\s+\S+\s+)?={3,}\s*OBOL STEP\s+\d+:\s*(\S.*?)\s*={3,}\s*$/;
  var _NXC_BANNER_HEAD = /^\s*(?:SMB|WINRM|SSH|LDAP|WMI|MSSQL|RDP|FTP)\s+\S+\s+\d+\s+\S+\s+\[[*+]\]/;
  var _TS_RE = /\[(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/;          // a prompt timestamp -> epoch ms
  var _EXIT_STAMP_RE = /\[exit:(\d+)\]/i;
  function _extractStampExitCode(line) {
    var clean = _stripAnsi(String(line || '')).trim();
    if (!clean) return null;
    if (!(_TS_RE.test(clean) || /\[(?:tun|tap|wg|eth|wlan|vpn)\d*:[^\]]+\]/i.test(clean) || /^\s*\[exit:\d+\]\s*$/i.test(clean))) return null;
    var m = _EXIT_STAMP_RE.exec(clean);
    if (!m) return null;
    var rc = Number(m[1]);
    return isNaN(rc) ? null : rc;
  }
  function _ts(line) {
    var m = _TS_RE.exec(line || ''); if (!m) return null;
    var t = Date.parse(m[1] + 'T' + m[2] + 'Z'); return isNaN(t) ? null : t;
  }
  // Segment one capture into [{command, stdout, ts}], newest-of-the-block timestamp carried from its prompt
  // (or the line just above it, where the Kali prompt prints the time). Heredocs (cat > f <<'EOF' ... EOF)
  // are swallowed into their command's block so their body is not mistaken for more commands.
  var _GLUED_FLAG_PROMPT_LINE_RE = /^(\s*(?:[0-9a-fA-F]{32}|(?:HTB|FLAG|THM|OSCP|PG|CTF)\{[^}\r\n]{3,}\}))((?:(?:\x1b\[[0-9;]*[A-Za-z])*\s*(?:\([^)\r\n]+\)\s*)?(?:\x1b\[[0-9;]*[A-Za-z])*\[?[A-Za-z0-9_.-]+@[A-Za-z0-9_.-]+(?:\x1b\[[0-9;]*[A-Za-z])*(?::[^\r\n#$%\]]*|\s+[^\r\n#$%\]]*)?\]?(?:\x1b\[[0-9;]*[A-Za-z])*\s*[#$%]|(?:PS\s+)?[A-Za-z]:\\[^\r\n>]*>).*|[#$]\s*)$/;
  function _splitGluedFlagPrompts(rawLines) {
    var out = [];
    for (var i = 0; i < rawLines.length; i++) {
      var m = _GLUED_FLAG_PROMPT_LINE_RE.exec(rawLines[i]);
      if (m) {
        out.push(m[1]);
        out.push(m[2]);
      } else {
        out.push(rawLines[i]);
      }
    }
    return out;
  }
  function splitSession(text) {
    text = _unwrapSpacePaddedConsole(String(text || ''));
    var lines = _joinWrappedPromptLines(_splitGluedFlagPrompts(text.split(/\r?\n/))), segs = [], cur = null, prev = '', prev2 = '', heredoc = null, preBanners = [];
    var hasCruiseMarks = /={3,}\s*OBOL STEP\s+\d+:/i.test(text);
    var startIdx = 0;
    if (!hasCruiseMarks) {
      var captionedLead = _findCaptionedLeadCommand(lines);
      if (captionedLead) {
        cur = { command: captionedLead.command, promptLine: '', followPrompt: '', stdout: [], ts: null, exitCode: null };
        startIdx = captionedLead.lineIdx + 1;
      } else {
        for (var li0 = 0; li0 < lines.length && li0 < 12; li0++) {
          var cl0 = _stripAnsi(lines[li0]).trim();
          if (!cl0 || cl0.charAt(0) === '#') continue;
          if (!_promptCmd(cl0) && !_BARE_PROMPT.test(cl0) && _isSessionLauncherCmd(cl0)) {
            var hasLaterTargetP = false;
            for (var lj0 = li0 + 1; lj0 < lines.length; lj0++) {
              var clj = _stripAnsi(lines[lj0]);
              if ((_promptCmd(clj) && _TARGET_OR_REPL_PROMPT_HEAD_RE.test(clj)) || _EMPTY_TARGET_OR_REPL_PROMPT_RE.test(clj)) {
                hasLaterTargetP = true;
                break;
              }
            }
            if (hasLaterTargetP) {
              cur = { command: cl0, promptLine: '', followPrompt: '', stdout: [], ts: null, exitCode: null };
              startIdx = li0 + 1;
            }
          }
          break;
        }
      }
    }
    for (var i = startIdx; i < lines.length; i++) {
      var raw = lines[i];
      var clean = _stripAnsi(raw);
      if (heredoc !== null) {
        if (/^\s*(?:\[\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}\b[^\]]*\]|[┌╭]──\([\w.-]+[@㉿][\w.-]+\)-\[)/.test(clean)) {
          heredoc = null;
        } else {
          if (cur) cur.stdout.push(raw);
          if (clean.trim() === heredoc) heredoc = null;
          prev2 = prev; prev = clean; continue;
        }
      }
      if (hasCruiseMarks && /^\s*`{3,}[a-zA-Z0-9_-]*\s*$/.test(clean)) {
        if (cur) { segs.push(cur); cur = null; }
        prev2 = prev; prev = clean; continue;
      }
      // Cruise step marker: a hard segment boundary. The marker line itself is not output.
      var mk = _CRUISE_MARK.exec(clean);
      if (mk) {
        if (cur) segs.push(cur);
        var mkBody = mk[1].trim();
        var mkFirstTok = mkBody.split(/\s+/)[0] || '';
        var mkAid = /^[a-z0-9]+(?:-[a-z0-9]+)+$/i.test(mkFirstTok) ? mkFirstTok : '';
        cur = { command: mkBody, actionId: mkAid, isCruiseStep: true, stdout: (!cur && preBanners.length) ? preBanners.slice() : [], ts: _ts(clean) };
        preBanners = [];
        prev2 = prev; prev = clean; continue;
      }
      if (hasCruiseMarks && !cur) { prev2 = prev; prev = clean; continue; }
      if (!cur && _NXC_BANNER_HEAD.test(clean)) preBanners.push(raw);
      var cmd = _promptCmd(clean);
      if (cmd == null) {
        var akm = /^\s*-\s*([#$])\s+(\S.*)$/.exec(clean);
        if (akm) {
          var akBody = akm[2].trim();
          var akFt = firstToolToken(akBody);
          if (/^\s*[-┌╭]*\([\w.-]+[@㉿][\w.-]+\)-\[/.test(prev) || TOOL_HINTS[akFt] || TOOL_HEAD.test(akBody)) {
            cmd = akBody;
          }
        }
      }
      // A bare "$ cmd" / "# cmd" is a weak signal - tool output is full of lines that start with "# "
      // (config/comment dumps, "# Nmap 7.94 scan initiated...") or "$ " - so accept one only when what
      // follows leads with a lowercase CLI tool obol knows (and is not a prose/comment word after '#').
      if (cmd == null) {
        var bm = _BARE_PROMPT.exec(clean);
        if (bm) {
          var sigil = bm[1], body = bm[2].trim();
          var rawFirstWord = body.split(/\s+/)[0] || '';
          var ft = firstToolToken(body);
          var isCommentProse = sigil === '#' && (/^[A-Z]/.test(rawFirstWord) || _PROSE_COMMENT_HEAD.test(rawFirstWord));
          if (!isCommentProse && TOOL_HINTS[ft]) cmd = body;
        }
      }
      if (cmd != null) {
        var mqSeg = _consumeMultilineQuotedCommand(cmd, lines, i, function (ln) { return ln; });
        cmd = mqSeg.cmd;
        i = mqSeg.endIdx;
        if (cur && cur.isCruiseStep && cur.stdout.length === 0) {
          cur.command = cmd;
          cur.promptLine = raw;
          cur.ts = cur.ts || _ts(clean) || _ts(prev) || _ts(prev2);
          var hd0 = /<<-?\s*['"]?([A-Za-z_][\w]*)['"]?/.exec(cmd); if (hd0) heredoc = hd0[1];
          prev2 = prev; prev = clean; continue;
        }
        if (cur && _TARGET_OR_REPL_PROMPT_HEAD_RE.test(clean)) {
          var fp = _stripPromptPrefixOnly(raw);
          if (fp && !cur.followPrompt) cur.followPrompt = fp;
        }
        if (cur) {
          var nextInlineRc = _extractStampExitCode(clean);
          if (cur.exitCode === null && nextInlineRc !== null) cur.exitCode = nextInlineRc;
          segs.push(cur);
        }
        // the stamp may be inline on the prompt (Kali), or on a stamp line 1-2 rows above (obol's precmd tweak)
        cur = { command: cmd, promptLine: raw, followPrompt: '', stdout: [], ts: _ts(clean) || _ts(prev) || _ts(prev2), exitCode: null };
        var hd = /<<-?\s*['"]?([A-Za-z_][\w]*)['"]?/.exec(cmd); if (hd) heredoc = hd[1];
      } else if (cur) {
        if (_EMPTY_TARGET_OR_REPL_PROMPT_RE.test(clean)) {
          if (!cur.followPrompt) cur.followPrompt = clean.trim();
        } else {
          cur.stdout.push(raw);
        }
      } else if (/Listening for reverse shells on|\[New Reverse Shell\]|got reverse shell from|\.penelope\/sessions\/|connect to \[[^\]]+\] from|(?:Ncat:\s*)?Connection (?:received )?(?:from|on)\b|(?:\[\+\]|\[\*\]|\[\d{2}:\d{2}:\d{2}\])\s*(?:received|got|accepted)\s+connection\s+from|\bsocat\[\d+\][^\r\n]*\b(?:listening on|accepting connection)|\bListening on (?:\[any\]|0\.0\.0\.0|::)|\[\*\]\s*(?:Meterpreter|Command shell) session \d+ opened/i.test(clean)) {
        cur = { command: '', promptLine: '', followPrompt: '', stdout: [raw], ts: _ts(clean) || _ts(prev) || _ts(prev2), exitCode: null };
      }
      prev2 = prev; prev = clean;
    }
    if (cur) segs.push(cur);
    return segs.map(function (s) {
      var outLines = s.stdout.slice();
      var segExitCode = (typeof s.exitCode === 'number') ? s.exitCode : null;
      while (outLines.length > 0) {
        var tailClean = _stripAnsi(outLines[outLines.length - 1]);
        if (!tailClean.trim()) { outLines.pop(); continue; }
        if (/^\s*(?:[┌╭]──|-\([\w.-]+[@㉿][\w.-]+\)-\[|\[\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}[^\r\n]*\]\s*$|(?:[└╰]─|-\s*)\s*[#$%>]\s*$)/.test(tailClean)) {
          var tailRc = _extractStampExitCode(tailClean);
          if (segExitCode === null && tailRc !== null) segExitCode = tailRc;
          outLines.pop();
          continue;
        }
        break;
      }
      var seg = { command: s.command, stdout: outLines.join('\n').replace(/^\n+|\n+$/g, ''), ts: s.ts };
      if (segExitCode !== null) seg.exitCode = segExitCode;
      if (s.actionId) seg.actionId = s.actionId;
      if (s.promptLine) Object.defineProperty(seg, 'promptLine', { value: s.promptLine, enumerable: false });
      if (s.followPrompt) Object.defineProperty(seg, 'followPrompt', { value: s.followPrompt, enumerable: false });
      return seg;
    });
  }

  // The credential a command authenticated WITH, its -u / -H / -p (and -d). Used to activate the identity
  // you actually escalated with, rather than hardcoding "Administrator" or guessing at the first credential.
  function credFromCommand(cmd) {
    cmd = String(cmd || '');
    if (/^\s*(?:sudo\s+|proxychains4?\s+(?:-q\s+)?)*(?:nmap|masscan|rustscan|ssh|scp|sftp|nc|ncat|netcat|chisel|plink|socat)\b/i.test(cmd)) return null;
    var u = /(?:^|\s)-u\s+'([^']*)'|(?:^|\s)-u\s+"([^"]*)"|(?:^|\s)-u\s+(\S+)/.exec(cmd);
    var user = u ? (u[1] !== undefined ? u[1] : (u[2] !== undefined ? u[2] : u[3])) : '';
    if (!user || user === "''" || user === '""') return null;   // an empty (null-session) user is not a credential
    var h = /(?:^|\s)-H\s+'?"?([0-9a-fA-F]{32}(?::[0-9a-fA-F]{32})?)/.exec(cmd);
    var p = /(?:^|\s)-p\s+'([^']*)'|(?:^|\s)-p\s+"([^"]*)"|(?:^|\s)-p\s+(\S+)/.exec(cmd);
    var d = /(?:^|\s)-d\s+'([^']*)'|(?:^|\s)-d\s+"([^"]*)"|(?:^|\s)-d\s+(\S+)/.exec(cmd);
    var out = { user: user };
    if (h) { var hh = h[1]; out.nthash = hh.indexOf(':') >= 0 ? hh.split(':').pop() : hh; }
    else if (p) { var pw = p[1] !== undefined ? p[1] : (p[2] !== undefined ? p[2] : p[3]); if (pw === '' || /^\d+(?:[,-]\d+)+$/.test(pw)) return null; out.password = pw; }
    else return null;                                            // -u with no secret is not usable
    if (d) { var dm = d[1] !== undefined ? d[1] : (d[2] !== undefined ? d[2] : d[3]); if (dm) out.domain = dm; }
    return out;
  }
  // The strongest access an activity's command proved (most-recent first), and its credential - so import
  // can make the escalated identity active. Tiers: admin/foothold > authenticated session.
  function escalationCred(activities) {
    var tiers = [['access.admin', 'access.system', 'foothold.windows', 'foothold.linux', 'winrm.authenticated', 'rdp.authenticated'],
      ['smb.authenticated', 'ldap.authenticated']];
    for (var t = 0; t < tiers.length; t++) {
      for (var i = 0; i < (activities || []).length; i++) {
        var a = activities[i];
        if (!a || !a.produced || !a.produced.some(function (k) { return tiers[t].indexOf(k) >= 0; })) continue;
        var c = credFromCommand(a.command);
        if (c) return c;
      }
    }
    return null;
  }

  // Known engagement target IPs (to bias auto-routing toward real hosts).
  function _knownTargets(eng) {
    return ((eng && eng.targets) || []).map(function (t) { return t && t.ip; }).filter(Boolean);
  }
  // Make sure a routed-to host has a target record + a target.configured fact, so its facts show up on a
  // target card / the scoreboard instead of landing on a host the operator never added. Only called for a
  // host obol positively routed evidence to during import.
  function _ensureTarget(ip) {
    if (!ip) return;
    var eng = OBOL.store.active();
    if (((eng && eng.targets) || []).some(function (t) { return t && t.ip === ip; })) return;
    OBOL.store.update(function (e) {
      e.targets = e.targets || [];
      if (!e.targets.some(function (t) { return t && t.ip === ip; })) e.targets.push({ id: 't-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), ip: ip, hostname: '', os: '', source: 'import' });
      if (!e.params) e.params = {};
      if (!e.params.target) e.params.target = ip;
    }, 'targets');
    if (OBOL.facts && OBOL.store.addFacts) OBOL.store.addFacts([OBOL.facts.makeFact({ kind: 'target.configured', scope: 'host:' + ip, source: 'import' })], 'facts');
  }

  // After an import, fold a target that was added by HOSTNAME only (no IP) into the IP record for the same
  // box, once a proven host.hostname fact ties the name to an IP. Prevents "DC01" (typed up front) and the
  // auto-created "10.0.0.5" from lingering as two cards for one host. Only merges on a proven name<->IP match;
  // distinct hosts are never combined. Returns the number of duplicate cards removed.
  function reconcileTargets() {
    var eng = OBOL.store.active();
    if (!eng || !(eng.targets || []).length) return 0;
    var SUP = OBOL.facts.ProofState.SUPPORTED, nameToIp = {};
    (eng.facts || []).map(OBOL.facts.factFromJson).forEach(function (f) {
      if (!f || f.state !== SUP) return;
      if ((f.kind === 'host.hostname' || f.kind === 'host.fqdn') && String(f.scope).indexOf('host:') === 0) {
        var ip = f.scope.slice(5), v = f.value || {}, name = String(v.name || v.hostname || v.fqdn || '').split('.')[0].toLowerCase();
        if (name && !_GENERIC_HOST_LABELS[name] && _isRoutableIp(ip)) nameToIp[name] = ip;
      }
    });
    var removed = 0;
    OBOL.store.update(function (e) {
      var ts = e.targets || [];
      // 1) backfill an IP onto a hostname-only card when the name resolves to one
      ts.forEach(function (t) { if (t && !t.ip && t.hostname && nameToIp[String(t.hostname).toLowerCase()]) t.ip = nameToIp[String(t.hostname).toLowerCase()]; });
      // 2) collapse duplicates that now share an IP - keep the first, fill its blanks from the rest
      var byIp = {}, keep = [];
      ts.forEach(function (t) {
        if (!t) return;
        if (!t.ip) { keep.push(t); return; }               // still no IP -> leave as its own card
        var prim = byIp[t.ip];
        if (!prim) { byIp[t.ip] = t; keep.push(t); return; }
        prim.hostname = prim.hostname || t.hostname || '';
        prim.os = prim.os || t.os || '';
        removed++;                                           // drop the duplicate
      });
      e.targets = keep;
    }, 'targets');
    return removed;
  }

  // Import one or more captures. Segments are stitched chronologically by prompt timestamp (null carries the
  // previous one so a tab's order is kept), de-duplicated (the same command+output pasted twice is ignored),
  // and each is run through the normal ingest pipeline. Returns a summary for the UI.
  //   opts = { fileName?, target?, remap? }  target: 'auto' (default) routes each command to the host it
  //   names, and registers any new host it lands facts on; a specific IP forces every command onto that
  //   host. remap: [{from,to}] rewrites an old IP to the current one first (a reverted lab's target changed).
  function importSession(inputs, opts) {
    opts = opts || {};
    var texts = Array.isArray(inputs) ? inputs.slice() : [inputs];
    var arsenalHit = null, wsHit = null;
    for (var ai = 0; ai < texts.length; ai++) {
      var ar = _tryArsenalIngest(texts[ai]);
      if (ar && ar.ok) {
        arsenalHit = ar;
        texts[ai] = _stripArsenalBlock(texts[ai]);
      }
      var ws = _tryWorkspaceSnapshot(texts[ai]);
      if (ws && ws.ok) {
        wsHit = ws;
        texts[ai] = _stripWorkspaceSnapshot(texts[ai]);
      }
    }
    if ((arsenalHit && arsenalHit.ok) || (wsHit && wsHit.ok)) {
      var hasRemainingCmds = texts.some(function (t) { return _hasNonSetupCommands(t); });
      if (!hasRemainingCmds) {
        var setupTools = [];
        if (arsenalHit && arsenalHit.ok) setupTools.push('obol-arsenal');
        if (wsHit && wsHit.ok) setupTools.push('obol-workspace');
        return { ok: true, arsenal: arsenalHit, workspaceSync: wsHit, commands: 1, imported: 1, dupes: 0, added: 0,
          facts: [], blockers: [], recognizedTool: true, looksError: false, epoch: 'anon', lines: 1, fileName: opts.fileName || '', parseError: '',
          tools: setupTools, hosts: [], merged: 0, remapped: 0 };
      }
    }
    if (!ready()) return { ok: false, reason: 'parsers' };
    // Reverted-box remap: rewrite the old target IP to the new one across every capture BEFORE anything else,
    // so routing, facts and the recorded evidence all land on the host the operator is actually on now.
    var remapped = 0;
    if (opts.remap && opts.remap.length) {
      texts = texts.map(function (t) { var r = remapIps(t, opts.remap); remapped += r.count; return r.text; });
    }
    var eng = OBOL.store.active();
    var params = (eng && eng.params) || {};
    var routeMode = opts.target || 'auto';
    var fixed = (routeMode !== 'auto' && routeMode) ? String(routeMode) : '';
    // Learn the operator's LHOST up front (from any capture's [tun0:...] stamp) so it is excluded from
    // target auto-routing even on the very first command - before run() gets a chance to persist it.
    var lhost = params.lhost || '';
    if (!lhost) {
      for (var ti = 0; ti < texts.length && !lhost; ti++) lhost = detectLhost(texts[ti]);
      if (lhost && OBOL.store && typeof OBOL.store.update === 'function') {
        OBOL.store.update(function (e) { e.params = e.params || {}; e.params.lhost = lhost; }, 'params');
        eng = OBOL.store.active();
        params = (eng && eng.params) || params;
      }
    }
    var known = _knownTargets(eng);
    var all = [];
    texts.forEach(function (t, fi) {
      var segs = splitSession(t), carry = null;
      // No prompt recognized (an unusual or stripped shell, or output pasted without its prompt line): do
      // not silently import nothing. Parse the whole blob as one capture, exactly as a raw paste would, so
      // the flag read, the service banner, whatever it is, still mints its facts.
      if (!segs.length && String(t || '').trim()) segs = [{ command: '', stdout: t, ts: null }];
      segs.forEach(function (s, li) {
        if (s.ts == null) s.ts = carry; else carry = s.ts;
        all.push({ command: s.command, actionId: s.actionId || '', promptLine: s.promptLine || '', followPrompt: s.followPrompt || '', stdout: s.stdout, ts: s.ts, exitCode: typeof s.exitCode === 'number' ? s.exitCode : undefined, ord: fi * 100000 + li });
      });
    });
    // Every address that belongs to the OPERATOR's Kali box - the engagement's configured VM IP, the LHOST,
    // every [tun0:...] prompt stamp, and every Kali-side interface-dump address - so none is ever taken for a target.
    var self = selfIps(texts, all, lhost, known);
    var selfSet = {}; self.forEach(function (ip) { selfSet[ip] = 1; });
    // chronological where timestamps exist; stable on original order otherwise
    all.sort(function (a, b) { var at = a.ts == null ? a.ord : a.ts, bt = b.ts == null ? b.ord : b.ts; return at === bt ? a.ord - b.ord : at - bt; });
    var seen = {}, ranTools = {}, hosts = {}, imported = 0, dupes = 0, added = 0, first = null;
    var sessionState = { evilWinrmTarget: '', winShellTarget: '', nixShellTarget: '', lastShellTarget: '', lastActiveTarget: '' };
    var allFacts = [], allBlockers = [], outcomes = [], anyRecognized = false, allLooksErr = true, lastEpoch = 'anon', totalLines = 0;
    all.forEach(function (s) {
      // Compare the complete observation, including its routed target, before deduplicating.
      var cleanPromptLn = _stripAnsi(s.promptLine || '');
      var cleanStdoutStr = _stripAnsi(s.stdout || '');
      var cleanCmdTrim = String(s.command || '').trim();
      var segPromptProbe = s.promptLine ? (s.promptLine + '\n' + (s.stdout || '')) : (s.stdout || '');
      var segPromptMeta = ((s.promptLine || _EMPTY_TARGET_OR_REPL_PROMPT_RE.test(cleanStdoutStr.trim())) && OBOL.inference && OBOL.inference.extractPromptTelemetry)
        ? OBOL.inference.extractPromptTelemetry(segPromptProbe, { target: sessionState.lastActiveTarget || params.target || '', context: { params: params } })
        : null;
      var isEvilWinrmPrompt = /^\s*\*?Evil-WinRM\*?\s+PS\b/i.test(cleanPromptLn);
      var isWinPrompt = !isEvilWinrmPrompt && /^\s*(?:PS(?:\s+[A-Za-z]:[^>\r\n]*)?>|[A-Za-z]:\\)|^\s*(?:[A-Za-z0-9_.-]+\\)?[A-Za-z0-9_.$-]+@[A-Za-z0-9_.-]+\s+[A-Za-z]:\\/i.test(cleanPromptLn);
      var segIsBareRemoteShell = !!(sessionState.lastShellTarget && s.promptLine && _BARE_PROMPT.test(cleanPromptLn)
        && (!segPromptMeta || segPromptMeta.locus !== 'remote')
        && !/\b(?:nmap|masscan|rustscan|nxc|netexec|crackmapexec|evil-winrm|impacket-|bloodhound|certipy|bloodyad|penelope|pwncat)\b/i.test(s.command));
      var segIsLocalShell = isEvilWinrmPrompt || isWinPrompt || segIsBareRemoteShell
        || !!(segPromptMeta && segPromptMeta.locus === 'local' && !/\b(?:ssh|evil-winrm|wmiexec|psexec|smbexec|atexec|dcomexec|xfreerdp|rdesktop)\b/i.test(s.command));
      var segSelfHost = _detectSelfHostTarget(s.command, s.stdout, s.promptLine || '', segPromptMeta, eng, { known: known, lhost: lhost, self: self });
      var segExactCopy = s.command ? _matchCopiedCommand(s.command, { selfHostTarget: segSelfHost, scopeTarget: fixed, fromSession: true }) : null;
      var tip;
      if (segIsLocalShell) {
        var stickyShellTarget = isEvilWinrmPrompt
          ? (sessionState.evilWinrmTarget || sessionState.winShellTarget || sessionState.lastShellTarget)
          : (isWinPrompt
            ? (sessionState.winShellTarget || sessionState.evilWinrmTarget || sessionState.lastShellTarget)
            : (sessionState.nixShellTarget || sessionState.lastShellTarget));
        tip = fixed || segSelfHost || stickyShellTarget || (segExactCopy && segExactCopy.target) || detectTarget(s.command, s.stdout, { lhost: lhost, known: known, self: self }) || sessionState.lastActiveTarget || params.target || '';
        if (segSelfHost) {
          if (isEvilWinrmPrompt) sessionState.evilWinrmTarget = segSelfHost;
          else if (isWinPrompt) sessionState.winShellTarget = segSelfHost;
          else sessionState.nixShellTarget = segSelfHost;
          sessionState.lastShellTarget = segSelfHost;
        }
        var isShellExit = /^(?:exit|logout|quit)$/i.test(cleanCmdTrim);
        if (isShellExit || /\bInfo:\s*Exiting with code\b/i.test(cleanStdoutStr)) {
          if (isEvilWinrmPrompt) {
            if (sessionState.lastShellTarget === sessionState.evilWinrmTarget) sessionState.lastShellTarget = sessionState.winShellTarget || sessionState.nixShellTarget || '';
            sessionState.evilWinrmTarget = '';
          } else if (isWinPrompt) {
            if (sessionState.lastShellTarget === sessionState.winShellTarget) sessionState.lastShellTarget = sessionState.evilWinrmTarget || sessionState.nixShellTarget || '';
            sessionState.winShellTarget = '';
          } else {
            if (sessionState.lastShellTarget === sessionState.nixShellTarget) sessionState.lastShellTarget = sessionState.evilWinrmTarget || sessionState.winShellTarget || '';
            sessionState.nixShellTarget = '';
          }
        }
      } else {
        var inboundPeer = _inboundListenerPeerIp(s.command, s.stdout, { lhost: lhost, known: known, self: self });
        var explicitCmdOrOutTarget = inboundPeer || detectTarget(s.command, s.stdout, { lhost: lhost, known: known, self: self });
        tip = fixed || explicitCmdOrOutTarget || segSelfHost || (segExactCopy && segExactCopy.target) || sessionState.lastActiveTarget || params.target || '';
        var launchedPeer = inboundPeer || _remoteShellPeerTarget(s.command, s.stdout, { lhost: lhost, known: known, self: self });
        if (launchedPeer) {
          var combinedLaunchOut = cleanStdoutStr + '\n' + _stripAnsi(s.followPrompt || '');
          var launchFailed = /\b(?:STATUS_LOGON_FAILURE|STATUS_ACCESS_DENIED|Permission denied|Connection refused|Connection timed out|No route to host|Error:\s*An error of type)\b/i.test(combinedLaunchOut)
            && !/\*Evil-WinRM\*|Microsoft Windows \[Version|uid=\d+\(|connect to \[[^\]]+\] from|Connection received on/i.test(combinedLaunchOut);
          if (!launchFailed) {
            if (/\bevil-winrm\b/i.test(cleanCmdTrim) || /\*Evil-WinRM\*/i.test(combinedLaunchOut)) {
              sessionState.evilWinrmTarget = launchedPeer;
              sessionState.lastShellTarget = launchedPeer;
            } else if (/\b(?:wmiexec|psexec|smbexec|dcomexec|winrs)\b/i.test(cleanCmdTrim) || /Microsoft Windows \[Version|^\s*(?:PS\s+)?[A-Za-z]:\\/im.test(combinedLaunchOut)) {
              sessionState.winShellTarget = launchedPeer;
              sessionState.lastShellTarget = launchedPeer;
            } else {
              sessionState.nixShellTarget = launchedPeer;
              sessionState.lastShellTarget = launchedPeer;
            }
          }
        }
      }
      var segCmdEff = s.command;
      var segActEff = s.actionId || undefined;
      var segLocusEff = undefined;
      if (!segCmdEff && opts.fallbackCommand && _isBoundStepCompat(opts.fallbackCommand, opts.fallbackActionId, s.stdout)) {
        segCmdEff = opts.fallbackCommand;
        if (opts.fallbackActionId && !segActEff) segActEff = opts.fallbackActionId;
        if (opts.fallbackLocus) segLocusEff = opts.fallbackLocus;
      } else if (segCmdEff && !segActEff && opts.fallbackActionId === 'validate-credential'
        && (_isBatchValidateCmd(segCmdEff)
          || (_isSingleNxcValidateCmd(segCmdEff) && opts.fallbackCommand && _batchContainsSegment(opts.fallbackCommand, segCmdEff)))) {
        segActEff = 'validate-credential';
        if (opts.fallbackLocus) segLocusEff = opts.fallbackLocus;
      }
      if (!tip && opts.fallbackTarget) tip = String(opts.fallbackTarget);
      if (tip && !selfSet[tip]) sessionState.lastActiveTarget = tip;
      var normalized = String(s.stdout || '').replace(/\r\n/g, '\n').trim();
      var key = OBOL.facts.fingerprint(JSON.stringify([tip, (segCmdEff || s.command).trim(), normalized]));
      if (seen[key]) { dupes++; return; }
      seen[key] = 1;
      var scope = tip ? ('host:' + tip) : undefined;
      var r = run({ text: s.stdout, command: segCmdEff, actionId: segActEff, locus: segLocusEff, promptLine: s.promptLine || '', followPrompt: s.followPrompt || '', exitCode: typeof s.exitCode === 'number' ? s.exitCode : undefined, source: opts.source || 'session', at: s.ts || undefined, quiet: true, fileName: opts.fileName || '', scope: scope, forceTarget: !!fixed, fromSession: true });
      if (r && r.ok) {
        if (r.context && r.context.target && !fixed) {
          tip = r.context.target;
          if (tip && !selfSet[tip]) sessionState.lastActiveTarget = tip;
        }
        imported++; added += (r.added || 0);
        totalLines += (r.lines || 0);
        if (r.recognizedTool) anyRecognized = true;
        if (!r.looksError) allLooksErr = false;
        if (r.epoch) lastEpoch = r.epoch;
        if (r.outcome) outcomes.push(r.outcome);
        (r.facts || []).forEach(function (f) { allFacts.push(f); });
        (r.blockers || []).forEach(function (b) { if (allBlockers.indexOf(b) < 0) allBlockers.push(b); });
        var tname = extractTool(s.command || r.cmd); if (tname) ranTools[tname] = 1;
        if (!first) first = s.command || r.cmd;
        // register every host to which proven facts were attributed in auto mode (including multi-host Nmap sweeps) - and never the Kali box
        if (r.facts && r.facts.length) {
          if (tip && !selfSet[tip]) {
            hosts[tip] = 1;
            if (!fixed && known.indexOf(tip) < 0) { _ensureTarget(tip); known.push(tip); }
          }
          (r.facts || []).forEach(function (rf) {
            if (!rf || !rf.scope || String(rf.scope).indexOf('host:') !== 0) return;
            var fIp = String(rf.scope).slice(5);
            if (_isRoutableIp(fIp) && !selfSet[fIp]) {
              hosts[fIp] = 1;
              if (!fixed && known.indexOf(fIp) < 0) { _ensureTarget(fIp); known.push(fIp); }
            }
          });
        } else if (tip && fixed && !selfSet[tip]) {
          hosts[tip] = 1;
        }
        if (r.added) eng = OBOL.store.active();
      }
    });
    var targetsHit = null;
    if (all.length === 1 && !all[0].command && added === 0 && !allFacts.length && !anyRecognized) {
      var tImp = _tryPureTargetsImport(all[0].stdout);
      if (tImp && tImp.ok) {
        targetsHit = tImp;
        added += (tImp.added || 0);
      }
    }
    var merged = reconcileTargets();
    // Legacy embeddings without the context module historically chose an escalated identity here.
    // With explicit per-target selection, ingestion records material and proof only. It must preserve
    // an intentional no-credential choice as well as a different selected credential or session pin.
    var act = OBOL.store.active() || {}, ap = act.params || {};
    if (!(OBOL.context && OBOL.context.resolve) && !ap.username) {
      var esc = escalationCred(act.activities || []);
      if (esc) OBOL.store.update(function (e) {
        e.params = e.params || {};
        e.params.username = esc.user;
        if (esc.nthash) { e.params.nthash = esc.nthash; e.params.password = ''; }
        else if (esc.password !== undefined) { e.params.password = esc.password; e.params.nthash = ''; }
        if (esc.domain) e.params.domain = esc.domain;
      }, 'params');
    }
    if (!fixed && (added > 0 || allFacts.length > 0) && OBOL.coach && typeof OBOL.coach.maybeAutoFocusAfterSweep === 'function') {
      try { OBOL.coach.maybeAutoFocusAfterSweep({ quiet: !!opts.quiet, facts: allFacts }); } catch (_e) {}
    }
    if (OBOL.app && OBOL.app.renderSidebar) OBOL.app.renderSidebar();
    return { ok: true, arsenal: arsenalHit, workspaceSync: wsHit, targetsImported: targetsHit,
      commands: all.length, imported: imported, dupes: dupes, added: added,
      facts: allFacts, blockers: allBlockers, recognizedTool: anyRecognized, looksError: imported > 0 ? allLooksErr : false,
      epoch: lastEpoch, cmd: first || '', lines: totalLines, fileName: opts.fileName || '', parseError: '',
      tools: Object.keys(ranTools), hosts: Object.keys(hosts), merged: merged, remapped: remapped,
      outcomes: outcomes, outcome: OBOL.outcomes && OBOL.outcomes.aggregate ? OBOL.outcomes.aggregate(outcomes) : outcomes[0] || null };
  }

  var _lastCopied = null;
  var _copiedQueue = [];
  function setLastCopied(info) {
    if (!info || !info.command) { _lastCopied = null; _copiedQueue = []; return; }
    var eng = (OBOL.store && OBOL.store.active && OBOL.store.active()) || {}, target = info.target || (eng.params || {}).target || '';
    var locus = info.executionLocus || (info.context && info.context.locus) || executionLocus(info.command, info.commandObj, info.locus);
    var ctx = info.context || (OBOL.context && OBOL.context.resolve ? OBOL.context.resolve({ engagement: eng, target: target,
      command: info.command, actionId: info.actionId || '', locus: locus }) : { target: target, locus: locus });
    var actId = String(info.actionId || '');
    var produces = Array.isArray(info.produces) ? info.produces.slice() : [];
    var phase = String(info.phase || '');
    if (actId && !produces.length && OBOL.packs && typeof OBOL.packs.actions === 'function') {
      var foundAct = OBOL.packs.actions().find(function (a) { return a && a.id === actId; });
      if (foundAct) {
        produces = (foundAct.produces || []).slice();
        phase = foundAct.phase || '';
      }
    }
    var batchMeta = _extractCommandBatchMeta(String(info.command || ''), target);
    var entry = {
      command: String(info.command || ''),
      actionId: actId,
      produces: produces,
      phase: phase,
      source: String(info.source || 'move-card'),
      target: String(target), locus: locus,
      targets: batchMeta.targets,
      services: batchMeta.services,
      principals: batchMeta.principals,
      isBatchCommand: batchMeta.isBatch,
      context: OBOL.context && OBOL.context.snapshot ? OBOL.context.snapshot(ctx) : { target: target, locus: locus },
      at: Date.now()
    };
    _lastCopied = entry;
    _copiedQueue = [entry].concat(_copiedQueue.filter(function (x) {
      return x && (x.command !== entry.command || x.actionId !== entry.actionId || x.target !== entry.target);
    })).slice(0, 5);
    if (OBOL.store && typeof OBOL.store.update === 'function') {
      try {
        OBOL.store.update(function (e) {
          if (!e) return;
          e.ui = e.ui || {};
          e.ui.copiedQueue = _copiedQueue.slice();
        }, 'ui-copy');
      } catch (_e) {}
    }
  }
  function getCopiedQueue() {
    if (_copiedQueue.length) return _copiedQueue.slice();
    var eng = (OBOL.store && OBOL.store.active && OBOL.store.active()) || {};
    if (eng.ui && Array.isArray(eng.ui.copiedQueue) && eng.ui.copiedQueue.length) {
      _copiedQueue = eng.ui.copiedQueue.slice(0, 5);
      _lastCopied = _copiedQueue[0];
      return _copiedQueue.slice();
    }
    return _lastCopied ? [_lastCopied] : [];
  }
  function getLastCopied(maxAgeMs) {
    var top = _lastCopied || getCopiedQueue()[0] || null;
    if (!top) return null;
    if (typeof maxAgeMs === 'number' && maxAgeMs > 0 && Date.now() - (top.at || 0) > maxAgeMs) return null;
    return top;
  }

  OBOL.ingest = { run: run, decodeTextFileBytes: decodeTextFileBytes, deriveCommand: deriveCommand, sniffCommand: sniffCommand,
    contentSignatures: contentSignatures, dispatchLabel: dispatchLabel, recognizesTool: recognizesTool,
    looksLikeError: looksLikeError, detectLhost: detectLhost, detectTarget: detectTarget,
    remapIps: remapIps, splitSession: splitSession, importSession: importSession,
    renderOutcome: renderOutcome, outcomeMessage: outcomeMessage, preview: preview,
    credFromCommand: credFromCommand, escalationCred: escalationCred,
    extractTool: extractTool, extractToolName: extractTool,
    setLastCopied: setLastCopied, getLastCopied: getLastCopied, getCopiedQueue: getCopiedQueue,
    ensureParsers: ensureParsers, ready: ready };
})(typeof globalThis !== 'undefined' ? globalThis : this);
