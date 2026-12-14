/* Rework, rejection and material waste with cause - Sangam HRMS (Phase 10). Needs quality_rules.js. */
(function () {
  'use strict';
  var U = HR.util, h = HR.h, D = HR.disc, S = HR.score, Q = HR.quality;

  function btn(text, fn) { return h('button', { class: 'btn', text: text, onClick: fn }); }
  function fail(e) { HR.ui.toast(e.message, 'err'); }
  function blank(v) { return v === undefined || v === null || String(v).trim() === ''; }
  function lab(r) { return 'Quality ' + r.kind + ' ' + U.fmtDate(r.date) + ' ' + (r.item || ''); }

  function fields() {
    return [
      { key: 'date', label: 'Date', type: 'date', required: true, max: 'today' },
      { key: 'kind', label: 'What happened', type: 'select', required: true, options: Q.KINDS },
      { key: 'item', label: 'Part, product or material', type: 'text', required: true, maxLength: 100 },
      { key: 'workOrder', label: 'Work order or batch (optional)', type: 'text', maxLength: 40 },
      { key: 'qty', label: 'Quantity', type: 'number', min: 0 },
      { key: 'cost', label: 'Estimated loss (rupees)', type: 'money', min: 0 },
      { key: 'cause', label: 'Cause', type: 'select', required: true, options: Q.CAUSES,
        hint: 'Only "Employee" changes a score. Design, Supplier and Machine never do. Use "To be decided" until the cause is known.' },
      { key: 'source', label: 'Design, supplier or machine name', type: 'text', maxLength: 80,
        hint: 'Needed when the cause is Design, Supplier or Machine.' },
      { key: 'employee', label: 'Employee (operator)', type: 'select', options: D.empOptions,
        hint: 'Needed when the cause is Employee. For other causes it is only for reference.' },
      { key: 'causeNote', label: 'Why this cause (evidence)', type: 'textarea', span: 2 },
      { key: 'description', label: 'Details', type: 'textarea', required: true, span: 2 },
      { key: 'points', label: 'Points off (blank = Settings)', type: 'number', min: 0, max: 100 },
      { key: 'reportedBy', label: 'Reported by', type: 'text', maxLength: 60 }
    ];
  }

  function edit(old, reload) {
    HR.form.open({
      title: old ? 'Edit quality record' : 'Add quality record', fields: fields(), askReason: HR.ui.reasonRequired() || !!old,
      values: old ? Object.assign({}, old, { employee: old.empCode ? old.empCode + ' - ' + old.name : '' })
        : { date: U.today(), kind: 'Rework', cause: 'To be decided' },
      onSave: function (v, reason) {
        var code = v.employee ? D.empCode(v.employee) : '', month = String(v.date).slice(0, 7), counts = v.cause === 'Employee';
        if (v.date > U.today()) { D.bad('Date cannot be in the future.', 'date'); }
        if (counts && !code) { D.bad('Choose the employee for an employee-fault record.', 'employee'); }
        if (Q.NEED_SOURCE.indexOf(v.cause) >= 0 && blank(v.source)) { D.bad('Enter the design, supplier or machine.', 'source'); }
        if (v.cause !== 'To be decided' && blank(v.causeNote)) { D.bad('Write why this cause was decided.', 'causeNote'); }
        return Promise.all([HR.data.all('employees'), HR.data.all('score_marks'), S.closed(month)]).then(function (r) {
          var emp = code ? r[0].filter(function (e) { return String(e.empCode).toUpperCase() === code; })[0] : null;
          if (code && !emp) { D.bad('Employee not found.', 'employee'); }
          var dup = counts ? r[1].filter(function (m) {
            return m.active !== false && String(m.empCode).toUpperCase() === code && m.date === v.date && m.factor === Q.factor();
          })[0] : null;
          var ask = dup ? HR.ui.confirm({ title: 'Tick-sheet entry exists', confirmLabel: 'Save with deduction',
            message: 'A tick-sheet entry (' + dup.item + ') already reduces "' + Q.factor() + '" for this person on this date. ' +
              'If it is the same mistake, do not record it twice. Save with a second deduction?' }) : Promise.resolve({ ok: true });
          return ask.then(function (a) {
            if (!a || !a.ok) { D.bad('Not saved. Do not record the same mistake twice.', 'cause'); }
            if (counts && r[2]) { HR.ui.toast('That score month is closed. This record will not change its saved score.', 'warn'); }
            var rec = Object.assign({}, old || {}, { date: v.date, month: month, kind: v.kind, item: v.item.trim(),
              workOrder: String(v.workOrder || '').trim(), qty: blank(v.qty) ? '' : Number(v.qty), cost: blank(v.cost) ? '' : Number(v.cost),
              cause: v.cause, source: String(v.source || '').trim(), empCode: code, name: emp ? emp.name : '',
              department: emp ? emp.department || '' : '', causeNote: String(v.causeNote || '').trim(),
              description: v.description.trim(), points: blank(v.points) ? '' : Number(v.points), reportedBy: String(v.reportedBy || '').trim() });
            return HR.data.save('quality_records', rec, { reason: reason || 'Quality record added', label: lab });
          });
        }).then(function () { reload(); });
      }
    });
  }

  function records(container) {
    container.innerHTML = '';
    var box = h('div', {});
    function load() {
      HR.data.all('quality_records').then(function (all) {
        var rows = all.map(function (r) { return Object.assign({}, r, { effect: Q.effect(r) }); });
        box.innerHTML = '';
        function toggle(on) {
          return function (row) {
            HR.ui.confirm({ title: on ? 'Activate record' : 'Deactivate record', message: lab(row), askReason: true, danger: !on }).then(function (a) {
              if (a && a.ok) { return HR.data.setActive('quality_records', row.id, on, a.reason, lab).then(load); }
            }).catch(fail);
          };
        }
        HR.table.create({ container: box, title: 'Rework, rejection and waste', rows: rows, exportName: 'quality_records',
          printOrientation: 'landscape', defaultSort: { key: 'date', dir: 'desc' }, searchFields: ['item', 'name', 'empCode', 'source', 'workOrder'],
          filters: [{ key: 'kind', label: 'Type', options: 'auto' }, { key: 'cause', label: 'Cause', options: 'auto' }, { key: 'effect', label: 'Score effect', options: 'auto' }],
          columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'kind', label: 'Type' }, { key: 'item', label: 'Item' },
            { key: 'qty', label: 'Qty', type: 'number' }, { key: 'cause', label: 'Cause' }, { key: 'source', label: 'Design / supplier / machine' },
            { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Employee' }, { key: 'cost', label: 'Loss', type: 'money' },
            { key: 'effect', label: 'Score effect' }],
          actions: [
            { label: 'View', onClick: function (row) {
              HR.form.view({ title: 'Quality record', fields: fields(), values: Object.assign({}, row, { employee: row.empCode ? row.empCode + ' - ' + row.name : '' }) });
            } },
            { label: 'Edit', show: function (r) { return r.active !== false; },
              onClick: function (row) { HR.data.get('quality_records', row.id).then(function (rec) { edit(rec, load); }).catch(fail); } },
            { label: 'Deactivate', show: function (r) { return r.active !== false; }, onClick: toggle(false) },
            { label: 'Activate', show: function (r) { return r.active === false; }, onClick: toggle(true) }] });
      }).catch(fail);
    }
    container.appendChild(h('p', {}, [btn('Add record', function () { edit(null, load); }), ' ',
      'Record the cause honestly. Only an employee-fault record takes points off that person; design, supplier and machine faults never do.']));
    container.appendChild(box);
    load();
  }

  function sum(list, key) { return list.reduce(function (t, r) { return t + (Number(r[key]) || 0); }, 0); }

  function causes(container) {
    container.innerHTML = '';
    var from = h('input', {}), to = h('input', {}), out = h('div', {});
    from.type = 'month'; to.type = 'month'; to.value = U.today().slice(0, 7);
    from.value = D.addMonths(U.today().slice(0, 7) + '-01', -2).slice(0, 7);
    function group(rows, keyFn, make) {
      var by = {};
      rows.forEach(function (r) { var k = keyFn(r); (by[k] = by[k] || []).push(r); });
      return Object.keys(by).sort().map(function (k) { return make(k, by[k]); });
    }
    function table(title, name, rows, columns) {
      var b = h('div', {}); out.appendChild(b);
      HR.table.create({ container: b, title: title, rows: rows, statusFilter: false, exportName: name, columns: columns, pageSize: 25 });
    }
    function show() {
      HR.data.all('quality_records').then(function (all) {
        var rows = all.filter(function (r) { return r.active !== false && r.month >= from.value && r.month <= to.value; });
        out.innerHTML = '';
        table('By cause', 'quality_by_cause', group(rows, function (r) { return r.cause; }, function (k, l) {
          return { id: k, cause: k, count: l.length, qty: sum(l, 'qty'), cost: sum(l, 'cost') };
        }), [{ key: 'cause', label: 'Cause' }, { key: 'count', label: 'Records', type: 'number' },
          { key: 'qty', label: 'Quantity', type: 'number' }, { key: 'cost', label: 'Estimated loss', type: 'money' }]);
        table('Design, supplier and machine faults', 'quality_by_source', group(rows.filter(function (r) { return Q.NEED_SOURCE.indexOf(r.cause) >= 0; }),
          function (r) { return r.cause + '|' + r.source; }, function (k, l) {
            return { id: k, cause: l[0].cause, source: l[0].source, count: l.length, qty: sum(l, 'qty'), cost: sum(l, 'cost') };
          }), [{ key: 'cause', label: 'Cause' }, { key: 'source', label: 'Name' }, { key: 'count', label: 'Records', type: 'number' },
          { key: 'qty', label: 'Quantity', type: 'number' }, { key: 'cost', label: 'Estimated loss', type: 'money' }]);
        table('Employee faults', 'quality_by_employee', group(rows.filter(Q.counts), function (r) { return r.empCode; }, function (k, l) {
          return { id: k, empCode: k, name: l[0].name, count: l.length, points: l.reduce(function (t, r) { return t + Q.points(r); }, 0) };
        }), [{ key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'count', label: 'Records', type: 'number' },
          { key: 'points', label: 'Points off (all months)', type: 'number' }]);
      }).catch(fail);
    }
    container.appendChild(h('p', {}, ['From ', from, ' to ', to, ' ', btn('Show', show)]));
    container.appendChild(out);
    show();
  }

  HR.registerModule({
    id: 'quality', name: 'Quality and waste', menuGroup: 'Quality and Kaizen', order: 550,
    stores: [{ name: 'quality_records' }],
    settings: [
      { key: 'quality.pointsRework', label: 'Quality points off: rework', group: 'Quality', type: 'number', default: 2, min: 0 },
      { key: 'quality.pointsRejection', label: 'Quality points off: rejection', group: 'Quality', type: 'number', default: 3, min: 0 },
      { key: 'quality.pointsWaste', label: 'Quality points off: material waste', group: 'Quality', type: 'number', default: 2, min: 0 },
      { key: 'quality.factorName', label: 'Scorecard factor name for quality', group: 'Quality', type: 'text', default: 'Quality and material care',
        hint: 'Must match the factor name in Scorecard factors.' }],
    menu: [{ screen: 'records', label: 'Rework and waste', icon: '🔧' }, { screen: 'causes', label: 'Cause analysis', icon: '📊' }],
    screens: { records: { title: 'Rework, rejection and waste', render: records }, causes: { title: 'Cause analysis', render: causes } },
    homeWidgets: [{ title: 'Quality', render: function (el) {
      return HR.data.all('quality_records').then(function (all) {
        var on = all.filter(function (r) { return r.active !== false; }), m = U.today().slice(0, 7);
        el.textContent = 'This month: ' + on.filter(function (r) { return r.month === m; }).length + ' | Cause still to be decided: ' +
          on.filter(function (r) { return r.cause === 'To be decided'; }).length;
      });
    } }]
  });
})();
