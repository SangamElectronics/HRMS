/* Uniform discrepancy - Sangam HRMS. Load after asset_issue.js (needs HR.disc, HR.score).
   A discrepancy can only be recorded for an employee who holds company-issued uniform on that date
   (Assets and uniform > Issue register, item named in Settings > Uniform). Enter exceptions only. */
(function () {
  'use strict';
  var U = HR.util, h = HR.h, D = HR.disc, STORE = 'uniform_faults';
  var V = HR.uniform = {};

  function names() {
    return String(HR.settings.get('uniform.items') || '').split(/[,;]/).map(function (x) { return U.norm(x); }).filter(Boolean);
  }
  function who(e) { return e.empCode + ' - ' + e.name; }

  /* Employees holding uniform on a date (default today): promise of [{empCode, name, department, items[]}].
     Held = issued on or before the date, not returned before it, employee still active. */
  V.holders = function (date) {
    var on = date || U.today(), want = names();
    return Promise.all([HR.data.all('asset_issues'), D.employees()]).then(function (r) {
      var held = {};
      r[0].forEach(function (a) {
        if (a.active === false || want.indexOf(U.norm(a.item)) < 0 || !a.empCode) { return; }
        if (a.issueDate > on || (a.returnDate && a.returnDate < on)) { return; }
        (held[a.empCode] = held[a.empCode] || []).push(a.item + (a.serial ? ' (' + a.serial + ')' : ''));
      });
      return r[1].filter(function (e) { return held[e.empCode]; }).map(function (e) {
        return { empCode: e.empCode, name: e.name, department: e.department || '', items: held[e.empCode] };
      });
    });
  };

  var screen = HR.crud.screen({
    store: STORE, title: 'Uniform discrepancy', singular: 'uniform discrepancy', importable: false, exportName: 'uniform_discrepancy',
    defaultSort: { key: 'date', dir: 'desc' }, searchFields: ['empCode', 'name', 'check', 'remarks'],
    labelOf: function (r) { return 'Uniform ' + r.empCode + ' ' + r.name + ' ' + U.fmtDate(r.date); },
    note: 'Enter exceptions only. Only employees who have been issued company uniform can be chosen. ' +
      'Do not also mark the same mistake as “Uniform and ID” in the Scorecard tick-sheet or in Conduct.',
    columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' },
      { key: 'check', label: 'Discrepancy' }, { key: 'remarks', label: 'Remarks' }],
    filters: [{ key: 'check', label: 'Discrepancy', options: 'auto' }],
    fields: [{ key: 'date', label: 'Date', type: 'date', required: true, max: 'today' },
      { key: 'employee', label: 'Employee (uniform issued)', type: 'select', required: true, options: function () {
        return V.holders().then(function (l) { return l.map(who); });
      } },
      { key: 'check', label: 'Discrepancy', type: 'select', required: true, options: HR.lists.optionsFn('uniformChecks') },
      { key: 'remarks', label: 'Remarks: what was seen, where, by whom', type: 'textarea', span: 2 }],
    load: function () {
      return HR.data.all(STORE).then(function (rows) {
        return HR.data.all('employees').then(function (emps) {
          var m = {}; emps.forEach(function (e) { m[e.empCode] = e; });
          rows.forEach(function (x) { x.employee = m[x.empCode] ? who(m[x.empCode]) : x.empCode + ' - ' + x.name; });
          return rows;
        });
      });
    },
    beforeSave: function (rec, isNew, old) {
      rec.empCode = D.empCode(rec.employee); rec.name = String(rec.employee || '').split(' - ').slice(1).join(' - ').trim();
      delete rec.employee;
      return Promise.all([V.holders(rec.date), HR.data.all(STORE)]).then(function (r) {
        var ok = r[0].some(function (e) { return e.empCode === rec.empCode; });
        if (!ok) {
          D.bad(rec.empCode + ' ' + rec.name + ' has no company uniform issued on ' + U.fmtDate(rec.date) +
            '. Record the issue in Assets and uniform first.', 'employee');
        }
        var dup = r[1].some(function (x) {
          return x.active !== false && x.id !== rec.id && x.empCode === rec.empCode && x.date === rec.date && x.check === rec.check;
        });
        if (dup) { D.bad('This discrepancy is already recorded for this person on this date.', 'check'); }
        return rec;
      });
    }
  });

  /* Quick entry: one date and one discrepancy, tick every person seen. */
  function quick(c) {
    c.innerHTML = '';
    var date = h('input', {}), check = h('select', {}), remarks = h('input', { placeholder: 'Remarks (optional)' }),
      find = h('input', { placeholder: 'Search ID, name or department' }), box = h('div', { class: 'uniform-list' }),
      info = h('p', {}), people = [], ticked = {};
    date.type = 'date'; date.value = U.today(); date.max = U.today();

    function draw() {
      var q = U.norm(find.value); box.innerHTML = '';
      var shown = people.filter(function (p) { return !q || U.norm(p.empCode + ' ' + p.name + ' ' + p.department).indexOf(q) >= 0; });
      shown.forEach(function (p) {
        var cb = h('input', {}); cb.type = 'checkbox'; cb.checked = !!ticked[p.empCode];
        cb.onchange = function () { if (cb.checked) { ticked[p.empCode] = p; } else { delete ticked[p.empCode]; } count(); };
        box.appendChild(h('label', { style: { display: 'block', padding: '3px 0' } },
          [cb, ' ' + who(p) + (p.department ? ' (' + p.department + ')' : '') + ' – ' + p.items.join(', ')]));
      });
      if (!shown.length) { box.appendChild(h('p', { text: 'No employee with uniform issued matches.' })); }
    }
    function count() { info.textContent = Object.keys(ticked).length + ' marked of ' + people.length + ' employees with uniform issued.'; }
    function load() {
      ticked = {};
      V.holders(date.value).then(function (l) { people = l; draw(); count(); })
        .catch(function (e) { HR.ui.toast(e.message, 'err'); });
    }
    function save() {
      var list = Object.keys(ticked).map(function (k) { return ticked[k]; });
      if (!date.value || !check.value) { HR.ui.toast('Choose the date and the discrepancy.', 'err'); return; }
      if (!list.length) { HR.ui.toast('Tick at least one person.', 'err'); return; }
      HR.data.all(STORE).then(function (all) {
        var rows = [], skipped = 0;
        list.forEach(function (p) {
          var dup = all.some(function (x) { return x.active !== false && x.empCode === p.empCode && x.date === date.value && x.check === check.value; });
          if (dup) { skipped++; return; }
          rows.push({ date: date.value, empCode: p.empCode, name: p.name, check: check.value, remarks: remarks.value });
        });
        if (!rows.length) { HR.ui.toast('All of these are already recorded.', 'warn'); return null; }
        return HR.ui.confirm({ title: 'Save uniform discrepancies', confirmLabel: 'Save', askReason: false,
          message: rows.length + ' record(s) for ' + U.fmtDate(date.value) + ': ' + check.value + '.' + (skipped ? ' ' + skipped + ' already recorded, skipped.' : '') })
          .then(function (r) {
            if (!r || !r.ok) { return; }
            return HR.data.saveMany(STORE, rows, { reason: 'Quick entry', label: function (x) { return 'Uniform ' + x.empCode + ' ' + x.name + ' ' + U.fmtDate(x.date); } })
              .then(function () { HR.ui.toast(rows.length + ' saved.'); ticked = {}; draw(); count(); });
          });
      }).catch(function (e) { HR.ui.toast('Not saved: ' + e.message, 'err'); });
    }

    HR.lists.names('uniformChecks').then(function (l) {
      l.forEach(function (n) { check.appendChild(h('option', { value: n, text: n })); });
    });
    date.onchange = load; find.oninput = U.debounce(draw, 150);
    c.appendChild(h('p', { class: 'hint', text: 'Pick the date and the discrepancy, tick everyone seen with it, then Save. Only employees holding company uniform on that date are listed.' }));
    c.appendChild(h('p', {}, ['Date ', date, ' Discrepancy ', check, ' ', remarks]));
    c.appendChild(h('p', {}, [find, ' ', h('button', { class: 'btn', text: 'Save marked', onClick: save })]));
    c.appendChild(info); c.appendChild(box); load();
  }

  /* Who holds uniform, and how many discrepancies each has in a month. */
  function holders(c) {
    c.innerHTML = '';
    var m = h('input', {}), out = h('div', {});
    m.type = 'month'; m.value = U.today().slice(0, 7);
    function show() {
      Promise.all([V.holders(), HR.data.all(STORE)]).then(function (r) {
        var rows = r[0].map(function (p) {
          var mine = r[1].filter(function (x) { return x.active !== false && x.empCode === p.empCode && String(x.date).slice(0, 7) === m.value; });
          var last = mine.map(function (x) { return x.date; }).sort().pop() || '';
          return { empCode: p.empCode, name: p.name, department: p.department, items: p.items.join(', '), count: mine.length, last: last };
        });
        out.innerHTML = '';
        var t = h('div', {}); out.appendChild(t);
        HR.table.create({ container: t, title: 'Uniform holders', rows: rows, statusFilter: false, pageSize: 50, exportName: 'uniform_holders_' + m.value,
          defaultSort: { key: 'count', dir: 'desc' }, searchFields: ['empCode', 'name', 'department'],
          filters: [{ key: 'department', label: 'Department', options: 'auto' }],
          columns: [{ key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' },
            { key: 'items', label: 'Uniform issued' }, { key: 'count', label: 'Discrepancies', type: 'number', align: 'right' },
            { key: 'last', label: 'Last', type: 'date' }] });
      }).catch(function (e) { HR.ui.toast(e.message, 'err'); });
    }
    m.onchange = show;
    c.appendChild(h('p', {}, ['Month ', m])); c.appendChild(out); show();
  }

  /* Feeds the scorecard: points off the named factor for each discrepancy in the month. */
  HR.score.hooks.push(function (month) {
    return HR.data.all(STORE).then(function (rows) {
      var pts = D.num('uniform.points', 1), factor = HR.settings.get('uniform.factorName') || 'Discipline and teamwork';
      return rows.filter(function (x) { return x.active !== false && x.empCode && String(x.date).slice(0, 7) === month; })
        .map(function (x) { return { empCode: x.empCode, factor: factor, points: pts, note: 'Uniform: ' + x.check + ' ' + x.date }; });
    });
  });

  HR.registerModule({
    id: 'uniform', name: 'Uniform discrepancy', menuGroup: 'Assets', order: 921,
    stores: [{ name: STORE, indexes: [{ name: 'empCode' }] }],
    lists: [{ key: 'uniformChecks', label: 'Uniform discrepancies', singular: 'discrepancy',
      seed: ['Not in uniform', 'Dirty or untidy uniform', 'Damaged uniform not repaired', 'Wrong uniform worn'] }],
    settings: [
      { key: 'uniform.items', label: 'Issue-register items that count as uniform (comma separated)', group: 'Uniform', type: 'text', default: 'Uniform shirt, Uniform trousers' },
      { key: 'uniform.points', label: 'Points off per uniform discrepancy', group: 'Uniform', type: 'number', default: 1, min: 0 },
      { key: 'uniform.factorName', label: 'Scorecard factor the points come off', group: 'Uniform', type: 'text', default: 'Discipline and teamwork' }],
    menu: [{ screen: 'quick', label: 'Uniform quick entry', icon: '👕' }, { screen: 'log', label: 'Uniform discrepancy log', icon: '👕' },
      { screen: 'holders', label: 'Uniform holders', icon: '👕' }],
    screens: { quick: { title: 'Uniform quick entry', render: quick }, log: screen, holders: { title: 'Uniform holders', render: holders } }
  });
})();