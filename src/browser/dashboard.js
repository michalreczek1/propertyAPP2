// ═══════════════════════ DASHBOARD ═══════════════════════
async function renderDashboard(root) {
  const [d, attention] = await Promise.all([
    Api.get(`/dashboard?period=${State.period}`),
    Api.get(`/assistant/attention?period=${State.period}`).catch(() => null),
  ]);
  const r = d.revenue,
    e = d.expenses,
    t = d.tax,
    occ = d.occupancy;
  const owner = d.net_for_owner;
  const mediaCosts = (e.by_category || [])
    .filter((row) => ['czynsz', 'prad', 'internet'].includes(row.category))
    .reduce((sum, row) => sum + (row.total || 0), 0);
  const noPayments = !d.current_payments || d.current_payments.length === 0;
  const paidCount = (d.current_payments || []).filter((p) => p.status === 'paid').length;
  const pendingCount = d.closure ? 0 : (d.current_payments || []).filter((p) => !p.closed_at).length;

  setTopbar(
    VIEW_TITLES.dashboard,
    `${periodLabel(State.period)} · wszystkie nieruchomości`,
    `<button class="tb-btn tb-primary" id="add-payment"><svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>Dodaj należność</button>`,
  );

  root.innerHTML = `
    ${
      noPayments
        ? `
      <div class="alert-banner ab-info">
        <div class="ab-icon"><svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg></div>
        <div class="ab-text"><div class="ab-title">Brak płatności za ${escapeHtml(periodLabel(State.period))}</div>
          <div class="ab-sub">Wygeneruj harmonogram dla aktywnych umów — kwoty z umów, status „oczekuje".</div></div>
        <button class="ab-action" id="gen-month">Generuj należności →</button>
      </div>`
        : ''
    }

    <div class="kpi-strip">
      <button type="button" class="kpi-hero revenue-card" id="dashboard-revenue" aria-haspopup="dialog" aria-label="Pokaż podsumowanie przychodu miesiąca">
        <span class="kh-label">Przychód miesiąca ${d.closure ? `(zamknięty v${d.closure.version}${d.closure.has_changes ? ' · oczekuje korekta' : ''})` : ''} <span class="live-dot"></span></span>
        <span class="kh-val">${fmtPLN(r.gross)}<span class="kh-unit">PLN</span></span>
        <span class="kh-delta">${deltaPill(r.delta_vs_prev)}</span>
        <span class="kh-sub">Suma należności · ${fmtPLN(r.expected || 0)} zł<br>Wpływy wg daty · ${fmtPLN(d.cash_flow.received)} zł</span>
      </button>
      <div class="kpi-sm">
        <div class="ks-icon ki-e"><svg viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg></div>
        <div class="ks-label">Obłożenie</div>
        <div class="ks-val">${occ.rented}<span class="ks-unit">/ ${occ.total}</span></div>
        ${chip(occ.total && occ.rented === occ.total ? 'chip-e' : 'chip-a', `${occ.total ? Math.round((occ.rented / occ.total) * 100) : 0}%`, occ.rented === occ.total)}
      </div>
      <div class="kpi-sm">
        <div class="ks-icon ki-c"><svg viewBox="0 0 24 24"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg></div>
        <div class="ks-label">Wpłaty na media</div>
        <div class="ks-val">${fmtPLN(r.media)}<span class="ks-unit">PLN</span></div>
        <div class="ks-delta delta-n">część wpłat</div>
      </div>
      <div class="kpi-sm">
        <div class="ks-icon ki-r"><svg viewBox="0 0 24 24"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg></div>
        <div class="ks-label">Media + czynsz w kosztach</div>
        <div class="ks-val dashboard-cell-edit" role="button" tabindex="0" data-dashboard-costs="media" aria-label="Edytuj koszty mediów i czynszu">${fmtPLN(mediaCosts)}<span class="ks-unit">PLN</span></div>
        <div class="ks-delta delta-n">czynsz + prąd + internet</div>
      </div>
      <div class="kpi-sm">
        <div class="ks-icon ki-v"><svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/></svg></div>
        <div class="ks-label">Podatek</div>
        <div class="ks-val dashboard-cell-edit" id="dashboard-tax" role="button" tabindex="0" aria-label="Edytuj podatek">${fmtPLN(t.podatek_suma || 0)}<span class="ks-unit">PLN</span></div>
        <div class="ks-delta delta-n">${t.rate || 0}% × ${fmtPLN(r.rent_paid || 0)} zł czynszu</div>
      </div>
      <div class="kpi-sm">
        <div class="ks-icon ki-c"><svg viewBox="0 0 24 24"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/></svg></div>
        <div class="ks-label">Netto właściciel</div>
        <div class="ks-val">${fmtPLN(owner)}<span class="ks-unit">PLN</span></div>
        <div class="ks-delta ${owner >= 0 ? 'delta-up' : 'delta-dn'}">po kosztach + podatku</div>
      </div>
    </div>

    <div class="dash-grid">
      <div class="gc">
        <div class="ch">
          <div><div class="ch-title">Wpłaty na należności</div>
            <div class="ch-sub">${escapeHtml(periodLabel(State.period))} · ${noPayments ? 'brak harmonogramu' : `${paidCount}/${d.current_payments.length} opłaconych · ${d.closure ? 'teraz ' : ''}${fmtPLN(d.current_payments.reduce((sum, p) => sum + Number(p.total_paid || 0), 0))} PLN`}</div></div>
          <div style="display:flex;gap:8px;align-items:center">
            ${pendingCount > 0 ? `<button class="tb-btn tb-primary" data-approve-month="${State.period}" style="font-size:12px;padding:6px 12px">Zamknij miesiąc (${pendingCount})</button>` : ''}
            <span class="ch-action" data-go="platnosci">Wszystkie →</span>
          </div>
        </div>
        ${
          noPayments
            ? `<div style="padding:24px">${emptyState('Brak płatności w tym okresie.', 'Kliknij „Generuj należności" w banerze powyżej.')}</div>`
            : `
        <div class="t-fluid">${paymentsTable(d.current_payments, false, true)}</div>`
        }
      </div>

      <div class="gc">
        <div class="ch"><div><div class="ch-title">Obłożenie</div><div class="ch-sub">${occ.by_contract ? 'Według umów · ' : ''}${fmtDate(occ.as_of)}</div></div>
          ${chip(occ.total && occ.rented === occ.total ? 'chip-e' : 'chip-a', `${occ.total ? Math.round((occ.rented / occ.total) * 100) : 0}%`, occ.rented === occ.total)}
        </div>
        <div class="occ-ring-wrap">
          ${occRingSvg(occ)}
          <div class="occ-mini-stats">
            <div class="oms"><div class="oms-val" style="color:var(--emerald)">${occ.rented}</div><div class="oms-lbl">Wynajęte</div></div>
            <div class="oms"><div class="oms-val" style="color:var(--text-subtle)">${occ.vacant}</div><div class="oms-lbl">Wolne</div></div>
          </div>
          <div class="occ-units">
            ${(d.units || [])
              .slice(0, 7)
              .map(
                (u) => `
              <div class="occ-unit">
                <div style="min-width:0;flex:1">
                  <div class="ou-room dashboard-cell-edit" role="button" tabindex="0" data-dashboard-property="${u.property_id}" aria-label="Edytuj nieruchomość">${escapeHtml(u.property_name || '—')} · ${escapeHtml(u.code || u.unit_name || '')}</div>
                  <div class="ou-name${u.tenant_id ? ' dashboard-cell-edit' : ''}" ${u.tenant_id ? `role="button" tabindex="0" data-dashboard-tenant="${u.tenant_id}" aria-label="Edytuj najemcę"` : ''} style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(u.tenant_name || (occ.by_contract ? 'Brak umowy' : '— wolne —'))}</div>
                </div>
                <div class="ou-rent dashboard-cell-edit" role="button" tabindex="0" data-dashboard-unit="${u.id}" aria-label="Edytuj lokal">${u.monthly == null ? '—' : fmtPLN(u.monthly) + ' zł'}</div>
              </div>`,
              )
              .join('')}
          </div>
        </div>
      </div>
    </div>

    <div class="dash-bottom">
      <div class="gc">
        <div class="ch">
          <div><div class="ch-title">Wpłaty, media i podatek</div><div class="ch-sub">12 miesięcy · według okresu należności</div></div>
          <div class="legend">
            <div class="leg"><div class="leg-sq" style="background:#8b5cf6"></div>Wpłaty</div>
            <div class="leg"><div class="leg-sq" style="background:#06b6d4"></div>Media</div>
            <div class="leg"><div class="leg-sq" style="background:#f59e0b;opacity:.7"></div>Podatek</div>
          </div>
        </div>
        <div style="padding:16px 20px 18px"><div style="position:relative;height:200px"><canvas id="d-chart"></canvas></div></div>
      </div>
      <div class="gc">
        <div class="ch"><div><div class="ch-title">Wymaga uwagi</div><div class="ch-sub">Alerty i zadania</div></div></div>
        <div class="alert-list">
          ${attentionHtml(attention)}
          ${alertRow(
            d.alerts.overdue_count > 0 ? 'ar-r' : 'ar-e',
            '<polyline points="20 6 9 17 4 12"/>',
            'Zaległości · wszystkie okresy',
            d.alerts.overdue_count > 0
              ? `${d.alerts.overdue_count} zaległych · ${fmtPLN(d.alerts.overdue_amount)} zł`
              : 'brak zaległości',
            'platnosci',
          )}
          ${alertRow(
            'ar-a',
            '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/>',
            'Kończące się umowy',
            `${d.alerts.ending_contracts || 0} w ciągu 30 dni`,
            'umowy',
          )}
          ${alertRow(
            'ar-v',
            '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
            'Zadania otwarte',
            `${d.alerts.open_tasks || 0} do wykonania`,
            'zadania',
          )}
        </div>
      </div>
    </div>

    <div class="gc">
      <div class="ch"><div><div class="ch-title">Rozliczenie ${escapeHtml(periodLabel(State.period))}</div><div class="ch-sub">automatyczne — z zaksięgowanych wpłat i kosztów</div></div></div>
      <div class="settle-grid">
        <div class="settle-cell"><div class="settle-lbl">Wpłaty na należności</div><div class="settle-val" style="color:var(--emerald)">+ ${fmtPLN(r.gross)} zł</div><div class="settle-sub">z ${fmtPLN(r.expected || 0)} oczekiwanych</div></div>
        <div class="settle-cell"><div class="settle-lbl">Koszty</div><div class="settle-val dashboard-cell-edit" role="button" tabindex="0" data-dashboard-costs="all" aria-label="Edytuj koszty miesiąca" style="color:var(--rose)">− ${fmtPLN(e.total)} zł</div><div class="settle-sub">${e.by_category && e.by_category.length ? `${e.by_category.length} kategorii` : 'brak wpisów'}</div></div>
        <div class="settle-cell"><div class="settle-lbl">Podatek (ryczałt)</div><div class="settle-val" style="color:var(--rose)">− ${fmtPLN(t.podatek_suma || 0)} zł</div><div class="settle-sub">${t.rate || 0}% × czynsz ${fmtPLN(r.rent_paid || 0)} zł${(t.podatek_koscielna || 0) > 0 ? ` + ${fmtPLN(t.podatek_koscielna)} zł stałe` : ''}</div></div>
        <div class="settle-cell"><div class="settle-lbl">Netto właściciel</div><div class="settle-val" style="color:var(--emerald);font-size:26px">${fmtPLN(owner)} zł</div><div class="settle-sub">do wypłaty</div></div>
      </div>
    </div>`;

  document.getElementById('add-payment').onclick = () => editPayment(null);
  document.getElementById('dashboard-revenue').onclick = () => openRevenueSummary(d);
  root.querySelectorAll('[data-dashboard-costs]').forEach((element) => {
    element.onclick = async () => {
      const costs = await Api.get(`/expenses?period=${d.period}&include_owner=1`);
      const rows = costs.filter(
        (row) =>
          element.dataset.dashboardCosts === 'all' || ['czynsz', 'prad', 'internet'].includes(row.category),
      );
      const dialog = modal({
        title: `Koszty: ${d.period_label}`,
        body: rows.length
          ? `<div class="alert-list">${rows.map((row, index) => `<button type="button" class="tb-btn tb-ghost" data-cost-index="${index}">${escapeHtml(row.property_name || 'Ogólne')} · ${escapeHtml(costCategoryLabel(row.category))} · ${fmtPLN2(row.amount)} zł</button>`).join('')}</div>`
          : emptyState('Brak kosztów w tym okresie.'),
      });
      dialog.root.querySelectorAll('[data-cost-index]').forEach((button) => {
        button.onclick = () => {
          const row = rows[Number(button.dataset.costIndex)];
          dialog.close();
          if (!row.system) editExpense(row.id);
          else if (row.category === 'kredyt') editOwnerMortgageCost(d.period, row.property_id);
          else editOwnerManagementCost(d.period);
        };
      });
    };
  });
  document.getElementById('dashboard-tax').onclick = async () => {
    const settings = await Api.get('/settings');
    formModal({
      title: 'Edytuj podatek',
      fields: [
        { name: 'tax.rate', label: 'Stawka ryczałtu [%]', type: 'number', step: '0.01' },
        {
          name: 'tax.koscielna',
          label: 'Dodatkowy podatek mies. [PLN]',
          type: 'number',
          step: '0.01',
          hint: 'Ustawienia wspólne dla wszystkich okresów, tak jak w zakładce Ustawienia.',
        },
      ],
      initial: settings,
      onSubmit: async (body) => {
        await Api.put('/settings', body);
        toast('Zaktualizowano podatek');
        await render({ preserveScroll: true });
      },
    });
  };
  for (const [kind, edit] of Object.entries({ unit: editUnit, property: editProperty, tenant: editTenant })) {
    root.querySelectorAll(`[data-dashboard-${kind}]`).forEach((element) => {
      element.onclick = () => edit(Number(element.getAttribute(`data-dashboard-${kind}`)));
    });
  }
  root.querySelectorAll('[data-payment-details]').forEach((element) => {
    element.onclick = () => editPayment(Number(element.dataset.paymentDetails));
  });
  root.querySelectorAll('.dashboard-cell-edit[role="button"]').forEach((element) => {
    element.onkeydown = (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        element.click();
      }
    };
  });
  const gen = document.getElementById('gen-month');
  if (gen) gen.onclick = () => doGenerateMonth();
  bindGoButtons();
  bindPaymentChecks();
  bindDashboardPaymentEdits(root, d.current_payments);
  bindApproveMonth();
  bindAttentionActions();

  const ctx = document.getElementById('d-chart');
  if (ctx && d.chart_12m) {
    State.charts.dashboard = new Chart(ctx, {
      type: 'line',
      data: {
        labels: d.chart_12m.map(
          (x) => PL_MONTHS_SHORT[+x.period.split('-')[1] - 1] + ' ' + x.period.slice(2, 4),
        ),
        datasets: [
          {
            label: 'Wpłaty',
            data: d.chart_12m.map((x) => x.revenue),
            borderColor: '#8b5cf6',
            backgroundColor: 'rgba(139,92,246,0.1)',
            fill: true,
            tension: 0.4,
            pointRadius: 3,
            borderWidth: 2.5,
            pointBackgroundColor: '#8b5cf6',
          },
          {
            label: 'Media',
            data: d.chart_12m.map((x) => x.media),
            borderColor: '#06b6d4',
            backgroundColor: 'rgba(6,182,212,0.07)',
            fill: true,
            tension: 0.4,
            pointRadius: 3,
            borderWidth: 2,
            pointBackgroundColor: '#06b6d4',
          },
          {
            label: 'Podatek',
            data: d.chart_12m.map((x) => x.tax),
            borderColor: '#f59e0b',
            backgroundColor: 'transparent',
            tension: 0.4,
            pointRadius: 3,
            borderWidth: 1.5,
            borderDash: [4, 3],
            pointBackgroundColor: '#f59e0b',
          },
        ],
      },
      options: chartBaseOpts(),
    });
  }
}

function openRevenueSummary(dashboard) {
  const paid = dashboard.revenue.gross || 0;
  const expected = dashboard.revenue.expected || 0;
  const { outstanding: missing, surplus } = dashboard.settlement;
  const trigger = document.getElementById('dashboard-revenue');
  const dialog = modal({
    title: 'Przychód miesiąca',
    body: `<div class="revenue-summary">
      <p class="revenue-summary-period">${escapeHtml(dashboard.period_label)}</p>
      <table class="revenue-summary-table" aria-label="Podsumowanie przychodu miesiąca">
        <tbody>
          <tr><th scope="row">Wpłacono</th><td class="mono-e">${fmtPLN2(paid)} zł</td></tr>
          <tr><th scope="row">Pozostało do zapłaty</th><td class="${missing > 0 ? 'mono-r' : 'mono'}">${fmtPLN2(missing)} zł</td></tr>
          <tr><th scope="row">Oczekiwano</th><td class="mono">${fmtPLN2(expected)} zł</td></tr>
          ${surplus > 0 ? `<tr><th scope="row">Nadwyżka wpłat</th><td class="mono-e">${fmtPLN2(surplus)} zł</td></tr>` : ''}
        </tbody>
      </table>
      <p class="revenue-summary-note">Wpłaty na należności tego miesiąca bez kar. Nadpłaty nie zmniejszają salda innych należności.</p>
      <div class="cash-received">Wpływy według daty otrzymania <strong>${fmtPLN2(dashboard.cash_flow.received)} zł</strong></div>
      <p class="revenue-summary-note">Wpływy obejmują pieniądze otrzymane w tym miesiącu, także za inne okresy. Wpłaty bez daty są pominięte.</p>
    </div>`,
    onClose: () => trigger?.focus({ preventScroll: true }),
  });
  dialog.root.classList.add('revenue-summary-modal');
  dialog.root.setAttribute('role', 'dialog');
  dialog.root.setAttribute('aria-modal', 'true');
  dialog.root.setAttribute('aria-label', 'Przychód miesiąca');
  const close = dialog.root.querySelector('#m-close');
  close.setAttribute('aria-label', 'Zamknij podsumowanie');
  dialog.root.onkeydown = (event) => {
    if (event.key === 'Escape') dialog.close();
    if (event.key === 'Tab') {
      event.preventDefault();
      close.focus();
    }
  };
  close.focus();
}

function priorityLabel(priority) {
  return { critical: 'Krytyczne', high: 'Ważne', medium: 'Do sprawdzenia', low: 'Info' }[priority] || 'Info';
}

function attentionHtml(attention) {
  if (!attention || !Array.isArray(attention.checks) || !attention.checks.length) {
    return `
      <div class="attention-box ok">
        <div class="attention-title">AI audyt danych</div>
        <div class="attention-sub">Brak najważniejszych sygnałów w bieżącym okresie.</div>
        <button type="button" class="attention-btn" data-attention-command="sprawdź czy dane są kompletne za ${new Date().getFullYear()} r.">Uruchom audyt</button>
      </div>`;
  }
  return `
    <div class="attention-box">
      <div class="attention-title">AI audyt danych</div>
      <div class="attention-sub">${attention.issue_count || 0} sygnałów w skrócie</div>
      <div class="attention-list">
        ${attention.checks
          .slice(0, 4)
          .map(
            (check) => `
          <button type="button" class="attention-row pr-${escapeHtml(check.priority || 'low')}" data-attention-command="${escapeHtml((attention.commands && attention.commands[0]) || 'sprawdź błędy w danych')}">
            <span>
              <b>${escapeHtml(check.label)}</b>
              <small>${escapeHtml(priorityLabel(check.priority))}</small>
            </span>
            <strong>${fmtPLN(check.count || 0)}</strong>
          </button>`,
          )
          .join('')}
      </div>
      <div class="attention-actions">
        ${(attention.commands || [])
          .slice(0, 3)
          .map(
            (cmd) =>
              `<button type="button" class="attention-chip" data-attention-command="${escapeHtml(cmd)}">${escapeHtml(cmd)}</button>`,
          )
          .join('')}
      </div>
    </div>`;
}

function bindAttentionActions() {
  document.querySelectorAll('[data-attention-command]').forEach((btn) => {
    btn.onclick = () => runCommandBar(btn.dataset.attentionCommand || '');
  });
}

function occRingSvg(occ) {
  const total = occ.total || 0;
  const rented = occ.rented || 0;
  const pct = total ? rented / total : 0;
  const c = 2 * Math.PI * 42;
  const dash = c * pct;
  return `
    <svg width="110" height="110" viewBox="0 0 110 110">
      <circle cx="55" cy="55" r="42" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="11"/>
      <circle cx="55" cy="55" r="42" fill="none" stroke="#8b5cf6" stroke-width="11"
              stroke-dasharray="${dash.toFixed(1)} ${c.toFixed(1)}"
              stroke-linecap="round" transform="rotate(-90 55 55)"
              style="filter:drop-shadow(0 0 6px rgba(139,92,246,0.5))"/>
      <text x="55" y="50" text-anchor="middle" fill="#eeeeff" font-size="20" font-weight="700" font-family="JetBrains Mono,monospace">${rented}</text>
      <text x="55" y="65" text-anchor="middle" fill="var(--text-muted)" font-size="10" font-family="DM Sans,sans-serif" font-weight="500">lokali</text>
    </svg>`;
}

function alertRow(cls, iconPath, title, sub, view) {
  return `
    <div class="alert-row" data-go="${view}">
      <div class="ar-icon ${cls}"><svg viewBox="0 0 24 24">${iconPath}</svg></div>
      <div><div class="ar-title">${escapeHtml(title)}</div><div class="ar-sub">${escapeHtml(sub)}</div></div>
      <span class="ar-arr">›</span>
    </div>`;
}

function bindGoButtons() {
  document.querySelectorAll('[data-go]').forEach((el) => {
    el.onclick = (ev) => {
      ev.stopPropagation();
      navigate(el.dataset.go);
    };
  });
}
