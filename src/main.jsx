import React from 'react';
import { createRoot } from 'react-dom/client';
import { InteractionRequiredAuthError, PublicClientApplication } from '@azure/msal-browser';
import { createFlowApi, validateFlowUrls } from './flowApi.js';
import App from './App.jsx';
import logo from './assets/evoke-logo.png';
import './style.css';

const { VITE_TENANT_ID, VITE_CLIENT_ID } = import.meta.env;
const urls = {
  register: import.meta.env.VITE_FLOW_REGISTER,
  'provider-checkin': import.meta.env.VITE_FLOW_PROVIDER_CHECKIN,
  'visitor-checkin': import.meta.env.VITE_FLOW_VISITOR_CHECKIN,
  'provider-checkout': import.meta.env.VITE_FLOW_PROVIDER_CHECKOUT,
  'visitor-checkout': import.meta.env.VITE_FLOW_VISITOR_CHECKOUT,
};
const configured = VITE_TENANT_ID && VITE_CLIENT_ID && Object.values(urls).every(Boolean);
const root = createRoot(document.getElementById('root'));

if (!configured) {
  root.render(<main className="card"><h1>Setup required</h1><p>Configure the kiosk before using it. See the project setup instructions.</p></main>);
} else {
  const msal = new PublicClientApplication({
    auth: {
      clientId: VITE_CLIENT_ID,
      authority: `https://login.microsoftonline.com/${VITE_TENANT_ID}`,
      redirectUri: window.location.origin + window.location.pathname,
    },
    cache: { cacheLocation: 'sessionStorage' },
  });
  const scopes = ['https://service.flow.microsoft.com//.default'];

  async function start() {
    validateFlowUrls(urls);
    await msal.initialize();
    const response = await msal.handleRedirectPromise();
    if (response?.account) msal.setActiveAccount(response.account);
    const account = msal.getActiveAccount() || msal.getAllAccounts()[0];
    if (!account) {
      root.render(<main className="card"><header><img className="brand-logo" src={logo} alt="Evoke Behavioral Health" /><h1>Evoke Visitor Check-In</h1></header><p>A staff member must sign in to prepare this iPad.</p><button onClick={() => msal.loginRedirect({ scopes }).catch(showError)}>Staff sign in</button></main>);
      return;
    }

    const api = createFlowApi(urls, async () => {
      let token;
      try {
        token = await msal.acquireTokenSilent({ account, scopes });
      } catch (error) {
        if (error instanceof InteractionRequiredAuthError) {
          await msal.acquireTokenRedirect({ account, scopes });
        }
        throw error;
      }
      return token.accessToken;
    });
    const switchAccount = () => msal.loginRedirect({ scopes, prompt: 'select_account' }).catch(showError);
    root.render(<App api={api} onSwitchAccount={switchAccount} />);
  }

  function showError(error) {
    console.error('Kiosk sign-in failed:', error);
    root.render(<main className="card"><h1>Unable to start</h1><p>Staff: check the kiosk configuration and sign in again.</p><button onClick={() => window.location.reload()}>Try again</button></main>);
  }
  start().catch(showError);
}
