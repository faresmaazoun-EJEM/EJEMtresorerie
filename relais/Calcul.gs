/* FICHIER GÉNÉRÉ par outils/generer-calcul.js à partir de app.js : ne pas modifier à la main. */
/* Le calcul de la page Trésorerie, à l'identique, pour la photo du 1er du mois (Direction.gs). */
var CALCUL_ = (function () {
'use strict';
var H = 370; // horizon de calcul en jours
var MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
var DEFAULTS = {
  accounts: [
    { key: 'abc', label: 'ABC siège (TND)', journals: [10], inTotal: true, manual: '', manualDate: '', seuil: 100000 },
    { key: 'att', label: 'Attijari TND (LAC 101)', journals: [17], inTotal: true, manual: '', manualDate: '', seuil: 50000 },
    { key: 'caisse', label: 'Caisse espèces', journals: [9, 11], inTotal: true, manual: '', manualDate: '', seuil: 5000 },
    { key: 'biat', label: 'BIAT (dormant)', journals: [6, 16], inTotal: false, manual: '', manualDate: '', seuil: 0, dormant: true }
  ],
  defaultPay: 'abc', defaultCollect: 'abc',
  alerts: { horizonSeuil: 30, grosseSortie: 20000, grosseSortieJours: 7, fiscalJours: 5, echuJours: 3, tauxJours: 7,
    ecartMontant: 1000, ecartJours: 5, donneesHeures: 24 },
  margeChange: 3, matelasJours: 30, retardDefaut: 15, impayesDefaut: 5,
  delaiEchus: 15, exclusionClients: 90, staleDays: 30, maxRetardClient: 60,
  recurring: [
    { id: 'r1', label: 'Salaires', amount: 0, freq: 'mensuel', day: 26, months: '', date: '', account: 'abc', fiscal: false },
    { id: 'r2', label: 'CNSS', amount: 0, freq: 'trimestriel', day: 15, months: '1,4,7,10', date: '', account: 'abc', fiscal: true },
    { id: 'r3', label: 'TVA et retenues (estimation)', amount: 0, freq: 'mensuel', day: 28, months: '', date: '', account: 'abc', fiscal: true },
    { id: 'r4', label: 'Loyer dépôt', amount: 70000, freq: 'unique', day: 25, months: '', date: '2026-12-25', account: 'abc', fiscal: false },
    { id: 'r5', label: 'Crédits bancaires', amount: 0, freq: 'mensuel', day: 5, months: '', date: '', account: 'abc', fiscal: false },
    { id: 'r6', label: 'Leasing', amount: 0, freq: 'mensuel', day: 10, months: '', date: '', account: 'abc', fiscal: false },
    { id: 'r7', label: 'Carburant', amount: 0, freq: 'mensuel', day: 30, months: '', date: '', account: 'abc', fiscal: false },
    { id: 'r8', label: 'Assurances', amount: 0, freq: 'annuel', day: 15, months: '1', date: '', account: 'abc', fiscal: false }
  ],
  placements: [],
  excludedPayments: [], includedStale: []
};
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function fmt(n) { return Math.round(n || 0).toLocaleString('fr-FR').replace(/ | /g, ' '); }
function tnd(n) { return fmt(n) + ' TND'; }
function pad(n) { return (n < 10 ? '0' : '') + n; }
function parseD(s) { var p = String(s).slice(0, 10).split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
function isoD(d) { return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
function addDays(s, n) { var d = parseD(s); d.setUTCDate(d.getUTCDate() + n); return isoD(d); }
function diffDays(a, b) { return Math.round((parseD(b) - parseD(a)) / 86400000); }
function dm(s) { if (!s) return '—'; var d = parseD(s); return pad(d.getUTCDate()) + '/' + pad(d.getUTCMonth() + 1); }
function dmy(s) { if (!s) return '—'; var d = parseD(s); return pad(d.getUTCDate()) + '/' + pad(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear(); }
function num(v, def) { var x = parseFloat(String(v).replace(/\s/g, '').replace(',', '.')); return isFinite(x) ? x : (def || 0); }
function merge(def, saved) {
  if (!saved) return clone(def);
  var out = clone(def);
  Object.keys(saved).forEach(function (k) {
    if (k === 'alerts') out.alerts = Object.assign({}, def.alerts, saved.alerts || {});
    else out[k] = saved[k];
  });
  return out;
}
function shortName(s) { s = String(s || '').replace(/\b(STE|STÉ|SARL|SA|SUARL|LTD|A\.?Ş\.?|TUNISIE|TUNISIA|SOCIETE|SOCIÉTÉ)\b\.?/gi, '').replace(/\s+/g, ' ').trim(); return s.split(' ').slice(0, 2).join(' ').slice(0, 16); }
function deduire(invoices, payments) {
  var TYPE = { 'in/customer': 'out_invoice', 'out/customer': 'out_refund', 'out/supplier': 'in_invoice', 'in/supplier': 'in_refund' };
  var inv = invoices.map(function (m) { return Object.assign({}, m); }), touche = {}, details = [];
  var ordre = inv.slice().sort(function (a, b) { return (a.due || '') < (b.due || '') ? -1 : (a.due || '') > (b.due || '') ? 1 : 0; });
  var reste = payments.filter(function (p) { return p.libre >= 0.01; }).map(function (p) { return { p: p, tnd: p.libre, dev: p.libreDev || 0, pris: 0 }; });
  [true, false].forEach(function (exact) {
    reste.forEach(function (q) {
      for (var i = 0; i < ordre.length && q.tnd >= 0.01; i++) {
        var m = ordre[i], p = q.p;
        if (m.type !== TYPE[p.dir + '/' + p.partnerType] || (m.commercialId || m.partnerId) !== (p.commercialId || p.partnerId)) continue;
        var meme = !!q.dev && p.currency === m.currency, a = meme ? q.dev : q.tnd, b = meme ? m.residual : m.residualTnd;
        if (b < 0.01 || (exact && Math.abs(a - b) >= 0.01)) continue;
        var u = Math.min(a, b), k = 1 - u / b, avant = m.residualTnd;
        m.residual = Math.round(m.residual * k * 1000) / 1000; m.residualTnd = Math.round(m.residualTnd * k * 1000) / 1000; touche[m.id] = 1;
        q.pris += avant - m.residualTnd; q.tnd *= 1 - u / a; q.dev *= 1 - u / a;
      }
    });
  });
  reste.forEach(function (q) { if (q.pris >= 1) details.push({ p: q.p, amount: q.pris }); });
  return { invoices: inv.filter(function (m) { return !touche[m.id] || m.residualTnd >= 0.01; }), details: details };
}
function compute(raw, P, opts) {
  opts = opts || {};
  var today = opts.today || raw.today;
  var retard = opts.retard != null ? opts.retard : P.retardDefaut;
  var impayes = opts.impayes != null ? opts.impayes : P.impayesDefaut;
  var A = P.alerts;
  var idx = function (d) { return diffDays(today, d); };
  var accByJournal = {}; P.accounts.forEach(function (a) { (a.journals || []).forEach(function (j) { accByJournal[j] = a.key; }); });
  var accKeys = P.accounts.map(function (a) { return a.key; });
  var inTotal = {}; P.accounts.forEach(function (a) { inTotal[a.key] = !!a.inTotal; });
  var accOf = function (jid, def) { return accByJournal[jid] || def; };

  // Soldes de départ
  var odooBal = {}; accKeys.forEach(function (k) { odooBal[k] = 0; });
  (raw.journals || []).forEach(function (j) { var k = accByJournal[j.id]; if (k) odooBal[k] += j.balance; });
  var start = {}, manualUsed = {};
  P.accounts.forEach(function (a) {
    var hasManual = a.manual !== '' && a.manual != null && !opts.ignoreManual;
    start[a.key] = hasManual ? num(a.manual) : odooBal[a.key];
    manualUsed[a.key] = hasManual;
  });

  var flows = [], stale = [], excluded = [], overdueTraites = [], overdueSupplier = [], oldClient = [];
  var excl = {}; (P.excludedPayments || []).forEach(function (id) { excl[id] = 1; });
  var incl = {}; (P.includedStale || []).forEach(function (id) { incl[id] = 1; });

  // Paiements en cours
  (raw.payments || []).forEach(function (p) {
    if (excl[p.id]) { excluded.push(p); return; }
    var isTraite = /^traite/i.test(p.method);
    var ref = p.due || p.date, i = idx(ref);
    var acc = accOf(p.journalId, p.dir === 'in' ? P.defaultCollect : P.defaultPay);
    if (i < 0 && -i > P.staleDays && !incl[p.id]) { stale.push(p); return; }
    if (i < 0 && -i > A.echuJours && isTraite && p.dir === 'in') overdueTraites.push(p);
    var amt = p.dir === 'in' ? p.amount : -p.amount;
    flows.push({ d: Math.max(0, i), amt: amt, acc: acc, kind: (isTraite ? 'Traite ' : p.method + ' ') + (p.dir === 'in' ? 'client' : 'fournisseur'),
      label: (p.number || p.name), partner: p.partner, partnerId: p.partnerId, client: p.dir === 'in', traite: isTraite && p.dir === 'in', src: p });
  });

  // Factures ouvertes, sans la part déjà couverte par un paiement compté ci-dessus
  var net = deduire(raw.invoices || [], flows.map(function (f) { return f.src; })), invoices = net.invoices;

  // Retard moyen par client (factures échues ouvertes de moins de X jours)
  var lagSum = {}, lagW = {};
  invoices.forEach(function (m) {
    if (m.type !== 'out_invoice') return;
    var age = -idx(m.due);
    if (age > 0 && age <= P.exclusionClients) { lagSum[m.partnerId] = (lagSum[m.partnerId] || 0) + age * m.residualTnd; lagW[m.partnerId] = (lagW[m.partnerId] || 0) + m.residualTnd; }
  });
  var lagOf = function (pid) { return lagW[pid] ? Math.min(P.maxRetardClient, Math.round(lagSum[pid] / lagW[pid])) : 0; };

  // Factures et avoirs
  var rates = raw.rates || {};
  var aging = [0, 0, 0, 0], overdueByClient = {};
  invoices.forEach(function (m) {
    var i = idx(m.due);
    if (m.type === 'out_invoice') {
      var d, age = -i;
      if (i >= 0) d = i + lagOf(m.partnerId);
      else {
        var b = age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3;
        if (age > P.exclusionClients) b = 3;
        aging[b] += m.residualTnd;
        var oc = overdueByClient[m.partnerId] || (overdueByClient[m.partnerId] = { partner: m.partner, amount: 0, maxAge: 0, lag: lagOf(m.partnerId) });
        oc.amount += m.residualTnd; oc.maxAge = Math.max(oc.maxAge, age);
        if (age > P.exclusionClients) { oldClient.push(m); return; }
        d = P.delaiEchus;
      }
      flows.push({ d: d, amt: m.residualTnd, acc: P.defaultCollect, kind: 'Facture client', label: m.name, partner: m.partner, partnerId: m.partnerId, client: true, src: m });
    } else if (m.type === 'out_refund') {
      flows.push({ d: Math.max(0, i), amt: -m.residualTnd, acc: P.defaultCollect, kind: 'Avoir client', label: m.name, partner: m.partner, src: m });
    } else if (m.type === 'in_invoice' || m.type === 'in_refund') {
      if (opts.sim && opts.sim.ids[m.id]) i = idx(opts.sim.date);
      var amt = m.residualTnd;
      if (m.currency && m.currency !== 'TND') {
        var r = rates[m.currency];
        amt = (r ? m.residual * r.rate : m.residualTnd) * (1 + P.margeChange / 100);
      }
      if (m.type === 'in_invoice' && i < -A.echuJours) overdueSupplier.push(m);
      flows.push({ d: Math.max(0, i), amt: m.type === 'in_invoice' ? -amt : amt, acc: P.defaultPay, kind: m.type === 'in_invoice' ? 'Facture fournisseur' : 'Avoir fournisseur',
        label: m.name + (m.currency !== 'TND' ? ' (' + m.currency + ')' : ''), partner: m.partner, src: m });
    }
  });

  // Charges récurrentes
  var endD = addDays(today, H - 1);
  (P.recurring || []).forEach(function (r) {
    var a = num(r.amount); if (!a) return;
    var dates = [];
    if (r.freq === 'unique') { if (r.date) dates.push(r.date); }
    else {
      var months = r.freq === 'mensuel' ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : String(r.months || '').split(',').map(function (x) { return parseInt(x, 10); }).filter(function (x) { return x >= 1 && x <= 12; });
      var t = parseD(today);
      for (var k = 0; k < 14; k++) {
        var y = t.getUTCFullYear(), mo = t.getUTCMonth() + k, yy = y + Math.floor(mo / 12), mm = mo % 12;
        if (months.indexOf(mm + 1) < 0) continue;
        var last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
        dates.push(yy + '-' + pad(mm + 1) + '-' + pad(Math.min(num(r.day, 1), last)));
      }
    }
    dates.forEach(function (ds) { var i = idx(ds); if (i >= 0 && ds <= endD) flows.push({ d: i, amt: -a, acc: r.account || P.defaultPay, kind: 'Charge récurrente', label: r.label, partner: '', fiscal: !!r.fiscal }); });
  });

  // Placements
  (P.placements || []).forEach(function (pl) {
    var i0 = idx(pl.start), i1 = i0 + num(pl.days);
    if (i0 >= 0) flows.push({ d: i0, amt: -num(pl.amount), acc: pl.account, kind: 'Placement', label: pl.type + ' ' + pl.bank, partner: '' });
    if (i1 >= 0) flows.push({ d: i1, amt: num(pl.amount), acc: pl.account, kind: 'Retour placement', label: pl.type + ' ' + pl.bank, partner: '' });
  });

  // Séries quotidiennes
  function series(prudent, skip) {
    var per = {}; accKeys.forEach(function (k) { per[k] = new Float64Array(H); });
    flows.forEach(function (f) {
      if (skip && skip(f)) return;
      var d = f.d, amt = f.amt;
      if (prudent && f.client && amt > 0) { if (f.traite) amt *= (1 - impayes / 100); else d += retard; }
      if (d < H && per[f.acc]) per[f.acc][d] += amt;
    });
    var out = {}, tot = new Float64Array(H);
    accKeys.forEach(function (k) {
      var s = new Float64Array(H), b = start[k];
      for (var i = 0; i < H; i++) { b += per[k][i]; s[i] = b; if (inTotal[k]) tot[i] += b; }
      out[k] = s;
    });
    out.__total = tot;
    return out;
  }
  var N = series(false), Pp = series(true);
  var totN = N.__total, totP = Pp.__total;

  var outSum = 0;
  flows.forEach(function (f) { if (f.amt < 0 && f.d < 90 && inTotal[f.acc]) outSum += -f.amt; });
  var avgOut = outSum / 90;
  var matelas = avgOut * P.matelasJours;
  function minIn(s, n) { var m = Infinity, at = 0; for (var i = 0; i < n; i++) if (s[i] < m) { m = s[i]; at = i; } return { v: m, d: addDays(today, at), i: at }; }
  var pbN = minIn(totN, 90), pbP = minIn(totP, 90);
  var totalStart = 0; P.accounts.forEach(function (a) { if (a.inTotal) totalStart += start[a.key]; });

  // Recommandation de placement
  // 1) Compte à terme sur un an : point bas prudent des 90 jours − matelas (au-delà de 90 jours, on suppose entrées = sorties).
  var sur = Math.max(0, Math.floor((pbP.v - matelas) / 1000) * 1000);
  // 2) Le reste : certificats de dépôt de 10 jours, renouvelés, par tranches de 500 000 TND.
  var plan = [], maxE = -Infinity;
  for (var st = 0; st < 90; st += 10) {
    var mn = Infinity;
    for (var j = st; j < st + 10; j++) mn = Math.min(mn, totP[j] - sur - matelas);
    maxE = Math.max(maxE, mn);
    var n = Math.max(0, Math.floor(mn / 500000));
    plan.push({ from: addDays(today, st), to: addDays(today, st + 10), days: 10, amount: n * 500000, free: Math.max(0, mn) });
  }
  var reco = { sur: sur, cat: sur > 0 ? { amount: sur, days: 365, from: today, to: addDays(today, 365) } : null,
    plan: plan, cd: plan[0].amount ? plan[0] : null, maxExcess: maxE };

  // Besoin de fonds : premier passage sous 0 et plus gros manque, sur 90 jours
  function gap(a) { var first = -1, mn = 0, mi = -1; for (var q = 0; q < 90; q++) { if (a[q] < 0 && first < 0) first = q; if (a[q] < mn) { mn = a[q]; mi = q; } } return first < 0 ? null : { first: addDays(today, first), amount: -mn, worst: addDays(today, mi) }; }
  var need = {};
  [['total', totN, totP], ['abc', N.abc, Pp.abc], ['att', N.att, Pp.att]].forEach(function (x) { if (x[1]) need[x[0]] = { n: gap(x[1]), p: gap(x[2]) }; });

  // Message d'injection : montant, date, factures fournisseurs concernées (traites hors liste), date de report qui évite l'injection
  var injects = [];
  if (!opts.inner) ['abc', 'att'].forEach(function (k) {
    var x = need[k]; if (!x) return; var sc = x.p ? 'p' : 'n', g = x[sc]; if (!g) return;
    var wi = idx(g.worst), grp = {}, ids = {}, inv = [];
    flows.forEach(function (f) { if (f.kind !== 'Facture fournisseur' || f.acc !== k || f.d > wi || f.amt >= 0 || !f.src) return;
      ids[f.src.id] = 1; var gk = f.partner + '|' + f.d, e = grp[gk] || (grp[gk] = { partner: f.partner, d: f.d, due: f.src.due, amt: 0, n: 0 });
      e.amt += -f.amt; e.n++; if (f.d < e.d || (f.d === e.d && (f.src.due || '') < (e.due || ''))) { e.d = f.d; e.due = f.src.due; } });
    Object.keys(grp).forEach(function (q) { inv.push(grp[q]); });
    inv.sort(function (u, v) { return u.d - v.d || v.amt - u.amt; });
    var later = null;
    if (inv.length) for (var dd = wi + 1; dd < 90; dd++) { var r2 = compute(raw, P, { sim: { ids: ids, date: addDays(today, dd) }, inner: 1, retard: retard, impayes: impayes }); var y = r2.need[k]; if (!y || !y[sc]) { later = addDays(today, dd); break; } }
    var other = k === 'abc' ? 'att' : 'abc', oa = (sc === 'p' ? Pp : N)[other], spare = 0;
    if (oa) { var mo = Infinity; for (var q2 = 0; q2 < 90; q2++) mo = Math.min(mo, oa[q2]); spare = Math.max(0, Math.floor(mo / 1000) * 1000); }
    injects.push({ acc: k, other: other, scen: sc, amount: Math.ceil(g.amount / 1000) * 1000, before: g.first, worst: g.worst, inv: inv, later: later, spare: spare, onlyPrudent: sc === 'p' && !x.n });
  });

  // Point bas du mois en cours
  var eom = idx(isoD(new Date(Date.UTC(parseD(today).getUTCFullYear(), parseD(today).getUTCMonth() + 1, 0))));
  var monthLow = minIn(totN, eom + 1), monthLowP = minIn(totP, eom + 1);

  // Factures fournisseurs : à partir de quand peut-on payer ? (scénario prudent, factures planifiées dans l'ordre d'échéance)
  var isSup = function (f) { return f.kind === 'Facture fournisseur' && inTotal[f.acc]; };
  var base = series(true, isSup).__total, B1 = new Float64Array(90), B2 = new Float64Array(90);
  for (var i = 0; i < 90; i++) { B1[i] = base[i]; B2[i] = base[i]; }
  function firstOk(B, amt, floor) {
    for (var d0 = 0; d0 < 90; d0++) { var ok = true; for (var k2 = d0; k2 < 90; k2++) if (B[k2] - amt < floor) { ok = false; break; } if (ok) return d0; }
    return -1;
  }
  var payPlan = flows.filter(isSup).sort(function (a, b) { return (a.src.due || '') < (b.src.due || '') ? -1 : 1; }).map(function (f) {
    var amt = -f.amt, dM = firstOk(B1, amt, matelas), d0 = firstOk(B2, amt, 0);
    if (dM >= 0) for (var k3 = dM; k3 < 90; k3++) B1[k3] -= amt;
    if (d0 >= 0) for (k3 = d0; k3 < 90; k3++) B2[k3] -= amt;
    return { id: f.src.id, partner: f.partner, label: f.label, due: f.src.due, amt: amt, cur: f.src.currency, residual: f.src.residual, okMatelas: dM >= 0 ? addDays(today, dM) : null, okZero: d0 >= 0 ? addDays(today, d0) : null };
  });

  // Entrées et sorties par jour (90 jours), par vue
  var io = {};
  ['total', 'abc', 'att'].forEach(function (v2) { io[v2] = { inn: new Float64Array(90), out: new Float64Array(90) }; });
  flows.forEach(function (f) {
    if (f.d >= 90 || f.kind === 'Placement' || f.kind === 'Retour placement') return;
    ['total', 'abc', 'att'].forEach(function (v2) {
      if (v2 === 'total' ? !inTotal[f.acc] : f.acc !== v2) return;
      if (f.amt > 0) io[v2].inn[f.d] += f.amt; else io[v2].out[f.d] -= f.amt;
    });
  });
  var ioMonth = { labels: [], v: {} }, ioWeeks = { labels: [], v: {} };
  ['total', 'abc', 'att'].forEach(function (v2) {
    ioMonth.v[v2] = { inn: [], out: [] }; ioWeeks.v[v2] = { inn: [], out: [] };
    for (var d1 = 0; d1 <= eom; d1++) { ioMonth.v[v2].inn.push(io[v2].inn[d1]); ioMonth.v[v2].out.push(io[v2].out[d1]); }
    for (var w1 = 0; w1 < 12; w1++) { var a1 = 0, b1 = 0; for (var d2 = w1 * 7; d2 < w1 * 7 + 7; d2++) { a1 += io[v2].inn[d2]; b1 += io[v2].out[d2]; } ioWeeks.v[v2].inn.push(a1); ioWeeks.v[v2].out.push(b1); }
  });
  for (var d3 = 0; d3 <= eom; d3++) ioMonth.labels.push(dm(addDays(today, d3)));
  for (var w2 = 0; w2 < 12; w2++) ioWeeks.labels.push('S' + (w2 + 1) + ' · ' + dm(addDays(today, w2 * 7)));

  // Graphiques
  var views = { total: { n: totN, p: totP } };
  ['abc', 'att'].forEach(function (k) { if (N[k]) views[k] = { n: N[k], p: Pp[k] }; });
  function newS() { var o = { labels: [], v: {}, est: -1 }; Object.keys(views).forEach(function (k) { o.v[k] = { n: [], p: [] }; }); return o; }
  function pushS(o, lab, ix) { o.labels.push(lab); Object.keys(views).forEach(function (k) { o.v[k].n.push(views[k].n[ix]); o.v[k].p.push(views[k].p[ix]); }); }
  var daily = newS();
  for (i = 0; i < 30; i++) pushS(daily, dm(addDays(today, i)), i);
  // Repères des grosses sorties sur 30 jours, par vue
  daily.marks = {};
  Object.keys(views).forEach(function (k) {
    var by = {};
    flows.forEach(function (f) { if (f.amt < -A.grosseSortie && f.d < 30 && (k === 'total' ? inTotal[f.acc] : f.acc === k)) { (by[f.d] || (by[f.d] = [])).push(f); } });
    daily.marks[k] = Object.keys(by).map(function (d) { var l = by[d].sort(function (a, b) { return a.amt - b.amt; }); return { i: +d, amt: l.reduce(function (s2, f) { return s2 - f.amt; }, 0), name: shortName(l[0].partner || l[0].label) + (l.length > 1 ? ' +' + (l.length - 1) : ''), list: l, txt: l.map(function (f) { return (f.partner || f.label) + ' ' + tnd(-f.amt); }).join('\n') }; });
  });
  var weekly = newS();
  for (var w = 0; w < 13; w++) { var wi = w * 7 + 6; pushS(weekly, 'S' + (w + 1) + ' · ' + dm(addDays(today, wi)), wi); }
  var monthly = newS(), td = parseD(today);
  for (var m = 0; m < 12; m++) {
    var last = new Date(Date.UTC(td.getUTCFullYear(), td.getUTCMonth() + m + 1, 0)), li = idx(isoD(last));
    if (li > 89 && monthly.est < 0) monthly.est = m - 1; // au-delà de 3 mois : estimation à plat (entrées = sorties)
    pushS(monthly, MOIS[last.getUTCMonth()] + ' ' + String(last.getUTCFullYear()).slice(2), Math.min(89, li));
  }

  // Entrées clients 90 jours, concentration
  var byClient = {}, clientIn = 0;
  flows.forEach(function (f) { if (f.client && f.amt > 0 && f.d < 90) { clientIn += f.amt; var k = f.partner || '—'; byClient[k] = (byClient[k] || 0) + f.amt; } });
  var topClients = Object.keys(byClient).map(function (k) { return { partner: k, amount: byClient[k] }; }).sort(function (a, b) { return b.amount - a.amount; });
  var top5 = topClients.slice(0, 5), top5Sum = top5.reduce(function (s, x) { return s + x.amount; }, 0);

  // Alertes
  var alerts = [];
  P.accounts.forEach(function (a) {
    if (!a.inTotal || !num(a.seuil)) return;
    var s = N[a.key];
    for (var i = 0; i <= A.horizonSeuil && i < H; i++) if (s[i] < num(a.seuil)) {
      var mn = minIn(s, A.horizonSeuil + 1);
      alerts.push({ lvl: 'r', txt: '<b>' + esc(a.label) + '</b> passe sous son seuil de ' + tnd(a.seuil) + ' le ' + dmy(addDays(today, i)) + ' (point bas ' + tnd(mn.v) + ' le ' + dm(mn.d) + ').' });
      break;
    }
  });
  if (pbP.v < matelas) alerts.push({ lvl: 'r', txt: 'Scénario prudent : le point bas du <b>' + dmy(pbP.d) + '</b> (' + tnd(pbP.v) + ') passe sous le matelas de sécurité (' + tnd(matelas) + ').' });
  if (overdueTraites.length) alerts.push({ lvl: 'r', txt: overdueTraites.length + ' traite(s) client échue(s) non encaissée(s) depuis plus de ' + A.echuJours + ' jours : ' + tnd(overdueTraites.reduce(function (s, p) { return s + p.amount; }, 0)) + '. Voir « Traites et clients ».' });
  if (overdueSupplier.length) alerts.push({ lvl: 'r', txt: overdueSupplier.length + ' facture(s) fournisseur échue(s) non payée(s) depuis plus de ' + A.echuJours + ' jours : ' + tnd(overdueSupplier.reduce(function (s, m) { return s + m.residualTnd; }, 0)) + '.' });
  var big = flows.filter(function (f) { return f.amt < -A.grosseSortie && f.d <= A.grosseSortieJours; }).sort(function (a, b) { return a.d - b.d; });
  big.slice(0, 4).forEach(function (f) { alerts.push({ lvl: 'o', txt: 'Grosse sortie : ' + esc(f.kind.toLowerCase()) + ' ' + esc(f.partner || f.label) + ', ' + tnd(-f.amt) + ' le ' + dmy(addDays(today, f.d)) + '.' }); });
  if (big.length > 4) alerts.push({ lvl: 'o', txt: (big.length - 4) + ' autre(s) grosse(s) sortie(s) dans les ' + A.grosseSortieJours + ' jours.' });
  flows.filter(function (f) { return f.fiscal && f.d <= A.fiscalJours; }).forEach(function (f) { alerts.push({ lvl: 'o', txt: 'Échéance : ' + esc(f.label) + ', ' + tnd(-f.amt) + ' le ' + dmy(addDays(today, f.d)) + '.' }); });
  Object.keys(rates).forEach(function (c) { var age = diffDays(rates[c].date, today); if (age > A.tauxJours) alerts.push({ lvl: 'o', tech: 1, txt: 'Taux ' + c + ' dans Odoo du ' + dmy(rates[c].date) + ' (' + age + ' jours). Marge de sécurité de ' + P.margeChange + ' % appliquée aux factures en devises.' }); });
  P.accounts.forEach(function (a) {
    if (!manualUsed[a.key]) return;
    var ec = num(a.manual) - odooBal[a.key];
    if (Math.abs(ec) > A.ecartMontant) alerts.push({ lvl: 'o', txt: 'Écart ' + esc(a.label) + ' : solde Odoo ' + tnd(odooBal[a.key]) + ', solde saisi ' + tnd(num(a.manual)) + ' (' + (ec > 0 ? '+' : '−') + fmt(Math.abs(ec)) + ' TND). Relevé à rapprocher.' });
    if (a.manualDate && diffDays(a.manualDate, today) > A.ecartJours) alerts.push({ lvl: 'o', txt: 'Solde saisi de ' + esc(a.label) + ' daté du ' + dmy(a.manualDate) + ' : à mettre à jour.' });
  });
  if (raw.readAt && !opts.noAge) { var hrs = (Date.now() - new Date(raw.readAt).getTime()) / 3600000; if (hrs > A.donneesHeures) alerts.push({ lvl: 'o', txt: 'Données Odoo lues il y a ' + Math.floor(hrs) + ' h : cliquer sur « Actualiser ».' }); }
  if (net.details.length) alerts.push({ lvl: 'i', txt: tnd(net.details.reduce(function (s, x) { return s + x.amount; }, 0)) + ' de factures ouvertes déjà couvertes par ' + net.details.length + ' paiement(s) en cours non lettré(s) dans Odoo, comptés une seule fois : ' +
    net.details.slice().sort(function (a, b) { return b.amount - a.amount; }).slice(0, 5).map(function (x) { return esc(x.p.partner) + ' (' + fmt(x.amount) + ')'; }).join(', ') + (net.details.length > 5 ? '…' : '') + '. À lettrer dans Odoo.' });
  if (stale.length) alerts.push({ lvl: 'i', txt: stale.length + ' paiement(s) « en cours » de plus de ' + P.staleDays + ' jours ne sont pas comptés (souvent déjà passés en banque) : ' + tnd(stale.reduce(function (s, p) { return s + p.amount; }, 0)) + '. Voir « Traites et clients ».' });

  return { today: today, invoices: invoices, start: start, odooBal: odooBal, manualUsed: manualUsed, totalStart: totalStart, N: N, P: Pp, totN: totN, totP: totP,
    flows: flows, stale: stale, excluded: excluded, overdueTraites: overdueTraites, oldClient: oldClient, aging: aging,
    overdueByClient: overdueByClient, avgOut: avgOut, matelas: matelas, pbN: pbN, pbP: pbP, jours: avgOut ? totalStart / avgOut : Infinity,
    reco: reco, monthLow: monthLow, monthLowP: monthLowP, payPlan: payPlan, ioMonth: ioMonth, ioWeeks: ioWeeks, eom: eom, daily: daily, weekly: weekly, monthly: monthly, top5: top5, top5Share: clientIn ? top5Sum / clientIn : 0, clientIn: clientIn,
    alerts: alerts, retard: retard, impayes: impayes, need: need, injects: injects };
}
function direction(raw, R) {
  var somme = function (f) { return R.flows.filter(f).reduce(function (t, x) { return t + Math.abs(x.amt); }, 0); };
  var dettes = (R.invoices || raw.invoices || []).reduce(function (t, m) { return t + (m.type === 'in_invoice' ? m.residualTnd : m.type === 'in_refund' ? -m.residualTnd : 0); }, 0) + somme(function (f) { return f.src && f.src.dir === 'out'; });
  return { net: Math.round(R.totalStart - dettes), str: Math.round(somme(function (f) { return f.kind === 'Traite client' && f.d < 30; }) - somme(function (f) { return f.kind === 'Traite fournisseur' && f.d < 30; })) };
}
return { compute: compute, direction: direction, DEFAULTS: DEFAULTS, merge: merge, addDays: addDays, diffDays: diffDays };
})();
