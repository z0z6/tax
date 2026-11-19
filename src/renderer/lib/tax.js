'use strict';
// Silnik obliczeń: wynagrodzenie miesięczne (etat, część etatu, zlecenie) i roczne rozliczenie PIT
// (skala podatkowa, PIT-37) z prognozą do końca roku i wyjaśnieniem przyczyn dopłaty/zwrotu.
// Wszystko liczone lokalnie. Działa w Node (testy) i w przeglądarce (window.PIT.tax).
(function (root, factory) {
  const dep = typeof module === 'object' && module.exports ? { params: require('./params') } : root.PIT;
  const m = factory(dep.params);
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.PIT = Object.assign(root.PIT || {}, { tax: m });
})(typeof self !== 'undefined' ? self : this, function (PARAMS) {
  const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
  const r0 = (x) => Math.round(Number(x) + 1e-9); // zaokrąglenie do pełnych złotych (art. 63 Ordynacji)
  const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const nz = (v) => num(v) || 0;
  const sum = (arr, f) => arr.reduce((s, x) => s + (f ? nz(f(x)) : nz(x)), 0);

  const JOB_TYPES = { etat: 'Umowa o pracę', zlecenie: 'Umowa zlecenia' };
  const DEFAULT_JOB = {
    type: 'etat', name: '', fte: '1', kup: 'standard', autorskiePct: 0, pit2: 1, zusSpoleczne: true, chorobowa: true, zdrowotna: true,
    rate32: false, rate32From: null, pit2From: null, small: false, ppk: false, ppkEmployerPct: 1.5, ppkEmployeePct: 2, exemption: false,
    projection: { mode: 'last', until: 12, bonuses: [] }
  };

  function normalizeJob(job) {
    const j = Object.assign({}, DEFAULT_JOB, job || {});
    j.projection = Object.assign({}, DEFAULT_JOB.projection, (job && job.projection) || {});
    if (j.type === 'zlecenie' && (!job || job.chorobowa === undefined)) j.chorobowa = false;
    if (j.type === 'zlecenie' && (!job || job.pit2 === undefined)) j.pit2 = 0;
    if (j.type === 'zlecenie' && (!job || job.kup === undefined)) j.kup = 'zlecenie';
    return j;
  }

  // podatek wg skali od podstawy (bez kwoty zmniejszającej)
  function scaleRaw(base, scale) {
    let tax = 0; let prev = 0;
    for (const b of scale) {
      const top = b.upTo == null ? Infinity : b.upTo;
      if (base > prev) tax += (Math.min(base, top) - prev) * b.rate;
      prev = top;
    }
    return tax;
  }

  // podatek należny wg skali (z kwotą zmniejszającą), przed ulgami
  function scaleTax(base, P) { return Math.max(0, scaleRaw(Math.max(0, base), P.scale) - P.taxReducingAmount); }

  // podatek od „przyrostu” podstawy (od a do b) – do zaliczek przy przekraczaniu progów w trakcie roku
  function scaleSlice(from, to, scale) { return scaleRaw(to, scale) - scaleRaw(from, scale); }

  function marginalRate(base, scale) {
    let prev = 0;
    for (const b of scale) { const top = b.upTo == null ? Infinity : b.upTo; if (base < top || b.upTo == null) return b.rate; prev = top; }
    return scale[scale.length - 1].rate;
  }

  // wiek 26 lat – miesiąc (1–12) urodzin w danym roku lub 0/13 gdy cały rok poza/w uldze
  function youthUntilMonth(birthDate, year) {
    if (!birthDate) return 13;
    const d = new Date(birthDate);
    if (isNaN(d)) return 13;
    const y26 = d.getFullYear() + 26;
    if (y26 > year) return 13; // cały rok przed 26. urodzinami
    if (y26 < year) return 0; // ulga już nie przysługuje
    return d.getMonth() + 1; // do miesiąca urodzin (przychody do dnia urodzin – uproszczenie: cały miesiąc urodzin)
  }

  function exemptionEligible(profile, year, month) {
    const p = profile || {};
    if (p.exemptSenior || p.exemptFamily4 || p.exemptReturn) return true;
    if (p.exemptYouth) return month <= youthUntilMonth(p.birthDate, year);
    return false;
  }

  // ─────────── jeden miesiąc ───────────
  // input: wartości z dokumentu (null = policz). cum: stan narastający u tego płatnika.
  function computeMonth(jobIn, input, cum, P, ctx = {}) {
    const job = normalizeJob(jobIn);
    const i = input || {};
    const month = Number(i.month) || 1;
    const Z = P.zus;
    const brutto = nz(i.brutto);
    const bezZus = Math.min(brutto, nz(i.bezZus));
    const ppkEmp = num(i.ppk) != null ? nz(i.ppk) : job.ppk ? r2((brutto - bezZus) * job.ppkEmployerPct / 100) : 0;
    const zusBase = Math.max(0, brutto - bezZus);
    const zusOn = job.type === 'etat' || job.zusSpoleczne;
    const room = Math.max(0, P.zusLimit - nz(cum.zusBase));
    const baseER = zusOn ? Math.min(zusBase, room) : 0;
    const exp = {};
    exp.emerytalna = r2(baseER * Z.emerytalna);
    exp.rentowa = r2(baseER * Z.rentowa);
    exp.chorobowa = zusOn && (job.type === 'etat' || job.chorobowa) ? r2(zusBase * Z.chorobowa) : 0;
    exp.spoleczne = r2(exp.emerytalna + exp.rentowa + exp.chorobowa);
    // tylko suma składek społecznych w dokumencie – rozbijamy ją proporcjonalnie
    const parts = ['emerytalna', 'rentowa', 'chorobowa'];
    if (num(i.spoleczne) != null && parts.every((k) => num(i[k]) == null)) {
      const tot = exp.emerytalna + exp.rentowa + exp.chorobowa;
      const s = num(i.spoleczne);
      if (tot > 0) { exp.emerytalna = r2(s * exp.emerytalna / tot); exp.rentowa = r2(s * exp.rentowa / tot); exp.chorobowa = r2(s - exp.emerytalna - exp.rentowa); }
      else { exp.emerytalna = r2(s * 0.712); exp.rentowa = r2(s * 0.109); exp.chorobowa = r2(s - exp.emerytalna - exp.rentowa); }
    }
    const v = (k) => (num(i[k]) != null ? num(i[k]) : exp[k]);
    const emerytalna = v('emerytalna'); const rentowa = v('rentowa'); const chorobowa = v('chorobowa');
    const spoleczne = r2(emerytalna + rentowa + chorobowa);
    const healthOn = job.type === 'etat' || job.zdrowotna;
    exp.zdrowotna = healthOn ? r2(Math.max(0, zusBase - spoleczne) * Z.zdrowotna) : 0;
    const zdrowotna = v('zdrowotna');
    const przychod = r2(brutto + ppkEmp);

    // zwolnienie PIT-0 stosowane przez płatnika (limit liczony osobno u każdego płatnika!)
    let exempt = 0;
    if (job.exemption && exemptionEligible(ctx.profile, ctx.year, month)) exempt = Math.min(przychod, Math.max(0, P.youthLimit - nz(cum.exempt)));
    if (num(i.zwolniony) != null) exempt = Math.min(przychod, nz(i.zwolniony));
    const taxable = r2(przychod - exempt);
    const share = przychod > 0 ? taxable / przychod : 0;

    // koszty uzyskania przychodu
    const autPct = Math.max(0, Math.min(100, nz(job.autorskiePct))) / 100;
    let kupStd = 0; let kupAut = 0;
    if (job.type === 'etat') {
      kupStd = job.kup === 'brak' || taxable <= 0 ? 0 : job.kup === 'podwyzszone' ? P.kup.monthlyIncreased : P.kup.monthly;
      kupStd = Math.min(kupStd, Math.max(0, taxable * (1 - autPct) - spoleczne * (1 - autPct)));
    } else if (!job.small) {
      kupStd = job.kup === 'brak' ? 0 : r2(Math.max(0, taxable - spoleczne * share) * (1 - autPct) * P.kup.zleceniePct);
    }
    if (autPct > 0 && taxable > 0) {
      kupAut = r2(Math.max(0, taxable - spoleczne * share) * autPct * P.kup.autorskiePct);
      kupAut = Math.min(kupAut, Math.max(0, P.kup.autorskieLimit - nz(cum.kupAut)));
    }
    exp.kup = r2(kupStd + kupAut);
    const kup = v('kup');
    if (num(i.kup) != null) { kupAut = Math.min(kupAut, kup); kupStd = r2(kup - kupAut); }

    // zaliczka na podatek
    let podstawa = 0; let zal = 0; let high = 0; let kz = 0; let flat = false;
    const scale = P.scale; const low = scale[0].rate; const top = scale[scale.length - 1].rate;
    if (job.small) {
      flat = true; podstawa = r0(taxable); zal = r0(podstawa * low); // ryczałt – nie wchodzi do PIT-37
    } else {
      podstawa = Math.max(0, r0(taxable - spoleczne - kup));
      const pit2On = job.pit2 && !(job.pit2From && month >= job.pit2From && job.pit2Off);
      kz = pit2On ? r2(P.taxReducingAmount / (P.pit2Share[job.pit2] || 12)) : 0;
      const rate32 = job.rate32 || (job.rate32From && month >= job.rate32From);
      let raw;
      if (rate32) { raw = podstawa * top; high = podstawa; } else if (job.type === 'etat') {
        const a = nz(cum.taxBase); const b = a + podstawa;
        raw = scaleSlice(a, b, scale);
        high = Math.max(0, b - Math.max(a, scale[0].upTo || Infinity));
      } else { raw = podstawa * low; }
      kz = Math.min(kz, Math.max(0, raw)); // kwota zmniejszająca wykorzystana faktycznie (zaliczka nie spada poniżej zera)
      zal = Math.max(0, r0(raw - kz));
    }
    exp.zaliczka = zal;
    const zaliczka = v('zaliczka');
    const ppkPrac = job.ppk ? r2(zusBase * job.ppkEmployeePct / 100) : 0;
    exp.netto = r2(brutto - spoleczne - zdrowotna - zaliczka - ppkPrac);
    const netto = num(i.netto) != null ? num(i.netto) : exp.netto;
    const rec = {
      id: i.id, jobId: job.id, month, projected: !!i.projected, source: i.source || (i.projected ? 'prognoza' : 'ręcznie'),
      brutto, bezZus, ppk: ppkEmp, przychod, exempt: r2(exempt), taxable, emerytalna, rentowa, chorobowa, spoleczne, zdrowotna,
      kup, kupStd: r2(kupStd), kupAut: r2(kupAut), podstawa, zaliczka, kz, high, flat, netto, ppkPrac, zusBase,
      expected: exp, fromDoc: Object.keys(i).filter((k) => ['spoleczne', 'emerytalna', 'rentowa', 'chorobowa', 'zdrowotna', 'kup', 'zaliczka', 'netto', 'zwolniony'].includes(k) && num(i[k]) != null)
    };
    rec.checks = checksFor(rec);
    return rec;
  }

  // porównanie wartości z dokumentu z wyliczonymi (błędy OCR / nietypowe ustawienia płatnika)
  function checksFor(rec) {
    const out = [];
    const names = { spoleczne: 'składki społeczne', emerytalna: 'składka emerytalna', rentowa: 'składka rentowa', chorobowa: 'składka chorobowa', zdrowotna: 'składka zdrowotna', kup: 'koszty uzyskania', zaliczka: 'zaliczka na podatek', netto: 'kwota netto' };
    for (const k of rec.fromDoc) {
      if (!(k in names)) continue;
      const a = Number(rec[k]); const b = Number(rec.expected[k]);
      const tol = k === 'zaliczka' ? 2 : k === 'netto' ? 3 : 1;
      if (Math.abs(a - b) > tol && Math.abs(a - b) > Math.abs(b) * 0.01) out.push({ field: k, label: names[k], doc: a, calc: b });
    }
    return out;
  }

  const newCum = () => ({ zusBase: 0, taxBase: 0, exempt: 0, kupAut: 0 });
  function advance(cum, rec) {
    cum.zusBase += rec.zusBase; cum.taxBase += rec.flat ? 0 : rec.podstawa; cum.exempt += rec.exempt; cum.kupAut += rec.kupAut;
  }

  function avg(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0; }

  // ─────────── cały rok ───────────
  // data: { year, jobs:[…], months:[{jobId, month, brutto, …}], profile, overrides, today }
  function annual(data) {
    const year = Number(data.year);
    const P = data.P || PARAMS.forYear(year, data.overrides);
    const profile = data.profile || {};
    const today = data.today ? new Date(data.today) : new Date();
    const currentMonth = today.getFullYear() === year ? today.getMonth() + 1 : today.getFullYear() > year ? 12 : 0;
    const finished = today.getFullYear() > year;
    const jobs = (data.jobs || []).map(normalizeJob);
    const ctx = { profile, year };
    const gapInfo = {};
    const finishedJobStart = (pr) => num(pr.from) != null;
    const all = [];
    const perJob = {};

    for (const job of jobs) {
      const actual = (data.months || []).filter((m) => m.jobId === job.id && Number(m.year || year) === year).sort((a, b) => a.month - b.month);
      const cum = newCum();
      const recs = [];
      const byMonth = {};
      for (const m of actual) { byMonth[m.month] = (byMonth[m.month] || []).concat(m); }
      const last = actual.length ? actual[actual.length - 1].month : 0;
      const pr = job.projection || {};
      const doProject = !finished && !data.noProjection && pr.mode !== 'none' && actual.length > 0;
      const until = Math.min(12, Number(pr.until) || 12);
      // luki: miesiące bez dokumentów przed pierwszym i między wprowadzonymi (szacunek „uzupełnione”)
      const firstActual = actual.length ? actual[0].month : null;
      const cumEntry = actual.filter((m) => num(m.cumPrzychod) != null).sort((a, b) => a.month - b.month)[0];
      const upTo = (mo) => actual.filter((m) => m.month <= mo);
      const cumShowsEarlier = cumEntry && nz(cumEntry.cumPrzychod) > sum(upTo(cumEntry.month), (m) => m.brutto) + sum(upTo(cumEntry.month), (m) => m.ppk) + 1;
      const from = firstActual == null ? null : num(pr.from) != null ? Math.min(Number(pr.from), firstActual) : cumShowsEarlier ? 1 : firstActual;
      const fill = new Map();
      if (firstActual != null && !data.noProjection) {
        const lastA = actual[actual.length - 1].month;
        const gaps = [];
        for (let mo = from; mo < lastA; mo++) if (!byMonth[mo]) gaps.push(mo);
        const before = gaps.filter((mo) => mo < firstActual);
        if (cumEntry && cumShowsEarlier) {
          const tgt = gaps.filter((mo) => mo < cumEntry.month);
          const miss = nz(cumEntry.cumPrzychod) - sum(upTo(cumEntry.month), (m) => m.brutto) - sum(upTo(cumEntry.month), (m) => m.ppk);
          const missZ = num(cumEntry.cumZaliczka) != null ? nz(cumEntry.cumZaliczka) - sum(upTo(cumEntry.month), (m) => m.zaliczka) : null;
          const missS = num(cumEntry.cumSpoleczne) != null ? nz(cumEntry.cumSpoleczne) - sum(upTo(cumEntry.month), (m) => num(m.spoleczne) != null ? m.spoleczne : nz(m.emerytalna) + nz(m.rentowa) + nz(m.chorobowa)) : null;
          for (const mo of tgt) fill.set(mo, { brutto: r2(miss / tgt.length), zaliczka: missZ != null && missZ >= 0 ? r2(missZ / tgt.length) : undefined, spoleczne: missS != null && missS >= 0 ? r2(missS / tgt.length) : undefined, how: 'z kwot narastających' });
        }
        for (const mo of gaps) {
          if (fill.has(mo)) continue;
          const prev = actual.filter((m) => m.month < mo && !m.oneOff).pop() || actual.find((m) => !m.oneOff) || actual[0];
          fill.set(mo, { brutto: nz(prev.brutto), how: before.includes(mo) ? 'jak pierwszy miesiąc' : 'jak poprzedni miesiąc' });
        }
      }
      gapInfo[job.id] = { from, firstActual, missingBefore: firstActual && from === firstActual && firstActual > 1 && !finishedJobStart(pr) ? firstActual - 1 : 0 };
      const baseB = pr.mode === 'avg' ? avg(actual.filter((m) => !m.oneOff).map((m) => nz(m.brutto))) : pr.mode === 'custom' ? nz(pr.amount) : nz((actual.filter((m) => !m.oneOff).pop() || actual[actual.length - 1] || {}).brutto);
      for (let mo = 1; mo <= 12; mo++) {
        const list = byMonth[mo] || [];
        for (const m of list) { const rec = computeMonth(job, { ...m, month: mo }, cum, P, ctx); advance(cum, rec); recs.push(rec); }
        if (!list.length && fill.has(mo)) {
          const f = fill.get(mo);
          if (f.brutto > 0) {
            const rec = computeMonth(job, { month: mo, brutto: f.brutto, zaliczka: f.zaliczka, spoleczne: f.spoleczne, projected: true, source: 'uzupełnione' }, cum, P, ctx);
            rec.filled = f.how; rec.checks = [];
            advance(cum, rec); recs.push(rec);
          }
          continue;
        }
        if (!list.length && doProject && mo > last && mo <= until) {
          const bonus = sum((pr.bonuses || []).filter((b) => Number(b.month) === mo), (b) => b.amount);
          const brutto = r2(baseB + bonus);
          if (brutto > 0) { const rec = computeMonth(job, { month: mo, brutto, projected: true }, cum, P, ctx); advance(cum, rec); recs.push(rec); }
        }
      }
      perJob[job.id] = { job, months: recs, cum };
      all.push(...recs);
    }

    const regular = all.filter((r) => !r.flat);
    const etat = regular.filter((r) => (perJob[r.jobId].job.type === 'etat'));
    const zlec = regular.filter((r) => (perJob[r.jobId].job.type === 'zlecenie'));
    const small = all.filter((r) => r.flat);

    // zwolnienie PIT-0 w zeznaniu – jeden limit na podatnika, w kolejności miesięcy
    let exemptLeft = P.youthLimit;
    const anyExempt = profile.exemptYouth || profile.exemptSenior || profile.exemptFamily4 || profile.exemptReturn;
    const sorted = [...regular].sort((a, b) => a.month - b.month);
    const annualExempt = new Map();
    for (const r of sorted) {
      let e = 0;
      if (anyExempt && exemptionEligible(profile, year, r.month)) { e = Math.min(r.przychod, exemptLeft); exemptLeft -= e; }
      annualExempt.set(r, e);
    }

    // koszty przypadające na przychód zwolniony nie są odliczane; gdy płatnik zwolnił więcej niż
    // pozwala limit roczny, koszty dla części opodatkowanej liczymy tak, jak liczyłby je płatnik
    function source(list, kind) {
      const przychodAll = sum(list, (r) => r.przychod);
      let exempt = 0; let przychod = 0; let kupStd = 0; let kupAut = 0;
      for (const r of list) {
        const job = perJob[r.jobId].job;
        const e = annualExempt.get(r) || 0; const t = Math.max(0, r.przychod - e);
        exempt += e; przychod += t;
        if (t <= 0) continue;
        if (kind === 'etat') {
          const std = job.kup === 'brak' ? 0 : job.kup === 'podwyzszone' ? P.kup.monthlyIncreased : P.kup.monthly;
          kupStd += r.kupStd > 0 ? r.kupStd : r.taxable > 0 ? 0 : std;
        } else {
          const rate = r.taxable > 0 ? r.kupStd / r.taxable : job.kup === 'brak' || r.przychod <= 0 ? 0 : P.kup.zleceniePct * (1 - r.spoleczne / r.przychod) * (1 - nz(job.autorskiePct) / 100);
          kupStd += rate * t;
        }
        const aRate = r.taxable > 0 ? r.kupAut / r.taxable : 0;
        kupAut += aRate * t;
      }
      return { przychodAll: r2(przychodAll), exempt: r2(exempt), przychod: r2(przychod), kupStd: r2(kupStd), kupAut: r2(kupAut) };
    }
    const sE = source(etat, 'etat');
    const sZ = source(zlec, 'zlecenie');

    // limit pracowniczych kosztów uzyskania
    const etatJobs = jobs.filter((j) => j.type === 'etat' && perJob[j.id].months.some((r) => !r.flat));
    const increased = etatJobs.some((j) => j.kup === 'podwyzszone');
    const multi = etatJobs.length > 1;
    const kupLimit = multi ? (increased ? P.kup.annualIncreasedMulti : P.kup.annualMulti) : (increased ? P.kup.annualIncreased : P.kup.annual);
    const kupEtatStd = Math.min(sE.kupStd, kupLimit);
    const kupAutAll = Math.min(sE.kupAut + sZ.kupAut, P.kup.autorskieLimit);
    const autE = sE.kupAut + sZ.kupAut > 0 ? kupAutAll * (sE.kupAut / (sE.kupAut + sZ.kupAut)) : 0;
    const kupE = r2(Math.min(sE.przychod, kupEtatStd + autE));
    const kupZ = r2(Math.min(sZ.przychod, sZ.kupStd + (kupAutAll - autE)));
    const dochodE = r2(Math.max(0, sE.przychod - kupE));
    const dochodZ = r2(Math.max(0, sZ.przychod - kupZ));
    const dochod = r2(dochodE + dochodZ);

    const spoleczne = r2(sum(regular, (r) => r.spoleczne));
    const zdrowotna = r2(sum(all, (r) => r.zdrowotna));
    const spoleczneOdl = Math.min(spoleczne, dochod);
    const deductIncome = Math.min(Math.max(0, nz(profile.deductIncome)), Math.max(0, dochod - spoleczneOdl));
    const podstawa = Math.max(0, r0(dochod - spoleczneOdl - deductIncome));

    // podatek wg skali – indywidualnie / samotny rodzic / wspólnie z małżonkiem
    const indiv = scaleTax(podstawa, P);
    let mode = 'indywidualnie';
    let taxScale = indiv;
    let spouse = null;
    if (profile.singleParent) { mode = 'samotny rodzic'; taxScale = 2 * scaleTax(podstawa / 2, P); }
    else if (profile.joint) {
      const sb = Math.max(0, r0(nz(profile.spouseBase)));
      const spouseIndiv = scaleTax(sb, P);
      const joint = 2 * scaleTax((podstawa + sb) / 2, P);
      spouse = { base: sb, taxIndiv: r2(spouseIndiv), advances: nz(profile.spouseAdvances), jointTax: r2(joint), saving: r2(indiv + spouseIndiv - joint) };
      mode = 'wspólnie z małżonkiem';
      taxScale = joint;
    }

    // ulga na dzieci
    const kids = Math.max(0, Math.floor(nz(profile.children)));
    let childRelief = 0;
    if (kids > 0) {
      const C = P.childRelief;
      const incomeForLimit = dochod - spoleczneOdl + (profile.joint && spouse ? spouse.base : 0);
      const limit = profile.joint || profile.singleParent || profile.married ? C.oneChildLimit : C.oneChildLimitSingle;
      if (kids === 1) childRelief = incomeForLimit <= limit ? C.first : 0;
      else { childRelief = C.first + C.second + (kids >= 3 ? C.third : 0) + Math.max(0, kids - 3) * C.fourthPlus; }
      if (profile.childShare === 'half') childRelief /= 2;
    }
    const deductTax = Math.max(0, nz(profile.deductTax));
    const afterRelief = taxScale - childRelief - deductTax;
    const taxDue = Math.max(0, r0(afterRelief));
    // niewykorzystana ulga na dzieci – zwrot do wysokości zapłaconych składek (społeczne + zdrowotna)
    const unusedChild = afterRelief < 0 ? Math.min(childRelief, -afterRelief) : 0;
    const childRefund = r2(Math.min(unusedChild, spoleczne + zdrowotna));

    const advancesUser = r0(sum(regular, (r) => r.zaliczka));
    const advances = advancesUser + (spouse ? r0(spouse.advances) : 0);
    const balance = r0(taxDue - advances - childRefund); // > 0 dopłata, < 0 zwrot

    // przekroczenie progu – narastająco u wszystkich płatników łącznie
    const limit1 = P.scale[0].upTo;
    const byM = Array.from({ length: 12 }, (_, k) => k + 1).map((mo) => {
      const list = regular.filter((r) => r.month === mo);
      const inc = sum(list, (r) => (r.przychod - (annualExempt.get(r) || 0)) - Math.min(r.kup, r.przychod) * (r.przychod > 0 ? (r.przychod - (annualExempt.get(r) || 0)) / r.przychod : 0) - r.spoleczne);
      return { month: mo, projected: list.length > 0 && list.every((r) => r.projected), actual: list.some((r) => !r.projected), base: r2(Math.max(0, inc)), brutto: r2(sum(list, (r) => r.brutto)), zaliczka: r2(sum(list, (r) => r.zaliczka)) };
    });
    let acc = 0; let crossMonth = null;
    for (const m of byM) { acc += m.base; m.cumulative = r2(acc); if (crossMonth == null && limit1 && acc > limit1) crossMonth = m.month; }
    const crossed = !!limit1 && podstawa > limit1;

    // ─ diagnoza: skąd dopłata / zwrot ─
    const reasons = [];
    const rate1 = P.scale[0].rate; const rate2 = P.scale.length > 1 ? P.scale[1].rate : rate1;
    if (crossed && !profile.joint && !profile.singleParent) {
      const excess = podstawa - limit1;
      const highWithheld = sum(regular, (r) => r.high);
      const gap = Math.max(0, Math.min(excess, excess - highWithheld));
      if (gap > 1) {
        const zl = zlec.length && sum(zlec, (r) => r.high) < sum(zlec, (r) => r.podstawa);
        reasons.push({ kind: 'threshold', amount: r2(gap * (rate2 - rate1)), title: 'Dochód ponad próg opodatkowany zaliczkami 12%', text: `Łączna podstawa przekracza próg ${fmt(limit1)} zł o ${fmt(excess)} zł. ${multiPayers(jobs, perJob) ? 'Każdy płatnik liczy próg tylko od wypłacanych przez siebie kwot, więc' : zl ? 'Zleceniodawca pobiera zaliczkę 12% bez względu na próg, więc' : 'Płatnik'} od ok. ${fmt(gap)} zł pobrano zaliczkę ${pct(rate1)} zamiast ${pct(rate2)}.` });
      }
    }
    const kzApplied = sum(regular, (r) => r.kz);
    if (kzApplied > P.taxReducingAmount + 1) reasons.push({ kind: 'reducing', amount: r2(kzApplied - P.taxReducingAmount), title: 'Kwota zmniejszająca odliczana u kilku płatników', text: `Płatnicy łącznie pomniejszyli zaliczki o ${fmt(kzApplied)} zł, a w zeznaniu przysługuje ${fmt(P.taxReducingAmount)} zł (PIT-2 złożony u więcej niż jednego płatnika lub zmiana pracy w trakcie roku).` });
    else if (kzApplied < P.taxReducingAmount - 1 && indiv > 0) reasons.push({ kind: 'reducing-low', amount: -r2(Math.min(P.taxReducingAmount - kzApplied, indiv)), title: 'Kwota zmniejszająca nie w pełni uwzględniona w zaliczkach', text: `W zaliczkach odliczono ${fmt(kzApplied)} zł z ${fmt(P.taxReducingAmount)} zł kwoty zmniejszającej (brak PIT-2 u płatnika) – różnica wróci w zeznaniu.` });
    if (sE.kupStd > kupLimit + 1) reasons.push({ kind: 'kup', amount: r2((sE.kupStd - kupLimit) * marginalRate(podstawa, P.scale)), title: 'Koszty pracownicze ponad roczny limit', text: `Pracodawcy odliczyli ${fmt(sE.kupStd)} zł kosztów, a w zeznaniu limit wynosi ${fmt(kupLimit)} zł${multi ? ' (kilka umów o pracę)' : ''}.` });
    const payerExempt = sum(regular, (r) => r.exempt);
    const annualExemptSum = sE.exempt + sZ.exempt;
    if (payerExempt > annualExemptSum + 1) reasons.push({ kind: 'exempt', amount: r2((payerExempt - annualExemptSum) * marginalRate(podstawa, P.scale)), title: 'Zwolnienie (PIT-0) zastosowane ponad limit', text: `Płatnicy nie pobrali podatku od ${fmt(payerExempt)} zł, a limit zwolnienia to ${fmt(P.youthLimit)} zł na podatnika w roku.` });
    else if (annualExemptSum > payerExempt + 1) reasons.push({ kind: 'exempt-low', amount: -r2((annualExemptSum - payerExempt) * rate1), title: 'Zwolnienie (PIT-0) rozliczone dopiero w zeznaniu', text: `Przysługuje zwolnienie od ${fmt(annualExemptSum)} zł przychodu, a płatnicy uwzględnili ${fmt(payerExempt)} zł.` });
    if (spouse && spouse.saving > 0) reasons.push({ kind: 'joint', amount: -spouse.saving, title: 'Wspólne rozliczenie z małżonkiem', text: `Łączny podatek małżonków spada o ${fmt(spouse.saving)} zł w porównaniu z rozliczeniem osobnym.` });
    if (profile.singleParent && indiv - taxScale > 0) reasons.push({ kind: 'single', amount: -r2(indiv - taxScale), title: 'Rozliczenie jako osoba samotnie wychowująca dziecko', text: `Podatek niższy o ${fmt(indiv - taxScale)} zł.` });
    if (childRelief > 0) reasons.push({ kind: 'children', amount: -r2(Math.min(childRelief, taxScale) + childRefund), title: 'Ulga na dzieci', text: `Ulga ${fmt(childRelief)} zł${childRefund ? `, w tym zwrot niewykorzystanej części ${fmt(childRefund)} zł` : ''}.` });
    if (deductIncome > 0 || deductTax > 0) reasons.push({ kind: 'deduct', amount: -r2(deductIncome * marginalRate(podstawa, P.scale) + Math.min(deductTax, taxScale)), title: 'Odliczenia (IKZE, darowizny, internet itp.)', text: `Od dochodu: ${fmt(deductIncome)} zł, od podatku: ${fmt(deductTax)} zł.` });

    // ─ zalecenia (tylko gdy rok trwa i grozi dopłata) ─
    const remaining = all.filter((r) => r.projected && !r.filled).map((r) => r.month);
    const nextMonth = remaining.length ? Math.min(...remaining) : null;
    const tips = [];
    if (balance > 50 && nextMonth && !data.noTips) {
      for (const job of jobs) {
        if (job.small || job.rate32 || !perJob[job.id].months.some((r) => r.projected && !r.filled)) continue;
        const jm = Math.min(...perJob[job.id].months.filter((r) => r.projected && !r.filled).map((r) => r.month));
        const alt = annual({ ...data, P, noTips: true, jobs: jobs.map((j) => (j.id === job.id ? { ...j, rate32From: jm } : j)) });
        if (alt.balance < balance - 20) tips.push({ kind: 'rate32', jobId: job.id, month: jm, title: `Wniosek o zaliczki 32% – ${job.name || JOB_TYPES[job.type]}`, text: `Złóż płatnikowi wniosek o pobieranie zaliczek według wyższej stawki (art. 41a ustawy o PIT). Jeśli zacznie od ${PARAMS.MONTHS_GEN[jm - 1]}: ${outcome(alt.balance)} zamiast ${outcome(balance, true)}.`, newBalance: alt.balance });
      }
      const pit2Jobs = jobs.filter((j) => j.pit2 && !j.small && perJob[j.id].months.some((r) => r.projected && !r.filled));
      if (kzApplied > P.taxReducingAmount && pit2Jobs.length > 1) {
        const j = pit2Jobs[pit2Jobs.length - 1];
        const jm = Math.min(...perJob[j.id].months.filter((r) => r.projected && !r.filled).map((r) => r.month));
        const alt = annual({ ...data, P, noTips: true, jobs: jobs.map((x) => (x.id === j.id ? { ...x, pit2From: jm, pit2Off: true } : x)) });
        tips.push({ kind: 'pit2', jobId: j.id, month: jm, title: `Wycofaj PIT-2 u płatnika: ${j.name || JOB_TYPES[j.type]}`, text: `Kwotę zmniejszającą powinien stosować jeden płatnik (albo podział 1/24 lub 1/36). Po wycofaniu oświadczenia: ${outcome(alt.balance)} zamiast ${outcome(balance, true)}.`, newBalance: alt.balance });
      }
      if (sE.kupStd > kupLimit) tips.push({ kind: 'kup', title: 'Wniosek o niestosowanie kosztów pracowniczych', text: 'U jednego z pracodawców możesz złożyć wniosek o obliczanie zaliczek bez kosztów uzyskania przychodu (art. 32 ust. 6 ustawy o PIT) – wtedy koszty nie przekroczą limitu rocznego.' });
      tips.push({ kind: 'monthly', title: 'Odkładaj co miesiąc', text: `Aby nie płacić wszystkiego naraz, odkładaj ok. ${fmt(Math.ceil(balance / Math.max(1, 13 - nextMonth)))} zł miesięcznie do końca roku.` });
      if (!profile.joint && profile.married) tips.push({ kind: 'joint', title: 'Sprawdź wspólne rozliczenie', text: 'Jeśli małżonek zarabia mniej, wspólne rozliczenie może zmniejszyć podatek (Profil → Rozliczenie z małżonkiem).' });
      tips.push({ kind: 'ikze', title: 'Wpłata na IKZE', text: 'Wpłaty na IKZE (do rocznego limitu) odliczysz od dochodu – przy dochodzie ponad próg zmniejsza to podatek o 32% wpłaconej kwoty.' });
    }

    // danina solidarnościowa (osobna deklaracja DSF-1)
    const solidBase = dochod - spoleczneOdl;
    const solidarity = solidBase > P.solidarity.threshold ? r0((solidBase - P.solidarity.threshold) * P.solidarity.rate) : 0;

    return {
      year, P, mode, finished, currentMonth, jobs: Object.values(perJob).map((x) => ({ job: x.job, months: x.months, totals: jobTotals(x.months) })),
      etat: { ...sE, kup: kupE, dochod: dochodE, kupLimit, kupApplied: sE.kupStd },
      zlecenie: { ...sZ, kup: kupZ, dochod: dochodZ },
      small: { przychod: r2(sum(small, (r) => r.przychod)), tax: r2(sum(small, (r) => r.zaliczka)) },
      dochod, spoleczne, spoleczneOdl: r2(spoleczneOdl), zdrowotna, deductIncome: r2(deductIncome), podstawa,
      taxIndiv: r2(indiv), taxScale: r2(taxScale), childRelief: r2(childRelief), childRefund, deductTax: r2(deductTax), taxDue,
      advances, advancesUser, spouse, balance, solidarity,
      limit1, crossed, crossMonth, margin: limit1 ? r2(limit1 - podstawa) : null, marginal: marginalRate(podstawa, P.scale),
      months: byM, reasons, tips, gaps: Object.entries(gapInfo).filter(([, g]) => g.missingBefore > 0).map(([jobId, g]) => ({ jobId, firstActual: g.firstActual })),
      filledCount: all.filter((r) => r.filled).length,
      projectedCount: all.filter((r) => r.projected && !r.filled).length, actualCount: all.filter((r) => !r.projected).length,
      checks: all.filter((r) => r.checks && r.checks.length).map((r) => ({ jobId: r.jobId, month: r.month, id: r.id, checks: r.checks })),
      effectiveRate: sE.przychodAll + sZ.przychodAll > 0 ? r2((taxDue / (sE.przychodAll + sZ.przychodAll)) * 100) : 0
    };
  }

  function multiPayers(jobs, perJob) { return jobs.filter((j) => perJob[j.id].months.length).length > 1; }

  function jobTotals(list) {
    const t = {};
    for (const k of ['brutto', 'przychod', 'spoleczne', 'zdrowotna', 'kup', 'podstawa', 'zaliczka', 'netto', 'exempt']) t[k] = r2(sum(list, (r) => r[k]));
    t.actual = list.filter((r) => !r.projected).length; t.projected = list.filter((r) => r.projected).length;
    return t;
  }

  // ─────────── kalkulator jednego miesiąca + koszt pracodawcy ───────────
  function calculator(opts, P) {
    const job = normalizeJob({ id: 'calc', ...opts });
    const rec = computeMonth(job, { month: 1, brutto: nz(opts.brutto) }, newCum(), P, { profile: opts.profile || {}, year: P.year });
    const E = P.zus.employer;
    const zusOn = job.type === 'etat' || job.zusSpoleczne;
    const base = zusOn ? Math.min(rec.zusBase, P.zusLimit) : 0;
    const fpOn = zusOn && (job.type === 'etat' ? rec.zusBase >= P.minWage * fteNum(job.fte) - 0.01 || rec.zusBase >= P.minWage : rec.zusBase >= P.minWage);
    const employer = {
      emerytalna: r2(base * E.emerytalna), rentowa: r2(base * E.rentowa), wypadkowa: zusOn ? r2(rec.zusBase * E.wypadkowa) : 0,
      fp: fpOn ? r2(rec.zusBase * E.fp) : 0, fgsp: zusOn ? r2(rec.zusBase * E.fgsp) : 0, ppk: rec.ppk
    };
    employer.total = r2(Object.values(employer).reduce((a, b) => a + b, 0));
    const fte = fteNum(job.fte);
    const minForFte = r2(P.minWage * fte);
    const warnings = [];
    if (job.type === 'etat' && rec.brutto > 0 && rec.brutto + 0.001 < minForFte) warnings.push(`Wynagrodzenie niższe od płacy minimalnej dla wymiaru ${job.fte} etatu (${fmt(minForFte)} zł).`);
    if (job.type === 'zlecenie' && opts.hours > 0 && rec.brutto / opts.hours + 0.001 < P.minHourly) warnings.push(`Stawka za godzinę niższa od minimalnej (${String(P.minHourly).replace('.', ',')} zł).`);
    // cały rok przy tej pensji
    const yearRes = annual({ year: P.year, P, jobs: [{ ...job, id: 'calc', projection: { mode: 'none' } }], months: Array.from({ length: 12 }, (_, k) => ({ jobId: 'calc', month: k + 1, brutto: nz(opts.brutto) })), profile: opts.profile || {}, noProjection: true, noTips: true, today: `${P.year}-12-31` });
    return { rec, employer, cost: r2(rec.brutto + employer.total), warnings, minForFte, year: yearRes };
  }

  function fteNum(f) {
    const s = String(f || '1').replace(',', '.');
    const m = s.match(/^(\d+)\s*\/\s*(\d+)$/);
    const n = m ? Number(m[1]) / Number(m[2]) : Number(s);
    return Number.isFinite(n) && n > 0 && n <= 1 ? n : 1;
  }

  function fmt(n) {
    const v = Number(n) || 0;
    const neg = v < 0; const a = Math.abs(v);
    const [i, d] = a.toFixed(2).split('.');
    const s = i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (d === '00' ? '' : ',' + d);
    return (neg ? '−' : '') + s;
  }
  function money(n) { const v = Number(n) || 0; return v > 0 ? `dopłata ${fmt(v)} zł` : v < 0 ? `zwrot ${fmt(-v)} zł` : '0 zł'; }
  // „dopłata 958 zł” / „zamiast dopłaty 3 514 zł”
  function outcome(n, gen) { const v = Number(n) || 0; return v > 0 ? `${gen ? 'dopłaty' : 'dopłata'} ${fmt(v)} zł` : v < 0 ? `${gen ? 'zwrotu' : 'zwrot'} ${fmt(-v)} zł` : gen ? 'rozliczenia na zero' : 'rozliczenie na zero'; }
  function pct(r) { return `${Math.round(r * 100)}%`; }

  return { computeMonth, annual, calculator, scaleTax, scaleRaw, marginalRate, normalizeJob, youthUntilMonth, fteNum, fmt, money, pct, r0, r2, JOB_TYPES, DEFAULT_JOB };
});
