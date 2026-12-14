/* Phase 15: training calendar, attendance and feedback. */
(function () {
  'use strict';
  var U = HR.util, D = HR.data, P = HR.p15, sessions = [];
  function err(e) { HR.ui.toast(e.message || String(e), 'err'); }
  function title(t) { return '#' + t.id + ' ' + t.title + ' (' + U.fmtDate(t.date) + ')'; }
  function people(id) { return D.all('training_people').then(function (a) { return P.live(a).filter(function (x) { return x.trainingId === id; }); }); }
  function plabel(r) { return 'Training ' + r.empCode + ' ' + r.name; }

  function addPeople(t, table) {
    Promise.all([P.employees(), people(t.id), HR.lists.names('departments')]).then(function (r) {
      var have = r[1].map(function (x) { return x.empCode; });
      HR.form.open({ title: 'Add people: ' + t.title, values: { dept: 'All departments' },
        fields: [{ key: 'dept', label: 'Department', type: 'select', required: true, options: ['All departments'].concat(r[2]) }],
        onSave: function (v) {
          var add = r[0].all.filter(function (e) {
            return e.active !== false && have.indexOf(e.empCode) < 0 && (v.dept === 'All departments' || e.department === v.dept);
          });
          return Promise.all(add.map(function (e) {
            return D.save('training_people', { trainingId: t.id, empCode: e.empCode, name: e.name, attended: 'Pending', rating: '', feedback: '' },
              { reason: 'Added to training', label: plabel });
          })).then(function () { HR.ui.toast(add.length + ' people added.'); table.reload(); });
        } });
    }).catch(err);
  }

  function mark(t, table) {
    if (t.date > U.today()) { HR.ui.toast('This training has not happened yet.', 'warn'); return; }
    people(t.id).then(function (list) {
      if (!list.length) { HR.ui.toast('Add people first.', 'warn'); return; }
      var values = {};
      var fields = list.map(function (p, i) {
        values['c' + i] = p.attended === 'Yes';
        return { key: 'c' + i, type: 'checkbox', label: p.empCode + ' - ' + p.name };
      });
      HR.form.open({ title: 'Attendance (tick = present): ' + t.title, fields: fields, values: values, onSave: function (v, reason) {
        return Promise.all(list.map(function (p, i) {
          var yes = v['c' + i] === true || v['c' + i] === 'Yes';
          return D.save('training_people', Object.assign({}, p, { attended: yes ? 'Yes' : 'No' }), { reason: reason || 'Attendance marked', label: plabel });
        })).then(function () { return D.save('trainings', Object.assign({}, t, { status: 'Done' }), { reason: 'Attendance marked', label: title }); })
          .then(function () { table.reload(); });
      } });
    }).catch(err);
  }

  var calendar = HR.crud.screen({
    store: 'trainings', title: 'Training calendar', singular: 'training', labelOf: title, importable: false, exportName: 'trainings',
    defaultSort: { key: 'date', dir: 'desc' }, searchFields: ['title', 'topic', 'trainer', 'venue'],
    columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'time', label: 'Time' }, { key: 'title', label: 'Title' },
      { key: 'topic', label: 'Topic' }, { key: 'trainer', label: 'Trainer' }, { key: 'venue', label: 'Venue' }, { key: 'status', label: 'Status' }],
    fields: [{ key: 'title', label: 'Title', type: 'text', required: true },
      { key: 'topic', label: 'Topic', type: 'select', options: HR.lists.optionsFn('trainingTopics') },
      { key: 'date', label: 'Date', type: 'date', required: true }, { key: 'time', label: 'Time', type: 'time' },
      { key: 'trainer', label: 'Trainer', type: 'text' }, { key: 'venue', label: 'Venue', type: 'text' },
      { key: 'status', label: 'Status', type: 'select', required: true, options: ['Planned', 'Done', 'Cancelled'] },
      { key: 'notes', label: 'Notes', type: 'textarea', span: 2 }],
    rowActions: [{ label: 'Add people', onClick: addPeople }, { label: 'Attendance', onClick: mark }]
  });

  var feedback = HR.crud.screen({
    store: 'training_people', title: 'Attendance and feedback', singular: 'entry', labelOf: plabel, importable: false, canAdd: false,
    exportName: 'training_attendance', searchFields: ['empCode', 'name', 'trainingName'],
    columns: [{ key: 'trainingName', label: 'Training' }, { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' },
      { key: 'attended', label: 'Attended' }, { key: 'rating', label: 'Rating (1-5)', type: 'number' }, { key: 'feedback', label: 'Feedback' }],
    fields: [{ key: 'attended', label: 'Attended', type: 'select', required: true, options: ['Pending', 'Yes', 'No'] },
      { key: 'rating', label: 'Employee rating (1-5)', type: 'number', min: 1, max: 5 },
      { key: 'feedback', label: 'Feedback', type: 'textarea', span: 2 }],
    load: function () {
      return Promise.all([D.all('training_people'), D.all('trainings')]).then(function (r) {
        sessions = {};
        r[1].forEach(function (t) { sessions[t.id] = title(t); });
        r[0].forEach(function (x) { x.trainingName = sessions[x.trainingId] || ''; });
        return r[0];
      });
    },
    beforeSave: function (rec) { delete rec.trainingName; return rec; }
  });

  HR.pendingSources.push(function () {
    return D.all('trainings').then(function (a) {
      var lim = P.limit();
      return P.live(a).filter(function (t) { return t.status === 'Planned' && t.date <= lim; }).map(function (t) {
        return { due: t.date, type: 'Training', text: t.title + (t.date < U.today() ? ' (mark attendance or cancel)' : ''), href: '#/training/calendar' };
      });
    });
  });

  HR.registerModule({
    id: 'training', name: 'Training', menuGroup: 'Training', order: 910,
    stores: [{ name: 'trainings' }, { name: 'training_people', indexes: [{ name: 'trainingId' }] }],
    lists: [{ key: 'trainingTopics', label: 'Training topics', singular: 'topic', seed: ['Induction', 'Safety', 'Quality', 'Technical', 'Soft skills'] }],
    menu: [{ screen: 'calendar', label: 'Calendar', icon: '🎓' }, { screen: 'feedback', label: 'Attendance and feedback', icon: '📝' }],
    screens: { calendar: calendar, feedback: feedback }
  });
})();
