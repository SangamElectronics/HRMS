/* Conduct and discipline: incidents screen, registers "Conduct" - Sangam HRMS (Phase 8). */
(function () {
  'use strict';
  var U = HR.util, h = HR.h, D = HR.disc;

  function btn(text, fn) { return h('button', { class: 'btn', text: text, onClick: fn }); }
  function fail(e) { HR.ui.toast(e.message, 'err'); }
  function lab(r) { return 'Incident ' + r.empCode + ' ' + U.fmtDate(r.date); }

  function fields() {
    return [
      { key: 'employee', label: 'Employee', type: 'select', required: true, options: D.empOptions },
      { key: 'date', label: 'Incident date', type: 'date', required: true, max: 'today' },
      { key: 'severity', label: 'Severity', type: 'select', required: true, options: D.SEVERITY },
      { key: 'category', label: 'Category', type: 'select', required: true, options: HR.lists.optionsFn('incidentCategories') },
      { key: 'description', label: 'What happened', type: 'textarea', required: true, span: 2,
        validate: function (v) { return D.poshCheck(v) || undefined; } },
      { key: 'reportedBy', label: 'Reported by', type: 'text' },
      { key: 'scoreMode', label: 'Scorecard effect', type: 'select', required: true, options: [D.DEDUCT, D.TICKED],
        hint: 'One mistake reduces one factor only. Choose the second option if it is already marked in the tick-sheet.' }
    ];
  }

  function edit(old, reload) {
    HR.form.open({
      title: old ? 'Edit incident' : 'Add incident', fields: fields(), askReason: HR.ui.reasonRequired() || !!old,
      values: old ? Object.assign({}, old, { employee: old.empCode + ' - ' + old.name })
        : { date: U.today(), severity: 'Minor', scoreMode: D.DEDUCT },
      onSave: function (v, reason) {
        var code = D.empCode(v.employee);
        if (v.date > U.today()) { D.bad('Incident date cannot be in the future.', 'date'); }
        return Promise.all([HR.data.all('employees'), HR.data.all('disc_actions'), HR.data.all('score_marks')]).then(function (r) {
          var emp = r[0].filter(function (e) { return String(e.empCode).toUpperCase() === code; })[0];
          if (!emp) { D.bad('Employee not found.', 'employee'); }
          if (old && old.empCode !== code && r[1].some(function (a) { return a.incidentId === old.id && a.active !== false; })) {
            D.bad('This incident already has steps. The employee cannot be changed.', 'employee');
          }
          var dup = r[2].filter(function (m) {
            return m.active !== false && String(m.empCode).toUpperCase() === code && m.date === v.date && m.factor !== 'Kaizen';
          })[0];
          var ask = v.scoreMode === D.DEDUCT && dup
            ? HR.ui.confirm({ title: 'Tick-sheet entry exists', confirmLabel: 'Save with deduction',
              message: 'A tick-sheet entry (' + dup.factor + ') exists for this person on this date. If it is the same mistake, ' +
                'choose "' + D.TICKED + '" so it reduces only one factor. Save with a deduction anyway?' })
            : Promise.resolve({ ok: true });
          return ask.then(function (a) {
            if (!a || !a.ok) { D.bad('Not saved. If it is the same mistake, choose "' + D.TICKED + '".', 'scoreMode'); }
            var rec = Object.assign({}, old || {}, { empCode: code, name: emp.name, department: emp.department || '', date: v.date,
              month: v.date.slice(0, 7), severity: v.severity, category: v.category, description: v.description.trim(),
              reportedBy: String(v.reportedBy || '').trim(), scoreMode: v.scoreMode, status: old ? old.status : 'Open' });
            return HR.data.save('incidents', rec, { reason: reason || 'Incident recorded', label: lab });
          });
        }).then(function () { reload(); });
      }
    });
  }

  function cell(c, head) {
    var td = h(head ? 'th' : 'td', { style: { border: '1px solid #ccc', padding: '4px 6px', textAlign: 'left', verticalAlign: 'top' } }, []);
    td.appendChild(c && c.nodeType ? c : document.createTextNode(c == null ? '' : String(c)));
    return td;
  }
  function tbl(head, rows) {
    var t = h('table', { style: { borderCollapse: 'collapse', width: '100%', margin: '8px 0' } }, []);
    [head].concat(rows).forEach(function (r, i) { t.appendChild(h('tr', {}, r.map(function (c) { return cell(c, i === 0); }))); });
    return t;
  }

  /* Incident file: steps, letters, appeals. */
  function detail(id, onClose) {
    var box = h('div', {}, [h('p', { text: 'Loading…' })]);
    HR.ui.dialog({ title: 'Incident file', size: 'lg', body: box, onClose: onClose,
      buttons: [{ id: 'close', label: 'Close', onClick: function (api) { api.close(); } }] });

    function refresh() {
      return Promise.all([HR.data.get('incidents', id), HR.data.all('disc_actions'), HR.data.all('disc_appeals')]).then(function (r) {
        var inc = r[0], today = U.today();
        var acts = r[1].filter(function (a) { return a.incidentId === id && a.active !== false; }).sort(D.byDate);
        var apps = r[2].filter(function (a) { return a.incidentId === id && a.active !== false; }).sort(D.byDate);
        box.innerHTML = '';
        box.appendChild(h('p', { text: inc.empCode + ' ' + inc.name + ' (' + (inc.department || '-') + ') | ' + U.fmtDate(inc.date) + ' | ' +
          inc.severity + ' | ' + inc.category + ' | ' + inc.status + ' | ' + D.stage(inc, acts, today) }));
        box.appendChild(h('p', { text: inc.description + (inc.reportedBy ? ' (Reported by ' + inc.reportedBy + ')' : '') }));
        if (inc.outcome) { box.appendChild(h('p', { text: 'Decision: ' + inc.outcome })); }
        if (inc.status === 'Open') { box.appendChild(h('p', {}, [btn('Add step', function () { D.addAction(inc, refresh); })])); }

        box.appendChild(h('h3', { text: 'Steps' }));
        box.appendChild(tbl(['Date', 'Step', 'Status', 'Details', ''], acts.map(function (a) {
          var st = D.actionStatus(a, today), kids = [];
          if (D.LETTERS[a.type]) { kids.push(btn('Letter', function () { D.letter(a, inc, refresh); }), ' '); }
          var pending = apps.some(function (p) { return p.actionId === a.id && p.status === 'Pending'; });
          if (D.APPEALABLE.indexOf(a.type) >= 0 && a.status !== 'Set aside' && !pending) {
            kids.push(btn('Appeal', function () { D.addAppeal(a, inc, refresh); }), ' ');
          }
          kids.push(btn('Cancel entry', function () {
            HR.ui.confirm({ title: 'Cancel entry', message: a.type + ' ' + U.fmtDate(a.date), askReason: true, danger: true }).then(function (x) {
              if (!x || !x.ok) { return null; }
              return HR.data.setActive('disc_actions', a.id, false, x.reason, function (q) { return q.empCode + ' ' + q.type; }).then(function () {
                if (a.type !== 'Decision') { return null; }
                return HR.data.save('incidents', Object.assign({}, inc, { status: 'Open', closedOn: '', outcome: '' }),
                  { reason: 'Decision cancelled: ' + x.reason, label: lab });
              });
            }).then(refresh).catch(fail);
          }));
          var text = (st ? st : '') + (a.expiryDate ? ' until ' + U.fmtDate(a.expiryDate) : '') +
            (a.dueDate ? ' reply due ' + U.fmtDate(a.dueDate) : '');
          return [U.fmtDate(a.date), a.type, text, a.note, h('span', {}, kids)];
        })));

        if (apps.length) {
          box.appendChild(h('h3', { text: 'Appeals' }));
          box.appendChild(tbl(['Date', 'Against', 'Grounds', 'Result', ''], apps.map(function (p) {
            var res = p.status === 'Pending' ? 'Pending' : p.result + ' (' + U.fmtDate(p.decidedOn) + '): ' + p.decisionNote;
            return [U.fmtDate(p.date), p.actionType, p.grounds, res,
              p.status === 'Pending' ? btn('Decide', function () { D.decideAppeal(p, refresh); }) : ''];
          })));
        }
        box.appendChild(h('p', { text: 'Scores decide rewards only. They never cut salary by themselves.' }));
      }).catch(fail);
    }
    refresh();
  }

  function incidents(container) {
    container.innerHTML = '';
    var box = h('div', {});
    function load() {
      D.load().then(function (d) {
        var today = U.today(), ticks = {}, carry = D.num('disc.carryPercent', 50);
        return HR.data.all('score_marks').then(function (marks) {
          marks.forEach(function (m) { if (m.active !== false && m.factor !== 'Kaizen') { ticks[String(m.empCode).toUpperCase() + '|' + m.date] = 1; } });
          return d.incidents.map(function (i) {
            var text;
            if (i.status === 'Withdrawn') { text = 'None (withdrawn)'; }
            else if (i.scoreMode === D.TICKED) { text = 'Tick-sheet'; }
            else {
              var until = D.countUntil(i, d.actions);
              text = 'Discipline -' + D.points(i.severity) + ' (' + i.month + '); later months ' + carry + '% until ' + U.fmtDate(until) +
                (until < today ? ' - expired' : '') + (ticks[String(i.empCode).toUpperCase() + '|' + i.date] ? ' CHECK: same-day tick-sheet entry' : '');
            }
            return Object.assign({}, i, { stage: D.stage(i, d.actions, today), scoreText: text });
          });
        });
      }).then(function (rows) {
        box.innerHTML = '';
        function toggle(on) {
          return function (row) {
            HR.ui.confirm({ title: on ? 'Activate incident' : 'Deactivate incident', message: lab(row), askReason: true, danger: !on }).then(function (a) {
              if (a && a.ok) { return HR.data.setActive('incidents', row.id, on, a.reason, lab).then(load); }
            }).catch(fail);
          };
        }
        HR.table.create({ container: box, title: 'Incidents', rows: rows, exportName: 'incidents', printOrientation: 'landscape',
          defaultSort: { key: 'date', dir: 'desc' }, searchFields: ['empCode', 'name', 'description', 'category'],
          filters: [{ key: 'severity', label: 'Severity', options: 'auto' }, { key: 'status', label: 'Status', options: 'auto' },
            { key: 'stage', label: 'Stage', options: 'auto' }],
          columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' },
            { key: 'severity', label: 'Severity' }, { key: 'category', label: 'Category' }, { key: 'stage', label: 'Stage' },
            { key: 'status', label: 'Status' }, { key: 'scoreText', label: 'Scorecard effect' }],
          actions: [
            { label: 'Open', onClick: function (row) { detail(row.id, load); } },
            { label: 'Edit', show: function (r) { return r.active !== false && r.status === 'Open'; },
              onClick: function (row) { HR.data.get('incidents', row.id).then(function (inc) { edit(inc, load); }).catch(fail); } },
            { label: 'Deactivate', show: function (r) { return r.active !== false; }, onClick: toggle(false) },
            { label: 'Activate', show: function (r) { return r.active === false; }, onClick: toggle(true) }] });
      }).catch(fail);
    }
    container.appendChild(h('p', {}, [btn('Add incident', function () { edit(null, load); }), ' ',
      'Minor, Major or Gross. Scores decide rewards only; they never cut salary by themselves. ' +
      'Sexual harassment complaints are not recorded here; they go only to the POSH Internal Committee.']));
    container.appendChild(box);
    load();
  }

  var settings = [
    { key: 'disc.validVerbal', label: 'Verbal advice valid for (months)', group: 'Conduct', type: 'number', default: 3, min: 0 },
    { key: 'disc.validWritten', label: 'Written warning valid for (months)', group: 'Conduct', type: 'number', default: 6, min: 0 },
    { key: 'disc.validFinal', label: 'Final warning valid for (months)', group: 'Conduct', type: 'number', default: 12, min: 0 },
    { key: 'disc.validNoAction', label: 'Incident with no warning counts for (months)', group: 'Conduct', type: 'number', default: 3, min: 0 },
    { key: 'disc.replyDays', label: 'Show-cause reply due after (days)', group: 'Conduct', type: 'number', default: 3, min: 0 },
    { key: 'disc.appealDays', label: 'Appeal allowed within (days, 0 = no limit)', group: 'Conduct', type: 'number', default: 15, min: 0 },
    { key: 'disc.pointsMinor', label: 'Discipline points off: Minor', group: 'Conduct', type: 'number', default: 2, min: 0 },
    { key: 'disc.pointsMajor', label: 'Discipline points off: Major', group: 'Conduct', type: 'number', default: 5, min: 0 },
    { key: 'disc.pointsGross', label: 'Discipline points off: Gross', group: 'Conduct', type: 'number', default: 10, min: 0 },
    { key: 'disc.carryPercent', label: 'Later months: percent of points while the warning is live', group: 'Conduct', type: 'number',
      default: 50, min: 0, max: 100, hint: '0 = charge only in the month of the incident. Scores decide rewards only.' },
    { key: 'disc.factorName', label: 'Scorecard factor name for conduct', group: 'Conduct', type: 'text', default: 'Discipline and teamwork',
      hint: 'Must match the factor name in Scorecard factors.' },
    { key: 'disc.poshWords', label: 'Words that stop a record (POSH guard, comma separated)', group: 'Conduct', type: 'text', default: 'sexual, POSH, molest' }
  ];
  Object.keys(D.LETTERS).forEach(function (k) {
    settings.push({ key: D.LETTERS[k].key, label: 'Letter: ' + k, group: 'Conduct letters', type: 'textarea', default: D.LETTERS[k].text,
      hint: 'Use {name} {empCode} {designation} {department} {date} {incident} {incidentDate} {replyDue} {expiry} {note} {company}.' });
  });

  HR.registerModule({
    id: 'discipline', name: 'Conduct and discipline', menuGroup: 'Conduct', order: 520,
    stores: [{ name: 'incidents' }, { name: 'disc_actions' }, { name: 'disc_appeals' }, { name: 'grievances' }],
    lists: [{ key: 'incidentCategories', label: 'Incident categories', singular: 'category',
      seed: ['Late coming or absence without notice', 'Disobeying instructions', 'Misbehaviour with colleagues', 'Damage to material or machine',
        'Safety rule broken', 'Other'] }],
    settings: settings,
    menu: [{ screen: 'incidents', label: 'Incidents', icon: '⚠️' }, { screen: 'warnings', label: 'Warning register', icon: '📋' },
      { screen: 'summary', label: 'Live warnings', icon: '🔢' }, { screen: 'grievances', label: 'Grievances', icon: '💬' }],
    screens: { incidents: { title: 'Incidents', render: incidents }, warnings: D.warningsScreen, summary: D.summaryScreen,
      grievances: D.grievanceScreen },
    homeWidgets: [{ title: 'Conduct', render: function (el) {
      return D.load().then(function (d) {
        var t = U.today(), open = d.incidents.filter(function (i) { return i.active !== false && i.status === 'Open'; });
        var over = open.filter(function (i) { return D.stage(i, d.actions, t) === 'Show-cause: reply overdue'; }).length;
        var live = d.actions.filter(function (a) { return D.WARNINGS.indexOf(a.type) >= 0 && D.actionStatus(a, t) === 'Live'; }).length;
        el.textContent = 'Open incidents: ' + open.length + ' | Show-cause reply overdue: ' + over + ' | Live warnings: ' + live;
      });
    } }]
  });
})();
