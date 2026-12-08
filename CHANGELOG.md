## v13.2 - Hybrid Enterprise Campaign, Method Tabs, Smart Listener Orchestration & Real-Shell Resilience (December 2026)

- **End-to-End 6-Host Hybrid Enterprise Topology & Cloud-Split Parity:**
  - Validated full deterministic Cockpit progression across multiple 6-host hybrid enterprise networks (3-host Active Directory domains behind dual-homed `Ligolo-ng` pivots + 3 standalone Linux/Windows DMZ hosts) and 37+ single-box simulations driven by raw unedited Kali terminal logs.
  - Upgraded the private Cloudflare Worker evaluation boundary (`cloud/worker/worker.js`) and client isolation bridge (`cloud-bridge.js`) to full `v13.2` parity (`19` packs, `388` moves, `1,615+` commands, `ports.js` smart callback/stager orchestration, `narratives`, `tableColWidths`, `activeFindingsForProfile`, local screenshot placeholder round-tripping, and auto-selection credential resolution).
- **Method Tabs, Guided Steppers & Co-Located Listener Switcher (`#/path`):**
  - Promoted dual-locus and multi-method moves onto unified **`RUN FROM: Remote (Kali) | On-Host Shell`** cards with clickable **`Method 1 / Method 2 / Method 3`** tabs (such as `Method 1: Base64 (No Network)` | `Method 2: Local Compiler` | `Method 3: HTTP :8000`), `Compact / All (N)` expansion toggles, and interactive per-method step pills.
  - Co-located **`Set Up First`** listener switcher pills (**`Penelope`** `-ms 20` default with live session-cap saturation rotation, `rlwrap + nc`, `nc`, `pwncat-cs`) directly above callback commands with automatic HTTP stager vs listener port collision avoidance.
- **Real-Shell & Degraded-Network Survival Doctors:**
  - Audited and hardened Windows on-host templates against PowerShell 5.1 AST rules (eliminating Evil-WinRM `&`/`&&` separator traps) and Kali Linux `zsh` `!` history-expansion quoting traps.
  - Added async Windows `sc.exe` service-stop polling (`1056` already running, `1062` stopped, `1053` SCM timeout) and automatic restart/reboot recovery rotation, plus Nmap `--open` omitted-host packet-drop detection (`Reliable Retry (No --open)` at `--min-rate 1500`).
- **AD / Pivot Campaign Cohesion, Credential Isolation & Arsenal Loadout (`#/scoreboard`, `#/loadout`):**
  - Added origin-first `No AD surface` credential isolation on standalone workgroup targets, multi-principal `bloodyAD` writable-ACL sweeps, inline 2-step BloodHound `.zip` card uploads, pre-pivot post-proof loot sweeps, and sibling-host callout banners when an active branch completes.
  - Upgraded `#/scoreboard` with separate **IP Address** and **Hostname** columns plus `Captured` / `Pending` / `N/A - Swept` flag status chips, and updated `#/loadout` with modern Kali (Python 3.13 / OpenSSL 3) `uv`-isolated tooling, Penelope, and automated archive staging.

## v13.1.4 - Method Tabs, Per-Command Listener Prep, In-Band Base64 Staging, Standalone Windows UAC/RDP Proof & Scoreboard Sweep States (2026-11-12)

- **Cockpit Method Tabs, Per-Method Steppers & Full-Width Command Cards (`#/path`):**
  - Redesigned command blocks to span full card width with clean line wrapping and compact top-right copy icons that confirm copies with a checkmark without shifting layout.
  - Replaced hidden alternate-command drawers with explicit **Method Tabs** (`Method 1`, `Method 2`, ...), a `Compact` / `All (N)` expansion toggle, persistent drawer state, and interactive per-method step pills (`Step 1 -> Step 2`).
  - Added locus-scoped steppers (`onhost_stepper` and `executionLocus`) so dual-mode moves like `windows-old-hives` pair a 1-shot `Remote (Kali)` download-and-parse lead with an interactive 4-step `On-Host Shell` Evil-WinRM stepper on the same card.
- **Co-Located `Set Up First` Callback Listener Switcher & Loadout Additions (`#/path`, `#/loadout`):**
  - Co-located `Start Listener` setup blocks directly above reverse-shell commands, auto-detecting the active command's callback port (adding `sudo` when `< 1024`) and providing persistent 1-click listener switcher pills (**`Penelope`** default, `rlwrap + nc`, `nc`, `pwncat-cs`).
  - Added **Penelope**, **Sublime Text** (`subl`), **`uv`** (Python 3.12 runtime manager), and **`libssl-dev`** to the Loadout / Arsenal catalog.
- **Zero-Network In-Band Base64 Staging & Service/Egress Doctors:**
  - Rebuilt `screen-suid-privesc` around 3 Method Tabs led by an in-band compressed Base64 workflow (`Method 1: Base64 (No Network)`) that requires zero outbound target ports or target C compilers, alongside `Method 2: Local Compiler` and `Method 3: HTTP :8000` (with 5s timeouts).
  - Updated `aerospike-udf-rce` (`CVE-2020-13151`) for strict egress environments and added the `blocker.service_unavailable` Field Doctor covering Python SDK/cluster handshake mismatches, `tun0` MTU fragmentation (`1250`), and service resets.
- **Domain/DCC2 Realm Precision, Reactive BloodHound Recompute & Multi-Host Flow:**
  - Prevented Windows `C:\Users\<name>` profile folders from polluting domain credentials with false `local_sam` realms, fixed `impacket-secretsdump` cached domain (`DCC2 / MSCache v2`) parsing (`hash.mscache`), and automatically recomputed BloodHound attack paths whenever new credentials or authenticated sessions arrive.
  - Preserved pending `pivot-ligolo` tunnel moves on dual-homed hosts after flag capture and refined cross-host `All Targets` frontier prioritization.
- **Scoreboard IP/Hostname Columns & `N/A - Swept` Flag States (`#/scoreboard`, `#/targets`):**
  - Split `#/scoreboard` target identity into separate **IP Address** and **Hostname** columns, and distinguished `Pending` flags from hosts verified to have no flag file on disk (`N/A - Swept` chips, summary counters, and Target Board badges).
- **Standalone Windows UAC/RDP Proof Flow & Hypervisor/SSO Noise Filtering:**
  - Excluded KVM/QEMU guest agent paths (`Virtio-Win`, `Spice Agent`) and stock Windows 10 SSO `cmdkey` device tokens from false-positive privesc leads, matched `stored-credentials` sub-command priority to discovered credential types, added RDP (`3389`) validation to `validate-credential`, and correlated host `local_admins` membership with validated authentication so UAC-filtered local admins cleanly unlock the 2-step RDP proof workflow.

## v13.1.3 - Full-Cockpit Multi-Lab Replay Parity, Guided Pivot Steppers, 2-Step BloodHound/ACL Workflows & Per-Target Credential Auto-Binding (2026-11-10)

- **Multi-Host AD Domain Mapping Order & 2-Step BloodHound Upload Flow (`#/path`, `#/domain`):**
  - On uncompromised multi-host Active Directory domain controllers, `bloodhound-collect` now leads at `#1` followed by `bloodyad-acl` at `#2` (while preserving `bloodyad-acl` -> `kerberoast` -> `bloodhound-collect` on single-host AD targets).
  - Added an inline 2-step workflow banner and **"Upload Collector ZIP / JSON"** button directly on the `bloodhound-collect` Cockpit card so operators can run `bloodhound-python`, paste the terminal output to advance to Step 2, and upload the generated `*_bloodhound.zip` archive without leaving `#/path`.
  - When 2 or more domain accounts are validated on the target domain, Step 1 of `bloodyad-acl` (`get writable --detail`) automatically loops across all validated domain credentials in a single pass, while suppressing self-write LDAP false positives and restricting `RBCD` leads to computer accounts.
- **Per-Target Credential Auto-Binding, Strict `forHost` Scoping & `All Targets` Filtering:**
  - When *"Keep this credential across targets"* is unchecked, each target automatically binds to the credential with the highest proven access tier on that host (`admin`/`system`/`root` > shell-capable `winrm`/`ssh`/`rdp`/`mssql` > `smb`/`ldap`, and plaintext password over NTLM hash).
  - Scoped `forHost` credential bindings to the matching target IP/hostname and deprioritized optional drawer moves from already-completed hosts in the `All Targets` view while unresolved targets remain.
- **Ligolo-ng Guided Pivot Stepper, Pre-Staged Arsenal & High-Visibility Callouts:**
  - Pre-staged Windows (`agent.exe`) and Linux (`agent`) Ligolo-ng binaries in `~/.obol/arsenal/www/`, unified the HTTP staging server port (`18080`), added automatic Step 1 -> Step 2 advancement when `ligolo-proxy` startup output is pasted, and upgraded `.ns-cmd-note`, `.ns-console-callout`, and `.ns-paste-hint` callouts across all guided sequence steps.
- **23-Host Full-Cockpit Greedy Replay & Card Verification:**
  - Verified rendered `#1` Cockpit commands (`activeCmdText`), token projection (`{{service}}`, `{{cron_script}}`, `{{archive_file}}`, `{{http_port}}`), and batch sweep target scoping across 23 hosts spanning 6 multi-host and single-host lab environments with zero regressions.
- **Cloud Worker Bridge & Engagement Route Fixes:**
  - Restored client-side Action gate/settlement metadata (`v2GetActionMeta`) and aligned `opensUpNext` (`{ needs, steps }`) serialization across the Cloudflare Worker bridge, resolving route render failures on Cockpit (`#/path`), Engagement Hub (`#/home`), Target Dossier (`#/target`), and Attack Graph (`#/graph`), with automatic SHA-1 cache-busting stamps on `index.html` and `lazy.js`.

## v13.1.2 - Full Cruise Parity in QA Harvester & End-to-End Lab Autopilot (2026-11-08)

- **Cruise Engine Integration & Audit Remediation in QA Harvester (`tools/harvest/obol-harvest.sh`):**
  - Integrated complete 5-stage Cruise capabilities (`assets/engine/cruise.js`) into `tools/harvest/obol-harvest.sh` to enable fully automated, single-run flag recovery across multi-host challenge labs (6-host hybrid enterprise AD + DMZ topology).
  - Added arsenal staging (`PrintSpoofer64.exe`, `GodPotato-NET4.exe`, `chisel`, `agent`), automated John/Hashcat offline cracking, SUID Screen 4.5.0 exploit verification, backup zip cracking, PuTTY session password harvest, `C:\Windows.old` SAM/SYSTEM extraction, `SeImpersonatePrivilege` SYSTEM execution, and automated SSH SOCKS zero-config pivot sweep.
  - Resolved 8 critical operational audit issues: VPN rate budget protection (capped at 1200 pps total), credential scope isolation, CRLF terminal line preservation, full email and local-part git credential parsing, recursive archive extraction, WinRM base64 fallback for SAM/SYSTEM, active proxychains internal subnet sweep, and clean process lifecycle traps.
  - Added explicit CLI flags (`-t` / `--target`, `-s` / `--subnet`, `-i` / `--internal-subnet`, `--loadout`) and comprehensive operator documentation in `tools/harvest/README.md`.

## v13.1 - Multi-Host Campaign Generalization, Cross-Target Credential Reuse, 3-Stage Exploit-DB Adapter & 50 Reactive Doctors (2026-11)

Completed the multi-cohort Generalization and Multi-Host Campaign expansion across 390+ diverse lab, certification, and multi-domain Active Directory scenarios, introducing cross-target credential reuse projection, the 3-stage closed-loop Exploit-DB (`searchsploit`) auto-adapter, zero-CVE custom binary and disclosed web-source triage, and CSR hypergraph ranker acceleration.

- **Outcome & Parser Precision Hardening (v13.1.1):**
  - Filtered directory-traversal `Permission denied` stderr warnings during shell enumeration, hardened failure-banner detection across FTP (`530`), LDAP (`49`), PostgreSQL (`fe_sendauth`), SMB, and HTTP probes, preserved `nxc` domain/host metadata on rejected authentication lines, and expanded `.git/HEAD`, visibility-modified source credential (`private $username` / `$password`), and Aerospike (`3000-3003`) detection.

- **Multi-Target Reuse & Pivot Projection (`#/home`, `#/path`, `#/domain`):**
  - Projects credentials, NTLM hashes, and SSH keys recovered on `host:A` onto scanned `host:B` strictly as unvalidated reuse hypotheses (`credential.reuse_candidate`, `unvalidatedOnTarget: true`) without fabricating `credential.validated` or `foothold.*`.
  - Isolates machine-bound LAPS secrets (`targetBinding`) and `domain:`-scoped gMSA hashes so local administrator passwords never cross-pollinate unrelated hosts.
  - Synthesizes `tunnel.reachable_via_pivot` across dual-homed CIDRs and ARP neighbors, and adds SharpHound v5 multi-domain forest parity with multi-column SVG attack-path rendering.
- **3-Stage Closed-Loop Exploit-DB (`searchsploit`) Auto-Adapter & 50 Reactive Repair Doctors:**
  - Subtracts stock OS/service banners, ranks non-DoS `searchsploit` PoCs by semantic version alignment while conserving single-host framework budgets, and parses `searchsploit -x` source code to bind CLI/constant parameters.
  - Warns pre-flight on leftover author Burp proxies (`exploit.hazard_burp_proxy`), Python 2 syntax (`exploit.hazard_py2`), and C compilation flags (`exploit.hazard_c_compile`).
  - Expands reactive `.fix-card` Error & Trap Doctors from `39` to **`50`** automated repair workflows.
- **Zero-CVE Custom Binary & Disclosed Web-Source Triage:**
  - Subtracts stock Linux and Windows OS baselines to isolate non-standard privileged SUID, cron, and service binaries (`privesc.custom_binary`) as well as disclosed `.git` repositories, Composer v1/v2 manifests, and LFI source files (`web.source_disclosed`, `web.manifest_disclosed`).
  - Automatically detects relative `system()` / `Process.Start()` `PATH` hijacks, writable `.so` / `.dll` imports, hardcoded connection strings, and dangerous web sinks.
- **Parser Fleet, Playbook & CSR Ranker Acceleration:**
  - Expanded 3-tier parser, shape, and Wittgensteinian inference coverage to **`18` parser modules** emitting **`290` exact fact kinds**.
  - Expanded the methodology catalog from `355` moves to **`370` moves (`1,263` runnable commands, `100.0%` authored 4-pillar Field Notes)** across `19` packs.
  - Accelerated hypergraph ranking by **`~20x`** via Compressed Sparse Row (CSR) adjacency indexing and memoized frontier evaluation.

## v13.0 - Causal Frontier Ranker, Wittgensteinian Inference, 355-Move Corpus & Hero Operator Deck (2026-10)

This release completed the architectural upgrade of OBOL's deterministic intelligence pipeline, expanding the curriculum to 355 moves across 19 packs, introducing the 3-tier Wittgensteinian Contextual Inference Engine and the 7-tier Causal Frontier & Bayesian Utility Ranker, and adding the 5-tab Hero Operator Deck, Startup Hub (`#/start`), Offline Workbench (`#/workbench`), 5-lens Library (`#/library`), and Operator Manual (`#/help/manual`).

- **Move Pack & Corpus Expansion:** Expanded from 237 moves to **355 moves across 19 packs** (`1,923` commands), 37 full end-to-end practice walkthroughs, 376 study fixture keys, 100% 4-pillar Field Notes, and 117 flag-annotated tools.
- **3-Tier Wittgensteinian Contextual Inference (`INFERENCE.md`):** Combines Tier 1 tool-signature extractors, Tier 2 structural shape matchers, and Tier 3 atomic co-occurrence families (`7A-7H`), dynamic 2D table/KV geometry, shell prompt telemetry, and causal entailment.
- **7-Tier Causal Frontier & Bayesian Utility Ranker (`RANKING.md`):** Replaced the legacy 4-tier ranker with a 7-tier (`Tier 5..-1`) Causal Frontier model, identity- and service-scoped target-profile multipliers, attempt outcome classification and dry-probe dampening, Access Epoch tracking, and terminal loop detection.
- **Cockpit 5-Tab Hero Operator Deck (`#/path`):**
  - **Flags & Proof (`Flag Capture`):** Self-locating one-liner enumeration commands surfaced first; explicit `Educated Guess` vs `Ready - Verified Path` epistemic badges on direct flag read commands; inline `CMD` / `PS` shell toggles on dual-shell commands; and one-shot combined User + Root on-host proof capture.
  - **Get On Host & Persistence & Accounts:** Instant lane switching for Evil-WinRM, xfreerdp (with `/pth` Pass-the-Hash), WMI/PsExec/SMBExec admin shells, remote WinRM/RDP unlock sequences, and 2-step authorized lab access maintenance.
  - **Shares & File Transfer (`SMB & Shares` & `Tool Stager`):** Dynamic Remote (Kali -> Target) vs Local (On Target) command mode toggles, live SMB GET/PUT path builder, and the 13-payload **Tool Stager** (`winpeas`, `linpeas`, `pspy`, `ligolo`, `chisel`, `sharphound`, `mimikatz`, `rubeus`, `godpotato`, `printspoofer`, `certify`, `powerview`, `nc64` / `RunasCs`) with per-tool staging cards and bulk cradle generation.
  - **Cred & AD Ops (`Cred & Hash Ops` & `AD & Domain Ops`):** Evidence-aware gating badges (`Kerberoastable SPNs confirmed` vs `Requires valid domain credentials - no SPNs confirmed yet`, AS-REP roast readiness, outbound ACL/BloodHound status, and multi-protocol `nxc` credential validation) plus clean `net user /domain` boilerplate filtering.
- **Startup Hub (`#/start`), Offline Workbench (`#/workbench`), 5-Lens Library (`#/library`), & Operator Manual (`#/help/manual`):** Added the `#/start` engagement setup and curated certification resource hub, expanded the client-side Workbench, expanded `#/library`, and added the 7-chapter Operator Manual, 32-term Glossary, and cross-tab search on `#/help`.

## v12.9 - No Learner Left Stranded: Trap Doctors, Two-Flag Capture Model & Workflow Preferences

- **Trap-Doctor Tier:** Detects classic lab and exam environmental walls from pasted output and surfaces a gated fix-or-guidance card: SSH `id_rsa` permission/format rejections, Kerberos clock skew (`KRB_AP_ERR_SKEW`), NTLM disabled, account lockout / must-change-password, CRLF "bad interpreter", `sudo: no tty`, AMSI blocks, Potato / `SeImpersonate` build mismatches, rate-limit / WAF throttling, hashcat format mismatches, egress-blocked payloads, SMB-signing-required relay targets, quiet Responder captures, "host seems down" ping blocks, and DNS name-resolution misses.
- **Two-Objective Flag Hunt:** Capturing the user flag (`objective.local_flag`) and capturing the root/proof flag (`objective.root_flag`) are tracked as independent objectives so grabbing `local.txt` never hides the remaining `proof.txt` objective.
- **Endgame Objective Pull:** Bounded objective pull keeps reachable, uncaptured flags at the top of the frontier without collapsing goal distance for remaining targets.
- **Per-Engagement Workflow Preferences:** Added optional *Balanced*, *Flags first, pivot last*, and *Map the network early* workflow preferences.

## v12.8 - Phased Two-Machine Pivot Wizard & Symptom-First Troubleshooter

- **Two-Machine Connection Wizard:** Phased, machine-labelled guides for `Ligolo-ng`, `Chisel`, `SSH -D`, `sshuttle`, and `dnscat2` covering Kali preparation, staging the agent binary onto the compromised host, opening the tunnel, verification checkpoints, and cleanup.
- **Symptom-First Pivot Troubleshooter:** Interactive diagnostic flow (`OBOL.pivotDoctor`) across six tunnel failure symptom sets that highlights the root-cause line from pasted output and provides a copy-ready fix.
- **Expanded Route & Interface Parsers:** Recognizes Linux `ip a` / `ip route`, `ifconfig`, Windows `ipconfig`, `netstat -rn`, and `route print` alongside `chisel`, `ligolo-ng`, and `sshuttle` connection banners.

## v12.7 - Evidence-Driven Vulnerability Fingerprint Matching

- **Vulnmatch Recognizer:** Reads pasted service/version banners, `CHANGELOG` lines, CVE strings, and Nmap vuln-script verdicts to mint conservative `vuln.<name>` candidate leads that wire directly into matching service and application exploit modules.

## v12.6 - 30/30 Gold-Standard Known-Exploit Modules

- **Promoted 23 Additional Known-Exploit Modules:** Added full teaching surfaces, 4-pillar field notes, and decision-map wiring across network service RCEs (`vsftpd 2.3.4`, `ProFTPD mod_copy`, `Samba usermap_script`, `SMBGhost`, `BlueKeep`), web app CVEs (`Shellshock`, `Heartbleed`, `Drupalgeddon2`, `phpMyAdmin`, `Webmin`), app-platform RCEs (`Apache OFBiz`, `Cacti`, `Zabbix`, `Splunk`, `Text4Shell`), niche services (`FreeSWITCH`, `JDWP`, `Usermin`, `Aerospike`, `WiFi Mouse`), and Linux local escalations (`DirtyCow`, `DirtyPipe`, `Baron Samedit`).

## v12.5 - Service DACL Abuse, Named-Pipe Impersonation & SSH Port Forwarding

- **Three New Methodology Modules:** Added Windows `SERVICE_CHANGE_CONFIG` service DACL abuse, Windows named-pipe token impersonation, and SSH local/remote port forwarding (`-L` / `-R`) with full field notes and Atlas scenarios.

## v12.4 - Beyond-Exam Cloud, AD & Web Modules

- **Zero Dead-Text Placeholders:** Converted all remaining static `<angle-bracket>` command placeholders across the move catalog into fillable `{{token}}` inputs.
- **Eleven New Modules:** Added Windows patch-gap / kernel-CVE exploitation, SCCM Network Access Account extraction, vhost-to-content-discovery handoff, Windows UAC bypass and COM hijack, Linux wildcard injection and writable `systemd` unit abuse, GraphQL introspection and broken authorization, Active Directory Certifried (`CVE-2022-26923`), Azure IMDS managed-identity token theft via SSRF, and DNS tunneling for egress-restricted hosts.
