/*!
 * obol engine - profile.js
 * Engagement profile: platform/exam awareness (HTB, OffSec/OSCP, PWK, THM, HTB-CPTS, CTF,
 * OSWP, custom) + machine types. Decides which flag names/formats the hunt looks for, the
 * submittable-proof requirement, the exam-floor posture, and the ranking focus nudge.
 * Faithful JS port of  (browser subset - no shell command building
 * beyond the flag-hunt token helpers). Configuration, never a proof.
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};

  var FORMAT_PATTERNS = {
    brace: /\b[A-Za-z0-9_]{2,20}\{[^}\r\n]{1,200}\}/,
    hex64: /\b[0-9a-fA-F]{64}\b/,
    hex32: /\b[0-9a-fA-F]{32}\b/,
    uuid: /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/,
    token: /^\S{1,64}$/,
  };
  var DEFAULT_FORMATS = ['brace', 'hex64', 'hex32', 'token'];
  var DEFAULT_FLAG_NAMES = ['user.txt', 'root.txt', 'local.txt', 'proof.txt', 'flag.txt', 'flag'];
  var DEFAULT_SLOTS = { 'user.txt': 'local', 'local.txt': 'local', 'root.txt': 'root', 'proof.txt': 'root' };

  var DEFAULT_PROOF = {
    required_slots: [],
    identity_linux: ['ip a', 'hostname', 'id'],
    identity_windows: ['ipconfig', 'hostname', 'whoami'],
    note: 'capture the flag and a host-identity command (ip a / hostname) in one screenshot',
    points: { local: 10, root: 10, flag: 10 },
    pass_threshold: 0,
    points_note: '',
  };

  var PRESETS = {
    oscp: { name: 'OffSec OSCP', aliases: ['offsec', 'offensive-security', 'pen-200', 'pen200', 'oscp+'],
      flags_enabled: true, default_lens: 'oscp+', report_profile: 'oscp',
      objective_label: 'local.txt, proof.txt',
      flag_names: ['local.txt', 'proof.txt'], flag_formats: ['hex32', 'hex64', 'token'],
      slots: { 'local.txt': 'local', 'proof.txt': 'root' },
      proof: { required_slots: ['local', 'root'],
        note: 'OffSec requires a screenshot of the flag with `ip a` (and hostname) visible in the same terminal, on the target host.',
        points: { local: 10, root: 10, flag: 10 }, pass_threshold: 70, ad_set_points: 40,
        ad_member_points: 10, ad_dc_points: 20, oscp_scoring_mode: 'oscp_plus',
        points_note: 'OSCP+: local.txt + proof.txt = 20 pts/standalone machine; AD set awards 10 + 10 + 20 = 40 pts progressively (70 to pass). Legacy all-or-nothing (40) is available via oscpScoringMode.' } },
    pwk: { name: 'OffSec Labs', aliases: ['oscp-lab', 'oscp-labs', 'offsec-lab', 'offsec-labs', 'pen-200-labs', 'pen200-labs'],
      flags_enabled: true, default_lens: 'oscp+', report_profile: 'oscp',
      objective_label: 'local.txt, proof.txt',
      flag_names: ['local.txt', 'proof.txt'], flag_formats: ['hex32', 'hex64', 'token'],
      slots: { 'local.txt': 'local', 'proof.txt': 'root' } },
    cpts: { name: 'Hack The Box CPTS', aliases: ['htb-cpts', 'hackthebox-cpts', 'htb-exam'],
      flags_enabled: true, default_lens: 'all', report_profile: 'cpts',
      platform_focus: ['ad.', 'web.', 'pivot.', 'credential.', 'privesc.'],
      objective_label: 'flag.txt, user.txt, root.txt (12/14 to pass)',
      flag_names: ['flag.txt', 'user.txt', 'root.txt'], flag_formats: ['hex32', 'hex64', 'brace', 'token'],
      slots: { 'user.txt': 'local', 'root.txt': 'root' },
      proof: { required_slots: [], points: { local: 1, root: 1, flag: 1 }, pass_threshold: 12,
        note: 'CPTS is graded on the report and 12/14 flags: capture each finding with reproducible evidence (command + output), CVSS/CWE, and screenshot each flag with a host-identity command in the same terminal.',
        points_note: 'HTB CPTS: 12 of 14 flags required to reach the passing threshold, graded on a commercial-standard penetration test report.' } },
    pnpt: { name: 'TCM Security PNPT', aliases: ['tcm-pnpt', 'tcm', 'tcm-security', 'practical-network-penetration-tester'],
      flags_enabled: false, default_lens: 'all', report_profile: 'pnpt',
      platform_focus: ['ad.', 'credential.', 'kerberos', 'hash.', 'smb.', 'ldap.', 'pivot.', 'domain.'],
      objective_label: 'Domain Compromise · No CTF flags',
      flag_names: [], flag_formats: [], slots: {},
      proof: { required_slots: [], no_flags: true,
        note: 'PNPT has no CTF flags: the objective is full Active Directory Domain Controller compromise starting from external/OSINT scope, graded on a professional client pentest report and live debrief.',
        points_note: 'TCM PNPT: No CTF flags exist. Compromise the Domain Controller (Domain Admin / SYSTEM) and document the full attack path and remediations.' } },
    htb: { name: 'Hack The Box', aliases: ['hackthebox', 'hack-the-box'],
      flags_enabled: true, default_lens: 'all', report_profile: 'cpts',
      objective_label: 'user.txt, root.txt',
      flag_names: ['user.txt', 'root.txt'], flag_formats: ['hex32', 'hex64', 'brace'],
      slots: { 'user.txt': 'local', 'root.txt': 'root' } },
    thm: { name: 'TryHackMe', aliases: ['tryhackme', 'try-hack-me'],
      flags_enabled: true, default_lens: 'all', report_profile: 'generic',
      objective_label: 'user.txt, root.txt, flag.txt',
      flag_names: ['user.txt', 'root.txt', 'flag.txt', 'flag1.txt', 'flag2.txt'], flag_formats: ['brace', 'hex32', 'token'],
      slots: { 'user.txt': 'local', 'root.txt': 'root' } },
    ctf: { name: 'Capture the Flag', aliases: ['capture-the-flag'],
      flags_enabled: true, default_lens: 'all', report_profile: 'technical',
      objective_label: 'flag.txt, flag, proof.txt',
      flag_names: ['flag.txt', 'flag', 'flag1.txt', 'proof.txt'], flag_formats: ['brace', 'uuid', 'hex32', 'hex64', 'token'], slots: {} },
    client: { name: 'Client Pentest', aliases: ['organization', 'org', 'corporate', 'pentest', 'consulting', 'client-pentest', 'org-pentest'],
      flags_enabled: false, default_lens: 'all', report_profile: 'client',
      platform_focus: ['service.', 'web.', 'ad.', 'credential.', 'privesc.'],
      objective_label: 'Client Deliverable · No CTF flags',
      flag_names: [], flag_formats: [], slots: {},
      proof: { required_slots: [], no_flags: true,
        note: 'Client assessments have no CTF flags: capture reproducible command + output evidence and host identity for every finding to support business impact and remediation.',
        points_note: 'Organization Assessment: Focus on vulnerability validation, business impact proof, and actionable remediation guidance.' } },
    oswp: { name: 'OffSec OSWP', hidden: true, aliases: ['offsec-wireless', 'wep-500', 'pen-210', 'pen210'],
      flags_enabled: false, default_lens: 'all', report_profile: 'oswp',
      platform_focus: ['wifi.', 'credential.'],
      objective_label: 'WPA/WEP Handshake & Key',
      flag_names: DEFAULT_FLAG_NAMES.slice(), flag_formats: DEFAULT_FORMATS.slice(), slots: Object.assign({}, DEFAULT_SLOTS),
      proof: { required_slots: [], no_flags: true, note: 'OSWP is graded on the report: for each authorized network, show the captured handshake/PMKID, the crack, and the recovered key with evidence.', wifi_screenshots: true } },
    custom: { name: 'Custom', aliases: ['default', 'generic', 'lab'],
      flags_enabled: true, default_lens: 'all', report_profile: 'generic',
      objective_label: 'user.txt, root.txt, local.txt, proof.txt',
      flag_names: DEFAULT_FLAG_NAMES.slice(), flag_formats: DEFAULT_FORMATS.slice(), slots: Object.assign({}, DEFAULT_SLOTS) },
  };
  var DEFAULT_PLATFORM = 'custom';
  var EXAM_PLATFORMS = { oscp: true, oswp: true, cpts: true, pnpt: true };
  var OSID_PLATFORMS = { oscp: true, oswp: true };
  var EXAM_LAB_COUNTERPART = { oscp: 'pwk', pwk: 'oscp', cpts: 'htb', htb: 'cpts', pnpt: 'client', client: 'pnpt' };

  var MACHINE_TYPES = {
    standalone: { name: 'Standalone server', aliases: ['standalone', 'server', 'box'], focus: ['service.', 'web.', 'http.', 'ftp.', 'ssh.', 'exploit.'] },
    dc: { name: 'Active Directory DC', aliases: ['dc', 'domain-controller', 'ad-dc', 'domaincontroller'], focus: ['ad.', 'kerberos', 'hash.tgs', 'hash.asrep', 'ldap.', 'smb.', 'domain.'] },
    member: { name: 'AD member server', aliases: ['member', 'member-server', 'ad-member'], focus: ['ad.', 'smb.', 'credential.', 'kerberos', 'service.'] },
    workstation: { name: 'AD workstation', aliases: ['workstation', 'client', 'endpoint'], focus: ['credential.', 'loot.', 'privesc.', 'smb.'] },
    lab: { name: 'Generic lab box', aliases: ['lab', 'ctf', 'practice'], focus: ['service.', 'web.', 'exploit.'] },
    wireless: { name: 'Wireless / Wi-Fi target', aliases: ['wifi', 'wlan', 'wireless', 'oswp'], focus: ['wifi.', 'credential.'] },
  };

  // Learner workflow presets:
  // Neurodivergent and disabled learners differ in the ORDER they like to attack a box, and a coach that
  // fights that order is exhausting. These presets express a personal workflow as a set of focus prefixes,
  // fed to the ranker as a NUDGE (the same modest, within-phase bonus the machine-type focus uses) - never an
  // override: a clearly evidence-driven #1 (a fresh keystone, the endgame cash-in) always stays #1.
  var WORKFLOWS = {
    balanced: { name: 'Balanced (let the Cockpit decide)', aliases: ['balanced', 'default', 'auto', 'none'], focus: [] },
    'flags-first': { name: 'Flags first, pivot last', aliases: ['flags-first', 'flags', 'flag-first', 'objective-first', 'admin-first'],
      focus: ['objective.', 'access.admin', 'access.system', 'access.root', 'privesc.'] },
    'pivot-aware': { name: 'Map the network early', aliases: ['pivot-aware', 'pivot', 'pivot-first', 'network-first', 'multihomed'],
      focus: ['scan.local', 'pivot.', 'route.', 'tunnel.'] },
  };
  var DEFAULT_WORKFLOW = 'balanced';

  function slug(s) { return String(s == null ? '' : s).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }

  var ALIAS_TO_ID = {};
  Object.keys(PRESETS).forEach(function (pid) {
    ALIAS_TO_ID[pid] = pid;
    (PRESETS[pid].aliases || []).forEach(function (a) { ALIAS_TO_ID[a] = pid; ALIAS_TO_ID[slug(a)] = pid; });
  });
  var MACHINE_ALIAS = {};
  Object.keys(MACHINE_TYPES).forEach(function (mid) {
    MACHINE_ALIAS[mid] = mid;
    (MACHINE_TYPES[mid].aliases || []).forEach(function (a) { MACHINE_ALIAS[a] = mid; });
  });
  var WORKFLOW_ALIAS = {};
  Object.keys(WORKFLOWS).forEach(function (wid) {
    WORKFLOW_ALIAS[wid] = wid;
    (WORKFLOWS[wid].aliases || []).forEach(function (a) { WORKFLOW_ALIAS[a] = wid; WORKFLOW_ALIAS[slug(a)] = wid; });
  });

  function normalizePlatform(v) { var k = slug(v); return ALIAS_TO_ID[k] || ALIAS_TO_ID[String(v || '').trim().toLowerCase()] || ''; }
  function normalizeMachineType(v) { return MACHINE_ALIAS[slug(v)] || ''; }
  function machineFocus(mt) { var m = MACHINE_TYPES[normalizeMachineType(mt)]; return m ? m.focus.slice() : []; }
  function platformFocus(plat) { var p = PRESETS[normalizePlatform(plat)]; return (p && p.platform_focus) ? p.platform_focus.slice() : []; }
  // A normalized workflow id, defaulting to 'balanced' so an unset or unknown preference never nudges.
  function normalizeWorkflow(v) { return WORKFLOW_ALIAS[slug(v)] || ''; }
  function workflowFocus(wf) { var w = WORKFLOWS[normalizeWorkflow(wf)]; return w ? w.focus.slice() : []; }
  function hasFlags(profile) {
    var prof = normalizeProfile(profile);
    if (prof.flag_names && prof.flag_names.length) return true;
    var preset = PRESETS[prof.platform] || PRESETS[DEFAULT_PLATFORM];
    return preset.flags_enabled !== false;
  }
  function defaultLens(profile) {
    var prof = normalizeProfile(profile);
    var preset = PRESETS[prof.platform] || PRESETS[DEFAULT_PLATFORM];
    return preset.default_lens || 'oscp+';
  }
  function reportProfileFor(profile) {
    var prof = normalizeProfile(profile);
    var preset = PRESETS[prof.platform] || PRESETS[DEFAULT_PLATFORM];
    return preset.report_profile || 'oscp';
  }
  // The combined ranker nudge for an engagement profile: platform focus + machine-type focus + workflow
  // preference. On flagless profiles (PNPT, Client, OSWP), 'objective.' is excluded from workflow nudges.
  function profileFocus(profile) {
    var prof = profile || {};
    var raw = platformFocus(prof.platform).concat(machineFocus(prof.machine_type)).concat(workflowFocus(prof.workflow));
    var flagsOn = hasFlags(prof);
    var seen = {}, out = [];
    raw.forEach(function (f) {
      if (!flagsOn && f === 'objective.') return;
      if (f && !seen[f]) { seen[f] = 1; out.push(f); }
    });
    return out;
  }
  function isExamPlatform(p) { return !!EXAM_PLATFORMS[normalizePlatform(p)]; }
  function counterpartPlatform(p) {
    var pid = normalizePlatform(p) || DEFAULT_PLATFORM;
    if (EXAM_LAB_COUNTERPART[pid]) return EXAM_LAB_COUNTERPART[pid];
    return EXAM_PLATFORMS[pid] ? 'htb' : 'oscp';
  }
  function toggledPlatform(cur, wantExam) {
    var pid = normalizePlatform(cur) || DEFAULT_PLATFORM;
    return isExamPlatform(pid) === wantExam ? pid : counterpartPlatform(pid);
  }

  function cleanNames(names) {
    var seen = {}, out = [];
    (names || []).forEach(function (raw) { var n = String(raw || '').trim().toLowerCase(); if (n && !seen[n]) { seen[n] = 1; out.push(n); } });
    return out;
  }
  function cleanFormats(fs) { return (fs || []).map(function (f) { return String(f || '').trim().toLowerCase(); }).filter(function (f) { return FORMAT_PATTERNS[f]; }); }

  function listPresets() {
    return Object.keys(PRESETS).filter(function (pid) { return !PRESETS[pid].hidden; }).map(function (pid) {
      var p = PRESETS[pid];
      return { id: pid, name: p.name, flag_names: p.flag_names.slice(), flag_formats: p.flag_formats.slice(),
        flags_enabled: p.flags_enabled !== false,
        objective_label: p.objective_label || p.flag_names.join(', '),
        default_lens: p.default_lens || 'oscp+',
        report_profile: p.report_profile || 'oscp',
        exam: !!EXAM_PLATFORMS[pid], osid: !!OSID_PLATFORMS[pid], ad_set: !!((p.proof || {}).ad_set_points) };
    });
  }
  function listMachineTypes() { return Object.keys(MACHINE_TYPES).map(function (mid) { return { id: mid, name: MACHINE_TYPES[mid].name }; }); }
  function listWorkflows() { return Object.keys(WORKFLOWS).map(function (wid) { return { id: wid, name: WORKFLOWS[wid].name }; }); }

  function normalizeProfile(data) {
    data = data || {};
    var platform = normalizePlatform(data.platform) || DEFAULT_PLATFORM;
    var out = { platform: platform };
    var names = cleanNames(data.flag_names), formats = cleanFormats(data.flag_formats);
    if (names.length) out.flag_names = names;
    if (formats.length) out.flag_formats = formats;
    var mt = normalizeMachineType(data.machine_type);
    if (mt) out.machine_type = mt;
    var wf = normalizeWorkflow(data.workflow);
    if (wf && wf !== DEFAULT_WORKFLOW) out.workflow = wf;
    ['candidate', 'osid', 'client', 'assessor'].forEach(function (k) { if (data[k] != null && data[k] !== '') out[k] = String(data[k]).trim(); });
    if (data.oscpScoringMode === 'legacy_all_or_nothing' || data.oscpScoringMode === 'oscp_plus') out.oscpScoringMode = data.oscpScoringMode;
    if (Array.isArray(data.ad_set)) out.ad_set = data.ad_set.map(function (h) { return String(h).trim(); }).filter(Boolean);
    if (Array.isArray(data.scope)) out.scope = data.scope.map(function (s) { return String(s).trim(); }).filter(Boolean);
    return out;
  }

  function resolveFlagConfig(profile) {
    var prof = normalizeProfile(profile);
    var preset = PRESETS[prof.platform] || PRESETS[DEFAULT_PLATFORM];
    var flagsOn = hasFlags(prof);
    var names = (prof.flag_names && prof.flag_names.length ? prof.flag_names : preset.flag_names);
    if (!names || (!names.length && flagsOn)) names = DEFAULT_FLAG_NAMES;
    var formats = (prof.flag_formats && prof.flag_formats.length ? prof.flag_formats : preset.flag_formats) || DEFAULT_FORMATS;
    var slots = Object.assign({}, DEFAULT_SLOTS, preset.slots || {});
    return {
      platform: prof.platform, platform_name: preset.name,
      flags_enabled: flagsOn,
      names: cleanNames(names),
      formats: cleanFormats(formats).length ? cleanFormats(formats) : DEFAULT_FORMATS.slice(),
      slots: slots,
    };
  }

  function resolveProofConfig(profile) {
    var prof = normalizeProfile(profile);
    var preset = PRESETS[prof.platform] || PRESETS[DEFAULT_PLATFORM];
    var spec = Object.assign({}, DEFAULT_PROOF, preset.proof || {});
    var slots = (spec.required_slots || []).filter(function (s) { return ['local', 'root', 'flag'].indexOf(s) >= 0; });
    var flagsOn = hasFlags(prof);
    var scoringMode = prof.oscpScoringMode || spec.oscp_scoring_mode || 'oscp_plus';
    return {
      platform: prof.platform, platform_name: preset.name,
      flags_enabled: flagsOn, no_flags: !flagsOn || !!spec.no_flags,
      objective_label: preset.objective_label || '',
      required_slots: slots, required: !!slots.length,
      identity_linux: spec.identity_linux.slice(), identity_windows: spec.identity_windows.slice(),
      note: spec.note, points: Object.assign({}, spec.points),
      pass_threshold: parseInt(spec.pass_threshold || 0, 10), points_note: spec.points_note || '',
      ad_set: (prof.ad_set || []).slice(), ad_set_points: parseInt(prof.ad_set_points || spec.ad_set_points || 0, 10),
      ad_member_points: parseInt(spec.ad_member_points || 10, 10),
      ad_dc_points: parseInt(spec.ad_dc_points || 20, 10),
      oscpScoringMode: scoringMode,
    };
  }

  function detectAdDomainController(adHosts, getFactsFn) {
    if (!adHosts || !adHosts.length) return '';
    function keyOf(h) { return String((h && (h.ip || h.host)) || '').trim().toLowerCase(); }
    function hasKind(fList, k) {
      if (!fList) return false;
      if (typeof fList.has === 'function') return fList.has(k);
      var arr = Array.isArray(fList) ? fList : (fList.facts || []);
      for (var i = 0; i < arr.length; i++) { if (arr[i] && arr[i].kind === k) return true; }
      return false;
    }
    function hasPort(h, fList, p) {
      if (Array.isArray(h && h.open_ports) && h.open_ports.some(function (op) { return Number(op && (op.port || op)) === p; })) return true;
      return hasKind(fList, 'port:' + p);
    }
    // 1. Explicit target.role === 'dc' (or machine_type === 'dc')
    for (var i1 = 0; i1 < adHosts.length; i1++) {
      var r = String(adHosts[i1].role || adHosts[i1].machine_type || '').trim().toLowerCase();
      if (r === 'dc' || r === 'domain-controller' || r === 'ad-dc') return keyOf(adHosts[i1]);
    }
    // 2. Fact ad.domain_controller or ad.dc_candidate
    for (var i2 = 0; i2 < adHosts.length; i2++) {
      var f2 = getFactsFn ? getFactsFn(adHosts[i2]) : (adHosts[i2].facts || []);
      if (hasKind(f2, 'ad.domain_controller') || hasKind(f2, 'ad.dc_candidate')) return keyOf(adHosts[i2]);
    }
    // 3. Ports 88 and 389 open on host while peer AD hosts lack port 88
    var k88 = [];
    for (var i3 = 0; i3 < adHosts.length; i3++) {
      var f3 = getFactsFn ? getFactsFn(adHosts[i3]) : (adHosts[i3].facts || []);
      if (hasPort(adHosts[i3], f3, 88)) k88.push({ idx: i3, has389: hasPort(adHosts[i3], f3, 389) });
    }
    if (k88.length === 1 && k88[0].has389) return keyOf(adHosts[k88[0].idx]);
    // 4. Fact loot.ntds or hash.krbtgt attributed to host
    for (var i4 = 0; i4 < adHosts.length; i4++) {
      var f4 = getFactsFn ? getFactsFn(adHosts[i4]) : (adHosts[i4].facts || []);
      if (hasKind(f4, 'loot.ntds') || hasKind(f4, 'hash.krbtgt')) return keyOf(adHosts[i4]);
    }
    return '';
  }

  function computeOscpAdScore(adHosts, rootedMap, opts) {
    opts = opts || {};
    var mode = opts.mode === 'legacy_all_or_nothing' ? 'legacy_all_or_nothing' : 'oscp_plus';
    var adSet = (opts.adSet || []).map(function (s) { return String(s || '').trim().toLowerCase(); }).filter(Boolean);
    var maxPts = parseInt(opts.maxPoints || 40, 10);
    function isRooted(h) {
      var ip = String((h && (h.ip || h.host)) || '').trim().toLowerCase();
      var lbl = String((h && (h.hostname || h.label)) || '').trim().toLowerCase();
      return !!(rootedMap && ((ip && rootedMap[ip]) || (lbl && rootedMap[lbl])));
    }
    if (mode === 'legacy_all_or_nothing') {
      var allOk = adSet.length >= 3 ? adSet.every(function (k) { return !!(rootedMap && rootedMap[k]); })
        : (adHosts && adHosts.length >= 3 && adHosts.every(isRooted));
      return { mode: mode, points: allOk ? maxPts : 0, dcHost: detectAdDomainController(adHosts || [], opts.getFacts), dcCompromised: false, membersCompromised: 0 };
    }
    var dcKey = detectAdDomainController(adHosts || [], opts.getFacts);
    var dcComp = false, members = 0;
    (adHosts || []).forEach(function (h) {
      if (!isRooted(h)) return;
      var k = String((h && (h.ip || h.host)) || '').trim().toLowerCase();
      if (dcKey && k === dcKey) dcComp = true;
      else members++;
    });
    var pts = (dcComp ? 20 : 0) + Math.min(2, members) * 10;
    if (pts > maxPts) pts = maxPts;
    return { mode: mode, points: pts, dcHost: dcKey, dcCompromised: dcComp, membersCompromised: Math.min(2, members) };
  }

  function safeNames(names) {
    var s = cleanNames(names).filter(function (n) { return /^[a-z0-9._-]{1,64}$/.test(n); });
    return s.length ? s : DEFAULT_FLAG_NAMES.slice();
  }
  function linuxInameExpr(names) { return safeNames(names).map(function (n) { return '-iname ' + n; }).join(' -o '); }
  function windowsNameList(names) { return safeNames(names).join(','); }

  OBOL.profile = {
    PRESETS: PRESETS, DEFAULT_PLATFORM: DEFAULT_PLATFORM, MACHINE_TYPES: MACHINE_TYPES,
    WORKFLOWS: WORKFLOWS, DEFAULT_WORKFLOW: DEFAULT_WORKFLOW,
    FORMAT_PATTERNS: FORMAT_PATTERNS, DEFAULT_FLAG_NAMES: DEFAULT_FLAG_NAMES, DEFAULT_FORMATS: DEFAULT_FORMATS,
    normalizePlatform: normalizePlatform, normalizeMachineType: normalizeMachineType, normalizeWorkflow: normalizeWorkflow,
    machineFocus: machineFocus, platformFocus: platformFocus, workflowFocus: workflowFocus, profileFocus: profileFocus,
    hasFlags: hasFlags, defaultLens: defaultLens, reportProfileFor: reportProfileFor,
    isExamPlatform: isExamPlatform, counterpartPlatform: counterpartPlatform,
    toggledPlatform: toggledPlatform, listPresets: listPresets, listMachineTypes: listMachineTypes, listWorkflows: listWorkflows,
    normalizeProfile: normalizeProfile, resolveFlagConfig: resolveFlagConfig, resolveProofConfig: resolveProofConfig,
    detectAdDomainController: detectAdDomainController, computeOscpAdScore: computeOscpAdScore,
    linuxInameExpr: linuxInameExpr, windowsNameList: windowsNameList,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
