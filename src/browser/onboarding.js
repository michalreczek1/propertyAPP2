// First setup uses the same scoped CRUD endpoints as the regular application.
async function openOnboarding(initial = null) {
  const setup = initial || (await Api.get('/onboarding'));
  const [properties, units, tenants, contracts, settings] = await Promise.all([
    Api.get('/properties'),
    Api.get('/units'),
    Api.get('/tenants'),
    Api.get('/contracts'),
    Api.get('/settings'),
  ]);
  const state = { ...setup.state, status: 'active' };
  const sources = { property_id: properties, unit_id: units, tenant_id: tenants, contract_id: contracts };
  for (const [key, rows] of Object.entries(sources)) {
    if (!rows.some((row) => row.id === state[key])) state[key] = null;
  }
  // Recover a saved entity if the previous session ended before saving the next step.
  if (!state.property_id && properties.length === 1) state.property_id = properties[0].id;
  const propertyUnits = units.filter((row) => row.property_id === state.property_id);
  if (!state.unit_id && propertyUnits.length === 1) state.unit_id = propertyUnits[0].id;
  const unitTenants = tenants.filter((row) => row.current_unit_id === state.unit_id);
  if (!state.tenant_id && unitTenants.length === 1) state.tenant_id = unitTenants[0].id;
  const tenantContracts = contracts.filter(
    (row) => row.tenant_id === state.tenant_id && row.unit_id === state.unit_id,
  );
  if (!state.contract_id && tenantContracts.length === 1) state.contract_id = tenantContracts[0].id;
  if (state.step > 1 && !state.property_id) state.step = 1;
  else if (state.step > 2 && !state.unit_id) state.step = 2;
  else if (state.step === 4 && !state.tenant_id) state.step = 3;
  await Api.put('/onboarding', state);
  return showOnboardingStep(state, { properties, units, tenants, contracts, settings, counts: setup.counts });
}

function showOnboardingStep(state, data) {
  const labels = ['Nieruchomość', 'Lokal', 'Najemca', 'Umowa', 'Rozliczenie', 'Gotowe'];
  const property = data.properties.find((row) => row.id === state.property_id);
  const unit = data.units.find((row) => row.id === state.unit_id);
  const tenant = data.tenants.find((row) => row.id === state.tenant_id);
  const contract = data.contracts.find((row) => row.id === state.contract_id);
  let fields = [],
    initial = {},
    note = '';
  const selectExisting = (rows, selected, title) =>
    rows.length
      ? [
          {
            name: 'existing_id',
            label: title,
            type: 'select',
            options: [
              { value: '', label: 'Dodaj nowy wpis' },
              ...rows.map((row) => ({
                value: row.id,
                label: row.name || row.tenant_name || `Umowa #${row.id}`,
              })),
            ],
            default: selected || '',
          },
        ]
      : [];
  if (state.step === 1) {
    note =
      'Zacznij od nieruchomości, np. mieszkania lub budynku. W kolejnym kroku dodasz lokal albo pokój do wynajęcia.';
    fields = [
      ...selectExisting(data.properties, state.property_id, 'Nieruchomość'),
      { name: 'name', label: 'Nazwa nieruchomości', required: true },
      { name: 'address', label: 'Adres' },
      {
        name: 'type',
        label: 'Rodzaj',
        type: 'select',
        options: [
          { value: 'mieszkanie', label: 'Mieszkanie' },
          { value: 'pokoje', label: 'Pokoje na wynajem' },
          { value: 'inne', label: 'Inne' },
        ],
      },
    ];
    initial = property || { type: 'mieszkanie' };
  } else if (state.step === 2) {
    note =
      'Lokal to wynajmowane mieszkanie lub pojedynczy pokój. Podaj stawki bazowe; warunki konkretnej umowy ustawisz osobno.';
    fields = [
      ...selectExisting(
        data.units.filter((row) => row.property_id === state.property_id),
        state.unit_id,
        'Lokal',
      ),
      { name: 'name', label: 'Nazwa lokalu / pokoju', required: true },
      { name: 'code', label: 'Krótki kod, np. L1 lub P1' },
      { name: 'base_rent', label: 'Czynsz bazowy [PLN]', type: 'number', step: '0.01', required: true },
      { name: 'base_media', label: 'Media bazowo [PLN]', type: 'number', step: '0.01', required: true },
    ];
    initial = unit || { name: 'Lokal', code: 'L1', base_rent: 0, base_media: 0 };
  } else if (state.step === 3) {
    note =
      'Dodaj osobę wynajmującą ten lokal. Jeśli lokal jest jeszcze wolny, pomiń ten krok. Kolejne lokale i najemców możesz dodać później.';
    fields = [
      ...selectExisting(data.tenants, state.tenant_id, 'Najemca'),
      { name: 'name', label: 'Imię i nazwisko najemcy', required: true },
      { name: 'email', label: 'Email (opcjonalnie)', type: 'email' },
      { name: 'phone', label: 'Telefon (opcjonalnie)', type: 'tel' },
    ];
    initial = tenant || {};
  } else if (state.step === 4) {
    note =
      'Wpisz warunki najmu. Szkic nie aktywuje umowy; wybierz status Aktywna tylko wtedy, gdy najem już obowiązuje. Dokument dołączysz później w zakładce Umowy.';
    fields = [
      { name: 'start_date', label: 'Data rozpoczęcia', type: 'date', required: true },
      { name: 'end_date', label: 'Koniec dokumentu (opcjonalnie)', type: 'date' },
      { name: 'rent', label: 'Czynsz [PLN]', type: 'number', step: '0.01', required: true },
      {
        name: 'media_advance',
        label: 'Zaliczka na media [PLN]',
        type: 'number',
        step: '0.01',
        required: true,
      },
      { name: 'deposit', label: 'Kaucja [PLN]', type: 'number', step: '0.01', required: true },
      { name: 'pay_by_day', label: 'Dzień płatności', type: 'number', required: true },
      {
        name: 'status',
        label: 'Status umowy',
        type: 'select',
        options: [
          { value: 'planned', label: 'Szkic / planowana' },
          { value: 'active', label: 'Aktywna — najem już trwa' },
        ],
      },
    ];
    initial = contract || {
      start_date: todayISO(),
      rent: unit?.base_rent || 0,
      media_advance: unit?.base_media || 0,
      deposit: 0,
      pay_by_day: 10,
      status: 'planned',
    };
  } else if (state.step === 5) {
    note =
      'Utwórz harmonogram należności na wybrany miesiąc. Kwoty wynikają z umów. Brak umowy wymaga ręcznej decyzji. Płatności będą oczekiwać na wpłatę. Stawka podatku dotyczy całego konta.';
    fields = [
      { name: 'period', label: 'Pierwszy miesiąc rozliczenia', type: 'month', required: true },
      { name: 'tax_rate', label: 'Stawka ryczałtu [%]', type: 'number', step: '0.01', required: true },
    ];
    initial = { period: State.period, tax_rate: data.settings['tax.rate'] ?? 8.5 };
  }
  const completed = state.step === 6;
  let navigating = false,
    busy = false;
  const persist = async (step, status = 'active') => {
    const next = { ...state, step, status };
    await Api.put('/onboarding', next);
    Object.assign(state, next);
  };
  const dialog = modal({
    title: 'Pierwsze kroki w PropertyApp',
    wide: true,
    body: `<div class="onboarding-intro"><ol class="onboarding-progress" aria-label="Etapy konfiguracji">${labels.map((label, index) => `<li class="${index + 1 === state.step ? 'current' : index + 1 < state.step ? 'done' : ''}" ${index + 1 === state.step ? 'aria-current="step"' : ''}>${index + 1}. ${label}</li>`).join('')}</ol>
      <h2 tabindex="-1" id="onboarding-heading">${completed ? 'Konfiguracja zapisana' : `Krok ${state.step} z 6: ${labels[state.step - 1]}`}</h2>
      <p>${escapeHtml(completed ? 'Możesz już korzystać z aplikacji. Dane zapisane w kreatorze są dostępne we wszystkich zakładkach.' : note)}</p>
      ${completed ? `<ul class="onboarding-summary"><li>Nieruchomości: ${data.counts.properties}</li><li>Lokale: ${data.counts.units}</li><li>Najemcy: ${data.counts.tenants}</li><li>Umowy: ${data.counts.contracts}</li><li>Płatności: ${data.counts.payments}</li></ul><p>W zakładce Koszty dodasz opłaty. W Umowach dołączysz dokumenty, a w Ustawieniach możesz skonfigurować powiadomienia SMS.</p>` : ''}
      <p class="onboarding-resume">Zapisujemy ukończone kroki. Wrócisz przez Konto → Kreator konfiguracji.</p></div>
      <form class="form-grid" id="onboarding-form">${fields.map((field) => fieldHtml(field, initial)).join('')}</form>
      <div class="onboarding-error" role="alert" id="onboarding-error"></div>`,
    footer: `<button class="tb-btn tb-ghost" id="onboarding-pause">Dokończę później</button>
      ${state.step > 1 ? '<button class="tb-btn tb-ghost" id="onboarding-back">Wstecz</button>' : ''}
      ${[3, 4, 5].includes(state.step) ? '<button class="tb-btn tb-ghost" id="onboarding-skip">Pomiń ten krok</button>' : ''}
      <button class="tb-btn tb-primary" id="onboarding-next">${completed ? 'Zakończ konfigurację' : state.step === 5 ? 'Utwórz harmonogram' : 'Zapisz i dalej'}</button>`,
    onClose: () => {
      if (!navigating) {
        state.status = 'paused';
        Api.put('/onboarding', state).catch((error) => toast(error.message, 'err'));
      }
    },
  });
  dialog.root.classList.add('onboarding-modal');
  dialog.root.parentElement.addEventListener(
    'click',
    (event) => {
      if (busy && event.target.classList.contains('modal-overlay')) event.stopImmediatePropagation();
    },
    true,
  );
  dialog.root.setAttribute('role', 'dialog');
  dialog.root.setAttribute('aria-modal', 'true');
  dialog.root.setAttribute('aria-labelledby', 'onboarding-heading');
  dialog.root.querySelector('#m-close').setAttribute('aria-label', 'Odłóż konfigurację');
  const form = dialog.root.querySelector('#onboarding-form');
  for (const field of fields) {
    const input = form.elements[field.name];
    input.id = `setup-${field.name}`;
    input.closest('.form-row').querySelector('label').htmlFor = input.id;
    if (field.type === 'number') input.min = field.name === 'pay_by_day' ? '1' : '0';
    if (field.name === 'pay_by_day') input.max = '31';
  }
  const run = async (action) => {
    if (busy) return;
    busy = true;
    dialog.root.querySelectorAll('button').forEach((button) => {
      button.disabled = true;
    });
    try {
      await action();
    } catch (error) {
      dialog.root.querySelector('#onboarding-error').textContent =
        error.message || 'Nie udało się zapisać. Spróbuj ponownie.';
    } finally {
      busy = false;
      dialog.root.querySelectorAll('button').forEach((button) => {
        button.disabled = false;
      });
    }
  };
  const move = async (step) => {
    await persist(step);
    navigating = true;
    dialog.close();
    await openOnboarding({ state, counts: data.counts });
  };
  dialog.root.querySelector('#onboarding-pause').onclick = () =>
    run(async () => {
      await persist(state.step, 'paused');
      navigating = true;
      dialog.close();
    });
  const back = dialog.root.querySelector('#onboarding-back');
  if (back) back.onclick = () => run(() => move(state.step === 5 && !state.tenant_id ? 3 : state.step - 1));
  const skip = dialog.root.querySelector('#onboarding-skip');
  if (skip) skip.onclick = () => run(() => move(state.step === 3 ? 5 : state.step + 1));
  const existing = form.elements.existing_id;
  if (existing)
    existing.onchange = () =>
      run(async () => {
        const key = { 1: 'property_id', 2: 'unit_id', 3: 'tenant_id' }[state.step];
        const id = Number(existing.value) || null;
        if (state[key] !== id) {
          state[key] = id;
          if (state.step < 3) state.tenant_id = state.contract_id = null;
          if (state.step === 3) state.contract_id = null;
          if (state.step === 1) state.unit_id = null;
        }
        navigating = true;
        dialog.close();
        showOnboardingStep(state, data);
      });
  dialog.root.querySelector('#onboarding-next').onclick = () =>
    run(async () => {
      if (completed) {
        await persist(6, 'completed');
        navigating = true;
        dialog.close();
        await render();
        return;
      }
      if (!form.reportValidity()) return;
      const body = {};
      for (const field of fields) {
        const value = form.elements[field.name].value.trim();
        if (field.required && !value) throw new Error(`Uzupełnij pole: ${field.label}.`);
        body[field.name] = field.type === 'number' ? Number(value) : value || null;
      }
      delete body.existing_id;
      const save = async (path, key, payload) => {
        const record = state[key]
          ? await Api.put(`${path}/${state[key]}`, payload)
          : await Api.post(path, payload);
        state[key] = record.id;
      };
      if (state.step === 1) await save('/properties', 'property_id', body);
      if (state.step === 2)
        await save('/units', 'unit_id', {
          ...body,
          property_id: state.property_id,
          ...(state.unit_id ? {} : { status: 'vacant' }),
        });
      if (state.step === 3)
        await save('/tenants', 'tenant_id', { ...body, current_unit_id: state.unit_id, status: 'active' });
      if (state.step === 4) {
        if (body.end_date && body.end_date < body.start_date)
          throw new Error('Data zakończenia nie może poprzedzać rozpoczęcia.');
        await save('/contracts', 'contract_id', {
          ...body,
          tenant_id: state.tenant_id,
          unit_id: state.unit_id,
        });
      }
      if (state.step === 5) {
        await Api.put('/settings', { 'tax.rate': body.tax_rate });
        const generated = await Api.post('/payments/generate-month', { period: body.period });
        State.period = body.period;
        toast(`Utworzono ${generated.created} należności. Nie oznaczono ich jako opłacone.`);
      }
      const next = state.step + 1;
      await persist(next);
      navigating = true;
      dialog.close();
      await render({ preserveScroll: true });
      await openOnboarding();
    });
  form.onsubmit = (event) => {
    event.preventDefault();
    dialog.root.querySelector('#onboarding-next').click();
  };
  dialog.root.onkeydown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!busy) dialog.root.querySelector('#onboarding-pause').click();
    }
    if (event.key === 'Tab') {
      const focusable = [
        ...dialog.root.querySelectorAll('button:not(:disabled), input, select, textarea'),
      ].filter((el) => el.offsetParent !== null);
      const first = focusable[0],
        last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };
  dialog.root.querySelector('#onboarding-heading').focus();
}

async function maybeOpenOnboarding() {
  if (!State.auth?.user?.id || State.auth.user.role === 'admin') return;
  try {
    const setup = await Api.get('/onboarding');
    if (setup.auto_open && !document.querySelector('#modal-root .modal')) await openOnboarding(setup);
  } catch (error) {
    console.error('First setup:', error.message);
  }
}
