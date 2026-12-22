import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demo, by } from './helpers.js';
import { classify, DEFAULT_RULES } from '../src/rules.js';
import * as sim from '../src/sim.js';
import { dashboard } from '../src/core.js';

test('sorting comments', () => {
  const k = (t) => classify(t, DEFAULT_RULES, { brandHandles: ['northvale.example'] }).kind;
  assert.equal(k('DM me to turn $200 into $5,000'), 'scam');
  assert.equal(k('fr33 f0ll0wers, f0llow4f0llow'), 'spam', 'look-alike digits');
  assert.equal(k('see www.cheapdeals.top'), 'spam');
  assert.equal(k('Sizes are on northvale.example/size'), 'keep', 'links to your own site are fine');
  assert.equal(k('This brand is garbage'), 'abuse');
  assert.equal(k('do you ship to the UK'), 'question');
  assert.equal(k('Love it 😍'), 'keep');
});

test('a check hides scams, spam and abuse on Meta, and lines up questions with a suggested reply', async () => {
  const { d, w, calls } = await demo();
  assert.equal(d.data.connection.page.name, 'Northvale Apparel');
  assert.equal(d.data.connection.instagram.username, 'northvale.apparel');
  assert.equal(JSON.stringify(d.data).includes(sim.DEMO_TOKEN), false, 'the token is sealed');
  assert.deepEqual(w.writes.filter((x) => x.hide).map((x) => x.hidden), [true, true, true, true, true, true]);
  assert.ok(calls.some((c) => c.url.includes('/v25.0/')), 'Graph API v25.0');
  const hide = calls.find((c) => c.method === 'POST' && new URLSearchParams(c.body).has('hide'));
  assert.ok(hide, 'Instagram comments are hidden with hide=true');
  assert.ok(calls.find((c) => c.method === 'POST' && new URLSearchParams(c.body).get('is_hidden') === 'true'), 'Facebook comments with is_hidden=true');
  assert.equal(by(d, 'jen.makes').suggestion.title, 'Sizing');
  assert.equal(by(d, 'Marco R').suggestion.title, 'Shipping');
  assert.equal(by(d, 'Lisa Kim').status, 'fine');
  const again = await d.check();
  assert.equal(again.new, 0, 'nothing is seen twice');
  sim.arrive(w, Date.now());
  assert.equal((await d.check()).new, 1);
  assert.equal(by(d, 'wen.c').suggestion.title, 'Where\'s my order');
  assert.equal(calls.filter((c) => c.method === 'DELETE').length, 0, 'nothing is ever deleted');
});

test('replying, restoring, hiding by hand and rules set to flag', async () => {
  const { d, w } = await demo();
  const jen = by(d, 'jen.makes');
  await d.reply(jen.id, jen.suggestion.text);
  assert.equal(jen.status, 'answered');
  assert.equal(w.comments.find((c) => c.id === jen.id).replies[0].text, jen.suggestion.text);
  const tom = by(d, 'tom.builds');
  await d.restore(tom.id);
  assert.equal(w.comments.find((c) => c.id === tom.id).hidden, false);
  assert.equal(tom.status, 'fine');
  await d.hide(tom.id);
  assert.equal(tom.hiddenBy, 'you');
  d.saveSettings({ rules: { spam: { action: 'flag', words: 'buy followers' } } });
  sim.arrive(w, Date.now()); sim.arrive(w, Date.now());
  await d.check();
  const spam = by(d, 'Cheap Followers');
  assert.equal(spam.kind, 'spam');
  assert.equal(spam.status, 'open', 'flagged, not hidden');
  await assert.rejects(() => d.reply(jen.id, ''), /Write the reply/);
});

test('a bad token or Page ID is explained, and the dashboard routes', async () => {
  const { d } = await demo({ empty: true });
  await assert.rejects(() => d.connect({ token: 'nope', page: sim.PAGE }), /didn't accept the access token/);
  await assert.rejects(() => d.connect({ token: sim.DEMO_TOKEN, page: '' }), /Page ID/);
  const r = await dashboard(d, 'POST', '/api/connection', { token: sim.DEMO_TOKEN, page: sim.PAGE, adAccount: 'act_558201937' });
  assert.match(r.data.message, /Connected Northvale Apparel and @northvale.apparel/);
  const c = await dashboard(d, 'POST', '/api/check', {});
  assert.match(c.data.message, /13 new comments: 6 hidden, 5 questions/);
  assert.equal(c.data.stats.waiting, 5);
});
