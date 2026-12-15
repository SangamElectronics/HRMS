/* Walk-round tools: Excel import of supervisor sheets, printable sheet, coverage - Sangam HRMS (Phase 17). Needs walkround_rules.js. */
(function () {
  'use strict';
  var U = HR.util, h = HR.h, L = HR.leave, W = HR.walk;

  function fail(e) { HR.ui.toast(e.message || String(e), 'err'); }
  function btn(text, fn) { return h('button', { class: 'btn', text: text, onClick: fn }); }

  /* ---------- import: supervisors fill an Excel sheet, HR imports it once ---------- */
  var IMPORT_FIELDS = [
    { key: 'date', label: 'Date', type: 'date', required: true, max: 'today', aliases: ['Day'], example: U.fmtDate(U.today()) },
    { key: 'who', label: 'Emp ID', type: 'text', required: true, aliases: ['Employee ID', 'ID', 'Employee', 'Emp Code'], example: 'E001' },
    { key: 'cat', label: 'Category', type: 'select', required: true, aliases: ['Type', 'Check'], example: 'Safety',
      hint: 'Safety, Serious safety, 5S or Electricity (S, SS, 5S, E also work)',
      options: W.CAT_LIST.concat(['Safety', 'Serious safety', '5S', 'Electricity', 'S', 'SS', 'E']) },
    { key: 'item', label: 'What was seen', type: 'text', required: true, aliases: ['Item', 'Issue', 'Observation'], example: 'PPE not used' },
    { key: 'area', label: 'Area', type: 'text', aliases: ['Zone', 'Place'], example: '' },
    { key: 'note', label: 'Evidence', type: 'text', aliases: ['Note', 'Remarks', 'Details'], example: 'Gloves not worn at winding bench, seen by supervisor' }
  ];

  function importScreen(container) {
    container.innerHTML = '';
    var box = h('div', {});
    container.appendChild(h('div', {}, [
      h('p', { text: 'Supervisors can note exceptions in Excel (or on the printed sheet and you type them in the Daily walk-round). ' +
        'Columns: Date, Emp ID, Category, What was seen, Area (electricity), Evidence. Safety and 5S lines need an Evidence note; electricity lines need an Area. ' +
        'The same entry is never saved twice.' }),
      h('p', {}, [btn('Download Excel template', function () { HR.excel.template(IMPORT_FIELDS, 'exception_sheet'); }), ' ',
        btn('Import exception sheet', function () {
          if (!HR.excel.available()) { HR.ui.toast('Excel library is missing (lib/xlsx.full.min.js).', 'err'); return; }
          HR.excel.import({ title: 'Import exception sheet', fields: IMPORT_FIELDS,
            onImport: function (rows) {
              return W.save(rows, 'Exception sheet import').then(function (r) {
                box.innerHTML = '';
                box.appendChild(h('p', { text: r.saved + ' exception(s) saved. ' + r.skipped.length + ' skipped.' }));
                if (r.skipped.length) { box.appendChild(h('pre', { text: r.skipped.join('\n') })); }
              });
            } });
        })]), box]));
  }

  /* ---------- printable sheet for supervisors ---------- */
  function sheetScreen(container) {
    container.innerHTML = '';
    var dept = h('select', {}), date = h('input', {}), count = h('input', {});
    date.type = 'date'; date.value = U.today(); count.type = 'number'; count.value = String(W.num('sheetRows', 25)); count.min = '5'; count.max = '60';
    HR.lists.names('departments').then(function (names) {
      dept.appendChild(h('option', { value: '', text: '(all departments)' }));
      names.forEach(function (n) { dept.appendChild(h('option', { value: n, text: n })); });
    }).catch(fail);
    var codes = 'Category: S = Safety fault, SS = Serious safety violation, 5S = work area, E = Electricity left on';

    function blank() {
      var n = Math.max(5, Math.min(60, Number(count.value) || 25)), rows = [];
      for (var i = 0; i < n; i++) { rows.push({}); }
      HR.print.table({ title: 'Daily exception sheet', subtitle: (dept.value || 'All departments') + ' | Date ' + U.fmtDate(date.value) + ' | ' + codes,
        columns: [{ label: 'Emp ID', text: function () { return ''; } }, { label: 'Name', text: function () { return ''; } },
          { label: 'Cat.', text: function () { return ''; } }, { label: 'What was seen, where', text: function () { return ''; } },
          { label: 'Area (E)', text: function () { return ''; } }, { label: 'Sign', text: function () { return ''; } }],
        rows: rows, orientation: 'landscape' });
    }
    function people() {
      W.employees().then(function (e) {
        var list = e.list.filter(function (x) { return !dept.value || x.department === dept.value; });
        if (!list.length) { HR.ui.toast('No employees in this department.', 'warn'); return; }
        HR.print.table({ title: 'Employee ID list', subtitle: dept.value || 'All departments',
          columns: [{ label: 'Emp ID', text: function (x) { return x.empCode; } }, { label: 'Name', text: function (x) { return x.name; } },
            { label: 'Department', text: function (x) { return x.department || ''; } }, { label: 'Designation', text: function (x) { return x.designation || ''; } }],
          rows: list, orientation: 'portrait' });
      }).catch(fail);
    }
    container.appendChild(h('div', {}, [
      h('p', { text: 'Give each supervisor a blank sheet and the ID list. They write only the exceptions. You type them into the Daily walk-round in a few minutes.' }),
      h('p', {}, ['Department ', dept, ' Date ', date, ' Lines ', count]),
      h('p', {}, [btn('Print blank exception sheet', blank), ' ', btn('Print employee ID list', people)])]));
  }

  /* ---------- coverage and month-end check ---------- */
  function coverageScreen(container) {
    container.innerHTML = '';
    var m = h('input', {}), out = h('div', {});
    m.type = 'month'; m.value = U.today().slice(0, 7);
    function show() {
      var month = m.value;
      if (!month) { return; }
      out.innerHTML = 'Calculating…';
      Promise.all([W.coverage(month), W.stats(month), HR.data.all('score_months')]).then(function (r) {
        var rows = r[0], s = r[1], closed = r[2].some(function (x) { return x.month === month && x.closed; }), min = W.num('minCoveragePct', 80);
        var low = rows.filter(function (x) { return x.pct === '' || x.pct < min; });
        out.innerHTML = '';
        out.appendChild(h('p', { text: 'Exceptions this month: ' + W.CAT_LIST.map(function (c) { return c + ' ' + s[c]; }).join(' | ') }));
        out.appendChild(h('p', { text: !rows.length ? 'No zones yet, so coverage cannot be checked. Add zones in Safety, 5S, electricity > Zones.'
          : low.length ? 'Month-end check: ' + low.length + ' zone(s) below ' + min + '% walk-round coverage. A person with no entry may simply not have been seen there.'
            : 'Month-end check: every zone has at least ' + min + '% walk-round coverage, so "no entry" can be read as "checked, fine".' }));
        out.appendChild(h('p', { text: (closed ? 'Scorecard for this month is closed. ' : 'Scorecard for this month is still open. ') +
          'Best employee: Rewards > Employee of the Month (uses the Scorecard grade, attendance rules and serious-safety block).' }));
        var t = h('div', {}); out.appendChild(t);
        HR.table.create({ container: t, title: 'Zone coverage ' + L.monthLabel(month), rows: rows, statusFilter: false, exportName: 'walkround_coverage_' + month,
          defaultSort: { key: 'pct', dir: 'asc' }, searchFields: ['zone', 'owner'], filters: [{ key: 'status', label: 'Status', options: 'auto' }],
          columns: [{ key: 'zone', label: 'Zone' }, { key: 'owner', label: 'Owner' }, { key: 'walked', label: 'Days walked', type: 'number', align: 'right' },
            { key: 'expected', label: 'Working days so far', type: 'number', align: 'right' }, { key: 'pct', label: 'Coverage %', type: 'number', align: 'right' },
            { key: 'last', label: 'Last walked', type: 'date' }, { key: 'status', label: 'Status' }] });
      }).catch(function (e) { out.innerHTML = ''; fail(e); });
    }
    m.onchange = show;
    container.appendChild(h('div', {}, [h('p', {}, ['Month ', m]), out]));
    show();
  }

  W.importScreen = { title: 'Import exception sheet', render: importScreen };
  W.sheetScreen = { title: 'Observation sheet', render: sheetScreen };
  W.coverageScreen = { title: 'Walk-round coverage', render: coverageScreen };
})();