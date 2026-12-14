/* Core: backup and restore. A backup is one .json file with every store (records, settings, audit log).
   Restore writes the records back by id. Records that are not in the file are kept (nothing is deleted). */
(function () {
  'use strict';
  var h = HR.h, U = HR.util, D = HR.db, S = HR.settings, B = HR.backup = {};
  var MARK = 'SangamHRMS';

  B.lastBackup = function () { return S.get('core.lastBackup') || null; };

  /* True if no backup yet, or the last one is older than the Settings reminder days. */
  B.isDue = function () {
    var t = B.lastBackup(), days = +S.get('core.backupReminderDays') || 7;
    return !t || (Date.now() - t) / 86400000 >= days;
  };

  /* Resolves the whole database as an object. */
  B.make = function () {
    var names = D.stores(), out = { app: MARK, format: 1, created: Date.now(), stores: {} };
    return Promise.all(names.map(function (n) { return D.getAll(n).then(function (rows) { out.stores[n] = rows; }); })).then(function () { return out; });
  };

  /* Downloads the backup file and remembers the time. */
  B.download = function () {
    return B.make().then(function (data) {
      U.download(new Blob([JSON.stringify(data)], { type: 'application/json' }), 'SangamHRMS_Backup_' + U.stamp() + '.json');
      return D.put('settings', { key: 'core.lastBackup', value: Date.now(), updated_at: Date.now() });
    }).then(S.load);
  };

  /* Checks a parsed file. Returns an error text or null. */
  B.check = function (data) {
    if (!data || data.app !== MARK || !data.stores || typeof data.stores !== 'object') return 'This is not a Sangam HRMS backup file.';
    return null;
  };

  /* Writes the records of a parsed backup. Resolves the number of records written. */
  B.restore = function (data, reason) {
    var err = B.check(data);
    if (err) return Promise.reject(new Error(err));
    var known = D.stores(), names = Object.keys(data.stores).filter(function (n) { return known.indexOf(n) >= 0; }), total = 0;
    if (!names.length) return Promise.reject(new Error('The file has no data for this system.'));
    return D.transact(names, function (os) {
      names.forEach(function (n) { (data.stores[n] || []).forEach(function (r) { os(n).put(r); total++; }); });
    }).then(function () {
      return HR.audit.log({ action: 'restore', label: 'Backup restore', newValue: { records: total }, reason: reason });
    }).then(S.load).then(function () { return total; });
  };

  B.screen = function () {
    return {
      title: 'Backup & Restore',
      render: function (box) {
        var status = h('p');
        function paint() {
          var t = B.lastBackup();
          status.textContent = t ? 'Last backup: ' + U.fmtDateTime(t) + '.' : 'No backup has been taken yet.';
        }
        paint();
        box.appendChild(h('div', { class: 'card' }, [
          h('h4', { text: 'Take a backup' }),
          h('p', { class: 'hint', text: (HR.cloud && HR.cloud.enabled ? 'Data is saved to the cloud automatically. A backup file is an extra safety copy; keep one on a pen drive or cloud folder.' : 'Data lives only in this browser. Save a backup file to a pen drive or cloud folder regularly.') }),
          status,
          h('button', { type: 'button', class: 'btn primary', text: 'Download backup', onClick: function () {
            B.download().then(function () { paint(); HR.ui.toast('Backup saved to your Downloads folder.'); })
              .catch(function (e) { HR.ui.toast('Backup failed: ' + e.message, 'err'); });
          } })
        ]));

        var fileIn = h('input', { type: 'file', accept: '.json', class: 'inp' });
        fileIn.addEventListener('change', function () {
          var f = fileIn.files[0];
          if (!f) return;
          var fr = new FileReader();
          fr.onerror = function () { HR.ui.toast('Could not read the file.', 'err'); };
          fr.onload = function () {
            var data;
            try { data = JSON.parse(fr.result); } catch (e) { HR.ui.toast('This file is not a valid backup.', 'err'); return; }
            var bad = B.check(data);
            if (bad) { HR.ui.toast(bad, 'err'); return; }
            var count = 0;
            Object.keys(data.stores).forEach(function (n) { count += (data.stores[n] || []).length; });
            HR.ui.confirm({
              title: 'Restore this backup?', danger: true, askReason: true, confirmLabel: 'Restore',
              message: count + ' records from the backup made on ' + U.fmtDateTime(data.created) + ' will be written. ' +
                'Records with the same ID are replaced by the backup version. Other records are kept. Take a backup of the current data first.'
            }).then(function (r) {
              if (!r.ok) { fileIn.value = ''; return null; }
              return B.restore(data, r.reason).then(function (n) {
                HR.ui.toast(n + ' records restored. Reloading\u2026');
                setTimeout(function () { location.reload(); }, 1200);
              });
            }).catch(function (e) { HR.ui.toast('Restore failed: ' + e.message, 'err'); });
          };
          fr.readAsText(f);
        });
        box.appendChild(h('div', { class: 'card' }, [
          h('h4', { text: 'Restore from a backup file' }),
          h('p', { class: 'hint', text: 'Choose a .json file made by "Download backup". You will be asked to confirm before anything changes.' }),
          fileIn
        ]));
      }
    };
  };
})();
