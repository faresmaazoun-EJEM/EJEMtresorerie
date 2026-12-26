/**
 * EJEM Trésorerie – action « kilometrage » pour l'appli EJEM Carburant (compte contact@ejem.tn).
 * SEULE écriture du relais dans Odoo : ajouter un relevé d'odomètre (Parc automobile), ou corriger un relevé que ce relais a lui-même créé.
 * Tout le reste du relais demeure en lecture seule (odoo_ dans Code.gs). Rien n'est jamais supprimé.
 *
 * Odoo affiche le relevé le PLUS HAUT, pas le plus récent : un km trop grand bloquerait l'odomètre, d'où les limites ci-dessous.
 *
 * Mise en service, à lancer à la main dans l'éditeur :
 * 1. relierKilometrage() ici, puis lierKilometrage() dans le projet EJEM Carburant dans les 15 minutes (le secret passe tout seul, une seule fois) ;
 * 2. tant que autoriserEcritureKilometrage() n'a pas été lancée, le relais contrôle et répond, mais n'écrit RIEN dans Odoo ;
 * 3. couperEcritureKilometrage() revient à cet état à tout moment.
 */
var KM_MODELE = 'fleet.vehicle.odometer';
var KM_ECART = 2000;        // au-delà, un relevé est refusé
var KM_ECART_RATTRAPAGE = 20000; // relevé confirmé à la main par l'admin
var KM_MAX_RELEVES = 60;

function relierKilometrage() {
  var p = PropertiesService.getScriptProperties(); p.deleteProperty('KM_SECRET');
  p.setProperty('KM_ATTENTE', String(Date.now() + 15 * 60000)); console.log('Prêt : lance lierKilometrage() dans le projet EJEM Carburant dans les 15 minutes.');
}
function autoriserEcritureKilometrage() { PropertiesService.getScriptProperties().setProperty('KM_ECRITURE', 'oui'); console.log('Écriture autorisée : odomètre seulement.'); }
function couperEcritureKilometrage() { PropertiesService.getScriptProperties().deleteProperty('KM_ECRITURE'); console.log('Écriture coupée : le relais ne fait plus que contrôler.'); }

function kmLier_(secret) {
  var verrou = LockService.getScriptLock(); verrou.waitLock(10000);
  try {
    var p = PropertiesService.getScriptProperties(), fin = +(p.getProperty('KM_ATTENTE') || 0);
    if (Date.now() > fin || p.getProperty('KM_SECRET') || !/^[a-f0-9-]{64,100}$/.test(secret)) return { ok: false, error: 'Liaison refusée : lance relierKilometrage() dans le projet Trésorerie.' };
    p.setProperty('KM_SECRET', secret); p.deleteProperty('KM_ATTENTE'); return { ok: true };
  } finally { verrou.releaseLock(); }
}

/**
 * Demande : { secret, essai, vehicules: [id Odoo], releves: [{ vehicule, date, km, id (si correction), rattrapage }] }, relevés du plus ancien au plus récent.
 * Réponse : { ok, essai, releves: [{ ok, id, deja } ou { ok: false, erreur }], odometres: { id Odoo: km le plus haut } }.
 */
function kilometrage_(req) {
  if (req.lier) return kmLier_(String(req.lier));
  var p = PropertiesService.getScriptProperties(), s = p.getProperty('KM_SECRET');
  if (!s || s.length < 32 || sha256Hex_(String(req.secret || '')) !== sha256Hex_(s)) return { ok: false, error: 'Accès kilométrage refusé.' };
  var liste = Array.isArray(req.releves) ? req.releves : [];
  if (liste.length > KM_MAX_RELEVES) return { ok: false, error: 'Trop de relevés en une fois (' + liste.length + ').' };
  var essai = !!req.essai || p.getProperty('KM_ECRITURE') !== 'oui';
  // Deux envois en même temps (déclencheur et bouton de l'admin) passent l'un après l'autre : jamais deux fois le même relevé.
  var verrou = LockService.getScriptLock(); verrou.waitLock(30000);
  try {
    var c = cfg_(), uid = rpc_(c, 'common', 'login', [c.db, c.login, c.key]);
    if (!uid) throw new Error('Connexion Odoo refusée : vérifier la clé « Trésorerie » (Mes préférences › Sécurité du compte).');
    var ids = (Array.isArray(req.vehicules) ? req.vehicules : []).map(Number).filter(function (x) { return x > 0 && x % 1 === 0; }).slice(0, 50);
    var enKm = {}, simule = {}, odometres = {};
    if (ids.length) odoo_(c, uid, 'fleet.vehicle', 'search_read', [[['id', 'in', ids]]], { fields: ['odometer_unit'], limit: 50 })
      .forEach(function (v) { enKm[v.id] = v.odometer_unit === 'kilometers'; });
    var releves = liste.map(function (r) { try { return kmReleve_(c, uid, p, r || {}, enKm, essai, simule); } catch (e) { return { ok: false, erreur: String(e && e.message || e) }; } });
    ids.forEach(function (v) { if (v in enKm) odometres[v] = kmPlusHaut_(c, uid, v, 0); });
    return { ok: true, essai: essai, releves: releves, odometres: odometres };
  } finally { verrou.releaseLock(); }
}

function kmReleve_(c, uid, p, r, enKm, essai, simule) {
  var v = Number(r.vehicule), km = Number(r.km), date = String(r.date || ''), id = Number(r.id || 0);
  if (!(v in enKm)) throw new Error('Véhicule absent du Parc automobile d\'Odoo (id ' + v + ')');
  if (!enKm[v]) throw new Error('Ce véhicule n\'est pas compté en km dans Odoo');
  if (!(km > 0 && km < 2000000 && km % 1 === 0)) throw new Error('Kilométrage invalide : ' + r.km);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > Utilities.formatDate(new Date(), 'Africa/Tunis', 'yyyy-MM-dd')) throw new Error('Date invalide : ' + date);
  var fiche = null;
  if (id) {
    fiche = String(p.getProperty('KM_R_' + id) || '').split('|');
    if (Number(fiche[0]) !== v) throw new Error('Relevé ' + id + ' non créé par l\'appli : il ne sera pas modifié');
  } else {
    // Envoi précédent coupé après l'écriture : le relevé existe déjà, on reprend son numéro.
    var deja = odoo_(c, uid, KM_MODELE, 'search_read', [[['vehicle_id', '=', v], ['date', '=', date], ['value', '=', km]]], { fields: ['id'], order: 'id desc', limit: 1 })[0];
    if (deja) return { ok: true, id: deja.id, deja: true };
  }
  var rattrapage = !!r.rattrapage || !!(fiche && fiche[1] === 'r');
  var haut = Math.max(kmPlusHaut_(c, uid, v, id), simule[v] || 0), max = rattrapage ? KM_ECART_RATTRAPAGE : KM_ECART;
  if (haut && km - haut > max) throw new Error(km + ' km dépasse de ' + (km - haut) + ' km le plus haut relevé d\'Odoo (' + haut + ') : limite ' + max);
  if (essai) { simule[v] = Math.max(simule[v] || 0, km); return { ok: true, id: id || null }; }
  if (id) kmEcrire_(c, uid, 'write', [[id], { value: km, date: date }]);
  else {
    id = kmEcrire_(c, uid, 'create', [{ vehicle_id: v, value: km, date: date }]);
    id = Number(Array.isArray(id) ? id[0] : id);
    if (!id) throw new Error('Odoo n\'a pas renvoyé le numéro du relevé');
    p.setProperty('KM_R_' + id, v + (rattrapage ? '|r' : ''));
  }
  return { ok: true, id: id };
}

/** Relevé le plus haut d'un véhicule dans Odoo, sans compter le relevé « sauf ». */
function kmPlusHaut_(c, uid, v, sauf) {
  var l = odoo_(c, uid, KM_MODELE, 'search_read', [[['vehicle_id', '=', v], ['id', '!=', sauf || 0]]], { fields: ['value'], order: 'value desc', limit: 1 });
  return l.length ? l[0].value : 0;
}

/** Seule porte d'écriture du relais : le modèle est fixé ici, et seules l'ajout et la correction existent. */
function kmEcrire_(c, uid, methode, args) {
  if (methode !== 'create' && methode !== 'write') throw new Error('Méthode interdite : ' + methode);
  if (PropertiesService.getScriptProperties().getProperty('KM_ECRITURE') !== 'oui') throw new Error('Écriture non autorisée');
  return rpc_(c, 'object', 'execute_kw', [c.db, uid, c.key, KM_MODELE, methode, args, {}]);
}
