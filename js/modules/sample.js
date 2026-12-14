/* Sample module: shows how a module plugs into the core. Copy this file to start a new module.
   To remove it: delete this file and its <script> line in index.html (saved records stay in the
   browser database, harmlessly). */
(function () {
  'use strict';

  HR.registerModule({
    id: 'sample',
    name: 'Sample Module',
    menuGroup: 'Sample',
    order: 900,

    stores: [{ name: 'sample_people', indexes: [{ name: 'name' }] }],

    settings: [
      { key: 'sample.greeting', label: 'Greeting text on Home', group: 'Sample Module', type: 'text', default: 'Sample module is working.', maxLength: 80 },
      { key: 'sample.maxSalary', label: 'Maximum salary allowed', group: 'Sample Module', type: 'money', default: '', statutory: true, hint: 'Example of a blank limit that must be confirmed.' }
    ],

    menu: [{ screen: 'people', label: 'Sample People', icon: '👥' }],

    screens: {
      people: HR.crud.screen({
        store: 'sample_people', title: 'Sample People', singular: 'person', exportName: 'Sample_People',
        keyField: 'name', searchFields: ['notes'], defaultSort: { key: 'name', dir: 'asc' },
        columns: [
          { key: 'name', label: 'Name' },
          { key: 'phone', label: 'Phone' },
          { key: 'department', label: 'Department' },
          { key: 'group', label: 'Group' },
          { key: 'joinDate', label: 'Joined', type: 'date' },
          { key: 'salary', label: 'Salary', type: 'money', align: 'right' }
        ],
        filters: [{ key: 'department', label: 'Department', options: 'auto' }, { key: 'group', label: 'Group', options: 'auto' }],
        fields: [
          { key: 'name', label: 'Name', required: true, maxLength: 80, unique: true, hint: 'Gujarati and Hindi names are fine.' },
          { key: 'phone', label: 'Phone', type: 'phone' },
          { key: 'department', label: 'Department', type: 'select', options: HR.lists.optionsFn('departments') },
          { key: 'group', label: 'Employee group', type: 'select', options: HR.lists.optionsFn('groups') },
          { key: 'joinDate', label: 'Joining date', type: 'date', max: 'today' },
          { key: 'salary', label: 'Monthly salary', type: 'money', validate: function (v) {
            var lim = HR.settings.get('sample.maxSalary');
            return lim !== '' && lim != null && v > lim ? 'Salary is above the limit set in Settings.' : null;
          } },
          { key: 'notes', label: 'Notes', type: 'textarea', span: 2, maxLength: 500 }
        ]
      })
    },

    homeWidgets: [{
      title: 'Sample People',
      render: function (el) {
        return HR.data.all('sample_people').then(function (rows) {
          var n = rows.filter(function (r) { return r.active !== false; }).length;
          el.textContent = n + ' active records. ' + HR.settings.get('sample.greeting');
        });
      }
    }]
  });
})();
