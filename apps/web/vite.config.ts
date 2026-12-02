import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const proxy = Object.fromEntries(
    ['catalogue', 'reservation', 'ticketing'].map((service, index) => [
      `/api/v1/${service}`,
      {
        target:
          env[`${service.toUpperCase()}_PROXY_TARGET`] ??
          `http://127.0.0.1:${3001 + index}`,
        prependPath: true,
        changeOrigin: true,
      },
    ]),
  );
  return {
    plugins: [react()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy,
      fs: {
        deny: [
          '.env',
          '.env.*',
          '*.{crt,pem}',
          '**/.git/**',
          '**/.local/**',
          '**/.aws/**',
          '**/*.tfstate*',
          '**/*.tfvars*',
          '**/docs/phases/**',
        ],
      },
    },
  };
});
