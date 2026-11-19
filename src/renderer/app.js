'use strict';
/* global UI, icon, PIT, OCR, DocxExport */
// Rdzeń interfejsu: stan, nawigacja, pulpit, prywatność, ustawienia.
// window.api – most z procesem głównym (preload.js) lub warstwa Androida (platform-android.js)
const { h, iconEl, toast, sheet, toggle, segmented, select, spinner, group, row, busy } = UI;
const { text: T, params: PA, tax: TX, payslip: PS, privacy: PRIV, prompts: PR } = PIT;

const state = {
  info: null, settings: null, profile: null, years: {}, paramOverrides: {}, paramLog: [], knownNames: [], outbox: [],
  hasApiKey: false, claudePath: null,
  view: 'dashboard', year: new Date().getFullYear(), add: null, settingsTab: 'profile', paramsYear: null,
  claude: { status: null, login: null, installing: false, log: '' },
  calc: { type: 'etat', brutto: 8000, fte: '1', kup: 'standard', pit2: true, student: false, youth: false, chorobowa: false, ppk: false, autorskiePct: 0, hours: 0, year: null },
  remote: null, // { data, diffs: {rok: [...]}, at }
  monthsJob: null
};

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const fmt = TX.fmt;
const zl = (n) => `${fmt(n)} zł`;
const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
function errToast(e) { toast(e.message || String(e), 'error', 8000); }
const isMobile = () => state.info && state.info.mobile;
const clone = (o) => JSON.parse(JSON.stringify(o));
const todayIso = () => new Date().toISOString();

// ───────────────────────── dane ─────────────────────────
function yearData(y = state.year) {
  const d = state.years[y] || { jobs: [], months: [] };
  d.jobs = d.jobs || []; d.months = d.months || [];
  return d;
}
async function saveYear(y, d) {
  state.years[y] = d;
  try { state.years = await api.setData('years', state.years); } catch (e) { errToast(e); }
}
function overridesClean() {
  const out = {};
  for (const [y, o] of Object.entries(state.paramOverrides || {})) { const c = { ...o }; delete c._source; delete c._at; delete c._version; out[y] = c; }
  return out;
}
const P = (y = state.year) => PA.forYear(y, overridesClean());
function result(y = state.year) {
  const d = yearData(y);
  return TX.annual({ year: y, jobs: d.jobs, months: d.months, profile: state.profile, P: P(y), today: state.info.today });
}
const jobById = (id, y = state.year) => yearData(y).jobs.find((j) => j.id === id);
const jobLabel = (j) => (j ? j.name || TX.JOB_TYPES[j.type] : '—');
function jobKind(j) { return j.type === 'etat' ? (TX.fteNum(j.fte) < 1 ? `część etatu (${j.fte})` : 'umowa o pracę') : j.dzielo ? 'umowa o dzieło' : 'umowa zlecenia'; }
function yearsAvailable() {
  const ys = new Set(PA.knownYears(state.paramOverrides));
  for (const y of Object.keys(state.years)) ys.add(Number(y));
  ys.add(new Date().getFullYear());
  return [...ys].sort((a, b) => a - b);
}

// ───────────────────────── start ─────────────────────────
async function init() {
  state.info = await api.info();
  document.body.classList.add('platform-' + state.info.platform);
  if (isMobile()) document.body.classList.add('mobile');
  await loadState();
  state.year = Number(state.settings.ui.year) || new Date(state.info.today).getFullYear();

  document.querySelectorAll('#traffic .tl').forEach((b) => b.addEventListener('click', async () => {
    const maximized = await api.windowControl(b.dataset.act);
    if (b.dataset.act === 'maximize') b.title = maximized ? 'Przywróć' : 'Maksymalizuj';
  }));
  document.querySelector('.titlebar').addEventListener('dblclick', (e) => { if (!e.target.closest('.traffic')) api.windowControl('maximize'); });
  window.addEventListener('blur', () => document.body.classList.add('window-blur'));
  window.addEventListener('focus', () => document.body.classList.remove('window-blur'));
  document.getElementById('content').addEventListener('scroll', (e) => e.target.classList.toggle('scrolled', e.target.scrollTop > 4));
  api.on('claude:log', (t) => { state.claude.log = (state.claude.log + t).slice(-4000); const el = document.querySelector('.acc-log'); if (el) el.textContent = state.claude.log.split('\n').slice(-6).join('\n'); });
  api.on('claude:login', (ev) => {
    const C = state.claude;
    if (ev.stage === 'url' || ev.stage === 'code') { C.login = { ...(C.login || {}), stage: ev.stage, url: ev.url || (C.login && C.login.url) }; render(); }
    if (ev.stage === 'done') { C.login = null; C.status = ev.status; toast('Połączono z kontem Claude', 'success'); render(); }
    if (ev.stage === 'error') { C.login = null; errToast(new Error(ev.error)); render(); }
  });

  render();
  if (state.settings.ai.provider === 'claude-code' && !isMobile()) refreshClaude();
  autoCheckParams();
}

async function loadState() {
  const r = await api.getState();
  Object.assign(state, { settings: r.settings, profile: r.profile, years: r.years || {}, paramOverrides: r.paramOverrides || {}, paramLog: r.paramLog || [], knownNames: r.knownNames || [], outbox: r.outbox || [], hasApiKey: r.hasApiKey, claudePath: r.claudePath });
}

async function saveSettings(patch, quiet) {
  try { state.settings = await api.setSettings(patch); if (!quiet) toast('Zapisano ustawienia', 'success', 1600); } catch (e) { errToast(e); }
}
async function saveProfile(patch) {
  try { state.profile = await api.setData('profile', { ...state.profile, ...patch }); } catch (e) { errToast(e); }
}

function go(view, opts = {}) {
  state.view = view;
  if (opts.year) setYear(opts.year, true);
  render();
  document.getElementById('content').scrollTop = 0;
}
function setYear(y, silent) {
  state.year = Number(y);
  saveSettings({ ui: { year: state.year } }, true);
  if (!silent) rerender();
}

// ───────────────────────── pasek boczny ─────────────────────────
function paramsSummary() {
  const p = P(state.year);
  const ov = state.paramOverrides[state.year];
  const checked = state.settings.params.lastCheck;
  if (state.remote && Object.values(state.remote.diffs || {}).some((d) => d.length)) return { cls: 'busy', t1: 'Nowe parametry podatkowe', t2: 'Kliknij, aby przejrzeć zmiany' };
  if (p.status === 'pending') return { cls: 'warn', t1: `Przepisy ${p.year}: w toku`, t2: 'Ustawa czeka na decyzję' };
  if (p.status === 'unknown') return { cls: 'err', t1: `Brak parametrów ${p.year}`, t2: 'Sprawdź w internecie' };
  return { cls: '', t1: `Parametry ${p.year}: aktualne`, t2: ov ? `zaktualizowane ${fmtDateTime(ov._at)}` : checked ? `sprawdzono ${fmtDateTime(checked)}` : `wbudowane (${PA.VERSION})` };
}

function renderSidebar() {
  const sb = document.getElementById('sidebar');
  const d = yearData();
  const items = [
    ['dashboard', 'home', 'Pulpit'],
    ['add', 'scan', 'Dodaj dokumenty'],
    ['months', 'receipt', 'Wynagrodzenia', d.months.length || null],
    ['annual', 'scale', 'Rozliczenie roczne'],
    ['calc', 'calc', 'Kalkulator'],
    ['params', 'percent', 'Parametry podatkowe'],
    ['privacy', 'shield', 'Prywatność']
  ];
  const ps = paramsSummary();
  sb.replaceChildren(
    h('div', { class: 'brand' },
      h('div', { class: 'brand-logo', html: icon('coins', 20) }),
      h('div', null, h('div', { class: 'brand-name' }, 'Asystent PIT'), h('div', { class: 'brand-sub' }, `rok podatkowy ${state.year}`))),
    h('div', { class: 'nav-section' }, 'Podatki'),
    ...items.map(([v, ic, label, badge]) => h('div', { class: 'nav-item' + (state.view === v ? ' active' : ''), onclick: () => go(v) },
      h('span', { html: icon(ic, 17) }), h('span', { class: 'nav-label' }, label), badge ? h('span', { class: 'nav-badge' }, badge) : null)),
    h('div', { class: 'nav-section' }, 'Aplikacja'),
    h('div', { class: 'nav-item' + (state.view === 'settings' ? ' active' : ''), onclick: () => go('settings') }, h('span', { html: icon('gear', 17) }), h('span', { class: 'nav-label' }, 'Ustawienia')),
    h('div', { class: 'sidebar-spacer' }),
    h('div', { class: 'agent-pill', onclick: () => go('params') },
      h('span', { class: 'agent-dot ' + ps.cls }),
      h('div', { style: { minWidth: 0 } }, h('div', { class: 't1' }, ps.t1), h('div', { class: 't2' }, ps.t2)))
  );
}

// ───────────────────────── render ─────────────────────────
const VIEWS = {};
const TITLES = { dashboard: 'Pulpit', add: 'Dodaj dokumenty', months: 'Wynagrodzenia', annual: 'Rozliczenie roczne', calc: 'Kalkulator wynagrodzeń', params: 'Parametry podatkowe', privacy: 'Prywatność', settings: 'Ustawienia' };
function render() {
  renderSidebar();
  const c = document.getElementById('content');
  let el;
  try { el = (VIEWS[state.view] || VIEWS.dashboard)(); } catch (e) { console.error(e); el = h('div', { class: 'page' }, h('div', { class: 'status-line bad' }, iconEl('warn', 14), 'Błąd widoku: ' + e.message)); }
  el.classList.add('fade-in');
  const scroll = c.scrollTop;
  c.replaceChildren(el);
  if (state.keepScroll) { c.scrollTop = scroll; state.keepScroll = false; }
  document.getElementById('window-title').textContent = (TITLES[state.view] || '') + ' — Asystent PIT';
}
function rerender() { state.keepScroll = true; render(); }
function toolbar(title, ...right) { return h('div', { class: 'toolbar' }, h('h1', null, title), h('div', { class: 'spacer' }), ...right); }
function yearPicker() {
  return select(yearsAvailable().map((y) => ({ value: String(y), label: `Rok ${y}` })), String(state.year), (v) => setYear(v), { style: { width: '120px' } });
}
function moneyBig(balance) {
  if (balance > 0) return { cls: 'pay', label: 'Dopłata do urzędu skarbowego', value: zl(balance) };
  if (balance < 0) return { cls: 'refund', label: 'Zwrot z urzędu skarbowego', value: zl(-balance) };
  return { cls: 'even', label: 'Rozliczenie na zero', value: '0 zł' };
}

// ───────────────────────── PULPIT ─────────────────────────
VIEWS.dashboard = function viewDashboard() {
  const d = yearData();
  const hour = new Date().getHours();
  const hello = hour < 18 ? 'Dzień dobry' : 'Dobry wieczór';
  const page = h('div', { class: 'page' },
    h('div', { class: 'hello' }, h('h1', null, `${hello}${state.profile.firstName ? ', ' + state.profile.firstName : ''}!`),
      h('p', { class: 'muted' }, 'Wgraj paski wynagrodzeń, listy płac lub rachunki do umów zlecenia – aplikacja odczyta je na tym urządzeniu, policzy podatek za cały rok i powie, czy przekroczysz drugi próg i ile ewentualnie dopłacisz.')),
    remoteBanner(), pendingBanner());
  if (!d.months.length) {
    page.append(dropzone(false),
      h('div', { class: 'dz-alt' }, h('button', { class: 'btn', onclick: () => jobEditor(null) }, iconEl('pen', 14), 'Wpisz kwoty ręcznie'), h('button', { class: 'btn', onclick: () => go('calc') }, iconEl('calc', 14), 'Kalkulator wynagrodzeń')),
      h('div', { class: 'grid grid-3', style: { marginTop: '18px' } },
        stepCard('1', 'scan', 'Odczyt na urządzeniu', 'Zdjęcia, skany i PDF-y odczytuje lokalny OCR. Dokumenty nie trafiają do internetu.'),
        stepCard('2', 'receipt', 'Sprawdzenie kwot', 'Każda kwota jest porównywana z wyliczeniem wg przepisów – od razu widać błędy odczytu lub płatnika.'),
        stepCard('3', 'scale', 'Wynik za cały rok', 'Prognoza do grudnia, drugi próg, zaliczki u wszystkich płatników i kwota dopłaty lub zwrotu.')));
    return h('div', null, toolbar('Pulpit', yearPicker()), page);
  }
  const r = result();
  const big = moneyBig(r.balance);
  const lim = r.limit1;
  const pct = lim ? Math.min(100, (r.podstawa / lim) * 100) : 0;
  page.append(...[
    h('div', { class: 'grid grid-2 dash-top' },
      h('div', { class: `card result-card ${big.cls}` },
        h('div', { class: 'rc-label' }, iconEl(big.cls === 'pay' ? 'warn' : big.cls === 'refund' ? 'checkCircle' : 'check', 16), r.finished ? `${big.label} za ${r.year} r.` : `Prognoza na koniec ${r.year} r.`),
        h('div', { class: 'rc-value' }, big.value),
        h('div', { class: 'rc-sub' }, big.cls === 'pay' ? big.label.toLowerCase() : big.cls === 'refund' ? big.label.toLowerCase() : 'zaliczki pokrywają podatek'),
        h('div', { class: 'rc-foot muted small' }, `${r.actualCount} ${T.plural(r.actualCount, 'miesiąc', 'miesiące', 'miesięcy')} z dokumentów`, r.filledCount ? ` + ${r.filledCount} uzupełnionych` : '', r.projectedCount ? ` + ${r.projectedCount} prognozowanych` : '', ' · ', h('a', { class: 'link', onclick: () => go('annual') }, 'szczegóły rozliczenia'))),
      h('div', { class: 'card threshold-card' },
        h('div', { class: 'card-title' }, iconEl('trend', 16), lim ? `Drugi próg podatkowy (${zl(lim)})` : 'Próg podatkowy'),
        h('div', { class: 'th-head ' + (r.crossed ? 'over' : 'under') }, r.crossed ? (r.crossMonth ? (r.months[r.crossMonth - 1].actual ? `Próg przekroczony w ${PA.MONTHS_LOC[r.crossMonth - 1]}` : `Przekroczysz próg w ${PA.MONTHS_LOC[r.crossMonth - 1]} (prognoza)`) : 'Próg przekroczony') : 'Nie przekroczysz drugiego progu'),
        h('div', { class: 'muted small' }, r.crossed ? `Podstawa opodatkowania ${zl(r.podstawa)} – ${zl(r.podstawa - lim)} ponad próg, opodatkowane stawką ${TX.pct(r.marginal)}.` : `Podstawa opodatkowania ${zl(r.podstawa)} – zapas do progu ${zl(lim - r.podstawa)}.`),
        h('div', { class: 'progress big' + (r.crossed ? ' over' : '') }, h('div', { style: { width: pct + '%' } })),
        r.P.scale.length > 2 ? h('div', { class: 'muted xsmall', style: { marginTop: '6px' } }, 'Skala: ' + PA.scaleLabel(r.P.scale)) : null)),
    h('div', { class: 'card' }, h('div', { class: 'card-title' }, iconEl('chart', 16), 'Dochód narastająco (podstawa opodatkowania)', h('div', { class: 'spacer' }), h('span', { class: 'legend' }, h('span', { class: 'lg act' }, 'z dokumentów'), h('span', { class: 'lg proj' }, 'prognoza'), h('span', { class: 'lg thr' }, 'próg'))), cumulativeChart(r)),
    h('div', { class: 'grid grid-4' },
      statCard('Przychód w roku', fmt(r.etat.przychodAll + r.zlecenie.przychodAll), 'zł', 'coins'),
      statCard('Zaliczki pobrane', fmt(r.advancesUser), 'zł', 'receipt'),
      statCard('Podatek należny', fmt(r.taxDue), 'zł', 'scale'),
      statCard('Efektywna stawka', String(r.effectiveRate).replace('.', ','), '%', 'percent')),
    r.gaps.length ? h('div', { class: 'card warn-card' }, iconEl('warn', 18), h('div', { style: { flex: 1 } },
      h('b', null, 'Brakuje wcześniejszych miesięcy'),
      h('div', { class: 'muted small' }, r.gaps.map((g) => `${jobLabel(jobById(g.jobId))}: pierwszy dokument za ${PA.MONTHS[g.firstActual - 1]}`).join(' · ') + '. Jeśli umowa trwała wcześniej, dodaj paski albo ustaw „umowa od” – inaczej wynik zaniży dochód.')),
      h('button', { class: 'btn sm', onclick: () => go('months') }, 'Ustaw'), h('button', { class: 'btn sm primary', onclick: () => go('add') }, 'Dodaj paski')) : null,
    r.checks.length ? h('div', { class: 'card warn-card clickable', onclick: () => go('months') }, iconEl('warn', 18), h('div', { style: { flex: 1 } }, h('b', null, `W ${r.checks.length} ${T.plural(r.checks.length, 'dokumencie', 'dokumentach', 'dokumentach')} kwoty różnią się od wyliczeń`), h('div', { class: 'muted small' }, 'Sprawdź odczyt OCR albo ustawienia umowy (PIT-2, koszty, składki).')), iconEl('chevronR', 14)) : null,
    r.reasons.length ? h('div', { class: 'card' }, h('div', { class: 'card-title' }, iconEl('info', 16), 'Skąd taki wynik'), reasonsList(r.reasons.slice(0, 4))) : null,
    r.tips.length ? h('div', { class: 'card' }, h('div', { class: 'card-title' }, iconEl('sparkles', 16), 'Jak zmniejszyć dopłatę'), tipsList(r, 3)) : null,
    dropzone(true)].filter(Boolean));
  return h('div', null, toolbar('Pulpit', yearPicker(), h('button', { class: 'btn', onclick: () => go('months') }, iconEl('receipt', 14), 'Wynagrodzenia')), page);
};

function statCard(label, value, unit, ic) {
  return h('div', { class: 'card stat' }, h('div', { class: 'label' }, iconEl(ic, 14), label), h('div', { class: 'value' }, String(value), unit ? h('small', null, ' ' + unit) : null));
}
function stepCard(n, ic, title, text) {
  return h('div', { class: 'card step-card' }, h('div', { class: 'step-n' }, n), h('div', { class: 'step-ic', html: icon(ic, 22) }), h('h3', null, title), h('p', { class: 'muted small' }, text));
}
function reasonsList(list) {
  return h('div', { class: 'reasons' }, list.map((x) => h('div', { class: 'reason ' + (x.amount > 0 ? 'up' : 'down') },
    h('div', { class: 'r-amt' }, (x.amount > 0 ? '+' : '−') + zl(Math.abs(x.amount))),
    h('div', null, h('div', { class: 'strong' }, x.title), h('div', { class: 'muted small' }, x.text)))));
}
function tipsList(r, max) {
  return h('div', { class: 'reasons' }, r.tips.slice(0, max || 10).map((t) => h('div', { class: 'reason tip' },
    h('div', { class: 'r-ic', html: icon(t.kind === 'rate32' ? 'percent' : t.kind === 'pit2' ? 'doc' : t.kind === 'monthly' ? 'coins' : 'info', 15) }),
    h('div', { style: { flex: 1 } }, h('div', { class: 'strong' }, t.title), h('div', { class: 'muted small' }, t.text)),
    t.kind === 'rate32' || t.kind === 'pit2' ? h('button', { class: 'btn sm', onclick: () => applyTip(r, t) }, 'Uwzględnij w prognozie') : null)));
}
async function applyTip(r, t) {
  const d = clone(yearData());
  const j = d.jobs.find((x) => x.id === t.jobId);
  if (!j) return;
  const next = t.month || Math.min(...r.jobs.flatMap((x) => x.months.filter((m) => m.projected && !m.filled).map((m) => m.month)));
  if (t.kind === 'rate32') j.rate32From = next;
  if (t.kind === 'pit2') { j.pit2From = next; j.pit2Off = true; }
  await saveYear(state.year, d);
  toast('Prognoza uwzględnia zmianę od ' + PA.MONTHS_GEN[next - 1], 'success');
  rerender();
}

function cumulativeChart(r) {
  const W = 760; const H = 220; const pad = { l: 56, r: 12, t: 12, b: 26 };
  const lim = r.limit1 || 0;
  const lim2 = r.P.scale.length > 2 ? r.P.scale[1].upTo : null;
  const maxV = Math.max(lim * 1.12, ...r.months.map((m) => m.cumulative), lim2 ? lim2 * 1.05 : 0, 1000);
  const x = (i) => pad.l + (i * (W - pad.l - pad.r)) / 12;
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / maxV);
  const bw = ((W - pad.l - pad.r) / 12) * 0.64;
  const parts = [];
  const step = maxV > 300000 ? 100000 : maxV > 120000 ? 40000 : maxV > 60000 ? 20000 : 10000;
  for (let v = 0; v <= maxV; v += step) parts.push(`<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" class="grid-l"/><text x="${pad.l - 8}" y="${y(v) + 4}" class="ax" text-anchor="end">${v >= 1000 ? Math.round(v / 1000) + ' tys.' : v}</text>`);
  r.months.forEach((m, i) => {
    const cx = x(i) + ((W - pad.l - pad.r) / 12 - bw) / 2;
    const has = m.actual || m.projected;
    if (has && m.cumulative > 0) {
      const yy = y(m.cumulative); const hh = y(0) - yy;
      const over = lim && m.cumulative > lim;
      parts.push(`<rect x="${cx}" y="${yy}" width="${bw}" height="${Math.max(1, hh)}" rx="4" class="bar ${m.actual ? 'act' : 'proj'}${over ? ' over' : ''}"><title>${PA.MONTHS[i]}: ${fmt(m.cumulative)} zł narastająco (w miesiącu ${fmt(m.base)} zł)${m.actual ? '' : ' – prognoza'}</title></rect>`);
    }
    parts.push(`<text x="${x(i) + (W - pad.l - pad.r) / 24}" y="${H - 8}" class="ax" text-anchor="middle">${PA.MONTHS_SHORT[i]}</text>`);
  });
  if (lim) parts.push(`<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(lim)}" y2="${y(lim)}" class="thr"/><text x="${W - pad.r - 4}" y="${y(lim) - 6}" class="thr-t" text-anchor="end">próg ${fmt(lim)} zł</text>`);
  if (lim2) parts.push(`<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(lim2)}" y2="${y(lim2)}" class="thr thr2"/><text x="${W - pad.r - 4}" y="${y(lim2) - 6}" class="thr-t" text-anchor="end">${fmt(lim2)} zł (32%)</text>`);
  return h('div', { class: 'chart', html: `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${parts.join('')}</svg>` });
}

function pendingBanner() {
  const p = P();
  if (p.status !== 'pending' && p.status !== 'unknown') return null;
  return h('div', { class: 'card note-card' }, iconEl('info', 18), h('div', { style: { flex: 1 } }, h('b', null, `Przepisy na ${p.year} r.: ${p.statusLabel}`), h('div', { class: 'muted small' }, (p.notes || []).slice(0, 2).join(' '))), h('button', { class: 'btn sm', onclick: () => go('params') }, 'Parametry'));
}
function remoteBanner() {
  if (!state.remote || !Object.values(state.remote.diffs || {}).some((d) => d.length)) return null;
  const n = Object.values(state.remote.diffs).reduce((a, d) => a + d.length, 0);
  return h('div', { class: 'card connect-banner' }, iconEl('globe', 20), h('div', { style: { flex: 1 } }, h('b', null, 'Dostępne nowe parametry podatkowe'), h('div', { class: 'muted small' }, `Plik parametrów projektu zawiera ${n} ${T.plural(n, 'zmianę', 'zmiany', 'zmian')}${state.remote.data.message ? ' – ' + state.remote.data.message : ''}.`)), h('button', { class: 'btn primary', onclick: () => go('params') }, 'Przejrzyj'));
}

// ───────────────────────── PRYWATNOŚĆ ─────────────────────────
function privacyCard() {
  return h('div', { class: 'card privacy-card' },
    h('div', { class: 'card-title' }, iconEl('lock', 16), 'Twoje dane zostają na tym urządzeniu'),
    h('ul', { class: 'checks' },
      h('li', null, iconEl('check', 14), 'Zdjęcia, skany i PDF-y odczytuje lokalny OCR – dokumenty nigdy nie trafiają do internetu.'),
      h('li', null, iconEl('check', 14), 'Wszystkie obliczenia podatku i składek wykonuje aplikacja, bez połączenia z siecią.'),
      h('li', null, iconEl('check', 14), 'Sprawdzanie aktualnych progów to tylko pobranie publicznego pliku lub pytanie o przepisy – bez Twoich danych.'),
      h('li', null, iconEl('check', 14), 'Opcjonalny odczyt z pomocą AI dostaje tekst bez nazwisk, PESEL, NIP, numerów kont, adresów i nazw płatników; strażnik blokuje każdą wysyłkę z danymi osobowymi.')),
    h('button', { class: 'btn sm', onclick: () => go('privacy') }, iconEl('eye', 14), 'Zobacz, co zostało wysłane'));
}

VIEWS.privacy = function viewPrivacy() {
  const test = h('textarea', { class: 'input full', rows: 4, placeholder: 'Wklej dowolny tekst, aby sprawdzić, czy strażnik wykryje w nim Twoje dane osobowe…' });
  const out = h('div', { style: { marginTop: '8px' } });
  const names = { params: 'weryfikacja parametrów', payslip: 'odczyt dokumentu' };
  return h('div', null,
    toolbar('Prywatność'),
    h('div', { class: 'page' },
      h('div', { class: 'grid grid-2' }, privacyCard(),
        h('div', { class: 'card' }, h('div', { class: 'card-title' }, iconEl('shield', 16), 'Co i dokąd jest wysyłane'),
          h('ol', { class: 'steps-list' },
            h('li', null, h('b', null, 'Plik parametrów. '), `Aplikacja pobiera publiczny plik ${state.info.paramsUrl} (żądanie GET, nic nie wysyła).`),
            h('li', null, h('b', null, 'Weryfikacja przepisów z Claude. '), 'Pytanie zawiera rok podatkowy i obecne stawki – zero danych o Tobie.'),
            h('li', null, h('b', null, 'Odczyt z pomocą AI (opcjonalnie). '), 'Tylko tekst dokumentu po usunięciu danych osobowych i nazw płatników; kwoty zostają.'),
            h('li', null, h('b', null, 'Strażnik. '), isMobile() ? 'Każde zapytanie jest sprawdzane przed wysłaniem; wykrycie danych = blokada.' : 'Każde zapytanie sprawdza proces główny aplikacji; okno aplikacji nie ma dostępu do internetu.'),
            h('li', null, h('b', null, 'Pełna lokalność. '), 'W Ustawieniach → AI możesz wybrać lokalny model (Ollama) albo tryb bez AI.')))),
      h('div', { class: 'card' }, h('div', { class: 'card-title' }, iconEl('search', 16), 'Sprawdź tekst strażnikiem'), test,
        h('div', { style: { display: 'flex', gap: '8px', marginTop: '8px', alignItems: 'center' } }, h('button', { class: 'btn', onclick: async () => { const l = await api.privacyCheck(test.value); out.replaceChildren(l.length ? h('div', { class: 'status-line bad' }, iconEl('warn', 14), 'Wykryto: ' + l.map((x) => `${x.kind} (${x.sample})`).join(', ')) : h('div', { class: 'status-line ok' }, iconEl('checkCircle', 14), 'Brak danych osobowych.')); } }, iconEl('shield', 14), 'Sprawdź')), out),
      h('div', { class: 'card' }, h('div', { class: 'card-title' }, iconEl('list', 16), `Dziennik wysyłek do AI (${state.outbox.length})`, h('div', { class: 'spacer' }), h('button', { class: 'btn plain sm', onclick: async () => { await loadState(); rerender(); } }, iconEl('refresh', 12), 'Odśwież')),
        state.outbox.length ? h('table', { class: 'tbl' },
          h('thead', null, h('tr', null, h('th', null, 'Kiedy'), h('th', null, 'Zadanie'), h('th', null, 'Dokąd'), h('th', null, 'Znaków'), h('th', null, ''))),
          h('tbody', null, state.outbox.slice(0, 40).map((o) => h('tr', null,
            h('td', null, fmtDateTime(o.at)), h('td', null, names[o.task] || o.task),
            h('td', null, o.local ? h('span', { class: 'chip green' }, 'lokalnie') : o.provider, o.webSearch ? h('span', { class: 'chip teal' }, 'internet') : null), h('td', null, String(o.chars)),
            h('td', null, h('button', { class: 'btn plain sm', onclick: () => sheet({ title: 'Wysłana treść', subtitle: fmtDateTime(o.at), wide: true, body: h('pre', { class: 'mono-sm prewrap' }, o.preview) }) }, iconEl('eye', 12), 'Podgląd')))))) : h('p', { class: 'muted small' }, 'Nic jeszcze nie zostało wysłane.'))));
};

// ───────────────────────── USTAWIENIA ─────────────────────────
VIEWS.settings = function viewSettings() {
  const tabs = [{ value: 'profile', label: 'Profil i ulgi', icon: 'person' }, { value: 'ai', label: 'AI', icon: 'cpu' }, { value: 'general', label: 'Wygląd i dane', icon: 'paint' }];
  const body = { profile: settingsProfile, ai: settingsAi, general: settingsGeneral }[state.settingsTab]();
  return h('div', null, toolbar('Ustawienia'), h('div', { class: 'page' }, h('div', { class: 'settings-tabs' }, segmented(tabs, state.settingsTab, (v) => { state.settingsTab = v; render(); })), body));
};

function textInput(value, onSave, attrs = {}) {
  return h('input', { class: 'input', style: { width: attrs.width || '300px' }, value: value == null ? '' : value, placeholder: attrs.placeholder || '', type: attrs.type || 'text', inputmode: attrs.inputmode, onchange: (e) => onSave(e.target.value.trim()) });
}
function numInput(value, onSave, attrs = {}) {
  return h('input', { class: 'input num', style: { width: attrs.width || '140px' }, value: value == null || value === '' ? '' : String(value).replace('.', ','), placeholder: attrs.placeholder || '0,00', inputmode: 'decimal', onchange: (e) => onSave(parseNum(e.target.value)) });
}
function parseNum(s) {
  const t = String(s == null ? '' : s).trim();
  if (!t) return null;
  const n = PS.parseAmount(/[,.]\d{1,2}$/.test(t) ? t : t.replace(/[  ]/g, '') + ',00');
  return n == null ? null : n;
}

function settingsProfile() {
  const p = state.profile;
  const sv = (k) => (v) => saveProfile({ [k]: v }).then(rerender);
  const youth = p.birthDate ? TX.youthUntilMonth(p.birthDate, state.year) : null;
  return h('div', null,
    group('Podatnik', [
      row('Imię', textInput(p.firstName, sv('firstName'), { width: '200px' }), { icon: 'person', color: 'var(--accent)' }),
      row('Nazwisko', textInput(p.lastName, sv('lastName'), { width: '220px' }), { icon: 'person', color: 'var(--indigo)' }),
      row('PESEL', textInput(p.pesel, sv('pesel'), { width: '160px', inputmode: 'numeric' }), { icon: 'lock', color: 'var(--text-3)', hint: 'Opcjonalnie – tylko po to, by strażnik nie przepuścił go do AI.' }),
      row('Data urodzenia', textInput(p.birthDate, sv('birthDate'), { width: '160px', type: 'date' }), { icon: 'calendar', color: 'var(--orange)', hint: 'Potrzebna do ulgi dla młodych (do 26. urodzin).' }),
      row('Adres', textInput(p.address, sv('address'), { width: '300px' }), { icon: 'home', color: 'var(--teal)', hint: 'Opcjonalnie – strażnik usuwa go z tekstu dla AI.' })
    ], 'Dane podatnika zostają na tym urządzeniu. Służą do anonimizacji tekstu przed ewentualnym użyciem AI.'),
    group('Zwolnienia PIT-0 (limit 85 528 zł przychodu rocznie łącznie)', [
      row('Ulga dla młodych (do 26 lat)', toggle(p.exemptYouth, sv('exemptYouth')), { icon: 'sparkles', color: 'var(--green)', hint: youth == null ? 'Podaj datę urodzenia.' : youth === 13 ? `Przysługuje przez cały ${state.year} r.` : youth === 0 ? `W ${state.year} r. już nie przysługuje.` : `Przysługuje do ${PA.MONTHS_GEN[youth - 1]} ${state.year} r. (miesiąc 26. urodzin).` }),
      row('Ulga dla pracujących seniorów', toggle(p.exemptSenior, sv('exemptSenior')), { icon: 'person', color: 'var(--purple)' }),
      row('Ulga dla rodzin 4+', toggle(p.exemptFamily4, sv('exemptFamily4')), { icon: 'people', color: 'var(--pink)' }),
      row('Ulga na powrót', toggle(p.exemptReturn, sv('exemptReturn')), { icon: 'globe', color: 'var(--teal)' })
    ], 'Zwolnienie obejmuje przychody z umowy o pracę i umowy zlecenia. Płatnik stosuje je, jeśli zaznaczysz to w ustawieniach umowy.'),
    group('Sposób rozliczenia', [
      row('Jestem w związku małżeńskim', toggle(p.married, (v) => saveProfile({ married: v, joint: v ? p.joint : false }).then(rerender)), { icon: 'people', color: 'var(--accent)' }),
      p.married ? row('Rozliczenie wspólne z małżonkiem', toggle(p.joint, (v) => saveProfile({ joint: v, singleParent: false }).then(rerender)), { icon: 'scale', color: 'var(--indigo)' }) : null,
      p.married && p.joint ? row('Podstawa opodatkowania małżonka', numInput(p.spouseBase, sv('spouseBase')), { icon: 'coins', color: 'var(--orange)', hint: 'Dochód małżonka po odliczeniu składek (z jego PIT-11).' }) : null,
      p.married && p.joint ? row('Zaliczki pobrane od małżonka', numInput(p.spouseAdvances, sv('spouseAdvances')), { icon: 'receipt', color: 'var(--green)' }) : null,
      !p.married || !p.joint ? row('Samotnie wychowuję dziecko', toggle(p.singleParent, sv('singleParent')), { icon: 'person', color: 'var(--pink)' }) : null,
      row('Liczba dzieci (ulga prorodzinna)', numInput(p.children, (v) => sv('children')(Math.max(0, Math.floor(v || 0))), { width: '80px', placeholder: '0' }), { icon: 'people', color: 'var(--teal)', hint: 'Ulga liczona za cały rok. Przy jednym dziecku obowiązuje limit dochodu.' }),
      Number(p.children) > 0 ? row('Ulgę na dzieci odliczam', segmented([{ value: 'full', label: 'w całości' }, { value: 'half', label: 'po połowie z drugim rodzicem' }], p.childShare || 'full', sv('childShare')), { icon: 'scale', color: 'var(--purple)' }) : null
    ].filter(Boolean)),
    group('Inne odliczenia (roczne)', [
      row('Od dochodu', numInput(p.deductIncome, sv('deductIncome')), { icon: 'coins', color: 'var(--green)', hint: 'IKZE, darowizny, ulga internetowa, rehabilitacyjna, termomodernizacyjna…' }),
      row('Od podatku', numInput(p.deductTax, sv('deductTax')), { icon: 'receipt', color: 'var(--orange)', hint: 'Inne ulgi odliczane od podatku (bez ulgi na dzieci – wpisz ją wyżej).' })
    ]));
}

function accountCard() {
  const C = state.claude;
  const st = C.status;
  const wrap = h('div', { class: 'account' });
  if (!st) { wrap.append(h('div', { class: 'acc-row' }, spinner(18), h('span', { class: 'muted' }, 'Sprawdzam połączenie z kontem Claude…'))); return wrap; }
  const logo = (cls) => h('div', { class: 'acc-logo ' + (cls || ''), html: icon(st.loggedIn ? 'checkCircle' : 'person', 24) });
  if (st.loggedIn) {
    wrap.append(h('div', { class: 'acc-row' }, logo('ok'),
      h('div', { style: { flex: 1 } }, h('div', { class: 'acc-title' }, 'Połączono z kontem Claude'), h('div', { class: 'muted small' }, [st.email, st.plan ? `plan ${st.plan}` : null].filter(Boolean).join(' · ') || 'Aplikacja korzysta z Twojego planu Claude.')),
      h('button', { class: 'btn', onclick: (e) => busy(e.currentTarget, async () => { try { toast(await api.testAi(), 'success', 5000); } catch (er) { errToast(er); } }, 'Testuję…') }, iconEl('bolt', 14), 'Testuj'),
      h('button', { class: 'btn danger', onclick: async () => { try { C.status = await api.claudeLogout(); render(); } catch (er) { errToast(er); } } }, 'Wyloguj')));
    return wrap;
  }
  if (!st.installed) {
    wrap.append(h('div', { class: 'acc-row' }, logo(),
      h('div', { style: { flex: 1 } }, h('div', { class: 'acc-title' }, 'Połącz aplikację ze swoim kontem Claude'), h('div', { class: 'muted small' }, 'Jednorazowo zainstaluję oficjalny program Claude Code od Anthropic (ok. 1 minuty), a potem otworzę stronę logowania Claude.')),
      h('button', { class: 'btn primary lg', disabled: C.installing || null, onclick: installAndLogin }, C.installing ? spinner(14) : iconEl('upload', 15), C.installing ? 'Instaluję…' : 'Zainstaluj i połącz')));
    if (C.installing || C.log) wrap.append(h('pre', { class: 'acc-log' }, (C.log || '').split('\n').slice(-6).join('\n')));
    return wrap;
  }
  const L = C.login;
  if (!L) {
    wrap.append(h('div', { class: 'acc-row' }, logo(),
      h('div', { style: { flex: 1 } }, h('div', { class: 'acc-title' }, 'Zaloguj się swoim kontem Claude'), h('div', { class: 'muted small' }, 'Otworzy się strona logowania Claude w przeglądarce – zaloguj się tak samo jak na claude.ai.')),
      h('button', { class: 'btn primary lg', onclick: startLogin }, iconEl('key', 15), 'Zaloguj się')));
    return wrap;
  }
  const code = h('input', { class: 'input', style: { flex: 1 }, placeholder: 'Wklej kod ze strony logowania (jeśli się pojawił)' });
  wrap.append(
    h('div', { class: 'acc-row' }, h('div', { class: 'acc-logo' }, spinner(20)),
      h('div', { style: { flex: 1 } }, h('div', { class: 'acc-title' }, 'Czekam na zalogowanie w przeglądarce…'), h('div', { class: 'muted small' }, 'Po zalogowaniu na stronie Claude aplikacja połączy się sama.')),
      h('button', { class: 'btn', onclick: async () => { await api.claudeCancel(); C.login = null; render(); } }, 'Anuluj')),
    h('div', { class: 'acc-sub' },
      L.url ? h('button', { class: 'btn plain sm', onclick: () => api.openExternal(L.url) }, iconEl('globe', 12), 'Przeglądarka się nie otworzyła? Otwórz stronę logowania') : null,
      h('div', { style: { display: 'flex', gap: '8px', marginTop: '8px' } }, code,
        h('button', { class: 'btn primary', onclick: async () => { if (!code.value.trim()) return; try { await api.claudeCode(code.value); toast('Przekazano kod – trwa łączenie…', 'info', 3000); } catch (er) { errToast(er); } } }, 'Zatwierdź kod'))));
  return wrap;
}
async function refreshClaude() {
  try { state.claude.status = await api.claudeStatus(); } catch (e) { state.claude.status = { installed: false, loggedIn: false }; }
  if (state.view === 'settings') render();
}
async function installAndLogin() {
  const C = state.claude;
  C.installing = true; C.log = ''; render();
  try { C.status = await api.claudeInstall(); C.installing = false; render(); if (C.status.installed && !C.status.loggedIn) await startLogin(); } catch (e) { C.installing = false; errToast(e); render(); }
}
async function startLogin() {
  const C = state.claude;
  try { C.login = { stage: 'start' }; render(); await api.claudeLogin(); await loadState(); } catch (e) { C.login = null; errToast(e); render(); }
}

function aiProvider() { return isMobile() && state.settings.ai.provider === 'claude-code' ? 'api' : state.settings.ai.provider; }
function aiReady() {
  const p = aiProvider();
  if (p === 'offline') return false;
  if (p === 'api') return state.hasApiKey;
  if (p === 'claude-code') return !state.claude.status || state.claude.status.loggedIn;
  return true;
}

function settingsAi() {
  const s = state.settings;
  const status = h('div', { class: 'status-line' });
  const testBtn = h('button', { class: 'btn' }, iconEl('bolt', 14), 'Testuj połączenie');
  testBtn.addEventListener('click', () => busy(testBtn, async () => {
    status.className = 'status-line'; status.replaceChildren(spinner(12), ' Łączę…');
    try { const r = await api.testAi(); status.className = 'status-line ok'; status.replaceChildren(iconEl('checkCircle', 14), r); } catch (e) { status.className = 'status-line bad'; status.replaceChildren(iconEl('warn', 14), e.message); }
  }, 'Testuję…'));
  const keyInput = h('input', { class: 'input', type: 'password', style: { width: '280px' }, placeholder: state.hasApiKey ? '•••••••• (zapisany)' : 'sk-ant-…' });
  const providers = [!isMobile() ? { value: 'claude-code', label: 'Konto Claude' } : null, { value: 'api', label: 'Klucz API' }, { value: 'ollama', label: 'Lokalny model' }, { value: 'offline', label: 'Bez AI' }].filter(Boolean);
  const p = aiProvider();
  const hint = {
    'claude-code': 'Oficjalny program Claude Code na tym komputerze, zalogowany Twoim kontem Claude. Służy do sprawdzania przepisów w internecie i (opcjonalnie) do poprawy odczytu dokumentów bez danych osobowych.',
    api: 'Klucz z platform.claude.com, rozliczany za zużycie. Do Claude trafiają tylko pytania o przepisy i zanonimizowany tekst dokumentów.',
    ollama: 'Model AI na tym komputerze (Ollama) – nic nie opuszcza urządzenia. Nie przeszukuje internetu, więc parametry aktualizuj z pliku projektu.',
    offline: 'Obliczenia działają bez AI. Parametry możesz nadal aktualizować z pliku projektu.'
  }[p];
  return h('div', null,
    group('Silnik AI', [row('Silnik', segmented(providers, p, async (v) => { await saveSettings({ ai: { provider: v } }, true); if (v === 'claude-code') refreshClaude(); render(); }), { icon: 'cpu', color: 'var(--accent)' })], hint),
    p === 'claude-code' ? h('div', null,
      h('div', { class: 'group' }, h('h3', { class: 'group-title' }, 'Konto Claude'), h('div', { class: 'group-body' }, accountCard()),
        h('p', { class: 'group-footer' }, 'Logujesz się na oficjalnej stronie Claude – aplikacja nie widzi Twojego hasła. Claude Code działa bez dostępu do plików, tylko z wyszukiwaniem w internecie.')),
      group('Model', [
        row('Model Claude', select([{ value: 'sonnet', label: 'Sonnet (zalecany)' }, { value: 'opus', label: 'Opus (najdokładniejszy)' }, { value: 'haiku', label: 'Haiku (najszybszy)' }], s.ai.model, (v) => saveSettings({ ai: { model: v } })), { icon: 'sparkles', color: 'var(--purple)' }),
        row('Program Claude Code', h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, state.claudePath ? h('span', { class: 'path' }, state.claudePath) : h('span', { class: 'muted small' }, 'nie znaleziono'), h('button', { class: 'btn sm', onclick: async () => { try { const r = await api.browseClaude(); if (r) { await loadState(); refreshClaude(); } } catch (e) { errToast(e); } } }, 'Wskaż…')), { icon: 'folder', color: 'var(--orange)' })
      ])) : null,
    p === 'api' ? group('Klucz API', [
      row('Klucz', h('div', { style: { display: 'flex', gap: '6px' } }, keyInput, h('button', { class: 'btn', onclick: async () => { try { state.hasApiKey = await api.setApiKey(keyInput.value); keyInput.value = ''; toast(state.hasApiKey ? 'Zapisano klucz' : 'Usunięto klucz', 'success'); render(); } catch (e) { errToast(e); } } }, 'Zapisz')), { icon: 'key', color: 'var(--green)' }),
      row('Model', select([{ value: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (zalecany)' }, { value: 'claude-opus-5-5', label: 'Claude Opus 5.5' }, { value: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' }], s.ai.apiModel, (v) => saveSettings({ ai: { apiModel: v } })), { icon: 'sparkles', color: 'var(--purple)' }),
      row('Pobierz klucz', h('button', { class: 'btn sm', onclick: () => api.openExternal('https://platform.claude.com/settings/keys') }, 'platform.claude.com'), { icon: 'globe', color: 'var(--teal)' })
    ], isMobile() ? 'Klucz jest przechowywany w prywatnej pamięci aplikacji.' : 'Klucz jest zaszyfrowany systemowym magazynem haseł.') : null,
    p === 'ollama' ? group('Lokalny model (Ollama)', [
      row('Adres', textInput(s.ai.ollamaUrl, (v) => saveSettings({ ai: { ollamaUrl: v } }), { width: '240px' }), { icon: 'globe', color: 'var(--teal)', hint: 'Tylko adres 127.0.0.1/localhost jest traktowany jako lokalny.' }),
      row('Model', textInput(s.ai.ollamaModel, (v) => saveSettings({ ai: { ollamaModel: v } }), { width: '200px' }), { icon: 'cpu', color: 'var(--purple)' })
    ]) : null,
    p !== 'offline' && p !== 'ollama' ? group('Internet', [
      row('Wyszukiwanie w sieci przy sprawdzaniu przepisów', toggle(s.ai.useWebSearch, (v) => saveSettings({ ai: { useWebSearch: v } }, true)), { icon: 'globe', color: 'var(--teal)', hint: 'Claude sprawdza aktualne progi, stawki i stan prac nad ustawami (bez Twoich danych).' })
    ]) : null,
    group('Aktualizacja parametrów', [
      row('Sprawdzaj plik parametrów przy starcie (raz dziennie)', toggle(s.params.autoCheck, (v) => saveSettings({ params: { autoCheck: v } }, true)), { icon: 'refresh', color: 'var(--green)', hint: 'Publiczny plik w repozytorium projektu – bez wysyłania danych.' })
    ]),
    p !== 'offline' ? h('div', { class: 'group', style: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' } }, testBtn, status) : null);
}

function settingsGeneral() {
  const s = state.settings;
  return h('div', null,
    group('Wygląd', [row('Motyw', segmented([{ value: 'system', label: 'Systemowy' }, { value: 'light', label: 'Jasny' }, { value: 'dark', label: 'Ciemny' }], s.ui.theme, (v) => { saveSettings({ ui: { theme: v } }, true); applyTheme(v); }), { icon: 'paint', color: 'var(--pink)' })]),
    group('Dane', [
      row('Folder danych', h('span', { class: 'path', style: { maxWidth: '380px' } }, state.info.dataDir), { icon: 'folder', color: 'var(--orange)', hint: state.info.portable ? 'Wersja przenośna – dane leżą obok pliku .exe.' : 'Kopia tego folderu = kopia wszystkich danych.' }),
      row('Kopia zapasowa', h('div', { style: { display: 'flex', gap: '8px' } }, h('button', { class: 'btn sm', onclick: exportBackup }, iconEl('download', 13), 'Zapisz kopię'), h('button', { class: 'btn sm', onclick: importBackup }, iconEl('upload', 13), 'Wczytaj kopię')), { icon: 'doc', color: 'var(--accent)', hint: 'Plik JSON z umowami, miesiącami, profilem i parametrami (bez skanów).' }),
      row('Usuń wszystkie dane', h('button', { class: 'btn danger sm', onclick: confirmReset }, iconEl('trash', 13), 'Usuń…'), { icon: 'trash', color: 'var(--red)' }),
      row('Wersja', h('span', { class: 'muted' }, state.info.version), { icon: 'info', color: 'var(--text-3)' })
    ]));
}

function b64utf8(s) { return btoa(unescape(encodeURIComponent(s))); }
async function exportBackup() {
  const payload = { app: 'asystent-pit', exportedAt: todayIso(), profile: state.profile, years: state.years, paramOverrides: state.paramOverrides, paramLog: state.paramLog };
  try { const r = await api.saveFile({ name: `asystent-pit-kopia-${new Date().toISOString().slice(0, 10)}.json`, base64: b64utf8(JSON.stringify(payload, null, 1)) }); if (r) toast('Zapisano kopię danych', 'success'); } catch (e) { errToast(e); }
}
async function importBackup() {
  try {
    const txt = await api.openFile();
    if (!txt) return;
    const j = JSON.parse(txt);
    if (j.app !== 'asystent-pit') throw new Error('To nie jest kopia danych Asystenta PIT.');
    if (j.profile) state.profile = await api.setData('profile', j.profile);
    if (j.years) state.years = await api.setData('years', j.years);
    if (j.paramOverrides) state.paramOverrides = await api.setData('paramOverrides', j.paramOverrides);
    toast('Wczytano kopię danych', 'success'); render();
  } catch (e) { errToast(e); }
}
function confirmReset() {
  sheet({ title: 'Usunąć wszystkie dane?', subtitle: 'Umowy, miesiące, profil, skany i zaakceptowane parametry zostaną usunięte z tego urządzenia.', body: h('p', { class: 'muted small' }, 'Tej operacji nie można cofnąć. Ustawienia AI zostaną zachowane.'),
    actions: [{ label: 'Anuluj' }, { label: 'Usuń wszystko', kind: 'danger', onClick: async () => { try { const r = await api.resetData(); Object.assign(state, { profile: r.profile, years: r.years, paramOverrides: r.paramOverrides, paramLog: r.paramLog, knownNames: r.knownNames }); toast('Usunięto dane', 'success'); go('dashboard'); } catch (e) { errToast(e); } } }] });
}
function applyTheme(v) { document.documentElement.dataset.theme = v === 'system' ? '' : v; }
