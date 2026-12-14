/* Phase 15: asset and uniform issue register. */
(function () {
  'use strict';
  var U = HR.util, D = HR.data, P = HR.p15, STORE = 'asset_issues';
  function label(r) { return 'Asset ' + r.item + ' - ' + r.empCode + ' ' + r.name; }

  var screen = HR.crud.screen({
    store: STORE, title: 'Asset and uniform register', singular: 'issue', labelOf: label, importable: false, exportName: 'asset_register',
    defaultSort: { key: 'issueDate', dir: 'desc' }, searchFields: ['empCode', 'name', 'item', 'serial'],
    columns: [{ key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'item', label: 'Item' }, { key: 'qty', label: 'Qty', type: 'number' },
      { key: 'serial', label: 'Serial / size' }, { key: 'issueDate', label: 'Issued', type: 'date' }, { key: 'dueDate', label: 'Return due', type: 'date' },
      { key: 'returnDate', label: 'Returned', type: 'date' }, { key: 'condition', label: 'Condition' }],
    fields: [P.empField(true),
      { key: 'item', label: 'Item', type: 'select', required: true, options: HR.lists.optionsFn('issueItems') },
      { key: 'qty', label: 'Quantity', type: 'number', required: true, min: 1 }, { key: 'serial', label: 'Serial number / size', type: 'text' },
      { key: 'issueDate', label: 'Issue date', type: 'date', required: true, max: 'today' },
      { key: 'dueDate', label: 'Return / replacement due', type: 'date', hint: 'Leave blank if not due.' },
      { key: 'returnDate', label: 'Returned on', type: 'date', max: 'today' },
      { key: 'condition', label: 'Condition on return', type: 'select', options: ['Good', 'Damaged', 'Lost'] },
      { key: 'note', label: 'Note', type: 'textarea', span: 2 }],
    load: function () { return P.load(STORE); },
    beforeSave: function (rec) {
      if (rec.returnDate && rec.returnDate < rec.issueDate) { P.fail('Return date is before issue date.', 'returnDate'); }
      return P.setEmp(rec);
    }
  });

  HR.pendingSources.push(function () {
    return Promise.all([D.all(STORE), P.employees()]).then(function (r) {
      var lim = P.limit(), out = [];
      P.live(r[0]).filter(function (a) { return !a.returnDate; }).forEach(function (a) {
        var e = r[1].map[a.empCode], left = e && e.active === false;
        if (left || (a.dueDate && a.dueDate <= lim)) {
          out.push({ due: left ? (e.leftDate || U.today()) : a.dueDate, type: 'Asset',
            text: a.item + ' with ' + a.empCode + ' ' + a.name + (left ? ' (employee has left)' : ''), href: '#/assets/register' });
        }
      });
      return out;
    });
  });

  HR.registerModule({
    id: 'assets', name: 'Assets and uniform', menuGroup: 'Assets', order: 920,
    stores: [{ name: STORE, indexes: [{ name: 'empCode' }] }],
    lists: [{ key: 'issueItems', label: 'Assets and uniform items', singular: 'item',
      seed: ['Uniform shirt', 'Uniform trousers', 'Safety shoes', 'ID card', 'Tool kit', 'Mobile / SIM', 'Laptop'] }],
    menu: [{ screen: 'register', label: 'Issue register', icon: '🧰' }],
    screens: { register: screen }
  });
})();
