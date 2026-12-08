import vue from '@vitejs/plugin-vue';
import { defineConfig, type ProxyOptions } from 'vite';

// In dev, the API and the artifacts come from a running `stripbay serve`, on the port given explicitly
// with STRIPBAY_PORT: the owner's real server (7878) is never reached by accident.
export default defineConfig(({ command }) => ({
  plugins: [vue()],
  server: command === 'serve' ? { proxy: proxies(stripbayTarget()) } : {},
}));

function stripbayTarget(): string {
  const port = process.env.STRIPBAY_PORT;
  if (!port)
    throw new Error('Set STRIPBAY_PORT to the port of the stripbay server to develop against (7879 for the demo)');
  return `http://localhost:${port}`;
}

function proxies(target: string): Record<string, ProxyOptions> {
  return { '/api': stripbayProxy(target), '/artifacts': stripbayProxy(target), '/pins': stripbayProxy(target) };
}

// The stripbay server refuses writes whose Origin is not its own. Requests from the Vite page get the
// server's origin; any other Origin goes through unchanged, so the server still refuses cross-site writes.
function stripbayProxy(target: string): ProxyOptions {
  return {
    target,
    changeOrigin: true,
    configure: (proxy) =>
      proxy.on('proxyReq', (proxyRequest, request) => {
        if (request.headers.origin === `http://${request.headers.host}`) proxyRequest.setHeader('origin', target);
      }),
  };
}
