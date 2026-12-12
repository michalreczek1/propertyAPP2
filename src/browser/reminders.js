function lateFeeStatusChip(f) {
  const balance = Number(f && f.balance) || 0;
  const paid = Number(f && f.paid) || 0;
  const resolution = (f && f.resolution) || 'unpaid';
  if (resolution === 'waived') return chip('chip-n', 'Anulowana');
  if (resolution === 'deposit') return chip('chip-v', 'Z kaucji');
  if (balance <= 0 && paid > 0) return chip('chip-e', 'Rozliczona', true);
  if (paid > 0) return chip('chip-a', 'Częściowo');
  return chip('chip-r', 'Do rozliczenia');
}

window.resolveLateFee = async function (paymentId, tenantId) {
  const p = await Api.get(`/payments/${paymentId}`);
  const fee = Number(p.late_fee_amount || 0);
  const paid = Number(p.late_fee_paid || 0);
  const balance = Math.max(0, fee - paid);
  if (!fee) return toast('Ta płatność nie ma naliczonej kary', 'err');

  let finished = false;
  const actionButton = (action, label, cls = 'tb-ghost') =>
    `<button class="tb-btn ${cls}" data-lf-action="${action}" style="justify-content:center">${escapeHtml(label)}</button>`;
  const m = modal({
    title: `Rozlicz karę · ${p.tenant_name || ''} · ${p.period}`,
    wide: true,
    onClose: () => {
      if (!finished) openTenantDetails(tenantId);
    },
    body: `
      <div style="padding:22px 26px;display:flex;flex-direction:column;gap:16px">
        <div class="late-fee-summary">
          <div><span>Naliczono</span><b>${fmtPLN(fee)} zł</b></div>
          <div><span>Rozliczono</span><b style="color:var(--emerald)">${fmtPLN(paid)} zł</b></div>
          <div><span>Pozostało</span><b style="color:${balance > 0 ? 'var(--rose)' : 'var(--t1)'}">${fmtPLN(balance)} zł</b></div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px">
          ${actionButton('paid', 'Zapłacono całość', 'tb-primary')}
          ${actionButton('partial', 'Zapłacono część')}
          ${actionButton('deposit', 'Potrącono z kaucji')}
          ${actionButton('waived', 'Anulowano')}
          ${actionButton('unpaid', 'Cofnij rozliczenie')}
        </div>
        <div class="form-grid compact">
          <div class="form-row">
            <label>Kwota dla opcji częściowej [PLN]</label>
            <input id="lf-amount" type="number" step="0.01" min="0" max="${fee}" value="${balance || fee}">
            <div class="hint">Dla całości, kaucji i anulowania aplikacja rozliczy pełną kwotę kary.</div>
          </div>
          <div class="form-row full">
            <label>Notatka opcjonalna</label>
            <textarea id="lf-note" placeholder="np. potrącone przy zwrocie kaucji albo zapłacone przelewem"></textarea>
          </div>
        </div>
      </div>`,
  });

  m.root.querySelectorAll('[data-lf-action]').forEach((btn) => {
    btn.onclick = async () => {
      const action = btn.dataset.lfAction;
      const amountEl = m.root.querySelector('#lf-amount');
      const noteEl = m.root.querySelector('#lf-note');
      const amount = action === 'partial' ? Number(amountEl.value || 0) : action === 'unpaid' ? 0 : fee;
      if (action === 'partial' && amount <= 0) return toast('Wpisz kwotę częściową', 'err');
      try {
        finished = true;
        await Api.put(`/payments/${paymentId}/late-fee`, { action, amount, note: noteEl.value.trim() });
        toast(action === 'unpaid' ? 'Cofnięto rozliczenie kary' : 'Kara rozliczona');
        m.close();
        openTenantDetails(tenantId);
        render({ preserveScroll: true });
      } catch (e) {
        finished = false;
        toast(e.message || 'Błąd rozliczenia kary', 'err');
      }
    };
  });
};

function paymentReminderAmount(p) {
  return Number(p.rent_amount || 0) + Number(p.media_amount || 0) + Number(p.other_amount || 0);
}
function paymentNeedsReminder(p) {
  return p && p.status !== 'paid' && Number(p.total_paid || 0) < paymentReminderAmount(p);
}
function tenantReminderPayment(t) {
  const payments = (t.payments || []).filter(paymentNeedsReminder);
  return payments.find((p) => p.period === State.period) || payments[0] || null;
}
function smsReminderErrorLabel(code) {
  return (
    {
      payment_not_found: 'Nie znalazłem tej płatności.',
      payment_already_paid: 'Ta płatność jest już oznaczona jako opłacona.',
      sms_consent_required: 'Najemca nie ma aktywnej zgody na SMS.',
      sms_disabled: 'Powiadomienia SMS są wyłączone dla tego najemcy.',
      invalid_phone: 'Najemca nie ma poprawnego numeru telefonu.',
      test_phone_required: 'W trybie testowym wpisz numer testowy w ustawieniach SMS.',
      smsplanet_token_required: 'Brakuje tokenu SMSPlanet po stronie serwera.',
      sms_sender_required: 'Brakuje pola nadawcy SMS.',
    }[code] ||
    code ||
    'Nie udało się przygotować SMS-a.'
  );
}

window.openSmsReminderPreview = async function (paymentId, tenantId) {
  try {
    const preview = await Api.get(`/notifications/payments/${paymentId}/reminder`);
    const m = modal({
      title: 'Wysłać SMS z przypomnieniem?',
      wide: true,
      body: `
        <div style="padding:22px 26px;display:flex;flex-direction:column;gap:14px">
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;font-size:12px">
            <div><span style="color:var(--text-subtle)">Najemca:</span> <b>${escapeHtml(preview.tenant || '—')}</b></div>
            <div><span style="color:var(--text-subtle)">Lokal:</span> <b>${escapeHtml(preview.unit || '—')}</b></div>
            <div><span style="color:var(--text-subtle)">Okres:</span> <b class="mono">${escapeHtml(preview.period || '—')}</b></div>
            <div><span style="color:var(--text-subtle)">Numer:</span> <b class="mono">${escapeHtml(preview.phone || '—')}</b></div>
          </div>
          ${preview.test_mode ? `<div class="hint">Tryb testowy jest włączony: SMS pójdzie na numer testowy, nie na numer najemcy.</div>` : ''}
          ${preview.token_configured === false ? `<div class="hint" style="color:var(--rose)">Brak tokenu SMSPlanet po stronie serwera.</div>` : ''}
          <div style="padding:14px 16px;border:1px solid var(--border);border-radius:8px;background:rgba(255,255,255,0.03);font-size:13px;line-height:1.5;color:var(--t1)">
            ${escapeHtml(preview.message || '')}
          </div>
        </div>`,
      footer: `
        <button class="tb-btn tb-ghost" id="sms-cancel">Anuluj</button>
        <button class="tb-btn tb-primary" id="sms-send-confirm">Wyślij SMS</button>`,
    });
    m.root.querySelector('#sms-cancel').onclick = m.close;
    m.root.querySelector('#sms-send-confirm').onclick = async () => {
      const btn = m.root.querySelector('#sms-send-confirm');
      btn.disabled = true;
      try {
        const result = await Api.post(`/notifications/payments/${paymentId}/reminder`, {});
        m.close();
        toast(
          result.status === 'simulated' ? 'Symulacja SMS zapisana' : 'SMS z przypomnieniem wysłany',
          'ok',
          4200,
        );
        openTenantDetails(tenantId);
        render({ preserveScroll: true });
      } catch (e) {
        btn.disabled = false;
        toast(smsReminderErrorLabel(e.message || e.data?.error), 'err', 5200);
      }
    };
  } catch (e) {
    toast(smsReminderErrorLabel(e.message || e.data?.error), 'err', 5200);
  }
};
