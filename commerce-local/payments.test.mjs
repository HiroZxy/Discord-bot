import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentFee, classifyPayment, applyBalanceFees, DEFAULT_PAYMENT_RATES } from './payments.mjs';
const shop = { paymentRates: DEFAULT_PAYMENT_RATES };
const card = { gateway: 'shopify_payments', paymentDetails: { __typename: 'CardPaymentDetails', company: 'Visa' } };
const o = (gross, p, extra = {}) => ({ id: 'gid://shopify/Order/1', gross, payments: [{ id: 'gid://shopify/OrderTransaction/11', ...p }], realFees: null, ...extra });

test('3. préréglages de frais', () => {
  assert.equal(paymentFee(o(49.9, card), shop).amount, 1.0);
  assert.equal(paymentFee(o(49.9, { gateway: 'paypal' }), shop).amount, 1.8);
  assert.equal(paymentFee(o(54.8, { gateway: 'klarna' }), shop).amount, 3.08);
  assert.equal(paymentFee(o(42, card), shop).amount, 0.88);
  assert.equal(paymentFee(o(42, { gateway: 'paypal' }), shop).amount, 1.57);
  assert.equal(paymentFee(o(64, { gateway: 'klarna' }), shop).amount, 3.54);
});
test('3. frais exact à 0 ou autre montant remplace le taux ; moyen inconnu signalé', () => {
  const z = paymentFee(o(49.9, card, { realFees: 0 }), shop); assert.equal(z.amount, 0); assert.equal(z.status, 'real');
  assert.equal(paymentFee(o(49.9, card, { realFees: 1.23 }), shop).amount, 1.23);
  const u = paymentFee(o(42, { gateway: 'shopify_payments' }), shop); assert.equal(u.method, 'CARTE'); assert.equal(u.recognized, false);
  assert.equal(classifyPayment({ gateway: 'x', paymentDetails: { wallet: 'APPLE_PAY' } }).method, 'CARTE');
  assert.throws(() => paymentFee(o(42, card), {}), /Grille/);
});
test('5. rapprochement des frais de règlement', () => {
  const rows = [
    { id: 'b1', type: 'CHARGE', test: false, amount: { amount: '42.00', currencyCode: 'EUR' }, fee: { amount: '0.77', currencyCode: 'EUR' }, associatedOrder: { id: 'gid://shopify/Order/1' } },
    { id: 'b1', type: 'CHARGE', test: false, amount: { amount: '42.00', currencyCode: 'EUR' }, fee: { amount: '0.77', currencyCode: 'EUR' }, associatedOrder: { id: 'gid://shopify/Order/1' } },
    { id: 'b2', type: 'REFUND', test: false, amount: { amount: '-42', currencyCode: 'EUR' }, fee: { amount: '0', currencyCode: 'EUR' }, associatedOrder: { id: 'gid://shopify/Order/1' } },
    { id: 'b3', type: 'CHARGE', test: true, amount: { amount: '42', currencyCode: 'EUR' }, fee: { amount: '5', currencyCode: 'EUR' }, associatedOrder: { id: 'gid://shopify/Order/1' } }
  ];
  const [a] = applyBalanceFees([o(42, card)], rows); assert.equal(a.realFees, 0.77); assert.equal(a.realFeeSource, 'balance_transactions'); assert.deepEqual(a.balanceFeeIds, ['b1']);
  const [b] = applyBalanceFees([o(50, card, { realFees: 0.9, realFeeSource: 'order_transactions' })], rows); assert.equal(b.realFees, 0.9, 'couverture incomplète refusée');
  const [c] = applyBalanceFees([o(42, card)], [{ ...rows[0], associatedOrder: null, sourceOrderTransactionId: 'gid://shopify/OrderTransaction/11' }]); assert.equal(c.realFees, 0.77, 'par transaction');
});
