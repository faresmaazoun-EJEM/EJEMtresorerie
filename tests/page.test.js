// Page de la Trésorerie dans un vrai navigateur : barrière (CSP), relais muet ou en panne, lecture normale. Données fictives.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const RACINE = path.join(__dirname, '..'), TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg' };

async function ouvrir(url, repondre, delai) {
  const nav = await chromium.launch(), page = await nav.newPage(), erreurs = [], recus = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  page.on('console', (m) => { if (/Content Security/.test(m.text())) erreurs.push(m.text()); });
  await page.route('**/*', async (r) => {
    const u = new URL(r.request().url());
    if (u.host === 'script.google.com') { const q = JSON.parse(r.request().postData()); recus.push(q.action); const j = await repondre(q, recus.length); return j === null ? undefined : j === 0 ? r.abort() : r.fulfill({ json: j, headers: { 'Access-Control-Allow-Origin': '*' } }); }
    if (u.host !== 'appli.test') return r.fulfill({ body: '', contentType: 'text/css' });
    const f = path.join(RACINE, u.pathname === '/' ? 'index.html' : u.pathname);
    return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] || 'text/plain' }) : r.fulfill({ status: 404, body: '' });
  });
  await page.addInitScript((d) => { if (d) window.DELAI_MAX = d; localStorage.setItem('ejem_tres_token', 't'); }, delai || 0);
  await page.goto('https://appli.test' + url);
  return { nav, page, erreurs, recus };
}

test('démonstration : tous les onglets s\'affichent, la barrière ne bloque rien', async () => {
  const { nav, page, erreurs } = await ouvrir('/?demo=1', () => 0);
  try {
    for (const o of await page.locator('#nav button').all()) { await o.click(); assert.ok((await page.locator('#view').innerText()).length > 50); }
    await page.click('#refreshBtn'); await page.getByText('Données Odoo actualisées.').waitFor();
    assert.deepEqual(erreurs, []);
    // un script ajouté de l'extérieur ne s'exécute pas, et rien ne part ailleurs que chez Google
    const r = await page.evaluate(async () => {
      const s = document.createElement('script'); s.textContent = 'window.intrus = 1'; document.body.append(s);
      let parti = true; try { await fetch('https://ailleurs.test/?x=1'); } catch (e) { parti = false; }
      return { intrus: window.intrus || 0, parti };
    });
    assert.deepEqual(r, { intrus: 0, parti: false });
  } finally { await nav.close(); }
});

test('relais en panne à l\'ouverture : message clair, et « Réessayer » repart', async () => {
  const { nav, page } = await ouvrir('/', (q, n) => (n === 1 ? 0 : { ok: true, raw: null, params: null, photos: [] }));
  try {
    await page.getByText('relais injoignable').waitFor();
    await page.click('#reessayer'); await page.waitForFunction(() => !/Ouverture impossible/.test(document.querySelector('#view').innerText) && document.querySelector('#view').innerText.length > 20);
  } finally { await nav.close(); }
});

test('relais muet : l\'attente s\'arrête seule ; session expirée : retour au code', async () => {
  const a = await ouvrir('/', () => null, 300);
  try { await a.page.getByText('pas de réponse du relais').waitFor({ timeout: 5000 }); } finally { await a.nav.close(); }
  const b = await ouvrir('/', () => ({ ok: false, auth: true, error: 'Session expirée : se reconnecter.' }));
  try { await b.page.locator('#login').waitFor(); assert.match(await b.page.locator('#loginErr').innerText(), /Session expirée/); } finally { await b.nav.close(); }
});
