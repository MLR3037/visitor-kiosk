import { InputError } from './validation.js';

export async function consumeRateLimit(table, now = Date.now()) {
  const bucket = Math.floor(now / 300_000).toString();
  for (let attempt = 0; attempt < 8; attempt++) {
    let entity;
    try {
      entity = await table.getEntity('kiosk', bucket);
    } catch (error) {
      if (error.statusCode !== 404) throw error;
      try {
        await table.createEntity({ partitionKey: 'kiosk', rowKey: bucket, count: 1 });
        return;
      } catch (createError) {
        if (createError.statusCode === 409) continue;
        throw createError;
      }
    }
    if (entity.count >= 30) {
      throw new InputError('Too many requests. Please wait a few minutes or ask the front desk.', 429);
    }
    try {
      await table.updateEntity({ ...entity, count: entity.count + 1 }, 'Replace', { etag: entity.etag });
      return;
    } catch (error) {
      if (error.statusCode !== 412 && error.statusCode !== 404) throw error;
    }
  }
  throw new Error('Unable to update the rate limit.');
}
