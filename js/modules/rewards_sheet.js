/* Combined score sheet: every employee, every month of a period, in one table and one Excel file - Sangam HRMS (Phase 10).
   Load after rewards_register.js. This is a full record sheet, not an award list: it also shows who was not eligible and why. */
(function () {
  'use strict';
  var U = HR.util, h = HR.h, D = HR.disc, L = HR.leave, K = HR.kaizen, R = HR.rewards;

  function fail(e) { HR.ui.toast(e.message, 'err'); }
  function r2(x) { return Math.round(x * 100) / 100; }

  function sheet(c) {
    c.innerHTML = '';
    var scope = h('select', {}), period = h('select', {}), msg = h('p', {}), out = h('div', {});
    Object.keys(R.SCOPES).reverse().forEach(function (s) { scope.appendChild(h('option', { value: s, text: R.SCOPES[s] })); });
    scope.value = 'quarter';
    function periods() {
      period.innerHTML = '';
      R.keys(scope.value, U.today()).forEach(function (k) { period.appendChild(h('option', { value: k, text: R.label(scope.value, k) })); });
    }

    function show() {
      var sc = scope.value, key = period.value, months;
      out.innerHTML = ''; msg.textContent = 'Calculating…';
      Promise.all([R.collect(sc, key, function (n, t) { msg.textContent = 'Calculating month ' + n + ' of ' + t + '…'; }),
        HR.data.all('kaizen_ideas'), HR.data.all('quality_records'), HR.data.all('reward_awards'), D.load()]).then(function (r) {
        months = r[0].months;
        var inP = function (d) { return months.indexOf(String(d).slice(0, 7)) >= 0; }, asOf = D.monthEnd(months[months.length - 1] || U.today().slice(0, 7));
        if (asOf > U.today()) { asOf = U.today(); }
        var ideas = {}, done = {}, qual = {}, prizes = {}, warn = {};
        r[1].forEach(function (i) {
          if (i.active === false) { return; }
          K.codes(i).forEach(function (code) {
            if (inP(i.submitDate)) { ideas[code] = (ideas[code] || 0) + 1; }
            if (i.status === 'Implemented' && inP(i.implementDate)) { done[code] = (done[code] || 0) + 1; }
          });
        });
        r[2].forEach(function (q) { if (q.active !== false && q.cause === 'Employee' && q.empCode && inP(q.date)) { qual[q.empCode] = (qual[q.empCode] || 0) + 1; } });
        r[3].forEach(function (a) {
          if (a.active === false || a.status === 'Withdrawn') { return; }
          var overlap = R.months(a.scope, a.periodKey).some(function (m) { return months.indexOf(m) >= 0; });
          if (overlap) { prizes[a.empCode] = (prizes[a.empCode] ? prizes[a.empCode] + '; ' : '') + a.awardKind + ' ' + a.periodLabel.split(' (')[0]; }
        });
        r[4].actions.forEach(function (a) {
          if (D.WARNINGS.indexOf(a.type) >= 0 && a.date <= asOf && D.actionStatus(a, asOf) === 'Live') { var k = String(a.empCode).toUpperCase(); warn[k] = (warn[k] || 0) + 1; }
        });
        var rows = Object.keys(r[0].by).map(function (code) {
          var list = r[0].by[code], last = list[list.length - 1], why = [];
          var row = { id: code, empCode: code, name: last.name, department: last.department, type: last.type, scored: list.length,
            avg: r2(list.reduce(function (t, f) { return t + f.total; }, 0) / list.length), kaizen: r2(list.reduce(function (t, f) { return t + f.kaizen; }, 0)),
            ideas: ideas[code] || 0, done: done[code] || 0, quality: qual[code] || 0, warnings: warn[code] || 0, prizes: prizes[code] || '' };
          list.forEach(function (f) {
            row['m_' + f.month] = f.total;
            f.why.forEach(function (x) { why.push(L.monthLabel(f.month) + ': ' + x.text); });
          });
          row.status = why.length ? 'Not eligible' : 'Eligible'; row.reasons = why.join('; ');
          return row;
        });
        var cols = [{ key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' }, { key: 'type', label: 'Work type' }]
          .concat(months.map(function (m) { return { key: 'm_' + m, label: 'Score ' + L.monthLabel(m), type: 'number' }; }),
            [{ key: 'scored', label: 'Months scored', type: 'number' }, { key: 'avg', label: 'Average score', type: 'number' },
              { key: 'kaizen', label: 'Kaizen bonus', type: 'number' }, { key: 'ideas', label: 'Ideas given', type: 'number' },
              { key: 'done', label: 'Ideas implemented', type: 'number' }, { key: 'quality', label: 'Quality faults (employee)', type: 'number' },
              { key: 'warnings', label: 'Live warnings', type: 'number' }, { key: 'prizes', label: 'Awards' },
              { key: 'status', label: 'Reward status' }, { key: 'reasons', label: 'Reasons' }]);
        msg.textContent = R.label(sc, key) + ': ' + rows.length + ' employee(s). Use Export to Excel on the table. Scores of closed months are the saved figures.';
        var box = h('div', {}); out.appendChild(box);
        HR.table.create({ container: box, title: 'Combined score sheet - ' + R.label(sc, key), rows: rows, columns: cols, statusFilter: false, pageSize: 50,
          exportName: 'combined_score_sheet_' + key, printOrientation: 'landscape', defaultSort: { key: 'avg', dir: 'desc' },
          searchFields: ['empCode', 'name', 'department'], filters: [{ key: 'type', label: 'Work type', options: 'auto' },
            { key: 'department', label: 'Department', options: 'auto' }, { key: 'status', label: 'Reward status', options: 'auto' }] });
      }).catch(function (e) { msg.textContent = ''; fail(e); });
    }
    scope.onchange = periods;
    periods();
    c.appendChild(h('p', {}, ['Show ', scope, ' ', period, ' ', h('button', { class: 'btn', text: 'Show', onClick: show })]));
    c.appendChild(msg); c.appendChild(out);
  }

  R.sheetScreen = { title: 'Combined score sheet', render: sheet };
})();
