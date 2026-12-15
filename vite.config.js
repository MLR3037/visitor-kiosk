import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { validateFlowUrls } from './src/flowApi.js';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const urls = {
    register: env.VITE_FLOW_REGISTER,
    'provider-checkin': env.VITE_FLOW_PROVIDER_CHECKIN,
    'visitor-checkin': env.VITE_FLOW_VISITOR_CHECKIN,
    'provider-checkout': env.VITE_FLOW_PROVIDER_CHECKOUT,
    'visitor-checkout': env.VITE_FLOW_VISITOR_CHECKOUT,
  };
  if (Object.values(urls).some(Boolean)) validateFlowUrls(urls);
  return {
    base: './',
    plugins: [react()],
    server: { port: 5173, strictPort: true },
  };
});
