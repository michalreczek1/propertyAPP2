// ═══════════════════════ BANK / UZGADNIANIE ═══════════════════════
function bankTransactionStatus(status) {
  return (
    {
      new: { cls: 'chip-n', label: 'Do dopasowania' },
      suggested: { cls: 'chip-a', label: 'Propozycja' },
      matched: { cls: 'chip-e', label: 'Uzgodniona' },
      ignored: { cls: 'chip-n', label: 'Pominięta' },
    }[status] || { cls: 'chip-n', label: status || '—' }
  );
}

async function renderBanking(root) {
  const status = State.bankStatus || 'all';
  const data = await Api.get(`/banking?status=${encodeURIComponent(status)}`);
  const transactions = data.transactions || [];
  const stats = data.stats || {};
  setTopbar(
    VIEW_TITLES.banking,
    `${Number(stats.matched || 0)} uzgodnionych · ${Number(stats.unmatched || 0) + Number(stats.suggested || 0)} oczekuje`,
    `<button class="tb-btn tb-ghost" id="bank-confirm-high" ${Number(stats.high_confidence || 0) ? '' : 'disabled'}>Uzgodnij pewne (${Number(stats.high_confidence || 0)})</button>
     <button class="tb-btn tb-primary" id="bank-import"><svg viewBox="0 0 24 24"><path d="M12 3v12"/><polyline points="7 10 12 15 17 10"/><path d="M4 21h16"/></svg>Import CSV</button>`,
  );
  root.innerHTML = `
    <div class="kpi-strip kpi-strip-flat-4 bank-kpis">
      <div class="kpi-sm"><div class="ks-label">Do dopasowania</div><div class="ks-val">${Number(stats.unmatched || 0)}</div><div class="ks-delta delta-n">wymagają decyzji</div></div>
      <div class="kpi-sm"><div class="ks-label">Pewne propozycje</div><div class="ks-val">${Number(stats.high_confidence || 0)}</div><div class="ks-delta delta-up">gotowe do zatwierdzenia</div></div>
      <div class="kpi-sm"><div class="ks-label">Uzgodnione</div><div class="ks-val">${Number(stats.matched || 0)}</div><div class="ks-delta delta-n">transakcji</div></div>
      <div class="kpi-sm"><div class="ks-label">Kwota uzgodniona</div><div class="ks-val">${fmtPLN(stats.matched_amount || 0)}<span class="ks-unit">PLN</span></div><div class="ks-delta delta-n">łącznie</div></div>
    </div>
    <div class="gc">
      <div class="ch bank-toolbar">
        <div><div class="ch-title">Wyciąg bankowy</div><div class="ch-sub">dopasowanie kwoty, najemcy, lokalu i okresu</div></div>
        <div class="filter-tabs bank-filter-tabs">
          ${[
            ['all', 'Wszystkie'],
            ['suggested', 'Propozycje'],
            ['new', 'Niedopasowane'],
            ['matched', 'Uzgodnione'],
            ['ignored', 'Pominięte'],
          ]
            .map(
              ([value, label]) =>
                `<button class="ftab ${status === value ? 'on' : ''}" data-bank-status="${value}">${label}</button>`,
            )
            .join('')}
        </div>
      </div>
      <div class="bank-list">
        ${
          transactions.length
            ? transactions
                .map((transaction) => {
                  const state = bankTransactionStatus(transaction.status);
                  const suggestion = transaction.suggested_payment_id
                    ? `<div class="bank-suggestion">
                        <div><strong>${escapeHtml(transaction.suggested_tenant_name || 'Płatność')}</strong><span>${escapeHtml(transaction.suggested_property_name || '')} ${escapeHtml(transaction.suggested_unit_code || transaction.suggested_unit_name || '')} · ${escapeHtml(transaction.suggested_period || '')}</span></div>
                        <div class="bank-confidence">${Number(transaction.confidence || 0)}%</div>
                       </div>
                       <div class="bank-reason">${escapeHtml(transaction.match_reason || '')}</div>`
                    : `<div class="bank-reason">${escapeHtml(transaction.match_reason || 'Brak jednoznacznego dopasowania — wybierz płatność ręcznie.')}</div>`;
                  let actions = '';
                  if (transaction.status === 'suggested') {
                    actions = `<button class="tb-btn tb-primary" data-bank-match="${transaction.id}">Zatwierdź</button>
                               <button class="tb-btn tb-ghost" data-bank-manual="${transaction.id}">Zmień</button>
                               <button class="tb-btn tb-ghost" data-bank-ignore="${transaction.id}">Pomiń</button>`;
                  } else if (transaction.status === 'new') {
                    actions = `<button class="tb-btn tb-primary" data-bank-manual="${transaction.id}">Dopasuj</button>
                               <button class="tb-btn tb-ghost" data-bank-ignore="${transaction.id}">Pomiń</button>`;
                  } else if (transaction.status === 'matched') {
                    actions = `<button class="tb-btn tb-ghost" data-bank-undo="${transaction.id}">Cofnij uzgodnienie</button>`;
                  } else if (transaction.status === 'ignored') {
                    actions = `<button class="tb-btn tb-ghost" data-bank-reopen="${transaction.id}">Przywróć</button>`;
                  }
                  return `<article class="bank-row">
                    <div class="bank-date"><strong>${fmtDate(transaction.booked_date)}</strong><span>${escapeHtml(transaction.bank_name || transaction.file_name || '')}</span></div>
                    <div class="bank-main"><div class="bank-title">${escapeHtml(transaction.title || 'Bez tytułu')}</div><div class="bank-party">${escapeHtml(transaction.counterparty || 'Nieznany kontrahent')}</div>${suggestion}</div>
                    <div class="bank-amount ${Number(transaction.amount) < 0 ? 'negative' : ''}">${fmtPLN2(transaction.amount)} <span>${escapeHtml(transaction.currency || 'PLN')}</span></div>
                    <div class="bank-state">${chip(state.cls, state.label)}</div>
                    <div class="bank-actions">${actions}</div>
                  </article>`;
                })
                .join('')
            : emptyState('Brak transakcji w tym widoku.', 'Zaimportuj wyciąg CSV albo zmień filtr.')
        }
      </div>
    </div>`;

  root.querySelectorAll('[data-bank-status]').forEach((button) => {
    button.onclick = () => {
      State.bankStatus = button.dataset.bankStatus;
      render();
    };
  });
  root.querySelectorAll('[data-bank-match]').forEach((button) => {
    button.onclick = () => confirmBankTransaction(Number(button.dataset.bankMatch));
  });
  root.querySelectorAll('[data-bank-manual]').forEach((button) => {
    const transaction = transactions.find((row) => String(row.id) === button.dataset.bankManual);
    button.onclick = () => openManualBankMatch(transaction);
  });
  root.querySelectorAll('[data-bank-ignore]').forEach((button) => {
    button.onclick = async () => {
      await Api.post(`/banking/${button.dataset.bankIgnore}/ignore`, {});
      toast('Transakcja pominięta', 'info');
      render();
    };
  });
  root.querySelectorAll('[data-bank-reopen]').forEach((button) => {
    button.onclick = async () => {
      await Api.post(`/banking/${button.dataset.bankReopen}/reopen`, {});
      toast('Transakcja przywrócona');
      render();
    };
  });
  root.querySelectorAll('[data-bank-undo]').forEach((button) => {
    button.onclick = () =>
      confirmDialog({
        title: 'Cofnij uzgodnienie',
        message: 'Płatność odzyska stan sprzed powiązania z tą transakcją.',
        danger: true,
        onYes: async () => {
          await Api.post(`/banking/${button.dataset.bankUndo}/undo`, {});
          toast('Uzgodnienie cofnięte', 'info');
          render();
        },
      });
  });
  document.getElementById('bank-import').onclick = openBankImportDialog;
  document.getElementById('bank-confirm-high').onclick = () => {
    if (!Number(stats.high_confidence || 0)) return;
    confirmDialog({
      title: 'Uzgodnij pewne propozycje',
      message: `Zatwierdzić ${Number(stats.high_confidence || 0)} jednoznacznych dopasowań? Każde można później cofnąć.`,
      onYes: async () => {
        const result = await Api.post('/banking/confirm-high', { threshold: 85 });
        toast(`Uzgodniono: ${result.confirmed}`);
        render();
      },
    });
  };
}

function confirmBankTransaction(transactionId) {
  confirmDialog({
    title: 'Zatwierdź uzgodnienie',
    message: 'Kwota transakcji zostanie dopisana do wskazanej płatności. Operację można cofnąć.',
    onYes: async () => {
      await Api.post(`/banking/${transactionId}/match`, {});
      toast('Wpłata uzgodniona');
      render();
    },
  });
}

function openBankImportDialog() {
  const dialog = modal({
    title: 'Import wyciągu bankowego',
    body: `<div class="form-grid">
      <div class="form-row full"><label>Plik CSV</label><input type="file" id="bank-file" accept=".csv,.txt,text/csv"></div>
      <div class="form-row full"><label>Bank / rachunek (opcjonalnie)</label><input id="bank-name" placeholder="np. ING — najem"></div>
      <div class="form-hint full">Obsługiwane kolumny: data, kwota, tytuł/opis, kontrahent i rachunek. Duplikaty są pomijane automatycznie.</div>
    </div>`,
    footer: `<button class="tb-btn tb-ghost" id="bank-import-cancel">Anuluj</button><button class="tb-btn tb-primary" id="bank-import-save">Importuj i dopasuj</button>`,
  });
  dialog.root.querySelector('#bank-import-cancel').onclick = dialog.close;
  dialog.root.querySelector('#bank-import-save').onclick = async () => {
    const file = dialog.root.querySelector('#bank-file').files[0];
    if (!file) return toast('Wybierz plik CSV', 'err');
    const form = new FormData();
    form.append('file', file);
    form.append('bank_name', dialog.root.querySelector('#bank-name').value.trim());
    try {
      const result = await Api.upload('/banking/import', form);
      toast(`Zaimportowano ${result.imported}, duplikaty ${result.duplicates}`);
      dialog.close();
      render();
    } catch (error) {
      toast(error.message, 'err');
    }
  };
}

async function openManualBankMatch(transaction) {
  if (!transaction) return;
  const batches = await Promise.all(
    ['overdue', 'pending', 'partial'].map((status) => Api.get(`/payments?status=${status}`).catch(() => [])),
  );
  const payments = Array.from(new Map(batches.flat().map((payment) => [payment.id, payment])).values()).sort(
    (a, b) => String(b.period).localeCompare(String(a.period)),
  );
  if (!payments.length) return toast('Brak otwartych płatności do uzgodnienia', 'err');
  const dialog = modal({
    title: 'Ręczne dopasowanie wpłaty',
    body: `<div class="bank-match-summary"><strong>${fmtPLN2(transaction.amount)} ${escapeHtml(transaction.currency || 'PLN')}</strong><span>${fmtDate(transaction.booked_date)} · ${escapeHtml(transaction.counterparty || '')}</span><p>${escapeHtml(transaction.title || '')}</p></div>
      <div class="form-grid">
        <div class="form-row full"><label>Płatność</label><select id="bank-payment">${payments
          .map(
            (payment) =>
              `<option value="${payment.id}" ${String(payment.id) === String(transaction.suggested_payment_id) ? 'selected' : ''}>${escapeHtml(payment.tenant_name || '—')} · ${escapeHtml(payment.property_name || '')} ${escapeHtml(payment.unit_code || payment.unit_name || '')} · ${escapeHtml(payment.period)} · pozostało ${fmtPLN(Math.max(0, Number(payment.expected_total || 0) - Number(payment.total_paid || 0)))} zł</option>`,
          )
          .join('')}</select></div>
        <div class="form-row full"><label>Kwota do przypisania</label><input id="bank-match-amount" type="number" step="0.01" min="0.01" max="${Number(transaction.amount)}" value="${Number(transaction.amount)}"></div>
      </div>`,
    footer: `<button class="tb-btn tb-ghost" id="bank-match-cancel">Anuluj</button><button class="tb-btn tb-primary" id="bank-match-save">Zatwierdź dopasowanie</button>`,
  });
  dialog.root.querySelector('#bank-match-cancel').onclick = dialog.close;
  dialog.root.querySelector('#bank-match-save').onclick = async () => {
    try {
      await Api.post(`/banking/${transaction.id}/match`, {
        payment_id: Number(dialog.root.querySelector('#bank-payment').value),
        amount: Number(dialog.root.querySelector('#bank-match-amount').value),
      });
      toast('Wpłata uzgodniona');
      dialog.close();
      render();
    } catch (error) {
      toast(error.message, 'err');
    }
  };
}
