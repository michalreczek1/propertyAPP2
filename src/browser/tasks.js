// ═══════════════════════ ZADANIA ═══════════════════════
async function renderTasks(root) {
  const tasks = await Api.get('/tasks');
  const open = tasks.filter((t) => t.status === 'open');
  const done = tasks.filter((t) => t.status === 'done');

  setTopbar(
    VIEW_TITLES.zadania,
    `${open.length} otwartych · ${done.length} ukończonych`,
    `<button class="tb-btn tb-primary" id="btn-add-task"><svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>Nowe zadanie</button>`,
  );

  root.innerHTML = `
    <div class="kanban">
      <div class="gc kcol">
        <div class="ch"><div><div class="ch-title">Otwarte (${open.length})</div></div></div>
        <div class="kcol-body">
          ${open.length === 0 ? emptyState('Brak otwartych zadań.') : open.map(taskCard).join('')}
        </div>
      </div>
      <div class="gc kcol">
        <div class="ch"><div><div class="ch-title">Ukończone (${done.length})</div></div></div>
        <div class="kcol-body">
          ${done.length === 0 ? emptyState('Jeszcze nic nie zamknięte.') : done.map(taskCard).join('')}
        </div>
      </div>
    </div>`;

  document.getElementById('btn-add-task').onclick = () => editTask(null);
}

function taskCard(t) {
  const prio = { high: 'chip-r', med: 'chip-a', low: 'chip-n' }[t.priority] || 'chip-n';
  const prioLabel = { high: 'Wysoki', med: 'Średni', low: 'Niski' }[t.priority] || t.priority;
  const where = t.property_name ? `${t.property_name}${t.unit_name ? ' · ' + t.unit_name : ''}` : '';
  return `
    <div class="task-card${t.status === 'done' ? ' done' : ''}">
      <div class="task-chk" onclick="toggleTask(${t.id})">${t.status === 'done' ? '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : ''}</div>
      <div class="task-body" onclick="editTask(${t.id})">
        <div class="task-title">${escapeHtml(t.title)}</div>
        ${t.description ? `<div class="task-desc">${escapeHtml(t.description)}</div>` : ''}
        <div class="task-meta">
          ${chip(prio, prioLabel)}
          ${t.due_date ? `<span>📅 ${fmtDate(t.due_date)}</span>` : ''}
          ${where ? `<span>${escapeHtml(where)}</span>` : ''}
        </div>
      </div>
      <button class="icon-btn danger" title="Usuń" onclick="deleteTask(${t.id})"><svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/></svg></button>
    </div>`;
}

window.editTask = async function (id) {
  const [props, units, tenants] = await Promise.all([
    Api.get('/properties'),
    Api.get('/units'),
    Api.get('/tenants'),
  ]);
  let initial = { priority: 'med', status: 'open' };
  if (id) initial = await Api.get(`/tasks/${id}`);
  formModal({
    title: id ? 'Edytuj zadanie' : 'Nowe zadanie',
    wide: true,
    fields: [
      { name: 'title', label: 'Tytuł', required: true, full: true },
      { name: 'description', label: 'Opis', type: 'textarea', full: true },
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
      {
        name: 'tenant_id',
        label: 'Najemca',
        type: 'select',
        options: [{ value: '', label: '—' }, ...tenants.map((t) => ({ value: t.id, label: t.name }))],
      },
      { name: 'due_date', label: 'Termin', type: 'date' },
      {
        name: 'priority',
        label: 'Priorytet',
        type: 'select',
        options: [
          { value: 'low', label: 'Niski' },
          { value: 'med', label: 'Średni' },
          { value: 'high', label: 'Wysoki' },
        ],
      },
      {
        name: 'status',
        label: 'Status',
        type: 'select',
        options: [
          { value: 'open', label: 'Otwarte' },
          { value: 'done', label: 'Ukończone' },
        ],
      },
    ],
    initial,
    onSubmit: async (b) => {
      if (id) await Api.put(`/tasks/${id}`, b);
      else await Api.post('/tasks', b);
      toast(id ? 'Zaktualizowano zadanie' : 'Dodano zadanie');
      render();
    },
  });
};

window.deleteTask = function (id) {
  confirmDialog({
    title: 'Usuń zadanie',
    message: 'Czy na pewno usunąć?',
    danger: true,
    onYes: async () => {
      await Api.del(`/tasks/${id}`);
      toast('Usunięto', 'info');
      render();
    },
  });
};

window.toggleTask = function (id) {
  Api.put(`/tasks/${id}/toggle`)
    .then(() => {
      toast('Zaktualizowano status zadania');
      render();
    })
    .catch((e) => toast(e.message, 'err'));
};
