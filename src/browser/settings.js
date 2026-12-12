// ═══════════════════════ USTAWIENIA ═══════════════════════
async function renderSettings(root) {
  const [
    s,
    importStatus,
    ownerCosts,
    notificationSettings,
    notificationLogs,
    aiAliases,
    automationData,
    smsCredential,
  ] = await Promise.all([
    Api.get('/settings'),
    Api.get('/import/status').catch(() => ({ excel_import_enabled: false, dry_run_enabled: true })),
    Api.get('/settings/owner-costs').catch(() => ({
      valid_from_period: '2026-01',
      management_monthly: 0,
      mortgages: [],
    })),
    Api.get('/notifications/settings').catch(() => ({
      enabled: false,
      sender: 'TEST',
      send_time: '09:30',
      overdue_days: 1,
      reminder_enabled: true,
      reminder_days_before_due: 3,
      test_mode: true,
      test_phone: '',
      clear_polish: false,
      transactional: false,
      token_configured: false,
    })),
    Api.get('/notifications/logs?limit=12').catch(() => []),
    Api.get('/assistant/aliases').catch(() => ({
      aliases: [],
      candidates: { properties: [], tenants: [], metrics: [] },
    })),
    Api.get('/automations?status=pending').catch(() => ({ proposals: [], stats: {} })),
    Api.get('/notifications/credential').catch(() => ({ managed_by_server: true, configured: false })),
  ]);
  setTopbar(
    VIEW_TITLES.ustawienia,
    'Dane firmy, podatki, preferencje',
    `<button class="tb-btn tb-primary" id="set-save"><svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>Zapisz</button>`,
  );

  root.innerHTML = `
    <div class="gc">
      <div class="ch"><div><div class="ch-title">Dane firmy</div><div class="ch-sub">właściciel · stawki · waluta</div></div></div>
      <form id="set-form" class="form-grid">
        <div class="form-row"><label>Nazwa</label><input name="company.name" value="${escapeHtml(s['company.name'] || '')}"></div>
        <div class="form-row"><label>NIP</label><input name="company.nip" value="${escapeHtml(s['company.nip'] || '')}"></div>
        <div class="form-row full"><label>Adres</label><input name="company.address" value="${escapeHtml(s['company.address'] || '')}"></div>
        <div class="form-row"><label>Stawka ryczałtu [%]</label><input name="tax.rate" type="number" step="0.01" value="${escapeHtml(s['tax.rate'] || '8.5')}"></div>
        <div class="form-row"><label>Dodatkowy podatek mies. [PLN]</label><input name="tax.koscielna" type="number" step="0.01" value="${escapeHtml(s['tax.koscielna'] || '0')}"></div>
        <div class="form-row"><label>Waluta</label><input name="currency" value="${escapeHtml(s['currency'] || 'PLN')}"></div>
        <div class="form-row"><label>Locale</label><input name="locale" value="${escapeHtml(s['locale'] || 'pl-PL')}"></div>
      </form>
    </div>

    <div class="gc">
      <div class="ch"><div><div class="ch-title">Koszty właściciela</div><div class="ch-sub">zarządzanie i kredyty per nieruchomość</div></div></div>
      <form id="owner-cost-form" class="form-grid">
        <div class="form-row"><label>Koszty obowiązują od</label><input name="valid_from_period" pattern="\\d{4}-\\d{2}" placeholder="YYYY-MM" value="${escapeHtml(ownerCosts.valid_from_period || s['costs.valid_from_period'] || '2026-01')}"></div>
        <div class="form-row"><label>Zarządzanie / mies. [PLN]</label><input name="management_monthly" type="number" step="0.01" value="${escapeHtml(ownerCosts.management_monthly ?? s['cost.management.monthly'] ?? '0')}"></div>
        ${(ownerCosts.mortgages || [])
          .map(
            (row) => `
          <div class="form-row">
            <label>Rata kredytu: ${escapeHtml(row.property_name)} [PLN]</label>
            <input name="mortgage_${row.property_id}" data-property-id="${row.property_id}" type="number" step="0.01" value="${escapeHtml(row.amount ?? 0)}">
          </div>`,
          )
          .join('')}
        ${!(ownerCosts.mortgages || []).length ? `<div class="form-row full"><div class="hint">Dodaj nieruchomość, aby przypisać do niej ratę kredytu.</div></div>` : ''}
      </form>
    </div>

    <div class="gc">
      <div class="ch">
        <div><div class="ch-title">Powiadomienia SMS</div><div class="ch-sub">SMSPlanet · przypomnienia przed terminem i po terminie</div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="tb-btn tb-ghost" id="sms-dry-run">Podgląd wysyłki</button>
          <button class="tb-btn tb-ghost" id="sms-sync-status">Sprawdź doręczenia</button>
          <button class="tb-btn tb-ghost" id="sms-test">Wyślij SMS testowy</button>
          <button class="tb-btn tb-primary" id="sms-run-now">Wyślij teraz</button>
        </div>
      </div>
      <form id="notif-form" class="form-grid">
        ${
          smsCredential.managed_by_server
            ? ''
            : `<div class="form-row full"><label>Twój token API SMSPlanet</label>
          <input id="sms-api-token" type="password" autocomplete="off" placeholder="Wklej własny token API (nie jest wyświetlany ponownie)">
          <div class="hint">${smsCredential.configured ? 'Własny token jest zapisany.' : 'Brak własnego tokenu — wysyłka SMS nie zadziała.'} <a href="https://panel.smsplanet.pl/register" target="_blank" rel="noopener noreferrer">Załóż konto SMSPlanet</a>, zasil je i <a href="https://panel.smsplanet.pl/s/api" target="_blank" rel="noopener noreferrer">wygeneruj token API</a>. Wklej go tutaj, zapisz i wyślij SMS testowy.</div>
          <div style="display:flex;gap:8px"><button type="button" class="tb-btn tb-primary" id="sms-token-save">Zapisz token</button><button type="button" class="tb-btn tb-ghost" id="sms-token-delete" ${smsCredential.configured ? '' : 'disabled'}>Usuń token</button></div>
        </div>`
        }
        <div class="form-row"><label>Wysyłka aktywna</label><input name="enabled" type="checkbox" ${notificationSettings.enabled ? 'checked' : ''}></div>
        <div class="form-row"><label>Symulacja API bez wysyłki</label><input name="test_mode" type="checkbox" ${notificationSettings.test_mode ? 'checked' : ''}></div>
        <div class="form-row"><label>Nadawca</label><input name="sender" value="${escapeHtml(notificationSettings.sender || 'TEST')}"></div>
        <div class="form-row"><label>Godzina wysyłki</label><input name="send_time" type="time" value="${escapeHtml(notificationSettings.send_time || '09:30')}"></div>
        <div class="form-row"><label>Dni po terminie</label><input name="overdue_days" type="number" min="0" max="31" step="1" value="${escapeHtml(notificationSettings.overdue_days ?? 1)}"></div>
        <div class="form-row"><label>Przypomnienie przed terminem</label><input name="reminder_enabled" type="checkbox" ${notificationSettings.reminder_enabled ? 'checked' : ''}></div>
        <div class="form-row"><label>Dni przed terminem</label><input name="reminder_days_before_due" type="number" min="0" max="31" step="1" value="${escapeHtml(notificationSettings.reminder_days_before_due ?? 3)}"></div>
        <div class="form-row"><label>Numer testowy</label><input name="test_phone" value="${escapeHtml(notificationSettings.test_phone || '')}" placeholder="+48..."></div>
        <div class="form-row"><label>Bez polskich znaków</label><input name="clear_polish" type="checkbox" ${notificationSettings.clear_polish ? 'checked' : ''}></div>
        <div class="form-row"><label>Kanał transakcyjny</label><input name="transactional" type="checkbox" ${notificationSettings.transactional ? 'checked' : ''}></div>
        <div class="form-row full">
          <label>Treść SMS testowego</label>
          <textarea name="template_test" rows="2">${escapeHtml(notificationSettings.template_test || 'Test SMS PropertyApp: konfiguracja powiadomien dziala.')}</textarea>
        </div>
        <div class="form-row full">
          <label>Treść przypomnienia przed terminem</label>
          <textarea name="template_due_reminder" rows="3">${escapeHtml(notificationSettings.template_due_reminder || 'Przypomnienie: termin platnosci za {unit} ({period}) uplywa {due_date}. Kwota: {amount} zl.')}</textarea>
        </div>
        <div class="form-row full">
          <label>Treść przypomnienia po terminie</label>
          <textarea name="template_overdue" rows="3">${escapeHtml(notificationSettings.template_overdue || 'Przypomnienie: nie odnotowano platnosci za {unit} ({period}). Kwota: {amount} zl. Prosimy o uregulowanie.')}</textarea>
        </div>
        <div class="form-row full">
          <div class="hint">Token API: ${notificationSettings.token_configured ? 'skonfigurowany' : 'brak tokena'}. Zaznaczona symulacja sprawdza API bez fizycznej wysyłki SMS-a. Odznacz ją, zapisz i użyj „Wyślij SMS testowy”, aby dostać prawdziwą wiadomość. Zmienne w treści: {tenant}, {unit}, {property}, {period}, {due_date}, {amount}.</div>
        </div>
      </form>
      <div id="sms-preview" style="padding:0 24px 16px;font-size:12px;color:var(--text-muted)"></div>
      <div style="padding:0 24px 22px;overflow-x:auto">
        <table class="t">
          <thead><tr><th>Czas</th><th>Typ</th><th>Najemca</th><th>Lokal</th><th>Status</th><th>Próby</th><th>Treść</th><th>Błąd</th></tr></thead>
          <tbody>${
            (notificationLogs || [])
              .map(
                (log) => `
            <tr>
              <td class="mono">${escapeHtml(fmtDateTimeLocal(log.created_at))}</td>
              <td>${escapeHtml(notificationTypeLabel(log.type))}</td>
              <td>${escapeHtml(log.tenant_name || '—')}</td>
              <td>${escapeHtml(log.unit_code || log.unit_name || '—')}</td>
              <td>${chip(notificationStatusChip(log.status), notificationStatusLabel(log.status), log.status === 'sent' || log.status === 'delivered')}</td>
              <td class="mono">${Number(log.attempts || 0)}</td>
              <td style="max-width:360px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${escapeHtml(log.message_text || '')}">${escapeHtml(log.message_text || '—')}</td>
              <td style="max-width:260px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(log.error_message || '—')}</td>
            </tr>`,
              )
              .join('') || `<tr><td colspan="8">${emptyState('Brak historii SMS.')}</td></tr>`
          }</tbody>
        </table>
      </div>
    </div>

    <div class="gc automation-center">
      <div class="ch">
        <div><div class="ch-title">Bezpieczne automatyzacje AI</div><div class="ch-sub">AI i reguły tworzą propozycje — żadna wpłata ani wiadomość nie jest zatwierdzana bez Twojej decyzji</div></div>
        <button class="tb-btn tb-primary" id="automation-scan">Skanuj i zaproponuj</button>
      </div>
      <div class="automation-guardrails">
        <span>✓ biała lista akcji</span><span>✓ limit 50 akcji</span><span>✓ idempotencja</span><span>✓ jawna zgoda dla finansów</span>
      </div>
      <div class="automation-list">
        ${
          (automationData.proposals || [])
            .map(
              (
                proposal,
              ) => `<article class="automation-proposal ${proposal.risk_level === 'high' ? 'high-risk' : ''}">
              <div class="automation-risk">${chip(proposal.risk_level === 'high' ? 'chip-a' : 'chip-c', proposal.risk_level === 'high' ? 'Wymaga potwierdzenia' : 'Niskie ryzyko')}</div>
              <div><strong>${escapeHtml(proposal.summary)}</strong><small>${proposal.action_type === 'reconcile_bank' ? 'Uzgodnienie bankowe' : 'Utworzenie zadania'} · ${fmtDateTimeLocal(proposal.created_at)}</small></div>
              <div class="automation-actions"><button class="tb-btn tb-primary" data-automation-approve="${proposal.id}" data-automation-risk="${proposal.risk_level}">Zatwierdź</button><button class="tb-btn tb-ghost" data-automation-reject="${proposal.id}">Odrzuć</button></div>
            </article>`,
            )
            .join('') ||
          `<div class="automation-empty">${emptyState('Brak oczekujących propozycji.', 'Uruchom skan, aby znaleźć kończące się umowy, dokumenty i pewne dopasowania bankowe.')}</div>`
        }
      </div>
    </div>

    <div class="gc">
      <div class="ch">
        <div><div class="ch-title">AI aliasy</div><div class="ch-sub">własne nazwy dla nieruchomości, najemców i metryk</div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="tb-btn tb-ghost" id="ai-alias-seed">Uzupełnij domyślne</button>
          <button class="tb-btn tb-primary" id="ai-alias-add">Dodaj alias</button>
        </div>
      </div>
      <div style="padding:0 24px 22px;overflow-x:auto">
        <table class="t">
          <thead><tr><th>Alias</th><th>Typ</th><th>Cel</th><th>Użycia</th><th></th></tr></thead>
          <tbody>${
            (aiAliases.aliases || [])
              .slice(0, 80)
              .map(
                (row) => `
            <tr>
              <td><b>${escapeHtml(row.alias)}</b><div class="muted mono">${escapeHtml(row.normalized_alias || '')}</div></td>
              <td>${escapeHtml(aiAliasTypeLabel(row.resolves_to_type))}</td>
              <td>${escapeHtml(row.target_label || row.resolves_to_value || row.resolves_to_id || '—')}</td>
              <td class="mono">${Number(row.use_count || 0)}</td>
              <td style="text-align:right"><button class="tb-btn tb-ghost" data-ai-alias-delete="${row.id}">Usuń</button></td>
            </tr>`,
              )
              .join('') || `<tr><td colspan="5">${emptyState('Brak aliasów AI.')}</td></tr>`
          }</tbody>
        </table>
        <div class="hint" style="margin-top:10px">Przykład: alias „moja baza” może wskazywać nieruchomość, a „kasa” metrykę „Przychód brutto z wpłat”.</div>
      </div>
    </div>

    <div class="gc">
      <div class="ch"><div><div class="ch-title">Import danych z Excela</div><div class="ch-sub">ROZLICZENIA Z NAJEMCAMI.xlsx</div></div></div>
      <div style="padding:20px 24px">
        <input type="file" id="xlsx-file" accept=".xlsx,.xls" style="margin-bottom:12px;color:var(--t2)">
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="tb-btn tb-ghost" id="btn-import-preview">Sprawdź import</button>
          <button class="tb-btn tb-primary" id="btn-do-import" ${importStatus.excel_import_enabled ? '' : 'disabled title="Import zapisu jest zablokowany na serwerze"'}>Importuj zapis</button>
        </div>
        <div id="import-preview" style="margin-top:12px;font-size:12px;color:var(--text-muted)"></div>
        <div style="margin-top:10px;font-size:11px;color:var(--text-subtle)">
          Najpierw uruchom sprawdzenie. Zapis importu ${importStatus.excel_import_enabled ? 'jest włączony' : 'jest zablokowany'} po stronie API.
        </div>
      </div>
    </div>

    <div class="gc">
      <div class="ch"><div><div class="ch-title">Wersja i baza</div></div></div>
      <div style="padding:18px 24px;font-size:12px;color:var(--text-muted);font-family:var(--mono)">
        <div>Frontend: PropertyApp Nova v1.0 (dark)</div>
        <div id="dbinfo">DB: ładowanie…</div>
      </div>
    </div>`;

  document.getElementById('set-save').onclick = async () => {
    const form = document.getElementById('set-form');
    const out = {};
    for (const el of form.elements) if (el.name) out[el.name] = el.value;
    const costForm = document.getElementById('owner-cost-form');
    const mortgages = Array.from(costForm.querySelectorAll('[data-property-id]')).map((el) => ({
      property_id: Number(el.dataset.propertyId),
      amount: el.value,
    }));
    const ownerPayload = {
      valid_from_period: costForm.elements.valid_from_period.value,
      management_monthly: costForm.elements.management_monthly.value,
      mortgages,
    };
    const notifPayload = notificationPayload();
    try {
      await Api.put('/settings', out);
      await Api.put('/settings/owner-costs', ownerPayload);
      await Api.put('/notifications/settings', notifPayload);
      toast('Zapisano');
      render();
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  document.getElementById('btn-import-preview').onclick = () =>
    previewExcelImport(document.getElementById('xlsx-file').files[0]);
  document.getElementById('btn-do-import').onclick = () =>
    doExcelImport(document.getElementById('xlsx-file').files[0]);
  document.getElementById('sms-dry-run').onclick = () => previewSmsNotifications();
  document.getElementById('sms-sync-status').onclick = () => syncSmsDeliveryStatuses();
  document.getElementById('sms-run-now').onclick = () => runSmsNotificationsNow();
  document.getElementById('sms-test').onclick = () => sendTestSms();
  if (!smsCredential.managed_by_server) {
    document.getElementById('sms-token-save').onclick = async () => {
      const token = document.getElementById('sms-api-token').value.trim();
      try {
        await Api.put('/notifications/credential', { token });
        toast('Token SMS zapisany');
        render();
      } catch (error) {
        toast(error.message, 'err');
      }
    };
    document.getElementById('sms-token-delete').onclick = async () => {
      try {
        await Api.del('/notifications/credential');
        toast('Token SMS usunięty');
        render();
      } catch (error) {
        toast(error.message, 'err');
      }
    };
  }
  document.getElementById('ai-alias-add').onclick = () => openAiAliasModal(aiAliases);
  document.getElementById('ai-alias-seed').onclick = () => seedAiAliases();
  document.querySelectorAll('[data-ai-alias-delete]').forEach((btn) => {
    btn.onclick = () => deleteAiAlias(btn.dataset.aiAliasDelete);
  });
  document.getElementById('automation-scan').onclick = async () => {
    const result = await Api.post('/automations/scan', {});
    toast(`Nowe propozycje: ${result.created}`);
    render();
  };
  document.querySelectorAll('[data-automation-approve]').forEach((button) => {
    button.onclick = () => {
      const highRisk = button.dataset.automationRisk === 'high';
      const approve = async () => {
        await Api.post(`/automations/${button.dataset.automationApprove}/approve`, { confirmed: highRisk });
        toast('Automatyzacja wykonana');
        render();
      };
      if (highRisk) {
        confirmDialog({
          title: 'Potwierdź operację finansową',
          message: 'Ta propozycja zmieni stan płatności. Operacja zostanie zapisana w historii audytowej.',
          onYes: approve,
        });
      } else approve();
    };
  });
  document.querySelectorAll('[data-automation-reject]').forEach((button) => {
    button.onclick = async () => {
      await Api.post(`/automations/${button.dataset.automationReject}/reject`, {});
      toast('Propozycja odrzucona', 'info');
      render();
    };
  });
  fetch('/health')
    .then((r) => r.json())
    .then((j) => {
      document.getElementById('dbinfo').textContent = `DB: ${j.db} (${j.tables} tabel)`;
    })
    .catch(() => {});
}

function aiAliasTypeLabel(type) {
  return { property: 'Nieruchomość', tenant: 'Najemca', metric: 'Metryka' }[type] || type || '—';
}
function aiAliasTargetOptions(data) {
  const c = (data && data.candidates) || {};
  return [
    ...(c.properties || []).map((p) => ({ value: `property:${p.id}`, label: `Nieruchomość · ${p.name}` })),
    ...(c.tenants || []).map((t) => ({ value: `tenant:${t.id}`, label: `Najemca · ${t.name}` })),
    ...(c.metrics || []).map((m) => ({ value: `metric:${m.key}`, label: `Metryka · ${m.label}` })),
  ];
}
function openAiAliasModal(data) {
  const options = aiAliasTargetOptions(data);
  if (!options.length) return toast('Brak celów dla aliasu', 'err');
  formModal({
    title: 'Dodaj alias AI',
    fields: [
      {
        name: 'alias',
        label: 'Alias',
        type: 'text',
        placeholder: 'np. moja baza, kasa, u Huberta',
        required: true,
        full: true,
      },
      { name: 'target', label: 'Cel', type: 'select', options, full: true },
    ],
    onSubmit: async ({ alias, target }) => {
      const [type, value] = String(target || '').split(':');
      const payload = { alias, resolves_to_type: type };
      if (type === 'metric') payload.resolves_to_value = value;
      else payload.resolves_to_id = Number(value);
      await Api.post('/assistant/aliases', payload);
      toast('Alias zapisany');
      render();
    },
  });
}
async function deleteAiAlias(id) {
  try {
    await Api.del(`/assistant/aliases/${id}`);
    toast('Alias usunięty');
    render();
  } catch (e) {
    toast(e.message, 'err');
  }
}
async function seedAiAliases() {
  try {
    const r = await Api.post('/assistant/aliases/seed', {});
    toast(`Aliasy domyślne: dodano ${r.added || 0}`);
    render();
  } catch (e) {
    toast(e.message, 'err');
  }
}

function notificationTypeLabel(type) {
  return (
    {
      due_reminder: 'Przed terminem',
      overdue: 'Po terminie',
      assistant_reminder: 'Ręczne przypomnienie',
      test: 'Test',
    }[type] ||
    type ||
    '—'
  );
}
function notificationStatusLabel(status) {
  return (
    {
      queued: 'Kolejka',
      simulated: 'Symulacja',
      sent: 'Wysłane',
      delivered: 'Dostarczone',
      failed: 'Błąd',
      skipped: 'Pominięte',
    }[status] ||
    status ||
    '—'
  );
}
function notificationStatusChip(status) {
  return (
    {
      queued: 'chip-n',
      simulated: 'chip-a',
      sent: 'chip-e',
      delivered: 'chip-e',
      failed: 'chip-r',
      skipped: 'chip-a',
    }[status] || 'chip-n'
  );
}
function notificationPayload() {
  const form = document.getElementById('notif-form');
  return {
    enabled: form.elements.enabled.checked,
    sender: form.elements.sender.value,
    send_time: form.elements.send_time.value,
    overdue_days: Number(form.elements.overdue_days.value || 1),
    reminder_enabled: form.elements.reminder_enabled.checked,
    reminder_days_before_due: Number(form.elements.reminder_days_before_due.value || 3),
    test_mode: form.elements.test_mode.checked,
    test_phone: form.elements.test_phone.value,
    clear_polish: form.elements.clear_polish.checked,
    transactional: form.elements.transactional.checked,
    template_test: form.elements.template_test.value,
    template_due_reminder: form.elements.template_due_reminder.value,
    template_overdue: form.elements.template_overdue.value,
  };
}
async function saveNotificationSettingsOnly() {
  await Api.put('/notifications/settings', notificationPayload());
}
async function previewSmsNotifications() {
  const target = document.getElementById('sms-preview');
  target.textContent = 'Sprawdzam kandydatów…';
  try {
    await saveNotificationSettingsOnly();
    const r = await Api.post('/notifications/run', { type: 'all', dry_run: true });
    target.innerHTML =
      r.candidates && r.candidates.length
        ? `<div><b>Kandydaci:</b> ${r.candidates.length}</div><div style="margin-top:6px">${r.candidates
            .slice(0, 8)
            .map(
              (x) =>
                `${notificationTypeLabel(x.type)} · ${escapeHtml(x.tenant || '—')} · ${escapeHtml(x.unit || '—')} · ${escapeHtml(x.message || '')}`,
            )
            .join('<br>')}</div>`
        : '<div>Brak kandydatów do wysyłki dzisiaj.</div>';
  } catch (e) {
    target.textContent = '';
    toast(e.message, 'err');
  }
}
async function runSmsNotificationsNow() {
  const target = document.getElementById('sms-preview');
  target.textContent = 'Wysyłam…';
  try {
    await saveNotificationSettingsOnly();
    const r = await Api.post('/notifications/run', { type: 'all', dry_run: false });
    toast(
      `SMS: wysłane ${r.sent}, symulacje ${r.simulated || 0}, błędy ${r.failed}, pominięte ${r.skipped}`,
      r.failed ? 'err' : 'ok',
      4500,
    );
    render();
  } catch (e) {
    target.textContent = '';
    toast(e.message, 'err');
  }
}
async function syncSmsDeliveryStatuses() {
  try {
    const r = await Api.post('/notifications/sync-status', { limit: 20 });
    toast(
      `Doręczenia: sprawdzone ${r.checked}, dostarczone ${r.delivered}, błędy ${r.failed}, oczekujące ${r.pending}`,
      r.failed ? 'err' : 'ok',
      5000,
    );
    render();
  } catch (e) {
    toast(e.message, 'err');
  }
}
async function sendTestSms() {
  try {
    await saveNotificationSettingsOnly();
    const phone = document.getElementById('notif-form').elements.test_phone.value;
    const message = document.getElementById('notif-form').elements.template_test.value;
    const r = await Api.post('/notifications/test', { phone, message });
    toast(r.status === 'simulated' ? 'Symulacja API OK, SMS nie został wysłany' : 'SMS testowy wysłany');
    render();
  } catch (e) {
    toast(e.message, 'err');
  }
}

async function previewExcelImport(file) {
  if (!file) return toast('Wybierz plik xlsx', 'err');
  const fd = new FormData();
  fd.append('file', file);
  const target = document.getElementById('import-preview');
  target.textContent = 'Sprawdzam plik…';
  try {
    const r = await Api.upload('/import/excel/dry-run', fd);
    const sample = (r.periods || [])
      .slice(0, 6)
      .map((p) => `${p.period}: ${p.payments} wpłat`)
      .join(' · ');
    target.innerHTML = `
      <div><b>Dry-run OK:</b> ${r.periods?.length || r.periods_count || r.periods || 0} okresów, ${r.payments || 0} płatności, ${r.uniqueTenants || 0} najemców.</div>
      <div>Częściowe: ${r.partialPayments || 0}, bez wpłat: ${r.unpaidPayments || 0}, pominięte nagłówki: ${r.missingHdr || 0}.</div>
      ${sample ? `<div style="margin-top:4px;color:var(--text-subtle)">${escapeHtml(sample)}</div>` : ''}
    `;
    toast('Dry-run importu OK');
  } catch (e) {
    target.textContent = '';
    toast(e.message, 'err');
  }
}

async function doExcelImport(file) {
  if (!file) return toast('Wybierz plik xlsx', 'err');
  const fd = new FormData();
  fd.append('file', file);
  fd.append('confirm', 'IMPORT_EXCEL');
  toast('Importuję…', 'info', 1500);
  try {
    const r = await Api.upload('/import/excel', fd);
    toast(`Import OK: ${r.periods} okresów, ${r.payments} płatności`, 'ok', 4500);
    render();
  } catch (e) {
    toast(e.message, 'err');
  }
}
