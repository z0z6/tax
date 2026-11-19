'use strict';
// Testy logiki bez Electrona: node test/run-tests.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const PA = require('../src/renderer/lib/params');
const TX = require('../src/renderer/lib/tax');
const PS = require('../src/renderer/lib/payslip');
const PRIV = require('../src/renderer/lib/privacy');
const PR = require('../src/renderer/lib/prompts');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); } catch (e) { failed++; console.log('  ✗ ' + name + '\n    ' + (e.stack || e).toString().split('\n').slice(0, 3).join('\n    ')); }
}
const near = (a, b, tol = 0.011, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} oczekiwano ${b}, jest ${a}`);
const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');
const P26 = PA.forYear(2026);
const cum0 = () => ({ zusBase: 0, taxBase: 0, exempt: 0, kupAut: 0 });
const months = (jobId, n, brutto, from = 1) => Array.from({ length: n }, (_, i) => ({ jobId, month: from + i, brutto }));

console.log('Parametry');
test('2026: skala 12/32, próg 120 000, kwota zmniejszająca 3600', () => {
  assert.deepStrictEqual(P26.scale, [{ upTo: 120000, rate: 0.12 }, { upTo: null, rate: 0.32 }]);
  assert.strictEqual(P26.taxReducingAmount, 3600); assert.strictEqual(P26.zusLimit, 282600); assert.strictEqual(P26.minWage, 4806);
});
test('2027: ustawa w toku (12/24/32, 130/150 tys.)', () => {
  const p = PA.forYear(2027);
  assert.strictEqual(p.status, 'pending'); assert.strictEqual(p.scale[0].upTo, 130000); assert.strictEqual(p.scale[1].rate, 0.24); assert.strictEqual(p.minWage, 4950);
});
test('rok spoza tabeli – najbliższy znany z ostrzeżeniem', () => { const p = PA.forYear(2031); assert.strictEqual(p.status, 'unknown'); assert.strictEqual(p.year, 2031); });
test('sanitize odrzuca śmieci i przelicza procenty', () => {
  const s = PA.sanitize({ scale: [{ upTo: 130000, rate: 12 }, { upTo: null, rate: 32 }], zusLimit: 'abc', minWage: '4 950', hack: 1, sources: [{ url: 'javascript:alert(1)' }, { title: 'gov', url: 'https://www.gov.pl' }] });
  assert.deepStrictEqual(s.scale, [{ upTo: 130000, rate: 0.12 }, { upTo: null, rate: 0.32 }]);
  assert.strictEqual(s.zusLimit, undefined); assert.strictEqual(s.minWage, 4950); assert.strictEqual(s.hack, undefined); assert.strictEqual(s.sources.length, 1);
});
test('sanitize odrzuca niemonotoniczną skalę', () => assert.strictEqual(PA.sanitize({ scale: [{ upTo: 150000, rate: 0.12 }, { upTo: 130000, rate: 0.24 }, { upTo: null, rate: 0.32 }] }), null));
test('diff i nadpisania', () => {
  const ov = { 2026: { zusLimit: 290000 } };
  assert.strictEqual(PA.forYear(2026, ov).zusLimit, 290000);
  const d = PA.diff(P26, { zusLimit: 290000, scale: P26.scale });
  assert.deepStrictEqual(d.map((x) => x.key), ['zusLimit']);
});
test('plik params/params.json jest poprawny i zgodny z wbudowanymi', () => {
  const j = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'params', 'params.json'), 'utf8'));
  assert.ok(j.version && j.years && j.years['2026']);
  for (const [y, raw] of Object.entries(j.years)) { const c = PA.sanitize(raw); assert.ok(c, 'rok ' + y); assert.deepStrictEqual(PA.diff(PA.forYear(Number(y)), c), [], 'różnice w ' + y); }
});

console.log('Skala podatkowa');
test('podatek 2026', () => {
  assert.strictEqual(TX.scaleTax(30000, P26), 0);
  near(TX.scaleTax(100000, P26), 8400);
  near(TX.scaleTax(120000, P26), 10800);
  near(TX.scaleTax(150000, P26), 20400);
});
test('podatek 2027 wg ustawy (12/24/32)', () => {
  const p = PA.forYear(2027);
  near(TX.scaleTax(130000, p), 12000); near(TX.scaleTax(150000, p), 16800); near(TX.scaleTax(160000, p), 20000);
});

console.log('Miesiąc – umowa o pracę');
test('8 000 zł brutto, PIT-2 → 5 783,91 zł netto', () => {
  const r = TX.computeMonth({ id: 'a', type: 'etat' }, { month: 1, brutto: 8000 }, cum0(), P26, {});
  near(r.spoleczne, 1096.8); near(r.zdrowotna, 621.29); assert.strictEqual(r.kup, 250); assert.strictEqual(r.podstawa, 6653); assert.strictEqual(r.zaliczka, 498); near(r.netto, 5783.91);
});
test('płaca minimalna 4 806 zł', () => {
  const r = TX.computeMonth({ id: 'a', type: 'etat' }, { month: 1, brutto: 4806 }, cum0(), P26, {});
  near(r.spoleczne, 658.90); near(r.zdrowotna, 373.24); assert.strictEqual(r.zaliczka, 168); near(r.netto, 3605.86);
});
test('część etatu 1/2 – te same koszty 250 zł, niższa podstawa', () => {
  const r = TX.computeMonth({ id: 'a', type: 'etat', fte: '1/2' }, { month: 1, brutto: 2403 }, cum0(), P26, {});
  assert.strictEqual(r.kup, 250); near(r.spoleczne, 329.45); assert.strictEqual(r.zaliczka, 0);
});
test('przekroczenie progu u jednego pracodawcy – część 12%, część 32%', () => {
  const r = TX.computeMonth({ id: 'a', type: 'etat' }, { month: 11, brutto: 20000 }, { zusBase: 200000, taxBase: 110000, exempt: 0, kupAut: 0 }, P26, {});
  // podstawa 20000 − 2742 − 250 = 17008 → 10000 × 12% + 7008 × 32% − 300
  assert.strictEqual(r.podstawa, 17008); assert.strictEqual(r.zaliczka, Math.round(1200 + 7008 * 0.32 - 300)); assert.strictEqual(r.high, 7008);
});
test('limit 30-krotności – emerytalna i rentowa tylko do limitu', () => {
  const r = TX.computeMonth({ id: 'a', type: 'etat' }, { month: 12, brutto: 30000 }, { zusBase: 270000, taxBase: 0, exempt: 0, kupAut: 0 }, P26, {});
  near(r.emerytalna, 12600 * 0.0976); near(r.rentowa, 12600 * 0.015); near(r.chorobowa, 30000 * 0.0245);
});
test('wartości z dokumentu mają pierwszeństwo, różnice są zgłaszane', () => {
  const r = TX.computeMonth({ id: 'a', type: 'etat' }, { month: 1, brutto: 8000, zaliczka: 798 }, cum0(), P26, {});
  assert.strictEqual(r.zaliczka, 798); assert.strictEqual(r.checks[0].field, 'zaliczka'); assert.strictEqual(r.checks[0].calc, 498);
});
test('tylko suma składek społecznych – rozbicie proporcjonalne', () => {
  const r = TX.computeMonth({ id: 'a', type: 'etat' }, { month: 1, brutto: 8000, spoleczne: 1096.8 }, cum0(), P26, {});
  near(r.emerytalna + r.rentowa + r.chorobowa, 1096.8); near(r.emerytalna, 780.8);
});

console.log('Miesiąc – umowa zlecenia i o dzieło');
test('zlecenie 5 000 zł z ZUS (bez chorobowej), bez PIT-2', () => {
  const r = TX.computeMonth({ id: 'b', type: 'zlecenie' }, { month: 1, brutto: 5000 }, cum0(), P26, {});
  near(r.spoleczne, 563); near(r.zdrowotna, 399.33); near(r.kup, 887.4); assert.strictEqual(r.podstawa, 3550); assert.strictEqual(r.zaliczka, 426); near(r.netto, 3611.67);
});
test('zlecenie student do 26 lat – bez ZUS i zdrowotnej', () => {
  const r = TX.computeMonth({ id: 'b', type: 'zlecenie', zusSpoleczne: false, zdrowotna: false }, { month: 1, brutto: 3000 }, cum0(), P26, {});
  assert.strictEqual(r.spoleczne, 0); assert.strictEqual(r.zdrowotna, 0); near(r.kup, 600); assert.strictEqual(r.zaliczka, 288);
});
test('zlecenie zaliczka zawsze 12% (bez względu na próg)', () => {
  const r = TX.computeMonth({ id: 'b', type: 'zlecenie' }, { month: 12, brutto: 20000 }, { zusBase: 0, taxBase: 150000, exempt: 0, kupAut: 0 }, P26, {});
  assert.strictEqual(r.zaliczka, Math.round(r.podstawa * 0.12)); assert.strictEqual(r.high, 0);
});
test('wniosek o 32% (art. 41a) na zleceniu', () => {
  const r = TX.computeMonth({ id: 'b', type: 'zlecenie', rate32: true }, { month: 1, brutto: 5000 }, cum0(), P26, {});
  assert.strictEqual(r.zaliczka, Math.round(3550 * 0.32));
});
test('umowa o dzieło – 20% kosztów, bez składek', () => {
  const r = TX.computeMonth({ id: 'c', type: 'zlecenie', dzielo: true, zusSpoleczne: false, zdrowotna: false }, { month: 1, brutto: 2000 }, cum0(), P26, {});
  near(r.kup, 400); assert.strictEqual(r.zaliczka, 192); near(r.netto, 1808);
});
test('umowa do 200 zł – ryczałt, poza zeznaniem', () => {
  const res = TX.annual({ year: 2026, jobs: [{ id: 's', type: 'zlecenie', small: true, zusSpoleczne: false, zdrowotna: false }], months: [{ jobId: 's', month: 3, brutto: 200 }], today: '2027-01-10' });
  assert.strictEqual(res.small.przychod, 200); assert.strictEqual(res.small.tax, 24); assert.strictEqual(res.podstawa, 0); assert.strictEqual(res.balance, 0);
});

console.log('Rozliczenie roczne');
test('etat 9 000 + zlecenie 5 000 → dopłata 2 556 zł (próg u dwóch płatników)', () => {
  const res = TX.annual({ year: 2026, jobs: [{ id: 'a', type: 'etat', name: 'A' }, { id: 'b', type: 'zlecenie', name: 'B' }], months: [...months('a', 12, 9000), ...months('b', 12, 5000)], today: '2027-01-15' });
  assert.strictEqual(res.podstawa, 132788); assert.strictEqual(res.taxDue, 14892); assert.strictEqual(res.advances, 12336); assert.strictEqual(res.balance, 2556);
  assert.ok(res.crossed); assert.strictEqual(res.crossMonth, 11); assert.strictEqual(res.reasons[0].kind, 'threshold'); assert.strictEqual(res.projectedCount, 0);
});
test('jeden etat 15 000 – pracodawca sam przechodzi na 32%, wynik ≈ 0', () => {
  const res = TX.annual({ year: 2026, jobs: [{ id: 'a', type: 'etat' }], months: months('a', 12, 15000), today: '2027-01-15' });
  assert.ok(res.crossed); assert.ok(Math.abs(res.balance) <= 12, 'saldo ' + res.balance);
});
test('dwa etaty z PIT-2 u obu → dopłata z kwoty zmniejszającej i kosztów', () => {
  const res = TX.annual({ year: 2026, jobs: [{ id: 'a', type: 'etat', pit2: 1 }, { id: 'b', type: 'etat', fte: '1/2', pit2: 1 }], months: [...months('a', 12, 6000), ...months('b', 12, 3000)], today: '2027-01-15' });
  const kinds = res.reasons.map((r) => r.kind);
  assert.ok(kinds.includes('reducing')); assert.strictEqual(res.etat.kupLimit, 4500); assert.strictEqual(res.balance, 3551); // 7043 zł podatku − 3492 zł zaliczek (drugi płatnik zszedł do 0 zł)
});
test('brak PIT-2 → zwrot kwoty zmniejszającej', () => {
  const res = TX.annual({ year: 2026, jobs: [{ id: 'a', type: 'etat', pit2: 0 }], months: months('a', 12, 6000), today: '2027-01-15' });
  near(res.balance, -3600, 12);
});
test('prognoza do grudnia (dane do października) i zalecenie art. 41a', () => {
  const res = TX.annual({ year: 2026, jobs: [{ id: 'a', type: 'etat', name: 'A' }, { id: 'b', type: 'zlecenie', name: 'B' }], months: [...months('a', 10, 9000), ...months('b', 10, 5000)], today: '2026-11-19' });
  assert.strictEqual(res.projectedCount, 4); assert.strictEqual(res.balance, 2556);
  const t = res.tips.find((x) => x.kind === 'rate32' && x.jobId === 'b');
  assert.ok(t && t.newBalance < res.balance);
});
test('luki: kwoty narastające z paska uzupełniają wcześniejsze miesiące', () => {
  const res = TX.annual({ year: 2026, jobs: [{ id: 'a', type: 'etat' }], months: [{ jobId: 'a', month: 10, brutto: 12500, cumPrzychod: 125000, cumZaliczka: 9800 }], today: '2026-11-19' });
  const filled = res.jobs[0].months.filter((m) => m.filled);
  assert.strictEqual(filled.length, 9); near(filled[0].brutto, 12500); near(filled[0].zaliczka, 9800 / 9 - 987 / 9 * 0, 1100);
  assert.strictEqual(res.projectedCount, 2); assert.strictEqual(res.gaps.length, 0);
});
test('luki: brak danych o wcześniejszych miesiącach → ostrzeżenie, „umowa od” uzupełnia', () => {
  const a = TX.annual({ year: 2026, jobs: [{ id: 'a', type: 'etat' }], months: [{ jobId: 'a', month: 9, brutto: 9000 }, { jobId: 'a', month: 11, brutto: 9000 }], today: '2026-11-19' });
  assert.deepStrictEqual(a.gaps, [{ jobId: 'a', firstActual: 9 }]); assert.strictEqual(a.filledCount, 1);
  const b = TX.annual({ year: 2026, jobs: [{ id: 'a', type: 'etat', projection: { mode: 'last', until: 12, from: 1 } }], months: [{ jobId: 'a', month: 9, brutto: 9000 }, { jobId: 'a', month: 11, brutto: 9000 }], today: '2026-11-19' });
  assert.deepStrictEqual(b.gaps, []); assert.strictEqual(b.filledCount, 9); assert.strictEqual(b.projectedCount, 1);
});
test('premia w grudniu w prognozie', () => {
  const base = { year: 2026, today: '2026-11-19' };
  const a = TX.annual({ ...base, jobs: [{ id: 'a', type: 'etat' }], months: months('a', 10, 9000) });
  const b = TX.annual({ ...base, jobs: [{ id: 'a', type: 'etat', projection: { mode: 'last', until: 12, bonuses: [{ month: 12, amount: 9000 }] } }], months: months('a', 10, 9000) });
  assert.ok(b.podstawa > a.podstawa + 7000);
});
test('ulga dla młodych – limit 85 528 zł u wielu płatników', () => {
  const profile = { exemptYouth: true, birthDate: '2003-06-01' };
  const res = TX.annual({ year: 2026, profile, jobs: [{ id: 'a', type: 'etat', exemption: true }, { id: 'b', type: 'zlecenie', exemption: true }], months: [...months('a', 12, 9000), ...months('b', 12, 6000)], today: '2027-01-15' });
  near(res.etat.exempt + res.zlecenie.exempt, 85528, 0.5); assert.ok(res.reasons.some((r) => r.kind === 'exempt')); assert.ok(res.balance > 0);
});
test('ulga dla młodych kończy się w miesiącu 26. urodzin', () => {
  assert.strictEqual(TX.youthUntilMonth('2000-08-15', 2026), 8); assert.strictEqual(TX.youthUntilMonth('2001-01-01', 2026), 13); assert.strictEqual(TX.youthUntilMonth('1999-01-01', 2026), 0);
});
test('wspólne rozliczenie z małżonkiem obniża podatek', () => {
  const res = TX.annual({ year: 2026, profile: { married: true, joint: true, spouseBase: 20000, spouseAdvances: 0 }, jobs: [{ id: 'a', type: 'etat' }, { id: 'b', type: 'zlecenie' }], months: [...months('a', 12, 9000), ...months('b', 12, 5000)], today: '2027-01-15' });
  assert.ok(res.spouse.saving > 3000); assert.strictEqual(res.mode, 'wspólnie z małżonkiem');
});
test('ulga na dwoje dzieci', () => {
  const res = TX.annual({ year: 2026, profile: { children: 2 }, jobs: [{ id: 'a', type: 'etat' }], months: months('a', 12, 7000), today: '2027-01-15' });
  near(res.childRelief, 2224.08); assert.ok(res.balance < -2000);
});
test('koszty autorskie 50%', () => {
  const r = TX.computeMonth({ id: 'a', type: 'etat', autorskiePct: 80 }, { month: 1, brutto: 10000 }, cum0(), P26, {});
  assert.ok(r.kupAut > 3000); assert.ok(r.kup > r.kupAut);
});
test('kalkulator – koszt pracodawcy i rok', () => {
  const c = TX.calculator({ type: 'etat', brutto: 8000, pit2: 1, kup: 'standard' }, P26);
  near(c.employer.emerytalna, 780.8); near(c.employer.rentowa, 520); near(c.cost, 8000 + 780.8 + 520 + 133.6 + 196 + 8, 0.02);
  assert.strictEqual(c.year.crossed, false);
});
test('kalkulator – ostrzeżenie o płacy minimalnej dla części etatu', () => {
  const c = TX.calculator({ type: 'etat', brutto: 2000, fte: '1/2' }, P26);
  assert.ok(c.warnings.length === 1);
});

console.log('Parser pasków');
test('pasek w układzie linii', () => {
  const r = PS.parse(fx('pasek-linie.txt'));
  const f = r.fields;
  assert.strictEqual(f.brutto, 12500); assert.strictEqual(f.emerytalna, 1220); assert.strictEqual(f.rentowa, 187.5); assert.strictEqual(f.chorobowa, 306.25);
  assert.strictEqual(f.zdrowotna, 970.76); assert.strictEqual(f.kup, 250); assert.strictEqual(f.zaliczka, 987); assert.strictEqual(f.ppk, 187.5); assert.strictEqual(f.netto, 8828.49);
  assert.strictEqual(r.period.month, 10); assert.strictEqual(r.period.payMonth, 11); assert.strictEqual(r.kind, 'etat'); assert.strictEqual(r.fte, '1'); assert.strictEqual(r.fields.cumPrzychod, 112000);
  assert.strictEqual(r.employer, 'ALFA SYSTEMY Sp. z o.o.'); assert.strictEqual(r.person, 'Anna Przykładowa'); assert.ok(r.consistent.ok);
});
test('pasek w układzie tabeli (część etatu)', () => {
  const r = PS.parse(fx('pasek-tabela.txt'));
  assert.deepStrictEqual([r.fields.brutto, r.fields.emerytalna, r.fields.rentowa, r.fields.chorobowa, r.fields.zdrowotna, r.fields.kup, r.fields.zaliczka, r.fields.netto], [3200, 312.32, 48, 78.4, 248.52, 250, 1, 2511.76]);
  assert.strictEqual(r.period.month, 9); assert.strictEqual(r.fte, '1/2'); assert.strictEqual(r.pesel, '90010112349'); assert.ok(r.consistent.ok);
});
test('rachunek do umowy zlecenia', () => {
  const r = PS.parse(fx('rachunek-zlecenie.txt'));
  assert.strictEqual(r.kind, 'zlecenie'); assert.strictEqual(r.fields.brutto, 6000); assert.strictEqual(r.fields.zaliczka, 511); assert.strictEqual(r.employer, 'GAMMA EVENTS Sp. z o.o.'); assert.strictEqual(r.period.month, 9);
});
test('prawdziwy wynik OCR: „1:713,75” i rachunek w układzie blokowym', () => {
  const a = PS.parse(fx('ocr-pasek.txt'));
  assert.strictEqual(a.fields.spoleczne, 1713.75); assert.ok(a.consistent.ok);
  const b = PS.parse(fx('ocr-rachunek-blok.txt'));
  assert.deepStrictEqual([b.fields.brutto, b.fields.emerytalna, b.fields.rentowa, b.fields.zdrowotna, b.fields.kup, b.fields.zaliczka, b.fields.netto], [6000, 585.6, 90, 479.3, 1064.88, 511, 4334.1]);
  assert.strictEqual(b.kind, 'zlecenie'); assert.ok(b.consistent.ok);
  const c = PS.parse(fx('ocr-tabela-dzielona.txt'));
  assert.deepStrictEqual([c.fields.brutto, c.fields.emerytalna, c.fields.rentowa, c.fields.chorobowa, c.fields.zdrowotna, c.fields.kup, c.fields.zaliczka], [3200, 312.32, 48, 78.4, 248.52, 250, 1]);
  assert.deepStrictEqual(PS.splitPages([fx('ocr-pasek.txt'), fx('ocr-rachunek-blok.txt'), fx('ocr-tabela-dzielona.txt')]).map((d) => d.pages), [[0], [1], [2]]);
});
test('kwoty w różnych formatach', () => {
  assert.strictEqual(PS.parseAmount('12 345,67'), 12345.67); assert.strictEqual(PS.parseAmount('12.345,67'), 12345.67); assert.strictEqual(PS.parseAmount('12,345.67'), 12345.67); assert.strictEqual(PS.parseAmount('987,00'), 987);
  assert.deepStrictEqual(PS.amountsIn('Składka 9,76% 780,80').map((a) => a.value), [780.8]);
});
test('dzielenie wielu stron na dokumenty', () => {
  const docs = PS.splitPages([fx('pasek-linie.txt'), 'strona 2 – regulamin wynagradzania bez kwot', fx('rachunek-zlecenie.txt')]);
  assert.strictEqual(docs.length, 2); assert.deepStrictEqual(docs[0].pages, [0, 1]);
});
test('odczyt z paska zgadza się z wyliczeniem (bez fałszywych alarmów)', () => {
  const r = PS.parse(fx('pasek-tabela.txt'));
  const m = TX.computeMonth({ id: 'a', type: 'etat', fte: '1/2' }, { month: 9, ...r.fields }, cum0(), P26, {});
  assert.deepStrictEqual(m.checks, []);
});

console.log('Prywatność');
const profile = { firstName: 'Anna', lastName: 'Przykładowa', pesel: '90010112349', address: 'ul. Kwiatowa 5, 00-001 Warszawa' };
const jobs = [{ name: 'ALFA SYSTEMY Sp. z o.o.' }, { name: 'GAMMA EVENTS Sp. z o.o.' }];
const secrets = PRIV.secretsFrom({ profile, jobs });
test('pseudonimizacja paska usuwa dane osobowe i płatników', () => {
  const t = PRIV.pseudonymize(fx('pasek-linie.txt') + '\n' + fx('pasek-tabela.txt') + '\nKonto: PL61 1090 1014 0000 0712 1981 2874', secrets).text;
  assert.deepStrictEqual(PRIV.findLeaks(t, secrets), []);
  assert.ok(!/Przykładow|ALFA|5260250995|90010112349|1090 1014/.test(t));
  assert.ok(/12 500,00/.test(t), 'kwoty zostają');
});
test('strażnik wykrywa PESEL, NIP, konto, odmianę nazwiska i płatnika', () => {
  const kinds = PRIV.findLeaks('Pani Przykładowej, PESEL 90010112349, NIP 526-025-09-95, konto 61 1090 1014 0000 0712 1981 2874, GAMMA', secrets).map((l) => l.kind);
  for (const k of ['imię lub nazwisko', 'PESEL', 'NIP', 'numer konta', 'nazwa płatnika']) assert.ok(kinds.includes(k), k);
});
test('zapytanie o parametry nie zawiera danych osobowych', () => {
  const req = PR.paramsCheck(2026, P26, '2026-11-19');
  assert.deepStrictEqual(PRIV.findLeaks(req.system + req.prompt, secrets), []); assert.ok(req.webSearch);
});
test('zapytanie o odczyt dokumentu po pseudonimizacji jest czyste', () => {
  const anon = PRIV.pseudonymize(fx('rachunek-zlecenie.txt'), secrets).text;
  const req = PR.readPayslip(anon);
  assert.deepStrictEqual(PRIV.findLeaks(req.system + req.prompt, secrets), []);
});
test('normalizacja odpowiedzi AI', () => {
  const n = PR.normalizePayslip(PR.extractJson('```json\n{"kind":"zlecenie","month":9,"year":2026,"fields":{"brutto":"6 000,00","zaliczka":511,"netto":-5,"kup":null}}\n```'));
  assert.strictEqual(n.fields.brutto, 6000); assert.strictEqual(n.fields.netto, undefined); assert.strictEqual(n.kind, 'zlecenie');
  const p = PR.normalizeParams({ year: 2027, status: 'final', scale: [{ upTo: 130000, rate: 0.12 }, { upTo: 150000, rate: 0.24 }, { upTo: null, rate: 0.32 }] }, 2027);
  assert.strictEqual(p.status, 'final');
  assert.throws(() => PR.normalizeParams({ year: 2025 }, 2027));
});

console.log(`\n${passed} OK, ${failed} błędów`);
process.exit(failed ? 1 : 0);
