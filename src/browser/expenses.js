// ═══════════════════════ KOSZTY ═══════════════════════
function expenseDescriptionLabel(e) {
  const raw = String((e && e.description) || '').trim();
  const category = String((e && e.category) || '').toLowerCase();
  const categoryFallback =
    {
      czynsz: 'Czynsz administracyjny',
      prad: 'Prąd',
      internet: 'Internet',
      remonty: 'Remont',
      doplata: 'Dopłata do czynszu',
      zarzadzanie: 'Zarządzanie nieruchomościami',
      kredyt: 'Rata kredytu hipotecznego',
      inne: 'Inny koszt',
    }[category] || 'Koszt';
  if (!raw) return categoryFallback;

  const normalized = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (normalized === 'koszt wlasciciela: zarzadzanie') return 'Zarządzanie nieruchomościami';
  if (normalized === 'koszt wlasciciela: rata kredytu') return 'Rata kredytu hipotecznego';

  const fixed = normalized.match(/^staly koszt\s+[^:]+:\s*(czynsz|internet|prad)$/);
  if (fixed) {
    return {
      czynsz: 'Czynsz administracyjny',
      internet: 'Internet',
      prad: 'Prąd',
    }[fixed[1]];
  }

  return raw
    .replace(/\s*\(stały\)$/i, '')
    .replace(/^Media \(dostawcy\)\s*[—-]\s*/i, 'Media dostawcy · ')
    .replace(/^Prowizja zarządcy \(Marek\)\s*[—-]\s*/i, 'Prowizja zarządcy · ');
}

async function renderExpenses(root) {
  const params = new URLSearchParams();
  if (State.expCat && State.expCat !== 'all') params.set('category', State.expCat);
  if (State.expProp) params.set('property_id', State.expProp);
  params.set('from', State.period + '-01');
  params.set('to', State.period + '-31');
  params.set('include_owner', '1');

  const [expenses, properties] = await Promise.all([
    Api.get('/expenses?' + params.toString()),
    Api.get('/properties'),
  ]);

  const includedExpenses = expenses.filter((e) => e.present !== false);
  const total = includedExpenses.reduce((s, e) => s + (e.amount || 0), 0);
  const dash = await Api.get(`/dashboard?period=${State.period}`).catch(() => null);
  const revenue = dash && dash.revenue ? dash.revenue.gross || 0 : 0;
  const tax = dash && dash.tax ? dash.tax.podatek_suma || 0 : 0;
  const burdenTotal = total + tax;
  const afterCosts = +(revenue - total).toFixed(2);
  const net =
    dash && Number.isFinite(Number(dash.net_for_owner)) ? dash.net_for_owner : +(afterCosts - tax).toFixed(2);
  const CATS = ['all', 'czynsz', 'prad', 'internet', 'remonty', 'doplata', 'zarzadzanie', 'kredyt', 'inne'];
  const CAT_LABELS = {
    all: 'Wszystkie',
    czynsz: 'Czynsz',
    prad: 'Prąd',
    internet: 'Internet',
    remonty: 'Remonty',
    doplata: 'Dopłata do czynszu',
    zarzadzanie: 'Zarządzanie',
    kredyt: 'Kredyt',
    inne: 'Inne',
  };
  const CAT_COLORS = {
    czynsz: '#8b5cf6',
    prad: '#f59e0b',
    internet: '#06b6d4',
    remonty: '#f43f5e',
    doplata: '#10b981',
    zarzadzanie: '#a78bfa',
    kredyt: '#fb7185',
    inne: '#5a5a8a',
  };

  const year = State.period.slice(0, 4);
  const yearExpenses = await Api.get(`/expenses?from=${year}-01-01&to=${year}-12-31&include_owner=1`).catch(
    () => [],
  );
  const byMonthCat = Array.from({ length: 12 }, () => ({}));
  for (const e of yearExpenses.filter((item) => item.present !== false)) {
    const m = parseInt((e.date || '').slice(5, 7), 10) - 1;
    if (m >= 0 && m < 12) byMonthCat[m][e.category] = (byMonthCat[m][e.category] || 0) + (e.amount || 0);
  }
  const yearTotal = yearExpenses.filter((e) => e.present !== false).reduce((s, e) => s + (e.amount || 0), 0);
  State.expensesView = {
    period: State.period,
    count: expenses.length,
    total,
    yearTotal,
    revenue,
    tax,
    net,
    categoryLabels: CAT_LABELS,
  };

  setTopbar(
    VIEW_TITLES.koszty,
    `${expenses.length} pozycji · ${fmtPLN(total)} zł w ${periodLabel(State.period)}`,
    `<button class="tb-btn tb-ghost" id="btn-migrate" title="Importuj historyczne koszty z arkusza"><svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>Importuj historyczne</button>
     <button class="tb-btn tb-primary" id="btn-add-exp"><svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>Dodaj koszt</button>`,
  );

  root.innerHTML = `
    <div class="gc">
      <div class="ch"><div><div class="ch-title">Obciążenia miesiąca</div><div class="ch-sub">${escapeHtml(periodLabel(State.period))} · koszty + podatek</div></div></div>
      <div class="sum-grid sum-grid-5">
        <div class="sum-cell"><div class="sc-lbl">Przychód</div><div class="sc-val">${fmtPLN(revenue)}<span class="sc-unit"> PLN</span></div><div class="sc-delta delta-n">zaksięgowane wpłaty</div></div>
        <div class="sum-cell"><div class="sc-lbl">Koszty</div><div class="sc-val" id="expenses-total" data-value="${total}">${fmtPLN(total)}<span class="sc-unit"> PLN</span></div><div class="sc-delta delta-n">bez podatku</div></div>
        <div class="sum-cell"><div class="sc-lbl">Podatek</div><div class="sc-val">${fmtPLN(tax)}<span class="sc-unit"> PLN</span></div><div class="sc-delta delta-n">wyliczony z czynszu</div></div>
        <div class="sum-cell"><div class="sc-lbl">Razem obciążenia</div><div class="sc-val" id="expenses-burden-total" data-value="${burdenTotal}">${fmtPLN(burdenTotal)}<span class="sc-unit"> PLN</span></div><div class="sc-delta delta-n">koszty + podatek</div></div>
        <div class="sum-cell"><div class="sc-lbl">Netto</div><div class="sc-val" id="expenses-net-total" data-value="${net}">${fmtPLN(net)}<span class="sc-unit"> PLN</span></div><div class="sc-delta ${net >= 0 ? 'delta-up' : 'delta-dn'}">po wszystkim</div></div>
      </div>
    </div>

    <div class="gc">
      <div class="ch"><div><div class="ch-title">Koszty miesięczne — ${escapeHtml(year)}</div><div class="ch-sub">Suma roczna: <span id="expenses-year-total" data-value="${yearTotal}">${fmtPLN(yearTotal)}</span> zł · ${yearExpenses.length} wpisów</div></div>
        <div class="legend">
          ${CATS.filter((c) => c !== 'all')
            .map(
              (c) =>
                `<div class="leg"><div class="leg-sq" style="background:${CAT_COLORS[c]}"></div>${CAT_LABELS[c]}</div>`,
            )
            .join('')}
        </div>
      </div>
      <div style="padding:16px 20px 18px"><div style="position:relative;height:240px"><canvas id="exp-year-chart"></canvas></div></div>
    </div>

    <div class="toolbar">
      <div class="fgroup"><span class="flbl">Kategoria:</span>
        ${CATS.map((c) => `<button class="ftab ${(State.expCat || 'all') === c ? 'on' : ''}" data-ec="${c}">${CAT_LABELS[c]}</button>`).join('')}
      </div>
      <div class="fsep"></div>
      <div class="fgroup"><span class="flbl">Nieruchomość:</span>
        <button class="ftab ${!State.expProp ? 'on' : ''}" data-ep="">Wszystkie</button>
        ${properties.map((p) => `<button class="ftab ${String(State.expProp) === String(p.id) ? 'on' : ''}" data-ep="${p.id}">${escapeHtml(p.name)}</button>`).join('')}
      </div>
    </div>

    <div class="gc">
      ${
        expenses.length === 0
          ? `<div style="padding:32px">${emptyState('Brak kosztów w wybranym okresie.', 'Zmień filtry, dodaj nowy wpis lub kliknij „Importuj historyczne" w prawym górnym rogu, aby pobrać dane z arkusza Excel.')}</div>`
          : `
      <div style="overflow-x:auto"><table class="t">
        <thead><tr><th>Data</th><th>Kategoria</th><th>Nieruchomość</th><th>Lokal</th><th>Opis</th><th>Kwota</th><th>Miesiąc</th><th>Akcje</th></tr></thead>
        <tbody>${expenses
          .map(
            (
              e,
            ) => `<tr class="${e.present === false ? 'expense-inactive' : ''}${e.system && e.present === false ? ' system-cost-inactive' : ''}" data-expense-amount="${Number(e.amount) || 0}">
          <td class="mono">${fmtDate(e.date)}</td>
          <td>${chip('chip-v', CAT_LABELS[e.category] || e.category)}</td>
          <td style="font-size:12px">${escapeHtml(e.property_name || '—')}</td>
          <td class="mono">${escapeHtml(e.unit_code || e.unit_name || '—')}</td>
          <td style="font-size:12px;color:var(--t2)" title="${escapeHtml(e.description || '')}">${escapeHtml(expenseDescriptionLabel(e))}</td>
          <td class="mono-r">${fmtPLN(e.amount)} zł</td>
          <td class="expense-status-cell">${expenseStatusHtml(e)}</td>
          <td class="expense-actions-cell">${expenseActionsHtml(e)}</td>
        </tr>`,
          )
          .join('')}</tbody>
        <tfoot><tr><td colspan="5" style="text-align:right;padding-right:12px">Razem:</td><td class="mono-r" style="font-size:13px">${fmtPLN(total)} zł</td><td colspan="2"></td></tr></tfoot>
      </table></div>`
      }
    </div>`;

  document.getElementById('btn-add-exp').onclick = () => editExpense(null);
  document.getElementById('btn-migrate').onclick = () => {
    confirmDialog({
      title: 'Importuj historyczne koszty',
      message:
        'Zaimportować historyczne koszty z arkusza Excel (monthly_summary)? Zostaną dodane: media (dostawcy) jako kategoria „Inne" oraz prowizja zarządcy jako „Dopłata", przypisane do Os. B. Chrobrego. Operacja jest idempotentna — duplikaty są pomijane.',
      onYes: async () => {
        const r = await Api.post('/expenses/migrate-from-summary');
        toast(`Zaimportowano ${r.inserted} wpisów (pominięto ${r.skipped})`, 'ok', 4000);
        render();
      },
    });
  };
  document.querySelectorAll('[data-ec]').forEach(
    (b) =>
      (b.onclick = () => {
        State.expCat = b.dataset.ec;
        render();
      }),
  );
  document.querySelectorAll('[data-ep]').forEach(
    (b) =>
      (b.onclick = () => {
        State.expProp = b.dataset.ep || '';
        render();
      }),
  );
  document.querySelectorAll('.system-cost-checkbox').forEach((checkbox) => {
    checkbox.onchange = () =>
      toggleOwnerCostMonth(
        checkbox.dataset.systemCategory,
        checkbox.dataset.systemPeriod,
        Number(checkbox.dataset.systemPropertyId),
        checkbox.checked,
        checkbox,
      );
  });
  document.querySelectorAll('.expense-month-checkbox').forEach((checkbox) => {
    checkbox.onchange = () =>
      toggleExpenseMonth(Number(checkbox.dataset.expenseId), checkbox.checked, checkbox);
  });

  const ctx = document.getElementById('exp-year-chart');
  if (ctx) {
    const cats = Object.keys(CAT_LABELS).filter((k) => k !== 'all');
    const datasets = cats
      .map((cat) => ({
        label: CAT_LABELS[cat],
        data: byMonthCat.map((m) => m[cat] || 0),
        backgroundColor: CAT_COLORS[cat],
        borderRadius: 4,
      }))
      .filter((ds) => ds.data.some((v) => v > 0));
    State.charts.expYear = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: PL_MONTHS_SHORT,
        datasets: datasets.length
          ? datasets
          : [{ label: 'Brak kosztów', data: Array(12).fill(0), backgroundColor: '#33335a' }],
      },
      options: chartBaseOpts({
        scales: {
          x: { stacked: true, grid: { display: false }, ticks: { font: { size: 11 } } },
          y: {
            stacked: true,
            beginAtZero: true,
            grid: { color: 'rgba(255,255,255,0.04)' },
            ticks: { font: { size: 11 }, callback: (v) => v.toLocaleString('pl-PL') + ' zł' },
          },
        },
      }),
    });
  }
}

function expenseStatusHtml(e) {
  const checked = e.present !== false ? 'checked' : '';
  const checkboxTitle = 'Uwzględnij koszt w tym miesiącu';
  if (e.system) {
    const period = String(e.date || State.period).slice(0, 7);
    const propertyId = Number(e.property_id || 0);
    return `<div class="expense-status">
      <label class="expense-month-toggle" title="${checkboxTitle}">
        <input class="system-cost-checkbox" type="checkbox" ${checked} aria-label="${checkboxTitle}" data-expense-category="${escapeHtml(e.category)}" data-expense-period="${escapeHtml(period)}" data-system-category="${escapeHtml(e.category)}" data-system-period="${escapeHtml(period)}" data-system-property-id="${propertyId}">
      </label>
      <span class="system-cost-badge">Systemowy</span>
    </div>`;
  }
  return `<label class="expense-month-toggle" title="${checkboxTitle}">
    <input class="expense-month-checkbox" type="checkbox" ${checked} aria-label="${checkboxTitle}" data-expense-id="${Number(e.id)}" data-expense-category="${escapeHtml(e.category)}" data-expense-period="${escapeHtml(String(e.date || State.period).slice(0, 7))}">
  </label>`;
}

function expenseActionsHtml(e) {
  const editIcon =
    '<svg viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>';
  const deleteIcon =
    '<svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/></svg>';
  if (e.system) {
    const period = String(e.date || State.period).slice(0, 7);
    const propertyId = Number(e.property_id || 0);
    const editAction =
      e.category === 'kredyt'
        ? `editOwnerMortgageCost('${escapeHtml(period)}', ${propertyId})`
        : `editOwnerManagementCost('${escapeHtml(period)}')`;
    const editTitle = e.category === 'kredyt' ? 'Edytuj ratę kredytu' : 'Edytuj koszt zarządzania';
    return `<div class="expense-actions">
      <button class="icon-btn" onclick="${editAction}" title="${editTitle}" aria-label="${editTitle}">${editIcon}</button>
      <button class="icon-btn danger" onclick="deleteOwnerCostForMonth('${escapeHtml(e.category)}', '${escapeHtml(period)}', ${propertyId})" title="Usuń koszt z tego miesiąca" aria-label="Usuń koszt z tego miesiąca">${deleteIcon}</button>
    </div>`;
  }
  const expenseId = Number(e.id);
  return `<div class="expense-actions">
    <button class="icon-btn" onclick="editExpense(${expenseId})" title="Edytuj">${editIcon}</button>
    <button class="icon-btn danger" onclick="deleteExpense(${expenseId})" title="Usuń koszt na stałe">${deleteIcon}</button>
  </div>`;
}

window.editExpense = async function (id) {
  const [props, units] = await Promise.all([Api.get('/properties'), Api.get('/units')]);
  let initial = { category: 'inne', date: State.period + '-01' };
  if (id) initial = await Api.get(`/expenses/${id}`);
  formModal({
    title: id ? 'Edytuj koszt' : 'Nowy koszt',
    fields: [
      { name: 'date', label: 'Data', type: 'date', required: true },
      {
        name: 'category',
        label: 'Kategoria',
        type: 'select',
        options: [
          { value: 'czynsz', label: 'Czynsz' },
          { value: 'prad', label: 'Prąd' },
          { value: 'internet', label: 'Internet' },
          { value: 'remonty', label: 'Remonty' },
          { value: 'doplata', label: 'Dopłata do czynszu' },
          { value: 'zarzadzanie', label: 'Zarządzanie' },
          { value: 'kredyt', label: 'Kredyt' },
          { value: 'inne', label: 'Inne' },
        ],
      },
      {
        name: 'property_id',
        label: 'Nieruchomość',
        type: 'select',
        options: [{ value: '', label: '—' }, ...props.map((p) => ({ value: p.id, label: p.name }))],
      },
      {
        name: 'unit_id',
        label: 'Lokal',
        type: 'select',
        options: [
          { value: '', label: '—' },
          ...units.map((u) => ({ value: u.id, label: `${u.property_name} · ${u.name}` })),
        ],
      },
      { name: 'amount', label: 'Kwota [PLN]', type: 'number', step: '0.01', required: true },
      { name: 'description', label: 'Opis', type: 'textarea', full: true },
    ],
    initial,
    onSubmit: async (b) => {
      if (id) await Api.put(`/expenses/${id}`, b);
      else await Api.post('/expenses', b);
      toast(id ? 'Zaktualizowano koszt' : 'Dodano koszt');
      render();
    },
  });
};

window.editOwnerMortgageCost = async function (period, propertyId) {
  const ownerCosts = await Api.get(`/settings/owner-costs?period=${encodeURIComponent(period)}`);
  const row = (ownerCosts.mortgages || []).find((item) => String(item.property_id) === String(propertyId));
  if (!row) throw new Error('Nie znaleziono nieruchomości dla raty kredytu');
  formModal({
    title: 'Edytuj ratę kredytu',
    fields: [
      {
        name: 'valid_from_period',
        label: 'Obowiązuje od miesiąca',
        type: 'text',
        required: true,
        hint: 'Format YYYY-MM. Nowa rata będzie liczona od tego miesiąca.',
      },
      { name: 'amount', label: 'Kwota [PLN]', type: 'number', step: '0.01', required: true },
      { name: 'property_name', label: 'Nieruchomość', type: 'text', readonly: true },
    ],
    initial: {
      valid_from_period: period,
      amount: row.amount || 0,
      property_name: row.property_name || '',
    },
    onSubmit: async (b) => {
      if (!/^\d{4}-\d{2}$/.test(b.valid_from_period || '')) throw new Error('Format YYYY-MM');
      await Api.put('/settings/owner-costs/mortgage', {
        property_id: propertyId,
        valid_from_period: b.valid_from_period,
        amount: b.amount,
      });
      toast('Zaktualizowano ratę kredytu');
      State.period = b.valid_from_period;
      render();
    },
  });
};

window.editOwnerManagementCost = async function (period) {
  const ownerCosts = await Api.get(`/settings/owner-costs?period=${encodeURIComponent(period)}`);
  formModal({
    title: 'Edytuj koszt zarządzania',
    fields: [
      {
        name: 'valid_from_period',
        label: 'Obowiązuje od miesiąca',
        type: 'text',
        required: true,
        hint: 'Format YYYY-MM. Nowa kwota będzie liczona od tego miesiąca.',
      },
      { name: 'amount', label: 'Łączna kwota [PLN]', type: 'number', step: '0.01', required: true },
    ],
    initial: { valid_from_period: period, amount: ownerCosts.management_monthly || 0 },
    onSubmit: async (b) => {
      if (!/^\d{4}-\d{2}$/.test(b.valid_from_period || '')) throw new Error('Format YYYY-MM');
      await Api.put('/settings/owner-costs/management', {
        valid_from_period: b.valid_from_period,
        amount: b.amount,
      });
      toast('Zaktualizowano koszt zarządzania');
      State.period = b.valid_from_period;
      await render();
    },
  });
};

function updateExpenseTotals(checkbox, existsInMonth) {
  const view = State.expensesView;
  const row = checkbox && checkbox.closest('tr');
  if (!view || !row || view.period !== State.period) return;

  const amount = Number(row.dataset.expenseAmount || 0);
  const delta = existsInMonth ? amount : -amount;
  view.total = +(view.total + delta).toFixed(2);
  view.yearTotal = +(view.yearTotal + delta).toFixed(2);
  view.net = +(view.net - delta).toFixed(2);
  row.classList.toggle('expense-inactive', !existsInMonth);
  row.classList.toggle('system-cost-inactive', row.querySelector('.system-cost-checkbox') && !existsInMonth);

  const setCurrency = (id, value) => {
    const element = document.getElementById(id);
    if (!element) return;
    element.dataset.value = String(value);
    element.innerHTML = `${fmtPLN(value)}<span class="sc-unit"> PLN</span>`;
  };
  setCurrency('expenses-total', view.total);
  setCurrency('expenses-burden-total', +(view.total + view.tax).toFixed(2));
  setCurrency('expenses-net-total', view.net);

  const yearTotal = document.getElementById('expenses-year-total');
  if (yearTotal) {
    yearTotal.dataset.value = String(view.yearTotal);
    yearTotal.textContent = fmtPLN(view.yearTotal);
  }
  const topbarSub = document.getElementById('topbar-sub');
  if (topbarSub) {
    topbarSub.textContent = `${view.count} pozycji · ${fmtPLN(view.total)} zł w ${periodLabel(State.period)}`;
  }

  const monthIndex = Number(String(checkbox.dataset.expensePeriod || '').slice(5, 7)) - 1;
  const category = checkbox.dataset.expenseCategory;
  const dataset = State.charts.expYear?.data?.datasets?.find(
    (item) => item.label === view.categoryLabels[category],
  );
  if (dataset && monthIndex >= 0 && monthIndex < 12) {
    dataset.data[monthIndex] = +(Number(dataset.data[monthIndex] || 0) + delta).toFixed(2);
    State.charts.expYear.update('none');
  }
}

window.toggleOwnerCostMonth = async function (category, period, propertyId, existsInMonth, checkbox) {
  const previousValue = !existsInMonth;
  if (checkbox) {
    checkbox.disabled = true;
    updateExpenseTotals(checkbox, existsInMonth);
  }
  try {
    await Api.put('/settings/owner-costs/month-status', {
      category,
      period,
      property_id: propertyId,
      exists_in_month: existsInMonth,
    });
    toast(existsInMonth ? 'Przywrócono w tym miesiącu' : 'Usunięto z tego miesiąca', 'ok');
  } catch (err) {
    if (checkbox) {
      checkbox.checked = previousValue;
      updateExpenseTotals(checkbox, previousValue);
    }
    toast(err.message || 'Nie udało się zmienić statusu kosztu', 'err');
  } finally {
    if (checkbox) checkbox.disabled = false;
  }
};

async function toggleExpenseMonth(id, existsInMonth, checkbox) {
  const previousValue = !existsInMonth;
  checkbox.disabled = true;
  updateExpenseTotals(checkbox, existsInMonth);
  try {
    await Api.put(`/expenses/${id}/month-status`, { exists_in_month: existsInMonth });
    toast(existsInMonth ? 'Przywrócono w tym miesiącu' : 'Usunięto z tego miesiąca', 'ok');
  } catch (err) {
    checkbox.checked = previousValue;
    updateExpenseTotals(checkbox, previousValue);
    toast(err.message || 'Nie udało się zmienić statusu kosztu', 'err');
  } finally {
    checkbox.disabled = false;
  }
}

window.deleteOwnerCostForMonth = function (category, period, propertyId) {
  const checkbox = [...document.querySelectorAll('.system-cost-checkbox')].find(
    (input) =>
      input.dataset.systemCategory === String(category) &&
      input.dataset.systemPeriod === String(period) &&
      input.dataset.systemPropertyId === String(propertyId),
  );
  if (!checkbox || !checkbox.checked) return;
  confirmDialog({
    title: 'Usuń koszt z tego miesiąca',
    confirmLabel: 'Usuń tylko w tym miesiącu',
    message: `Usunąć ten systemowy koszt tylko z ${periodLabel(period)}? Ustawienie dla kolejnych miesięcy pozostanie bez zmian.`,
    danger: true,
    onYes: async () => {
      checkbox.checked = false;
      await window.toggleOwnerCostMonth(category, period, propertyId, false, checkbox);
    },
  });
};

window.deleteExpense = function (id) {
  confirmDialog({
    title: 'Usuń koszt na stałe',
    message: 'Usunąć ten wpis na stałe? Nie będzie go można przywrócić checkboxem.',
    danger: true,
    onYes: async () => {
      await Api.del(`/expenses/${id}`);
      toast('Usunięto', 'info');
      render();
    },
  });
};
