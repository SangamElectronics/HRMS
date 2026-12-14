/* Daily star and star log screens - Sangam HRMS (Phase 6)
   Load after eom_rules.js. The "eom" module is registered in eom.js. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance, L = HR.leave, E = HR.eom;
  var blank = A.blank;

  function box(parent) { var d = h('div', { style: { margin: '18px 0' } }, []); parent.appendChild(d); return d; }
  function label(x) { return x.empCode + ' ' + U.fmtDate(x.date); }
  function hmCol(key, name) {
    return { key: key, label: name, type: 'number', align: 'right',
      value: function (r) { return r[key]; }, render: function (r) { return A.hm(r[key]); } };
  }

  function compute(from, to) {
    return Promise.all([L.load(), HR.data.all('attendance')]).then(function (res) {
      var d = res[0], o = E.options(), by = {}, stars = [];
      res[1].forEach(function (r) {
        if (r.active !== false && r.date >= from && r.date <= to) { (by[r.date] = by[r.date] || []).push(r); }
      });
      var dates = Object.keys(by).sort();
      dates.forEach(function (date) { stars = stars.concat(E.dailyStars(by[date], d, o)); });
      return { stars: stars, dates: dates, top: o.top };
    });
  }

  /* Replace the saved stars of these dates by the new list. Stars that no longer qualify are deactivated. */
  function save(from, to, cur) {
    var reason = 'Daily stars ' + U.fmtDate(from) + ' to ' + U.fmtDate(to), isDate = {};
    cur.dates.forEach(function (x) { isDate[x] = true; });
    return HR.data.all('stars').then(function (all) {
      var old = {}, now = {}, recs = [], on = [], off = [];
      all.forEach(function (r) { old[r.key] = r; });
      cur.stars.forEach(function (s) {
        var key = s.date + '|' + s.empCode;
        now[key] = true;
        var rec = { key: key, date: s.date, monthText: U.fmtDate(s.date).slice(3), empCode: s.empCode, name: s.name,
          department: s.department, shift: s.shift, inTime: s.inTime, outTime: s.outTime, workMin: s.workMin,
          earlyCredit: s.credit, rank: s.rank };
        if (old[key]) { rec.id = old[key].id; if (old[key].active === false) { on.push(old[key]); } }
        recs.push(rec);
      });
      all.forEach(function (r) { if (r.active !== false && isDate[r.date] && !now[r.key]) { off.push(r); } });
      var chain = Promise.resolve();
      on.forEach(function (r) { chain = chain.then(function () { return HR.data.setActive('stars', r.id, true, reason, label); }); });
      off.forEach(function (r) { chain = chain.then(function () { return HR.data.setActive('stars', r.id, false, reason, label); }); });
      return chain.then(function () {
        return recs.length ? HR.data.saveMany('stars', recs, { merge: true, reason: reason, label: label }) : null;
      });
    });
  }

  function dailyScreen(container) {
    container.innerHTML = '';
    var from = h('input', {}), to = h('input', {}), result = h('div', {}, []), cur = null;
    from.type = 'date'; to.type = 'date';
    HR.data.all('attendance').then(function (all) {
      var last = all.reduce(function (m, r) { return r.active !== false && r.date > m ? r.date : m; }, '');
      if (last && !from.value) { from.value = last; to.value = last; }
    });

    function show() {
      if (!from.value || !to.value || from.value > to.value) { HR.ui.toast('Choose a valid From and To date.', 'err'); return; }
      var f = from.value, t = to.value;
      result.innerHTML = 'Calculating…';
      compute(f, t).then(function (c) {
        cur = c; result.innerHTML = '';
        if (!c.dates.length) { result.appendChild(h('p', { text: 'No saved attendance in these dates.' })); return; }
        result.appendChild(h('p', { text: c.stars.length + ' star(s) on ' + c.dates.length + ' day(s). Top ' + c.top + ' per day; equal scores are all kept.' }));
        if (c.stars.length) {
          result.appendChild(h('button', { class: 'btn', text: 'Save to star log', onClick: function () {
            HR.ui.confirm({ title: 'Save star log', message: c.stars.length + ' star record(s) for ' + c.dates.length +
              ' day(s) will be saved. Stars already saved for these days are replaced.', confirmLabel: 'Save', askReason: false }).then(function (r) {
              if (!r || !r.ok) { return; }
              return save(f, t, c).then(function () { HR.ui.toast('Star log saved.'); });
            }).catch(function (e) { HR.ui.toast('Not saved: ' + e.message, 'err'); });
          } }));
        }
        HR.table.create({
          container: box(result), title: 'Daily stars', rows: c.stars, statusFilter: false, pageSize: 25, exportName: 'daily_stars',
          defaultSort: { key: 'date', dir: 'asc' }, searchFields: ['empCode', 'name'],
          filters: [{ key: 'department', label: 'Department', options: 'auto' }],
          columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'rank', label: 'Rank', type: 'number', align: 'right' },
            { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' },
            { key: 'shift', label: 'Shift' }, { key: 'inTime', label: 'IN' }, { key: 'outTime', label: 'OUT' },
            { key: 'credit', label: 'Early credit (min)', type: 'number', align: 'right' }, hmCol('workMin', 'Work')]
        });
      }).catch(function (e) { result.innerHTML = ''; HR.ui.toast(e.message, 'err'); });
    }

    container.appendChild(h('div', {}, [
      h('p', { text: 'Star of the day: a full day, not late, no early leave, not a holiday or weekly off. Ranked by earliest arrival ' +
        '(early credit is capped, see Settings), then by longer hours. Nothing is saved until you press Save to star log.' }),
      h('p', {}, ['From ', from, ' To ', to, ' ', h('button', { class: 'btn', text: 'Show stars', onClick: show })]),
      result
    ]));
  }

  function logScreen(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []);
    container.appendChild(h('div', {}, [
      h('p', { text: 'Saved daily stars (from Daily star > Save to star log). Use the Month filter to count stars for one month.' }), holder]));
    HR.data.all('stars').then(function (all) {
      var rows = all.filter(function (r) { return r.active !== false; });
      var per = {};
      rows.forEach(function (r) {
        var p = per[r.empCode] = per[r.empCode] || { empCode: r.empCode, name: r.name, department: r.department, stars: 0, first: 0 };
        p.stars++; if (r.rank === 1) { p.first++; }
      });
      HR.table.create({
        container: box(holder), title: 'Star log', rows: rows, statusFilter: false, pageSize: 50, exportName: 'star_log',
        defaultSort: { key: 'date', dir: 'desc' }, searchFields: ['empCode', 'name'],
        filters: [{ key: 'monthText', label: 'Month', options: 'auto' }, { key: 'department', label: 'Department', options: 'auto' }],
        columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'rank', label: 'Rank', type: 'number', align: 'right' },
          { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' },
          { key: 'shift', label: 'Shift' }, { key: 'inTime', label: 'IN' }, { key: 'outTime', label: 'OUT' },
          { key: 'earlyCredit', label: 'Early credit (min)', type: 'number', align: 'right' }, hmCol('workMin', 'Work')]
      });
      HR.table.create({
        container: box(holder), title: 'Stars per employee (all saved days)', rows: Object.keys(per).map(function (k) { return per[k]; }),
        statusFilter: false, pageSize: 25, exportName: 'stars_per_employee', defaultSort: { key: 'stars', dir: 'desc' },
        searchFields: ['empCode', 'name'], filters: [{ key: 'department', label: 'Department', options: 'auto' }],
        columns: [{ key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' },
          { key: 'stars', label: 'Star days', type: 'number', align: 'right' }, { key: 'first', label: 'Rank 1 days', type: 'number', align: 'right' }]
      });
    }).catch(function (e) { HR.ui.toast('Could not load: ' + e.message, 'err'); });
  }

  E.dailyScreen = { title: 'Daily star', render: dailyScreen };
  E.logScreen = { title: 'Star log', render: logScreen };
})();
