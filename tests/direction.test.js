// Chiffres « direction » du relais Trésorerie (bande du tableau de bord, photo du 1er), avec Google et Odoo simulés : node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');
const generer = require('../outils/generer-calcul.js');

const { AUJ, jour, relais, odooFictif } = require('./google-simule.js');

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
