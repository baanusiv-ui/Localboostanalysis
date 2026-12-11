import assert from 'node:assert/strict';
import test from 'node:test';
import { getDoc, queryCollection, setDoc } from '../src/db/firestore-rest.ts';

const allowed = 'owner-session';
const denied = 'other-session';
const document = (value: string) => ({ fields: { marker: { stringValue: value } } });

test('document and query reads isolate cached and in-flight results by bearer context', async (t) => {
  const calls: string[] = [];
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    calls.push(String(headers.get('authorization')));
    if (headers.get('authorization') !== `Bearer ${allowed}`) {
      return Response.json({}, { status: 403 });
    }
    await wait;
    return Response.json(url.endsWith(':runQuery') ? [{ document: document('visible') }] : document('visible'));
  });

  const path = 'restaurants/9876541';
  const read = () => getDoc(path, allowed);
  const query = () => queryCollection(path, 'records', [], allowed);
  const pending = Promise.all([read(), read(), query(), query()]);
  const refused = Promise.all([
    assert.rejects(getDoc(path, denied), /HTTP 403/),
    assert.rejects(queryCollection(path, 'records', [], denied), /HTTP 403/),
  ]);
  release();
  const [visible] = await Promise.all([pending, refused]);
  assert.deepEqual(visible, [
    { marker: 'visible' }, { marker: 'visible' }, [{ marker: 'visible' }], [{ marker: 'visible' }],
  ]);
  await read();
  await query();
  await assert.rejects(getDoc(path, denied), /HTTP 403/);
  await assert.rejects(queryCollection(path, 'records', [], denied), /HTTP 403/);
  assert.equal(calls.filter((call) => call === `Bearer ${allowed}`).length, 2);
  assert.equal(calls.filter((call) => call === `Bearer ${denied}`).length, 4);
});

test('a write invalidates cached reads in other bearer contexts', async (t) => {
  let value = 'old';
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (init.method === 'PATCH') value = 'new';
    return Response.json(url.endsWith(':runQuery') ? [{ document: document(value) }] : document(value));
  });
  const path = 'restaurants/9876542';
  const read = () => getDoc(path, denied);
  const query = () => queryCollection(null, 'restaurants', [], denied);
  assert.deepEqual(await read(), { marker: 'old' });
  assert.deepEqual(await query(), [{ marker: 'old' }]);
  await setDoc(path, { marker: 'new' }, allowed);
  assert.deepEqual(await read(), { marker: 'new' });
  assert.deepEqual(await query(), [{ marker: 'new' }]);
});

test('an older in-flight read cannot repopulate the cache after a write', async (t) => {
  let value = 'old';
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (init.method === 'PATCH') value = 'new';
    const snapshot = value;
    if (snapshot === 'old') await wait;
    return Response.json(document(snapshot));
  });

  const path = 'restaurants/9876543';
  const pending = getDoc(path, denied);
  let afterWrite;
  try {
    await setDoc(path, { marker: 'new' }, allowed);
    afterWrite = getDoc(path, denied);
  } finally {
    release();
  }
  const [current] = await Promise.all([afterWrite, pending]);
  assert.deepEqual(current, { marker: 'new' });
  assert.deepEqual(await getDoc(path, denied), { marker: 'new' });
});
