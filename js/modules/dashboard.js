/* Dashboard: present, absent, late, leave, trend, department view for any date - Sangam HRMS (Phase 6)
   Registers the "dashboard" module. Load after eom_rules.js. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance, L = HR.leave, R = HR.register, E = HR.eom;

  function card(label, value, sub) {
    return h('div', { style: { border: '1px solid #bbb', borderRadius: '6px', padding: '10px 14px', minWidth: '120px' } }, [
      h('div', { text: String(value), style: { fontSize: '26px', fontWeight: 'bold' } }),
      h('div', { text: label }),
      sub ? h('div', { text: sub, style: { fontSize: '12px', color: '#666' } }) : null
    ]);
  }
  function box(parent) { var d = h('div', { style: { margin: '18px 0' } }, []); parent.appendChild(d); return d; }
  function num(key, label) { return R.numCol(key, label); }

  function draw(holder, b, date) {
    var i = b.days.indexOf(date), rows = E.dayRows(b, i), s = E.summary(rows);
    holder.innerHTML = '';
    if (!rows.length) { holder.appendChild(h('p', { text: 'No employees to show for this date.' })); return; }
    holder.appendChild(h('h3', { text: U.cap(L.dayName(date)) + ' ' + U.fmtDate(date) }));
    if (!s.records) {
      holder.appendChild(h('p', { text: 'No attendance is saved for this date. "No record" below means nothing was uploaded for the person.' }));
    }
    holder.appendChild(h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '10px', margin: '10px 0' } }, [
      card('Employees on roll', s.total), card('Present', s.present, s.pct === '' ? '' : s.pct + '% of ' + s.working + ' working'),
      card('Absent', s.absent), card('Late', s.late, s.lateMin ? A.hm(s.lateMin) + ' in total' : ''),
      card('Early leave', s.early), card('On leave', s.leave), card('Off day', s.off),
      card('To review', s.review), card('No record', s.noRecord)
    ]));

    HR.table.create({
      container: box(holder), title: 'Department view ' + U.fmtDate(date), statusFilter: false, pageSize: 30,
      exportName: 'dashboard_departments_' + date, rows: E.deptRows(rows), searchFields: ['department'],
      columns: [{ key: 'department', label: 'Department' }, num('total', 'Employees'), num('present', 'Present'), num('absent', 'Absent'),
        num('late', 'Late'), num('early', 'Early leave'), num('leave', 'On leave'), num('off', 'Off day'),
        num('review', 'To review'), num('noRecord', 'No record'), num('pct', 'Present %')]
    });

    HR.table.create({
      container: box(holder), title: 'Employees on ' + U.fmtDate(date), rows: rows, statusFilter: false, pageSize: 25,
      exportName: 'dashboard_employees_' + date, defaultSort: { key: 'empCode', dir: 'asc' },
      searchFields: ['empCode', 'name', 'status'],
      filters: [{ key: 'category', label: 'Category', options: 'auto' }, { key: 'department', label: 'Department', options: 'auto' },
        { key: 'late', label: 'Late', options: ['Yes', 'No'] }, { key: 'early', label: 'Early leave', options: ['Yes', 'No'] }],
      columns: [{ key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' },
        { key: 'category', label: 'Category' }, { key: 'shift', label: 'Shift' }, { key: 'inTime', label: 'IN' },
        { key: 'outTime', label: 'OUT' }, { key: 'workMin', label: 'Work', value: function (r) { return r.workMin ? A.hm(r.workMin) : ''; },
          render: function (r) { return r.workMin ? A.hm(r.workMin) : ''; } },
        { key: 'lateMin', label: 'Late', value: function (r) { return r.lateMin ? A.hm(r.lateMin) : ''; }, render: function (r) { return r.lateMin ? A.hm(r.lateMin) : ''; } },
        { key: 'earlyMin', label: 'Early', value: function (r) { return r.earlyMin ? A.hm(r.earlyMin) : ''; }, render: function (r) { return r.earlyMin ? A.hm(r.earlyMin) : ''; } },
        { key: 'status', label: 'Status' }]
    });

    var trend = [];
    b.days.forEach(function (day, j) {
      var t = E.summary(E.dayRows(b, j));
      if (!t.records) { return; }
      trend.push({ date: day, day: U.cap(L.dayName(day)), present: t.present, late: t.late, absent: t.absent, leave: t.leave,
        review: t.review, pct: t.pct, bar: t.pct === '' ? '' : new Array(Math.round(t.pct / 5) + 1).join('█') });
    });
    HR.table.create({
      container: box(holder), title: 'Trend for ' + L.monthLabel(b.month) + ' (days with attendance saved)', rows: trend,
      statusFilter: false, pageSize: 31, exportName: 'dashboard_trend_' + b.month, defaultSort: { key: 'date', dir: 'asc' },
      columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'day', label: 'Day' }, num('present', 'Present'), num('late', 'Late'),
        num('absent', 'Absent'), num('leave', 'On leave'), num('review', 'To review'), num('pct', 'Present %'),
        { key: 'bar', label: 'Present (each block = 5%)', sortable: false, noSearch: true }]
    });
  }

  function render(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []), date = h('input', {}), touched = false;
    date.type = 'date'; date.value = U.today();
    date.onchange = function () { touched = true; };

    function show() {
      if (!date.value) { HR.ui.toast('Choose a date.', 'err'); return; }
      holder.innerHTML = 'Building…';
      R.build(date.value.slice(0, 7)).then(function (b) { draw(holder, b, date.value); })
        .catch(function (e) { holder.innerHTML = ''; HR.ui.toast('Could not build: ' + e.message, 'err'); });
    }
    function move(n) { if (date.value) { date.value = A.addDays(date.value, n); touched = true; show(); } }

    container.appendChild(h('div', {}, [
      h('p', { text: 'Pick any date. Figures come from saved attendance and approved leave. Weekly offs and holidays are shown as "Off day".' }),
      h('p', {}, [h('button', { class: 'btn', text: '‹ Previous day', onClick: function () { move(-1); } }), ' ', date, ' ',
        h('button', { class: 'btn', text: 'Next day ›', onClick: function () { move(1); } }), ' ',
        h('button', { class: 'btn', text: 'Show', onClick: show })]),
      holder
    ]));
    HR.data.all('attendance').then(function (all) {
      var last = all.reduce(function (m, r) { return r.active !== false && r.date > m ? r.date : m; }, '');
      if (last && !touched) { date.value = last; }
      show();
    });
  }

  HR.registerModule({
    id: 'dashboard', name: 'Dashboard', menuGroup: 'Dashboard', order: 10,
    stores: [],
    menu: [{ screen: 'main', label: 'Dashboard', icon: '📊' }],
    screens: { main: { title: 'Dashboard', render: render } },
    homeWidgets: [{
      title: 'Attendance, latest day',
      render: function (el) {
        return HR.data.all('attendance').then(function (all) {
          var last = all.reduce(function (m, r) { return r.active !== false && r.date > m ? r.date : m; }, '');
          if (!last) { el.textContent = 'No attendance saved yet.'; return; }
          return R.build(last.slice(0, 7)).then(function (b) {
            var s = E.summary(E.dayRows(b, b.days.indexOf(last)));
            el.textContent = U.fmtDate(last) + ': present ' + s.present + ', absent ' + s.absent + ', late ' + s.late + ', on leave ' + s.leave;
          });
        });
      }
    }]
  });
})();
