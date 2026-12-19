/* Core: forms. One field list drives the Add/Edit form, the View screen, Excel import checks and Settings.
   Field: {key, label, type:'text|textarea|number|money|date|time|select|checkbox|phone|email|image',
           required, maxLength, min, max ('today' allowed for dates), options (array | fn -> promise),
           hint, note, span:2, unique, validate(value, allValues) -> error text | null,
           import:false, example, aliases:[]}
   Dates are typed and shown as DD-MM-YYYY and stored as YYYY-MM-DD. Money is stored as a number. */
(function () {
  'use strict';
  var h = HR.h, U = HR.util, F = HR.form = {}, idSeq = 0;

  /* ['A','B'] or [{value,label}] -> [{value,label}] (both as text) */
  F.normOptions = function (list) {
    return (list || []).map(function (o) {
      return o && typeof o === 'object'
        ? { value: String(o.value), label: o.label != null ? String(o.label) : String(o.value) }
        : { value: String(o), label: String(o) };
    });
  };

  /* Resolves select options (arrays or functions) so the fields can be used synchronously. */
  F.prepare = function (fields) {
    return Promise.all(fields.map(function (f) {
      if (f.type !== 'select') return f;
      return Promise.resolve(typeof f.options === 'function' ? f.options() : f.options).then(function (l) {
        return Object.assign({}, f, { options: F.normOptions(l) });
      });
    }));
  };

  function bound(v) { return v === 'today' ? U.today() : v; }
  function truthy(v) { return v === true || /^(1|true|yes|y|haan|ha|\u0AB9\u0abe)$/i.test(String(v == null ? '' : v).trim()); }

  /* Checks one raw value (typed text, Excel cell...). Returns {value} or {error}. Blank is allowed unless required. */
  F.validateValue = function (f, raw) {
    var t = f.type || 'text', L = f.label, s, n, p, iso, mx, mn;
    if (t === 'checkbox') return { value: truthy(raw) };
    s = raw == null ? '' : String(raw).trim();
    if (s === '') return f.required ? { error: L + ' is required.' } : { value: '' };
    switch (t) {
      case 'phone':
        p = s.replace(/[\s\-().]/g, '');
        return /^\+?\d{7,15}$/.test(p) ? { value: p } : { error: L + ' must have 7 to 15 digits.' };
      case 'email':
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? { value: s } : { error: L + ' is not a valid email address.' };
      case 'number': case 'money':
        n = U.parseNumber(s);
        if (isNaN(n)) return { error: L + ' must be a number.' };
        mn = f.min !== undefined ? f.min : (t === 'money' ? 0 : undefined);
        if (mn !== undefined && n < mn) return { error: L + ' cannot be less than ' + mn + '.' };
        if (f.max !== undefined && n > f.max) return { error: L + ' cannot be more than ' + f.max + '.' };
        return { value: t === 'money' ? Math.round(n * 100) / 100 : n };
      case 'date':
        iso = U.parseDate(s);
        if (!iso) return { error: L + ' must be a date like DD-MM-YYYY.' };
        mx = bound(f.max); mn = bound(f.min);
        if (mx && iso > mx) return { error: L + ' cannot be after ' + U.fmtDate(mx) + '.' };
        if (mn && iso < mn) return { error: L + ' cannot be before ' + U.fmtDate(mn) + '.' };
        return { value: iso };
      case 'time':
        p = /^(\d{1,2})[:.](\d{2})$/.exec(s);
        if (!p || +p[1] > 23 || +p[2] > 59) return { error: L + ' must be a time like 09:30 (24-hour).' };
        return { value: U.pad(p[1]) + ':' + p[2] };
      case 'select':
        if (!Array.isArray(f.options)) return { value: s };
        for (var i = 0; i < f.options.length; i++) {
          var o = f.options[i];
          if (o.value === s || U.norm(o.label) === U.norm(s) || U.norm(o.value) === U.norm(s)) return { value: o.value };
        }
        return { error: L + ': "' + s + '" is not in the list.' };
      case 'image': return { value: s };
      default:
        if (f.maxLength && s.length > f.maxLength) return { error: L + ' can have at most ' + f.maxLength + ' characters.' };
        return { value: s };
    }
  };

  /* Stored value -> text for lists, View and previews. */
  F.display = function (f, v) {
    var t = f.type || 'text';
    if (t === 'checkbox') return v ? 'Yes' : 'No';
    if (v == null || v === '') return '';
    if (t === 'date') return U.fmtDate(v);
    if (t === 'money') return U.fmtMoney(v);
    if (t === 'image') return '[picture]';
    if (t === 'select' && Array.isArray(f.options)) {
      for (var i = 0; i < f.options.length; i++) if (f.options[i].value === String(v)) return f.options[i].label;
    }
    return String(v);
  };

  function shrink(file, maxSide) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onerror = function () { reject(new Error('Could not read the picture.')); };
      fr.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('This file is not a picture.')); };
        img.onload = function () {
          var s = Math.min(1, maxSide / Math.max(img.width, img.height)), c = document.createElement('canvas'), png = file.type === 'image/png';
          c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s));
          var x = c.getContext('2d');
          if (!png) { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
          x.drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.85));
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  /* Builds the input for one field. Returns {el, get(), f, id}. */
  function control(f, val) {
    var t = f.type || 'text', id = 'f' + (++idSeq), el, inp, get, f2 = f;
    var attrs = { class: 'inp', id: id, maxlength: f.maxLength || null };
    if (t === 'textarea') {
      el = h('textarea', Object.assign({ rows: 3, value: val == null ? '' : val }, attrs));
      get = function () { return el.value; };
    } else if (t === 'select') {
      var opts = Array.isArray(f.options) ? f.options.slice() : [], cur = val == null ? '' : String(val);
      if (cur !== '' && !opts.some(function (o) { return o.value === cur; })) opts.push({ value: cur, label: cur });
      f2 = Object.assign({}, f, { options: opts });
      el = h('select', { class: 'inp', id: id }, [h('option', { value: '', text: '\u2014 select \u2014' })]
        .concat(opts.map(function (o) { return h('option', { value: o.value, text: o.label }); })));
      el.value = cur;
      get = function () { return el.value; };
    } else if (t === 'checkbox') {
      inp = h('input', { type: 'checkbox', id: id, checked: !!val });
      el = h('label', { class: 'chk' }, [inp, f.label]);
      get = function () { return inp.checked; };
    } else if (t === 'money') {
      inp = h('input', { type: 'text', class: 'inp', id: id, inputmode: 'decimal', value: val == null ? '' : String(val) });
      el = h('div', { class: 'money' }, [h('span', { text: '\u20B9' }), inp]);
      get = function () { return inp.value; };
    } else if (t === 'image') {
      var curImg = val || '', img = h('img', { class: 'img-prev', alt: '' });
      var file = h('input', { type: 'file', accept: 'image/*', class: 'inp', id: id });
      var rm = h('button', { type: 'button', class: 'btn sm', text: 'Remove picture', onClick: function () { curImg = ''; file.value = ''; show(); } });
      var show = function () {
        img.style.display = curImg ? '' : 'none'; rm.style.display = curImg ? '' : 'none';
        if (curImg) img.src = curImg; else img.removeAttribute('src');
      };
      file.addEventListener('change', function () {
        if (!file.files[0]) return;
        shrink(file.files[0], 400).then(function (d) { curImg = d; show(); }).catch(function (e) { HR.ui.toast(e.message, 'err'); });
      });
      el = h('div', { class: 'img-ctl' }, [img, file, rm]); show();
      get = function () { return curImg; };
    } else {
      var shown = t === 'date' ? U.fmtDate(val) : (val == null ? '' : String(val));
      var extra = t === 'date' ? { placeholder: 'DD-MM-YYYY' } : t === 'time' ? { placeholder: 'HH:MM' } : {};
      if (t === 'number') extra.inputmode = 'decimal';
      el = h('input', Object.assign({ type: t === 'phone' ? 'tel' : 'text', value: shown }, attrs, extra));
      get = function () { return el.value; };
    }
    return { el: el, get: get, f: f2, id: id };
  }

  /* Builds form HTML for PREPARED fields. Returns {el, collect(noReason), setError(key,msg), setFormError(msg),
     hasField(key), reasonValue(), setReasonError(msg)}. collect() -> {ok, vals, reason}. */
  F.build = function (fields, values, opts) {
    opts = opts || {}; values = values || {};
    var items = {}, errBox = h('div', { class: 'form-err' }), reasonIn = null, reasonErr = null;
    var grid = h('div', { class: 'form cols' + (opts.cols || 1) });
    fields.forEach(function (f) {
      var c = control(f, values[f.key]), err = h('div', { class: 'ferr' });
      if (f.section) grid.appendChild(h('h4', { class: 'form-section', text: f.section }));   /* optional heading that starts a group of fields */
      var wrap = h('div', { class: 'fld' + (f.span === 2 ? ' span2' : '') }, [
        f.type === 'checkbox' ? null : h('label', { class: 'lbl', for: c.id }, [f.label, f.required ? h('span', { class: 'req', text: ' *' }) : null]),
        c.el,
        f.hint ? h('div', { class: 'hint', text: f.hint }) : null,
        f.note ? h('div', { class: 'note', text: f.note }) : null,
        err
      ]);
      items[f.key] = { f: c.f, ctl: c, wrap: wrap, err: err };
      grid.appendChild(wrap);
    });
    var root = h('div', {}, [errBox, grid]);
    if (opts.askReason) {
      reasonIn = h('textarea', { class: 'inp', rows: 2 });
      reasonErr = h('div', { class: 'ferr' });
      root.appendChild(h('div', { class: 'fld reason' }, [
        h('label', { class: 'lbl' }, ['Reason for change', HR.ui.reasonRequired() ? h('span', { class: 'req', text: ' *' }) : null]), reasonIn, reasonErr
      ]));
    }
    function setError(key, msg) {
      var it = items[key];
      if (!it) return;
      it.err.textContent = msg || ''; it.wrap.classList.toggle('bad', !!msg);
    }
    function collect(noReason) {
      var vals = {}, ok = true, firstBad = null;
      fields.forEach(function (f) {
        var it = items[f.key], r = F.validateValue(it.f, it.ctl.get());
        vals[f.key] = r.error ? it.ctl.get() : r.value;
        it._err = r.error || null;
      });
      fields.forEach(function (f) {
        var it = items[f.key], v = vals[f.key];
        if (!it._err && it.f.validate && v !== '' && v !== undefined && v !== null) {
          try { it._err = it.f.validate(v, vals) || null; } catch (e) { it._err = e.message; }
        }
        setError(f.key, it._err);
        if (it._err) { ok = false; if (!firstBad) firstBad = it; }
      });
      var reason = reasonIn ? reasonIn.value.trim() : '';
      if (reasonIn) reasonErr.textContent = '';
      if (reasonIn && !noReason && HR.ui.reasonRequired() && !reason) {
        reasonErr.textContent = 'Please enter a reason.'; ok = false;
        if (!firstBad) reasonIn.focus();
      }
      if (firstBad) { var fe = firstBad.wrap.querySelector('input,select,textarea'); if (fe) fe.focus(); }
      return { ok: ok, vals: vals, reason: reason };
    }
    return {
      el: root, collect: collect, setError: setError,
      setFormError: function (m) { errBox.textContent = m || ''; },
      hasField: function (k) { return !!items[k]; },
      reasonValue: function () { return reasonIn ? reasonIn.value.trim() : ''; },
      setReasonError: function (m) { if (reasonErr) reasonErr.textContent = m || ''; if (m && reasonIn) reasonIn.focus(); }
    };
  };

  /* o: {title, fields, values, askReason, onSave(vals, reason) -> promise}. Closes when onSave succeeds;
     an error shows in the form (error.field marks that field). */
  F.open = function (o) {
    return F.prepare(o.fields).then(function (fields) {
      var big = fields.length > 5;
      var fb = F.build(fields, o.values, { cols: big ? 2 : 1, askReason: o.askReason });
      var dlg = HR.ui.dialog({
        title: o.title, size: big ? 'lg' : '', body: fb.el, persistent: true,
        buttons: [{ label: 'Cancel' }, { id: 'save', label: 'Save', kind: 'primary', onClick: save }]
      });
      function save(api, btn) {
        var r = fb.collect();
        if (!r.ok) return;
        btn.disabled = true; fb.setFormError('');
        Promise.resolve().then(function () { return o.onSave(r.vals, r.reason); })
          .then(function () { api.close(); })
          .catch(function (e) {
            btn.disabled = false;
            if (e && e.field && fb.hasField(e.field)) fb.setError(e.field, e.message);
            else fb.setFormError((e && e.message) || 'Could not save.');
          });
      }
      fb.el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'file') { e.preventDefault(); dlg.save.click(); }
      });
      return dlg;
    });
  };

  /* o: {title, fields, values, extra (Node or promise of Node), buttons:[{label, kind, onClick(api)}]} */
  F.view = function (o) {
    var dl = h('dl', { class: 'viewlist' }), v = o.values || {};
    o.fields.forEach(function (f) {
      var val = v[f.key], content;
      if (f.type === 'image') content = val ? h('img', { class: 'img-prev', src: val, alt: '' }) : '';
      else content = F.display(f, val);
      dl.appendChild(h('dt', { text: f.label }));
      dl.appendChild(h('dd', { class: f.type === 'textarea' ? 'pre' : '' }, [content]));
    });
    if (v.active !== undefined) { dl.appendChild(h('dt', { text: 'Status' })); dl.appendChild(h('dd', {}, [HR.ui.badge(v.active === false ? 'Inactive' : 'Active', v.active === false ? 'off' : 'ok')])); }
    if (v.updated_at) { dl.appendChild(h('dt', { text: 'Last updated' })); dl.appendChild(h('dd', { text: U.fmtDateTime(v.updated_at) })); }
    var body = h('div', {}, [dl]);
    if (o.extra) {
      var slot = h('div');
      body.appendChild(slot);
      Promise.resolve(o.extra).then(function (n) { if (n) slot.appendChild(n); }).catch(function () { /* history is optional */ });
    }
    var buttons = (o.buttons || []).map(function (b) { return { label: b.label, kind: b.kind, onClick: b.onClick }; });
    buttons.push({ label: 'Close' });
    return HR.ui.dialog({ title: o.title, size: 'lg', body: body, buttons: buttons });
  };
})();
