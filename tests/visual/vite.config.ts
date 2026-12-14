// Local UI preview only: renders the signed-in app against stubbed auth so screens can be reviewed
// and screenshotted. Never used by `npm run build`. Run: npx vite --config tests/visual/vite.config.ts
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

const root = path.resolve(__dirname, '../..');

export default defineConfig({
  root,
  plugins: [
    {
      name: 'ui-preview-auth-stubs',
      enforce: 'pre',
      resolveId(source) {
        if (source === 'firebase/auth') return path.join(__dirname, 'auth-stub.ts');
        if (/(^|\/)lib\/firebase$/.test(source)) return path.join(__dirname, 'firebase-stub.ts');
        if (source === 'virtual:pwa-register' || source === 'virtual:pwa-register/react') return '\0pwa-stub';
        return null;
      },
      load: (id) => (id === '\0pwa-stub' ? 'export const registerSW = () => () => {}; export const useRegisterSW = () => ({ needRefresh: [false, () => {}], offlineReady: [false, () => {}], updateServiceWorker: () => {} });' : null),
    },
    react(),
    tailwindcss(),
  ],
  server: { port: 4173, strictPort: true, hmr: false, watch: null },
});
