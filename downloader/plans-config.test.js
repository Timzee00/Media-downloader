'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PLANS, PAID_SLUGS, mergePlans } = require('./plans-config');
test('three tiers in order with rising NGN prices', () => {
  assert.deepEqual(PLANS.map(p => p.slug), ['free','pro','business']);
  const prices = PLANS.map(p => p.price_minor);
  assert.deepEqual(prices, [0, 159900, 499900]); // Free, Pro ₦1,599, Business ₦4,999
  assert.deepEqual(PAID_SLUGS, ['pro','business']);
});
test('checkout only when DB priced and Paystack configured', () => {
  assert.ok(mergePlans([], true).every(p => !p.checkout_available));
  const rows = [{ id: 9, slug: 'pro', price_minor: 159900 }];
  assert.equal(mergePlans(rows, false).find(p => p.slug === 'pro').checkout_available, false);
  assert.equal(mergePlans(rows, true).find(p => p.slug === 'pro').checkout_available, true);
  assert.equal(mergePlans(rows, true).find(p => p.slug === 'business').proposed_price, true);
});
