import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/paanagam-intelligence/',
          name: 'Paanagam Intelligence',
          short_name: 'Paanagam',
          description:
            'Paanagam Café unified restaurant intelligence, analytics, marketing, reviews, local SEO, and encrypted backup workspace.',
          theme_color: '#3B261C',
          background_color: '#FFF8E7',
          display: 'standalone',
          orientation: 'portrait',
          scope: '/',
          start_url: '/',
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          globIgnores: ['**/assets/aistudio/**', '**/*.map'],
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/assets\//,
            /^\/auth\//,
            /^\/webhook(?:\/|$)/,
            /^\/valayapatty-cafe(?:\/|$)/,
            /^\/robots\.txt$/,
            /^\/sitemap\.xml$/,
          ],
          runtimeCaching: [
            {
              urlPattern: ({url}) =>
                url.pathname.startsWith('/api/v1/') &&
                !url.pathname.includes('/backups') &&
                !url.pathname.includes('/auth'),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'paanagam-api-cache',
                networkTimeoutSeconds: 8,
                expiration: {
                  maxEntries: 60,
                  maxAgeSeconds: 60 * 15,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build' as const,
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      // Prevents @vite/client in Vite 8 middlewareMode from attempting a WebSocket
      // connection or throwing SendBeforeConnectError when HMR is disabled.
      {
        name: 'disable-vite-client-ws',
        transform(code: string, id: string) {
          if (id.includes('vite/dist/client/client.mjs')) {
            return code
              .replace(
                /throw new SendBeforeConnectError\("send was called before connect"\);/g,
                'return;'
              )
              .replace(
                /throw new SendBeforeConnectError\("invoke was called before connect"\);/g,
                'return { result: null };'
              )
              .replace(
                /transport\.connect\(createHMRHandler\(handleMessage\)\);/g,
                '/* HMR WebSocket disabled in AI Studio preview */'
              )
              .replace(
                /setupForwardConsoleHandler\(transport,\s*forwardConsole\);/g,
                '/* Console forwarding over WS disabled */'
              );
          }
          return null;
        },
      },
    ],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      holdUntilCrawlEnd: true,
      entries: [
        'index.html',
        'src/main.tsx',
        'src/App.tsx',
        'src/components/**/*.{ts,tsx}',
      ],
      include: [
        'react',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'react-dom',
        'react-dom/client',
        'lucide-react',
        'recharts',
        'd3',
        'jspdf',
        'qrcode',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
      ],
    },
    server: {
      allowedHosts: true as const,
      // HMR & WebSocket are disabled in AI Studio to prevent unreachable WebSocket errors and flickering.
      hmr: false as const,
      ws: false as const,
      watch: null,
    },
  };
});
