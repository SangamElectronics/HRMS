/* Awards register (paid, withdrawn) and reward appeals - Sangam HRMS (Phase 10). Load after rewards_awards.js. */
(function () {
  'use strict';
  var U = HR.util, h = HR.h, D = HR.disc, R = HR.rewards;

  function btn(text, fn) { return h('button', { class: 'btn', text: text, onClick: fn }); }
  function fail(e) { HR.ui.toast(e.message, 'err'); }
  function lab(r) { return r.awardKind + ' ' + r.periodLabel + ' ' + r.empCode; }

  /* ---------- awards register ---------- */
  function register(container) {
    container.innerHTML = '';
    var box = h('div', {});
    function load() {
      HR.data.all('reward_awards').then(function (rows) {
        box.innerHTML = '';
        function save(row, change, reason) {
          return HR.data.get('reward_awards', row.id).then(function (rec) {
            return HR.data.save('reward_awards', Object.assign({}, rec, change), { reason: reason, label: lab });
          }).then(load);
        }
        HR.table.create({ container: box, title: 'Awards register', rows: rows, exportName: 'awards_register', printOrientation: 'landscape',
          defaultSort: { key: 'awardedOn', dir: 'desc' }, searchFields: ['empCode', 'name', 'awardKind', 'detail', 'periodLabel'],
          filters: [{ key: 'awardKind', label: 'Award', options: 'auto' }, { key: 'status', label: 'Status', options: 'auto' }, { key: 'group', label: 'Work type', options: 'auto' }],
          columns: [{ key: 'awardedOn', label: 'Awarded', type: 'date' }, { key: 'awardKind', label: 'Award' }, { key: 'periodLabel', label: 'Period' },
            { key: 'group', label: 'Work type' }, { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'detail', label: 'Detail' },
            { key: 'amount', label: 'Amount', type: 'money' }, { key: 'status', label: 'Status' }, { key: 'paidOn', label: 'Paid on', type: 'date' }],
          actions: [
            { label: 'Mark paid', show: function (r) { return r.active !== false && r.status === 'Confirmed'; }, onClick: function (row) {
              HR.form.open({ title: 'Mark paid: ' + lab(row), askReason: false,
                fields: [{ key: 'paidOn', label: 'Paid on', type: 'date', required: true, max: 'today' }, { key: 'ref', label: 'Voucher or reference', type: 'text', maxLength: 60 }],
                values: { paidOn: U.today() },
                onSave: function (v) { return save(row, { status: 'Paid', paidOn: v.paidOn, payRef: String(v.ref || '').trim() }, 'Marked paid'); } });
            } },
            { label: 'Change amount', show: function (r) { return r.active !== false && r.status === 'Confirmed'; }, onClick: function (row) {
              HR.form.open({ title: 'Change amount: ' + lab(row), askReason: true,
                fields: [{ key: 'amount', label: 'Amount in rupees', type: 'money', required: true, min: 0 }], values: { amount: row.amount },
                onSave: function (v, reason) { return save(row, { amount: Number(v.amount) }, reason || 'Amount changed'); } });
            } },
            { label: 'Withdraw', show: function (r) { return r.active !== false && r.status !== 'Withdrawn'; }, onClick: function (row) {
              HR.ui.confirm({ title: 'Withdraw award', message: lab(row) + (row.status === 'Paid' ? ' (already paid: record how it is recovered outside this system)' : ''),
                askReason: true, danger: true }).then(function (a) {
                if (a && a.ok) { return save(row, { status: 'Withdrawn', withdrawnOn: U.today(), withdrawReason: a.reason }, 'Withdrawn: ' + a.reason); }
              }).catch(fail);
            } }] });
      }).catch(fail);
    }
    container.appendChild(h('p', { text: 'Awards are confirmed on the award screens. Here you record payment, change an amount or withdraw an award. ' +
      'Nothing is deleted. Rewards are paid outside this system; no salary link exists.' }));
    container.appendChild(box);
    load();
  }

  /* ---------- appeals ---------- */
  function periodOptions() {
    var out = [];
    ['month', 'quarter', 'year'].forEach(function (s) { R.keys(s, U.today()).forEach(function (k) { out.push(R.label(s, k)); }); });
    return out;
  }
  function appealFields() {
    return [
      { key: 'employee', label: 'Employee', type: 'select', required: true, options: D.empOptions },
      { key: 'awardKind', label: 'Award', type: 'select', required: true, options: R.AWARD_NAMES },
      { key: 'period', label: 'Period', type: 'select', required: true, options: function () { return Promise.resolve(periodOptions()); } },
      { key: 'appealType', label: 'Appeal is about', type: 'select', required: true, options: R.APPEAL_TYPES,
        hint: 'If upheld, "Disqualified" puts the person in that award list, marked "Reinstated on appeal". "Wrong score or rank": correct the record, then press Show again.' },
      { key: 'date', label: 'Appeal date', type: 'date', required: true, max: 'today' },
      { key: 'grounds', label: 'Grounds', type: 'textarea', required: true, span: 2 }
    ];
  }

  function addAppeal(reload) {
    HR.form.open({ title: 'Add appeal', fields: appealFields(), askReason: false, values: { date: U.today(), appealType: R.APPEAL_TYPES[0] },
      onSave: function (v) {
        var p = R.parseLabel(v.period), code = D.empCode(v.employee), days = D.num('rewards.appealDays', 15);
        if (!p) { D.bad('Choose a period.', 'period'); }
        if (days > 0 && v.date > D.addDays(R.end(p.scope, p.key), days)) { D.bad('Appeals must come within ' + days + ' days after the period ends.', 'date'); }
        return Promise.all([HR.data.all('employees'), HR.data.all('reward_appeals')]).then(function (r) {
          var emp = r[0].filter(function (e) { return String(e.empCode).toUpperCase() === code; })[0];
          if (!emp) { D.bad('Employee not found.', 'employee'); }
          if (r[1].some(function (a) {
            return a.active !== false && a.status === 'Pending' && a.empCode === code && a.awardKind === v.awardKind && a.scope === p.scope && a.periodKey === p.key;
          })) { D.bad('An appeal for this person, award and period is already pending.', 'employee'); }
          return HR.data.save('reward_appeals', { empCode: code, name: emp.name, awardKind: v.awardKind, scope: p.scope, periodKey: p.key,
            periodLabel: R.label(p.scope, p.key), appealType: v.appealType, date: v.date, grounds: v.grounds.trim(), status: 'Pending', result: '', decidedOn: '', decisionNote: '' },
          { reason: 'Appeal received', label: function (a) { return 'Reward appeal ' + a.empCode + ' ' + a.awardKind; } });
        }).then(function () { reload(); });
      } });
  }

  function decide(row, reload) {
    HR.form.open({ title: 'Decide appeal: ' + row.empCode + ' ' + row.awardKind, askReason: false, values: { decidedOn: U.today() },
      fields: [{ key: 'result', label: 'Result', type: 'select', required: true, options: ['Upheld', 'Rejected'] },
        { key: 'decidedOn', label: 'Decided on', type: 'date', required: true, max: 'today' },
        { key: 'decisionNote', label: 'Reason for the decision', type: 'textarea', required: true, span: 2 }],
      onSave: function (v) {
        if (v.decidedOn < row.date) { D.bad('Decision date cannot be before the appeal date.', 'decidedOn'); }
        return HR.data.get('reward_appeals', row.id).then(function (rec) {
          return HR.data.save('reward_appeals', Object.assign({}, rec, { status: 'Decided', result: v.result, decidedOn: v.decidedOn, decisionNote: v.decisionNote.trim() }),
            { reason: 'Appeal ' + v.result + ': ' + v.decisionNote.trim(), label: function (a) { return 'Reward appeal ' + a.empCode + ' ' + a.awardKind; } });
        }).then(function () {
          HR.ui.toast(v.result === 'Upheld' && row.appealType === R.APPEAL_DQ ? 'Upheld. The person now appears in that list, marked as reinstated.'
            : v.result === 'Upheld' ? 'Upheld. Correct the wrong record, then press Show on the award screen.' : 'Appeal rejected.');
          reload();
        });
      } });
  }

  function appeals(container) {
    container.innerHTML = '';
    var box = h('div', {});
    function load() {
      HR.data.all('reward_appeals').then(function (rows) {
        box.innerHTML = '';
        HR.table.create({ container: box, title: 'Reward appeals', rows: rows, exportName: 'reward_appeals', printOrientation: 'landscape',
          defaultSort: { key: 'date', dir: 'desc' }, searchFields: ['empCode', 'name', 'awardKind', 'grounds'],
          filters: [{ key: 'status', label: 'Status', options: 'auto' }, { key: 'awardKind', label: 'Award', options: 'auto' }],
          columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' },
            { key: 'awardKind', label: 'Award' }, { key: 'periodLabel', label: 'Period' }, { key: 'appealType', label: 'About' },
            { key: 'status', label: 'Status' }, { key: 'result', label: 'Result' }, { key: 'decisionNote', label: 'Decision' }],
          actions: [
            { label: 'Decide', show: function (r) { return r.active !== false && r.status === 'Pending'; }, onClick: function (row) { decide(row, load); } },
            { label: 'Cancel appeal', show: function (r) { return r.active !== false; }, onClick: function (row) {
              HR.ui.confirm({ title: 'Cancel appeal', message: row.empCode + ' ' + row.awardKind + ' ' + row.periodLabel + '. A cancelled upheld appeal stops listing the person.',
                askReason: true, danger: true }).then(function (a) {
                if (a && a.ok) { return HR.data.setActive('reward_appeals', row.id, false, a.reason, function (r) { return 'Reward appeal ' + r.empCode; }).then(load); }
              }).catch(fail);
            } }] });
      }).catch(fail);
    }
    container.appendChild(h('p', {}, [btn('Add appeal', function () { addAppeal(load); }), ' ',
      'Appeals are allowed within ' + D.num('rewards.appealDays', 15) + ' days after the period ends (0 in Settings = no limit).']));
    container.appendChild(box);
    load();
  }

  R.registerScreen = { title: 'Awards register', render: register };
  R.appealScreen = { title: 'Reward appeals', render: appeals };
})();
