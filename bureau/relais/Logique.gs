/**
 * Bureau animé EJEM : règles de lecture (mails, factures) et construction de la page.
 * Fonctions pures, sans appel à Google : testées par « node --test bureau/tests/ ».
 * Aucun nom d'employé ici (dépôt public) : ils viennent de Reglage.gs, gardé hors de GitHub.
 */
var HEURE_CONTROLE = 17.5;   // avant 17 h 30, un arrêt du jour sans décharge reste « en attente »
var JOURS_VEILLE = 3;        // jours ouvrés pendant lesquels une décharge manquante reste signalée
var FACTURE_ANCIENNE = 10;   // jours : au-delà, une décharge au nom d'un autre client est presque sûrement mal numérotée
var CONTRAT_BIENTOT = 30;    // jours avant la fin d'un contrat

/* ---------- Temps (Tunis = UTC+1 toute l'année) ---------- */
function isoTunis_(ms) { return new Date(ms + 3600000).toISOString(); }
function jourDe_(ms) { return isoTunis_(ms).slice(0, 10); }
function heureDe_(ms) { var s = isoTunis_(ms); return +s.slice(11, 13) + '\u00a0h\u00a0' + s.slice(14, 16); }
function msOdoo_(s) { return Date.parse(String(s).slice(0, 19).replace(' ', 'T') + 'Z'); } // Odoo donne de l'UTC
function decale_(jour, n) { return new Date(Date.parse(jour + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
function ouvrePrec_(jour) { var j = decale_(jour, -1); return new Date(j + 'T12:00:00Z').getUTCDay() === 0 ? decale_(j, -1) : j; }
function jourCourt_(jour) { return jour.slice(8, 10) + '/' + jour.slice(5, 7); }
function ecart_(a, b) { return Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000); }

/* ---------- Texte et ressemblance des noms ---------- */
function plat_(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim(); }
function titre_(s) {
  return String(s || '').toLowerCase().replace(/(^|[\s(.\/'’-])([a-zà-ÿ])/g, function (m, a, b) { return a + b.toUpperCase(); })
    .replace(/\b(Cm|Sgr|Gfb|Mg|Tuc|Ste|Fa|Bl)\b/g, function (m) { return m.toUpperCase(); }).replace(/ (De|Des|Du|Et|And|À|A|La|Les) (?=\S)/g, function (m) { return m.toLowerCase(); }).replace(/\s+/g, ' ').trim();
}
/** Client d'une facture : le lieu livré (« HYPER, HYPER NORD » → « HYPER NORD ») quand il existe, sinon le client. */
function lieu_(p, l) { var x = String(l || '').split(', '); return x.length > 1 && !/\d{2,}|zone|rue|avenue/i.test(x[1]) ? x[1] : p; }
var MOTS_VIDES = ' STE SOCIETE SARL SUARL SA LE LA LES L DE DU DES D ET AND THE CHEZ NOTRE FACTURE FACTURES ';
function mots_(s) { return plat_(s).split(' ').filter(function (m) { return m && MOTS_VIDES.indexOf(' ' + m + ' ') < 0; }); }
function distance_(a, b) { // lettres changées, ajoutées ou interverties
  var d = [], i, j;
  for (i = 0; i <= a.length; i++) { d[i] = [i]; for (j = 1; j <= b.length; j++) d[i][j] = i ? 0 : j; }
  for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
function memeMot_(a, b) {
  if (a === b) return true;
  var n = Math.min(a.length, b.length);
  return n >= 4 && distance_(a, b) <= (n >= 6 ? 2 : 1);
}
/** De 0 (rien à voir) à 1 (même client). « CM BOUVAL » = « CM BOU VEL », « RIVE BLUE » = « RIVE BLEU », initiales comprises. */
function ressemble_(a, b) {
  var A = mots_(String(a).replace(/CARREFOUR\s+MARKET|CARREFOUR/gi, 'CM')), B = mots_(String(b).replace(/CARREFOUR\s+MARKET|CARREFOUR/gi, 'CM'));
  if (!A.length || !B.length) return 0;
  var ca = A.join(''), cb = B.join('');
  if (ca === cb) return 1;
  if (Math.min(ca.length, cb.length) >= 6 && distance_(ca, cb) <= 2) return 0.95;
  var court = ca.length < cb.length ? ca : cb, L = court === ca ? B : A; // « CMBOUVAL » dans « H S CM BOU VEL »
  if (court.length >= 6) for (var i = 0; i < L.length; i++) for (var j = i + 1; j <= L.length; j++) if (distance_(court, L.slice(i, j).join('')) <= (court.length >= 8 ? 2 : 1)) return 0.9;
  var c = A.length <= B.length ? A : B, l = (c === A ? B : A).slice(), total = 0, pris = 0;
  if (c.length === 1 && c[0].length >= 3 && c[0].length <= 5 && l.length >= 2 && l.map(function (m) { return m[0]; }).join('') === c[0]) return 0.9;
  c.forEach(function (m) {
    total += m.length;
    for (var i = 0; i < l.length; i++) if (memeMot_(m, l[i])) { pris += m.length; l.splice(i, 1); return; }
  });
  var s = pris / total;
  return s >= 0.99 ? 0.9 - 0.02 * Math.min(l.length, 5) : s * 0.75;
}
var MEME_CLIENT = 0.6;
function meilleur_(nom, noms) { return noms.reduce(function (m, x) { return x ? Math.max(m, ressemble_(nom, x)) : m; }, 0); }

/* ---------- Lecture d'un mail ---------- */
/** Texte écrit par l'auteur : sans la réponse citée ni le message transféré. */
function corpsPropre_(t) {
  var l = String(t || '').replace(/\r/g, '').split('\n'), r = [];
  for (var i = 0; i < l.length; i++) {
    if (/^\s*>/.test(l[i]) || /^-{5,}/.test(l[i].trim()) || /^Le .{6,40}\d{4}/.test(l[i].trim()) && /(a|écrit)\s*:?\s*$|<\S+@\S+/.test(l[i])) break;
    r.push(l[i]);
  }
  return r.join('\n');
}
function auteur_(de, corps, R) {
  de = String(de).toLowerCase();
  var g = R.gens.filter(function (x) { return (x.adresses || []).indexOf(de) >= 0; })[0];
  if (g) return g.n;
  var t = ' ' + plat_(corps) + ' ', trouve = null, pos = 1e9; // adresse partagée : le prénom écrit le plus tôt
  R.gens.forEach(function (x) { var p = t.indexOf(' ' + plat_(x.sig || x.n) + ' '); if (p >= 0 && p < pos) { pos = p; trouve = x.n; } });
  return trouve;
}
/** Arrêts d'un programme : lignes numérotées, une ligne coupée par Gmail est recollée. */
function arrets_(corps) {
  var r = [], l = corps.split('\n'), i, ouvert = false;
  for (i = 0; i < l.length; i++) {
    var m = /^\s*(?:\d{1,2}[.)]|[-•*])\s+(\S.*)$/.exec(l[i]);
    if (m) { r.push(m[1]); ouvert = true; } else if (ouvert && l[i].trim()) r[r.length - 1] += ' ' + l[i].trim(); else ouvert = false;
  }
  if (!r.length) l.some(function (x) { // programme écrit sans numéros
    x = x.trim();
    if (/^(slts|salutations|cordialement|merci)\b/i.test(x) || /\+216|https?:|@/.test(x)) return true;
    if (x && !/^bonjour/i.test(x)) r.push(x);
    return false;
  });
  return r.map(function (x) { return x.replace(/\*/g, '').replace(/\s+/g, ' ').trim(); }).filter(Boolean);
}
function arret_(texte) {
  var t = texte.replace(/=+>.*$/, '').replace(/\+\s*r[eéè]glement.*$/i, '').trim(), p = plat_(t), g = /\+\s*r[eéè]glement/i.test(texte);
  var lisible = titre_(texte.replace(/\s*=+>\s*/g, ', ').replace(/\s*\+\s*r[eéè]glement\s*/i, ' + règlement ')).replace(/^R[eé]glement/i, 'Règlement').replace('+ Règlement', '+ règlement');
  var nom = function (re) { return t.replace(re, '').replace(/\(.*?\)?$/, '').trim(); };
  if (/^TRANSFERT/.test(p)) return { t: lisible, k: 'transfert' };
  if (/^LIVRAISON/.test(p)) return { t: lisible, k: 'livraison', c: nom(/^\S+\s*/), g: g };
  return { t: lisible, k: 'autre', faible: /^(DEPOS|ECHAN)/.test(p) ? 1 : 0, c: nom(/^(r[eéè]glement|[eé]chan\w+|d[eé]pos\w+|r[eé]cup\w+)\s*/i).replace(/^(facture|les|notre|commande|etiquettes?|chez|\s)+/i, '') };
}
/** m = {id, de, a, sujet, t, corps} → action lue, ou null si le mail n'intéresse pas la page. */
function lireMail_(m, R) {
  var s = String(m.sujet || '').trim(), corps = corpsPropre_(m.corps), a = String(m.a || '').toLowerCase(), x;
  if (/\b(essai|test)\b/i.test(s)) return null;
  var r = { id: m.id, t: m.t, q: auteur_(m.de, corps, R) }, chauffeur = R.gens.some(function (g) { return g.n === r.q && g.cam && (g.adresses || []).length; });
  if (chauffeur) r.txt = plat_(s + ' ' + corps).slice(0, 900);
  if ((x = /(?:programme|livraison)\s+(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})\s*(.*)$/i.exec(s))) {
    var reste = plat_(x[4]).split(' '), cam = Object.keys(R.camions).filter(function (k) { return R.camions[k].alias.some(function (y) { return reste.indexOf(plat_(y)) >= 0; }); })[0];
    if (!cam) return null;
    var ch = R.gens.filter(function (g) { return reste.indexOf(plat_(g.sig || g.n)) >= 0 || reste.indexOf(plat_(g.n)) >= 0; })[0];
    r.k = 'prog'; r.j = x[3] + '-' + ('0' + x[2]).slice(-2) + '-' + ('0' + x[1]).slice(-2); r.cam = cam; r.ch = ch ? ch.n : null; r.re = /^re\s*:/i.test(s); r.ar = arrets_(corps).map(arret_);
    return r;
  }
  if ((x = /r[eéè]ception fournisseur\s+(.+?)\s+termin[eé]e,? faite par\s+(.+?)\s+le\b/i.exec(s))) { // mail de l'appli EJEM Stock
    var fait = plat_(x[2]).split(' '), g = R.gens.filter(function (y) { return fait.indexOf(plat_(y.n)) >= 0; })[0];
    r.k = 'recep'; r.q = g ? g.n : null; r.c = x[1]; r.sig = /signaler/i.test(s); return r;
  }
  if (/r[eéè]glement\s+esp/i.test(s)) { r.k = 'regl'; r.re = /^re\s*:/i.test(s); return r; }
  if (/transfert\s+lac/i.test(corps.slice(0, 200))) { r.k = 'transfert'; r.n = s; return r; }
  var directe = a.indexOf(R.decharge) >= 0;
  if (directe && /r[eè]glement/i.test(s) && !/\d{5}/.test(s)) { r.k = 'regl'; return r; }
  if (directe || chauffeur && /^\s*FA[\s-]*\d{5}/i.test(s)) {
    var fa = [], re = /(?:FA|FACTURE)?[\s_-]*(\d{5})(?!\d)/gi, sj = s.replace(/\d{4}-\d{2}-\d{2}/g, '');
    while ((x = re.exec(sj))) if (fa.indexOf('FA-' + x[1]) < 0) fa.push('FA-' + x[1]);
    r.k = 'dech'; r.fa = fa; if (!directe) r.hors = 1; r.c = clientDecharge_(corps, r.q, R); if (!fa.length) r.s = s; return r;
  }
  if ((x = /devis\s*\(ref\s+(\S+)\s*-\s*(.+?)\s*\)?\s*$/i.exec(s)) && !/^re\s*:/i.test(s)) { r.k = 'devis'; r.c = x[2]; return r; }
  if ((x = /commande\s*\(ref\s+(CF\S+?)\)/i.exec(s))) { r.k = 'cmd'; r.n = x[1]; return r; }
  var interne = R.gens.some(function (y) { return (y.adresses || []).some(function (z) { return a.indexOf(z) >= 0; }); });
  var partagee = R.partagees.some(function (y) { return a.indexOf(y) >= 0; });
  if (s && (interne || partagee && r.q)) { r.k = interne ? 'depot' : 'interne'; r.s = s; return r; }
  return null;
}
function clientDecharge_(corps, qui, R) {
  var sig = R.gens.filter(function (g) { return g.n === qui; })[0], l = corps.split('\n');
  for (var i = 0; i < l.length; i++) {
    var t = l[i].replace(/^\s*[✓-]?\s*(\(\d+\)\s*)?factures?\s+/i, '').replace(/(mode de r|n°\s*commande|esp[eèé]ces?\s*:).*$/i, '').trim();
    if (!t) continue;
    if (/\+216|@|https?:/.test(t) || sig && (' ' + plat_(t) + ' ').indexOf(' ' + plat_(sig.sig || sig.n) + ' ') === 0) return '';
    return t;
  }
  return '';
}

/* ---------- Comparaison programme / décharges ---------- */
/** Programme retenu par jour et camion : la dernière version ; deux mails sans arrêt commun = deux tours. */
function programmes_(ev) {
  var P = {};
  ev.filter(function (e) { return e.k === 'prog' && e.ar.length; }).sort(function (a, b) { return a.t - b.t; }).forEach(function (e) {
    var J = P[e.j] || (P[e.j] = {}), v = J[e.cam], neuf = JSON.parse(JSON.stringify(e.ar));
    var commun = v && v.ar.some(function (x) { return neuf.some(function (y) { return x.t === y.t; }); });
    J[e.cam] = { ch: e.ch, ar: v && !commun && !e.re ? v.ar.concat(neuf) : neuf };
  });
  return P;
}
function comparer_(P, ev, F, maintenant) {
  var dech = ev.filter(function (e) { return e.k === 'dech'; }).map(function (e) {
    var noms = [e.c]; e.fa.forEach(function (n) { if (F[n]) noms.push(lieu_(F[n].p, F[n].l)); });
    return { e: e, j: jourDe_(e.t), noms: noms, pris: false };
  });
  var auj = jourDe_(maintenant), h = +isoTunis_(maintenant).slice(11, 13) + +isoTunis_(maintenant).slice(14, 16) / 60;
  var jours = Object.keys(P).sort();
  var donne = function (a, d) { a.e = 'recu'; a.d = (a.d ? a.d + ' et ' : '') + (d.e.fa.join(', ') || 'sans numéro') + ', ' + (d.j === a.j ? '' : 'le ' + jourCourt_(d.j) + ', ') + heureDe_(d.e.t); d.pris = true; };
  jours.forEach(function (j) { // 1. même jour, un arrêt = une décharge, la meilleure ressemblance d'abord
    var ar = [], paires = [];
    Object.keys(P[j]).forEach(function (c) { P[j][c].ar.forEach(function (a) { a.j = j; a.q = P[j][c].ch; if (a.k === 'livraison') ar.push(a); }); });
    ar.forEach(function (a) { dech.forEach(function (d) { if (d.j !== j) return; var s = meilleur_(a.c, d.noms) + (d.e.q === a.q ? 0.03 : 0); if (s >= MEME_CLIENT) paires.push([s, a, d]); }); });
    paires.sort(function (x, y) { return y[0] - x[0]; });
    paires.forEach(function (p) { if (!p[1].e && !p[2].pris) donne(p[1], p[2]); });
    paires.forEach(function (p) { if (p[1].e && !p[2].pris && p[0] >= 0.8) donne(p[1], p[2]); });
  });
  jours.forEach(function (j) { Object.keys(P[j]).forEach(function (c) { P[j][c].ar.forEach(function (a) {
    if (a.k === 'livraison' && !a.e) { // 2. décharge envoyée un des jours suivants
      var d = dech.filter(function (x) {
        var n = ecart_(j, x.j), avant = x.e.fa.some(function (f) { return F[f] && F[f].d <= j; });
        return n > 0 && n <= 4 && (!x.pris || avant) && meilleur_(a.c, x.noms) >= MEME_CLIENT;
      })[0];
      if (d) donne(a, d);
    } else if (a.k !== 'livraison') { // transferts, règlements, déposes : un message du chauffeur le même jour
      var preuve = ev.filter(function (e) {
        if (jourDe_(e.t) !== j || e.k === 'prog' || a.faible) return false;
        if (a.k === 'transfert') return e.k === 'transfert';
        return e.txt && mots_(a.c).length && mots_(a.c).every(function (m) { return e.txt.split(' ').some(function (y) { return memeMot_(m, y); }); });
      })[0];
      if (preuve) { a.e = 'recu'; a.d = (preuve.n || (preuve.fa || []).join(', ') || 'message') + ', ' + heureDe_(preuve.t); }
    }
    if (!a.e) a.e = a.k !== 'autre' && (j > auj || j === auj && h < HEURE_CONTROLE) ? 'attente' : a.k === 'livraison' ? 'manque' : 'sans'; // seule une livraison doit une décharge
  }); }); });
  return dech;
}
/** Décharges rangées sous la facture d'un autre client. */
function mauvaisNumeros_(dech, F) {
  var vues = {}; dech.forEach(function (d) { d.e.fa.forEach(function (n) { vues[n] = 1; }); });
  dech.forEach(function (d) {
    if (d.e.fa.length !== 1 || !d.e.c || !F[d.e.fa[0]]) return;
    var f = F[d.e.fa[0]];
    if (meilleur_(d.e.c, [f.p, f.l]) >= 0.45) return;
    var mieux = Object.keys(F).filter(function (n) { return !vues[n] && F[n].t === 'f' && F[n].d <= d.j && ecart_(F[n].d, d.j) <= 5 && meilleur_(d.e.c, [lieu_(F[n].p, F[n].l)]) >= MEME_CLIENT; })[0];
    if (mieux || ecart_(f.d, d.j) > FACTURE_ANCIENNE) d.faux = { f: f, mieux: mieux || null };
  });
}

/* ---------- Page ---------- */
function cle_(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36); }
/** odoo = réponse du relais Trésorerie (ou null en panne) ; vus = {clé: 1} ; renvoie ce que la page affiche. */
function construire_(ev, odoo, R, vus, maintenant) {
  var auj = jourDe_(maintenant), hier = ouvrePrec_(auj), O = odoo || {}, F = {};
  var qui = function (uid) { var g = R.gens.filter(function (x) { return x.uid === uid; })[0]; return g ? g.n : null; };
  var parEmp = function (id) { return R.gens.filter(function (x) { return x.emp === id; })[0]; };
  (O.factures || []).forEach(function (f) { F[f.n] = f; });
  var P = programmes_(ev), dech = comparer_(P, ev, F, maintenant);
  mauvaisNumeros_(dech, F);

  var fil = [], dit = function (t, q, x) { fil.push({ t: t, q: q || 'Bureau', x: x }); };
  ev.forEach(function (e) {
    if (e.k === 'prog') { if (e.ar.length) dit(e.t, e.q, 'Programme ' + e.cam + ' du ' + jourCourt_(e.j) + (e.re ? ' corrigé' : ' envoyé')); }
    else if (e.k === 'dech') dit(e.t, e.q, 'Décharge ' + (e.fa.join(', ') || 'sans numéro') + (e.c ? ' ' + titre_(e.c) : '') + ' envoyée');
    else if (e.k === 'transfert') dit(e.t, e.q, 'Transfert Lac ' + e.n + ' confirmé');
    else if (e.k === 'regl') dit(e.t, e.q, e.re ? 'Règlement confirmé' : 'Règlement envoyé');
    else if (e.k === 'devis') dit(e.t, e.q, 'Devis ' + titre_(e.c) + ' envoyé');
    else if (e.k === 'cmd') dit(e.t, e.q, 'Commande fournisseur ' + e.n + ' envoyée');
    else if (e.k === 'recep') dit(e.t, e.q, 'Réception ' + titre_(e.c) + ' terminée' + (e.sig ? ', à signaler' : ''));
    else dit(e.t, e.q, 'Message « ' + e.s.slice(0, 60) + ' »' + (e.k === 'depot' ? ' au dépôt' : ''));
  });
  (O.factures || []).forEach(function (f) { if (qui(f.u)) dit(msOdoo_(f.c), qui(f.u), (f.t === 'a' ? 'Avoir ' : 'Facture ') + f.n + ' ' + titre_(lieu_(f.p, f.l))); });
  (O.bl || []).forEach(function (b) {
    if (qui(b.u)) dit(msOdoo_(b.d), qui(b.u), (b.r ? 'Retour de ' + b.r : b.k === 'incoming' ? 'Réception ' + b.n + ' validée' : b.k === 'internal' ? 'Transfert ' + b.n + ' validé' : 'BL ' + b.n + ' validé') + (b.p && b.k !== 'internal' ? ', ' + titre_(lieu_(b.p.split(', ')[0], b.p)) : ''));
  });
  (O.annules || []).forEach(function (x) { if (qui(x.u)) dit(msOdoo_(x.d), qui(x.u), 'Commande ' + x.n + ' annulée, ' + titre_(x.p)); });
  fil = fil.filter(function (x) { return x.t <= maintenant; }).sort(function (a, b) { return b.t - a.t; });

  var alertesDu = function (j) {
    var r = [], dire = function (n, t, base) { var k = cle_(base || t); if (!vus[k]) r.push({ k: k, n: n, t: t }); };
    Object.keys(P[j] || {}).forEach(function (c) {
      var m = P[j][c].ar.filter(function (a) { return a.e === 'manque'; }), chef = P[j][c].ch || 'le chauffeur', quand = j === auj ? 'aujourd’hui' : 'le ' + jourCourt_(j);
      if (!m.length) return;
      var nommer = function (a) {
        var f = Object.keys(F).filter(function (n) { var i = ecart_(F[n].d, j); return F[n].t === 'f' && i >= 0 && i <= 4 && meilleur_(a.c, [lieu_(F[n].p, F[n].l)]) >= MEME_CLIENT; });
        return titre_(a.c) + (f.length ? ' (' + f.join(', ') + ')' : odoo ? ' (pas de facture trouvée)' : '');
      };
      dire(1, m.length === 1 ? 'Fares, regarde : ' + quand + ', ' + nommer(m[0]) + ' était au programme de ' + chef + ' et aucune confirmation n’est arrivée.'
        : 'Fares, regarde : ' + quand + ', ' + m.length + ' arrêts de ' + chef + ' sont sans confirmation : ' + m.map(nommer).join(', ') + '.', j + c + m.map(function (a) { return a.t; }).join('|'));
    });
    dech.filter(function (d) { return d.j === j; }).forEach(function (d) {
      if (d.faux) dire(1, 'Fares, regarde : ' + (d.e.q || 'Quelqu’un') + ' a envoyé la décharge de ' + titre_(d.e.c) + ' sous le n° ' + d.e.fa[0] + ', qui est une facture de ' + titre_(d.faux.f.p) + ' du ' + jourCourt_(d.faux.f.d) + '.' + (d.faux.mieux ? ' C’est sans doute ' + d.faux.mieux + '.' : ''), d.e.id);
      if (d.e.hors && !(F[d.e.fa[0]] || {}).pj) dire(1, 'Fares, regarde : ' + d.e.q + ' a envoyé la décharge ' + d.e.fa[0] + (d.e.c ? ' de ' + titre_(d.e.c) : '') + ' à une autre adresse que ' + R.decharge + ' : vérifie qu’elle est bien rangée dans Odoo.', d.e.id);
      if (!d.e.fa.length) dire(0, (d.e.q || 'Quelqu’un') + ' a envoyé une décharge sans numéro de facture (« ' + d.e.s.slice(0, 50) + ' ») : elle ne peut pas être rangée seule dans Odoo.', d.e.id);
    });
    return r;
  };
  var notesDu = function (j) {
    var r = [], dire = function (t) { var k = cle_(t); if (!vus[k]) r.push({ k: k, n: 0, t: t }); };
    (O.factures || []).forEach(function (f) { if (f.t === 'a' && jourDe_(msOdoo_(f.c)) === j) dire('Avoir ' + f.n + ' pour ' + titre_(f.p) + ', fait par ' + (qui(f.u) || 'Odoo') + '.'); });
    (O.bl || []).forEach(function (b) { if (b.r && jourDe_(msOdoo_(b.d)) === j) dire('Retour de ' + b.r + (b.p ? ' (' + titre_(lieu_(b.p.split(', ')[0], b.p)) + ')' : '') + ', fait par ' + (qui(b.u) || 'Odoo') + '.'); });
    return r;
  };
  var contrats = [];
  (O.contrats || []).forEach(function (c) {
    var g = parEmp(c.e), n = ecart_(auj, c.fin); if (!g || n > CONTRAT_BIENTOT) return;
    var t = n < 0 ? 'Fares, regarde : le contrat de ' + g.n + ' est échu dans Odoo depuis le ' + jourCourt_(c.fin) + '.' : 'Le contrat de ' + g.n + ' se termine le ' + jourCourt_(c.fin) + '.', k = cle_(t);
    if (!vus[k]) contrats.push({ k: k, n: n < 0 ? 1 : 0, t: t });
  });

  var J = {}, veille = [], v = auj;
  for (var i = 0; i < JOURS_VEILLE; i++) { v = ouvrePrec_(v); veille.push(v); }
  [hier, auj].forEach(function (j) {
    var cams = {};
    Object.keys(P[j] || {}).forEach(function (c) { cams[c] = { ch: P[j][c].ch, ar: P[j][c].ar.map(function (a) { return { t: a.t, e: a.e, d: a.d || '' }; }) }; });
    var al = alertesDu(j); if (j === auj) { veille.forEach(function (x) { al = al.concat(alertesDu(x)); }); al = contrats.concat(al); }
    al = al.concat(notesDu(j)).sort(function (a, b) { return b.n - a.n; });
    J[j] = { cam: cams, al: al,
      fil: fil.filter(function (x) { return jourDe_(x.t) === j; }).map(function (x) { return [x.q, x.x, heureDe_(x.t)]; }),
      dech: dech.filter(function (d) { return d.j === j; }).sort(function (a, b) { return b.e.t - a.e.t; }).map(function (d) {
        var f = F[d.e.fa[0]]; return [d.e.fa.join(', ') || 'Sans numéro', titre_(d.e.c || (f && f.p) || ''), d.e.q || '', heureDe_(d.e.t), d.e.hors ? 'autre adresse mail' : d.faux ? 'mauvais numéro' + (d.faux.mieux ? ', sans doute ' + d.faux.mieux : '') : '']; }),
      conges: (O.conges || []).filter(function (c) { return c.du <= j && c.au >= j && parEmp(c.e); }).map(function (c) { return [parEmp(c.e).n, c.au]; }) };
  });
  var ret = R.gens.map(function (g) { var x = (O.compteurs || {})[g.uid] || {}; return [g.n, x.r || 0, x.a || 0, x.x || 0]; }).filter(function (x) { return x[1] + x[2] + x[3]; });
  return { auj: auj, hier: hier, lu: heureDe_(maintenant), jours: J, ret: ret, erreurs: odoo ? [] : ['Odoo ne répond pas : factures, BL et congés absents pour le moment.'],
    gens: R.gens.map(function (g) { var x = {}; ['n', 'p', 'zone', 'x', 'y', 'h', 'c', 'l', 's', 'm', 'a', 'b', 'v', 'cam'].forEach(function (k) { if (g[k] !== undefined) x[k] = g[k]; }); return x; }),
    camions: Object.keys(R.camions).reduce(function (o, k) { var c = R.camions[k]; o[k] = { w: c.w, h: c.h, caisse: c.caisse || 0 }; return o; }, {}) };
}
if (typeof module !== 'undefined') module.exports = { lireMail_: lireMail_, construire_: construire_, ressemble_: ressemble_, arrets_: arrets_, ouvrePrec_: ouvrePrec_ };
