import { createHmac } from 'node:crypto';

export class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function text(value, label, max = 120) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new InputError(`Enter a valid ${label}.`);
  }
  return value.trim();
}

export function pin(value) {
  if (typeof value !== 'string' || !/^\d{4}$/.test(value)) {
    throw new InputError('Enter a four-digit PIN.');
  }
  return value;
}

export function pinKey(value, secret) {
  return createHmac('sha256', secret).update(`pin:${pin(value)}`).digest('hex');
}

export function visitorKey(first, last, secret) {
  const name = `${text(first, 'first name')}\u0000${text(last, 'last name')}`
    .normalize('NFKC').toLowerCase();
  return createHmac('sha256', secret).update(`visitor:${name}`).digest('hex');
}

export function providerInput(body) {
  const name = text(body.name, 'full name');
  const email = text(body.email, 'email address', 254);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new InputError('Enter a valid email address.');
  return { name, email, company: text(body.company, 'company'), pin: pin(body.pin) };
}

export function visitorInput(body) {
  const reasons = ['Tour', 'Interview', 'Observation', 'Meeting', 'Maintenance', 'Other'];
  const first = text(body.first, 'first name');
  const last = text(body.last, 'last name');
  if (!reasons.includes(body.reason)) throw new InputError('Select a reason for your visit.');
  return { first, last, reason: body.reason };
}

export function initials(value) {
  return text(value, 'client initials', 100);
}

export function requestId(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new InputError('Invalid request ID.');
  }
  return value.toLowerCase();
}
