/* Core: small UI parts - toast, badge, dialog, confirm, alert. */
(function () {
  'use strict';
  var h = HR.h, UI = HR.ui = {};
  var stack = [];

  UI.toast = function (msg, kind) {
    var box = document.getElementById('toasts');
    if (!box) return;
    var t = h('div', { class: 'toast ' + (kind || ''), text: msg, onClick: function () { t.remove(); } });
    box.appendChild(t);
    setTimeout(function () { t.remove(); }, kind === 'err' ? 8000 : 4000);
  };

  /* kind: 'ok' | 'off' | '' */
  UI.badge = function (text, kind) { return h('span', { class: 'badge ' + (kind || ''), text: text }); };

  /* True when the Settings say a reason must be typed. */
  UI.reasonRequired = function () { return HR.settings.get('core.requireReason') !== false; };

  /* o: {title, body (Node or text), size:'lg', persistent, onClose,
         buttons:[{id, label, kind:'primary|danger', onClick(api, button)}]}
     A button without onClick just closes. api: {el, body, close(), setTitle(t), <id>: button}. */
  UI.dialog = function (o) {
    var prev = document.activeElement, closed = false, api = {};
    var overlay = h('div', { class: 'dlg-overlay' });
    var titleEl = h('h3', { text: o.title || '' });
    var bodyEl = h('div', { class: 'dlg-body' }, [typeof o.body === 'string' ? h('p', { text: o.body }) : o.body]);
    var foot = h('div', { class: 'dlg-foot' });
    var dlg = h('div', { class: 'dlg ' + (o.size || ''), role: 'dialog', 'aria-modal': 'true' }, [
      h('div', { class: 'dlg-head' }, [titleEl, h('button', { type: 'button', class: 'btn-x', text: '\u00D7', 'aria-label': 'Close', onClick: function () { api.close(); } })]),
      bodyEl, foot
    ]);
    overlay.appendChild(dlg);

    api.el = overlay; api.body = bodyEl; api.persistent = !!o.persistent;
    api.setTitle = function (t) { titleEl.textContent = t; };
    api.close = function () {
      if (closed) return;
      closed = true;
      stack.splice(stack.indexOf(api), 1);
      overlay.remove();
      if (prev && prev.focus) try { prev.focus(); } catch (e) { /* ignore */ }
      if (o.onClose) o.onClose();
    };
    (o.buttons || []).forEach(function (b) {
      var btn = h('button', {
        type: 'button', class: 'btn ' + (b.kind || ''), text: b.label,
        onClick: function () { if (b.onClick) b.onClick(api, btn); else api.close(); }
      });
      if (b.id) api[b.id] = btn;
      foot.appendChild(btn);
    });
    overlay.addEventListener('mousedown', function (e) { if (e.target === overlay && !o.persistent) api.close(); });

    document.body.appendChild(overlay);
    stack.push(api);
    var first = bodyEl.querySelector('input:not([type=file]), select, textarea') || foot.querySelector('button:last-child');
    if (first) setTimeout(function () { try { first.focus(); } catch (e) { /* ignore */ } }, 30);
    return api;
  };

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !stack.length) return;
    var top = stack[stack.length - 1];
    if (!top.persistent) top.close();
  });

  /* o: {title, message, confirmLabel, cancelLabel, danger, askReason}
     Resolves {ok:true, reason} or {ok:false}. With askReason, a reason is required if Settings say so. */
  UI.confirm = function (o) {
    return new Promise(function (resolve) {
      var done = false, reasonIn = null, need = UI.reasonRequired();
      function fin(r) { if (!done) { done = true; resolve(r); } }
      var err = h('div', { class: 'form-err' });
      var body = h('div', {}, [h('p', { text: o.message || '' })]);
      if (o.askReason) {
        reasonIn = h('textarea', { class: 'inp', rows: 2 });
        body.appendChild(h('div', { class: 'fld reason' }, [
          h('label', { class: 'lbl' }, ['Reason', need ? h('span', { class: 'req', text: ' *' }) : null]), reasonIn
        ]));
      }
      body.appendChild(err);
      UI.dialog({
        title: o.title || 'Please confirm', body: body, persistent: true, onClose: function () { fin({ ok: false }); },
        buttons: [
          { label: o.cancelLabel || 'Cancel' },
          { label: o.confirmLabel || 'OK', kind: o.danger ? 'danger' : 'primary', onClick: function (api) {
            var reason = reasonIn ? reasonIn.value.trim() : '';
            if (o.askReason && need && !reason) { err.textContent = 'Please enter a reason.'; reasonIn.focus(); return; }
            fin({ ok: true, reason: reason });
            api.close();
          } }
        ]
      });
    });
  };

  /* Simple message box. Resolves when closed. */
  UI.alert = function (title, message) {
    return new Promise(function (resolve) {
      UI.dialog({ title: title, body: message, onClose: resolve, buttons: [{ label: 'OK', kind: 'primary' }] });
    });
  };
})();
