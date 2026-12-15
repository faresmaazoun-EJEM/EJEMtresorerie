/**
 * EJEM Trésorerie – action « pilotage » pour l'outil EJEM Pilotage (tableau de bord de direction).
 * Lit Odoo (comme le bouton « Actualiser »), refait le calcul de la page avec vos paramètres enregistrés
 * (relais/Calcul.gs, copie exacte de app.js) et renvoie seulement les chiffres utiles au tableau de bord.
 * Lecture seule dans Odoo. Ne renvoie JAMAIS la clé. Protégé par le secret partagé PILOTAGE_SECRET (propriété du script).
 */
function pilotage_(req) {
  var s = PropertiesService.getScriptProperties().getProperty('PILOTAGE_SECRET');
  if (!s || String(req.secret || '') !== s) throw new Error('Accès Pilotage refusé (secret absent ou différent).');
  if (req.test) return { ok: true, cle: testerCle_() };
  var raw = refresh_().raw;
  var saved = readFile_('parametres.json');
  var P = CALCUL_.merge(CALCUL_.DEFAULTS, saved ? JSON.parse(saved) : null);
  var R = CALCUL_.compute(raw, P, { noAge: true });
  var somme = function (f) { return R.flows.filter(f).reduce(function (t, x) { return t + Math.abs(x.amt); }, 0); };
  var sous30 = function (f) { return f.d < 30; };
  var dettesFactures = raw.invoices.reduce(function (t, m) { return t + (m.type === 'in_invoice' ? m.residualTnd : m.type === 'in_refund' ? -m.residualTnd : 0); }, 0);
  var paiementsSortants = somme(function (f) { return f.src && f.src.dir === 'out'; });
  return { ok: true, lu: raw.readAt, kpi: {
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
