import vue from '@vitejs/plugin-vue';
import { defineConfig, type ProxyOptions } from 'vite';

// In dev, the API and the artifacts come from a running `docket serve`.
const target = `http://localhost:${process.env.DOCKET_PORT || 7878}`;

export default defineConfig({
  plugins: [vue()],
  server: { proxy: { '/api': docketProxy(), '/artifacts': docketProxy() } },
});

// The docket server refuses writes whose Origin is not its own, and changeOrigin only rewrites Host.
function docketProxy(): ProxyOptions {
  return {
    target,
    changeOrigin: true,
    configure: (proxy) => proxy.on('proxyReq', (request) => request.removeHeader('origin')),
  };
}
