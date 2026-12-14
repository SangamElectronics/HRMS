/* Recruitment (Phase 13, part 1) - budget, vacancies, candidates, interviews, convert to employee */
(function () {
  'use strict';
  var U = HR.util, S = HR.settings, h = HR.h, D = HR.data;
  var BUD = 'rec_budget', VAC = 'rec_vacancies', CAN = 'rec_candidates', INT = 'rec_interviews';

  function live(r) { return r.active !== false; }
  function sel(key, label, list, extra) {
    return Object.assign({ key: key, label: label, type: 'select', options: HR.lists.optionsFn(list) }, extra);
  }
  function fld(key, label, type, extra) { return Object.assign({ key: key, label: label, type: type || 'text' }, extra); }
  function req(f) { f.required = true; return f; }
  function cols(list) {
    return list.map(function (c) { return { key: c[0], label: c[1], type: c[2] || 'text' }; });
  }
  function options(store, text) {
    return function () { return D.all(store).then(function (r) { return r.filter(live).map(text); }); };
  }
  var vacLabel = function (v) { return v.code + ' - ' + v.title; };
  var canLabel = function (c) { return c.name + ' (' + c.mobile + ')'; };
  function err(msg, field) { var e = new Error(msg); e.field = field; return e; }

  // Keys below match the employee master, so values carry over unchanged.
  var PERSON = [
    req(fld('name', 'Full name', 'text', { maxLength: 80 })),
    req(fld('mobile', 'Mobile', 'phone')),
    fld('email', 'Email', 'email'),
    fld('fatherName', 'Father / spouse name'),
    sel('gender', 'Gender', 'genders'),
    fld('dob', 'Date of birth', 'date', { max: 'today' }),
    fld('address', 'Address', 'textarea', { span: 2, maxLength: 300 })
  ];
  var JOB = [sel('department', 'Department', 'departments'), sel('designation', 'Designation', 'designations')];

  var CAND_FIELDS = PERSON.concat(
    [fld('vacancy', 'Vacancy', 'select', { options: options(VAC, vacLabel) })], JOB,
    [req(sel('stage', 'Stage', 'recStages')),
      fld('source', 'Source'),
      fld('experience', 'Experience (years)', 'number', { min: 0 }),
      fld('expectedPay', 'Expected monthly pay', 'money', { min: 0 }),
      fld('offeredPay', 'Offered monthly pay', 'money', { min: 0 }),
      fld('remarks', 'Remarks', 'textarea', { span: 2 })]);

  function convert(c, table) {
    Promise.all([D.all('employees'), D.all(VAC)]).then(function (res) {
      var v = res[1].filter(function (x) { return vacLabel(x) === c.vacancy; })[0] || {};
      var done = res[0].filter(function (e) { return e.candidateId === c.id; })[0];
      function markJoined(code) {
        return D.save(CAN, { id: c.id, stage: 'Joined', empCode: code }, { reason: 'Converted to employee', label: canLabel })
          .then(function () { HR.ui.toast('Employee ' + code + ' created.'); if (table) { table.reload(); } });
      }
      if (done) { return markJoined(done.empCode); }
      var fields = [req(fld('empCode', 'Employee code', 'text', { maxLength: 20 }))].concat(
        PERSON, JOB.map(function (f) { return Object.assign({}, f, { required: f.key === 'department' }); }),
        [req(sel('employmentType', 'Employment type', 'employmentTypes')),
          sel('workLocation', 'Work location', 'workLocations'),
          req(fld('joinDate', 'Date of joining', 'date'))]);
      var values = {};
      fields.forEach(function (f) { values[f.key] = c[f.key] || v[f.key] || ''; });
      HR.form.open({
        title: 'Convert to employee', fields: fields, values: values,
        onSave: function (vals) {
          var code = String(vals.empCode).trim().toUpperCase();
          var minAge = U.parseNumber(S.get('employees.minAge'));
          return D.all('employees').then(function (all) {
            if (all.some(function (e) { return e.empCode === code; })) { throw err('This employee code is already used.', 'empCode'); }
            if (vals.dob && vals.dob >= vals.joinDate) { throw err('Date of birth must be before date of joining.', 'dob'); }
            if (!isNaN(minAge) && vals.dob) {
              var limit = (Number(vals.dob.slice(0, 4)) + minAge) + vals.dob.slice(4);
              if (vals.joinDate < limit) { throw err('Age at joining is below the minimum set in Settings.', 'dob'); }
            }
            var rec = Object.assign({}, vals, { empCode: code, candidateId: c.id });
            return D.save('employees', rec, { reason: 'From candidate', label: function (r) { return r.empCode + ' - ' + r.name; } })
              .then(function () { return markJoined(code); });
          });
        }
      });
    }).catch(function (e) { HR.ui.toast(e.message, 'err'); });
  }

  function budgetReport(container) {
    container.innerHTML = '';
    Promise.all([D.all(BUD), D.all('employees')]).then(function (res) {
      var rows = res[0].filter(live).map(function (b) {
        var n = res[1].filter(function (e) {
          return live(e) && e.department === b.department && (!b.designation || e.designation === b.designation);
        }).length;
        return { department: b.department, designation: b.designation || 'All', headcount: b.headcount, actual: n, gap: b.headcount - n };
      });
      var box = h('div', {});
      container.appendChild(box);
      HR.table.create({ container: box, title: 'Budget against actual', rows: rows, statusFilter: false, exportName: 'manpower_gap',
        columns: cols([['department', 'Department'], ['designation', 'Designation'], ['headcount', 'Budget', 'number'],
          ['actual', 'Actual', 'number'], ['gap', 'Gap', 'number']]) });
    }).catch(function (e) { HR.ui.toast(e.message, 'err'); });
  }

  function crud(store, title, singular, fields, columns, extra) {
    return HR.crud.screen(Object.assign({ store: store, title: title, singular: singular, fields: fields,
      columns: cols(columns.concat([['active', 'Status', 'active']])), exportName: store, importable: false }, extra));
  }

  HR.registerModule({
    id: 'recruit', name: 'Recruitment', menuGroup: 'Employees', order: 150,
    stores: [{ name: BUD }, { name: VAC }, { name: CAN }, { name: INT }],
    settings: [{ key: 'recruit.convertStage', label: 'Stage that allows conversion to employee', group: 'Recruitment',
      type: 'text', default: 'Offer accepted', hint: 'Must match a name in the Candidate stages list.' }],
    lists: [
      { key: 'recStages', label: 'Candidate stages', singular: 'stage',
        seed: ['Applied', 'Shortlisted', 'Interview', 'Selected', 'Offered', 'Offer accepted', 'Joined', 'Rejected', 'Withdrawn'] },
      { key: 'recRounds', label: 'Interview rounds', singular: 'round', seed: ['HR', 'Technical', 'Final'] }
    ],
    menu: [
      { screen: 'vacancies', label: 'Vacancies', icon: '📌' },
      { screen: 'candidates', label: 'Candidates', icon: '🧑' },
      { screen: 'interviews', label: 'Interviews', icon: '🗒️' },
      { screen: 'budget', label: 'Manpower budget', icon: '📋' },
      { screen: 'gap', label: 'Budget vs actual', icon: '📊' }
    ],
    screens: {
      vacancies: crud(VAC, 'Vacancies', 'vacancy',
        [req(fld('code', 'Vacancy code', 'text', { unique: true })), req(fld('title', 'Job title'))].concat(JOB, [
          req(fld('positions', 'Positions', 'number', { min: 1 })), fld('openDate', 'Opened on', 'date'),
          req(fld('status', 'Status of vacancy', 'select', { options: ['Open', 'On hold', 'Closed'] })),
          fld('jd', 'Job description', 'textarea', { span: 2 }),
          fld('requirements', 'Qualification and skills', 'textarea', { span: 2 })]),
        [['code', 'Code'], ['title', 'Title'], ['department', 'Department'], ['positions', 'Positions', 'number'], ['status', 'Vacancy']],
        { keyField: 'code', labelOf: vacLabel }),
      candidates: crud(CAN, 'Candidates', 'candidate', CAND_FIELDS,
        [['name', 'Name'], ['mobile', 'Mobile'], ['vacancy', 'Vacancy'], ['stage', 'Stage'], ['empCode', 'Emp code']],
        { labelOf: canLabel, searchFields: ['name', 'mobile', 'vacancy', 'stage'],
          rowActions: [{ label: 'Make employee',
            show: function (r) { return live(r) && !r.empCode && r.stage === S.get('recruit.convertStage'); },
            onClick: convert }] }),
      interviews: crud(INT, 'Interviews', 'interview',
        [req(fld('candidate', 'Candidate', 'select', { options: options(CAN, canLabel) })), req(sel('round', 'Round', 'recRounds')),
          req(fld('date', 'Date', 'date')), fld('time', 'Time', 'time'), fld('interviewer', 'Interviewer'),
          fld('result', 'Result', 'select', { options: ['Pending', 'Pass', 'Fail', 'Hold'] }),
          fld('remarks', 'Remarks', 'textarea', { span: 2 })],
        [['date', 'Date', 'date'], ['candidate', 'Candidate'], ['round', 'Round'], ['interviewer', 'Interviewer'], ['result', 'Result']]),
      budget: crud(BUD, 'Manpower budget', 'budget line',
        [req(JOB[0]), JOB[1], req(fld('headcount', 'Budgeted headcount', 'number', { min: 0 })),
          fld('annualCost', 'Annual cost budget', 'money', { min: 0 })],
        [['department', 'Department'], ['designation', 'Designation'], ['headcount', 'Headcount', 'number'], ['annualCost', 'Annual cost', 'money']]),
      gap: { title: 'Budget vs actual', render: budgetReport }
    }
  });
})();
