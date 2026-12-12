// ═══════════════════════ UMOWY ═══════════════════════
async function renderContracts(root) {
  const contracts = await Api.get('/contracts');
  const stStatus = State.contractsStatus || 'all';

  const now = Date.now();
  const daysTo = (d) => (d ? Math.ceil((new Date(d) - now) / 86400000) : null);
  const contractEnd = (contract) => contractTerms(contract).end_date;

  const active = contracts.filter((c) => (c.lifecycle_status || c.status) === 'active');
  const ending30 = active.filter((c) => {
    const d = daysTo(contractEnd(c));
    return d != null && d >= 0 && d <= 30;
  });
  const pastEnd = active.filter((c) => {
    const d = daysTo(contractEnd(c));
    return d != null && d < 0;
  });
  const safe = active.filter((c) => {
    const d = daysTo(contractEnd(c));
    return d == null || d > 30;
  });
  const totalDeposit = active.reduce((s, c) => s + (c.deposit || 0), 0);
  const totalMonthly = active.reduce((s, c) => {
    const terms = contractTerms(c);
    return s + terms.rent + terms.media_advance;
  }, 0);

  let filtered = contracts.slice();
  if (stStatus === 'active') filtered = filtered.filter((c) => (c.lifecycle_status || c.status) === 'active');
  else if (stStatus === 'ending30')
    filtered = filtered.filter((c) => {
      const d = daysTo(contractEnd(c));
      return active.includes(c) && d != null && d >= 0 && d <= 30;
    });
  else if (stStatus === 'past') filtered = filtered.filter((c) => pastEnd.includes(c));
  else if (stStatus === 'safe')
    filtered = filtered.filter((c) => active.includes(c) && (daysTo(contractEnd(c)) ?? 999) > 30);
  else if (stStatus === 'planned')
    filtered = filtered.filter((c) => (c.lifecycle_status || c.status) === 'planned');
  else if (stStatus === 'ended')
    filtered = filtered.filter((c) => (c.lifecycle_status || c.status) === 'ended');

  filtered.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
    return (contractEnd(a) || '9999').localeCompare(contractEnd(b) || '9999');
  });

  const avgMonths = (() => {
    const durs = contracts
      .filter((c) => c.start_date && contractEnd(c))
      .map((c) => (new Date(contractEnd(c)) - new Date(c.start_date)) / (86400000 * 30.44));
    return durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : 0;
  })();

  setTopbar(
    VIEW_TITLES.umowy,
    `${active.length} aktywnych · ${contracts.filter((c) => c.lifecycle_status === 'planned').length} zaplanowanych · ${contracts.filter((c) => c.lifecycle_status === 'ended').length} zakończonych`,
    `<button class="tb-btn tb-primary" id="btn-add-contract"><svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>Nowa umowa</button>`,
  );

  root.innerHTML = `
    <div class="kpi-strip">
      <div class="kpi-hero">
        <div class="kh-label">Aktywne umowy</div>
        <div class="kh-val">${active.length}</div>
        <div class="kh-sub">w tym kontynuowane</div>
      </div>
      <div class="kpi-sm">
        <div class="ks-icon ki-a"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg></div>
        <div class="ks-label">Wygasają</div>
        <div class="ks-val">${ending30.length}</div>
        <div class="ks-delta delta-dn">w ciągu 30 dni</div>
      </div>
      <div class="kpi-sm">
        <div class="ks-icon ki-c"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg></div>
        <div class="ks-label">Średni czas</div>
        <div class="ks-val">${avgMonths}<span class="ks-unit">mies.</span></div>
        <div class="ks-delta delta-n">od zawarcia</div>
      </div>
      <div class="kpi-sm">
        <div class="ks-icon ki-v"><svg viewBox="0 0 24 24"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 1 0 0 7h5a3.5 3.5 0 1 1 0 7H6"/></svg></div>
        <div class="ks-label">Łączna kaucja</div>
        <div class="ks-val">${fmtPLN(totalDeposit)}<span class="ks-unit">PLN</span></div>
        <div class="ks-delta delta-n">aktywnych umów</div>
      </div>
      <div class="kpi-sm">
        <div class="ks-icon ki-e"><svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/></svg></div>
        <div class="ks-label">Bezpieczne</div>
        <div class="ks-val">${safe.length}</div>
        ${chip('chip-e', 'bez ryzyka')}
      </div>
    </div>

    <div class="gc">
      <div class="ch">
        <div><div class="ch-title">Wszystkie umowy</div><div class="ch-sub">posortowane wg daty wygaśnięcia</div></div>
        <div style="display:flex;gap:6px">
          ${[
            ['all', 'Wszystkie'],
            ['active', 'Aktywne'],
            ['planned', 'Zaplanowane / szkice'],
            ['ending30', 'Wygasające'],
            ['past', 'Na czas nieokreślony'],
            ['safe', 'Bezpieczne'],
            ['ended', 'Zakończone'],
          ]
            .map(([v, l]) => `<div class="ftab ${stStatus === v ? 'on' : ''}" data-cs="${v}">${l}</div>`)
            .join('')}
        </div>
      </div>
      <div style="overflow-x:auto">
        <table class="t">
          <thead><tr><th>Najemca</th><th>Nieruchomość</th><th>Status</th><th>Dokument do</th><th>Koniec najmu</th><th>Czynsz</th><th>Media</th><th>Łącznie</th><th></th></tr></thead>
          <tbody>${
            filtered.length === 0
              ? `<tr><td colspan="9">${emptyState('Brak umów.')}</td></tr>`
              : filtered
                  .map((c) => {
                    const terms = contractTerms(c);
                    const total = terms.rent + terms.media_advance;
                    const days = daysTo(terms.end_date);
                    return `<tr>
              <td><div class="t-tenant">${avatar(c.tenant_name)}<span class="t-name">${escapeHtml(c.tenant_name || '—')}</span></div></td>
              <td style="font-size:12px;color:var(--t2)">${escapeHtml(c.property_name || '—')} / ${escapeHtml(c.unit_code || c.unit_name || '')}</td>
              <td>${contractStatusChip(c.lifecycle_status || c.status, terms.end_date, c.workflow_stage, c.start_date)}</td>
              <td class="mono${!c.continued_indefinitely && days != null && days <= 30 ? '-a' : ''}">${fmtDate(terms.end_date)}</td>
              <td class="mono">${c.tenancy_end_date ? fmtDate(c.tenancy_end_date) : '—'}</td>
              <td class="mono">${fmtPLN(terms.rent)} zł</td>
              <td class="mono">${fmtPLN(terms.media_advance)} zł</td>
              <td class="mono-e">${fmtPLN(total)} zł</td>
              <td><div style="display:flex;gap:4px">
                <button class="tb-btn tb-ghost" onclick="openContractWorkflow(${c.id})" title="Obieg umowy" style="font-size:11px;height:30px;padding:0 8px">Obieg</button>
                ${(c.lifecycle_status || c.status) === 'active' ? `<button class="tb-btn tb-ghost" onclick="endContractFlow(${c.id})" title="Zakończ najem" style="font-size:11px;height:30px;padding:0 8px">Zakończ</button>` : ''}
                <button class="icon-btn" onclick="openContractDocuments(${c.id})" title="Dokumenty umowy"><svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></button>
                <button class="icon-btn" onclick="editContract(${c.id})" title="Edytuj"><svg viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>
                <button class="icon-btn danger" onclick="deleteContract(${c.id})" title="Usuń"><svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/></svg></button>
              </div></td>
            </tr>`;
                  })
                  .join('')
          }</tbody>
          <tfoot>${active.length ? `<tr><td colspan="5" style="font-size:13px">Suma (aktywne)</td><td class="mono">${fmtPLN(active.reduce((s, c) => s + contractTerms(c).rent, 0))} zł</td><td class="mono">${fmtPLN(active.reduce((s, c) => s + contractTerms(c).media_advance, 0))} zł</td><td class="mono-e" style="font-size:13px">${fmtPLN(totalMonthly)} zł</td><td></td></tr>` : ''}</tfoot>
        </table>
      </div>
    </div>`;

  document.getElementById('btn-add-contract').onclick = () => editContract(null);
  document.querySelectorAll('[data-cs]').forEach(
    (b) =>
      (b.onclick = () => {
        State.contractsStatus = b.dataset.cs;
        render();
      }),
  );
}

window.openContractWorkflow = async function (id) {
  const snapshot = await Api.get(`/contracts/${id}/workflow`);
  const labels = {
    draft: 'Szkic',
    awaiting_documents: 'Kompletowanie dokumentów',
    awaiting_signature: 'Oczekuje na podpis',
    active: 'Aktywna',
    ending: 'Wygaszanie',
    ended: 'Zakończona',
    archived: 'Archiwum',
  };
  const ordered = [
    'draft',
    'awaiting_documents',
    'awaiting_signature',
    'active',
    'ending',
    'ended',
    'archived',
  ];
  const currentIndex = ordered.indexOf(snapshot.stage);
  const body = `<div class="contract-workflow">
    <div class="workflow-stage-track">${ordered
      .map(
        (stage, index) =>
          `<div class="workflow-stage ${index < currentIndex ? 'complete' : ''} ${stage === snapshot.stage ? 'current' : ''}"><span>${index + 1}</span><strong>${labels[stage]}</strong></div>`,
      )
      .join('')}</div>
    <div class="workflow-checklist">
      ${(snapshot.checklist || [])
        .map(
          (item) =>
            `<div class="workflow-check ${item.complete ? 'complete' : ''}"><span>${item.complete ? '✓' : '!'}</span><div><strong>${escapeHtml(item.label)}</strong><small>${item.required_for === 'active' ? 'wymagane do aktywacji' : 'zalecane przy przekazaniu'}</small></div></div>`,
        )
        .join('')}
    </div>
    <div class="ch inline"><div><div class="ch-title">Dokumenty umowy</div><div class="ch-sub">${(snapshot.documents || []).length} plików</div></div><button class="tb-btn tb-ghost" id="workflow-documents">Otwórz dokumenty</button></div>
    <div class="workflow-document-list">${
      (snapshot.documents || []).length
        ? snapshot.documents
            .map(
              (document) =>
                `<div><span>${documentWorkflowChip(document.workflow_status)}</span><strong>${escapeHtml(document.name)}</strong><small>v${Number(document.version || 1)} · ${fmtDate(document.uploaded_at)}</small></div>`,
            )
            .join('')
        : emptyState('Brak dokumentów.', 'Dodaj podpisaną umowę przed aktywacją.')
    }</div>
    <div class="workflow-history"><div class="ch-title">Historia</div>${
      (snapshot.events || []).length
        ? snapshot.events
            .slice(0, 8)
            .map(
              (event) =>
                `<div><span>${fmtDateTimeLocal(event.created_at)}</span><strong>${escapeHtml(labels[event.from_stage] || event.from_stage || 'Start')} → ${escapeHtml(labels[event.to_stage] || event.to_stage)}</strong>${event.note ? `<small>${escapeHtml(event.note)}</small>` : ''}</div>`,
            )
            .join('')
        : '<div class="ch-sub">Brak zmian etapu.</div>'
    }</div>
  </div>`;
  const transitions = (snapshot.allowed_transitions || [])
    .map(
      (stage) =>
        `<button class="tb-btn ${stage === 'active' ? 'tb-primary' : 'tb-ghost'}" data-contract-stage="${stage}">${escapeHtml(labels[stage] || stage)}</button>`,
    )
    .join('');
  const dialog = modal({
    title: `Obieg umowy · ${labels[snapshot.stage] || snapshot.stage}`,
    body,
    footer: `<button class="tb-btn tb-ghost" id="workflow-close">Zamknij</button>${transitions}`,
    wide: true,
  });
  dialog.root.querySelector('#workflow-close').onclick = dialog.close;
  dialog.root.querySelector('#workflow-documents').onclick = () => {
    dialog.close();
    openContractDocuments(id);
  };
  dialog.root.querySelectorAll('[data-contract-stage]').forEach((button) => {
    button.onclick = async () => {
      try {
        if (button.dataset.contractStage === 'ended') {
          dialog.close();
          return endContractFlow(id);
        }
        await Api.post(`/contracts/${id}/workflow`, { stage: button.dataset.contractStage });
        toast(`Etap umowy: ${labels[button.dataset.contractStage]}`);
        dialog.close();
        render();
      } catch (error) {
        toast(
          error.message === 'signed_contract_required' ? 'Najpierw dodaj podpisaną umowę' : error.message,
          'err',
        );
      }
    };
  });
};

window.editContract = async function (id) {
  const [tenants, units] = await Promise.all([Api.get('/tenants'), Api.get('/units')]);
  let initial = { status: 'planned', pay_by_day: 31, rent: 0, media_advance: 0, deposit: 0 };
  if (id) initial = await Api.get(`/contracts/${id}`);
  formModal({
    title: id ? 'Edytuj umowę' : 'Nowa umowa',
    wide: true,
    fields: [
      {
        name: 'tenant_id',
        label: 'Najemca',
        type: 'select',
        required: true,
        options: tenants.map((t) => ({ value: t.id, label: t.name })),
      },
      {
        name: 'unit_id',
        label: 'Lokal',
        type: 'select',
        required: true,
        options: units.map((u) => ({ value: u.id, label: `${u.property_name} · ${u.name}` })),
      },
      { name: 'start_date', label: 'Od', type: 'date' },
      { name: 'end_date', label: 'Koniec dokumentu', type: 'date' },
      { name: 'rent', label: 'Czynsz [PLN]', type: 'number', step: '0.01' },
      { name: 'media_advance', label: 'Zaliczka media [PLN]', type: 'number', step: '0.01' },
      { name: 'deposit', label: 'Kaucja [PLN]', type: 'number', step: '0.01' },
      { name: 'pay_by_day', label: 'Termin płatności (dzień)', type: 'number' },
      {
        name: 'status',
        label: 'Status',
        type: 'select',
        options: [
          { value: 'planned', label: 'Szkic / planowana' },
          { value: 'active', label: 'Aktywna' },
          ...(initial.status === 'ended' ? [{ value: 'ended', label: 'Zakończona' }] : []),
        ],
      },
      { name: 'notes', label: 'Notatki', type: 'textarea', full: true },
    ],
    initial,
    onSubmit: async (b) => {
      if (id) await Api.put(`/contracts/${id}`, b);
      else await Api.post('/contracts', b);
      toast(id ? 'Zaktualizowano umowę' : 'Dodano umowę');
      render();
    },
  });
};

window.endContractFlow = async function (id) {
  const contract = await Api.get(`/contracts/${id}`);
  const terms = contractTerms(contract);
  formModal({
    title: `Zakończ najem: ${contract.tenant_name || 'najemca'}`,
    fields: [
      {
        name: 'tenancy_end_date',
        label: 'Ostatni dzień najmu',
        type: 'date',
        required: true,
        hint:
          'Koniec dokumentu: ' +
          fmtDate(terms.end_date) +
          '. Data przyszła zachowa zajętość do końca wskazanego dnia. Wybór dzisiaj kończy najem od razu.',
        default: contract.tenancy_end_date || todayISO(),
        full: true,
      },
      {
        name: 'set_tenant_inactive',
        label: 'Po zakończeniu przenieś najemcę do historii',
        type: 'checkbox',
        default: contract.tenancy_end_date ? !!contract.deactivate_on_end : true,
        full: true,
        hint: 'Historia płatności i dokumenty zostają w aplikacji.',
      },
    ],
    submitLabel: 'Zakończ najem',
    onSubmit: async (b) => {
      await Api.post(`/contracts/${id}/end`, b);
      toast(b.tenancy_end_date > todayISO() ? 'Zaplanowano zakończenie najmu' : 'Najem zakończony');
      render();
    },
  });
};

window.tenantTurnover = async function (unitId, contractId = null) {
  const unit = await Api.get(`/units/${unitId}`);
  const contract = contractId ? await Api.get(`/contracts/${contractId}`) : null;
  const scheduledEnd = contract?.tenancy_end_date;
  let start = todayISO();
  if (scheduledEnd && scheduledEnd >= start) {
    const next = new Date(scheduledEnd + 'T00:00:00Z');
    next.setUTCDate(next.getUTCDate() + 1);
    start = next.toISOString().slice(0, 10);
  }

  const contractTermsNow = contract ? contractTerms(contract) : null;
  const currentRent = contractTermsNow ? contractTermsNow.rent : Number(unit.base_rent || 0);
  const currentMedia = contractTermsNow ? contractTermsNow.media_advance : Number(unit.base_media || 0);
  const fields = [];
  if (contract) {
    fields.push(
      { name: 'end_previous', label: 'Zakończ obecny najem', type: 'checkbox', default: true, full: true },
      {
        name: 'previous_end_date',
        label: 'Ostatni dzień poprzedniego najmu',
        type: 'date',
        default: scheduledEnd,
        hint: scheduledEnd
          ? 'Puste pole zachowa zaplanowany koniec najmu. Lokal może pozostać wolny do wprowadzenia się następcy.'
          : 'Puste pole oznacza dzień przed rozpoczęciem nowego najmu.',
      },
      {
        name: 'previous_tenant_inactive',
        label: 'Po zakończeniu przenieś poprzedniego najemcę do historii',
        type: 'checkbox',
        default: scheduledEnd ? !!contract.deactivate_on_end : true,
        full: true,
      },
    );
  }
  fields.push(
    { name: 'tenant_name', label: 'Nowy najemca', required: true, full: true },
    { name: 'phone', label: 'Telefon' },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'sms_consent', label: 'Zgoda na SMS', type: 'checkbox', default: false },
    { name: 'start_date', label: 'Start nowej umowy', type: 'date', default: start, required: true },
    { name: 'end_date', label: 'Koniec nowego dokumentu', type: 'date' },
    { name: 'rent', label: 'Czynsz / mies.', type: 'number', step: '0.01', default: currentRent },
    { name: 'media_advance', label: 'Media / mies.', type: 'number', step: '0.01', default: currentMedia },
    {
      name: 'deposit',
      label: 'Kaucja',
      type: 'number',
      step: '0.01',
      default: contract ? Number(contract.deposit || 0) : 0,
    },
    {
      name: 'pay_by_day',
      label: 'Termin płatności (dzień)',
      type: 'number',
      default: contractTermsNow ? contractTermsNow.pay_by_day || 31 : 31,
    },
    {
      name: 'create_payment',
      label: 'Utwórz należność proporcjonalną od dnia rozpoczęcia najmu',
      hint: 'Przy przyszłej dacie startu wygeneruj należność po rozpoczęciu najmu.',
      type: 'checkbox',
      default: true,
      full: true,
    },
    { name: 'notes', label: 'Notatka do umowy', type: 'textarea', full: true },
  );
  formModal({
    title: `${contract ? 'Zmień najemcę' : 'Dodaj najemcę'} · ${unit.property_name || ''} ${unit.code || unit.name || ''}`,
    fields,
    wide: true,
    submitLabel: contract ? 'Zmień najemcę' : 'Dodaj najemcę',
    onSubmit: async (b) => {
      if (b.end_previous && b.previous_end_date && b.previous_end_date >= b.start_date)
        throw new Error('Poprzedni najem musi zakończyć się przed rozpoczęciem nowego.');
      await Api.post('/contracts/turnover', {
        ...b,
        unit_id: unitId,
        previous_contract_id: contractId,
      });
      toast(
        b.start_date > todayISO()
          ? 'Zaplanowano najem. Należność wygeneruj po rozpoczęciu najmu.'
          : contract
            ? 'Najemca zmieniony'
            : 'Najemca dodany',
      );
      render();
    },
  });
};

window.deleteContract = function (id) {
  confirmDialog({
    title: 'Usuń umowę',
    message: 'Czy na pewno usunąć tę umowę?',
    danger: true,
    onYes: async () => {
      await Api.del(`/contracts/${id}`);
      toast('Usunięto', 'info');
      render();
    },
  });
};

window.openContractDocuments = async function (id) {
  const [contract, docs] = await Promise.all([
    Api.get(`/contracts/${id}`),
    Api.get(`/contracts/${id}/documents`),
  ]);
  const terms = contractTerms(contract);
  const list = docs.length
    ? `
    <div class="doc-grid contract-doc-grid">
      ${docs
        .map(
          (d) => `
        <div class="doc-card">
          <div class="doc-icon"><svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg></div>
          <div class="doc-name" title="${escapeHtml(d.name)}">${escapeHtml(d.name)}</div>
          <div class="doc-meta">${escapeHtml(d.category || 'inne')} · ${escapeHtml(d.mime_type || 'plik')} · ${(Number(d.size_bytes || 0) / 1024).toFixed(0)} kB · ${fmtDate(d.uploaded_at)}</div>
          <div class="doc-workflow-line">${documentWorkflowChip(d.workflow_status)}</div>
          <div class="doc-actions">
            <a href="/api/documents/${d.id}/download" download>Pobierz</a>
            <button onclick="deleteContractDocument(${d.id}, ${id})">Usuń</button>
          </div>
        </div>`,
        )
        .join('')}
    </div>`
    : emptyState('Brak dokumentów najmu.', 'Dodaj dokument bazowy, protokół albo inny plik do tej umowy.');

  const body = `
    <div class="contract-doc-panel">
      <div class="contract-doc-summary">
        <div>
          <div class="contract-doc-title">${escapeHtml(contract.tenant_name || 'Umowa')}</div>
          <div class="contract-doc-meta">${escapeHtml(contract.property_name || '—')} · ${fmtDate(contract.start_date)} - ${fmtDate(terms.end_date)}</div>
        </div>
        ${contractStatusChip(contract.lifecycle_status || contract.status, terms.end_date, contract.workflow_stage, contract.start_date)}
      </div>
      <form id="contract-doc-form" class="form-grid compact">
        <div class="form-row"><label>Rodzaj dokumentu</label><select id="contract-doc-category"><option value="umowa">Umowa bazowa</option><option value="protokol">Protokół</option><option value="inne">Inny dokument</option></select></div>
        <div class="form-row"><label>Status przy dodaniu</label><select id="contract-doc-status"><option value="signed">Podpisany</option><option value="uploaded">Nowy / do obiegu</option></select></div>
        <div class="form-row full"><label>Dokument PDF/JPG/PNG</label><input id="contract-doc-file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"></div>
        <div class="form-row full"><label>Nazwa dokumentu</label><input id="contract-doc-name" value="${escapeHtml(`Umowa podpisana - ${contract.tenant_name || ''}`.trim())}"></div>
      </form>
      <div class="contract-doc-list">${list}</div>
    </div>`;
  const m = modal({
    title: 'Umowa i aneksy',
    body,
    wide: true,
    footer: `
      <button class="tb-btn tb-ghost" id="contract-doc-close">Zamknij</button>
      <button class="tb-btn tb-ghost" id="contract-add-amendment">＋ Dodaj aneks</button>
      <button class="tb-btn tb-primary" id="contract-doc-upload">Dodaj dokument</button>`,
  });
  m.root.querySelector('#contract-doc-close').onclick = m.close;
  m.root.querySelector('#contract-add-amendment').onclick = () => {
    m.close();
    openTenantAmendmentForm(contract.tenant_id, id);
  };
  m.root.querySelector('#contract-doc-upload').onclick = async () => {
    const file = m.root.querySelector('#contract-doc-file').files[0];
    if (!file) return toast('Wybierz plik PDF albo JPG', 'err');
    const fd = new FormData();
    fd.append('file', file);
    fd.append('name', m.root.querySelector('#contract-doc-name').value || file.name);
    fd.append('category', m.root.querySelector('#contract-doc-category').value);
    fd.append('workflow_status', m.root.querySelector('#contract-doc-status').value);
    try {
      await Api.upload(`/contracts/${id}/documents`, fd);
      toast('Dokument zapisany');
      m.close();
      openContractDocuments(id);
      render();
    } catch (e) {
      toast(e.message || 'Błąd uploadu', 'err');
    }
  };
};

window.deleteContractDocument = function (docId, contractId) {
  confirmDialog({
    title: 'Usuń dokument',
    message: 'Plik zostanie usunięty z serwera i odpięty od umowy.',
    danger: true,
    onYes: async () => {
      await Api.del(`/documents/${docId}`);
      toast('Usunięto dokument', 'info');
      openContractDocuments(contractId);
      render();
    },
  });
};
