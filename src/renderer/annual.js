'use strict';
/* global state, VIEWS, h, iconEl, icon, toast, sheet, select, segmented, toggle, busy, toolbar, render, rerender, go, errToast, fmt, zl, clone, todayIso,
   T, PA, TX, PR, yearData, P, result, yearPicker, jobLabel, jobKind, parseNum, moneyBig, reasonsList, tipsList, saveSettings, aiReady, fmtDateTime, fmtDate, b64utf8, DocxExport, overridesClean, yearsAvailable, numInput */
// Rozliczenie roczne (PIT-37), kalkulator wynagrodzeń i parametry podatkowe (z aktualizacją z sieci).

// ───────────────────────── ROZLICZENIE ROCZNE ─────────────────────────
VIEWS.annual = function viewAnnual() {
  const d = yearData();
  if (!d.months.length) return h('div', null, toolbar('Rozliczenie roczne', yearPicker()), h('div', { class: 'page' }, h('div', { class: 'card empty' }, iconEl('scale', 30), h('p', null, `Brak wynagrodzeń w ${state.year} r. – dodaj dokumenty albo wpisz kwoty.`), h('button', { class: 'btn primary', onclick: () => go('add') }, iconEl('scan', 14), 'Dodaj dokumenty'))));
  const r = result();
  const big = moneyBig(r.balance);
  const line = (label, value, opts = {}) => h('tr', { class: opts.cls || '' }, h('td', null, label, opts.hint ? h('div', { class: 'muted xsmall' }, opts.hint) : null), h('td', { class: 'r' }, value == null ? '' : typeof value === 'string' ? value : zl(value)));
  const sec = (t) => h('tr', { class: 'sec' }, h('td', { colspan: 2 }, t));
  const hasE = r.etat.przychodAll > 0; const hasZ = r.zlecenie.przychodAll > 0;
  const formula = taxFormula(r);
  const table = h('table', { class: 'tbl pit' }, h('tbody', null,
    sec('Przychody i koszty'),
    hasE ? line('Przychód ze stosunku pracy', r.etat.przychod, { hint: r.etat.exempt ? `po odjęciu zwolnienia PIT-0 ${zl(r.etat.exempt)}` : null }) : null,
    hasE ? line('Koszty uzyskania (pracownicze)', r.etat.kup, { hint: r.etat.kupApplied > r.etat.kupLimit ? `płatnicy zastosowali ${zl(r.etat.kupApplied)}, limit roczny ${zl(r.etat.kupLimit)}` : `limit roczny ${zl(r.etat.kupLimit)}` }) : null,
    hasE ? line('Dochód ze stosunku pracy', r.etat.dochod, { cls: 'strong' }) : null,
    hasZ ? line('Przychód z umów zlecenia / o dzieło', r.zlecenie.przychod, { hint: r.zlecenie.exempt ? `po odjęciu zwolnienia PIT-0 ${zl(r.zlecenie.exempt)}` : null }) : null,
    hasZ ? line('Koszty uzyskania (20% / 50%)', r.zlecenie.kup) : null,
    hasZ ? line('Dochód z umów zlecenia / o dzieło', r.zlecenie.dochod, { cls: 'strong' }) : null,
    r.small.przychod ? line('Umowy do 200 zł (ryczałt – poza zeznaniem)', `${zl(r.small.przychod)} · podatek ${zl(r.small.tax)}`) : null,
    sec('Odliczenia'),
    line('Składki na ubezpieczenia społeczne', r.spoleczneOdl),
    r.deductIncome ? line('Inne odliczenia od dochodu', r.deductIncome) : null,
    line('Podstawa obliczenia podatku', r.podstawa, { cls: 'strong big', hint: 'po zaokrągleniu do pełnych złotych' }),
    sec('Podatek'),
    line(`Podatek wg skali (${r.mode})`, r.taxScale, { hint: formula }),
    r.spouse ? line('Podatek małżonka przy rozliczeniu osobnym', r.spouse.taxIndiv) : null,
    r.childRelief ? line('Ulga na dzieci', -Math.min(r.childRelief, r.taxScale)) : null,
    r.deductTax ? line('Inne odliczenia od podatku', -r.deductTax) : null,
    line('Podatek należny', r.taxDue, { cls: 'strong' }),
    line('Zaliczki pobrane przez płatników', r.advancesUser, { hint: r.projectedCount || r.filledCount ? `w tym szacunek dla ${r.projectedCount + r.filledCount} ${T.plural(r.projectedCount + r.filledCount, 'miesiąca', 'miesięcy', 'miesięcy')} bez dokumentu` : null }),
    r.spouse ? line('Zaliczki małżonka', r.spouse.advances) : null,
    r.childRefund ? line('Zwrot niewykorzystanej ulgi na dzieci', -r.childRefund) : null,
    line(r.balance > 0 ? 'Do zapłaty' : r.balance < 0 ? 'Nadpłata (zwrot)' : 'Do zapłaty', Math.abs(r.balance), { cls: 'strong big ' + (r.balance > 0 ? 'neg' : 'pos') }),
    r.solidarity ? line('Danina solidarnościowa (osobna deklaracja DSF-1)', r.solidarity, { cls: 'neg' }) : null));
  return h('div', null,
    toolbar('Rozliczenie roczne', yearPicker(), h('button', { class: 'btn', onclick: (e) => busy(e.currentTarget, () => exportCsv(r), 'Zapisuję…') }, iconEl('table', 14), 'CSV'), h('button', { class: 'btn primary', onclick: (e) => busy(e.currentTarget, () => exportReport(r), 'Tworzę…') }, iconEl('doc', 14), 'Raport .docx')),
    h('div', { class: 'page' },
      h('div', { class: 'grid grid-2 dash-top' },
        h('div', { class: `card result-card ${big.cls}` }, h('div', { class: 'rc-label' }, r.finished ? `Rozliczenie za ${r.year} r.` : `Prognoza na koniec ${r.year} r.`), h('div', { class: 'rc-value' }, big.value), h('div', { class: 'rc-sub' }, big.label.toLowerCase()),
          h('div', { class: 'rc-foot muted small' }, `Termin złożenia PIT-37 i zapłaty: 30 kwietnia ${r.year + 1} r.`)),
        h('div', { class: 'card' }, h('div', { class: 'card-title' }, iconEl('trend', 16), 'Drugi próg'),
          h('div', { class: 'th-head ' + (r.crossed ? 'over' : 'under') }, r.crossed ? `Przekroczony o ${zl(r.podstawa - r.limit1)}` : `Nieprzekroczony – zapas ${zl(r.limit1 - r.podstawa)}`),
          h('div', { class: 'muted small' }, `Skala ${r.year}: ${PA.scaleLabel(r.P.scale)}. Kwota zmniejszająca ${zl(r.P.taxReducingAmount)}.`),
          r.P.status !== 'final' ? h('div', { class: 'status-line bad', style: { marginTop: '8px' } }, iconEl('info', 13), r.P.statusLabel) : null)),
      h('div', { class: 'grid grid-2 annual-grid' },
        h('div', { class: 'card' }, h('div', { class: 'card-title' }, iconEl('scale', 16), 'Obliczenie podatku (jak w PIT-37)'), table,
          h('p', { class: 'muted xsmall' }, 'Szacunek na podstawie wprowadzonych dokumentów i prognozy. Ostateczne kwoty podadzą płatnicy w PIT-11 (do końca lutego). To nie jest porada podatkowa.')),
        h('div', null,
          r.reasons.length ? h('div', { class: 'card' }, h('div', { class: 'card-title' }, iconEl('info', 16), 'Skąd dopłata lub zwrot'), reasonsList(r.reasons)) : null,
          r.tips.length ? h('div', { class: 'card' }, h('div', { class: 'card-title' }, iconEl('sparkles', 16), 'Co możesz zrobić jeszcze w tym roku'), tipsList(r)) : null,
          h('div', { class: 'card' }, h('div', { class: 'card-title' }, iconEl('briefcase', 16), 'Płatnicy'),
            h('table', { class: 'tbl money' }, h('thead', null, h('tr', null, h('th', null, 'Umowa'), h('th', { class: 'r' }, 'Brutto'), h('th', { class: 'r' }, 'Podstawa'), h('th', { class: 'r' }, 'Zaliczki'))),
              h('tbody', null, r.jobs.map((x) => h('tr', null, h('td', null, jobLabel(x.job), h('div', { class: 'muted xsmall' }, `${jobKind(x.job)} · ${x.totals.actual} z dok.${x.totals.projected ? ` + ${x.totals.projected} progn.` : ''}`)), h('td', { class: 'r' }, fmt(x.totals.brutto)), h('td', { class: 'r' }, fmt(x.totals.podstawa)), h('td', { class: 'r' }, fmt(x.totals.zaliczka)))))))))));
};

function taxFormula(r) {
  const P = r.P; const base = r.mode === 'samotny rodzic' ? r.podstawa / 2 : r.mode.startsWith('wspólnie') ? (r.podstawa + r.spouse.base) / 2 : r.podstawa;
  const parts = []; let prev = 0;
  for (const b of P.scale) { const top = b.upTo == null ? Infinity : b.upTo; if (base > prev) parts.push(`${TX.pct(b.rate)} × ${fmt(Math.min(base, top) - prev)}`); prev = top; }
  const mult = r.mode === 'indywidualnie' ? '' : '2 × ';
  return `${mult}(${parts.join(' + ')} − ${fmt(P.taxReducingAmount)})`;
}

async function exportCsv(r) {
  const rows = [['Rok', 'Umowa', 'Rodzaj', 'Miesiąc', 'Źródło', 'Brutto', 'PPK pracodawcy', 'Zwolnione PIT-0', 'Emerytalna', 'Rentowa', 'Chorobowa', 'Zdrowotna', 'Koszty', 'Podstawa', 'Zaliczka', 'Netto']];
  for (const x of r.jobs) for (const m of x.months) rows.push([r.year, jobLabel(x.job), jobKind(x.job), PA.MONTHS[m.month - 1], m.projected ? 'prognoza' : 'dokument/ręcznie', m.brutto, m.ppk, m.exempt, m.emerytalna, m.rentowa, m.chorobowa, m.zdrowotna, m.kup, m.podstawa, m.zaliczka, m.netto]);
  const csv = '﻿' + rows.map((rw) => rw.map((v) => (typeof v === 'number' ? String(v).replace('.', ',') : `"${String(v).replace(/"/g, '""')}"`)).join(';')).join('\r\n');
  const res = await api.saveFile({ name: `wynagrodzenia-${r.year}.csv`, base64: b64utf8(csv) });
  if (res) toast('Zapisano plik CSV', 'success');
}

function reportSections(r) {
  const p = state.profile;
  const md = (rows) => rows.map((rw) => '| ' + rw.join(' | ') + ' |').join('\n');
  const big = moneyBig(r.balance);
  const sections = [];
  sections.push({ title: 'Podsumowanie', content: [
    `**${r.finished ? 'Wynik rozliczenia' : 'Prognoza'} za ${r.year} r.: ${big.label.toLowerCase()} – ${big.value}.**`,
    `Podstawa obliczenia podatku: ${zl(r.podstawa)}. ${r.crossed ? `Drugi próg (${zl(r.limit1)}) przekroczony o ${zl(r.podstawa - r.limit1)}.` : `Drugi próg (${zl(r.limit1)}) nieprzekroczony – zapas ${zl(r.limit1 - r.podstawa)}.`}`,
    `Podatek należny: ${zl(r.taxDue)}. Zaliczki pobrane: ${zl(r.advancesUser)}${r.spouse ? ` (+ zaliczki małżonka ${zl(r.spouse.advances)})` : ''}. Sposób rozliczenia: ${r.mode}.`,
    `Wynik obejmuje ${r.actualCount} ${T.plural(r.actualCount, 'miesiąc', 'miesiące', 'miesięcy')} z dokumentów${r.filledCount ? `, ${r.filledCount} oszacowanych (brak dokumentów)` : ''}${r.projectedCount ? ` i ${r.projectedCount} prognozowanych do końca roku` : ''}.`,
    p.firstName || p.lastName ? `Podatnik: ${[p.firstName, p.lastName].filter(Boolean).join(' ')}.` : ''
  ].filter(Boolean).join('\n\n') });
  sections.push({ title: 'Obliczenie podatku', content: md([
    ['Pozycja', 'Kwota'],
    ...(r.etat.przychodAll ? [['Przychód – stosunek pracy', zl(r.etat.przychod)], ['Koszty – stosunek pracy', zl(r.etat.kup)], ['Dochód – stosunek pracy', zl(r.etat.dochod)]] : []),
    ...(r.zlecenie.przychodAll ? [['Przychód – umowy zlecenia/o dzieło', zl(r.zlecenie.przychod)], ['Koszty – umowy zlecenia/o dzieło', zl(r.zlecenie.kup)], ['Dochód – umowy zlecenia/o dzieło', zl(r.zlecenie.dochod)]] : []),
    ['Składki społeczne', zl(r.spoleczneOdl)], ...(r.deductIncome ? [['Odliczenia od dochodu', zl(r.deductIncome)]] : []),
    ['**Podstawa obliczenia podatku**', `**${zl(r.podstawa)}**`], ['Podatek wg skali', zl(r.taxScale)],
    ...(r.childRelief ? [['Ulga na dzieci', zl(r.childRelief)]] : []), ...(r.deductTax ? [['Odliczenia od podatku', zl(r.deductTax)]] : []),
    ['Podatek należny', zl(r.taxDue)], ['Zaliczki', zl(r.advances)], [`**${r.balance > 0 ? 'Do zapłaty' : 'Nadpłata'}**`, `**${zl(Math.abs(r.balance))}**`]
  ]) + `\n\nWzór: ${taxFormula(r)}` });
  for (const x of r.jobs) sections.push({ title: `${jobLabel(x.job)} – ${jobKind(x.job)}`, content: md([
    ['Miesiąc', 'Brutto', 'Społeczne', 'Zdrowotna', 'Koszty', 'Zaliczka', 'Netto'],
    ...x.months.map((m) => [PA.MONTHS[m.month - 1] + (m.filled ? ' (szacunek – brak dokumentu)' : m.projected ? ' (prognoza)' : ''), fmt(m.brutto), fmt(m.spoleczne), fmt(m.zdrowotna), fmt(m.kup), fmt(m.zaliczka), fmt(m.netto)]),
    ['**Razem**', `**${fmt(x.totals.brutto)}**`, fmt(x.totals.spoleczne), fmt(x.totals.zdrowotna), fmt(x.totals.kup), `**${fmt(x.totals.zaliczka)}**`, fmt(x.totals.netto)]
  ]) });
  if (r.reasons.length) sections.push({ title: 'Przyczyny dopłaty lub zwrotu', content: r.reasons.map((x) => `- **${x.title}** (${x.amount > 0 ? '+' : '−'}${zl(Math.abs(x.amount))}): ${x.text}`).join('\n') });
  if (r.tips.length) sections.push({ title: 'Zalecenia', content: r.tips.map((t) => `- **${t.title}**: ${t.text}`).join('\n') });
  sections.push({ title: `Parametry ${r.year} r.`, content: [`Status przepisów: ${r.P.statusLabel}.`, `Skala: ${PA.scaleLabel(r.P.scale)}; kwota zmniejszająca ${zl(r.P.taxReducingAmount)}; limit 30-krotności ${zl(r.P.zusLimit)}; płaca minimalna ${zl(r.P.minWage)}.`, ...(r.P.notes || []).map((n) => '- ' + n)].join('\n\n') });
  sections.push({ title: 'Zastrzeżenie', content: `Raport przygotowany ${fmtDate(todayIso())} w aplikacji Asystent PIT na podstawie dokumentów wprowadzonych przez użytkownika. Ma charakter szacunkowy i nie jest poradą podatkową – ostateczne kwoty wynikają z informacji PIT-11 od płatników i zeznania rocznego.` });
  return sections;
}
async function buildReport(r) { return DocxExport.build({ title: `Rozliczenie PIT za ${r.year} r.`, school: `Asystent PIT · ${r.finished ? 'rozliczenie' : 'prognoza'} ${r.year}`, sections: reportSections(r) }); }
async function exportReport(r) {
  const b64 = await buildReport(r);
  const res = await api.saveFile({ name: `rozliczenie-PIT-${r.year}.docx`, base64: b64 });
  if (res) toast('Zapisano raport', 'success');
}

// ───────────────────────── KALKULATOR ─────────────────────────
VIEWS.calc = function viewCalc() {
  const c = state.calc;
  const year = c.year || state.year;
  const Pp = P(year);
  const opts = {
    type: c.type === 'etat' || c.type === 'czesc' ? 'etat' : 'zlecenie', brutto: c.brutto || 0, fte: c.type === 'czesc' ? c.fte : '1', kup: c.type === 'zlecenie' || c.type === 'dzielo' ? 'zlecenie' : c.kup,
    pit2: c.pit2 ? 1 : 0, autorskiePct: c.autorskiePct, ppk: c.ppk, exemption: c.youth, hours: c.hours,
    zusSpoleczne: c.type === 'zlecenie' && !c.student, chorobowa: c.type === 'zlecenie' && !c.student && c.chorobowa, zdrowotna: c.type === 'dzielo' ? false : !(c.type === 'zlecenie' && c.student),
    dzielo: c.type === 'dzielo', profile: c.youth ? { exemptYouth: true } : {}
  };
  const res = TX.calculator(opts, Pp);
  const m = res.rec;
  const upd = (patch) => { Object.assign(state.calc, patch); rerender(); };
  const L = (label, v, cls) => h('tr', { class: cls || '' }, h('td', null, label), h('td', { class: 'r' }, typeof v === 'string' ? v : zl(v)));
  const y = res.year;
  return h('div', null,
    toolbar('Kalkulator wynagrodzeń', select(yearsAvailable().map((x) => ({ value: String(x), label: `Przepisy ${x}` })), String(year), (v) => upd({ year: Number(v) }), { style: { width: '150px' } })),
    h('div', { class: 'page' },
      h('div', { class: 'card' },
        h('div', { class: 'calc-form' },
          h('div', { class: 'field wide' }, h('label', null, 'Rodzaj umowy'), segmented([{ value: 'etat', label: 'Umowa o pracę' }, { value: 'czesc', label: 'Część etatu' }, { value: 'zlecenie', label: 'Umowa zlecenia' }, { value: 'dzielo', label: 'Umowa o dzieło' }], c.type, (v) => upd({ type: v, pit2: v === 'etat' || v === 'czesc' }))),
          h('div', { class: 'field' }, h('label', null, 'Brutto miesięcznie'), h('input', { class: 'input num big-input', inputmode: 'decimal', value: String(c.brutto || '').replace('.', ','), onchange: (e) => upd({ brutto: parseNum(e.target.value) || 0 }) })),
          c.type === 'czesc' ? h('div', { class: 'field' }, h('label', null, 'Wymiar etatu'), select(['7/8', '4/5', '3/4', '2/3', '3/5', '1/2', '2/5', '1/3', '1/4', '1/5', '1/8'].map((x) => ({ value: x, label: x })), c.fte === '1' ? '1/2' : c.fte, (v) => upd({ fte: v }))) : null,
          c.type === 'etat' || c.type === 'czesc' ? h('div', { class: 'field' }, h('label', null, 'Koszty uzyskania'), segmented([{ value: 'standard', label: '250 zł' }, { value: 'podwyzszone', label: '300 zł' }], c.kup, (v) => upd({ kup: v }))) : null,
          c.type === 'zlecenie' ? h('div', { class: 'field' }, h('label', null, 'Godzin w miesiącu (opcjonalnie)'), h('input', { class: 'input num', style: { width: '100px' }, value: c.hours ? String(c.hours) : '', placeholder: '—', onchange: (e) => upd({ hours: Number(e.target.value) || 0 }) })) : null),
        h('div', { class: 'calc-toggles' },
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: c.pit2, onchange: (e) => upd({ pit2: e.target.checked }) }), 'PIT-2 (kwota zmniejszająca 300 zł)'),
          c.type === 'zlecenie' ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: c.student, onchange: (e) => upd({ student: e.target.checked }) }), 'student/uczeń do 26 lat (bez ZUS)') : null,
          c.type === 'zlecenie' && !c.student ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: c.chorobowa, onchange: (e) => upd({ chorobowa: e.target.checked }) }), 'dobrowolna chorobowa') : null,
          c.type !== 'dzielo' ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: c.youth, onchange: (e) => upd({ youth: e.target.checked }) }), 'ulga dla młodych / PIT-0') : null,
          c.type !== 'dzielo' ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: c.ppk, onchange: (e) => upd({ ppk: e.target.checked }) }), 'PPK (2% + 1,5%)') : null,
          h('label', { class: 'check' }, 'koszty autorskie 50%:', h('input', { class: 'input num', style: { width: '60px', marginLeft: '6px' }, value: String(c.autorskiePct || 0), onchange: (e) => upd({ autorskiePct: Math.max(0, Math.min(100, Number(e.target.value) || 0)) }) }), '%'))),
      res.warnings.map((w) => h('div', { class: 'status-line bad', style: { marginBottom: '10px' } }, iconEl('warn', 13), w)),
      h('div', { class: 'grid grid-3' },
        h('div', { class: 'card' }, h('div', { class: 'card-title' }, iconEl('person', 16), 'Pracownik / zleceniobiorca'),
          h('table', { class: 'tbl pit' }, h('tbody', null,
            L('Wynagrodzenie brutto', m.brutto, 'strong'), L('Składka emerytalna (9,76%)', -m.emerytalna), L('Składka rentowa (1,5%)', -m.rentowa), L('Składka chorobowa (2,45%)', -m.chorobowa), L('Składka zdrowotna (9%)', -m.zdrowotna),
            L('Koszty uzyskania przychodu', m.kup), L('Podstawa opodatkowania', m.podstawa), L(`Zaliczka na PIT${m.kz ? ` (−${fmt(m.kz)} zł kwoty zmniejszającej)` : ''}`, -m.zaliczka), m.ppkPrac ? L('PPK pracownika (2%)', -m.ppkPrac) : null,
            L('Do wypłaty (netto)', m.netto, 'strong big pos')))),
        h('div', { class: 'card' }, h('div', { class: 'card-title' }, iconEl('briefcase', 16), 'Koszt pracodawcy / zleceniodawcy'),
          h('table', { class: 'tbl pit' }, h('tbody', null,
            L('Wynagrodzenie brutto', m.brutto), L('Emerytalna (9,76%)', res.employer.emerytalna), L('Rentowa (6,5%)', res.employer.rentowa), L('Wypadkowa (1,67%)', res.employer.wypadkowa),
            L('Fundusz Pracy i FS (2,45%)', res.employer.fp), L('FGŚP (0,10%)', res.employer.fgsp), res.employer.ppk ? L('PPK pracodawcy (1,5%)', res.employer.ppk) : null,
            L('Całkowity koszt', res.cost, 'strong big')))),
        h('div', { class: 'card' }, h('div', { class: 'card-title' }, iconEl('calendar', 16), 'Przez cały rok (12 × ta kwota)'),
          h('table', { class: 'tbl pit' }, h('tbody', null,
            L('Przychód roczny', y.etat.przychodAll + y.zlecenie.przychodAll), L('Podstawa obliczenia podatku', y.podstawa), L('Podatek należny', y.taxDue), L('Zaliczki w ciągu roku', y.advances),
            L(y.balance > 0 ? 'Dopłata w zeznaniu' : y.balance < 0 ? 'Zwrot w zeznaniu' : 'Rozliczenie', Math.abs(y.balance), 'strong ' + (y.balance > 0 ? 'neg' : 'pos')),
            L('Drugi próg', y.crossed ? `przekroczony w ${PA.MONTHS_LOC[y.crossMonth - 1]}` : `nie – zapas ${zl(y.limit1 - y.podstawa)}`))),
          h('p', { class: 'muted xsmall' }, 'Przy jednym płatniku na etacie zaliczki po przekroczeniu progu rosną do 32% – dopłata pojawia się głównie przy kilku umowach lub zleceniach.'))),
      h('p', { class: 'muted xsmall' }, `Przepisy ${year} r.: ${PA.scaleLabel(Pp.scale)}, płaca minimalna ${zl(Pp.minWage)}, limit 30-krotności ${zl(Pp.zusLimit)}. Wypadkowa przyjęta 1,67% (typowa stawka).`)));
};

// ───────────────────────── PARAMETRY ─────────────────────────
VIEWS.params = function viewParams() {
  const year = state.paramsYear || state.year;
  const p = P(year);
  const builtin = PA.forYear(year);
  const ov = state.paramOverrides[year];
  const remoteDiffs = state.remote && state.remote.diffs ? state.remote.diffs[year] || [] : [];
  const statusChip = { final: ['green', 'obowiązuje'], pending: ['orange', 'w toku legislacyjnym'], projected: ['orange', 'prognoza'], unknown: ['red', 'brak danych'] }[p.status] || ['', p.status];
  const rows = [
    ['Skala podatkowa', PA.scaleLabel(p.scale)], ['Kwota wolna / zmniejszająca podatek', `${zl(p.freeAmount)} / ${zl(p.taxReducingAmount)}`],
    ['Limit 30-krotności (emerytalna, rentowa)', zl(p.zusLimit) + (p.zusLimitNote ? ` – ${p.zusLimitNote}` : '')], ['Prognozowane przeciętne wynagrodzenie', zl(p.avgWage)],
    ['Płaca minimalna / stawka godzinowa', `${zl(p.minWage)} / ${zl(p.minHourly)}`], ['Koszty pracownicze miesięcznie', `${zl(p.kup.monthly)} (podwyższone ${zl(p.kup.monthlyIncreased)})`],
    ['Koszty pracownicze rocznie – limit', `${zl(p.kup.annual)} · kilka umów ${zl(p.kup.annualMulti)} · podwyższone ${zl(p.kup.annualIncreased)} / ${zl(p.kup.annualIncreasedMulti)}`],
    ['Koszty zlecenia / autorskie', `${TX.pct(p.kup.zleceniePct)} / ${TX.pct(p.kup.autorskiePct)} (limit ${zl(p.kup.autorskieLimit)})`],
    ['Składki pracownika', `emerytalna ${pctS(p.zus.emerytalna)}, rentowa ${pctS(p.zus.rentowa)}, chorobowa ${pctS(p.zus.chorobowa)}, zdrowotna ${pctS(p.zus.zdrowotna)}`],
    ['Limit zwolnień PIT-0 (młodzi, 4+, seniorzy, powrót)', zl(p.youthLimit)], ['Danina solidarnościowa', `${TX.pct(p.solidarity.rate)} od dochodu ponad ${zl(p.solidarity.threshold)}`]
  ];
  return h('div', null,
    toolbar('Parametry podatkowe', select(PA.knownYears(state.paramOverrides).map((y) => ({ value: String(y), label: `Rok ${y}` })), String(year), (v) => { state.paramsYear = Number(v); rerender(); }, { style: { width: '120px' } })),
    h('div', { class: 'page' },
      h('div', { class: 'card' },
        h('div', { class: 'card-title' }, iconEl('percent', 16), `Rok podatkowy ${year}`, h('span', { class: 'chip ' + statusChip[0] }, statusChip[1]), h('div', { class: 'spacer' }),
          ov ? h('span', { class: 'muted small' }, `zaktualizowano: ${ov._source === 'ai' ? 'weryfikacja Claude' : 'plik projektu'}, ${fmtDateTime(ov._at)}`) : h('span', { class: 'muted small' }, `wbudowane, stan na ${PA.VERSION}`)),
        h('p', { class: 'strong', style: { margin: '4px 0 10px' } }, p.statusLabel),
        h('table', { class: 'tbl pit' }, h('tbody', null, rows.map(([a, b]) => h('tr', null, h('td', null, a), h('td', { class: 'r' }, b))))),
        p.scaleIfRejected ? h('div', { class: 'muted small', style: { marginTop: '8px' } }, iconEl('info', 12), ` Gdyby ustawa nie weszła w życie: ${PA.scaleLabel(p.scaleIfRejected)}.`) : null,
        (p.notes || []).length ? h('ul', { class: 'bullets', style: { marginTop: '10px' } }, p.notes.map((n) => h('li', null, n))) : null,
        (p.sources || []).length ? h('div', { class: 'sources' }, h('div', { class: 'muted xsmall' }, 'Źródła:'), p.sources.map((s) => h('a', { class: 'link small', onclick: () => api.openExternal(s.url) }, s.title))) : null,
        ov ? h('button', { class: 'btn plain sm', style: { marginTop: '10px' }, onclick: () => restoreBuiltin(year) }, iconEl('refresh', 12), 'Przywróć wartości wbudowane') : null),
      remoteDiffs.length ? diffCard(year, remoteDiffs, 'remote') : null,
      state.aiParams && state.aiParams.year === year ? diffCard(year, state.aiParams.diffs, 'ai') : null,
      h('div', { class: 'grid grid-2' },
        h('div', { class: 'card' }, h('div', { class: 'card-title' }, iconEl('refresh', 16), 'Plik parametrów projektu'),
          h('p', { class: 'muted small' }, 'Szybkie sprawdzenie bez konta AI: aplikacja pobiera publiczny plik z aktualnymi progami z repozytorium projektu. Nic nie jest wysyłane.'),
          h('button', { class: 'btn', onclick: (e) => busy(e.currentTarget, () => checkRemote(false), 'Sprawdzam…') }, iconEl('download', 14), 'Sprawdź aktualizacje'),
          state.settings.params.lastCheck ? h('div', { class: 'muted xsmall', style: { marginTop: '6px' } }, `Ostatnio: ${fmtDateTime(state.settings.params.lastCheck)}${state.settings.params.lastRemoteVersion ? ` · wersja pliku ${state.settings.params.lastRemoteVersion}` : ''}`) : null),
        h('div', { class: 'card' }, h('div', { class: 'card-title' }, iconEl('globe', 16), 'Weryfikacja w internecie z Claude'),
          h('p', { class: 'muted small' }, `Claude przeszuka internet (podatki.gov.pl, ZUS, Sejm, Dziennik Ustaw) i porówna wszystkie parametry na ${year} r. ze stanem w aplikacji. Wysyłany jest tylko rok i obecne stawki – żadnych Twoich danych.`),
          h('button', { class: 'btn primary', disabled: !aiReady() || null, onclick: (e) => busy(e.currentTarget, () => checkWithAi(year), 'Claude sprawdza przepisy…') }, iconEl('sparkles', 14), 'Zweryfikuj z Claude'),
          !aiReady() ? h('div', { class: 'muted xsmall', style: { marginTop: '6px' } }, h('a', { class: 'link', onclick: () => { state.settingsTab = 'ai'; go('settings'); } }, 'Połącz Claude w Ustawieniach → AI')) : null)),
      state.paramLog.length ? h('div', { class: 'card' }, h('div', { class: 'card-title' }, iconEl('list', 16), 'Historia aktualizacji'),
        h('table', { class: 'tbl' }, h('tbody', null, state.paramLog.slice(0, 20).map((l) => h('tr', null, h('td', null, fmtDateTime(l.at)), h('td', null, `rok ${l.year}`), h('td', null, l.source === 'ai' ? 'weryfikacja Claude' : l.source === 'restore' ? 'przywrócono wbudowane' : 'plik projektu'), h('td', { class: 'muted small' }, (l.changes || []).map((c) => PA.FIELD_LABELS[c.key] || c.key).join(', ') || '—')))))) : null));
};

function pctS(x) { return `${String(Math.round(x * 10000) / 100).replace('.', ',')}%`; }
function fmtVal(key, v) {
  if (v == null) return '—';
  if (key === 'status') return { final: 'obowiązuje', pending: 'w toku legislacyjnym', projected: 'prognoza', unknown: 'brak danych' }[v] || v;
  if (typeof v === 'string') return v;
  if (/Pct|rate|emerytalna|rentowa|chorobowa|zdrowotna/.test(key) && v < 1) return pctS(v);
  return typeof v === 'number' ? zl(v) : String(v);
}

function diffCard(year, diffs, source) {
  const pending = source === 'remote' ? state.remote.data.years[year] : state.aiParams.params;
  return h('div', { class: 'card diff-card' },
    h('div', { class: 'card-title' }, iconEl(source === 'ai' ? 'sparkles' : 'download', 16), source === 'ai' ? `Wynik weryfikacji Claude – ${year} r.` : `Aktualizacja z pliku projektu – ${year} r.`),
    diffs.length ? h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Parametr'), h('th', null, 'Obecnie'), h('th', null, 'Nowa wartość'))),
      h('tbody', null, diffs.map((c) => h('tr', null, h('td', null, PA.FIELD_LABELS[c.key] || c.key), h('td', { class: 'muted' }, fmtVal(c.key, c.from)), h('td', { class: 'strong' }, fmtVal(c.key, c.to)))))) : h('div', { class: 'status-line ok' }, iconEl('checkCircle', 14), 'Wszystkie parametry zgodne z aplikacją.'),
    pending && pending.statusLabel ? h('p', { class: 'small', style: { marginTop: '8px' } }, h('b', null, 'Stan prawny: '), pending.statusLabel) : null,
    pending && (pending.notes || []).length ? h('ul', { class: 'bullets' }, pending.notes.map((n) => h('li', null, n))) : null,
    pending && (pending.sources || []).length ? h('div', { class: 'sources' }, pending.sources.map((s) => h('a', { class: 'link small', onclick: () => api.openExternal(s.url) }, s.title))) : null,
    h('div', { style: { display: 'flex', gap: '8px', marginTop: '10px' } },
      h('button', { class: 'btn primary', onclick: () => applyParams(year, pending, source, diffs) }, iconEl('check', 14), diffs.length ? 'Zastosuj zmiany' : 'Zapisz jako sprawdzone'),
      h('button', { class: 'btn', onclick: () => { if (source === 'ai') state.aiParams = null; else delete state.remote.diffs[year]; render(); } }, 'Odrzuć')));
}

async function applyParams(year, params, source, diffs) {
  const ov = { ...(state.paramOverrides[year] || {}) };
  delete ov._source; delete ov._at;
  const merged = Object.assign(ov, clone(params), { _source: source, _at: todayIso() });
  state.paramOverrides = await api.setData('paramOverrides', { ...state.paramOverrides, [year]: merged });
  state.paramLog = await api.setData('paramLog', [{ at: todayIso(), year, source, changes: diffs }, ...state.paramLog].slice(0, 60));
  if (source === 'ai') state.aiParams = null; else if (state.remote) delete state.remote.diffs[year];
  toast(`Zaktualizowano parametry ${year} r.`, 'success');
  render();
}
async function restoreBuiltin(year) {
  const o = { ...state.paramOverrides }; delete o[year];
  state.paramOverrides = await api.setData('paramOverrides', o);
  state.paramLog = await api.setData('paramLog', [{ at: todayIso(), year, source: 'restore', changes: [] }, ...state.paramLog].slice(0, 60));
  toast('Przywrócono parametry wbudowane', 'success');
  render();
}

// porównanie pliku zdalnego z obecnymi parametrami
function remoteDiffs(data) {
  const out = {};
  for (const [y, raw] of Object.entries((data && data.years) || {})) {
    const clean = PA.sanitize(raw);
    if (!clean) continue;
    data.years[y] = { ...clean, sources: clean.sources, notes: clean.notes };
    const cur = PA.forYear(Number(y), overridesClean());
    out[y] = PA.diff(cur, clean);
  }
  return out;
}

async function checkRemote(silent) {
  try {
    const data = await api.fetchParams();
    if (!data || typeof data !== 'object' || !data.years) throw new Error('Nieprawidłowy plik parametrów.');
    const diffs = remoteDiffs(data);
    state.remote = { data, diffs, at: todayIso() };
    await saveSettings({ params: { lastCheck: todayIso(), lastRemoteVersion: data.version || null } }, true);
    const n = Object.values(diffs).reduce((a, d) => a + d.length, 0);
    if (!silent) toast(n ? `Znaleziono ${n} ${T.plural(n, 'zmianę', 'zmiany', 'zmian')} w parametrach` : 'Parametry są aktualne', n ? 'info' : 'success');
    else if (n) toast('Dostępne nowe parametry podatkowe – zobacz Parametry', 'info', 6000);
    render();
  } catch (e) { if (!silent) errToast(e); else console.warn(e.message); }
}

function autoCheckParams() {
  const s = state.settings.params;
  if (!s.autoCheck) return;
  const last = s.lastCheck ? new Date(s.lastCheck).getTime() : 0;
  if (Date.now() - last < 20 * 3600 * 1000 && !window.__forceParamsCheck) return;
  setTimeout(() => checkRemote(true), 1500);
}

async function checkWithAi(year) {
  try {
    const cur = P(year);
    const req = PR.paramsCheck(year, cur, new Date().toISOString().slice(0, 10));
    const r = await api.aiRun(req);
    const params = PR.normalizeParams(PR.extractJson(r.text), year);
    const diffs = PA.diff(cur, params);
    state.aiParams = { year, params, diffs };
    await saveSettings({ params: { lastCheck: todayIso() } }, true);
    toast(diffs.length ? `Claude wskazał ${diffs.length} ${T.plural(diffs.length, 'różnicę', 'różnice', 'różnic')}` : 'Claude potwierdził parametry', diffs.length ? 'info' : 'success');
    render();
  } catch (e) { errToast(e); }
}
