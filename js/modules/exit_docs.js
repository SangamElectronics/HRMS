/* Phase 14: full and final sheet, relieving and experience letters, attrition report. */
(function () {
  'use strict';
  var U = HR.util, S = HR.settings, D = HR.data, h = HR.h, X = HR.exit;
  function def(key, lab, type, value, hint, statutory) {
    S.define({ key: key, label: lab, group: 'Exit', type: type, default: value, hint: hint, statutory: statutory });
  }
  def('exit.gratuityFormula', 'Gratuity formula', 'text', '', 'Use wage, years, months, floor, round, min, max. Confirm with CA / labour consultant.', true);
  def('exit.gratuityMinYears', 'Gratuity minimum completed years', 'number', '', 'Confirm with CA / labour consultant.', true);
  def('exit.gratuityConfirmed', 'Gratuity rule confirmed', 'checkbox', false, 'Gratuity is not calculated until ticked.');
  def('exit.relievingText', 'Relieving letter wording', 'textarea',
    'This is to confirm that {name} (ID {empCode}), {designation}, {department}, has been relieved from {company} at the close of work on {lastDay}.');
  def('exit.experienceText', 'Experience letter wording', 'textarea',
    'This is to certify that {name} (ID {empCode}) worked with {company} as {designation} in {department} from {joinDate} to {lastDay}.\n\nWe wish them success.');

  function yes(v) { return v === true || v === 'Yes' || v === 'true'; }
  function service(a, b) {
    if (!a || !b) { return 0; }
    var x = a.split('-').map(Number), y = b.split('-').map(Number);
    return Math.max(0, (y[0] - x[0]) * 12 + y[1] - x[1] - (y[2] < x[2] ? 1 : 0));
  }

  // Returns {amount, note}. Nothing is calculated without a confirmed formula.
  X.gratuity = function (wage, totalMonths) {
    var f = String(S.get('exit.gratuityFormula') || '').trim();
    var years = Math.floor(totalMonths / 12), min = U.parseNumber(S.get('exit.gratuityMinYears'));
    if (!f || !yes(S.get('exit.gratuityConfirmed'))) { return { amount: 0, note: 'not confirmed' }; }
    if (!isNaN(min) && years < min) { return { amount: 0, note: 'below minimum service' }; }
    if (!wage) { return { amount: 0, note: 'wage not entered' }; }
    if (f.replace(/\b(wage|years|months|floor|round|min|max)\b|[\d\s.+*\/(),-]/g, '')) { return { amount: 0, note: 'formula has an error' }; }
    try {
      var n = new Function('wage', 'years', 'months', 'floor', 'round', 'min', 'max', 'return (' + f + ')')(
        wage, years, totalMonths % 12, Math.floor, Math.round, Math.min, Math.max);
      return isFinite(n) ? { amount: Math.round(n), note: '' } : { amount: 0, note: 'formula has an error' };
    } catch (e) { return { amount: 0, note: 'formula has an error' }; }
  };

  // Manual lines: "Label = amount", minus for a deduction
  function parseLines(text) {
    return String(text || '').split('\n').filter(function (s) { return s.trim(); }).map(function (s) {
      var m = /^(.+?)=\s*(-?[\d,.]+)\s*$/.exec(s), n = m ? U.parseNumber(m[2].replace(/,/g, '')) : NaN;
      if (isNaN(n)) { var e = new Error('Write each line as: Label = amount. Check: ' + s); e.field = 'lines'; throw e; }
      return { label: m[1].trim(), amount: n };
    });
  }

  function print(r, emp) {
    var months = service(emp.joinDate, r.lastDay), g = X.gratuity(Number(r.wage) || 0, months);
    var lines = [{ label: 'Gratuity' + (g.note ? ' (' + g.note + ')' : ''), amount: g.amount }].concat(parseLines(r.lines));
    var total = lines.reduce(function (t, l) { return t + l.amount; }, 0);
    X.pending(r).then(function (p) {
      var rows = lines.concat([{ label: total < 0 ? 'NET RECOVERABLE' : 'NET PAYABLE', amount: total }]).map(function (l) {
        return h('tr', {}, [h('td', { text: l.label }), h('td', { text: U.fmtMoney(l.amount), style: { textAlign: 'right' } })]);
      });
      HR.print.page({ title: 'Full and final working sheet', subtitle: r.empCode + ' - ' + r.name, orientation: 'portrait', body: h('div', {}, [
        h('p', { text: 'Joined ' + U.fmtDate(emp.joinDate) + ' | Last day ' + U.fmtDate(r.lastDay) + ' | Service ' +
          Math.floor(months / 12) + ' y ' + (months % 12) + ' m | Notice short: ' + (r.shortDays === '' ? '-' : r.shortDays) + ' days' }),
        h('p', { text: 'Pending clearance / assets: ' + (p.join(', ') || 'None') }),
        h('table', { class: 'print-table', style: { width: '100%' } }, rows),
        h('p', { text: 'Prepared by: ______________     Approved by: ______________     Employee: ______________' })
      ]) });
    });
  }

  X.settlement = function (r, table) {
    D.all('employees').then(function (all) {
      var emp = all.filter(function (e) { return X.code(e.empCode) === r.empCode; })[0] || {};
      HR.form.open({ title: 'Settlement: ' + r.name, values: { wage: r.wage, lines: r.lines ||
          'Unpaid salary = 0\nLeave encashment = 0\nNotice pay / recovery = 0\nLoan balance = 0\nAsset recovery = 0' },
        fields: [{ key: 'wage', label: 'Last drawn monthly wage for gratuity', type: 'money' },
          { key: 'lines', label: 'Lines (Label = amount, minus to deduct)', type: 'textarea', span: 2 }],
        onSave: function (v, reason) {
          parseLines(v.lines);
          var next = Object.assign({}, r, { wage: v.wage, lines: v.lines });
          return D.save('exits', next, { reason: reason, label: function (x) { return 'Settlement ' + x.empCode; } })
            .then(function () { table.reload(); print(next, emp); });
        } });
    });
  };

  X.letters = function (r, emp) {
    function open(title, key) {
      var vars = { name: r.name, empCode: r.empCode, designation: emp.designation || '-', department: emp.department || '-',
        company: S.get('company.name'), joinDate: U.fmtDate(emp.joinDate), lastDay: U.fmtDate(r.lastDay) };
      var text = String(S.get(key)).replace(/\{(\w+)\}/g, function (m, k) { return k in vars ? vars[k] : m; });
      HR.print.page({ title: title, subtitle: 'Date: ' + U.fmtDate(U.today()), orientation: 'portrait', body: h('div', {}, [
        h('p', { text: text, style: { whiteSpace: 'pre-wrap', lineHeight: '1.6' } }),
        h('p', { text: 'Authorised signatory', style: { marginTop: '70px' } })
      ]) });
    }
    var d = HR.ui.dialog({ title: 'Letters: ' + r.name, body: h('p', { text: 'Wording can be changed in Settings > Exit.' }), buttons: [
      { id: 'rel', label: 'Relieving letter', onClick: function () { d.close(); open('Relieving letter', 'exit.relievingText'); } },
      { id: 'exp', label: 'Experience letter', onClick: function () { d.close(); open('Experience certificate', 'exit.experienceText'); } }
    ] });
  };

  // Attrition % = leavers in the month / average headcount (start and end of month)
  X.attrition = function (el) {
    el.innerHTML = '';
    D.all('employees').then(function (all) {
      var year = U.today().slice(0, 4), pick = h('input', { type: 'number', value: year }), out = h('div', {});
      function count(d) {
        return all.filter(function (e) { return e.joinDate && e.joinDate <= d && (e.leftDate ? e.leftDate > d : e.active !== false); }).length;
      }
      function table(title, columns, rows, name) {
        var box = h('div', {}); out.appendChild(box);
        HR.table.create({ container: box, title: title, columns: columns, rows: rows, statusFilter: false, pageSize: 50, exportName: name });
      }
      function draw() {
        var y = String(pick.value), months = [], by = {};
        out.innerHTML = '';
        for (var m = 1; m <= 12; m++) {
          var key = y + '-' + U.pad(m);
          if (key > U.today().slice(0, 7)) { break; }
          var prev = new Date(Date.UTC(+y, m - 1, 0)).toISOString().slice(0, 10), end = new Date(Date.UTC(+y, m, 0)).toISOString().slice(0, 10);
          var start = count(prev), close = count(end), avg = (start + close) / 2;
          var left = all.filter(function (e) { return String(e.leftDate || '').slice(0, 7) === key; }).length;
          months.push({ month: U.pad(m) + '-' + y, start: start, joined: all.filter(function (e) { return String(e.joinDate || '').slice(0, 7) === key; }).length,
            left: left, close: close, pct: avg ? (left * 100 / avg).toFixed(1) : '0.0' });
        }
        all.filter(function (e) { return String(e.leftDate || '').slice(0, 4) === y; }).forEach(function (e) {
          var k = (e.department || '(not set)') + '|' + (e.exitReason || '(not set)');
          by[k] = by[k] || { department: k.split('|')[0], reason: k.split('|')[1], left: 0 };
          by[k].left++;
        });
        function n(key, lab) { return { key: key, label: lab, type: 'number', align: 'right' }; }
        table('By month', [{ key: 'month', label: 'Month' }, n('start', 'At start'), n('joined', 'Joined'), n('left', 'Left'), n('close', 'At end'), n('pct', 'Attrition %')], months, 'attrition_month');
        table('Leavers by department and reason', [{ key: 'department', label: 'Department' }, { key: 'reason', label: 'Reason' }, n('left', 'Left')],
          Object.keys(by).map(function (k) { return by[k]; }), 'attrition_reason');
      }
      pick.addEventListener('change', draw);
      el.appendChild(h('p', {}, [h('label', { text: 'Year ' }), pick])); el.appendChild(out); draw();
    });
  };
})();
