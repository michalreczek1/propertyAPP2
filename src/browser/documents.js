// ═══════════════════════ DOKUMENTY ═══════════════════════
async function renderDocuments(root) {
  const documentStatus = State.documentStatus || 'all';
  const docs = await Api.get(
    `/documents${documentStatus === 'all' ? '' : `?workflow_status=${encodeURIComponent(documentStatus)}`}`,
  );

  setTopbar(
    VIEW_TITLES.dokumenty,
    `${docs.length} plików w archiwum`,
    `<button class="tb-btn tb-primary" id="btn-up"><svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>Wgraj plik</button>`,
  );

  root.innerHTML = `
    <div class="gc">
      <div class="ch document-toolbar">
        <div><div class="ch-title">Obieg dokumentów</div><div class="ch-sub">wersje, akceptacja, podpis i terminy ważności</div></div>
        <div class="filter-tabs document-filter-tabs">
          ${[
            ['all', 'Wszystkie'],
            ['uploaded', 'Nowe'],
            ['review', 'Weryfikacja'],
            ['approved', 'Zaakceptowane'],
            ['signed', 'Podpisane'],
            ['archived', 'Archiwum'],
          ]
            .map(
              ([value, label]) =>
                `<button class="ftab ${documentStatus === value ? 'on' : ''}" data-document-status="${value}">${label}</button>`,
            )
            .join('')}
        </div>
      </div>
      ${
        docs.length === 0
          ? `<div style="padding:36px">${emptyState('Brak dokumentów.', 'Wgraj pierwszy plik.')}</div>`
          : `<div style="padding:18px"><div class="doc-grid">
          ${docs
            .map(
              (d) => `
            <div class="doc-card">
              <div class="doc-icon"><svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg></div>
              <div class="doc-name" title="${escapeHtml(d.name)}">${escapeHtml(d.name)}</div>
              <div class="doc-meta">${escapeHtml(d.category || 'inne')} · v${Number(d.version || 1)} · ${(d.size_bytes / 1024).toFixed(0)} kB · ${fmtDate(d.uploaded_at)}</div>
              <div class="doc-workflow-line">${documentWorkflowChip(d.workflow_status)}${d.expires_on ? `<span class="doc-expiry ${d.expires_on < todayISO() ? 'expired' : ''}">ważny do ${fmtDate(d.expires_on)}</span>` : ''}</div>
              <div class="doc-actions">
                <a href="/api/documents/${d.id}/download" download>Pobierz</a>
                <button data-edit-document="${d.id}">Obieg</button>
                <button onclick="deleteDoc(${d.id})">Usuń</button>
              </div>
            </div>`,
            )
            .join('')}
        </div></div>`
      }
    </div>`;

  document.getElementById('btn-up').onclick = () => uploadDocDialog();
  root.querySelectorAll('[data-document-status]').forEach((button) => {
    button.onclick = () => {
      State.documentStatus = button.dataset.documentStatus;
      render();
    };
  });
  root.querySelectorAll('[data-edit-document]').forEach((button) => {
    const document = docs.find((item) => String(item.id) === button.dataset.editDocument);
    button.onclick = () => editDocumentWorkflow(document);
  });
}

function documentWorkflowChip(status) {
  const value = {
    uploaded: ['chip-n', 'Nowy'],
    review: ['chip-a', 'Weryfikacja'],
    approved: ['chip-c', 'Zaakceptowany'],
    signed: ['chip-e', 'Podpisany'],
    rejected: ['chip-r', 'Odrzucony'],
    archived: ['chip-n', 'Archiwum'],
  }[status || 'uploaded'] || ['chip-n', status || 'Nowy'];
  return chip(value[0], value[1]);
}

function editDocumentWorkflow(document) {
  const transitions = {
    uploaded: ['review', 'approved', 'archived'],
    review: ['uploaded', 'approved', 'rejected'],
    approved: ['review', 'signed', 'archived'],
    signed: ['archived'],
    rejected: ['uploaded', 'archived'],
    archived: ['uploaded'],
  };
  const labels = {
    uploaded: 'Nowy / wgrany',
    review: 'W weryfikacji',
    approved: 'Zaakceptowany',
    signed: 'Podpisany',
    rejected: 'Odrzucony',
    archived: 'Archiwum',
  };
  formModal({
    title: `Obieg: ${document.name}`,
    fields: [
      { name: 'name', label: 'Nazwa', required: true, default: document.name, full: true },
      { name: 'document_number', label: 'Numer dokumentu', default: document.document_number || '' },
      { name: 'version', label: 'Wersja', type: 'number', default: Number(document.version || 1) },
      { name: 'expires_on', label: 'Ważny do', type: 'date', default: document.expires_on || '' },
      {
        name: 'workflow_status',
        label: 'Następny etap',
        type: 'select',
        default: document.workflow_status || 'uploaded',
        options: [
          document.workflow_status || 'uploaded',
          ...(transitions[document.workflow_status || 'uploaded'] || []),
        ].map((value) => ({ value, label: labels[value] || value })),
      },
      { name: 'transition_note', label: 'Notatka do zmiany', type: 'textarea', full: true },
    ],
    submitLabel: 'Zapisz etap',
    onSubmit: async (payload) => {
      if (!payload.expires_on) payload.expires_on = null;
      await Api.put(`/documents/${document.id}`, payload);
      toast('Obieg dokumentu zaktualizowany');
      render();
    },
  });
}

window.deleteDoc = function (id) {
  confirmDialog({
    title: 'Usuń dokument',
    message: 'Plik zostanie usunięty z dysku.',
    danger: true,
    onYes: async () => {
      await Api.del(`/documents/${id}`);
      toast('Usunięto', 'info');
      render();
    },
  });
};

async function uploadDocDialog() {
  const [tenants, properties, contracts] = await Promise.all([
    Api.get('/tenants').catch(() => []),
    Api.get('/properties').catch(() => []),
    Api.get('/contracts').catch(() => []),
  ]);
  const html = `
    <div class="form-grid">
      <div class="form-row full"><label>Plik</label><input type="file" id="doc-file" required></div>
      <div class="form-row"><label>Kategoria</label>
        <select id="doc-cat"><option value="umowa">Umowa</option><option value="aneks">Aneks</option><option value="faktura">Faktura</option><option value="protokol">Protokół</option><option value="inne" selected>Inne</option></select>
      </div>
      <div class="form-row"><label>Numer dokumentu</label><input id="doc-number"></div>
      <div class="form-row"><label>Ważny do</label><input id="doc-expiry" type="date"></div>
      <div class="form-row"><label>Powiązane z</label>
        <select id="doc-ent"><option value="">— brak —</option><option value="tenant">Najemcą</option><option value="contract">Umową</option><option value="property">Nieruchomością</option></select>
      </div>
      <div class="form-row full" id="doc-ref-row" style="display:none">
        <label id="doc-ref-label">Wybierz</label>
        <select id="doc-eid-sel"><option value="">— wybierz —</option></select>
      </div>
    </div>`;
  const m = modal({
    title: 'Wgraj dokument',
    body: html,
    footer: `<button class="tb-btn tb-ghost" id="m-cancel">Anuluj</button><button class="tb-btn tb-primary" id="m-save">Wgraj</button>`,
  });
  m.root.querySelector('#m-cancel').onclick = m.close;
  const entSel = m.root.querySelector('#doc-ent');
  const categorySel = m.root.querySelector('#doc-cat');
  const refRow = m.root.querySelector('#doc-ref-row');
  const refLabel = m.root.querySelector('#doc-ref-label');
  const refSel = m.root.querySelector('#doc-eid-sel');
  entSel.onchange = () => {
    const v = entSel.value;
    refRow.style.display = v ? '' : 'none';
    if (!v) return;
    const opts = { tenant: tenants, property: properties, contract: contracts };
    const lblMap = {
      tenant: (t) => t.name,
      property: (p) => p.name,
      contract: (c) => `${c.tenant_name} – ${c.property_name}`,
    };
    const lblHead = { tenant: 'Najemca', property: 'Nieruchomość', contract: 'Umowa' };
    refLabel.textContent = lblHead[v] || 'Wybierz';
    refSel.innerHTML =
      '<option value="">— wybierz —</option>' +
      (opts[v] || []).map((x) => `<option value="${x.id}">${escapeHtml(lblMap[v](x))}</option>`).join('');
  };
  const syncAmendmentCategory = () => {
    const isAmendment = categorySel.value === 'aneks';
    if (isAmendment) {
      entSel.value = 'contract';
      entSel.disabled = true;
      entSel.onchange();
    } else {
      entSel.disabled = false;
    }
  };
  categorySel.onchange = syncAmendmentCategory;
  m.root.querySelector('#m-save').onclick = async () => {
    const f = m.root.querySelector('#doc-file').files[0];
    if (!f) return toast('Wybierz plik', 'err');
    if (categorySel.value === 'aneks' && (!entSel.value || !refSel.value)) {
      return toast('Aneks musi być powiązany z konkretną umową.', 'err');
    }
    const fd = new FormData();
    fd.append('file', f);
    fd.append('category', categorySel.value);
    fd.append('document_number', m.root.querySelector('#doc-number').value.trim());
    fd.append('expires_on', m.root.querySelector('#doc-expiry').value);
    const ent = entSel.value;
    if (ent) {
      fd.append('entity_type', ent);
      fd.append('entity_id', refSel.value || '');
    }
    try {
      await Api.upload('/documents', fd);
      toast('Wgrano');
      m.close();
      render();
    } catch (e) {
      toast(e.message, 'err');
    }
  };
}
