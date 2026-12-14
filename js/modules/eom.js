/* Monthly attendance score, nominee confirmation and history - Sangam HRMS (Phase 6)
   Registers the "eom" module. Load after eom_daily.js. Rules are in eom_rules.js. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, L = HR.leave, R = HR.register, E = HR.eom;
  var STORE = 'eom_winners';

  function box(parent) { var d = h('div', { style: { margin: '18px 0' } }, []); parent.appendChild(d); return d; }
  function num(key, label) { return { key: key, label: label, type: 'number', align: 'right' }; }
  function label(r) { return 'Attendance star ' + r.monthText + ' ' + r.empCode; }

  function workingTable(m, o) {
    return h('table', { class: 'print-table', style: { width: '100%' } }, E.working(m, o).map(function (l) {
      return h('tr', {}, [h('th', { text: l[0], style: { textAlign: 'left', width: '40%' } }), h('td', { text: l[1] })]);
    }));
  }

  function printReport(month, res, saved) {
    var top = res.rows.filter(function (m) { return m.eligible; }).slice(0, 10);
    var head = ['Rank', 'ID', 'Name', 'Department', 'Score', 'Stars', 'Late days', 'Full days'];
    var body = h('div', {}, [
      h('p', { text: saved ? 'Confirmed: ' + saved.name + ' (' + saved.empCode + '), score ' + saved.total + (saved.note ? '. Note: ' + saved.note : '')
        : 'No nominee has been confirmed yet.' }),
      h('table', { class: 'print-table', style: { width: '100%' } }, [h('tr', {}, head.map(function (t) { return h('th', { text: t }); }))].concat(
        top.map(function (m) {
          return h('tr', {}, [m.rank, m.empCode, m.name, m.department, m.total, m.stars, m.lateDays, m.full]
            .map(function (v) { return h('td', { text: String(v) }); }));
        })))
    ]);
    HR.print.page({ title: 'Employee of the Month (attendance)', subtitle: L.monthLabel(month), body: body, orientation: 'portrait' });
  }

  function confirmNominee(month, m, res, saved, done) {
    var first = res.rows.filter(function (x) { return x.eligible && x.rank === 1; });
    var isFirst = first.some(function (x) { return x.empCode === m.empCode; });
    HR.form.open({
      title: 'Confirm ' + m.name + ' for ' + L.monthLabel(month),
      fields: [{ key: 'note', label: isFirst && !saved ? 'Note' : 'Note (why this person)', type: 'textarea', span: 2,
        required: !isFirst || !!saved, maxLength: 300 }],
      values: {},
      onSave: function (vals) {
        var rec = { month: month, monthText: L.monthLabel(month), empCode: m.empCode, name: m.name, department: m.department,
          total: m.total, stars: m.stars, lateDays: m.lateDays, full: m.full, rankInList: m.rank,
          note: String(vals.note || '').trim(), confirmedOn: U.today(), working: E.working(m, res.options) };
        if (saved) { rec.id = saved.id; }
        return HR.data.save(STORE, rec, { reason: rec.note || 'Top ranked nominee confirmed', label: label }).then(function () {
          HR.ui.toast(m.name + ' confirmed.');
          done();
        });
      }
    });
  }

  function monthScreen(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []), mon = R.monthBox();

    function show() {
      if (!R.validMonth(mon.value)) { return; }
      var month = mon.value;
      holder.innerHTML = 'Calculating…';
      Promise.all([R.build(month), HR.data.all(STORE)]).then(function (r) {
        var res = E.month(r[0]);
        var saved = r[1].filter(function (x) { return x.month === month && x.active !== false; })[0];
        holder.innerHTML = '';
        holder.appendChild(h('p', { text: saved ? 'Confirmed for this month: ' + saved.name + ' (' + saved.empCode + '), score ' + saved.total +
          (saved.note ? '. Note: ' + saved.note : '') : 'No nominee confirmed for this month yet.' }));
        holder.appendChild(h('button', { class: 'btn', text: 'Print report', onClick: function () { printReport(month, res, saved); } }));
        HR.table.create({
          container: box(holder), title: 'Attendance score ' + L.monthLabel(month), statusFilter: false, pageSize: 50,
          exportName: 'attendance_score_' + month, printOrientation: 'landscape',
          rows: res.rows.map(function (m) { return Object.assign({ yes: m.eligible ? 'Yes' : 'No' }, m); }),
          searchFields: ['empCode', 'name'], defaultSort: { key: 'order', dir: 'asc' },
          filters: [{ key: 'yes', label: 'Eligible', options: ['Yes', 'No'] }, { key: 'department', label: 'Department', options: 'auto' }],
          columns: [num('order', 'No.'), num('rank', 'Rank'), { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' },
            { key: 'department', label: 'Department' }, num('total', 'Score'), num('pAtt', 'Attendance'), num('pPun', 'Punctuality'),
            num('pFull', 'Full day'), num('pStar', 'Stars pts'), num('pEarly', 'No early'), num('stars', 'Star days'),
            { key: 'yes', label: 'Eligible' }, { key: 'why', label: 'Why not eligible' }],
          actions: [
            { label: 'Working', onClick: function (m) {
              HR.ui.dialog({ title: 'Hand check: ' + m.empCode + ' ' + m.name, size: 'lg', body: workingTable(m, res.options),
                buttons: [{ label: 'Close', onClick: function (api) { api.close(); } }] });
            } },
            { label: 'Confirm', show: function (m) { return m.eligible; }, onClick: function (m) {
              if (L.monthEnd(month) >= U.today()) { HR.ui.toast('This month has not ended.', 'err'); return; }
              confirmNominee(month, m, res, saved, show);
            } }
          ]
        });
      }).catch(function (e) { holder.innerHTML = ''; HR.ui.toast('Could not calculate: ' + e.message, 'err'); });
    }

    container.appendChild(h('div', {}, [
      h('p', { text: 'Score out of 100 from the monthly register. "Working" shows the sum for one person. ' +
        'Choosing anyone other than rank 1 needs a note.' }),
      h('p', {}, ['Month ', mon, ' ', h('button', { class: 'btn', text: 'Calculate', onClick: show })]),
      holder
    ]));
    HR.data.all('attendance').then(show).catch(function (e) { HR.ui.toast(e.message, 'err'); }); // after the month box has its month
  }

  function historyScreen(container) {
    container.innerHTML = '';
    HR.data.all(STORE).then(function (all) {
      var rows = all.filter(function (r) { return r.active !== false; })
        .map(function (r) { return Object.assign({ year: r.month.slice(0, 4) }, r); });
      HR.table.create({
        container: box(container), title: 'Confirmed winners', rows: rows, statusFilter: false, pageSize: 24, exportName: 'attendance_winners',
        searchFields: ['empCode', 'name'], defaultSort: { key: 'month', dir: 'desc' },
        filters: [{ key: 'year', label: 'Year', options: 'auto' }],
        columns: [{ key: 'month', label: 'Month', render: function (r) { return r.monthText; } }, { key: 'empCode', label: 'ID' },
          { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' }, num('total', 'Score'), num('stars', 'Star days'),
          { key: 'confirmedOn', label: 'Confirmed on', type: 'date' }, { key: 'note', label: 'Note' }]
      });
    }).catch(function (e) { HR.ui.toast('Could not load: ' + e.message, 'err'); });
  }

  function set(key, lbl, def) {
    return { key: 'eom.' + key, label: lbl, group: 'Attendance score', type: 'number', default: def, min: 0 };
  }

  HR.registerModule({
    id: 'eom', name: 'Attendance score', menuGroup: 'Attendance score', order: 230,
    stores: [{ name: 'stars', indexes: [{ name: 'key' }] }, { name: STORE, indexes: [{ name: 'month' }] }],
    settings: [set('starCount', 'Daily stars per day', 5), set('earlyCap', 'Early arrival credit limit (minutes)', 30),
      set('wAttendance', 'Weight: attendance', 30), set('wPunctuality', 'Weight: punctuality', 25), set('wFullDay', 'Weight: full days', 20),
      set('wStars', 'Weight: daily stars', 20), set('wNoEarly', 'Weight: no early leave', 5),
      set('minAttendancePct', 'Minimum attendance % to be eligible', 90), set('minPresentDays', 'Minimum present days to be eligible', 10)],
    menu: [{ screen: 'daily', label: 'Daily star', icon: '⭐' }, { screen: 'log', label: 'Star log', icon: '📒' },
      { screen: 'month', label: 'Monthly score', icon: '🏆' }, { screen: 'history', label: 'Winner history', icon: '📜' }],
    screens: { daily: E.dailyScreen, log: E.logScreen, month: { title: 'Monthly attendance score', render: monthScreen },
      history: { title: 'Winner history', render: historyScreen } }
  });
})();
