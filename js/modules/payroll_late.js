/* Late-mark deduction proposals - Sangam HRMS (Phase 11). Needs payroll_data.js.
   Nothing is deducted until HR approves a proposal, and the rule is OFF until HR turns it on in Settings. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance, L = HR.leave, R = HR.register, D = HR.data, P = HR.pay;
  var blank = A.blank, up = P.up;

  function label(x) { return x.empCode + ' late deduction ' + L.monthLabel(x.month); }

  /* Save proposals for the month. Decided rows (Approved or Rejected) are kept as they are. */
  function work(month) {
    var cfg = P.cfg();
    return P.gather(month).then(function (g) {
      var rows = P.lateRows(g), by = {}, chain = Promise.resolve(), basis = P.basis(month, cfg);
      rows.forEach(function (r) { by[r.empCode] = r; });
      g.lateAll.forEach(function (x) {
        var r = by[up(x.empCode)];
        if (x.status !== 'Proposed') { return; }
        if (!r) {
          chain = chain.then(function () { return D.setActive('pay_late', x.id, false, 'No longer reaches the late-mark rule', label); });
        }
      });
      rows.forEach(function (r) {
        var old = g.late[r.empCode], rec;
        if (old && old.status !== 'Proposed') { return; }
        if (old && Number(old.marks) === r.marks && Number(old.days) === r.days && Number(old.proposedAmount) === r.amount) { return; }
        rec = old ? P.copy(old) : { empCode: r.empCode, name: r.name, month: month, status: 'Proposed', decidedOn: '', decisionNote: '' };
        rec.marks = r.marks; rec.days = r.days; rec.proposedAmount = r.amount; rec.amount = r.amount; rec.basis = basis;
        rec.perDay = Math.round(r.perDay * 100) / 100;
        chain = chain.then(function () {
          return D.save('pay_late', rec, { reason: old ? 'Proposal updated' : 'Late-mark deduction proposed', label: label });
        });
      });
      return chain.then(function () { return P.gather(month); }).then(function (g2) {
        return { g: g2, now: P.lateRows(g2) };
      });
    });
  }

  function decide(row, status, month, done) {
    P.refresh().then(function () {
      if (P.ctx.approved[month]) { HR.ui.alert('Payroll is approved', 'Reopen payroll for ' + L.monthLabel(month) + ' before changing this decision.'); return; }
      var fields = [{ key: 'decisionNote', label: 'Decision note', type: 'text', required: true, maxLength: 200, span: 2,
        hint: 'Who decided and why. Saved with the record.' }];
      if (status === 'Approved') {
        fields.unshift({ key: 'amount', label: 'Amount to deduct (rupees)', type: 'money', required: true, min: 0.01,
          hint: 'Proposed ' + P.money(row.proposedAmount) + '. You may lower it.' });
      }
      HR.form.open({
        title: status + ': ' + row.empCode + ' ' + row.name, fields: fields, askReason: false,
        values: { amount: row.amount, decisionNote: '' },
        onSave: function (vals) {
          var rec = P.copy(row.src);
          rec.status = status; rec.decidedOn = U.today(); rec.decisionNote = vals.decisionNote;
          if (status === 'Approved') {
            rec.amount = Number(vals.amount);
            if (rec.amount > Number(row.proposedAmount) + 0.004) {
              throw P.mkErr('The amount cannot be more than the proposal (' + P.money(row.proposedAmount) + ').', 'amount');
            }
          }
          return D.save('pay_late', rec, { reason: status + ': ' + vals.decisionNote, label: label })
            .then(function () { HR.ui.toast('Saved: ' + status + '.'); done(); })
            .catch(function (e) { HR.ui.toast('Not saved: ' + e.message, 'err'); });
        }
      });
    });
  }

  function render(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []), mon = R.monthBox();

    function show() {
      if (!R.validMonth(mon.value)) { return; }
      var month = mon.value, cfg = P.cfg();
      if (!cfg.lateOn) {
        holder.innerHTML = '';
        holder.appendChild(h('p', { text: 'The late-mark deduction rule is OFF. Nothing is proposed or deducted. ' +
          'Turn it on in Settings > Payroll only after HR has confirmed the rule.' }));
        return;
      }
      holder.innerHTML = 'Working out…';
      P.refresh().then(function () { return work(month); }).then(function (res) {
        var rows = res.g.lateAll.filter(function (x) { return P.act(x); }).map(function (x) {
          var cur = res.now.filter(function (n) { return n.empCode === up(x.empCode); })[0];
          return { src: x, id: x.id, empCode: up(x.empCode), name: x.name, month: x.month, marks: x.marks, days: x.days, perDay: x.perDay,
            proposedAmount: x.proposedAmount, amount: x.amount, status: x.status, decidedOn: x.decidedOn || '',
            decisionNote: x.decisionNote || '',
            changed: x.status !== 'Proposed' && (!cur || cur.marks !== Number(x.marks)) };
        });
        holder.innerHTML = '';
        holder.appendChild(h('p', { text: 'Rule now: every ' + L.fmt(cfg.lateN) + ' late mark(s) = ' + L.fmt(cfg.lateDays) + ' day of pay. A late mark is a day late by more than the attendance grace plus ' +
          L.fmt(cfg.lateGrace) + ' extra minute(s). One day of pay = full monthly earnings / ' + P.basis(month, cfg) + ' days. ' +
          'Only APPROVED amounts go into payroll. Rejected and undecided ones are ignored.' }));
        if (!rows.length) { holder.appendChild(h('p', { text: 'No employee reaches the rule in ' + L.monthLabel(month) + '.' })); return; }
        var box = h('div', {}, []);
        holder.appendChild(box);
        HR.table.create({
          container: box, title: 'Late-mark proposals ' + L.monthLabel(month), rows: rows, statusFilter: false, pageSize: 50,
          exportName: 'late_proposals_' + month, defaultSort: { key: 'empCode', dir: 'asc' }, searchFields: ['empCode', 'name'],
          filters: [{ key: 'status', label: 'Decision', options: P.LATE_STATUS }],
          columns: [
            { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' },
            { key: 'marks', label: 'Late marks', type: 'number', align: 'right' },
            { key: 'days', label: 'Days', type: 'number', align: 'right', render: function (r) { return L.fmt(r.days); } },
            { key: 'perDay', label: 'One day of pay', type: 'money' }, { key: 'proposedAmount', label: 'Proposed', type: 'money' },
            { key: 'amount', label: 'To deduct', type: 'money' }, { key: 'status', label: 'Decision' },
            { key: 'decisionNote', label: 'Note', render: function (r) { return (r.changed ? 'Late marks changed after the decision. ' : '') + r.decisionNote; } }
          ],
          actions: [
            { label: 'Approve', show: function (r) { return r.status !== 'Approved'; }, onClick: function (r) { decide(r, 'Approved', month, show); } },
            { label: 'Reject', show: function (r) { return r.status !== 'Rejected'; }, onClick: function (r) { decide(r, 'Rejected', month, show); } }
          ]
        });
      }).catch(function (e) { holder.innerHTML = ''; HR.ui.toast('Could not work out: ' + e.message, 'err'); });
    }

    container.appendChild(h('div', {}, [
      h('p', { text: 'Shows who has enough late marks in a month for a deduction. These are only PROPOSALS for HR to approve or reject. ' +
        'No fine is ever applied automatically.' }),
      h('p', {}, ['Month ', mon, ' ', h('button', { class: 'btn', text: 'Show proposals', onClick: show })]),
      holder
    ]));
  }

  P.screens = P.screens || {};
  P.screens.late = { title: 'Late-mark proposals', render: render };
})();
