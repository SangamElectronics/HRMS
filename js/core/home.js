/* Core: home screen - the HR overview. Real data only: employees, saved attendance, leave requests, audit log.
   Sections: today's muster, key figures, attendance trend, department mix, people events, recent activity,
   quick actions, pending actions, module summary widgets and the full feature directory. */
(function () {
  'use strict';
  var h = HR.h, U = HR.util;

  function greeting() {
    var hr = new Date().getHours();
    return hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
  }
  function panel(title, bodyNode, extra, cls) {
    return h('section', { class: 'panel ' + (cls || '') }, [
      h('header', { class: 'panel-head' }, [h('h3', { text: title }), extra || null]),
      h('div', { class: 'panel-body' }, [bodyNode])
    ]);
  }
  var skeleton = HR.ui.skeleton, empty = HR.ui.empty;
  function stat(icon, label, value, sub, tone, href) {
    var inner = [
      h('span', { class: 'stat-icon tone-soft-' + tone }, [HR.icon(icon, { size: 18 })]),
      h('span', { class: 'stat-copy' }, [
        h('span', { class: 'stat-label', text: label }),
        h('span', { class: 'stat-value', text: String(value) }),
        sub ? h('span', { class: 'stat-sub', text: sub }) : null
      ])
    ];
    return href ? h('a', { class: 'stat', href: href }, inner) : h('div', { class: 'stat' }, inner);
  }

  /* ---- data ---- */
  function monthDay(iso) { return iso && iso.length >= 10 ? iso.slice(5, 10) : ''; }
  function daysUntil(md, today) {            /* md 'MM-DD' -> whole days from today (0..365), Feb 29 handled by Date */
    var y = +today.slice(0, 4), t0 = Date.UTC(y, +today.slice(5, 7) - 1, +today.slice(8, 10));
    var t1 = Date.UTC(y, +md.slice(0, 2) - 1, +md.slice(3, 5));
    if (t1 < t0) t1 = Date.UTC(y + 1, +md.slice(0, 2) - 1, +md.slice(3, 5));
    return Math.round((t1 - t0) / 86400000);
  }
  function peopleEvents(emps, today) {
    var list = [];
    emps.forEach(function (e) {
      if (e.dob && daysUntil(monthDay(e.dob), today) <= 30) list.push({ kind: 'Birthday', name: e.name, md: monthDay(e.dob), days: daysUntil(monthDay(e.dob), today), note: e.department || '' });
      if (e.joinDate) {
        var yrs = +today.slice(0, 4) - +e.joinDate.slice(0, 4), d = daysUntil(monthDay(e.joinDate), today);
        if (d > 0 && +monthDay(e.joinDate).slice(0, 2) < +today.slice(5, 7) && +today.slice(5, 7) === 12) yrs += 1;
        if (yrs >= 1 && d <= 30) list.push({ kind: 'Work anniversary', name: e.name, md: monthDay(e.joinDate), days: d, note: yrs + (yrs === 1 ? ' year' : ' years') });
      }
    });
    return list.sort(function (a, b) { return a.days - b.days || U.collator.compare(a.name, b.name); });
  }
  function load() {
    var today = U.today();
    var out = { today: today };
    return Promise.all([HR.data.all('employees'), HR.data.all('attendance'), HR.data.all('leave_requests'), HR.audit.recent(8)]).then(function (r) {
      out.emps = r[0].filter(function (e) { return e.active !== false; });
      out.leave = r[2].filter(function (l) { return l.active !== false; });
      out.audit = r[3];
      var last = r[1].reduce(function (m, a) { return a.active !== false && a.date > m ? a.date : m; }, '');
      out.lastDate = last;
      if (!last) return out;
      return HR.register.build(last.slice(0, 7)).then(function (b) {
        var rows = HR.eom.dayRows(b, b.days.indexOf(last));
        out.summary = HR.eom.summary(rows);
        out.trend = [];
        b.days.forEach(function (day, j) {
          if (day > last) return;
          var t = HR.eom.summary(HR.eom.dayRows(b, j));
          if (t.records && t.pct !== '') out.trend.push({ label: day.slice(8, 10) + '/' + day.slice(5, 7), value: t.pct });
        });
        out.trend = out.trend.slice(-14);
        return out;
      });
    }).then(function (o) { return o; });
  }

  /* ---- sections ---- */
  function hero(d) {
    var S = HR.settings, s = d.summary, isToday = d.lastDate === d.today;
    var left = h('div', { class: 'hero-copy' }, [
      h('h2', { text: greeting() + ', HR team' }),
      h('p', { class: 'muted', text: (S.get('company.name') || 'Sangam Electronics') + ' \u00B7 ' + U.fmtDate(Date.now()) })
    ]);
    var right;
    if (!s) {
      right = empty('calendar-check', 'No attendance saved yet', 'Upload the biometric report to see today\u2019s muster here.', { href: '#/attendance/upload', label: 'Upload report' });
    } else {
      var onTime = Math.max(0, s.present - s.late);
      right = h('div', { class: 'muster-card' }, [
        h('div', { class: 'muster-top' }, [
          h('div', {}, [h('span', { class: 'muster-big', text: String(s.present) }), h('span', { class: 'muster-of', text: ' of ' + s.total + ' present' })]),
          h('span', { class: 'chip ' + (isToday ? 'ok' : 'warn'), text: isToday ? 'Today' : 'Latest saved: ' + U.fmtDate(d.lastDate) })
        ]),
        HR.charts.muster([
          { label: 'On time', value: onTime, tone: 'ok' }, { label: 'Late', value: s.late, tone: 'late' },
          { label: 'On leave', value: s.leave, tone: 'leave' }, { label: 'Absent', value: s.absent, tone: 'bad' },
          { label: 'Off day', value: s.off, tone: 'off' }, { label: 'To review / no record', value: s.review + s.noRecord, tone: 'review' }
        ], { total: s.total })
      ]);
    }
    return h('section', { class: 'hero' }, [left, right]);
  }

  function stats(d) {
    var s = d.summary, month = d.today.slice(0, 7), pend = d.leave.filter(function (l) { return l.status === 'Pending'; }).length;
    var joined = d.emps.filter(function (e) { return e.joinDate && e.joinDate.slice(0, 7) === month; }).length;
    var when = s ? (d.lastDate === d.today ? 'today' : 'on ' + U.fmtDate(d.lastDate)) : '';
    var na = s ? null : 'No data';
    return h('div', { class: 'stats' }, [
      stat('users', 'Total employees', d.emps.length, 'Active on roll', 'a', '#/employees/list'),
      stat('user-check', 'Present', s ? s.present : '\u2014', s ? (s.pct === '' ? when : s.pct + '% of working') : na, 'ok', '#/dashboard/main'),
      stat('user-x', 'Absent', s ? s.absent : '\u2014', s ? when : na, 'bad', '#/dashboard/main'),
      stat('plane', 'On leave', s ? s.leave : '\u2014', s ? when : na, 'leave', '#/leave/entries'),
      stat('alarm-clock', 'Late arrivals', s ? s.late : '\u2014', s ? (s.lateMin ? HR.attendance.hm(s.lateMin) + ' in total' : when) : na, 'late', '#/dashboard/main'),
      stat('inbox', 'Pending approvals', pend, 'Leave requests', 'review', '#/leave/entries'),
      stat('user-plus', 'New joinings', joined, 'This month', 'c', '#/employees/list')
    ]);
  }

  function deptPanel(d) {
    var map = {};
    d.emps.forEach(function (e) { var k = e.department || '(no department)'; map[k] = (map[k] || 0) + 1; });
    var items = Object.keys(map).map(function (k) { return { label: k, value: map[k] }; }).sort(function (a, b) { return b.value - a.value; });
    if (!items.length) return panel('Employees by department', empty('building-2', 'No employees yet', 'Add employees to see the department mix.', { href: '#/employees/list', label: 'Open employee list' }));
    return panel('Employees by department', HR.charts.hbars(items.slice(0, 8)),
      items.length > 8 ? h('a', { class: 'link-sm', href: '#/employees/summary', text: 'All ' + items.length + ' departments' }) : h('a', { class: 'link-sm', href: '#/employees/summary', text: 'Details' }));
  }
  function trendPanel(d) {
    if (!d.trend || d.trend.length < 2) return panel('Attendance overview', empty('chart-line', 'Not enough days yet', 'The trend appears once two days of attendance are saved.', { href: '#/attendance/upload', label: 'Upload report' }));
    return panel('Attendance overview', HR.charts.trend(d.trend, { suffix: '%' }), h('span', { class: 'muted small', text: 'Present % of working staff, last ' + d.trend.length + ' saved days' }));
  }
  function eventsPanel(d) {
    var ev = peopleEvents(d.emps, d.today).slice(0, 7);
    if (!ev.length) return panel('Birthdays and anniversaries', empty('cake', 'Nothing in the next 30 days', 'Dates come from each employee\u2019s date of birth and date of joining.'));
    return panel('Birthdays and anniversaries', h('ul', { class: 'feed' }, ev.map(function (e) {
      return h('li', {}, [
        h('span', { class: 'avatar sm', text: HR.ui.initials(e.name) }),
        h('span', { class: 'feed-copy' }, [h('strong', { text: e.name }), h('span', { class: 'muted', text: e.kind + (e.note ? ' \u00B7 ' + e.note : '') })]),
        h('span', { class: 'chip', text: e.days === 0 ? 'Today' : e.days === 1 ? 'Tomorrow' : U.fmtDate(d.today.slice(0, 4) + '-' + e.md).slice(0, 5) })
      ]);
    })));
  }
  function activityPanel(d) {
    if (!d.audit.length) return panel('Recent HR activity', empty('history', 'No activity recorded yet', 'Every add, edit and approval is logged here.'));
    return panel('Recent HR activity', h('ul', { class: 'feed' }, d.audit.map(function (a) {
      return h('li', {}, [
        h('span', { class: 'feed-dot' }),
        h('span', { class: 'feed-copy' }, [h('span', { text: U.cap(String(a.action || 'change')) + ': ' + (a.label || a.store || 'record') }), h('span', { class: 'muted small', text: U.fmtDateTime(a.ts) })])
      ]);
    })), h('a', { class: 'link-sm', href: '#/system/audit', text: 'Audit log' }));
  }
  function quickPanel() {
    var q = [
      ['user-plus', 'Add employee', '#/employees/list'], ['upload', 'Upload attendance', '#/attendance/upload'],
      ['calendar-off', 'Leave entries', '#/leave/entries'], ['table-properties', 'Monthly register', '#/monthly/register'],
      ['wallet', 'Run payroll', '#/payroll/run'], ['database-backup', 'Back up data', '#/system/backup']
    ];
    return panel('Quick actions', h('div', { class: 'quick' }, q.map(function (x) {
      return h('a', { class: 'quick-item', href: x[2] }, [h('span', { class: 'quick-icon' }, [HR.icon(x[0], { size: 18 })]), h('span', { text: x[1] })]);
    })));
  }

  function pendingPanel() {
    var body = h('div', {}, [skeleton(3)]), failed = 0;
    Promise.all((HR.pendingSources || []).map(function (src) {
      return Promise.resolve().then(src).catch(function () { failed++; return []; });
    })).then(function (lists) {
      var items = [].concat.apply([], lists).sort(function (a, b) { return String(a.due).localeCompare(String(b.due)); });
      body.innerHTML = '';
      if (failed) body.appendChild(h('div', { class: 'bad-text', text: 'Some reminders could not be loaded.' }));
      if (!items.length && !failed) { body.appendChild(empty('circle-check', 'Nothing is due', 'Training, expiries, assets and exits that need action will be listed here.')); return; }
      function row(i) {
        var late = i.due < U.today();
        return h('li', { class: late ? 'overdue' : '' }, [
          h('span', { class: 'chip ' + (late ? 'bad' : '') , text: U.fmtDate(i.due) }),
          h('a', { class: 'feed-copy', href: i.href }, [h('strong', { text: i.type }), h('span', { class: 'muted', text: i.text })])
        ]);
      }
      var list = h('ul', { class: 'feed pending' }, items.slice(0, 6).map(row));
      body.appendChild(list);
      if (items.length > 6) {
        var more = h('button', { type: 'button', class: 'btn sm feed-more', text: 'Show all ' + items.length + ' items', onClick: function () {
          items.slice(6).forEach(function (i) { list.appendChild(row(i)); }); more.remove();
        } });
        body.appendChild(more);
      }
    });
    return panel('Pending actions', body);
  }

  function featureDirectory() {
    var wrap = h('section', { class: 'panel directory' }, [h('header', { class: 'panel-head' }, [h('h3', { text: 'All features' })])]);
    var body = h('div', { class: 'panel-body' });
    HR.app.menuGroups().forEach(function (g, index) {
      var content = h('div', { class: 'dir-items', id: 'home-category-items-' + index, hidden: true }, g.items.map(function (it) {
        return h('a', { class: 'dir-item', href: it.href }, [HR.icon(g.icon, { size: 16 }), h('span', { text: it.label })]);
      }));
      var toggle = h('button', { type: 'button', class: 'dir-toggle', 'aria-expanded': 'false', 'aria-controls': 'home-category-items-' + index }, [
        h('span', { class: 'dir-icon' }, [HR.icon(g.icon, { size: 17 })]), h('span', { class: 'dir-name', text: g.name }),
        h('span', { class: 'muted small', text: g.items.length + (g.items.length === 1 ? ' screen' : ' screens') }), HR.icon('chevron-down', { size: 15, class: 'dir-chevron' })
      ]);
      toggle.addEventListener('click', function () {
        var opening = content.hidden; content.hidden = !opening; toggle.setAttribute('aria-expanded', opening ? 'true' : 'false');
      });
      body.appendChild(h('div', { class: 'dir-group' }, [toggle, content]));
    });
    wrap.appendChild(body);
    return wrap;
  }

  HR.home = {
    title: 'Overview',
    render: function (box) {
      var S = HR.settings, logo = './sun-power-logo.svg?v=20261219';
      box.appendChild(h('div', { class: 'home-head' }, [
        h('img', { src: logo, alt: 'Sun Power — Total Power Solution' }),
        h('div', {}, [h('h2', { text: 'SUN POWER' }), h('div', { class: 'muted', text: 'Total Power Solution · Today: ' + U.fmtDate(Date.now()) })])
      ]));

      if (!HR.excel.available()) {
        box.appendChild(h('div', { class: 'err-box', text: 'The Excel library is missing. Save xlsx.full.min.js in the lib folder to use Excel import and export.' }));
      }
      if (HR.backup.isDue()) {
        var t = HR.backup.lastBackup();
        box.appendChild(h('div', { class: 'warn-box' }, [
          HR.icon('triangle-alert', { size: 16 }),
          h('span', {}, [t ? 'Last backup was on ' + U.fmtDate(t) + '. ' : 'No backup has been taken yet. ', h('a', { href: '#/system/backup', text: 'Take a backup now' })])
        ]));
      }

      var dyn = h('div', { class: 'dash' }, [h('div', { class: 'hero' }, [skeleton(2), skeleton(3)]), h('div', { class: 'stats' }, [1, 2, 3, 4, 5, 6, 7].map(function () { return h('div', { class: 'stat skel-card' }); }))]);
      box.appendChild(dyn);
      load().then(function (d) {
        dyn.innerHTML = '';
        dyn.appendChild(hero(d));
        dyn.appendChild(stats(d));
        dyn.appendChild(h('div', { class: 'grid-2' }, [trendPanel(d), deptPanel(d)]));
        dyn.appendChild(h('div', { class: 'grid-3' }, [eventsPanel(d), activityPanel(d), quickPanel()]));
      }).catch(function (e) {
        dyn.innerHTML = '';
        dyn.appendChild(h('div', { class: 'err-box', text: 'The overview could not be built: ' + (e && e.message ? e.message : e) }));
        console.error(e);
      });

      box.appendChild(pendingPanel());

      var cards = h('div', { class: 'cards' });
      HR.modules.forEach(function (m) {
        m.homeWidgets.forEach(function (w) {
          var body = h('div', {}, [skeleton(2)]);
          cards.appendChild(h('div', { class: 'card' }, [h('h4', { text: w.title }), body]));
          Promise.resolve().then(function () { body.textContent = ''; return w.render(body); })
            .catch(function (e) { body.className = 'bad-text'; body.textContent = 'Could not load: ' + e.message; });
        });
      });
      if (cards.children.length) box.appendChild(panel('Module summaries', cards, null, 'plain'));
      box.appendChild(featureDirectory());
    }
  };
})();
