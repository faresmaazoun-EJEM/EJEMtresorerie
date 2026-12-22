// Un paiement « en cours » pas encore lettré dans Odoo et la facture qu'il règle : comptés une seule fois. Données fictives. node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const generer = require('../outils/generer-calcul.js');

const ctx = {}; vm.createContext(ctx); vm.runInContext(generer(), ctx);
const { compute, direction, merge, DEFAULTS } = ctx.CALCUL_;
const J0 = '2026-03-02';
const pay = (o) => ({ id: 1, name: 'P1', dir: 'out', partnerType: 'supplier', amount: 1000, currency: 'TND', partner: 'FOURN A', partnerId: 1, commercialId: 1, journalId: 10, method: 'Chèque', date: J0, due: null, number: '', memo: '', ...o });
const fac = (o) => ({ id: 50, name: 'F50', type: 'in_invoice', partner: 'FOURN A', partnerId: 1, commercialId: 1, date: J0, due: J0, residual: 1000, residualTnd: 1000, currency: 'TND', ref: '', ...o });
function calc(payments, invoices, rates) {
  const P = merge(DEFAULTS, null); P.recurring = [];
  const raw = { readAt: J0 + 'T06:00:00Z', today: J0, journals: [{ id: 10, balance: 100000 }], payments, invoices, rates: rates || {} };
  const avant = JSON.stringify(raw), R = compute(raw, P, { noAge: true });
  assert.equal(JSON.stringify(raw), avant, 'la lecture Odoo n\'est pas modifiée');
  return { R, raw, total: Math.round(R.flows.reduce((s, f) => s + f.amt, 0) * 1000) / 1000 };
}

test('chèque non lettré qui couvre deux factures : une seule sortie, et une seule fois dans les dettes', () => {
  const { R, raw, total } = calc([pay({ amount: 1000, libre: 1000, libreDev: 1000 })], [fac({ id: 50, residual: 900, residualTnd: 900 }), fac({ id: 51, residual: 100, residualTnd: 100 })]);
  assert.equal(total, -1000);
  assert.equal(R.payPlan.length, 0, 'plus rien à payer');
  assert.equal(direction(raw, R).net, 99000);
  assert.ok(R.alerts.some((a) => /non lettré/.test(a.txt)), 'signalé pour lettrage dans Odoo');
});

test('paiement déjà lettré, ou lecture ancienne sans la part libre : rien n\'est déduit', () => {
  assert.equal(calc([pay({ libre: 0, libreDev: 0 })], [fac()]).total, -2000);
  assert.equal(calc([pay({})], [fac()]).total, -2000);
  assert.equal(calc([pay({ libre: 0.001, libreDev: 0.001 })], [fac()]).R.alerts.filter((a) => /non lettré/.test(a.txt)).length, 0);
});

test('lettrage partiel et avance : seule la part libre est déduite, jamais plus que la facture', () => {
  assert.equal(calc([pay({ libre: 400, libreDev: 400 })], [fac()]).total, -1600);
  assert.equal(calc([pay({ amount: 3000, libre: 3000, libreDev: 3000 })], [fac()]).total, -3000);
});

test('la facture du même montant passe avant la plus ancienne', () => {
  const { R } = calc([pay({ libre: 1000, libreDev: 1000 })], [fac({ id: 50, due: '2026-02-28', residual: 5000, residualTnd: 5000 }), fac({ id: 51, due: '2026-03-20' })]);
  assert.deepEqual(Array.from(R.payPlan, (x) => [x.id, x.amt]), [[50, 5000]]);
});

test('traite client : la facture est déduite, l\'entrée arrive à l\'échéance de la traite', () => {
  const { R, total } = calc([pay({ dir: 'in', partnerType: 'customer', method: 'Traite', due: '2026-04-01', libre: 1000, libreDev: 1000 })],
    [fac({ type: 'out_invoice', due: '2026-02-20', residual: 1500, residualTnd: 1500 })]);
  assert.equal(total, 1500);
  assert.equal(R.flows.find((f) => f.traite).d, 30);
  assert.equal(R.overdueByClient[1].amount, 500);
});

test('autre partenaire, autre sens : pas de déduction ; adresse de facturation du même groupe : déduction', () => {
  assert.equal(calc([pay({ libre: 1000, libreDev: 1000 })], [fac({ partnerId: 2, commercialId: 2 })]).total, -2000);
  assert.equal(calc([pay({ libre: 1000, libreDev: 1000 })], [fac({ type: 'out_invoice', due: '2026-03-10' })]).total, 0);
  assert.equal(calc([pay({ libre: 1000, libreDev: 1000 })], [fac({ partnerId: 9, commercialId: 1 })]).total, -1000);
});

test('devise : la part libre se compare dans la devise de la facture, même si le taux a changé', () => {
  const { R, total } = calc([pay({ amount: 3100, currency: 'USD', libre: 3100, libreDev: 1000 })], [fac({ currency: 'USD', residual: 1500, residualTnd: 4350 })], { USD: { rate: 3, date: J0 } });
  assert.equal(total, -(3100 + 500 * 3 * 1.03));
  assert.equal(R.payPlan[0].residual, 500);
});

test('paiement non compté (à vérifier ou exclu) : sa facture reste comptée', () => {
  const { R, total } = calc([pay({ date: '2025-12-01', libre: 1000, libreDev: 1000 })], [fac()]);
  assert.equal(R.stale.length, 1); assert.equal(total, -1000);
});
