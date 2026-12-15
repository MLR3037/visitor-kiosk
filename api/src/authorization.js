export function parseAllowedObjectIds(value) {
  const ids = typeof value === 'string' ? value.split(',').map(id => id.trim().toLowerCase()) : [];
  if (!ids.length || ids.some(id => !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id))) {
    throw new Error('KIOSK_ACCOUNT_OBJECT_IDS must contain a comma-separated list of Entra user object IDs.');
  }
  return new Set(ids);
}

export function isAuthorizedStaff(claims, allowedObjectIds) {
  return typeof claims.oid === 'string' &&
    allowedObjectIds.has(claims.oid.toLowerCase()) &&
    typeof claims.scp === 'string' &&
    claims.scp.split(' ').includes('access_as_user');
}
