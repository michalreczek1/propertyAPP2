// ═══════════════════════ PŁATNOŚCI ═══════════════════════
function paymentsTable(rows, withActions, inlineEdit = false) {
  if (!rows || !rows.length) return emptyState('Brak płatności w tym okresie.');
  return `
    <table class="t">
      <thead><tr>
        <th style="width:40px;text-align:center" title="Zaksięguj wpłatę">+</th>
        <th>Najemca</th><th>Lokal</th><th>Status</th><th>Termin</th>
        <th>Wpłata</th><th>Czynsz</th><th>Media</th><th>Kara</th><th>Razem bez kar</th>
        ${withActions ? '<th></th>' : ''}
      </tr></thead>
      <tbody>${rows.map((p) => paymentRow(p, withActions, inlineEdit)).join('')}</tbody>
      <tfoot><tr>
        <td colspan="${withActions ? 9 : 9}" style="font-size:13px">Suma</td>
        <td class="mono-e" style="font-size:13px">${fmtPLN(rows.reduce((s, r) => s + paymentExpectedTotal(r), 0))} zł</td>
        ${withActions ? '<td></td>' : ''}
      </tr></tfoot>
    </table>`;
}

function paymentExpectedTotal(p) {
  return (p.rent_amount || 0) + (p.media_amount || 0) + (p.other_amount || 0);
}

function paymentRow(p, withActions, inlineEdit = false) {
  const st = STATUS_CHIP[p.status] || STATUS_CHIP.pending;
  const total = paymentExpectedTotal(p);
  const lateBalance = Math.max(0, (p.late_fee_amount || 0) - (p.late_fee_paid || 0));
  const editable = (field, label, content) =>
    inlineEdit && !['status', 'paid_date', 'total_paid'].includes(field)
      ? `<span role="button" tabindex="0" class="dashboard-cell-edit" data-payment-edit="${p.id}" data-field="${field}" aria-label="Edytuj ${label}">${content}</span>`
      : content;
  return `
    <tr>
      <td style="text-align:center">
        <button type="button" class="icon-btn pay-chk" data-pay-id="${p.id}" title="Zaksięguj wpłatę" aria-label="Zaksięguj wpłatę">+</button>
      </td>
      <td>
        <div class="t-tenant">${avatar(p.tenant_name)}<div><div class="t-name${inlineEdit && p.tenant_id ? ' dashboard-cell-edit' : ''}" ${inlineEdit && p.tenant_id ? `role="button" tabindex="0" data-dashboard-tenant="${p.tenant_id}" aria-label="Edytuj najemcę"` : ''}>${escapeHtml(p.tenant_name || '—')}</div><div class="t-sub">${escapeHtml(p.property_name || '—')}</div></div></div>
      </td>
      <td class="mono${inlineEdit && p.unit_id ? ' dashboard-cell-edit' : ''}" ${inlineEdit && p.unit_id ? `role="button" tabindex="0" data-dashboard-unit="${p.unit_id}" aria-label="Edytuj lokal"` : ''}>${escapeHtml(p.unit_code || p.unit_name || '—')}</td>
      <td>${editable('status', 'status', `<span class="chip ${st.cls}"><svg viewBox="0 0 24 24">${st.icon}</svg>${st.label}</span>`)}${p.closed_at ? '<span class="hint"> · miesiąc zamknięty</span>' : ''}</td>
      <td class="mono">${editable('due_date', 'termin', fmtDateShort(p.due_date))}</td>
      <td class="mono${p.paid_date ? '-e' : ''}">${editable('paid_date', 'datę wpłaty', p.paid_date ? fmtDateShort(p.paid_date) : '—')}</td>
      <td class="mono">${editable('rent_amount', 'czynsz', fmtPLN(p.rent_amount) + ' zł')}</td>
      <td class="mono">${editable('media_amount', 'media', fmtPLN(p.media_amount) + ' zł')}</td>
      <td class="mono${lateBalance > 0 ? '-r' : p.late_fee_amount ? '-a' : ''}">${editable('late_fee_amount', 'karę', p.late_fee_amount ? fmtPLN(p.late_fee_amount) + ' zł' : '—')}</td>
      <td class="mono-e">${inlineEdit ? `<span role="button" tabindex="0" class="dashboard-cell-edit" data-payment-details="${p.id}" aria-label="Edytuj płatność">${fmtPLN(total)} zł</span>` : fmtPLN(total) + ' zł'}</td>
      ${
        withActions
          ? `<td><div style="display:flex;gap:4px">
        <button class="icon-btn" title="Edytuj" onclick="editPayment(${p.id})"><svg viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>
        <button class="icon-btn danger" title="Usuń" onclick="deletePayment(${p.id})"><svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/></svg></button>
      </div></td>`
          : ''
      }
    </tr>`;
}

function bindDashboardPaymentEdits(root, payments) {
  let cancelActive;
  let saving = false;
  root.querySelectorAll('[data-payment-edit]').forEach((button) => {
    button.onclick = () => {
      if (saving) return;
      if (cancelActive) cancelActive();
      const payment = payments.find((row) => row.id === Number(button.dataset.paymentEdit));
      const field = button.dataset.field;
      const editor = document.createElement('form');
      editor.className = 'dashboard-cell-form';
      const date = field.endsWith('_date');
      editor.innerHTML = `${
        field === 'status'
          ? `<select name="value">${Object.entries(STATUS_CHIP)
              .map(([value, status]) => `<option value="${value}">${status.label}</option>`)
              .join('')}</select>`
          : `<input name="value" type="${date ? 'date' : 'number'}" ${date ? '' : 'min="0" step="0.01" required'}>`
      }
        <div class="dashboard-cell-actions"><button class="tb-btn tb-primary" type="submit">Zapisz</button><button class="tb-btn tb-ghost" type="button">Anuluj</button></div>
        <div class="hint" role="status"></div>`;
      const input = editor.elements.value;
      input.setAttribute('aria-label', button.getAttribute('aria-label'));
      input.value = payment[field] ?? '';
      if (field === 'total_paid')
        editor.querySelector('[role="status"]').textContent =
          'Status zostanie dopasowany do wpłaconej kwoty.';
      button.hidden = true;
      button.after(editor);
      const cancel = () => {
        editor.remove();
        button.hidden = false;
        cancelActive = null;
        button.focus();
      };
      cancelActive = cancel;
      editor.querySelector('[type="button"]').onclick = cancel;
      editor.onkeydown = (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          cancel();
        }
      };
      editor.onsubmit = async (event) => {
        event.preventDefault();
        if (saving) return;
        if (!editor.reportValidity()) return;
        const body = {
          [field]: date ? input.value || null : field === 'status' ? input.value : Number(input.value),
        };
        if (field === 'due_date') body.due_day = input.value ? Number(input.value.slice(-2)) : null;
        if (field === 'total_paid') {
          body.status =
            body.total_paid > 0
              ? body.total_paid >= paymentExpectedTotal(payment)
                ? 'paid'
                : 'partial'
              : payment.due_date && payment.due_date < todayISO()
                ? 'overdue'
                : 'pending';
        }
        editor.querySelectorAll('button, input, select').forEach((el) => {
          el.disabled = true;
        });
        cancelActive = null;
        saving = true;
        try {
          await Api.put(`/payments/${payment.id}`, body);
          toast('Zapisano zmianę płatności');
          await render({ preserveScroll: true });
          root
            .querySelector(`[data-payment-edit="${payment.id}"][data-field="${field}"]`)
            ?.focus({ preventScroll: true });
        } catch (error) {
          saving = false;
          editor.querySelectorAll('button, input, select').forEach((el) => {
            el.disabled = false;
          });
          editor.querySelector('[role="status"]').textContent = error.message || 'Błąd zapisu';
          cancelActive = cancel;
        }
      };
      input.focus();
    };
  });
}

function bindPaymentChecks() {
  document.querySelectorAll('button.pay-chk').forEach((button) => {
    button.onclick = async () => {
      const id = Number(button.dataset.payId);
      if (button.dataset.loading) return;
      button.dataset.loading = 'true';
      let payment, entries;
      try {
        [payment, entries] = await Promise.all([
          Api.get('/payments/' + id),
          Api.get('/payments/' + id + '/entries'),
        ]);
      } catch {
        toast('Nie udało się pobrać danych wpłaty. Spróbuj ponownie.', 'err');
        return;
      } finally {
        delete button.dataset.loading;
      }
      if (!button.isConnected || document.querySelector('#modal-root .modal')) return;
      const requestKey = crypto.randomUUID();
      formModal({
        title: 'Zaksięguj wpłatę',
        submitLabel: 'Zaksięguj wpłatę',
        context: {
          title: payment.tenant_name || 'Bez przypisanego najemcy',
          detail: [payment.property_name, payment.unit_code || payment.unit_name, periodLabel(payment.period)]
            .filter(Boolean)
            .join(' · '),
          label: 'Do zapłaty bez kar',
          value: fmtPLN2(payment.balance) + ' zł',
        },
        fields: [
          {
            name: 'amount',
            label: 'Kwota wpłaty (zł)',
            min: 0.01,
            max: 100000000,
            type: 'number',
            step: '0.01',
            required: true,
          },
          { name: 'received_on', label: 'Data wpływu', type: 'date', required: true },
          {
            name: 'history',
            label: 'Historia wpłat',
            type: 'textarea',
            readonly: true,
            full: true,
            placeholder: 'Brak wcześniejszych wpłat.',
            hint: 'Nowa wpłata zostanie dopisana do historii.',
          },
        ],
        initial: {
          received_on: todayISO(),
          history: entries
            .map(
              (e) =>
                (e.received_on ? fmtDate(e.received_on) : 'Data nieznana') +
                ' · ' +
                fmtPLN2(e.amount) +
                ' zł',
            )
            .join('\n'),
        },
        onSubmit: async (body) => {
          await Api.post('/payments/' + id + '/receipts', {
            amount: body.amount,
            received_on: body.received_on,
            request_key: requestKey,
          });
          toast('Zaksięgowano wpłatę');
          await render({ preserveScroll: true });
        },
      });
    };
  });
}

function bindApproveMonth() {
  document.querySelectorAll('[data-approve-month]').forEach((btn) => {
    btn.onclick = () => {
      const period = btn.dataset.approveMonth;
      confirmDialog({
        title: 'Zamknij miesiąc',
        message: `Zamknąć rozliczenie za ${periodLabel(period)}? Salda i historia wpłat pozostaną zachowane. Możesz później zaksięgować spóźnioną wpłatę.`,
        onYes: async () => {
          const r = await Api.post('/payments/approve-month', { period });
          toast(`Zamknięto ${r.updated} pozycji`, 'ok');
          render();
        },
      });
    };
  });
}

async function doGenerateMonth() {
  const preview = await Api.post('/payments/preview-month', { period: State.period });
  confirmDialog({
    title: 'Generuj należności',
    message: `Utworzyć ${preview.created} należności na ${periodLabel(State.period)}? Kwoty za część miesiąca są proporcjonalne do liczby dni.\n\nBez umowy: ${preview.manual_decisions.length} pozycji do ręcznej decyzji (nie zostaną naliczone): ${preview.manual_decisions.map((item) => item.tenant_name || '—').join(', ') || '—'}\n\n${preview.items.map((item) => `${item.tenant_name || '—'} · umowa ${item.contract_id || 'brak'} · ${item.start_date || ''}–${item.end_date || ''} · ${fmtPLN(item.rent_amount + item.media_amount)} zł${item.amount_mismatch ? ' (zapisana kwota różni się od wyliczenia ' + fmtPLN(item.calculated_rent + item.calculated_media) + ' zł, wymaga sprawdzenia)' : item.exists ? ' (już istnieje)' : ''}`).join('\n\n')}`,
    onYes: async () => {
      const r = await Api.post('/payments/generate-month', { period: State.period });
      toast(
        `Wygenerowano: ${r.created} (pominięto ${r.skipped}), do ręcznej decyzji: ${r.manual_decisions.length}`,
        'ok',
      );
      render();
    },
  });
}

async function renderPayments(root) {
  const fromP = shiftPeriod(State.period, -11);
  const params = new URLSearchParams();
  if (State.paymentsFilter && State.paymentsFilter !== 'all') params.set('status', State.paymentsFilter);
  if (State.paymentsQ) params.set('q', State.paymentsQ);
  params.set('from_period', fromP);
  params.set('to_period', State.period);

  const nextP = shiftPeriod(State.period, +1);
  const [all, dash, upcoming] = await Promise.all([
    Api.get('/payments?' + params.toString()),
    Api.get(`/dashboard?period=${State.period}`),
    Api.get(`/payments?period=${nextP}`),
  ]);

  const overdue = all.filter((p) => p.status === 'overdue');
  const pending = all.filter((p) => p.period === State.period && !p.closed_at);
  const byPeriod = {};
  for (const p of all) (byPeriod[p.period] = byPeriod[p.period] || []).push(p);
  const periodsSorted = Object.keys(byPeriod).sort().reverse();

  const { revenue: r, tax: t, net_for_owner: owner } = dash;

  setTopbar(
    VIEW_TITLES.platnosci,
    `${periodLabel(State.period)} · ${all.length} płatności w okresie 12m`,
    `<button class="tb-btn tb-ghost" id="btn-gen"><svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>Generuj należności</button>
     <button class="tb-btn tb-ghost" id="btn-csv"><svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>CSV</button>
     <button class="tb-btn tb-primary" id="btn-add"><svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>Dodaj należność</button>`,
  );

  root.innerHTML = `
    <div class="kpi-strip">
      <div class="kpi-hero">
        <div class="kh-label">Wpłaty na należności miesiąca ${dash?.closure ? '· wersja ' + dash.closure.version : ''} <span class="live-dot"></span></div>
        <div class="kh-val">${fmtPLN(r.gross)}<span class="kh-unit">PLN</span></div>
        <div class="kh-delta">${deltaPill(r.delta_vs_prev)}</div>
      </div>
      <div class="kpi-sm">
        <div class="ks-icon ki-e"><svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg></div>
        <div class="ks-label">Opłacone</div>
        <div class="ks-val">${r.paid_units || 0}<span class="ks-unit">/ ${r.total_units || 0}</span></div>
        <div class="ks-delta delta-n">w okresie</div>
      </div>
      <div class="kpi-sm">
        <div class="ks-icon ki-r"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/></svg></div>
        <div class="ks-label">Zaległości · 12 mies.</div>
        <div class="ks-val">${overdue.length}<span class="ks-unit">szt.</span></div>
        ${chip(overdue.length === 0 ? 'chip-e' : 'chip-r', overdue.length === 0 ? 'bez zaległości' : `${fmtPLN(overdue.reduce((s, p) => s + paymentExpectedTotal(p) - (p.total_paid || 0), 0))} zł`)}
      </div>
      <div class="kpi-sm">
        <div class="ks-icon ki-v"><svg viewBox="0 0 24 24"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 1 0 0 7h5a3.5 3.5 0 1 1 0 7H6"/></svg></div>
        <div class="ks-label">Podatek do zapłaty</div>
        <div class="ks-val">${fmtPLN(t.podatek_suma || 0)}<span class="ks-unit">PLN</span></div>
        <div class="ks-delta delta-n">${escapeHtml(periodLabel(State.period))}</div>
      </div>
      <div class="kpi-sm">
        <div class="ks-icon ki-c"><svg viewBox="0 0 24 24"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/></svg></div>
        <div class="ks-label">Netto właściciel</div>
        <div class="ks-val">${fmtPLN(owner)}<span class="ks-unit">PLN</span></div>
        <div class="ks-delta delta-n">po kosztach i podatku</div>
      </div>
    </div>

    ${
      pending.length
        ? `
      <div class="alert-banner">
        <div class="ab-icon"><svg viewBox="0 0 24 24"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>
        <div class="ab-text">
          <div class="ab-title">${pending.length} pozycji w otwartym miesiącu — ${escapeHtml(periodLabel(State.period))}</div>
          <div class="ab-sub">Przycisk + księguje wpłatę. Zamknięcie miesiąca zachowuje bieżące salda.</div>
        </div>
        <button class="ab-action" data-approve-month="${State.period}">Zamknij miesiąc →</button>
      </div>`
        : ''
    }

    <div class="toolbar">
      <div class="search-box"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input id="pay-q" placeholder="Szukaj najemcy, lokalu…" value="${escapeHtml(State.paymentsQ || '')}"></div>
      <div class="fsep"></div>
      <div class="fgroup"><span class="flbl">Status:</span>
        ${['all', 'paid', 'pending', 'overdue', 'partial'].map((s) => `<button class="ftab ${(State.paymentsFilter || 'all') === s ? 'on' : ''}" data-pf="${s}">${s === 'all' ? 'Wszystkie' : STATUS_CHIP[s]?.label || s}</button>`).join('')}
      </div>
    </div>

    <div class="pay-grid">
      <div style="display:flex;flex-direction:column;gap:12px">
        ${
          periodsSorted.length === 0
            ? `<div class="gc">${emptyState('Brak płatności w wybranym zakresie.')}</div>`
            : periodsSorted
                .map((period) => {
                  const rows = byPeriod[period];
                  const sum = rows.reduce((a, r) => a + paymentExpectedTotal(r), 0);
                  const paidN = rows.filter((r) => r.status === 'paid').length;
                  const remN = rows.filter((p) => !p.closed_at).length;
                  const allPaid = paidN === rows.length;
                  return `<div class="gc">
              <div class="ch">
                <div><div class="ch-title">${escapeHtml(periodLabel(period))}</div>
                  <div class="ch-sub">${paidN}/${rows.length} opłaconych · suma ${fmtPLN(sum)} zł</div></div>
                <div style="display:flex;gap:8px;align-items:center">
                  <span class="chip ${allPaid ? 'chip-e' : 'chip-a'}">${allPaid ? 'Opłacone' : 'Do zapłaty'}</span>
                  ${remN > 0 ? `<button class="tb-btn tb-primary" data-approve-month="${period}" style="font-size:12px;padding:6px 12px">Zamknij miesiąc (${remN})</button>` : ''}
                </div>
              </div>
              <div style="overflow-x:auto">${paymentsTable(rows, true)}</div>
            </div>`;
                })
                .join('')
        }
      </div>

      <div style="display:flex;flex-direction:column;gap:12px">
        <div class="gc">
          <div class="ch"><div><div class="ch-title">Nadchodzące</div><div class="ch-sub">${escapeHtml(periodLabel(shiftPeriod(State.period, +1)))}</div></div></div>
          ${(() => {
            if (!upcoming.length)
              return `<div style="padding:18px">${emptyState('Brak harmonogramu na kolejny miesiąc.', 'Przejdź do następnego okresu i kliknij „Generuj należności".')}</div>`;
            return `<div class="upcoming-list">${upcoming
              .slice(0, 8)
              .map((p) => {
                const due = p.due_date ? new Date(p.due_date) : null;
                const day = due ? String(due.getDate()).padStart(2, '0') : '—';
                const mon = due ? PL_MONTHS_SHORT[due.getMonth()].toLowerCase() : '';
                const status = p.status === 'pending' ? 'amber' : 'cyan';
                return `<div class="up-item">
                <div class="up-date" style="background:var(--${status}-l)"><div class="up-day" style="color:var(--${status})">${day}</div><div class="up-mon" style="color:var(--${status})">${mon}</div></div>
                <div style="flex:1;min-width:0">
                  <div class="up-name">${escapeHtml(p.tenant_name || '—')} — ${escapeHtml(p.unit_code || p.unit_name || '')}</div>
                  <div class="up-detail">${p.status === 'pending' ? 'oczekuje potwierdzenia' : 'termin ' + fmtDateShort(p.due_date)}</div>
                </div>
                <div class="up-amount" style="color:var(--${status === 'amber' ? 'amber' : 'emerald'})">${fmtPLN(paymentExpectedTotal(p))} zł</div>
              </div>`;
              })
              .join('')}</div>`;
          })()}
        </div>

        <div class="gc">
          <div class="ch"><div><div class="ch-title">Podsumowanie</div><div class="ch-sub">${escapeHtml(periodLabel(State.period))}</div></div></div>
          <div style="padding:16px 20px">
            <div class="summary-row"><span class="lbl">Wpłaty na należności</span><span class="val" style="color:var(--emerald)">+ ${fmtPLN(r.gross)} zł</span></div>
            <div class="summary-row"><span class="lbl">Oczekiwane bez kar</span><span class="val" style="color:var(--text-muted)">${fmtPLN(r.expected || 0)} zł</span></div>
            ${r.late_fee_expected || r.late_fee_balance ? `<div class="summary-row"><span class="lbl">Kary naliczone / do rozliczenia</span><span class="val" style="color:var(--rose)">${fmtPLN(r.late_fee_expected || 0)} zł / ${fmtPLN(r.late_fee_balance || 0)} zł</span></div>` : ''}
            <div class="summary-row"><span class="lbl">Podatek</span><span class="val" style="color:var(--rose)">− ${fmtPLN(t.podatek_suma || 0)} zł</span></div>
            ${dash && dash.expenses ? `<div class="summary-row"><span class="lbl">Koszty</span><span class="val" style="color:var(--rose)">− ${fmtPLN(dash.expenses.total || 0)} zł</span></div>` : ''}
            <div class="summary-row last"><span class="lbl">Netto właściciel</span><span class="val" style="color:var(--emerald);font-size:18px">${fmtPLN(owner)} zł</span></div>
          </div>
        </div>
      </div>
    </div>`;

  document.getElementById('btn-add').onclick = () => editPayment(null);
  document.getElementById('btn-gen').onclick = () => doGenerateMonth();
  document.getElementById('btn-csv').onclick = () => {
    window.location = `/api/export/payments.csv?period=${State.period}`;
  };

  const q = document.getElementById('pay-q');
  let qt;
  q.oninput = () => {
    clearTimeout(qt);
    qt = setTimeout(() => {
      State.paymentsQ = q.value.trim();
      render();
    }, 350);
  };

  document.querySelectorAll('[data-pf]').forEach(
    (b) =>
      (b.onclick = () => {
        State.paymentsFilter = b.dataset.pf;
        render();
      }),
  );
  bindPaymentChecks();
  bindApproveMonth();
}

window.editPayment = async function (id) {
  const [tenants, units] = await Promise.all([Api.get('/tenants'), Api.get('/units')]);
  let initial = { period: State.period, status: 'pending', due_day: 31 };
  if (id) initial = await Api.get(`/payments/${id}`);
  formModal({
    title: id ? 'Edytuj płatność' : 'Dodaj należność',
    wide: true,
    fields: [
      { name: 'period', label: 'Okres (RRRR-MM)', type: 'text', required: true },
      {
        name: 'unit_id',
        label: 'Lokal',
        type: 'select',
        options: [
          { value: '', label: '—' },
          ...units.map((u) => ({ value: u.id, label: `${u.property_name} · ${u.name}` })),
        ],
      },
      {
        name: 'tenant_id',
        label: 'Najemca',
        type: 'select',
        options: [{ value: '', label: '—' }, ...tenants.map((t) => ({ value: t.id, label: t.name }))],
      },
      { name: 'due_day', label: 'Termin (dzień)', type: 'number' },

      { name: 'rent_amount', label: 'Czynsz', type: 'number', step: '0.01' },
      { name: 'media_amount', label: 'Media', type: 'number', step: '0.01' },
      { name: 'other_amount', label: 'Inne', type: 'number', step: '0.01' },
      {
        name: 'late_fee_amount',
        label: 'Kara za opóźnienie',
        type: 'number',
        step: '0.01',
        hint: 'Automatycznie 50 zł, gdy data wpłaty jest po terminie. Możesz zmienić albo wyzerować.',
      },
      {
        name: 'late_fee_paid',
        label: 'Zapłacono z kary',
        type: 'number',
        step: '0.01',
        hint: 'Osobna ewidencja kar. Nie zwiększa przychodu z czynszu w tym miesiącu.',
      },
      { name: 'notes', label: 'Notatka', type: 'textarea', full: true },
    ],
    initial,
    onSubmit: async (b) => {
      if (id) await Api.put(`/payments/${id}`, b);
      else await Api.post('/payments', b);
      toast(id ? 'Zaktualizowano płatność' : 'Dodano płatność');
      await render({ preserveScroll: true });
    },
  });
};

window.deletePayment = function (id) {
  confirmDialog({
    title: 'Usuń płatność',
    message: 'Usunąć ten wpis?',
    danger: true,
    onYes: async () => {
      await Api.del(`/payments/${id}`);
      toast('Usunięto', 'info');
      render();
    },
  });
};
