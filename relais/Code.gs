/**
 * EJEM – Relais Trésorerie (Google Apps Script)
 * ------------------------------------------------
 * Rôle : vérifier le code d'accès, lire Odoo EN LECTURE SEULE, garder les données
 * et les paramètres dans un dossier Google Drive privé, prendre une photo chaque lundi.
 *
 * Sécurité :
 *  - La clé API Odoo est stockée UNIQUEMENT dans les propriétés du script
 *    (Projet > Paramètres du projet > Propriétés du script), jamais dans le code ni sur GitHub.
 *  - odoo_() n'accepte que des méthodes de lecture (liste blanche ODOO_READ_METHODS).
 *    Seule exception, hors de odoo_() : les relevés d'odomètre de l'appli Carburant (Kilometrage.gs).
 *  - 5 codes faux => accès bloqué 1 heure.
 *
 * Propriétés du script à créer (voir le guide d'installation) :
 *   ODOO_URL    ex. https://ejem-tunisie.odoo.com
 *   ODOO_DB     ex. mm82299-ejem-tn-main-29035497
 *   ODOO_LOGIN  ex. faresmaazoun@gmail.com
 *   ODOO_KEY    la clé API « Trésorerie » créée dans Odoo
 * Puis exécuter une fois la fonction installer() puis definirCode() (voir plus bas).
 */

var ODOO_READ_METHODS = ['search_read', 'search_count', 'formatted_read_group'];
var TOKEN_DAYS = 30;
var MAX_FAILS = 5;
var LOCK_MINUTES = 60;
var FOLDER_NAME = 'EJEM Trésorerie (données privées)';
var STALE_HISTORY_DAYS = 75; // historique des soldes réels pour la mesure prévu/réel
var MAX_PHOTOS = 12;

/* ===================== Points d'entrée web ===================== */

function doGet() {
  return json_({ ok: true, app: 'EJEM Trésorerie – relais', info: 'Utiliser POST.' });
}

function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var action = req.action;
    ensureSetup_();
    if (action === 'login') return json_(login_(String(req.code || '')));
    if (action === 'bureau') return json_(bureau_(req)); // appli Bureau animé : secret partagé, lecture seule (Bureau.gs)
    if (action === 'kilometrage') return json_(kilometrage_(req)); // appli Carburant : secret propre, seule écriture = odomètre (Kilometrage.gs)
    checkToken_(req.token);
    if (action === 'data') return json_(getData_());
    if (action === 'refresh') return json_(refresh_());
    if (action === 'saveParams') return json_(saveParams_(req.params));
    if (action === 'photo') return json_(getPhoto_(String(req.date || '')));
    if (action === 'changeCode') return json_(changeCode_(String(req.oldCode || ''), String(req.newCode || '')));
    if (action === 'logoutAll') return json_(logoutAll_());
    return json_({ ok: false, error: 'Action inconnue.' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err), auth: !!(err && err.auth) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ===================== Accès (code + jeton) ===================== */

function sha256Hex_(s) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
  return raw.map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
}

function hmacHex_(s, key) {
  var raw = Utilities.computeHmacSha256Signature(s, key);
  return raw.map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
}

function login_(code) {
  var p = PropertiesService.getScriptProperties();
  var lockUntil = Number(p.getProperty('LOCK_UNTIL') || 0);
  if (Date.now() < lockUntil) {
    var min = Math.ceil((lockUntil - Date.now()) / 60000);
    return { ok: false, error: 'Accès bloqué après 5 codes faux. Réessayer dans ' + min + ' min.' };
  }
  var salt = p.getProperty('CODE_SALT');
  var hash = p.getProperty('CODE_HASH');
  // Première connexion : tant qu'aucun code n'est défini, l'accès est ouvert ; choisir le code dans Paramètres.
  if (salt && hash && sha256Hex_(salt + code) !== hash) {
    var fails = Number(p.getProperty('FAILS') || 0) + 1;
    if (fails >= MAX_FAILS) {
      p.setProperty('LOCK_UNTIL', String(Date.now() + LOCK_MINUTES * 60000));
      p.setProperty('FAILS', '0');
      return { ok: false, error: 'Code faux. Accès bloqué pendant 1 heure.' };
    }
    p.setProperty('FAILS', String(fails));
    return { ok: false, error: 'Code faux (' + fails + '/' + MAX_FAILS + ').' };
  }
  p.setProperty('FAILS', '0');
  var exp = Date.now() + TOKEN_DAYS * 86400000;
  var gen = p.getProperty('TOKEN_GEN') || '1';
  var payload = exp + '.' + gen;
  return { ok: true, token: payload + '.' + hmacHex_(payload, p.getProperty('TOKEN_SECRET')), exp: exp };
}

function checkToken_(token) {
  var p = PropertiesService.getScriptProperties();
  var parts = String(token || '').split('.');
  var bad = function () { var e = new Error('Session expirée : se reconnecter.'); e.auth = true; throw e; };
  if (parts.length !== 3) bad();
  var payload = parts[0] + '.' + parts[1];
  if (hmacHex_(payload, p.getProperty('TOKEN_SECRET')) !== parts[2]) bad();
  if (Number(parts[0]) < Date.now()) bad();
  if (parts[1] !== (p.getProperty('TOKEN_GEN') || '1')) bad();
}

function changeCode_(oldCode, newCode) {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('CODE_HASH') && sha256Hex_(p.getProperty('CODE_SALT') + oldCode) !== p.getProperty('CODE_HASH')) return { ok: false, error: 'Ancien code faux.' };
  if (newCode.length < 6) return { ok: false, error: 'Le nouveau code doit faire au moins 6 caractères.' };
  setCode_(newCode);
  return { ok: true };
}

function logoutAll_() {
  var p = PropertiesService.getScriptProperties();
  p.setProperty('TOKEN_GEN', String(Number(p.getProperty('TOKEN_GEN') || '1') + 1));
  return { ok: true };
}

function setCode_(code) {
  var p = PropertiesService.getScriptProperties();
  var salt = Utilities.getUuid();
  p.setProperty('CODE_SALT', salt);
  p.setProperty('CODE_HASH', sha256Hex_(salt + code));
  p.setProperty('TOKEN_GEN', String(Number(p.getProperty('TOKEN_GEN') || '1') + 1));
}

/* ===================== Installation (à lancer à la main) ===================== */

/** Installation automatique au premier appel de la page (secret des jetons + lecture du lundi). */
function ensureSetup_() {
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty('TOKEN_SECRET')) p.setProperty('TOKEN_SECRET', Utilities.getUuid() + Utilities.getUuid());
  // EJEM Pilotage supprimé le 17/12/2026 : son secret n'a plus d'usage ici.
  if (p.getProperty('PILOTAGE_SECRET')) p.deleteProperty('PILOTAGE_SECRET');
  if (!p.getProperty('TRIGGER_MOIS_OK')) {
    try {
      var hasM = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'photoDuMois'; });
      if (!hasM) ScriptApp.newTrigger('photoDuMois').timeBased().onMonthDay(1).atHour(6).inTimezone('Africa/Tunis').create();
      p.setProperty('TRIGGER_MOIS_OK', '1');
    } catch (e) { /* sera réessayé au prochain appel */ }
  }
  if (!p.getProperty('TRIGGER_OK')) {
    try {
      var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'photoDuLundi'; });
      if (!has) ScriptApp.newTrigger('photoDuLundi').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(6)
        .inTimezone('Africa/Tunis').create();
      p.setProperty('TRIGGER_OK', '1');
    } catch (e) { /* sera réessayé au prochain appel */ }
  }
}

/** 1) Exécuter une fois : crée le dossier Drive, le secret des jetons et la lecture du lundi 6 h. */
function installer() {
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty('TOKEN_SECRET')) p.setProperty('TOKEN_SECRET', Utilities.getUuid() + Utilities.getUuid());
  folder_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'photoDuLundi') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('photoDuLundi').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(6)
    .inTimezone('Africa/Tunis').create();
  Logger.log('Installation terminée. Lancer maintenant definirCode().');
}

/** 2) Remplacer 'VOTRE-CODE' par votre code (6 caractères ou plus), exécuter, puis remettre 'VOTRE-CODE'. */
function definirCode() {
  var code = 'VOTRE-CODE';
  if (code === 'VOTRE-CODE' || code.length < 6) throw new Error('Remplacer VOTRE-CODE par votre code (6 caractères minimum).');
  setCode_(code);
  Logger.log('Code enregistré. Remettez maintenant VOTRE-CODE dans la fonction pour ne pas le laisser écrit.');
}

/** 3) Test : lit Odoo une fois et affiche un résumé dans le journal d'exécution. */
function testerOdoo() {
  var r = refresh_();
  Logger.log('Lecture OK : ' + r.raw.payments.length + ' paiements en cours, ' + r.raw.invoices.length +
    ' factures ouvertes, ' + r.raw.journals.length + ' journaux.');
}

/** Déclencheur du lundi 6 h : lecture Odoo + photo pour la mesure prévu / réel. */
function photoDuLundi() {
  var r = refresh_();
  var f = folder_();
  var name = 'photo-' + r.raw.readAt.slice(0, 10) + '.json';
  writeFile_(f, name, JSON.stringify(r.raw));
  // ne garder que les 12 dernières photos
  var photos = listPhotos_();
  photos.slice(0, Math.max(0, photos.length - MAX_PHOTOS)).forEach(function (d) {
    var it = f.getFilesByName('photo-' + d + '.json');
    while (it.hasNext()) it.next().setTrashed(true);
  });
}

/* ===================== Stockage Drive ===================== */

function folder_() {
  var p = PropertiesService.getScriptProperties();
  var id = p.getProperty('FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* recréé plus bas */ } }
  var f = DriveApp.createFolder(FOLDER_NAME);
  p.setProperty('FOLDER_ID', f.getId());
  return f;
}

function readFile_(name) {
  var it = folder_().getFilesByName(name);
  return it.hasNext() ? it.next().getBlob().getDataAsString('UTF-8') : null;
}

function writeFile_(f, name, content) {
  var it = f.getFilesByName(name);
  if (it.hasNext()) { it.next().setContent(content); return; }
  f.createFile(name, content, 'application/json');
}

function listPhotos_() {
  var it = folder_().getFiles(), out = [];
  while (it.hasNext()) {
    var n = it.next().getName(), m = /^photo-(\d{4}-\d{2}-\d{2})\.json$/.exec(n);
    if (m) out.push(m[1]);
  }
  return out.sort();
}

function getData_() {
  var raw = readFile_('derniere-lecture.json');
  var params = readFile_('parametres.json');
  return { ok: true, raw: raw ? JSON.parse(raw) : null, params: params ? JSON.parse(params) : null, photos: listPhotos_(),
    noCode: !PropertiesService.getScriptProperties().getProperty('CODE_HASH') };
}

function saveParams_(params) {
  if (!params || typeof params !== 'object') return { ok: false, error: 'Paramètres invalides.' };
  params.savedAt = new Date().toISOString();
  writeFile_(folder_(), 'parametres.json', JSON.stringify(params));
  return { ok: true, savedAt: params.savedAt };
}

function getPhoto_(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'Date invalide.' };
  var raw = readFile_('photo-' + date + '.json');
  return raw ? { ok: true, raw: JSON.parse(raw) } : { ok: false, error: 'Photo introuvable.' };
}

/* ===================== Lecture Odoo (lecture seule) ===================== */

function cfg_() {
  var p = PropertiesService.getScriptProperties();
  var c = { url: (p.getProperty('ODOO_URL') || '').replace(/\/+$/, ''), db: p.getProperty('ODOO_DB'),
    login: p.getProperty('ODOO_LOGIN'), key: p.getProperty('ODOO_KEY') };
  if (!c.url || !c.db || !c.login || !c.key) throw new Error('Propriétés ODOO_URL, ODOO_DB, ODOO_LOGIN ou ODOO_KEY manquantes.');
  return c;
}

function rpc_(c, service, method, args) {
  var res = UrlFetchApp.fetch(c.url + '/jsonrpc', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({ jsonrpc: '2.0', method: 'call', id: 1, params: { service: service, method: method, args: args } })
  });
  var body = JSON.parse(res.getContentText());
  if (body.error) throw new Error('Odoo : ' + ((body.error.data && body.error.data.message) || body.error.message));
  return body.result;
}

function odoo_(c, uid, model, method, args, kwargs) {
  if (ODOO_READ_METHODS.indexOf(method) < 0) throw new Error('Méthode interdite (lecture seule) : ' + method);
  return rpc_(c, 'object', 'execute_kw', [c.db, uid, c.key, model, method, args, kwargs || {}]);
}

function m2o_(v) { return Array.isArray(v) ? v[0] : (v || null); }
function m2oName_(v) { return Array.isArray(v) ? v[1] : ''; }
function gkey_(v) { return Array.isArray(v) ? v[0] : v; }

function refresh_() {
  var c = cfg_();
  var uid = rpc_(c, 'common', 'login', [c.db, c.login, c.key]);
  if (!uid) throw new Error('Connexion Odoo refusée : vérifier ODOO_LOGIN et ODOO_KEY.');
  var now = new Date();
  var today = Utilities.formatDate(now, 'Africa/Tunis', 'yyyy-MM-dd');

  // 1. Journaux banque et caisse + compte par défaut
  var journals = odoo_(c, uid, 'account.journal', 'search_read', [[['type', 'in', ['bank', 'cash']]]],
    { fields: ['id', 'name', 'type', 'code', 'currency_id', 'default_account_id'] })
    .map(function (j) {
      return { id: j.id, name: j.name, type: j.type, code: j.code, currency: m2oName_(j.currency_id) || 'TND',
        accountId: m2o_(j.default_account_id) };
    });
  var accIds = journals.map(function (j) { return j.accountId; }).filter(Boolean);

  // 2. Soldes comptables (écritures validées) par compte
  var bal = odoo_(c, uid, 'account.move.line', 'formatted_read_group',
    [[['account_id', 'in', accIds], ['parent_state', '=', 'posted']]],
    { groupby: ['account_id'], aggregates: ['balance:sum'] });
  var balByAcc = {};
  bal.forEach(function (g) { balByAcc[gkey_(g.account_id)] = g['balance:sum'] || 0; });
  journals.forEach(function (j) { j.balance = round3_(balByAcc[j.accountId] || 0); });

  // 3. Historique des soldes réels (pour la mesure prévu / réel)
  var start = new Date(now.getTime() - STALE_HISTORY_DAYS * 86400000);
  var startStr = Utilities.formatDate(start, 'Africa/Tunis', 'yyyy-MM-dd');
  var before = odoo_(c, uid, 'account.move.line', 'formatted_read_group',
    [[['account_id', 'in', accIds], ['parent_state', '=', 'posted'], ['date', '<', startStr]]],
    { groupby: ['account_id'], aggregates: ['balance:sum'] });
  var daily = odoo_(c, uid, 'account.move.line', 'formatted_read_group',
    [[['account_id', 'in', accIds], ['parent_state', '=', 'posted'], ['date', '>=', startStr]]],
    { groupby: ['account_id', 'date:day'], aggregates: ['balance:sum'] });
  var history = { start: startStr, opening: {}, moves: [] };
  before.forEach(function (g) { history.opening[gkey_(g.account_id)] = round3_(g['balance:sum'] || 0); });
  daily.forEach(function (g) {
    history.moves.push({ accountId: gkey_(g.account_id), date: String(gkey_(g['date:day'])).slice(0, 10), amount: round3_(g['balance:sum'] || 0) });
  });

  // 4. Paiements en cours (traites, chèques, virements non rapprochés)
  var payments = odoo_(c, uid, 'account.payment', 'search_read', [[['state', '=', 'in_process']]],
    { fields: ['id', 'name', 'payment_type', 'partner_type', 'amount', 'amount_company_currency_signed', 'currency_id',
      'partner_id', 'journal_id', 'payment_method_line_id', 'date', 'traite_due_date', 'traite_number',
      'x_studio_bordereau_versement_traite', 'memo'] })
    .map(function (p) {
      var method = m2oName_(p.payment_method_line_id).replace(/\s*\(.*\)\s*$/, '');
      return { id: p.id, name: p.name, dir: p.payment_type === 'inbound' ? 'in' : 'out', partnerType: p.partner_type,
        amount: round3_(Math.abs(p.amount_company_currency_signed || p.amount)), partner: m2oName_(p.partner_id),
        partnerId: m2o_(p.partner_id), journalId: m2o_(p.journal_id), method: method, date: p.date,
        due: p.traite_due_date || null, number: p.traite_number || '', bordereau: m2oName_(p.x_studio_bordereau_versement_traite),
        memo: p.memo || '', currency: m2oName_(p.currency_id) || 'TND' };
    });
  // Part de chaque paiement pas encore lettrée avec une facture : la page la déduit des factures ouvertes (pas de double comptage)
  var libres = {};
  odoo_(c, uid, 'account.move.line', 'search_read',
    [[['payment_id', 'in', payments.map(function (p) { return p.id; })], ['parent_state', '=', 'posted'], ['reconciled', '=', false],
      ['account_id.account_type', 'in', ['asset_receivable', 'liability_payable']]]],
    { fields: ['payment_id', 'partner_id', 'amount_residual', 'amount_residual_currency'] })
    .forEach(function (l) {
      var x = libres[m2o_(l.payment_id)] || (libres[m2o_(l.payment_id)] = { tnd: 0, dev: 0 });
      x.tnd += l.amount_residual || 0; x.dev += l.amount_residual_currency || 0; x.tiers = m2o_(l.partner_id);
    });
  payments.forEach(function (p) {
    var x = libres[p.id] || { tnd: 0, dev: 0 };
    p.libre = round3_(Math.abs(x.tnd)); p.libreDev = round3_(Math.abs(x.dev)); p.commercialId = x.tiers || p.partnerId;
  });

  // 5. Factures et avoirs ouverts (clients et fournisseurs)
  var invoices = odoo_(c, uid, 'account.move', 'search_read',
    [[['state', '=', 'posted'], ['move_type', 'in', ['out_invoice', 'out_refund', 'in_invoice', 'in_refund']],
      ['payment_state', 'in', ['not_paid', 'partial']]]],
    { fields: ['id', 'name', 'move_type', 'partner_id', 'invoice_date', 'invoice_date_due', 'amount_residual',
      'amount_residual_signed', 'currency_id', 'ref', 'commercial_partner_id'] })
    .map(function (m) {
      return { id: m.id, name: m.name, type: m.move_type, partner: m2oName_(m.partner_id), partnerId: m2o_(m.partner_id),
        date: m.invoice_date, due: m.invoice_date_due || m.invoice_date, residual: round3_(m.amount_residual),
        residualTnd: round3_(Math.abs(m.amount_residual_signed)), currency: m2oName_(m.currency_id) || 'TND', ref: m.ref || '',
          commercialId: m2o_(m.commercial_partner_id) || m2o_(m.partner_id) };
    });

  // 6. Derniers taux de change (USD, EUR)
  var rates = {};
  ['USD', 'EUR'].forEach(function (cur) {
    var r = odoo_(c, uid, 'res.currency.rate', 'search_read', [[['currency_id.name', '=', cur]]],
      { fields: ['name', 'inverse_company_rate'], order: 'name desc', limit: 1 });
    if (r.length) rates[cur] = { rate: r[0].inverse_company_rate, date: r[0].name };
  });

  var raw = { readAt: now.toISOString(), today: today, journals: journals, history: history, payments: payments,
    invoices: invoices, rates: rates };

  // 7. Chiffres direction (CA, marge, devis, stock, et le mois dernier) : Direction.gs. Une panne ici n'empêche pas la trésorerie.
  try { raw.direction = lectureDirection_(function (mo, me, a, k) { return odoo_(c, uid, mo, me, a, k); }, today); }
  catch (e) { raw.direction = { erreurs: ['Chiffres direction : ' + e.message] }; }
  writeFile_(folder_(), 'derniere-lecture.json', JSON.stringify(raw));
  ecrireResumeWidget_(raw); // résumé pour le widget iPhone (Widget.gs)
  return { ok: true, raw: raw, photos: listPhotos_() };
}

function round3_(x) { return Math.round(Number(x || 0) * 1000) / 1000; }
