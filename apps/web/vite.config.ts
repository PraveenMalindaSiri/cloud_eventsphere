import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error Node build guard has no separate declaration file.
import { validatePublicSettings } from '../../scripts/frontend-safety.mjs';

export default defineConfig(({ mode }) => {
  const hosted = process.env.EVENTSPHERE_HOSTED_BUILD === '1';
  const env = hosted
    ? validatePublicSettings(
        Object.fromEntries(
          Object.entries(process.env).filter(([key]) =>
            key.startsWith('VITE_'),
          ),
        ),
      )
    : loadEnv(mode, process.cwd(), '');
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
    envDir: hosted ? false : undefined,
    plugins: [
      react(),
      {
        name: 'browser-auth-boundary',
        transform(_code, id) {
          const module = id.replaceAll('\\', '/');
          if (
            /\/(?:credential-provider-(?:node|env|ini|process|sso|web-identity|imds)|node-config-provider)\//.test(
              module,
            ) ||
            /\/(?:services|support)\//.test(module)
          ) {
            throw new Error(
              'Server/operator module forbidden in browser build',
            );
          }
          return null;
        },
      },
    ],
    build: {
      rolldownOptions: {
        output: {
          // Browser SDK chunks can be named index.browser. Retain the existing
          // flat safe asset allowlist by normalising build names, not its guard.
          chunkFileNames: (chunk) =>
            `assets/${chunk.name.replace(/[^A-Za-z0-9_-]/g, '-')}-[hash].js`,
        },
      },
    },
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
