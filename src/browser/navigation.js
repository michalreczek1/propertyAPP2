// ─── ROUTER ─────────────────────────────────────────────────────────
const VIEWS = {
  dashboard: renderDashboard,
  nieruchomosci: renderProperties,
  najemcy: renderTenants,
  umowy: renderContracts,
  platnosci: renderPayments,
  banking: renderBanking,
  raporty: renderReports,
  koszty: renderExpenses,
  zadania: renderTasks,
  dokumenty: renderDocuments,
  ustawienia: renderSettings,
};
const VIEW_TITLES = {
  dashboard: 'Dashboard',
  nieruchomosci: 'Nieruchomości',
  najemcy: 'Najemcy',
  umowy: 'Umowy',
  platnosci: 'Płatności',
  banking: 'Bank',
  raporty: 'Raporty',
  koszty: 'Koszty',
  zadania: 'Zadania',
  dokumenty: 'Dokumenty',
  ustawienia: 'Ustawienia',
};
function currentView() {
  return (location.hash || '#dashboard').slice(1);
}
function navigate(v) {
  location.hash = v;
}

async function render(opts = {}) {
  const v = currentView();
  syncNavState(v);
  // destroy charts
  for (const k of Object.keys(State.charts)) {
    try {
      State.charts[k].destroy();
    } catch {}
    delete State.charts[k];
  }
  const root = document.getElementById('view-root');
  const content = document.querySelector('.content');
  const preserveScroll = Boolean(opts.preserveScroll);
  const savedScrollTop = preserveScroll && content ? content.scrollTop : 0;
  const savedWindowScroll = preserveScroll ? window.scrollY : 0;
  const previousMinHeight = root.style.minHeight;
  if (preserveScroll)
    root.style.minHeight = `${Math.max(root.offsetHeight, content ? content.scrollHeight : 0)}px`;
  const fn = VIEWS[v] || renderDashboard;
  root.innerHTML = spinner();
  try {
    await fn(root);
  } catch (e) {
    console.error(e);
    root.innerHTML =
      '<div class="gc"><div class="confirm-copy" role="alert">Nie udało się wczytać danych. Sprawdź połączenie i spróbuj ponownie.</div><button type="button" class="tb-btn tb-primary" id="retry-view">Spróbuj ponownie</button></div>';
    root.querySelector('#retry-view').onclick = () => render();
  }
  enhanceResponsiveTables(root);
  if (preserveScroll) {
    const restore = () => {
      if (content) content.scrollTop = savedScrollTop;
      window.scrollTo(window.scrollX, savedWindowScroll);
      root.style.minHeight = previousMinHeight;
    };
    restore();
    requestAnimationFrame(restore);
  }
  refreshNavBadges();
}

function syncNavState(view = currentView()) {
  document.querySelectorAll('#nav .nav-item, #mobile-nav .mobile-nav-item').forEach((it) => {
    it.classList.toggle('act', it.dataset.view === view);
  });
  const more = document.querySelector('#mobile-nav [data-more]');
  if (more) more.classList.toggle('act', !['dashboard', 'platnosci', 'banking', 'zadania'].includes(view));
}

function createMobileNav() {
  if (document.getElementById('mobile-nav')) return;
  const sourceItems = Array.from(document.querySelectorAll('#nav .nav-item'));
  const primaryViews = ['dashboard', 'platnosci', 'banking', 'zadania'];
  const primaryItems = primaryViews
    .map((view) => sourceItems.find((item) => item.dataset.view === view))
    .filter(Boolean);
  const mobile = document.createElement('nav');
  mobile.id = 'mobile-nav';
  mobile.className = 'mobile-nav';
  mobile.setAttribute('aria-label', 'Nawigacja mobilna');
  mobile.innerHTML =
    primaryItems
      .map((item) => {
        const view = item.dataset.view;
        const label = item.querySelector('.nav-label')?.textContent?.trim() || VIEW_TITLES[view] || view;
        const icon = item.querySelector('svg')?.outerHTML || '';
        return `
      <button class="mobile-nav-item" type="button" data-view="${escapeHtml(view)}" aria-label="${escapeHtml(label)}">
        ${icon}
        <span>${escapeHtml(label)}</span>
      </button>`;
      })
      .join('') +
    `<button class="mobile-nav-item" type="button" data-more="1" aria-label="Więcej funkcji">
      <svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>
      <span>Więcej</span>
    </button>`;
  document.body.appendChild(mobile);
  mobile.querySelectorAll('.mobile-nav-item[data-view]').forEach((item) => {
    item.onclick = () => navigate(item.dataset.view);
  });
  mobile.querySelector('[data-more]').onclick = openMobileMoreMenu;
  syncNavState();
}

function openMobileMoreMenu() {
  const items = [
    ['nieruchomosci', 'Nieruchomości'],
    ['najemcy', 'Najemcy'],
    ['umowy', 'Umowy i obieg'],
    ['raporty', 'Raport właścicielski'],
    ['koszty', 'Koszty'],
    ['dokumenty', 'Dokumenty'],
    ['ustawienia', 'Ustawienia i AI'],
  ];
  const body = `<div class="mobile-more-grid">${items
    .map(([view, label]) => {
      const source = document.querySelector(`#nav .nav-item[data-view="${view}"]`);
      return `<button type="button" class="mobile-more-item" data-more-view="${view}">
        ${source?.querySelector('svg')?.outerHTML || ''}<span>${escapeHtml(label)}</span>
      </button>`;
    })
    .join('')}</div>
    <div class="mobile-more-account">
      <button type="button" class="tb-btn tb-ghost" id="mobile-account">Konto</button>
      <button type="button" class="tb-btn tb-ghost" id="mobile-logout">Wyloguj</button>
    </div>`;
  const dialog = modal({ title: 'Więcej funkcji', body });
  dialog.root.classList.add('mobile-more-modal');
  dialog.root.querySelectorAll('[data-more-view]').forEach((button) => {
    button.onclick = () => {
      dialog.close();
      navigate(button.dataset.moreView);
    };
  });
  dialog.root.querySelector('#mobile-account').onclick = () => {
    dialog.close();
    openAccountPanel();
  };
  dialog.root.querySelector('#mobile-logout').onclick = logout;
}

function responsiveHeaderLabel(text, index, total) {
  const normalized = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (normalized === '✓') return 'Wpłata';
  if (!normalized && index === total - 1) return 'Akcje';
  return normalized;
}

function enhanceResponsiveTables(scope = document) {
  scope.querySelectorAll('table.t').forEach((table) => {
    const headers = Array.from(table.querySelectorAll('thead th')).map((th, i, arr) =>
      responsiveHeaderLabel(th.textContent, i, arr.length),
    );
    if (!headers.length) return;
    table.classList.add('t-responsive');

    table.querySelectorAll('tbody tr').forEach((row) => {
      Array.from(row.children).forEach((cell, i) => {
        if (cell.tagName !== 'TD') return;
        if (cell.colSpan > 1) {
          cell.dataset.label = '';
          return;
        }
        if (!cell.dataset.label) cell.dataset.label = headers[i] || '';
      });
    });
  });
}

async function refreshNavBadges() {
  try {
    const counts = await Api.get('/dashboard/badges');
    for (const key of ['tenants', 'payments', 'tasks']) {
      const el = document.getElementById('badge-' + key);
      if (!el) continue;
      el.textContent = counts[key];
      if (key !== 'tenants') el.className = 'nav-badge ' + (counts[key] > 0 ? 'nb-r' : 'nb-v');
    }
  } catch (error) {
    console.warn('Nie udało się odświeżyć liczników nawigacji.', error.message);
  }
}
// ─── CHART.JS DARK DEFAULTS ─────────────────────────────────────────
if (window.Chart) {
  Chart.defaults.font.family = "'DM Sans', sans-serif";
  Chart.defaults.color = '#9898cc';
  Chart.defaults.borderColor = 'rgba(255,255,255,0.05)';
}
function chartBaseOpts(extra = {}) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: '#12122e',
        titleFont: { size: 12 },
        bodyFont: { size: 12 },
        padding: 12,
        cornerRadius: 10,
        borderColor: 'rgba(255,255,255,0.1)',
        borderWidth: 1,
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { font: { size: 11 } } },
      y: {
        grid: { color: 'rgba(255,255,255,0.04)' },
        ticks: { font: { size: 11 }, callback: (v) => v.toLocaleString('pl-PL') + ' zł' },
      },
    },
    ...extra,
  };
}
