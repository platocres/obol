/*!
 * obol data - tool-recipes.js - preset value maps for Tools builders.
 * House style: no em or en dashes.
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};
  OBOL.TOOL_RECIPES = {
  "tb-nmap": [
    {
      "id": "nm-stage1",
      "label": "Stage 1 Full TCP Sweep",
      "phase": "recon",
      "hint": "Fast all-ports TCP scan without host discovery.",
      "values": {
        "profile": "full",
        "portScope": "all",
        "minRate": 1500
      }
    },
    {
      "id": "nm-stage2",
      "label": "Stage 2 Version & Scripts",
      "phase": "enum",
      "hint": "Targeted service detection on discovered ports.",
      "values": {
        "profile": "service",
        "portScope": "custom",
        "version": true,
        "scripts": true
      }
    },
    {
      "id": "nm-udp20",
      "label": "Top 20 UDP Services",
      "phase": "recon",
      "hint": "Probe common UDP services (161, 69, 123, 53).",
      "values": {
        "profile": "udp",
        "portScope": "top20udp"
      }
    },
    {
      "id": "nm-pivot",
      "label": "Routed TCP Connect (-sT -Pn)",
      "phase": "enum",
      "hint": "Full-connect TCP scan suited for SOCKS or tunnel interfaces.",
      "values": {
        "profile": "pivoted-tcp",
        "portScope": "top2000"
      }
    }
  ],
  "tb-ffuf": [
    {
      "id": "dir-common",
      "label": "Directory Brute",
      "phase": "enum",
      "hint": "The default first sweep: common web paths, keep the interesting status codes, auto-calibrated.",
      "values": {
        "wordlist": "/usr/share/seclists/Discovery/Web-Content/common.txt",
        "matchCodes": "200,204,301,302,307,401,403",
        "autoCalibration": true
      }
    },
    {
      "id": "dir-ext",
      "label": "Files + Extensions",
      "phase": "enum",
      "hint": "A deeper directory list that also tries php, txt, html, and bak on every word.",
      "values": {
        "wordlist": "/usr/share/seclists/Discovery/Web-Content/raft-medium-directories.txt",
        "extensions": ".php,.txt,.html,.bak",
        "autoCalibration": true
      }
    },
    {
      "id": "vhost",
      "label": "Virtual Host Sweep",
      "phase": "enum",
      "hint": "Same IP, different site: fuzz the Host header to find hidden vhosts. Set the domain first.",
      "values": {
        "wordlist": "/usr/share/seclists/Discovery/DNS/subdomains-top1million-5000.txt",
        "filterSize": "0"
      }
    },
    {
      "id": "api",
      "label": "API Endpoints",
      "phase": "enum",
      "hint": "Hunt REST and API routes specifically.",
      "values": {
        "wordlist": "/usr/share/seclists/Discovery/Web-Content/api/api-endpoints.txt",
        "matchCodes": "200,201,401,403,405",
        "autoCalibration": true
      }
    }
  ],
  "tb-gobuster-ferox": [
    {
      "id": "gobuster-dir",
      "label": "Gobuster Directories",
      "phase": "enum",
      "hint": "Classic directory and file discovery with common extensions.",
      "values": {
        "engine": "gobuster",
        "gobusterMode": "dir",
        "wordlist": "/usr/share/seclists/Discovery/Web-Content/raft-medium-directories.txt",
        "extensions": "php,txt,html,bak"
      }
    },
    {
      "id": "ferox-recurse",
      "label": "Feroxbuster (recursive)",
      "phase": "enum",
      "hint": "Feroxbuster dives into each folder it finds automatically. Great for deep trees.",
      "values": {
        "engine": "feroxbuster",
        "wordlist": "/usr/share/seclists/Discovery/Web-Content/raft-medium-directories.txt",
        "extensions": "php,txt,html",
        "recursion": true,
        "depth": "2"
      }
    },
    {
      "id": "gobuster-vhost",
      "label": "Gobuster VHosts",
      "phase": "enum",
      "hint": "Virtual-host discovery: same IP, different Host header.",
      "values": {
        "engine": "gobuster",
        "gobusterMode": "vhost",
        "wordlist": "/usr/share/seclists/Discovery/DNS/subdomains-top1million-5000.txt"
      }
    }
  ],
  "tb-wfuzz": [
    {
      "id": "path",
      "label": "Path Discovery",
      "phase": "enum",
      "hint": "Fuzz the URL path, hide the 404 background.",
      "values": {
        "mode": "path",
        "wordlist": "/usr/share/wordlists/dirb/common.txt",
        "hideCodes": "404"
      }
    },
    {
      "id": "vhost",
      "label": "Virtual Host Sweep",
      "phase": "enum",
      "hint": "Fuzz the Host header; hide the baseline response size so only real vhosts show.",
      "values": {
        "mode": "custom",
        "header": "Host: FUZZ.target.local",
        "hideChars": "0"
      }
    }
  ],
  "tb-hashcat": [
    {
      "id": "hc-t1",
      "label": "Tier 1 Straight Wordlist",
      "phase": "creds",
      "hint": "Fast baseline pass.",
      "values": {
        "attack": "straight",
        "wordlist": "/usr/share/wordlists/rockyou.txt"
      }
    },
    {
      "id": "hc-t2",
      "label": "Tier 2 Wordlist + Best64",
      "phase": "creds",
      "hint": "Rule pass.",
      "values": {
        "attack": "straight",
        "wordlist": "/usr/share/wordlists/rockyou.txt",
        "rule": "/usr/share/hashcat/rules/best64.rule"
      }
    },
    {
      "id": "hc-t3",
      "label": "Tier 3 Custom List + Rules",
      "phase": "creds",
      "hint": "Target vocabulary pass.",
      "values": {
        "attack": "straight",
        "wordlist": "custom.txt",
        "rule": "/usr/share/hashcat/rules/best64.rule"
      }
    },
    {
      "id": "hc-sntp",
      "label": "MS-SNTP Mode 31300",
      "phase": "creds",
      "hint": "Mode 31300.",
      "values": {
        "mode": "31300",
        "attack": "straight"
      }
    }
  ],
  "tb-rustscan": [
    {
      "id": "fast-service",
      "label": "Fast Scan + Service",
      "phase": "recon",
      "hint": "Every port in seconds, then nmap -sV -sC on whatever is open.",
      "values": {
        "ulimit": "5000",
        "nmapArgs": "-sV -sC -oN scans/rustscan.txt"
      }
    },
    {
      "id": "gentle",
      "label": "Gentle (small batch)",
      "phase": "recon",
      "hint": "A smaller batch for a fragile or rate-limited target.",
      "values": {
        "ulimit": "2000",
        "batch": "1500",
        "nmapArgs": "-sV"
      }
    }
  ],
  "tb-masscan": [
    {
      "id": "all-tcp",
      "label": "All TCP (fast)",
      "phase": "recon",
      "hint": "Sweep every TCP port at a modest rate, then follow up with nmap -sV.",
      "values": {
        "ports": "1-65535",
        "rate": "1000"
      }
    },
    {
      "id": "web",
      "label": "Web Ports",
      "phase": "recon",
      "hint": "Just the common web ports across a range.",
      "values": {
        "ports": "80,443,8080,8443",
        "rate": "500"
      }
    }
  ],
  "tb-mssqlclient": [
    {
      "id": "win-auth",
      "label": "Windows Login",
      "phase": "access",
      "hint": "Domain or Windows account (pairs with your bound identity).",
      "values": {
        "authMode": "password",
        "windowsAuth": true
      }
    },
    {
      "id": "sql-auth",
      "label": "SQL Login (sa)",
      "phase": "access",
      "hint": "Local SQL account such as sa, no domain.",
      "values": {
        "authMode": "password",
        "windowsAuth": false
      }
    },
    {
      "id": "pth",
      "label": "Pass-the-Hash",
      "phase": "access",
      "hint": "Authenticate with the NT hash instead of a password.",
      "values": {
        "authMode": "ntlm",
        "windowsAuth": true
      }
    }
  ],
  "tb-mysql": [
    {
      "id": "show-dbs",
      "label": "List Databases",
      "phase": "loot",
      "hint": "One query: show every database the account can see.",
      "values": {
        "execute": "show databases;"
      }
    },
    {
      "id": "version",
      "label": "Version + User",
      "phase": "loot",
      "hint": "Confirm the connection and see who you are.",
      "values": {
        "execute": "select version(), current_user();"
      }
    }
  ],
  "tb-psql": [
    {
      "id": "list-dbs",
      "label": "List Databases",
      "phase": "loot",
      "hint": "One query: list every database.",
      "values": {
        "execute": "SELECT datname FROM pg_database;"
      }
    },
    {
      "id": "version",
      "label": "Version + User",
      "phase": "loot",
      "hint": "Confirm the connection and the current role.",
      "values": {
        "execute": "SELECT version(), current_user;"
      }
    }
  ],
  "tb-john": [
    {
      "id": "jn-t1",
      "label": "Tier 1 Straight Wordlist",
      "phase": "creds",
      "hint": "Fast baseline pass.",
      "values": {
        "mode": "wordlist",
        "wordlist": "/usr/share/wordlists/rockyou.txt",
        "rules": false
      }
    },
    {
      "id": "jn-t2",
      "label": "Tier 2 Wordlist + Best64",
      "phase": "creds",
      "hint": "Rule pass.",
      "values": {
        "mode": "wordlist",
        "wordlist": "/usr/share/wordlists/rockyou.txt",
        "rules": true,
        "ruleSet": "Best64"
      }
    },
    {
      "id": "jn-t3",
      "label": "Tier 3 Custom List + Rules",
      "phase": "creds",
      "hint": "Target vocabulary pass.",
      "values": {
        "mode": "wordlist",
        "wordlist": "custom.txt",
        "rules": true,
        "ruleSet": "Best64"
      }
    },
    {
      "id": "jn-sntp",
      "label": "MS-SNTP Format",
      "phase": "creds",
      "hint": "Timeroast format.",
      "values": {
        "format": "timeroast",
        "mode": "wordlist"
      }
    }
  ],
  "tb-kerbrute": [
    {
      "id": "userenum",
      "label": "Username Enumeration",
      "phase": "recon",
      "hint": "Spray a username list at the KDC to find which accounts exist, no password needed and no lockout.",
      "values": {
        "mode": "userenum",
        "usersFile": "/usr/share/seclists/Usernames/top-usernames-shortlist.txt",
        "safe": true
      }
    },
    {
      "id": "spray",
      "label": "Password Spray",
      "phase": "creds",
      "hint": "Try ONE password against your enumerated user list. Mind the lockout policy first.",
      "values": {
        "mode": "passwordspray",
        "usersFile": "users.txt",
        "safe": true
      }
    }
  ],
  "tb-smbmap": [
    {
      "id": "anon",
      "label": "Anonymous Shares",
      "phase": "enum",
      "hint": "List shares and permissions with a null session, no credential.",
      "values": {
        "authMode": "anonymous"
      }
    },
    {
      "id": "creds",
      "label": "Authenticated Shares",
      "phase": "enum",
      "hint": "Shares and READ/WRITE this credential can reach.",
      "values": {
        "authMode": "password"
      }
    },
    {
      "id": "recurse",
      "label": "Recurse A Share",
      "phase": "loot",
      "hint": "Walk a share recursively to spot configs, scripts, and creds left lying around.",
      "values": {
        "authMode": "anonymous",
        "recursive": true
      }
    }
  ],
  "tb-smbclient": [
    {
      "id": "list",
      "label": "List Shares",
      "phase": "enum",
      "hint": "The quick null-session share list.",
      "values": {
        "mode": "list",
        "authMode": "anonymous"
      }
    },
    {
      "id": "connect-ipc",
      "label": "Connect To A Share",
      "phase": "enum",
      "hint": "Open an interactive session on a named share (change it from C$).",
      "values": {
        "mode": "connect",
        "authMode": "anonymous",
        "share": "C$"
      }
    }
  ],
  "tb-getnpusers": [
    {
      "id": "userlist",
      "label": "AS-REP Roast A List",
      "phase": "creds",
      "hint": "Test a whole user list for accounts that need no pre-auth, no credential required. Hashcat format.",
      "values": {
        "source": "users-file",
        "usersFile": "users.txt",
        "format": "hashcat",
        "request": true
      }
    },
    {
      "id": "single",
      "label": "Check One User",
      "phase": "creds",
      "hint": "AS-REP test a single username you already have.",
      "values": {
        "source": "single-user",
        "authMode": "no-pass",
        "format": "hashcat",
        "request": true
      }
    }
  ],
  "tb-getuserspns": [
    {
      "id": "request-all",
      "label": "Kerberoast All",
      "phase": "creds",
      "hint": "Request a TGS for every SPN account and dump the hashes to crack.",
      "values": {
        "requestMode": "request-all"
      }
    },
    {
      "id": "list",
      "label": "List SPN Accounts",
      "phase": "enum",
      "hint": "Just enumerate the kerberoastable accounts first, request nothing.",
      "values": {
        "requestMode": "list"
      }
    }
  ],
  "tb-secretsdump": [
    {
      "id": "remote",
      "label": "Remote (password)",
      "phase": "loot",
      "hint": "Dump SAM + LSA + cached creds over the network with a username and password.",
      "values": {
        "authMode": "password"
      }
    },
    {
      "id": "pth",
      "label": "Remote (pass-the-hash)",
      "phase": "loot",
      "hint": "Same dump using an NT hash instead of a password.",
      "values": {
        "authMode": "ntlm"
      }
    },
    {
      "id": "just-dc",
      "label": "DCSync (just-dc)",
      "phase": "loot",
      "hint": "Pull every domain hash straight from the DC without touching NTDS on disk.",
      "values": {
        "authMode": "password",
        "justDc": true
      }
    }
  ],
  "tb-evilwinrm": [
    {
      "id": "password",
      "label": "Shell (password)",
      "phase": "access",
      "hint": "An interactive WinRM shell with a username and password.",
      "values": {
        "authMode": "password"
      }
    },
    {
      "id": "pth",
      "label": "Shell (pass-the-hash)",
      "phase": "access",
      "hint": "A WinRM shell using an NT hash, no password needed.",
      "values": {
        "authMode": "ntlm"
      }
    }
  ],
  "tb-hydra": [
    {
      "id": "ssh",
      "label": "SSH Password Spray",
      "phase": "creds",
      "hint": "Spray rockyou at one SSH user. Gate on a userlist and the lockout risk first.",
      "values": {
        "service": "ssh",
        "loginMode": "single",
        "passwordMode": "list",
        "passwordList": "/usr/share/wordlists/rockyou.txt"
      }
    },
    {
      "id": "http-post",
      "label": "HTTP Login Form",
      "phase": "creds",
      "hint": "Brute a web login form. Set the path and the failure string from the real response.",
      "values": {
        "service": "http-post-form",
        "loginMode": "single",
        "passwordMode": "list",
        "passwordList": "/usr/share/wordlists/rockyou.txt",
        "postForm": "/login:username=^USER^&password=^PASS^:F=incorrect"
      }
    }
  ],
  "tb-bloodhound-python": [
    {
      "id": "all",
      "label": "Collect All",
      "phase": "enum",
      "hint": "The full remote collection (ACLs, sessions, trusts), zipped for the Domain tab.",
      "values": {
        "authMode": "password",
        "collection": "All"
      }
    },
    {
      "id": "dconly",
      "label": "DC Only (quiet)",
      "phase": "enum",
      "hint": "The quiet collection: no session enumeration, just what the DC holds.",
      "values": {
        "authMode": "password",
        "collection": "DCOnly"
      }
    }
  ],
  "tb-ldapsearch": [
    {
      "id": "anon-dump",
      "label": "Anonymous Dump",
      "phase": "enum",
      "hint": "Try a full anonymous subtree dump; many DCs leak plenty before you authenticate.",
      "values": {
        "authMode": "anonymous",
        "scope": "sub"
      }
    },
    {
      "id": "users",
      "label": "User Objects",
      "phase": "enum",
      "hint": "Just the user accounts and their sAMAccountName.",
      "values": {
        "authMode": "anonymous",
        "filter": "(objectClass=user)",
        "attributes": "sAMAccountName"
      }
    }
  ],
  "tb-rpcclient": [
    {
      "id": "enumusers",
      "label": "Enumerate Users",
      "phase": "enum",
      "hint": "The classic null-session user dump (enumdomusers).",
      "values": {
        "command": "enumdomusers"
      }
    },
    {
      "id": "dominfo",
      "label": "Domain Info",
      "phase": "enum",
      "hint": "Domain and password policy summary (querydominfo).",
      "values": {
        "command": "querydominfo"
      }
    }
  ],
  "tb-nxc": [
    {
      "id": "smb-null-shares",
      "label": "SMB Null Shares & Signing",
      "phase": "recon",
      "hint": "Probe unauthenticated SMB signing posture and readable shares.",
      "values": {
        "protocol": "smb",
        "authMode": "anonymous",
        "doShares": true
      }
    },
    {
      "id": "smb-guest-rid",
      "label": "SMB Guest RID + Pass-Pol",
      "phase": "enum",
      "hint": "Guest session RID brute-force + domain password lockout policy into Spray Planner.",
      "values": {
        "protocol": "smb",
        "authMode": "guest",
        "doShares": true,
        "doRidBrute": true,
        "doPassPol": true
      }
    },
    {
      "id": "smb-spider-loot",
      "label": "SMB Spider Plus Loot",
      "phase": "enum",
      "hint": "Crawl readable SMB shares for config files, scripts, and credentials via spider_plus.",
      "values": {
        "protocol": "smb",
        "doSpider": true
      }
    },
    {
      "id": "ldap-domain-recon",
      "label": "LDAP Users + PSO + Info",
      "phase": "enum",
      "hint": "Dump enabled AD users, descriptions, info attributes, and Fine-Grained PSO lockout policies.",
      "values": {
        "protocol": "ldap",
        "doActiveUsers": true,
        "doPso": true,
        "doUserDesc": true,
        "doUserInfo": true
      }
    },
    {
      "id": "ldap-bloodhound-all",
      "label": "LDAP BloodHound All",
      "phase": "enum",
      "hint": "Remote BloodHound CE full graph collection pointed at the Domain Controller DNS.",
      "values": {
        "protocol": "ldap",
        "doBloodhound": true,
        "bhCollection": "All"
      }
    },
    {
      "id": "ldap-roast-sweep",
      "label": "LDAP AS-REP + Kerberoast",
      "phase": "creds",
      "hint": "Extract both AS-REP roastable (18200) and Kerberoastable SPN (13100) hashes in one pass.",
      "values": {
        "protocol": "ldap",
        "doAsrep": true,
        "asrepOut": "loot/asrep.hashes",
        "doKerberoast": true,
        "kerbOut": "loot/kerberoast.hashes"
      }
    },
    {
      "id": "ldap-adcs-audit",
      "label": "ADCS Certipy-Find Audit",
      "phase": "escalate",
      "hint": "Enumerate Enterprise CAs and vulnerable ESC1-ESC16 templates via -M certipy-find.",
      "values": {
        "protocol": "ldap",
        "doCertipyFind": true
      }
    },
    {
      "id": "ldap-shadow-creds",
      "label": "Shadow Credentials Write",
      "phase": "escalate",
      "hint": "Write msDS-KeyCredentialLink on a target object you hold GenericWrite/WriteProperty over.",
      "values": {
        "protocol": "ldap",
        "doShadowCreds": true
      }
    },
    {
      "id": "smb-pkinit-unpac",
      "label": "PKINIT UnPAC NT Hash",
      "phase": "creds",
      "hint": "Authenticate with a PFX certificate via PKINIT and recover the permanent NT hash (--unpac).",
      "values": {
        "protocol": "smb",
        "authMode": "pkinit-cert",
        "doUnpac": true
      }
    },
    {
      "id": "smb-admin-loot",
      "label": "Local Admin Credential Dump",
      "phase": "loot",
      "hint": "Extract SAM, LSA secrets, DPAPI vaults, and LSASS credentials (-M lsassy) once Pwn3d!.",
      "values": {
        "protocol": "smb",
        "doSam": true,
        "doLsa": true,
        "doDpapi": true,
        "doLsassy": true
      }
    },
    {
      "id": "smb-dcsync-krbtgt",
      "label": "Targeted Single-User DCSync",
      "phase": "loot",
      "hint": "Stealthily DCSync a single high-value account (--ntds --user Administrator) instead of all NTDS.",
      "values": {
        "protocol": "smb",
        "doNtds": true,
        "ntdsUser": "Administrator"
      }
    },
    {
      "id": "mssql-privesc-links",
      "label": "MSSQL PrivEsc + Links",
      "phase": "escalate",
      "hint": "Audit SQL IMPERSONATE paths (-M mssql_priv) and enumerate trusted linked SQL servers (-M enum_links).",
      "values": {
        "protocol": "mssql",
        "doMssqlPriv": true,
        "doEnumLinks": true
      }
    },
    {
      "id": "ssh-sudo-sweep",
      "label": "SSH Auth + Sudo Check",
      "phase": "access",
      "hint": "Validate SSH credentials and automatically check non-interactive sudoers rights (--sudo-check).",
      "values": {
        "protocol": "ssh",
        "doSudoCheck": true
      }
    },
    {
      "id": "smb-ioxid-pivot",
      "label": "IOXIDResolver Dual-NIC Check",
      "phase": "recon",
      "hint": "Unauthenticated RPC interface binding probe (-M ioxidresolver) to spot dual-homed pivot hosts.",
      "values": {
        "protocol": "smb",
        "authMode": "anonymous",
        "doIoxid": true
      }
    }
  ],
  "tb-pspy": [
    {
      "id": "pspy-standard",
      "label": "Standard Cron Monitor (64-bit)",
      "phase": "escalate",
      "hint": "Poll process arguments and file events every 1000ms.",
      "values": {
        "binary": "pspy64",
        "printCommands": true,
        "printFs": true,
        "interval": "1000",
        "watchDir": ""
      }
    },
    {
      "id": "pspy-fast",
      "label": "High-Frequency Poll (250ms)",
      "phase": "escalate",
      "hint": "Catch short-lived scripts with a faster scan interval.",
      "values": {
        "binary": "pspy64",
        "printCommands": true,
        "printFs": false,
        "interval": "250",
        "watchDir": ""
      }
    },
    {
      "id": "pspy-32bit",
      "label": "Legacy 32-Bit Target (pspy32)",
      "phase": "escalate",
      "hint": "Use static 32-bit binary on x86 or minimal hosts.",
      "values": {
        "binary": "pspy32",
        "printCommands": true,
        "printFs": true,
        "interval": "1000",
        "watchDir": ""
      }
    }
  ],
  "tb-binary-triage": [
    {
      "id": "bt-floss",
      "label": "FLOSS Stack & Decoded Strings",
      "phase": "loot",
      "hint": "Recover stack-constructed and obfuscated strings from PE/ELF binaries.",
      "values": {
        "engine": "floss",
        "targetFile": "service.exe",
        "minLen": "6"
      }
    },
    {
      "id": "bt-strings-wide",
      "label": "UTF-16LE Wide Strings (.NET/PE)",
      "phase": "loot",
      "hint": "Extract 16-bit little-endian strings common in Windows binaries.",
      "values": {
        "engine": "strings",
        "targetFile": "service.exe",
        "minLen": "6",
        "wideEncoding": true
      }
    },
    {
      "id": "bt-ilspy",
      "label": "Decompile .NET Assembly (ilspycmd)",
      "phase": "loot",
      "hint": "Recover readable C# source code from a .NET executable or DLL.",
      "values": {
        "engine": "ilspycmd",
        "targetFile": "App.dll",
        "outDir": "./decompiled"
      }
    },
    {
      "id": "bt-exif-binwalk",
      "label": "Document Metadata Check (exiftool)",
      "phase": "enum",
      "hint": "Inspect author, comment, and software version fields in files.",
      "values": {
        "engine": "exiftool",
        "targetFile": "document.pdf"
      }
    },
    {
      "id": "bt-ltrace",
      "label": "Runtime Library Call Trace (ltrace)",
      "phase": "escalate",
      "hint": "Observe strcmp, getenv, and system library arguments at runtime.",
      "values": {
        "engine": "ltrace",
        "targetFile": "./custom-bin",
        "traceStrlen": true
      }
    }
  ],
  "tb-keepassxc-cli": [
    {
      "id": "kpx-ls",
      "label": "List All Vault Entries (-R)",
      "phase": "loot",
      "hint": "Enumerate every group and entry title inside Database.kdbx.",
      "values": {
        "action": "ls",
        "recursive": true,
        "keyFile": ""
      }
    },
    {
      "id": "kpx-show",
      "label": "Show Entry Cleartext (-s)",
      "phase": "loot",
      "hint": "Display username, password, URL, and notes for a specific entry.",
      "values": {
        "action": "show",
        "showProtected": true,
        "entryPath": "Root/Admin"
      }
    },
    {
      "id": "kpx-keyfile",
      "label": "Open Vault With Keyfile (-k)",
      "phase": "loot",
      "hint": "Combine master password (or --no-password) with a discovered keyfile.",
      "values": {
        "action": "export",
        "exportFormat": "xml",
        "keyFile": "Database.key"
      }
    },
    {
      "id": "kpx-export",
      "label": "Export Entire Vault to CSV",
      "phase": "loot",
      "hint": "Dump all entries in flat CSV format for quick review.",
      "values": {
        "action": "export",
        "exportFormat": "csv",
        "keyFile": ""
      }
    }
  ],
  "tb-smtp-mail": [
    {
      "id": "smtp-swaks-probe",
      "label": "SMTP Relay & Delivery Test (swaks)",
      "phase": "enum",
      "hint": "Send a standard diagnostic message through port 25.",
      "values": {
        "engine": "swaks",
        "port": "25",
        "bodyText": "Diagnostic test"
      }
    },
    {
      "id": "smtp-vrfy-enum",
      "label": "SMTP VRFY User Check",
      "phase": "enum",
      "hint": "Query valid local account names via SMTP VRFY.",
      "values": {
        "engine": "smtp-user-enum",
        "enumMode": "VRFY",
        "port": "25"
      }
    },
    {
      "id": "mail-pop3-list",
      "label": "POP3 List & Read Message (curl)",
      "phase": "loot",
      "hint": "List or fetch POP3 messages on port 110.",
      "values": {
        "engine": "curl-pop3",
        "port": "110",
        "mailPath": "1"
      }
    },
    {
      "id": "mail-imap-read",
      "label": "IMAP Fetch Message UID 1 (curl)",
      "phase": "loot",
      "hint": "Read INBOX message UID 1 over IMAP port 143.",
      "values": {
        "engine": "curl-imap",
        "port": "143",
        "mailPath": "INBOX;UID=1"
      }
    }
  ],
  "tb-redis-mongo-sqlite": [
    {
      "id": "db-sqlite-tables",
      "label": "SQLite List Tables (.tables)",
      "phase": "loot",
      "hint": "Inspect table names in a recovered SQLite database file.",
      "values": {
        "engine": "sqlite3",
        "dbFile": "app.db",
        "sqliteCmd": ".tables"
      }
    },
    {
      "id": "db-sqlite-dump",
      "label": "SQLite Dump Users Table",
      "phase": "loot",
      "hint": "Read all rows from the users table in SQLite.",
      "values": {
        "engine": "sqlite3",
        "dbFile": "app.db",
        "sqliteCmd": "SELECT * FROM users;"
      }
    },
    {
      "id": "db-redis-info",
      "label": "Redis Server INFO & Keys",
      "phase": "enum",
      "hint": "Query Redis server metadata and keyspace statistics.",
      "values": {
        "engine": "redis-cli",
        "redisPort": "6379",
        "redisCmd": "INFO"
      }
    },
    {
      "id": "db-mongo-dbs",
      "label": "MongoDB List Databases",
      "phase": "enum",
      "hint": "Enumerate databases on MongoDB port 27017.",
      "values": {
        "engine": "mongosh",
        "mongoPort": "27017",
        "mongoEval": "db.adminCommand({listDatabases:1})"
      }
    },
    {
      "id": "db-odat-sid",
      "label": "Oracle TNS SID Discovery (odat)",
      "phase": "enum",
      "hint": "Enumerate valid Oracle SIDs on port 1521 with odat.",
      "values": {
        "engine": "odat",
        "odatModule": "sidguesser",
        "oraclePort": "1521"
      }
    }
  ],
  "tb-git-dumper": [
    {
      "id": "git-dump",
      "label": "Dump Exposed /.git/ Directory",
      "phase": "enum",
      "hint": "Fetch objects, refs, and index from an exposed web .git folder.",
      "values": {
        "engine": "git-dumper",
        "outDir": "./git-loot"
      }
    },
    {
      "id": "git-history",
      "label": "Full Commit Patch History (git log -p)",
      "phase": "loot",
      "hint": "Inspect every historical diff across all branches.",
      "values": {
        "engine": "git-log",
        "outDir": "./git-loot",
        "allBranches": true
      }
    },
    {
      "id": "git-pickaxe-secret",
      "label": "Search Deleted Secrets (-S)",
      "phase": "loot",
      "hint": "Locate commits that added or removed a specific keyword.",
      "values": {
        "engine": "git-pickaxe",
        "outDir": "./git-loot",
        "searchTerm": "password",
        "allBranches": true
      }
    },
    {
      "id": "svn-checkout",
      "label": "Checkout SVN Repository",
      "phase": "enum",
      "hint": "Pull working copy from an accessible Subversion endpoint.",
      "values": {
        "engine": "svn-co",
        "outDir": "./svn-loot"
      }
    }
  ],
  "tb-nfs-rsync": [
    {
      "id": "nfs-exports",
      "label": "List NFS Exports (showmount -e)",
      "phase": "enum",
      "hint": "Check exported NFS paths and allowed subnet masks on port 2049.",
      "values": {
        "engine": "showmount"
      }
    },
    {
      "id": "nfs-mount-v3",
      "label": "Mount NFSv3 Share (nolock)",
      "phase": "access",
      "hint": "Mount an exported NFS folder locally without rpc.statd lock delays.",
      "values": {
        "engine": "mount",
        "nfsOpts": "nolock,vers=3",
        "exportPath": "/var/nfs",
        "mountPoint": "/mnt/nfs"
      }
    },
    {
      "id": "rsync-modules",
      "label": "List Rsync Modules (:873)",
      "phase": "enum",
      "hint": "Enumerate anonymous or named modules on rsync port 873.",
      "values": {
        "engine": "rsync-list",
        "rsyncPort": "873"
      }
    },
    {
      "id": "rsync-pull",
      "label": "Download Rsync Module (-av)",
      "phase": "loot",
      "hint": "Mirror an exposed rsync module to a local directory.",
      "values": {
        "engine": "rsync-sync",
        "rsyncPort": "873",
        "exportPath": "backups",
        "localDest": "./rsync-loot"
      }
    },
    {
      "id": "tftp-get",
      "label": "Fetch File Over UDP TFTP (:69)",
      "phase": "loot",
      "hint": "Pull device or boot configuration files over UDP port 69.",
      "values": {
        "engine": "tftp",
        "tftpFile": "startup-config"
      }
    }
  ],
  "tb-impacket-kerberos": [
    {
      "id": "ik-gettgt-hash",
      "label": "Request TGT From NT Hash",
      "phase": "creds",
      "hint": "Convert an NT hash into a Kerberos .ccache ticket.",
      "values": {
        "engine": "getTGT",
        "authMode": "ntlm"
      }
    },
    {
      "id": "ik-getst-s4u",
      "label": "S4U Constrained Delegation Ticket",
      "phase": "access",
      "hint": "Request a service ticket for an SPN via S4U2Self and S4U2Proxy.",
      "values": {
        "engine": "getST",
        "authMode": "ntlm",
        "impersonate": "Administrator"
      }
    },
    {
      "id": "ik-find-del",
      "label": "Enumerate Domain Delegation",
      "phase": "enum",
      "hint": "List unconstrained, constrained, and RBCD entries across AD.",
      "values": {
        "engine": "findDelegation",
        "authMode": "password"
      }
    },
    {
      "id": "ik-silver",
      "label": "Build Service Ticket (ticketer)",
      "phase": "access",
      "hint": "Generate an offline .ccache service ticket from a service hash and SID.",
      "values": {
        "engine": "ticketer",
        "spn": "cifs/server.example.internal"
      }
    }
  ],
  "tb-dig": [
    {
      "id": "dig-axfr",
      "label": "Zone Transfer Query",
      "phase": "enum",
      "hint": "Request full AXFR records from target DNS.",
      "values": {
        "type": "axfr"
      }
    },
    {
      "id": "dig-srv",
      "label": "Domain SRV Lookup",
      "phase": "enum",
      "hint": "Query service locator records.",
      "values": {
        "type": "srv"
      }
    }
  ],
  "tb-dnsenum": [
    {
      "id": "dns-std",
      "label": "Standard Subdomain Sweep",
      "phase": "enum",
      "hint": "Enumerate host records without reverse sweep.",
      "values": {
        "threads": 10,
        "noreverse": true
      }
    },
    {
      "id": "dns-full",
      "label": "Full DNS Audit",
      "phase": "enum",
      "hint": "Include reverse range queries.",
      "values": {
        "threads": 10,
        "noreverse": false
      }
    }
  ],
  "tb-whatweb": [
    {
      "id": "ww-stealth",
      "label": "Passive Fingerprint (-a 1)",
      "phase": "recon",
      "hint": "Single HTTP request stack check.",
      "values": {
        "aggression": "1",
        "noErrors": true
      }
    },
    {
      "id": "ww-deep",
      "label": "Aggressive Stack Check (-a 3)",
      "phase": "enum",
      "hint": "Follow additional plugin paths.",
      "values": {
        "aggression": "3",
        "noErrors": true
      }
    }
  ],
  "tb-curl": [
    {
      "id": "curl-hdr",
      "label": "Response Headers Only",
      "phase": "recon",
      "hint": "Fetch HTTP headers.",
      "values": {
        "method": "HEAD",
        "includeHeaders": true,
        "insecure": true
      }
    },
    {
      "id": "curl-json",
      "label": "JSON Request",
      "phase": "enum",
      "hint": "Send JSON body.",
      "values": {
        "method": "POST",
        "bodyMode": "json",
        "insecure": true
      }
    }
  ],
  "tb-cewl": [
    {
      "id": "cewl-std",
      "label": "Site Vocabulary List",
      "phase": "creds",
      "hint": "Collect site terms.",
      "values": {
        "depth": 2,
        "minLength": 5,
        "withNumbers": true
      }
    },
    {
      "id": "cewl-mail",
      "label": "Address & Lowercase List",
      "phase": "enum",
      "hint": "Include addresses.",
      "values": {
        "depth": 2,
        "email": true,
        "lowercase": true
      }
    }
  ],
  "tb-eyewitness": [
    {
      "id": "ew-single",
      "label": "Single Endpoint Capture",
      "phase": "recon",
      "hint": "Capture one URL.",
      "values": {
        "mode": "single",
        "timeout": 10
      }
    },
    {
      "id": "ew-list",
      "label": "Host File Batch",
      "phase": "recon",
      "hint": "Capture URL list.",
      "values": {
        "mode": "file",
        "prepend": true
      }
    }
  ],
  "tb-nikto": [
    {
      "id": "nk-http",
      "label": "Standard HTTP Check",
      "phase": "enum",
      "hint": "Baseline server check.",
      "values": {
        "port": 80,
        "noInteractive": true
      }
    },
    {
      "id": "nk-tls",
      "label": "TLS Server Check",
      "phase": "enum",
      "hint": "HTTPS server check.",
      "values": {
        "port": 443,
        "ssl": true,
        "noInteractive": true
      }
    }
  ],
  "tb-wpscan": [
    {
      "id": "wp-enum",
      "label": "Plugin & User Discovery",
      "phase": "enum",
      "hint": "Passive component check.",
      "values": {
        "enumerate": "vp,vt,u",
        "detection": "mixed",
        "disableTls": true
      }
    },
    {
      "id": "wp-full",
      "label": "All Installed Plugins",
      "phase": "enum",
      "hint": "Full plugin inventory.",
      "values": {
        "enumerate": "ap,u",
        "detection": "aggressive",
        "disableTls": true
      }
    }
  ],
  "tb-searchsploit": [
    {
      "id": "ss-title",
      "label": "Title Keyword Query",
      "phase": "enum",
      "hint": "Match product version in title.",
      "values": {
        "mode": "title"
      }
    },
    {
      "id": "ss-cve",
      "label": "CVE Identifier Lookup",
      "phase": "enum",
      "hint": "Lookup advisory by CVE number.",
      "values": {
        "mode": "cve",
        "links": true
      }
    }
  ],
  "tb-snmpwalk": [
    {
      "id": "snmp-161",
      "label": "Community String Sweep",
      "phase": "recon",
      "hint": "Probe common community strings.",
      "values": {
        "tool": "onesixtyone",
        "version": "2c"
      }
    },
    {
      "id": "snmp-ent",
      "label": "Enterprise Tree (.1.3.6.1.4.1)",
      "phase": "enum",
      "hint": "Query vendor subtree.",
      "values": {
        "tool": "snmpwalk",
        "version": "2c",
        "community": "public",
        "oid": "1.3.6.1.4.1"
      }
    },
    {
      "id": "snmp-ext",
      "label": "NET-SNMP Extend Objects",
      "phase": "enum",
      "hint": "Read custom script definitions.",
      "values": {
        "tool": "snmpwalk",
        "version": "2c",
        "community": "public",
        "oid": "NET-SNMP-EXTEND-MIB::nsExtendObjects"
      }
    },
    {
      "id": "snmp-proc",
      "label": "Process CLI Arguments",
      "phase": "enum",
      "hint": "Read hrSWRunParameters table.",
      "values": {
        "tool": "snmpwalk",
        "version": "2c",
        "community": "public",
        "oid": "1.3.6.1.2.1.25.4.2.1.5"
      }
    },
    {
      "id": "snmp-win",
      "label": "Windows Account Table",
      "phase": "enum",
      "hint": "Read LAN Manager account OID.",
      "values": {
        "tool": "snmpwalk",
        "version": "2c",
        "community": "public",
        "oid": "1.3.6.1.4.1.77.1.2.25"
      }
    }
  ],
  "tb-proxychains": [
    {
      "id": "pc-quiet",
      "label": "Quiet Routed Command",
      "phase": "access",
      "hint": "Suppress library banner lines.",
      "values": {
        "binary": "proxychains4",
        "quiet": true
      }
    },
    {
      "id": "pc-cfg",
      "label": "Custom Config Path",
      "phase": "access",
      "hint": "Specify explicit config file.",
      "values": {
        "binary": "proxychains4",
        "quiet": true,
        "configFile": "/etc/proxychains4.conf"
      }
    }
  ],
  "tb-ligolo-ng": [
    {
      "id": "lig-proxy",
      "label": "Start Relay Proxy",
      "phase": "access",
      "hint": "Start TLS relay endpoint.",
      "values": {
        "mode": "proxy",
        "proxyTls": "selfcert",
        "listenAddress": "0.0.0.0:11601"
      }
    },
    {
      "id": "lig-loopback",
      "label": "Loopback Route (240.0.0.1/4)",
      "phase": "access",
      "hint": "Forward remote host loopback ports.",
      "values": {
        "mode": "route-add",
        "interfaceName": "ligolo",
        "routeCidr": "240.0.0.1/4"
      }
    },
    {
      "id": "lig-hop2-listen",
      "label": "Second Hop Listener (11601)",
      "phase": "access",
      "hint": "Bind relay listener on hop 1.",
      "values": {
        "mode": "listener-add",
        "listenerAddress": "0.0.0.0:11601",
        "redirectAddress": "127.0.0.1:11601",
        "listenerProtocol": "tcp"
      }
    },
    {
      "id": "lig-hop2-tun",
      "label": "Second TUN Interface (ligolo2)",
      "phase": "access",
      "hint": "Create interface for second hop.",
      "values": {
        "mode": "interface-create",
        "interfaceName": "ligolo2"
      }
    }
  ],
  "tb-chisel": [
    {
      "id": "ch-srv",
      "label": "Reverse SOCKS Server",
      "phase": "access",
      "hint": "Listen for SOCKS client.",
      "values": {
        "role": "server",
        "serverPort": 8000,
        "allowReverse": true
      }
    },
    {
      "id": "ch-cli",
      "label": "Reverse SOCKS Client",
      "phase": "access",
      "hint": "Connect reverse SOCKS.",
      "values": {
        "role": "client",
        "remoteMode": "reverse-socks"
      }
    }
  ],
  "tb-ssh-plink": [
    {
      "id": "ssh-dyn",
      "label": "Dynamic SOCKS Proxy (-D)",
      "phase": "access",
      "hint": "Local SOCKS5 forwarder.",
      "values": {
        "client": "ssh",
        "forwardMode": "dynamic",
        "listenPort": 1080,
        "noShell": true
      }
    },
    {
      "id": "ssh-loc",
      "label": "Local Port Forward (-L)",
      "phase": "access",
      "hint": "Forward single TCP port.",
      "values": {
        "client": "ssh",
        "forwardMode": "local",
        "noShell": true
      }
    }
  ],
  "tb-xfreerdp3": [
    {
      "id": "rdp-std",
      "label": "Standard Desktop Session",
      "phase": "access",
      "hint": "Password login with dynamic resolution.",
      "values": {
        "authMode": "password",
        "certIgnore": true,
        "clipboard": true,
        "dynamicRes": true
      }
    },
    {
      "id": "rdp-ra",
      "label": "RestrictedAdmin Mode",
      "phase": "access",
      "hint": "NT hash authentication mode.",
      "values": {
        "authMode": "ntlm",
        "certIgnore": true,
        "dynamicRes": true
      }
    },
    {
      "id": "rdp-drv",
      "label": "Mapped Arsenal Share",
      "phase": "access",
      "hint": "Map local www directory.",
      "values": {
        "authMode": "password",
        "certIgnore": true,
        "driveShare": "share,/home/kali/.obol/arsenal/www"
      }
    },
    {
      "id": "rdp-tls",
      "label": "Legacy TLS Compatibility",
      "phase": "access",
      "hint": "Enable seclevel:0 for older hosts.",
      "values": {
        "authMode": "password",
        "certIgnore": true,
        "tlsSecLevelZero": true,
        "secProto": "tls"
      }
    }
  ],
  "tb-nc-penelope": [
    {
      "id": "nc-l",
      "label": "TCP Listener (nc)",
      "phase": "access",
      "hint": "Bind local TCP port.",
      "values": {
        "toolChoice": "nc",
        "verbose": true
      }
    },
    {
      "id": "pen-l",
      "label": "Managed Listener (penelope)",
      "phase": "access",
      "hint": "Session listener.",
      "values": {
        "toolChoice": "penelope"
      }
    },
    {
      "id": "nc-raw",
      "label": "Raw Text / IRC Socket",
      "phase": "enum",
      "hint": "Connect to plain-text or IRC daemon.",
      "values": {
        "toolChoice": "nc-connect",
        "rport": 6667
      }
    },
    {
      "id": "irc-cli",
      "label": "Interactive IRC Client",
      "phase": "enum",
      "hint": "Connect irssi to IRC port.",
      "values": {
        "toolChoice": "irssi",
        "rport": 6667,
        "ircNick": "audit1"
      }
    }
  ],
  "tb-sqlmap": [
    {
      "id": "sq-dbs",
      "label": "Database List",
      "phase": "enum",
      "hint": "List database names.",
      "values": {
        "inputMode": "url",
        "batch": true,
        "action": "dbs"
      }
    },
    {
      "id": "sq-req",
      "label": "Saved Request File",
      "phase": "enum",
      "hint": "Test saved HTTP file.",
      "values": {
        "inputMode": "request-file",
        "batch": true,
        "action": "current-db"
      }
    }
  ],
  "tb-enum4linux-ng": [
    {
      "id": "e4-anon",
      "label": "Null Session Check",
      "phase": "enum",
      "hint": "Anonymous directory query.",
      "values": {
        "authMode": "anonymous",
        "all": true
      }
    },
    {
      "id": "e4-auth",
      "label": "Authenticated Check",
      "phase": "enum",
      "hint": "Authenticated directory query.",
      "values": {
        "authMode": "password",
        "all": true
      }
    }
  ],
  "tb-file-transfer-helper": [
    {
      "id": "ft-http",
      "label": "HTTP Staging Server",
      "phase": "access",
      "hint": "Serve local directory.",
      "values": {
        "method": "python-http-server",
        "serveDir": "~/.obol/arsenal/www"
      }
    },
    {
      "id": "ft-smb",
      "label": "Authenticated SMB2 Share",
      "phase": "access",
      "hint": "Serve SMB2 folder.",
      "values": {
        "method": "impacket-smbserver",
        "smb2": true,
        "smbUser": "obol"
      }
    },
    {
      "id": "ft-b64",
      "label": "In-Band Base64 Stream",
      "phase": "access",
      "hint": "Encode file text.",
      "values": {
        "method": "inband-base64"
      }
    }
  ],
  "tb-linpeas": [
    {
      "id": "lp-srv",
      "label": "Serve From Kali",
      "phase": "enum",
      "hint": "Host script folder.",
      "values": {
        "mode": "serve",
        "serveDir": "~/.obol/arsenal/www"
      }
    },
    {
      "id": "lp-run",
      "label": "Local Host Audit",
      "phase": "enum",
      "hint": "Run local audit.",
      "values": {
        "mode": "run-local",
        "colorless": true
      }
    }
  ],
  "tb-winpeas": [
    {
      "id": "wp-srv",
      "label": "Serve From Kali",
      "phase": "enum",
      "hint": "Host binary folder.",
      "values": {
        "mode": "serve",
        "serveDir": "~/.obol/arsenal/www"
      }
    },
    {
      "id": "wp-run",
      "label": "Local Host Audit",
      "phase": "enum",
      "hint": "Run local audit.",
      "values": {
        "mode": "run-local"
      }
    }
  ],
  "tb-responder": [
    {
      "id": "rsp-an",
      "label": "Passive Analyze Mode",
      "phase": "recon",
      "hint": "Observe traffic only.",
      "values": {
        "mode": "analyze",
        "interface": "tun0"
      }
    },
    {
      "id": "rsp-cap",
      "label": "Active Listener Mode",
      "phase": "creds",
      "hint": "Listen on VPN interface.",
      "values": {
        "mode": "capture",
        "interface": "tun0"
      }
    }
  ],
  "tb-coercer": [
    {
      "id": "crc-scan",
      "label": "RPC Method Scan",
      "phase": "enum",
      "hint": "Test available RPC calls.",
      "values": {
        "mode": "scan",
        "authMode": "password"
      }
    },
    {
      "id": "crc-run",
      "label": "RPC Callback Test",
      "phase": "creds",
      "hint": "Connect to listener IP.",
      "values": {
        "mode": "coerce",
        "authMode": "password"
      }
    }
  ],
  "tb-msfvenom": [
    {
      "id": "mv-wexe",
      "label": "Windows x64 Binary",
      "phase": "access",
      "hint": "Stageless TCP binary.",
      "values": {
        "payload": "windows/x64/shell_reverse_tcp",
        "format": "exe",
        "output": "svc.exe"
      }
    },
    {
      "id": "mv-lelf",
      "label": "Linux x64 Binary",
      "phase": "access",
      "hint": "Stageless ELF binary.",
      "values": {
        "payload": "linux/x64/shell_reverse_tcp",
        "format": "elf",
        "output": "svc.elf"
      }
    }
  ],
  "tb-impacket-exec": [
    {
      "id": "ie-wmi",
      "label": "WMI Session",
      "phase": "access",
      "hint": "DCOM/WMI console.",
      "values": {
        "method": "wmiexec",
        "authMode": "password"
      }
    },
    {
      "id": "ie-ps",
      "label": "SCM Service Console",
      "phase": "access",
      "hint": "SMB pipe console.",
      "values": {
        "method": "psexec",
        "authMode": "ntlm"
      }
    },
    {
      "id": "ie-smb",
      "label": "SMB Script Session",
      "phase": "access",
      "hint": "No binary upload.",
      "values": {
        "method": "smbexec",
        "authMode": "ntlm"
      }
    },
    {
      "id": "ie-at",
      "label": "Task Scheduler Command",
      "phase": "access",
      "hint": "Single task output.",
      "values": {
        "method": "atexec",
        "authMode": "password",
        "command": "whoami"
      }
    }
  ],
  "tb-ntlmrelayx": [
    {
      "id": "nr-http",
      "label": "HTTP Enrollment Mode",
      "phase": "creds",
      "hint": "Certificate endpoint mode.",
      "values": {
        "mode": "single",
        "adcs": true,
        "smb2support": true,
        "noHttpServer": true
      }
    },
    {
      "id": "nr-ldap",
      "label": "LDAP Delegation Mode",
      "phase": "access",
      "hint": "Directory attribute mode.",
      "values": {
        "mode": "single",
        "delegateAccess": true,
        "smb2support": true
      }
    },
    {
      "id": "nr-socks",
      "label": "Interactive SOCKS Mode",
      "phase": "access",
      "hint": "Session proxy mode.",
      "values": {
        "mode": "file",
        "socks": true,
        "smb2support": true
      }
    },
    {
      "id": "nr-cmd",
      "label": "Single Command Mode",
      "phase": "access",
      "hint": "Remote command mode.",
      "values": {
        "mode": "single",
        "smb2support": true,
        "execCommand": "whoami"
      }
    }
  ],
  "tb-certipy": [
    {
      "id": "cp-find",
      "label": "Find Enabled Templates",
      "phase": "enum",
      "hint": "Query PKI templates.",
      "values": {
        "mode": "find",
        "findEnabled": true,
        "findVulnerable": true
      }
    },
    {
      "id": "cp-req",
      "label": "Request Subject Certificate",
      "phase": "creds",
      "hint": "Enroll template.",
      "values": {
        "mode": "req",
        "reqMethod": "rpc"
      }
    },
    {
      "id": "cp-auth",
      "label": "Authenticate With PFX",
      "phase": "creds",
      "hint": "Submit PFX file.",
      "values": {
        "mode": "auth",
        "authPfx": "user.pfx"
      }
    },
    {
      "id": "cp-ldaps",
      "label": "LDAPS Shell Mode",
      "phase": "access",
      "hint": "Schannel session.",
      "values": {
        "mode": "auth",
        "authPfx": "user.pfx",
        "authLdapShell": true,
        "authLdapScheme": "ldaps"
      }
    },
    {
      "id": "cp-shd",
      "label": "KeyCredential Update",
      "phase": "creds",
      "hint": "Auto mode.",
      "values": {
        "mode": "shadow",
        "shadowAction": "auto"
      }
    },
    {
      "id": "cp-rly",
      "label": "HTTP Enrollment Listener",
      "phase": "creds",
      "hint": "Web endpoint mode.",
      "values": {
        "mode": "relay",
        "relayTemplate": "Machine"
      }
    }
  ],
  "tb-pkinittools": [
    {
      "id": "pk-tgt",
      "label": "Request Ticket",
      "phase": "creds",
      "hint": "PFX mode.",
      "values": {
        "engine": "tgt"
      }
    },
    {
      "id": "pk-nt",
      "label": "Query Key",
      "phase": "creds",
      "hint": "Key mode.",
      "values": {
        "engine": "nt"
      }
    },
    {
      "id": "pk-s4u",
      "label": "Service Ticket",
      "phase": "access",
      "hint": "S4U mode.",
      "values": {
        "engine": "s4u"
      }
    }
  ],
  "tb-pywhisker": [
    {
      "id": "pw-ls",
      "label": "List Attribute",
      "phase": "enum",
      "hint": "Read mode.",
      "values": {
        "action": "list"
      }
    },
    {
      "id": "pw-add",
      "label": "Write Entry",
      "phase": "creds",
      "hint": "Add mode.",
      "values": {
        "action": "add"
      }
    },
    {
      "id": "pw-rm",
      "label": "Remove Entry",
      "phase": "creds",
      "hint": "Remove mode.",
      "values": {
        "action": "remove"
      }
    }
  ],
  "tb-impacket-rbcd": [
    {
      "id": "rb-rd",
      "label": "Read Attribute",
      "phase": "enum",
      "hint": "Read mode.",
      "values": {
        "engine": "rbcd",
        "extraArg": "-action read"
      }
    },
    {
      "id": "rb-add",
      "label": "Create Host Object",
      "phase": "access",
      "hint": "Add mode.",
      "values": {
        "engine": "addcomputer",
        "extraArg": "-computer-name APP01$"
      }
    },
    {
      "id": "rb-acl",
      "label": "Inspect DACL",
      "phase": "enum",
      "hint": "DACL mode.",
      "values": {
        "engine": "dacledit",
        "extraArg": "-action read"
      }
    },
    {
      "id": "rb-sid",
      "label": "Query SIDs",
      "phase": "enum",
      "hint": "SID mode.",
      "values": {
        "engine": "lookupsid",
        "extraArg": ""
      }
    }
  ],
  "tb-runascs": [
    {
      "id": "rc-t2",
      "label": "Interactive Type 2",
      "phase": "access",
      "hint": "Logon 2.",
      "values": {
        "engine": "net4",
        "logonType": "2"
      }
    },
    {
      "id": "rc-t8",
      "label": "Cleartext Type 8",
      "phase": "access",
      "hint": "Logon 8.",
      "values": {
        "engine": "net4",
        "logonType": "8"
      }
    },
    {
      "id": "rc-t9",
      "label": "NetOnly Type 9",
      "phase": "access",
      "hint": "Logon 9.",
      "values": {
        "engine": "net4",
        "logonType": "9"
      }
    },
    {
      "id": "rc-n2",
      "label": "Legacy Runtime",
      "phase": "access",
      "hint": ".NET 2.0.",
      "values": {
        "engine": "net2",
        "logonType": "2"
      }
    }
  ],
  "tb-potato": [
    {
      "id": "pt-gp4",
      "label": "GodPotato .NET 4",
      "phase": "access",
      "hint": "Modern runtime.",
      "values": {
        "engine": "gp4"
      }
    },
    {
      "id": "pt-gp2",
      "label": "GodPotato .NET 2",
      "phase": "access",
      "hint": "Legacy runtime.",
      "values": {
        "engine": "gp2"
      }
    },
    {
      "id": "pt-ps64",
      "label": "PrintSpoofer 64-bit",
      "phase": "access",
      "hint": "64-bit host.",
      "values": {
        "engine": "ps64"
      }
    },
    {
      "id": "pt-ps32",
      "label": "PrintSpoofer 32-bit",
      "phase": "access",
      "hint": "32-bit host.",
      "values": {
        "engine": "ps32"
      }
    }
  ],
  "tb-bloodyad": [
    {
      "id": "ba-1",
      "label": "List Writable Objects",
      "phase": "enum",
      "hint": "Check permissions.",
      "values": {
        "action": "get writable --detail"
      }
    },
    {
      "id": "ba-2",
      "label": "Read Object Attributes",
      "phase": "enum",
      "hint": "Query entry.",
      "values": {
        "action": "get object TARGET --attr memberOf"
      }
    },
    {
      "id": "ba-3",
      "label": "Update Account Secret",
      "phase": "creds",
      "hint": "Set value.",
      "values": {
        "action": "set password TARGET TempVal123!"
      }
    },
    {
      "id": "ba-4",
      "label": "Add Group Member",
      "phase": "access",
      "hint": "Update group.",
      "values": {
        "action": "add groupMember GROUP TARGET"
      }
    },
    {
      "id": "ba-5",
      "label": "Grant GenericAll",
      "phase": "access",
      "hint": "Update ACE.",
      "values": {
        "action": "add genericAll TARGET USER"
      }
    },
    {
      "id": "ba-6",
      "label": "Grant Replication Rights",
      "phase": "creds",
      "hint": "Update root ACE.",
      "values": {
        "action": "add dcsync USER"
      }
    },
    {
      "id": "ba-7",
      "label": "Configure RBCD Attribute",
      "phase": "access",
      "hint": "Update computer.",
      "values": {
        "action": "add rbcd TARGET$ APP01$"
      }
    },
    {
      "id": "ba-8",
      "label": "Write KeyCredential",
      "phase": "creds",
      "hint": "Add key.",
      "values": {
        "action": "add shadowCredentials TARGET"
      }
    }
  ]
};
})(typeof globalThis !== 'undefined' ? globalThis : this);
