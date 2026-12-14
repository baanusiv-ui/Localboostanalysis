import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test, { type TestContext } from 'node:test';
import express, { type RequestHandler } from 'express';
import { createReadinessHandler } from '../src/routes/readiness.ts';

async function mount(t: TestContext, handler: RequestHandler) {
  const app = express();
  app.get('/api/health/ready', handler);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((err) => err ? reject(err) : resolve());
  }));
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}/api/health/ready`;
}

test('readiness distinguishes ready from degraded without claiming AI reachability', async (t) => {
  let configured = true;
  const url = await mount(t, createReadinessHandler(async () => {}, () => configured));
  const healthy = await fetch(url);
  assert.equal(healthy.status, 200);
  assert.equal(healthy.headers.get('cache-control'), 'no-store');
  assert.equal((await healthy.json()).status, 'ready');
  configured = false;
  const degraded = await fetch(url);
  assert.equal(degraded.status, 200);
  assert.equal((await degraded.json()).status, 'degraded');
});

test('readiness returns 503 on critical failure and redacts provider errors', async (t) => {
  const internalMessage = 'internal Firestore probe failure';
  const url = await mount(t, createReadinessHandler(async () => {
    throw new Error(internalMessage);
  }, () => true));
  const response = await fetch(url);
  assert.equal(response.status, 503);
  const body = await response.text();
  assert.equal(JSON.parse(body).status, 'unavailable');
  assert.ok(!body.includes(internalMessage));
});

test('a hanging Firestore probe returns 503 without starting another probe', async (t) => {
  let checks = 0;
  const url = await mount(t, createReadinessHandler(() => {
    checks++;
    return new Promise(() => {});
  }, () => true, 20));
  const first = await fetch(url);
  const second = await fetch(url);
  assert.equal(first.status, 503);
  assert.equal(second.status, 503);
  await Promise.all([first.arrayBuffer(), second.arrayBuffer()]);
  assert.equal(checks, 1);
});
