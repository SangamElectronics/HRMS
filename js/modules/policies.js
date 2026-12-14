/* Policy library and employee acknowledgements - Sangam HRMS (Phase 7) */
(function () {
  'use strict';
  var U = HR.util, h = HR.h;

  function prefix() { return HR.settings.get('policy.prefix') || 'SEC-HR-POL-'; }
  function print(p) {
    HR.print.page({ title: p.number + ' ' + p.title, subtitle: 'Version ' + p.version, body: h('div', {}, [
      h('div', { text: p.body, style: { whiteSpace: 'pre-wrap' } }),
      h('p', { text: 'Approved by: ' + (p.approvedBy || '-') + '   Approved on: ' + (p.approvedOn ? U.fmtDate(p.approvedOn) : '-') +
        '   Review date: ' + (p.reviewDate ? U.fmtDate(p.reviewDate) : '-') }),
      h('p', { text: 'Employee name and signature: ______________________   Date: ____________', style: { marginTop: '40px' } })
    ]) });
  }
  function active(store) {
    return HR.data.all(store).then(function (a) { return a.filter(function (r) { return r.active !== false; }); });
  }

  var policies = HR.crud.screen({
    store: 'policies', title: 'Policies', singular: 'policy', exportName: 'policies',
    note: 'Change the version number when the text changes. Old text stays in View history.',
    columns: [{ key: 'number', label: 'Number' }, { key: 'title', label: 'Title' }, { key: 'version', label: 'Version' },
      { key: 'approvedBy', label: 'Approved by' }, { key: 'approvedOn', label: 'Approved on', type: 'date' },
      { key: 'reviewDate', label: 'Review date', type: 'date' },
      { key: 'due', label: 'Review due', value: function (r) { return r.reviewDate && r.reviewDate <= U.today() ? 'Yes' : 'No'; },
        render: function (r) { return r.reviewDate && r.reviewDate <= U.today() ? 'Yes' : 'No'; } }],
    fields: [{ key: 'number', label: 'Policy number', type: 'text', required: true, unique: true, hint: 'Example: SEC-HR-POL-001',
        validate: function (v) { if (String(v).indexOf(prefix()) !== 0) { return 'Number must start with ' + prefix(); } } },
      { key: 'title', label: 'Title', type: 'text', required: true },
      { key: 'version', label: 'Version', type: 'text', required: true },
      { key: 'body', label: 'Policy text', type: 'textarea', required: true, span: 2 },
      { key: 'approvedBy', label: 'Approved by', type: 'text' },
      { key: 'approvedOn', label: 'Approved on', type: 'date', max: 'today' },
      { key: 'reviewDate', label: 'Review date', type: 'date' }],
    searchFields: ['number', 'title', 'body'], defaultSort: { key: 'number', dir: 'asc' },
    labelOf: function (r) { return r.number; },
    rowActions: [{ label: 'Print', onClick: print }]
  });

  var acks = HR.crud.screen({
    store: 'policy_acks', title: 'Policy acknowledgements', singular: 'acknowledgement', exportName: 'policy_acknowledgements',
    columns: [{ key: 'policy', label: 'Policy and version' }, { key: 'empCode', label: 'Employee ID' },
      { key: 'ackDate', label: 'Signed on', type: 'date' }, { key: 'remarks', label: 'Remarks' }],
    fields: [{ key: 'policy', label: 'Policy and version', type: 'select', required: true, options: function () {
        return active('policies').then(function (a) { return a.map(function (p) { return p.number + ' v' + p.version; }); }); } },
      { key: 'empCode', label: 'Employee ID', type: 'select', required: true, options: function () {
        return active('employees').then(function (a) { return a.map(function (e) { return e.empCode; }).sort(U.collator.compare); }); } },
      { key: 'ackDate', label: 'Signed on', type: 'date', required: true, max: 'today' },
      { key: 'remarks', label: 'Remarks', type: 'text' }],
    searchFields: ['policy', 'empCode'], labelOf: function (r) { return r.empCode + ' ' + r.policy; }
  });

  HR.registerModule({
    id: 'policies', name: 'Policies', menuGroup: 'Policies', order: 600,
    stores: [{ name: 'policies' }, { name: 'policy_acks' }],
    settings: [{ key: 'policy.prefix', label: 'Policy number prefix', group: 'Policies', type: 'text', default: 'SEC-HR-POL-' }],
    menu: [{ screen: 'list', label: 'Policy library', icon: '📘' }, { screen: 'acks', label: 'Acknowledgements', icon: '✍️' }],
    screens: { list: policies, acks: acks }
  });
})();
