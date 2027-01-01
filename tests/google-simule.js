// Google et Odoo simulés pour les tests du relais Trésorerie. Données fictives.
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');

const AUJ = new Date().toISOString().slice(0, 10);
const jour = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

function relais(odoo, fichiers) {
  const props = { ODOO_URL: 'https://odoo.test', ODOO_DB: 'db', ODOO_LOGIN: 'fares', ODOO_KEY: 'CLE-ODOO-SECRETE', FOLDER_ID: 'D', TOKEN_SECRET: 'x', TRIGGER_OK: '1' };
  const appels = [], declencheurs = [], mails = [], cache = {}, reseau = { seuls: 0, lots: 0 }, sous = {};
  let verrou = 0;
  const fichier = (n) => ({ getName: () => n, getBlob: () => ({ getDataAsString: () => fichiers[n] }), setContent: (c) => { fichiers[n] = c; }, setTrashed() {} });
  const iter = (l) => { let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; };
  const dossier = { getId: () => 'D', getFilesByName: (n) => iter(n in fichiers ? [fichier(n)] : []), getFiles: () => iter(Object.keys(fichiers).map(fichier)),
    createFile: (n, c) => { fichiers[n] = c; }, getOwner: () => ({ getEmail: () => 'proprietaire@test' }),
    createFolder: (n) => { const f = {}; sous['S' + n] = f; return sousDossier('S' + n); } };
  const sousDossier = (id) => { const f = sous[id]; const fi = (n) => ({ getName: () => n, getBlob: () => ({ getDataAsString: () => f[n] }), setContent: (c) => { f[n] = c; }, setTrashed() { delete f[n]; } });
    return { getId: () => id, getFilesByName: (n) => iter(n in f ? [fi(n)] : []), getFiles: () => iter(Object.keys(f).map(fi)), createFile: (n, c) => { f[n] = c; } }; };
  const brouillons = {};
  const ctx = {
    Session: { getEffectiveUser: () => ({ getEmail: () => 'moi@test' }) },
    GmailApp: { sendEmail: (a, s, c) => { if (ctx.mailEnPanne) throw new Error('mail'); mails.push({ a, s, c }); }, getDraft: (id) => { if (!brouillons[id]) throw new Error('absent'); return { update: (a, s, c) => { brouillons[id] = { a, s, c }; } }; },
      createDraft: (a, s, c) => { const id = 'r' + (Object.keys(brouillons).length + 1); brouillons[id] = { a, s, c }; return { getId: () => id }; } },
    console: { log() {}, warn() {}, error() {} }, Logger: { log() {} }, JSON, Math, Date, String, Number, Object, Array, Error, Float64Array, isFinite, parseFloat, parseInt, Infinity,
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: (k) => { delete props[k]; } }) },
    DriveApp: { getFolderById: (id) => (sous[id] ? sousDossier(id) : dossier), createFolder: () => dossier },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: (f) => { const t = { f }; const b = { timeBased: () => b, onMonthDay: (j) => { t.jour = j; return b; }, atHour: (h) => { t.heure = h; return b; },
      inTimezone: (z) => { t.tz = z; return b; }, onWeekDay: () => b, everyHours: () => b, create: () => { declencheurs.push(t); return t; } }; return b; }, WeekDay: { MONDAY: 1 } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
    Utilities: { formatDate: (d) => d.toISOString().slice(0, 10), getUuid: () => crypto.randomUUID(), DigestAlgorithm: {}, Charset: {},
      computeDigest: (a, s) => Array.from(crypto.createHash('sha256').update(s).digest()), computeHmacSha256Signature: (s, k) => Array.from(crypto.createHmac('sha256', k).update(s).digest()) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock: () => { verrou++; }, releaseLock: () => { verrou--; } }) },
    UrlFetchApp: { fetchAll: (l) => { reseau.lots++; if (ctx.lotEnPanne) throw new Error('Exception: lot'); return l.map((q) => lire(q.url, q)); }, fetch: (u, o) => { reseau.seuls++; return lire(u, o); } }
  };
  const lire = (u, o) => {
      const p = JSON.parse(o.payload).params; let result, error;
      try {
        if (p.service === 'common') result = odoo.uid;
        else { const [, , key, model, method, args, kw] = p.args; appels.push([model, method, key]); result = odoo.lire(model, method, args, kw); }
      } catch (e) { error = { message: e.message }; }
      const t = odoo.brut || JSON.stringify(error ? { error } : { result });
      return { getContentText: () => t, getResponseCode: () => (odoo.brut ? 502 : 200) };
  };
  vm.createContext(ctx);
  ['Code.gs', 'Calcul.gs', 'Direction.gs', 'Widget.gs'].forEach((f) => vm.runInContext(fs.readFileSync(__dirname + '/../relais/' + f, 'utf8'), ctx));
  ctx.appel = (q) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(q) } }).t);
  Object.assign(ctx, { props, appels, fichiers, declencheurs, brouillons, mails, cache, reseau, sous, verrou: () => verrou });
  return ctx;
}

// Odoo fictif : ABC 300 000, Attijari 100 000, caisse 5 000 ; traites, factures.
function odooFictif() {
  return { uid: 7, lire(model, method, args) {
    if (method === 'search_count') return 4;
    if (model === 'account.journal') return [
      { id: 10, name: 'ABC', type: 'bank', code: 'ABC', currency_id: false, default_account_id: [1767, 'x'] },
      { id: 17, name: 'Attijari', type: 'bank', code: 'ATT', currency_id: false, default_account_id: [1874, 'x'] },
      { id: 9, name: 'Caisse', type: 'cash', code: 'CSH', currency_id: false, default_account_id: [1858, 'x'] }];
    if (model === 'account.move.line') {
      const dom = args[0];
      if (dom.some((t) => t[0] === 'date' && t[1] === '>=')) return [];
      if (dom.some((t) => t[0] === 'account_id.account_type')) return [{ 'balance:sum': -300000 }];
      if (dom.some((t) => t[0] === 'date' && t[1] === '<=')) return [{ 'balance:sum': 500000 }];
      return [{ account_id: [1767, 'x'], 'balance:sum': 300000 }, { account_id: [1874, 'x'], 'balance:sum': 100000 }, { account_id: [1858, 'x'], 'balance:sum': 5000 }];
    }
    if (model === 'account.payment') return [
      { id: 1, payment_type: 'inbound', partner_type: 'customer', amount: 20000, partner_id: [1, 'CLIENT A'], journal_id: [10, 'ABC'], payment_method_line_id: [1, 'Traite (ABC)'], date: AUJ, traite_due_date: jour(10) },
      { id: 2, payment_type: 'inbound', partner_type: 'customer', amount: 9000, partner_id: [1, 'CLIENT A'], journal_id: [10, 'ABC'], payment_method_line_id: [1, 'Traite (ABC)'], date: AUJ, traite_due_date: jour(45) },
      { id: 3, payment_type: 'outbound', partner_type: 'supplier', amount: 15000, partner_id: [2, 'FOURN B'], journal_id: [10, 'ABC'], payment_method_line_id: [2, 'Traite (ABC)'], date: AUJ, traite_due_date: jour(20) },
      { id: 4, payment_type: 'outbound', partner_type: 'supplier', amount: 4000, partner_id: [2, 'FOURN B'], journal_id: [10, 'ABC'], payment_method_line_id: [3, 'Chèque (ABC)'], date: AUJ }];
    if (model === 'account.move') return [
      { id: 50, move_type: 'out_invoice', partner_id: [1, 'CLIENT A'], invoice_date: jour(-60), invoice_date_due: jour(-30), amount_residual: 12000, amount_residual_signed: 12000 },
      { id: 51, move_type: 'out_invoice', partner_id: [1, 'CLIENT A'], invoice_date: AUJ, invoice_date_due: jour(30), amount_residual: 8000, amount_residual_signed: 8000 },
      { id: 60, move_type: 'in_invoice', partner_id: [2, 'FOURN B'], invoice_date: AUJ, invoice_date_due: jour(5), amount_residual: 30000, amount_residual_signed: -30000 },
      { id: 61, move_type: 'in_invoice', partner_id: [2, 'FOURN B'], invoice_date: AUJ, invoice_date_due: jour(60), amount_residual: 50000, amount_residual_signed: -50000 },
      { id: 62, move_type: 'in_refund', partner_id: [2, 'FOURN B'], invoice_date: AUJ, invoice_date_due: AUJ, amount_residual: 1000, amount_residual_signed: 1000 }];
    if (model === 'res.currency.rate') return [];
    // Lectures « direction » (CA, marge, devis, stock)
    if (model === 'account.invoice.report' && args[0].some((t) => t[0] === 'move_type' && t[1] === 'in')) {
      const d = args[0].find((t) => t[0] === 'invoice_date' && t[1] === '>=')[2], f = args[0].find((t) => t[0] === 'invoice_date' && t[1] === '<=')[2];
      const l = []; let m = d.slice(0, 7);
      while (m <= f.slice(0, 7)) { l.push({ 'invoice_date:month': [m + '-01', m], 'price_subtotal:sum': 600000, 'price_margin:sum': 210000 }); const a = +m.slice(0, 4), n = +m.slice(5, 7); m = n === 12 ? (a + 1) + '-01' : a + '-' + String(n + 1).padStart(2, '0'); }
      return l;
    }
    if (model === 'account.invoice.report') return [{ product_id: [1, 'A'], __count: 3 }];
    if (model === 'sale.order') return [{ __count: 40, 'amount_untaxed:sum': 52000 }];
    if (model === 'stock.quant') return [{ product_id: [1, 'A'], value: 1000 }, { product_id: [2, 'B'], value: 250 }];
    throw new Error('modèle non simulé ' + model);
  } };
}


module.exports = { AUJ, jour, relais, odooFictif };
