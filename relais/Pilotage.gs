/**
 * EJEM Trésorerie – action « pilotage » pour l'outil EJEM Pilotage (tableau de bord de direction).
 * Lit Odoo (comme le bouton « Actualiser »), refait le calcul de la page avec vos paramètres enregistrés
 * (relais/Calcul.gs, copie exacte de app.js) et renvoie seulement les chiffres utiles au tableau de bord.
 * Lecture seule dans Odoo. Ne renvoie JAMAIS la clé. Protégé par le secret partagé PILOTAGE_SECRET (propriété du script).
 *
 * Depuis le 17/12/2026, c'est aussi ce relais (sur le Gmail de Fares) qui lit pour Pilotage le CA, la marge, les devis,
 * le stock et l'historique 12 mois : le relais Pilotage, sur le compte partagé contact@ejem.tn, ne garde plus aucune clé Odoo.
 *   req.commercial = true      -> ajoute { commercial: { valeurs: { ca, mg, dv, dvMontant, vs, sd }, erreurs } }
 *   req.odoo = 'camarge'       -> { camarge: { 'AAAA-MM': { ca, marge } } } entre req.debut et req.fin
 *   req.odoo = 'historique'    -> { historique: { 'AAAA-MM': { ca, mg, net } } } pour req.liste (24 mois au plus)
 */
function pilotage_(req) {
  var s = PropertiesService.getScriptProperties().getProperty('PILOTAGE_SECRET');
  if (!s || String(req.secret || '') !== s) throw new Error('Accès Pilotage refusé (secret absent ou différent).');
  if (req.test) return { ok: true, cle: testerCle_() };
  // Lectures Odoo pour Pilotage (CA, marge, historique) : Pilotage n'a plus de clé Odoo depuis le 17/12/2026.
  if (req.odoo === 'camarge') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.debut || '') || !/^\d{4}-\d{2}-\d{2}$/.test(req.fin || '')) throw new Error('Dates invalides.');
    return { ok: true, camarge: piloCaMarge_(piloOdoo_(), req.debut, req.fin) };
  }
  if (req.odoo === 'historique') {
    var liste = Array.isArray(req.liste) ? req.liste.map(String).filter(function (m) { return /^\d{4}-\d{2}$/.test(m); }).slice(0, 24) : [];
    if (!liste.length) throw new Error('Mois invalides.');
    return { ok: true, historique: piloHistorique_(piloOdoo_(), liste) };
  }
  var raw = refresh_().raw;
  var saved = readFile_('parametres.json');
  var P = CALCUL_.merge(CALCUL_.DEFAULTS, saved ? JSON.parse(saved) : null);
  var R = CALCUL_.compute(raw, P, { noAge: true });
  var somme = function (f) { return R.flows.filter(f).reduce(function (t, x) { return t + Math.abs(x.amt); }, 0); };
  var sous30 = function (f) { return f.d < 30; };
  var dettesFactures = raw.invoices.reduce(function (t, m) { return t + (m.type === 'in_invoice' ? m.residualTnd : m.type === 'in_refund' ? -m.residualTnd : 0); }, 0);
  var paiementsSortants = somme(function (f) { return f.src && f.src.dir === 'out'; });
  var commercial;
  if (req.commercial) { try { commercial = piloCommercial_(piloOdoo_()); } catch (e) { commercial = { valeurs: {}, erreurs: ['Odoo (commercial) : ' + e.message] }; } }
  return { ok: true, lu: raw.readAt, commercial: commercial, kpi: {
    dispo: round3_(R.totalStart),
    dettes: round3_(dettesFactures + paiementsSortants),
    matelas: round3_(R.matelas), matelasJours: P.matelasJours,
    jours: isFinite(R.jours) ? Math.round(R.jours) : null,
    pb: round3_(R.pbP.v), pbDate: R.pbP.d,
    creances: round3_(R.aging.reduce(function (t, x) { return t + x; }, 0)),
    trc: round3_(somme(function (f) { return f.kind === 'Traite client' && sous30(f); })),
    tfo: round3_(somme(function (f) { return f.kind === 'Traite fournisseur' && sous30(f); })),
    ffo: round3_(somme(function (f) { return f.kind === 'Facture fournisseur' && sous30(f); }))
  } };
}

/** Test réel de la clé Odoo de l'appli : connexion + une lecture. Ne renvoie que OK ou l'erreur. */
function testerCle_() {
  try {
    var c = cfg_(), uid = rpc_(c, 'common', 'login', [c.db, c.login, c.key]);
    if (!uid) return { ok: false, texte: 'Odoo refuse la connexion : clé ou identifiant faux' };
    odoo_(c, uid, 'account.journal', 'search_count', [[['type', 'in', ['bank', 'cash']]]]);
    return { ok: true, texte: 'Odoo répond, droits Comptabilité OK (clé sans limite)' };
  } catch (e) { return { ok: false, texte: String(e.message || e).slice(0, 160) }; }
}

/* ===================== Lectures Odoo pour EJEM Pilotage ===================== */
/* Préfixe « pilo » : ces fonctions partagent l'espace de noms de Code.gs et Calcul.gs. Lecture seule (odoo_ de Code.gs). */

var PILO_DEVIS_JOURS = 7, PILO_DEVIS_MAX_JOURS = 90, PILO_DORMANT_JOURS = 180;
var PILO_JOURNAUX_TRESO = [10, 17, 9, 11]; // ABC, Attijari, caisses (BIAT dormant exclu)

/** Connexion Odoo avec la clé de l'appli Trésorerie ; renvoie une fonction de lecture. */
function piloOdoo_() {
  var c = cfg_(), uid = rpc_(c, 'common', 'login', [c.db, c.login, c.key]);
  if (!uid) throw new Error('Connexion Odoo refusée : vérifier ODOO_LOGIN et ODOO_KEY.');
  return function (model, method, args, kwargs) { return odoo_(c, uid, model, method, args, kwargs); };
}
function piloR3_(x) { return Math.round(Number(x || 0) * 1000) / 1000; }
function piloJour_(d) { return Utilities.formatDate(d || new Date(), 'Africa/Tunis', 'yyyy-MM-dd'); }
function piloMois_() { return piloJour_().slice(0, 7); }
function piloFinDeMois_(m) { var a = +m.slice(0, 4), n = +m.slice(5, 7); return piloJour_(new Date(Date.UTC(a, n, 0, 12))); }

/** CA HT et marge par mois (factures validées − avoirs). */
function piloCaMarge_(o, debut, fin) {
  var g = o('account.invoice.report', 'formatted_read_group',
    [[['state', '=', 'posted'], ['move_type', 'in', ['out_invoice', 'out_refund']], ['invoice_date', '>=', debut], ['invoice_date', '<=', fin]]],
    { groupby: ['invoice_date:month'], aggregates: ['price_subtotal:sum', 'price_margin:sum'] });
  var parMois = {};
  g.forEach(function (x) { parMois[String(gkey_(x['invoice_date:month'])).slice(0, 7)] = { ca: piloR3_(x['price_subtotal:sum']), marge: piloR3_(x['price_margin:sum']) }; });
  return parMois;
}

/** CA HT, marge, devis en attente (7 à 90 j), valeur du stock, stock dormant (sans vente 180 j) du mois en cours. */
function piloCommercial_(o) {
  var m = piloMois_(), r = {}, err = [];
  try { var cm = piloCaMarge_(o, m + '-01', piloFinDeMois_(m))[m] || { ca: 0, marge: 0 }; r.ca = cm.ca; r.mg = cm.ca ? Math.round(cm.marge / cm.ca * 1000) / 10 : null; }
  catch (e) { err.push('CA / marge : ' + e.message); }
  try {
    var d1 = new Date(Date.now() - PILO_DEVIS_JOURS * 86400000), d2 = new Date(Date.now() - PILO_DEVIS_MAX_JOURS * 86400000);
    var g = o('sale.order', 'formatted_read_group', [[['state', '=', 'sent'], ['date_order', '<', piloJour_(d1) + ' 00:00:00'], ['date_order', '>=', piloJour_(d2) + ' 00:00:00']]],
      { groupby: [], aggregates: ['amount_untaxed:sum', '__count'] });
    r.dv = g.length ? g[0].__count : 0; r.dvMontant = g.length ? piloR3_(g[0]['amount_untaxed:sum']) : 0;
  } catch (e) { err.push('Devis : ' + e.message); }
  try {
    var quants = [], off = 0, l;
    do { l = o('stock.quant', 'search_read', [[['location_id.usage', '=', 'internal'], ['quantity', '>', 0]]], { fields: ['product_id', 'value'], limit: 500, offset: off, order: 'id' }); quants = quants.concat(l); off += 500; } while (l.length === 500);
    var vendus = {};
    o('account.invoice.report', 'formatted_read_group', [[['state', '=', 'posted'], ['move_type', '=', 'out_invoice'],
      ['invoice_date', '>=', piloJour_(new Date(Date.now() - PILO_DORMANT_JOURS * 86400000))]]], { groupby: ['product_id'], aggregates: ['__count'] })
      .forEach(function (x) { vendus[gkey_(x.product_id)] = true; });
    r.vs = 0; r.sd = 0;
    quants.forEach(function (q) { var v = Number(q.value) || 0; r.vs += v; if (!vendus[gkey_(q.product_id)]) r.sd += v; });
    r.vs = Math.round(r.vs); r.sd = Math.round(r.sd);
  } catch (e) { err.push('Stock : ' + e.message); }
  return { valeurs: r, erreurs: err };
}

/** CA, marge et « trésorerie − dettes fournisseurs » à chaque fin de mois (mois du plus récent au plus ancien). */
function piloHistorique_(o, mois) {
  var out = {}, tries = mois.slice().sort(), cm = piloCaMarge_(o, tries[0] + '-01', piloFinDeMois_(tries[tries.length - 1]));
  var comptes = o('account.journal', 'search_read', [[['id', 'in', PILO_JOURNAUX_TRESO]]], { fields: ['default_account_id'] })
    .map(function (j) { return gkey_(j.default_account_id); }).filter(Boolean);
  mois.forEach(function (m) {
    var x = cm[m], r = {}, eom = piloFinDeMois_(m);
    if (x) { r.ca = x.ca; r.mg = x.ca ? Math.round(x.marge / x.ca * 1000) / 10 : null; }
    var t = o('account.move.line', 'formatted_read_group', [[['account_id', 'in', comptes], ['parent_state', '=', 'posted'], ['date', '<=', eom]]], { groupby: [], aggregates: ['balance:sum'] });
    var f = o('account.move.line', 'formatted_read_group', [[['account_id.account_type', '=', 'liability_payable'], ['parent_state', '=', 'posted'], ['date', '<=', eom]]], { groupby: [], aggregates: ['balance:sum'] });
    var treso = t.length ? Number(t[0]['balance:sum']) || 0 : 0, dettes = f.length ? -(Number(f[0]['balance:sum']) || 0) : 0;
    r.net = Math.round(treso - dettes);
    out[m] = r;
  });
  return out;
}
