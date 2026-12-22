import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server.mjs';
import * as sim from '../src/sim.js';
import { NOW } from './helpers.js';

test('sign-in, connecting a Page, checking and acting from the dashboard', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doorman-'));
  const g = sim.graph();
  const server = await createServer({ env: { DOORMAN_PASSWORD: 'correct horse' }, dataDir: dir, log: () => {}, now: () => NOW, fetch: g });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const call = async (method, p, body, headers = {}) => {
    const res = await fetch(base + p, { method, redirect: 'manual', headers: { 'X-Doorman': '1', ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const text = await res.text();
    let data = text; try { data = JSON.parse(text); } catch { /* html */ }
    return { status: res.status, data };
  };
  try {
    assert.equal((await call('GET', '/api/state')).status, 401);
    assert.equal((await call('POST', '/api/login', { password: 'nope' })).status, 401);
    assert.equal((await call('POST', '/api/login', { password: 'correct horse' })).status, 200);
    assert.equal((await call('POST', '/api/connection', { token: sim.DEMO_TOKEN, page: sim.PAGE }, { 'X-Doorman': '' })).status, 403);
    assert.equal((await call('POST', '/api/connection', { token: sim.DEMO_TOKEN, page: sim.PAGE })).status, 200);
    const chk = await call('POST', '/api/check', {});
    assert.match(chk.data.message, /new comments/);
    const q = chk.data.comments.find((c) => c.kind === 'question' && c.status === 'open');
    const r = await call('POST', `/api/comments/${q.id}/reply`, { text: 'Thanks for asking!' });
    assert.equal(r.status, 200);
    assert.equal(g.world.comments.find((c) => c.id === q.id).replies.length, 1);
    server.store.flush();
    assert.equal(fs.readFileSync(path.join(dir, 'doorman.json'), 'utf8').includes(sim.DEMO_TOKEN), false, 'the token is sealed');
    assert.equal((await call('GET', '/health')).status, 200);
    assert.equal((await call('GET', '/app/../server.mjs')).status, 404);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
