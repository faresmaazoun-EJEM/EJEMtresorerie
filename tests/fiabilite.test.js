// Codes d'accès, alertes par mail, copie des paramètres, lecture groupée d'Odoo. Données fictives. node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const { AUJ, jour, relais, odooFictif } = require('./google-simule.js');
const PARAMS = { accounts: [{ key: 'abc' }], marque: 1 };
const entrer = (r) => { r.setCode_('bon-code'); return r.appel({ action: 'login', code: 'bon-code' }).token; };

test('sans code défini, personne n\'entre', () => {
  const r = relais(odooFictif(), {});
  for (const code of ['', 'x']) { const x = r.appel({ action: 'login', code }); assert.equal(x.ok, false); assert.equal(x.token, undefined); }
});

test('5 codes faux : blocage même avec le bon code, un seul mail', () => {
  const r = relais(odooFictif(), {}); entrer(r);
  for (let i = 0; i < 5; i++) assert.equal(r.appel({ action: 'login', code: 'faux' }).ok, false);
  assert.match(r.appel({ action: 'login', code: 'bon-code' }).error, /bloqué/);
  assert.equal(r.mails.length, 1); assert.match(r.mails[0].s, /5 codes faux/); assert.equal(r.mails[0].a, 'proprietaire@test');
  assert.equal(r.verrou(), 0, 'verrou rendu');
});

test('lecture groupée : mêmes données qu\'une par une, une seule demande isolée (la connexion)', () => {
  const a = relais(odooFictif(), {}), b = relais(odooFictif(), {}); b.lotEnPanne = true;
  const ra = a.refresh_().raw, rb = b.refresh_().raw; delete ra.readAt; delete rb.readAt;
  assert.deepEqual(JSON.parse(JSON.stringify(ra)), JSON.parse(JSON.stringify(rb)));
  assert.equal(ra.direction.erreurs.length, 0);
  // connexion, puis soldes du mois dernier (sans photo du mois : 3 lectures)
  assert.equal(a.reseau.seuls, 1 + 3); assert.ok(a.reseau.lots <= 4, 'lots : ' + a.reseau.lots);
  assert.ok(b.reseau.seuls > 15);
  const c = relais(odooFictif(), { ['mois-' + a.dirMoisPrec_(AUJ.slice(0, 7)) + '.json']: '{"date":"x"}' }); c.refresh_();
  assert.equal(c.reseau.seuls, 1);
  assert.ok(a.appels.every((x) => ['search_read', 'search_count', 'formatted_read_group'].includes(x[1])), 'lecture seule');
});

test('stock de plus d\'une page : tout est compté', () => {
  const o = odooFictif(), base = o.lire, n = 1203;
  o.lire = (m, me, a, k) => m === 'stock.quant' ? Array.from({ length: Math.max(0, Math.min(500, n - k.offset)) }, () => ({ product_id: [1, 'A'], value: 2 })) : base(m, me, a, k);
  const r = relais(o, {});
  assert.equal(r.refresh_().raw.direction.valeurs.vs, 2 * n);
});

test('une demande ratée dans le lot est relue seule ; une vraie panne remonte et part par mail sans donnée', () => {
  const o = odooFictif(), base = o.lire; let rate = 1;
  o.lire = (m, me, a, k) => { if (m === 'account.move' && rate-- > 0) throw new Error('occupé'); return base(m, me, a, k); };
  assert.equal(relais(o, {}).refresh_().raw.invoices.length, 5);
  const p = odooFictif(), r = relais(p, {}), jeton = entrer(r); p.brut = '<html>502</html>';
  for (let i = 0; i < 2; i++) assert.match(r.appel({ action: 'refresh', token: jeton }).error, /Odoo ne répond pas correctement \(502\)/);
  assert.equal(r.mails.length, 1, 'un mail par sujet toutes les 6 h'); assert.ok(!/html|CLE-ODOO/.test(r.mails[0].c));
});

test('clé refusée : le mail dit quoi faire ; session expirée ou demande illisible : pas de mail', () => {
  const o = odooFictif(), r = relais(o, {}), jeton = entrer(r); o.uid = false;
  r.appel({ action: 'refresh', token: jeton }); assert.match(r.mails[0].c, /ODOO_KEY/);
  const s = relais(odooFictif(), {});
  assert.equal(s.appel({ action: 'data', token: 'a.b.c' }).auth, true);
  assert.equal(JSON.parse(s.doPost({ postData: { contents: '{' } }).t).ok, false);
  assert.equal(JSON.parse(s.doPost({ postData: { contents: 'null' } }).t).ok, false);
  assert.equal(s.mails.length, 0);
});

test('photo du lundi en panne : mail, et l\'erreur reste dans le journal Google', () => {
  const o = odooFictif(), r = relais(o, {}); o.brut = 'x';
  assert.throws(() => r.photoDuLundi(), /Odoo/); assert.match(r.mails[0].s, /photo du lundi/);
  r.mails.length = 0; r.mailEnPanne = true; r.cache = {}; assert.throws(() => r.photoDuMois(), /Odoo/, 'mail en panne : la vraie erreur reste');
});

test('paramètres : copie de la veille avant le premier enregistrement du jour, refus d\'un envoi vide', () => {
  const r = relais(odooFictif(), { 'parametres.json': '{"accounts":[1],"marque":"avant"}' }), token = entrer(r);
  assert.equal(r.appel({ action: 'saveParams', token, params: {} }).ok, false);
  assert.match(r.fichiers['parametres.json'], /avant/);
  for (const marque of [1, 2]) assert.equal(r.appel({ action: 'saveParams', token, params: { ...PARAMS, marque } }).ok, true);
  assert.deepEqual(Object.keys(r.sous.SCopies), ['parametres-' + AUJ + '.json']);
  assert.match(r.sous.SCopies['parametres-' + AUJ + '.json'], /avant/); assert.match(r.fichiers['parametres.json'], /"marque":2/);
  assert.equal(r.verrou(), 0);
});

test('copies gardées : 14 jours, puis une par mois pendant un an', () => {
  const r = relais(odooFictif(), {}), l = ['2025-12-01', '2026-03-02', '2026-03-20', '2027-01-05', '2027-01-20', '2027-02-10'];
  assert.deepEqual(Array.from(r.copiesAJeter_(l, '2027-02-12')), ['2025-12-01', '2026-03-20', '2027-01-20']);
});

test('fin de la clé Odoo : un mail 30 jours avant, un autre 7 jours avant, rien sans date', () => {
  const r = relais(odooFictif(), {}); r.rappelCle_(AUJ); assert.equal(r.mails.length, 0);
  r.props.ODOO_CLE_EXPIRE = jour(40); r.rappelCle_(AUJ); assert.equal(r.mails.length, 0);
  r.props.ODOO_CLE_EXPIRE = jour(20); r.rappelCle_(AUJ); r.rappelCle_(AUJ); assert.equal(r.mails.length, 1);
  for (const k in r.cache) delete r.cache[k];
  r.rappelCle_(jour(1)); assert.equal(r.mails.length, 1);
  r.rappelCle_(jour(15)); assert.equal(r.mails.length, 2);
});
