'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { _testing } = require('./tima-integration');

test('TIMA state signature is bound to client ID and callback URI', () => {
  const secret = 'a'.repeat(48);
  const nonce = 'n'.repeat(43);
  const clientId = 'tima';
  const redirectUri = 'https://tima.example.com/plugins/clipora/callback';
  const signature = _testing.stateSignature(nonce, clientId, redirectUri, secret);
  const state = nonce + '.' + signature;
  const config = {clientId, clientSecret:secret, redirectUri};
  assert.equal(_testing.verifyState(state, config), true);
  assert.equal(_testing.verifyState(state, {...config, clientSecret:'b'.repeat(48)}), false);
  assert.equal(_testing.verifyState(state, {...config, clientId:'another-client'}), false);
  assert.equal(_testing.verifyState(state, {...config, redirectUri:'https://other.example/callback'}), false);
});
test('malformed or modified state is rejected', () => {
  const config = {clientId:'tima',clientSecret:'a'.repeat(48),redirectUri:'https://tima.example.com/callback'};
  assert.equal(_testing.verifyState('', config), false);
  assert.equal(_testing.verifyState('short.signature', config), false);
  assert.equal(_testing.verifyState('n'.repeat(43)+'.'+'0'.repeat(64), config), false);
});
test('opaque token hashes are deterministic and do not return the token', () => {
  const token = 'random-token-value';
  const hash = _testing.hashToken(token);
  assert.equal(hash.length, 64);
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.notEqual(hash, token);
  assert.equal(_testing.hashToken(token), hash);
});
test('scope filtering drops permissions outside the supported list', () => {
  assert.deepEqual(
    _testing.getScopes('profile:read links:write admin:all analytics:read'),
    ['profile:read','links:write','analytics:read']
  );
});
