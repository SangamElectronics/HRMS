/* Conduct rules (no screens) - Sangam HRMS (Phase 8). Load after scorecard_rules.js. */
(function () {
  'use strict';
  var U = HR.util, D = HR.disc = {};
  D.SEVERITY = ['Minor', 'Major', 'Gross'];
  D.TYPES = ['Verbal advice', 'Show-cause notice', 'Show-cause reply', 'Enquiry', 'Written warning', 'Final warning', 'Decision'];
  D.WARNINGS = ['Verbal advice', 'Written warning', 'Final warning'];
  D.APPEALABLE = D.WARNINGS.concat('Decision');
  D.DEDUCT = 'Deduct from Discipline factor';
  D.TICKED = 'Already marked in tick-sheet';

  D.num = function (key, dflt) {
    var v = HR.settings.get(key);
    return v === '' || v == null || isNaN(Number(v)) ? dflt : Number(v);
  };
  D.bad = function (msg, field) { var e = new Error(msg); if (field) { e.field = field; } throw e; };
  D.byDate = function (a, b) { return String(a.date || '').localeCompare(String(b.date || '')) || (a.id - b.id); };

  /* Dates are 'YYYY-MM-DD'. */
  D.addMonths = function (iso, n) {
    var p = iso.split('-').map(Number), t = p[0] * 12 + p[1] - 1 + n, y = Math.floor(t / 12), m = t % 12 + 1;
    return y + '-' + U.pad(m) + '-' + U.pad(Math.min(p[2], new Date(y, m, 0).getDate()));
  };
  D.addDays = function (iso, n) {
    var p = iso.split('-').map(Number), d = new Date(p[0], p[1] - 1, p[2] + n);
    return d.getFullYear() + '-' + U.pad(d.getMonth() + 1) + '-' + U.pad(d.getDate());
  };
  D.monthEnd = function (ym) { var p = ym.split('-').map(Number); return ym + '-' + U.pad(new Date(p[0], p[1], 0).getDate()); };

  D.validMonths = function (type) {
    return type === 'Verbal advice' ? D.num('disc.validVerbal', 3) : type === 'Written warning' ? D.num('disc.validWritten', 6)
      : type === 'Final warning' ? D.num('disc.validFinal', 12) : 0;
  };

  /* Live / Expired / Set aside for warning steps. A warning is live up to and including its valid-until date. */
  D.actionStatus = function (a, asOf) {
    if (a.status === 'Set aside') { return 'Set aside'; }
    if (D.WARNINGS.indexOf(a.type) < 0) { return ''; }
    return a.expiryDate && a.expiryDate < asOf ? 'Expired' : 'Live';
  };

  D.stage = function (inc, acts, today) {
    if (inc.status === 'Withdrawn') { return 'Withdrawn'; }
    var mine = acts.filter(function (a) { return a.incidentId === inc.id; }).sort(D.byDate);
    if (!mine.length) { return 'Reported'; }
    var notice = mine.filter(function (a) { return a.type === 'Show-cause notice'; }).pop();
    var reply = mine.filter(function (a) { return a.type === 'Show-cause reply'; }).pop();
    if (notice && inc.status === 'Open' && (!reply || reply.date < notice.date)) {
      return notice.dueDate && notice.dueDate < today ? 'Show-cause: reply overdue' : 'Show-cause: reply awaited';
    }
    return mine[mine.length - 1].type;
  };

  /* Last day the incident still counts: latest valid-until of its warnings that are not set aside,
     else incident date + "no warning" months. Expired warnings therefore stop counting. */
  D.countUntil = function (inc, acts) {
    var ends = acts.filter(function (a) {
      return a.incidentId === inc.id && a.active !== false && a.status !== 'Set aside' && D.WARNINGS.indexOf(a.type) >= 0 && a.expiryDate;
    }).map(function (a) { return a.expiryDate; }).sort();
    return ends.length ? ends[ends.length - 1] : D.addMonths(inc.date, D.num('disc.validNoAction', 3));
  };

  /* One incident = one deduction, on one factor (Discipline). Warnings never add a second deduction. */
  D.points = function (sev) { return D.num('disc.points' + sev, { Minor: 2, Major: 5, Gross: 10 }[sev] || 0); };
  D.monthPoints = function (inc, until, month) {
    if (inc.month === month) { return D.points(inc.severity); }
    if (month > inc.month && until >= D.monthEnd(month)) { return D.points(inc.severity) * D.num('disc.carryPercent', 50) / 100; }
    return 0;
  };

  D.poshCheck = function (text) {
    var words = String(HR.settings.get('disc.poshWords') || '').split(/[,;]/).map(U.norm).filter(Boolean), t = U.norm(text);
    return words.some(function (w) { return t.indexOf(w) >= 0; })
      ? 'This looks like a sexual harassment matter. Do not record it here. Send it only to the POSH Internal Committee.' : '';
  };

  D.fill = function (tpl, vals) {
    return String(tpl).replace(/\{(\w+)\}/g, function (m, k) { return vals[k] != null ? vals[k] : m; });
  };

  D.employees = function () {
    return HR.data.all('employees').then(function (l) {
      return l.filter(function (e) { return e.active !== false; })
        .sort(function (a, b) { return U.collator.compare(String(a.empCode), String(b.empCode)); });
    });
  };
  D.empOptions = function () {
    return D.employees().then(function (l) { return l.map(function (e) { return e.empCode + ' - ' + e.name; }); });
  };
  D.empCode = function (opt) { return String(opt || '').split(' - ')[0].trim().toUpperCase(); };

  /* incidents: all (with active flag). actions, appeals: active only. */
  D.load = function () {
    return Promise.all([HR.data.all('incidents'), HR.data.all('disc_actions'), HR.data.all('disc_appeals')]).then(function (r) {
      var on = function (x) { return x.active !== false; };
      return { incidents: r[0], actions: r[1].filter(on), appeals: r[2].filter(on) };
    });
  };

  /* Feeds the scorecard Discipline factor. */
  if (HR.score && HR.score.hooks) {
    HR.score.hooks.push(function (month) {
      return D.load().then(function (d) {
        var out = [], factor = HR.settings.get('disc.factorName') || 'Discipline and teamwork';
        d.incidents.forEach(function (i) {
          if (i.active === false || i.status === 'Withdrawn' || i.scoreMode !== D.DEDUCT || i.month > month) { return; }
          var p = D.monthPoints(i, D.countUntil(i, d.actions), month);
          if (p > 0) { out.push({ empCode: i.empCode, factor: factor, points: p, note: 'Incident ' + i.date }); }
        });
        return out;
      });
    });
  }
})();
