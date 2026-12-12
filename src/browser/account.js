function updateAccountTile() {
  const user = State.auth && State.auth.user;
  if (!user) return;
  const name = user.display_name || user.username || 'Property Manager';
  const avatarEl = document.querySelector('.rail-avatar');
  const nameEl = document.querySelector('.rail-user-name');
  const roleEl = document.querySelector('.rail-user-role');
  if (avatarEl) avatarEl.textContent = initials(name);
  if (nameEl) nameEl.textContent = name;
  if (roleEl) roleEl.textContent = roleLabel(user.role);
}

function userRowHtml(u) {
  const accountLabel = escapeHtml(`${u.display_name || u.username} (${u.username})`);
  return `
    <tr>
      <td><div class="user-cell">${avatar(u.display_name || u.username)}<div><b>${escapeHtml(u.display_name || u.username)}</b><span>${escapeHtml(u.username)}${u.email ? ` · ${escapeHtml(u.email)}` : ''}</span></div></div></td>
      <td>${escapeHtml(roleLabel(u.role))}</td>
      <td>${u.approval_status === 'pending' ? chip('chip-w', 'Oczekuje') : u.active ? chip('chip-e', 'Aktywny', true) : chip('chip-r', 'Wyłączony')}</td>
      <td>${Number(u.properties_count || 0)}</td>
      <td>${u.last_login_at ? fmtDate(u.last_login_at) : '—'}</td>
      <td class="ta-r"><div class="user-row-actions">${u.approval_status === 'pending' ? `<button class="tb-btn tb-primary" data-approve-user="${u.id}">Aktywuj</button>` : ''}<button class="icon-btn" type="button" data-edit-user="${u.id}" title="Edytuj: ${accountLabel}" aria-label="Edytuj konto ${accountLabel}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button>${u.can_delete ? `<button class="icon-btn danger" type="button" data-delete-user="${u.id}" title="Usuń: ${accountLabel}" aria-label="Usuń konto ${accountLabel}"><svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/></svg></button>` : ''}</div></td>
    </tr>`;
}

async function openAccountPanel() {
  const auth = await loadAuth();
  const user = auth && auth.user;
  if (!user) return toast('Sesja wygasła', 'err');
  const users = user.role === 'admin' ? await Api.get('/admin/users').catch(() => []) : [];
  const body = `
    <div class="account-panel">
      <section class="account-card">
        <div class="account-head">
          <div class="rail-avatar account-avatar">${escapeHtml(initials(user.display_name || user.username))}</div>
          <div>
            <div class="account-name">${escapeHtml(user.display_name || user.username)}</div>
            <div class="account-meta">${escapeHtml(user.username)} · ${escapeHtml(roleLabel(user.role))}</div>
          </div>
        </div>
        <form id="password-form" class="form-grid compact">
          <div class="form-row"><label>Obecne hasło</label><input name="current_password" type="password" autocomplete="current-password"></div>
          <div class="form-row"><label>Nowe hasło</label><input name="new_password" type="password" autocomplete="new-password"></div>
        </form>
        <div class="account-actions">
          ${user.role !== 'admin' ? '<button class="tb-btn tb-ghost" id="start-onboarding">Kreator konfiguracji</button>' : ''}
          <button class="tb-btn tb-primary" id="save-password">Zmień hasło</button>
          <button class="tb-btn tb-ghost" id="panel-logout">Wyloguj</button>
        </div>
      </section>
      ${
        user.role === 'admin'
          ? `
      <section class="account-card">
        <div class="ch inline"><div><div class="ch-title">Użytkownicy</div><div class="ch-sub">konta aplikacji · dostęp do panelu</div></div><button class="tb-btn tb-primary" id="add-user">Dodaj użytkownika</button></div>
        <div class="table-wrap user-table-wrap"><table class="data-table user-table">
          <thead><tr><th>Użytkownik</th><th>Rola</th><th>Status</th><th>Nieruch.</th><th>Ostatnio</th><th></th></tr></thead>
          <tbody>${users.map(userRowHtml).join('') || `<tr><td colspan="6">${emptyState('Brak użytkowników')}</td></tr>`}</tbody>
        </table></div>
      </section>`
          : ''
      }
    </div>`;
  const m = modal({ title: 'Konto i administracja', body, wide: true });
  m.root.querySelector('#panel-logout').onclick = logout;
  const setupButton = m.root.querySelector('#start-onboarding');
  if (setupButton)
    setupButton.onclick = () => {
      m.close();
      openOnboarding().catch((error) => toast(error.message, 'err'));
    };
  m.root.querySelector('#save-password').onclick = async () => {
    const form = m.root.querySelector('#password-form');
    const payload = Object.fromEntries(new FormData(form).entries());
    try {
      await Api.post('/admin/change-password', payload);
      form.reset();
      toast('Hasło zmienione');
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  const addBtn = m.root.querySelector('#add-user');
  if (addBtn)
    addBtn.onclick = () =>
      editAppUser(null, () => {
        m.close();
        openAccountPanel();
      });
  m.root.querySelectorAll('[data-edit-user]').forEach((btn) => {
    btn.onclick = () => {
      const found = users.find((x) => String(x.id) === String(btn.dataset.editUser));
      editAppUser(found, () => {
        m.close();
        openAccountPanel();
      });
    };
  });
  m.root.querySelectorAll('[data-approve-user]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await Api.post(`/admin/users/${btn.dataset.approveUser}/approve`, {});
        toast('Konto aktywowane');
        m.close();
        openAccountPanel();
      } catch (e) {
        toast(e.message, 'err');
      }
    };
  });
  m.root.querySelectorAll('[data-delete-user]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const preview = await Api.get(`/admin/users/${btn.dataset.deleteUser}/deletion-preview`);
        const counts = preview.counts;
        confirmDialog({
          title: 'Usuń konto użytkownika',
          message: `Usunąć konto „${preview.user.display_name || preview.user.username}” (${preview.user.username})? Razem z kontem zostaną bezpowrotnie usunięte: nieruchomości ${counts.properties}, lokale ${counts.units}, najemcy ${counts.tenants}, umowy ${counts.contracts}, płatności ${counts.payments}, koszty ${counts.expenses}, zadania ${counts.tasks}, dokumenty ${counts.documents} oraz pozostałe dane tego użytkownika.`,
          danger: true,
          confirmLabel: 'Usuń konto i dane',
          onNo: () => openAccountPanel(),
          onYes: async () => {
            const result = await Api.del(`/admin/users/${btn.dataset.deleteUser}`);
            toast(
              result.files_cleanup_failed
                ? 'Konto usunięte, ale nie udało się usunąć części plików.'
                : 'Konto i dane usunięte',
              result.files_cleanup_failed ? 'err' : 'ok',
            );
            openAccountPanel();
          },
        });
      } catch (e) {
        toast(e.message, 'err');
      }
    };
  });
}

function editAppUser(user, onSaved) {
  const isNew = !user;
  formModal({
    title: isNew ? 'Dodaj użytkownika' : 'Edytuj użytkownika',
    fields: [
      ...(isNew
        ? [
            {
              name: 'username',
              label: 'Login',
              required: true,
              hint: 'Litery, cyfry, kropka, myślnik albo podkreślenie.',
            },
          ]
        : []),
      { name: 'display_name', label: 'Nazwa wyświetlana', default: user && user.display_name, full: !isNew },
      { name: 'email', label: 'Adres e-mail', type: 'email', default: user && user.email, full: true },
      {
        name: 'role',
        label: 'Rola',
        type: 'select',
        default: (user && user.role) || 'user',
        options: [
          { value: 'user', label: 'Użytkownik' },
          { value: 'admin', label: 'Administrator' },
        ],
      },
      { name: 'active', label: 'Aktywne konto', type: 'checkbox', default: isNew ? true : user.active !== 0 },
      {
        name: 'password',
        label: isNew ? 'Hasło' : 'Nowe hasło (opcjonalnie)',
        type: 'password',
        required: isNew,
        full: true,
        hint: 'Minimum 8 znaków.',
      },
    ],
    initial: user || {},
    onSubmit: async (payload) => {
      if (!isNew && !payload.password) delete payload.password;
      if (isNew) await Api.post('/admin/users', payload);
      else await Api.put(`/admin/users/${user.id}`, payload);
      toast(isNew ? 'Dodano użytkownika' : 'Zapisano użytkownika');
      if (onSaved) onSaved();
    },
    wide: true,
  });
}
