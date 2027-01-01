/**
 * EJEM Trésorerie – chiffres « direction » (repris d'EJEM Pilotage, supprimé le 17/12/2026).
 * Bande de 7 chiffres en haut du Tableau de bord :
 *   CA HT du mois, marge brute, devis sans réponse > 7 j, valeur du stock, stock dormant (lus ici dans Odoo)
 *   + trésorerie − dettes fournisseurs et traites à recevoir − à payer 30 j (calculés par la page, fonction direction()).
 * Chaque chiffre est comparé au mois dernier (choix de Fares, Q3) :
 *   CA = mois dernier au même jour, marge = mois dernier complet (relus dans Odoo),
 *   les autres = photo du 1er du mois à 6 h (fichier mois-AAAA-MM.json du dossier Drive privé).
 * Lecture seule : odoo_ de Code.gs n'accepte que search_read, search_count et formatted_read_group.
 * Préfixe « dir » : ces fonctions partagent l'espace de noms de Code.gs et Calcul.gs.
 */

var DIR_DEVIS_JOURS = 7, DIR_DEVIS_MAX_JOURS = 90, DIR_DORMANT_JOURS = 180;
var DIR_JOURNAUX_TRESO = [10, 17, 9, 11]; // ABC, Attijari, caisses (BIAT dormant exclu)

function dirR3_(x) { return Math.round(Number(x || 0) * 1000) / 1000; }
function dirJour_(d) { return Utilities.formatDate(d || new Date(), 'Africa/Tunis', 'yyyy-MM-dd'); }
function dirFinDeMois_(m) { var a = +m.slice(0, 4), n = +m.slice(5, 7); return dirJour_(new Date(Date.UTC(a, n, 0, 12))); }
function dirMoisPrec_(m) { var a = +m.slice(0, 4), n = +m.slice(5, 7) - 1; if (!n) { a--; n = 12; } return a + '-' + ('0' + n).slice(-2); }

/* Demandes à Odoo, écrites une seule fois : servent à la lecture groupée (dirPrevoir_) et à la lecture normale. */
function dirQCa_(debut, fin) {
  return ['account.invoice.report', 'formatted_read_group',
    [[['state', '=', 'posted'], ['move_type', 'in', ['out_invoice', 'out_refund']], ['invoice_date', '>=', debut], ['invoice_date', '<=', fin]]],
    { groupby: ['invoice_date:month'], aggregates: ['price_subtotal:sum', 'price_margin:sum'] }];
}
function dirQDevis_() {
  var d1 = new Date(Date.now() - DIR_DEVIS_JOURS * 86400000), d2 = new Date(Date.now() - DIR_DEVIS_MAX_JOURS * 86400000);
  return ['sale.order', 'formatted_read_group', [[['state', '=', 'sent'], ['date_order', '<', dirJour_(d1) + ' 00:00:00'], ['date_order', '>=', dirJour_(d2) + ' 00:00:00']]],
    { groupby: [], aggregates: ['amount_untaxed:sum', '__count'] }];
}
function dirQStock_(off) {
  return ['stock.quant', 'search_read', [[['location_id.usage', '=', 'internal'], ['quantity', '>', 0]]], { fields: ['product_id', 'value'], limit: 500, offset: off, order: 'id' }];
}
function dirQVendus_() {
  return ['account.invoice.report', 'formatted_read_group', [[['state', '=', 'posted'], ['move_type', '=', 'out_invoice'],
    ['invoice_date', '>=', dirJour_(new Date(Date.now() - DIR_DORMANT_JOURS * 86400000))]]], { groupby: ['product_id'], aggregates: ['__count'] }];
}
/** Même jour du mois dernier, ou son dernier jour. */
function dirMemeJour_(pm, today) { var fin = dirFinDeMois_(pm), j = pm + '-' + today.slice(8, 10); return j > fin ? fin : j; }
/** Tout ce que lectureDirection_ va lire, à demander d'un coup. Les pages de stock en trop reviennent vides. */
function dirPrevoir_(today) {
  var m = today.slice(0, 7), pm = dirMoisPrec_(m);
  return [dirQCa_(m + '-01', today), dirQCa_(pm + '-01', dirFinDeMois_(pm)), dirQCa_(pm + '-01', dirMemeJour_(pm, today)),
    dirQDevis_(), dirQVendus_(), dirQStock_(0), dirQStock_(500), dirQStock_(1000), dirQStock_(1500)];
}

/** CA HT et marge par mois (factures validées − avoirs) entre deux dates. */
function dirCaMarge_(o, debut, fin) {
  var g = o.apply(null, dirQCa_(debut, fin));
  var parMois = {};
  g.forEach(function (x) { parMois[String(gkey_(x['invoice_date:month'])).slice(0, 7)] = { ca: dirR3_(x['price_subtotal:sum']), marge: dirR3_(x['price_margin:sum']) }; });
  return parMois;
}
function dirMg_(x) { return x && x.ca ? Math.round(x.marge / x.ca * 1000) / 10 : null; }

/** Les 5 chiffres commerciaux du mois en cours. Une erreur sur l'un n'empêche pas les autres. */
function dirCommercial_(o, today) {
  var m = today.slice(0, 7), r = {}, err = [];
  try { var cm = dirCaMarge_(o, m + '-01', today)[m] || { ca: 0, marge: 0 }; r.ca = cm.ca; r.mg = dirMg_(cm); }
  catch (e) { err.push('CA / marge : ' + e.message); }
  try {
    var g = o.apply(null, dirQDevis_());
    r.dv = g.length ? g[0].__count : 0; r.dvMontant = g.length ? dirR3_(g[0]['amount_untaxed:sum']) : 0;
  } catch (e) { err.push('Devis : ' + e.message); }
  try {
    var quants = [], off = 0, l;
    do { l = o.apply(null, dirQStock_(off)); quants = quants.concat(l); off += 500; } while (l.length === 500);
    var vendus = {};
    o.apply(null, dirQVendus_()).forEach(function (x) { vendus[gkey_(x.product_id)] = true; });
    r.vs = 0; r.sd = 0;
    quants.forEach(function (q) { var v = Number(q.value) || 0; r.vs += v; if (!vendus[gkey_(q.product_id)]) r.sd += v; });
    r.vs = Math.round(r.vs); r.sd = Math.round(r.sd);
  } catch (e) { err.push('Stock : ' + e.message); }
  return { valeurs: r, erreurs: err };
}

/** Trésorerie − dettes fournisseurs à la fin d'un mois, depuis la comptabilité (valeur approchée, seulement sans photo). */
function dirNetFinDeMois_(o, m) {
  var comptes = o('account.journal', 'search_read', [[['id', 'in', DIR_JOURNAUX_TRESO]]], { fields: ['default_account_id'] })
    .map(function (j) { return gkey_(j.default_account_id); }).filter(Boolean), eom = dirFinDeMois_(m);
  var t = o('account.move.line', 'formatted_read_group', [[['account_id', 'in', comptes], ['parent_state', '=', 'posted'], ['date', '<=', eom]]], { groupby: [], aggregates: ['balance:sum'] });
  var f = o('account.move.line', 'formatted_read_group', [[['account_id.account_type', '=', 'liability_payable'], ['parent_state', '=', 'posted'], ['date', '<=', eom]]], { groupby: [], aggregates: ['balance:sum'] });
  return Math.round((t.length ? Number(t[0]['balance:sum']) || 0 : 0) + (f.length ? Number(f[0]['balance:sum']) || 0 : 0));
}

/** Lecture complète pour la bande : valeurs du jour + valeurs du mois dernier (prec). Appelée par refresh_. */
function lectureDirection_(o, today) {
  var com = dirCommercial_(o, today), m = today.slice(0, 7), pm = dirMoisPrec_(m), prec = {}, err = com.erreurs.slice();
  try {
    var complet = dirCaMarge_(o, pm + '-01', dirFinDeMois_(pm))[pm], partiel = dirCaMarge_(o, pm + '-01', dirMemeJour_(pm, today))[pm];
    prec.ca = partiel ? partiel.ca : 0; prec.mg = dirMg_(complet);
  } catch (e) { err.push('Mois dernier (CA / marge) : ' + e.message); }
  var photo = readFile_('mois-' + pm + '.json');
  if (photo) {
    photo = JSON.parse(photo);
    ['dv', 'vs', 'sd', 'net', 'str'].forEach(function (k) { if (photo[k] !== undefined && photo[k] !== null) prec[k] = photo[k]; });
    prec.photo = photo.date;
  } else {
    try { prec.net = dirNetFinDeMois_(o, pm); prec.netApprox = true; } catch (e) { err.push('Mois dernier (trésorerie − dettes) : ' + e.message); }
  }
  return { mois: m, moisPrec: pm, valeurs: com.valeurs, prec: prec, erreurs: err };
}

/**
 * Déclencheur du 1er de chaque mois à 6 h : photo des 7 chiffres du mois écoulé (Drive privé, mois-AAAA-MM.json).
 * Les chiffres « instantanés » (devis, stock, trésorerie − dettes, traites) sont ceux du 1er à 6 h, soit la fin du mois écoulé ;
 * le CA et la marge sont ceux du mois écoulé complet.
 */
function photoDuMois() { surveiller_('photo du mois', photoDuMois_); }
function photoDuMois_() {
  var r = refresh_(), raw = r.raw, pm = dirMoisPrec_(raw.today.slice(0, 7));
  var saved = readFile_('parametres.json');
  var P = CALCUL_.merge(CALCUL_.DEFAULTS, saved ? JSON.parse(saved) : null);
  var d = CALCUL_.direction(raw, CALCUL_.compute(raw, P, { noAge: true }));
  var v = (raw.direction && raw.direction.valeurs) || {};
  var photo = { mois: pm, date: raw.readAt, dv: v.dv, dvMontant: v.dvMontant, vs: v.vs, sd: v.sd, net: d.net, str: d.str };
  try { var c = cfg_(), uid = rpc_(c, 'common', 'login', [c.db, c.login, c.key]); var x = dirCaMarge_(function (mo, me, a, k) { return odoo_(c, uid, mo, me, a, k); }, pm + '-01', dirFinDeMois_(pm))[pm]; if (x) { photo.ca = x.ca; photo.mg = dirMg_(x); } } catch (e) { photo.erreur = e.message; }
  writeFile_(folder_(), 'mois-' + pm + '.json', JSON.stringify(photo));
}
