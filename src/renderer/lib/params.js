'use strict';
// Parametry podatkowe i składkowe per rok podatkowy (wbudowane, sprawdzone 19.11.2026).
// Aplikacja może je zaktualizować: (1) z pliku params/params.json w repozytorium projektu,
// (2) przez weryfikację w internecie z Claude (wyszukiwanie w sieci, bez danych osobowych).
// Działa w Node (testy) i w przeglądarce (window.PIT.params).
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.PIT = Object.assign(root.PIT || {}, { params: m });
})(typeof self !== 'undefined' ? self : this, function () {
  const VERSION = '2026-11-19';

  const common = {
    taxReducingAmount: 3600, // kwota zmniejszająca podatek (12% × 30 000 zł)
    freeAmount: 30000,
    kup: {
      monthly: 250, monthlyIncreased: 300, // pracownicze koszty uzyskania (art. 22 ust. 2)
      annual: 3000, annualMulti: 4500, annualIncreased: 3600, annualIncreasedMulti: 5400,
      zleceniePct: 0.2, autorskiePct: 0.5, autorskieLimit: 120000
    },
    zus: {
      emerytalna: 0.0976, rentowa: 0.015, chorobowa: 0.0245, zdrowotna: 0.09,
      employer: { emerytalna: 0.0976, rentowa: 0.065, wypadkowa: 0.0167, fp: 0.0245, fgsp: 0.001 }
    },
    youthLimit: 85528, // limit przychodów zwolnionych: ulga dla młodych / na powrót / 4+ / dla seniorów
    smallContractLimit: 200, // umowy zlecenia/o dzieło do 200 zł – ryczałt 12%
    solidarity: { threshold: 1000000, rate: 0.04 },
    childRelief: { first: 1112.04, second: 1112.04, third: 2000.04, fourthPlus: 2700, oneChildLimit: 112000, oneChildLimitSingle: 56000 },
    pit2Share: { 1: 12, 2: 24, 3: 36 }
  };

  const clone = (o) => JSON.parse(JSON.stringify(o));
  const SCALE_2022 = [{ upTo: 120000, rate: 0.12 }, { upTo: null, rate: 0.32 }];

  const YEARS = {
    2025: Object.assign(clone(common), {
      year: 2025,
      status: 'final',
      statusLabel: 'obowiązuje (rozliczenie PIT za 2025 r. – zakończone)',
      scale: SCALE_2022,
      zusLimit: 260190, avgWage: 8673, minWage: 4666, minHourly: 30.5,
      notes: ['Skala 12% / 32%, próg 120 000 zł, kwota wolna 30 000 zł.'],
      sources: [{ title: 'podatki.gov.pl – skala podatkowa', url: 'https://www.podatki.gov.pl/pit/' }]
    }),
    2026: Object.assign(clone(common), {
      year: 2026,
      status: 'final',
      statusLabel: 'obowiązuje',
      scale: SCALE_2022,
      zusLimit: 282600, avgWage: 9420, minWage: 4806, minHourly: 31.4,
      notes: [
        'Skala 12% / 32%, próg 120 000 zł, kwota wolna 30 000 zł (bez zmian od 2022 r.).',
        'Limit 30-krotności podstawy składek emerytalno-rentowych: 282 600 zł (30 × 9 420 zł, M.P. 2025 poz. 1206).',
        'Płaca minimalna 4 806 zł, stawka godzinowa 31,40 zł.'
      ],
      sources: [
        { title: 'podatki.gov.pl – rozliczenie umowy zlecenia (skala 2026)', url: 'https://www.podatki.gov.pl/pit/osoba-nieprowadzaca-dzialalnosci-gospodarczej/rozliczenie-osob-26-60/rozliczenie-z-dochodow-z-umowy-zlecenia-lub-o-dzielo/' },
        { title: 'ZUS – wysokość składek 2026', url: 'https://www.zus.pl/pl/baza-wiedzy/skladki-wskazniki-odsetki/skladki/wysokosc-skladek-na-ubezpieczenia-spoleczne' }
      ]
    }),
    2027: Object.assign(clone(common), {
      year: 2027,
      status: 'pending',
      statusLabel: 'ustawa uchwalona (Sejm 5.11, Senat 6.11.2026) – czeka na decyzję Prezydenta',
      scale: [{ upTo: 130000, rate: 0.12 }, { upTo: 150000, rate: 0.24 }, { upTo: null, rate: 0.32 }],
      scaleIfRejected: SCALE_2022,
      zusLimit: 299130, zusLimitNote: 'prognoza (30 × 9 971 zł z projektu ustawy budżetowej)',
      avgWage: 9971, minWage: 4950, minHourly: 32.3,
      solidarity: { threshold: 1000000, rate: 0.05 },
      notes: [
        'Nowa skala z ustawy: 12% do 130 000 zł, 24% od 130 000 do 150 000 zł, 32% powyżej 150 000 zł – pod warunkiem podpisu Prezydenta.',
        'W razie weta zostaje skala 12% / 32% z progiem 120 000 zł.',
        'Płaca minimalna 4 950 zł (Dz.U. 2026 poz. 1213), stawka godzinowa 32,30 zł.',
        'Limit 30-krotności – wartość prognozowana, ostateczna po ogłoszeniu w Monitorze Polskim.'
      ],
      sources: [
        { title: 'money.pl – Senat przyjął zmiany w PIT, decyzja Prezydenta', url: 'https://www.money.pl/podatki/zmiany-w-podatkach-senat-zdecydowal-teraz-czas-na-ruch-prezydenta-7348086529518048a.html' },
        { title: 'pit.pl – płaca minimalna 2027', url: 'https://www.pit.pl/?p=56422' }
      ]
    })
  };

  const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
  const MONTHS_GEN = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
  const MONTHS_LOC = ['styczniu', 'lutym', 'marcu', 'kwietniu', 'maju', 'czerwcu', 'lipcu', 'sierpniu', 'wrześniu', 'październiku', 'listopadzie', 'grudniu'];
  const MONTHS_SHORT = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];

  // scalenie parametrów wbudowanych z nadpisaniami (z pliku zdalnego lub weryfikacji AI)
  function merge(base, extra) {
    if (Array.isArray(base) || Array.isArray(extra)) return extra !== undefined ? clone(extra) : clone(base);
    if (base && typeof base === 'object') {
      const out = { ...base };
      if (extra && typeof extra === 'object') for (const k of Object.keys(extra)) out[k] = k in base ? merge(base[k], extra[k]) : clone(extra[k]);
      return out;
    }
    return extra === undefined ? base : extra;
  }

  function forYear(year, overrides) {
    const y = Number(year);
    let base = YEARS[y];
    if (!base) {
      // rok spoza tabeli – najbliższy znany (z ostrzeżeniem)
      const known = Object.keys(YEARS).map(Number).sort((a, b) => a - b);
      const near = y < known[0] ? known[0] : known[known.length - 1];
      base = Object.assign(clone(YEARS[near]), { year: y, status: 'unknown', statusLabel: `brak danych – użyto parametrów z ${near} r.` });
    }
    const ov = overrides && overrides[y];
    return ov ? merge(base, ov) : clone(base);
  }

  function knownYears(overrides) {
    const ys = new Set(Object.keys(YEARS).map(Number));
    for (const k of Object.keys(overrides || {})) if (/^\d{4}$/.test(k)) ys.add(Number(k));
    return [...ys].sort((a, b) => a - b);
  }

  // walidacja parametrów z zewnątrz (plik zdalny, odpowiedź AI) – przepuszcza tylko znane pola o sensownych wartościach
  function sanitize(p) {
    if (!p || typeof p !== 'object') return null;
    const out = {};
    const num = (v, lo, hi) => { const n = Number(String(v).replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) && n >= lo && n <= hi ? n : undefined; };
    if (Array.isArray(p.scale) && p.scale.length >= 1 && p.scale.length <= 6) {
      const sc = p.scale.map((b) => ({ upTo: b.upTo == null || b.upTo === '' ? null : num(b.upTo, 1000, 10000000), rate: num(b.rate > 1 ? b.rate / 100 : b.rate, 0, 0.7) }));
      const ok = sc.every((b, i) => b.rate !== undefined && (i === sc.length - 1 ? b.upTo === null : b.upTo !== undefined && b.upTo !== null && (i === 0 || b.upTo > sc[i - 1].upTo)));
      if (ok) out.scale = sc;
    }
    const simple = { taxReducingAmount: [0, 50000], freeAmount: [0, 500000], zusLimit: [50000, 2000000], avgWage: [1000, 50000], minWage: [1000, 30000], minHourly: [5, 200], youthLimit: [10000, 1000000] };
    for (const [k, [lo, hi]] of Object.entries(simple)) { const v = num(p[k], lo, hi); if (v !== undefined) out[k] = v; }
    if (p.kup && typeof p.kup === 'object') {
      const k = {};
      for (const f of ['monthly', 'monthlyIncreased', 'annual', 'annualMulti', 'annualIncreased', 'annualIncreasedMulti', 'autorskieLimit']) { const v = num(p.kup[f], 0, 1000000); if (v !== undefined) k[f] = v; }
      for (const f of ['zleceniePct', 'autorskiePct']) { const v = num(p.kup[f] > 1 ? p.kup[f] / 100 : p.kup[f], 0, 1); if (v !== undefined) k[f] = v; }
      if (Object.keys(k).length) out.kup = k;
    }
    if (p.zus && typeof p.zus === 'object') {
      const z = {};
      for (const f of ['emerytalna', 'rentowa', 'chorobowa', 'zdrowotna']) { const v = num(p.zus[f] > 1 ? p.zus[f] / 100 : p.zus[f], 0, 0.3); if (v !== undefined) z[f] = v; }
      if (Object.keys(z).length) out.zus = z;
    }
    if (p.solidarity && typeof p.solidarity === 'object') {
      const s = {}; const t = num(p.solidarity.threshold, 100000, 100000000); const r = num(p.solidarity.rate > 1 ? p.solidarity.rate / 100 : p.solidarity.rate, 0, 0.3);
      if (t !== undefined) s.threshold = t; if (r !== undefined) s.rate = r; if (Object.keys(s).length) out.solidarity = s;
    }
    if (['final', 'pending', 'projected', 'unknown'].includes(p.status)) out.status = p.status;
    if (typeof p.statusLabel === 'string') out.statusLabel = p.statusLabel.slice(0, 200);
    if (Array.isArray(p.notes)) out.notes = p.notes.filter((x) => typeof x === 'string').map((x) => x.slice(0, 400)).slice(0, 10);
    if (Array.isArray(p.sources)) out.sources = p.sources.filter((s) => s && /^https:\/\//.test(s.url || '')).map((s) => ({ title: String(s.title || s.url).slice(0, 160), url: String(s.url).slice(0, 400) })).slice(0, 10);
    return Object.keys(out).length ? out : null;
  }

  // różnice między dwoma zestawami parametrów (do pokazania przed akceptacją aktualizacji)
  function diff(a, b, prefix = '') {
    const out = [];
    const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
    for (const k of keys) {
      if (['notes', 'sources', 'statusLabel', 'year', 'pit2Share', 'childRelief', 'smallContractLimit', 'employer', 'scaleIfRejected', 'zusLimitNote'].includes(k)) continue;
      const va = a ? a[k] : undefined; const vb = b ? b[k] : undefined;
      if (vb === undefined) continue;
      if (k === 'scale') { if (JSON.stringify(va) !== JSON.stringify(vb)) out.push({ key: prefix + k, from: scaleLabel(va), to: scaleLabel(vb) }); continue; }
      if (vb && typeof vb === 'object' && !Array.isArray(vb)) { out.push(...diff(va || {}, vb, prefix + k + '.')); continue; }
      if (JSON.stringify(va) !== JSON.stringify(vb)) out.push({ key: prefix + k, from: va, to: vb });
    }
    return out;
  }

  function scaleLabel(scale) {
    if (!Array.isArray(scale)) return '—';
    let prev = 0;
    return scale.map((b) => { const s = b.upTo == null ? `${Math.round(b.rate * 100)}% powyżej ${fmtInt(prev)} zł` : `${Math.round(b.rate * 100)}% do ${fmtInt(b.upTo)} zł`; prev = b.upTo; return s; }).join(', ');
  }

  function fmtInt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }

  const FIELD_LABELS = {
    scale: 'Skala podatkowa', taxReducingAmount: 'Kwota zmniejszająca podatek', freeAmount: 'Kwota wolna', zusLimit: 'Limit 30-krotności (emerytalna i rentowa)',
    avgWage: 'Prognozowane przeciętne wynagrodzenie', minWage: 'Płaca minimalna', minHourly: 'Minimalna stawka godzinowa', youthLimit: 'Limit ulgi dla młodych / PIT-0',
    'kup.monthly': 'KUP pracownicze miesięcznie', 'kup.monthlyIncreased': 'KUP podwyższone miesięcznie', 'kup.annual': 'KUP roczne (1 umowa)', 'kup.annualMulti': 'KUP roczne (kilka umów)',
    'kup.annualIncreased': 'KUP podwyższone roczne', 'kup.annualIncreasedMulti': 'KUP podwyższone roczne (kilka umów)', 'kup.zleceniePct': 'KUP zlecenie (%)', 'kup.autorskiePct': 'KUP autorskie (%)', 'kup.autorskieLimit': 'Limit KUP autorskich',
    'zus.emerytalna': 'Składka emerytalna (pracownik)', 'zus.rentowa': 'Składka rentowa (pracownik)', 'zus.chorobowa': 'Składka chorobowa', 'zus.zdrowotna': 'Składka zdrowotna',
    'solidarity.threshold': 'Próg daniny solidarnościowej', 'solidarity.rate': 'Stawka daniny solidarnościowej', status: 'Status przepisów'
  };

  return { VERSION, YEARS, MONTHS, MONTHS_GEN, MONTHS_LOC, MONTHS_SHORT, forYear, knownYears, sanitize, merge, diff, scaleLabel, FIELD_LABELS };
});
