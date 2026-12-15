import { GraphError } from './graph.js';
import { InputError, initials, pinKey, providerInput, requestId, visitorInput, visitorKey } from './validation.js';

export function createService({ graph, providersList, visitsList, secret, timeZone, now = () => new Date() }) {
  const dateFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  });

  async function provider(value) {
    const matches = await graph.find(providersList, 'PinKey', pinKey(value, secret));
    if (matches.length !== 1) throw new InputError('Unable to find that PIN. Please try again or ask the front desk.', 404);
    return matches[0];
  }

  async function createVisit(id, fields) {
    const existing = await graph.find(visitsList, 'RequestId', id);
    if (existing.length) return existing[0].fields;
    const time = now();
    try {
      const item = await graph.create(visitsList, {
        ...fields,
        RequestId: id,
        CheckInTime: time.toISOString(),
        CheckInDate: dateFormatter.format(time),
        VisitStatus: 'Checked in',
      });
      return item.fields;
    } catch (error) {
      if (error instanceof GraphError && (error.status === 400 || error.status === 409)) {
        const duplicate = await graph.find(visitsList, 'RequestId', id);
        if (duplicate.length) return duplicate[0].fields;
      }
      throw error;
    }
  }

  async function checkout(key) {
    const visits = await graph.find(visitsList, 'LookupKey', key);
    const open = visits.filter(item => item.fields.VisitStatus === 'Checked in' && !item.fields.CheckOutTime);
    if (open.length !== 1) {
      throw new InputError('Unable to complete checkout. Please ask the front desk for assistance.', 409);
    }
    try {
      await graph.update(visitsList, open[0].id, {
        CheckOutTime: now().toISOString(), VisitStatus: 'Checked out',
      }, open[0].eTag || open[0]['@odata.etag']);
    } catch (error) {
      if (error instanceof GraphError && error.status === 412) {
        throw new InputError('This visit changed. Please ask the front desk for assistance.', 409);
      }
      throw error;
    }
    return { ok: true };
  }

  return {
    async register(body) {
      const input = providerInput(body);
      const key = pinKey(input.pin, secret);
      try {
        await graph.create(providersList, {
          Title: input.name, Email: input.email, Company: input.company, PinKey: key,
        });
      } catch (error) {
        if (error instanceof GraphError && (error.status === 400 || error.status === 409)) {
          const matches = await graph.find(providersList, 'PinKey', key);
          if (matches.length) throw new InputError('That PIN is unavailable. Please choose another.', 409);
        }
        throw error;
      }
      return { ok: true };
    },
    async providerCheckin(body) {
      const id = requestId(body.requestId);
      const clientInitials = initials(body.initials);
      const person = await provider(body.pin);
      const fields = await createVisit(id, {
        Title: person.fields.Title, VisitorType: 'Outside provider',
        Company: person.fields.Company, ClientInitials: clientInitials,
        LookupKey: `p:${person.id}`,
      });
      return { name: fields.Title, type: fields.VisitorType, date: fields.CheckInDate };
    },
    async visitorCheckin(body) {
      const id = requestId(body.requestId);
      const person = visitorInput(body);
      const fields = await createVisit(id, {
        Title: `${person.first} ${person.last}`, VisitorType: 'Visitor',
        Reason: person.reason, LookupKey: `v:${visitorKey(person.first, person.last, secret)}`,
      });
      return { name: fields.Title, type: fields.VisitorType, date: fields.CheckInDate };
    },
    async providerCheckout(body) {
      const person = await provider(body.pin);
      return checkout(`p:${person.id}`);
    },
    async visitorCheckout(body) {
      return checkout(`v:${visitorKey(body.first, body.last, secret)}`);
    },
  };
}
