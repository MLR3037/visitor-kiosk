const GRAPH = 'https://graph.microsoft.com/v1.0';

export class GraphError extends Error {
  constructor(status, code) {
    super(`Microsoft Graph request failed (${status}, ${code || 'unknown'}).`);
    this.status = status;
    this.code = code;
  }
}

export function createGraph(credential, siteId) {
  const base = `/sites/${encodeURIComponent(siteId)}/lists`;

  async function request(path, options = {}) {
    const token = await credential.getToken('https://graph.microsoft.com/.default');
    if (!token?.token) throw new Error('Unable to obtain a Microsoft Graph token.');
    const response = await fetch(path.startsWith('https://') ? path : GRAPH + path, {
      ...options,
      headers: {
        Authorization: `Bearer ${token.token}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });
    if (!response.ok) {
      let code;
      try { code = (await response.json()).error?.code; } catch { code = undefined; }
      throw new GraphError(response.status, code);
    }
    return response.status === 204 ? null : response.json();
  }

  function listPath(listId) {
    return `${base}/${encodeURIComponent(listId)}/items`;
  }

  return {
    async find(listId, field, value) {
      if (!/^[A-Za-z][A-Za-z0-9]*$/.test(field)) throw new Error('Invalid field name.');
      const filter = `fields/${field} eq '${value.replaceAll("'", "''")}'`;
      let next = `${listPath(listId)}?$expand=fields&$filter=${encodeURIComponent(filter)}&$top=200`;
      const items = [];
      while (next) {
        if (next.startsWith('https://') && !next.startsWith(`${GRAPH}/`)) throw new Error('Invalid Graph pagination URL.');
        const page = await request(next);
        items.push(...page.value);
        next = page['@odata.nextLink'];
      }
      return items;
    },
    create(listId, fields) {
      return request(listPath(listId), { method: 'POST', body: JSON.stringify({ fields }) });
    },
    update(listId, id, fields, etag) {
      if (!etag) throw new Error('Cannot update a visit without an ETag.');
      return request(`${listPath(listId)}/${encodeURIComponent(id)}/fields`, {
        method: 'PATCH',
        headers: { 'If-Match': etag },
        body: JSON.stringify(fields),
      });
    },
  };
}
