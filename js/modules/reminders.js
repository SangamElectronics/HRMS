/* Phase 15: insurance and document expiry, Employees Compensation claims. */
(function () {
  'use strict';
  var U = HR.util, D = HR.data, P = HR.p15;

  var expiries = HR.crud.screen({
    store: 'expiries', title: 'Insurance and document expiry', singular: 'item', importable: false, exportName: 'expiries',
    labelOf: function (r) { return r.kind + ': ' + r.title; }, defaultSort: { key: 'expiry', dir: 'asc' },
    searchFields: ['title', 'reference', 'provider', 'name', 'empCode'],
    columns: [{ key: 'kind', label: 'Type' }, { key: 'title', label: 'Title' }, { key: 'reference', label: 'Policy / document no.' },
      { key: 'name', label: 'Employee' }, { key: 'expiry', label: 'Expiry', type: 'date' }, { key: 'status', label: 'Status' }],
    fields: [{ key: 'kind', label: 'Type', type: 'select', required: true, options: HR.lists.optionsFn('expiryKinds') },
      { key: 'title', label: 'Title', type: 'text', required: true }, { key: 'reference', label: 'Policy / document number', type: 'text' },
      { key: 'provider', label: 'Insurer / issuer', type: 'text' }, P.empField(false),
      { key: 'expiry', label: 'Expiry date', type: 'date', required: true },
      { key: 'remindDays', label: 'Remind days before', type: 'number', min: 0, hint: 'Blank = value in Settings > Reminders.' },
      { key: 'status', label: 'Status', type: 'select', required: true, options: ['Open', 'Closed'], hint: 'Close after renewal and add the new one.' },
      { key: 'note', label: 'Note', type: 'textarea', span: 2 }],
    load: function () { return P.load('expiries'); },
    beforeSave: P.setEmp
  });

  var claims = HR.crud.screen({
    store: 'ec_claims', title: 'Employees Compensation claims', singular: 'claim', importable: false, exportName: 'ec_claims',
    labelOf: function (r) { return 'EC claim ' + r.empCode + ' ' + r.name; }, defaultSort: { key: 'incidentDate', dir: 'desc' },
    searchFields: ['empCode', 'name', 'claimNo', 'policyNo'],
    columns: [{ key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'incidentDate', label: 'Incident', type: 'date' },
      { key: 'claimNo', label: 'Claim no.' }, { key: 'amountClaimed', label: 'Claimed', type: 'money' },
      { key: 'amountReceived', label: 'Received', type: 'money' }, { key: 'followUp', label: 'Follow up', type: 'date' }, { key: 'status', label: 'Status' }],
    fields: [P.empField(true), { key: 'incidentDate', label: 'Incident date', type: 'date', required: true, max: 'today' },
      { key: 'intimatedDate', label: 'Insurer informed on', type: 'date', max: 'today' }, { key: 'policyNo', label: 'Policy number', type: 'text' },
      { key: 'claimNo', label: 'Claim number', type: 'text' }, { key: 'amountClaimed', label: 'Amount claimed', type: 'money' },
      { key: 'amountReceived', label: 'Amount received', type: 'money' }, { key: 'followUp', label: 'Next follow-up date', type: 'date' },
      { key: 'status', label: 'Status', type: 'select', required: true, options: ['Open', 'Submitted', 'Settled', 'Rejected'] },
      { key: 'note', label: 'Note', type: 'textarea', span: 2, hint: 'Legal time limits: Confirm with CA / labour consultant.' }],
    load: function () { return P.load('ec_claims'); },
    beforeSave: P.setEmp
  });

  HR.pendingSources.push(function () {
    return D.all('expiries').then(function (a) {
      return P.live(a).filter(function (x) { return x.status === 'Open' && x.expiry <= P.limit(x.remindDays); }).map(function (x) {
        return { due: x.expiry, type: 'Expiry', text: x.kind + ': ' + x.title + (x.name ? ' - ' + x.name : '') +
          (x.expiry < U.today() ? ' (expired)' : ''), href: '#/reminders/expiries' };
      });
    });
  });
  HR.pendingSources.push(function () {
    return D.all('ec_claims').then(function (a) {
      var lim = P.limit();
      return P.live(a).filter(function (c) { return (c.status === 'Open' || c.status === 'Submitted') && (!c.followUp || c.followUp <= lim); })
        .map(function (c) { return { due: c.followUp || U.today(), type: 'EC claim', text: c.empCode + ' ' + c.name + ' - ' + c.status, href: '#/reminders/claims' }; });
    });
  });
  HR.pendingSources.push(function () {
    if (!HR.exit) { return Promise.resolve([]); }
    return D.all('exits').then(function (a) {
      var lim = P.limit();
      return P.live(a).filter(function (x) { return x.status !== 'Exited' && x.lastDay <= lim; })
        .map(function (x) { return { due: x.lastDay, type: 'Exit', text: 'Complete exit: ' + x.empCode + ' ' + x.name, href: '#/exit/list' }; });
    });
  });

  HR.registerModule({
    id: 'reminders', name: 'Reminders', menuGroup: 'Reminders', order: 940,
    stores: [{ name: 'expiries' }, { name: 'ec_claims' }],
    lists: [{ key: 'expiryKinds', label: 'Expiry types', singular: 'type',
      seed: ['Employees Compensation policy', 'Other insurance', 'Licence', 'Employee document', 'Other'] }],
    menu: [{ screen: 'expiries', label: 'Expiry list', icon: '⏰' }, { screen: 'claims', label: 'EC claims', icon: '🩹' }],
    screens: { expiries: expiries, claims: claims }
  });
})();
