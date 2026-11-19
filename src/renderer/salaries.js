'use strict';
/* global state, VIEWS, h, iconEl, icon, toast, sheet, select, segmented, toggle, busy, toolbar, render, rerender, go, errToast, uid, fmt, zl, clone,
   T, PA, TX, yearData, saveYear, P, result, yearPicker, jobLabel, jobKind, parseNum, dropzone */
// Wynagrodzenia: umowy (płatnicy), miesiące z dokumentów i ręczne, prognoza do końca roku.

VIEWS.months = function viewMonths() {
  const d = yearData();
  const r = result();
  const body = h('div', { class: 'page' });
  if (!d.jobs.length) {
    body.append(h('div', { class: 'card empty' }, iconEl('receipt', 30), h('p', null, `Brak umów i wynagrodzeń w ${state.year} r.`),
      h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'center' } }, h('button', { class: 'btn primary', onclick: () => go('add') }, iconEl('scan', 14), 'Dodaj dokumenty'), h('button', { class: 'btn', onclick: () => jobEditor(null) }, iconEl('plus', 14), 'Dodaj umowę ręcznie'))));
  } else {
    body.append(...r.jobs.map((x) => jobCard(x, r)));
    body.append(h('div', { class: 'totals-bar card' },
      h('div', null, h('div', { class: 'muted xsmall' }, 'Brutto razem'), h('div', { class: 'strong' }, zl(r.etat.przychodAll + r.zlecenie.przychodAll))),
      h('div', null, h('div', { class: 'muted xsmall' }, 'Składki społeczne'), h('div', { class: 'strong' }, zl(r.spoleczne))),
      h('div', null, h('div', { class: 'muted xsmall' }, 'Zdrowotna'), h('div', { class: 'strong' }, zl(r.zdrowotna))),
      h('div', null, h('div', { class: 'muted xsmall' }, 'Zaliczki'), h('div', { class: 'strong' }, zl(r.advancesUser))),
      h('div', null, h('div', { class: 'muted xsmall' }, r.balance > 0 ? 'Dopłata (prognoza)' : 'Zwrot (prognoza)'), h('div', { class: 'strong ' + (r.balance > 0 ? 'neg' : 'pos') }, zl(Math.abs(r.balance))))));
  }
  return h('div', null, toolbar('Wynagrodzenia', yearPicker(), h('button', { class: 'btn', onclick: () => jobEditor(null) }, iconEl('plus', 14), 'Umowa'), h('button', { class: 'btn primary', onclick: () => go('add') }, iconEl('scan', 14), 'Dodaj dokumenty')), body);
};

function jobCard(x, r) {
  const job = x.job;
  const pr = job.projection || {};
  const rows = x.months;
  const proj = h('div', { class: 'proj-bar' },
    h('span', { class: 'muted small' }, iconEl('trend', 13), ' Prognoza do końca roku:'),
    segmented([{ value: 'last', label: 'jak ostatni miesiąc' }, { value: 'avg', label: 'średnia' }, { value: 'custom', label: 'kwota' }, { value: 'none', label: 'bez prognozy' }], pr.mode || 'last', (v) => updJob(job.id, (j) => { j.projection = { ...j.projection, mode: v }; })),
    pr.mode === 'custom' ? h('input', { class: 'input num', style: { width: '120px' }, value: pr.amount ? String(pr.amount).replace('.', ',') : '', placeholder: 'brutto / mies.', onchange: (e) => updJob(job.id, (j) => { j.projection = { ...j.projection, amount: parseNum(e.target.value) || 0 }; }) }) : null,
    h('span', { class: 'muted small' }, 'umowa od'),
    select([{ value: '', label: 'pierwszy dokument' }, ...PA.MONTHS.map((m, k) => ({ value: String(k + 1), label: m }))], pr.from ? String(pr.from) : '', (v) => updJob(job.id, (j) => { j.projection = { ...j.projection, from: v ? Number(v) : null }; }), { style: { width: '150px' }, title: 'Brakujące wcześniejsze miesiące zostaną oszacowane jak pierwszy wprowadzony' }),
    pr.mode !== 'none' ? h('span', { class: 'muted small' }, 'do') : null,
    pr.mode !== 'none' ? select(PA.MONTHS.map((m, k) => ({ value: String(k + 1), label: m })), String(pr.until || 12), (v) => updJob(job.id, (j) => { j.projection = { ...j.projection, until: Number(v) }; }), { style: { width: '130px' } }) : null,
    pr.mode !== 'none' ? h('button', { class: 'btn plain sm', onclick: () => bonusEditor(job) }, iconEl('plus', 12), `premia / 13-tka${(pr.bonuses || []).length ? ` (${pr.bonuses.length})` : ''}`) : null);
  const flags = [
    h('span', { class: 'chip ' + (job.type === 'etat' ? 'blue' : 'purple') }, jobKind(job)),
    job.type === 'etat' && job.kup === 'podwyzszone' ? h('span', { class: 'chip' }, 'KUP 300 zł') : null,
    job.autorskiePct ? h('span', { class: 'chip' }, `50% KUP: ${job.autorskiePct}%`) : null,
    job.pit2 ? h('span', { class: 'chip teal' }, `PIT-2 (1/${PA.forYear(state.year).pit2Share[job.pit2]})`) : h('span', { class: 'chip' }, 'bez PIT-2'),
    job.type === 'zlecenie' && !job.zusSpoleczne ? h('span', { class: 'chip' }, 'bez ZUS') : null,
    job.rate32 || job.rate32From ? h('span', { class: 'chip orange' }, job.rate32 ? 'zaliczki 32%' : `32% od ${PA.MONTHS_GEN[job.rate32From - 1]}`) : null,
    job.pit2Off && job.pit2From ? h('span', { class: 'chip orange' }, `PIT-2 wycofany od ${PA.MONTHS_GEN[job.pit2From - 1]}`) : null,
    job.exemption ? h('span', { class: 'chip green' }, 'PIT-0') : null,
    job.ppk ? h('span', { class: 'chip' }, 'PPK') : null,
    job.small ? h('span', { class: 'chip orange' }, 'ryczałt ≤200 zł') : null
  ];
  const table = h('table', { class: 'tbl money' },
    h('thead', null, h('tr', null, ['Miesiąc', 'Brutto', 'Składki społ.', 'Zdrowotna', 'Koszty', 'Podstawa', 'Zaliczka', 'Netto', ''].map((t, k) => h('th', { class: k && k < 8 ? 'r' : '' }, t)))),
    h('tbody', null, rows.length ? rows.map((m) => monthRow(job, m)) : h('tr', null, h('td', { colspan: 9, class: 'muted' }, 'Brak miesięcy – dodaj dokument albo wpisz kwoty.'))),
    h('tfoot', null, h('tr', null, h('td', null, 'Razem'), ...['brutto', 'spoleczne', 'zdrowotna', 'kup', 'podstawa', 'zaliczka', 'netto'].map((k) => h('td', { class: 'r' }, fmt(x.totals[k]))), h('td', null))));
  return h('div', { class: 'card job-card' },
    h('div', { class: 'card-title' }, iconEl(job.type === 'etat' ? 'briefcase' : 'pen', 16), h('span', { class: 'strong' }, jobLabel(job)), ...flags, h('div', { class: 'spacer' }),
      h('button', { class: 'btn sm', onclick: () => monthEditor(job, null) }, iconEl('plus', 12), 'Miesiąc'),
      h('button', { class: 'btn plain sm', onclick: () => jobEditor(job) }, iconEl('gear', 12), 'Ustawienia umowy')),
    h('div', { class: 'tbl-wrap' }, table), proj);
}

function monthRow(job, m) {
  const docEntry = m.id ? yearData().months.find((x) => x.id === m.id) : null;
  const chk = (k) => (m.checks || []).find((c) => c.field === k);
  const cell = (k) => {
    const c = chk(k);
    return h('td', { class: 'r' + (c ? ' warn-cell' : ''), title: c ? `z dokumentu: ${fmt(c.doc)} zł · wg przepisów: ${fmt(c.calc)} zł` : (m.fromDoc || []).includes(k) ? 'z dokumentu' : m.projected ? 'prognoza' : 'wyliczone' }, fmt(m[k]), c ? h('span', { class: 'dot-warn' }) : null);
  };
  return h('tr', { class: m.projected ? 'proj' : '' },
    h('td', null, PA.MONTHS[m.month - 1], m.filled ? h('span', { class: 'chip orange', style: { marginLeft: '6px' }, title: 'Brak dokumentu – kwota oszacowana ' + m.filled }, 'uzupełnione') : m.projected ? h('span', { class: 'chip', style: { marginLeft: '6px' } }, 'prognoza') : docEntry && docEntry.source ? h('span', { class: 'chip ' + (/dokument/.test(docEntry.source) ? 'green' : ''), style: { marginLeft: '6px' } }, docEntry.source) : null),
    h('td', { class: 'r strong' }, fmt(m.brutto)), cell('spoleczne'), cell('zdrowotna'), cell('kup'), h('td', { class: 'r' }, fmt(m.podstawa)), cell('zaliczka'), cell('netto'),
    h('td', { class: 'acts' }, m.projected ? h('button', { class: 'icon-btn', title: 'Wpisz kwoty z dokumentu', onclick: () => monthEditor(job, { month: m.month, brutto: m.brutto }), html: icon('pen', 13) }) : [
      docEntry && docEntry.scans && docEntry.scans.length ? h('button', { class: 'icon-btn', title: 'Pokaż dokument', onclick: () => showScans(docEntry), html: icon('photo', 13) }) : null,
      h('button', { class: 'icon-btn', title: 'Edytuj', onclick: () => monthEditor(job, docEntry), html: icon('pen', 13) }),
      h('button', { class: 'icon-btn', title: 'Usuń', onclick: () => deleteMonth(docEntry), html: icon('trash', 13) })]));
}

async function showScans(entry) {
  try {
    const imgs = await Promise.all(entry.scans.map((id) => api.readScan(id)));
    sheet({ title: `${PA.MONTHS[entry.month - 1]} ${entry.year || state.year}`, subtitle: 'Skan zapisany na tym urządzeniu', wide: true, body: h('div', null, imgs.map((src) => h('img', { src, style: { width: '100%', marginBottom: '8px', borderRadius: '8px' } })), entry.ocrText ? h('details', { class: 'raw' }, h('summary', null, 'Tekst z OCR'), h('pre', { class: 'mono-sm' }, entry.ocrText)) : null) });
  } catch (e) { errToast(e); }
}

async function updJob(id, fn) {
  const d = clone(yearData());
  const j = d.jobs.find((x) => x.id === id);
  if (!j) return;
  j.projection = j.projection || { mode: 'last', until: 12, bonuses: [] };
  fn(j);
  await saveYear(state.year, d);
  rerender();
}

async function deleteMonth(entry) {
  if (!entry) return;
  const d = clone(yearData());
  d.months = d.months.filter((m) => m.id !== entry.id);
  await saveYear(state.year, d);
  for (const s of entry.scans || []) api.deleteScan(s);
  toast(`Usunięto ${PA.MONTHS[entry.month - 1]}`, 'success', 1800);
  rerender();
}

// ─────────── edytor umowy ───────────
function jobEditor(jobIn) {
  const isNew = !jobIn;
  const j = TX.normalizeJob(clone(jobIn || { id: uid(), type: 'etat', name: '' }));
  const body = h('div');
  const draw = () => {
    const z = j.type === 'zlecenie';
    const R = (label, ctrl, hint) => h('div', { class: 'row' }, h('div', { class: 'row-label' }, h('div', null, h('div', null, label), hint ? h('div', { class: 'row-hint' }, hint) : null)), h('div', { class: 'row-control' }, ctrl));
    body.replaceChildren(
      h('div', { class: 'form-grid' },
        h('div', { class: 'field wide' }, h('label', null, 'Nazwa płatnika (pracodawcy / zleceniodawcy)'), h('input', { class: 'input full', value: j.name, placeholder: 'np. ALFA Sp. z o.o.', oninput: (e) => { j.name = e.target.value; } })),
        h('div', { class: 'field wide' }, h('label', null, 'Rodzaj umowy'), segmented([{ value: 'etat', label: 'Umowa o pracę' }, { value: 'zlecenie', label: 'Umowa zlecenia' }, { value: 'dzielo', label: 'Umowa o dzieło' }], j.type === 'etat' ? 'etat' : j.dzielo ? 'dzielo' : 'zlecenie', (v) => {
          if (v === 'etat') Object.assign(j, { type: 'etat', dzielo: false, kup: 'standard', pit2: j.pit2 || 1, zusSpoleczne: true, chorobowa: true, zdrowotna: true });
          else if (v === 'zlecenie') Object.assign(j, { type: 'zlecenie', dzielo: false, kup: 'zlecenie', zusSpoleczne: true, chorobowa: false, zdrowotna: true });
          else Object.assign(j, { type: 'zlecenie', dzielo: true, kup: 'zlecenie', zusSpoleczne: false, chorobowa: false, zdrowotna: false, pit2: 0 });
          draw();
        }))),
      h('div', { class: 'group-body', style: { marginTop: '12px' } },
        !z ? R('Wymiar etatu', select(['1', '7/8', '4/5', '3/4', '2/3', '3/5', '1/2', '2/5', '1/3', '1/4', '1/5', '1/8'].map((x) => ({ value: x, label: x === '1' ? 'pełny etat' : x + ' etatu' })), j.fte || '1', (v) => { j.fte = v; }), 'Koszty pracownicze nie zależą od wymiaru etatu.') : null,
        !z ? R('Koszty uzyskania przychodu', segmented([{ value: 'standard', label: '250 zł' }, { value: 'podwyzszone', label: '300 zł (dojazd)' }, { value: 'brak', label: 'bez kosztów' }], j.kup, (v) => { j.kup = v; }), '„Bez kosztów” – gdy złożono wniosek o niestosowanie kosztów.') : R('Koszty uzyskania przychodu', segmented([{ value: 'zlecenie', label: '20%' }, { value: 'brak', label: 'bez kosztów' }], j.kup === 'brak' ? 'brak' : 'zlecenie', (v) => { j.kup = v; })),
        R('Część z prawami autorskimi (koszty 50%)', h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, h('input', { class: 'input num', style: { width: '70px' }, value: String(j.autorskiePct || 0), inputmode: 'numeric', onchange: (e) => { j.autorskiePct = Math.max(0, Math.min(100, Number(e.target.value) || 0)); } }), '%'), 'Limit kosztów autorskich: 120 000 zł rocznie.'),
        R('Kwota zmniejszająca (PIT-2)', select([{ value: '0', label: 'nie stosuje' }, { value: '1', label: '1/12 – 300 zł mies.' }, { value: '2', label: '1/24 – 150 zł mies.' }, { value: '3', label: '1/36 – 100 zł mies.' }], String(j.pit2 || 0), (v) => { j.pit2 = Number(v); }), 'Kwotę 3 600 zł rocznie można podzielić między maks. 3 płatników.'),
        z && !j.dzielo ? R('Składki emerytalna i rentowa', toggle(j.zusSpoleczne, (v) => { j.zusSpoleczne = v; if (!v) j.chorobowa = false; draw(); }), 'Wyłącz dla studenta/ucznia do 26 lat albo gdy masz już etat z min. płacą (zbieg tytułów).') : null,
        z && !j.dzielo && j.zusSpoleczne ? R('Dobrowolna składka chorobowa', toggle(j.chorobowa, (v) => { j.chorobowa = v; })) : null,
        z && !j.dzielo ? R('Składka zdrowotna', toggle(j.zdrowotna, (v) => { j.zdrowotna = v; }), 'Studenci do 26 lat nie płacą też zdrowotnej.') : null,
        R('Wniosek o zaliczki 32% (art. 41a)', toggle(j.rate32, (v) => { j.rate32 = v; j.rate32From = null; }), 'Płatnik pobiera wyższą zaliczkę od początku – chroni przed dopłatą przy kilku źródłach.'),
        R('Płatnik stosuje zwolnienie PIT-0', toggle(j.exemption, (v) => { j.exemption = v; }), 'Ulga dla młodych / na powrót / 4+ / dla seniorów – zaznacz także w Profilu.'),
        R('PPK', toggle(j.ppk, (v) => { j.ppk = v; }), 'Wpłata pracodawcy (1,5%) zwiększa przychód do opodatkowania.'),
        z ? R('Umowa do 200 zł (podatek ryczałtowy)', toggle(j.small, (v) => { j.small = v; }), 'Zlecenie/dzieło z kwotą do 200 zł od podmiotu, który Cię nie zatrudnia – nie wchodzi do PIT-37.') : null));
  };
  draw();
  sheet({
    title: isNew ? 'Nowa umowa' : 'Ustawienia umowy', subtitle: 'Ustawienia wpływają na wyliczenie brakujących kwot i prognozę.', wide: true, body,
    actions: [
      !isNew ? { label: 'Usuń umowę', kind: 'danger', onClick: async () => { const d = clone(yearData()); for (const m of d.months.filter((x) => x.jobId === j.id)) for (const s of m.scans || []) api.deleteScan(s); d.jobs = d.jobs.filter((x) => x.id !== j.id); d.months = d.months.filter((x) => x.jobId !== j.id); await saveYear(state.year, d); render(); } } : null,
      { label: 'Anuluj' },
      { label: isNew ? 'Dodaj i wpisz miesiąc' : 'Zapisz', kind: 'primary', onClick: async () => {
        const d = clone(yearData());
        const i = d.jobs.findIndex((x) => x.id === j.id);
        if (!j.name.trim()) j.name = j.type === 'etat' ? 'Pracodawca' : 'Zleceniodawca';
        if (i >= 0) d.jobs[i] = j; else d.jobs.push(j);
        await saveYear(state.year, d);
        if (state.view !== 'months') state.view = 'months';
        render();
        if (isNew) setTimeout(() => monthEditor(j, null), 260);
      } }
    ].filter(Boolean)
  });
}

// ─────────── edytor miesiąca ───────────
const MONTH_FIELDS = [
  ['brutto', 'Brutto (przychód)', true], ['bezZus', 'W tym bez składek ZUS (chorobowe, zasiłek)'], ['ppk', 'PPK pracodawcy'], ['zwolniony', 'Przychód zwolniony (PIT-0)'],
  ['emerytalna', 'Składka emerytalna'], ['rentowa', 'Składka rentowa'], ['chorobowa', 'Składka chorobowa'], ['zdrowotna', 'Składka zdrowotna'], ['kup', 'Koszty uzyskania'], ['zaliczka', 'Zaliczka na podatek'], ['netto', 'Do wypłaty']
];

function monthEditor(job, entry) {
  const e = clone(entry || {});
  const used = new Set(yearData().months.filter((m) => m.jobId === job.id && m.id !== e.id).map((m) => m.month));
  if (!e.month) { let mo = 1; while (used.has(mo) && mo < 12) mo++; e.month = mo; }
  const preview = h('div', { class: 'calc-line muted small' });
  const fieldsEl = h('div', { class: 'money-grid' });
  const calc = () => {
    const d = yearData();
    const cum = { zusBase: 0, taxBase: 0, exempt: 0, kupAut: 0 };
    for (const m of d.months.filter((x) => x.jobId === job.id && x.month < e.month && x.id !== e.id).sort((a, b) => a.month - b.month)) {
      const r = TX.computeMonth(job, m, cum, P(), { profile: state.profile, year: state.year }); cum.zusBase += r.zusBase; cum.taxBase += r.podstawa; cum.exempt += r.exempt; cum.kupAut += r.kupAut;
    }
    return e.brutto != null ? TX.computeMonth(job, e, cum, P(), { profile: state.profile, year: state.year }) : null;
  };
  const draw = () => {
    const c = calc();
    fieldsEl.replaceChildren(...MONTH_FIELDS.map(([k, label, req]) => h('div', { class: 'field' },
      h('label', null, label, c && c.checks.find((x) => x.field === k) ? h('span', { class: 'chip red' }, `wg przepisów ${fmt(c.expected[k])}`) : null),
      h('input', { class: 'input full num', inputmode: 'decimal', value: e[k] != null ? String(e[k]).replace('.', ',') : '', placeholder: req ? 'wymagane' : c && c.expected[k] != null ? `auto: ${fmt(c.expected[k])}` : c && k === 'ppk' ? `auto: ${fmt(c.ppk)}` : 'auto', onchange: (ev) => { const n = parseNum(ev.target.value); if (n == null) delete e[k]; else e[k] = n; draw(); } }))));
    preview.replaceChildren(c ? h('span', null, iconEl('calc', 13), ` Składki ${zl(c.spoleczne)} · zdrowotna ${zl(c.zdrowotna)} · koszty ${zl(c.kup)} · podstawa ${zl(c.podstawa)} · zaliczka ${zl(c.zaliczka)} · netto ${zl(c.netto)}`) : 'Wpisz kwotę brutto – resztę policzę według przepisów. Pola z dokumentu wpisz, jeśli się różnią.');
  };
  draw();
  sheet({
    title: entry ? `Edycja: ${PA.MONTHS[e.month - 1]} ${state.year}` : `Nowy miesiąc – ${jobLabel(job)}`, subtitle: 'Puste pola zostaną wyliczone. Wpisz kwoty z paska, gdy chcesz zachować dokładne wartości płatnika.', wide: true,
    body: h('div', null, h('div', { class: 'field', style: { marginBottom: '10px' } }, h('label', null, 'Miesiąc wypłaty'), select(PA.MONTHS.map((m, k) => ({ value: String(k + 1), label: m + (used.has(k + 1) ? ' (jest już wpis)' : '') })), String(e.month), (v) => { e.month = Number(v); draw(); }, { style: { width: '220px' } })), fieldsEl, preview),
    actions: [{ label: 'Anuluj' }, { label: 'Zapisz', kind: 'primary', onClick: async () => {
      if (e.brutto == null) { toast('Podaj kwotę brutto.', 'error'); return false; }
      const d = clone(yearData());
      const rec = { ...e, jobId: job.id, year: state.year, source: e.source || 'ręcznie' };
      if (!rec.id) rec.id = uid();
      const i = d.months.findIndex((m) => m.id === rec.id);
      if (i >= 0) d.months[i] = rec; else d.months.push(rec);
      await saveYear(state.year, d);
      rerender();
      return true;
    } }]
  });
}

function bonusEditor(job) {
  const list = clone((job.projection && job.projection.bonuses) || []);
  const body = h('div');
  const draw = () => body.replaceChildren(
    h('p', { class: 'muted small' }, 'Jednorazowe wypłaty w kolejnych miesiącach (premia roczna, 13. pensja, nagroda) – doliczane do prognozy.'),
    ...list.map((b, i) => h('div', { class: 'row' },
      select(PA.MONTHS.map((m, k) => ({ value: String(k + 1), label: m })), String(b.month), (v) => { b.month = Number(v); }, { style: { width: '150px' } }),
      h('input', { class: 'input num', style: { width: '140px' }, value: b.amount ? String(b.amount).replace('.', ',') : '', placeholder: 'kwota brutto', onchange: (e) => { b.amount = parseNum(e.target.value) || 0; } }),
      h('button', { class: 'icon-btn', onclick: () => { list.splice(i, 1); draw(); }, html: icon('trash', 13) }))),
    h('button', { class: 'btn sm', onclick: () => { list.push({ month: 12, amount: 0 }); draw(); } }, iconEl('plus', 12), 'Dodaj wypłatę'));
  draw();
  sheet({ title: `Premie i 13. pensja – ${jobLabel(job)}`, body, actions: [{ label: 'Anuluj' }, { label: 'Zapisz', kind: 'primary', onClick: () => updJob(job.id, (j) => { j.projection = { ...j.projection, bonuses: list.filter((b) => b.amount > 0) }; }) }] });
}
