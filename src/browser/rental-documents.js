function rentalDocumentsHtml(tenant) {
  const groups = tenant.rental_documents || [];
  if (!groups.length) return emptyState('Brak dokumentów najmu.', 'Dodaj umowę bazową albo pierwszy aneks.');
  const activeContract = (tenant.contracts || []).find((contract) => contract.status === 'active');
  return `
    <section class="rental-documents-section">
      <div class="rental-documents-heading">
        <div><div class="ch-title">Umowa i aneksy</div><div class="ch-sub">Dokumenty są grupowane przy właściwej umowie, nie jako osobne umowy.</div></div>
        ${activeContract ? `<button class="tb-btn tb-primary" type="button" data-add-tenant-amendment="${activeContract.id}">＋ Dodaj aneks</button>` : ''}
      </div>
      <div class="rental-contract-groups">
        ${groups
          .map((group) => {
            const contract = group.contract;
            const terms = contractTerms(contract);
            const documents = group.documents || [];
            const amendments = group.amendments || [];
            const linkedAmendmentDocuments = new Set(
              amendments.map((amendment) => Number(amendment.document_id)).filter(Boolean),
            );
            const baseDocuments = documents.filter((document) => document.category === 'umowa');
            const otherDocuments = documents.filter(
              (document) =>
                document.category !== 'umowa' && !linkedAmendmentDocuments.has(Number(document.id)),
            );
            const baseTimeline = baseDocuments.length
              ? baseDocuments
                  .map(
                    (document) => `
                    <div class="rental-timeline-row">
                      <div class="rental-timeline-dot"></div>
                      <div class="rental-timeline-card">
                        <div class="rental-timeline-main"><div><strong>Umowa najmu ${escapeHtml(document.document_number || '')}</strong><small>${document.workflow_status === 'signed' ? 'Podpisana' : 'Wgrana'} ${fmtDate(document.uploaded_at)} · dokument bazowy</small></div>${documentWorkflowChip(document.workflow_status)}</div>
                        <div class="rental-timeline-change"><b>Warunki początkowe</b><span>${fmtDate(contract.start_date)}–${fmtDate(contract.end_date)} · ${fmtPLN(contract.rent)} zł + ${fmtPLN(contract.media_advance)} zł media</span></div>
                        <div class="rental-timeline-actions"><a class="rental-document-action" href="/api/documents/${document.id}/download" download>Pobierz</a><button class="rental-document-action" type="button" data-edit-rental-document="${document.id}">Obieg</button></div>
                      </div>
                    </div>`,
                  )
                  .join('')
              : `
                  <div class="rental-timeline-row missing">
                    <div class="rental-timeline-dot"></div>
                    <div class="rental-timeline-card"><div class="rental-timeline-main"><div><strong>Umowa najmu</strong><small>Brak wgranego dokumentu bazowego.</small></div>${chip('chip-a', 'Brak pliku')}</div></div>
                  </div>`;
            const amendmentTimeline = amendments
              .map(
                (amendment) => `
                <div class="rental-timeline-row">
                  <div class="rental-timeline-dot"></div>
                  <div class="rental-timeline-card">
                    <div class="rental-timeline-main"><div><strong>Aneks nr ${escapeHtml(amendment.amendment_number)}</strong><small>${amendment.signed_date ? `Podpisany ${fmtDate(amendment.signed_date)} · ` : 'Szkic · '}${amendment.status === 'signed' ? `obowiązuje od ${fmtDate(amendment.effective_date)}` : `planowany od ${fmtDate(amendment.effective_date)}`}</small></div>${amendmentStatusChip(amendment)}</div>
                    <div class="rental-timeline-change"><b>${escapeHtml(amendmentChangesLabel(amendment))}</b><span>${amendment.notes ? escapeHtml(amendment.notes) : amendment.document_name ? escapeHtml(amendment.document_name) : 'Brak dołączonego pliku'}</span></div>
                    <div class="rental-timeline-actions">${amendment.document_id ? `<a class="rental-document-action" href="/api/documents/${amendment.document_id}/download" download>Pobierz</a>` : ''}${amendment.document_id ? `<button class="rental-document-action" type="button" data-edit-rental-document="${amendment.document_id}">Obieg</button>` : ''}${amendment.status === 'draft' ? `<button class="rental-document-action" type="button" data-edit-tenant-amendment="${contract.id}:${amendment.id}">Edytuj</button><button class="rental-document-action" type="button" data-sign-tenant-amendment="${contract.id}:${amendment.id}">${amendment.document_id ? 'Podpisz szkic' : 'Dołącz i podpisz'}</button>` : `<button class="rental-document-action" type="button" data-edit-signed-amendment="${contract.id}:${amendment.id}">Edytuj dane</button>`}</div>
                  </div>
                </div>`,
              )
              .join('');
            const otherTimeline = otherDocuments
              .map(
                (document) => `
                <div class="rental-timeline-row secondary">
                  <div class="rental-timeline-dot"></div>
                  <div class="rental-timeline-card"><div class="rental-timeline-main"><div><strong>${escapeHtml(document.name)}</strong><small>${escapeHtml(document.category || 'dokument')} · ${fmtDate(document.uploaded_at)}</small></div>${documentWorkflowChip(document.workflow_status)}</div><div class="rental-timeline-actions"><a class="rental-document-action" href="/api/documents/${document.id}/download" download>Pobierz</a><button class="rental-document-action" type="button" data-edit-rental-document="${document.id}">Obieg</button></div></div>
                </div>`,
              )
              .join('');
            return `
              <article class="rental-contract-group">
                <div class="rental-contract-summary">
                  <div><strong>Najem: ${escapeHtml(contract.property_name || tenant.property_name || '—')} ${escapeHtml(contract.unit_code || contract.unit_name || '')}</strong><span>${fmtDate(contract.start_date)}–${fmtDate(terms.end_date)} · aktualnie ${fmtPLN(terms.rent)} zł + ${fmtPLN(terms.media_advance)} zł media</span></div>
                  <div class="rental-contract-actions"><button class="tb-btn tb-ghost" type="button" data-open-contract-documents="${contract.id}">Inny dokument</button></div>
                </div>
                <div class="rental-timeline">${baseTimeline}${amendmentTimeline}${otherTimeline}</div>
              </article>`;
          })
          .join('')}
      </div>
    </section>`;
}

window.openTenantAmendmentForm = async function (tenantId) {
  const tenant = await Api.get(`/tenants/${tenantId}`);
  const activeContract = (tenant.contracts || []).find((contract) => contract.status === 'active');
  if (!activeContract) return toast('Ten najemca nie ma aktywnej umowy, do której można dodać aneks.', 'err');
  const selectedId = String(activeContract.id);
  const selectedGroup = (tenant.rental_documents || []).find(
    (group) => String(group.contract.id) === selectedId,
  );
  const suggestedNumber = `${((selectedGroup?.amendments || []).length || 0) + 1}/A/${new Date().getFullYear()}`;
  const dialog = modal({
    title: `Dodawanie aneksu · ${tenant.name}`,
    wide: true,
    body: `
      <div class="amendment-form-panel">
        <div class="amendment-form-intro"><div><div class="ch-title">Nowy aneks do umowy</div><div class="ch-sub">Zmiany warunków są zapisane razem z dokumentem i datą obowiązywania.</div></div><button type="button" class="tb-btn tb-ghost" id="amendment-back">← Dokumenty najmu</button></div>
        <form id="amendment-form" class="form-grid compact">
          <div class="form-row full"><label>Aktywna umowa bazowa</label><div class="amendment-contract-readonly" id="amendment-contract">${escapeHtml(`${activeContract.property_name || tenant.property_name || '—'} ${activeContract.unit_code || activeContract.unit_name || ''} · ${fmtDate(activeContract.start_date)}–${fmtDate(contractTerms(activeContract).end_date)}`)}</div></div>
          <div class="form-row"><label>Numer aneksu</label><input id="amendment-number" required value="${escapeHtml(suggestedNumber)}"></div>
          <div class="form-row"><label>Nazwa dokumentu</label><input id="amendment-name" placeholder="Aneks do umowy najmu"></div>
          <div class="form-row"><label>Data podpisania</label><input id="amendment-signed-date" type="date" value="${todayISO()}"><div class="hint">Wymagana przy dodaniu podpisanego aneksu.</div></div>
          <div class="form-row"><label>Data wejścia zmian w życie</label><input id="amendment-effective-date" type="date" required value="${todayISO()}"><div class="hint">Pierwszy dzień, od którego stosujemy zmiany. To nie jest nowa data końca umowy.</div></div>
          <div class="form-row full amendment-change-toggle"><label><input id="amendment-change-end" type="checkbox"> Zmiana daty końca</label></div>
          <div class="form-row amendment-conditional" data-amendment-section="end"><label>Nowa data końca umowy</label><input id="amendment-end-date" type="date"><div class="hint">Ostatni dzień przedłużonego okresu najmu.</div></div>
          <div class="form-row full amendment-change-toggle"><label><input id="amendment-change-finance" type="checkbox"> Zmiana czynszu / mediów</label></div>
          <div class="form-row amendment-conditional" data-amendment-section="finance"><label>Nowy czynsz [PLN]</label><input id="amendment-rent" type="number" step="0.01" min="0"></div>
          <div class="form-row amendment-conditional" data-amendment-section="finance"><label>Nowa zaliczka na media [PLN]</label><input id="amendment-media" type="number" step="0.01" min="0"></div>
          <div class="form-row full amendment-change-toggle"><label><input id="amendment-change-payment-day" type="checkbox"> Zmiana terminu płatności</label></div>
          <div class="form-row amendment-conditional" data-amendment-section="payment-day"><label>Nowy dzień płatności</label><input id="amendment-pay-day" type="number" min="1" max="31"></div>
          <div class="form-row full"><label>Notatka</label><textarea id="amendment-notes" placeholder="Opcjonalnie wyjaśnij aneks, jeżeli nie zmienia on pól powyżej."></textarea></div>
          <div class="form-row full"><label>Podpisany plik PDF/JPG/PNG</label><input id="amendment-file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"><div class="hint">Szkic można zapisać bez pliku. Podpisany aneks wymaga pliku.</div></div>
          <div class="form-row full amendment-effective-note">Zmiany działają przy generowaniu nowych płatności od miesiąca daty „Obowiązuje od”. Już wygenerowane płatności pozostaną bez zmian.</div>
        </form>
      </div>`,
    footer: `<button class="tb-btn tb-ghost" id="amendment-save-draft">Zapisz szkic</button><button class="tb-btn tb-primary" id="amendment-save-signed">Dodaj podpisany aneks</button>`,
  });
  const root = dialog.root;
  const syncSections = () => {
    root.querySelectorAll('[data-amendment-section]').forEach((section) => {
      const key = section.dataset.amendmentSection;
      const input = root.querySelector(`#amendment-change-${key}`);
      section.classList.toggle('is-hidden', !input?.checked);
    });
  };
  root.querySelectorAll('[id^="amendment-change-"]').forEach((input) => (input.onchange = syncSections));
  syncSections();
  root.querySelector('#amendment-back').onclick = () => {
    dialog.close();
    openTenantDetails(tenantId);
  };
  const submit = async (status) => {
    const number = root.querySelector('#amendment-number').value.trim();
    const effectiveDate = root.querySelector('#amendment-effective-date').value;
    const notes = root.querySelector('#amendment-notes').value.trim();
    const file = root.querySelector('#amendment-file').files[0];
    const endChanged = root.querySelector('#amendment-change-end').checked;
    const financeChanged = root.querySelector('#amendment-change-finance').checked;
    const paymentDayChanged = root.querySelector('#amendment-change-payment-day').checked;
    const endDate = root.querySelector('#amendment-end-date').value;
    const rent = root.querySelector('#amendment-rent').value;
    const media = root.querySelector('#amendment-media').value;
    const payDay = root.querySelector('#amendment-pay-day').value;
    if (!number || !effectiveDate) return toast('Uzupełnij numer aneksu i datę obowiązywania.', 'err');
    if (endChanged && !endDate) return toast('Podaj nową datę końca umowy.', 'err');
    if (financeChanged && rent === '' && media === '')
      return toast('Podaj nowy czynsz lub nową zaliczkę na media.', 'err');
    if (paymentDayChanged && payDay === '') return toast('Podaj nowy dzień płatności.', 'err');
    if (!endDate && rent === '' && media === '' && payDay === '' && !notes) {
      return toast('Wskaż zmianę warunków albo dodaj notatkę wyjaśniającą aneks.', 'err');
    }
    if (status === 'signed' && !file) return toast('Podpisany aneks wymaga pliku PDF, JPG albo PNG.', 'err');
    const formData = new FormData();
    formData.append('amendment_number', number);
    formData.append('effective_date', effectiveDate);
    formData.append('status', status);
    if (root.querySelector('#amendment-name').value.trim())
      formData.append('name', root.querySelector('#amendment-name').value.trim());
    if (root.querySelector('#amendment-signed-date').value)
      formData.append('signed_date', root.querySelector('#amendment-signed-date').value);
    if (endChanged) formData.append('new_end_date', endDate);
    if (financeChanged && rent !== '') formData.append('rent', rent);
    if (financeChanged && media !== '') formData.append('media_advance', media);
    if (paymentDayChanged) formData.append('pay_by_day', payDay);
    if (notes) formData.append('notes', notes);
    if (file) formData.append('file', file);
    await Api.upload(`/contracts/${activeContract.id}/amendments`, formData);
    toast(status === 'signed' ? 'Dodano podpisany aneks' : 'Zapisano szkic aneksu');
    dialog.close();
    openTenantDetails(tenantId);
    render({ preserveScroll: true });
  };
  root.querySelector('#amendment-save-draft').onclick = () =>
    submit('draft').catch((error) => toast(amendmentErrorLabel(error.message), 'err'));
  root.querySelector('#amendment-save-signed').onclick = () =>
    submit('signed').catch((error) => toast(amendmentErrorLabel(error.message), 'err'));
};

window.openTenantAmendmentSignForm = async function (tenantId, contractId, amendmentId) {
  const snapshot = await Api.get(`/contracts/${contractId}/amendments`);
  const amendment = (snapshot.amendments || []).find((item) => Number(item.id) === Number(amendmentId));
  if (!amendment) return toast('Nie znaleziono szkicu aneksu.', 'err');
  if (amendment.status === 'signed') return toast('Ten aneks jest już podpisany.', 'info');
  const hasDocument = Boolean(amendment.document_id);
  const dialog = modal({
    title: `Podpisanie aneksu nr ${amendment.amendment_number}`,
    body: `
      <div class="amendment-form-panel compact-sign-panel">
        <div class="amendment-form-intro"><div><div class="ch-title">Podpisz szkic aneksu</div><div class="ch-sub">Po podpisaniu warunki będą obowiązywać od ${fmtDate(amendment.effective_date)}.</div></div>${amendmentStatusChip(amendment)}</div>
        <div class="amendment-effective-note">Jeżeli data obowiązywania jest w przeszłości, istniejące płatności nie zostaną zmienione automatycznie.</div>
        <form id="amendment-sign-form" class="form-grid compact">
          <div class="form-row"><label>Data podpisania</label><input id="amendment-sign-date" type="date" required value="${todayISO()}"></div>
          <div class="form-row full"><label>${hasDocument ? 'Nowy plik PDF/JPG/PNG (opcjonalnie)' : 'Podpisany plik PDF/JPG/PNG'}</label><input id="amendment-sign-file" type="file" ${hasDocument ? '' : 'required'} accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"><div class="hint">${hasDocument ? 'Wybranie pliku zastąpi wersję dołączoną do szkicu; poprzednia zostanie zarchiwizowana.' : 'Szkic nie ma pliku — dodaj podpisany dokument przed aktywacją.'}</div></div>
        </form>
      </div>`,
    footer: `<button class="tb-btn tb-ghost" id="amendment-sign-cancel">Anuluj</button><button class="tb-btn tb-primary" id="amendment-sign-confirm">Podpisz aneks</button>`,
  });
  const root = dialog.root;
  root.querySelector('#amendment-sign-cancel').onclick = dialog.close;
  root.querySelector('#amendment-sign-confirm').onclick = async () => {
    const signedDate = root.querySelector('#amendment-sign-date').value;
    const file = root.querySelector('#amendment-sign-file').files[0];
    if (!signedDate) return toast('Podaj datę podpisania aneksu.', 'err');
    if (!hasDocument && !file) return toast('Podpisany aneks wymaga pliku PDF, JPG albo PNG.', 'err');
    const button = root.querySelector('#amendment-sign-confirm');
    button.disabled = true;
    try {
      if (file) {
        const formData = new FormData();
        formData.append('file', file);
        await Api.upload(`/contracts/${contractId}/amendments/${amendmentId}/document`, formData);
      }
      await Api.post(`/contracts/${contractId}/amendments/${amendmentId}/sign`, { signed_date: signedDate });
      toast('Aneks został podpisany');
      dialog.close();
      openTenantDetails(tenantId);
      render({ preserveScroll: true });
    } catch (error) {
      button.disabled = false;
      toast(amendmentErrorLabel(error.message), 'err');
    }
  };
};

window.openTenantAmendmentEditForm = async function (tenantId, contractId, amendmentId) {
  const snapshot = await Api.get(`/contracts/${contractId}/amendments`);
  const amendment = (snapshot.amendments || []).find((item) => Number(item.id) === Number(amendmentId));
  if (!amendment) return toast('Nie znaleziono aneksu.', 'err');
  const signed = amendment.status === 'signed';
  const endChanged = amendment.new_end_date != null;
  const financeChanged = amendment.rent != null || amendment.media_advance != null;
  const paymentDayChanged = amendment.pay_by_day != null;
  const dialog = modal({
    title: `Edycja aneksu nr ${amendment.amendment_number}`,
    wide: true,
    body: `
      <div class="amendment-form-panel">
        <div class="amendment-form-intro"><div><div class="ch-title">${signed ? 'Edytuj podpisany aneks' : 'Edytuj szkic aneksu'}</div><div class="ch-sub">${signed ? 'Możesz poprawić wszystkie błędnie wpisane dane aneksu.' : 'Możesz poprawić wszystkie dane zapisane w szkicu.'}</div></div>${amendmentStatusChip(amendment)}</div>
        <form id="amendment-edit-form" class="form-grid compact">
          <div class="form-row"><label>Numer aneksu</label><input id="amendment-edit-number" required value="${escapeHtml(amendment.amendment_number)}"></div>
          <div class="form-row"><label>Nazwa dokumentu</label><input id="amendment-edit-name" required value="${escapeHtml(amendment.name || amendment.document_name || `Aneks nr ${amendment.amendment_number}`)}"></div>
          <div class="form-row"><label>Data podpisania</label><input id="amendment-edit-signed-date" type="date" ${signed ? 'required' : ''} value="${escapeHtml(amendment.signed_date || '')}"><div class="hint">Wymagana dla podpisanego aneksu.</div></div>
          <div class="form-row"><label>Data wejścia zmian w życie</label><input id="amendment-edit-effective-date" type="date" required value="${escapeHtml(amendment.effective_date)}"><div class="hint">Pierwszy dzień stosowania zmian, nie data końca umowy.</div></div>
          <div class="form-row full amendment-change-toggle"><label><input id="amendment-edit-change-end" type="checkbox" ${endChanged ? 'checked' : ''}> Zmiana daty końca</label></div>
          <div class="form-row amendment-conditional${endChanged ? '' : ' is-hidden'}" data-amendment-edit-section="end"><label>Nowa data końca umowy</label><input id="amendment-edit-end-date" type="date" value="${escapeHtml(amendment.new_end_date || '')}"><div class="hint">Ostatni dzień zmienionego okresu najmu.</div></div>
          <div class="form-row full amendment-change-toggle"><label><input id="amendment-edit-change-finance" type="checkbox" ${financeChanged ? 'checked' : ''}> Zmiana czynszu / mediów</label></div>
          <div class="form-row amendment-conditional${financeChanged ? '' : ' is-hidden'}" data-amendment-edit-section="finance"><label>Nowy czynsz [PLN]</label><input id="amendment-edit-rent" type="number" step="0.01" min="0" value="${amendment.rent ?? ''}"></div>
          <div class="form-row amendment-conditional${financeChanged ? '' : ' is-hidden'}" data-amendment-edit-section="finance"><label>Nowa zaliczka na media [PLN]</label><input id="amendment-edit-media" type="number" step="0.01" min="0" value="${amendment.media_advance ?? ''}"></div>
          <div class="form-row full amendment-change-toggle"><label><input id="amendment-edit-change-payment-day" type="checkbox" ${paymentDayChanged ? 'checked' : ''}> Zmiana terminu płatności</label></div>
          <div class="form-row amendment-conditional${paymentDayChanged ? '' : ' is-hidden'}" data-amendment-edit-section="payment-day"><label>Nowy dzień płatności</label><input id="amendment-edit-pay-day" type="number" min="1" max="31" value="${amendment.pay_by_day ?? ''}"></div>
          <div class="form-row full"><label>Notatka</label><textarea id="amendment-edit-notes">${escapeHtml(amendment.notes || '')}</textarea></div>
          <div class="form-row full"><label>${amendment.document_id ? 'Zastąp plik PDF/JPG/PNG (opcjonalnie)' : 'Dołącz plik PDF/JPG/PNG (opcjonalnie)'}</label><input id="amendment-edit-file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"><div class="hint">${amendment.document_id ? 'Poprzednia wersja pliku zostanie zarchiwizowana.' : signed ? 'Podpisany aneks powinien mieć dołączony plik.' : 'Plik można również dołączyć podczas podpisywania.'}</div></div>
          ${signed ? '<div class="form-row full amendment-effective-note">Korekta warunków przeliczy bieżący status umowy. Już wygenerowane płatności pozostaną bez zmian.</div>' : ''}
        </form>
      </div>`,
    footer: `<button class="tb-btn tb-ghost" id="amendment-edit-cancel">Anuluj</button><button class="tb-btn tb-primary" id="amendment-edit-save">Zapisz zmiany</button>`,
  });
  const root = dialog.root;
  const syncSections = () => {
    root.querySelectorAll('[data-amendment-edit-section]').forEach((section) => {
      const key = section.dataset.amendmentEditSection;
      const input = root.querySelector(`#amendment-edit-change-${key}`);
      section.classList.toggle('is-hidden', !input?.checked);
    });
  };
  root.querySelectorAll('[id^="amendment-edit-change-"]').forEach((input) => (input.onchange = syncSections));
  root.querySelector('#amendment-edit-cancel').onclick = dialog.close;
  root.querySelector('#amendment-edit-save').onclick = async () => {
    const number = root.querySelector('#amendment-edit-number').value.trim();
    const name = root.querySelector('#amendment-edit-name').value.trim();
    const signedDate = root.querySelector('#amendment-edit-signed-date').value;
    const effectiveDate = root.querySelector('#amendment-edit-effective-date').value;
    const notes = root.querySelector('#amendment-edit-notes').value.trim();
    const changeEnd = root.querySelector('#amendment-edit-change-end').checked;
    const changeFinance = root.querySelector('#amendment-edit-change-finance').checked;
    const changePaymentDay = root.querySelector('#amendment-edit-change-payment-day').checked;
    const endDate = root.querySelector('#amendment-edit-end-date').value;
    const rent = root.querySelector('#amendment-edit-rent').value;
    const media = root.querySelector('#amendment-edit-media').value;
    const payDay = root.querySelector('#amendment-edit-pay-day').value;
    const file = root.querySelector('#amendment-edit-file').files[0];
    if (!number || !name || !effectiveDate)
      return toast('Uzupełnij numer, nazwę dokumentu i datę wejścia zmian w życie.', 'err');
    if (signed && !signedDate) return toast('Podaj datę podpisania aneksu.', 'err');
    if (changeEnd && !endDate) return toast('Podaj nową datę końca umowy.', 'err');
    if (changeFinance && rent === '' && media === '')
      return toast('Podaj nowy czynsz lub nową zaliczkę na media.', 'err');
    if (changePaymentDay && payDay === '') return toast('Podaj nowy dzień płatności.', 'err');
    if (!changeEnd && !changeFinance && !changePaymentDay && !notes)
      return toast('Wskaż zmianę warunków albo dodaj notatkę wyjaśniającą aneks.', 'err');
    const button = root.querySelector('#amendment-edit-save');
    button.disabled = true;
    try {
      await Api.put(`/contracts/${contractId}/amendments/${amendmentId}`, {
        amendment_number: number,
        name,
        signed_date: signedDate || null,
        effective_date: effectiveDate,
        new_end_date: changeEnd ? endDate : null,
        rent: changeFinance && rent !== '' ? Number(rent) : null,
        media_advance: changeFinance && media !== '' ? Number(media) : null,
        pay_by_day: changePaymentDay ? Number(payDay) : null,
        notes: notes || null,
      });
      if (file) {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('name', name);
        formData.append('notes', notes);
        await Api.upload(`/contracts/${contractId}/amendments/${amendmentId}/document`, formData);
      }
      toast(signed ? 'Zaktualizowano podpisany aneks' : 'Zaktualizowano szkic aneksu');
      dialog.close();
      openTenantDetails(tenantId);
      render({ preserveScroll: true });
    } catch (error) {
      button.disabled = false;
      toast(amendmentErrorLabel(error.message), 'err');
    }
  };
};

window.openSignedAmendmentMetadataForm = async function (tenantId, contractId, amendmentId) {
  return window.openTenantAmendmentEditForm(tenantId, contractId, amendmentId);
};

window.openTenantDetails = async function (id) {
  const t = await Api.get(`/tenants/${id}`);
  const monthly = (t.contract_rent || 0) + (t.contract_media || 0);
  const reminderPayment = tenantReminderPayment(t);

  const paymentsHtml =
    t.payments && t.payments.length
      ? `<table class="t" style="margin-top:10px">
        <thead><tr><th>Okres</th><th>Termin</th><th>Czynsz</th><th>Media</th><th>Kara</th><th>Wpłacono bez kar</th><th>Status</th><th></th></tr></thead>
        <tbody>${t.payments
          .slice(0, 12)
          .map((p) => {
            const st = STATUS_CHIP[p.status] || STATUS_CHIP.pending;
            const canRemind = paymentNeedsReminder(p);
            return `<tr>
            <td class="mono">${escapeHtml(p.period)}</td>
            <td class="mono">${fmtDateShort(p.due_date)}</td>
            <td class="mono">${fmtPLN(p.rent_amount)} zł</td>
            <td class="mono">${fmtPLN(p.media_amount)} zł</td>
            <td class="mono${p.late_fee_amount ? '-a' : '-m'}">${p.late_fee_amount ? fmtPLN(p.late_fee_amount) + ' zł' : '—'}</td>
            <td class="mono-e">${fmtPLN(p.total_paid)} zł</td>
            <td><span class="chip ${st.cls}">${st.label}</span></td>
            <td>${canRemind ? `<button class="tb-btn tb-ghost" style="height:28px;font-size:11px;padding:0 10px" onclick="openSmsReminderPreview(${p.id}, ${t.id})">SMS</button>` : ''}</td>
          </tr>`;
          })
          .join('')}</tbody>
      </table>`
      : emptyState('Brak historii płatności.');

  const feeSummary = t.late_fee_summary || { total: 0, paid: 0, balance: 0, count: 0 };
  const lateFeesHtml =
    t.late_fees && t.late_fees.length
      ? `<div class="late-fee-summary">
        <div><span>Naliczone</span><b>${fmtPLN(feeSummary.total || 0)} zł</b></div>
        <div><span>Rozliczone</span><b style="color:var(--emerald)">${fmtPLN(feeSummary.paid || 0)} zł</b></div>
        <div><span>Pozostało</span><b style="color:${(feeSummary.balance || 0) > 0 ? 'var(--rose)' : 'var(--t1)'}">${fmtPLN(feeSummary.balance || 0)} zł</b></div>
      </div>
      <table class="t" style="margin-top:10px">
        <thead><tr><th>Okres</th><th>Termin</th><th>Wpłata</th><th>Kara</th><th>Rozliczono</th><th>Saldo</th><th>Status</th><th></th></tr></thead>
        <tbody>${t.late_fees
          .map(
            (f) => `<tr>
          <td class="mono">${escapeHtml(f.period)}</td>
          <td class="mono">${fmtDateShort(f.due_date)}</td>
          <td class="mono">${fmtDateShort(f.paid_date)}</td>
          <td class="mono-a">${fmtPLN(f.amount)} zł</td>
          <td class="mono-e">${fmtPLN(f.paid)} zł</td>
          <td class="mono${f.balance > 0 ? '-r' : '-m'}">${fmtPLN(f.balance)} zł</td>
          <td>${lateFeeStatusChip(f)}</td>
          <td><button class="tb-btn tb-primary" style="height:28px;font-size:11px;padding:0 10px" onclick="resolveLateFee(${f.payment_id}, ${t.id})">Rozlicz</button></td>
        </tr>`,
          )
          .join('')}</tbody>
      </table>`
      : emptyState(
          'Brak kar za opóźnione wpłaty.',
          'Gdy wpłata ma datę po terminie, aplikacja naliczy 50 zł automatycznie.',
        );

  const contractsHtml =
    t.contracts && t.contracts.length
      ? `<table class="t" style="margin-top:10px">
        <thead><tr><th>Od</th><th>Do</th><th>Czynsz</th><th>Media</th><th>Kaucja</th><th>Status</th><th></th></tr></thead>
        <tbody>${t.contracts
          .map((c) => {
            const terms = contractTerms(c);
            return `<tr>
          <td class="mono">${fmtDate(c.start_date)}</td>
          <td class="mono">${fmtDate(terms.end_date)}</td>
          <td class="mono">${fmtPLN(terms.rent)} zł</td>
          <td class="mono">${fmtPLN(terms.media_advance)} zł</td>
          <td class="mono">${fmtPLN(c.deposit)} zł</td>
          <td>${contractStatusChip(c.lifecycle_status || c.status, terms.end_date, c.workflow_stage, c.start_date)}</td>
          <td>${(c.lifecycle_status || c.status) === 'active' ? `<button class="tb-btn tb-ghost" onclick="endContractFlow(${c.id})" style="font-size:11px;height:30px;padding:0 8px">Zakończ</button>` : ''}</td>
        </tr>`;
          })
          .join('')}</tbody>
      </table>`
      : emptyState('Brak umów.');

  const body = `
    <div style="padding:22px 26px">
      <div style="display:flex;align-items:center;gap:14px;margin-bottom:18px">
        ${avatarLg(t.name)}
        <div style="flex:1"><div style="font-family:var(--display);font-size:18px;font-weight:700">${escapeHtml(t.name)}</div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:2px">${escapeHtml(t.property_name || '—')} · ${escapeHtml(t.unit_name || 'brak lokalu')}</div></div>
        ${chip(t.status === 'active' ? 'chip-e' : 'chip-n', t.status === 'active' ? 'Aktywny' : 'Historyczny', t.status === 'active')}
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px;margin-bottom:20px">
        <div><span style="color:var(--text-subtle)">Telefon:</span> <span style="color:var(--t1)">${escapeHtml(t.phone || '—')}</span></div>
        <div><span style="color:var(--text-subtle)">Email:</span> <span style="color:var(--t1)">${escapeHtml(t.email || '—')}</span></div>
        <div><span style="color:var(--text-subtle)">SMS:</span> <span style="color:var(--t1)">${t.sms_disabled ? 'wyłączone' : t.sms_consent ? 'zgoda aktywna' : 'brak zgody'}</span></div>
        <div><span style="color:var(--text-subtle)">Czynsz mies.:</span> <span style="color:var(--emerald);font-family:var(--mono);font-weight:600">${fmtPLN(monthly)} zł</span></div>
        <div><span style="color:var(--text-subtle)">Dokument do:</span> <span style="color:var(--t1)">${fmtDate(t.contract_end)}</span></div>
        ${t.notes ? `<div style="grid-column:span 2"><span style="color:var(--text-subtle)">Notatka:</span> <span style="color:var(--t1)">${escapeHtml(t.notes)}</span></div>` : ''}
      </div>
      <div class="tenant-detail-tabs" role="tablist"><button type="button" class="tenant-detail-tab active" id="td-documents-tab">Dokumenty najmu</button></div>
      <div id="td-rental-documents">${rentalDocumentsHtml(t)}</div>
      <div class="ch-title" style="margin-top:18px;margin-bottom:6px">Historia umów (${(t.contracts || []).length})</div>
      <div style="overflow-x:auto">${contractsHtml}</div>
      <div class="ch-title" style="margin-top:18px;margin-bottom:6px">Kary za opóźnione wpłaty</div>
      <div style="overflow-x:auto">${lateFeesHtml}</div>
      <div class="ch-title" style="margin-top:18px;margin-bottom:6px">Historia płatności (ostatnie ${Math.min(12, (t.payments || []).length)})</div>
      <div style="overflow-x:auto">${paymentsHtml}</div>
    </div>`;

  const detailDialog = modal({
    title: t.name,
    body,
    wide: true,
    footer: `<button class="tb-btn tb-danger" id="td-del">Usuń najemcę</button>
             <span style="flex:1"></span>
             ${reminderPayment ? `<button class="tb-btn tb-ghost" id="td-sms-reminder">Wyślij SMS z przypomnieniem</button>` : ''}
             ${t.contract_id ? `<button class="tb-btn tb-ghost" id="td-end-contract">Zakończ najem</button>` : ''}
             <button class="tb-btn tb-ghost" id="td-edit">Edytuj dane</button>
             <button class="tb-btn tb-primary" id="td-close">Zamknij</button>`,
  });
  const detailRoot = detailDialog.root;
  detailRoot.querySelector('#td-close').onclick = detailDialog.close;
  detailRoot.querySelector('#td-edit').onclick = () => {
    detailDialog.close();
    editTenant(id);
  };
  detailRoot.querySelector('#td-documents-tab').onclick = () =>
    detailRoot.querySelector('#td-rental-documents')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  detailRoot.querySelectorAll('[data-add-tenant-amendment]').forEach((button) => {
    button.onclick = () => {
      detailDialog.close();
      openTenantAmendmentForm(t.id);
    };
  });
  detailRoot.querySelectorAll('[data-open-contract-documents]').forEach((button) => {
    button.onclick = () => {
      detailDialog.close();
      openContractDocuments(button.dataset.openContractDocuments);
    };
  });
  detailRoot.querySelectorAll('[data-edit-rental-document]').forEach((button) => {
    button.onclick = async () => {
      const documentData = await Api.get(`/documents/${button.dataset.editRentalDocument}`);
      editDocumentWorkflow(documentData);
    };
  });
  detailRoot.querySelectorAll('[data-sign-tenant-amendment]').forEach((button) => {
    button.onclick = () => {
      const [contractId, amendmentId] = button.dataset.signTenantAmendment.split(':').map(Number);
      detailDialog.close();
      openTenantAmendmentSignForm(t.id, contractId, amendmentId);
    };
  });
  detailRoot.querySelectorAll('[data-edit-tenant-amendment]').forEach((button) => {
    button.onclick = () => {
      const [contractId, amendmentId] = button.dataset.editTenantAmendment.split(':');
      detailDialog.close();
      openTenantAmendmentEditForm(t.id, contractId, amendmentId);
    };
  });
  detailRoot.querySelectorAll('[data-edit-signed-amendment]').forEach((button) => {
    button.onclick = () => {
      const [contractId, amendmentId] = button.dataset.editSignedAmendment.split(':');
      detailDialog.close();
      openSignedAmendmentMetadataForm(t.id, contractId, amendmentId);
    };
  });
  if (reminderPayment)
    detailRoot.querySelector('#td-sms-reminder').onclick = () =>
      openSmsReminderPreview(reminderPayment.id, t.id);
  if (t.contract_id)
    detailRoot.querySelector('#td-end-contract').onclick = () => endContractFlow(t.contract_id);
  detailRoot.querySelector('#td-del').onclick = () =>
    confirmDialog({
      title: 'Usuń najemcę',
      message: `Usunąć "${t.name}"?`,
      danger: true,
      onYes: async () => {
        await Api.del(`/tenants/${id}`);
        toast('Usunięto', 'info');
        detailDialog.close();
        render();
      },
    });
};
