import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// The weather map layer shares data with its workers through
// SharedArrayBuffer, which browsers only allow on "cross-origin isolated"
// pages. These two headers turn that on. Cloudflare Pages gets the same
// headers from public/_headers.
const crossOriginIsolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    // Web app manifest and service worker (Week 8). The service worker keeps
    // the app shell (HTML, code, the map layer's workers and decoder, icons)
    // on the phone. Week 11 adds the basemap and the run lookups (below), so
    // with no connection the app opens on a map with the last run's label.
    // Weather files aren't kept here: since Week 12 the map layer keeps
    // the pieces it reads in its own cache (see map/omProtocol.ts). IEM
    // reflectivity tiles are kept here (below).
    VitePWA({
      // A new version takes over on its own: when a push is deployed, the
      // next open loads it and the page reloads once (see main.tsx).
      registerType: 'autoUpdate',
      injectRegister: false,
      manifest: {
        id: '/',
        // Named Pocket Met in Week 11 (was the working title Model Viewer)
        name: 'Pocket Met',
        short_name: 'Pocket Met',
        description:
          'Weather model maps (HRRR, GFS, ECMWF) for people who read the models themselves.',
        lang: 'en',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        // Not locked: landscape isn't designed but must still work (Week 7)
        orientation: 'any',
        // `surface` (status bar on Android) and `background` (splash screen)
        theme_color: '#FFFFFF',
        background_color: '#F4F4F2',
        // The Pocket Met icon (Week 11), drawn from the Figma master
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Take over as soon as a new version is installed. registerType
        // 'autoUpdate' only turns these on when the plugin injects its own
        // register script; we register in main.tsx (injectRegister: false),
        // so without them a new version waited until every copy of the app
        // was closed (found Week 9).
        skipWaiting: true,
        clientsClaim: true,
        // Includes MapLibre's worker (.mjs) and the map layer's WebAssembly decoder
        globPatterns: ['**/*.{js,mjs,css,html,wasm,svg,png}'],
        // MapLibre and the decoder are over Workbox's 2 MB default
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        // Any address (?model=gfs&...) opens the cached page
        navigateFallback: 'index.html',
        runtimeCaching: [
          // Basemap style, tiles, fonts and sprites (OpenFreeMap): shown from
          // the phone, then refreshed in the background. Offline, the map
          // still draws wherever it was looked at before (Week 11).
          {
            urlPattern: /^https:\/\/tiles\.openfreemap\.org\//,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'basemap',
              expiration: { maxEntries: 400, maxAgeSeconds: 30 * 24 * 3600 },
              cacheableResponse: { statuses: [200] },
            },
          },
          // IEM reflectivity tiles (Week 12): each address names its HRRR
          // run and minute, so a tile never changes and can be served from
          // the phone. Fetched ahead for the next hour (map/prefetchTiles.ts),
          // and kept for stepping back and for offline.
          {
            urlPattern:
              /^https:\/\/mesonet\.agron\.iastate\.edu\/cache\/tile\.py\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'reflectivity',
              expiration: { maxEntries: 600, maxAgeSeconds: 2 * 24 * 3600 },
              cacheableResponse: { statuses: [200] },
            },
          },
          // Run lookups (latest.json): always asked for fresh, with the last
          // answer kept for when there's no connection.
          {
            urlPattern: /\/data_spatial\/[^/]+\/latest\.json$/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'runs',
              expiration: { maxEntries: 20 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  server: { headers: crossOriginIsolation },
  preview: { headers: crossOriginIsolation },
  // The map layer loads its worker and WebAssembly files from next to its
  // own code. Vite's dependency pre-bundling would move the code and break
  // those paths, so leave this package as it is.
  optimizeDeps: { exclude: ['@openmeteo/weather-map-layer'] },
})
