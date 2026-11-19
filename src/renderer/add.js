'use strict';
/* global state, VIEWS, h, iconEl, icon, toast, sheet, select, segmented, spinner, busy, toolbar, render, rerender, go, errToast, uid, fmt, zl, clone,
   T, PA, TX, PS, PRIV, PR, OCR, yearData, saveYear, saveProfile, P, isMobile, parseNum, aiReady, jobLabel, stepCard */
// Dodawanie dokumentów płacowych: wybór plików → lokalny OCR → sprawdzenie odczytu → zapis miesięcy.

const fileInput = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, style: { display: 'none' } });
const cameraInput = h('input', { type: 'file', accept: 'image/*', capture: 'environment', style: { display: 'none' } });
document.body.append(fileInput, cameraInput);
fileInput.addEventListener('change', () => { addFiles([...fileInput.files]); fileInput.value = ''; });
cameraInput.addEventListener('change', () => { addFiles([...cameraInput.files]); cameraInput.value = ''; });

function newAdd() { return { pages: [], stage: 'pick', progress: null, drafts: [] }; }

function dropzone(compact) {
  const dz = h('div', { class: 'dropzone' + (compact ? ' compact' : ''), onclick: () => fileInput.click() },
    h('div', { class: 'dz-ic', html: icon('scan', 30) }),
    h('h2', null, compact ? 'Dodaj kolejne dokumenty' : 'Upuść tutaj paski wynagrodzeń, listy płac lub rachunki'),
    h('p', { class: 'muted' }, 'Zdjęcia (JPG, PNG), skany lub PDF – także kilka miesięcy naraz. Odczyt odbywa się na tym urządzeniu.'),
    h('div', { class: 'dz-actions' },
      h('button', { class: 'btn primary', onclick: (e) => { e.stopPropagation(); fileInput.click(); } }, iconEl('upload', 15), 'Wybierz pliki'),
      isMobile() ? h('button', { class: 'btn', onclick: (e) => { e.stopPropagation(); cameraInput.click(); } }, iconEl('camera', 15), 'Zrób zdjęcie') : null));
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('over'));
  dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('over'); addFiles([...e.dataTransfer.files]); });
  return dz;
}

async function addFiles(files) {
  if (!files.length) return;
  if (!state.add || state.add.stage !== 'pick') state.add = newAdd();
  state.view = 'add';
  state.add.loading = true; render();
  for (const f of files) {
    try {
      const pages = await OCR.fileToPages(f);
      pages.forEach((c, i) => state.add.pages.push({ canvas: c, name: pages.length > 1 ? `${f.name} – str. ${i + 1}` : f.name, thumb: OCR.toJpeg(c, 360, 0.8) }));
    } catch (e) { errToast(e); }
  }
  state.add.loading = false;
  render();
}

// pliki testowe (tryb zrzutów ekranu)
async function loadTestFiles() {
  const files = (window.__testFiles || []).map((f) => {
    const bin = atob(f.b64); const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new File([u8], f.name, { type: /\.pdf$/i.test(f.name) ? 'application/pdf' : 'image/' + (/\.png$/i.test(f.name) ? 'png' : 'jpeg') });
  });
  await addFiles(files);
  return files.length;
}

VIEWS.add = function viewAdd() {
  if (!state.add) state.add = newAdd();
  const A = state.add;
  if (A.stage === 'review') return viewReview();
  const thumbs = A.pages.length ? h('div', { class: 'thumbs' },
    A.pages.map((p, i) => h('div', { class: 'thumb' }, h('img', { src: p.thumb, alt: p.name }), h('span', { class: 'pg' }, String(i + 1)),
      A.stage === 'pick' ? h('button', { class: 'rm', title: 'Usuń', onclick: () => { A.pages.splice(i, 1); render(); }, html: icon('x', 12) }) : null)),
    A.stage === 'pick' ? h('div', { class: 'thumb add', onclick: () => fileInput.click() }, iconEl('plus', 22), h('span', { class: 'small muted' }, 'Dodaj stronę')) : null) : null;
  const ocrBox = A.stage === 'ocr' ? h('div', { class: 'card analyzing' },
    h('div', { class: 'acc-row' }, spinner(20), h('div', { style: { flex: 1 } },
      h('div', { class: 'strong' }, A.progress ? `Odczytuję stronę ${A.progress.page} z ${A.progress.total}…` : 'Przygotowuję lokalny OCR…'),
      h('div', { class: 'muted small' }, 'Rozpoznawanie tekstu (język polski) działa na tym urządzeniu – dokumenty nie są nigdzie wysyłane.'),
      h('div', { class: 'progress', style: { marginTop: '8px' } }, h('div', { id: 'ocr-bar', style: { width: `${Math.round((A.progress ? (A.progress.page - 1 + (A.progress.pct || 0)) / A.progress.total : 0) * 100)}%` } }))))) : null;
  return h('div', null,
    toolbar('Dodaj dokumenty', A.pages.length && A.stage === 'pick' ? h('button', { class: 'btn', onclick: () => { state.add = newAdd(); render(); } }, 'Wyczyść') : null),
    h('div', { class: 'page' },
      A.pages.length ? null : dropzone(false),
      A.loading ? h('div', { class: 'muted', style: { margin: '12px 0' } }, spinner(14), ' Wczytuję pliki…') : null,
      thumbs, ocrBox,
      A.pages.length && A.stage === 'pick' ? h('div', { class: 'action-bar' },
        h('div', { class: 'muted small', style: { flex: 1 } }, iconEl('lock', 13), ` ${A.pages.length} ${T.plural(A.pages.length, 'strona', 'strony', 'stron')} · odczyt lokalny, bez internetu`),
        h('button', { class: 'btn primary lg', onclick: runOcr }, iconEl('scan', 16), 'Odczytaj dokumenty')) : null,
      A.pages.length ? null : h('div', { class: 'grid grid-3', style: { marginTop: '18px' } },
        stepCard('1', 'scan', 'Pasek, lista płac, rachunek', 'Umowa o pracę (także część etatu) i umowa zlecenia lub o dzieło. Jeden dokument = jeden miesiąc.'),
        stepCard('2', 'pen', 'Sprawdzasz kwoty', 'Aplikacja pokazuje odczytane kwoty i porównuje je z wyliczeniem – poprawiasz tylko to, co trzeba.'),
        stepCard('3', 'scale', 'Wynik roczny', 'Miesiące trafiają do właściwej umowy, a rozliczenie roczne przelicza się od razu.'))));
};

async function runOcr() {
  const A = state.add;
  A.stage = 'ocr'; A.progress = null; render();
  const texts = [];
  try {
    for (let i = 0; i < A.pages.length; i++) {
      A.progress = { page: i + 1, total: A.pages.length, pct: 0 }; render();
      const r = await OCR.recognize(A.pages[i].canvas, (p) => {
        A.progress.pct = p;
        const bar = document.getElementById('ocr-bar');
        if (bar) bar.style.width = `${Math.round(((i + p) / A.pages.length) * 100)}%`;
      });
      texts.push(r.text);
    }
  } catch (e) { A.stage = 'pick'; errToast(new Error('OCR nie powiódł się: ' + (e.message || e))); render(); return; }
  A.texts = texts;
  A.drafts = PS.splitPages(texts).map(toDraft);
  A.stage = 'review';
  render();
}

// dopasowanie płatnika do istniejącej umowy
function nameWords(s) {
  return T.strip(String(s || '').toLowerCase()).replace(/sp\.?\s*z\s*o\.?\s*o\.?|s\.\s*a\.|sp\.\s*k\.|sp\.\s*j\.|spolka\s*(akcyjna|z\s*ograniczona\s*odpowiedzialnoscia|jawna|komandytowa)?/g, ' ').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length >= 3);
}
function matchJob(employer, kind, jobs) {
  const a = nameWords(employer);
  const type = kind === 'etat' ? 'etat' : kind ? 'zlecenie' : null;
  let best = null; let bs = 0;
  for (const j of jobs) {
    if (type && j.type !== type) continue;
    const b = nameWords(j.name);
    if (!a.length || !b.length) continue;
    const inter = a.filter((w) => b.includes(w)).length;
    const sc = inter / Math.min(a.length, b.length);
    if (sc > bs) { bs = sc; best = j; }
  }
  if (best && bs >= 0.6) return best.id;
  const same = jobs.filter((j) => !type || j.type === type);
  return !a.length && same.length === 1 ? same[0].id : null;
}

function toDraft(doc) {
  const p = doc.parsed;
  const nowY = new Date(state.info.today).getFullYear();
  const usePay = p.period.payMonth != null;
  const month = usePay ? p.period.payMonth : p.period.month;
  const year = (usePay ? p.period.payYear : p.period.year) || p.period.year || state.year || nowY;
  const d = {
    id: uid(), pages: doc.pages, text: doc.text, parsed: p, include: p.looksLikePayslip,
    kind: p.kind || 'etat', employer: p.employer || '', fte: p.fte || '1', person: p.person || '',
    month: month || null, year, monthMode: usePay ? 'pay' : 'period', fields: {}, ai: false
  };
  for (const k of FIELD_KEYS.map((f) => f[0])) if (p.fields[k] != null) d.fields[k] = p.fields[k];
  d.cum = {};
  for (const k of ['cumPrzychod', 'cumZaliczka', 'cumSpoleczne']) if (p.fields[k] != null) d.cum[k] = p.fields[k];
  d.jobId = matchJob(d.employer, d.kind, yearData(year).jobs) || 'new';
  return d;
}

const FIELD_KEYS = [
  ['brutto', 'Brutto (przychód)'], ['bezZus', 'W tym bez składek ZUS', 'chorobowe, zasiłki'], ['ppk', 'PPK pracodawcy', 'doliczane do przychodu'],
  ['emerytalna', 'Składka emerytalna'], ['rentowa', 'Składka rentowa'], ['chorobowa', 'Składka chorobowa'], ['spoleczne', 'Składki społeczne razem'],
  ['zdrowotna', 'Składka zdrowotna'], ['kup', 'Koszty uzyskania'], ['zaliczka', 'Zaliczka na podatek'], ['netto', 'Do wypłaty (netto)'], ['zwolniony', 'Przychód zwolniony (PIT-0)']
];

function draftJob(d) {
  if (d.jobId && d.jobId !== 'new') { const j = yearData(d.year).jobs.find((x) => x.id === d.jobId); if (j) return j; }
  return jobFromKind(d.kind, { name: d.employer, fte: d.fte });
}
function jobFromKind(kind, extra = {}) {
  const base = { id: 'draft', type: kind === 'etat' ? 'etat' : 'zlecenie', name: '', fte: '1' };
  if (kind === 'dzielo') Object.assign(base, { dzielo: true, zusSpoleczne: false, zdrowotna: false, chorobowa: false, pit2: 0 });
  return TX.normalizeJob({ ...base, ...extra });
}

function draftCalc(d) {
  const job = draftJob(d);
  const input = { month: d.month || 1 };
  for (const [k] of FIELD_KEYS) if (d.fields[k] != null) input[k] = d.fields[k];
  if (input.brutto == null) return null;
  // stan narastający u tego płatnika z miesięcy już zapisanych (progi, limit 30-krotności)
  const cum = { zusBase: 0, taxBase: 0, exempt: 0, kupAut: 0 };
  if (job.id !== 'draft') {
    const prev = yearData(d.year).months.filter((m) => m.jobId === job.id && m.month < (d.month || 1)).sort((a, b) => a.month - b.month);
    for (const m of prev) { const r = TX.computeMonth(job, m, cum, P(d.year), { profile: state.profile, year: d.year }); cum.zusBase += r.zusBase; cum.taxBase += r.podstawa; cum.exempt += r.exempt; cum.kupAut += r.kupAut; }
  }
  return TX.computeMonth(job, input, cum, P(d.year), { profile: state.profile, year: d.year });
}

function viewReview() {
  const A = state.add;
  const docs = A.drafts;
  const ok = docs.filter((d) => d.include);
  return h('div', null,
    toolbar('Sprawdź odczytane kwoty',
      h('button', { class: 'btn', onclick: () => { A.stage = 'pick'; render(); } }, iconEl('chevronL', 13), 'Wróć'),
      h('button', { class: 'btn primary', disabled: !ok.length || null, onclick: (e) => busy(e.currentTarget, saveDrafts, 'Zapisuję…') }, iconEl('check', 14), `Zapisz ${ok.length} ${T.plural(ok.length, 'dokument', 'dokumenty', 'dokumentów')}`)),
    h('div', { class: 'page' },
      h('p', { class: 'muted', style: { marginTop: 0 } }, `Rozpoznano ${docs.length} ${T.plural(docs.length, 'dokument', 'dokumenty', 'dokumentów')} na ${A.pages.length} ${T.plural(A.pages.length, 'stronie', 'stronach', 'stronach')}. Popraw błędy odczytu – pola puste aplikacja wyliczy sama według przepisów.`),
      docs.map((d, i) => draftCard(d, i))));
}

function draftCard(d, i) {
  const A = state.add;
  const calc = draftCalc(d);
  const jobs = yearData(d.year).jobs;
  const p = d.parsed;
  const thumbs = d.pages.map((pi) => h('img', { class: 'doc-thumb', src: A.pages[pi].thumb, title: A.pages[pi].name, onclick: () => sheet({ title: A.pages[pi].name, wide: true, body: h('img', { src: OCR.toJpeg(A.pages[pi].canvas, 1600, 0.85), style: { width: '100%' } }) }) }));
  const upd = (fn) => { fn(); rerender(); };
  const jobOpts = [{ value: 'new', label: `+ nowa umowa${d.employer ? ': ' + d.employer.slice(0, 40) : ''}` }, ...jobs.map((j) => ({ value: j.id, label: `${jobLabel(j)} (${j.type === 'etat' ? 'etat' : j.dzielo ? 'dzieło' : 'zlecenie'})` }))];
  const fieldsGrid = h('div', { class: 'money-grid' }, FIELD_KEYS.map(([k, label, hint]) => {
    const v = d.fields[k];
    const exp = calc && calc.expected ? calc.expected[k] : null;
    const read = p.fields[k] != null;
    const mism = calc && calc.checks.find((c) => c.field === k);
    return h('div', { class: 'field' },
      h('label', null, label, read && !d.ai ? h('span', { class: 'chip ' + (p.derived[k] ? 'orange' : 'green') }, p.derived[k] ? 'wyliczone' : 'odczytane') : null, d.aiFields && d.aiFields.includes(k) ? h('span', { class: 'chip purple' }, 'AI') : null, mism ? h('span', { class: 'chip red', title: `wg przepisów: ${fmt(mism.calc)} zł` }, `≠ ${fmt(mism.calc)}`) : null),
      h('input', { class: 'input full num' + (mism ? ' bad' : ''), inputmode: 'decimal', value: v != null ? fmt(v).replace(/ /g, ' ') : '', placeholder: exp != null ? `auto: ${fmt(exp)}` : hint || '', onchange: (e) => upd(() => { const n = parseNum(e.target.value); if (n == null) delete d.fields[k]; else d.fields[k] = n; }) }));
  }));
  const consist = p.consistent;
  const monthOpts = [{ value: '', label: '— miesiąc —' }, ...PA.MONTHS.map((m, k) => ({ value: String(k + 1), label: m }))];
  const anonPreview = () => PRIV.pseudonymize(d.text, secretsForDraft(d)).text;
  return h('div', { class: 'card draft' + (d.include ? '' : ' off') },
    h('div', { class: 'draft-head' },
      h('div', { class: 'doc-thumbs' }, thumbs),
      h('div', { style: { flex: 1, minWidth: 0 } },
        h('div', { class: 'strong', style: { fontSize: '15px' } }, `Dokument ${i + 1}`, ' ', p.isPit11 ? h('span', { class: 'chip orange' }, 'PIT-11 – roczny') : null, !p.looksLikePayslip ? h('span', { class: 'chip orange' }, 'mało danych') : null, consist ? h('span', { class: 'chip ' + (consist.ok ? 'green' : 'red') }, consist.ok ? 'kwoty spójne' : `niespójność ${fmt(consist.diff)} zł`) : null),
        h('div', { class: 'draft-meta' },
          h('div', { class: 'field' }, h('label', null, 'Rodzaj umowy'), segmented([{ value: 'etat', label: 'Umowa o pracę' }, { value: 'zlecenie', label: 'Zlecenie' }, { value: 'dzielo', label: 'Dzieło' }], d.kind, (v) => upd(() => { d.kind = v; d.jobId = matchJob(d.employer, v, jobs) || 'new'; }))),
          d.kind === 'etat' ? h('div', { class: 'field' }, h('label', null, 'Wymiar etatu'), select(['1', '7/8', '4/5', '3/4', '2/3', '3/5', '1/2', '2/5', '1/3', '1/4', '1/5', '1/8'].map((x) => ({ value: x, label: x === '1' ? 'pełny etat' : x })), d.fte, (v) => upd(() => { d.fte = v; }))) : null,
          h('div', { class: 'field' }, h('label', null, 'Płatnik / umowa'), select(jobOpts, d.jobId, (v) => upd(() => { d.jobId = v; }), { style: { width: '260px' } })),
          d.jobId === 'new' ? h('div', { class: 'field' }, h('label', null, 'Nazwa płatnika'), h('input', { class: 'input', style: { width: '220px' }, value: d.employer, placeholder: 'np. nazwa firmy', onchange: (e) => upd(() => { d.employer = e.target.value.trim(); }) })) : null,
          h('div', { class: 'field' }, h('label', null, 'Miesiąc wypłaty'), h('div', { style: { display: 'flex', gap: '6px' } },
            select(monthOpts, d.month ? String(d.month) : '', (v) => upd(() => { d.month = v ? Number(v) : null; })),
            h('input', { class: 'input', style: { width: '76px' }, value: String(d.year), inputmode: 'numeric', onchange: (e) => upd(() => { const y = Number(e.target.value); if (y >= 2000 && y <= 2100) { d.year = y; d.jobId = matchJob(d.employer, d.kind, yearData(y).jobs) || 'new'; } }) })))),
        p.period.month && p.period.payMonth && p.period.month !== p.period.payMonth ? h('div', { class: 'muted xsmall', style: { marginTop: '4px' } }, iconEl('info', 12), ` Wynagrodzenie za ${PA.MONTHS[p.period.month - 1]} wypłacono w ${PA.MONTHS_LOC[p.period.payMonth - 1]} – do PIT liczy się miesiąc wypłaty.`) : null,
        !d.month ? h('div', { class: 'status-line bad', style: { marginTop: '6px' } }, iconEl('warn', 13), 'Nie rozpoznano miesiąca – wybierz go.') : null),
      h('label', { class: 'check', title: 'Uwzględnij ten dokument' }, h('input', { type: 'checkbox', checked: d.include, onchange: (e) => upd(() => { d.include = e.target.checked; }) }), 'uwzględnij')),
    fieldsGrid,
    d.cum && d.cum.cumPrzychod ? h('div', { class: 'calc-line muted small' }, iconEl('trend', 13), ` Narastająco od początku roku: przychód ${zl(d.cum.cumPrzychod)}${d.cum.cumZaliczka ? `, zaliczki ${zl(d.cum.cumZaliczka)}` : ''} – posłuży do oszacowania miesięcy bez pasków.`) : null,
    calc ? h('div', { class: 'calc-line muted small' }, iconEl('calc', 13), ` Wg przepisów ${d.year} r.: składki ${zl(calc.spoleczne)}, zdrowotna ${zl(calc.zdrowotna)}, koszty ${zl(calc.kup)}, podstawa ${zl(calc.podstawa)}, zaliczka ${zl(calc.expected.zaliczka)}${calc.kz ? ` (z kwotą zmniejszającą ${zl(calc.kz)})` : ''}, netto ${zl(calc.expected.netto)}.`) : h('div', { class: 'status-line bad' }, iconEl('warn', 13), 'Brak kwoty brutto – wpisz ją, aby policzyć resztę.'),
    h('div', { class: 'draft-foot' },
      h('details', { class: 'raw' }, h('summary', null, 'Tekst z OCR (zostaje na urządzeniu)'), h('pre', { class: 'mono-sm' }, d.text)),
      h('details', { class: 'raw' }, h('summary', null, 'Tekst, który zobaczyłoby AI (bez danych osobowych)'), h('pre', { class: 'mono-sm' }, anonPreview())),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn sm', disabled: !aiReady() || null, title: aiReady() ? '' : 'Połącz Claude w Ustawieniach → AI', onclick: (e) => busy(e.currentTarget, () => aiRead(d), 'Odczytuję z AI…') }, iconEl('sparkles', 13), 'Popraw odczyt z AI')));
}

function secretsForDraft(d) {
  const jobs = [];
  for (const y of Object.values(state.years)) jobs.push(...(y.jobs || []));
  if (d.employer) jobs.push({ name: d.employer });
  const extra = [];
  for (const n of [d.person, ...(state.knownNames || [])].filter(Boolean)) { extra.push({ value: n, ph: 'OSOBA' }); for (const t of n.split(/\s+/)) if (t.length >= 3) extra.push({ value: t, ph: 'OSOBA', kind: 'name' }); }
  return PRIV.secretsFrom({ profile: state.profile, jobs, extra });
}

async function aiRead(d) {
  try {
    const anon = PRIV.pseudonymize(d.text, secretsForDraft(d)).text;
    const leaks = PRIV.findLeaks(anon, secretsForDraft(d));
    if (leaks.length) throw new Error('W tekście zostały dane osobowe (' + leaks.map((l) => l.kind).join(', ') + ') – wysyłka wstrzymana.');
    if (d.person && !(state.knownNames || []).includes(d.person)) { state.knownNames = await api.setData('knownNames', [...(state.knownNames || []), d.person]); }
    const req = PR.readPayslip(anon);
    const r = await api.aiRun(req);
    const n = PR.normalizePayslip(PR.extractJson(r.text));
    d.ai = true;
    d.aiFields = [];
    for (const [k, v] of Object.entries(n.fields)) { if (d.fields[k] !== v) d.aiFields.push(k); d.fields[k] = v; }
    if (n.kind) d.kind = n.kind;
    const m = n.payMonth || n.month; const y = n.payYear || n.year;
    if (m) d.month = m;
    if (y) d.year = y;
    if (n.fte && d.kind === 'etat') d.fte = n.fte.replace(',', '.');
    d.jobId = d.jobId === 'new' ? (matchJob(d.employer, d.kind, yearData(d.year).jobs) || 'new') : d.jobId;
    toast(`AI uzupełniło ${d.aiFields.length} ${T.plural(d.aiFields.length, 'pole', 'pola', 'pól')}${n.notes ? ' – ' + n.notes : ''}`, 'success', 6000);
    rerender();
  } catch (e) { errToast(e); }
}

async function saveDrafts() {
  const A = state.add;
  const drafts = A.drafts.filter((d) => d.include);
  if (drafts.some((d) => !d.month)) { toast('Wybierz miesiąc w każdym dokumencie.', 'error'); return; }
  if (drafts.some((d) => d.fields.brutto == null)) { toast('Każdy dokument musi mieć kwotę brutto.', 'error'); return; }
  const touched = new Set();
  let added = 0; let dup = 0;
  for (const d of drafts) {
    const yd = clone(yearData(d.year));
    let job = d.jobId !== 'new' ? yd.jobs.find((j) => j.id === d.jobId) : null;
    if (!job) {
      job = { ...jobFromKind(d.kind, { name: d.employer || (d.kind === 'etat' ? 'Pracodawca' : 'Zleceniodawca'), fte: d.kind === 'etat' ? d.fte : '1' }), id: uid() };
      yd.jobs.push(job);
      for (const o of A.drafts) if (o !== d && o.jobId === 'new' && o.year === d.year && nameWords(o.employer).join(' ') === nameWords(d.employer).join(' ') && (o.kind === 'etat') === (d.kind === 'etat')) o.jobId = job.id;
    } else if (d.kind === 'etat' && d.fte && job.fte !== d.fte && d.parsed.fte) job.fte = d.fte;
    const isDup = yd.months.some((m) => m.jobId === job.id && m.month === d.month && Math.abs((m.brutto || 0) - d.fields.brutto) < 0.01);
    if (isDup) { dup++; continue; }
    const scans = [];
    for (const pi of d.pages) { try { scans.push(await api.saveScan(OCR.toJpeg(A.pages[pi].canvas, 1700, 0.82).split(',')[1])); } catch (_) { /* brak miejsca */ } }
    yd.months.push({ id: uid(), jobId: job.id, month: d.month, year: d.year, ...d.fields, ...(d.cum || {}), source: d.ai ? 'dokument + AI' : 'dokument', scans, ocrText: d.text, addedAt: new Date().toISOString() });
    state.years[d.year] = yd;
    touched.add(d.year);
    added++;
  }
  try { state.years = await api.setData('years', state.years); } catch (e) { errToast(e); return; }
  // imię i nazwisko z dokumentu – do strażnika prywatności
  const persons = [...new Set(drafts.map((d) => d.person).filter(Boolean))];
  if (persons.length) {
    const kn = [...new Set([...(state.knownNames || []), ...persons])];
    state.knownNames = await api.setData('knownNames', kn);
    if (!state.profile.firstName && !state.profile.lastName) {
      const parts = persons[0].split(' ');
      const looksSurnameFirst = /ski$|cki$|dzki$|ska$|cka$|wicz$|ak$|uk$|ek$/i.test(parts[0]) && parts.length === 2;
      await saveProfile(looksSurnameFirst ? { lastName: parts[0], firstName: parts[1] } : { firstName: parts[0], lastName: parts.slice(1).join(' ') });
    }
  }
  toast(`Zapisano ${added} ${T.plural(added, 'miesiąc', 'miesiące', 'miesięcy')}${dup ? `, pominięto ${dup} ${T.plural(dup, 'duplikat', 'duplikaty', 'duplikatów')}` : ''}`, 'success');
  const ys = [...touched];
  state.add = newAdd();
  go('dashboard', ys.length === 1 ? { year: ys[0] } : {});
}
