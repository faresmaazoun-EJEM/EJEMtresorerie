/**
 * EJEM Trésorerie – action « bureau » pour l'appli Bureau animé (compte contact@ejem.tn).
 * Donne en LECTURE SEULE l'activité du jour lue dans Odoo : factures, BL, retours, avoirs, annulations, congés, fins de contrat.
 * Ne renvoie jamais la clé Odoo, ni un solde, un montant, un salaire, un motif de congé.
 * Protégé par le secret partagé BUREAU_SECRET, créé par le relais Bureau et reçu une seule fois :
 * exécuter relierBureau() ici, puis tester() dans le projet Bureau dans les 15 minutes. Personne n'a à le copier.
 */
function relierBureau() {
  var p = PropertiesService.getScriptProperties(); p.deleteProperty('BUREAU_SECRET');
  p.setProperty('BUREAU_ATTENTE', String(Date.now() + 15 * 60000)); console.log('Prêt : lance tester() dans le projet Bureau dans les 15 minutes.');
}
function bureauLier_(secret) {
  var verrou = LockService.getScriptLock(); verrou.waitLock(10000);
  try {
    var p = PropertiesService.getScriptProperties(), fin = +(p.getProperty('BUREAU_ATTENTE') || 0);
    if (Date.now() > fin || p.getProperty('BUREAU_SECRET') || !/^[a-f0-9-]{64,100}$/.test(secret)) return { ok: false, error: 'Liaison refusée : lance relierBureau() dans le projet Trésorerie.' };
    p.setProperty('BUREAU_SECRET', secret); p.deleteProperty('BUREAU_ATTENTE'); return { ok: true };
  } finally { verrou.releaseLock(); }
}
function bureau_(req) {
  if (req.lier) return bureauLier_(String(req.lier));
  var s = PropertiesService.getScriptProperties().getProperty('BUREAU_SECRET');
  if (!s || s.length < 32 || sha256Hex_(String(req.secret || '')) !== sha256Hex_(s)) return { ok: false, error: 'Accès Bureau refusé.' };
  var depuis = String(req.depuis || ''), auj = Utilities.formatDate(new Date(), 'Africa/Tunis', 'yyyy-MM-dd');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(depuis)) return { ok: false, error: 'Date invalide.' };
  var noms = (Array.isArray(req.factures) ? req.factures : []).filter(function (n) { return /^FA-\d{5}$/.test(n); }).slice(0, 200);
  var c = cfg_(), uid = rpc_(c, 'common', 'login', [c.db, c.login, c.key]);
  if (!uid) throw new Error('Connexion Odoo refusée.');
  var o = function (mo, me, a, k) { return odoo_(c, uid, mo, me, a, k); };
  var utc = function (jour) { return Utilities.formatDate(new Date(new Date(jour + 'T00:00:00Z').getTime() - 3600000), 'UTC', 'yyyy-MM-dd HH:mm:ss'); }; // minuit à Tunis
  var d0 = utc(depuis), mois = utc(auj.slice(0, 8) + '01');

  var ids = {}, factures = o('account.move', 'search_read', [['&', '&', ['move_type', 'in', ['out_invoice', 'out_refund']], ['state', '=', 'posted'], '|', ['create_date', '>=', d0], ['name', 'in', noms]]],
    { fields: ['name', 'move_type', 'partner_id', 'partner_shipping_id', 'invoice_date', 'create_date', 'create_uid'], order: 'id desc', limit: 600 })
    .map(function (f) { ids[f.id] = f.name; return { n: f.name, t: f.move_type === 'out_refund' ? 'a' : 'f', p: m2oName_(f.partner_id), l: m2oName_(f.partner_shipping_id), d: f.invoice_date, c: f.create_date, u: m2o_(f.create_uid) }; });
  // Factures citées dans un mail qui ont déjà une pièce jointe (décharge rangée à la main ou par le robot)
  var citees = Object.keys(ids).filter(function (i) { return noms.indexOf(ids[i]) >= 0; }).map(Number), jointes = {};
  if (citees.length) o('ir.attachment', 'search_read', [[['res_model', '=', 'account.move'], ['res_id', 'in', citees]]], { fields: ['res_id'], limit: 1000 }).forEach(function (x) { jointes[ids[m2o_(x.res_id)]] = 1; });
  factures.forEach(function (f) { if (jointes[f.n]) f.pj = 1; });
  var bl = o('stock.picking', 'search_read', [[['state', '=', 'done'], ['date_done', '>=', d0]]],
    { fields: ['name', 'partner_id', 'date_done', 'write_uid', 'picking_type_code', 'return_id'], order: 'id desc', limit: 600 })
    .map(function (b) { return { n: b.name, p: m2oName_(b.partner_id), d: b.date_done, u: m2o_(b.write_uid), k: b.picking_type_code, r: m2oName_(b.return_id) }; });

  // Annulations du mois faites par une personne (l'utilisateur 1 est le robot)
  var annules = [], compteurs = {}, plus = function (u, k, n) { if (u) { compteurs[u] = compteurs[u] || { r: 0, a: 0, x: 0 }; compteurs[u][k] += n; } };
  ['sale.order', 'purchase.order'].forEach(function (mo) {
    o(mo, 'search_read', [[['state', '=', 'cancel'], ['write_date', '>=', mois], ['write_uid', '!=', 1]]], { fields: ['name', 'partner_id', 'write_uid', 'write_date'], limit: 500 })
      .forEach(function (x) { plus(m2o_(x.write_uid), 'x', 1); if (x.write_date >= d0) annules.push({ n: x.name, p: m2oName_(x.partner_id), u: m2o_(x.write_uid), d: x.write_date }); });
  });
  o('stock.picking', 'formatted_read_group', [[['return_id', '!=', false], ['state', '=', 'done'], ['date_done', '>=', mois]]], { groupby: ['create_uid'], aggregates: ['__count'] })
    .forEach(function (g) { plus(gkey_(g.create_uid), 'r', g.__count); });
  o('account.move', 'formatted_read_group', [[['move_type', '=', 'out_refund'], ['state', '=', 'posted'], ['create_date', '>=', mois]]], { groupby: ['create_uid'], aggregates: ['__count'] })
    .forEach(function (g) { plus(gkey_(g.create_uid), 'a', g.__count); });

  // Congés validés et fins de contrat : seulement la fiche employé et les dates
  var conges = o('hr.leave', 'search_read', [[['state', '=', 'validate'], ['request_date_to', '>=', depuis], ['request_date_from', '<=', auj]]], { fields: ['employee_id', 'request_date_from', 'request_date_to'], limit: 100 })
    .map(function (x) { return { e: m2o_(x.employee_id), du: x.request_date_from, au: x.request_date_to }; });
  var contrats = o('hr.employee', 'search_read', [[['contract_date_end', '!=', false]]], { fields: ['contract_date_end'], limit: 100 })
    .map(function (x) { return { e: x.id, fin: x.contract_date_end }; });
  return { ok: true, factures: factures, bl: bl, annules: annules, compteurs: compteurs, conges: conges, contrats: contrats };
}
