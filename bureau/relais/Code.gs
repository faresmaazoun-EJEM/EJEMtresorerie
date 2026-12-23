/**
 * Bureau animé EJEM : relais Google Apps Script du compte contact@ejem.tn.
 * Lit les mails de l'équipe (droit Google « lecture seule ») et demande l'activité Odoo au relais Trésorerie.
 * Aucune clé Odoo ici. Aucun mail envoyé, modifié ou supprimé. La page GitHub ne contient aucune donnée.
 *
 * Fichiers : Code.gs, Logique.gs, Reglage.gs (équipe, gardé hors de GitHub, modèle : Reglage.exemple.gs), appsscript.json.
 * Propriétés du script : ODOO_RELAIS (adresse /exec du relais Trésorerie), BUREAU_SECRET (créé tout seul par tester()),
 *   CODE (code d'accès choisi, 6 caractères minimum : remplacé par son empreinte à la première connexion, puis effacé).
 */
var JETON_JOURS = 30, ESSAIS = 5, BLOCAGE_MIN = 60, CACHE_S = 240, MAX_MAILS = 400;

function doGet() { return json_({ ok: true, app: 'Bureau animé EJEM' }); }
function doPost(e) {
  try {
    var q = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (q.action === 'login') return json_(login_(String(q.code || '')));
    verifier_(q.jeton);
    if (q.action === 'page') return json_(page_());
    if (q.action === 'vu') return json_(vu_(String(q.cle || '')));
    return json_({ ok: false, error: 'Action inconnue.' });
  } catch (x) { return json_({ ok: false, error: String(x && x.message || x), auth: !!(x && x.auth) }); }
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ---------- Accès : code puis jeton de 30 jours ---------- */
function props_() { return PropertiesService.getScriptProperties(); }
function hex_(o) { return o.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }
function sha_(s) { return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)); }
function signe_(s) {
  var p = props_(), k = p.getProperty('JETON_SECRET');
  if (!k) { k = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('JETON_SECRET', k); }
  return hex_(Utilities.computeHmacSha256Signature(s, k));
}
function login_(code) {
  var verrou = LockService.getScriptLock(); verrou.waitLock(10000);
  try {
    var p = props_(), neuf = p.getProperty('CODE'), fin = +(p.getProperty('BLOQUE') || 0);
    if (neuf) { // nouveau code posé par Fares : on garde son empreinte et les anciens jetons tombent
      if (neuf.length < 6) return { ok: false, error: 'Le code doit faire au moins 6 caractères.' };
      var sel = Utilities.getUuid();
      p.setProperties({ CODE_SEL: sel, CODE_HASH: sha_(sel + neuf), GENERATION: Utilities.getUuid().slice(0, 8) }); p.deleteProperty('CODE');
    }
    if (!p.getProperty('CODE_HASH')) return { ok: false, error: 'Aucun code défini dans le relais.' };
    if (Date.now() < fin) return { ok: false, error: 'Accès bloqué. Réessaie dans ' + Math.ceil((fin - Date.now()) / 60000) + ' min.' };
    if (sha_(p.getProperty('CODE_SEL') + code) !== p.getProperty('CODE_HASH')) {
      var n = +(p.getProperty('RATES') || 0) + 1;
      if (n >= ESSAIS) { p.setProperties({ RATES: '0', BLOQUE: String(Date.now() + BLOCAGE_MIN * 60000) }); return { ok: false, error: 'Code faux. Accès bloqué pendant 1 heure.' }; }
      p.setProperty('RATES', String(n)); return { ok: false, error: 'Code faux (' + n + ' sur ' + ESSAIS + ').' };
    }
    p.setProperty('RATES', '0');
    var c = (Date.now() + JETON_JOURS * 86400000) + '.' + p.getProperty('GENERATION');
    return { ok: true, jeton: c + '.' + signe_(c) };
  } finally { verrou.releaseLock(); }
}
function verifier_(jeton) {
  var x = String(jeton || '').split('.');
  if (x.length === 3 && signe_(x[0] + '.' + x[1]) === x[2] && +x[0] > Date.now() && x[1] === props_().getProperty('GENERATION')) return;
  var e = new Error('Session expirée : entre ton code.'); e.auth = true; throw e;
}

/* ---------- Page ---------- */
function vus_() { return JSON.parse(props_().getProperty('VUS') || '{}'); }
function vu_(cle) {
  if (!/^[a-z0-9]{1,10}$/.test(cle)) return { ok: false, error: 'Alerte inconnue.' };
  var verrou = LockService.getScriptLock(); verrou.waitLock(10000);
  try {
    var v = vus_(), limite = Date.now() - 45 * 86400000; v[cle] = Date.now();
    Object.keys(v).forEach(function (k) { if (v[k] < limite) delete v[k]; });
    props_().setProperty('VUS', JSON.stringify(v)); CacheService.getScriptCache().remove('page');
    return { ok: true };
  } finally { verrou.releaseLock(); }
}
function page_() {
  var cache = CacheService.getScriptCache(), prete = cache.get('page');
  if (prete) return JSON.parse(prete);
  var verrou = LockService.getScriptLock(); verrou.waitLock(120000); // deux écrans ouverts : une seule lecture
  try {
    prete = cache.get('page'); if (prete) return JSON.parse(prete);
    var maintenant = Date.now(), debut = jourDe_(maintenant);
    for (var i = 0; i < JOURS_VEILLE; i++) debut = ouvrePrec_(debut);
    var ev = mails_(Date.parse(decale_(debut, -2) + 'T00:00:00Z')), fa = {};
    ev.forEach(function (x) { (x.fa || []).forEach(function (n) { fa[n] = 1; }); });
    var odoo = null, panne = '';
    try { odoo = odoo_(debut, Object.keys(fa)); } catch (x) { panne = String(x.message || x); console.error(panne); }
    var r = construire_(ev, odoo, REGLAGE, vus_(), maintenant); r.ok = true;
    if (ev.perdus) { // lecture incomplète : aucune alerte, elle serait peut-être fausse
      r.partiel = 1; Object.keys(r.jours).forEach(function (j) { r.jours[j].al = []; });
      r.erreurs.push('Lecture des mails en cours, encore ' + ev.perdus + ' à lire. La page se complète seule dans une minute.');
    }
    var t = JSON.stringify(r);
    if (Utilities.newBlob(t).getBytes().length < 95000) cache.put('page', t, odoo && !ev.perdus ? CACHE_S : 45);
    return r;
  } finally { verrou.releaseLock(); }
}
function odoo_(depuis, factures) {
  var p = props_(), u = p.getProperty('ODOO_RELAIS'), s = p.getProperty('BUREAU_SECRET');
  if (!u || !s) throw new Error('Propriétés ODOO_RELAIS ou BUREAU_SECRET manquantes.');
  return tresorerie_(u, { secret: s, depuis: depuis, factures: factures });
}
function tresorerie_(u, q) {
  q.action = 'bureau';
  var x = JSON.parse(UrlFetchApp.fetch(u, { method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify(q) }).getContentText());
  if (!x.ok) throw new Error('Relais Odoo : ' + x.error);
  return x;
}
/** Crée le secret partagé et le remet au relais Trésorerie, qui ne l'accepte qu'une fois, juste après relierBureau(). */
function lier_() {
  var p = props_(); if (p.getProperty('BUREAU_SECRET')) return;
  var s = Utilities.getUuid() + Utilities.getUuid(); tresorerie_(p.getProperty('ODOO_RELAIS'), { lier: s }); p.setProperty('BUREAU_SECRET', s);
}

/* ---------- Mails (lecture seule) ---------- */
function mails_(depuisMs) {
  var R = REGLAGE, perso = [], d = Math.floor(depuisMs / 1000), ids = {};
  R.gens.forEach(function (g) { perso = perso.concat(g.adresses || []); });
  var bal = R.partagees.filter(function (a) { return a.indexOf('contact@') < 0; });
  var q = ['after:' + d + ' {' + perso.concat(bal).map(function (a) { return 'from:' + a; }).join(' ') + '}',
    'after:' + d + ' from:' + R.partagees.filter(function (a) { return a.indexOf('contact@') === 0; })[0] + ' {' + perso.concat(bal).map(function (a) { return 'to:' + a; }).join(' ') + ' subject:programme subject:commande subject:reception}'];
  q.forEach(function (x) {
    var page = null;
    do {
      var l = Gmail.Users.Messages.list('me', { q: x, maxResults: 200, pageToken: page || undefined });
      (l.messages || []).forEach(function (m) { ids[m.id] = 1; }); page = l.nextPageToken;
    } while (page && Object.keys(ids).length < MAX_MAILS);
  });
  ids = Object.keys(ids).slice(0, MAX_MAILS);
  // Un mail ne change pas : une fois lu, seul le résumé utile est gardé 6 h en mémoire.
  var cache = CacheService.getScriptCache(), v = cle_(JSON.stringify(R)), deja = {}, manquants = [], ev = [];
  for (var i = 0; i < ids.length; i += 100) { var g = cache.getAll(ids.slice(i, i + 100).map(function (x) { return v + x; })); for (var k in g) deja[k] = g[k]; }
  ids.forEach(function (x) { if (deja[v + x]) ev.push(JSON.parse(deja[v + x])); else manquants.push(x); });
  // Gmail limite le débit : petits lots, et les mails refusés sont redemandés après une pause.
  var raison = '';
  for (var essai = 0; essai < 5 && manquants.length; essai++) {
    var refuses = []; if (essai) Utilities.sleep(1000 * essai);
    for (i = 0; i < manquants.length; i += 20) {
      if (i) Utilities.sleep(400);
      var lot = manquants.slice(i, i + 20), jeton = ScriptApp.getOAuthToken(), garder = {};
      var rep = UrlFetchApp.fetchAll(lot.map(function (x) { return { url: 'https://gmail.googleapis.com/gmail/v1/users/me/messages/' + x + '?format=full', headers: { Authorization: 'Bearer ' + jeton }, muteHttpExceptions: true }; }));
      rep.forEach(function (x, n) {
        if (x.getResponseCode() !== 200) { refuses.push(lot[n]); raison = x.getResponseCode() + ' ' + x.getContentText().slice(0, 400); return; }
        var e = lireMail_(message_(JSON.parse(x.getContentText())), R); ev.push(e); garder[v + lot[n]] = JSON.stringify(e);
      });
      cache.putAll(garder, 21600);
    }
    manquants = refuses;
  }
  if (manquants.length) console.warn('Mails non lus : ' + manquants.length + '. ' + raison);
  ev = ev.filter(Boolean); ev.perdus = manquants.length; return ev;
}
function message_(m) {
  var h = {}; ((m.payload || {}).headers || []).forEach(function (x) { h[x.name.toLowerCase()] = x.value; });
  var adr = /<([^>]+)>/.exec(h.from || '');
  return { id: m.id, t: +m.internalDate, de: adr ? adr[1] : String(h.from || '').trim(), a: (h.to || '') + ',' + (h.cc || ''), sujet: h.subject || '', corps: texte_(m.payload, 'text/plain') || html_(texte_(m.payload, 'text/html')) };
}
function texte_(p, type) {
  if (!p) return '';
  if (p.mimeType === type && p.body && p.body.data && !p.filename) return Utilities.newBlob(Utilities.base64DecodeWebSafe(p.body.data)).getDataAsString('UTF-8');
  for (var i = 0; i < (p.parts || []).length; i++) { var t = texte_(p.parts[i], type); if (t) return t; }
  return '';
}
function html_(t) {
  return String(t).replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').replace(/<li[^>]*>/gi, '\n1. ').replace(/<(br|\/p|\/div|\/li|\/tr)[^>]*>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&#39;|&rsquo;/g, "'").replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
}

/** À lancer une fois dans l'éditeur : demande les autorisations, relie le relais Trésorerie et vérifie les deux lectures. */
function tester() {
  lier_();
  CacheService.getScriptCache().remove('page');
  var r = page_(), j = r.jours[r.auj];
  console.log('Lecture OK : ' + j.fil.length + ' messages, ' + j.dech.length + ' décharges, ' + Object.keys(j.cam).length + ' camion(s), ' + j.al.length + ' point(s) à voir. ' + r.erreurs.join(' '));
}
