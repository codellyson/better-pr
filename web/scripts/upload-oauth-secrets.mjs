import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const provider = process.argv[2];
if (!['github', 'gitlab'].includes(provider)) {
  console.error('Usage: npm run secrets:gitlab or npm run secrets:github');
  process.exit(1);
}

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (!existsSync(envFile)) {
  console.error('Create web/.env from web/.env.example and add the OAuth credentials first.');
  process.exit(1);
}
const values = parseEnv(readFileSync(envFile, 'utf8'));

const prefix = provider.toUpperCase();
const idName = `${prefix}_CLIENT_ID`;
const secretName = `${prefix}_CLIENT_SECRET`;
const clientId = values[idName]?.trim();
const clientSecret = values[secretName]?.trim();
if (!clientId || !clientSecret) {
  console.error(`Set ${idName} and ${secretName} in web/.env before running this command.`);
  process.exit(1);
}

const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || values.CLOUDFLARE_ACCOUNT_ID;
if (!accountId) {
  console.error('Set CLOUDFLARE_ACCOUNT_ID in web/.env before running this command.');
  process.exit(1);
}

const cf = fileURLToPath(new URL('../node_modules/.bin/cf', import.meta.url));
const childEnv = { ...process.env, CLOUDFLARE_ACCOUNT_ID: accountId };
for (const name of ['TOKEN_ENCRYPTION_KEY', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'GITLAB_CLIENT_ID', 'GITLAB_CLIENT_SECRET', 'GITHUB_WEBHOOK_SECRET', 'GITLAB_WEBHOOK_SECRET']) {
  delete childEnv[name];
}

const directory = mkdtempSync(join(tmpdir(), 'better-pr-oauth-'));
try {
  const bodyFile = join(directory, 'secrets.json');
  writeFileSync(bodyFile, JSON.stringify({
    secrets: {
      [idName]: { type: 'secret_text', text: clientId },
      [secretName]: { type: 'secret_text', text: clientSecret },
    },
  }), { mode: 0o600 });
  const result = spawnSync(cf, ['workers', 'secrets', 'bulk', '--worker', 'better-pr', '--file', bodyFile], {
    encoding: 'utf8',
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error) console.error(`Could not run Cloudflare CLI: ${result.error.message}`);
  if (result.status === 0) console.log(`${prefix} OAuth credentials uploaded to better-pr.`);
  else if (result.stderr) console.error(result.stderr.trim());
  process.exitCode = result.error ? 1 : result.status ?? 1;
} finally {
  rmSync(directory, { recursive: true, force: true });
}
