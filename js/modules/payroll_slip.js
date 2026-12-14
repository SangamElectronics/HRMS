/* Payslip view and print - Sangam HRMS (Phase 11). Needs payroll_data.js. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, L = HR.leave, P = HR.pay;

  var BORDER = '1px solid #999';
  function cell(text, o) {
    o = o || {};
    return h('td', { text: text, style: { border: BORDER, padding: '3px 6px', textAlign: o.right ? 'right' : 'left',
      fontWeight: o.bold ? 'bold' : 'normal', verticalAlign: 'top' } });
  }
  function head(text) {
    return h('th', { text: text, style: { border: BORDER, padding: '3px 6px', textAlign: 'left', background: '#eee' } });
  }

  /* One payslip as a DOM block. `slip` is a payroll result or a saved payslip. */
  P.slipNode = function (slip) {
    var earn = slip.items.filter(function (i) { return i.section === P.KINDS[0]; });
    var ded = slip.items.filter(function (i) { return i.section === P.KINDS[1]; });
    var n = Math.max(earn.length, ded.length), rows = [], i, e, d, dd = slip.days || {};
    for (i = 0; i < n; i++) {
      e = earn[i]; d = ded[i];
      rows.push(h('tr', {}, [
        cell(e ? e.label + (e.note ? ' (' + e.note + ')' : '') : ''), cell(e ? P.money(e.amount) : '', { right: true }),
        cell(d ? d.label + (d.note ? ' (' + d.note + ')' : '') : ''), cell(d ? P.money(d.amount) : '', { right: true })
      ]));
    }
    var info = [
      ['Employee', slip.name + ' (ID ' + slip.empCode + ')'], ['Department', slip.department || ''],
      ['Month', L.monthLabel(slip.month)], ['Payable days', L.fmt(slip.payable) + ' of ' + L.fmt(slip.basis)]
    ];
    var detail = 'Present ' + L.fmt(dd.present || 0) + ', half days ' + L.fmt(dd.half || 0) + ', paid leave ' + L.fmt(dd.paidLeave || 0) +
      ', weekly off ' + L.fmt(dd.weeklyOff || 0) + ', holidays ' + L.fmt(dd.holiday || 0) + ', absent ' + L.fmt(dd.absent || 0) +
      ', unpaid leave ' + L.fmt(dd.unpaidLeave || 0) + '.';
    var footer = P.cfg().footer;
    return h('div', { class: 'payslip', style: { marginBottom: '16px' } }, [
      h('h3', { text: 'Payslip for ' + L.monthLabel(slip.month) }),
      h('table', { style: { width: '100%', borderCollapse: 'collapse', marginBottom: '6px' } }, info.map(function (r) {
        return h('tr', {}, [cell(r[0], { bold: true }), cell(r[1])]);
      })),
      h('p', { text: detail, style: { fontSize: '90%' } }),
      h('table', { style: { width: '100%', borderCollapse: 'collapse' } }, [
        h('tr', {}, [head('Earnings'), head('Amount'), head('Deductions'), head('Amount')])
      ].concat(rows).concat([
        h('tr', {}, [cell('Total earnings', { bold: true }), cell(P.money(slip.gross), { right: true, bold: true }),
          cell('Total deductions', { bold: true }), cell(P.money(slip.deductions), { right: true, bold: true })])
      ])),
      h('p', { text: 'Net pay: ' + P.money(slip.net), style: { fontWeight: 'bold', fontSize: '115%' } }),
      footer ? h('p', { text: footer, style: { fontSize: '85%' } }) : null
    ]);
  };

  P.viewSlip = function (slip) {
    var body = h('div', {}, [P.slipNode(slip)]);
    if (slip.warnings && slip.warnings.length) {
      body.appendChild(h('div', {}, [h('strong', { text: 'Check before approving:' }),
        h('ul', {}, slip.warnings.map(function (w) { return h('li', { text: w }); }))]));
    }
    HR.ui.dialog({ title: slip.empCode + ' ' + slip.name, size: 'lg', body: body, buttons: [
      { id: 'print', label: 'Print payslip', onClick: function () { P.printSlips([slip], slip.month); } },
      { id: 'close', label: 'Close', onClick: function (api) { api.close(); } }
    ] });
  };

  /* One payslip per page. */
  P.printSlips = function (slips, month) {
    if (!slips.length) { HR.ui.toast('No payslips to print.', 'warn'); return; }
    var body = h('div', {}, slips.map(function (s) {
      var n = P.slipNode(s);
      n.style.pageBreakAfter = 'always';
      return n;
    }));
    HR.print.page({ title: 'Payslips ' + L.monthLabel(month), subtitle: slips.length + ' payslip(s)', body: body, orientation: 'portrait' });
  };
})();
