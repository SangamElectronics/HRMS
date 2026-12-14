/* Best Idea, Safety Star, Cleanest Zone candidate lists - Sangam HRMS (Phase 10). Load after rewards_rules.js. */
(function () {
  'use strict';
  var U = HR.util, D = HR.disc, K = HR.kaizen, R = HR.rewards;

  function r2(x) { return Math.round(x * 100) / 100; }

  function rankBy(rows, cmp, same) {
    rows.sort(cmp);
    rows.forEach(function (x, n) { x.rank = n && same(rows[n - 1], x) ? rows[n - 1].rank : n + 1; });
    return rows;
  }

  /* Points of one factor out of its weight, from the scorecard "Factor points" text, e.g. "Safety 12.5/15". null = factor not used. */
  R.factorPct = function (detail, name) {
    var parts = String(detail || '').split(', '), i, m;
    for (i = 0; i < parts.length; i++) {
      m = /^(.*) ([\d.]+)\/([\d.]+)$/.exec(parts[i]);
      if (m && m[1] === name && Number(m[3]) > 0) { return 100 * Number(m[2]) / Number(m[3]); }
    }
    return null;
  };

  /* Best Idea: ideas implemented in the period with proof. Highest benefit in rupees first, then idea points.
     The idea giver must not be blocked (No reward grade or live warning). Blocked team members are left out of the credit. */
  R.ideas = function (scope, key, progress) {
    var name = R.AWARDS.idea, months = R.months(scope, key);
    return Promise.all([R.blocks(name, scope, key, progress), HR.data.all('kaizen_ideas'), HR.data.all('employees')]).then(function (r) {
      var emp = {}, rows = [], not = {};
      r[2].forEach(function (e) { if (e.active !== false) { emp[String(e.empCode).toUpperCase()] = e; } });
      r[1].forEach(function (i) {
        if (i.active === false || i.status !== 'Implemented' || months.indexOf(String(i.implementDate).slice(0, 7)) < 0) { return; }
        var codes = K.codes(i), sub = codes[0];
        if (r[0].blocked[sub] || !emp[sub]) {
          not[sub] = { name: i.name, type: '', why: 'Idea #' + i.id + ': ' + (r[0].blocked[sub] || 'not an active employee') };
          return;
        }
        var ok = codes.filter(function (c) { return emp[c] && !r[0].blocked[c]; });
        rows.push({ key: 'I' + i.id, id: i.id, empCode: sub, name: i.name, title: i.title, codes: ok,
          list: ok.map(function (c) { return { empCode: c, name: emp[c].name }; }),
          people: ok.map(function (c) { return c + ' ' + emp[c].name; }).join(', '), benefit: Number(i.benefitAmount) || 0, points: K.total(i), date: i.implementDate });
      });
      return { listed: rankBy(rows, function (a, b) { return (b.benefit - a.benefit) || (b.points - a.points) || (a.id - b.id); },
        function (a, b) { return a.benefit === b.benefit && a.points === b.points; }), not: not, months: r[0].months, emp: emp };
    });
  };

  /* Safety Star: highest average Safety factor in the period. Needs the factor in enough months and no conduct block. */
  R.safety = function (scope, key, progress) {
    var name = R.AWARDS.safety;
    return R.blocks(name, scope, key, progress).then(function (b) {
      var fname = HR.safety.factor.fault(), min = D.num('rewards.safetyMinPct', 100), need = Math.min(R.minMonths(scope), b.months.length), rows = [], not = {};
      Object.keys(b.by).forEach(function (code) {
        var list = b.by[code], last = list[list.length - 1], pcts = [];
        list.forEach(function (f) { var p = R.factorPct(f.detail, fname); if (p !== null) { pcts.push(p); } });
        if (!pcts.length) { return; }
        var pct = r2(pcts.reduce(function (t, x) { return t + x; }, 0) / pcts.length), why = [];
        if (b.blocked[code]) { why.push(b.blocked[code]); }
        if (pcts.length < need) { why.push('Safety scored in ' + pcts.length + ' month(s); needs ' + need); }
        if (pct < min) { why.push('Safety average ' + pct + '% is below ' + min + '%'); }
        if (why.length) { not[code] = { name: last.name, type: last.type, why: why.join('; ') }; return; }
        rows.push({ key: code, empCode: code, name: last.name, department: last.department, type: last.type, months: pcts.length, pct: pct,
          total: r2(list.reduce(function (t, f) { return t + f.total; }, 0) / list.length) });
      });
      return { listed: rankBy(rows, function (a, c) { return (c.pct - a.pct) || (c.total - a.total) || U.collator.compare(a.empCode, c.empCode); },
        function (a, c) { return a.pct === c.pct && a.total === c.total; }), not: not, months: b.months };
    });
  };

  /* Cleanest Zone: best pass rate of 5S audits in the period. The zone owner must not be blocked. */
  R.zones = function (scope, key, progress) {
    var name = R.AWARDS.zone;
    return Promise.all([R.blocks(name, scope, key, progress), HR.data.all('zones'), HR.data.all('audits')]).then(function (r) {
      var months = R.months(scope, key), cur = U.today().slice(0, 7), done = months.filter(function (m) { return m <= cur; }).length;
      var need = D.num('rewards.zoneMinAudits', 2) * done, rows = [], not = {};
      r[1].forEach(function (z) {
        if (z.active === false) { return; }
        var list = r[2].filter(function (a) {
          return a.active !== false && a.zone === z.zone && months.indexOf(String(a.date).slice(0, 7)) >= 0 && (a.result === 'Passed' || a.result === 'Failed');
        });
        var owner = String(z.empCode || '').toUpperCase(), passed = list.filter(function (a) { return a.result === 'Passed'; }).length, why = [];
        if (!owner) { why.push('Zone has no owner'); }
        if (r[0].blocked[owner]) { why.push('Zone owner ' + owner + ': ' + r[0].blocked[owner]); }
        if (list.length < Math.max(1, need)) { why.push('Only ' + list.length + ' audit(s) done; needs ' + Math.max(1, need)); }
        if (why.length) { not[z.zone.toUpperCase()] = { name: z.zone, type: '', why: why.join('; ') }; return; }
        rows.push({ key: z.zone, zone: z.zone, empCode: owner, name: z.name || '', audits: list.length, passed: passed, failed: list.length - passed,
          rate: r2(100 * passed / list.length) });
      });
      return { listed: rankBy(rows, function (a, b) { return (b.rate - a.rate) || (b.passed - a.passed) || U.collator.compare(a.zone, b.zone); },
        function (a, b) { return a.rate === b.rate && a.passed === b.passed; }), not: not, months: r[0].months };
    });
  };
})();
