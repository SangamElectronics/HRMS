/* Grievances - Sangam HRMS (Phase 8). Needs discipline_rules.js. Screen is registered by discipline.js. */
(function () {
  'use strict';
  var U = HR.util, D = HR.disc;

  function posh(v) { return D.poshCheck(v) || undefined; }
  function needResolution(v, all) {
    if ((all.status === 'Resolved' || all.status === 'Closed') && !String(v || '').trim()) { return 'Write the resolution.'; }
  }
  function needDate(v, all) {
    if ((all.status === 'Resolved' || all.status === 'Closed') && !v) { return 'Give the date it was resolved.'; }
  }

  D.grievanceScreen = HR.crud.screen({
    store: 'grievances', title: 'Grievances', singular: 'grievance', exportName: 'grievances', importable: false,
    note: 'Employee complaints about work, pay slips, supervisors or facilities. Sexual harassment complaints are not recorded here; ' +
      'they go only to the POSH Internal Committee.',
    defaults: { status: 'Open', date: U.today() },
    searchFields: ['empCode', 'name', 'subject'],
    defaultSort: { key: 'date', dir: 'desc' },
    filters: [{ key: 'status', label: 'Status', options: 'auto' }],
    columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' },
      { key: 'subject', label: 'Subject' }, { key: 'status', label: 'Status' }, { key: 'resolvedOn', label: 'Resolved on', type: 'date' }],
    fields: [
      { key: 'employee', label: 'Employee', type: 'select', required: true, options: D.empOptions },
      { key: 'date', label: 'Date raised', type: 'date', required: true, max: 'today' },
      { key: 'subject', label: 'Subject', type: 'text', required: true, maxLength: 120, validate: posh },
      { key: 'details', label: 'Details', type: 'textarea', span: 2, validate: posh },
      { key: 'status', label: 'Status', type: 'select', required: true, options: ['Open', 'In progress', 'Resolved', 'Closed'] },
      { key: 'resolution', label: 'Resolution', type: 'textarea', span: 2, validate: function (v, all) { return posh(v) || needResolution(v, all); } },
      { key: 'resolvedOn', label: 'Resolved on', type: 'date', max: 'today', validate: needDate }
    ],
    labelOf: function (r) { return 'Grievance ' + r.empCode + ' ' + U.fmtDate(r.date); },
    beforeSave: function (rec) {
      var s = String(rec.employee || ''), i = s.indexOf(' - ');
      rec.empCode = D.empCode(s);
      rec.name = i < 0 ? '' : s.slice(i + 3).trim();
      return rec;
    }
  });
})();
