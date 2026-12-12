// An explicit source allowlist plus exclusions: neither Git tracking nor ignore
// status alone establishes that a file is safe to export.
const roots = new Set([
  'apps',
  'services',
  'support',
  'contracts',
  'scripts',
  'tests',
  'docs',
  'infra',
  'data',
]);
const rootFiles = new Set([
  'package.json',
  'package-lock.json',
  'README.md',
  'AGENTS.md',
  '.editorconfig',
  '.gitattributes',
  '.gitignore',
  '.npmrc',
  '.nvmrc',
  '.node-version',
  '.prettierignore',
  '.prettierrc.json',
  'eslint.config.mjs',
  'tsconfig.base.json',
]);
// Only these reviewed workflows may enter exports from the hidden GitHub root.
const workflowSources = new Set([
  '.github/workflows/ci.yml',
  '.github/workflows/aws-session.yml',
]);
const blockedDirectories = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.cache',
  '.local',
  '.terraform',
  '.aws',
  '.sam',
  '.aws-sam',
  '.codex',
  '.agents',
  '.vite',
  '.turbo',
  '.next',
  'playwright-report',
  'test-results',
  'logs',
  'screenshots',
  'exports',
  'backups',
  'state',
  'volumes',
  'mysql',
  'postgres',
  'localstack',
]);

export function sourcePathAllowed(member, directory = false) {
  const normalized = member.replaceAll('\\', '/');
  const parts = normalized.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..'))
    return false;
  if (parts[0] === '.github')
    return directory
      ? ['.github', '.github/workflows'].includes(normalized)
      : workflowSources.has(normalized);
  const lower = parts.map((part) => part.toLowerCase());
  if (lower.some((part) => blockedDirectories.has(part))) return false;
  if (
    lower[0] === 'support' &&
    parts.length > 1 &&
    lower[1] !== 'attendee-registration'
  )
    return false;
  if (lower[0] === 'infra' && lower[1] === 'local') return false;
  if (lower[0] === 'docs' && lower[1] === 'phases') return false;
  const name = lower.at(-1);
  if (name.startsWith('.env') && name !== '.env.example') return false;
  if (/\.tfvars(?:\.json)?$/.test(name)) return false;
  if (/(?:token|secret|credential)/i.test(name)) return false;
  if (
    /\.(?:zip|7z|rar|tar|gz|tgz|log|tsbuildinfo|tfstate|tfplan|plan|db|sqlite|sqlite3|pem|key|pfx|p12|bak|backup)(?:\.|$)/i.test(
      name,
    )
  )
    return false;
  if (
    name.startsWith('terraform.tfstate') ||
    name === 'crash.log' ||
    name.startsWith('crash.')
  )
    return false;
  if (parts.length === 1)
    return directory ? roots.has(parts[0]) : rootFiles.has(member);
  if (!roots.has(parts[0])) return false;
  if (directory) return true;
  if (name === '.terraform.lock.hcl' || name === '.env.example') return true;
  return /\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|css|html|svg|txt|yaml|yml|toml|tf|tfvars\.example|hcl|sh|ps1)$/.test(
    name,
  );
}
