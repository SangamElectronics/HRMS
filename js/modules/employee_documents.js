/* Employee document link register. Uses the onboarding emp_docs store so links sync with the existing HRMS cloud data. */
(function () {
  'use strict';
  var h = HR.h, D = HR.data, U = HR.util, STORE = 'emp_docs';
  var GROUPS = [
    { name: 'Personal Documents', items: ['Aadhaar Card', 'PAN Card', 'Passport-size Photograph', 'Address Proof', 'Passport (if applicable)'] },
    { name: 'Educational Documents', items: ['10th Marksheet & Certificate', '12th Marksheet & Certificate', 'Graduation Marksheet & Certificate', 'Post-Graduation Marksheet & Certificate', 'Technical / Professional Certificates', 'Other Educational Certificates'] },
    { name: 'Previous Employment Documents', items: ['Last Job Salary Proof (Salary Slip / Bank Statement showing salary credit)', 'Last Job Offer Letter', 'Last Job Appointment Letter', 'Last Job Experience Letter', 'Last Job Relieving Letter', 'Previous Company ID Card', 'Last 3 Months Salary Slips', 'Last 6 Months Bank Statements (if required)', 'Full & Final Settlement Statement', 'Increment / Promotion Letter', 'Previous Employment Agreement', 'Form 16', 'UAN / PF Details', 'ESIC Details (if applicable)'] },
    { name: 'Banking & Statutory Documents', items: ['Bank Passbook / Cancelled Cheque', 'Bank Account Proof', 'UAN Card / PF Details', 'ESIC Card', 'Nominee Details', 'Gratuity Nomination Form', 'Statutory Declaration Forms'] },
    { name: 'Company Internal Documents', items: ['Signed Offer Letter', 'Signed Appointment Letter', 'Employee Joining Form', 'Employee Information Form', 'NDA / Confidentiality Agreement', 'Company Policy Acceptance', 'Code of Conduct Acceptance', 'Asset Handover Form', 'Training Records', 'Employee ID Card Copy'] }
  ];
  var STATUSES = ['Pending', 'Received', 'Verified', 'Rejected', 'Not Applicable'];
  function live(r) { return r.active !== false; }
  function fail(e) { HR.ui.toast(e.message || String(e), 'err'); }
  function safeUrl(value) {
    var s = String(value || '').trim();
    if (!s) return true;
    try { var u = new URL(s); return u.protocol === 'https:' || u.protocol === 'http:'; } catch (e) { return false; }
  }
  function manage(emp, refresh) {
    Promise.all([D.all(STORE), HR.lists.names('employeeDocs')]).then(function (res) {
      var saved = {};
      res[0].filter(function (x) { return x.empCode === emp.empCode; }).forEach(function (x) { saved[x.item] = x; });
      var items = [], custom = Object.keys(saved).filter(function (name) { return saved[name].customDocument; });
      GROUPS.forEach(function (g) { g.items.forEach(function (name) { items.push({ group: g.name, name: name, old: saved[name] }); }); });
      custom.forEach(function (name) { items.push({ group: 'Other / Custom Documents', name: name, old: saved[name] }); });
      (res[1] || []).forEach(function (name) {
        if (!items.some(function (x) { return x.name === name; }) && saved[name]) items.push({ group: 'Other / Custom Documents', name: name, old: saved[name] });
      });
      var controls = [];
      var body = h('div', { class: 'doc-link-manager' }, [
        h('p', { class: 'hint', text: 'Paste Google Drive sharing links. One document can have multiple links: put each link on a new line. HR can update verification status and remarks here.' }),
        h('div', { class: 'doc-employee-heading' }, [h('strong', { text: emp.name }), h('span', { class: 'muted', text: ' · ' + emp.empCode })])
      ]);
      var lastGroup = '';
      items.forEach(function (item) {
        if (item.group !== lastGroup) {
          lastGroup = item.group;
          body.appendChild(h('h3', { text: lastGroup, style: { margin: '18px 0 8px' } }));
        }
        var old = item.old || {}, urls = h('textarea', { rows: 2, placeholder: 'Paste Google Drive link(s), one per line', style: { width: '100%', minHeight: '58px' } });
        urls.value = (old.urls && old.urls.length ? old.urls : (old.url ? [old.url] : [])).join('\n');
        var status = h('select', { style: { minWidth: '140px' } }, STATUSES.map(function (s) { return h('option', { value: s, text: s }); }));
        status.value = old.verificationStatus || (old.done ? 'Received' : 'Pending');
        var remarks = h('input', { type: 'text', placeholder: 'HR remarks (optional)', value: old.remarks || '', style: { width: '100%' } });
        var required = h('input', { type: 'checkbox' }); required.checked = old.required !== undefined ? !!old.required : false;
        var row = h('div', { class: 'doc-link-row', style: { border: '1px solid var(--line, #d9deea)', borderRadius: '10px', padding: '12px', margin: '8px 0' } }, [
          h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', alignItems: 'center' } }, [
            h('strong', { text: item.name }),
            h('label', {}, [required, ' Mandatory'])
          ]),
          urls,
          h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(130px, 0.7fr) minmax(180px, 1.3fr)', gap: '8px', marginTop: '8px' } }, [status, remarks]),
          old.urls && old.urls.length ? h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px' } }, old.urls.map(function (link, i) { return h('a', { href: link, target: '_blank', rel: 'noopener noreferrer', class: 'btn', text: 'View link ' + (i + 1) }); })) : null
        ]);
        body.appendChild(row);
        controls.push({ name: item.name, old: old, urls: urls, status: status, remarks: remarks, required: required, custom: !!old.customDocument });
      });
      HR.ui.dialog({
        title: 'Employee documents: ' + emp.name, size: 'lg', body: body,
        buttons: [
          { label: 'Add custom document', onClick: function () {
            HR.form.open({ title: 'Add custom document', fields: [{ key: 'name', label: 'Document name', required: true, maxLength: 120 }], values: {},
              onSave: function (v) {
                var name = String(v.name || '').trim();
                if (!name || controls.some(function (x) { return x.name.toLowerCase() === name.toLowerCase(); })) throw new Error('Enter a new document name.');
                var urls = h('textarea', { rows: 2, placeholder: 'Paste Google Drive link(s), one per line', style: { width: '100%', minHeight: '58px' } });
                var status = h('select', {}, STATUSES.map(function (s) { return h('option', { value: s, text: s }); }));
                var remarks = h('input', { type: 'text', placeholder: 'HR remarks (optional)', style: { width: '100%' } });
                var required = h('input', { type: 'checkbox' }); required.checked = false;
                body.appendChild(h('h3', { text: 'Other / Custom Documents' }));
                body.appendChild(h('div', { style: { border: '1px solid var(--line, #d9deea)', borderRadius: '10px', padding: '12px', margin: '8px 0' } }, [
                  h('strong', { text: name }), urls, h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(130px, 0.7fr) minmax(180px, 1.3fr)', gap: '8px', marginTop: '8px' } }, [status, remarks]),
                  h('label', {}, [required, ' Mandatory'])
                ]));
                controls.push({ name: name, old: {}, urls: urls, status: status, remarks: remarks, required: required, custom: true });
              }
            });
          } },
          { label: 'Cancel', onClick: function (api) { api.close(); } },
          { label: 'Save documents', kind: 'primary', onClick: function (api) {
            var invalid = controls.find(function (x) { return x.urls.value.split(/\r?\n/).some(function (u) { return !safeUrl(u); }); });
            if (invalid) { HR.ui.toast('Please enter valid http(s) links for: ' + invalid.name, 'err'); return; }
            var recs = controls.map(function (x) {
              var links = x.urls.value.split(/\r?\n/).map(function (u) { return u.trim(); }).filter(Boolean);
              var rec = Object.assign({}, x.old, {
                empCode: emp.empCode, name: emp.name, kind: 'employeeDocs', item: x.name,
                urls: links, url: links[0] || '', done: links.length > 0 || x.status.value === 'Verified',
                date: links.length ? (x.old.date || U.today()) : '',
                verificationStatus: x.status.value, remarks: x.remarks.value.trim(), required: x.required.checked,
                customDocument: x.custom || !!x.old.customDocument, active: true
              });
              if (x.old.id !== undefined) rec.id = x.old.id;
              return rec;
            });
            D.saveMany(STORE, recs, { merge: true, reason: 'Employee document links updated', label: function (x) { return x.empCode + ' ' + x.item; } })
              .then(function () { api.close(); HR.ui.toast('Employee document links saved.'); if (refresh) refresh(); }).catch(fail);
          } }
        ]
      });
    }).catch(fail);
  }
  function screen(container) {
    container.innerHTML = '';
    container.appendChild(h('p', { class: 'hint', text: 'Manage Google Drive document links, verification status and HR remarks for each employee. Links are saved in the HRMS employee document register and sync with the configured cloud database.' }));
    D.all('employees').then(function (all) {
      HR.table.create({
        container: container, title: 'Employee Document Register', rows: all.filter(live).sort(function (a, b) { return U.collator.compare(a.empCode || '', b.empCode || ''); }),
        statusFilter: false, pageSize: 50, exportName: 'employee_document_register',
        searchFields: ['empCode', 'name', 'department'],
        filters: [{ key: 'department', label: 'Department', options: 'auto' }],
        columns: [{ key: 'empCode', label: 'Employee ID' }, { key: 'name', label: 'Employee Name' }, { key: 'department', label: 'Department' }, { key: 'designation', label: 'Designation' }],
        actions: [{ label: 'Manage Documents', onClick: function (emp) { manage(emp, function () {}); } }]
      });
    }).catch(fail);
  }
  HR.registerModule({
    id: 'employee_documents', name: 'Employee Documents', menuGroup: 'Employees', order: 165,
    menu: [{ screen: 'register', label: 'Employee Documents', icon: '📁' }],
    screens: { register: { title: 'Employee Documents', render: screen } }
  });
})();