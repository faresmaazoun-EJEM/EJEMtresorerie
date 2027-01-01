// Relevés d'odomètre reçus de l'appli Carburant : contrôles et seule écriture du relais, avec Google et Odoo simulés. Données inventées.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), vm = require('vm'), crypto = require('crypto');
const SECRET = crypto.randomUUID() + crypto.randomUUID();
const J = '2026-12-20';

function relais(extra) {
  const props = Object.assign({ ODOO_URL: 'https://odoo.test', ODOO_DB: 'db', ODOO_LOGIN: 'x', ODOO_KEY: 'CLE-SECRETE', TOKEN_SECRET: 'x', TRIGGER_OK: '1', TRIGGER_MOIS_OK: '1', KM_SECRET: SECRET, KM_ECRITURE: 'oui' }, extra);
  const vehicules = [{ id: 3, odometer_unit: 'kilometers' }, { id: 9, odometer_unit: 'miles' }], releves = [{ id: 50, vehicle_id: 3, date: '2026-12-01', value: 100000 }], ecrits = [];
  const vrai = (r, [k, op, x]) => op === '=' ? r[k] === x : op === '!=' ? r[k] !== x : op === 'in' ? x.includes(r[k]) : assert.fail(op);
  const ctx = { console: { log() {}, error() {} }, uid: 5,
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: (k) => { delete props[k]; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: {}, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
    Utilities: { DigestAlgorithm: {}, Charset: {}, computeDigest: (a, s) => [...crypto.createHash('sha256').update(s).digest()], formatDate: () => '2026-12-27' },
    UrlFetchApp: { fetch: (u, o) => {
      const p = JSON.parse(o.payload).params; let result;
      if (p.service === 'common') result = ctx.uid;
      else {
        const [, , , model, method, args, kw] = p.args;
        if (method === 'search_read') {
          result = (model === 'fleet.vehicle' ? vehicules : releves).filter((r) => args[0].every((d) => vrai(r, d)));
          if (kw.order === 'value desc') result.sort((a, b) => b.value - a.value);
          result = result.slice(0, kw.limit);
        } else {
          ecrits.push([model, method]);
          if (method === 'create') { result = 100 + releves.length; releves.push({ id: result, ...args[0] }); }
          if (method === 'write') { Object.assign(releves.find((r) => r.id === args[0][0]), args[1]); result = true; }
        }
      }
      return { getContentText: () => JSON.stringify({ result }) };
    } } };
  vm.createContext(ctx);
  ['Code.gs', 'Kilometrage.gs'].forEach((f) => vm.runInContext(fs.readFileSync(__dirname + '/../relais/' + f, 'utf8'), ctx));
  const appel = (q) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ action: 'kilometrage', secret: SECRET, ...q }) } }).t);
  return { ctx, props, releves, ecrits, appel, un: (r, q) => appel({ vehicules: [3, 9], releves: [{ vehicule: 3, date: J, ...r }], ...q }).releves[0] };
}

test('ajoute un relevé, renvoie son numéro et le km le plus haut, sans jamais montrer la clé', () => {
  const g = relais(), r = g.appel({ vehicules: [3], releves: [{ vehicule: 3, date: J, km: 100500 }] });
  assert.deepEqual(r, { ok: true, essai: false, releves: [{ ok: true, id: 101 }], odometres: { 3: 100500 } });
  assert.deepEqual(g.releves[1], { id: 101, vehicle_id: 3, value: 100500, date: J });
  assert.deepEqual(g.ecrits, [['fleet.vehicle.odometer', 'create']]);
});
test('même relevé renvoyé après une coupure : pas de doublon', () => {
  const g = relais(); g.un({ km: 100500 });
  assert.deepEqual(g.un({ km: 100500 }), { ok: true, id: 101, deja: true }); assert.equal(g.releves.length, 2);
});
test('corrige seulement un relevé créé par le relais, pour le même véhicule', () => {
  const g = relais(); g.un({ km: 100500 });
  assert.equal(g.un({ id: 101, km: 100400 }).ok, true); assert.equal(g.releves[1].value, 100400);
  assert.match(g.un({ id: 50, km: 100400 }).erreur, /non créé par l'appli/); assert.equal(g.releves[0].value, 100000);
});
test('plus de 2 000 km refusé ; rattrapage confirmé accepté jusqu\'à 20 000 km, puis corrigeable', () => {
  const g = relais();
  assert.match(g.un({ km: 102001 }).erreur, /limite 2000/); assert.match(g.un({ km: 120001, rattrapage: true }).erreur, /limite 20000/); assert.equal(g.ecrits.length, 0);
  assert.equal(g.un({ km: 110000, rattrapage: true }).id, 101); assert.equal(g.un({ id: 101, km: 110100 }).ok, true);
});
test('véhicule inconnu, en miles, km ou date invalides : refusés un par un, les autres passent', () => {
  const g = relais(), r = g.appel({ vehicules: [3, 9, 77], releves: [{ vehicule: 77, date: J, km: 5 }, { vehicule: 9, date: J, km: 5 }, { vehicule: 3, date: J, km: 'abc' }, { vehicule: 3, date: '2026-12-28', km: 100100 }, { vehicule: 3, date: J, km: 100200 }] });
  assert.deepEqual(r.releves.map((x) => x.ok), [false, false, false, false, true]); assert.equal(g.releves.length, 2);
});
test('essai, ou écriture non autorisée dans le relais : contrôles faits, rien écrit', () => {
  const g = relais(), q = { vehicules: [3], releves: [{ vehicule: 3, date: J, km: 101500 }, { vehicule: 3, date: J, km: 103000 }] };
  assert.deepEqual(g.appel({ ...q, essai: true }).releves.map((x) => x.ok), [true, true], 'le 2e relevé est comparé au 1er');
  g.ctx.couperEcritureKilometrage(); const r = g.appel(q);
  assert.equal(r.essai, true); assert.equal(g.ecrits.length, 0); assert.equal(g.releves.length, 1);
  assert.throws(() => g.ctx.kmEcrire_({}, 5, 'create', []), /non autorisée/);
});
test('le reste du relais demeure en lecture seule, et rien ne se supprime', () => {
  const g = relais();
  for (const m of ['create', 'write', 'unlink']) assert.throws(() => g.ctx.odoo_({}, 5, 'fleet.vehicle.odometer', m, []), /lecture seule/);
  assert.throws(() => g.ctx.kmEcrire_({}, 5, 'unlink', [[50]]), /interdite/);
});
test('secret : refusé s\'il est faux ou absent ; liaison une seule fois, dans les 15 minutes', () => {
  const g = relais(); assert.match(g.appel({ secret: 'faux' }).error, /refusé/);
  const n = relais({ KM_SECRET: '' }); assert.match(n.appel({ secret: '' }).error, /refusé/); assert.match(n.appel({ lier: SECRET }).error, /Liaison refusée/);
  n.ctx.relierKilometrage(); assert.equal(n.appel({ lier: SECRET }).ok, true); assert.match(n.appel({ lier: crypto.randomUUID() + crypto.randomUUID() }).error, /Liaison refusée/);
  assert.equal(n.un({ km: 100500 }).ok, true);
});
test('clé Odoo expirée : erreur claire', () => { const g = relais(); g.ctx.uid = false; assert.match(g.appel({ vehicules: [3] }).error, /Connexion Odoo refusée/); });
