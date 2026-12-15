import { app } from '@azure/functions';
import { DefaultAzureCredential } from '@azure/identity';
import { TableClient } from '@azure/data-tables';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { isAuthorizedStaff, parseAllowedObjectIds } from './authorization.js';
import { createGraph } from './graph.js';
import { consumeRateLimit } from './rateLimit.js';
import { createService } from './service.js';
import { InputError } from './validation.js';

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required setting: ${name}`);
  return value;
}

const tenant = required('TENANT_ID');
const audience = required('API_AUDIENCE');
const allowedObjectIds = parseAllowedObjectIds(required('KIOSK_ACCOUNT_OBJECT_IDS'));
const secret = Buffer.from(required('PIN_HMAC_KEY'), 'base64');
if (secret.length < 32) throw new Error('PIN_HMAC_KEY must be at least 32 random bytes, base64 encoded.');
const issuer = `https://login.microsoftonline.com/${tenant}/v2.0`;
const jwks = createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${tenant}/discovery/v2.0/keys`));
const credential = new DefaultAzureCredential();
const table = new TableClient(required('RATE_LIMIT_TABLE_URL'), 'VisitorKioskRateLimits', credential);
const service = createService({
  graph: createGraph(credential, required('SITE_ID')),
  providersList: required('PROVIDERS_LIST_ID'),
  visitsList: required('VISITS_LIST_ID'),
  secret,
  timeZone: required('TIME_ZONE'),
});

const routes = {
  register: service.register,
  'provider-checkin': service.providerCheckin,
  'visitor-checkin': service.visitorCheckin,
  'provider-checkout': service.providerCheckout,
  'visitor-checkout': service.visitorCheckout,
};

app.http('kiosk', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'kiosk/{action}',
  handler: async (request, context) => {
    try {
      const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
      if (!token) return { status: 401, jsonBody: { error: 'Staff sign-in is required.' } };
      let claims;
      try {
        ({ payload: claims } = await jwtVerify(token, jwks, { issuer, audience, algorithms: ['RS256'] }));
      } catch {
        return { status: 401, jsonBody: { error: 'Staff sign-in has expired. Please sign in again.' } };
      }
      if (!isAuthorizedStaff(claims, allowedObjectIds)) {
        return { status: 403, jsonBody: { error: 'This account cannot operate the kiosk.' } };
      }
      const action = routes[request.params.action];
      if (!action || !Object.hasOwn(routes, request.params.action)) {
        return { status: 404, jsonBody: { error: 'Unknown action.' } };
      }
      await consumeRateLimit(table);
      const text = await request.text();
      if (text.length > 4096) throw new InputError('Request is too large.', 413);
      let body;
      try { body = JSON.parse(text); } catch { throw new InputError('Invalid request.'); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new InputError('Invalid request.');
      return { status: 200, jsonBody: await action(body), headers: { 'Cache-Control': 'no-store' } };
    } catch (error) {
      if (error instanceof InputError) return { status: error.status, jsonBody: { error: error.message } };
      context.error('Kiosk operation failed:', error instanceof Error ? error.message : 'Unknown error');
      return { status: 500, jsonBody: { error: 'The request could not be completed. Please ask the front desk.' } };
    }
  },
});
