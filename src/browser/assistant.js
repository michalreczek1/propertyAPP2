function openAssistantResultPanel() {
  const body = `
    <div class="assistant-panel">
      <div id="assistant-result">${assistantResultHtml(State.assistantLastResult)}</div>
    </div>`;
  const m = modal({ title: 'Wynik komendy', body, wide: true });
  bindAssistantResult(m.root.querySelector('#assistant-result'), m);
}

function assistantResultHtml(result) {
  if (!result) {
    return `
      <div class="assistant-empty">
        <div class="assistant-examples">
          <button type="button" data-example="Kowalski zapłacił">Kowalski zapłacił</button>
          <button type="button" data-example="Ile wynosi podatek za ten miesiąc?">Ile wynosi podatek?</button>
          <button type="button" data-example="Wyślij SMS z przypomnieniem do Kowalskiego">Wyślij SMS</button>
        </div>
      </div>`;
  }
  const cls = result.ok ? (result.status === 'answer' ? 'answer' : 'ready') : result.status || 'blocked';
  const aiNote =
    result.ai && result.ai.warning
      ? `<div class="assistant-note">${escapeHtml(result.ai.warning)}</div>`
      : '';
  const tax = result.tax
    ? `
    <div class="assistant-grid">
      <div><span>Podstawa</span><b>${fmtPLN(result.tax.base)} zł</b></div>
      <div><span>Stawka</span><b>${fmtPLN(result.tax.rate)}%</b></div>
      <div><span>Ryczałt</span><b>${fmtPLN(result.tax.podatek)} zł</b></div>
      <div><span>Razem</span><b>${fmtPLN(result.tax.podatek_suma)} zł</b></div>
    </div>`
    : '';
  const payment = result.payment
    ? `
    <div class="assistant-grid">
      <div><span>Najemca</span><b>${escapeHtml(result.payment.tenant_name || '—')}</b></div>
      <div><span>Lokal</span><b>${escapeHtml(result.payment.unit || '—')}</b></div>
      <div><span>Status</span><b>${escapeHtml(STATUS_CHIP[result.payment.status]?.label || result.payment.status || '—')}</b></div>
      <div><span>Kwota</span><b>${fmtPLN(result.payment.amount)} zł</b></div>
    </div>`
    : '';
  const sms =
    result.preview && result.preview.message
      ? `
    <div class="assistant-sms">
      <div class="assistant-sms-meta">${escapeHtml(result.preview.test_mode ? 'Tryb testowy' : 'Wysyłka produkcyjna')} · ${escapeHtml(result.preview.phone || '')}</div>
      <div>${escapeHtml(result.preview.message)}</div>
      ${result.preview.token_configured === false ? '<div class="assistant-note warn">Brak tokenu SMSPlanet - wysyłka nie powiedzie się, dopóki nie uzupełnisz konfiguracji.</div>' : ''}
    </div>`
      : '';
  const candidates =
    result.candidates && result.candidates.length
      ? `
    <div class="assistant-candidates">
      ${result.candidates
        .slice(0, 6)
        .map(
          (c) =>
            `<div>${escapeHtml(c.tenant_name || '—')} · ${escapeHtml(c.unit || '—')} · ${escapeHtml(c.status || '—')} · ${fmtPLN(c.amount)} zł</div>`,
        )
        .join('')}
    </div>`
      : '';
  const items =
    result.items && result.items.length
      ? `
    <div class="assistant-candidates">
      ${result.items
        .slice(0, 10)
        .map(
          (
            item,
          ) => `<button class="assistant-item" type="button" data-item-view="${escapeHtml(item.view || (item.navigation && item.navigation.view) || '')}" data-item-title="${escapeHtml(item.title || '')}" data-item-state="${escapeHtml(JSON.stringify(item.state || (item.navigation && item.navigation.state) || {}))}">
        <b>${escapeHtml(item.title || '—')}</b>
        <span>${escapeHtml(item.subtitle || item.type || '')}</span>
      </button>`,
        )
        .join('')}
    </div>`
      : '';
  const checks =
    result.checks && result.checks.length
      ? `
    <div class="assistant-grid assistant-checks">
      ${result.checks.map((c) => `<div><span>${escapeHtml(c.label)}</span><b>${fmtPLN(c.count || 0)}</b></div>`).join('')}
    </div>`
      : '';
  const nav = result.navigation
    ? `
    <div class="assistant-actions">
      <button class="tb-btn tb-ghost" id="assistant-navigate">Przejdź do widoku</button>
    </div>`
    : '';
  const action =
    result.action && result.action.token
      ? `
    <div class="assistant-actions">
      <button class="tb-btn tb-primary" id="assistant-execute" data-token="${escapeHtml(result.action.token)}">${escapeHtml(result.action.label || 'Wykonaj')}</button>
    </div>`
      : '';
  return `
    <div class="assistant-result ${escapeHtml(cls)}">
      <div class="assistant-result-title">${escapeHtml(result.title || 'Wynik komendy')}</div>
      <div class="assistant-result-message">${escapeHtml(result.message || '')}</div>
      ${aiNote}
      ${tax}
      ${payment}
      ${sms}
      ${candidates}
      ${items}
      ${checks}
      ${nav}
      ${action}
    </div>`;
}

function bindAssistantResult(root, modalRef) {
  if (!root) return;
  root.querySelectorAll('[data-example]').forEach((btn) => {
    btn.onclick = () => {
      const input = document.getElementById('global-search');
      if (input) {
        input.value = btn.dataset.example;
        resizeCommandBar(input);
        input.focus();
        modalRef.close();
      }
    };
  });
  const execute = root.querySelector('#assistant-execute');
  if (execute) {
    execute.onclick = async () => {
      execute.disabled = true;
      try {
        const result = await Api.post('/assistant/execute', { token: execute.dataset.token });
        toast(result.message || 'Wykonano', 'ok');
        State.assistantLastResult = result;
        modalRef.close();
        render();
      } catch (err) {
        execute.disabled = false;
        toast(err.message || 'Nie udało się wykonać akcji', 'err');
      }
    };
  }
  const nav = root.querySelector('#assistant-navigate');
  if (nav && State.assistantLastResult) {
    nav.onclick = () => {
      applyAssistantNavigation(State.assistantLastResult.navigation);
      modalRef.close();
    };
  }
  root.querySelectorAll('[data-item-view]').forEach((btn) => {
    btn.onclick = () => {
      const view = btn.dataset.itemView;
      if (view) {
        let state = {};
        try {
          state = JSON.parse(btn.dataset.itemState || '{}');
        } catch {
          state = {};
        }
        if (state && typeof state === 'object') Object.assign(State, state);
        navigate(view);
      }
      modalRef.close();
    };
  });
}

function applyAssistantNavigation(navigation) {
  if (!navigation || !navigation.view) return;
  if (navigation.state && typeof navigation.state === 'object') {
    Object.assign(State, navigation.state);
  }
  navigate(navigation.view);
}

async function runCommandBar(message) {
  const q = String(message || '').trim();
  if (!q) return;
  const input = document.getElementById('global-search');
  if (input) input.disabled = true;
  try {
    const result = await Api.post('/assistant/parse', { message: q, period: State.period });
    State.assistantLastResult = result;
    if (result.status === 'navigate' && result.navigation) {
      applyAssistantNavigation(result.navigation);
      toast(result.title || 'Gotowe');
      return;
    }
    openAssistantResultPanel();
  } catch (err) {
    toast(err.message || 'Nie udało się wykonać komendy', 'err');
  } finally {
    if (input) {
      input.disabled = false;
      input.value = '';
      resizeCommandBar(input);
    }
  }
}

function resizeCommandBar(input) {
  if (!input) return;
  const lineHeight = Number.parseFloat(window.getComputedStyle(input).lineHeight) || 18;
  input.style.height = 'auto';
  const nextHeight = Math.max(input.scrollHeight, lineHeight);
  input.style.height = `${nextHeight}px`;
  input.style.overflowY = 'hidden';
  input.closest('.topbar-search')?.classList.toggle('expanded', nextHeight > lineHeight + 1);
}

function bindCommandBar() {
  const input = document.getElementById('global-search');
  if (!input) return;
  input.placeholder = 'Szukaj lub wpisz komendę AI…';
  resizeCommandBar(input);
  input.addEventListener('input', () => resizeCommandBar(input));
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    if (event.shiftKey) return;
    event.preventDefault();
    runCommandBar(input.value);
  });
  document.addEventListener('keydown', (event) => {
    if (
      document.querySelector('#modal-root .modal') ||
      event.key.toLowerCase() !== 'k' ||
      !(event.ctrlKey || event.metaKey) ||
      event.altKey ||
      event.isComposing
    )
      return;
    event.preventDefault();
    input.focus();
  });
  bindVoiceCommand();
}

function speechRecognitionCtor() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function setVoiceListening(listening) {
  const btn = document.getElementById('voice-command');
  if (!btn) return;
  btn.classList.toggle('listening', Boolean(listening));
  btn.setAttribute('aria-pressed', listening ? 'true' : 'false');
  btn.title = listening ? 'Zatrzymaj dyktowanie' : 'Dyktuj komendę AI';
}

function bindVoiceCommand() {
  const btn = document.getElementById('voice-command');
  const input = document.getElementById('global-search');
  if (!btn || !input) return;
  const supported = Boolean(speechRecognitionCtor());
  btn.classList.toggle('unsupported', !supported);
  btn.onclick = () => {
    const Recognition = speechRecognitionCtor();
    if (!Recognition) {
      toast('Dyktowanie nie jest dostępne w tej przeglądarce', 'err');
      input.focus();
      return;
    }
    if (activeVoiceRecognition) {
      activeVoiceRecognition.stop();
      return;
    }
    const recognition = new Recognition();
    activeVoiceRecognition = recognition;
    recognition.lang = 'pl-PL';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    let finalTranscript = '';

    recognition.onstart = () => {
      setVoiceListening(true);
      input.focus();
      toast('Słucham komendy...', 'ok', 1200);
    };
    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex || 0; i < event.results.length; i += 1) {
        const transcript = String(event.results[i][0]?.transcript || '').trim();
        if (event.results[i].isFinal) finalTranscript = `${finalTranscript} ${transcript}`.trim();
        else interim = `${interim} ${transcript}`.trim();
      }
      input.value = (finalTranscript || interim).trim();
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    recognition.onerror = (event) => {
      const err = event && event.error ? event.error : 'unknown';
      toast(err === 'not-allowed' ? 'Brak zgody na mikrofon' : 'Nie udało się rozpoznać głosu', 'err');
    };
    recognition.onend = () => {
      activeVoiceRecognition = null;
      setVoiceListening(false);
      input.focus();
    };

    try {
      recognition.start();
    } catch {
      activeVoiceRecognition = null;
      setVoiceListening(false);
      toast('Nie udało się uruchomić dyktowania', 'err');
    }
  };
}

async function loadAuth() {
  try {
    State.auth = await Api.get('/auth/me');
    updateAccountTile();
    return State.auth;
  } catch {
    return State.auth;
  }
}
