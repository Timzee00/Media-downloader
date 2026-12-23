'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PLANS, PAID_SLUGS, mergePlans } = require('./plans-config');
test('five tiers in order with rising NGN prices', () => {
  assert.deepEqual(PLANS.map(p => p.slug), ['free','creator','pro','business','agency']);
  const prices = PLANS.map(p => p.price_minor);
  assert.ok(prices.every((v,i) => i === 0 || v > prices[i-1]));
  assert.deepEqual(PAID_SLUGS, ['creator','pro','business','agency']);
});
test('checkout only when DB priced and Paystack configured', () => {
  assert.ok(mergePlans([], true).every(p => !p.checkout_available));
  const rows = [{ id: 9, slug: 'pro', price_minor: 599900 }];
  assert.equal(mergePlans(rows, false).find(p => p.slug === 'pro').checkout_available, false);
  assert.equal(mergePlans(rows, true).find(p => p.slug === 'pro').checkout_available, true);
  assert.equal(mergePlans(rows, true).find(p => p.slug === 'creator').proposed_price, true);
});
