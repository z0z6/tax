'use strict';
// Ochrona danych osobowych podatnika.
//  • pseudonymize() – usuwa z tekstu (np. odczytu paska wynagrodzenia) imię i nazwisko (z odmianą),
//    PESEL, NIP, numery kont, adresy, telefony, e-maile i nazwy płatników – zamienia je na znaczniki {{…}}.
//  • findLeaks()   – „strażnik”: sprawdza KAŻDY tekst przed wysłaniem do chmury; wykrycie = blokada.
// Kwoty wynagrodzeń same w sobie nie identyfikują osoby i mogą zostać w tekście.
(function (root, factory) {
  const dep = typeof module === 'object' && module.exports ? { text: require('./text') } : root.PIT;
  const m = factory(dep.text);
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.PIT = Object.assign(root.PIT || {}, { privacy: m });
})(typeof self !== 'undefined' ? self : this, function (T) {
  const SUFFIXES = '(?:a|y|i|ę|ą|o|u|e|em|ie|owi|om|ami|ach|ów|ego|emu|ej|owie|ek|ka|ki|ce|kę|kiem|ku|ci|cie|zie|rze)?';
  const UP = /^[A-ZŁŚŻŹĆŃÓĘĄ]/;
  const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const LABELS = { OSOBA: 'imię lub nazwisko', PESEL: 'PESEL', NIP: 'NIP', KONTO: 'numer konta', ADRES: 'adres', EMAIL: 'adres e-mail', TELEFON: 'telefon', PLATNIK: 'nazwa płatnika', DATA_UR: 'data urodzenia' };

  function nameTokens(name) {
    return String(name || '').split(/[\s\-]+/).map((t) => t.replace(/[^\p{L}]/gu, '')).filter((t) => t.length >= 3);
  }
  function namePattern(token) {
    let stem = token.replace(/[aeiouyąęó]+$/i, '');
    if (stem.length < 3) stem = token;
    if (/(ek|eł|ec)$/i.test(token) && token.length >= 4) stem = token.slice(0, -2);
    if (stem.length >= 5) return `${esc(stem.slice(0, -1))}\\p{L}{0,6}`;
    if (stem.length >= 4) return `${esc(stem)}\\p{L}{0,5}`;
    return `${esc(token)}${SUFFIXES}`;
  }
  const nameRegex = (token) => new RegExp(`(?<![\\p{L}{])${namePattern(token)}(?![\\p{L}}])`, 'giu');

  // słowa z nazw firm, których nie warto traktować jako sekret (zbyt ogólne)
  const GENERIC_WORDS = /^(sp|spółka|spolka|zoo|z|o|s\.?a|sa|sk|sj|sc|polska|poland|group|grupa|firma|przedsiębiorstwo|usługi|uslugi|handel|serwis|centrum|system|systemy|services|consulting|solutions|holding|the|and|i|oraz|nr|szkoła|urząd|gmina)$/i;

  function secretsFrom({ profile, jobs, extra } = {}) {
    const p = profile || {};
    const list = [];
    const add = (value, ph, kind) => { const v = String(value || '').trim(); if (v.length >= 2) list.push({ value: v, ph, kind: kind || 'text' }); };
    const fullName = [p.firstName, p.lastName].filter(Boolean).join(' ');
    if (fullName.includes(' ')) { add(fullName, 'OSOBA'); add([p.lastName, p.firstName].join(' '), 'OSOBA'); }
    for (const t of nameTokens(p.firstName)) add(t, 'OSOBA', 'name');
    for (const t of nameTokens(p.lastName)) add(t, 'OSOBA', 'name');
    for (const t of nameTokens(p.spouseName)) add(t, 'OSOBA', 'name');
    if (p.pesel) add(String(p.pesel).replace(/\D/g, ''), 'PESEL', 'digits');
    for (const v of T.dateVariants(p.birthDate)) add(v, 'DATA_UR');
    add(p.address, 'ADRES');
    if (p.address) { const pc = p.address.match(/\d{2}-\d{3}/); if (pc) add(pc[0], 'ADRES'); const st = p.address.match(/(?:ul\.|ulica|al\.|os\.|pl\.)?\s*([\p{L}][\p{L}.\- ]{2,30}?)\s+\d/iu); if (st) add(st[1].trim(), 'ADRES'); }
    for (const j of jobs || []) {
      if (!j || !j.name) continue;
      add(j.name, 'PLATNIK');
      const words = String(j.name).split(/[\s,.\-"„”]+/).filter((w) => w.length >= 4 && !GENERIC_WORDS.test(w));
      for (const w of words) add(w, 'PLATNIK', 'word');
    }
    for (const e of extra || []) add(e.value, e.ph || 'OSOBA', e.kind || 'text');
    return list.sort((a, b) => b.value.length - a.value.length);
  }

  function nipValid(s) {
    const d = String(s).replace(/\D/g, '');
    if (d.length !== 10) return false;
    const w = [6, 5, 7, 2, 3, 4, 5, 6, 7];
    const sum = w.reduce((a, x, i) => a + x * Number(d[i]), 0);
    return sum % 11 === Number(d[9]);
  }

  const GENERIC = [
    ['KONTO', /\b(?:PL\s?)?\d{2}(?:[  ]?\d{4}){6}\b/g],
    ['PESEL', /(?<!\d)\d{11}(?!\d)/g],
    ['NIP', /\bNIP\s*:?\s*(?:PL)?\s*[\d\- ]{10,13}/gi],
    ['NIP', /(?<!\d)\d{3}-\d{3}-\d{2}-\d{2}(?!\d)|(?<!\d)\d{3}-\d{2}-\d{2}-\d{3}(?!\d)/g],
    ['REGON', /\bREGON\s*:?\s*\d{9,14}/gi],
    ['EMAIL', /[\w.+-]+@[\w-]+\.[\w.]+/g],
    ['TELEFON', /(?:\+48[\s-]?)?(?<!\d)\d{3}[\s-]\d{3}[\s-]\d{3}(?!\d)/g],
    ['ADRES', /\b\d{2}-\d{3}(?:\s+[A-ZŁŚŻŹĆŃÓĘĄ][\p{L}-]+){0,3}/gu],
    ['ADRES', /\b(?:ul\.|ulica|ulicy|al\.|aleja|alei|os\.|osiedle|pl\.|plac)\s+[^\n,;]{2,40}?\s\d+[a-zA-Z]?(?:\s*\/\s*\d+[a-zA-Z]?)?/giu],
    ['OSOBA', /\b(?:pracownik|zleceniobiorca|wykonawca|imię i nazwisko|nazwisko i imię|pan|pani)\s*:?\s+[A-ZŁŚŻŹĆŃÓĘĄ][\p{L}-]+(?:\s+[A-ZŁŚŻŹĆŃÓĘĄ][\p{L}-]+){0,2}/giu],
    ['PLATNIK', /\b(?:pracodawca|płatnik|zleceniodawca|zamawiający|firma)\s*:?\s+[^\n]{3,60}/giu]
  ];

  function applySecret(out, s, mark) {
    if (s.kind === 'name') return out.replace(nameRegex(s.value), (m) => (UP.test(m) ? mark(s.ph, m) : m));
    if (s.kind === 'digits') return out.replace(new RegExp(s.value.split('').join('\\s?'), 'g'), (m) => mark(s.ph, m));
    if (s.kind === 'word') return out.replace(new RegExp(`(?<![\\p{L}{])${esc(s.value)}(?![\\p{L}}])`, 'giu'), (m) => mark(s.ph, m));
    return out.replace(new RegExp(esc(s.value).replace(/\s+/g, '\\s+'), 'giu'), (m) => mark(s.ph, m));
  }

  function pseudonymize(text, secrets) {
    let out = String(text || '');
    const hits = [];
    const mark = (ph, original) => { hits.push({ ph, original }); return `{{${ph}}}`; };
    for (const s of secrets || []) out = applySecret(out, s, mark);
    for (const [ph, re] of GENERIC) out = out.replace(re, (m) => mark(ph, m));
    out = out.replace(/(\{\{(\w+)\}\})(\s*\{\{\2\}\})+/g, '$1');
    return { text: out, hits };
  }

  function findLeaks(text, secrets) {
    const t = String(text || '');
    const leaks = [];
    const mask = (v) => { const s = String(v); return s.length <= 3 ? s[0] + '…' : s.slice(0, 2) + '…' + s.slice(-1); };
    const flat = T.strip(t.toLowerCase()).replace(/\s+/g, ' ');
    for (const s of secrets || []) {
      if (!s || !s.value) continue;
      if (s.kind === 'name') {
        const m = [...t.matchAll(nameRegex(s.value))].find((x) => UP.test(x[0]));
        if (m) leaks.push({ kind: LABELS[s.ph] || 'dane osobowe', sample: mask(m[0]) });
      } else if (s.kind === 'digits') {
        if (t.replace(/\s/g, '').includes(s.value)) leaks.push({ kind: 'PESEL', sample: mask(s.value) });
      } else if (s.kind === 'word') {
        if (new RegExp(`(?<![\\p{L}{])${esc(s.value)}(?![\\p{L}}])`, 'iu').test(t)) leaks.push({ kind: LABELS[s.ph] || 'dane', sample: mask(s.value) });
      } else if (s.value.length >= 4) {
        const b = T.strip(s.value.toLowerCase()).replace(/\s+/g, ' ');
        if (b.length >= 4 && flat.includes(b)) leaks.push({ kind: LABELS[s.ph] || 'dane osobowe', sample: mask(s.value) });
      }
    }
    for (const m of t.matchAll(/(?<!\d)\d{11}(?!\d)/g)) if (T.peselValid(m[0])) leaks.push({ kind: 'numer PESEL', sample: mask(m[0]) });
    for (const m of t.matchAll(/(?<![\d-])\d{3}-?\d{3}-?\d{2}-?\d{2}(?![\d-])/g)) if (nipValid(m[0])) leaks.push({ kind: 'NIP', sample: mask(m[0]) });
    for (const m of t.matchAll(/\b(?:PL\s?)?\d{2}(?:[  ]?\d{4}){6}\b/g)) leaks.push({ kind: 'numer konta', sample: mask(m[0].replace(/\s/g, '')) });
    for (const m of t.matchAll(/[\w.+-]+@[\w-]+\.[\w.]+/g)) leaks.push({ kind: 'adres e-mail', sample: mask(m[0]) });
    const seen = new Set();
    return leaks.filter((l) => { const k = l.kind + l.sample; if (seen.has(k)) return false; seen.add(k); return true; });
  }

  return { secretsFrom, pseudonymize, findLeaks, nipValid, nameRegex, LABELS };
});
