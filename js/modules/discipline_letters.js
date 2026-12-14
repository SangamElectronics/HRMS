/* Conduct letters (editable wording, print) - Sangam HRMS (Phase 8). Needs discipline_rules.js. */
(function () {
  'use strict';
  var U = HR.util, h = HR.h, D = HR.disc;
  var HEAD = 'To,\n{name} (ID {empCode})\n{designation}, {department}\n\n';
  var TAIL = '\n\nDate: {date}\nFor {company}\nHR Department';

  /* Default wording. The live text is kept in Settings (group "Conduct letters"). */
  D.LETTERS = {
    'Show-cause notice': { key: 'disc.letterShowCause', text: HEAD + 'Subject: Show-cause notice\n\n' +
      'It is reported that on {incidentDate}: {incident}\n\nYou are asked to explain in writing why action should not be taken. ' +
      'Please give your written reply to HR by {replyDue}.\n\n{note}' + TAIL },
    'Enquiry': { key: 'disc.letterEnquiry', text: HEAD + 'Subject: Notice of enquiry\n\n' +
      'An enquiry will be held about the matter of {incidentDate}: {incident}\n\nDetails: {note}\n\n' +
      'Please attend and bring any papers you wish to show.' + TAIL },
    'Written warning': { key: 'disc.letterWritten', text: HEAD + 'Subject: Written warning\n\n' +
      'This is a written warning for the matter of {incidentDate}: {incident}\n\n{note}\n\n' +
      'This warning stays on record until {expiry}. Please do not repeat this conduct.' + TAIL },
    'Final warning': { key: 'disc.letterFinal', text: HEAD + 'Subject: Final warning\n\n' +
      'This is a final warning for the matter of {incidentDate}: {incident}\n\n{note}\n\n' +
      'This warning stays on record until {expiry}. Any further incident may lead to stronger action.' + TAIL },
    'Decision': { key: 'disc.letterDecision', text: HEAD + 'Subject: Decision\n\n' +
      'About the matter of {incidentDate}: {incident}\n\nThe decision is: {note}' + TAIL }
  };

  function btn(text, fn) { return h('button', { class: 'btn', text: text, onClick: fn }); }

  D.letter = function (act, inc, done) {
    var cfg = D.LETTERS[act.type];
    if (!cfg) { HR.ui.toast('There is no letter for "' + act.type + '".', 'warn'); return; }
    HR.data.all('employees').then(function (all) {
      var e = all.filter(function (x) { return String(x.empCode).toUpperCase() === String(act.empCode).toUpperCase(); })[0] || {};
      var vals = { name: act.name, empCode: act.empCode, designation: e.designation || '', department: e.department || '',
        date: U.fmtDate(act.date), incident: inc.description, incidentDate: U.fmtDate(inc.date),
        replyDue: act.dueDate ? U.fmtDate(act.dueDate) : '', expiry: act.expiryDate ? U.fmtDate(act.expiryDate) : '',
        company: HR.settings.get('company.name') || '', note: act.note || '' };
      var ta = h('textarea', {});
      ta.rows = 18; ta.style.width = '100%';
      ta.value = act.letterText || D.fill(HR.settings.get(cfg.key) || cfg.text, vals);
      function save() {
        HR.data.save('disc_actions', Object.assign({}, act, { letterText: ta.value }),
          { reason: 'Letter wording saved', label: function (r) { return r.empCode + ' ' + r.type; } })
          .then(function () { act.letterText = ta.value; HR.ui.toast('Letter text saved.'); if (done) { done(); } })
          .catch(function (er) { HR.ui.toast(er.message, 'err'); });
      }
      function print() {
        HR.print.page({ title: act.type, subtitle: '', body: h('div', { style: { whiteSpace: 'pre-wrap', lineHeight: '1.6' }, text: ta.value }) });
      }
      HR.ui.dialog({ title: 'Letter: ' + act.type, size: 'lg',
        body: h('div', {}, [h('p', { text: 'Edit the wording if needed. "Save text" keeps your version with this record. Check wording with your labour consultant.' }),
          ta, h('p', {}, [btn('Save text', save), ' ', btn('Print', print)])]),
        buttons: [{ id: 'close', label: 'Close', onClick: function (api) { api.close(); } }] });
    }).catch(function (er) { HR.ui.toast(er.message, 'err'); });
  };
})();
