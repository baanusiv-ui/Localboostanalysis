import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_CAFE_HOURS,
  GBP_DESCRIPTION_MAX_LENGTH,
  GbpProfileWriteError,
  SUGGESTED_PRE_OPENING_DESCRIPTION,
  buildRegularHours,
  istDateString,
  normalizeLocationResource,
  validateGbpProfileUpdate,
  writeGbpProfile,
} from '../src/services/gbp-profile-updater.ts';

const BEFORE_REVEAL = new Date('2026-12-09T06:00:00Z');
const ON_REVEAL_DAY_IST = new Date('2026-12-26T19:00:00Z'); // 2026-12-27 00:30 IST
const LOCATION = 'locations/1234567890';

test('suggested description passes validation and fits the Google limit', () => {
  assert.ok(SUGGESTED_PRE_OPENING_DESCRIPTION.length <= GBP_DESCRIPTION_MAX_LENGTH);
  const result = validateGbpProfileUpdate(
    { description: SUGGESTED_PRE_OPENING_DESCRIPTION, hours: DEFAULT_CAFE_HOURS },
    { now: BEFORE_REVEAL }
  );
  assert.equal(result.ok, true, result.errors.join(' '));
  assert.equal(result.updateMask, 'profile.description,regularHours');
});

test('rejects an empty request, empty description and over-long description', () => {
  assert.equal(validateGbpProfileUpdate({}).ok, false);
  assert.equal(validateGbpProfileUpdate({ description: '   ' }).ok, false);
  const tooLong = validateGbpProfileUpdate({ description: 'a'.repeat(GBP_DESCRIPTION_MAX_LENGTH + 1) });
  assert.equal(tooLong.ok, false);
  assert.match(tooLong.errors.join(' '), /at most 750/);
});

test('rejects non-string description without throwing', () => {
  const result = validateGbpProfileUpdate({ description: 42 as unknown as string });
  assert.equal(result.ok, false);
});

test('rejects links, HTML and offers in the description', () => {
  for (const bad of [
    'Visit https://example.com for coffee',
    'See www.paanagam.in',
    'Great coffee <b>daily</b>',
    '50% off filter coffee today',
    'Special offer on tea',
  ]) {
    assert.equal(validateGbpProfileUpdate({ description: bad }).ok, false, bad);
  }
});

test('blocks the pani puri reveal before 27 Dec IST, in any spelling', () => {
  for (const term of ['Pani Puri', 'panipuri', 'Pani-Puri', 'PANNIPURI', 'பானி பூரி']) {
    const result = validateGbpProfileUpdate({ description: `Cafe with ${term} snacks` }, { now: BEFORE_REVEAL });
    assert.equal(result.ok, false, term);
    assert.match(result.errors.join(' '), /held back until 2026-12-27/);
  }
});

test('allows the reveal terms from 27 Dec IST onward', () => {
  assert.equal(istDateString(ON_REVEAL_DAY_IST), '2026-12-27');
  const result = validateGbpProfileUpdate({ description: 'Cafe with pani puri snacks' }, { now: ON_REVEAL_DAY_IST });
  assert.equal(result.ok, true, result.errors.join(' '));
});

test('builds seven daily periods and rejects bad hours', () => {
  const hours = buildRegularHours(DEFAULT_CAFE_HOURS);
  assert.ok(hours);
  assert.equal(hours.periods.length, 7);
  assert.deepEqual(hours.periods[0].openTime, { hours: 5, minutes: 0 });
  assert.deepEqual(hours.periods[0].closeTime, { hours: 20, minutes: 0 });
  assert.equal(buildRegularHours({ open: '20:00', close: '05:00' }), null);
  assert.equal(buildRegularHours({ open: '5am', close: '8pm' }), null);
  assert.equal(validateGbpProfileUpdate({ hours: { open: '25:00', close: '26:00' } }).ok, false);
});

test('location resource must be numeric and cannot alter the request path', () => {
  assert.equal(normalizeLocationResource('locations/1234567890'), LOCATION);
  assert.equal(normalizeLocationResource('1234567890'), LOCATION);
  assert.equal(normalizeLocationResource('locations/123/../../accounts/9'), null);
  assert.equal(normalizeLocationResource('locations/12?x=1'), null);
  assert.equal(normalizeLocationResource(''), null);
  assert.equal(normalizeLocationResource(null), null);
});

test('simulated mode makes no network call and no token request', async () => {
  let fetchCalls = 0;
  let tokenCalls = 0;
  const result = await writeGbpProfile({
    mode: 'simulated',
    locationResource: LOCATION,
    input: { description: 'Filter coffee on Trichy Road, Valayapatty.' },
    fetchImpl: (async () => {
      fetchCalls += 1;
      return new Response('{}');
    }) as typeof fetch,
    getAccessToken: async () => {
      tokenCalls += 1;
      return 'token';
    },
    now: BEFORE_REVEAL,
  });
  assert.equal(result.applied, false);
  assert.equal(result.mode, 'simulated');
  assert.equal(fetchCalls, 0);
  assert.equal(tokenCalls, 0);
});

test('live mode sends one PATCH with the right URL, mask, auth header and body', async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const result = await writeGbpProfile({
    mode: 'live',
    locationResource: '1234567890',
    input: { description: 'Filter coffee on Trichy Road, Valayapatty.', hours: DEFAULT_CAFE_HOURS },
    fetchImpl: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch,
    getAccessToken: async () => 'test-token',
    now: BEFORE_REVEAL,
  });
  assert.equal(result.applied, true);
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    'https://mybusinessbusinessinformation.googleapis.com/v1/locations/1234567890?updateMask=profile.description%2CregularHours'
  );
  assert.equal(calls[0].init.method, 'PATCH');
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, 'Bearer test-token');
  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.profile.description, 'Filter coffee on Trichy Road, Valayapatty.');
  assert.equal(body.regularHours.periods.length, 7);
});

test('invalid content never reaches Google, even in live mode', async () => {
  let fetchCalls = 0;
  await assert.rejects(
    writeGbpProfile({
      mode: 'live',
      locationResource: LOCATION,
      input: { description: 'Try our pani puri' },
      fetchImpl: (async () => {
        fetchCalls += 1;
        return new Response('{}');
      }) as typeof fetch,
      getAccessToken: async () => 'token',
      now: BEFORE_REVEAL,
    }),
    (error: unknown) => error instanceof GbpProfileWriteError && error.status === 422
  );
  assert.equal(fetchCalls, 0);
});

test('missing location is a 409 and a Google error becomes a 502 without leaking the token', async () => {
  await assert.rejects(
    writeGbpProfile({ mode: 'simulated', locationResource: null, input: { description: 'Coffee shop' } }),
    (error: unknown) => error instanceof GbpProfileWriteError && error.status === 409
  );

  await assert.rejects(
    writeGbpProfile({
      mode: 'live',
      locationResource: LOCATION,
      input: { description: 'Coffee shop' },
      fetchImpl: (async () =>
        new Response('denied for Bearer secret-token-value', { status: 403 })) as typeof fetch,
      getAccessToken: async () => 'secret-token-value',
      now: BEFORE_REVEAL,
    }),
    (error: unknown) =>
      error instanceof GbpProfileWriteError &&
      error.status === 502 &&
      !error.message.includes('secret-token-value')
  );
});
