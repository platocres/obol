/*!
 * obol data - tool-stations.js - SUBSTITUTE tools grouped by the JOB they do.
 *
 * A station answers "I want to do X" (discover web content, crack these hashes, scan ports) and lets
 * the student pick the engine, with one line on why each exists. Switching engine keeps the shared
 * parameters (the wordlist, the ports) via each engine's sharedMap. This groups only SUBSTITUTES
 * (tools that do the same job): complements like smbclient vs smbmap stay separate cards. The default
 * engine can be fact-aware (whenFact). Presentation only: each engine is an existing Tool Builder, the
 * pack commands stay the source of truth. House style: no em or en dashes.
 *
 * `hue` names a lane CSS class (lane-web, lane-creds, lane-recon ...) for the station band colour.
 * `sharedParams` are the knobs carried across an engine swap; `sharedMap` maps each to that engine's
 * field id (omit when the field id is identical). Engines whose builder is not in the TOOLSET yet are
 * skipped by OBOL.toolkit.stationBuilders, so TC can append rustscan/masscan/db-shells here later.
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};

  OBOL.STATIONS = [
    {
      id: 'web-content',
      title: 'Web Content Discovery',
      job: 'Find hidden paths, files, and virtual hosts on a web server.',
      hue: 'web',
      sharedParams: ['wordlist', 'extensions', 'url'],
      defaultEngine: 'tb-ffuf',
      engines: [
        { builderId: 'tb-ffuf', tool: 'ffuf', label: 'ffuf', teach: 'Fastest, with the best noise filtering (-fs, -fc, -ac). The default pick.' },
        { builderId: 'tb-gobuster-ferox', tool: 'gobuster / feroxbuster', label: 'gobuster / feroxbuster', teach: 'Simple and dependable; feroxbuster auto-recurses into every folder it finds.', sharedMap: { url: 'target' } },
        { builderId: 'tb-wfuzz', tool: 'wfuzz', label: 'wfuzz', teach: 'Most flexible FUZZ placement: great for parameters and awkward vhost setups.', sharedMap: { url: 'target' } },
      ],
    },
    {
      id: 'crack-hashes',
      title: 'Crack Hashes',
      job: 'Recover plaintext passwords from captured hashes offline.',
      hue: 'creds',
      sharedParams: ['wordlist', 'hashfile'],
      defaultEngine: 'tb-hashcat',
      engines: [
        { builderId: 'tb-hashcat', tool: 'hashcat', label: 'hashcat', teach: 'GPU-fast. You give it the -m mode number for the exact hash type.', sharedMap: { hashfile: 'hashOrFile' } },
        { builderId: 'tb-john', tool: 'john', label: 'john', teach: 'No GPU needed, names formats in words (krb5asrep). The CPU fallback.', sharedMap: { hashfile: 'hashFile' } },
      ],
    },
    {
      id: 'port-scan',
      title: 'Port Scan',
      job: 'Find which TCP and UDP ports are open, then what services run on them.',
      hue: 'recon',
      sharedParams: ['ports'],
      defaultEngine: 'tb-nmap',
      engines: [
        { builderId: 'tb-nmap', tool: 'nmap', label: 'nmap', teach: 'The reference scanner: discovery, versions, and NSE scripts all in one.' },
        { builderId: 'tb-rustscan', tool: 'rustscan', label: 'rustscan', teach: 'Finds open ports in seconds, then hands them straight to nmap for the service scan.' },
        { builderId: 'tb-masscan', tool: 'masscan', label: 'masscan', teach: 'Internet-scale speed for a wide sweep. Keep the rate sane on shared labs.' },
      ],
    },
    {
      id: 'db-shell',
      title: 'Database Shell',
      job: 'Log in to a database you found and read it, or pivot to code execution.',
      hue: 'database',
      sharedParams: [],
      defaultEngine: 'tb-mssqlclient',
      engines: [
        { builderId: 'tb-mssqlclient', tool: 'impacket-mssqlclient', label: 'MSSQL', teach: 'Microsoft SQL Server: Windows auth, pass-the-hash, and the xp_cmdshell path to code execution.', whenFact: 'service.mssql' },
        { builderId: 'tb-mysql', tool: 'mysql', label: 'MySQL / MariaDB', teach: 'Read databases and tables; watch for file-read and UDF paths.', whenFact: 'service.mysql' },
        { builderId: 'tb-psql', tool: 'psql', label: 'PostgreSQL', teach: 'Connect via env PGPASSWORD; test the COPY-to-program code-execution path.', whenFact: 'service.postgresql' },
        { builderId: 'tb-redis-mongo-sqlite', tool: 'redis-cli / mongosh / sqlite3', label: 'Redis / Mongo / SQLite', teach: 'Inspect key-value stores, document collections, or local .db files.', whenFact: 'service.redis' },
      ],
    },
  ];

  OBOL.NXC_STATION = {
  "id": "nxc-station",
  "title": "NetExec Multi-Protocol Command & Module Station",
  "builderId": "tb-nxc",
  "job": "One tactical cockpit for all 10 NetExec protocols, 10 authentication modes, multi-host scope sweeps, built-in switches, and all 126 active -M modules with live -o options.",
  "protocols": [
    {
      "id": "smb",
      "label": "SMB",
      "defaultPort": 445,
      "ports": [
        445,
        139
      ],
      "summary": "Connects to Windows Server Message Block (SMB) and RPC named pipes to validate credentials, check SMB signing, list/spider file shares, enumerate users/groups/password policy, check CVEs/coercion, dump SAM/LSA/NTDS/DPAPI/LSASS secrets, stage files, and execute OS commands."
    },
    {
      "id": "ldap",
      "label": "LDAP",
      "defaultPort": 389,
      "ports": [
        389,
        636,
        3268,
        3269
      ],
      "summary": "Queries Active Directory Domain Services directly over LDAP/LDAPS for users, groups, descriptions, AS-REP roastable accounts, Kerberoastable SPNs, BloodHound CE graphs, delegation paths, ADCS templates, gMSA hashes, MAQ, and object DACLs."
    },
    {
      "id": "winrm",
      "label": "WinRM",
      "defaultPort": 5985,
      "ports": [
        5985,
        5986
      ],
      "summary": "Tests Windows Remote Management (PowerShell Remoting / WSMan) authentication, checks LAPS, runs non-interactive CMD (-x) or PowerShell (-X) commands, transfers files (--put-file/--get-file), and dumps SAM/LSA/DPAPI."
    },
    {
      "id": "mssql",
      "label": "MSSQL",
      "defaultPort": 1433,
      "ports": [
        1433
      ],
      "summary": "Authenticates to Microsoft SQL Server using either AD Windows Authentication (default) or local SQL logins (--local-auth, such as sa), runs SQL queries (-q), checks/exploits IMPERSONATE and TRUSTWORTHY privesc (-M mssql_priv), coerces UNC auth (-M mssql_coerce), and executes OS commands via xp_cmdshell (-x/-X)."
    },
    {
      "id": "rdp",
      "label": "RDP",
      "defaultPort": 3389,
      "ports": [
        3389
      ],
      "summary": "Validates Remote Desktop Protocol credentials across single hosts or subnets without opening a GUI window, captures pre-auth login-screen (--nla-screenshot) or authenticated desktop screenshots (--screenshot), and can execute commands over RDP clipboard/shell (-x/-X)."
    },
    {
      "id": "ssh",
      "label": "SSH",
      "defaultPort": 22,
      "ports": [
        22
      ],
      "summary": "Tests SSH password or private-key (--key-file) authentication across Linux/Windows OpenSSH hosts, checks sudo privileges (--sudo-check), transfers files (--put-file/--get-file), and executes shell commands (-x)."
    },
    {
      "id": "ftp",
      "label": "FTP",
      "defaultPort": 21,
      "ports": [
        21
      ],
      "summary": "Tests anonymous (-u \"\" -p \"\" / -u anonymous -p \"\") or credentialed FTP access, lists hidden and visible directory contents (--ls), prints remote files inline (--cat), and downloads/uploads files (--get / --put)."
    },
    {
      "id": "wmi",
      "label": "WMI",
      "defaultPort": 135,
      "ports": [
        135
      ],
      "summary": "Authenticates over DCOM/WMI (TCP 135 + dynamic RPC) to run WMI queries (--wmi-query), execute CMD/PowerShell (-x/-X) retrieving output via StdRegProv registry without SMB shares, and dump SAM/LSA/NTDS/DPAPI via VSS snapshots."
    },
    {
      "id": "vnc",
      "label": "VNC",
      "defaultPort": 5900,
      "ports": [
        5900,
        5901
      ],
      "summary": "Tests unauthenticated or password-protected VNC desktop servers, applies rate-limit sleep (--vnc-sleep), and captures live desktop screenshots (--screenshot) without opening a viewer."
    },
    {
      "id": "nfs",
      "label": "NFS",
      "defaultPort": 2049,
      "ports": [
        2049,
        111
      ],
      "summary": "Lists exported NFS shares and root_squash/no_root_squash permissions (--shares, --enum-shares), lists remote directories (--ls), reads files (--cat), uploads/downloads files (--put-file/--get-file), and modifies permissions (--chmod) without requiring local root mount privileges on Kali."
    }
  ],
  "scopes": [
    {
      "id": "active",
      "label": "Active Target",
      "hint": "Bound single target IP (auto-promoted to FQDN for Kerberos)."
    },
    {
      "id": "all_alive",
      "label": "All Alive Hosts",
      "hint": "Every discovered live host in the current engagement scope."
    },
    {
      "id": "matching_port",
      "label": "Matching Open Port",
      "hint": "Only hosts where the selected protocol port is confirmed open."
    },
    {
      "id": "untested_cred",
      "label": "Untested Hosts",
      "hint": "Hosts not yet verified as admin for the active credential."
    },
    {
      "id": "custom",
      "label": "Custom CIDR / File",
      "hint": "Enter a custom CIDR, space-separated host list, or targets.txt path."
    }
  ],
  "authModes": [
    {
      "id": "anonymous",
      "label": "Null / Anonymous",
      "badge": "-u '' -p ''",
      "protocols": [
        "smb",
        "ldap",
        "winrm",
        "mssql",
        "rdp",
        "ssh",
        "ftp",
        "wmi",
        "vnc",
        "nfs"
      ],
      "hint": "Unauthenticated null bind; auto-selected when 0 credentials are bound."
    },
    {
      "id": "guest",
      "label": "Guest",
      "badge": "-u guest -p ''",
      "protocols": [
        "smb",
        "ldap",
        "ftp",
        "mssql",
        "winrm",
        "rdp",
        "wmi",
        "vnc",
        "nfs"
      ],
      "hint": "Guest session probe; critical when SMB null bind fails with STATUS_ACCESS_DENIED."
    },
    {
      "id": "password",
      "label": "Password",
      "badge": "-u / -p",
      "protocols": [
        "smb",
        "ldap",
        "winrm",
        "mssql",
        "rdp",
        "ssh",
        "ftp",
        "wmi",
        "vnc"
      ],
      "hint": "Cleartext username + password (pair with --local-auth for local SAM or SQL sa)."
    },
    {
      "id": "ntlm",
      "label": "Pass-the-Hash",
      "badge": "-u / -H",
      "protocols": [
        "smb",
        "ldap",
        "winrm",
        "mssql",
        "rdp",
        "wmi"
      ],
      "hint": "Authenticate directly with an NTLM hash without cracking."
    },
    {
      "id": "kerberos-cache",
      "label": "Kerberos Cache",
      "badge": "-k --use-kcache",
      "protocols": [
        "smb",
        "ldap",
        "winrm",
        "mssql",
        "rdp",
        "wmi"
      ],
      "hint": "Uses KRB5CCNAME ticket cache, auto-switches target IP to FQDN, and binds --kdcHost."
    },
    {
      "id": "kerberos-aes",
      "label": "Kerberos AES",
      "badge": "--aesKey -k",
      "protocols": [
        "smb",
        "ldap",
        "winrm",
        "mssql",
        "rdp",
        "wmi"
      ],
      "hint": "Authenticate via 128/256-bit Kerberos AES key with FQDN + --kdcHost."
    },
    {
      "id": "pkinit-cert",
      "label": "PKINIT Cert",
      "badge": "--pfx-cert",
      "protocols": [
        "smb",
        "ldap",
        "winrm",
        "mssql",
        "wmi"
      ],
      "hint": "Authenticate with ADCS/Shadow Credentials PFX or PEM certificate (+ optional --unpac or --schannel)."
    },
    {
      "id": "laps-auto",
      "label": "LAPS Auto",
      "badge": "--laps",
      "protocols": [
        "smb",
        "winrm"
      ],
      "hint": "Query AD for the host LAPS password and authenticate in one step."
    },
    {
      "id": "ssh-key",
      "label": "SSH Key",
      "badge": "--key-file",
      "protocols": [
        "ssh"
      ],
      "hint": "Authenticate to SSH using a private key file (plus optional passphrase)."
    },
    {
      "id": "cred-stuffing",
      "label": "1:1 Cred List",
      "badge": "--no-bruteforce",
      "protocols": [
        "smb",
        "ldap",
        "winrm",
        "mssql",
        "rdp",
        "ssh",
        "ftp",
        "wmi",
        "vnc"
      ],
      "hint": "Lockout-safe 1-to-1 username:password file pairing with --continue-on-success."
    }
  ],
  "taskGroups": [
    {
      "id": "g1",
      "label": "Quick Recon & Shares",
      "shortLabel": "Recon & Shares",
      "hint": "Null/guest checks, shares, SMB signing, spidering, interfaces, and host inventory."
    },
    {
      "id": "g2",
      "label": "Users, Groups, RID & Password Policy",
      "shortLabel": "Users & Policy",
      "hint": "Account lists, group memberships, descriptions, RID cycling, and lockout thresholds."
    },
    {
      "id": "g3",
      "label": "Roasting, BloodHound & Delegation",
      "shortLabel": "Roast & Graph",
      "hint": "AS-REP, Kerberoasting, BloodHound collection, delegation paths, and MAQ."
    },
    {
      "id": "g4",
      "label": "Credentials, LSASS, DPAPI, LAPS & gMSA",
      "shortLabel": "Secrets & Loot",
      "hint": "Registry hives, LSA/NTDS, DPAPI, LAPS, gMSA, browser/app stores, and memory."
    },
    {
      "id": "g5",
      "label": "ADCS, ACLs & Object Write",
      "shortLabel": "ADCS & ACLs",
      "hint": "Certificate templates, KeyCredentialLink, DACL inspection, and object modifications."
    },
    {
      "id": "g6",
      "label": "Vuln, Coercion & Relay Checks",
      "shortLabel": "Vulns & Coerce",
      "hint": "Protocol CVE checks, RPC/WebDAV coercion pre-checks, signing/channel-binding posture."
    },
    {
      "id": "g7",
      "label": "Command Exec & File Transfer",
      "shortLabel": "Exec & Files",
      "hint": "Remote OS/SQL queries, sudoers checks, desktop capture, and file staging/retrieval."
    }
  ],
  "switches": [
    {
      "id": "sw-shares",
      "field": "doShares",
      "flag": "--shares",
      "protocols": [
        "smb",
        "nfs"
      ],
      "group": "g1",
      "label": "List Shares (--shares)",
      "plainEnglish": "Enumerate exported SMB or NFS shares and exact READ/WRITE permissions.",
      "privsBadge": "Null / User",
      "mintedFacts": [
        "smb.share",
        "nfs.export"
      ]
    },
    {
      "id": "sw-nfs-enum",
      "field": "doNfsEnumShares",
      "flag": "--enum-shares",
      "protocols": [
        "nfs"
      ],
      "group": "g1",
      "label": "Recursive NFS Tree (--enum-shares)",
      "plainEnglish": "Walk exported NFS directory trees and check root_squash / no_root_squash posture.",
      "privsBadge": "Null / Unauth",
      "mintedFacts": [
        "nfs.export"
      ]
    },
    {
      "id": "sw-ftpls",
      "field": "doFtpLs",
      "flag": "--ls",
      "protocols": [
        "ftp",
        "nfs"
      ],
      "group": "g1",
      "label": "Directory Listing (--ls)",
      "plainEnglish": "List visible and hidden files in the remote FTP or NFS directory.",
      "privsBadge": "Anon / User",
      "mintedFacts": [
        "ftp.anonymous"
      ],
      "argField": "lsPath",
      "argPlaceholder": "/ (optional path)"
    },
    {
      "id": "sw-users",
      "field": "doUsers",
      "flag": "--users",
      "protocols": [
        "smb",
        "ldap"
      ],
      "group": "g2",
      "label": "Enumerate Users (--users)",
      "plainEnglish": "List domain or local user accounts, descriptions, and bad-password metadata.",
      "privsBadge": "Null / User",
      "mintedFacts": [
        "ad.user_list",
        "credential.candidate"
      ]
    },
    {
      "id": "sw-active-users",
      "field": "doActiveUsers",
      "flag": "--active-users",
      "protocols": [
        "ldap"
      ],
      "group": "g2",
      "label": "Active Users Only (--active-users)",
      "plainEnglish": "Query LDAP strictly for enabled user accounts ready for Spray Planner.",
      "privsBadge": "Domain User",
      "mintedFacts": [
        "ad.user_list"
      ]
    },
    {
      "id": "sw-groups",
      "field": "doGroups",
      "flag": "--groups / --local-groups",
      "protocols": [
        "smb",
        "ldap"
      ],
      "group": "g2",
      "label": "Groups (--groups / --local-groups)",
      "plainEnglish": "List AD domain groups over LDAP or local SAM groups over SMB.",
      "privsBadge": "Domain User",
      "mintedFacts": [
        "ad.group_list"
      ]
    },
    {
      "id": "sw-loggedon",
      "field": "doLoggedOnUsers",
      "flag": "--loggedon-users",
      "protocols": [
        "smb"
      ],
      "group": "g2",
      "label": "Logged-On Users (--loggedon-users)",
      "plainEnglish": "Enumerate interactive and remote users currently logged onto the Windows host.",
      "privsBadge": "Local User / Admin",
      "mintedFacts": [
        "config.review"
      ]
    },
    {
      "id": "sw-passpol",
      "field": "doPassPol",
      "flag": "--pass-pol",
      "protocols": [
        "smb"
      ],
      "group": "g2",
      "label": "Password Policy (--pass-pol)",
      "plainEnglish": "Extract domain lockout threshold, observation window, and min length into Spray Planner.",
      "privsBadge": "Null / User",
      "mintedFacts": [
        "ad.password_policy",
        "config.review"
      ]
    },
    {
      "id": "sw-pso",
      "field": "doPso",
      "flag": "--pso",
      "protocols": [
        "ldap"
      ],
      "group": "g2",
      "label": "Fine-Grained PSO (--pso)",
      "plainEnglish": "Query Fine-Grained Password Settings Objects (msDS-PasswordSettings) that override default lockout thresholds.",
      "privsBadge": "Domain User",
      "mintedFacts": [
        "ad.password_policy",
        "config.review"
      ]
    },
    {
      "id": "sw-rid",
      "field": "doRidBrute",
      "flag": "--rid-brute",
      "protocols": [
        "smb"
      ],
      "group": "g2",
      "label": "RID Brute (--rid-brute)",
      "plainEnglish": "Cycle relative IDs over LSA RPC to enumerate every domain user and group via Null/Guest.",
      "privsBadge": "Null / Guest",
      "mintedFacts": [
        "ad.user_list",
        "ad.group_list"
      ]
    },
    {
      "id": "sw-asrep",
      "field": "doAsrep",
      "flag": "--asreproast",
      "protocols": [
        "ldap"
      ],
      "group": "g3",
      "label": "AS-REP Roast (--asreproast)",
      "plainEnglish": "Extract crackable AS-REP hashes (Hashcat -m 18200) for accounts without Kerberos pre-auth.",
      "privsBadge": "Null / User",
      "mintedFacts": [
        "hash.asrep",
        "ad.asrep_roastable"
      ],
      "argField": "asrepOut",
      "argPlaceholder": "loot/asrep.hashes"
    },
    {
      "id": "sw-kerberoast",
      "field": "doKerberoast",
      "flag": "--kerberoasting",
      "protocols": [
        "ldap"
      ],
      "group": "g3",
      "label": "Kerberoast (--kerberoasting)",
      "plainEnglish": "Request crackable TGS tickets (Hashcat -m 13100) for SPN-bearing service accounts.",
      "privsBadge": "Domain User",
      "mintedFacts": [
        "hash.tgs",
        "ad.kerberoastable"
      ],
      "argField": "kerbOut",
      "argPlaceholder": "loot/kerberoast.hashes"
    },
    {
      "id": "sw-bloodhound",
      "field": "doBloodhound",
      "flag": "--bloodhound",
      "protocols": [
        "ldap"
      ],
      "group": "g3",
      "label": "BloodHound Collect (--bloodhound)",
      "plainEnglish": "Run remote BloodHound CE graph collection over LDAP + DC DNS.",
      "privsBadge": "Domain User",
      "mintedFacts": [
        "ad.bloodhound_collected"
      ],
      "argField": "bhCollection",
      "argPlaceholder": "All"
    },
    {
      "id": "sw-deleg",
      "field": "doDelegation",
      "flag": "--find-delegation",
      "protocols": [
        "ldap"
      ],
      "group": "g3",
      "label": "Find Delegation (--find-delegation)",
      "plainEnglish": "Discover Unconstrained, Constrained, and Resource-Based Constrained Delegation paths.",
      "privsBadge": "Domain User",
      "mintedFacts": [
        "ad.delegation"
      ]
    },
    {
      "id": "sw-sam",
      "field": "doSam",
      "flag": "--sam",
      "protocols": [
        "smb",
        "winrm",
        "mssql",
        "wmi"
      ],
      "group": "g4",
      "label": "Dump SAM Hashes (--sam)",
      "plainEnglish": "Dump local SAM account NTLM hashes from registry hives.",
      "privsBadge": "Local Admin",
      "mintedFacts": [
        "hash.ntlm",
        "credential.ntlm_hash",
        "credential.available"
      ]
    },
    {
      "id": "sw-lsa",
      "field": "doLsa",
      "flag": "--lsa",
      "protocols": [
        "smb",
        "winrm",
        "mssql",
        "wmi"
      ],
      "group": "g4",
      "label": "Dump LSA Secrets (--lsa)",
      "plainEnglish": "Extract LSA service account cleartext passwords, autologon secrets, and cached logons.",
      "privsBadge": "Local Admin",
      "mintedFacts": [
        "credential.plaintext",
        "credential.available",
        "hash.mscache"
      ]
    },
    {
      "id": "sw-dpapi",
      "field": "doDpapi",
      "flag": "--dpapi",
      "protocols": [
        "smb",
        "winrm",
        "wmi"
      ],
      "group": "g4",
      "label": "Dump DPAPI Vault (--dpapi)",
      "plainEnglish": "Decrypt Windows Vault, Credential Manager, and saved browser secrets remotely (optionally supply --mkfile).",
      "privsBadge": "Local Admin",
      "mintedFacts": [
        "credential.plaintext",
        "credential.available"
      ],
      "argField": "dpapiMkfile",
      "argPlaceholder": "Optional masterkeys file (--mkfile)"
    },
    {
      "id": "sw-ntds",
      "field": "doNtds",
      "flag": "--ntds",
      "protocols": [
        "smb",
        "wmi"
      ],
      "group": "g4",
      "label": "DCSync NTDS (--ntds)",
      "plainEnglish": "Replicate domain password hashes from a DC via DRSUAPI or VSS (optionally target a single --user).",
      "privsBadge": "DC Admin",
      "mintedFacts": [
        "hash.ntlm",
        "hash.krbtgt",
        "credential.available"
      ],
      "argField": "ntdsUser",
      "argPlaceholder": "Optional single user (e.g. krbtgt)"
    },
    {
      "id": "sw-laps",
      "field": "doLaps",
      "flag": "--laps",
      "protocols": [
        "smb",
        "winrm"
      ],
      "group": "g4",
      "label": "Read LAPS (--laps)",
      "plainEnglish": "Retrieve local administrator LAPS / Windows LAPS cleartext passwords.",
      "privsBadge": "LAPS Reader",
      "mintedFacts": [
        "credential.plaintext",
        "credential.available",
        "ad.laps_readable"
      ]
    },
    {
      "id": "sw-gmsa",
      "field": "doGmsa",
      "flag": "--gmsa",
      "protocols": [
        "ldap"
      ],
      "group": "g4",
      "label": "Read gMSA (--gmsa)",
      "plainEnglish": "Extract Group Managed Service Account msDS-ManagedPassword NTLM hashes over LDAPS.",
      "privsBadge": "gMSA Reader",
      "mintedFacts": [
        "hash.ntlm",
        "credential.available",
        "ad.gmsa_readable"
      ]
    },
    {
      "id": "sw-sccm",
      "field": "doSccm",
      "flag": "--sccm",
      "protocols": [
        "smb",
        "wmi"
      ],
      "group": "g4",
      "label": "Dump Local SCCM (--sccm)",
      "plainEnglish": "Decrypt locally cached SCCM / MECM Network Access Account (NAA) credentials.",
      "privsBadge": "Local Admin",
      "mintedFacts": [
        "sccm.enumerated",
        "ad.sccm_candidates",
        "credential.candidate"
      ]
    },
    {
      "id": "sw-sudocheck",
      "field": "doSudoCheck",
      "flag": "--sudo-check",
      "protocols": [
        "ssh"
      ],
      "group": "g7",
      "label": "SSH Sudo Check (--sudo-check)",
      "plainEnglish": "Test whether the SSH login password grants sudo privileges on the remote Linux host.",
      "privsBadge": "SSH User",
      "mintedFacts": [
        "linux.sudo",
        "access.admin"
      ]
    },
    {
      "id": "sw-rdpshot",
      "field": "doRdpScreenshot",
      "flag": "--screenshot",
      "protocols": [
        "rdp",
        "vnc"
      ],
      "group": "g7",
      "label": "Desktop Screenshot (--screenshot)",
      "plainEnglish": "Capture a PNG screenshot of the remote RDP or VNC desktop without opening a GUI client.",
      "privsBadge": "RDP / VNC User",
      "mintedFacts": [
        "config.review"
      ]
    },
    {
      "id": "sw-sqlq",
      "field": "doMssqlQuery",
      "flag": "-q",
      "protocols": [
        "mssql"
      ],
      "group": "g7",
      "label": "Run SQL Query (-q)",
      "plainEnglish": "Execute a T-SQL query over TDS (check sysadmin, linked servers, databases).",
      "privsBadge": "SQL Login",
      "mintedFacts": [
        "db.session",
        "mssql.linked_servers"
      ],
      "argField": "mssqlQuery",
      "argPlaceholder": "SELECT SYSTEM_USER, IS_SRVROLEMEMBER('sysadmin');"
    },
    {
      "id": "sw-execcmd",
      "field": "doExecCmd",
      "flag": "-x",
      "protocols": [
        "smb",
        "winrm",
        "mssql",
        "ssh",
        "rdp",
        "wmi"
      ],
      "group": "g7",
      "label": "Execute OS Command (-x)",
      "plainEnglish": "Run a single non-interactive shell / cmd.exe command on the target.",
      "privsBadge": "Admin / Shell",
      "mintedFacts": [
        "foothold.windows",
        "foothold.linux"
      ],
      "argField": "command",
      "argPlaceholder": "whoami /all"
    },
    {
      "id": "sw-execps",
      "field": "doExecPs",
      "flag": "-X",
      "protocols": [
        "smb",
        "winrm",
        "mssql",
        "rdp",
        "wmi"
      ],
      "group": "g7",
      "label": "Execute PowerShell (-X)",
      "plainEnglish": "Run a single PowerShell command on the remote Windows host.",
      "privsBadge": "Local Admin",
      "mintedFacts": [
        "foothold.windows"
      ],
      "argField": "powershell",
      "argPlaceholder": "$PSVersionTable"
    },
    {
      "id": "sw-putfile",
      "field": "doPutFile",
      "flag": "--put-file",
      "protocols": [
        "smb",
        "winrm",
        "mssql",
        "ssh",
        "ftp",
        "nfs"
      ],
      "group": "g7",
      "label": "Upload File (--put-file / --put)",
      "plainEnglish": "Stage a local tool or payload file directly onto the remote host over the active protocol.",
      "privsBadge": "Write / Admin",
      "mintedFacts": [],
      "pairFields": [
        "putFileSrc",
        "putFileDst"
      ],
      "pairPlaceholders": [
        "Local source (e.g. winPEASx64.exe)",
        "Remote dest (e.g. C:\\Windows\\Temp\\wp.exe)"
      ]
    },
    {
      "id": "sw-getfile",
      "field": "doGetFile",
      "flag": "--get-file",
      "protocols": [
        "smb",
        "winrm",
        "mssql",
        "ssh",
        "ftp",
        "wmi",
        "nfs"
      ],
      "group": "g7",
      "label": "Download File (--get-file / --get)",
      "plainEnglish": "Retrieve a remote config, backup, database, or flag file directly to Kali.",
      "privsBadge": "Read / Admin",
      "mintedFacts": [],
      "pairFields": [
        "getFileSrc",
        "getFileDst"
      ],
      "pairPlaceholders": [
        "Remote source (e.g. C:\\backups\\web.config)",
        "Local dest (e.g. loot/web.config)"
      ]
    }
  ],
  "modules": [
    {
      "name": "adcs",
      "protocols": [
        "ldap"
      ],
      "group": "g5",
      "tier": 2,
      "plainEnglish": "Queries Active Directory LDAP for Enterprise Certificate Authorities (PKI Enrollment Services) and published certificate templates.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": [
        {
          "key": "SERVER",
          "defaultValue": "",
          "required": false,
          "placeholder": "server",
          "description": "Target server IP or hostname (CA server filter on adcs, or attacker SMB/UNC listener IP on slinky/scuffy/drop-library-ms)."
        },
        {
          "key": "BASE_DN",
          "defaultValue": "",
          "required": false,
          "placeholder": "base_dn",
          "description": "Custom LDAP search base Distinguished Name (for example DC=corp,DC=local) instead of the root naming context."
        }
      ]
    },
    {
      "name": "add-computer",
      "protocols": [
        "smb",
        "ldap"
      ],
      "group": "g5",
      "tier": 2,
      "plainEnglish": "Creates, updates, or deletes a domain machine account (e.g. FAKEPC$) over SAMR (SMB) or LDAPS when MachineAccountQuota > 0.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": [
        {
          "key": "DELETE",
          "defaultValue": "",
          "required": false,
          "placeholder": "delete",
          "description": "Delete/cleanup mode (true/false) to remove a created computer account, registry key, or staged file."
        },
        {
          "key": "CHANGEPW",
          "defaultValue": "",
          "required": false,
          "placeholder": "changepw",
          "description": "Update the password of an existing computer account instead of creating a new one (true/false)."
        },
        {
          "key": "NAME",
          "defaultValue": "",
          "required": false,
          "placeholder": "name",
          "description": "Target object or file name (computer account name on add-computer, or shortcut/library filename on slinky/scuffy/drop-library-ms)."
        },
        {
          "key": "PASSWORD",
          "defaultValue": "",
          "required": false,
          "placeholder": "password",
          "description": "Password value to set or use for decryption (machine account password on add-computer, or custom mRemoteNG master password)."
        }
      ]
    },
    {
      "name": "aws-credentials",
      "protocols": [
        "ssh",
        "smb",
        "winrm"
      ],
      "group": "g4",
      "tier": 2,
      "plainEnglish": "Search for aws credentials files. over SSH/SMB/WINRM.",
      "privsBadge": "Auth User",
      "mintedFacts": [],
      "options": [
        {
          "key": "SEARCH_PATH_LINUX",
          "defaultValue": "",
          "required": false,
          "placeholder": "search_path_linux",
          "description": "Linux filesystem directory path to search for credential files."
        },
        {
          "key": "SEARCH_PATH_WIN",
          "defaultValue": "",
          "required": false,
          "placeholder": "search_path_win",
          "description": "Windows filesystem directory path to search for credential files."
        }
      ]
    },
    {
      "name": "backup_operator",
      "protocols": [
        "smb"
      ],
      "group": "g2",
      "tier": 3,
      "plainEnglish": "Exploits membership in Backup Operators (SeBackupPrivilege over SMB RegSaveKey) to dump SAM, SYSTEM, SECURITY, or DC NTDS.dit without full Administrators membership!",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "badsuccessor",
      "protocols": [
        "ldap"
      ],
      "group": "g5",
      "tier": 3,
      "plainEnglish": "Checks Windows Server 2025 Active Directory OUs for vulnerable delegated Managed Service Account (dMSA) creation permissions (BadSuccessor).",
      "privsBadge": "Write ACL",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "bitlocker",
      "protocols": [
        "smb",
        "wmi"
      ],
      "group": "g4",
      "tier": 3,
      "plainEnglish": "Enumerating BitLocker Status on target(s) If it is enabled or disabled. over SMB/WMI.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "certipy-find",
      "protocols": [
        "ldap"
      ],
      "group": "g5",
      "tier": 2,
      "plainEnglish": "Runs an integrated Certipy-style ADCS vulnerability scan directly over NetExec LDAP, highlighting vulnerable templates (ESC1-ESC8+) by default.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": [
        {
          "key": "VULN",
          "defaultValue": "",
          "required": false,
          "placeholder": "vuln",
          "description": "Filter Certipy ADCS scan output to vulnerable certificate templates only (true/false; defaults to true)."
        },
        {
          "key": "ENABLED",
          "defaultValue": "",
          "required": false,
          "placeholder": "enabled",
          "description": "Filter Certipy ADCS scan output to enabled certificate templates only (true/false)."
        },
        {
          "key": "JSON",
          "defaultValue": "",
          "required": false,
          "placeholder": "json",
          "description": "Export module results in JSON format (true/false or output filename)."
        },
        {
          "key": "CSV",
          "defaultValue": "",
          "required": false,
          "placeholder": "csv",
          "description": "Export module results in CSV format (true/false or output filename)."
        },
        {
          "key": "TEXT",
          "defaultValue": "",
          "required": false,
          "placeholder": "text",
          "description": "Save plain-text report output or search text filter."
        }
      ]
    },
    {
      "name": "change-password",
      "protocols": [
        "smb"
      ],
      "group": "g5",
      "tier": 3,
      "plainEnglish": "Changes a user own expired password (STATUS_PASSWORD_MUST_CHANGE) or resets another user password when holding ForceChangePassword ACL rights over SMB/SAMR.",
      "privsBadge": "Auth User",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "coerce_plus",
      "protocols": [
        "smb"
      ],
      "group": "g6",
      "tier": 2,
      "plainEnglish": "Checks or triggers all major RPC coercion vectors (PetitPotam MS-EFSR, PrinterBug MS-RPRN, DFSCoerce MS-DFSNM, ShadowCoerce MS-FSRVP, MSEven) in one unified module.",
      "privsBadge": "User / Guest",
      "mintedFacts": [],
      "options": [
        {
          "key": "LISTENER",
          "defaultValue": "",
          "required": false,
          "placeholder": "listener",
          "description": "Attacker listener IP or hostname (Kali LHOST running Responder or impacket-ntlmrelayx) to receive coerced authentication."
        },
        {
          "key": "L",
          "defaultValue": "",
          "required": false,
          "placeholder": "l",
          "description": "Short alias for LISTENER: attacker IP or WebDAV host receiving coerced NTLM/Kerberos authentication."
        },
        {
          "key": "ALWAYS",
          "defaultValue": "",
          "required": false,
          "placeholder": "always",
          "description": "Continue trying all RPC coercion methods even after one method succeeds (true/false)."
        },
        {
          "key": "METHOD",
          "defaultValue": "",
          "required": false,
          "placeholder": "method",
          "description": "Execution, coercion, or LSASS dump technique (for example PetitPotam/Printerbug/DFSCoerce on coerce_plus, or comsvcs/dllinject/procdump on lsassy)."
        },
        {
          "key": "M",
          "defaultValue": "",
          "required": false,
          "placeholder": "m",
          "description": "Short alias for METHOD (select specific coercion or log-extraction method)."
        }
      ]
    },
    {
      "name": "daclread",
      "protocols": [
        "ldap"
      ],
      "group": "g5",
      "tier": 2,
      "plainEnglish": "Reads Discretionary Access Control Lists (DACLs/ACEs) on targeted AD objects over LDAP to pinpoint GenericAll, GenericWrite, WriteDacl, WriteOwner, ForceChangePassword, or AddMember rights.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": [
        {
          "key": "PRINCIPAL",
          "defaultValue": "",
          "required": false,
          "placeholder": "principal",
          "description": "Security principal (sAMAccountName or SID) whose granted ACL/ACE permissions you want to filter in daclread."
        },
        {
          "key": "ACTION",
          "defaultValue": "",
          "required": false,
          "placeholder": "action",
          "description": "Operation mode for the module (for example enum/privesc/rollback on mssql_priv, add/list/clear on shadow-creds, read/backup on daclread, or enable/disable on wdigest/enable_cmdshell)."
        },
        {
          "key": "ACE_TYPE",
          "defaultValue": "",
          "required": false,
          "placeholder": "ace_type",
          "description": "Filter DACL output by ACE type (allowed or denied) in daclread."
        },
        {
          "key": "RIGHTS",
          "defaultValue": "",
          "required": false,
          "placeholder": "rights",
          "description": "Filter DACL output by specific permission name (for example GenericAll, GenericWrite, WriteDacl, ForceChangePassword) in daclread."
        },
        {
          "key": "RIGHTS_GUID",
          "defaultValue": "",
          "required": false,
          "placeholder": "rights_guid",
          "description": "Filter DACL output by extended-right or schema GUID in daclread."
        }
      ]
    },
    {
      "name": "dns-nonsecure",
      "protocols": [
        "ldap"
      ],
      "group": "g2",
      "tier": 3,
      "plainEnglish": "Detects DNS zones that allow nonsecure dynamic updates over LDAP.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "dpapi_hash",
      "protocols": [
        "smb",
        "wmi",
        "winrm",
        "mssql"
      ],
      "group": "g4",
      "tier": 2,
      "plainEnglish": "Remotely dump Dpapi hash based on masterkeys over SMB/WMI/WINRM/MSSQL.",
      "privsBadge": "Auth User",
      "mintedFacts": [],
      "options": [
        {
          "key": "OUTPUTFILE",
          "defaultValue": "",
          "required": false,
          "placeholder": "outputfile",
          "description": "Local file path on Kali where extracted hashes or script paths are written."
        }
      ]
    },
    {
      "name": "drop-library-ms",
      "protocols": [
        "smb"
      ],
      "group": "g6",
      "tier": 2,
      "plainEnglish": "Creates and uploads an arbitrary .library-ms on writable shares, leveraging CVE-2025-24054 for looting NTLMv2 hash over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "IGNORE",
          "defaultValue": "",
          "required": false,
          "placeholder": "ignore",
          "description": "Comma-separated share or directory names to skip during share spidering or lure deployment."
        },
        {
          "key": "CLEANUP",
          "defaultValue": "",
          "required": false,
          "placeholder": "cleanup",
          "description": "Remove previously dropped lure files (.lnk, .scf, .library-ms) from writable SMB shares (true/false)."
        },
        {
          "key": "NAME",
          "defaultValue": "",
          "required": false,
          "placeholder": "name",
          "description": "Target object or file name (computer account name on add-computer, or shortcut/library filename on slinky/scuffy/drop-library-ms)."
        },
        {
          "key": "SERVER",
          "defaultValue": "",
          "required": false,
          "placeholder": "server",
          "description": "Target server IP or hostname (CA server filter on adcs, or attacker SMB/UNC listener IP on slinky/scuffy/drop-library-ms)."
        }
      ]
    },
    {
      "name": "drop-sc",
      "protocols": [
        "smb"
      ],
      "group": "g6",
      "tier": 2,
      "plainEnglish": "Drop a searchConnector-ms file on each writable share over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "CLEANUP",
          "defaultValue": "",
          "required": false,
          "placeholder": "cleanup",
          "description": "Remove previously dropped lure files (.lnk, .scf, .library-ms) from writable SMB shares (true/false)."
        },
        {
          "key": "URL",
          "defaultValue": "",
          "required": false,
          "placeholder": "url",
          "description": "Remote payload or WebDAV/HTTP URL used by drop-sc or web_delivery."
        },
        {
          "key": "SHARE",
          "defaultValue": "",
          "required": false,
          "placeholder": "share",
          "description": "Specific SMB share name to target instead of scanning all writable shares."
        },
        {
          "key": "FILENAME",
          "defaultValue": "",
          "required": false,
          "placeholder": "filename",
          "description": "Remote filename to create or search on the target share."
        }
      ]
    },
    {
      "name": "dump-computers",
      "protocols": [
        "ldap"
      ],
      "group": "g4",
      "tier": 2,
      "plainEnglish": "Dumps FQDN and OS of all computers in the domain over LDAP.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": [
        {
          "key": "OUTPUT",
          "defaultValue": "",
          "required": false,
          "placeholder": "output",
          "description": "Local output path or format for exported computer/domain records."
        },
        {
          "key": "TYPE",
          "defaultValue": "",
          "required": false,
          "placeholder": "type",
          "description": "Output format or registry value type (for example REG_SZ, REG_DWORD)."
        }
      ]
    },
    {
      "name": "empire_exec",
      "protocols": [
        "smb",
        "mssql"
      ],
      "group": "g7",
      "tier": 2,
      "plainEnglish": "Uses Empire over SMB/MSSQL.",
      "privsBadge": "Auth User",
      "mintedFacts": [],
      "options": [
        {
          "key": "SSL",
          "defaultValue": "",
          "required": false,
          "placeholder": "ssl",
          "description": "Enable TLS/HTTPS transport for payload staging (true/false)."
        },
        {
          "key": "OBFUSCATE",
          "defaultValue": "",
          "required": false,
          "placeholder": "obfuscate",
          "description": "Obfuscate generated PowerShell launcher script before execution (true/false)."
        },
        {
          "key": "LISTENER",
          "defaultValue": "",
          "required": false,
          "placeholder": "listener",
          "description": "Attacker listener IP or hostname (Kali LHOST running Responder or impacket-ntlmrelayx) to receive coerced authentication."
        }
      ]
    },
    {
      "name": "enable_cmdshell",
      "protocols": [
        "mssql"
      ],
      "group": "g7",
      "tier": 2,
      "plainEnglish": "Explicitly toggles sp_configure show advanced options + xp_cmdshell on or off on the direct MSSQL server.",
      "privsBadge": "SQL Login",
      "mintedFacts": [],
      "options": [
        {
          "key": "ACTION",
          "defaultValue": "",
          "required": false,
          "placeholder": "action",
          "description": "Operation mode for the module (for example enum/privesc/rollback on mssql_priv, add/list/clear on shadow-creds, read/backup on daclread, or enable/disable on wdigest/enable_cmdshell)."
        }
      ]
    },
    {
      "name": "entra-id",
      "protocols": [
        "ldap"
      ],
      "group": "g2",
      "tier": 3,
      "plainEnglish": "Find the Entra ID sync server over LDAP.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "enum_av",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Identifies installed Antivirus / EDR / Defender products on remote Windows hosts via unprivileged LsarLookupNames named-pipe SID checks.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "enum_ca",
      "protocols": [
        "smb"
      ],
      "group": "g5",
      "tier": 3,
      "plainEnglish": "Anonymously uses RPC endpoints to hunt for ADCS CAs over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "enum_cve",
      "protocols": [
        "smb"
      ],
      "group": "g6",
      "tier": 2,
      "plainEnglish": "Reads OS build and Update Build Revision (UBR) from remote registry and flags unpatched Windows/SMB CVEs (ZeroLogon, PrintNightmare, noPac, PetitPotam, NTLM reflection).",
      "privsBadge": "User / Guest",
      "mintedFacts": [],
      "options": [
        {
          "key": "CVE",
          "defaultValue": "",
          "required": false,
          "placeholder": "cve",
          "description": "Filter vulnerability check to a specific CVE identifier (for example CVE-2020-1472 or CVE-2021-1675)."
        }
      ]
    },
    {
      "name": "enum_dns",
      "protocols": [
        "smb",
        "wmi"
      ],
      "group": "g1",
      "tier": 2,
      "plainEnglish": "Uses WMI to dump DNS from an AD DNS Server over SMB/WMI.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "DOMAIN",
          "defaultValue": "",
          "required": false,
          "placeholder": "domain",
          "description": "Target DNS domain zone name to enumerate in enum_dns."
        }
      ]
    },
    {
      "name": "enum_impersonate",
      "protocols": [
        "mssql"
      ],
      "group": "g2",
      "tier": 3,
      "plainEnglish": "Enumerate users with impersonation privileges over MSSQL.",
      "privsBadge": "SQL Login",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "enum_interfaces",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Reads TCP/IP adapter IP addresses, subnet masks, and gateways from remote Windows registry to spot dual-homed pivot hosts!",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "enum_links",
      "protocols": [
        "mssql"
      ],
      "group": "g7",
      "tier": 3,
      "plainEnglish": "Enumerates MSSQL Linked Servers (sp_linkedservers) and mapped remote login contexts.",
      "privsBadge": "SQL Login",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "enum_logins",
      "protocols": [
        "mssql"
      ],
      "group": "g2",
      "tier": 3,
      "plainEnglish": "Enumerate SQL Server logins (SQL, Domain, Local users) over MSSQL.",
      "privsBadge": "SQL Login",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "eventlog_creds",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 2,
      "plainEnglish": "Extracting Credentials From Windows Logs (Event ID: 4688 and SYSMON) over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "METHOD",
          "defaultValue": "",
          "required": false,
          "placeholder": "method",
          "description": "Execution, coercion, or LSASS dump technique (for example PetitPotam/Printerbug/DFSCoerce on coerce_plus, or comsvcs/dllinject/procdump on lsassy)."
        },
        {
          "key": "M",
          "defaultValue": "",
          "required": false,
          "placeholder": "m",
          "description": "Short alias for METHOD (select specific coercion or log-extraction method)."
        },
        {
          "key": "LIMIT",
          "defaultValue": "",
          "required": false,
          "placeholder": "limit",
          "description": "Maximum number of Windows Event Log entries to inspect."
        },
        {
          "key": "L",
          "defaultValue": "",
          "required": false,
          "placeholder": "l",
          "description": "Short alias for LIMIT: maximum number of Windows Event Log entries to scan."
        }
      ]
    },
    {
      "name": "example module",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "I do something over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "exec_on_link",
      "protocols": [
        "mssql"
      ],
      "group": "g7",
      "tier": 2,
      "plainEnglish": "Executes OS commands on a remote Linked SQL Server via AT / OPENQUERY xp_cmdshell.",
      "privsBadge": "SQL Login",
      "mintedFacts": [],
      "options": [
        {
          "key": "LINKED_SERVER",
          "defaultValue": "",
          "required": false,
          "placeholder": "linked_server",
          "description": "Name of the remote MSSQL Linked Server to execute commands against via exec_on_link."
        },
        {
          "key": "COMMAND",
          "defaultValue": "",
          "required": false,
          "placeholder": "command",
          "description": "Operating system or shell command to execute on the target or linked server."
        }
      ]
    },
    {
      "name": "find-computer",
      "protocols": [
        "ldap"
      ],
      "group": "g3",
      "tier": 2,
      "plainEnglish": "Finds computers in the domain via the provided text over LDAP.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": [
        {
          "key": "TEXT",
          "defaultValue": "",
          "required": false,
          "placeholder": "text",
          "description": "Save plain-text report output or search text filter."
        }
      ]
    },
    {
      "name": "get-desc-users",
      "protocols": [
        "ldap"
      ],
      "group": "g2",
      "tier": 2,
      "plainEnglish": "Dumps non-empty description attributes across all AD user objects over LDAP to catch hardcoded onboarding/service passwords.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": [
        {
          "key": "FILTER",
          "defaultValue": "",
          "required": false,
          "placeholder": "filter",
          "description": "Substring or regex filter applied to user attributes (description, info, or scriptPath)."
        },
        {
          "key": "MINLENGTH",
          "defaultValue": "",
          "required": false,
          "placeholder": "minlength",
          "description": "Minimum character length filter when scanning user description attributes."
        },
        {
          "key": "PASSWORDPOLICY",
          "defaultValue": "",
          "required": false,
          "placeholder": "passwordpolicy",
          "description": "Filter user descriptions that satisfy domain password complexity rules (true/false)."
        }
      ]
    },
    {
      "name": "get-info-users",
      "protocols": [
        "ldap"
      ],
      "group": "g2",
      "tier": 2,
      "plainEnglish": "Reads the AD LDAP info (Notes / Telephones tab) attribute across all users, a frequent hiding spot for temporary exam passwords missed by description-only checks!",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": [
        {
          "key": "FILTER",
          "defaultValue": "",
          "required": false,
          "placeholder": "filter",
          "description": "Substring or regex filter applied to user attributes (description, info, or scriptPath)."
        }
      ]
    },
    {
      "name": "get-network",
      "protocols": [
        "ldap"
      ],
      "group": "g2",
      "tier": 2,
      "plainEnglish": "Query all DNS records with the corresponding IP from the domain. over LDAP.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": [
        {
          "key": "ALL",
          "defaultValue": "",
          "required": false,
          "placeholder": "all",
          "description": "Return all DNS host and subnet records from AD DNS zones (true/false)."
        },
        {
          "key": "ONLY_HOSTS",
          "defaultValue": "",
          "required": false,
          "placeholder": "only_hosts",
          "description": "Return only host A/AAAA records without extra metadata in get-network (true/false)."
        }
      ]
    },
    {
      "name": "get-scriptpath",
      "protocols": [
        "ldap"
      ],
      "group": "g2",
      "tier": 2,
      "plainEnglish": "Get the scriptPath attribute of all users. over LDAP.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": [
        {
          "key": "FILTER",
          "defaultValue": "",
          "required": false,
          "placeholder": "filter",
          "description": "Substring or regex filter applied to user attributes (description, info, or scriptPath)."
        },
        {
          "key": "OUTPUTFILE",
          "defaultValue": "",
          "required": false,
          "placeholder": "outputfile",
          "description": "Local file path on Kali where extracted hashes or script paths are written."
        }
      ]
    },
    {
      "name": "get-unixUserPassword",
      "protocols": [
        "ldap"
      ],
      "group": "g4",
      "tier": 3,
      "plainEnglish": "Reads the POSIX unixUserPassword / msSFU30Password LDAP attribute on AD users.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "get-userPassword",
      "protocols": [
        "ldap"
      ],
      "group": "g4",
      "tier": 3,
      "plainEnglish": "Reads the LDAP userPassword attribute on AD objects.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "get_netconnections",
      "protocols": [
        "smb",
        "wmi"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Uses WMI to query network connections. over SMB/WMI.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "gpp_autologin",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 3,
      "plainEnglish": "Searches SYSVOL GPO Registry.xml policies for DefaultUserName / DefaultPassword / DefaultDomainName cleartext Windows autologon credentials.",
      "privsBadge": "User / Guest",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "gpp_password",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 3,
      "plainEnglish": "Scans SYSVOL Group Policy Preferences XML files (Groups.xml, Services.xml, Scheduledtasks.xml, DataSources.xml) and decrypts AES-256 cpassword attributes.",
      "privsBadge": "User / Guest",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "gpp_privileges",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Extracts privileges assigned via GPOs and resolves SIDs via LDAP. over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "groupmembership",
      "protocols": [
        "ldap"
      ],
      "group": "g2",
      "tier": 2,
      "plainEnglish": "Queries all direct and nested Active Directory groups that a specified user or computer belongs to over LDAP.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": [
        {
          "key": "USER",
          "defaultValue": "",
          "required": false,
          "placeholder": "user",
          "description": "Target username (sAMAccountName) to inspect (for example groupmembership, whoami, keepass_trigger, or change-password)."
        }
      ]
    },
    {
      "name": "handlekatz",
      "protocols": [
        "smb"
      ],
      "group": "g7",
      "tier": 2,
      "plainEnglish": "Get lsass dump using handlekatz64 and parse the result with pypykatz over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "HANDLEKATZ_PATH",
          "defaultValue": "",
          "required": false,
          "placeholder": "handlekatz_path",
          "description": "Local Kali path to the HandleKatz binary uploaded during LSASS credential dumping."
        },
        {
          "key": "HANDLEKATZ_EXE_NAME",
          "defaultValue": "",
          "required": false,
          "placeholder": "handlekatz_exe_name",
          "description": "Remote filename used on the target when staging HandleKatz."
        },
        {
          "key": "TMP_DIR",
          "defaultValue": "",
          "required": false,
          "placeholder": "tmp_dir",
          "description": "Temporary writable directory on the Windows target (for example C:\\Windows\\Temp) used during dump staging."
        },
        {
          "key": "DIR_RESULT",
          "defaultValue": "",
          "required": false,
          "placeholder": "dir_result",
          "description": "Local Kali directory where retrieved LSASS dumps or NTDS files are stored."
        }
      ]
    },
    {
      "name": "hash_spider",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 2,
      "plainEnglish": "Dump lsass recursively from a given hash using BH to find local admins over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "METHOD",
          "defaultValue": "",
          "required": false,
          "placeholder": "method",
          "description": "Execution, coercion, or LSASS dump technique (for example PetitPotam/Printerbug/DFSCoerce on coerce_plus, or comsvcs/dllinject/procdump on lsassy)."
        }
      ]
    },
    {
      "name": "hyperv-host",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Performs a registry query on the VM to lookup its HyperV Host over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "iis",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 3,
      "plainEnglish": "Runs appcmd.exe list apppool /text:* on remote IIS servers to extract cleartext custom Application Pool identity passwords.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "impersonate",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 2,
      "plainEnglish": "List and impersonate tokens to run command as locally logged on users over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "EXEC",
          "defaultValue": "",
          "required": false,
          "placeholder": "exec",
          "description": "Command string to execute under an impersonated token or injected process."
        },
        {
          "key": "TOKEN",
          "defaultValue": "",
          "required": false,
          "placeholder": "token",
          "description": "Token ID or username to impersonate in the impersonate module."
        },
        {
          "key": "IMP_EXE",
          "defaultValue": "",
          "required": false,
          "placeholder": "imp_exe",
          "description": "Custom local binary path for the token-impersonation helper executable."
        }
      ]
    },
    {
      "name": "install_elevated",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Checks HKLM and HKCU AlwaysInstallElevated registry values to detect trivial MSI privilege escalation.",
      "privsBadge": "Auth User",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "ioxidresolver",
      "protocols": [
        "smb",
        "wmi"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Queries DCOM IOXIDResolver (port 135) anonymously to leak all multi-homed IPv4/IPv6 network interface addresses on a Windows host WITHOUT credentials!",
      "privsBadge": "Null / Unauth",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "keepass_discover",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 2,
      "plainEnglish": "Searches remote filesystems and running processes for KeePass .kdbx vaults, KeePass.config.xml files, and active KeePass.exe instances.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "SEARCH_PATH",
          "defaultValue": "",
          "required": false,
          "placeholder": "search_path",
          "description": "Remote directory path on the Windows target to search for KeePass files."
        },
        {
          "key": "SEARCH_TYPE",
          "defaultValue": "",
          "required": false,
          "placeholder": "search_type",
          "description": "KeePass discovery scope: ALL, PROCESS (running KeePass.exe), or FILES (.kdbx/KeePass.config.xml)."
        }
      ]
    },
    {
      "name": "keepass_trigger",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 2,
      "plainEnglish": "Injects an export trigger into a user KeePass.config.xml so that the next time they unlock KeePass, all vault entries export in cleartext XML.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "ACTION",
          "defaultValue": "",
          "required": false,
          "placeholder": "action",
          "description": "Operation mode for the module (for example enum/privesc/rollback on mssql_priv, add/list/clear on shadow-creds, read/backup on daclread, or enable/disable on wdigest/enable_cmdshell)."
        },
        {
          "key": "KEEPASS_CONFIG_PATH",
          "defaultValue": "",
          "required": false,
          "placeholder": "keepass_config_path",
          "description": "Full Windows path to KeePass.config.xml when injecting or cleaning an export trigger."
        },
        {
          "key": "USER",
          "defaultValue": "",
          "required": false,
          "placeholder": "user",
          "description": "Target username (sAMAccountName) to inspect (for example groupmembership, whoami, keepass_trigger, or change-password)."
        },
        {
          "key": "EXPORT_NAME",
          "defaultValue": "",
          "required": false,
          "placeholder": "export_name",
          "description": "Filename for the exported cleartext KeePass database XML."
        },
        {
          "key": "EXPORT_PATH",
          "defaultValue": "",
          "required": false,
          "placeholder": "export_path",
          "description": "Remote directory path where the KeePass trigger exports the database."
        },
        {
          "key": "PSH_EXEC_METHOD",
          "defaultValue": "",
          "required": false,
          "placeholder": "psh_exec_method",
          "description": "PowerShell execution method used when polling or triggering KeePass."
        }
      ]
    },
    {
      "name": "laps",
      "protocols": [
        "ldap"
      ],
      "group": "g4",
      "tier": 2,
      "plainEnglish": "Queries AD LDAP for all Legacy LAPS (ms-Mcs-AdmPwd) and Windows LAPS (msLAPS-Password / encrypted) cleartext local admin passwords readable by your account.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "COMPUTER",
          "defaultValue": "",
          "required": false,
          "placeholder": "computer",
          "description": "Target computer hostname or wildcard filter when reading LAPS passwords."
        }
      ]
    },
    {
      "name": "link_enable_cmdshell",
      "protocols": [
        "mssql"
      ],
      "group": "g7",
      "tier": 3,
      "plainEnglish": "Enables or disables sp_configure xp_cmdshell across a Linked SQL Server.",
      "privsBadge": "SQL Login",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "link_xpcmd",
      "protocols": [
        "mssql"
      ],
      "group": "g7",
      "tier": 3,
      "plainEnglish": "Runs xp_cmdshell commands across a Linked SQL Server.",
      "privsBadge": "SQL Login",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "lockscreendoors",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Detect Windows lock screen backdoors by checking FileDescriptions of accessibility binaries. over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "lsassy",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 2,
      "plainEnglish": "Remotely dumps LSASS process memory on a Windows target and parses cleartext passwords, NTLM hashes, and Kerberos tickets on Kali via lsassy.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "METHOD",
          "defaultValue": "",
          "required": false,
          "placeholder": "method",
          "description": "Execution, coercion, or LSASS dump technique (for example PetitPotam/Printerbug/DFSCoerce on coerce_plus, or comsvcs/dllinject/procdump on lsassy)."
        },
        {
          "key": "DUMP_TICKETS",
          "defaultValue": "",
          "required": false,
          "placeholder": "dump_tickets",
          "description": "Also extract live Kerberos tickets (.kirbi/.ccache) during LSASS dumping in lsassy (true/false)."
        },
        {
          "key": "SAVE_DIR",
          "defaultValue": "",
          "required": false,
          "placeholder": "save_dir",
          "description": "Local Kali folder where lsassy saves raw dumps and extracted tickets."
        },
        {
          "key": "SAVE_TYPE",
          "defaultValue": "",
          "required": false,
          "placeholder": "save_type",
          "description": "Storage format for saved lsassy dump artifacts."
        }
      ]
    },
    {
      "name": "maq",
      "protocols": [
        "ldap"
      ],
      "group": "g3",
      "tier": 3,
      "plainEnglish": "Reads ms-DS-MachineAccountQuota (default 10) and GPO SeMachineAccountPrivilege to confirm whether standard domain users can create machine accounts.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "masky",
      "protocols": [
        "smb"
      ],
      "group": "g5",
      "tier": 2,
      "plainEnglish": "Remotely dump domain user credentials via an ADCS and a KDC over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "CA",
          "defaultValue": "",
          "required": false,
          "placeholder": "ca",
          "description": "Target Active Directory Certificate Authority name (for example CORP-DC01-CA) used by masky."
        },
        {
          "key": "TEMPLATE",
          "defaultValue": "",
          "required": false,
          "placeholder": "template",
          "description": "Certificate template name (default User) requested by masky to impersonate logged-on domain users."
        },
        {
          "key": "DC_IP",
          "defaultValue": "",
          "required": false,
          "placeholder": "dc_ip",
          "description": "Domain Controller IP address used by masky for PKINIT UnPAC-the-Hash."
        },
        {
          "key": "AGENT_EXE",
          "defaultValue": "",
          "required": false,
          "placeholder": "agent_exe",
          "description": "Custom local Masky agent binary path."
        }
      ]
    },
    {
      "name": "met_inject",
      "protocols": [
        "smb",
        "mssql"
      ],
      "group": "g7",
      "tier": 2,
      "plainEnglish": "Downloads the Meterpreter stager and injects it into memory over SMB/MSSQL.",
      "privsBadge": "Auth User",
      "mintedFacts": [],
      "options": [
        {
          "key": "SSL",
          "defaultValue": "",
          "required": false,
          "placeholder": "ssl",
          "description": "Enable TLS/HTTPS transport for payload staging (true/false)."
        },
        {
          "key": "RAND",
          "defaultValue": "",
          "required": false,
          "placeholder": "rand",
          "description": "Randomize staged payload identifiers/filenames (true/false)."
        },
        {
          "key": "SRVHOST",
          "defaultValue": "",
          "required": false,
          "placeholder": "srvhost",
          "description": "Kali callback host IP serving the staged payload."
        },
        {
          "key": "SRVPORT",
          "defaultValue": "",
          "required": false,
          "placeholder": "srvport",
          "description": "Kali callback TCP port serving the staged payload."
        }
      ]
    },
    {
      "name": "mobaxterm",
      "protocols": [
        "smb",
        "wmi",
        "winrm",
        "mssql"
      ],
      "group": "g4",
      "tier": 3,
      "plainEnglish": "Remotely dump MobaXterm credentials via RemoteRegistry or NTUSER.dat export over SMB/WMI/WINRM/MSSQL.",
      "privsBadge": "Auth User",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "modify-group",
      "protocols": [
        "smb",
        "ldap"
      ],
      "group": "g5",
      "tier": 3,
      "plainEnglish": "Adds or removes a user/computer from an Active Directory or local group when holding AddMember / GenericWrite / WriteProperty rights.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "mremoteng",
      "protocols": [
        "smb",
        "wmi",
        "winrm",
        "mssql"
      ],
      "group": "g4",
      "tier": 2,
      "plainEnglish": "Hunts user profiles (AppData, Desktop, Documents) for mRemoteNG confCons.xml files and automatically decrypts saved RDP/SSH/VNC connection passwords.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "PASSWORD",
          "defaultValue": "",
          "required": false,
          "placeholder": "password",
          "description": "Password value to set or use for decryption (machine account password on add-computer, or custom mRemoteNG master password)."
        },
        {
          "key": "CUSTOM_PATH",
          "defaultValue": "",
          "required": false,
          "placeholder": "custom_path",
          "description": "Custom remote file path to confCons.xml when mRemoteNG is stored outside default AppData."
        }
      ]
    },
    {
      "name": "ms17-010",
      "protocols": [
        "smb"
      ],
      "group": "g6",
      "tier": 3,
      "plainEnglish": "MS17-010 - EternalBlue - NOT TESTED OUTSIDE LAB ENVIRONMENT over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "msol",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 3,
      "plainEnglish": "Dump MSOL cleartext password and Entra ID credentials from the localDB on the Entra ID Connect Server over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "mssql_cbt",
      "protocols": [
        "mssql"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Checks whether Channel Binding is enabled on the MSSQL database over MSSQL.",
      "privsBadge": "SQL Login",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "mssql_coerce",
      "protocols": [
        "mssql"
      ],
      "group": "g6",
      "tier": 2,
      "plainEnglish": "Triggers xp_dirtree / xp_fileexist / fn_xe_file_target_read_file UNC outbound SMB authentication from the SQL Server service account to your Kali Responder or ntlmrelayx listener.",
      "privsBadge": "SQL Login",
      "mintedFacts": [],
      "options": [
        {
          "key": "LISTENER",
          "defaultValue": "",
          "required": false,
          "placeholder": "listener",
          "description": "Attacker listener IP or hostname (Kali LHOST running Responder or impacket-ntlmrelayx) to receive coerced authentication."
        },
        {
          "key": "L",
          "defaultValue": "",
          "required": false,
          "placeholder": "l",
          "description": "Short alias for LISTENER: Kali LHOST IP running Responder or impacket-ntlmrelayx."
        }
      ]
    },
    {
      "name": "mssql_dumper",
      "protocols": [
        "mssql"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Search for Sensitive Data across all databases over MSSQL.",
      "privsBadge": "SQL Login",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "mssql_priv",
      "protocols": [
        "mssql"
      ],
      "group": "g7",
      "tier": 2,
      "plainEnglish": "Enumerates and exploits MSSQL privilege escalation paths (EXECUTE AS / IMPERSONATE logins such as sa, and TRUSTWORTHY db_owner databases) to elevate a low-priv SQL user to sysadmin.",
      "privsBadge": "SQL Login",
      "mintedFacts": [],
      "options": [
        {
          "key": "ACTION",
          "defaultValue": "",
          "required": false,
          "placeholder": "action",
          "description": "Operation mode for the module (for example enum/privesc/rollback on mssql_priv, add/list/clear on shadow-creds, read/backup on daclread, or enable/disable on wdigest/enable_cmdshell)."
        }
      ]
    },
    {
      "name": "nanodump",
      "protocols": [
        "smb",
        "mssql"
      ],
      "group": "g4",
      "tier": 2,
      "plainEnglish": "Dumps LSASS using stealthy syscall/minidump techniques (nanodump) and parses credentials locally with pypykatz.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "NANO_PATH",
          "defaultValue": "",
          "required": false,
          "placeholder": "nano_path",
          "description": "Local Kali path to the nanodump binary uploaded during LSASS minidump capture."
        },
        {
          "key": "NANO_EXE_NAME",
          "defaultValue": "",
          "required": false,
          "placeholder": "nano_exe_name",
          "description": "Remote filename used on the target when staging nanodump."
        },
        {
          "key": "TMP_DIR",
          "defaultValue": "",
          "required": false,
          "placeholder": "tmp_dir",
          "description": "Temporary writable directory on the Windows target (for example C:\\Windows\\Temp) used during dump staging."
        },
        {
          "key": "DIR_RESULT",
          "defaultValue": "",
          "required": false,
          "placeholder": "dir_result",
          "description": "Local Kali directory where retrieved LSASS dumps or NTDS files are stored."
        }
      ]
    },
    {
      "name": "nopac",
      "protocols": [
        "smb"
      ],
      "group": "g6",
      "tier": 3,
      "plainEnglish": "Check if the DC is vulnerable to CVE-2021-42278 and CVE-2021-42287 to impersonate DA from standard domain user over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "notepad++",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Extracts notepad++ unsaved files. over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "notepad",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 2,
      "plainEnglish": "Extracts content from Windows Notepad tab state binary files. over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "KILL",
          "defaultValue": "",
          "required": false,
          "placeholder": "kill",
          "description": "Terminate open Notepad process after extracting unsaved buffer text (true/false)."
        }
      ]
    },
    {
      "name": "ntds-dump-raw",
      "protocols": [
        "smb",
        "wmi",
        "winrm"
      ],
      "group": "g1",
      "tier": 2,
      "plainEnglish": "Extracting the ntds.dit, SAM, and SYSTEM files from DC by accessing the raw hard drive. over SMB/WMI/WINRM.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "TARGET",
          "defaultValue": "",
          "required": false,
          "placeholder": "target",
          "description": "Target AD user, computer, or DN to inspect or modify (for example victim account on daclread, shadow-creds, or ntds-dump-raw)."
        }
      ]
    },
    {
      "name": "ntdsutil",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 2,
      "plainEnglish": "Dump NTDS with ntdsutil over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "DIR_RESULT",
          "defaultValue": "",
          "required": false,
          "placeholder": "dir_result",
          "description": "Local Kali directory where retrieved LSASS dumps or NTDS files are stored."
        }
      ]
    },
    {
      "name": "ntlmv1",
      "protocols": [
        "smb"
      ],
      "group": "g6",
      "tier": 3,
      "plainEnglish": "Detect if lmcompatibilitylevel on the target is set to lower than 3 (which means ntlmv1 is enabled) over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "obsolete",
      "protocols": [
        "ldap"
      ],
      "group": "g2",
      "tier": 3,
      "plainEnglish": "Extract all obsolete operating systems from LDAP over LDAP.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "onelogon",
      "protocols": [
        "smb"
      ],
      "group": "g6",
      "tier": 3,
      "plainEnglish": "Scan GPOs and registry for machine accounts vulnerable to Onelogon over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "pi",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 2,
      "plainEnglish": "Run command as logged on users via Process Injection over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "EXEC",
          "defaultValue": "",
          "required": false,
          "placeholder": "exec",
          "description": "Command string to execute under an impersonated token or injected process."
        },
        {
          "key": "PID",
          "defaultValue": "",
          "required": false,
          "placeholder": "pid",
          "description": "Target Windows Process ID (PID) for process injection or inspection."
        }
      ]
    },
    {
      "name": "powershell_history",
      "protocols": [
        "smb"
      ],
      "group": "g7",
      "tier": 3,
      "plainEnglish": "Downloads ConsoleHost_history.txt across all C:\\Users\\*\\AppData\\Roaming\\Microsoft\\Windows\\PowerShell\\PSReadLine\\ profiles and highlights credential strings.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "pre2k",
      "protocols": [
        "ldap"
      ],
      "group": "g3",
      "tier": 3,
      "plainEnglish": "Finds pre-Windows 2000 compatible computer accounts created with default lowercase-hostname passwords and requests TGTs for them!",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "presence",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Traces Domain and Enterprise Admin presence in the target over SMB over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "printnightmare",
      "protocols": [
        "smb"
      ],
      "group": "g6",
      "tier": 2,
      "plainEnglish": "Check if host vulnerable to printnightmare over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "PORT",
          "defaultValue": "",
          "required": false,
          "placeholder": "port",
          "description": "Custom RPC/SMB TCP port to probe on the target."
        }
      ]
    },
    {
      "name": "procdump",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 2,
      "plainEnglish": "Get lsass dump using procdump64 and parse the result with pypykatz over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "PROCDUMP_PATH",
          "defaultValue": "",
          "required": false,
          "placeholder": "procdump_path",
          "description": "Local Kali path to Sysinternals procdump.exe uploaded for LSASS dumping."
        },
        {
          "key": "PROCDUMP_EXE_NAME",
          "defaultValue": "",
          "required": false,
          "placeholder": "procdump_exe_name",
          "description": "Remote filename used on the target when staging procdump.exe."
        },
        {
          "key": "TMP_DIR",
          "defaultValue": "",
          "required": false,
          "placeholder": "tmp_dir",
          "description": "Temporary writable directory on the Windows target (for example C:\\Windows\\Temp) used during dump staging."
        },
        {
          "key": "DIR_RESULT",
          "defaultValue": "",
          "required": false,
          "placeholder": "dir_result",
          "description": "Local Kali directory where retrieved LSASS dumps or NTDS files are stored."
        }
      ]
    },
    {
      "name": "putty",
      "protocols": [
        "smb"
      ],
      "group": "g7",
      "tier": 3,
      "plainEnglish": "Queries HKEY_USERS registry hives for saved PuTTY SSH sessions, proxy passwords, and private key (.ppk) file paths, downloading discovered keys automatically.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "raisechild",
      "protocols": [
        "ldap"
      ],
      "group": "g2",
      "tier": 3,
      "plainEnglish": "Compromise parent domain from child domain via trust abuse over LDAP.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "rclone",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 3,
      "plainEnglish": "Searches for rclone.conf and deobscures credentials over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "rdcman",
      "protocols": [
        "smb",
        "wmi",
        "winrm",
        "mssql"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Remotely dump Remote Desktop Connection Manager (sysinternals) credentials over SMB/WMI/WINRM/MSSQL.",
      "privsBadge": "Auth User",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "rdp",
      "protocols": [
        "smb",
        "wmi"
      ],
      "group": "g7",
      "tier": 2,
      "plainEnglish": "Enables/Disables RDP over SMB/WMI.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "ACTION",
          "defaultValue": "",
          "required": false,
          "placeholder": "action",
          "description": "Operation mode for the module (for example enum/privesc/rollback on mssql_priv, add/list/clear on shadow-creds, read/backup on daclread, or enable/disable on wdigest/enable_cmdshell)."
        },
        {
          "key": "METHOD",
          "defaultValue": "",
          "required": false,
          "placeholder": "method",
          "description": "Execution, coercion, or LSASS dump technique (for example PetitPotam/Printerbug/DFSCoerce on coerce_plus, or comsvcs/dllinject/procdump on lsassy)."
        }
      ]
    },
    {
      "name": "reauth_swap",
      "protocols": [
        "smb"
      ],
      "group": "g6",
      "tier": 3,
      "plainEnglish": "Check if the server allows a cross-user re-auth swap on an SMB session (used to defeat enforced signing); needs a 2nd account over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "recent_files",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 3,
      "plainEnglish": "Extracts recently modified files over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "recyclebin",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Lists and exports users over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "reg-query",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 2,
      "plainEnglish": "Performs a registry query on the machine over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "PATH",
          "defaultValue": "",
          "required": false,
          "placeholder": "path",
          "description": "Windows Registry hive and key path to query or modify in reg-query."
        },
        {
          "key": "KEY",
          "defaultValue": "",
          "required": false,
          "placeholder": "key",
          "description": "Windows Registry key or subkey name in reg-query."
        },
        {
          "key": "VALUE",
          "defaultValue": "",
          "required": false,
          "placeholder": "value",
          "description": "Windows Registry value name to read or write in reg-query."
        },
        {
          "key": "TYPE",
          "defaultValue": "",
          "required": false,
          "placeholder": "type",
          "description": "Output format or registry value type (for example REG_SZ, REG_DWORD)."
        },
        {
          "key": "DELETE",
          "defaultValue": "",
          "required": false,
          "placeholder": "delete",
          "description": "Delete/cleanup mode (true/false) to remove a created computer account, registry key, or staged file."
        }
      ]
    },
    {
      "name": "reg-winlogon",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 3,
      "plainEnglish": "Queries HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon remotely for DefaultUserName and cleartext DefaultPassword.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "remote-uac",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 2,
      "plainEnglish": "Enable or disable remote UAC over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "ACTION",
          "defaultValue": "",
          "required": false,
          "placeholder": "action",
          "description": "Operation mode for the module (for example enum/privesc/rollback on mssql_priv, add/list/clear on shadow-creds, read/backup on daclread, or enable/disable on wdigest/enable_cmdshell)."
        }
      ]
    },
    {
      "name": "remove-mic",
      "protocols": [
        "smb"
      ],
      "group": "g6",
      "tier": 2,
      "plainEnglish": "Check if host vulnerable to CVE-2019-1040 over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "PORT",
          "defaultValue": "",
          "required": false,
          "placeholder": "port",
          "description": "Custom RPC/SMB TCP port to probe on the target."
        }
      ]
    },
    {
      "name": "resetnightmare",
      "protocols": [
        "ldap"
      ],
      "group": "g6",
      "tier": 3,
      "plainEnglish": "Exploit ResetNightmare (CVE-2026-27912) to reset any account over LDAP.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "runasppl",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 3,
      "plainEnglish": "Checks HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa\\RunAsPPL to see whether LSASS Protected Process Light is enabled before attempting lsassy/procdump.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "sccm-recon6",
      "protocols": [
        "smb"
      ],
      "group": "g5",
      "tier": 3,
      "plainEnglish": "Check if target is a Distribution point or Primary Site Server through winreg (RECON-6) over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "sccm",
      "protocols": [
        "ldap"
      ],
      "group": "g5",
      "tier": 2,
      "plainEnglish": "Queries Active Directory LDAP (System Management container) to discover SCCM / MECM Management Points, Site Servers, and PXE/Distribution Points.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": [
        {
          "key": "BASE_DN",
          "defaultValue": "",
          "required": false,
          "placeholder": "base_dn",
          "description": "Custom LDAP search base Distinguished Name (for example DC=corp,DC=local) instead of the root naming context."
        },
        {
          "key": "REC_RESOLVE",
          "defaultValue": "",
          "required": false,
          "placeholder": "rec_resolve",
          "description": "Resolve discovered SCCM server hostnames to IPv4 addresses via DNS (true/false)."
        }
      ]
    },
    {
      "name": "schtask_as",
      "protocols": [
        "smb"
      ],
      "group": "g7",
      "tier": 3,
      "plainEnglish": "Remotely execute a scheduled task as a logged on user over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "scuffy",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 2,
      "plainEnglish": "Creates and dumps an arbitrary .scf file with the icon property containing a UNC path to the declared SMB server against all writeable shares over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "CLEANUP",
          "defaultValue": "",
          "required": false,
          "placeholder": "cleanup",
          "description": "Remove previously dropped lure files (.lnk, .scf, .library-ms) from writable SMB shares (true/false)."
        },
        {
          "key": "NAME",
          "defaultValue": "",
          "required": false,
          "placeholder": "name",
          "description": "Target object or file name (computer account name on add-computer, or shortcut/library filename on slinky/scuffy/drop-library-ms)."
        },
        {
          "key": "SERVER",
          "defaultValue": "",
          "required": false,
          "placeholder": "server",
          "description": "Target server IP or hostname (CA server filter on adcs, or attacker SMB/UNC listener IP on slinky/scuffy/drop-library-ms)."
        }
      ]
    },
    {
      "name": "security-questions",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Gets security questions and answers for users on computer over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "shadow-creds",
      "protocols": [
        "ldap"
      ],
      "group": "g5",
      "tier": 3,
      "plainEnglish": "Lists, adds, inspects, or removes Shadow Credentials (msDS-KeyCredentialLink) on a target user or computer directly over NetExec LDAP!",
      "privsBadge": "Write ACL",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "shadowrdp",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 2,
      "plainEnglish": "Enables or disables shadow RDP over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "ACTION",
          "defaultValue": "",
          "required": false,
          "placeholder": "action",
          "description": "Operation mode for the module (for example enum/privesc/rollback on mssql_priv, add/list/clear on shadow-creds, read/backup on daclread, or enable/disable on wdigest/enable_cmdshell)."
        }
      ]
    },
    {
      "name": "slinky",
      "protocols": [
        "smb"
      ],
      "group": "g6",
      "tier": 2,
      "plainEnglish": "Creates windows shortcuts with the icon attribute containing a URI to the specified server (default SMB) in all shares with write permissions over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "CLEANUP",
          "defaultValue": "",
          "required": false,
          "placeholder": "cleanup",
          "description": "Remove previously dropped lure files (.lnk, .scf, .library-ms) from writable SMB shares (true/false)."
        },
        {
          "key": "SHARES",
          "defaultValue": "",
          "required": false,
          "placeholder": "shares",
          "description": "Comma-separated list of SMB shares to include."
        },
        {
          "key": "IGNORE",
          "defaultValue": "",
          "required": false,
          "placeholder": "ignore",
          "description": "Comma-separated share or directory names to skip during share spidering or lure deployment."
        },
        {
          "key": "ICO_URI",
          "defaultValue": "",
          "required": false,
          "placeholder": "ico_uri",
          "description": "Custom UNC path to an icon resource embedded in a dropped .lnk shortcut in slinky."
        },
        {
          "key": "NAME",
          "defaultValue": "",
          "required": false,
          "placeholder": "name",
          "description": "Target object or file name (computer account name on add-computer, or shortcut/library filename on slinky/scuffy/drop-library-ms)."
        },
        {
          "key": "SERVER",
          "defaultValue": "",
          "required": false,
          "placeholder": "server",
          "description": "Target server IP or hostname (CA server filter on adcs, or attacker SMB/UNC listener IP on slinky/scuffy/drop-library-ms)."
        }
      ]
    },
    {
      "name": "smbghost",
      "protocols": [
        "smb"
      ],
      "group": "g6",
      "tier": 3,
      "plainEnglish": "Module to check for the SMB dialect 3.1.1 and compression capability of the host, which is an indicator for the SMBGhost vulnerability (CVE-2020-0796). over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "snipped",
      "protocols": [
        "smb"
      ],
      "group": "g7",
      "tier": 2,
      "plainEnglish": "Downloads screenshots taken by the (new) Snipping Tool. over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "USERS",
          "defaultValue": "",
          "required": false,
          "placeholder": "users",
          "description": "Target user filter (comma-separated usernames) for snipped screenshot/clipboard inspection."
        }
      ]
    },
    {
      "name": "spider_plus",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Recursively walks all readable SMB shares, saves a searchable JSON file index locally, and optionally downloads interesting small files (configs, scripts, kdbx, txt, xml, ps1).",
      "privsBadge": "User / Guest",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "spooler",
      "protocols": [
        "smb",
        "wmi"
      ],
      "group": "g6",
      "tier": 2,
      "plainEnglish": "Detect if print spooler is enabled or not over SMB/WMI.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "PORT",
          "defaultValue": "",
          "required": false,
          "placeholder": "port",
          "description": "Custom RPC/SMB TCP port to probe on the target."
        }
      ]
    },
    {
      "name": "subnets",
      "protocols": [
        "ldap"
      ],
      "group": "g3",
      "tier": 2,
      "plainEnglish": "Retrieves the different Sites and Subnets of an Active Directory over LDAP.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": [
        {
          "key": "SHOWSERVERS",
          "defaultValue": "",
          "required": false,
          "placeholder": "showservers",
          "description": "Also list domain servers associated with each AD Site and Subnet in subnets (true/false)."
        }
      ]
    },
    {
      "name": "teams_localdb",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Retrieves the cleartext ssoauthcookie from the local Microsoft Teams database over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "test_connection",
      "protocols": [
        "smb",
        "mssql"
      ],
      "group": "g1",
      "tier": 2,
      "plainEnglish": "Pings a host over SMB/MSSQL.",
      "privsBadge": "Auth User",
      "mintedFacts": [],
      "options": [
        {
          "key": "HOST",
          "defaultValue": "",
          "required": false,
          "placeholder": "host",
          "description": "Destination IP or hostname tested outbound from the compromised target in test_connection."
        }
      ]
    },
    {
      "name": "timeroast",
      "protocols": [
        "smb"
      ],
      "group": "g3",
      "tier": 3,
      "plainEnglish": "Unauthenticated MS-SNTP NTP request against a Domain Controller that leaks legacy/default computer account password hashes ($sntp-ms$, Hashcat -m 31300).",
      "privsBadge": "Null / Unauth",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "tombstone",
      "protocols": [
        "ldap"
      ],
      "group": "g2",
      "tier": 3,
      "plainEnglish": "Query, restore and delete AD objects over LDAP.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "uac",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Checks UAC status over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "user-desc",
      "protocols": [
        "ldap"
      ],
      "group": "g2",
      "tier": 2,
      "plainEnglish": "Keyword-filtered variant of user description harvesting across Active Directory LDAP with customizable keyword lists.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": [
        {
          "key": "LDAP_FILTER",
          "defaultValue": "",
          "required": false,
          "placeholder": "ldap_filter",
          "description": "Custom raw LDAP filter applied when querying AD users in user-desc."
        },
        {
          "key": "DESC_FILTER",
          "defaultValue": "",
          "required": false,
          "placeholder": "desc_filter",
          "description": "Regex or substring matched against user description values in user-desc."
        },
        {
          "key": "DESC_INVERT",
          "defaultValue": "",
          "required": false,
          "placeholder": "desc_invert",
          "description": "Invert description filter to exclude matching descriptions (true/false)."
        },
        {
          "key": "USER_FILTER",
          "defaultValue": "",
          "required": false,
          "placeholder": "user_filter",
          "description": "Regex or substring matched against sAMAccountName in user-desc."
        },
        {
          "key": "USER_INVERT",
          "defaultValue": "",
          "required": false,
          "placeholder": "user_invert",
          "description": "Invert username filter to exclude matching accounts (true/false)."
        },
        {
          "key": "KEYWORDS",
          "defaultValue": "",
          "required": false,
          "placeholder": "keywords",
          "description": "Override built-in password keyword list scanned in user descriptions (comma-separated)."
        },
        {
          "key": "ADD_KEYWORDS",
          "defaultValue": "",
          "required": false,
          "placeholder": "add_keywords",
          "description": "Append extra domain-specific keywords to the built-in description scanner (comma-separated)."
        }
      ]
    },
    {
      "name": "veeam",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 3,
      "plainEnglish": "Extracts and decrypts saved backup job credentials (often Domain Admin or ESXi/server admin) from a local Veeam Backup SQL database using the machine DPAPI key.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "vnc",
      "protocols": [
        "smb",
        "wmi",
        "winrm"
      ],
      "group": "g4",
      "tier": 2,
      "plainEnglish": "Loot Passwords from VNC server and client configurations over SMB/WMI/WINRM.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "NO_REMOTEOPS",
          "defaultValue": "",
          "required": false,
          "placeholder": "no_remoteops",
          "description": "Skip RemoteRegistry service operations and inspect running processes/default ports only (true/false)."
        }
      ]
    },
    {
      "name": "wam",
      "protocols": [
        "smb",
        "wmi",
        "winrm",
        "mssql"
      ],
      "group": "g4",
      "tier": 3,
      "plainEnglish": "Dump access token from Token Broker Cache. More info here https://blog.xpnsec.com/wam-bam/. Module by zblurx over SMB/WMI/WINRM/MSSQL.",
      "privsBadge": "Auth User",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "wcc",
      "protocols": [
        "smb"
      ],
      "group": "g1",
      "tier": 3,
      "plainEnglish": "Check various security configuration items on Windows machines over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "wdigest",
      "protocols": [
        "smb"
      ],
      "group": "g7",
      "tier": 2,
      "plainEnglish": "Creates/Deletes the over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "ACTION",
          "defaultValue": "",
          "required": false,
          "placeholder": "action",
          "description": "Operation mode for the module (for example enum/privesc/rollback on mssql_priv, add/list/clear on shadow-creds, read/backup on daclread, or enable/disable on wdigest/enable_cmdshell)."
        }
      ]
    },
    {
      "name": "web_delivery",
      "protocols": [
        "smb",
        "mssql"
      ],
      "group": "g1",
      "tier": 2,
      "plainEnglish": "Kicks off a Metasploit Payload using the exploit/multi/script/web_delivery module over SMB/MSSQL.",
      "privsBadge": "Auth User",
      "mintedFacts": [],
      "options": [
        {
          "key": "URL",
          "defaultValue": "",
          "required": false,
          "placeholder": "url",
          "description": "Remote payload or WebDAV/HTTP URL used by drop-sc or web_delivery."
        },
        {
          "key": "PAYLOAD",
          "defaultValue": "",
          "required": false,
          "placeholder": "payload",
          "description": "Payload architecture/type selector for web_delivery."
        }
      ]
    },
    {
      "name": "webdav",
      "protocols": [
        "smb"
      ],
      "group": "g6",
      "tier": 2,
      "plainEnglish": "Checks whether the WebClient service is running on the target over SMB.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": [
        {
          "key": "MSG",
          "defaultValue": "",
          "required": false,
          "placeholder": "msg",
          "description": "Custom status message formatting option in webdav."
        }
      ]
    },
    {
      "name": "whoami",
      "protocols": [
        "ldap"
      ],
      "group": "g2",
      "tier": 2,
      "plainEnglish": "Get details of provided user over LDAP.",
      "privsBadge": "Domain User",
      "mintedFacts": [],
      "options": [
        {
          "key": "USER",
          "defaultValue": "",
          "required": false,
          "placeholder": "user",
          "description": "Target username (sAMAccountName) to inspect (for example groupmembership, whoami, keepass_trigger, or change-password)."
        }
      ]
    },
    {
      "name": "wifi",
      "protocols": [
        "smb",
        "wmi",
        "winrm",
        "mssql"
      ],
      "group": "g4",
      "tier": 3,
      "plainEnglish": "Extracts saved wireless SSID profiles and cleartext WPA/WPA2 pre-shared keys via netsh/WLAN config.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "winscp",
      "protocols": [
        "smb"
      ],
      "group": "g4",
      "tier": 3,
      "plainEnglish": "Finds WinSCP registry keys and WinSCP.ini files across user profiles and decrypts saved SFTP/FTP/SCP host credentials.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    },
    {
      "name": "zerologon",
      "protocols": [
        "smb",
        "wmi"
      ],
      "group": "g6",
      "tier": 3,
      "plainEnglish": "Module to check if the DC is vulnerable to Zerologon aka CVE-2020-1472 over SMB/WMI.",
      "privsBadge": "Local Admin",
      "mintedFacts": [],
      "options": []
    }
  ]
};

  OBOL.POTATO_STATION = {
    id: 'potato-station',
    title: 'Windows Service-Token Impersonation Station',
    builderId: 'tb-potato',
    job: 'Select architecture and runtime binary across GodPotato, PrintSpoofer, SweetPotato, and JuicyPotatoNG with Arsenal HTTP staging and OBOL.ports callback wiring.',
    engines: [
      { id: 'godpotato-net4', bin: 'GodPotato-NET4.exe', label: 'GodPotato (.NET 4)', arch: 'x64/x86', runtime: '.NET 4.0+', flag: '-cmd' },
      { id: 'godpotato-net2', bin: 'GodPotato-NET2.exe', label: 'GodPotato (.NET 2)', arch: 'x64/x86', runtime: '.NET 2.0/3.5', flag: '-cmd' },
      { id: 'printspoofer64', bin: 'PrintSpoofer64.exe', label: 'PrintSpoofer (64-bit)', arch: 'x64', runtime: 'Native C++', flag: '-c' },
      { id: 'printspoofer32', bin: 'PrintSpoofer32.exe', label: 'PrintSpoofer (32-bit)', arch: 'x86', runtime: 'Native C++', flag: '-c' },
      { id: 'sweetpotato', bin: 'SweetPotato.exe', label: 'SweetPotato (.NET)', arch: 'x64/x86', runtime: '.NET 4.0+', flag: '-p' },
      { id: 'juicypotatong', bin: 'JuicyPotatoNG.exe', label: 'JuicyPotatoNG (64-bit)', arch: 'x64', runtime: 'Native C++', flag: '-p' }
    ],
    modes: [
      { id: 'whoami', label: 'Verify Context (whoami)' },
      { id: 'revshell', label: 'Callback to Kali Listener' },
      { id: 'custom', label: 'Custom Command' }
    ]
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
