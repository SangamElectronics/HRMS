/* Shift master and holidays - Sangam HRMS (Phase 3) */
(function () {
  'use strict';

  var U = HR.util;
  var TYPES = ['HOLIDAY', 'WAIVE', 'HALF'];

  function mkErr(msg, field) { var e = new Error(msg); e.field = field; return e; }
  function blank(v) { return v === undefined || v === null || String(v).trim() === ''; }
  function yes(v) { return v === true || /^(yes|true|y|1)$/i.test(String(v || '')); }
  function mins(t) {
    var m = /^(\d{1,2}):(\d{2})/.exec(String(t || '').trim());
    return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null;
  }
  function hhmm(t, field) {
    var m = mins(t);
    if (m === null) { throw mkErr('Enter time as HH:MM (24 hour).', field); }
    return U.pad(Math.floor(m / 60)) + ':' + U.pad(m % 60);
  }

  var SHIFT_FIELDS = [
    { key: 'code', label: 'Shift ID', type: 'text', required: true, maxLength: 10, unique: true,
      aliases: ['Shift', 'ID'], example: 'GS', hint: 'Must match the Shift column of the attendance report.' },
    { key: 'label', label: 'Shift label', type: 'text', required: true, maxLength: 60, example: 'General shift' },
    { key: 'start', label: 'Start time', type: 'time', required: true, example: '08:00' },
    { key: 'end', label: 'End time', type: 'time', required: true, example: '18:30' },
    { key: 'breakMin', label: 'Break (minutes)', type: 'number', min: 0, max: 600,
      hint: 'Kept for reference. Work time is OUT minus IN.' },
    { key: 'fullMin', label: 'Full-day minimum (minutes)', type: 'number', required: true, min: 1, max: 1440 },
    { key: 'halfMin', label: 'Half-day minimum (minutes)', type: 'number', required: true, min: 1, max: 1440 },
    { key: 'lateGrace', label: 'Late grace (minutes)', type: 'number', min: 0, max: 240,
      hint: 'Blank = use the default in Settings.' },
    { key: 'earlyGrace', label: 'Early grace (minutes)', type: 'number', min: 0, max: 240,
      hint: 'Blank = use the default in Settings.' },
    { key: 'night', label: 'Night shift (ends next day)', type: 'checkbox' }
  ];

  var HOLIDAY_FIELDS = [
    { key: 'date', label: 'Date', type: 'date', required: true, unique: true, example: '26-01-2027' },
    { key: 'type', label: 'Type', type: 'select', required: true, options: TYPES,
      hint: 'HOLIDAY = day off. WAIVE = no late/early penalty. HALF = day ends early.' },
    { key: 'name', label: 'Name / reason', type: 'text', required: true, maxLength: 80 },
    { key: 'endTime', label: 'End time (HALF only)', type: 'time' },
    { key: 'remarks', label: 'Remarks', type: 'textarea', span: 2, maxLength: 300 }
  ];

  function shiftSave(rec) {
    rec.code = String(rec.code || '').trim().toUpperCase();
    rec.start = hhmm(rec.start, 'start');
    rec.end = hhmm(rec.end, 'end');
    rec.night = yes(rec.night);
    if (rec.start === rec.end) { throw mkErr('Start and end time cannot be the same.', 'end'); }
    if (!rec.night && mins(rec.end) < mins(rec.start)) {
      throw mkErr('End time is before start time. Tick "Night shift" if it ends next day.', 'night');
    }
    if (Number(rec.halfMin) > Number(rec.fullMin)) {
      throw mkErr('Half-day minimum cannot be more than full-day minimum.', 'halfMin');
    }
    return rec;
  }

  function holidaySave(rec) {
    rec.type = String(rec.type || '').trim().toUpperCase();
    if (TYPES.indexOf(rec.type) < 0) { throw mkErr('Type must be HOLIDAY, WAIVE or HALF.', 'type'); }
    if (rec.type === 'HALF') {
      if (blank(rec.endTime)) { throw mkErr('Enter the end time for a HALF day.', 'endTime'); }
      rec.endTime = hhmm(rec.endTime, 'endTime');
    } else {
      rec.endTime = '';
    }
    return rec;
  }

  HR.registerModule({
    id: 'shifts', name: 'Shifts & holidays', menuGroup: 'Attendance', order: 200,
    stores: [
      { name: 'shifts', indexes: [{ name: 'code' }] },
      { name: 'holidays', indexes: [{ name: 'date' }] }
    ],
    menu: [
      { screen: 'list', label: 'Shifts', icon: '🕗' },
      { screen: 'holidays', label: 'Holidays', icon: '🎉' }
    ],
    screens: {
      list: HR.crud.screen({
        store: 'shifts', title: 'Shifts', singular: 'shift', fields: SHIFT_FIELDS,
        columns: [
          { key: 'code', label: 'Shift ID' }, { key: 'label', label: 'Label' },
          { key: 'start', label: 'Start' }, { key: 'end', label: 'End' },
          { key: 'fullMin', label: 'Full day (min)', type: 'number' },
          { key: 'halfMin', label: 'Half day (min)', type: 'number' },
          { key: 'night', label: 'Night', type: 'bool' },
          { key: 'active', label: 'Status', type: 'active' }
        ],
        searchFields: ['code', 'label'], exportName: 'shifts', keyField: 'code',
        labelOf: function (r) { return r.code + ' - ' + r.label; }, beforeSave: shiftSave,
        note: 'After changing a shift, use Attendance > Upload report > Recalculate.'
      }),
      holidays: HR.crud.screen({
        store: 'holidays', title: 'Holidays', singular: 'holiday', fields: HOLIDAY_FIELDS,
        columns: [
          { key: 'date', label: 'Date', type: 'date' }, { key: 'type', label: 'Type' },
          { key: 'name', label: 'Name' }, { key: 'endTime', label: 'End time' },
          { key: 'active', label: 'Status', type: 'active' }
        ],
        filters: [{ key: 'type', label: 'Type', options: TYPES }],
        searchFields: ['name', 'type'], exportName: 'holidays', keyField: 'date',
        labelOf: function (r) { return U.fmtDate(r.date) + ' ' + r.name; }, beforeSave: holidaySave
      })
    }
  });
})();
