import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Offline-first: in a real outage the Wi-Fi router is down too, so the app shell, fonts and
// last weather data must already be on the device.
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022' },
  plugins: [VitePWA({
    registerType: 'autoUpdate',
    manifest: false,
    workbox: {
      globPatterns: ['**/*.{js,css,html,svg,woff2,json,webmanifest}'],
      runtimeCaching: [{ urlPattern: /^https:\/\/(api|archive-api)\.open-meteo\.com\//, handler: 'NetworkFirst', options: { cacheName: 'weather', expiration: { maxEntries: 20 } } }],
    },
  })],
});
