import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const target = process.argv[2];
// Each target uploads only its own values from web/.env.
const targets = {
  github: ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'],
  gitlab: ['GITLAB_CLIENT_ID', 'GITLAB_CLIENT_SECRET'],
  'first-member': ['FIRST_MEMBER_EMAIL'],
};
if (!Object.hasOwn(targets, target)) {
  console.error('Usage: npm run secrets:gitlab, npm run secrets:github or npm run secrets:first-member');
  process.exit(1);
}

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (!existsSync(envFile)) {
  console.error('Create web/.env from web/.env.example and add the values first.');
  process.exit(1);
}
const values = parseEnv(readFileSync(envFile, 'utf8'));

const names = targets[target];
const missing = names.filter(name => !values[name]?.trim());
if (missing.length) {
  console.error(`Set ${missing.join(' and ')} in web/.env before running this command.`);
  process.exit(1);
}

const cf = fileURLToPath(new URL('../node_modules/.bin/cf', import.meta.url));
const childEnv = { ...process.env, CLOUDFLARE_ACCOUNT_ID: '00000000000000000000000000000000' };
for (const name of ['TOKEN_ENCRYPTION_KEY', 'FIRST_MEMBER_EMAIL', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'GITLAB_CLIENT_ID', 'GITLAB_CLIENT_SECRET', 'GITHUB_WEBHOOK_SECRET', 'GITLAB_WEBHOOK_SECRET']) {
  delete childEnv[name];
}

const directory = mkdtempSync(join(tmpdir(), 'weaver-oauth-'));
try {
  const bodyFile = join(directory, 'secrets.json');
  writeFileSync(bodyFile, JSON.stringify({
    secrets: Object.fromEntries(names.map(name => [name, { type: 'secret_text', text: values[name].trim() }])),
  }), { mode: 0o600 });
  const result = spawnSync(cf, ['workers', 'secrets', 'bulk', '--worker', 'weaver-web', '--file', bodyFile], {
    encoding: 'utf8',
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error) console.error(`Could not run Cloudflare CLI: ${result.error.message}`);
  if (result.status === 0) console.log(`${names.join(' and ')} uploaded to weaver-web.`);
  else if (result.stderr) console.error(result.stderr.trim());
  process.exitCode = result.error ? 1 : result.status ?? 1;
} finally {
  rmSync(directory, { recursive: true, force: true });
}
