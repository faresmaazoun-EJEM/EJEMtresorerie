// Action « pilotage » du relais Trésorerie, avec Google et Odoo simulés : node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');
const generer = require('../outils/generer-calcul.js');

const AUJ = new Date().toISOString().slice(0, 10);
const jour = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

function relais(odoo, fichiers) {
  const props = { ODOO_URL: 'https://odoo.test', ODOO_DB: 'db', ODOO_LOGIN: 'fares', ODOO_KEY: 'CLE-ODOO-SECRETE', FOLDER_ID: 'D', TOKEN_SECRET: 'x', TRIGGER_OK: '1' };
  const appels = [];
  const fichier = (n) => ({ getName: () => n, getBlob: () => ({ getDataAsString: () => fichiers[n] }), setContent: (c) => { fichiers[n] = c; }, setTrashed() {} });
  const iter = (l) => { let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; };
  const dossier = { getId: () => 'D', getFilesByName: (n) => iter(n in fichiers ? [fichier(n)] : []), getFiles: () => iter(Object.keys(fichiers).map(fichier)),
    createFile: (n, c) => { fichiers[n] = c; } };
  const ctx = {
    console, JSON, Math, Date, String, Number, Object, Array, Error, Float64Array, isFinite, parseFloat, parseInt, Infinity,
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    DriveApp: { getFolderById: () => dossier, createFolder: () => dossier },
    ScriptApp: { getProjectTriggers: () => [] },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
    Utilities: { formatDate: (d) => d.toISOString().slice(0, 10), getUuid: () => crypto.randomUUID() },
    UrlFetchApp: { fetch: (u, o) => {
      const p = JSON.parse(o.payload).params; let result, error;
      try {
        if (p.service === 'common') result = odoo.uid;
        else { const [, , key, model, method, args] = p.args; appels.push([model, method, key]); result = odoo.lire(model, method, args); }
      } catch (e) { error = { message: e.message }; }
      return { getContentText: () => JSON.stringify(error ? { error } : { result }) };
    } }
  };
  vm.createContext(ctx);
  ['Code.gs', 'Calcul.gs', 'Pilotage.gs'].forEach((f) => vm.runInContext(fs.readFileSync(__dirname + '/../relais/' + f, 'utf8'), ctx));
  ctx.appel = (q) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(q) } }).t);
  Object.assign(ctx, { props, appels, fichiers });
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
    // Lectures pour Pilotage (CA, marge, devis, stock)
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

test('Calcul.gs est la copie exacte du calcul de app.js', () => {
  assert.equal(fs.readFileSync(__dirname + '/../relais/Calcul.gs', 'utf8'), generer(), 'lancer : node outils/generer-calcul.js');
});

test('pilotage : secret obligatoire, avant même le code de la page', () => {
  const g = relais(odooFictif(), {});
  assert.match(g.appel({ action: 'pilotage', secret: 'x' }).error, /Pilotage refusé/);
  g.props.PILOTAGE_SECRET = 'S';
  assert.match(g.appel({ action: 'pilotage', secret: 'faux' }).error, /Pilotage refusé/);
  assert.equal(g.appels.length, 0, 'Odoo pas lu');
});

test('pilotage : chiffres du tableau de bord, lecture seule, clé jamais renvoyée', () => {
  const g = relais(odooFictif(), { 'parametres.json': JSON.stringify({ matelasJours: 20 }) });
  g.props.PILOTAGE_SECRET = 'S';
  const r = g.appel({ action: 'pilotage', secret: 'S' });
  assert.ok(r.ok, r.error);
  const k = r.kpi;
  assert.equal(k.dispo, 405000);
  assert.equal(k.matelasJours, 20, 'paramètres enregistrés de l\'appli utilisés');
  assert.equal(k.dettes, 30000 + 50000 - 1000 + 15000 + 4000);
  assert.equal(k.creances, 12000);
  assert.equal(k.trc, 20000, 'traite à 45 jours exclue');
  assert.equal(k.tfo, 15000);
  assert.equal(k.ffo, 30000, 'facture à 60 jours exclue');
  assert.ok(k.matelas > 0 && k.jours > 0 && k.pb <= 405000 && /^\d{4}-\d{2}-\d{2}$/.test(k.pbDate));
  assert.ok(g.appels.every(([, m]) => ['search_read', 'search_count', 'formatted_read_group'].includes(m)), 'lecture seule');
  assert.ok(!JSON.stringify(r).includes('CLE-ODOO-SECRETE'));
});

test('pilotage : test de la clé', () => {
  const o = odooFictif(), g = relais(o, {}); g.props.PILOTAGE_SECRET = 'S';
  const t = g.appel({ action: 'pilotage', secret: 'S', test: true });
  assert.deepEqual([t.ok, t.cle.ok], [true, true]); assert.equal(t.kpi, undefined);
  o.uid = false;
  assert.match(g.appel({ action: 'pilotage', secret: 'S', test: true }).cle.texte, /refuse/);
  assert.ok(!JSON.stringify(t).includes('CLE-ODOO-SECRETE'));
});

test('pilotage : lectures Odoo pour Pilotage (commercial, CA/marge, historique), lecture seule', () => {
  const g = relais(odooFictif(), {}); g.props.PILOTAGE_SECRET = 'S';
  const r = g.appel({ action: 'pilotage', secret: 'S', commercial: true });
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.commercial.erreurs, []);
  assert.deepEqual(r.commercial.valeurs, { ca: 600000, mg: 35, dv: 40, dvMontant: 52000, vs: 1250, sd: 250 });
  assert.ok(r.kpi.dispo > 0, 'les chiffres trésorerie restent là');
  assert.equal(g.appel({ action: 'pilotage', secret: 'S' }).commercial, undefined, 'commercial seulement sur demande');
  const c = g.appel({ action: 'pilotage', secret: 'S', odoo: 'camarge', debut: '2026-11-01', fin: '2026-11-30' });
  assert.deepEqual(c.camarge, { '2026-11': { ca: 600000, marge: 210000 } });
  const h = g.appel({ action: 'pilotage', secret: 'S', odoo: 'historique', liste: ['2026-11', '2026-10'] });
  assert.deepEqual(h.historique, { '2026-11': { ca: 600000, mg: 35, net: 200000 }, '2026-10': { ca: 600000, mg: 35, net: 200000 } });
  assert.match(g.appel({ action: 'pilotage', secret: 'S', odoo: 'historique', liste: ['x'] }).error, /Mois invalides/);
  assert.match(g.appel({ action: 'pilotage', secret: 'S', odoo: 'camarge', debut: '1=1' }).error, /Dates invalides/);
  assert.match(g.appel({ action: 'pilotage', secret: 'faux', odoo: 'historique', liste: ['2026-11'] }).error, /Pilotage refusé/);
  assert.ok(g.appels.every(([, m]) => ['search_read', 'search_count', 'formatted_read_group'].includes(m)), 'lecture seule');
  assert.ok(!JSON.stringify([r, c, h]).includes('CLE-ODOO-SECRETE'));
});
