const actions = ['register', 'provider-checkin', 'visitor-checkin', 'provider-checkout', 'visitor-checkout'];

export function validateFlowUrls(urls) {
  for (const action of actions) {
    let url;
    try {
      url = new URL(urls[action]);
    } catch {
      throw new Error(`Configure a valid URL for ${action}.`);
    }
    if (url.protocol !== 'https:' || url.username || url.password ||
        !/(^|\.)(powerplatform\.com|logic\.azure\.com|flow\.microsoft\.com)$/i.test(url.hostname)) {
      throw new Error(`The URL for ${action} must be a Microsoft Power Automate HTTPS endpoint.`);
    }
    if ([...url.searchParams.keys()].some(key => /^(sig|signature|code|token|access_token|client_secret)$/i.test(key))) {
      throw new Error(`The URL for ${action} contains a possible access key. Use a URL restricted to specific users without a signature.`);
    }
  }
}

export function createFlowApi(urls, getToken, send = fetch) {
  validateFlowUrls(urls);
  return async (action, body) => {
    if (!Object.hasOwn(urls, action) || !actions.includes(action)) throw new Error('Unknown kiosk action.');
    const token = await getToken();
    const response = await send(urls[action], {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error('The flow returned an invalid response. Ask the front desk to check the list before trying again.');
    }
    if (!response.ok) {
      throw new Error(typeof result?.error === 'string' ? result.error : 'The request failed. Ask the front desk to check the list before trying again.');
    }
    if (action.endsWith('checkin')) {
      if (typeof result?.name !== 'string' || !result.name.trim() ||
          typeof result.type !== 'string' || !result.type.trim() ||
          typeof result.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(result.date)) {
        throw new Error('Check-in may have been saved, but badge details were missing. Ask the front desk to check the list before retrying.');
      }
    } else if (result?.ok !== true) {
      throw new Error('The flow returned an unexpected response. Ask the front desk to check the list before trying again.');
    }
    return result;
  };
}
