/* Kaizen idea file: review, trial, proof of benefit, implementation - Sangam HRMS (Phase 10). Needs kaizen_rules.js. */
(function () {
  'use strict';
  var U = HR.util, h = HR.h, D = HR.disc, S = HR.score, K = HR.kaizen;

  function btn(text, fn) { return h('button', { class: 'btn', text: text, onClick: fn }); }
  function fail(e) { HR.ui.toast(e.message, 'err'); }
  function blank(v) { return v === undefined || v === null || String(v).trim() === ''; }
  function lab(r) { return 'Kaizen idea #' + r.id + ' ' + r.title; }

  K.REVIEW = 'Mark under review'; K.ACCEPT = 'Accept idea'; K.REJECT = 'Reject idea'; K.TRIAL = 'Start trial';
  K.RESULT = 'Record trial result'; K.DONE = 'Implement idea'; K.CLOSE = 'Close - not implemented';

  /* Steps that may be taken now. */
  K.nextSteps = function (i) {
    var needTrial = HR.settings.get('kaizen.trialRequired') !== 'No';
    if (i.status === 'Submitted') { return [K.REVIEW, K.ACCEPT, K.REJECT]; }
    if (i.status === 'Under review') { return [K.ACCEPT, K.REJECT]; }
    if (i.status === 'Accepted') { return (needTrial ? [] : [K.DONE]).concat(K.TRIAL, K.CLOSE); }
    if (i.status === 'Trial') { return i.trialResult === K.TRIAL_OK ? [K.DONE, K.CLOSE] : [K.RESULT, K.CLOSE]; }
    return [];
  };

  function dateField(label) { return { key: 'date', label: label || 'Date', type: 'date', required: true, max: 'today' }; }
  var BY = { key: 'by', label: 'Done by (name)', type: 'text', required: true, maxLength: 60 };
  var NOTE = { key: 'note', label: 'Note', type: 'textarea', span: 2 };
  function need(key, label) { return Object.assign({}, NOTE, { key: key, label: label, required: true }); }

  function stepFields(step) {
    if (step === K.REVIEW) { return [dateField(), BY, NOTE]; }
    if (step === K.ACCEPT) { return [dateField('Accepted on'), Object.assign({}, BY, { label: 'Reviewed by' }), NOTE]; }
    if (step === K.REJECT) { return [dateField('Rejected on'), Object.assign({}, BY, { label: 'Reviewed by' }), need('note', 'Reason for rejecting')]; }
    if (step === K.TRIAL) {
      return [{ key: 'trialStart', label: 'Trial starts', type: 'date', required: true }, { key: 'trialEnd', label: 'Trial ends', type: 'date', required: true },
        need('note', 'What will be tried, where and by whom')];
    }
    if (step === K.RESULT) {
      return [dateField('Result date'), { key: 'result', label: 'Result', type: 'select', required: true, options: [K.TRIAL_OK, K.TRIAL_BAD] }, need('note', 'What was seen in the trial')];
    }
    if (step === K.DONE) {
      return [dateField('Implemented on'), { key: 'benefitType', label: 'Kind of benefit', type: 'select', required: true, options: K.BENEFITS },
        { key: 'benefitAmount', label: 'Benefit in rupees (if known)', type: 'money', min: 0 },
        need('note', 'Proof of benefit: what was measured, before and after'),
        { key: 'verifiedBy', label: 'Benefit checked by (not the idea giver)', type: 'text', required: true, maxLength: 60 },
        { key: 'verifiedOn', label: 'Checked on', type: 'date', required: true, max: 'today' },
        { key: 'proofImage', label: 'Proof photo (optional)', type: 'image' }];
    }
    return [dateField('Closed on'), need('note', 'Reason')];
  }

  /* Fields written to the idea for each step. */
  function apply(i, step, v) {
    var o = Object.assign({}, i), note = String(v.note || '').trim(), day = v.date;
    if (step === K.REVIEW) { o.status = 'Under review'; o.reviewedBy = v.by; o.reviewNote = note; }
    else if (step === K.ACCEPT) { o.status = 'Accepted'; o.acceptDate = day; o.reviewDate = day; o.reviewedBy = v.by; o.reviewNote = note; }
    else if (step === K.REJECT) { o.status = 'Rejected'; o.reviewDate = day; o.reviewedBy = v.by; o.rejectReason = note; }
    else if (step === K.TRIAL) {
      if (v.trialEnd < v.trialStart) { D.bad('Trial end cannot be before the start.', 'trialEnd'); }
      o.status = 'Trial'; o.trialStart = v.trialStart; o.trialEnd = v.trialEnd; o.trialPlan = note; o.trialResult = ''; o.trialNote = '';
    } else if (step === K.RESULT) {
      o.trialResult = v.result; o.trialNote = note;
      if (v.result === K.TRIAL_BAD) { o.status = 'Closed - not implemented'; o.closeDate = day; o.closeNote = 'Trial did not work: ' + note; }
    } else if (step === K.DONE) {
      if (blank(v.note) || blank(v.verifiedBy) || blank(v.verifiedOn)) { D.bad('Proof of benefit and who checked it are needed.', 'note'); }
      if (String(v.verifiedBy).trim().toUpperCase() === String(i.empCode).toUpperCase() || String(v.verifiedBy).trim().toUpperCase() === String(i.name).toUpperCase()) {
        D.bad('The benefit must be checked by someone other than the idea giver.', 'verifiedBy');
      }
      o.status = 'Implemented'; o.implementDate = day; o.benefitType = v.benefitType; o.benefitAmount = blank(v.benefitAmount) ? '' : Number(v.benefitAmount);
      o.proofText = note; o.verifiedBy = v.verifiedBy.trim(); o.verifiedOn = v.verifiedOn; o.proofImage = v.proofImage || '';
    } else { o.status = 'Closed - not implemented'; o.closeDate = day; o.closeNote = note; }
    return o;
  }

  K.step = function (i, step, done) {
    HR.form.open({ title: step + ': ' + i.title, fields: stepFields(step), values: { date: U.today(), trialStart: U.today() }, askReason: false,
      onSave: function (v) {
        var day = v.date || v.trialStart;
        if (day && day < i.submitDate) { D.bad('Date cannot be before the idea was given (' + U.fmtDate(i.submitDate) + ').', v.date ? 'date' : 'trialStart'); }
        var o = apply(i, step, v), month = step === K.ACCEPT || step === K.DONE ? String(day).slice(0, 7) : '';
        return (month ? S.closed(month) : Promise.resolve(null)).then(function (closed) {
          return closed ? HR.ui.confirm({ title: 'Score month is closed', confirmLabel: 'Save anyway',
            message: 'The points from this step fall in a closed score month (' + month + '). They will not change its saved score. Continue?' })
            : { ok: true };
        }).then(function (a) {
          if (!a || !a.ok) { D.bad('Not saved.'); }
          return HR.data.save('kaizen_ideas', o, { reason: step + (v.note ? ': ' + String(v.note).trim() : ''), label: lab });
        }).then(function () { done(); });
      } });
  };

  function cell(c, head) {
    var td = h(head ? 'th' : 'td', { style: { border: '1px solid #ccc', padding: '4px 6px', textAlign: 'left', verticalAlign: 'top' } }, []);
    td.appendChild(c && c.nodeType ? c : document.createTextNode(c == null ? '' : String(c)));
    return td;
  }
  function tbl(head, rows) {
    var t = h('table', { style: { borderCollapse: 'collapse', width: '100%', margin: '8px 0' } }, []);
    [head].concat(rows).forEach(function (r, n) { t.appendChild(h('tr', {}, r.map(function (c) { return cell(c, n === 0); }))); });
    return t;
  }

  K.file = function (id, onClose) {
    var box = h('div', {}, [h('p', { text: 'Loading…' })]);
    HR.ui.dialog({ title: 'Kaizen idea', size: 'lg', body: box, onClose: onClose,
      buttons: [{ id: 'close', label: 'Close', onClick: function (api) { api.close(); } }] });
    function refresh() {
      return HR.data.get('kaizen_ideas', id).then(function (i) {
        var today = U.today(), al = K.alert(i, today), steps = K.nextSteps(i), n = K.codes(i).length;
        box.innerHTML = '';
        box.appendChild(h('p', { text: '#' + i.id + ' ' + i.title + ' | ' + i.status + ' | Given by ' + i.empCode + ' ' + i.name +
          (i.team ? ' | Team: ' + i.team : '') + ' | ' + U.fmtDate(i.submitDate) }));
        if (al) { box.appendChild(h('p', { text: 'Reminder: ' + al })); }
        box.appendChild(h('p', { text: 'Problem: ' + i.problem }));
        box.appendChild(h('p', { text: 'Idea: ' + i.idea }));
        box.appendChild(h('p', { text: 'Expected benefit: ' + i.expected }));
        if (steps.length && i.active !== false) {
          var kids = ['Next step: '];
          steps.forEach(function (s) { kids.push(btn(s, function () { K.step(i, s, refresh); }), ' '); });
          box.appendChild(h('p', {}, kids));
        }
        var rows = [['Review due', i.submitDate && K.reviewDue(i) ? U.fmtDate(K.reviewDue(i)) : '-'],
          ['Reviewed', i.reviewDate ? U.fmtDate(i.reviewDate) + ' by ' + (i.reviewedBy || '') + (i.reviewNote ? ' - ' + i.reviewNote : '') : '-'],
          ['Rejected because', i.rejectReason || '-'],
          ['Trial', i.trialStart ? U.fmtDate(i.trialStart) + ' to ' + U.fmtDate(i.trialEnd) + ': ' + (i.trialPlan || '') +
            (i.trialResult ? ' | Result: ' + i.trialResult + ' - ' + (i.trialNote || '') : ' | Result not recorded') : '-'],
          ['Implemented', i.implementDate ? U.fmtDate(i.implementDate) : '-'],
          ['Proof of benefit', i.proofText ? i.benefitType + (i.benefitAmount !== '' && i.benefitAmount != null ? ' (' + U.fmtMoney(i.benefitAmount) + ')' : '') +
            ': ' + i.proofText + ' | Checked by ' + i.verifiedBy + ' on ' + U.fmtDate(i.verifiedOn) : '-'],
          ['Closed', i.closeDate ? U.fmtDate(i.closeDate) + ': ' + (i.closeNote || '') : '-']];
        box.appendChild(tbl(['What', 'Details'], rows));
        if (i.proofImage) { var im = h('img', {}); im.src = i.proofImage; im.style.maxWidth = '320px'; box.appendChild(im); }
        box.appendChild(h('h3', { text: 'Points earned' }));
        var share = K.share(n);
        box.appendChild(tbl(['Month', 'Stage', 'Idea points', 'Each person (' + n + ' ' + (n === 1 ? 'person' : 'people') + ')'],
          K.accrual(i).map(function (x) { return [x.month.slice(5) + '-' + x.month.slice(0, 4), x.stage, x.points, Math.round(x.points * share * 100) / 100]; })));
        box.appendChild(h('p', { text: 'Points go to the scorecard as Kaizen bonus, up to the maximum set in Scorecard factors. ' +
          'Idea points are less than accepted points, which are less than implemented points.' }));
      }).catch(fail);
    }
    refresh();
  };
})();
