// ═══════════════════════ RAPORTY ═══════════════════════
async function renderReports(root) {
  const reportYear = String(State.period || currentPeriodISO()).slice(0, 4);
  const ownerFrom = shiftPeriod(State.period, -11);
  const [r, taxReport, ownerReport] = await Promise.all([
    Api.get(`/reports?period=${State.period}`),
    Api.get(`/reports/tax-yearly?year=${reportYear}`).catch(() => null),
    Api.get(`/reports/owner-statement?from=${ownerFrom}&to=${State.period}`).catch(() => null),
  ]);
  const totals = r.totals;
  const margin = totals.margin || 0;
  const palette = ['#06b6d4', '#8b5cf6', '#f59e0b', '#f43f5e', '#10b981', '#a78bfa'];

  function unitTable(id) {
    const selected = r.properties.find((p) => String(p.id) === id);
    const rows = selected ? r.per_unit.filter((u) => u.property_id === selected.id) : r.per_unit;
    const paid = rows.reduce((sum, row) => sum + Number(row.total_paid || 0), 0);
    const costs = rows.reduce((sum, row) => sum + Number(row.expenses || 0), 0);
    return `    <div class="gc">
      <div class="ch"><div><div class="ch-title">Rozliczenie lokali · ${escapeHtml(selected?.name || 'Wszystkie nieruchomości')}</div><div class="ch-sub">${escapeHtml(r.period_label)} · pozycje · ${rows.length} · koszty bezpośrednie + alokowane</div></div></div>
      <div style="overflow-x:auto">
        <table class="t">
          <thead><tr><th>#</th><th>Lokal</th><th>Najemca</th><th>Czynsz</th><th>Media</th><th>Inne</th><th>Kary</th><th>Razem bez kar</th><th>Wpłacono bez kar</th><th>Koszty (bezp. + alok.)</th><th>Status</th><th>Marża przed podatkiem</th></tr></thead>
          <tbody>${rows
            .map((u, i) => {
              const st = STATUS_CHIP[u.status] || { cls: 'chip-n', label: '—' };
              const rev = Number(u.total_paid || 0);
              const margin = rev ? (rev - (u.expenses || 0)) / rev : 0;
              const mc = margin >= 0.7 ? 'emerald' : margin >= 0.5 ? 'cyan' : margin >= 0 ? 'amber' : 'rose';
              return `<tr>
              <td class="mono-m">${String(i + 1).padStart(2, '0')}</td>
              <td><div style="font-weight:600;font-size:13px">${escapeHtml(u.property_name || '—')} ${u.unit_code ? '/ ' + escapeHtml(u.unit_code) : ''}</div></td>
              <td>${u.tenant_name ? `<div class="t-tenant">${avatar(u.tenant_name)}<span class="t-name">${escapeHtml(u.tenant_name)}</span></div>` : '<span style="color:var(--text-subtle)">brak należności</span>'}</td>
              <td class="mono">${fmtPLN(u.rent_amount)} zł</td>
              <td class="mono">${fmtPLN(u.media_amount)} zł</td>
              <td class="mono${u.other_amount ? '-a' : '-m'}">${u.other_amount ? fmtPLN(u.other_amount) + ' zł' : '—'}</td>
              <td class="mono${u.late_fee_amount ? '-a' : '-m'}">${u.late_fee_amount ? fmtPLN(u.late_fee_amount) + ' zł' : '—'}</td>
              <td class="mono-e">${fmtPLN(u.gross)} zł</td>
              <td class="mono">${fmtPLN(u.total_paid)} zł</td>
              <td class="mono${u.expenses ? '-r' : '-m'}" title="Bezpośrednie: ${fmtPLN(u.direct_expenses || 0)} zł · alokowane: ${fmtPLN(u.allocated_expenses || 0)} zł">${u.expenses ? fmtPLN(u.expenses) + ' zł' : '—'}</td>
              <td><span class="chip ${st.cls}">${st.label}</span></td>
              <td><div style="font-size:12px;font-weight:600;color:var(--${mc})">${rev ? (margin * 100).toFixed(1) + '%' : '—'}</div><div class="margin-bar"><div class="margin-fill" style="width:${Math.max(0, Math.min(100, margin * 100))}%;background:var(--${mc})"></div></div></td>
            </tr>`;
            })
            .join('')}</tbody>
          <tfoot><tr>
            <td colspan="3" style="font-size:13px">Suma</td>
            <td class="mono">${fmtPLN(rows.reduce((s, u) => s + (u.rent_amount || 0), 0))} zł</td>
            <td class="mono">${fmtPLN(rows.reduce((s, u) => s + (u.media_amount || 0), 0))} zł</td>
            <td class="mono">${fmtPLN(rows.reduce((s, u) => s + (u.other_amount || 0), 0))} zł</td>
            <td class="mono-a">${fmtPLN(rows.reduce((s, u) => s + (u.late_fee_amount || 0), 0))} zł</td>
            <td class="mono-e" style="font-size:13px">${fmtPLN(rows.reduce((s, u) => s + (u.gross || 0), 0))} zł</td>
            <td class="mono">${fmtPLN(rows.reduce((s, u) => s + (u.total_paid || 0), 0))} zł</td>
            <td class="mono-r" style="font-size:13px">${fmtPLN(rows.reduce((s, u) => s + (u.expenses || 0), 0))} zł</td>
            <td></td>
            <td style="font-size:13px;font-weight:700;color:var(--emerald)">${paid ? (((paid - costs) * 100) / paid).toFixed(1) + '%' : '—'}</td>
          </tr></tfoot>
        </table>
      </div>
    </div>`;
  }

  const selProp = r.properties.some((p) => String(p.id) === State.reportProp) ? State.reportProp : 'all';

  setTopbar(
    VIEW_TITLES.raporty,
    `Analiza za ${escapeHtml(r.period_label)}`,
    `<button class="tb-btn tb-ghost" id="btn-pdf"><svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>PDF</button>
     <button class="tb-btn tb-primary" id="btn-refresh"><svg viewBox="0 0 24 24"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>Odśwież</button>`,
  );

  root.innerHTML = `
    <div class="gc" style="padding:16px;margin-bottom:16px">
      <h3>${r.closure ? 'Zamknięte rozliczenie · wersja ' + r.closure.version : 'Rozliczenie robocze'}</h3>
      ${r.closure ? '<p>' + escapeHtml(r.closure.created_at + ' · ' + r.closure.reason) + '</p>' : '<button class="tb-btn tb-primary" data-close-report>Zamknij rozliczenie</button>'}
      ${r.closure?.has_changes ? '<p role="status">Zmiany oczekują na jawną korektę. Zamknięte liczby pozostają zachowane. Zmiana wpłat: ' + fmtPLN(r.correction_preview.revenue_delta) + ' zł; podatku: ' + fmtPLN(r.correction_preview.tax_delta) + ' zł; kosztów: ' + fmtPLN(r.correction_preview.expenses_delta) + ' zł; wpływów według daty otrzymania: ' + fmtPLN(r.correction_preview.cash_received_delta) + ' zł.</p><button class="tb-btn tb-primary" data-report-correction>Zapisz korektę rozliczenia</button>' : ''}
      ${r.versions?.length ? '<details><summary>Historia wersji rozliczenia</summary>' + r.versions.map((v) => '<p>Wersja ' + v.version + ' · ' + escapeHtml(v.created_at + ' · ' + v.reason) + ' · wpłaty ' + fmtPLN(v.totals.revenue) + ' zł · podatek ' + fmtPLN(v.totals.tax_total) + ' zł · stawka ' + v.totals.tax_rate + '% · <a href="/api/export/report.pdf?period=' + State.period + '&version=' + v.version + '">Pobierz PDF tej wersji</a></p>').join('') + '</details>' : ''}
    </div>

    <section class="gc report-basis" aria-label="Wpłaty i wpływy">
      <div class="basis-totals">
        <div><span>Wpłaty na należności</span><strong>${fmtPLN2(totals.revenue)} zł</strong><small>Za ${escapeHtml(r.period_label)}, bez kar</small></div>
        <div><span>Do zapłaty</span><strong>${fmtPLN2(r.settlement.outstanding)} zł</strong><small>Bez kar i kompensowania nadpłat</small></div>
        <div><span>Nadpłaty</span><strong>${fmtPLN2(r.settlement.surplus)} zł</strong><small>Ponad kwoty poszczególnych należności</small></div>
        <div><span>Wpływy według daty otrzymania</span><strong>${fmtPLN2(r.cash_flow.received)} zł</strong><small>Otrzymane w miesiącu, także za inne okresy</small></div>
      </div>
      <div class="basis-history"><div><h3>Historia wpływów · ${escapeHtml(r.period_label)}</h3><a class="tb-btn tb-ghost" href="/api/export/receipts.csv?period=${State.period}${r.closure ? '&version=' + r.closure.version : ''}">Eksport wpływów CSV</a></div>

      <p class="hint">Wpłaty bez daty · wszystkie okresy · ${r.cash_flow.unknown_date.count} · ${fmtPLN(r.cash_flow.unknown_date.amount)} zł. Nie są przypisane do miesiąca wpływu.</p>
      <details><summary>Pokaż wpisy (${r.cash_flow.entries.length})</summary>${r.cash_flow.entries.map((e) => '<p>' + escapeHtml(e.received_on + ' · ' + (e.tenant_name || '—') + ' · należność ' + e.period) + ' · ' + fmtPLN(e.amount) + ' zł</p>').join('')}</details>
      </div>
    </section>

    <h3 class="ch-title">Cały portfel · ${escapeHtml(r.period_label)}</h3>

    <div class="gc">
      <div class="sum-grid sum-grid-5">
        <div class="sum-cell"><div class="sc-lbl">Wpłaty na należności</div><div class="sc-val">${fmtPLN(totals.revenue)}<span class="sc-unit"> PLN</span></div><div class="sc-delta delta-n">z ${fmtPLN(totals.expected_revenue || 0)} oczekiwanych bez kar</div><div class="sc-bar"><div class="sc-fill" style="width:${totals.expected_revenue ? Math.min(100, (r.settlement.collected / totals.expected_revenue) * 100) : 0}%;background:var(--emerald)"></div></div></div>
        <div class="sum-cell"><div class="sc-lbl">Łączne koszty</div><div class="sc-val">${fmtPLN(totals.expenses)}<span class="sc-unit"> PLN</span></div><div class="sc-delta delta-n">w okresie</div><div class="sc-bar"><div class="sc-fill" style="width:${totals.revenue ? Math.min(100, (totals.expenses / totals.revenue) * 100) : 0}%;background:var(--rose)"></div></div></div>
        <div class="sum-cell"><div class="sc-lbl">Podatek (ryczałt)</div><div class="sc-val">${fmtPLN(totals.tax_total || 0)}<span class="sc-unit"> PLN</span></div><div class="sc-delta delta-n">${totals.tax_rate || 0}% × ${fmtPLN(totals.rent_paid || 0)} zł czynszu${(totals.tax_koscielna || 0) > 0 ? ` + ${fmtPLN(totals.tax_koscielna)} zł stałe` : ''}</div><div class="sc-bar"><div class="sc-fill" style="width:${totals.revenue ? Math.min(100, ((totals.tax_total || 0) / totals.revenue) * 100) : 0}%;background:var(--violet)"></div></div></div>
        <div class="sum-cell"><div class="sc-lbl">Netto właściciel</div><div class="sc-val">${fmtPLN(totals.net)}<span class="sc-unit"> PLN</span></div><div class="sc-delta ${totals.net >= 0 ? 'delta-up' : 'delta-dn'}">po kosztach + podatku</div><div class="sc-bar"><div class="sc-fill" style="width:${totals.revenue ? Math.max(0, Math.min(100, (totals.net / totals.revenue) * 100)) : 0}%;background:var(--cyan)"></div></div></div>
        <div class="sum-cell"><div class="sc-lbl">Marża netto</div><div class="sc-val">${(margin * 100).toFixed(1)}<span class="sc-unit">%</span></div><div class="sc-delta ${margin >= 0 ? 'delta-up' : 'delta-dn'}">netto / przychód</div><div class="sc-bar"><div class="sc-fill" style="width:${Math.max(0, Math.min(100, margin * 100))}%;background:${margin >= 0 ? 'var(--emerald)' : 'var(--rose)'}"></div></div></div>
      </div>
    </div>

    ${renderTaxReportCard(taxReport)}

    <div class="chart-grid">
      <div class="gc">
        <div class="ch">
          <div><div class="ch-title">Wpłaty i koszty</div><div class="ch-sub">12 miesięcy · według okresu należności</div></div>
          <div class="legend">
            <div class="leg"><div class="leg-sq" style="background:#8b5cf6"></div>Wpłaty</div>
            <div class="leg"><div class="leg-sq" style="background:#6b6ba0"></div>Koszty + podatek</div>
            <div class="leg"><div class="leg-sq" style="background:#06b6d4"></div>Netto</div>
          </div>
        </div>
        <div style="padding:16px 20px 18px"><div style="position:relative;height:230px"><canvas id="r-chart"></canvas></div></div>
      </div>
      <div class="gc">
        <div class="ch"><div><div class="ch-title">Struktura kosztów</div><div class="ch-sub">${escapeHtml(r.period_label)} · ${fmtPLN(totals.expenses)} PLN</div></div></div>
        <div style="padding:14px 20px">
          ${
            r.costs_by_category.length === 0
              ? emptyState('Brak kosztów w okresie.', 'Dodaj wpis w zakładce „Koszty".')
              : (() => {
                  const t = r.costs_by_category.reduce((s, c) => s + c.total, 0);
                  return (
                    r.costs_by_category
                      .map((c, i) => {
                        const pct = t ? c.total / t : 0;
                        const color = palette[i % palette.length];
                        return `<div class="cost-row">
                <div class="cr-dot" style="background:${color}"></div>
                <div class="cr-label">${escapeHtml(costCategoryLabel(c.category))}</div>
                <div class="cr-pct">${(pct * 100).toFixed(0)}%</div>
                <div class="cr-bar-wrap"><div class="cr-bar-fill" style="width:${pct * 100}%;background:${color}"></div></div>
                <div class="cr-val">${fmtPLN(c.total)} zł</div>
              </div>`;
                      })
                      .join('') +
                    `<div class="cost-row" style="font-weight:700"><div class="cr-dot" style="background:var(--t1)"></div><div class="cr-label" style="font-weight:700;color:var(--t1)">Łącznie</div><div class="cr-pct">100%</div><div class="cr-bar-wrap"><div class="cr-bar-fill" style="width:100%;background:var(--t1)"></div></div><div class="cr-val">${fmtPLN(t)} zł</div></div>`
                  );
                })()
          }
        </div>
      </div>
    </div>

    <div><h3 class="ch-title">Rozliczenie lokali</h3><div class="ch-sub">Wybierz nieruchomość, aby zawęzić tabelę poniżej. Podsumowania portfela pozostają bez zmian.</div></div>
    <div class="prop-selector">
      <div role="button" tabindex="0" aria-controls="unit-breakdown" class="prop-card${selProp === 'all' ? ' sel' : ''}" data-rp="all" aria-pressed="${selProp === 'all'}">
        <div style="display:flex;justify-content:space-between"><div style="width:36px;height:36px;border-radius:10px;background:var(--violet-l);display:flex;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" style="width:16px;height:16px;stroke:var(--violet);fill:none;stroke-width:1.8"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg></div>${chip('chip-v', 'wszystkie')}</div>
        <div class="pc-name">Wszystkie nieruchomości</div><div class="pc-addr">${r.properties.length} obiekty</div>
        <div class="pc-stats">
          <div><div class="pcs-lbl">Wpłaty</div><div class="pcs-val" style="color:var(--emerald)">${fmtPLN(totals.revenue)}</div></div>
          <div><div class="pcs-lbl">Marża</div><div class="pcs-val" style="color:var(--emerald)">${(margin * 100).toFixed(0)}%</div></div>
          <div><div class="pcs-lbl">Koszty</div><div class="pcs-val">${fmtPLN(totals.expenses)}</div></div>
          <div><div class="pcs-lbl">Lokali</div><div class="pcs-val">${r.properties.reduce((s, p) => s + (p.units_count || 0), 0)}</div></div>
        </div>
      </div>
      ${r.properties
        .map(
          (p, i) => `
        <div role="button" tabindex="0" aria-controls="unit-breakdown" class="prop-card${String(selProp) === String(p.id) ? ' sel' : ''}" data-rp="${p.id}" aria-pressed="${String(p.id) === selProp}">
          <div style="display:flex;justify-content:space-between"><div style="width:36px;height:36px;border-radius:10px;background:var(--${i % 2 ? 'cyan' : 'emerald'}-l);display:flex;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" style="width:16px;height:16px;stroke:var(--${i % 2 ? 'cyan' : 'emerald'});fill:none;stroke-width:1.8"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg></div>${chip('chip-c', 'Lokale')}</div>
          <div class="pc-name">${escapeHtml(p.name)}</div><div class="pc-addr">${p.units_count} ${p.units_count === 1 ? 'lokal' : 'lokali'}${p.district ? ' · ' + escapeHtml(p.district) : ''}</div>
          <div class="pc-stats">
            <div><div class="pcs-lbl">Wpłaty</div><div class="pcs-val" style="color:var(--emerald)">${fmtPLN(p.revenue)}</div></div>
            <div><div class="pcs-lbl">Marża</div><div class="pcs-val" style="color:var(--emerald)">${((p.margin || 0) * 100).toFixed(0)}%</div></div>
            <div><div class="pcs-lbl">Koszty</div><div class="pcs-val">${fmtPLN(p.expenses)}</div></div>
            <div><div class="pcs-lbl">Należności</div><div class="pcs-val">${r.per_unit.filter((u) => u.property_id === p.id && u.payment_id).length}</div></div>
          </div>
        </div>`,
        )
        .join('')}
    </div>

    <div id="unit-breakdown" aria-live="polite">${unitTable(selProp)}</div>
    ${renderOwnerStatement(ownerReport)}`;

  document.getElementById('btn-refresh').onclick = () => render();
  root.querySelector('[data-close-report]')?.addEventListener('click', async () => {
    await Api.post('/payments/approve-month', { period: State.period });
    await render();
  });
  root.querySelector('[data-report-correction]')?.addEventListener('click', () => {
    formModal({
      title: 'Korekta zamkniętego rozliczenia',
      fields: [{ name: 'reason', label: 'Uzasadnienie korekty', type: 'textarea', required: true }],
      initial: {},
      onSubmit: async (body) => {
        await Api.post('/reports/' + State.period + '/corrections', body);
        await render();
      },
    });
  });
  document.getElementById('btn-pdf').onclick = () => {
    window.location = `/api/export/report.pdf?period=${State.period}&v=${Date.now()}`;
  };
  const cards = root.querySelectorAll('[data-rp]');
  for (const card of cards) {
    card.onclick = () => {
      State.reportProp = card.dataset.rp;
      for (const item of cards) {
        item.classList.toggle('sel', item === card);
        item.setAttribute('aria-pressed', String(item === card));
      }
      root.querySelector('#unit-breakdown').innerHTML = unitTable(State.reportProp);
    };
    card.onkeydown = (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        card.click();
      }
    };
  }

  const ctx = document.getElementById('r-chart');
  if (ctx && r.chart_12m) {
    const net = r.chart_12m.map((x) => (x.revenue || 0) - (x.expenses || 0) - (x.tax || 0));
    State.charts.reports = new Chart(ctx, {
      type: 'line',
      data: {
        labels: r.chart_12m.map(
          (x) => PL_MONTHS_SHORT[+x.period.split('-')[1] - 1] + ' ' + x.period.slice(2, 4),
        ),
        datasets: [
          {
            label: 'Wpłaty',
            data: r.chart_12m.map((x) => x.revenue),
            borderColor: '#8b5cf6',
            backgroundColor: 'rgba(139,92,246,0.1)',
            fill: true,
            tension: 0.4,
            pointRadius: 3,
            borderWidth: 2.5,
          },
          {
            label: 'Koszty + podatek',
            data: r.chart_12m.map((x) => (x.expenses || 0) + (x.tax || 0)),
            borderColor: '#6b6ba0',
            backgroundColor: 'rgba(107,107,160,0.07)',
            fill: true,
            tension: 0.4,
            pointRadius: 3,
            borderWidth: 2,
            borderDash: [4, 3],
          },
          {
            label: 'Netto',
            data: net,
            borderColor: '#06b6d4',
            backgroundColor: 'transparent',
            tension: 0.4,
            pointRadius: 3,
            borderWidth: 2,
          },
        ],
      },
      options: chartBaseOpts(),
    });
  }
}

function renderOwnerStatement(report) {
  if (!report) return '';
  const totals = report.totals || {};
  const risks = report.risks || {};
  const riskCount =
    Number(risks.arrears_count || 0) +
    Number(risks.contracts_ending_60d || 0) +
    Number(risks.documents_expiring_60d || 0) +
    Number(risks.bank_unresolved || 0);
  return `<details class="gc owner-statement" open>
    <summary class="owner-statement-summary">
      <div><div class="ch-title">Raport właścicielski · ${escapeHtml(report.range.from)} — ${escapeHtml(report.range.to)}</div><div class="ch-sub">wynik portfela, ściągalność, ryzyka i uzgodnienie bankowe</div></div>
      ${chip(riskCount ? 'chip-a' : 'chip-e', riskCount ? `${riskCount} sygnałów` : 'bez pilnych sygnałów', !riskCount)}
    </summary>
    <div class="owner-statement-body">
      <div class="sum-grid sum-grid-5">
        <div class="sum-cell"><div class="sc-lbl">Ściągalność</div><div class="sc-val">${fmtPLN2(totals.collection_rate)}<span class="sc-unit">%</span></div><div class="sc-delta ${totals.collection_rate >= 95 ? 'delta-up' : 'delta-dn'}">${fmtPLN(totals.collected)} / ${fmtPLN(totals.expected)} zł · bez nadpłat</div></div>
        <div class="sum-cell"><div class="sc-lbl">Wpłaty za 12 mies.</div><div class="sc-val">${fmtPLN(totals.revenue)}<span class="sc-unit"> PLN</span></div><div class="sc-delta delta-n">zaksięgowane wpłaty</div></div>
        <div class="sum-cell"><div class="sc-lbl">Koszty</div><div class="sc-val">${fmtPLN(totals.expenses)}<span class="sc-unit"> PLN</span></div><div class="sc-delta delta-n">${fmtPLN2(totals.cost_ratio)}% przychodu</div></div>
        <div class="sum-cell"><div class="sc-lbl">Netto właściciela</div><div class="sc-val">${fmtPLN(totals.net)}<span class="sc-unit"> PLN</span></div><div class="sc-delta ${totals.net >= 0 ? 'delta-up' : 'delta-dn'}">po kosztach i podatku</div></div>
        <div class="sum-cell"><div class="sc-lbl">Marża netto</div><div class="sc-val">${fmtPLN2(totals.net_margin)}<span class="sc-unit">%</span></div><div class="sc-delta delta-n">wynik / przychód</div></div>
      </div>
      <div class="owner-risk-grid">
        <div class="owner-risk ${risks.arrears_count ? 'warn' : ''}"><strong>${Number(risks.arrears_count || 0)}</strong><span>Zaległe płatności</span><small>${fmtPLN(risks.arrears_amount || 0)} PLN</small></div>
        <div class="owner-risk ${risks.bank_unresolved ? 'warn' : ''}"><strong>${Number(risks.bank_unresolved || 0)}</strong><span>Nieuzgodnione wpłaty</span><small>${fmtPLN(report.reconciliation?.matched_amount || 0)} PLN uzgodnione</small></div>
        <div class="owner-risk ${risks.contracts_ending_60d ? 'warn' : ''}"><strong>${Number(risks.contracts_ending_60d || 0)}</strong><span>Umowy do 60 dni</span><small>do decyzji</small></div>
        <div class="owner-risk ${risks.documents_expiring_60d ? 'warn' : ''}"><strong>${Number(risks.documents_expiring_60d || 0)}</strong><span>Dokumenty do 60 dni</span><small>do odnowienia</small></div>
      </div>
      <div class="ch inline"><div><div class="ch-title">Wynik nieruchomości</div><div class="ch-sub">ranking za cały zakres raportu</div></div></div>
      <div class="table-wrap"><table class="t owner-property-table">
        <thead><tr><th>Nieruchomość</th><th>Przychód</th><th>Ściągalność</th><th>Koszty</th><th>Podatek</th><th>Netto</th><th>Marża</th></tr></thead>
        <tbody>${(report.properties || [])
          .map(
            (property) =>
              `<tr><td><strong>${escapeHtml(property.name)}</strong></td><td class="mono-e">${fmtPLN(property.revenue)} zł</td><td class="mono">${fmtPLN2(property.collection_rate)}%</td><td class="mono-r">${fmtPLN(property.expenses)} zł</td><td class="mono">${fmtPLN(property.tax)} zł</td><td class="mono${property.net >= 0 ? '-e' : '-r'}">${fmtPLN(property.net)} zł</td><td>${chip(property.net_margin >= 0 ? 'chip-e' : 'chip-r', `${fmtPLN2(property.net_margin)}%`)}</td></tr>`,
          )
          .join('')}</tbody>
      </table></div>
    </div>
  </details>`;
}

function renderTaxReportCard(report) {
  if (!report) return '';
  const monthLabels = report.months.map((period) => PL_MONTHS[Number(period.slice(5, 7)) - 1]);
  const incomeTotal = report.income && report.income.total ? report.income.total : 0;
  const rows = (report.properties || [])
    .map(
      (row) => `
    <tr>
      <th>${escapeHtml(row.name)}</th>
      ${row.values.map((value) => `<td>${fmtPLN2(value)} zł</td>`).join('')}
      <td class="tax-total">${fmtPLN2(row.total)} zł</td>
      <td></td>
    </tr>`,
    )
    .join('');
  return `
    <div class="gc tax-card">
      <div class="ch">
        <div>
          <div class="ch-title">Raport podatkowy ${report.year} r.</div>
          <div class="ch-sub">Automatycznie z zaksięgowanych wpłat czynszu · ryczałt miesięczny</div>
        </div>
        ${chip('chip-a', `Dochód ${fmtPLN2(incomeTotal)} zł`)}
      </div>
      <div class="tax-table-wrap">
        <table class="tax-report-table">
          <thead>
            <tr>
              <th>Podatek ${report.year} r.</th>
              ${monthLabels.map((label) => `<th>${escapeHtml(label)}</th>`).join('')}
              <th>Sumy</th>
              <th>Dochód całkowity</th>
            </tr>
          </thead>
          <tbody>
            ${rows || `<tr><th>Brak nieruchomości</th><td colspan="14">—</td></tr>`}
            <tr class="tax-paid-row">
              <th>Podatek zapłacony</th>
              ${report.tax_paid.values.map((value) => `<td>${fmtPLN(value)} zł</td>`).join('')}
              <td class="tax-total">${fmtPLN(report.tax_paid.total)} zł</td>
              <td class="tax-income">${fmtPLN2(incomeTotal)} zł</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>`;
}
