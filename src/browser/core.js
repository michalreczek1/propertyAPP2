/* PropertyApp Nova — frontend SPA (dark theme).
 * Vanilla JS + fetch + Chart.js. Router: hash → render.
 * Zachowuje pełną logikę CRUD/akcji z poprzedniej wersji, podpięte pod istniejące /api/*.
 */
'use strict';

// ─── KONSTANTY ──────────────────────────────────────────────────────
const PL_MONTHS = [
  'styczeń',
  'luty',
  'marzec',
  'kwiecień',
  'maj',
  'czerwiec',
  'lipiec',
  'sierpień',
  'wrzesień',
  'październik',
  'listopad',
  'grudzień',
];
const PL_MONTHS_SHORT = ['Sty', 'Lut', 'Mar', 'Kwi', 'Maj', 'Cze', 'Lip', 'Sie', 'Wrz', 'Paź', 'Lis', 'Gru'];
const PL_MONTHS_FULL_TITLE = [
  'Styczeń',
  'Luty',
  'Marzec',
  'Kwiecień',
  'Maj',
  'Czerwiec',
  'Lipiec',
  'Sierpień',
  'Wrzesień',
  'Październik',
  'Listopad',
  'Grudzień',
];
const AV_PALETTE = [
  ['rgba(16,185,129,0.15)', '#10b981'],
  ['rgba(6,182,212,0.15)', '#06b6d4'],
  ['rgba(139,92,246,0.15)', '#a78bfa'],
  ['rgba(245,158,11,0.15)', '#f59e0b'],
  ['rgba(244,63,94,0.15)', '#fb7185'],
  ['rgba(34,211,238,0.15)', '#22d3ee'],
  ['rgba(167,139,250,0.15)', '#a78bfa'],
  ['rgba(52,211,153,0.15)', '#34d399'],
];

const STATUS_CHIP = {
  paid: { cls: 'chip-e', label: 'Opłacona', icon: '<polyline points="20 6 9 17 4 12"/>' },
  pending: {
    cls: 'chip-n',
    label: 'Oczekująca',
    icon: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  },
  overdue: {
    cls: 'chip-r',
    label: 'Zaległa',
    icon: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
  },
  partial: { cls: 'chip-a', label: 'Częściowa', icon: '<circle cx="12" cy="12" r="10"/>' },
};

// ─── STAN GLOBALNY ──────────────────────────────────────────────────
const State = {
  period: currentPeriodISO(),
  charts: {},
  paymentsFilter: 'all',
  paymentsQ: '',
  expCat: 'all',
  expProp: '',
  reportProp: 'all',
  contractsStatus: 'all',
  bankStatus: 'all',
  documentStatus: 'all',
  tenantsStatus: 'active',
  tenantsQ: '',
  auth: null,
  assistantLastResult: null,
};

let activeVoiceRecognition = null;

function currentPeriodISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function periodLabel(p) {
  if (!p) return '';
  const [y, m] = p.split('-').map(Number);
  return `${PL_MONTHS[m - 1]} ${y}`;
}
function periodTitleCase(p) {
  if (!p) return '';
  const [y, m] = p.split('-').map(Number);
  return `${PL_MONTHS_FULL_TITLE[m - 1]} ${y}`;
}
function shiftPeriod(p, delta) {
  const [y, m] = p.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// ─── HELPERY FORMATU ────────────────────────────────────────────────
function fmtPLN(v) {
  if (v == null || v === '') return '0';
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('pl-PL', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}
// Format PLN z wymuszoną dokładnością 2 miejsc po przecinku — dla podatku, kwot z groszami
function fmtPLN2(v) {
  if (v == null || v === '') return '0,00';
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtDate(d) {
  if (!d) return '—';
  const dt = new Date(d);
  if (isNaN(dt)) return d;
  return dt.toLocaleDateString('pl-PL');
}
function fmtDateShort(d) {
  if (!d) return '—';
  const dt = new Date(d);
  if (isNaN(dt)) return d;
  return `${String(dt.getDate()).padStart(2, '0')}.${String(dt.getMonth() + 1).padStart(2, '0')}`;
}
function fmtDateTimeLocal(d) {
  if (!d) return '—';
  const raw = String(d);
  const iso = raw.includes('T') ? raw : raw.replace(' ', 'T') + 'Z';
  const dt = new Date(iso);
  if (isNaN(dt)) return raw.slice(0, 16);
  return dt.toLocaleString('pl-PL', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
function costCategoryLabel(category) {
  return (
    {
      czynsz: 'Czynsz',
      prad: 'Prąd',
      internet: 'Internet',
      remonty: 'Remonty',
      doplata: 'Dopłata do czynszu',
      zarzadzanie: 'Zarządzanie',
      kredyt: 'Kredyt',
      inne: 'Inne',
    }[category] || category
  );
}
function avatarInitial(name) {
  return name ? name.trim().slice(0, 1).toUpperCase() : '?';
}
function colorForName(name) {
  if (!name) return AV_PALETTE[0];
  const code = name.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  return AV_PALETTE[code % AV_PALETTE.length];
}
function escapeHtml(s) {
  if (s == null) return '';
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

// Starsze widoki generują przyciski z `onclick`. CSP blokuje wykonywanie
// atrybutów inline, dlatego przed interakcją zamieniamy je na listenery z
// kontrolowaną listą funkcji i bez dynamicznej ewaluacji JavaScript.
const LEGACY_CLICK_ACTIONS = new Set([
  'editPayment',
  'deletePayment',
  'editProperty',
  'openTenantDetails',
  'editContract',
  'endContractFlow',
  'tenantTurnover',
  'editUnit',
  'openSmsReminderPreview',
  'resolveLateFee',
  'openContractDocuments',
  'openContractWorkflow',
  'deleteContract',
  'deleteContractDocument',
  'editOwnerMortgageCost',
  'editOwnerManagementCost',
  'deleteOwnerCostForMonth',
  'editExpense',
  'deleteExpense',
  'toggleTask',
  'editTask',
  'deleteTask',
  'deleteDoc',
]);

const cspStyleClasses = new Map();
let cspStyleSheet = null;

function cspStyleClass(styleText) {
  const existing = cspStyleClasses.get(styleText);
  if (existing) return existing;
  const nonce = document.querySelector('meta[name="csp-style-nonce"]')?.content;
  if (!nonce) return null;
  if (!cspStyleSheet) {
    const style = document.createElement('style');
    style.nonce = nonce;
    document.head.appendChild(style);
    cspStyleSheet = style.sheet;
  }
  const className = `csp-style-${cspStyleClasses.size + 1}`;
  try {
    cspStyleSheet.insertRule(`.${className}{${styleText}}`, cspStyleSheet.cssRules.length);
  } catch {
    return null;
  }
  cspStyleClasses.set(styleText, className);
  return className;
}

function hydrateInlineStyles(root) {
  const nodes = [];
  if (root instanceof Element && root.matches('[style]')) nodes.push(root);
  if (root.querySelectorAll) nodes.push(...root.querySelectorAll('[style]'));
  for (const node of nodes) {
    const styleText = node.getAttribute('style');
    if (!styleText) continue;
    const className = cspStyleClass(styleText);
    if (!className) continue;
    node.classList.add(className);
    node.removeAttribute('style');
  }
}

function parseLegacyActionArgs(raw) {
  if (!raw.trim()) return [];
  return raw.split(',').map((part) => {
    const value = part.trim();
    if (value === 'null') return null;
    if (/^\d+$/.test(value)) return Number(value);
    const quoted = value.match(/^'([^']*)'$/);
    if (quoted && (/^[0-9-]+$/.test(quoted[1]) || ['zarzadzanie', 'kredyt'].includes(quoted[1]))) {
      return quoted[1];
    }
    throw new Error('Unsupported legacy action argument');
  });
}

function bindLegacyClickActions(root) {
  const nodes = [];
  if (root instanceof Element && root.matches('[onclick]')) nodes.push(root);
  if (root.querySelectorAll) nodes.push(...root.querySelectorAll('[onclick]'));
  for (const node of nodes) {
    if (node.dataset.cspBound === '1') continue;
    const match = String(node.getAttribute('onclick') || '').match(/^([A-Za-z][A-Za-z0-9_]*)\((.*)\)$/);
    if (!match || !LEGACY_CLICK_ACTIONS.has(match[1])) continue;
    let args;
    try {
      args = parseLegacyActionArgs(match[2]);
    } catch {
      continue;
    }
    node.removeAttribute('onclick');
    node.dataset.cspBound = '1';
    node.addEventListener('click', (event) => {
      event.preventDefault();
      const handler = window[match[1]];
      if (typeof handler !== 'function') return;
      Promise.resolve(handler(...args)).catch((error) => toast(error.message || 'Błąd akcji', 'err'));
    });
  }
}
function deltaPill(delta) {
  if (delta == null || !Number.isFinite(delta) || delta === 0)
    return `<span class="delta-n">— bez zmian</span>`;
  const pct = (delta * 100).toFixed(1);
  if (delta > 0) return `<span class="delta-up">▲ ${pct}% vs poprzedni</span>`;
  return `<span class="delta-dn">▼ ${Math.abs(pct)}% vs poprzedni</span>`;
}
function chip(kind, text, withIcon) {
  const k = kind || 'chip-n';
  const icon = withIcon ? `<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>` : '';
  return `<span class="chip ${k}">${icon}${escapeHtml(text)}</span>`;
}
function avatar(name) {
  const [bg, fg] = colorForName(name);
  return `<div class="av" style="background:${bg};color:${fg}">${avatarInitial(name)}</div>`;
}
function avatarLg(name) {
  const [bg, fg] = colorForName(name);
  return `<div class="av av-lg" style="background:${bg};color:${fg}">${avatarInitial(name)}</div>`;
}
function emptyState(msg, sub) {
  return `<div class="empty"><div class="empty-title">${escapeHtml(msg || '')}</div>${sub ? `<div class="empty-sub">${escapeHtml(sub)}</div>` : ''}</div>`;
}
function contractTerms(contract) {
  const terms = contract?.current_terms || {};
  const projected = contract?.projected_terms || {};
  const has = (key) => Object.prototype.hasOwnProperty.call(terms, key);
  return {
    rent: Number(has('rent') ? terms.rent : (contract?.effective_rent ?? contract?.rent ?? 0)),
    media_advance: Number(
      has('media_advance')
        ? terms.media_advance
        : (contract?.effective_media_advance ?? contract?.media_advance ?? 0),
    ),
    pay_by_day: Number(
      has('pay_by_day') ? terms.pay_by_day : (contract?.effective_pay_by_day ?? contract?.pay_by_day ?? 31),
    ),
    end_date:
      projected.end_date ??
      contract?.projected_end_date ??
      (has('end_date') ? terms.end_date : (contract?.effective_end_date ?? contract?.end_date ?? null)),
  };
}
function contractStatusState(status, endDate, workflowStage, startDate) {
  if (
    (status === 'active' || (status === 'planned' && workflowStage === 'active')) &&
    startDate &&
    startDate > todayISO()
  )
    return { cls: 'chip-c', label: 'Zaplanowana', days: null };
  if (workflowStage === 'archived') return { cls: 'chip-n', label: 'Archiwum', days: null };
  if (status === 'ended') return { cls: 'chip-n', label: 'Zakończona', days: null };
  if (status === 'planned') {
    if (workflowStage === 'awaiting_documents') return { cls: 'chip-a', label: 'Dokumenty', days: null };
    if (workflowStage === 'awaiting_signature') return { cls: 'chip-c', label: 'Do podpisu', days: null };
    return { cls: 'chip-n', label: 'Szkic', days: null };
  }
  if (status !== 'active') return { cls: 'chip-n', label: status || '—', days: null };
  if (workflowStage === 'ending') return { cls: 'chip-a', label: 'Wygaszanie', days: null };
  const days = endDate ? Math.ceil((new Date(endDate) - Date.now()) / 86400000) : null;
  if (endDate && endDate < todayISO()) return { cls: 'chip-e', label: 'Na czas nieokreślony', days: null };
  if (days != null && days <= 30) return { cls: 'chip-a', label: 'Wygasa', days };
  return { cls: 'chip-e', label: 'Aktywna', days };
}
function contractStatusChip(status, endDate, workflowStage, startDate) {
  const state = contractStatusState(status, endDate, workflowStage, startDate);
  return chip(state.cls, state.label, ['Aktywna', 'Na czas nieokreślony'].includes(state.label));
}
function amendmentStatusChip(amendment) {
  if (amendment.status === 'cancelled') return chip('chip-n', 'Anulowany');
  if (amendment.status !== 'signed') return chip('chip-a', 'Szkic');
  return chip('chip-e', 'Podpisany', true);
}
function amendmentChangesLabel(amendment) {
  const changes = [];
  if (amendment.new_end_date) changes.push(`termin do ${fmtDate(amendment.new_end_date)}`);
  if (amendment.rent != null) changes.push(`czynsz ${fmtPLN(amendment.rent)} zł`);
  if (amendment.media_advance != null) changes.push(`media ${fmtPLN(amendment.media_advance)} zł`);
  if (amendment.pay_by_day != null) changes.push(`płatność do ${amendment.pay_by_day}.`);
  return changes.length ? changes.join(' · ') : 'Bez zmiany warunków finansowych';
}
function amendmentErrorLabel(error) {
  const code = String(error || '');
  return (
    {
      amendment_number_exists: 'Ten numer aneksu jest już użyty przy tej umowie.',
      amendment_change_or_note_required: 'Wskaż zmianę warunków albo dodaj notatkę wyjaśniającą aneks.',
      amendment_end_before_effective_date:
        'Nowa data końca nie może być wcześniejsza niż data obowiązywania.',
      amendment_signed_date_required: 'Podaj datę podpisania aneksu.',
      signed_amendment_document_required: 'Podpisany aneks wymaga dołączonego pliku PDF, JPG albo PNG.',
      invalid_file_signature: 'Wybrany plik nie jest poprawnym plikiem PDF, JPG ani PNG.',
      unsupported_file_type_pdf_jpg_only: 'Dozwolone są wyłącznie pliki PDF, JPG i PNG.',
      signed_amendment_correction_required:
        'Podpisanego aneksu nie można zmienić w zakresie warunków. Użyj korekty.',
      amendment_document_archived: 'Najpierw przywróć plik aneksu z archiwum.',
      amendment_document_not_for_contract: 'Plik nie należy do wskazanej umowy.',
      amendment_requires_active_contract: 'Aneks można dodać wyłącznie do aktywnej umowy najemcy.',
    }[code] ||
    code ||
    'Nie udało się zapisać aneksu.'
  );
}
function spinner() {
  return `<div style="padding:32px;text-align:center"><span class="spinner"></span></div>`;
}
function roleLabel(role) {
  return role === 'admin' ? 'Administrator' : 'Użytkownik';
}
function initials(name) {
  return (
    String(name || 'PM')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((x) => x[0])
      .join('')
      .toUpperCase() || 'PM'
  );
}

// ─── API ────────────────────────────────────────────────────────────
const Api = {
  async req(method, path, body, isFile) {
    const opts = { method, headers: {} };
    if (body != null && !isFile) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    } else if (isFile) {
      opts.body = body;
    }
    const r = await fetch('/api' + path, opts);
    let data = null;
    const ct = r.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      try {
        data = await r.json();
      } catch {
        data = null;
      }
    } else {
      data = await r.text();
    }
    if (!r.ok) {
      if (r.status === 401 && !path.startsWith('/auth/')) {
        location.href = `/login?next=${encodeURIComponent(location.pathname + location.hash)}`;
      }
      const err = new Error((data && data.error) || 'HTTP ' + r.status);
      err.status = r.status;
      err.data = data;
      throw err;
    }
    return data;
  },
  get: (p) => Api.req('GET', p),
  post: (p, b) => Api.req('POST', p, b),
  put: (p, b) => Api.req('PUT', p, b),
  del: (p) => Api.req('DELETE', p),
  upload: (p, fd) => Api.req('POST', p, fd, true),
};
