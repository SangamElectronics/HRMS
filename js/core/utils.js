/* Core: shared helpers. Creates the global HR object, so this file must load first.
   HR.h(tag, attrs, children) builds DOM. HR.util has small helpers (dates, money, text). */
window.HR = window.HR || {};
(function () {
  'use strict';
  var U = HR.util = {};
  var BOOL = { disabled: 1, selected: 1, checked: 1, hidden: 1, readOnly: 1, multiple: 1, required: 1 };

  function append(el, k) {
    if (k == null || k === false) return;
    if (Array.isArray(k)) { k.forEach(function (x) { append(el, x); }); return; }
    el.appendChild(k.nodeType ? k : document.createTextNode(String(k)));
  }

  /* h('div', {class:'x', text:'Hi', onClick: fn, style:{..}, value:'..'}, [children]) */
  HR.h = function (tag, attrs, kids) {
    var el = document.createElement(tag), later = null;
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (k === 'class') { if (v) el.className = v; }
      else if (k === 'text') el.textContent = v == null ? '' : String(v);
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'style') { if (v && typeof v === 'object') Object.assign(el.style, v); else if (v) el.setAttribute('style', v); }
      else if (/^on[A-Z]/.test(k)) el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value') later = v;
      else if (BOOL[k]) el[k] = !!v;
      else if (v != null && v !== false) el.setAttribute(k, v === true ? '' : v);
    });
    append(el, kids);
    if (later != null) el.value = later;
    return el;
  };

  U.pad = function (n) { n = String(n); return n.length < 2 ? '0' + n : n; };

  /* Lower-case, trimmed, NFC text for comparing and searching (works for Gujarati/Hindi). */
  U.norm = function (s) { return String(s == null ? '' : s).normalize('NFC').toLowerCase().trim(); };
  U.collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  U.cap = function (s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); };

  U.debounce = function (fn, ms) {
    var t = null;
    return function () {
      var a = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, a); }, ms);
    };
  };

  /* Today as YYYY-MM-DD (local time). */
  U.today = function () {
    var d = new Date();
    return d.getFullYear() + '-' + U.pad(d.getMonth() + 1) + '-' + U.pad(d.getDate());
  };

  /* Text -> 'YYYY-MM-DD' or null. Accepts DD-MM-YYYY, DD/MM/YYYY, DD.MM.YYYY, YYYY-MM-DD. */
  U.parseDate = function (s) {
    var m, y, mo, d;
    if (s instanceof Date) { if (isNaN(s)) return null; y = s.getFullYear(); mo = s.getMonth() + 1; d = s.getDate(); }
    else {
      s = String(s == null ? '' : s).trim();
      if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
      else if ((m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/.exec(s))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
      else return null;
    }
    var chk = new Date(y, mo - 1, d);
    if (chk.getFullYear() !== y || chk.getMonth() !== mo - 1 || chk.getDate() !== d) return null;
    return y + '-' + U.pad(mo) + '-' + U.pad(d);
  };

  /* 'YYYY-MM-DD' (or timestamp) -> 'DD-MM-YYYY'. */
  U.fmtDate = function (v) {
    if (v == null || v === '') return '';
    if (typeof v === 'number') { var dd = new Date(v); return U.pad(dd.getDate()) + '-' + U.pad(dd.getMonth() + 1) + '-' + dd.getFullYear(); }
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
    return m ? m[3] + '-' + m[2] + '-' + m[1] : String(v);
  };

  U.fmtDateTime = function (ts) {
    var d = new Date(ts);
    if (ts == null || isNaN(d)) return '';
    return U.fmtDate(ts) + ' ' + U.pad(d.getHours()) + ':' + U.pad(d.getMinutes());
  };

  /* Today as DD-MM-YYYY, used in file names. */
  U.stamp = function () { return U.fmtDate(Date.now()); };

  /* Number -> '₹ 1,23,456.00' (Indian grouping). Blank stays blank. */
  U.fmtMoney = function (v) {
    if (v == null || v === '' || isNaN(Number(v))) return '';
    return '\u20B9 ' + Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  /* Text or number -> number, or NaN. Allows commas, spaces and the rupee sign. */
  U.parseNumber = function (v) {
    if (typeof v === 'number') return isFinite(v) ? v : NaN;
    var s = String(v == null ? '' : v).replace(/[\u20B9,\s]/g, '');
    return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
  };

  /* Saves a Blob as a file in the Downloads folder. */
  U.download = function (blob, name) {
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 1000);
  };
})();
