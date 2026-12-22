// Chiffres « direction » du relais Trésorerie (bande du tableau de bord, photo du 1er), avec Google et Odoo simulés : node --test tests/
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
  const appels = [], declencheurs = [];
  const fichier = (n) => ({ getName: () => n, getBlob: () => ({ getDataAsString: () => fichiers[n] }), setContent: (c) => { fichiers[n] = c; }, setTrashed() {} });
  const iter = (l) => { let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; };
  const dossier = { getId: () => 'D', getFilesByName: (n) => iter(n in fichiers ? [fichier(n)] : []), getFiles: () => iter(Object.keys(fichiers).map(fichier)),
    createFile: (n, c) => { fichiers[n] = c; } };
  const brouillons = {};
  const ctx = {
    Session: { getEffectiveUser: () => ({ getEmail: () => 'moi@test' }) },
    GmailApp: { getDraft: (id) => { if (!brouillons[id]) throw new Error('absent'); return { update: (a, s, c) => { brouillons[id] = { a, s, c }; } }; },
      createDraft: (a, s, c) => { const id = 'r' + (Object.keys(brouillons).length + 1); brouillons[id] = { a, s, c }; return { getId: () => id }; } },
    console, JSON, Math, Date, String, Number, Object, Array, Error, Float64Array, isFinite, parseFloat, parseInt, Infinity,
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: (k) => { delete props[k]; } }) },
    DriveApp: { getFolderById: () => dossier, createFolder: () => dossier },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: (f) => { const t = { f }; const b = { timeBased: () => b, onMonthDay: (j) => { t.jour = j; return b; }, atHour: (h) => { t.heure = h; return b; },
      inTimezone: (z) => { t.tz = z; return b; }, onWeekDay: () => b, everyHours: () => b, create: () => { declencheurs.push(t); return t; } }; return b; }, WeekDay: { MONDAY: 1 } },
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
  ['Code.gs', 'Calcul.gs', 'Direction.gs', 'Widget.gs'].forEach((f) => vm.runInContext(fs.readFileSync(__dirname + '/../relais/' + f, 'utf8'), ctx));
  ctx.appel = (q) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(q) } }).t);
  Object.assign(ctx, { props, appels, fichiers, declencheurs, brouillons });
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

test('Calcul.gs est la copie exacte du calcul de app.js', () => {
  assert.equal(fs.readFileSync(__dirname + '/../relais/Calcul.gs', 'utf8'), generer(), 'lancer : node outils/generer-calcul.js');
});

const LECTURE = ['search_read', 'search_count', 'formatted_read_group'];

test('l\'action « pilotage » n\'existe plus, son secret est effacé, la photo du 1er est programmée', () => {
  const g = relais(odooFictif(), {});
  g.props.PILOTAGE_SECRET = 'S';
  const r = g.appel({ action: 'pilotage', secret: 'S' });
  assert.ok(!r.ok);
  assert.equal(g.appels.length, 0, 'Odoo pas lu');
  assert.equal(g.props.PILOTAGE_SECRET, undefined);
  assert.deepEqual(g.declencheurs.map((t) => [t.f, t.jour, t.heure, t.tz]), [['photoDuMois', 1, 6, 'Africa/Tunis']]);
  g.appel({ action: 'pilotage' });
  assert.equal(g.declencheurs.length, 1, 'programmée une seule fois');
});

test('Actualiser lit aussi les 5 chiffres commerciaux et le mois dernier, en lecture seule', () => {
  const g = relais(odooFictif(), {});
  const raw = g.refresh_().raw, D = raw.direction;
  assert.deepEqual(D.erreurs, []);
  assert.deepEqual(D.valeurs, { ca: 600000, mg: 35, dv: 40, dvMontant: 52000, vs: 1250, sd: 250 });
  assert.equal(D.mois, AUJ.slice(0, 7));
  assert.deepEqual(D.prec, { ca: 600000, mg: 35, net: 200000, netApprox: true }, 'sans photo : trésorerie − dettes relue dans la comptabilité');
  assert.ok(raw.journals.length && raw.payments.length, 'la trésorerie reste lue');
  assert.ok(g.appels.every(([, m]) => LECTURE.includes(m)), 'lecture seule');
  assert.ok(!JSON.stringify(raw).includes('CLE-ODOO-SECRETE'));
});

test('une panne Odoo sur les chiffres commerciaux n\'empêche pas la trésorerie', () => {
  const o = odooFictif(), lire = o.lire;
  o.lire = (model, method, args) => { if (model === 'sale.order' || model === 'stock.quant') throw new Error('accès refusé'); return lire(model, method, args); };
  const raw = relais(o, {}).refresh_().raw;
  assert.equal(raw.direction.valeurs.ca, 600000);
  assert.equal(raw.direction.valeurs.dv, undefined);
  assert.deepEqual(raw.direction.erreurs, ['Devis : Odoo : accès refusé', 'Stock : Odoo : accès refusé']);
  assert.ok(raw.payments.length);
});

test('photo du 1er : les 7 chiffres du mois écoulé, puis relue comme point de comparaison', () => {
  const fichiers = { 'parametres.json': JSON.stringify({ matelasJours: 20 }) };
  const g = relais(odooFictif(), fichiers);
  g.photoDuMois();
  const nom = Object.keys(fichiers).find((n) => /^mois-\d{4}-\d{2}\.json$/.test(n));
  assert.ok(nom, 'fichier mois-AAAA-MM.json écrit');
  const ph = JSON.parse(fichiers[nom]);
  // trésorerie 405 000 − dettes (factures 30 000 + 50 000 − avoir 1 000 + paiements sortants 15 000 + 4 000)
  assert.equal(ph.net, 405000 - 98000);
  assert.equal(ph.str, 20000 - 15000, 'traite client à 45 jours exclue');
  assert.deepEqual([ph.ca, ph.mg, ph.dv, ph.dvMontant, ph.vs, ph.sd], [600000, 35, 40, 52000, 1250, 250]);
  // Le mois suivant (simulé : la photo porte le nom du mois dernier) elle sert de comparaison
  const m = AUJ.slice(0, 7), a = +m.slice(0, 4), n = +m.slice(5, 7) - 1, pm = n ? a + '-' + String(n).padStart(2, '0') : (a - 1) + '-12';
  fichiers['mois-' + pm + '.json'] = fichiers[nom];
  const D = g.refresh_().raw.direction;
  assert.equal(D.prec.net, 307000); assert.equal(D.prec.str, 5000); assert.equal(D.prec.vs, 1250);
  assert.equal(D.prec.netApprox, undefined);
  assert.ok(g.appels.every(([, mm]) => LECTURE.includes(mm)), 'lecture seule');
});

test('la page et le relais calculent pareil « trésorerie − dettes » et « traites 30 j »', () => {
  const g = relais(odooFictif(), {});
  const raw = g.refresh_().raw, R = g.CALCUL_.compute(raw, g.CALCUL_.merge(g.CALCUL_.DEFAULTS, null), { noAge: true });
  assert.deepEqual(JSON.parse(JSON.stringify(g.CALCUL_.direction(raw, R))), { net: 307000, str: 5000 });
});

test('Actualiser écrit le résumé du widget iPhone : petit, sans secret, mêmes chiffres que la page', () => {
  const g = relais(odooFictif(), {});
  const raw = g.refresh_().raw;
  g.refresh_(); // la 2e lecture met à jour le même brouillon
  assert.equal(Object.keys(g.brouillons).length, 1);
  const b = g.brouillons.r1;
  assert.equal(b.a, ''); assert.equal(b.s, 'EJEM Trésorerie – widget');
  assert.ok(b.c.startsWith('EJEMW1 {'));
  const w = JSON.parse(b.c.slice(7));
  const R = g.CALCUL_.compute(raw, g.CALCUL_.merge(g.CALCUL_.DEFAULTS, null), { noAge: true }), d = g.CALCUL_.direction(raw, R);
  assert.ok(w.at >= raw.readAt);
  assert.equal(w.solde, Math.round(R.totalStart));
  assert.equal(w.abc, 300000); assert.equal(w.att, 100000);
  assert.equal(w.pb, Math.round(R.pbP.v)); assert.equal(w.pbDate, R.pbP.d);
  assert.equal(w.jours, Math.round(R.jours));
  assert.equal(w.dir.ca, 600000); assert.equal(w.dir.mg, 35); assert.equal(w.dir.net, d.net); assert.equal(w.dir.str, d.str);
  assert.ok(w.alertes.every((t) => !/[<>]/.test(t)), 'alertes sans HTML');
  if (process.env.MONTRER) console.log(JSON.stringify(w));
  assert.ok(JSON.stringify(w).length < 4000);
  assert.ok(!JSON.stringify(w).includes('CLE-ODOO-SECRETE'));
});

test('une panne du résumé widget n\'empêche pas l\'actualisation', () => {
  const g = relais(odooFictif(), {});
  g.resumeWidget_ = () => { throw new Error('panne'); };
  assert.ok(g.refresh_().ok);
});

test('autoriserWidget (lancé une fois dans l\'éditeur) crée le brouillon depuis la dernière lecture', () => {
  const fichiers = {}, g = relais(odooFictif(), fichiers);
  g.refresh_();
  delete g.props.WIDGET_DRAFT_ID; for (const k in g.brouillons) delete g.brouillons[k];
  assert.match(g.autoriserWidget(), /Brouillon/);
  assert.equal(Object.keys(g.brouillons).length, 1);
  assert.throws(() => relais(odooFictif(), {}).autoriserWidget(), /Actualiser/);
});

test('Actualiser lit la part non lettrée des paiements : la facture déjà payée ne compte plus deux fois', () => {
  const o = odooFictif(), lire = o.lire;
  o.lire = (model, method, args) => model === 'account.move.line' && args[0].some((t) => t[0] === 'payment_id')
    ? [{ payment_id: [4, 'P4'], partner_id: [2, 'FOURN B'], amount_residual: 4000, amount_residual_currency: 4000 }] : lire(model, method, args);
  const g = relais(o, {}), raw = g.refresh_().raw;
  assert.deepEqual(raw.payments.map((p) => p.libre), [0, 0, 0, 4000]);
  const R = g.CALCUL_.compute(raw, g.CALCUL_.merge(g.CALCUL_.DEFAULTS, null), { noAge: true });
  assert.deepEqual(Array.from(R.payPlan, (x) => x.amt), [26000, 50000]);
  assert.equal(g.CALCUL_.direction(raw, R).net, 311000, '4 000 de dettes comptées une seule fois');
  assert.ok(g.appels.every(([, m]) => LECTURE.includes(m)), 'lecture seule');
});
