// ─── TOAST ──────────────────────────────────────────────────────────
function toast(msg, kind = 'ok', ms = 2800) {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  el.setAttribute('role', kind === 'err' ? 'alert' : 'status');
  for (const old of root.querySelectorAll('.toast')) {
    if (old.textContent === String(msg) || (kind === 'ok' && old.classList.contains('ok'))) old.remove();
  }
  root.appendChild(el);
  if (kind === 'err') ms = Math.max(ms, 5500);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 180);
  }, ms);
}

// ─── MODAL / FORM ───────────────────────────────────────────────────
function modal({ title, body, footer, wide, onClose }) {
  const root = document.getElementById('modal-root');
  const opener = document.activeElement;
  root.innerHTML = `
    <div class="modal-overlay">
      <div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="modal-heading" tabindex="-1">
        <div class="modal-hd">
          <div id="modal-heading" class="modal-title">${escapeHtml(title || '')}</div>
          <button class="modal-close" id="m-close" aria-label="Zamknij okno">×</button>
        </div>
        <div class="modal-body">${body || ''}</div>
        ${footer ? `<div class="modal-ft">${footer}</div>` : ''}
      </div>
    </div>`;
  hydrateInlineStyles(root);
  bindLegacyClickActions(root);
  const panel = root.querySelector('.modal');
  const close = () => {
    if (!panel.isConnected) return;
    root.replaceChildren();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    onClose?.();
  };
  const dismiss = () => {
    if (!panel.hasAttribute('aria-busy')) close();
  };
  panel.querySelector('#m-close').onclick = dismiss;
  panel.parentElement.addEventListener('click', (e) => {
    if (e.target === panel.parentElement) dismiss();
  });
  panel.onkeydown = (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      dismiss();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = [...panel.querySelectorAll('button,input,textarea,select,a[href],[tabindex]')].filter(
      (el) => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length,
    );
    const first = items[0],
      last = items.at(-1);
    if (!first) {
      event.preventDefault();
      panel.focus();
      return;
    }
    if (document.activeElement === panel || document.activeElement === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  };
  panel.focus({ preventScroll: true });
  return { close, root: panel };
}

function confirmDialog({ title = 'Potwierdź', message, danger, confirmLabel = title, onYes, onNo }) {
  const m = modal({
    title,
    body: `<div class="confirm-copy">${escapeHtml(message || '')}</div>`,
    footer: `
      <button class="tb-btn tb-ghost" id="cf-no">Anuluj</button>
      <button class="tb-btn ${danger ? 'tb-danger' : 'tb-primary'}" id="cf-yes">${escapeHtml(confirmLabel)}</button>`,
  });
  m.root.querySelector('#cf-no').focus({ preventScroll: true });
  m.root.querySelector('#cf-no').onclick = () => {
    m.close();
    if (onNo) onNo();
  };
  m.root.querySelector('#cf-yes').onclick = async () => {
    m.close();
    try {
      await onYes();
    } catch (e) {
      toast(e.message || 'Błąd', 'err');
    }
  };
}

function formError(error) {
  const messages = {
    invalid_period: 'Podaj rok i miesiąc w formacie RRRR-MM.',
    invalid_contract_date: 'Sprawdź daty umowy.',
    tenancy_dates_overlap: 'Poprzedni najem musi zakończyć się przed rozpoczęciem nowego.',
    contract_end_before_start: 'Data końcowa nie może być wcześniejsza niż początek umowy.',
    active_contract_exists_for_unit: 'Lokal ma już aktywną umowę w tym okresie.',
    active_contract_exists_for_tenant: 'Najemca ma już aktywną umowę w tym okresie.',
    active_tenant_exists_for_unit: 'Do lokalu jest już przypisany inny najemca.',
    correction_reason_required: 'Podaj uzasadnienie o długości od 3 do 1000 znaków.',
    validation_error: 'Sprawdź zaznaczone pola i spróbuj ponownie.',
    request_key_conflict: 'Sprawdź historię wpłat przed ponownym księgowaniem.',
    db_error: 'Nie udało się zapisać danych. Sprawdź, czy taki wpis już istnieje.',
  };
  if (error instanceof TypeError)
    return 'Nie udało się potwierdzić zapisu. Sprawdź połączenie i stan danych.';
  if (Object.hasOwn(messages, error.message)) return messages[error.message];
  return error.status
    ? 'Nie udało się zapisać danych. ' +
        (error.message.includes(' ') && !error.message.startsWith('HTTP ')
          ? error.message
          : 'Sprawdź dane i spróbuj ponownie.')
    : error.message || 'Błąd zapisu';
}

function formModal({ title, fields, initial = {}, onSubmit, wide, submitLabel = 'Zapisz', context }) {
  const html = `<form id="m-form" class="form-grid" novalidate>
    ${context ? `<div class="form-context"><div><strong>${escapeHtml(context.title)}</strong><small>${escapeHtml(context.detail)}</small></div><div><small>${escapeHtml(context.label)}</small><strong>${escapeHtml(context.value)}</strong></div></div>` : ''}
    ${fields.map((f) => fieldHtml(f, initial || {})).join('')}
    <div class="form-feedback" role="alert" tabindex="-1" hidden></div></form>`;
  const m = modal({
    title,
    body: html,
    wide,
    footer: `
      <button class="tb-btn tb-ghost" id="m-cancel">Anuluj</button>
      <button class="tb-btn tb-primary" type="submit" form="m-form" id="m-submit">${escapeHtml(submitLabel)}</button>`,
  });
  m.root.querySelector('#m-cancel').onclick = m.close;
  const form = m.root.querySelector('#m-form');
  const feedback = form.querySelector('.form-feedback');
  const submit = m.root.querySelector('#m-submit');
  const controls = [...m.root.querySelectorAll('#m-close,#m-cancel,#m-submit')];
  const inputs = fields.map((field, i) => {
    const el = form.elements.namedItem(field.name);
    el.id = 'edit-field-' + i;
    const row = el.closest('.form-row'),
      label = row.querySelector('label'),
      hint = row.querySelector('.hint');
    label.htmlFor = el.id;
    el.required = !!field.required;
    if (field.required) label.classList.add('required-label');
    if (field.readonly) el.readOnly = true;
    if (field.type === 'number') {
      el.inputMode = field.step ? 'decimal' : 'numeric';
      if (field.min != null) el.min = field.min;
      if (field.max != null) el.max = field.max;
      if (['pay_by_day', 'due_day'].includes(field.name)) {
        el.min = 1;
        el.max = 31;
      }
    }
    if (field.type === 'checkbox') row.classList.add('check-row');
    if (hint) {
      hint.id = el.id + '-hint';
      el.setAttribute('aria-describedby', hint.id);
    }
    const error = document.createElement('span');
    error.id = el.id + '-error';
    error.className = 'field-error';
    row.appendChild(error);
    el.addEventListener('input', () => {
      error.textContent = '';
      el.removeAttribute('aria-invalid');
      el.removeAttribute('aria-errormessage');
      feedback.hidden = true;
    });
    return el;
  });
  function invalid(el, message) {
    el.setAttribute('aria-invalid', 'true');
    el.setAttribute('aria-errormessage', el.id + '-error');
    form.querySelector('#' + el.id + '-error').textContent = message;
  }
  if (!matchMedia('(pointer: coarse)').matches)
    inputs.find((el) => !el.readOnly)?.focus({ preventScroll: true });
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    feedback.hidden = true;
    for (const el of inputs) {
      const state = el.validity;
      el.removeAttribute('aria-invalid');
      el.removeAttribute('aria-errormessage');
      form.querySelector('#' + el.id + '-error').textContent = '';
      if (state.badInput) invalid(el, 'Wpisz poprawną wartość.');
      else if (state.valueMissing || (el.required && !el.value.trim())) invalid(el, 'Uzupełnij to pole.');
      else if (state.rangeUnderflow) invalid(el, 'Wartość minimalna to ' + el.min.replace('.', ',') + '.');
      else if (state.rangeOverflow) invalid(el, 'Wartość maksymalna to ' + el.max + '.');
      else if (state.stepMismatch)
        invalid(
          el,
          el.step === '0.01' ? 'Wpisz maksymalnie dwie cyfry po przecinku.' : 'Wpisz liczbę całkowitą.',
        );
      else if (state.typeMismatch && el.type === 'email') invalid(el, 'Wpisz poprawny adres e-mail.');
      else if (!state.valid) invalid(el, 'Sprawdź format wartości.');
      else if (
        ['period', 'valid_from_period'].includes(el.name) &&
        el.value &&
        !/^\d{4}-(0[1-9]|1[0-2])$/.test(el.value)
      )
        invalid(el, 'Wpisz miesiąc w formacie RRRR-MM.');
    }
    const firstInvalid = form.querySelector('[aria-invalid="true"]');
    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }
    const obj = {};
    for (const f of fields) {
      const el = form.elements.namedItem(f.name);
      if (el.readOnly) continue;
      let v = el.type === 'checkbox' ? el.checked : el.value;
      if (f.type === 'number' && v !== '') v = Number(v);
      if (v === '') v = null;
      obj[f.name] = v;
    }
    controls.forEach((button) => (button.disabled = true));
    m.root.setAttribute('aria-busy', 'true');
    form.inert = true;
    m.root.focus({ preventScroll: true });
    submit.textContent = 'Zapisywanie…';
    try {
      await onSubmit(obj);
      m.close();
    } catch (e) {
      controls.forEach((button) => (button.disabled = false));
      m.root.removeAttribute('aria-busy');
      form.inert = false;
      submit.textContent = submitLabel;
      for (const issue of e.data?.issues || []) {
        const el = form.elements.namedItem(issue.path?.[0]);
        if (inputs.includes(el)) invalid(el, 'Sprawdź wartość tego pola.');
      }
      feedback.textContent = formError(e);
      feedback.hidden = false;
      (form.querySelector('[aria-invalid="true"]') || feedback).focus();
    }
  };
}

function fieldHtml(f, vals) {
  const v = vals[f.name] != null ? vals[f.name] : (f.default ?? '');
  const cls = `form-row${f.full ? ' full' : ''}`;
  let input;
  if (f.type === 'select') {
    input = `<select name="${f.name}">${(f.options || [])
      .map(
        (o) =>
          `<option value="${escapeHtml(o.value)}"${String(o.value) == String(v) ? ' selected' : ''}>${escapeHtml(o.label)}</option>`,
      )
      .join('')}</select>`;
  } else if (f.type === 'textarea') {
    input = `<textarea name="${f.name}" placeholder="${escapeHtml(f.placeholder || '')}">${escapeHtml(v)}</textarea>`;
  } else if (f.type === 'checkbox') {
    input = `<input type="checkbox" name="${f.name}" ${v ? 'checked' : ''}>`;
  } else {
    input = `<input type="${f.type || 'text'}" name="${f.name}" value="${escapeHtml(v)}" placeholder="${escapeHtml(f.placeholder || '')}"${f.step ? ` step="${f.step}"` : ''}${f.required ? ' required' : ''}${f.readonly ? ' readonly' : ''}>`;
  }
  return `<div class="${cls}"><label>${escapeHtml(f.label)}</label>${input}${f.hint ? `<div class="hint">${escapeHtml(f.hint)}</div>` : ''}</div>`;
}
