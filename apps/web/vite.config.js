import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Content-Security-Policy for production builds (meta tag; the hosting web server should also send it
 * as a header together with frame-ancestors / HSTS, which a meta tag cannot carry).
 * Not applied to the dev server: Vite's hot-reload needs inline scripts.
 *   - scripts only from our own origin (no inline/eval) — blocks injected scripts even if XSS slips in
 *   - styles allow 'unsafe-inline' because charts set style attributes
 *   - data: / blob: images and blob: frames for the PDFs/Excel the app opens
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function securityHeaders() {
  return {
    name: 'mc-security-headers',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />\n    <meta name="referrer" content="no-referrer" />`,
      );
    },
  };
}

const VENDOR_CHUNKS = {
  react: ['react', 'react-dom', 'react-router', 'react-router-dom', 'scheduler'],
  charts: ['recharts', 'd3-', 'victory-vendor'],
  query: ['@tanstack', 'react-hook-form', 'zod'],
};

export default defineConfig({
  plugins: [react(), tailwindcss(), securityHeaders()],
  build: {
    sourcemap: false, // don't ship source code to browsers in production
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          for (const [chunk, pkgs] of Object.entries(VENDOR_CHUNKS)) {
            if (pkgs.some((p) => id.includes(`/node_modules/${p}`))) return chunk;
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5174,
    // Listen on the local network so phones/tablets on the same Wi-Fi can open the dev server.
    host: true,
    proxy: {
      // xfwd passes the phone's real IP to the API (trusted only from loopback) so per-device
      // rate limiting works instead of every device sharing the proxy's address.
      // API_TARGET lets a second copy (e.g. browser tests on their own database) use another API.
      '/api': { target: process.env.API_TARGET ?? 'http://127.0.0.1:4100', xfwd: true },
    },
  },
});
