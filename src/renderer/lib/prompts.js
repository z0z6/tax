'use strict';
// Zadania dla AI (Claude). Do modelu trafiają wyłącznie:
//  • paramsCheck – pytanie o przepisy (bez żadnych danych podatnika),
//  • readPayslip – tekst paska po pseudonimizacji (bez nazwisk, PESEL, NIP, kont, adresów, nazw płatników).
(function (root, factory) {
  const dep = typeof module === 'object' && module.exports ? { params: require('./params') } : root.PIT;
  const m = factory(dep.params);
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.PIT = Object.assign(root.PIT || {}, { prompts: m });
})(typeof self !== 'undefined' ? self : this, function (PARAMS) {
  const ROLE = 'Jesteś doradcą podatkowym specjalizującym się w polskim podatku dochodowym od osób fizycznych (PIT) i składkach ZUS pracowników oraz zleceniobiorców. Odpowiadasz rzeczowo, po polsku, wyłącznie na podstawie aktualnych przepisów i oficjalnych źródeł (podatki.gov.pl, gov.pl, zus.pl, isap.sejm.gov.pl, Dziennik Ustaw, Monitor Polski).';

  function paramsCheck(year, current, today) {
    const cur = current || PARAMS.forYear(year);
    const known = {
      scale: cur.scale, taxReducingAmount: cur.taxReducingAmount, freeAmount: cur.freeAmount, zusLimit: cur.zusLimit, avgWage: cur.avgWage,
      minWage: cur.minWage, minHourly: cur.minHourly, youthLimit: cur.youthLimit, kup: cur.kup, zus: { emerytalna: cur.zus.emerytalna, rentowa: cur.zus.rentowa, chorobowa: cur.zus.chorobowa, zdrowotna: cur.zus.zdrowotna },
      solidarity: cur.solidarity, status: cur.status, statusLabel: cur.statusLabel
    };
    return {
      task: 'params',
      webSearch: true,
      system: ROLE,
      prompt: `Dzisiaj jest ${today || new Date().toISOString().slice(0, 10)}. Sprawdź w internecie (wyszukiwanie), jakie parametry obowiązują dla dochodów pracowników i zleceniobiorców rozliczanych według skali podatkowej w roku podatkowym ${year} w Polsce.

Aplikacja ma obecnie zapisane takie wartości:
\`\`\`json
${JSON.stringify(known, null, 1)}
\`\`\`

Zweryfikuj każdą z nich, w szczególności:
1. skalę podatkową (progi i stawki) – czy w ${year} r. obowiązuje, czy jest projekt/ustawa w toku (uchwalona? podpisana przez Prezydenta? zawetowana? opublikowana w Dz.U.?);
2. kwotę zmniejszającą podatek i kwotę wolną;
3. limit rocznej podstawy składek emerytalno-rentowych (30-krotność) i prognozowane przeciętne wynagrodzenie;
4. płacę minimalną i minimalną stawkę godzinową;
5. pracownicze koszty uzyskania przychodu (miesięczne i roczne limity), koszty dla zleceń (20%) i autorskie (50%, limit);
6. stawki składek pracownika (emerytalna, rentowa, chorobowa, zdrowotna);
7. limit przychodów zwolnionych (ulga dla młodych, na powrót, 4+, dla seniorów);
8. daninę solidarnościową (próg, stawka).

Zasady:
- „status”: "final" gdy przepisy obowiązują/są ostatecznie uchwalone i opublikowane, "pending" gdy ustawa czeka na podpis lub publikację, "projected" gdy to tylko prognoza/projekt.
- Jeżeli czegoś nie da się potwierdzić, zostaw obecną wartość i opisz to w "notes".
- Stawki podawaj jako ułamki (12% = 0.12). Kwoty w złotych jako liczby.
- W "scale" ostatni przedział ma "upTo": null.
- Podaj źródła (pełne adresy https), najlepiej oficjalne.

Odpowiedz WYŁĄCZNIE blokiem \`\`\`json w formacie:
{"year": ${year}, "status": "final|pending|projected", "statusLabel": "krótki opis stanu prawnego po polsku", "scale": [{"upTo": 120000, "rate": 0.12}, {"upTo": null, "rate": 0.32}], "taxReducingAmount": 3600, "freeAmount": 30000, "zusLimit": 0, "avgWage": 0, "minWage": 0, "minHourly": 0, "youthLimit": 0, "kup": {"monthly": 250, "monthlyIncreased": 300, "annual": 3000, "annualMulti": 4500, "annualIncreased": 3600, "annualIncreasedMulti": 5400, "zleceniePct": 0.2, "autorskiePct": 0.5, "autorskieLimit": 120000}, "zus": {"emerytalna": 0.0976, "rentowa": 0.015, "chorobowa": 0.0245, "zdrowotna": 0.09}, "solidarity": {"threshold": 1000000, "rate": 0.04}, "notes": ["…"], "sources": [{"title": "…", "url": "https://…"}]}`
    };
  }

  function normalizeParams(json, year) {
    if (!json || typeof json !== 'object') throw new Error('Model nie zwrócił parametrów.');
    if (json.year && Number(json.year) !== Number(year)) throw new Error(`Model zwrócił parametry dla innego roku (${json.year}).`);
    const clean = PARAMS.sanitize(json);
    if (!clean) throw new Error('Odpowiedź modelu nie zawiera poprawnych parametrów.');
    return clean;
  }

  const FIELD_HELP = {
    brutto: 'przychód brutto w miesiącu (suma składników podlegających opodatkowaniu, bez wpłaty PPK pracodawcy)',
    bezZus: 'część brutto niepodlegająca składkom ZUS (wynagrodzenie chorobowe, zasiłki)',
    ppk: 'wpłata PPK finansowana przez pracodawcę (doliczana do przychodu)',
    emerytalna: 'składka emerytalna pracownika', rentowa: 'składka rentowa pracownika', chorobowa: 'składka chorobowa pracownika',
    spoleczne: 'suma składek społecznych pracownika', zdrowotna: 'składka zdrowotna', kup: 'koszty uzyskania przychodu',
    podstawa: 'podstawa opodatkowania (zaokrąglona)', zaliczka: 'zaliczka na podatek dochodowy pobrana w tym miesiącu', netto: 'kwota do wypłaty',
    zwolniony: 'przychód zwolniony z PIT (ulga dla młodych itp.)'
  };

  function readPayslip(anonText) {
    return {
      task: 'payslip',
      webSearch: false,
      system: ROLE + ' Odczytujesz kwoty z tekstu rozpoznanego OCR (mogą w nim być błędy, np. O zamiast 0, przesunięte kolumny). Dane osobowe zostały usunięte i zastąpione znacznikami {{…}} – nie próbuj ich odtwarzać.',
      prompt: `Poniżej tekst z OCR dokumentu płacowego (pasek wynagrodzenia, lista płac lub rachunek do umowy zlecenia).

<<<
${String(anonText || '').slice(0, 12000)}
>>>

Ustal:
- rodzaj umowy: "etat" (umowa o pracę), "zlecenie" (umowa zlecenia) albo "dzielo" (umowa o dzieło);
- miesiąc i rok, ZA który jest wynagrodzenie, oraz – jeśli podano – miesiąc i rok WYPŁATY;
- wymiar etatu (np. "1", "1/2", "3/4"), jeśli podano;
- kwoty (liczby w złotych, kropka dziesiętna): ${Object.entries(FIELD_HELP).map(([k, v]) => `${k} – ${v}`).join('; ')}.
Pomiń kwoty narastające od początku roku i składki finansowane przez pracodawcę (poza PPK pracodawcy). Jeżeli kwoty nie ma w dokumencie, wpisz null – NIE zgaduj. Sprawdź spójność: brutto − składki społeczne − zdrowotna − zaliczka − ewentualne PPK pracownika ≈ do wypłaty.

Odpowiedz WYŁĄCZNIE blokiem \`\`\`json:
{"kind": "etat|zlecenie|dzielo", "month": 10, "year": 2026, "payMonth": 11, "payYear": 2026, "fte": "1", "fields": {"brutto": 0, "bezZus": null, "ppk": null, "emerytalna": 0, "rentowa": 0, "chorobowa": 0, "spoleczne": 0, "zdrowotna": 0, "kup": 0, "podstawa": 0, "zaliczka": 0, "netto": 0, "zwolniony": null}, "uwagi": "krótko: co było nieczytelne"}`
    };
  }

  function normalizePayslip(json) {
    if (!json || typeof json !== 'object') throw new Error('Model nie zwrócił danych.');
    const f = {};
    for (const k of Object.keys(FIELD_HELP)) {
      const v = json.fields ? json.fields[k] : undefined;
      const n = v == null || v === '' ? null : Number(String(v).replace(/\s/g, '').replace(',', '.'));
      if (n != null && Number.isFinite(n) && n >= 0 && n < 10000000) f[k] = Math.round(n * 100) / 100;
    }
    const mon = (x) => { const n = Number(x); return n >= 1 && n <= 12 ? n : null; };
    const yr = (x) => { const n = Number(x); return n >= 2000 && n <= 2100 ? n : null; };
    return {
      kind: ['etat', 'zlecenie', 'dzielo'].includes(json.kind) ? json.kind : null,
      month: mon(json.month), year: yr(json.year), payMonth: mon(json.payMonth), payYear: yr(json.payYear),
      fte: typeof json.fte === 'string' && /^(1|0[.,]\d+|\d\/\d)$/.test(json.fte.trim()) ? json.fte.trim() : null,
      fields: f, notes: typeof json.uwagi === 'string' ? json.uwagi.slice(0, 400) : ''
    };
  }

  function extractJson(text) {
    if (!text) throw new Error('Pusta odpowiedź modelu.');
    const blocks = [...String(text).matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]);
    for (const t of [...blocks.reverse(), text]) {
      try { return JSON.parse(t.trim()); } catch (_) { /* dalej */ }
      const s = Math.min(...[t.indexOf('{'), t.indexOf('[')].filter((x) => x >= 0));
      if (!isFinite(s)) continue;
      const e = t.lastIndexOf(t[s] === '{' ? '}' : ']');
      if (e > s) { try { return JSON.parse(t.slice(s, e + 1)); } catch (_) { /* dalej */ } }
    }
    throw new Error('Nie udało się odczytać odpowiedzi modelu jako JSON.');
  }

  return { ROLE, paramsCheck, normalizeParams, readPayslip, normalizePayslip, extractJson, FIELD_HELP };
});
