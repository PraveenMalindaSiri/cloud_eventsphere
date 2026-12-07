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
    : loadEnv(mode, process.cwd(), 'VITE_');
  const deployment = env.VITE_DEPLOYMENT_ENV;
  if (deployment && deployment !== 'aws' && deployment !== 'preview')
    throw new Error('Unsupported frontend deployment mode');
  const target = process.env.EVENTSPHERE_AWS_GATEWAY_TARGET;
  if (target) {
    const gateway = new URL(target);
    const region = String(env.VITE_AWS_REGION ?? '');
    if (
      hosted ||
      deployment !== 'aws' ||
      !/^[a-z]{2}(?:-[a-z]+){1,2}-[1-9]$/.test(region) ||
      /^(cn-|us-gov-|us-iso)/.test(region) ||
      gateway.protocol !== 'https:' ||
      gateway.port ||
      gateway.username ||
      gateway.password ||
      gateway.search ||
      gateway.hash ||
      gateway.pathname !== '/pilot' ||
      !new RegExp(
        `^[a-z0-9]+\\.execute-api\\.${region}\\.amazonaws\\.com$`,
      ).test(gateway.hostname)
    )
      throw new Error('AWS frontend requires a validated regional Gateway');
  } else if (!hosted && deployment === 'aws') {
    throw new Error('Use aws:infra -- web for AWS-backed development');
  }
  const proxy = target
    ? Object.fromEntries(
        ['catalogue', 'reservation', 'ticketing'].map((service) => [
          `/api/v1/${service}`,
          {
            target,
            prependPath: true,
            changeOrigin: true,
          },
        ]),
      )
    : undefined;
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
