// ═══════════════════════ NIERUCHOMOŚCI ═══════════════════════
async function renderProperties(root) {
  const fromP = shiftPeriod(State.period, -11);
  const [props, allUnits, contracts, payments] = await Promise.all([
    Api.get('/properties'),
    Api.get('/units'),
    Api.get('/contracts'),
    Api.get(`/payments?from_period=${fromP}&to_period=${State.period}`),
  ]);

  const activeProperties = props.filter((p) => !p.archived_at);
  const activeUnits = allUnits.filter((u) => !u.is_archived);
  const totalRent = activeUnits.reduce((sum, unit) => {
    const contract = contracts.find(
      (item) => (item.lifecycle_status || item.status) === 'active' && item.unit_id === unit.id,
    );
    return sum + (contract ? contractTerms(contract).rent : unit.base_rent || 0);
  }, 0);
  const totalMedia = activeUnits.reduce((sum, unit) => {
    const contract = contracts.find(
      (item) => (item.lifecycle_status || item.status) === 'active' && item.unit_id === unit.id,
    );
    return sum + (contract ? contractTerms(contract).media_advance : unit.base_media || 0);
  }, 0);
  const occupied = allUnits.filter((u) => u.status === 'rented').length;
  const ending30 = contracts.filter((c) => {
    const endDate = contractTerms(c).end_date;
    if (c.status !== 'active' || !endDate) return false;
    const days = (new Date(endDate) - Date.now()) / 86400000;
    return days >= 0 && days <= 30;
  });

  setTopbar(
    VIEW_TITLES.nieruchomosci,
    `${activeProperties.length} nieruchomości · ${activeUnits.length} lokali`,
    `<button class="tb-btn tb-primary" id="btn-add-prop"><svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>Dodaj nieruchomość</button>`,
  );

  root.innerHTML = `
    <div class="kpi-strip">
      <div class="kpi-hero">
        <div class="kh-label">Łączny czynsz / mies.</div>
        <div class="kh-val">${fmtPLN(totalRent + totalMedia)}<span class="kh-unit">PLN</span></div>
        <div class="kh-sub">${activeProperties.length} nieruchomości · ${activeUnits.length} lokali</div>
      </div>
      <div class="kpi-sm">
        <div class="ks-icon ki-c"><svg viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg></div>
        <div class="ks-label">Nieruchomości</div>
        <div class="ks-val">${activeProperties.length}</div>
        <div class="ks-delta delta-n">aktywnych</div>
      </div>
      <div class="kpi-sm">
        <div class="ks-icon ki-e"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg></div>
        <div class="ks-label">Zajęte lokale</div>
        <div class="ks-val">${occupied}<span class="ks-unit">/ ${activeUnits.length}</span></div>
        ${chip(occupied === allUnits.length ? 'chip-e' : 'chip-a', allUnits.length ? Math.round((occupied / allUnits.length) * 100) + '%' : '0%', occupied === allUnits.length)}
      </div>
      <div class="kpi-sm">
        <div class="ks-icon ki-v"><svg viewBox="0 0 24 24"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 1 0 0 7h5a3.5 3.5 0 1 1 0 7H6"/></svg></div>
        <div class="ks-label">Czynsz / mies.</div>
        <div class="ks-val">${fmtPLN(totalRent)}<span class="ks-unit">PLN</span></div>
        <div class="ks-delta delta-n">media: ${fmtPLN(totalMedia)} zł</div>
      </div>
      <div class="kpi-sm">
        <div class="ks-icon ki-a"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/></svg></div>
        <div class="ks-label">Umów wygasa</div>
        <div class="ks-val">${ending30.length}</div>
        <div class="ks-delta ${ending30.length ? 'delta-dn' : 'delta-n'}">w ciągu 30 dni</div>
      </div>
    </div>

    ${props
      .map((p) =>
        renderPropertyCard(
          p,
          allUnits.filter((u) => u.property_id === p.id),
          contracts,
          payments,
        ),
      )
      .join('')}`;

  document.getElementById('btn-add-prop').onclick = () => editProperty(null);
  // Nazwa nieruchomości pozostaje wyłącznie w stanie JavaScript, nigdy w HTML.
  root.querySelectorAll('[data-delete-property-id]').forEach((button) => {
    const id = Number(button.dataset.deletePropertyId);
    button.addEventListener('click', () => {
      const property = props.find((p) => p.id === id);
      if (property) deleteProperty(id, property.name);
    });
  });
}

function renderPropertyCard(p, units, contracts, payments) {
  if (p.archived_at) {
    const unitIds = new Set(units.map((u) => u.id));
    const history = payments.filter((payment) => unitIds.has(payment.unit_id));
    const agreements = contracts.filter((contract) => unitIds.has(contract.unit_id));
    return `<div class="gc">
      <div class="ch"><div><div class="ch-title">${escapeHtml(p.name)} · Archiwum</div><div class="ch-sub">${escapeHtml(p.address || p.district || '—')}</div></div>
        <button class="tb-btn tb-ghost" type="button" data-delete-property-id="${p.id}" title="Przywróć">Przywróć</button></div>
      <div class="prop-detail-col">
        <p>Rozliczenia i dokumenty pozostają dostępne. Nieruchomość jest wyłączona z nowych automatycznych naliczeń.</p>
        <h3>Umowy i dokumenty</h3>
        ${agreements.map((contract) => '<p>' + escapeHtml(history.find((row) => row.contract_id === contract.id)?.tenant_name || contract.tenant_name || '—') + ' · umowa #' + contract.id + ' · ' + escapeHtml(contract.start_date || '—') + ' – ' + escapeHtml(contractTerms(contract).end_date || 'bez daty końca') + ' <button class="tb-btn tb-ghost" onclick="openContractDocuments(' + contract.id + ')">Dokumenty umowy</button></p>').join('') || '<p>Brak umów.</p>'}
        <a class="tb-btn tb-ghost" href="#dokumenty">Wszystkie dokumenty</a>
        <h3>Historia należności i wpłat · wybrany zakres 12 miesięcy</h3>
        <div style="overflow-x:auto"><table class="t"><thead><tr><th>Okres</th><th>Najemca</th><th>Lokal</th><th>Należność</th><th>Wpłacono</th><th>Saldo</th></tr></thead><tbody>
        ${history.map((row) => '<tr><td>' + escapeHtml(row.period) + '</td><td>' + escapeHtml(row.tenant_name || '—') + '</td><td>' + escapeHtml(row.unit_code || row.unit_name || '—') + '</td><td>' + fmtPLN(paymentExpectedTotal(row)) + ' zł</td><td>' + fmtPLN(row.total_paid) + ' zł</td><td>' + fmtPLN(row.balance) + ' zł</td></tr>').join('')}
        </tbody></table></div>
      </div></div>`;
  }

  const contractByUnit = {};
  for (const c of contracts) {
    if ((c.lifecycle_status || c.status) !== 'active') continue;
    const cur = contractByUnit[c.unit_id];
    if (!cur || (c.start_date || '') > (cur.start_date || '')) contractByUnit[c.unit_id] = c;
  }
  const occupied = units.filter((u) => u.status === 'rented').length;
  const totalRent = units.reduce(
    (s, u) => s + (contractByUnit[u.id] ? contractTerms(contractByUnit[u.id]).rent : (u.base_rent ?? 0)),
    0,
  );
  const totalMedia = units.reduce(
    (s, u) =>
      s + (contractByUnit[u.id] ? contractTerms(contractByUnit[u.id]).media_advance : (u.base_media ?? 0)),
    0,
  );

  // Single-unit property → uproszczony szczegół
  if (units.length <= 1) {
    const u = units[0];
    const c = u ? contractByUnit[u.id] : null;
    const tenantName = u ? u.tenant_name : null;
    const terms = c ? contractTerms(c) : null;
    const rent = terms ? terms.rent : u ? u.base_rent : 0;
    const media = terms ? terms.media_advance : u ? u.base_media : 0;
    const total = rent + media;
    return `
      <div class="gc">
        <div class="ch">
          <div><div class="ch-title">${escapeHtml(p.name)}${p.archived_at ? ' · Archiwum' : ''}</div><div class="ch-sub">${escapeHtml(p.address || p.district || '—')}</div></div>
          <div style="display:flex;gap:6px;align-items:center">
            ${chip(occupied ? 'chip-e' : 'chip-n', occupied ? 'Zajęta' : 'Wolna', !!occupied)}
            <button class="icon-btn" onclick="editProperty(${p.id})" title="Edytuj"><svg viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>
            <button class="icon-btn danger" type="button" data-delete-property-id="${p.id}" title="${p.archived_at ? 'Przywróć' : p.has_history ? 'Archiwizuj' : 'Usuń'}"><svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/></svg></button>
          </div>
        </div>
        <div class="prop-detail">
          <div class="prop-detail-col">
            <div style="font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.7px;color:var(--text-subtle);margin-bottom:14px">Finansowe (z umowy)</div>
            <div class="prop-detail-grid">
              <div><div class="prop-detail-stat-lbl">Czynsz</div><div class="prop-detail-stat-val">${fmtPLN(rent)} zł</div></div>
              <div><div class="prop-detail-stat-lbl">Media</div><div class="prop-detail-stat-val">${fmtPLN(media)} zł</div></div>
              <div><div class="prop-detail-stat-lbl">Łącznie</div><div class="prop-detail-stat-val" style="color:var(--emerald)">${fmtPLN(total)} zł</div></div>
              <div><div class="prop-detail-stat-lbl">Kaucja</div><div class="prop-detail-stat-val">${fmtPLN(c ? c.deposit : 0)} zł</div></div>
              <div><div class="prop-detail-stat-lbl">Termin</div><div class="prop-detail-stat-val">${terms?.pay_by_day ? 'do ' + terms.pay_by_day + '.' : '—'}</div></div>
            </div>
          </div>
          <div class="prop-detail-col">
            <div style="font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.7px;color:var(--text-subtle);margin-bottom:14px">Najemca</div>
            ${
              tenantName
                ? `
              <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;min-width:0">
                ${avatarLg(tenantName)}
                <div style="flex:1;min-width:0;overflow:hidden"><div style="font-size:15px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(tenantName)}</div>
                  <div style="font-size:12px;color:var(--text-subtle);margin-top:2px">${contractStatusState(c.lifecycle_status || c.status, terms?.end_date, c.workflow_stage, c.start_date).label}${terms?.end_date ? ` · umowa do ${fmtDate(terms.end_date)}` : ''}</div></div>
                ${contractStatusChip(c.lifecycle_status || c.status, terms?.end_date, c.workflow_stage, c.start_date)}
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                <button class="tb-btn tb-ghost" onclick="openTenantDetails(${u.tenant_id})" style="font-size:12px">Najemca</button>
                ${c ? `<button class="tb-btn tb-ghost" onclick="editContract(${c.id})" style="font-size:12px">Umowa</button>` : ''}
                ${c ? `<button class="tb-btn tb-ghost" onclick="endContractFlow(${c.id})" style="font-size:12px">Zakończ najem</button>` : ''}
                <button class="tb-btn tb-ghost" onclick="tenantTurnover(${u.id}, ${c ? c.id : 'null'})" style="font-size:12px">Zmień najemcę</button>
                <button class="tb-btn tb-ghost" onclick="editUnit(${u.id})" style="font-size:12px">Lokal</button>
              </div>`
                : `<div style="color:var(--text-subtle);font-style:italic">— lokal niewynajęty —</div>`
            }
            ${!tenantName && u ? `<div style="margin-top:14px"><button class="tb-btn tb-primary" onclick="tenantTurnover(${u.id}, null)" style="font-size:12px">Dodaj najemcę</button></div>` : ''}
          </div>
        </div>
      </div>`;
  }

  // Multi-unit (Chrobrego) → podsumowanie + lista pokoi
  const totalDeposit = units.reduce((s, u) => s + ((contractByUnit[u.id] || {}).deposit || 0), 0);
  const totalMonthly = totalRent + totalMedia;
  // Termin: jeśli wszyscy mają ten sam pay_by_day, pokaż go; inaczej "różne"
  const days = new Set(
    units
      .map((u) => (contractByUnit[u.id] ? contractTerms(contractByUnit[u.id]).pay_by_day : null))
      .filter((d) => d != null),
  );
  const termLbl = days.size === 0 ? '—' : days.size === 1 ? `do ${[...days][0]}.` : 'różne';
  const ends = units
    .map((u) => (contractByUnit[u.id] ? contractTerms(contractByUnit[u.id]).end_date : null))
    .filter(Boolean)
    .sort();
  const earliestEnd = ends[0];

  return `
    <div class="gc">
      <div class="ch">
        <div><div class="ch-title">${escapeHtml(p.name)}</div><div class="ch-sub">${units.length} lokali · ${escapeHtml(p.address || p.district || '—')}</div></div>
        <div style="display:flex;gap:6px;align-items:center">
          ${chip('chip-c', `${occupied}/${units.length} zajętych`)}
          <button class="icon-btn" onclick="editProperty(${p.id})" title="Edytuj"><svg viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>
          <button class="icon-btn danger" type="button" data-delete-property-id="${p.id}" title="Usuń"><svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/></svg></button>
        </div>
      </div>
      <div class="prop-detail-col" style="border-bottom:1px solid var(--border)">
        <div style="font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.7px;color:var(--text-subtle);margin-bottom:14px">Finansowe (z umów aktywnych)</div>
        <div class="prop-detail-grid">
          <div><div class="prop-detail-stat-lbl">Czynsz</div><div class="prop-detail-stat-val">${fmtPLN(totalRent)} zł</div></div>
          <div><div class="prop-detail-stat-lbl">Media</div><div class="prop-detail-stat-val">${fmtPLN(totalMedia)} zł</div></div>
          <div><div class="prop-detail-stat-lbl">Łącznie</div><div class="prop-detail-stat-val" style="color:var(--emerald)">${fmtPLN(totalMonthly)} zł</div></div>
          <div><div class="prop-detail-stat-lbl">Kaucja (suma)</div><div class="prop-detail-stat-val">${fmtPLN(totalDeposit)} zł</div></div>
          <div><div class="prop-detail-stat-lbl">Termin</div><div class="prop-detail-stat-val">${escapeHtml(termLbl)}</div></div>
          ${earliestEnd ? `<div><div class="prop-detail-stat-lbl">Najbliższy koniec umowy</div><div class="prop-detail-stat-val" style="font-size:14px">${fmtDate(earliestEnd)}</div></div>` : ''}
        </div>
      </div>
      <div class="rooms-list">
        <div class="rooms-row head">
          <div>Pokój</div><div>Najemca</div><div class="rr-col-status">Status</div>
          <div class="rr-col-rent">Czynsz</div><div class="rr-col-media">Media</div>
          <div>Łącznie</div><div class="rr-col-end">Dokument do</div><div></div>
        </div>
        ${units
          .map((u) => {
            const c = contractByUnit[u.id];
            const terms = c ? contractTerms(c) : null;
            const rent = terms ? terms.rent : u.base_rent || 0;
            const media = terms ? terms.media_advance : u.base_media || 0;
            const total = rent + media;
            const status = c
              ? contractStatusState(
                  c.lifecycle_status || c.status,
                  terms?.end_date,
                  c.workflow_stage,
                  c.start_date,
                )
              : null;
            const isWarn = status && ['Wygasa', 'Po terminie'].includes(status.label);
            return `<div class="rooms-row">
            <div class="rr-code">${escapeHtml(u.code || u.name || '—')}</div>
            <div class="rr-tenant">${u.tenant_name ? `${avatar(u.tenant_name)}<span class="t-name">${escapeHtml(u.tenant_name)}</span>` : '<span style="color:var(--text-subtle);font-style:italic">— wolny —</span>'}</div>
            <div class="rr-col-status">${u.tenant_name && c ? contractStatusChip(c.lifecycle_status || c.status, terms?.end_date, c.workflow_stage, c.start_date) : chip('chip-n', 'Wolny')}</div>
            <div class="rr-num rr-col-rent">${fmtPLN(rent)} zł</div>
            <div class="rr-num rr-col-media">${fmtPLN(media)} zł</div>
            <div class="${isWarn ? 'rr-num-a' : 'rr-num-e'}">${fmtPLN(total)} zł</div>
            <div class="rr-num rr-col-end" style="${isWarn ? 'color:var(--amber)' : ''}">${terms?.end_date ? fmtDate(terms.end_date) + (isWarn ? ' ⚠' : '') : '—'}</div>
            <div class="rr-actions">
              ${c ? `<button class="tb-btn tb-ghost" onclick="endContractFlow(${c.id})" title="Zakończ najem" style="font-size:11px;padding:0 8px;height:30px">Zakończ</button>` : ''}
              <button class="tb-btn ${c ? 'tb-ghost' : 'tb-primary'}" onclick="tenantTurnover(${u.id}, ${c ? c.id : 'null'})" title="${c ? 'Zmień najemcę' : 'Dodaj najemcę'}" style="font-size:11px;padding:0 8px;height:30px">${c ? 'Zmień' : 'Dodaj'}</button>
              <button class="icon-btn" onclick="editUnit(${u.id})" title="Edytuj lokal"><svg viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>
              ${c ? `<button class="icon-btn" onclick="editContract(${c.id})" title="Edytuj umowę"><svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg></button>` : ''}
              ${u.tenant_id ? `<button class="icon-btn" onclick="openTenantDetails(${u.tenant_id})" title="Najemca"><svg viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></button>` : ''}
            </div>
          </div>`;
          })
          .join('')}
        <div class="rooms-row foot">
          <div></div><div style="font-size:13px">Suma</div><div class="rr-col-status"></div>
          <div class="rr-num rr-col-rent">${fmtPLN(totalRent)} zł</div>
          <div class="rr-num rr-col-media">${fmtPLN(totalMedia)} zł</div>
          <div class="rr-num-e" style="font-size:13px">${fmtPLN(totalRent + totalMedia)} zł</div>
          <div class="rr-col-end"></div><div></div>
        </div>
      </div>
    </div>`;
}

window.deleteProperty = async function (id, name) {
  const property = await Api.get('/properties/' + id);
  const archive = property.has_history;
  const restore = !!property.archived_at;
  confirmDialog({
    title: restore ? 'Przywróć nieruchomość' : archive ? 'Archiwizuj nieruchomość' : 'Usuń nieruchomość',
    message: restore
      ? `Przywrócić ${name} do bieżącej obsługi?`
      : archive
        ? `Archiwizować ${name}? Rozliczenia, umowy i dokumenty pozostaną dostępne. Nie powstaną nowe automatyczne należności.`
        : `Usunąć "${name}" wraz z lokalami?`,
    danger: !restore,
    onYes: async () => {
      if (restore || archive) await Api.post(`/properties/${id}/${restore ? 'restore' : 'archive'}`, {});
      else await Api.del(`/properties/${id}`);
      toast(
        restore ? 'Przywrócono nieruchomość' : archive ? 'Zarchiwizowano nieruchomość' : 'Usunięto',
        'info',
      );
      render();
    },
  });
};

window.editProperty = async function (id) {
  if (id) {
    const initial = await Api.get(`/properties/${id}`);
    formModal({
      title: `Edytuj: ${initial.name}`,
      fields: [
        { name: 'name', label: 'Nazwa', required: true },
        {
          name: 'type',
          label: 'Typ',
          type: 'select',
          options: [
            { value: 'mieszkanie', label: 'Mieszkanie' },
            { value: 'pokoje', label: 'Pokoje na wynajem' },
            { value: 'inne', label: 'Inne' },
          ],
        },
        { name: 'address', label: 'Adres', full: true },
        { name: 'district', label: 'Dzielnica' },
        { name: 'notes', label: 'Notatki', type: 'textarea', full: true },
      ],
      initial,
      onSubmit: async (b) => {
        await Api.put(`/properties/${id}`, b);
        toast('Zaktualizowano nieruchomość');
        render();
      },
    });
    return;
  }

  // Nowa nieruchomość — modal z dynamicznymi polami zależnymi od typu
  const html = `
    <div class="form-grid" id="np-form">
      <div class="form-row full"><label>Nazwa</label><input name="name" placeholder="np. Kościelna 30/21" required></div>
      <div class="form-row full">
        <label>Typ nieruchomości</label>
        <select name="type" id="np-type">
          <option value="mieszkanie">Mieszkanie (jeden lokal)</option>
          <option value="pokoje">Pokoje na wynajem (wielopokojowa)</option>
          <option value="inne">Inne</option>
        </select>
      </div>
      <div class="form-row full"><label>Adres</label><input name="address" placeholder="ulica, miasto"></div>
      <div class="form-row"><label>Dzielnica</label><input name="district"></div>

      <div class="form-row full" id="np-rooms-row" style="display:none">
        <label>Liczba pokoi <span style="color:var(--violet)">★</span></label>
        <input name="rooms_count" type="number" min="2" max="50" value="6" style="font-size:18px;font-weight:700">
        <div class="hint">Aplikacja utworzy automatycznie pokoje <strong>P1, P2, …, PN</strong> dla każdego z lokali. Min 2, max 50.</div>
      </div>

      <div class="form-row" id="np-rent-row">
        <label>Czynsz / lokal [PLN]</label>
        <input name="base_rent" type="number" step="0.01" value="0">
        <div class="hint" id="np-rent-hint">Domyślny czynsz pojedynczego lokalu.</div>
      </div>
      <div class="form-row" id="np-media-row">
        <label>Media / lokal [PLN]</label>
        <input name="base_media" type="number" step="0.01" value="0">
      </div>

      <div class="form-row full"><label>Notatki</label><textarea name="notes" placeholder="opcjonalne"></textarea></div>

      <div class="form-row full" id="np-preview" style="background:var(--violet-l);border:1px solid rgba(139,92,246,0.3);border-radius:10px;padding:12px 14px;color:var(--violet);font-size:12.5px">
        Po zapisie zostanie utworzony <strong id="np-preview-text">1 lokal (Lokal — kod KR)</strong>.
      </div>
    </div>`;

  const m = modal({
    title: 'Nowa nieruchomość',
    body: html,
    wide: true,
    footer: `<button class="tb-btn tb-ghost" id="m-cancel">Anuluj</button>
             <button class="tb-btn tb-primary" id="m-save">Utwórz nieruchomość</button>`,
  });
  m.root.querySelector('#m-cancel').onclick = m.close;

  const form = m.root.querySelector('#np-form');
  const typeSel = form.querySelector('#np-type');
  const roomsRow = form.querySelector('#np-rooms-row');
  const roomsInput = roomsRow.querySelector('input[name="rooms_count"]');
  const previewText = form.querySelector('#np-preview-text');
  const rentHint = form.querySelector('#np-rent-hint');

  function refreshPreview() {
    const t = typeSel.value;
    if (t === 'pokoje') {
      const n = Math.max(2, Math.min(50, parseInt(roomsInput.value, 10) || 2));
      previewText.innerHTML = `<strong>${n} pokoi</strong> z kodami P1..P${n} (każdy z osobnym czynszem i mediami)`;
      rentHint.textContent = `Czynsz dla każdego z ${n} pokoi (możesz zmienić indywidualnie później).`;
    } else if (t === 'mieszkanie') {
      previewText.innerHTML = `<strong>1 lokal</strong> (nazwa: „Lokal", kod: KR)`;
      rentHint.textContent = 'Czynsz dla tego lokalu.';
    } else {
      previewText.innerHTML = `<strong>1 lokal</strong> (typ inny — bez auto-podziału)`;
      rentHint.textContent = 'Czynsz dla tego lokalu.';
    }
  }

  function updateVisibility() {
    if (typeSel.value === 'pokoje') {
      roomsRow.style.display = '';
    } else {
      roomsRow.style.display = 'none';
    }
    refreshPreview();
  }

  typeSel.onchange = updateVisibility;
  roomsInput.oninput = refreshPreview;
  updateVisibility();

  m.root.querySelector('#m-save').onclick = async () => {
    const b = {
      name: form.querySelector('input[name="name"]').value.trim(),
      type: typeSel.value,
      address: form.querySelector('input[name="address"]').value.trim() || null,
      district: form.querySelector('input[name="district"]').value.trim() || null,
      notes: form.querySelector('textarea[name="notes"]').value.trim() || null,
    };
    if (!b.name) {
      toast('Nazwa wymagana', 'err');
      return;
    }

    try {
      const created = await Api.post('/properties', b);
      const baseRent = +form.querySelector('input[name="base_rent"]').value || 0;
      const baseMedia = +form.querySelector('input[name="base_media"]').value || 0;

      if (b.type === 'pokoje') {
        const n = Math.max(2, Math.min(50, parseInt(roomsInput.value, 10) || 2));
        for (let i = 1; i <= n; i++) {
          await Api.post('/units', {
            property_id: created.id,
            name: `Pokój ${i}`,
            code: `P${i}`,
            base_rent: baseRent,
            base_media: baseMedia,
            status: 'vacant',
          });
        }
        toast(`Utworzono nieruchomość + ${n} pokoi`, 'ok', 3500);
      } else {
        await Api.post('/units', {
          property_id: created.id,
          name: 'Lokal',
          code: 'KR',
          base_rent: baseRent,
          base_media: baseMedia,
          status: 'vacant',
        });
        toast('Utworzono nieruchomość + 1 lokal', 'ok');
      }
      m.close();
      render();
    } catch (e) {
      toast(e.message || 'Błąd zapisu', 'err');
    }
  };
};

window.editUnit = async function (id, prefillPropertyId) {
  const props = await Api.get('/properties');
  let initial = { status: 'rented', base_rent: 0, base_media: 0 };
  if (id) initial = await Api.get(`/units/${id}`);
  else if (prefillPropertyId) initial.property_id = prefillPropertyId;
  formModal({
    title: id ? `Edytuj lokal: ${initial.name}` : 'Nowy lokal',
    fields: [
      {
        name: 'property_id',
        label: 'Nieruchomość',
        type: 'select',
        options: props.map((p) => ({ value: p.id, label: p.name })),
        required: true,
      },
      { name: 'name', label: 'Nazwa', required: true },
      { name: 'code', label: 'Kod (np. P1)' },
      { name: 'area_m2', label: 'Powierzchnia [m²]', type: 'number', step: '0.01' },
      { name: 'base_rent', label: 'Czynsz bazowy', type: 'number', step: '0.01' },
      { name: 'base_media', label: 'Media bazowo', type: 'number', step: '0.01' },
      {
        name: 'status',
        label: 'Status',
        type: 'select',
        options: [
          { value: 'rented', label: 'Wynajęty' },
          { value: 'vacant', label: 'Wolny' },
        ],
      },
      { name: 'notes', label: 'Notatki', type: 'textarea', full: true },
    ],
    initial,
    onSubmit: async (b) => {
      if (id) await Api.put(`/units/${id}`, b);
      else await Api.post('/units', b);
      toast(id ? 'Zaktualizowano lokal' : 'Dodano lokal');
      render();
    },
  });
};
