/* EJEM – Trésorerie prévisionnelle. Page seule : le calcul se fait ici, les données viennent du relais Google. */
(function () {
'use strict';

var RELAY = (window.EJEM_CONFIG && window.EJEM_CONFIG.RELAY_URL || '').trim();
var DEMO = !RELAY || /[?&]demo=1/.test(location.search);
var TOKEN_KEY = 'ejem_tres_token';
var H = 370; // horizon de calcul en jours

/* ---------------- Paramètres par défaut ---------------- */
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

/* ---------------- Outils ---------------- */
function $(s, r) { return (r || document).querySelector(s); }
function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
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
var MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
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
function toast(msg) { var t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3000); }

/* ---------------- État ---------------- */
var S = { raw: null, params: clone(DEFAULTS), photos: [], tab: 'dash', retard: null, impayes: null, selCell: null, fiab: null, res: null };

/* ---------------- Relais ---------------- */
function api(action, body) {
  if (DEMO) return demoApi(action, body);
  var payload = Object.assign({ action: action, token: localStorage.getItem(TOKEN_KEY) || '' }, body || {});
  // Sans limite, un relais muet laisserait l'écran attendre pour toujours. La lecture d'Odoo a droit à plus de temps.
  var coupe = new AbortController(), delai = window.DELAI_MAX || (action === 'refresh' ? 180000 : 60000);
  var minuteur = setTimeout(function () { coupe.abort(); }, delai);
  return fetch(RELAY, { method: 'POST', body: JSON.stringify(payload), signal: coupe.signal })
    .then(function (r) { return r.json(); })
    .catch(function (e) { throw new Error(coupe.signal.aborted ? 'pas de réponse du relais, réessayer dans une minute.' : 'relais injoignable, vérifier la connexion internet.'); })
    .finally(function () { clearTimeout(minuteur); })
    .then(function (j) {
      if (j.auth) { localStorage.removeItem(TOKEN_KEY); showLogin(j.error); throw new Error(j.error); }
      return j;
    });
}

/* ======================================================================
   MOTEUR DE CALCUL
   ====================================================================== */
/* Factures ouvertes moins les paiements en cours pas encore lettrés dans Odoo : sans cela, le paiement ET sa facture seraient comptés.
   Même montant d'abord, puis la plus ancienne échéance. Rend des copies : la lecture Odoo n'est pas modifiée. */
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

/* Chiffres « direction » calculés par la trésorerie (bande du tableau de bord, et photo du 1er dans le relais) */
function direction(raw, R) {
  var somme = function (f) { return R.flows.filter(f).reduce(function (t, x) { return t + Math.abs(x.amt); }, 0); };
  var dettes = (R.invoices || raw.invoices || []).reduce(function (t, m) { return t + (m.type === 'in_invoice' ? m.residualTnd : m.type === 'in_refund' ? -m.residualTnd : 0); }, 0) + somme(function (f) { return f.src && f.src.dir === 'out'; });
  return { net: Math.round(R.totalStart - dettes), str: Math.round(somme(function (f) { return f.kind === 'Traite client' && f.d < 30; }) - somme(function (f) { return f.kind === 'Traite fournisseur' && f.d < 30; })) };
}

/* Solde réel total par jour (historique Odoo) */
function realDaily(raw, P) {
  var h = raw.history; if (!h) return {};
  var accs = {};
  P.accounts.forEach(function (a) { if (!a.inTotal) return; (a.journals || []).forEach(function (jid) { (raw.journals || []).forEach(function (j) { if (j.id === jid) accs[j.accountId] = 1; }); }); });
  var b = 0; Object.keys(h.opening || {}).forEach(function (k) { if (accs[k]) b += h.opening[k]; });
  var byDay = {}; (h.moves || []).forEach(function (m) { if (accs[m.accountId]) byDay[m.date] = (byDay[m.date] || 0) + m.amount; });
  var out = {}, d = h.start, end = raw.today;
  while (d <= end) { b += byDay[d] || 0; out[d] = b; d = addDays(d, 1); }
  return out;
}

/* Fiabilité : photo la plus ancienne d'au moins 7 jours (idéalement 28+) comparée au réel */
function computeFiab() {
  S.fiab = null;
  var today = S.raw.today;
  var cands = S.photos.filter(function (d) { return diffDays(d, today) >= 7; });
  if (!cands.length) { renderIfDash(); return; }
  var good = cands.filter(function (d) { return diffDays(d, today) >= 28; });
  var pick = good.length ? good[good.length - 1] : cands[0];
  api('photo', { date: pick }).then(function (j) {
    if (!j.ok) return;
    var real = realDaily(S.raw, S.params);
    var r = compute(j.raw, S.params, { ignoreManual: true, noAge: true });
    var err = 0, base = 0, n = 0;
    for (var i = 0; i < 31; i++) {
      var d = addDays(j.raw.today, i); if (d >= today) break;
      if (real[d] == null) continue;
      err += Math.abs(r.totN[i] - real[d]); base += Math.abs(real[d]); n++;
    }
    if (n) S.fiab = { pct: err / base * 100, from: j.raw.today, to: addDays(j.raw.today, n - 1), days: n };
    renderIfDash();
  }).catch(function () {});
}
function renderIfDash() { if (S.tab === 'dash' && S.res) render(); }

/* ======================================================================
   AFFICHAGE
   ====================================================================== */
var C = { te: '#017E84', or: '#B45309', re: '#B42318', mu: '#5E5E63', abc: '#714B67', att: '#2F6DB5' };
var ACC_NAME = { abc: 'ABC', att: 'Attijari' };

function shortName(s) { s = String(s || '').replace(/\b(STE|STÉ|SARL|SA|SUARL|LTD|A\.?Ş\.?|TUNISIE|TUNISIA|SOCIETE|SOCIÉTÉ)\b\.?/gi, '').replace(/\s+/g, ' ').trim(); return s.split(' ').slice(0, 2).join(' ').slice(0, 16); }

function chartSvg(title, sub, s, tick, view, ref, refLabel) {
  var W = 1000, Hh = 300, l = 64, r = 14, t = 14, b = 30;
  var n = s.v[view].n, p = s.v[view].p, est = s.est, marks = (s.marks || {})[view] || [];
  var vals = n.concat(p, [ref, 0]);
  var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
  var span = hi - lo || 1; lo -= span * 0.08; hi += span * 0.06;
  var X = function (i) { return l + (W - l - r) * i / (n.length - 1); };
  var Y = function (v) { return t + (Hh - t - b) * (1 - (v - lo) / (hi - lo)); };
  var step = Math.pow(10, Math.floor(Math.log10((hi - lo) / 5))); var k = (hi - lo) / 5 / step; step *= k > 5 ? 10 : k > 2 ? 5 : k > 1 ? 2 : 1;
  var g = '';
  if (est >= 0) g += '<rect x="' + X(est).toFixed(1) + '" y="' + t + '" width="' + (W - r - X(est)).toFixed(1) + '" height="' + (Hh - t - b) + '" fill="#F5F5F7"/><text x="' + (X(est) + 8).toFixed(1) + '" y="' + (t + 14) + '" font-size="12" fill="' + C.mu + '">Estimation : entrées = sorties</text>';
  for (var v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    var y = Y(v).toFixed(1);
    g += '<line x1="' + l + '" x2="' + (W - r) + '" y1="' + y + '" y2="' + y + '" stroke="' + (Math.abs(v) < step / 2 ? '#C9C9D1' : '#EEEEF2') + '"/><text x="' + (l - 8) + '" y="' + (+y + 4) + '" text-anchor="end" font-size="12" fill="' + C.mu + '">' + fmt(v / 1000) + ' k</text>';
  }
  s.labels.forEach(function (lab, i) { if (i % tick === 0) g += '<text x="' + X(i).toFixed(1) + '" y="' + (Hh - 8) + '" text-anchor="middle" font-size="12" fill="' + C.mu + '">' + esc(lab.split(' · ').pop()) + '</text>'; });
  var topAmt = marks.map(function (mk) { return mk.amt; }).sort(function (a, b) { return b - a; })[5] || 0, qn = 0;
  marks.forEach(function (mk) { var x = X(mk.i).toFixed(1), show = mk.amt > topAmt || marks.length <= 6, ly = t + 12 + (qn % 3) * 15, anc = mk.i > n.length * 0.75 ? 'end' : 'start', dx = anc === 'end' ? -4 : 4; if (show) { qn++; g += '<text x="' + (+x + dx) + '" y="' + ly + '" text-anchor="' + anc + '" font-size="11" font-weight="600" fill="' + C.re + '">' + esc(mk.name) + ' ' + fmt(mk.amt / 1000) + ' k</text>'; } g += '<g class="mk"><line x1="' + x + '" x2="' + x + '" y1="' + t + '" y2="' + (Hh - b) + '" stroke="' + C.re + '" stroke-opacity=".35" stroke-width="1.5"/><path d="M' + x + ' ' + (Hh - b) + 'l-6 -10h12z" fill="' + C.re + '"/><title>Grosse sortie le ' + esc(s.labels[mk.i]) + ' : ' + tnd(mk.amt) + '\n' + esc(mk.txt) + '</title></g>'; });
  var y0 = Y(0).toFixed(1);
  if (lo < 0) g += '<rect x="' + l + '" y="' + y0 + '" width="' + (W - r - l) + '" height="' + (Hh - b - y0).toFixed(1) + '" fill="' + C.re + '" fill-opacity=".07"/>';
  g += '<line x1="' + l + '" x2="' + (W - r) + '" y1="' + y0 + '" y2="' + y0 + '" stroke="' + C.re + '" stroke-width="2"/><text x="' + (l + 6) + '" y="' + (+y0 - 6) + '" font-size="12" font-weight="600" fill="' + C.re + '">0 : découvert en dessous</text>';
  var ym = Y(ref).toFixed(1);
  g += '<line x1="' + l + '" x2="' + (W - r) + '" y1="' + ym + '" y2="' + ym + '" stroke="' + C.re + '" stroke-width="1.5" stroke-dasharray="2 3"/><text x="' + (W - r) + '" y="' + (+ym - 6) + '" text-anchor="end" font-size="12" fill="' + C.re + '">' + refLabel + ' ' + fmt(ref) + '</text>';
  var pts = function (a, from, to) { var o = []; for (var i = from; i <= to; i++) o.push(X(i).toFixed(1) + ',' + Y(a[i]).toFixed(1)); return o.join(' '); };
  var endR = est >= 0 ? est : n.length - 1, col = view === 'total' ? C.te : C[view];
  g += '<polyline points="' + pts(p, 0, endR) + '" fill="none" stroke="' + C.or + '" stroke-width="2" stroke-dasharray="6 4"/>';
  g += '<polyline points="' + pts(n, 0, endR) + '" fill="none" stroke="' + col + '" stroke-width="3"/>';
  if (est >= 0) { g += '<polyline points="' + pts(n, est, n.length - 1) + '" fill="none" stroke="#9A9AA2" stroke-width="2.5" stroke-dasharray="3 5"/>'; }
  var mi = 0; for (var i = 0; i <= endR; i++) if (n[i] < n[mi]) mi = i;
  g += '<circle cx="' + X(mi).toFixed(1) + '" cy="' + Y(n[mi]).toFixed(1) + '" r="5" fill="#fff" stroke="' + col + '" stroke-width="2.5"/>';
  var bw = (W - l - r) / (n.length - 1);
  s.labels.forEach(function (lab, i) { g += '<rect class="hit" x="' + (X(i) - bw / 2).toFixed(1) + '" y="' + t + '" width="' + bw.toFixed(1) + '" height="' + (Hh - t - b) + '"><title>' + esc(lab) + (est >= 0 && i > est ? ' (estimation)' : '') + '\nNormal : ' + tnd(n[i]) + '\nPrudent : ' + tnd(p[i]) + '</title></rect>'; });
  return '<section class="card chart"><div class="t"><h2>' + title + '</h2><span class="sub">' + sub + '</span></div><svg viewBox="0 0 ' + W + ' ' + Hh + '" role="img" aria-label="' + title + '">' + g + '</svg></section>';
}

function barsSvg(title, sub, s, view, tick) {
  var W = 1000, Hh = 240, l = 64, r = 14, t = 14, b = 30;
  var inn = s.v[view].inn, out = s.v[view].out, nb = inn.length;
  var hi = Math.max.apply(null, inn.concat(out, [1])) * 1.1;
  var mid = t + (Hh - t - b) / 2, hh = (Hh - t - b) / 2;
  var bw = (W - l - r) / nb, w = Math.max(2, bw * 0.62);
  var X = function (i) { return l + bw * i + (bw - w) / 2; };
  var g = '<line x1="' + l + '" x2="' + (W - r) + '" y1="' + mid + '" y2="' + mid + '" stroke="#C9C9D1"/>';
  [1, 0.5].forEach(function (f) { var v = hi * f; [mid - hh * f, mid + hh * f].forEach(function (y, k) { g += '<line x1="' + l + '" x2="' + (W - r) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="#EEEEF2"/><text x="' + (l - 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" font-size="12" fill="' + C.mu + '">' + (k ? '−' : '+') + fmt(v / 1000) + ' k</text>'; }); });
  var si = 0, so = 0;
  s.labels.forEach(function (lab, i) {
    si += inn[i]; so += out[i];
    var hI = hh * inn[i] / hi, hO = hh * out[i] / hi;
    g += '<rect x="' + X(i).toFixed(1) + '" y="' + (mid - hI).toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + hI.toFixed(1) + '" fill="' + C.te + '" rx="2"/>';
    g += '<rect x="' + X(i).toFixed(1) + '" y="' + mid + '" width="' + w.toFixed(1) + '" height="' + hO.toFixed(1) + '" fill="' + C.re + '" rx="2"/>';
    if (i % tick === 0) g += '<text x="' + (X(i) + w / 2).toFixed(1) + '" y="' + (Hh - 8) + '" text-anchor="middle" font-size="12" fill="' + C.mu + '">' + esc(lab.split(' · ').pop()) + '</text>';
    g += '<rect class="hit" x="' + (l + bw * i).toFixed(1) + '" y="' + t + '" width="' + bw.toFixed(1) + '" height="' + (Hh - t - b) + '"><title>' + esc(lab) + '\nEntrées : ' + tnd(inn[i]) + '\nSorties : ' + tnd(out[i]) + '\nNet : ' + tnd(inn[i] - out[i]) + '</title></rect>';
  });
  return '<section class="card chart"><div class="t"><h2>' + title + '</h2><span class="sub">' + sub + ' · entrées <b class="teal">' + fmt(si) + '</b> · sorties <b class="red">' + fmt(so) + '</b> · net <b>' + fmt(si - so) + '</b> TND</span></div><svg viewBox="0 0 ' + W + ' ' + Hh + '" role="img" aria-label="' + title + '">' + g + '</svg></section>';
}

function tile(l, v, s, color, sm) { return '<div class="tile' + (sm ? ' sm' : '') + '"><span class="l">' + l + '</span><span class="v"' + (color ? ' style="color:' + color + '"' : '') + '>' + v + '</span><span class="s">' + s + '</span></div>'; }

/* Bande « direction » : 7 chiffres comparés au mois dernier (pas de cible ni d'alerte, la couleur dit seulement la tendance) */
function dirBand(R) {
  var D = S.raw.direction, v = (D && D.valeurs) || {}, p = (D && D.prec) || {}, t = direction(S.raw, R);
  var cur = { ca: v.ca, mg: v.mg, dv: v.dv, vs: v.vs, sd: v.sd, net: t.net, str: t.str };
  var mp = D && D.moisPrec ? MOIS[+D.moisPrec.slice(5, 7) - 1] : 'mois dernier';
  var ecart = function (k, sens, unite) {
    var a = cur[k], b = p[k];
    if (a === undefined || a === null) return '<span class="e mu">indisponible</span>';
    if (b === undefined || b === null) return '<span class="e mu">écart à partir de la photo du 1er</span>';
    var d = a - b, c = Math.abs(d) < 1e-9 ? 'mu' : (d > 0) === (sens > 0) ? 'teal' : 'red', sg = d > 0 ? '+' : d < 0 ? '−' : '', ad = Math.abs(d);
    var txt = unite === 'pts' ? sg + ad.toFixed(1).replace('.', ',') + ' pts' : unite === 'n' ? sg + fmt(ad) : sg + fmt(ad) + ' TND' + (unite === '%' && b ? ' (' + sg + Math.round(ad / Math.abs(b) * 100) + ' %)' : '');
    return '<span class="e ' + c + '">' + txt + ' <span class="mu">vs ' + (k === 'net' && p.netApprox ? '≈ ' : '') + mp + (k === 'ca' ? ' au même jour' : '') + '</span></span>';
  };
  var val = function (k, f) { var a = cur[k]; return a === undefined || a === null ? '—' : f(a); };
  var tl = function (l, k, f, sens, unite, s) { return '<div class="tile sm"><span class="l">' + l + '</span><span class="v">' + val(k, f) + '</span>' + ecart(k, sens, unite) + (s ? '<span class="s">' + s + '</span>' : '') + '</div>'; };
  var kdt = function (x) { return fmt(x) + ' <small>TND</small>'; };
  var err = D && D.erreurs && D.erreurs.length ? '<p class="sub red" style="margin:0">' + D.erreurs.map(esc).join(' · ') + '</p>' : '';
  return '<section class="dirb" aria-label="Chiffres du mois">' + '<div class="dir">' +
    tl('CA HT du mois', 'ca', kdt, 1, '%') +
    tl('Marge brute', 'mg', function (x) { return String(x).replace('.', ',') + ' %'; }, 1, 'pts') +
    tl('Devis sans réponse', 'dv', function (x) { return fmt(x); }, -1, 'n', v.dvMontant !== undefined ? fmt(v.dvMontant) + ' TND HT' : '') +
    tl('Valeur du stock', 'vs', kdt, -1) +
    tl('Stock dormant', 'sd', kdt, -1, '', 'non vendu depuis 180 j') +
    tl('Trésorerie − dettes fourn.', 'net', kdt, 1) +
    tl('Traites à recevoir − à payer', 'str', kdt, 1, '', '30 prochains jours') +
    '</div>' + (D ? err : '<p class="sub" style="margin:0">Chiffres du mois : cliquer sur « Actualiser » pour les lire dans Odoo.</p>') + '</section>';
}

function viewDash(R) {
  var ALS = (S.noCode ? [{ lvl: 'r', txt: '<b>Aucun code d\'accès défini</b> : choisir un code dans « Paramètres », rubrique Accès.' }] : []).concat(R.alerts.filter(function (a) { return !a.tech; }));
  var P = S.params, h = '', side = '', view = S.view || 'total';
  var acc = P.accounts.filter(function (a) { return a.key === view; })[0];
  var ref = view === 'total' ? R.matelas : num(acc && acc.seuil), refLabel = view === 'total' ? 'Matelas' : 'Seuil';
  var col = view === 'total' ? C.te : C[view];
  var li = function (c, d, txt) { return '<span><svg width="26" height="8" aria-hidden="true"><line x1="0" x2="26" y1="4" y2="4" stroke="' + c + '" stroke-width="3"' + (d ? ' stroke-dasharray="' + d + '"' : '') + '/></svg>' + txt + '</span>'; };
  h += '<div class="toolbar"><div class="seg" role="tablist">' + [['total', 'Total'], ['abc', 'ABC'], ['att', 'Attijari']].map(function (x) { return '<button data-view="' + x[0] + '" aria-pressed="' + (view === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>' +
    '<div class="legend">' + li(col, '', 'Prévision') + li(C.or, '6 4', 'Prudent') + li(C.re, '2 3', view === 'total' ? 'Matelas de sécurité' : 'Seuil du compte') + '<span><svg width="12" height="12" aria-hidden="true"><path d="M6 12l-6-10h12z" fill="' + C.re + '"/></svg>Grosse sortie</span></div></div>';
  var curM = MOIS[parseD(R.today).getUTCMonth()];
  h += chartSvg('Solde jour par jour', '30 prochains jours · survoler pour lire', R.daily, 3, view, ref, refLabel) +
    barsSvg('Entrées et sorties, ' + curM + ' (reste du mois)', 'par jour', R.ioMonth, view, R.eom > 15 ? 2 : 1) +
    chartSvg('Solde semaine par semaine', '13 semaines', R.weekly, 1, view, ref, refLabel) +
    barsSvg('Entrées et sorties, 12 semaines', 'par semaine', R.ioWeeks, view, 1) +
    chartSvg('Solde mois par mois', '12 mois, fin de mois', R.monthly, 1, view, ref, refLabel);
  // Colonne de droite
  var rc = R.reco, todo = [];
  if (rc.sur) todo.push('Placer <b>' + tnd(rc.sur) + '</b> en compte à terme, 12 mois');
  if (rc.plan[0].amount) todo.push('Placer <b>' + tnd(rc.plan[0].amount) + '</b> en certificat de dépôt, 10 jours');
  var nxt = rc.plan.filter(function (x, i) { return i > 0 && x.amount; })[0];
  var nm = { total: 'Total', abc: 'ABC', att: 'Attijari' };
  var inj = R.injects || [];
  side += '<section class="card need"><span class="l">Besoin de fonds sur 90 jours</span>' + (inj.length ? inj.map(function (x) {
    var tot = x.inv.reduce(function (s2, v) { return s2 + v.amt; }, 0);
    var tr = Math.min(x.spare, x.amount), fresh = x.amount - tr;
    return '<div class="big">Pour payer ces factures fournisseurs à leur échéance, il manque <b>' + tnd(x.amount) + '</b> sur <b>' + nm[x.acc] + '</b> avant le <b>' + dmy(x.before) + '</b> :</div>' +
      (tr ? '<div class="pl"><b>1. Virement interne</b> ' + nm[x.other] + ' → ' + nm[x.acc] + ' : <b>' + tnd(tr) + '</b> avant le ' + dmy(x.before) + ' (' + nm[x.other] + ' reste au-dessus de 0).</div>' : '') +
      (fresh ? '<div class="pl red"><b>' + (tr ? '2. ' : '') + 'Argent frais à injecter</b> sur ' + nm[x.acc] + ' : <b>' + tnd(fresh) + '</b> avant le ' + dmy(x.before) + '.</div>' : '<div class="pl teal">Pas d\'argent frais nécessaire.</div>') +
      (x.inv.length ? '<table class="t mini"><thead><tr><th>Fournisseur</th><th>Échéance</th><th class="n">Montant</th></tr></thead><tbody>' +
        x.inv.map(function (v) { var late = v.due && v.due < R.today; return '<tr><td>' + esc(v.partner) + (v.n > 1 ? ' <span class="sub">(' + v.n + ' fact.)</span>' : '') + '</td><td class="' + (late ? 'red' : '') + '">' + (late ? 'échue' : dm(v.due)) + '</td><td class="n">' + fmt(v.amt) + '</td></tr>'; }).join('') +
        '<tr><td><b>Total</b></td><td></td><td class="n"><b>' + fmt(tot) + '</b></td></tr></tbody></table>' : '') +
      '<span class="s">Les traites émises et reçues sont déjà comptées (non listées).</span>' +
      (x.later ? '<div class="pl teal">Ou bien : paie ces factures à partir du <b>' + dmy(x.later) + '</b>, ni virement ni injection.</div>' : '') +
      (x.onlyPrudent ? '<span class="s">Calcul en scénario prudent (factures clients payées ' + R.retard + ' jours en retard, ' + R.impayes + ' % de traites impayées, traites à leur date). Si les clients paient à l\'heure : rien à injecter.</span>' : '');
  }).join('<hr>') : '<div class="pl teal">Rien à injecter : aucun compte ne passe sous 0 sur 90 jours, même en prudent.</div>') + '</section>';
  side += '<section class="card place"><span class="l">À faire ce mois</span>' + (todo.length ? todo.map(function (t2) { return '<div class="pl">' + t2 + '</div>'; }).join('') : '<div class="pl">Rien à placer ce mois.</div>') +
    (nxt ? '<span class="s">Prochain certificat 10 jours : ' + tnd(nxt.amount) + ' le ' + dm(nxt.from) + '.</span>' : '') +
    '<button class="lnk" data-go="plac">Voir le plan</button></section>';
  var kpi = function (l, v, s2, c) { return '<div class="kpi"><span class="l">' + l + '</span><b' + (c ? ' style="color:' + c + '"' : '') + '>' + v + '</b><span class="s">' + s2 + '</span></div>'; };
  side += '<section class="card kpis">' +
    kpi('Solde total', tnd(R.totalStart), 'ABC ' + fmt(R.start.abc) + ' · Attijari ' + fmt(R.start.att)) +
    kpi('Point bas 90 jours', tnd(R.pbN.v), 'le ' + dmy(R.pbN.d) + ' · prudent ' + fmt(R.pbP.v), R.pbN.v < R.matelas ? C.re : C.te) +
    kpi('Point bas de ' + curM, tnd(R.monthLow.v), 'le ' + dmy(R.monthLow.d) + ' · prudent ' + fmt(R.monthLowP.v) + ' le ' + dm(R.monthLowP.d), R.monthLow.v < R.matelas ? C.re : C.te) +
    kpi('Matelas de sécurité', tnd(R.matelas), P.matelasJours + ' jours de sorties') +
    '<details class="def"><summary>Qu\'est-ce que le matelas ?</summary>' + matelasDef(R) + '</details>' +
    '<details class="def"><summary>Prévision ou prudent : quelle différence ?</summary>' + prudentDef(R) + '</details></section>';
  var bigs = []; (R.daily.marks[view] || []).forEach(function (mk) { mk.list.forEach(function (f) { bigs.push({ d: mk.i, f: f }); }); });
  side += '<section class="card flush"><div class="alerts"><h2>Grosses sorties <span class="sub">30 jours, plus de ' + fmt(P.alerts.grosseSortie) + ' TND</span></h2>' +
    (bigs.length ? '<table class="t mini"><tbody>' + bigs.map(function (x) { return '<tr><td>' + dm(addDays(R.today, x.d)) + '</td><td>' + esc(x.f.partner || x.f.label) + '<br><span class="sub">' + esc(x.f.kind) + '</span></td><td class="n red">' + fmt(-x.f.amt) + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted" style="margin:0">Aucune.</p>') +
    '<button class="lnk" data-go="pay">Quand payer les fournisseurs ?</button></div></section>';
  var urg = ALS.filter(function (a) { return a.lvl === 'r'; }), rest = ALS.filter(function (a) { return a.lvl !== 'r'; });
  var al = function (a) { return '<div class="al ' + a.lvl + '"><span>' + a.txt + '</span></div>'; };
  var hidden = urg.slice(5).concat(rest);
  side += '<section class="card flush" aria-label="Alertes"><div class="alerts"><h2>Urgent <span class="sub">(' + urg.length + ')</span></h2>' +
    (urg.length ? urg.slice(0, 5).map(al).join('') : '<p class="muted" style="margin:0">Rien d\'urgent.</p>') +
    (hidden.length ? '<details><summary>+ ' + hidden.length + ' autre(s) point(s) à voir</summary>' + hidden.map(al).join('') + '</details>' : '') + '</div></section>';
  var rows = '', sum = { o: 0, s: 0 };
  P.accounts.forEach(function (a) {
    var o = R.odooBal[a.key], s = R.start[a.key], ec = R.manualUsed[a.key] ? s - o : 0;
    var mn = { v: Infinity, i: 0 }; for (var i = 0; i < 31; i++) if (R.N[a.key][i] < mn.v) mn = { v: R.N[a.key][i], i: i };
    var below = num(a.seuil) && mn.v < num(a.seuil);
    if (a.inTotal) { sum.o += o; sum.s += s; }
    rows += '<tr class="' + (a.inTotal ? '' : 'dim') + '"><td><b>' + esc(a.label) + '</b>' + (a.inTotal ? '' : ' <span class="sub">hors total</span>') + '</td><td class="n">' + fmt(o) + '</td><td class="n">' + (R.manualUsed[a.key] ? fmt(s) + '<br><span class="sub">au ' + dm(a.manualDate) + '</span>' : '<span class="muted">—</span>') + '</td><td class="n ' + (Math.abs(ec) > P.alerts.ecartMontant ? 'orange' : '') + '">' + (ec ? (ec > 0 ? '+' : '−') + fmt(Math.abs(ec)) : '—') + '</td><td class="n ' + (below ? 'red' : '') + '">' + (a.inTotal ? fmt(mn.v) + ' le ' + dm(addDays(R.today, mn.i)) : '—') + '</td><td class="n">' + (num(a.seuil) ? fmt(a.seuil) : '—') + '</td></tr>';
  });
  h += '<section class="card flush"><div class="ch"><h2>Soldes par compte <span class="sub">en TND</span></h2><span class="sub">Le solde saisi (Paramètres) est prioritaire sur Odoo.</span></div><div class="scroll"><table class="t"><thead><tr><th>Compte</th><th class="n">Solde Odoo</th><th class="n">Solde saisi</th><th class="n">Écart</th><th class="n">Point bas 30 jours</th><th class="n">Seuil</th></tr></thead><tbody>' + rows + '</tbody><tfoot><tr><td>Total</td><td class="n">' + fmt(sum.o) + '</td><td class="n">' + fmt(sum.s) + '</td><td class="n">' + (sum.s - sum.o ? fmt(sum.s - sum.o) : '—') + '</td><td class="n">' + fmt(R.pbN.v) + ' le ' + dm(R.pbN.d) + ' (90 j)</td><td></td></tr></tfoot></table></div></section>';
  // Prochains mouvements
  var next = R.flows.filter(function (f) { return f.d < 14 && Math.abs(f.amt) >= 10000 && f.acc && S.params.accounts.some(function (a) { return a.key === f.acc && a.inTotal; }); }).sort(function (a, b) { return a.d - b.d || a.amt - b.amt; }).slice(0, 12);
  h += '<section class="card flush"><div class="ch"><h2>Principaux mouvements des 14 prochains jours <span class="sub">10 000 TND et plus, 12 au maximum</span></h2></div><div class="scroll"><table class="t"><thead><tr><th>Date</th><th>Type</th><th>Tiers / libellé</th><th>Compte</th><th class="n">Entrée</th><th class="n">Sortie</th></tr></thead><tbody>' +
    (next.length ? next.map(function (f) { return '<tr><td>' + dm(addDays(R.today, f.d)) + '</td><td>' + esc(f.kind) + '</td><td>' + esc(f.partner || '') + ' <span class="sub">' + esc(f.label) + '</span></td><td>' + esc(accLabel(f.acc)) + '</td><td class="n teal">' + (f.amt > 0 ? fmt(f.amt) : '') + '</td><td class="n red">' + (f.amt < 0 ? fmt(-f.amt) : '') + '</td></tr>'; }).join('') : '<tr><td colspan="6" class="muted">Aucun mouvement important.</td></tr>') + '</tbody></table></div></section>';
  return dirBand(R) + '<div class="dash"><div class="center">' + h + '</div><aside class="side">' + side + '</aside></div>';
}
function nextWorkDay(d) { var x = addDays(d, 1); while ([0, 6].indexOf(parseD(x).getUTCDay()) >= 0) x = addDays(x, 1); return x; }

function prudentDef(R) {
  return '<p><b>Prévision</b> : chaque client paie à l\'échéance, avec son retard habituel (calculé sur ses factures échues). Toutes les traites sont payées.</p>' +
    '<p><b>Prudent</b> (pessimiste) : on suppose en plus que <b>les factures clients non réglées sont payées ' + R.retard + ' jours plus tard</b> et que <b>' + R.impayes + ' % des traites clients reviennent impayées</b>. Les traites restent à leur date d\'échéance : elles sont payées ou impayées, pas en retard. Les sorties ne changent pas. C\'est la courbe orange : si elle tient au-dessus de 0, tu es couvert même si les encaissements dérapent.</p>' +
    '<p class="sub">Ces deux valeurs se règlent dans Paramètres (« Retard clients » et « Traites impayées »).</p>';
}

function matelasDef(R) {
  var P = S.params;
  return '<p>La réserve que l\'appli ne propose jamais de placer ni de dépenser : de quoi couvrir <b>' + P.matelasJours + ' jours de sorties</b> si plus rien n\'entrait.</p>' +
    '<p>Calcul, refait à chaque lecture d\'Odoo :<br>1. Sorties prévues sur 90 jours (ABC, Attijari, caisse : factures et traites fournisseurs, charges récurrentes) : <b>' + tnd(R.avgOut * 90) + '</b><br>2. ÷ 90 = <b>' + tnd(R.avgOut) + '</b> par jour<br>3. × ' + P.matelasJours + ' jours = <b>' + tnd(R.matelas) + '</b></p>' +
    '<p class="sub">Le nombre de jours se règle dans Paramètres (« Matelas (jours) »).</p>';
}

function viewPay(R) {
  var h = '', q = (S.payQ || '').toLowerCase();
  var rows = R.payPlan.filter(function (x) { return !q || (x.partner + ' ' + x.label).toLowerCase().indexOf(q) >= 0; });
  var tot = rows.reduce(function (s2, x) { return s2 + x.amt; }, 0);
  var cell = function (d, due) { if (!d) return '<span class="red">pas avant 90 j</span>'; var late = due && d > due && d > R.today; return '<span class="' + (d <= R.today ? 'teal' : late ? 'orange' : '') + '">' + (d <= R.today ? 'maintenant' : dmy(d)) + '</span>'; };
  h += '<section class="card" style="display:flex;flex-direction:column;gap:10px"><h2>Quand payer les factures fournisseurs ?</h2><p class="muted" style="margin:0;line-height:1.5">Factures non payées dans Odoo, prises dans l\'ordre d\'échéance (les plus anciennes d\'abord). Pour chacune : la première date à partir de laquelle on peut payer sans que le solde total passe sous le matelas (' + tnd(R.matelas) + '), ou sous 0, en <b>scénario prudent</b> et en tenant compte des factures payées avant elle. Devises : taux Odoo + ' + S.params.margeChange + ' %.</p>' +
    '<label class="f" style="max-width:360px">Chercher un fournisseur<input class="in" id="payQ" value="' + esc(S.payQ || '') + '" placeholder="Larplast, Yomser, Ronesans…"></label></section>';
  var sim = S.sim || (S.sim = { ids: {}, date: nextWorkDay(R.today) });
  var nSel = Object.keys(sim.ids).length;
  if (nSel) {
    var R2 = compute(S.raw, S.params, { sim: sim }), selAmt = R.payPlan.filter(function (x) { return sim.ids[x.id]; }).reduce(function (s2, x) { return s2 + x.amt; }, 0);
    var lowAcc = function (RR, k) { var m = Infinity, d = 0; for (var i = 0; i < 31; i++) if (RR.N[k][i] < m) { m = RR.N[k][i]; d = i; } return { v: m, d: addDays(RR.today, d) }; };
    var line = function (lab, a, b, floor) { var c = b.v < 0 ? 'red' : b.v < floor ? 'orange' : 'teal'; return '<tr><td>' + lab + '</td><td class="n">' + fmt(a.v) + ' <span class="sub">' + dm(a.d) + '</span></td><td class="n ' + c + '">' + fmt(b.v) + ' <span class="sub">' + dm(b.d) + '</span></td></tr>'; };
    var verdict = R2.pbP.v < 0 ? '<span class="red">Non : le solde prudent passe sous 0.</span>' : R2.pbP.v < R2.matelas ? '<span class="orange">Possible, mais on entame le matelas en scénario prudent.</span>' : '<span class="teal">Oui, le matelas reste intact.</span>';
    h += '<section class="card simres"><h2>Si je paie ' + nSel + ' facture(s), ' + tnd(selAmt) + ', le ' + dmy(sim.date) + '</h2><p style="margin:0;font-size:15px">' + verdict + '</p><div class="scroll"><table class="t"><thead><tr><th>Point bas</th><th class="n">Sans ce paiement</th><th class="n">Avec ce paiement</th></tr></thead><tbody>' +
      line('Total, 90 jours', R.pbN, R2.pbN, R.matelas) + line('Total prudent, 90 jours', R.pbP, R2.pbP, R.matelas) + line('ABC, 30 jours', lowAcc(R, 'abc'), lowAcc(R2, 'abc'), 0) + line('Attijari, 30 jours', lowAcc(R, 'att'), lowAcc(R2, 'att'), 0) +
      '</tbody></table></div><p class="sub" style="margin:0">Matelas : ' + tnd(R.matelas) + '. Vert : au-dessus du matelas. Orange : sous le matelas. Rouge : sous 0.</p></section>';
  }
  h += '<section class="card" style="display:flex;flex-wrap:wrap;gap:12px;align-items:end"><label class="f">Simuler un paiement le<input class="in" type="date" id="simDate" value="' + sim.date + '"></label><button class="btn sec small" type="button" id="simAll">Cocher la liste affichée</button><button class="btn sec small" type="button" id="simNone">Tout décocher</button><span class="muted">Coche les factures à payer : le résultat s\'affiche au-dessus.</span></section>';
  h += '<section class="card flush"><div class="ch"><h2>' + rows.length + ' factures <span class="sub">' + tnd(tot) + '</span></h2><span class="sub">Vert : payable maintenant. Orange : possible seulement après l\'échéance.</span></div><div class="scroll"><table class="t"><thead><tr><th></th><th>Fournisseur</th><th>Facture</th><th>Échéance</th><th class="n">Montant TND</th><th>Sans toucher au matelas</th><th>Au plus tôt (solde ≥ 0)</th></tr></thead><tbody>' +
    (rows.length ? rows.map(function (x) { var late = x.due && x.due < R.today; return '<tr><td><input type="checkbox" class="simck" data-id="' + x.id + '"' + (sim.ids[x.id] ? ' checked' : '') + '></td><td><b>' + esc(x.partner) + '</b></td><td>' + esc(x.label) + (x.cur && x.cur !== 'TND' ? '<br><span class="sub">' + fmt(x.residual) + ' ' + esc(x.cur) + '</span>' : '') + '</td><td class="' + (late ? 'red' : '') + '">' + dmy(x.due) + (late ? ' (échue)' : '') + '</td><td class="n">' + fmt(x.amt) + '</td><td>' + cell(x.okMatelas, x.due) + '</td><td>' + cell(x.okZero, x.due) + '</td></tr>'; }).join('') : '<tr><td colspan="7" class="muted">Aucune facture.</td></tr>') + '</tbody></table></div></section>';
  return h;
}
function accLabel(k) { var a = S.params.accounts.filter(function (x) { return x.key === k; })[0]; return a ? a.label : k; }

function viewTraites(R) {
  var P = S.params, today = R.today, td = parseD(today), h = '';
  var cols = []; for (var m = 0; m < 4; m++) { var d = new Date(Date.UTC(td.getUTCFullYear(), td.getUTCMonth() + m, 1)); cols.push({ y: d.getUTCFullYear(), m: d.getUTCMonth(), label: (m === 0 ? MOIS[d.getUTCMonth()] + ' (reste)' : MOIS[d.getUTCMonth()]) }); }
  cols.push({ rest: true, label: 'Après' });
  var traites = R.flows.filter(function (f) { return f.traite; });
  var colOf = function (f) { var d = parseD(addDays(today, f.d)); for (var i = 0; i < 4; i++) if (d.getUTCFullYear() === cols[i].y && d.getUTCMonth() === cols[i].m) return i; return 4; };
  var grid = {}; traites.forEach(function (f) { var k = f.acc + '|' + colOf(f); (grid[k] || (grid[k] = [])).push(f); });
  var accs = P.accounts.filter(function (a) { return traites.some(function (f) { return f.acc === a.key; }); });
  var rows = accs.map(function (a) {
    var tot = 0, cnt = 0;
    return '<tr><td><b>' + esc(a.label) + '</b></td>' + cols.map(function (c, i) {
      var list = grid[a.key + '|' + i] || [], s = list.reduce(function (x, f) { return x + f.amt; }, 0); tot += s; cnt += list.length;
      var sel = S.selCell === a.key + '|' + i;
      return list.length ? '<td class="n' + (sel ? ' sel' : '') + '"><button class="cell" data-cell="' + a.key + '|' + i + '">' + fmt(s) + '<br><span class="sub">' + list.length + ' traites</span></button></td>' : '<td class="n muted">—</td>';
    }).join('') + '<td class="n"><b>' + fmt(tot) + '</b><br><span class="sub">' + cnt + ' traites</span></td></tr>';
  }).join('');
  var foot = '<tr><td>Total</td>' + cols.map(function (c, i) { var s = 0; accs.forEach(function (a) { (grid[a.key + '|' + i] || []).forEach(function (f) { s += f.amt; }); }); return '<td class="n">' + fmt(s) + '</td>'; }).join('') + '<td class="n">' + fmt(traites.reduce(function (s, f) { return s + f.amt; }, 0)) + '</td></tr>';
  h += '<section class="card flush"><div class="ch"><h2>Portefeuille de traites clients <span class="sub">par banque et mois d\'échéance, en TND</span></h2><span class="sub">Les traites échues non encaissées sont comptées dans le premier mois. Cliquer sur un montant pour le détail.</span></div><div class="scroll"><table class="t"><thead><tr><th>Banque</th>' + cols.map(function (c) { return '<th class="n">' + c.label + '</th>'; }).join('') + '<th class="n">Total</th></tr></thead><tbody>' + (rows || '<tr><td colspan="7" class="muted">Aucune traite en portefeuille.</td></tr>') + '</tbody><tfoot>' + foot + '</tfoot></table></div></section>';
  if (S.selCell && grid[S.selCell]) {
    var p2 = S.selCell.split('|'), list = grid[S.selCell].slice().sort(function (a, b) { return a.d - b.d; });
    h += '<section class="card flush"><div class="ch"><h2>Détail : ' + esc(accLabel(p2[0])) + ', ' + cols[+p2[1]].label + ' <span class="sub">' + list.length + ' traites, ' + tnd(list.reduce(function (s, f) { return s + f.amt; }, 0)) + '</span></h2><button class="btn sec small" data-close="1">Fermer</button></div><div class="scroll"><table class="t"><thead><tr><th>N° traite</th><th>Client</th><th>Échéance</th><th class="n">Montant</th><th>Bordereau</th><th></th></tr></thead><tbody>' +
      list.map(function (f) { var p = f.src; var late = p.due && p.due < today; return '<tr><td>' + esc(p.number || p.name) + '</td><td>' + esc(p.partner) + '</td><td class="' + (late ? 'red' : '') + '">' + dmy(p.due) + (late ? ' (échue)' : '') + '</td><td class="n">' + fmt(p.amount) + '</td><td class="muted">' + esc(p.bordereau || 'Sans bordereau') + '</td><td><button class="lnk" data-excl="' + p.id + '">Exclure</button></td></tr>'; }).join('') + '</tbody></table></div><p class="note" style="padding:12px 20px">« Sans bordereau » ne veut pas dire « non remise » pour les traites saisies avant le 20/10/2026. « Exclure » retire une traite du calcul (ex. déjà encaissée mais pas rapprochée).</p></section>';
  }
  var aged = R.aging.reduce(function (s, x) { return s + x; }, 0) || 1;
  var age = function (l, v, s, c) { return '<div class="tile sm"><span class="l">' + l + '</span><span class="v"' + (c ? ' style="color:' + c + '"' : '') + '>' + tnd(v) + '</span><span class="s">' + Math.round(v / aged * 100) + ' % · ' + s + '</span></div>'; };
  h += '<h2 style="margin:8px 0 0;font-size:18px">Clients en retard de paiement <span class="sub" style="font-size:14px">encours échu : ' + tnd(R.aging.reduce(function (s, x) { return s + x; }, 0)) + '</span></h2>';
  h += '<div class="ages">' + age('0 à 30 jours', R.aging[0], 'attendus sous ' + P.delaiEchus + ' jours') + age('31 à 60 jours', R.aging[1], 'attendus sous ' + P.delaiEchus + ' jours') + age('61 à 90 jours', R.aging[2], 'à relancer en priorité', C.or) + age('Plus de 90 jours', R.aging[3], 'exclus de la prévision', C.re) + '</div>';
  var top = Object.keys(R.overdueByClient).map(function (k) { return R.overdueByClient[k]; }).sort(function (a, b) { return b.amount - a.amount; }).slice(0, 10);
  var tr = function (age) { return age <= 30 ? '<span>0-30 j</span>' : age <= 60 ? '<span>31-60 j</span>' : age <= 90 ? '<span class="orange">61-90 j</span>' : '<span class="red">+90 j</span>'; };
  h += '<section class="card flush"><div class="ch"><h2>Top 10 des retards <span class="sub">en TND</span></h2></div><div class="scroll"><table class="t"><thead><tr><th>#</th><th>Client</th><th class="n">Montant échu</th><th class="n">Plus ancien retard</th><th>Tranche</th><th class="n">Retard moyen appliqué</th></tr></thead><tbody>' +
    (top.length ? top.map(function (c, i) { return '<tr><td>' + (i + 1) + '</td><td><b>' + esc(c.partner) + '</b></td><td class="n">' + fmt(c.amount) + '</td><td class="n">' + c.maxAge + ' j</td><td>' + tr(c.maxAge) + '</td><td class="n">' + (c.maxAge > P.exclusionClients && c.lag === 0 ? 'exclu' : c.lag + ' j') + '</td></tr>'; }).join('') : '<tr><td colspan="6" class="muted">Aucun client en retard.</td></tr>') + '</tbody></table></div></section>';
  // Autres paiements en cours comptés (fournisseurs, chèques, virements) : exclusion possible
  var others = R.flows.filter(function (f) { return f.src && !f.traite; }).sort(function (a, b) { return a.d - b.d || a.amt - b.amt; });
  h += '<section class="card flush"><div class="ch"><h2>Autres paiements « en cours » comptés <span class="sub">' + others.length + ' paiements, ' + tnd(others.reduce(function (s, f) { return s + f.amt; }, 0)) + '</span></h2><span class="sub">Chèques, virements et traites fournisseurs non encore rapprochés. « Exclure » si déjà débité ou crédité en banque.</span></div><div class="scroll"><table class="t"><thead><tr><th>Paiement</th><th>Tiers</th><th>Mode</th><th>Sens</th><th>Date / échéance</th><th class="n">Montant</th><th>Libellé</th><th></th></tr></thead><tbody>' +
    (others.length ? others.map(function (f) { var p = f.src; return '<tr><td>' + esc(p.number || p.name) + '</td><td>' + esc(p.partner) + '</td><td>' + esc(p.method) + '</td><td>' + (p.dir === 'in' ? 'Entrée' : 'Sortie') + '</td><td>' + dmy(p.due || p.date) + '</td><td class="n">' + fmt(p.amount) + '</td><td class="muted">' + esc((p.memo || '').slice(0, 50)) + '</td><td><button class="lnk" data-excl="' + p.id + '">Exclure</button></td></tr>'; }).join('') : '<tr><td colspan="8" class="muted">Aucun.</td></tr>') + '</tbody></table></div></section>';
  // Paiements anciens à vérifier
  var stale = R.stale.slice().sort(function (a, b) { return b.amount - a.amount; });
  var exc = R.excluded;
  h += '<section class="card flush"><div class="ch"><h2>Paiements « en cours » à vérifier <span class="sub">plus de ' + P.staleDays + ' jours, non comptés</span></h2><span class="sub">Souvent déjà passés en banque mais pas rapprochés dans Odoo.</span></div><div class="scroll"><table class="t"><thead><tr><th>Paiement</th><th>Tiers</th><th>Mode</th><th>Sens</th><th>Date / échéance</th><th class="n">Montant</th><th></th></tr></thead><tbody>' +
    (stale.length ? stale.map(function (p) { return '<tr><td>' + esc(p.number || p.name) + '</td><td>' + esc(p.partner) + '</td><td>' + esc(p.method) + '</td><td>' + (p.dir === 'in' ? 'Entrée' : 'Sortie') + '</td><td>' + dmy(p.due || p.date) + '</td><td class="n">' + fmt(p.amount) + '</td><td><button class="lnk" data-incl="' + p.id + '">Compter quand même</button> · <button class="lnk" data-excl="' + p.id + '">Exclure</button></td></tr>'; }).join('') : '<tr><td colspan="7" class="muted">Aucun.</td></tr>') +
    exc.map(function (p) { return '<tr class="dim"><td>' + esc(p.number || p.name) + '</td><td>' + esc(p.partner) + '</td><td>' + esc(p.method) + '</td><td>Exclu à la main</td><td>' + dmy(p.due || p.date) + '</td><td class="n">' + fmt(p.amount) + '</td><td><button class="lnk" data-unexcl="' + p.id + '">Réintégrer</button></td></tr>'; }).join('') + '</tbody></table></div></section>';
  return h;
}

function viewPlac(R) {
  var P = S.params, h = '', rc = R.reco;
  h += '<section class="card reco"><div style="display:flex;flex-direction:column;gap:6px;flex:1 1 320px"><span style="font-size:12px;font-weight:600;color:var(--mu);text-transform:uppercase;letter-spacing:.04em">Trésorerie oisive : compte à terme 12 mois</span><span class="big">' + tnd(rc.sur) + '</span><span style="line-height:1.5">Ce qui reste au-dessus du matelas au point le plus bas des 3 mois, en <b>scénario prudent</b>. Au-delà de 3 mois, on suppose que les entrées couvrent les sorties.</span></div>' +
    '<div class="boxes"><div><span class="muted">Point bas prudent (90 j)</span><b>' + fmt(R.pbP.v) + '</b><span class="muted">le ' + dmy(R.pbP.d) + '</span></div><div><span class="muted">− Matelas (' + P.matelasJours + ' jours)</span><b>' + fmt(R.matelas) + '</b><span class="muted">sorties moyennes</span></div><div class="hl"><span style="color:#714B67">= 12 mois</span><b style="color:#714B67">' + fmt(rc.sur) + '</b><span class="muted">arrondi au millier</span></div></div><details class="def" style="flex-basis:100%"><summary>Qu\'est-ce que le matelas ?</summary>' + matelasDef(R) + '</details></section>';
  var defAcc = P.accounts.filter(function (a) { return a.inTotal && a.key !== 'caisse'; })[0];
  var cds = rc.plan.map(function (x, i) { return x.amount ? '<tr><td><b>' + dmy(x.from) + '</b></td><td>Certificat de dépôt</td><td class="n">' + fmt(x.amount) + '</td><td class="n">10 j</td><td>' + dmy(x.to) + '</td><td>' + (x.amount / 500000) + ' tranche(s) ; libre sur la courbe prudente : ' + fmt(x.free) + '</td><td><button class="btn small" data-prefill="cd' + i + '">Préparer</button></td></tr>' : ''; }).join('');
  h += '<section class="card flush"><div class="ch"><h2>Plan de placement <span class="sub">à refaire après chaque « Actualiser »</span></h2></div><div class="scroll"><table class="t"><thead><tr><th>Date</th><th>Type</th><th class="n">Montant</th><th class="n">Durée</th><th>Retour le</th><th>Détail</th><th></th></tr></thead><tbody>' +
    (rc.cat ? '<tr><td><b>' + dmy(rc.cat.from) + '</b></td><td><b>Compte à terme</b></td><td class="n">' + fmt(rc.cat.amount) + '</td><td class="n">12 mois</td><td>' + dmy(rc.cat.to) + '</td><td>Trésorerie oisive, placée une fois.</td><td><button class="btn small" data-prefill="cat">Préparer</button></td></tr>'
      : '<tr class="dim"><td colspan="7">Pas de compte à terme : le point bas prudent ne dépasse pas le matelas de sécurité.</td></tr>') +
    (cds || '<tr class="dim"><td colspan="7">Aucun certificat de 10 jours sur les 3 mois : le reliquat ne dépasse jamais 500 000 TND (maximum ' + tnd(Math.max(0, rc.maxExcess)) + ').</td></tr>') +
    '</tbody></table></div><p class="note" style="padding:12px 20px">Règles : un seul compte à terme de 12 mois pour la trésorerie oisive. Le reliquat au-dessus du matelas est placé en certificats de dépôt de 10 jours, par tranches de 500 000 TND, renouvelés tous les 10 jours selon la courbe prudente. Pas de calcul d\'intérêts.</p></section>';
  var pls = (P.placements || []).slice().sort(function (a, b) { return a.start < b.start ? 1 : -1; });
  h += '<section class="card flush"><div class="ch"><h2>Registre des placements <span class="sub">en TND</span></h2></div><div class="scroll"><table class="t"><thead><tr><th>Banque</th><th>Type</th><th>Début</th><th class="n">Montant</th><th class="n">Durée</th><th>Échéance</th><th>Statut</th><th></th></tr></thead><tbody>' +
    (pls.length ? pls.map(function (p) { var end = addDays(p.start, num(p.days)); var st = end < R.today ? '<span class="muted">Revenu</span>' : p.start > R.today ? '<span class="orange">Prévu</span>' : '<span class="teal">En cours</span> <span class="sub">· retour compté le ' + dm(end) + '</span>'; return '<tr><td><b>' + esc(accLabel(p.account)) + '</b></td><td>' + esc(p.type) + '</td><td>' + dmy(p.start) + '</td><td class="n">' + fmt(p.amount) + '</td><td class="n">' + p.days + ' j</td><td>' + dmy(end) + '</td><td>' + st + '</td><td><button class="lnk" data-delpl="' + esc(p.id) + '">Supprimer</button></td></tr>'; }).join('') : '<tr><td colspan="8" class="muted">Aucun placement enregistré.</td></tr>') + '</tbody></table></div></section>';
  var accOpts = P.accounts.filter(function (a) { return !a.dormant; }).map(function (a) { return '<option value="' + a.key + '"' + (defAcc && a.key === defAcc.key ? ' selected' : '') + '>' + esc(a.label) + '</option>'; }).join('');
  h += '<section class="card" style="display:flex;flex-direction:column;gap:16px"><h2>Nouveau placement</h2><form id="plForm" class="formrow">' +
    '<label class="f">Banque<select class="in" name="account">' + accOpts + '</select></label>' +
    '<label class="f">Type<select class="in" name="type"><option>Compte à terme</option><option>Certificat de dépôt</option></select></label>' +
    '<label class="f">Date de début<input class="in" type="date" name="start" value="' + R.today + '" required></label>' +
    '<label class="f">Montant (TND)<input class="in num" name="amount" inputmode="decimal" required></label>' +
    '<label class="f">Durée (jours)<input class="in num" name="days" inputmode="numeric" value="365" required></label>' +
    '<label class="f">Échéance<input class="in" name="end" readonly value="' + dmy(addDays(R.today, 365)) + '"></label>' +
    '<div style="grid-column:1/-1;display:flex;gap:12px;align-items:center;flex-wrap:wrap"><button class="btn" type="submit">Enregistrer le placement</button><span class="muted" id="plMsg">Le montant sort du compte à la date de début et revient comme une entrée à l\'échéance.</span></div></form></section>';
  return h;
}

function viewParam() {
  var P = S.params, R = S.res, h = '';
  var inp = function (name, v, cls) { return '<input class="in ' + (cls || 'num') + '" name="' + name + '" value="' + esc(v) + '">'; };
  var accRows = P.accounts.map(function (a, i) {
    return '<tr><td><b>' + esc(a.label) + '</b><br><label class="sub"><input type="checkbox" name="acc' + i + '_inTotal"' + (a.inTotal ? ' checked' : '') + '> dans le total</label></td><td class="n">' + fmt(R ? R.odooBal[a.key] : 0) + '</td><td>' + inp('acc' + i + '_manual', a.manual) + '</td><td><input class="in" type="date" name="acc' + i + '_manualDate" value="' + esc(a.manualDate || '') + '"></td><td>' + inp('acc' + i + '_seuil', a.seuil) + '</td></tr>';
  }).join('');
  h += '<form id="paramForm" class="col">';
  var al = [['horizonSeuil', 'Compte sous son seuil : horizon (jours)'], ['grosseSortie', 'Grosse sortie : au-delà de (TND)'], ['grosseSortieJours', 'Grosse sortie : dans les (jours)'], ['fiscalJours', 'Échéance fiscale ou CNSS : prévenir (jours avant)'], ['echuJours', 'Traite ou facture échue non réglée : après (jours)'], ['tauxJours', 'Taux de change Odoo plus ancien que (jours)'], ['ecartMontant', 'Écart solde Odoo / saisi : au-delà de (TND)'], ['ecartJours', 'Solde saisi plus ancien que (jours)'], ['donneesHeures', 'Données non actualisées depuis (heures)']];
  var accSel = function (name, v) { return '<select class="in" name="' + name + '">' + P.accounts.map(function (a) { return '<option value="' + a.key + '"' + (a.key === v ? ' selected' : '') + '>' + esc(a.label) + '</option>'; }).join('') + '</select>'; };
  h += '<div class="grid2"><div class="col">' +
    '<section class="card" style="display:flex;flex-direction:column;gap:14px"><div><h2>Comptes</h2><span class="sub">Solde saisi d\'après l\'e-banking (prioritaire sur Odoo s\'il est rempli ; vider la case pour revenir à Odoo) et seuil d\'alerte, en TND.</span></div><div class="scroll"><table class="t"><thead><tr><th>Compte</th><th class="n">Solde Odoo</th><th>Solde saisi</th><th>Date</th><th>Seuil</th></tr></thead><tbody>' + accRows + '</tbody></table></div>' +
    '<div class="formrow" style="grid-template-columns:repeat(2,minmax(0,1fr))"><label class="f">Compte des paiements fournisseurs (factures)' + accSel('defaultPay', P.defaultPay) + '</label><label class="f">Compte des encaissements clients (factures)' + accSel('defaultCollect', P.defaultCollect) + '</label></div></section>' +
    '<section class="card" style="display:flex;flex-direction:column;gap:14px"><div><h2>Devises</h2><span class="sub">Taux lus dans Odoo, majorés de la marge pour les factures import.</span></div><table class="t"><thead><tr><th>Devise</th><th class="n">Taux Odoo</th><th>Date du taux</th><th class="n">Taux utilisé</th></tr></thead><tbody>' +
    Object.keys((S.raw && S.raw.rates) || {}).map(function (c) { var r = S.raw.rates[c]; var old = diffDays(r.date, S.raw.today) > P.alerts.tauxJours; return '<tr><td><b>' + c + '</b></td><td class="n">' + r.rate.toFixed(4).replace('.', ',') + '</td><td class="' + (old ? 'orange' : '') + '">' + dmy(r.date) + '</td><td class="n">' + (r.rate * (1 + P.margeChange / 100)).toFixed(4).replace('.', ',') + '</td></tr>'; }).join('') +
    '</tbody></table><label class="f" style="max-width:260px">Marge de sécurité (%)' + inp('margeChange', P.margeChange) + '</label></section>' +
    '<section class="card" style="display:flex;flex-direction:column;gap:14px"><div><h2>Prévision et placements</h2><span class="sub">Règles de calcul.</span></div><div class="formrow" style="grid-template-columns:repeat(3,minmax(0,1fr))">' +
    '<label class="f">Matelas (jours de sorties)' + inp('matelasJours', P.matelasJours) + '</label>' +
    '<label class="f">Retard clients par défaut (jours)' + inp('retardDefaut', P.retardDefaut) + '</label>' +
    '<label class="f">Traites impayées par défaut (%)' + inp('impayesDefaut', P.impayesDefaut) + '</label>' +
    '<label class="f">Factures échues : encaissées sous (jours)' + inp('delaiEchus', P.delaiEchus) + '</label>' +
    '<label class="f">Factures échues exclues au-delà de (jours)' + inp('exclusionClients', P.exclusionClients) + '</label>' +
    '<label class="f">Paiements « en cours » ignorés après (jours)' + inp('staleDays', P.staleDays) + '</label>' +
    '</div></section></div><div class="col">' +
    '<section class="card" style="display:flex;flex-direction:column;gap:14px"><div><h2>Alertes</h2><span class="sub">Seuils validés le 11/12/2026, modifiables ici.</span></div><table class="t"><tbody>' + al.map(function (x) { return '<tr><td>' + x[1] + '</td><td style="width:150px">' + inp('al_' + x[0], P.alerts[x[0]]) + '</td></tr>'; }).join('') + '</tbody></table></section>' +
    '<section class="card" style="display:flex;flex-direction:column;gap:14px"><div><h2>Accès</h2><span class="sub">Un seul code, le vôtre.</span></div><div class="formrow" style="grid-template-columns:repeat(2,minmax(0,1fr))"><label class="f">Ancien code (vide si aucun)<input class="in" type="password" id="oldCode" autocomplete="off"></label><label class="f">Nouveau code (6 caractères min.)<input class="in" type="password" id="newCode" autocomplete="off"></label></div><div style="display:flex;gap:12px;flex-wrap:wrap"><button class="btn sec small" type="button" id="chgCode">Changer le code</button><button class="btn sec small" type="button" id="logoutAll">Déconnecter tous les appareils</button></div></section>' +
    '</div></div>';
  var fr = { mensuel: 'Mensuel', trimestriel: 'Trimestriel', annuel: 'Annuel', unique: 'Une seule fois' };
  h += '<section class="card flush"><div class="ch"><h2>Charges récurrentes (hors Odoo)</h2><span class="sub">Saisies une fois, projetées dans la prévision. Montant 0 = ignorée. Trimestriel / annuel : mois séparés par des virgules (ex. 1,4,7,10).</span></div><div class="scroll"><table class="t"><thead><tr><th>Libellé</th><th class="n">Montant (TND)</th><th>Fréquence</th><th>Jour</th><th>Mois</th><th>Date (une fois)</th><th>Compte</th><th>Fiscal</th><th></th></tr></thead><tbody>' +
    P.recurring.map(function (r, i) {
      return '<tr><td><input class="in" name="rc' + i + '_label" value="' + esc(r.label) + '"></td><td style="width:130px">' + inp('rc' + i + '_amount', r.amount) + '</td><td><select class="in" name="rc' + i + '_freq">' + Object.keys(fr).map(function (k) { return '<option value="' + k + '"' + (k === r.freq ? ' selected' : '') + '>' + fr[k] + '</option>'; }).join('') + '</select></td><td style="width:80px">' + inp('rc' + i + '_day', r.day) + '</td><td style="width:110px">' + inp('rc' + i + '_months', r.months, '') + '</td><td><input class="in" type="date" name="rc' + i + '_date" value="' + esc(r.date || '') + '"></td><td>' + accSel('rc' + i + '_account', r.account) + '</td><td><input type="checkbox" name="rc' + i + '_fiscal"' + (r.fiscal ? ' checked' : '') + ' aria-label="Échéance fiscale"></td><td><button class="lnk" type="button" data-delrc="' + i + '">Supprimer</button></td></tr>';
    }).join('') + '</tbody></table></div><div style="padding:12px 20px 16px"><button class="btn sec small" type="button" id="addRc">+ Ajouter une charge</button></div></section>';
  h += '<div style="display:flex;justify-content:flex-end;gap:12px;align-items:center"><span class="muted" id="saveMsg">' + (P.savedAt ? 'Dernier enregistrement : ' + new Date(P.savedAt).toLocaleString('fr-FR') : '') + '</span><button class="btn" type="submit">Enregistrer les paramètres</button></div></form>';
  return h;
}

function readParamForm() {
  var f = $('#paramForm'), P = clone(S.params), v = function (n) { var el = f.elements[n]; return el ? el.value : ''; }, c = function (n) { var el = f.elements[n]; return !!(el && el.checked); };
  P.accounts.forEach(function (a, i) { a.inTotal = c('acc' + i + '_inTotal'); a.manual = v('acc' + i + '_manual').trim(); a.manualDate = v('acc' + i + '_manualDate'); a.seuil = num(v('acc' + i + '_seuil')); });
  P.defaultPay = v('defaultPay'); P.defaultCollect = v('defaultCollect');
  ['margeChange', 'matelasJours', 'retardDefaut', 'impayesDefaut', 'delaiEchus', 'exclusionClients', 'staleDays'].forEach(function (k) { P[k] = num(v(k), P[k]); });
  Object.keys(P.alerts).forEach(function (k) { P.alerts[k] = num(v('al_' + k), P.alerts[k]); });
  P.recurring.forEach(function (r, i) { r.label = v('rc' + i + '_label'); r.amount = num(v('rc' + i + '_amount')); r.freq = v('rc' + i + '_freq'); r.day = num(v('rc' + i + '_day'), 1); r.months = v('rc' + i + '_months'); r.date = v('rc' + i + '_date'); r.account = v('rc' + i + '_account'); r.fiscal = c('rc' + i + '_fiscal'); });
  return P;
}

function saveParams(P, msg) {
  S.params = P; recompute(); render();
  return api('saveParams', { params: P }).then(function (j) { if (j.ok) { S.params.savedAt = j.savedAt; toast(msg || 'Paramètres enregistrés.'); render(); } else toast(j.error || 'Erreur d\'enregistrement.'); })
    .catch(function () { toast('Enregistrement impossible : vérifier la connexion.'); });
}

/* ---------------- Rendu et événements ---------------- */
function recompute() { if (S.raw) S.res = compute(S.raw, S.params, {}); }
function render() {
  $$('#nav button').forEach(function (b) { if (b.dataset.tab === S.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  $('#readAt').textContent = S.raw ? 'Lecture Odoo : ' + new Date(S.raw.readAt).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(' ', ' à ') : 'Aucune lecture Odoo';
  var v = $('#view');
  if (!S.raw) { v.innerHTML = '<section class="card"><h2>Aucune donnée</h2><p class="muted">Cliquer sur « Actualiser » pour lire Odoo une première fois.</p></section>'; return; }
  var y = window.scrollY;
  v.innerHTML = S.tab === 'dash' ? viewDash(S.res) : S.tab === 'traites' ? viewTraites(S.res) : S.tab === 'plac' ? viewPlac(S.res) : S.tab === 'pay' ? viewPay(S.res) : viewParam();
  window.scrollTo(0, y);
}

document.addEventListener('click', function (e) {
  var t = e.target.closest('button'); if (!t) return;
  if (t.dataset.tab) { S.tab = t.dataset.tab; render(); window.scrollTo(0, 0); return; }
  if (t.id === 'simAll' || t.id === 'simNone') { var q2 = (S.payQ || '').toLowerCase(); if (t.id === 'simNone') S.sim.ids = {}; else S.res.payPlan.forEach(function (x) { if (!q2 || (x.partner + ' ' + x.label).toLowerCase().indexOf(q2) >= 0) S.sim.ids[x.id] = 1; }); render(); return; }
  if (t.dataset.view) { S.view = t.dataset.view; render(); return; }
  if (t.dataset.go) { S.tab = t.dataset.go; render(); window.scrollTo(0, 0); return; }
  if (t.dataset.cell) { S.selCell = S.selCell === t.dataset.cell ? null : t.dataset.cell; render(); return; }
  if (t.dataset.close) { S.selCell = null; render(); return; }
  var P;
  if (t.dataset.excl) { P = clone(S.params); P.excludedPayments = (P.excludedPayments || []).concat([+t.dataset.excl]); saveParams(P, 'Paiement exclu du calcul.'); return; }
  if (t.dataset.unexcl) { P = clone(S.params); P.excludedPayments = (P.excludedPayments || []).filter(function (x) { return x !== +t.dataset.unexcl; }); saveParams(P, 'Paiement réintégré.'); return; }
  if (t.dataset.incl) { P = clone(S.params); P.includedStale = (P.includedStale || []).concat([+t.dataset.incl]); saveParams(P, 'Paiement compté dans la prévision.'); return; }
  if (t.dataset.delpl) { P = clone(S.params); P.placements = P.placements.filter(function (x) { return x.id !== t.dataset.delpl; }); saveParams(P, 'Placement supprimé.'); return; }
  if (t.dataset.delrc != null && t.dataset.delrc !== undefined) { P = readParamForm(); P.recurring.splice(+t.dataset.delrc, 1); S.params = P; render(); return; }
  if (t.id === 'addRc') { P = readParamForm(); P.recurring.push({ id: 'r' + Date.now(), label: 'Nouvelle charge', amount: 0, freq: 'mensuel', day: 1, months: '', date: '', account: P.defaultPay, fiscal: false }); S.params = P; render(); return; }
  if (t.dataset.prefill) {
    var rc = S.res.reco, x = t.dataset.prefill === 'cat' ? rc.cat : rc.plan[+t.dataset.prefill.slice(2)], f = $('#plForm');
    f.elements.type.value = t.dataset.prefill === 'cat' ? 'Compte à terme' : 'Certificat de dépôt';
    f.elements.amount.value = x.amount; f.elements.days.value = x.days; f.elements.start.value = x.from; updEnd(); f.scrollIntoView({ behavior: 'smooth' }); return;
  }
  if (t.id === 'chgCode') { api('changeCode', { oldCode: $('#oldCode').value, newCode: $('#newCode').value }).then(function (j) { toast(j.ok ? 'Code changé. Reconnectez-vous sur vos appareils.' : j.error); if (j.ok) logout(); }); return; }
  if (t.id === 'logoutAll') { api('logoutAll').then(function () { logout(); }); return; }
});
document.addEventListener('input', function (e) {
  if (e.target.classList && e.target.classList.contains('simck')) { var id = +e.target.dataset.id; if (e.target.checked) S.sim.ids[id] = 1; else delete S.sim.ids[id]; render(); return; }
  if (e.target.id === 'simDate') { if (e.target.value) { S.sim.date = e.target.value; render(); } return; }
  if (e.target.id === 'payQ') { S.payQ = e.target.value; render(); var el = $('#payQ'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); return; }
  if (e.target.id === 'slRetard') { S.retard = +e.target.value; recompute(); render(); }
  if (e.target.id === 'slImp') { S.impayes = +e.target.value; recompute(); render(); }
  if (e.target.form && e.target.form.id === 'plForm') updEnd();
});
function updEnd() { var f = $('#plForm'); if (!f) return; var d = num(f.elements.days.value); f.elements.end.value = f.elements.start.value ? dmy(addDays(f.elements.start.value, d)) : ''; }
document.addEventListener('submit', function (e) {
  e.preventDefault();
  if (e.target.id === 'paramForm') { saveParams(readParamForm()); return; }
  if (e.target.id === 'plForm') {
    var f = e.target, type = f.elements.type.value, amt = num(f.elements.amount.value), days = num(f.elements.days.value);
    if (type === 'Compte à terme' && days < 90) { $('#plMsg').textContent = 'Compte à terme : 90 jours minimum.'; return; }
    if (type === 'Certificat de dépôt' && (amt % 500000 !== 0 || days % 10 !== 0)) { $('#plMsg').textContent = 'Certificat de dépôt : montant par tranches de 500 000 TND et durée en multiples de 10 jours.'; return; }
    var P = clone(S.params);
    P.placements = (P.placements || []).concat([{ id: 'p' + Date.now(), account: f.elements.account.value, bank: accLabel(f.elements.account.value), type: type, start: f.elements.start.value, amount: amt, days: days }]);
    saveParams(P, 'Placement enregistré.');
  }
  if (e.target.id === 'loginForm') doLogin();
});

/* ---------------- Connexion ---------------- */
function showLogin(msg) { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); $('#loginErr').textContent = msg || ''; $('#code').value = ''; $('#code').focus(); }
function logout() { localStorage.removeItem(TOKEN_KEY); showLogin(''); }
function doLogin() {
  var b = $('#loginBtn'); b.disabled = true; $('#loginErr').textContent = '';
  api('login', { code: $('#code').value }).then(function (j) {
    b.disabled = false;
    if (!j.ok) { $('#loginErr').textContent = j.error; return; }
    localStorage.setItem(TOKEN_KEY, j.token); start();
  }).catch(function () { b.disabled = false; $('#loginErr').textContent = 'Relais injoignable : vérifier la connexion internet.'; });
}
$('#logoutBtn').addEventListener('click', logout);
$('#refreshBtn').addEventListener('click', function () {
  $('#loading').classList.remove('hidden');
  api('refresh').then(function (j) {
    $('#loading').classList.add('hidden');
    if (!j.ok) { toast(j.error); return; }
    S.raw = j.raw; S.photos = j.photos || S.photos; recompute(); render(); computeFiab(); toast('Données Odoo actualisées.');
  }).catch(function (e) { $('#loading').classList.add('hidden'); if (!/Session/.test(e.message)) toast('Lecture impossible : ' + e.message); });
});

function start() {
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  if (DEMO) $('#demoTag').classList.remove('hidden');
  api('data').then(function (j) {
    if (!j.ok) { toast(j.error); return; }
    S.raw = j.raw; S.params = merge(DEFAULTS, j.params); S.photos = j.photos || []; S.noCode = !!j.noCode;
    S.retard = S.params.retardDefaut; S.impayes = S.params.impayesDefaut;
    recompute(); render(); if (S.raw) computeFiab();
  }).catch(function (e) {
    if (/Session/.test(e.message)) return;
    $('#view').innerHTML = '<div class="card"><p><b>Ouverture impossible</b> : ' + esc(e.message) + '</p><button class="btn" type="button" id="reessayer">Réessayer</button></div>';
    $('#reessayer').addEventListener('click', function () { $('#view').innerHTML = ''; start(); });
  });
}

/* ======================================================================
   MODE DÉMONSTRATION (aucune donnée réelle)
   ====================================================================== */
var demoStore = null;
function demoRaw(todayStr, seed) {
  var s = seed || 7; var rnd = function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  var clients = ['Pâtisserie Démo A', 'Traiteur Démo B', 'Grossiste Démo C', 'Restaurant Démo D', 'Hôtel Démo E', 'Boulangerie Démo F', 'Café Démo G', 'Snack Démo H', 'Glacier Démo I', 'Pizzeria Démo J', 'Épicerie Démo K', 'Supérette Démo L'];
  var fourn = ['Fournisseur import Démo 1', 'Fournisseur import Démo 2', 'Fabricant local Démo 3', 'Fabricant local Démo 4'];
  var payments = [], invoices = [], id = 1;
  for (var i = 0; i < 160; i++) {
    var due = addDays(todayStr, Math.floor(rnd() * 150) - 12), j = rnd() < 0.55 ? 10 : 17;
    payments.push({ id: id++, name: 'PAY/' + id, dir: 'in', partnerType: 'customer', amount: Math.round(1500 + rnd() * 14000), partner: clients[Math.floor(rnd() * clients.length)], partnerId: 100 + Math.floor(rnd() * clients.length), journalId: j, method: 'Traite', date: addDays(due, -60), due: due, number: '2026-' + (400 + i), bordereau: rnd() < 0.6 ? 'BV/2026-00' + Math.floor(rnd() * 40) : '', memo: '' });
  }
  payments.push({ id: id++, name: 'PAY/OLD1', dir: 'out', partnerType: 'supplier', amount: 76000, partner: fourn[0], partnerId: 201, journalId: 10, method: 'Virement', date: addDays(todayStr, -45), due: null, number: '', bordereau: '', memo: '' });
  for (i = 0; i < 12; i++) { var d2 = addDays(todayStr, Math.floor(rnd() * 50)); payments.push({ id: id++, name: 'PAY/F' + i, dir: 'out', partnerType: 'supplier', amount: Math.round(8000 + rnd() * 30000), partner: fourn[2 + Math.floor(rnd() * 2)], partnerId: 203, journalId: rnd() < 0.7 ? 10 : 17, method: 'Traite', date: addDays(d2, -60), due: d2, number: 'TF-' + i, bordereau: '', memo: '' }); }
  for (i = 0; i < 120; i++) { var ci = Math.floor(rnd() * clients.length), dd = addDays(todayStr, Math.floor(rnd() * 100) - 70 - (ci === 3 ? 40 : 0)); invoices.push({ id: id++, name: 'FAC/2026/' + (1000 + i), type: 'out_invoice', partner: clients[ci], partnerId: 100 + ci, date: addDays(dd, -30), due: dd, residual: 0, residualTnd: Math.round(400 + rnd() * 6000), currency: 'TND', ref: '' }); }
  invoices.forEach(function (m) { m.residual = m.residualTnd; });
  [[0, 'USD', 42000, 5], [1, 'EUR', 21000, 18], [0, 'USD', 31000, 29], [2, 'TND', 92000, 9], [3, 'TND', 38000, 22]].forEach(function (x) {
    var rate = x[1] === 'USD' ? 2.95863 : x[1] === 'EUR' ? 3.37608 : 1;
    invoices.push({ id: id++, name: 'FACT/F/' + id, type: 'in_invoice', partner: fourn[x[0]], partnerId: 200 + x[0], date: addDays(todayStr, -40), due: addDays(todayStr, x[3]), residual: x[2], residualTnd: Math.round(x[2] * rate), currency: x[1], ref: '' });
  });
  var journals = [{ id: 10, name: 'ABC siège (TND)', accountId: 1767, balance: 394186 }, { id: 17, name: 'Attijari TND (LAC 101)', accountId: 1874, balance: 221419 }, { id: 9, name: 'CAISSE RECETTES', accountId: 1858, balance: 1236 }, { id: 11, name: 'CAISSE DÉPENSES', accountId: 1772, balance: 2600 }, { id: 6, name: 'BIAT', accountId: 1765, balance: 12888 }, { id: 16, name: 'Carte Technologique BIAT', accountId: 1766, balance: 0 }];
  var hs = addDays(todayStr, -75), moves = [];
  for (i = 0; i < 75; i++) { var dday = addDays(hs, i); moves.push({ accountId: 1767, date: dday, amount: Math.round((rnd() - 0.48) * 30000) }); }
  return { readAt: new Date().toISOString(), today: todayStr, demo: true, journals: journals, history: { start: hs, opening: { 1767: 380000, 1874: 221419, 1858: 1236, 1772: 2600 }, moves: moves }, payments: payments, invoices: invoices,
    rates: { USD: { rate: 2.95863, date: '2026-07-02' }, EUR: { rate: 3.37608, date: '2026-07-02' } },
    direction: { mois: todayStr.slice(0, 7), moisPrec: isoD(new Date(Date.UTC(+todayStr.slice(0, 4), +todayStr.slice(5, 7) - 2, 1))).slice(0, 7), erreurs: [],
      valeurs: { ca: 412600, mg: 27.4, dv: 23, dvMontant: 86400, vs: 2140000, sd: 312000 },
      prec: { ca: 381000, mg: 28.1, dv: 19, vs: 2210000, sd: 298000, net: -301200, str: 120000, photo: addDays(todayStr, -16) } } };
}
function demoApi(action, body) {
  var today = isoD(new Date(Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())));
  if (!demoStore) {
    var P = clone(DEFAULTS);
    P.recurring[0].amount = 58000; P.recurring[2].amount = 41000; P.recurring[1].amount = 19500;
    P.placements = [{ id: 'p1', account: 'abc', bank: 'ABC siège (TND)', type: 'Compte à terme', start: addDays(today, -57), amount: 150000, days: 90 }];
    P.accounts[1].manual = '218900'; P.accounts[1].manualDate = today;
    demoStore = { raw: demoRaw(today), params: P, photos: [addDays(today, -30)] };
  }
  var ok = function (o) { return Promise.resolve(Object.assign({ ok: true }, o)); };
  if (action === 'login') return ok({ token: 'demo', exp: Date.now() + 864e5 });
  if (action === 'data') return ok({ raw: demoStore.raw, params: demoStore.params, photos: demoStore.photos });
  if (action === 'refresh') return new Promise(function (r) { setTimeout(function () { demoStore.raw.readAt = new Date().toISOString(); r({ ok: true, raw: demoStore.raw, photos: demoStore.photos }); }, 600); });
  if (action === 'saveParams') { demoStore.params = clone(body.params); return ok({ savedAt: new Date().toISOString() }); }
  if (action === 'photo') return ok({ raw: demoRaw(body.date, 7) });
  if (action === 'changeCode' || action === 'logoutAll') return ok({});
  return Promise.resolve({ ok: false, error: 'Action inconnue' });
}

/* ---------------- Démarrage ---------------- */
if (DEMO || localStorage.getItem(TOKEN_KEY)) start(); else showLogin('');
})();
