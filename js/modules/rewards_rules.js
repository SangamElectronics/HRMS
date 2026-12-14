/* Rewards rules (no screens): periods, who is disqualified, ranking - Sangam HRMS (Phase 10).
   Load after kaizen_rules.js. Needs HR.score, HR.eom, HR.register, HR.disc. */
(function () {
  'use strict';
  var U = HR.util, D = HR.disc, S = HR.score, E = HR.eom, L = HR.leave, R = HR.rewards = {};

  R.AWARDS = { eom: 'Employee of the Month', quarter: 'Quarterly award', year: 'Yearly award', idea: 'Best Idea', safety: 'Safety Star', zone: 'Cleanest Zone' };
  R.AWARD_NAMES = Object.keys(R.AWARDS).map(function (k) { return R.AWARDS[k]; });
  R.APPEAL_TYPES = ['Disqualified: should be listed', 'Wrong score or rank'];
  R.APPEAL_DQ = R.APPEAL_TYPES[0];
  R.SCOPES = { month: 'Month', quarter: 'Quarter', year: 'Year' };

  function r2(x) { return Math.round(x * 100) / 100; }
  function idx(ym) { return Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1; }
  function ym(i) { return Math.floor(i / 12) + '-' + U.pad(i % 12 + 1); }

  /* ---------- periods. Year = the 12 months from Settings "first month of the reward year". ---------- */
  R.yearStart = function () { var s = Math.round(D.num('rewards.yearStart', 1)); return s >= 1 && s <= 12 ? s : 1; };
  function fyStart(month) {
    var ys = R.yearStart(), y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
    return (m >= ys ? y : y - 1) * 12 + ys - 1;
  }

  R.months = function (scope, key) {
    var ys = R.yearStart(), p, s;
    if (scope === 'month') { return /^\d{4}-\d{2}$/.test(key || '') ? [key] : []; }
    if (scope === 'quarter') {
      p = /^(\d{4})-Q([1-4])$/.exec(key || '');
      if (!p) { return []; }
      s = Number(p[1]) * 12 + ys - 1 + (Number(p[2]) - 1) * 3;
      return [ym(s), ym(s + 1), ym(s + 2)];
    }
    if (!/^\d{4}$/.test(key || '')) { return []; }
    s = Number(key) * 12 + ys - 1;
    return Array.apply(null, Array(12)).map(function (x, n) { return ym(s + n); });
  };

  /* The period key (for the scope) that holds a month. */
  R.keyOf = function (scope, month) {
    if (scope === 'month') { return month; }
    var s = fyStart(month), y = Math.floor(s / 12);
    return scope === 'year' ? String(y) : y + '-Q' + (Math.floor((idx(month) - s) / 3) + 1);
  };

  /* Recent period keys, newest first. */
  R.keys = function (scope, today) {
    var cur = today.slice(0, 7), n = scope === 'month' ? 24 : scope === 'quarter' ? 8 : 4, step = scope === 'month' ? 1 : scope === 'quarter' ? 3 : 12, out = [], i;
    for (i = 0; i < n; i++) { out.push(R.keyOf(scope, ym(idx(cur) - i * step))); }
    return out;
  };

  R.label = function (scope, key) {
    var m = R.months(scope, key);
    if (!m.length) { return key; }
    if (scope === 'month') { return 'Month ' + L.monthLabel(key); }
    var range = ' (' + L.monthLabel(m[0]) + ' to ' + L.monthLabel(m[m.length - 1]) + ')';
    return scope === 'quarter' ? 'Quarter Q' + key.slice(6) + ' ' + key.slice(0, 4) + range : 'Year ' + key + range;
  };
  R.parseLabel = function (text) {
    var t = String(text || ''), p;
    if ((p = /^Month (\d{2})-(\d{4})/.exec(t))) { return { scope: 'month', key: p[2] + '-' + p[1] }; }
    if ((p = /^Quarter Q([1-4]) (\d{4})/.exec(t))) { return { scope: 'quarter', key: p[2] + '-Q' + p[1] }; }
    if ((p = /^Year (\d{4})/.exec(t))) { return { scope: 'year', key: p[1] }; }
    return null;
  };
  R.end = function (scope, key) { var m = R.months(scope, key); return m.length ? D.monthEnd(m[m.length - 1]) : ''; };
  R.minMonths = function (scope) { return scope === 'month' ? 1 : D.num(scope === 'quarter' ? 'rewards.minMonthsQuarter' : 'rewards.minMonthsYear', scope === 'quarter' ? 3 : 10); };
  R.winners = function () { return Math.max(1, Math.round(D.num('rewards.winners', 1))); };

  /* ---------- who is disqualified in a month ---------- */
  R.warnTypes = function () {
    var w = HR.settings.get('rewards.warningBlock') || 'Written and final';
    return w === 'None' ? [] : w === 'Any warning' ? D.WARNINGS : ['Written warning', 'Final warning'];
  };
  R.gradeBad = function (grade) { return !grade || grade > (HR.settings.get('rewards.minGrade') || 'B'); };

  /* month 'YYYY-MM' -> promise of {CODE: {empCode, name, department, type, total, kaizen, grade, detail, att, why:[{hard, text}]}}.
     "hard" reasons are about conduct and safety (No reward grade, live warning). Special awards use hard reasons only.
     memo (optional object) keeps a month from being calculated twice in one screen. */
  R.facts = function (month, memo) {
    memo = memo || {};
    if (memo[month]) { return memo[month]; }
    var today = U.today(), asOf = D.monthEnd(month) < today ? D.monthEnd(month) : today;
    memo[month] = Promise.all([S.compute(month), HR.register.build(month), D.load()]).then(function (r) {
      var att = {}, out = {}, wt = R.warnTypes(), useAtt = HR.settings.get('rewards.useAttendance') !== 'No';
      E.month(r[1]).rows.forEach(function (m) { att[String(m.empCode).toUpperCase()] = m; });
      r[0].rows.forEach(function (row) {
        var code = String(row.empCode).toUpperCase(), a = att[code], why = [];
        if (row.grade === 'No reward') { why.push({ hard: true, text: 'Serious violation: rewards removed' }); }
        else if (R.gradeBad(row.grade)) { why.push({ hard: false, text: row.grade ? 'Grade ' + row.grade + ' is below the minimum' : 'No grade' }); }
        r[2].actions.forEach(function (x) {
          if (String(x.empCode).toUpperCase() === code && wt.indexOf(x.type) >= 0 && x.date <= asOf && D.actionStatus(x, asOf) === 'Live') {
            why.push({ hard: true, text: 'Live ' + x.type + (x.expiryDate ? ' until ' + U.fmtDate(x.expiryDate) : '') });
          }
        });
        if (useAtt && a && !a.eligible) { why.push({ hard: false, text: 'Attendance: ' + a.why }); }
        out[code] = { month: month, empCode: code, name: row.name, department: row.department || '', type: row.type, total: Number(row.total) || 0,
          kaizen: Number(row.kaizen) || 0, grade: row.grade, detail: row.detail || '', att: a ? Number(a.total) || 0 : 0, why: why };
      });
      return out;
    });
    return memo[month];
  };

  /* Months of a period up to this month, calculated one after another. -> {months, by: {CODE: [facts per month]}} */
  R.collect = function (scope, key, progress) {
    var cur = U.today().slice(0, 7), months = R.months(scope, key).filter(function (m) { return m <= cur; }), memo = {}, by = {}, chain = Promise.resolve();
    months.forEach(function (m, n) {
      chain = chain.then(function () { if (progress) { progress(n + 1, months.length); } return R.facts(m, memo); }).then(function (f) {
        Object.keys(f).forEach(function (c) { (by[c] = by[c] || []).push(f[c]); });
      });
    });
    return chain.then(function () { return { months: months, by: by }; });
  };

  /* Appeals that were upheld: {"CODE|scope|key": appeal} for one award. */
  R.reinstated = function (awardName) {
    return HR.data.all('reward_appeals').then(function (all) {
      var set = {};
      all.forEach(function (a) {
        if (a.active !== false && a.status === 'Decided' && a.result === 'Upheld' && a.appealType === R.APPEAL_DQ && a.awardKind === awardName) {
          set[String(a.empCode).toUpperCase() + '|' + a.scope + '|' + a.periodKey] = a;
        }
      });
      return set;
    });
  };

  /* ---------- ranking ---------- */
  R.order = function (a, b) { return (b.total - a.total) || (b.kaizen - a.kaizen) || (b.att - a.att) || U.collator.compare(a.empCode, b.empCode); };
  R.same = function (a, b) { return a.total === b.total && a.kaizen === b.kaizen && a.att === b.att; };

  /* Rank inside each work type (Factory, Office, Field). Equal scores share a rank. */
  R.rankGroups = function (rows) {
    var out = [];
    S.TYPES.forEach(function (g) {
      var list = rows.filter(function (x) { return x.type === g; }).sort(R.order);
      list.forEach(function (x, n) { x.rank = n && R.same(list[n - 1], x) ? list[n - 1].rank : n + 1; });
      out = out.concat(list);
    });
    return out;
  };

  function avg(list, key) { return r2(list.reduce(function (t, f) { return t + f[key]; }, 0) / (list.length || 1)); }

  /* Employee of the Month / quarterly / yearly list. A disqualified employee is NOT in listed; the reason is kept in "not".
     Strict (default): one disqualified month in the period removes the person from that period's list.
     Reinstated by an upheld appeal: the person is listed and marked. */
  R.rank = function (awardName, scope, key, progress) {
    return Promise.all([R.collect(scope, key, progress), R.reinstated(awardName)]).then(function (r) {
      var c = r[0], re = r[1], need = Math.min(R.minMonths(scope), c.months.length), strict = HR.settings.get('rewards.periodStrict') !== 'No';
      var listed = [], not = {};
      Object.keys(c.by).forEach(function (code) {
        var list = c.by[code], back = !!re[code + '|' + scope + '|' + key], bad = [], good = [], why = [], last = list[list.length - 1];
        list.forEach(function (f) { (f.why.length && !back ? bad : good).push(f); });
        bad.forEach(function (f) { f.why.forEach(function (x) { why.push(L.monthLabel(f.month) + ': ' + x.text); }); });
        var use = strict ? list : good;
        if (!strict || !bad.length) { if (use.length < need) { why.push('Scored in ' + use.length + ' month(s); needs ' + need); } }
        if ((strict && bad.length) || use.length < need) { not[code] = { name: last.name, type: last.type, why: why.join('; ') }; return; }
        listed.push({ key: code, empCode: code, name: last.name, department: last.department, type: last.type, months: use.length, total: avg(use, 'total'),
          kaizen: avg(use, 'kaizen'), att: avg(use, 'att'), grade: scope === 'month' ? last.grade : '',
          note: back && list.some(function (f) { return f.why.length; }) ? 'Reinstated on appeal' : (why.length ? 'Not counted: ' + why.join('; ') : '') });
      });
      return { listed: R.rankGroups(listed), not: not, months: c.months };
    });
  };

  /* Conduct and safety blocks only (hard reasons) over a period: {CODE: text}. Used by the special awards. */
  R.blocks = function (awardName, scope, key, progress) {
    return Promise.all([R.collect(scope, key, progress), R.reinstated(awardName)]).then(function (r) {
      var out = {};
      Object.keys(r[0].by).forEach(function (code) {
        if (r[1][code + '|' + scope + '|' + key]) { return; }
        var why = [];
        r[0].by[code].forEach(function (f) { f.why.forEach(function (x) { if (x.hard) { why.push(L.monthLabel(f.month) + ': ' + x.text); } }); });
        if (why.length) { out[code] = why.join('; '); }
      });
      return { blocked: out, by: r[0].by, months: r[0].months };
    });
  };
})();
