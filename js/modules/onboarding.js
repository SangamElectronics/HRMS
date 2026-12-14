/* Offer and appointment letters, joining checklist, documents, probation reminders - Sangam HRMS (Phase 13, part 2)
   Load after reminders.js. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, S = HR.settings, D = HR.data;
  var STORE = 'emp_docs';
  var KINDS = [{ list: 'employeeDocs', title: 'Documents received' }, { list: 'joiningItems', title: 'Joining checklist' }];

  function live(r) { return r.active !== false; }
  function byCode(a, b) { return U.collator.compare(a.empCode || '', b.empCode || ''); }
  function who(e) { return e.empCode + ' - ' + e.name; }
  function box(parent) { var d = h('div', { style: { margin: '18px 0' } }, []); parent.appendChild(d); return d; }
  function fill(text, v) { return String(text).replace(/\{(\w+)\}/g, function (m, k) { return v[k] === undefined ? m : v[k]; }); }
  function fail(e) { HR.ui.toast(e.message, 'err'); }

  /* ---------- what is missing for each active employee ---------- */
  function missing() {
    return Promise.all([D.all('employees'), D.all(STORE), HR.lists.names(KINDS[0].list), HR.lists.names(KINDS[1].list)]).then(function (r) {
      var have = {};
      r[1].filter(live).forEach(function (x) { if (x.done) { have[x.empCode + '|' + x.kind + '|' + x.item] = true; } });
      return r[0].filter(live).sort(byCode).map(function (e) {
        var row = { empCode: e.empCode, name: e.name, department: e.department || '', joinDate: e.joinDate };
        KINDS.forEach(function (k, i) {
          row[k.list] = r[2 + i].filter(function (item) { return !have[e.empCode + '|' + k.list + '|' + item]; }).join(', ');
        });
        return row;
      }).filter(function (row) { return row.employeeDocs || row.joiningItems; });
    });
  }

  /* ---------- tick the checklist of one employee ---------- */
  function openChecklist(emp, done) {
    Promise.all([D.all(STORE), HR.lists.names(KINDS[0].list), HR.lists.names(KINDS[1].list)]).then(function (r) {
      var saved = {}, inputs = [];
      r[0].forEach(function (x) { if (x.empCode === emp.empCode) { saved[x.kind + '|' + x.item] = x; } });
      var body = h('div', {}, KINDS.map(function (k, i) {
        return h('div', {}, [h('h4', { text: k.title })].concat(r[1 + i].map(function (item) {
          var old = saved[k.list + '|' + item], c = h('input', {}), d = h('input', {});
          c.type = 'checkbox'; c.checked = !!(old && old.done);
          d.type = 'date'; d.value = old && old.date ? old.date : '';
          c.onchange = function () { if (c.checked && !d.value) { d.value = U.today(); } };
          inputs.push({ kind: k.list, item: item, c: c, d: d, old: old });
          return h('p', {}, [h('label', { style: { display: 'inline-block', minWidth: '260px' } }, [c, ' ' + item]), d]);
        })));
      }));
      HR.ui.dialog({ title: 'Checklist: ' + who(emp), size: 'lg', body: body, buttons: [
        { label: 'Cancel', onClick: function (api) { api.close(); } },
        { label: 'Save', kind: 'primary', onClick: function (api) {
          var recs = inputs.filter(function (x) { return x.old || x.c.checked; }).map(function (x) {
            var rec = { empCode: emp.empCode, name: emp.name, kind: x.kind, item: x.item, done: x.c.checked, date: x.c.checked ? x.d.value : '' };
            if (x.old) { rec.id = x.old.id; }
            return rec;
          });
          D.saveMany(STORE, recs, { merge: true, reason: 'Checklist update', label: function (x) { return x.empCode + ' ' + x.item; } })
            .then(function () { api.close(); HR.ui.toast('Checklist saved.'); if (done) { done(); } }).catch(fail);
        } }
      ] });
    }).catch(fail);
  }

  function checklistScreen(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []);
    container.appendChild(h('p', { text: 'Tick what has been received or done. Edit the item names in Settings > Lists.' }));
    container.appendChild(holder);
    function show() {
      Promise.all([D.all('employees'), missing()]).then(function (r) {
        var gaps = {};
        r[1].forEach(function (x) { gaps[x.empCode] = x; });
        var rows = r[0].filter(live).sort(byCode).map(function (e) {
          var g = gaps[e.empCode] || {};
          return { emp: e, empCode: e.empCode, name: e.name, department: e.department || '', joinDate: e.joinDate,
            docs: g.employeeDocs || 'Complete', joining: g.joiningItems || 'Complete' };
        });
        holder.innerHTML = '';
        HR.table.create({ container: holder, title: 'Employees', rows: rows, statusFilter: false, pageSize: 50, exportName: 'missing_documents',
          searchFields: ['empCode', 'name', 'docs', 'joining'], filters: [{ key: 'department', label: 'Department', options: 'auto' }],
          columns: [{ key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' },
            { key: 'joinDate', label: 'Joined', type: 'date' }, { key: 'docs', label: 'Missing documents' },
            { key: 'joining', label: 'Joining steps pending' }],
          actions: [{ label: 'Checklist', onClick: function (row) { openChecklist(row.emp, show); } }] });
      }).catch(fail);
    }
    show();
  }

  /* ---------- letters ---------- */
  var LETTERS = {
    offer: { title: 'Offer letter', key: 'onboard.offerText',
      text: 'Date: {today}\n\nDear {name},\n\nWe are pleased to offer you the position of {designation} in the {department} department at {company}.\n' +
        'Monthly pay offered: {pay}.\nExpected date of joining: {joinDate}.\n\nPlease sign a copy of this letter to accept the offer.\n\nFor {company}' },
    appointment: { title: 'Appointment letter', key: 'onboard.appointmentText',
      text: 'Date: {today}\n\nDear {name},\n\nWith reference to your acceptance, you are appointed as {designation} in the {department} department of {company} ' +
        'from {joinDate}.\nMonthly pay: {pay}.\nProbation period: {probation} months.\n\nYou will follow the company policies in force.\n\nFor {company}' }
  };

  function writeLetter(kind, c) {
    var def = LETTERS[kind];
    HR.form.open({
      title: def.title + ': ' + c.name,
      fields: [{ key: 'joinDate', label: 'Date of joining', type: 'date', required: true }],
      values: {},
      onSave: function (v) {
        var text = fill(S.get(def.key) || def.text, {
          today: U.fmtDate(U.today()), name: c.name, designation: c.designation || '________', department: c.department || '________',
          company: S.get('company.name') || '', pay: c.offeredPay ? U.fmtMoney(c.offeredPay) : '________',
          joinDate: U.fmtDate(v.joinDate), probation: S.get('employees.probationMonths') || '___'
        });
        setTimeout(function () {
          HR.print.page({ title: def.title, subtitle: c.name, orientation: 'portrait', body: h('div', {}, [
            h('div', { text: text, style: { whiteSpace: 'pre-wrap' } }),
            h('p', { text: 'Authorised signatory: ____________________          Candidate: ____________________', style: { marginTop: '60px' } })
          ]) });
        }, 50);
      }
    });
  }

  function lettersScreen(container) {
    container.innerHTML = '';
    D.all('rec_candidates').then(function (all) {
      HR.table.create({ container: box(container), title: 'Candidates', rows: all.filter(live), statusFilter: false, pageSize: 25,
        exportName: 'letter_candidates', searchFields: ['name', 'mobile'], filters: [{ key: 'stage', label: 'Stage', options: 'auto' }],
        emptyText: 'Add candidates in Recruitment first.',
        columns: [{ key: 'name', label: 'Name' }, { key: 'mobile', label: 'Mobile' }, { key: 'designation', label: 'Designation' },
          { key: 'department', label: 'Department' }, { key: 'offeredPay', label: 'Offered pay', type: 'money' }, { key: 'stage', label: 'Stage' }],
        actions: [{ label: 'Offer letter', onClick: function (c) { writeLetter('offer', c); } },
          { label: 'Appointment letter', onClick: function (c) { writeLetter('appointment', c); } }] });
    }).catch(fail);
  }

  /* ---------- pending actions on the home screen ---------- */
  function probationDue() {
    var months = U.parseNumber(S.get('employees.probationMonths')), alert = U.parseNumber(S.get('employees.probationAlertDays'));
    if (isNaN(months) || isNaN(alert)) { return Promise.resolve([]); }
    var limit = HR.attendance.addDays(U.today(), alert);
    return D.all('employees').then(function (all) {
      return all.filter(function (e) { return live(e) && e.joinDate && !e.confirmationDate; }).map(function (e) {
        var d = new Date(e.joinDate + 'T12:00:00'), day = d.getDate();
        d.setMonth(d.getMonth() + months);
        if (d.getDate() !== day) { d.setDate(0); }
        return { due: d.getFullYear() + '-' + U.pad(d.getMonth() + 1) + '-' + U.pad(d.getDate()), type: 'Probation',
          text: who(e) + ': confirm or extend', href: '#/employees/summary' };
      }).filter(function (x) { return x.due <= limit; });
    });
  }

  HR.pendingSources = HR.pendingSources || [];
  HR.pendingSources.push(probationDue, function () {
    return missing().then(function (rows) {
      return rows.length ? [{ due: U.today(), type: 'Documents', text: rows.length + ' employee(s) have missing documents or joining steps',
        href: '#/onboarding/checklist' }] : [];
    });
  });

  HR.registerModule({
    id: 'onboarding', name: 'Onboarding', menuGroup: 'Employees', order: 160,
    stores: [{ name: STORE, indexes: [{ name: 'empCode' }] }],
    lists: [
      { key: 'employeeDocs', label: 'Employee documents', singular: 'document',
        seed: ['Aadhaar copy', 'PAN copy', 'Bank passbook copy', 'Address proof', 'Education certificate', 'Passport photo'] },
      { key: 'joiningItems', label: 'Joining checklist', singular: 'joining step',
        seed: ['Appointment letter signed', 'Biometric enrolled', 'ID card issued', 'PPE and uniform issued', 'Policies acknowledged', 'Safety induction'] }
    ],
    settings: Object.keys(LETTERS).map(function (k) {
      return { key: LETTERS[k].key, label: LETTERS[k].title + ' wording', group: 'Recruitment', type: 'textarea', maxLength: 3000,
        default: LETTERS[k].text, hint: 'Words in { } are filled in: {today} {name} {designation} {department} {company} {pay} {joinDate} {probation}. [HR TO CONFIRM]' };
    }),
    menu: [{ screen: 'checklist', label: 'Joining & documents', icon: '🗂️' }, { screen: 'letters', label: 'Offer & appointment letters', icon: '✉️' }],
    screens: { checklist: { title: 'Joining checklist and documents', render: checklistScreen },
      letters: { title: 'Offer and appointment letters', render: lettersScreen } }
  });
})();
