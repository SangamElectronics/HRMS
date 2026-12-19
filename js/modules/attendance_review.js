/* Review queue and module registration - Sangam HRMS (Phase 4)
   Load last of the attendance files (after attendance_correct, _night, _followup). */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance;
  var blank = A.blank;

  function punch(prefix, label) {
    function show(r) {
      var d = r[prefix + 'Date'], t = r[prefix + 'Time'];
      return !t ? '' : (d && d !== r.date ? U.fmtDate(d) + ' ' : '') + t;
    }
    return { key: prefix + 'Time', label: label, value: show, render: show };
  }
  function oneMissing(r) { return blank(r.inTime) !== blank(r.outTime); }

  function render(container) {
    container.innerHTML = '';
    A.statusChoices();
    var mode = 'review', T = null, selected = {}, bulkCount = null, bulkButton = null;
    var holder = h('div', {}, []);
    var sel = h('select', {}, [h('option', { value: 'review', text: 'Needs review' }),
      h('option', { value: 'corrected', text: 'Corrected by HR (Phase 4 corrections)' })]);
    sel.onchange = function () { mode = sel.value; build(); };

    function build() {
      selected = {};
      if (bulkCount) { bulkCount.textContent = '0 selected from filtered records'; }
      if (bulkButton) { bulkButton.disabled = true; bulkButton.textContent = 'Correct selected (0)'; }
      holder.innerHTML = 'Loading…';
      HR.data.all('attendance').then(function (all) {
        var rows = all.filter(function (r) {
          return r.active !== false && (mode === 'review' ? r.review === 'Yes' : !blank(r.correction));
        });
        holder.innerHTML = '';
        T = HR.table.create({
          container: holder, title: mode === 'review' ? 'Review queue' : 'Corrected records',
          columns: [
            { key: '_bulkSelect', label: 'Select', sortable: false, noSearch: true, noExport: true, noPrint: true,
              render: function (row) {
                var id = String(row.empCode || '') + '|' + String(row.date || '');
                var cb = h('input', { type: 'checkbox', checked: !!selected[id], 'aria-label': 'Select ' + row.empCode + ' ' + U.fmtDate(row.date) });
                cb.addEventListener('change', function () { selected[id] = cb.checked; updateBulkUI(); });
                return cb;
              } },
            { key: 'date', label: 'Date', type: 'date' }, { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' },
            { key: 'department', label: 'Department' }, { key: 'shift', label: 'Shift' },
            punch('in', 'IN'), punch('out', 'OUT'), { key: 'status', label: 'Status' }, { key: 'note', label: 'Note' },
            { key: 'approverNote', label: 'Approver note' }
          ],
          rows: rows, statusFilter: false, pageSize: 50, exportName: 'attendance_review',
          defaultSort: { key: 'date', dir: 'asc' },
          filters: [
            { key: 'dateText', label: 'Date', options: 'auto' }, { key: 'status', label: 'Status', options: 'auto' },
            { key: 'department', label: 'Department', options: 'auto' }, { key: 'shift', label: 'Shift', options: 'auto' }
          ],
          searchFields: ['empCode', 'name', 'status', 'note', 'approverNote'],
          actions: [
            { label: 'Correct', onClick: function (row) { A.openCorrection([row], build); } },
            { label: 'Slip', show: oneMissing, onClick: function (row) { A.printSlips([row]); } }
          ]
        });
      }).catch(function (e) { holder.innerHTML = ''; HR.ui.toast('Could not load: ' + e.message, 'err'); });
    }

    function shown() { return T ? T.getFiltered() : []; }

    function selectedShown() {
      return shown().filter(function (r) { return !!selected[String(r.empCode || '') + '|' + String(r.date || '')]; });
    }

    function updateBulkUI() {
      var n = selectedShown().length;
      if (bulkCount) { bulkCount.textContent = n + ' selected from filtered records'; }
      if (bulkButton) { bulkButton.disabled = n === 0; bulkButton.textContent = 'Correct selected (' + n + ')'; }
      if (T) { T.draw(); }
    }

    function selectFiltered(checked) {
      shown().forEach(function (r) {
        selected[String(r.empCode || '') + '|' + String(r.date || '')] = checked;
      });
      updateBulkUI();
    }

    bulkCount = h('span', { class: 'muted', text: '0 selected from filtered records' });
    bulkButton = h('button', { class: 'btn primary', type: 'button', text: 'Correct selected (0)', disabled: true,
      onClick: function () {
        var rows = selectedShown();
        if (!rows.length) { HR.ui.toast('Select at least one record first.', 'warn'); return; }
        A.openCorrection(rows, build);
      } });

    container.appendChild(h('div', {}, [
      h('p', { text: 'Use the filters and search to narrow the list, then apply one action to every record shown. ' +
        'Corrected records are kept when a new report is uploaded. Every correction needs an approver note and is written to the audit log.' }),
      h('p', {}, ['Show: ', sel, ' ',
        h('button', { class: 'btn', text: 'Correct all filtered records', onClick: function () {
          var rows = shown();
          if (!rows.length) { HR.ui.toast('No records are shown.', 'warn'); return; }
          A.openCorrection(rows, build);
        } }), ' ',
        h('button', { class: 'btn', text: 'Select all filtered', onClick: function () { selectFiltered(true); } }), ' ',
        h('button', { class: 'btn', text: 'Clear selection', onClick: function () { selected = {}; updateBulkUI(); } }), ' ',
        bulkButton, ' ', bulkCount, ' ',
        h('button', { class: 'btn', text: 'Print missed-punch slips for shown records', onClick: function () {
          A.printSlips(shown().filter(oneMissing));
        } })]),
      holder
    ]));
    build();
  }

  var settings = [
    { key: 'attendance.nightCloseHours', label: 'Night shift: closing punch within (hours of shift end)', group: 'Attendance',
      type: 'number', default: 6, min: 1, max: 12, hint: 'A next-morning punch this close to the shift end closes the previous night.' },
    { key: 'attendance.correctionStatuses', label: 'Statuses offered in review', group: 'Attendance', type: 'text',
      default: 'LEAVE-CL,LEAVE-SL,LEAVE-PL,LEAVE-UNPAID,ABSENT,WEEKLY_OFF,HOLIDAY',
      hint: 'Separated by commas. The leave phase will use the LEAVE-... names.' },
    { key: 'attendance.slipTitle', label: 'Missed-punch slip title', group: 'Attendance', type: 'text',
      default: 'Missed punch slip', maxLength: 60 },
    { key: 'attendance.slipText', label: 'Missed-punch slip declaration', group: 'Attendance', type: 'textarea', maxLength: 400,
      default: 'I confirm that I was at work on this date and could not punch my {punch}. The details above are true.',
      hint: '{punch} becomes IN, OUT or IN and OUT.' }
  ].concat(A.followupSettings);

  HR.registerModule({
    id: 'attendance_review', name: 'Review & corrections', menuGroup: 'Attendance', order: 195,
    stores: [],
    settings: settings,
    menu: [
      { screen: 'queue', label: 'Review queue', icon: '✅' },
      { screen: 'nightclose', label: 'Night shift close', icon: '🌙' },
      { screen: 'followup', label: 'Follow-up messages', icon: '💬' }
    ],
    screens: {
      queue: { title: 'Review queue', render: render },
      nightclose: A.nightScreen,
      followup: A.followupScreen
    }
  });
})();
