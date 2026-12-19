/* Employee master module - Sangam HRMS
   Screens: Employee list (add/edit/view/deactivate/import/export/print profile)
            Summary & checks (headcount, incomplete profiles, probation due, full Excel file)
   Only this file + one <script> line in index.html. No core file is changed. */
(function () {
  'use strict';

  var U = HR.util, S = HR.settings, h = HR.h;
  var STORE = 'employees';

  // ---------- small helpers ----------
  function isActive(r) { return r.active !== false; }
  function blank(v) { return v === undefined || v === null || String(v).trim() === ''; }
  function num(key) { var n = U.parseNumber(S.get(key)); return isNaN(n) ? null : n; }
  function labelOf(r) { return r.empCode + ' - ' + r.name; }
  function mkErr(msg, field) { var e = new Error(msg); e.field = field; return e; }

  function parts(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    return m ? [+m[1], +m[2], +m[3]] : null;
  }
  function addMonths(s, n) {
    var p = parts(s);
    if (!p) { return ''; }
    var d = new Date(p[0], p[1] - 1 + n, p[2]);
    if (d.getDate() !== p[2]) { d = new Date(p[0], p[1] - 1 + n + 1, 0); } // 31st -> month end
    return d.getFullYear() + '-' + U.pad(d.getMonth() + 1) + '-' + U.pad(d.getDate());
  }
  function addDays(s, n) {
    var p = parts(s);
    if (!p) { return ''; }
    var d = new Date(p[0], p[1] - 1, p[2] + n);
    return d.getFullYear() + '-' + U.pad(d.getMonth() + 1) + '-' + U.pad(d.getDate());
  }
  function monthsBetween(a, b) {
    var pa = parts(a), pb = parts(b);
    if (!pa || !pb) { return null; }
    var m = (pb[0] - pa[0]) * 12 + (pb[1] - pa[1]);
    if (pb[2] < pa[2]) { m--; }
    return m < 0 ? 0 : m;
  }
  function tenure(r) {
    var m = monthsBetween(r.joinDate, r.leftDate || U.today());
    return m === null ? '' : Math.floor(m / 12) + ' y ' + (m % 12) + ' m';
  }
  function age(r) {
    var m = monthsBetween(r.dob, U.today());
    return m === null ? '' : Math.floor(m / 12);
  }
  function probationEnd(r) {
    var months = num('employees.probationMonths');
    if (months === null || blank(r.joinDate)) { return ''; }
    return addMonths(r.joinDate, months);
  }

  // ---------- manager choices (active employees) ----------
  function managerOptions() {
    return HR.data.all(STORE).then(function (rows) {
      return rows.filter(isActive)
        .sort(function (a, b) { return U.collator.compare(a.empCode || '', b.empCode || ''); })
        .map(labelOf);
    });
  }

  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function shiftOptions() {
    return HR.data.all('shifts').then(function (rows) {
      return rows.filter(isActive).map(function (s) { return s.code; }).sort(U.collator.compare);
    });
  }

  // ---------- fields (form, import, view, Excel) ----------
  var FIELDS = [
    { section: 'Basic details', key: 'empCode', label: 'Employee code', type: 'text', required: true, maxLength: 20, unique: true,
      aliases: ['Emp Code', 'Code', 'Employee ID', 'Emp ID'], example: 'SE0001',
      hint: 'Same as the biometric (attendance machine) ID.' },
    { key: 'name', label: 'Full name', type: 'text', required: true, maxLength: 80,
      aliases: ['Name', 'Employee name'], example: 'Ramesh Patel' },
    { key: 'nameLocal', label: 'Name in Gujarati / Hindi', type: 'text', maxLength: 80,
      hint: 'Optional. Used on printouts if needed.' },
    { key: 'fatherName', label: 'Father / spouse name', type: 'text', maxLength: 80, aliases: ['Father name'] },
    { key: 'gender', label: 'Gender', type: 'select', options: HR.lists.optionsFn('genders') },
    { key: 'dob', label: 'Date of birth', type: 'date', max: 'today', aliases: ['DOB', 'Birth date'] },
    { key: 'bloodGroup', label: 'Blood group', type: 'select', options: HR.lists.optionsFn('bloodGroups') },
    { key: 'mobile', label: 'Mobile', type: 'phone', aliases: ['Mobile no', 'Phone'] },
    { key: 'altPhone', label: 'Alternate phone', type: 'phone' },
    { key: 'email', label: 'Email', type: 'email' },
    { key: 'address', label: 'Address', type: 'textarea', span: 2, maxLength: 300 },

    { section: 'Job details', key: 'department', label: 'Department', type: 'select', required: true,
      options: HR.lists.optionsFn('departments') },
    { key: 'designation', label: 'Designation', type: 'select', options: HR.lists.optionsFn('designations') },
    { key: 'group', label: 'Group', type: 'select', options: HR.lists.optionsFn('groups'),
      hint: 'Employee group, edited in Settings > Lists.' },
    { key: 'employmentType', label: 'Employment type', type: 'select',
      options: HR.lists.optionsFn('employmentTypes') },
    { key: 'workLocation', label: 'Work location', type: 'select', options: HR.lists.optionsFn('workLocations') },
    { key: 'manager', label: 'Supervisor', type: 'select', options: managerOptions,
      hint: 'Pick from active employees (add the supervisor first).' },
    { key: 'joinDate', label: 'Date of joining', type: 'date', required: true, aliases: ['DOJ', 'Joining date', 'Start date'] },
    { key: 'shift', label: 'Shift', type: 'select', options: shiftOptions, hint: 'Add shifts in Attendance > Shifts.' },
    { key: 'weeklyOff1', label: 'Weekly off 1', type: 'select', options: DAYS,
      hint: 'Blank = company weekly off from Settings > Attendance.' },
    { key: 'weeklyOff2', label: 'Weekly off 2', type: 'select', options: DAYS },
    { key: 'nthOffDay', label: 'Nth-weekday off: day', type: 'select', options: DAYS },
    { key: 'nthOffWeeks', label: 'Nth-weekday off: which weeks', type: 'text', maxLength: 20, hint: 'For 2nd and 4th type 2,4' },
    { key: 'altOffDay', label: 'Alternate-week off: day', type: 'select', options: DAYS },
    { key: 'altOffRef', label: 'Alternate-week off: one date that was off', type: 'date' },
    { key: 'photo', label: 'Photo', type: 'image' },
    { key: 'confirmationDate', label: 'Confirmation date', type: 'date',
      hint: 'Leave blank while on probation.' },

    { section: 'Emergency contact', key: 'emergencyName', label: 'Emergency contact name', type: 'text', maxLength: 80 },
    { key: 'emergencyRelation', label: 'Emergency contact relation', type: 'text', maxLength: 40 },
    { key: 'emergencyPhone', label: 'Emergency contact phone', type: 'phone' },

    { section: 'Statutory and bank details', key: 'aadhaar', label: 'Aadhaar no', type: 'text', maxLength: 20, note: 'Sensitive' },
    { key: 'pan', label: 'PAN', type: 'text', maxLength: 20, note: 'Sensitive' },
    { key: 'uan', label: 'UAN (PF)', type: 'text', maxLength: 20 },
    { key: 'esicNo', label: 'ESIC no', type: 'text', maxLength: 20 },
    { key: 'bankName', label: 'Bank name', type: 'text', maxLength: 60 },
    { key: 'bankAccount', label: 'Bank account no', type: 'text', maxLength: 30, note: 'Sensitive' },
    { key: 'ifsc', label: 'IFSC', type: 'text', maxLength: 20 },

    { section: 'Leaving', key: 'leftDate', label: 'Date of leaving', type: 'date', aliases: ['End date'],
      hint: 'Fill only when the employee leaves, then deactivate the record.' },
    { key: 'exitReason', label: 'Exit reason', type: 'select', options: HR.lists.optionsFn('exitReasons') },
    { key: 'remarks', label: 'Remarks', type: 'textarea', span: 2, maxLength: 500 }
  ];

  var FIELD_BY_KEY = {};
  FIELDS.forEach(function (f) { FIELD_BY_KEY[f.key] = f; });

  // ---------- Excel import: free text for list fields, then tidy the rows ----------
  var FREE = { department: 1, designation: 1, group: 1, shift: 1, manager: 1 };
  var IMPORT_FIELDS = FIELDS.filter(function (f) { return f.type !== 'image'; }).map(function (f) {
    return FREE[f.key] ? Object.assign({}, f, { type: 'text', options: undefined, hint: '' }) : f;
  });
  IMPORT_FIELDS.splice(2, 0, { key: 'activeText', label: 'Active', type: 'text', example: 'Yes' });

  /* Adds new department / designation / group names to the lists, links supervisors by code or name. */
  function importRows(rows, existing) {
    var LISTS = { department: 'departments', designation: 'designations', group: 'groups' };
    var people = {};
    existing.concat(rows).forEach(function (r) {
      var code = String(r.empCode || '').trim().toUpperCase();
      if (!code || !r.name) { return; }
      people[U.norm(code)] = people[U.norm(r.name)] = code + ' - ' + String(r.name).trim();
    });
    rows = rows.map(function (src) {
      var r = Object.assign({}, src);
      r.empCode = String(r.empCode).trim().toUpperCase();
      if (r.shift !== undefined) { r.shift = String(r.shift).trim().toUpperCase(); }
      if (!blank(r.manager)) {
        r.manager = people[U.norm(String(r.manager).split(' - ')[0])] || people[U.norm(r.manager)] || String(r.manager).trim();
      }
      if (!blank(r.activeText)) { r.active = !/^(n|no|false|0|inactive|left)$/i.test(String(r.activeText).trim()); }
      delete r.activeText;
      return r;
    });
    return Object.keys(LISTS).reduce(function (chain, key) {
      return chain.then(function () {
        return HR.lists.names(LISTS[key], true).then(function (names) {
          var known = {}, add = [];
          names.forEach(function (n) { known[U.norm(n)] = n; });
          rows.forEach(function (r) {
            if (blank(r[key])) { return; }
            var k = U.norm(r[key]);
            if (!known[k]) { known[k] = String(r[key]).trim(); add.push({ list: LISTS[key], name: known[k] }); }
            r[key] = known[k];
          });
          return add.length ? HR.data.saveMany('lists', add, { reason: 'Employee import', label: function (x) { return x.name; } }) : null;
        });
      });
    }, Promise.resolve()).then(function () { return rows; });
  }

  // ---------- list screen columns ----------
  var COLUMNS = [
    { key: 'empCode', label: 'Code' },
    { key: 'name', label: 'Name', value: function (r) { return r.name || ''; }, render: function (r) {
      return h('span', { class: 'person' }, [HR.ui.avatar(r.name, r.photo, 'sm'), h('span', { class: 'person-name', text: r.name || '' })]);
    } },
    { key: 'department', label: 'Department' },
    { key: 'designation', label: 'Designation' },
    { key: 'group', label: 'Group' },
    { key: 'shift', label: 'Shift' },
    { key: 'employmentType', label: 'Type' },
    { key: 'mobile', label: 'Mobile' },
    { key: 'joinDate', label: 'Joined', type: 'date' },
    { key: 'tenure', label: 'Service', value: tenure, render: tenure },
    { key: 'active', label: 'Status', type: 'active' }
  ];

  // ---------- save checks ----------
  function beforeSave(rec) {
    rec.empCode = String(rec.empCode || '').trim().toUpperCase();
    rec.name = String(rec.name || '').trim().replace(/\s+/g, ' ');
    if (rec.leftDate && rec.joinDate && rec.leftDate < rec.joinDate) {
      throw mkErr('Date of leaving cannot be before date of joining.', 'leftDate');
    }
    if (rec.confirmationDate && rec.joinDate && rec.confirmationDate < rec.joinDate) {
      throw mkErr('Confirmation date cannot be before date of joining.', 'confirmationDate');
    }
    if (rec.dob && rec.joinDate && rec.dob >= rec.joinDate) {
      throw mkErr('Date of birth must be before date of joining.', 'dob');
    }
    var minAge = num('employees.minAge');
    if (minAge !== null && rec.dob && rec.joinDate) {
      var m = monthsBetween(rec.dob, rec.joinDate);
      if (m !== null && Math.floor(m / 12) < minAge) {
        throw mkErr('Age at joining is below the minimum age set in Settings (' + minAge + ').', 'dob');
      }
    }
    if (rec.manager && rec.empCode && String(rec.manager).indexOf(rec.empCode + ' - ') === 0) {
      throw mkErr('An employee cannot report to himself or herself.', 'manager');
    }
    if (rec.leftDate && blank(rec.exitReason)) {
      throw mkErr('Please choose an exit reason when a leaving date is entered.', 'exitReason');
    }
    // crud.saveRecord treats a truthy return as a validation error message.
    // The record has already been normalized in place, so return null on success.
    return null;
  }

  // ---------- print one profile ----------
  function printProfile(row) {
    var rows = FIELDS.filter(function (f) { return f.type !== 'image'; }).map(function (f) {
      return h('tr', {}, [
        h('th', { text: f.label, style: { textAlign: 'left', width: '32%', verticalAlign: 'top' } }),
        h('td', { text: HR.form.display(f, row[f.key]) })
      ]);
    });
    rows.push(h('tr', {}, [h('th', { text: 'Age (years)', style: { textAlign: 'left' } }), h('td', { text: String(age(row)) })]));
    rows.push(h('tr', {}, [h('th', { text: 'Service', style: { textAlign: 'left' } }), h('td', { text: tenure(row) })]));
    rows.push(h('tr', {}, [h('th', { text: 'Status', style: { textAlign: 'left' } }), h('td', { text: isActive(row) ? 'Active' : 'Inactive' })]));
    HR.print.page({
      title: 'Employee profile',
      subtitle: labelOf(row),
      body: h('div', {}, [row.photo ? h('img', { src: row.photo, alt: '', style: { height: '110px', float: 'right' } }) : null,
        h('table', { class: 'print-table', style: { width: '100%' } }, rows)]),
      orientation: 'portrait'
    });
  }


  // ---------- directory card and profile page ----------
  function employeeCard(r) {
    return h('div', { class: 'dcard-main' }, [
      h('div', { class: 'dcard-top' }, [
        HR.ui.avatar(r.name, r.photo, 'lg'),
        h('div', { class: 'dcard-id' }, [h('strong', { text: r.name || '' }), h('span', { class: 'muted', text: r.designation || 'No designation' })]),
        HR.ui.badge(isActive(r) ? 'Active' : 'Inactive', isActive(r) ? 'ok' : 'off')
      ]),
      h('dl', { class: 'dcard-facts' }, [
        h('dt', { text: 'Code' }), h('dd', { text: r.empCode || '' }),
        h('dt', { text: 'Department' }), h('dd', { text: r.department || '\u2014' }),
        h('dt', { text: 'Mobile' }), h('dd', { text: r.mobile || '\u2014' }),
        h('dt', { text: 'Joined' }), h('dd', { text: r.joinDate ? U.fmtDate(r.joinDate) + ' (' + tenure(r) + ')' : '\u2014' })
      ])
    ]);
  }

  var PROFILE_TABS = [
    { id: 'job', label: 'Job', keys: ['empCode', 'department', 'designation', 'group', 'employmentType', 'workLocation', 'manager', 'joinDate', 'confirmationDate', 'shift', 'weeklyOff1', 'weeklyOff2', 'nthOffDay', 'nthOffWeeks', 'altOffDay', 'altOffRef', 'leftDate', 'exitReason'] },
    { id: 'personal', label: 'Personal', keys: ['nameLocal', 'fatherName', 'gender', 'dob', 'bloodGroup', 'mobile', 'altPhone', 'email', 'address', 'emergencyName', 'emergencyRelation', 'emergencyPhone', 'remarks'] },
    { id: 'ids', label: 'Bank and IDs', keys: ['aadhaar', 'pan', 'uan', 'esicNo', 'bankName', 'bankAccount', 'ifsc'] }
  ];

  function openProfile(row, api) {
    var panes = {}, tabBar = h('div', { class: 'tabs', role: 'tablist' }), body = h('div', {});
    function listFor(keys) {
      var dl = h('dl', { class: 'viewlist' });
      keys.forEach(function (k) {
        var f = FIELD_BY_KEY[k]; if (!f) return;
        var v = HR.form.display(f, row[k]);
        dl.appendChild(h('dt', { text: f.label })); dl.appendChild(h('dd', { class: f.type === 'textarea' ? 'pre' : '', text: v === '' || v == null ? '\u2014' : String(v) }));
      });
      return dl;
    }
    PROFILE_TABS.forEach(function (t) { panes[t.id] = listFor(t.keys); });
    var hist = h('div', { class: 'hist-list' }, [HR.ui.skeleton(3)]);
    panes.history = hist;
    api.history().then(function (list) {
      hist.innerHTML = '';
      if (!list.length) { hist.appendChild(HR.ui.empty('history', 'No changes recorded yet', 'Edits to this profile will be listed here with the reason.')); return; }
      list.forEach(function (e) {
        var d = HR.audit.describe(e);
        hist.appendChild(h('div', { class: 'hist-row' }, [h('span', { class: 'muted', text: U.fmtDateTime(e.ts) + ' \u00B7 ' + e.action + ': ' }), d + (e.reason ? ' (Reason: ' + e.reason + ')' : '')]));
      });
    });
    var tabs = PROFILE_TABS.concat([{ id: 'history', label: 'History' }]);
    function show(id) {
      body.innerHTML = ''; body.appendChild(panes[id]);
      Array.prototype.forEach.call(tabBar.children, function (b) { var on = b.getAttribute('data-tab') === id; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });
    }
    tabs.forEach(function (t) { tabBar.appendChild(h('button', { type: 'button', class: 'tab', role: 'tab', 'data-tab': t.id, text: t.label, onClick: function () { show(t.id); } })); });
    var head = h('div', { class: 'profile-head' }, [
      HR.ui.avatar(row.name, row.photo, 'xl'),
      h('div', { class: 'profile-id' }, [
        h('h3', { text: row.name || '' }),
        h('div', { class: 'muted', text: [row.designation, row.department].filter(Boolean).join(' \u00B7 ') || 'No designation or department set' }),
        h('div', { class: 'profile-chips' }, [
          HR.ui.badge(isActive(row) ? 'Active' : 'Inactive', isActive(row) ? 'ok' : 'off'),
          h('span', { class: 'chip', text: row.empCode || '' }),
          row.joinDate ? h('span', { class: 'chip', text: 'Joined ' + U.fmtDate(row.joinDate) + ' \u00B7 ' + tenure(row) }) : null
        ])
      ])
    ]);
    HR.ui.dialog({
      title: 'Employee profile', size: 'lg', body: h('div', {}, [head, tabBar, body]),
      buttons: [
        { label: 'Print profile', onClick: function () { printProfile(row); } },
        { label: 'Edit', kind: 'primary', onClick: function (d) { d.close(); api.edit(row); } },
        { label: 'Close' }
      ]
    });
    show('job');
  }

  // ---------- summary screen ----------
  function groupCount(rows, key) {
    var map = {};
    rows.forEach(function (r) {
      var k = blank(r[key]) ? '(not set)' : r[key];
      map[k] = (map[k] || 0) + 1;
    });
    return Object.keys(map).sort(U.collator.compare).map(function (k) { return { name: k, count: map[k] }; });
  }

  function missingList(r, keys) {
    return keys.filter(function (k) { return FIELD_BY_KEY[k] && blank(r[k]); })
      .map(function (k) { return FIELD_BY_KEY[k].label; });
  }

  function card(label, value) {
    return h('div', { style: { border: '1px solid #ccd', borderRadius: '8px', padding: '10px 16px', minWidth: '150px', background: '#fff' } }, [
      h('div', { text: String(value), style: { fontSize: '26px', fontWeight: '700' } }),
      h('div', { text: label, style: { color: '#556' } })
    ]);
  }

  function box(wrap, title, columns, rows, exportName, empty) {
    var d = h('div', { style: { margin: '18px 0' } }, []);
    wrap.appendChild(d);
    HR.table.create({
      container: d, title: title, columns: columns, rows: rows, statusFilter: false,
      pageSize: 50, exportName: exportName, emptyText: empty || 'Nothing to show.'
    });
  }

  function fullExport(all) {
    HR.ui.confirm({
      title: 'Download full employee file',
      message: 'This Excel file contains Aadhaar, PAN, bank and other personal details. Keep it safe and delete it after use.',
      confirmLabel: 'Download'
    }).then(function (r) {
      if (!r || !r.ok) { return; }
      if (!HR.excel.available()) { HR.ui.toast('Excel library missing. See HANDOVER.md setup.', 'err'); return; }
      var typeMap = { date: 'date', money: 'money', number: 'number' };
      var cols = FIELDS.filter(function (f) { return f.type !== 'image'; }).map(function (f) { return { label: f.label, key: f.key, type: typeMap[f.type] || 'text' }; });
      cols.push({ label: 'Status', value: function (r2) { return isActive(r2) ? 'Active' : 'Inactive'; }, type: 'text' });
      HR.excel.export({ filename: 'employees_full', sheetName: 'Employees', columns: cols, rows: all });
    });
  }

  function summary(container) {
    container.innerHTML = '';
    var wrap = h('div', {}, [h('p', { text: 'Loading…' })]);
    container.appendChild(wrap);

    HR.data.all(STORE).then(function (all) {
      wrap.innerHTML = '';
      var act = all.filter(isActive);

      var keys = String(S.get('employees.completeKeys') || '').split(',')
        .map(function (s) { return s.trim(); }).filter(Boolean);
      var incomplete = [];
      act.forEach(function (r) {
        var miss = missingList(r, keys);
        if (miss.length) {
          incomplete.push({ empCode: r.empCode, name: r.name, department: r.department || '', missing: miss.join(', ') });
        }
      });

      var alertDays = num('employees.probationAlertDays');
      var months = num('employees.probationMonths');
      var limit = alertDays === null ? null : addDays(U.today(), alertDays);
      var probation = [];
      if (months !== null && limit) {
        act.forEach(function (r) {
          if (!r.joinDate || r.confirmationDate) { return; }
          var end = probationEnd(r);
          if (end && end <= limit) {
            probation.push({ empCode: r.empCode, name: r.name, department: r.department || '',
              joinDate: r.joinDate, end: end, state: end < U.today() ? 'Overdue' : 'Ending soon' });
          }
        });
      }

      wrap.appendChild(h('div', { style: { display: 'flex', gap: '12px', flexWrap: 'wrap', margin: '8px 0' } }, [
        card('Active employees', act.length),
        card('Inactive / left', all.length - act.length),
        card('Incomplete profiles', incomplete.length),
        card('Probation to review', probation.length)
      ]));

      wrap.appendChild(h('button', { class: 'btn', text: 'Download full employee file (Excel)',
        onClick: function () { fullExport(all); } }));

      var cnt = function (label) {
        return [{ key: 'name', label: label }, { key: 'count', label: 'Active employees', type: 'number', align: 'right' }];
      };
      box(wrap, 'Headcount by department', cnt('Department'), groupCount(act, 'department'), 'headcount_department');
      box(wrap, 'Headcount by group', cnt('Group'), groupCount(act, 'group'), 'headcount_group');
      box(wrap, 'Headcount by employment type', cnt('Employment type'), groupCount(act, 'employmentType'), 'headcount_type');

      box(wrap, 'Incomplete profiles (fields set in Settings > Employees)', [
        { key: 'empCode', label: 'Code' }, { key: 'name', label: 'Name' },
        { key: 'department', label: 'Department' }, { key: 'missing', label: 'Missing' }
      ], incomplete, 'incomplete_profiles', 'All active profiles are complete.');

      var probTitle = (months === null || alertDays === null)
        ? 'Probation review (set probation months and alert days in Settings to use this)'
        : 'Probation ending within ' + alertDays + ' days, or overdue (no confirmation date)';
      box(wrap, probTitle, [
        { key: 'empCode', label: 'Code' }, { key: 'name', label: 'Name' },
        { key: 'department', label: 'Department' },
        { key: 'joinDate', label: 'Joined', type: 'date' },
        { key: 'end', label: 'Probation ends', type: 'date' },
        { key: 'state', label: 'State' }
      ], probation, 'probation_review', 'No one is due for probation review.');
    }).catch(function (e) {
      wrap.innerHTML = '';
      wrap.appendChild(h('p', { text: 'Could not load employees: ' + e.message }));
    });
  }

  // ---------- register ----------
  HR.registerModule({
    id: 'employees', name: 'Employees', menuGroup: 'Employees', order: 100,
    stores: [{ name: STORE, indexes: [{ name: 'empCode' }, { name: 'name' }, { name: 'department' }] }],
    settings: [
      { key: 'employees.probationMonths', label: 'Probation period (months)', group: 'Employees', type: 'number',
        default: 6, min: 0, max: 36, hint: '[HR TO CONFIRM] Used for the probation review. Blank = not used.' },
      { key: 'employees.probationAlertDays', label: 'Probation alert window (days)', group: 'Employees', type: 'number',
        default: 30, min: 0, max: 365, hint: '[HR TO CONFIRM] Show employees whose probation ends within these days.' },
      { key: 'employees.completeKeys', label: 'Fields checked for complete profile', group: 'Employees', type: 'text',
        default: 'mobile,dob,gender,address,emergencyName,emergencyPhone,joinDate',
        hint: 'Comma-separated field keys, e.g. mobile,dob,address,aadhaar,bankAccount.' },
      { key: 'employees.minAge', label: 'Minimum age at joining (years)', group: 'Employees', type: 'number',
        default: '', min: 0, max: 100, statutory: true },
      { key: 'employees.retirementAge', label: 'Retirement age (years)', group: 'Employees', type: 'number',
        default: '', min: 0, max: 100, statutory: true }
    ],
    lists: [
      { key: 'genders', label: 'Genders', singular: 'gender', seed: ['Male', 'Female', 'Other'] },
      { key: 'bloodGroups', label: 'Blood groups', singular: 'blood group',
        seed: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] },
      { key: 'employmentTypes', label: 'Employment types', singular: 'employment type',
        seed: ['Permanent', 'Contract', 'Trainee', 'Daily wage', 'Apprentice'] },
      { key: 'workLocations', label: 'Work locations', singular: 'work location',
        seed: ['Plant', 'Head office', 'Field service'] },
      { key: 'exitReasons', label: 'Exit reasons', singular: 'exit reason',
        seed: ['Resigned', 'Terminated', 'Retired', 'Absconded', 'End of contract', 'Other'] }
    ],
    menu: [
      { screen: 'list', label: 'Employee list', icon: '👥' },
      { screen: 'summary', label: 'Summary & checks', icon: '📊' }
    ],
    screens: {
      list: HR.crud.screen({
        store: STORE, title: 'Employees', singular: 'employee',
        columns: COLUMNS, fields: FIELDS,
        filters: [
          { key: 'department', label: 'Department', options: 'auto' },
          { key: 'designation', label: 'Designation', options: 'auto' },
          { key: 'group', label: 'Group', options: 'auto' },
          { key: 'employmentType', label: 'Type', options: 'auto' },
          { key: 'workLocation', label: 'Location', options: 'auto' }
        ],
        searchFields: ['empCode', 'name', 'nameLocal', 'mobile', 'department', 'designation'],
        exportName: 'employees', labelOf: labelOf, keyField: 'empCode',
        beforeSave: beforeSave, importFields: IMPORT_FIELDS, importRows: importRows,
        rowActions: [{ label: 'Print profile', onClick: function (row) { printProfile(row); } }],
        cards: employeeCard, view: openProfile,
        note: 'Aadhaar, PAN, UAN, ESIC and bank details are stored only in this browser. Take regular backups.'
      }),
      summary: { title: 'Employee summary & checks', render: summary }
    },
    homeWidgets: [{
      title: 'Employees',
      render: function (el) {
        return HR.data.all(STORE).then(function (rows) {
          var a = rows.filter(isActive).length;
          el.textContent = a + ' active, ' + (rows.length - a) + ' inactive';
        });
      }
    }]
  });
})();
