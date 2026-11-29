import { ENABLE_FULL_META } from './src/game/features.ts';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

type PortalId = 'crazy' | 'yandex';

const PORTAL_SDK_SRC: Record<PortalId, string> = {
  crazy: 'https://sdk.crazygames.com/crazygames-sdk-v3.js',
  yandex: '/sdk.js',
};

function readPortal(): PortalId | undefined {
  const raw = (process.env.VITE_PORTAL ?? '').trim().toLowerCase();
  if (raw === 'crazy' || raw === 'crazygames') return 'crazy';
  if (raw === 'yandex' || raw === 'yandexgames') return 'yandex';
  return undefined;
}

/**
 * Injects the portal SDK <script> into index.html ONLY for that portal build.
 * Default, Android and Cloudflare builds get neither script.
 */
function portalSdkPlugin(portal: PortalId | undefined): Plugin {
  return {
    name: 'havenblocks-portal-sdk',
    apply: 'build',
    transformIndexHtml(html) {
      if (!portal) return html;
      const tag = `<script src="${PORTAL_SDK_SRC[portal]}"></script>`;
      return html.replace('</head>', `    ${tag}\n  </head>`);
    },
  };
}

export default defineConfig(() => {
  const portal = readPortal();
  return {
    base: './',
    build: {
      // Portal builds get their own output folder; default build stays dist/.
      outDir: portal ? `dist-${portal}` : 'dist',
    },
    plugins: [
      portalSdkPlugin(portal),
      react(),
      tailwindcss(),
      // Portal ZIPs are served by the portal itself: a service worker would
      // fight their CDN and cache-busting, so PWA installation stays on the
      // website / Android builds only.
      !portal &&
        VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'auto',
        devOptions: {
          enabled: true,
          type: 'module',
        },
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'privacy.html',
        ],
        manifest: {
          id: './',
          name: 'HavenBlocks',
          short_name: 'HavenBlocks',
          description:
            'An honest 8×8 block puzzle with Endless Zen, Daily Honest Seed, and zero forced ads.',
          lang: 'en',
          dir: 'ltr',
          categories: ['games', 'puzzle'],
          prefer_related_applications: false,
          theme_color: '#1F3A34',
          background_color: '#1F3A34',
          display: 'standalone',
          orientation: 'portrait',
          start_url: './',
          scope: './',
          launch_handler: {
            client_mode: 'focus-existing',
          },
          shortcuts: [
            {
              name: 'Daily Honest Seed',
              short_name: 'Daily Puzzle',
              description: "Play today's deterministic date-seeded board",
              url: './?daily=1',
              icons: [{ src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            ...(ENABLE_FULL_META ? [{
              name: 'My Cozy Haven',
              short_name: 'My Haven',
              description: 'Decorate your rooms and visit your companion pet',
              url: './?haven=1',
              icons: [{ src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            }] : []),
          ],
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
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,ogg,txt}'],
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigateFallback: 'index.html',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(
            import.meta.dirname,
            portal ? `dist-${portal}` : 'dist'
          );
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
