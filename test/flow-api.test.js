import test from 'node:test';
import assert from 'node:assert/strict';
import { createFlowApi, validateFlowUrls } from '../src/flowApi.js';

const urls = Object.fromEntries([
  'register', 'provider-checkin', 'visitor-checkin', 'provider-checkout', 'visitor-checkout',
].map(action => [action, `https://example.environment.api.powerplatform.com/${action}?api-version=1`]));

test('flow configuration rejects missing, non-Microsoft and signed URLs', () => {
  validateFlowUrls(urls);
  assert.throws(() => validateFlowUrls({ ...urls, register: undefined }), /register/);
  assert.throws(() => validateFlowUrls({ ...urls, register: 'https://powerplatform.com.example.test/' }), /Microsoft/);
  assert.throws(() => validateFlowUrls({ ...urls, register: 'https://example.powerplatform.com/?sig=secret' }), /access key/);
});

test('flow API sends the authenticated request and accepts badge details', async () => {
  let request;
  const api = createFlowApi(urls, async () => 'test-token', async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({ name: 'Fictional Visitor', type: 'Visitor', date: '2026-01-01' }), { status: 200 });
  });
  const result = await api('visitor-checkin', { first: 'Fictional', requestId: 'test-id' });
  assert.equal(result.name, 'Fictional Visitor');
  assert.equal(request.url, urls['visitor-checkin']);
  assert.equal(request.options.headers.Authorization, 'Bearer test-token');
  assert.deepEqual(JSON.parse(request.options.body), { first: 'Fictional', requestId: 'test-id' });
});

test('flow API surfaces errors and rejects incomplete success responses', async () => {
  const errorApi = createFlowApi(urls, async () => 'test-token', async () =>
    new Response(JSON.stringify({ error: 'That PIN is unavailable. Please choose another.' }), { status: 409 }));
  await assert.rejects(() => errorApi('register', {}), /PIN is unavailable/);
  const missingBadge = createFlowApi(urls, async () => 'test-token', async () =>
    new Response(JSON.stringify({ ok: true }), { status: 200 }));
  await assert.rejects(() => missingBadge('visitor-checkin', {}), /badge details were missing/);
  const invalidResponse = createFlowApi(urls, async () => 'test-token', async () =>
    new Response('not json', { status: 200 }));
  await assert.rejects(() => invalidResponse('visitor-checkout', {}), /invalid response/);
  await assert.rejects(() => missingBadge('unknown', {}), /Unknown kiosk action/);
});
