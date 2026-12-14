/* Salary register: one line per employee, one column per pay head, with totals and a check against the payslips
   - Sangam HRMS (Phase 12). Needs payroll_hooks.js and payroll_bank.js.
   It reads the same payslips as Payroll month (frozen ones after approval), so the register and the slips cannot drift apart. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, L = HR.leave, R = HR.register, P = HR.pay;
  var up = P.up, norm = P.norm;

  /* Several lines with the same meaning share one column (arrears for different periods, loan instalments by date). */
  function colKey(label) {
    var m = /^(Arrears|Other earning|Other deduction)( \(|$)/.exec(label) || /^(Advance|Loan)( instalment) \(/.exec(label);
    if (!m) { return label; }
    return m[2] === ' instalment' ? m[1] + ' instalment' : m[1];
  }

  /* Model of the register from a list of payslips. */
  P.regModel = function (slips) {
    var earn = [], ded = [], seen = {}, rows, total = { cols: {}, payable: 0, gross: 0, deductions: 0, net: 0, employer: 0 };
    rows = slips.map(function (s) {
      var r = { src: s, empCode: s.empCode, name: s.name, department: s.department || '', payable: Number(s.payable) || 0,
        cols: {}, gross: Number(s.gross) || 0, deductions: Number(s.deductions) || 0, net: Number(s.net) || 0, employer: 0 };
      s.items.forEach(function (i) {
        var e = i.section === P.KINDS[0], k = (e ? 'E:' : 'D:') + colKey(i.label);
        if (!seen[k]) { seen[k] = 1; (e ? earn : ded).push(k); }
        r.cols[k] = (r.cols[k] || 0) + (Number(i.amount) || 0);
      });
      (s.employer || []).forEach(function (x) { r.employer += Number(x.amount) || 0; });
      return r;
    });
    function weight(k, i) {
      var hd = P.ctx.heads[norm(k.slice(2))];
      return hd ? Number(hd.order) || 100 : 1000 + i;
    }
    function order(list) {
      return list.map(function (k, i) { return { k: k, w: weight(k, i), i: i }; })
        .sort(function (a, b) { return (a.w - b.w) || (a.i - b.i); }).map(function (x) { return x.k; });
    }
    earn = order(earn); ded = order(ded);
    rows.forEach(function (r) {
      Object.keys(r.cols).forEach(function (k) { total.cols[k] = (total.cols[k] || 0) + r.cols[k]; });
      total.payable += r.payable; total.gross += r.gross; total.deductions += r.deductions; total.net += r.net; total.employer += r.employer;
    });
    Object.keys(total.cols).forEach(function (k) { total.cols[k] = P.r2(total.cols[k]); });
    total.payable = P.r2(total.payable); total.gross = P.r2(total.gross); total.deductions = P.r2(total.deductions);
    total.net = P.r2(total.net); total.employer = P.r2(total.employer);
    return { earn: earn, ded: ded, rows: rows, total: total };
  };

  /* Column list used by the screen, the print and the Excel file. */
  function columns(model) {
    var c = [{ label: 'ID', text: function (r) { return r.empCode; } }, { label: 'Name', text: function (r) { return r.name; } },
      { label: 'Dept', text: function (r) { return r.department; } },
      { label: 'Payable days', num: function (r) { return r.payable; }, days: true }];
    model.earn.forEach(function (k) { c.push({ label: k.slice(2), num: function (r) { return r.cols[k] || 0; }, key: k }); });
    c.push({ label: 'Gross', num: function (r) { return r.gross; } });
    model.ded.forEach(function (k) { c.push({ label: k.slice(2), num: function (r) { return r.cols[k] || 0; }, key: k }); });
    c.push({ label: 'Total deductions', num: function (r) { return r.deductions; } }, { label: 'Net pay', num: function (r) { return r.net; } },
      { label: 'Employer cost', num: function (r) { return r.employer; } });
    return c;
  }
  function totalRow(model) {
    var t = model.total;
    return { empCode: '', name: 'TOTAL', department: '', payable: t.payable, cols: t.cols, gross: t.gross, deductions: t.deductions, net: t.net, employer: t.employer };
  }
  function fmt(c, r) { return c.days ? L.fmt(c.num(r)) : P.money(c.num(r)); }

  /* Checks. Each is {label, ok, detail}. */
  function same(a, b) { return Math.abs(a - b) < 0.005; }
  P.reconcile = function (slips, model, run, bank) {
    var t = P.sumSlips(slips), out = [], bad = [], e = 0, d = 0, tot = model.total;
    slips.forEach(function (s) {
      var ge = 0, gd = 0;
      s.items.forEach(function (i) { if (i.section === P.KINDS[0]) { ge += Number(i.amount) || 0; } else { gd += Number(i.amount) || 0; } });
      if (!same(ge, s.gross) || !same(gd, s.deductions) || !same(s.gross - s.deductions, s.net)) { bad.push(s.empCode); }
    });
    out.push({ label: 'Each payslip: earning lines = gross, deduction lines = deductions, gross - deductions = net pay', ok: !bad.length, detail: bad.join(', ') });
    model.earn.forEach(function (k) { e += tot.cols[k] || 0; });
    model.ded.forEach(function (k) { d += tot.cols[k] || 0; });
    out.push({ label: 'Register earning columns add up to the payslips\' gross (' + P.money(t.gross) + ')', ok: same(e, t.gross), detail: 'Register ' + P.money(e) });
    out.push({ label: 'Register deduction columns add up to the payslips\' deductions (' + P.money(t.deductions) + ')', ok: same(d, t.deductions), detail: 'Register ' + P.money(d) });
    out.push({ label: 'Register net pay = payslips\' net pay (' + P.money(t.net) + ')', ok: same(tot.net, t.net) && same(e - d, t.net), detail: 'Register ' + P.money(tot.net) });
    out.push({ label: 'Number of lines = number of payslips (' + slips.length + ')', ok: model.rows.length === slips.length, detail: '' });
    if (run) {
      out.push({ label: 'Approved payroll record: total net pay ' + P.money(run.totalNet) + ' and ' + run.count + ' payslip(s)',
        ok: same(Number(run.totalNet) || 0, t.net) && Number(run.count) === slips.length, detail: '' });
    }
    if (bank) { out.push({ label: 'Bank transfer sheet (bank file + cash/cheque + not paid now) = net pay', ok: same(bank.totals.all, t.net), detail: 'Sheet ' + P.money(bank.totals.all) }); }
    return out;
  };

  function printRegister(model, month, why) {
    var cols = columns(model), rows = model.rows.concat([totalRow(model)]);
    HR.print.table({
      title: 'Salary register ' + L.monthLabel(month) + (why.length ? ' - PROVISIONAL' : ''), orientation: 'landscape',
      subtitle: why.length ? 'Provisional: ' + why.join('; ') : 'Approved payroll',
      columns: cols.map(function (c) {
        return { label: c.label, align: c.num ? 'right' : 'left', text: function (r) { return c.num ? fmt(c, r) : c.text(r); } };
      }), rows: rows
    });
  }

  function exportRegister(model, month, why) {
    if (!HR.excel.available()) { HR.ui.toast('Excel library is missing (lib/xlsx.full.min.js).', 'err'); return; }
    var cols = columns(model);
    HR.excel.export({
      filename: 'salary_register_' + month + (why.length ? '_PROVISIONAL' : ''), sheetName: 'Register',
      columns: cols.map(function (c) {
        return { label: c.label, type: c.num ? (c.days ? 'number' : 'money') : 'text', value: function (r) { return c.num ? c.num(r) : c.text(r); } };
      }), rows: model.rows.concat([totalRow(model)])
    });
  }

  function render(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []), mon = R.monthBox();

    function show() {
      if (!R.validMonth(mon.value)) { return; }
      var month = mon.value;
      holder.innerHTML = 'Working out…';
      P.refresh().then(P.statRefresh).then(function () { return Promise.all([P.calcMonth(month), L.lockedMonths()]); }).then(function (x) {
        var res = x[0], locked = x[1], slips = res.slips, model = P.regModel(slips), why = P.provisional(res), cols = columns(model);
        var banks = {}, bank, checks, allOk, box = h('div', {}, []), stat = P.statPick(P.sctx.rules, P.sctx.slabs, month), tot = model.total;
        P.sctx.banks.forEach(function (b) { banks[up(b.empCode)] = b; });
        bank = P.bankModel(slips, banks, month);
        checks = P.reconcile(slips, model, res.run, bank);
        allOk = checks.every(function (c) { return c.ok; });
        holder.innerHTML = '';
        holder.appendChild(h('p', { style: { fontWeight: 'bold', color: why.length ? '#b00020' : '#1b5e20' },
          text: why.length ? 'PROVISIONAL: ' + why.join('; ') + '.' : 'FINAL: payroll approved on ' + U.fmtDate(res.run.approvedOn) + ' (frozen).' }));
        holder.appendChild(h('p', { text: 'Attendance and leave for ' + L.monthLabel(month) + ' are ' + (locked[month] ? 'LOCKED' : 'NOT locked') + '. ' +
          slips.length + ' payslip(s): gross ' + P.money(tot.gross) + ', deductions ' + P.money(tot.deductions) + ', net pay ' + P.money(tot.net) +
          ', employer cost (not in net pay) ' + P.money(tot.employer) + '.' }));
        if (res.skipped.length) {
          holder.appendChild(h('p', { text: 'Not in this register (no salary structure): ' + res.skipped.map(function (s) { return s.empCode + ' ' + s.name; }).join(', ') + '.' }));
        }
        if (!res.approved) {
          holder.appendChild(h('p', { text: 'Statutory rates applied now: ' + (stat.list.length - stat.notConfirmed) + '. Rows not yet confirmed and ignored: ' + stat.notConfirmed +
            '. Incentives are included from Incentive awards and Settings.' }));
        }
        holder.appendChild(h('p', { text: allOk ? 'Check: the register agrees with the payslips.' : 'Check: SOMETHING DOES NOT AGREE. Do not use this register.',
          style: { fontWeight: 'bold' } }));
        holder.appendChild(h('ul', {}, checks.map(function (c) {
          return h('li', { text: (c.ok ? 'OK: ' : 'DIFFERENT: ') + c.label + (c.ok || !c.detail ? '' : ' (' + c.detail + ')') });
        })));
        holder.appendChild(h('p', {}, [
          h('button', { class: 'btn', text: 'Print register', onClick: function () { printRegister(model, month, why); } }), ' ',
          h('button', { class: 'btn', text: 'Export to Excel with totals', onClick: function () { exportRegister(model, month, why); } }), ' ',
          h('button', { class: 'btn', text: 'Print all payslips', onClick: function () { P.printSlips(slips, month); } })
        ]));
        holder.appendChild(box);
        HR.table.create({
          container: box, title: 'Salary register ' + L.monthLabel(month), rows: model.rows, statusFilter: false, pageSize: 50,
          exportName: 'salary_register_' + month, printOrientation: 'landscape', searchFields: ['empCode', 'name', 'department'],
          defaultSort: { key: 'empCode', dir: 'asc' }, filters: [{ key: 'department', label: 'Department', options: 'auto' }],
          columns: cols.map(function (c) {
            var key = c.key || c.label;
            if (!c.num) { return { key: key === 'ID' ? 'empCode' : key === 'Name' ? 'name' : 'department', label: c.label }; }
            return { key: key, label: c.label, type: c.days ? 'number' : 'money', align: 'right', value: function (r) { return c.num(r); },
              render: function (r) { return fmt(c, r); } };
          }),
          actions: [
            { label: 'View', onClick: function (r) { P.viewSlip(r.src); } },
            { label: 'Print', onClick: function (r) { P.printSlips([r.src], month); } }
          ]
        });
        holder.appendChild(h('p', { style: { fontWeight: 'bold' }, text: 'Totals' }));
        holder.appendChild(h('div', { style: { overflowX: 'auto' } }, [h('table', { class: 'tbl' }, [
          h('tr', {}, cols.slice(3).map(function (c) { return h('th', { text: c.label, style: { textAlign: 'right' } }); })),
          h('tr', {}, cols.slice(3).map(function (c) { return h('td', { text: fmt(c, totalRow(model)), style: { textAlign: 'right', fontWeight: 'bold' } }); }))
        ])]));
      }).catch(function (e) { holder.innerHTML = ''; HR.ui.toast('Could not work out: ' + e.message, 'err'); });
    }

    container.appendChild(h('div', {}, [
      h('p', { text: 'All payslips of a month in one table: one column for each pay head, statutory deduction and incentive, with totals. ' +
        'The check below the heading proves the register totals equal the totals of the payslips. ' +
        'An unapproved month, or one with unresolved attendance records, is marked PROVISIONAL on screen, print and Excel file.' }),
      h('p', {}, ['Month ', mon, ' ', h('button', { class: 'btn', text: 'Show register', onClick: show })]),
      holder
    ]));
  }

  P.s2 = P.s2 || {};
  P.s2.register = { title: 'Salary register', render: render };
})();
