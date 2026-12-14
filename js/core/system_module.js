/* Core: the built-in "System" module - Settings, Audit Log, Backup & Restore. */
(function () {
  'use strict';
  var h = HR.h, U = HR.util;

  var auditScreen = {
    title: 'Audit Log',
    render: function (box) {
      box.appendChild(h('p', { class: 'hint', text: 'Every change is recorded here with the old value, new value and reason. Entries cannot be edited.' }));
      HR.table.create({
        container: box, title: 'Audit Log', exportName: 'Audit_Log', statusFilter: false,
        load: HR.audit.all, defaultSort: { key: 'ts', dir: 'desc' }, pageSize: 50,
        columns: [
          { key: 'ts', label: 'When', render: function (r) { return U.fmtDateTime(r.ts); }, value: function (r) { return r.ts; } },
          { key: 'action', label: 'Action' },
          { key: 'store', label: 'Area' },
          { key: 'label', label: 'Record' },
          { key: 'change', label: 'Change', render: function (r) { return HR.audit.describe(r); }, sortable: false },
          { key: 'reason', label: 'Reason' }
        ],
        filters: [{ key: 'action', label: 'Action', options: 'auto' }, { key: 'store', label: 'Area', options: 'auto' }],
        printOrientation: 'landscape'
      });
    }
  };

  HR.registerModule({
    id: 'system', name: 'System', menuGroup: 'System', order: 1000,
    menu: [
      { screen: 'settings', label: 'Settings', icon: '\u2699\uFE0F' },
      { screen: 'audit', label: 'Audit Log', icon: '\uD83D\uDCDC' },
      { screen: 'backup', label: 'Backup & Restore', icon: '\uD83D\uDCBE' }
    ],
    screens: { settings: HR.settingsUI.screen(), audit: auditScreen, backup: HR.backup.screen() }
  });
})();
