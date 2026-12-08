/*!
 * obol ui - lazy.js - route-lazy bundle loader. Injects <script> tags on demand (works over
 * file:// and http, unlike fetch). Keeps the critical boot path tiny: only the engine core +
 * coach/evidence/home/targets load up front; tools/domain/report/graph/checklist load on first
 * navigation. Missing files degrade gracefully (the route shows a "coming online" placeholder).
 */
(function (root) {
  'use strict';
  var OBOL = root.OBOL = root.OBOL || {};

  // Files per group, in load order. Populated as bundles are built; tolerant of absent files.
  var GROUPS = {
    parsers: [],
    graph: ['assets/engine/graph.js?v=912004f5', 'assets/ui/routes/graph.js?v=42b74dc8'],
    domain: ['assets/jszip.min.js?v=c96375d5', 'assets/engine/bloodhound.js?v=53888489', 'assets/ui/bhgraph.js?v=b3d6a062', 'assets/ui/routes/domain.js?v=68cba3d6'],
    report: ['assets/jszip.min.js?v=c96375d5', 'assets/ui/routes/report.js?v=27fff42b'],
    tools: ['assets/engine/toolbuilder.js?v=cbcfc349', 'data/toolset.js?v=bcd5356c',
      'data/tool-glossary.js?v=f609eb97', 'data/tool-recipes.js?v=e6d2f59d', 'data/tool-stations.js?v=7daa9e06',
      'assets/engine/toolkit.js?v=911c9b31', 'assets/engine/shellkit.js?v=51daa949', 'assets/engine/pivotkit.js?v=a729eaf9', 'assets/ui/pivotstation.js?v=013d3d7e', 'assets/engine/workbench.js?v=ac811516', 'assets/ui/bind.js?v=53644bf5', 'assets/ui/routes/tools.js?v=d01adbfd'],
    loadout: ['assets/engine/arsenal.js?v=734c054c', 'assets/ui/routes/loadout.js?v=410fbcf5'],
    workbench: ['assets/engine/workbench.js?v=ac811516', 'assets/ui/bind.js?v=53644bf5', 'assets/ui/routes/workbench.js?v=5f485862'],
    stuck: ['data/stuck-catalog.js?v=0e28d317', 'assets/engine/stuck.js?v=9f3ec324', 'assets/ui/routes/stuck.js?v=b277de93'],
    // Library folds Stuck? in as a sub-lens, so it carries Stuck?'s data+engine+route plus the ATT&CK
    // catalog/map (for the ATT&CK lens) and the library engine itself.
    library: ['data/stuck-catalog.js?v=0e28d317', 'assets/engine/stuck.js?v=9f3ec324', 'assets/ui/routes/stuck.js?v=b277de93',
      'data/attack-catalog.js?v=f2aa133a', 'data/attack-move-map.js?v=9134c1b1',
      'data/tool-glossary.js?v=f609eb97', 'data/tool-recipes.js?v=e6d2f59d', 'data/tool-stations.js?v=7daa9e06',
      'assets/engine/toolbuilder.js?v=cbcfc349', 'data/toolset.js?v=bcd5356c', 'assets/engine/toolkit.js?v=911c9b31', 'assets/ui/bind.js?v=53644bf5',
      'assets/engine/library.js?v=c46811d5', 'assets/ui/routes/library.js?v=3e6eacfa'],
    study: ['data/tool-glossary.js?v=f609eb97', 'data/study-fixtures.js?v=57a51d88', 'assets/engine/study.js?v=8318f83a', 'assets/ui/routes/study.js?v=448822ca'],
    // data-only slice of the study group (the ~1MB sample-output fixtures + the replay engine, no Learn
    // route UI). The coach background-loads this after mount so "See It Run" can show real example output
    // in Next Steps without putting the fixtures on the critical boot path.
    studydata: ['data/tool-glossary.js?v=f609eb97', 'data/study-fixtures.js?v=57a51d88', 'assets/engine/study.js?v=8318f83a'],
    decisionmap: ['data/decision-forks.js?v=aca6d5df', 'data/parser-signatures.js?v=2c153c1d', 'data/coverage-expected.js?v=acc4df5e', 'data/flag-reach.js?v=1579f3f8', 'assets/engine/decisionmap.js?v=a3d5fa20', 'assets/ui/decisiontree.js?v=0f23b0f7'],
    checklist: ['data/oscp-scope.js?v=47e64691', 'assets/ui/routes/checklist.js?v=18bbc078'],
    target: ['assets/engine/graph.js?v=912004f5', 'assets/ui/routes/target.js?v=f75e08f3'],
    creds: ['assets/ui/routes/creds.js?v=5467688e'],
    scoreboard: ['assets/ui/routes/scoreboard.js?v=59b3efd7'],
    playbooks: ['data/playbooks-bundle.js?v=e845bbbe', 'assets/engine/playbooks.js?v=491ae80a', 'assets/ui/routes/playbooks.js?v=798d7bde'],
    cruise: ['assets/engine/arsenal.js?v=734c054c', 'data/playbooks-bundle.js?v=e845bbbe', 'assets/engine/playbooks.js?v=491ae80a', 'assets/engine/cruise.js?v=cda9b13f', 'assets/engine/pivotkit.js?v=a729eaf9', 'assets/ui/pivotstation.js?v=013d3d7e', 'assets/ui/routes/cruise.js?v=5e35b219'],
    map: ['assets/engine/engmap.js?v=e01ed168', 'assets/ui/routes/map.js?v=1155be86'],
    findings: ['data/attack-catalog.js?v=f2aa133a', 'data/attack-move-map.js?v=9134c1b1', 'data/d3fend-map.js?v=ae2b6f53', 'data/frameworks-tables.js?v=428bffd8', 'data/kev-catalog.js?v=f91dccda', 'assets/engine/frameworks.js?v=341ed948', 'assets/ui/routes/findings.js?v=e2b6caf8'],
    history: ['assets/ui/routes/history.js?v=cd292904'],
    help: ['data/help-content.js?v=48a12a15', 'assets/ui/routes/help.js?v=cee30a27'],
    start: ['data/resources.js?v=5584dd2c', 'assets/ui/routes/start.js?v=8604fc56'],
  };

  var _loaded = {};   // group -> Promise
  var _script = {};   // src -> Promise

  function loadScript(src) {
    if (_script[src]) return _script[src];
    _script[src] = new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = src; s.async = false;
      s.onload = function () { resolve(true); };
      // A failed load (404, or a content/ad blocker blocking a file by name) is not fatal, but we drop
      // its cached promise so a later attempt can retry it rather than being stuck half-loaded forever.
      s.onerror = function () { delete _script[src]; resolve(false); };
      document.head.appendChild(s);
    });
    return _script[src];
  }

  function loadGroup(name) {
    if (_loaded[name]) return _loaded[name];
    var files = GROUPS[name] || [];
    var p = files.reduce(function (acc, src) {
      return acc.then(function (allOk) { return loadScript(src).then(function (ok) { return allOk && ok; }); });
    }, Promise.resolve(true));
    // Don't cache a group that didn't fully load - a retry (e.g. the next paste) re-attempts the
    // missing file instead of running the engine with a helper permanently undefined.
    p.then(function (allOk) { if (!allOk) delete _loaded[name]; });
    _loaded[name] = p;
    return p;
  }

  // Register placeholder routes that lazy-load their group then delegate to the real route.
  function registerLazyRoutes(R) {
    ['start', 'loadout', 'workbench', 'library', 'stuck', 'study', 'tools', 'domain', 'report', 'checklist', 'graph', 'target', 'creds', 'scoreboard', 'playbooks', 'cruise', 'map', 'findings', 'history', 'help'].forEach(function (name) {
      R.register(name, {
        ensure: function () { return loadGroup(name); },
        render: function (ctx) {
          var real = OBOL.routes[name];
          if (real && real.render && real !== R._lazyStub) {
            var out = real.render(ctx);
            R._lastReal = name;
            return out;
          }
          return '<section class="route-stub"><h1 class="route-h1">' + name.charAt(0).toUpperCase() + name.slice(1) + '</h1>'
            + '<p class="route-sub">This surface is coming online in this build. If you just opened it, the bundle may still be loading, try again in a moment.</p></section>';
        },
        // forward the route's own unmount() (router.js calls it when navigating away): without this the
        // lazy wrapper swallowed it, so study's replay/bench cancel and re-entry reset never ran.
        unmount: function () {
          var real = OBOL.routes[name];
          if (real && typeof real.unmount === 'function') { try { real.unmount(); } catch (e) {} }
        },
        mounted: function (ctx) {
          var real = OBOL.routes[name];
          if (real && real.mounted) { try { real.mounted(ctx); } catch (e) {} }
        },
      });
    });
  }

  OBOL.lazy = { loadGroup: loadGroup, registerLazyRoutes: registerLazyRoutes, GROUPS: GROUPS };
})(typeof globalThis !== 'undefined' ? globalThis : this);
