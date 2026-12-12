// ═══════════════════════ NAJEMCY ═══════════════════════
async function renderTenants(root) {
  const fromP = shiftPeriod(State.period, -11);
  const [tenants, props, payments] = await Promise.all([
    Api.get('/tenants'),
    Api.get('/properties'),
    Api.get(`/payments?from_period=${fromP}&to_period=${State.period}`),
  ]);

  const stStatus = State.tenantsStatus || 'active';
  const stQ = State.tenantsQ || '';
  const stProp = State.tenantsProp || '';

  const payByT = {};
  for (const p of payments) {
    if (p.tenant_id) (payByT[p.tenant_id] = payByT[p.tenant_id] || []).push(p);
  }

  let filtered = tenants.slice();
  if (stStatus !== 'all') filtered = filtered.filter((t) => t.status === stStatus);
  if (stProp) filtered = filtered.filter((t) => String(t.property_id) === String(stProp));
  if (stQ) {
    const q = stQ.toLowerCase();
    filtered = filtered.filter(
      (t) =>
        (t.name || '').toLowerCase().includes(q) ||
        (t.unit_name || '').toLowerCase().includes(q) ||
        (t.unit_code || '').toLowerCase().includes(q) ||
        (t.property_name || '').toLowerCase().includes(q),
    );
  }
  filtered.sort((a, b) => (a.contract_end || '9999').localeCompare(b.contract_end || '9999'));

  // Grupowanie po nieruchomości
  const byProp = {};
  for (const t of filtered) {
    const key = t.property_name || '— bez przypisania —';
    (byProp[key] = byProp[key] || []).push(t);
  }
  const propNames = Object.keys(byProp).sort();

  const active = tenants.filter((t) => t.status === 'active');
  setTopbar(
    VIEW_TITLES.najemcy,
    `${active.length} aktywnych · ${tenants.length} w bazie`,
    `<button class="tb-btn tb-primary" id="btn-add"><svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>Dodaj najemcę</button>`,
  );

  root.innerHTML = `
    <div class="toolbar">
      <div class="search-box"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input id="ten-q" placeholder="Szukaj najemcy, lokalu, telefonu…" value="${escapeHtml(stQ)}"></div>
      <div class="fsep"></div>
      <div class="fgroup"><span class="flbl">Status:</span>
        ${[
          ['active', 'Aktywni'],
          ['inactive', 'Historyczni'],
          ['all', 'Wszyscy'],
        ]
          .map(([v, l]) => `<button class="ftab ${stStatus === v ? 'on' : ''}" data-ts="${v}">${l}</button>`)
          .join('')}
      </div>
      <div class="fsep"></div>
      <div class="fgroup"><span class="flbl">Nieruchomość:</span>
        <button class="ftab ${!stProp ? 'on' : ''}" data-tp="">Wszystkie</button>
        ${props.map((p) => `<button class="ftab ${String(stProp) === String(p.id) ? 'on' : ''}" data-tp="${p.id}">${escapeHtml(p.name)}</button>`).join('')}
      </div>
      <div style="margin-left:auto;font-size:12px;color:var(--text-subtle)">${filtered.length} z ${tenants.length}</div>
    </div>

    <div class="tenant-bento">
      <div style="display:flex;flex-direction:column;gap:14px;min-width:0">
        ${
          filtered.length === 0
            ? `<div class="gc">${emptyState('Brak najemców pasujących do filtrów.')}</div>`
            : propNames
                .map((propName) => {
                  const list = byProp[propName];
                  const groupRent = list
                    .filter((t) => t.status === 'active')
                    .reduce((s, t) => s + (t.contract_rent || 0) + (t.contract_media || 0), 0);
                  return `<div class="gc">
              <div class="ch">
                <div><div class="ch-title">${escapeHtml(propName)}</div>
                  <div class="ch-sub">${list.length} ${list.length === 1 ? 'najemca' : 'najemców'}${groupRent ? ` · ${fmtPLN(groupRent)} zł/mies (aktywni)` : ''}</div></div>
              </div>
              <div class="tenant-rows">
                <div class="tenant-row tenant-row-head">
                  <div></div>
                  <div>Najemca</div>
                  <div>Lokal</div>
                  <div>Dokument do</div>
                  <div>Terminowość</div>
                  <div>Czynsz</div>
                  <div>Status</div>
                </div>
                ${list.map((t) => tenantRow(t, payByT[t.id] || [])).join('')}
              </div>
            </div>`;
                })
                .join('')
        }
      </div>

      <div style="display:flex;flex-direction:column;gap:12px">
        <div class="gc">
          <div class="ch"><div><div class="ch-title">Terminowość wpłat (12m)</div><div class="ch-sub">na podstawie statusów płatności</div></div></div>
          <div style="padding:14px 18px;display:flex;flex-direction:column;gap:10px">
            ${active
              .map((t) => {
                const ps = payByT[t.id] || [];
                const paid = ps.filter((p) => p.status === 'paid').length;
                const pct = ps.length ? Math.round((paid / ps.length) * 100) : 0;
                const color = pct >= 90 ? 'emerald' : pct >= 70 ? 'amber' : 'rose';
                return `<div style="display:flex;align-items:center;gap:10px">
                ${avatar(t.name)}
                <span style="flex:1;font-size:13px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(t.name)}</span>
                <div style="flex:1;height:4px;background:rgba(255,255,255,0.06);border-radius:2px;min-width:60px"><div style="width:${pct}%;height:4px;background:var(--${color});border-radius:2px;${pct === 100 ? 'box-shadow:0 0 6px rgba(16,185,129,0.4)' : ''}"></div></div>
                <span style="font-family:var(--mono);font-size:12px;color:var(--${color});margin-left:6px;min-width:36px;text-align:right">${pct}%</span>
              </div>`;
              })
              .join('')}
          </div>
        </div>

        <div class="gc">
          <div class="ch"><div><div class="ch-title">Terminy umów</div><div class="ch-sub">${active.length} formalnie aktywnych</div></div></div>
          ${active
            .filter((t) => t.contract_end)
            .sort((a, b) => a.contract_end.localeCompare(b.contract_end))
            .slice(0, 8)
            .map((t) => {
              const days = Math.ceil((new Date(t.contract_end) - Date.now()) / 86400000);
              const status = contractStatusState(
                t.contract_lifecycle_status || 'active',
                t.contract_end,
                t.contract_workflow_stage,
                t.contract_start,
              );
              const continued = status.label === 'Na czas nieokreślony';
              const iconCls = continued ? 'emerald' : days < 0 ? 'rose' : days <= 30 ? 'amber' : 'emerald';
              return `<div class="cl-item" onclick="openTenantDetails(${t.id})">
              <div class="cl-icon" style="background:var(--${iconCls}-l);color:var(--${iconCls})"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/></svg></div>
              <div class="cl-copy"><div class="cl-name">${escapeHtml(t.name)}</div><div class="cl-meta">${continued ? `Termin dokumentu: ${fmtDate(t.contract_end)}` : `${fmtDate(t.contract_end)} · ${days < 0 ? `${-days} dni po terminie` : `${days} dni`}`}</div></div>
              ${chip(status.cls, status.label, status.label === 'Aktywna')}
            </div>`;
            })
            .join('')}
        </div>
      </div>
    </div>`;

  document.getElementById('btn-add').onclick = () => editTenant(null);
  const q = document.getElementById('ten-q');
  let qt;
  q.oninput = () => {
    clearTimeout(qt);
    qt = setTimeout(() => {
      State.tenantsQ = q.value.trim();
      render();
    }, 350);
  };
  document.querySelectorAll('[data-ts]').forEach(
    (b) =>
      (b.onclick = () => {
        State.tenantsStatus = b.dataset.ts;
        render();
      }),
  );
  document.querySelectorAll('[data-tp]').forEach(
    (b) =>
      (b.onclick = () => {
        State.tenantsProp = b.dataset.tp;
        render();
      }),
  );
}

function tenantRow(t, payments) {
  const monthly = (t.contract_rent || 0) + (t.contract_media || 0);
  const paid = payments.filter((p) => p.status === 'paid').length;
  const pct = payments.length ? Math.round((paid / payments.length) * 100) : 0;
  const endChip = t.contract_id
    ? contractStatusChip(
        t.contract_lifecycle_status || 'active',
        t.contract_end,
        t.contract_workflow_stage,
        t.contract_start,
      )
    : chip('chip-n', t.status === 'active' ? 'Brak aktywnej umowy' : 'Historyczny');
  const contractState = t.contract_id
    ? contractStatusState(
        t.contract_lifecycle_status || 'active',
        t.contract_end,
        t.contract_workflow_stage,
        t.contract_start,
      )
    : null;
  const isWarn = contractState && ['Wygasa', 'Po terminie'].includes(contractState.label);
  const pctColor = pct >= 90 ? 'emerald' : pct >= 70 ? 'amber' : 'rose';
  const endStr = t.contract_end ? fmtDate(t.contract_end) + (isWarn ? ' ⚠' : '') : '—';
  return `
    <div class="tenant-row${isWarn ? ' tenant-row-warn' : ''}" onclick="openTenantDetails(${t.id})">
      <div>${(() => {
        const [bg, fg] = colorForName(t.name);
        return `<div class="tc-av" style="background:${bg};color:${fg}">${avatarInitial(t.name)}</div>`;
      })()}</div>
      <div class="tr-cell">
        <div class="tr-val">${escapeHtml(t.name)}</div>
        <div class="tr-mini">${escapeHtml(t.phone || t.email || '—')}</div>
      </div>
      <div class="tr-cell">
        <div class="tr-val">${escapeHtml(t.property_name || '—')}</div>
        <div class="tr-mini">${escapeHtml(t.unit_code || t.unit_name || 'brak lokalu')}</div>
      </div>
      <div class="tr-cell"><div class="tr-val ${isWarn ? 'warn' : ''}">${escapeHtml(endStr)}</div></div>
      <div class="tr-cell"><div class="tr-val" style="color:var(--${pctColor})">${pct}% (${paid}/${payments.length})</div></div>
      <div class="tr-cell"><div class="tr-rent">${fmtPLN(monthly)} zł</div></div>
      <div class="tr-cell tr-status">${endChip}<span class="tc-cta">Szczegóły →</span></div>
    </div>`;
}

window.editTenant = async function (id) {
  const units = await Api.get('/units');
  let initial = { status: 'active' };
  if (id) initial = await Api.get(`/tenants/${id}`);
  formModal({
    title: id ? `Edytuj: ${initial.name}` : 'Nowy najemca',
    wide: true,
    fields: [
      { name: 'name', label: 'Imię/Nazwisko', required: true, full: true },
      { name: 'email', label: 'Email', type: 'email' },
      { name: 'phone', label: 'Telefon' },
      { name: 'sms_consent', label: 'Zgoda na SMS', type: 'checkbox', default: false },
      { name: 'sms_disabled', label: 'Wyłącz powiadomienia SMS', type: 'checkbox', default: false },
      {
        name: 'current_unit_id',
        label: 'Lokal',
        type: 'select',
        options: [
          { value: '', label: '—' },
          ...units.map((u) => ({ value: u.id, label: `${u.property_name} · ${u.name}` })),
        ],
      },
      {
        name: 'status',
        label: 'Status',
        type: 'select',
        options: [
          { value: 'active', label: 'Aktywny' },
          { value: 'inactive', label: 'Historyczny' },
        ],
      },
      { name: 'notes', label: 'Notatka', type: 'textarea', full: true },
    ],
    initial,
    onSubmit: async (b) => {
      if (id) await Api.put(`/tenants/${id}`, b);
      else await Api.post('/tenants', b);
      toast(id ? 'Zaktualizowano dane najemcy' : 'Dodano najemcę');
      render();
    },
  });
};
