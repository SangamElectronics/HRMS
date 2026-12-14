/* Warning register and live warning count - Sangam HRMS (Phase 8). Needs discipline_rules.js. */
(function () {
  'use strict';
  var U = HR.util, h = HR.h, D = HR.disc;
  function fail(e) { HR.ui.toast(e.message, 'err'); }

  D.warningsScreen = {
    title: 'Warning register',
    render: function (c) {
      c.innerHTML = 'Loading…';
      D.load().then(function (d) {
        var today = U.today(), inc = {};
        d.incidents.forEach(function (i) { inc[i.id] = i; });
        var rows = d.actions.filter(function (a) { return D.WARNINGS.indexOf(a.type) >= 0; }).map(function (a) {
          var i = inc[a.incidentId] || {};
          return { id: a.id, empCode: a.empCode, name: a.name, type: a.type, date: a.date, expiryDate: a.expiryDate,
            status: D.actionStatus(a, today), severity: i.severity || '', incident: i.description || '' };
        });
        c.innerHTML = '';
        c.appendChild(h('p', { text: 'Only Live warnings count. Expired and Set aside warnings stay here as history but no longer count.' }));
        var box = h('div', {}); c.appendChild(box);
        HR.table.create({ container: box, title: 'Warnings', rows: rows, statusFilter: false, exportName: 'warning_register',
          printOrientation: 'landscape', defaultSort: { key: 'date', dir: 'desc' }, searchFields: ['empCode', 'name', 'incident'],
          filters: [{ key: 'status', label: 'Status', options: 'auto' }, { key: 'type', label: 'Step', options: 'auto' }],
          columns: [{ key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'type', label: 'Warning' },
            { key: 'date', label: 'Date', type: 'date' }, { key: 'expiryDate', label: 'Valid until', type: 'date' },
            { key: 'status', label: 'Status' }, { key: 'severity', label: 'Severity' }, { key: 'incident', label: 'Incident' }] });
      }).catch(function (e) { c.innerHTML = ''; fail(e); });
    }
  };

  D.summaryScreen = {
    title: 'Live warnings by employee',
    render: function (c) {
      c.innerHTML = 'Loading…';
      D.load().then(function (d) {
        var today = U.today(), by = {};
        d.actions.forEach(function (a) {
          if (D.WARNINGS.indexOf(a.type) < 0 || D.actionStatus(a, today) !== 'Live') { return; }
          var k = String(a.empCode).toUpperCase();
          var r = by[k] = by[k] || { id: k, empCode: k, name: a.name, verbal: 0, written: 0, final: 0, total: 0, until: '' };
          if (a.type === 'Verbal advice') { r.verbal++; } else if (a.type === 'Written warning') { r.written++; } else { r.final++; }
          r.total++;
          if ((a.expiryDate || '') > r.until) { r.until = a.expiryDate || ''; }
        });
        c.innerHTML = '';
        c.appendChild(h('p', { text: 'Counts of warnings valid today. Scores decide rewards only; they never cut salary by themselves.' }));
        var box = h('div', {}); c.appendChild(box);
        HR.table.create({ container: box, title: 'Live warnings by employee', rows: Object.keys(by).map(function (k) { return by[k]; }),
          statusFilter: false, exportName: 'live_warnings', defaultSort: { key: 'total', dir: 'desc' }, searchFields: ['empCode', 'name'],
          columns: [{ key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'verbal', label: 'Verbal advice', type: 'number' },
            { key: 'written', label: 'Written', type: 'number' }, { key: 'final', label: 'Final', type: 'number' },
            { key: 'total', label: 'Total live', type: 'number' }, { key: 'until', label: 'Latest valid until', type: 'date' }] });
      }).catch(function (e) { c.innerHTML = ''; fail(e); });
    }
  };
})();
