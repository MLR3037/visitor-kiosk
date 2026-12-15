import test from 'node:test';
import assert from 'node:assert/strict';
import { GraphError } from '../api/src/graph.js';
import { createService } from '../api/src/service.js';
import { consumeRateLimit } from '../api/src/rateLimit.js';
import { pinKey, visitorKey } from '../api/src/validation.js';
import { isAuthorizedStaff, parseAllowedObjectIds } from '../api/src/authorization.js';

const secret = Buffer.alloc(32, 7);
const id = 'a6e48060-2c2d-49da-b9bf-7216e0e01990';

test('only configured staff with the delegated scope can use the kiosk', () => {
  const first = '00000000-0000-0000-0000-000000000001';
  const second = 'ABCDEF00-0000-0000-0000-000000000002';
  const allowed = parseAllowedObjectIds(` ${first}, ${second} `);
  assert.equal(isAuthorizedStaff({ oid: first, scp: 'access_as_user' }, allowed), true);
  assert.equal(isAuthorizedStaff({ oid: second, scp: 'openid access_as_user' }, allowed), true);
  assert.equal(isAuthorizedStaff({ oid: id, scp: 'access_as_user' }, allowed), false);
  assert.equal(isAuthorizedStaff({ oid: first, scp: 'openid' }, allowed), false);
  assert.equal(isAuthorizedStaff({ scp: 'access_as_user' }, allowed), false);
  assert.throws(() => parseAllowedObjectIds(''), /KIOSK_ACCOUNT_OBJECT_IDS/);
  assert.throws(() => parseAllowedObjectIds(`${first},`), /KIOSK_ACCOUNT_OBJECT_IDS/);
  assert.throws(() => parseAllowedObjectIds('not-an-object-id'), /KIOSK_ACCOUNT_OBJECT_IDS/);
});

function fixture() {
  const lists = { providers: [], visits: [] };
  const graph = {
    async find(list, field, value) {
      return lists[list].filter(item => item.fields[field] === value);
    },
    async create(list, fields) {
      const unique = list === 'providers' ? 'PinKey' : 'RequestId';
      if (lists[list].some(item => item.fields[unique] === fields[unique])) throw new GraphError(400, 'invalidRequest');
      const item = { id: String(lists[list].length + 1), eTag: '"1"', fields };
      lists[list].push(item);
      return item;
    },
    async update(list, itemId, fields, etag) {
      const item = lists[list].find(i => i.id === itemId);
      assert.equal(etag, '"1"');
      Object.assign(item.fields, fields);
    },
  };
  const service = createService({
    graph, secret, providersList: 'providers', visitsList: 'visits',
    timeZone: 'America/Denver', now: () => new Date('2026-01-02T03:30:00Z'),
  });
  return { service, lists };
}

test('provider PINs are unique and never stored as plaintext', async () => {
  const { service, lists } = fixture();
  const member = { name: 'Fictional Provider', email: 'person@example.test', company: 'Example', pin: '0123' };
  await service.register(member);
  assert.equal(lists.providers[0].fields.PinKey, pinKey('0123', secret));
  assert.ok(!JSON.stringify(lists.providers).includes('0123'));
  await assert.rejects(() => service.register(member), /PIN is unavailable/);
  await assert.rejects(() => service.providerCheckin({ pin: '1111', initials: 'AB', requestId: id }), /Unable to find/);
});

test('provider visit records the local date, visit initials, and checkout', async () => {
  const { service, lists } = fixture();
  await service.register({ name: 'Example Provider', email: 'a@example.test', company: 'Example', pin: '0123' });
  const badge = await service.providerCheckin({ pin: '0123', initials: 'AB, CD', requestId: id });
  assert.deepEqual(badge, { name: 'Example Provider', type: 'Outside provider', date: '2026-01-01' });
  assert.equal(lists.visits[0].fields.ClientInitials, 'AB, CD');
  await service.providerCheckout({ pin: '0123' });
  assert.equal(lists.visits[0].fields.VisitStatus, 'Checked out');
  assert.equal(lists.visits[0].fields.CheckOutTime, '2026-01-02T03:30:00.000Z');
});

test('retrying the same check-in does not create another attendance record', async () => {
  const { service, lists } = fixture();
  const body = { first: 'Example', last: 'Visitor', reason: 'Tour', requestId: id };
  assert.deepEqual(await service.visitorCheckin(body), await service.visitorCheckin(body));
  assert.equal(lists.visits.length, 1);
});

test('ambiguous visitor checkout does not modify either visit', async () => {
  const { service, lists } = fixture();
  const person = { first: 'Example', last: 'Visitor', reason: 'Meeting' };
  await service.visitorCheckin({ ...person, requestId: id });
  await service.visitorCheckin({ ...person, requestId: '44e1df58-85ca-4134-a2bf-10a919e50673' });
  await assert.rejects(() => service.visitorCheckout({ first: ' EXAMPLE ', last: 'visitor' }), /front desk/);
  assert.ok(lists.visits.every(item => !item.fields.CheckOutTime));
  assert.equal(visitorKey(' EXAMPLE ', 'visitor', secret), visitorKey('example', 'VISITOR', secret));
});

test('invalid PIN, reason, initials, and request identifiers are rejected', async () => {
  const { service } = fixture();
  await assert.rejects(() => service.register({ name: 'A', email: 'a@example.test', company: 'A', pin: '123' }), /four-digit/);
  await assert.rejects(() => service.visitorCheckin({ first: 'A', last: 'B', reason: 'Unknown', requestId: id }), /reason/);
  await assert.rejects(() => service.providerCheckin({ pin: '1234', initials: '', requestId: id }), /initials/);
  await assert.rejects(() => service.visitorCheckin({ first: 'A', last: 'B', reason: 'Tour', requestId: 'not-an-id' }), /request ID/);
});

test('persistent rate limit blocks attempts and fails closed on storage errors', async () => {
  let entity;
  const table = {
    async getEntity() {
      if (!entity) throw Object.assign(new Error('missing'), { statusCode: 404 });
      return entity;
    },
    async createEntity(value) { entity = { ...value, etag: '1' }; },
    async updateEntity(value, mode, options) {
      assert.equal(mode, 'Replace');
      assert.equal(options.etag, '1');
      entity = value;
    },
  };
  for (let i = 0; i < 30; i++) await consumeRateLimit(table, 0);
  await assert.rejects(() => consumeRateLimit(table, 0), error => error.status === 429);
  await assert.rejects(() => consumeRateLimit({ getEntity: async () => { throw new Error('offline'); } }, 0), /offline/);
});
