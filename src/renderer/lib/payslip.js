'use strict';
// Parser tekstu z OCR pasków wynagrodzeń, list płac i rachunków do umów zlecenia.
// Obsługuje układ „etykieta … kwota” (w jednej lub kolejnej linii) i układ tabelaryczny
// (wiersz nagłówków + wiersz kwot). Wynik zawsze do sprawdzenia przez użytkownika.
(function (root, factory) {
  const dep = typeof module === 'object' && module.exports ? { text: require('./text') } : root.PIT;
  const m = factory(dep.text);
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.PIT = Object.assign(root.PIT || {}, { payslip: m });
})(typeof self !== 'undefined' ? self : this, function (T) {
  const AMOUNT = /(?<![\d,.:])-?\d{1,3}(?:[ \u00a0.'’:]\d{3})+[,.]\d{2}(?![\d%])|(?<![\d,.:])-?\d+[,.]\d{2}(?![\d%])/g;

  function parseAmount(s) {
    let t = String(s).replace(/[ \u00a0'’:]/g, '');
    const lastSep = Math.max(t.lastIndexOf(','), t.lastIndexOf('.'));
    if (lastSep >= 0) t = t.slice(0, lastSep).replace(/[.,]/g, '') + '.' + t.slice(lastSep + 1);
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }

  function amountsIn(line) {
    const out = [];
    for (const m of String(line).matchAll(AMOUNT)) {
      const after = line.slice(m.index + m[0].length, m.index + m[0].length + 3);
      if (/^\s*%/.test(after)) continue;
      const v = parseAmount(m[0]);
      if (v != null) out.push({ value: v, pos: m.index + m[0].length / 2, raw: m[0] });
    }
    return out;
  }

  // etykiety pól (na tekście znormalizowanym: małe litery, bez polskich znaków)
  const EXCL_EMPLOYER = /pracodaw|platnik\w*\s*finans|finansowan\w*\s*przez\s*(pracodaw|platnik|zleceniodaw)|zleceniodaw\w*\s*finans/;
  const FIELDS = [
    { key: 'zwolniony', re: /przychod\w*\s*zwoln|zwolnion\w*\s*(z\s*)?(pit|podatk)|ulga\s*dla\s*mlodych|\bpit-?0\b|zwolnienie\s*(pit|z\s*podatku)/ },
    { key: 'kz', re: /kwota\s*zmniejsz|ulga\s*podatkowa|kwota\s*wolna/ },
    { key: 'ppk', re: /ppk[^\n]{0,30}(pracodaw|podmiot|finansowan\w*\s*przez\s*prac\w*dawc)/ },
    { key: 'ppkPrac', re: /ppk/ },
    { key: 'bezZus', re: /(wynagrodzeni\w*|wyn\.?|zasil\w*|swiadczeni\w*)\s*(za\s*czas\s*)?(chorob|niezdoln)|zasilek\s*(chorobowy|opiekunczy|macierzynski)/ },
    { key: 'emerytalna', re: /emeryt|\bemer\b/, zus: true },
    { key: 'rentowa', re: /\brent(ow|\.|\b)/, zus: true },
    { key: 'chorobowa', re: /chorob|\bchor\b/, zus: true },
    { key: 'spoleczne', re: /(skladk\w*|ubezp\w*)\s*(zus|spoleczn|na\s*ubezp\w*\s*spoleczn)|razem\s*zus|zus\s*(pracownika|razem)|suma\s*skladek|skladki\s*razem|ubezpieczenia\s*spoleczne/, zus: true },
    { key: 'zdrowotna', re: /zdrow|\bnfz\b|ub\.?\s*zdr/, zus: true },
    { key: 'kup', re: /koszt\w*\s*uzysk|\bkup\b|koszty\s*przychodu/ },
    { key: 'podstawa', re: /podstaw\w*\s*(opodat|zaliczk|podatk|obliczenia\s*(zaliczki|podatku))/ },
    { key: 'zaliczka', re: /zaliczk|podatek\s*dochod|zal\.?\s*(na\s*)?pit|\bpit\b(?!-?\s*[0-9])|podatek\b|\bpdof\b/ },
    { key: 'netto', re: /do\s*wyp[l1i]aty|kwota\s*do\s*wyp|\bnetto\b|na\s*rek[ea]|do\s*przelewu|kwota\s*przelewu|wyplacono/ },
    { key: 'brutto', re: /razem\s*brutto|brutto\s*razem|wynagrodzeni\w*\s*brutto|suma\s*brutto|przychod\w*\s*(brutto|ogolem|razem)|kwota\s*brutto|razem\s*przychod|wartosc\s*rachunku|kwota\s*rachunku|kwota\s*wynagrodzenia|razem\s*wynagrodzenie|ogolem\s*brutto|\bbrutto\b|\bprzychod\b|razem\s*skladniki/ },
    { key: 'zasadnicze', re: /wynagrodzeni\w*\s*zasadnicz|pensja\s*zasadnicz|placa\s*zasadnicz|stawka\s*miesieczna/ }
  ];

  function labelsIn(nline) {
    const hits = [];
    for (const f of FIELDS) {
      const m = nline.match(f.re);
      if (!m) continue;
      if (f.zus && EXCL_EMPLOYER.test(nline)) continue;
      if (f.key === 'zaliczka' && (/zwoln|kwota\s*zmniejsz|ulga|podstaw/.test(nline))) continue;
      if (f.key === 'brutto' && /podstaw\w*\s*wymiar|zasadnicz/.test(nline) && !/razem|ogolem|suma/.test(nline)) continue;
      if (f.key === 'chorobowa' && FIELDS[4].re.test(nline)) continue;
      if (f.key === 'ppkPrac' && FIELDS[2].re.test(nline)) continue;
      hits.push({ key: f.key, pos: m.index });
    }
    // jedna etykieta na pozycję – wygrywa pierwsza (bardziej szczegółowa) z listy
    const seen = new Set();
    return hits.filter((h) => { const k = Math.round(h.pos / 3); if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.pos - b.pos);
  }

  const MONTH_RE = [
    ['styczen', 1], ['stycznia', 1], ['luty', 2], ['lutego', 2], ['marzec', 3], ['marca', 3], ['kwiecien', 4], ['kwietnia', 4], ['maj', 5], ['maja', 5],
    ['czerwiec', 6], ['czerwca', 6], ['lipiec', 7], ['lipca', 7], ['sierpien', 8], ['sierpnia', 8], ['wrzesien', 9], ['wrzesnia', 9],
    ['pazdziernik', 10], ['pazdziernika', 10], ['listopad', 11], ['listopada', 11], ['grudzien', 12], ['grudnia', 12]
  ];

  function findPeriod(lines) {
    const res = { month: null, year: null, payMonth: null, payYear: null, how: '' };
    const monthName = (l) => {
      for (const [n, k] of MONTH_RE) { const m = l.match(new RegExp(`\\b${n}\\b\\s*(20\\d{2})?`)); if (m) return { month: k, year: m[1] ? Number(m[1]) : null }; }
      return null;
    };
    const numeric = (l) => {
      let m = l.match(/(?<![\d.])(0?[1-9]|1[0-2])\s*[./-]\s*(20\d{2})(?![\d.])/);
      if (m) return { month: Number(m[1]), year: Number(m[2]) };
      m = l.match(/(?<![\d.])(20\d{2})\s*[./-]\s*(0?[1-9]|1[0-2])(?![\d./-])/);
      if (m) return { month: Number(m[2]), year: Number(m[1]) };
      m = l.match(/(?<!\d)(\d{1,2})[./-](\d{1,2})[./-](20\d{2})/);
      if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return { month: Number(m[2]), year: Number(m[3]), day: Number(m[1]) };
      return null;
    };
    for (const l of lines) {
      if (res.payMonth == null && /data\s*wyp[l1]a|wyplacono|dzien\s*wyp[l1]a|data\s*przelewu|termin\s*wyp/.test(l)) {
        const d = numeric(l) || monthName(l);
        if (d) { res.payMonth = d.month; res.payYear = d.year; }
      }
      if (res.month == null && /\bza\b|okres|miesiac|lista\s*plac|rozlicz|m-c|pasek/.test(l) && !/data\s*wyp/.test(l)) {
        const d = monthName(l) || numeric(l);
        if (d) { res.month = d.month; res.year = d.year; res.how = 'okres'; }
      }
    }
    if (res.month == null) {
      for (const l of lines) { const d = monthName(l); if (d && d.year) { res.month = d.month; res.year = d.year; res.how = 'nazwa miesiąca'; break; } }
    }
    if (res.month == null) {
      for (const l of lines) { const d = numeric(l); if (d) { res.month = d.month; res.year = d.year; res.how = 'data w dokumencie'; break; } }
    }
    if (!res.year) { const y = lines.join(' ').match(/\b(20[2-3]\d)\b/); if (y) res.year = Number(y[1]); }
    return res;
  }

  function findType(n) {
    if (/umow\w*\s*o\s*dzielo|rachunek\s*do\s*umowy\s*o\s*dzielo/.test(n)) return 'dzielo';
    if (/umow\w*\s*(-\s*)?zleceni|rachunek\s*(do|za)\s*umow|zleceniobior|zleceniodaw/.test(n)) return 'zlecenie';
    if (/umow\w*\s*o\s*prac|lista\s*plac|pasek|pracownik|etat|stanowisko|zasadnicz|urlop/.test(n)) return 'etat';
    return null;
  }

  function findFte(n) {
    let m = n.match(/wymiar\w*\s*(etatu|czasu\s*pracy)?\s*:?\s*(\d)\s*\/\s*(\d)/) || n.match(/(\d)\s*\/\s*(\d)\s*etatu/);
    if (m) { const a = m[m.length - 2]; const b = m[m.length - 1]; if (Number(b) > 0 && Number(a) <= Number(b)) return a === b ? '1' : `${a}/${b}`; }
    m = n.match(/wymiar\w*\s*(etatu|czasu\s*pracy)?\s*:?\s*(0[,.]\d+|1[,.]0+|1)\b/);
    if (m) { const v = Number(m[2].replace(',', '.')); if (v > 0 && v <= 1) return v === 1 ? '1' : String(v); }
    if (/pol\s*etatu/.test(n)) return '1/2';
    return null;
  }

  function findParty(origLines, normLines, re) {
    for (let i = 0; i < normLines.length; i++) {
      const m = normLines[i].match(re);
      if (!m) continue;
      let rest = origLines[i].slice(m.index + m[0].length).replace(/^[\s:.\-–]+/, '').trim();
      rest = rest.replace(AMOUNT, '').replace(/\s{2,}.*$/, '').trim();
      if (rest.length < 3 && origLines[i + 1]) rest = origLines[i + 1].replace(AMOUNT, '').replace(/\s{2,}.*$/, '').trim();
      if (rest.length >= 3) return rest.slice(0, 120);
    }
    return '';
  }

  function parse(text) {
    const orig = String(text || '').split(/\r?\n/).map((l) => l.replace(/\s+$/, ''));
    const norm = orig.map((l) => T.strip(l.toLowerCase()).replace(/[|]/g, ' '));
    const n = norm.join('\n');
    const found = {};
    const how = {};
    const set = (k, v, why) => { if (v == null || found[k] != null) return; found[k] = Math.abs(v); how[k] = why; };

    // układ blokowy (OCR rozdzielił kolumny): najpierw kilka linii z samymi etykietami, potem tyle samo linii z samymi kwotami
    const consumed = new Set();
    for (let i = 0; i < norm.length;) {
      const labs = []; let j = i;
      while (j < norm.length) {
        if (!norm[j].trim()) { j++; continue; }
        const L = labelsIn(norm[j]);
        if (L.length && !amountsIn(orig[j]).length && !/narastaj/.test(norm[j])) { labs.push({ key: L[0].key, line: j }); j++; } else break;
      }
      if (labs.length >= 3) {
        const amts = []; let k = j;
        while (k < norm.length) {
          if (!norm[k].trim()) { k++; continue; }
          const A = amountsIn(orig[k]);
          if (!labelsIn(norm[k]).length && A.length === 1) { amts.push({ v: A[0].value, line: k }); k++; } else break;
        }
        if (amts.length === labs.length) {
          labs.forEach((l, n) => { set(l.key, amts[n].v, 'blok'); consumed.add(l.line); consumed.add(amts[n].line); });
          i = k; continue;
        }
      }
      i = Math.max(i + 1, j);
    }

    for (let i = 0; i < norm.length; i++) {
      const nl = norm[i];
      if (consumed.has(i)) continue;
      if (/narastaj|od\s*poczatku\s*roku|w\s*roku\s*biez/.test(nl)) {
        // kwoty narastające od początku roku – pozwalają uzupełnić miesiące bez pasków
        const a = amountsIn(orig[i]);
        const v = a.length ? a[a.length - 1].value : null;
        if (v != null) {
          if (/zaliczk|podatek/.test(nl)) set('cumZaliczka', v, 'narastająco');
          else if (/skladk|zus|spoleczn/.test(nl)) set('cumSpoleczne', v, 'narastająco');
          else if (/podstaw/.test(nl)) set('cumPodstawa', v, 'narastająco');
          else if (/przychod|brutto|wynagrodz/.test(nl)) set('cumPrzychod', v, 'narastająco');
        }
        continue;
      }
      const labels = labelsIn(nl);
      if (!labels.length) continue;
      const amts = amountsIn(orig[i]);
      if (labels.length >= 2 && amts.length < labels.length) {
        // układ tabelaryczny – szukamy wiersza kwot pod nagłówkami
        for (let j = i + 1; j <= Math.min(i + 3, norm.length - 1); j++) {
          const a2 = amountsIn(orig[j]);
          if (labelsIn(norm[j]).length >= 2) break;
          if (a2.length >= Math.min(2, labels.length)) {
            const used = new Set();
            const cells = [...orig[i].matchAll(/\S+(?: \S+)*/g)].map((c) => ({ a: c.index, b: c.index + c[0].length }));
            const posOf = (h) => { const c = cells.find((x) => h.pos >= x.a && h.pos < x.b + 1); return c ? (c.a + c.b) / 2 : h.pos; };
            if (a2.length === labels.length) labels.forEach((h, k) => set(h.key, a2[k].value, 'tabela'));
            else for (const h of labels) {
              let best = null; let bd = Infinity;
              a2.forEach((a, k) => { if (used.has(k)) return; const d = Math.abs(a.pos - posOf(h)); if (d < bd) { bd = d; best = k; } });
              if (best != null && bd < 25) { used.add(best); set(h.key, a2[best].value, 'tabela'); }
            }
            break;
          }
        }
        if (amts.length) set(labels[labels.length - 1].key, amts[amts.length - 1].value, 'linia');
        continue;
      }
      const h = labels[0];
      if (amts.length) { set(h.key, amts[amts.length - 1].value, 'linia'); continue; }
      for (let j = i + 1; j <= Math.min(i + 2, norm.length - 1); j++) {
        if (labelsIn(norm[j]).length) break;
        const a2 = amountsIn(orig[j]);
        if (a2.length) { set(h.key, a2[0].value, 'linia niżej'); break; }
      }
    }

    // kwoty pochodne i kontrola spójności
    const f = { ...found };
    const derived = {};
    if (f.spoleczne == null && (f.emerytalna != null || f.rentowa != null)) { f.spoleczne = round2((f.emerytalna || 0) + (f.rentowa || 0) + (f.chorobowa || 0)); derived.spoleczne = true; }
    if (f.brutto == null && f.netto != null && f.zaliczka != null && f.zdrowotna != null && f.spoleczne != null) {
      f.brutto = round2(f.netto + f.spoleczne + f.zdrowotna + f.zaliczka + (f.ppkPrac || 0)); derived.brutto = true;
    }
    if (f.brutto == null && f.zasadnicze != null) { f.brutto = f.zasadnicze; derived.brutto = true; }
    let consistent = null;
    if (f.brutto != null && f.netto != null && f.spoleczne != null && f.zdrowotna != null && f.zaliczka != null) {
      const diff = round2(f.brutto - f.spoleczne - f.zdrowotna - f.zaliczka - (f.ppkPrac || 0) - f.netto);
      consistent = { diff, ok: Math.abs(diff) <= 1.5 };
    }

    const period = findPeriod(norm);
    const kind = findType(n);
    let employer = findParty(orig, norm, /(pracodawca|platnik|zleceniodawca|zamawiajacy|nazwa\s*(firmy|pracodawcy|platnika)|zaklad\s*pracy|firma)\b/);
    if (!employer) {
      const i = norm.findIndex((l) => /\b(sp\.?\s*z\s*o\.?\s*o|s\.\s*a\.|sp\.\s*k\.|sp\.\s*j\.|spolka|s\.c\.)|urzad|szkola|szpital|uniwersytet|gmina|fundacja|stowarzyszenie|przedszkole|osrodek/.test(l));
      if (i >= 0) employer = orig[i].replace(/\s{2,}.*$/, '').trim();
    }
    const person = findParty(orig, norm, /(pracownik|zleceniobiorca|wykonawca|imie\s*i\s*nazwisko|nazwisko\s*i\s*imie)\b/);
    const peselM = String(text).replace(/\s/g, '').match(/(?<!\d)\d{11}(?!\d)/g) || [];
    const pesel = peselM.find((p) => T.peselValid(p)) || '';
    const fields = Object.keys(found).filter((k) => k !== 'zasadnicze' && !/^cum/.test(k));
    return {
      fields: f, how, derived, consistent, period, kind, fte: findFte(n), employer: cleanParty(employer), person: cleanPerson(person), pesel,
      isPit11: /pit\s*-?\s*11\b/.test(n), score: fields.length, looksLikePayslip: fields.length >= 2 || (f.brutto != null && f.netto != null)
    };
  }

  function cleanParty(s) { return String(s || '').replace(/\b(NIP|REGON|KRS)\b.*$/i, '').replace(/[,;]+$/, '').trim(); }
  function cleanPerson(s) {
    const t = String(s || '').replace(/\b(PESEL|nr|stanowisko|dział)\b.*$/i, '').replace(/[^\p{L}\s\-]/gu, ' ').replace(/\s+/g, ' ').trim();
    const w = t.split(' ').filter((x) => /^\p{Lu}/u.test(x));
    return w.length >= 2 && w.length <= 4 ? w.join(' ') : '';
  }
  function round2(x) { return Math.round(x * 100) / 100; }

  // dzielenie wyniku OCR wielu stron na dokumenty (np. PDF z 12 paskami)
  function splitPages(pageTexts) {
    const docs = [];
    for (let i = 0; i < pageTexts.length; i++) {
      const p = parse(pageTexts[i]);
      const last = docs[docs.length - 1];
      if (last && p.score < 2 && p.period.month == null) { last.text += '\n\n' + pageTexts[i]; last.pages.push(i); last.parsed = parse(last.text); continue; }
      docs.push({ text: pageTexts[i], pages: [i], parsed: p });
    }
    return docs;
  }

  return { parse, splitPages, parseAmount, amountsIn, labelsIn };
});
