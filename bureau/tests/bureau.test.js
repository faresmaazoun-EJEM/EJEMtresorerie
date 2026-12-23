// Bureau animé : règles, relais contact@ et action « bureau » du relais Trésorerie, avec Google et Odoo simulés. Données inventées.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), vm = require('vm'), crypto = require('crypto'), path = require('path');
const lis = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
const SECRET = 'secret-partage-de-test-0123456789abcdef';
const octets = (b) => [...b].map((x) => (x > 127 ? x - 256 : x));

function google(props) {
  const cache = {};
  return { console: { log() {}, warn() {}, error() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = v; }, setProperties: (o) => Object.assign(props, o), deleteProperty: (k) => { delete props[k]; } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] || null, put: (k, v) => { cache[k] = v; }, remove: (k) => { delete cache[k]; }, getAll: (l) => Object.fromEntries(l.filter((k) => cache[k]).map((k) => [k, cache[k]])), putAll: (o) => Object.assign(cache, o) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, ScriptApp: { getOAuthToken: () => 'J', getProjectTriggers: () => [] },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
    Utilities: { sleep() {}, getUuid: () => crypto.randomUUID(), DigestAlgorithm: {}, Charset: {}, computeDigest: (a, s) => octets(crypto.createHash('sha256').update(s).digest()), computeHmacSha256Signature: (s, k) => octets(crypto.createHmac('sha256', k).update(s).digest()),
      base64DecodeWebSafe: (s) => Buffer.from(s, 'base64url'), newBlob: (x) => ({ getDataAsString: () => Buffer.from(x).toString('utf8'), getBytes: () => Buffer.from(x) }),
      formatDate: (d, tz, f) => { const s = new Date(+d + (tz === 'UTC' ? 0 : 3600000)).toISOString(); return f.length > 10 ? s.slice(0, 19).replace('T', ' ') : s.slice(0, 10); } } };
}
const poste = (c, q) => JSON.parse(c.doPost({ postData: { contents: JSON.stringify(q) } }).t);

/* ---------- Règles ---------- */
const L = {}; vm.createContext(L); vm.runInContext(lis('../relais/Logique.gs') + lis('../relais/Reglage.exemple.gs'), L);
const R = L.REGLAGE, T = (s) => Date.parse(s);
const SIG = '\n\nALICE\n\nSiège : +216 00 000 000\n';
const mail = (id, t, de, a, sujet, corps) => ({ id, t: T(t), de, a, sujet, corps });
const PROG = mail('p1', '2026-12-22T07:57:00Z', 'ventes@exemple.tn', 'chauffeur@exemple.tn', 'PROGRAMME 22/12/2026 CITROEN BRUNO',
  'Bonjour,\n\n   1. LIVRAISON CM PORTVILLE\n   2. LIVRAISON RIVE BLEUE + *REGLEMENT*\n   3. LIVRAISON PALMIERS ==> TRANSPORT ==> A LA CHARGE DU\n   CLIENT\n   4. *REGLEMENT* OLIVIER\n   5. TRANSFERT LAC\n\nSlts' + SIG);
const dech = (id, t, fa, corps, a = 'decharge@exemple.tn') => mail(id, t, 'chauffeur@exemple.tn', a, fa, corps + '\nMODE DE RÈGLEMENT ESPÈCES\n\nBRUNO\nMobile :+216 *00*');
const fac = (n, p, l, d, x) => ({ n, t: 'f', p, l, d, c: d + ' 08:00:00', u: 101, ...x });
const FACT = [fac('FA-10001', 'HYPER SA', 'HYPER SA, H.S CM PORT VILE', '2026-12-22'), fac('FA-10002', 'RIVE BLEUE', '', '2026-12-22'), fac('FA-10003', 'STE PALMIERS', '', '2026-12-22'), fac('FA-09001', 'AUTRE CLIENT', '', '2026-11-02')];
const bat = (mails, now, o = {}, vus = {}) => L.construire_(mails.map((m) => L.lireMail_(m, R)).filter(Boolean), o === null ? null : { factures: FACT, ...o }, R, vus, T(now));
const net = (x) => JSON.parse(JSON.stringify(x));

test('noms de clients : fautes, coupures, initiales ; clients différents séparés', () => {
  for (const [a, b] of [['CM BOUVAL', 'H.S CM BOU VEL'], ['RIVE BLUE', 'RIVE BLEU'], ['GFB', 'STE GENERAL FOOD AND BEVERAGE'], ['CARREFOUR MARSA', 'CM LA MARSA']]) assert.ok(L.ressemble_(a, b) >= 0.6, a + ' / ' + b);
  for (const [a, b] of [['HYP SUD', 'HYP NORD'], ['DAR SOLEIL', 'AGRIPLUS'], ['CM MARSA', 'CM SFAX']]) assert.ok(L.ressemble_(a, b) < 0.6, a + ' / ' + b);
});
test('programme : lignes recollées, réponse citée ignorée, dernière version retenue', () => {
  const p = L.lireMail_(PROG, R); assert.equal(p.q, 'Alice'); assert.equal(p.ch, 'Bruno'); assert.equal(p.cam, 'Jumper'); assert.equal(p.ar.length, 5); assert.match(p.ar[2].t, /Client$/);
  const re = mail('p2', '2026-12-22T08:30:00Z', 'ventes@exemple.tn', 'chauffeur@exemple.tn', 'Re: PROGRAMME 22/12/2026 CITROEN BRUNO', 'Bonjour,\n   1. LIVRAISON RIVE BLEUE\nSlts' + SIG + '\nLe mar. 22 déc. 2026 à 08:57, VENTES <ventes@exemple.tn> a écrit :\n> 1. LIVRAISON CM PORTVILLE');
  assert.equal(bat([PROG, re], '2026-12-22T09:00:00Z').jours['2026-12-22'].cam.Jumper.ar.length, 1);
});
test('arrêts : en attente avant 17 h 30, puis reçu ou manquant ; un règlement n’est jamais une alerte', () => {
  const m = [PROG, dech('d2', '2026-12-22T13:00:00Z', 'FA-10002', 'FACTURE RIVE BLUE'), dech('d3', '2026-12-22T13:05:00Z', 'FA-10003', 'FACTURE PALMIERS')];
  assert.deepEqual(net(bat(m, '2026-12-22T14:00:00Z').jours['2026-12-22'].cam.Jumper.ar.map((a) => a.e)), ['attente', 'recu', 'recu', 'sans', 'attente']);
  const soir = bat(m, '2026-12-22T17:00:00Z').jours['2026-12-22'];
  assert.deepEqual(net(soir.cam.Jumper.ar.map((a) => a.e)), ['manque', 'recu', 'recu', 'sans', 'sans']);
  const al = soir.al.filter((x) => x.n); assert.equal(al.length, 1); assert.match(al[0].t, /CM Portville \(FA-10001\)/);
  const lendemain = bat(m, '2026-12-23T08:00:00Z').jours['2026-12-23'].al; assert.ok(lendemain.some((x) => x.k === al[0].k), 'même alerte le lendemain');
  assert.equal(bat(m, '2026-12-23T08:00:00Z', {}, { [al[0].k]: 1 }).jours['2026-12-23'].al.filter((x) => x.n).length, 0, '« Vu » ne revient pas');
  const tard = bat(m.concat(dech('d1', '2026-12-23T07:30:00Z', 'FA-10001', 'FACTURE CM PORT VILLE')), '2026-12-23T08:00:00Z');
  assert.match(tard.jours['2026-12-22'].cam.Jumper.ar[0].d, /le 23\/12/); assert.equal(tard.jours['2026-12-23'].al.length, 0);
});
test('décharge sous le numéro d’un autre client, ou envoyée à une autre adresse', () => {
  const r = bat([dech('x', '2026-12-22T15:00:00Z', 'FA-09001', 'FACTURE PALMIERS')], '2026-12-22T16:00:00Z').jours['2026-12-22'];
  assert.match(r.al[0].t, /FA-09001, qui est une facture de Autre Client.*FA-10003/);
  const h = [dech('h', '2026-12-22T15:00:00Z', 'FA-10003', 'FACTURE PALMIERS', 'ventes@exemple.tn')];
  assert.match(bat(h, '2026-12-22T16:00:00Z').jours['2026-12-22'].al[0].t, /autre adresse/);
  assert.equal(bat(h, '2026-12-22T16:00:00Z', { factures: FACT.map((f) => ({ ...f, pj: 1 })) }).jours['2026-12-22'].al.length, 0, 'déjà rangée dans Odoo');
});
test('congés, contrat échu, essais ignorés, panne Odoo signalée sans fausse alerte', () => {
  const r = bat([mail('t', '2026-12-22T09:00:00Z', 'chauffeur@exemple.tn', 'ventes@exemple.tn', 'TEST envoi', 'BRUNO')], '2026-12-22T10:00:00Z', { conges: [{ e: 1, du: '2026-12-22', au: '2026-12-24' }], contrats: [{ e: 2, fin: '2026-12-20' }] });
  assert.deepEqual(net(r.jours['2026-12-22'].conges), [['Alice', '2026-12-24']]); assert.match(r.jours['2026-12-22'].al[0].t, /contrat de Bruno est échu/); assert.ok(!r.jours['2026-12-22'].fil.some((x) => /TEST/.test(x[1])));
  const p = bat([dech('x', '2026-12-22T15:00:00Z', 'FA-09001', 'FACTURE PALMIERS')], '2026-12-22T16:00:00Z', null); assert.equal(p.erreurs.length, 1); assert.equal(p.jours['2026-12-22'].al.length, 0);
  assert.equal(L.ouvrePrec_('2026-12-21'), '2026-12-19'); assert.ok(!JSON.stringify(r.gens).includes('@'), 'aucune adresse envoyée à la page');
});

/* ---------- Relais contact@ ---------- */
function relais(odooOk = true) {
  const props = { CODE: 'mon-code', ODOO_RELAIS: 'https://odoo.test/exec', BUREAU_SECRET: SECRET }, appels = { mails: 0, odoo: [] }, J = new Date(Date.now() - 60000);
  const g = google(props), brut = { id: 'm1', internalDate: String(+J), payload: { mimeType: 'multipart/mixed', headers: [{ name: 'From', value: 'Bruno <chauffeur@exemple.tn>' }, { name: 'To', value: 'decharge@exemple.tn' }, { name: 'Subject', value: 'FA-10002' }], parts: [{ mimeType: 'text/plain', body: { data: Buffer.from('FACTURE RIVE BLEUÉ\n\nBRUNO').toString('base64url') } }] } };
  g.Gmail = { Users: { Messages: { list: () => ({ messages: [{ id: 'm1' }] }) } } };
  g.UrlFetchApp = { fetchAll: (l) => l.map((r) => { assert.match(r.url, /^https:\/\/gmail\.googleapis\.com\//); appels.mails++; return { getResponseCode: () => 200, getContentText: () => JSON.stringify(brut) }; }),
    fetch: (u, o) => { appels.odoo.push(JSON.parse(o.payload)); return { getContentText: () => JSON.stringify(odooOk ? { ok: true, factures: [] } : { ok: false, error: 'panne' }) }; } };
  vm.createContext(g); vm.runInContext(['Code.gs', 'Logique.gs', 'Reglage.exemple.gs'].map((f) => lis('../relais/' + f)).join('\n'), g);
  return Object.assign(g, { props, appels });
}
test('accès : code haché puis effacé, jeton exigé, blocage après 5 erreurs, nouveau code = anciens jetons refusés', () => {
  const g = relais(); assert.equal(poste(g, { action: 'page' }).auth, true);
  const j = poste(g, { action: 'login', code: 'mon-code' }).jeton; assert.ok(j); assert.ok(!('CODE' in g.props)); assert.ok(!JSON.stringify(g.props).includes('mon-code'));
  assert.equal(poste(g, { action: 'page', jeton: j }).ok, true); assert.equal(poste(g, { action: 'page', jeton: j.replace(/.$/, (c) => (c === '0' ? '1' : '0')) }).auth, true);
  g.props.CODE = 'autre-code'; assert.equal(poste(g, { action: 'login', code: 'autre-code' }).ok, true); assert.equal(poste(g, { action: 'page', jeton: j }).auth, true);
  for (let i = 0; i < 5; i++) poste(g, { action: 'login', code: 'faux' + i }); assert.match(poste(g, { action: 'login', code: 'autre-code' }).error, /bloqué/);
  const vide = relais(); delete vide.props.CODE; assert.equal(poste(vide, { action: 'login', code: '' }).ok, false, 'sans code défini, porte fermée');
});
test('page : mail relu une seule fois, « Vu » gardé, factures citées demandées à Odoo, panne visible', () => {
  const g = relais(), j = poste(g, { action: 'login', code: 'mon-code' }).jeton, r = poste(g, { action: 'page', jeton: j });
  assert.equal(r.jours[r.auj].dech.length, 1); assert.deepEqual(g.appels.odoo[0].factures, ['FA-10002']); assert.ok(!JSON.stringify(r).includes(SECRET));
  assert.equal(poste(g, { action: 'vu', cle: 'abc1', jeton: j }).ok, true); poste(g, { action: 'page', jeton: j }); assert.equal(g.appels.mails, 1); assert.equal(g.appels.odoo.length, 2); assert.ok(JSON.parse(g.props.VUS).abc1);
  assert.equal(poste(g, { action: 'vu', cle: '__proto__', jeton: j }).ok, false);
  const p = relais(false), k = poste(p, { action: 'login', code: 'mon-code' }).jeton, x = poste(p, { action: 'page', jeton: k }); assert.equal(x.ok, true); assert.equal(x.erreurs.length, 1);
});

/* ---------- Action « bureau » du relais Trésorerie ---------- */
test('relais Trésorerie : secret exigé, lecture seule, ni montant ni motif de congé', () => {
  const props = { ODOO_URL: 'https://o.test', ODOO_DB: 'd', ODOO_LOGIN: 'l', ODOO_KEY: 'CLE-SECRETE', TOKEN_SECRET: 'x', TRIGGER_OK: '1', TRIGGER_MOIS_OK: '1' }, g = google(props), appels = [];
  g.UrlFetchApp = { fetch: (u, o) => {
    const p = JSON.parse(o.payload).params; let r = 7;
    if (p.service === 'object') { const [, , , mo, me, a, k] = p.args; appels.push([mo, me, k]);
      r = mo === 'account.move' && me === 'search_read' ? [{ id: 5, name: 'FA-10001', move_type: 'out_invoice', partner_id: [1, 'X'], partner_shipping_id: false, invoice_date: '2026-12-22', create_date: '2026-12-22 08:00:00', create_uid: [101, 'A'] }]
        : mo === 'ir.attachment' ? [{ res_id: 5 }] : mo === 'hr.leave' ? [{ employee_id: [1, 'A'], request_date_from: '2026-12-24', request_date_to: '2026-12-24' }] : me === 'formatted_read_group' ? [{ create_uid: [101, 'A'], __count: 3 }] : []; }
    return { getContentText: () => JSON.stringify({ result: r }) };
  } };
  vm.createContext(g); vm.runInContext(lis('../../relais/Code.gs') + '\n' + lis('../../relais/Bureau.gs'), g);
  const q = { action: 'bureau', depuis: '2026-12-18', factures: ['FA-10001', "x' OR"] };
  assert.equal(poste(g, { ...q, secret: '' }).ok, false, 'secret non défini'); props.BUREAU_SECRET = SECRET; assert.equal(poste(g, { ...q, secret: 'faux' }).ok, false); assert.equal(appels.length, 0);
  const r = poste(g, { ...q, secret: SECRET }); assert.equal(r.ok, true, r.error); assert.equal(r.factures[0].pj, 1); assert.deepEqual(r.compteurs[101], { r: 3, a: 3, x: 0 });
  assert.ok(!JSON.stringify(r).includes('CLE-SECRETE')); assert.ok(appels.every(([, me]) => ['search_read', 'formatted_read_group'].includes(me)));
  assert.ok(!appels.some(([, , k]) => (k.fields || []).some((f) => /amount|wage|salary|holiday_status|name_leave|private/.test(f))));
});
test('liaison : secret créé par le relais Bureau, accepté une seule fois, seulement après relierBureau()', () => {
  const t = google({}); vm.createContext(t); vm.runInContext(lis('../../relais/Code.gs') + '\n' + lis('../../relais/Bureau.gs'), t);
  const pt = {}; t.PropertiesService = google(pt).PropertiesService; t.ensureSetup_ = () => {};
  const g = relais(); delete g.props.BUREAU_SECRET; g.UrlFetchApp.fetch = (u, o) => ({ getContentText: () => JSON.stringify(poste(t, JSON.parse(o.payload))) });
  assert.throws(() => g.lier_(), /Liaison refusée/); assert.ok(!g.props.BUREAU_SECRET && !pt.BUREAU_SECRET);
  t.relierBureau(); g.lier_(); assert.equal(g.props.BUREAU_SECRET, pt.BUREAU_SECRET); assert.ok(pt.BUREAU_SECRET.length >= 64);
  assert.equal(poste(t, { action: 'bureau', lier: 'a'.repeat(72) }).ok, false, 'pas deux fois');
  t.relierBureau(); pt.BUREAU_ATTENTE = String(Date.now() - 1); assert.equal(poste(t, { action: 'bureau', lier: 'a'.repeat(72) }).ok, false, 'délai passé');
});
test('Gmail refuse un mail (trop de demandes) : il est redemandé, et signalé s’il manque encore', () => {
  const essaie = (refus) => { const g = relais(), f = g.UrlFetchApp.fetchAll; let n = 0; g.UrlFetchApp.fetchAll = (l) => (n++ < refus ? l.map(() => ({ getResponseCode: () => 403, getContentText: () => 'quota' })) : f(l)); return poste(g, { action: 'page', jeton: poste(g, { action: 'login', code: 'mon-code' }).jeton }); };
  const a = essaie(2); assert.equal(a.jours[a.auj].dech.length, 1); assert.equal(a.erreurs.length, 0);
  const b = essaie(99); assert.match(b.erreurs[0], /encore 1 à lire/); assert.equal(b.partiel, 1); assert.ok(Object.values(b.jours).every((j) => !j.al.length));
});
