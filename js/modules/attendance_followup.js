/* Follow-up messages (absent, missing punch, late) - Sangam HRMS (Phase 4)
   Wording lives in Settings (group "Attendance messages") and can be edited again on screen. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance;
  var blank = A.blank;

  var KINDS = {
    absent: { label: 'Absent / no attendance', key: 'Absent' },
    missing: { label: 'Missing punch', key: 'Miss' },
    late: { label: 'Late', key: 'Late' }
  };
  var DEFAULTS = {
    AbsentEmp: 'Hello {name} ({code}), there is no attendance record for you on {dates}. Please tell HR today if you were on leave, and the reason. - {company} HR',
    AbsentSup: 'Hello {supervisor}, these team members have no attendance:\n{list}\nPlease tell HR the reason, or whether they were on leave. - {company} HR',
    MissEmp: 'Hello {name} ({code}), your punch is missing:\n{details}\nPlease fill the missed-punch slip and give it to your supervisor and HR. - {company} HR',
    MissSup: 'Hello {supervisor}, these team members have a missing punch:\n{list}\nPlease confirm the time they came or left, and sign their missed-punch slip. - {company} HR',
    LateEmp: 'Hello {name} ({code}), you were late on:\n{details}\nPlease reach on time. Tell HR if there was a genuine reason. - {company} HR',
    LateSup: 'Hello {supervisor}, these team members were late:\n{list}\nPlease speak to them, and tell HR if any reason should be accepted. - {company} HR'
  };
  var NAMES = { AbsentEmp: 'Absent - message to employee', AbsentSup: 'Absent - message to supervisor',
    MissEmp: 'Missing punch - message to employee', MissSup: 'Missing punch - message to supervisor',
    LateEmp: 'Late - message to employee', LateSup: 'Late - message to supervisor' };

  A.followupSettings = Object.keys(DEFAULTS).map(function (k) {
    return { key: 'attendance.msg' + k, label: NAMES[k], group: 'Attendance messages', type: 'textarea', maxLength: 700,
      default: DEFAULTS[k], hint: 'Words in { } are filled in: {name} {code} {supervisor} {company} {dates} {details} {list}. Employee messages use {details}; supervisor messages use {list}.' };
  });

  function template(kind, who) {
    var k = KINDS[kind].key + who, v = HR.settings.get('attendance.msg' + k);
    return blank(v) ? DEFAULTS[k] : String(v);
  }
  function fill(text, vars) {
    return text.replace(/\{(\w+)\}/g, function (m, name) { return vars[name] === undefined ? m : vars[name]; });
  }

  function pick(kind, r) {
    if (r.active === false) { return false; }
    if (kind === 'absent') { return r.status === 'ABSENT' || r.status === 'NO_PUNCH_REVIEW'; }
    if (kind === 'missing') { return r.status === 'INCOMPLETE_PUNCH'; }
    return Number(r.lateMin) > 0 && !r.statusOverride;
  }
  function detail(kind, r) {
    if (kind === 'absent') { return 'no attendance recorded'; }
    if (kind === 'missing') { return blank(r.inTime) ? 'IN punch missing (OUT ' + r.outTime + ')' : 'OUT punch missing (IN ' + r.inTime + ')'; }
    return 'late by ' + A.hm(r.lateMin) + ' (IN ' + r.inTime + ')';
  }
  function supCode(emp) { return emp ? String(emp.manager || '').split(' - ')[0].trim().toUpperCase() : ''; }
  function uniq(list) { return list.filter(function (v, i) { return list.indexOf(v) === i; }); }

  /* Returns [{to, mobile, text}] */
  function build(kind, who, recs, emps) {
    var company = HR.settings.get('company.name') || 'HR', groups = {}, order = [];
    recs.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    recs.forEach(function (r) {
      var emp = emps[String(r.empCode).toUpperCase()];
      var gk = who === 'Emp' ? r.empCode : supCode(emp);
      if (!groups[gk]) { groups[gk] = []; order.push(gk); }
      groups[gk].push(r);
    });
    order.sort(U.collator.compare);
    return order.map(function (gk) {
      var list = groups[gk], dates = uniq(list.map(function (r) { return U.fmtDate(r.date); })).join(', ');
      var vars = { company: company, dates: dates };
      var person = emps[gk], to, mobile = '';
      if (who === 'Emp') {
        vars.name = list[0].name; vars.code = gk;
        vars.details = list.map(function (r) { return '- ' + U.fmtDate(r.date) + ': ' + detail(kind, r); }).join('\n');
        to = list[0].name + ' (' + gk + ')'; mobile = person ? person.mobile || '' : '';
      } else {
        vars.supervisor = person ? person.name : 'Supervisor';
        vars.list = list.map(function (r) { return '- ' + r.name + ' (' + r.empCode + ') ' + U.fmtDate(r.date) + ': ' + detail(kind, r); }).join('\n');
        to = gk ? (person ? person.name + ' (' + gk + ')' : gk + ' (not in employee master)') : 'NO SUPERVISOR SET - fix "Reporting to" in Employees';
        mobile = person ? person.mobile || '' : '';
      }
      return { to: to, mobile: mobile, text: fill(template(kind, who), vars), count: list.length };
    });
  }

  function copyText(ta) {
    function fallback() {
      ta.select();
      try { document.execCommand('copy'); HR.ui.toast('Copied.'); } catch (e) { HR.ui.toast('Press Ctrl+C to copy.', 'warn'); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(ta.value).then(function () { HR.ui.toast('Copied.'); }, fallback);
    } else { fallback(); }
  }

  function card(m) {
    var ta = h('textarea', { style: { width: '100%', boxSizing: 'border-box' } });
    ta.value = m.text; ta.rows = Math.min(12, m.text.split('\n').length + 1);
    return h('div', { style: { border: '1px solid #bbb', borderRadius: '6px', padding: '10px', margin: '10px 0' } }, [
      h('div', {}, [h('strong', { text: m.to }), m.mobile ? '  Mobile: ' + m.mobile : '  (no mobile number)',
        '  | ' + m.count + ' record(s)']),
      ta,
      h('button', { class: 'btn', text: 'Copy', onClick: function () { copyText(ta); } })
    ]);
  }

  function opt(value, text) { return h('option', { value: value, text: text }); }

  function render(container) {
    container.innerHTML = '';
    var from = h('input', {}), to = h('input', {}), result = h('div', {}, []);
    from.type = 'date'; to.type = 'date';
    var kindSel = h('select', {}, Object.keys(KINDS).map(function (k) { return opt(k, KINDS[k].label); }));
    var whoSel = h('select', {}, [opt('Emp', 'Each employee'), opt('Sup', 'Each supervisor')]);
    HR.data.all('attendance').then(function (all) {
      var last = all.reduce(function (m, r) { return r.date > m ? r.date : m; }, '');
      if (last && !from.value) { from.value = last; to.value = last; }
    });

    function generate() {
      if (!from.value || !to.value || from.value > to.value) { HR.ui.toast('Choose a valid From and To date.', 'err'); return; }
      var kind = kindSel.value, who = whoSel.value;
      Promise.all([HR.data.all('attendance'), HR.data.all('employees')]).then(function (res) {
        var emps = {};
        res[1].forEach(function (e) { emps[String(e.empCode).toUpperCase()] = e; });
        var recs = res[0].filter(function (r) { return r.date >= from.value && r.date <= to.value && pick(kind, r); });
        result.innerHTML = '';
        if (!recs.length) { result.appendChild(h('p', { text: 'No matching records in these dates.' })); return; }
        var msgs = build(kind, who, recs, emps);
        result.appendChild(h('p', { text: msgs.length + ' message(s) for ' + recs.length + ' record(s). You can edit the words before copying.' }));
        msgs.forEach(function (m) { result.appendChild(card(m)); });
      }).catch(function (e) { HR.ui.toast(e.message, 'err'); });
    }

    container.appendChild(h('div', {}, [
      h('p', { text: 'Writes ready-to-send messages from saved attendance. Copy each one and send it by WhatsApp or SMS. ' +
        'Default wording is in Settings > Attendance messages.' }),
      h('p', {}, ['From ', from, ' To ', to, ' Problem ', kindSel, ' Send to ', whoSel, ' ',
        h('button', { class: 'btn', text: 'Create messages', onClick: generate })]),
      result
    ]));
  }

  A.followupScreen = { title: 'Follow-up messages', render: render };
})();
