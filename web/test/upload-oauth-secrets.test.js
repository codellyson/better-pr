import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('OAuth secret upload sends only the selected pair to the configured Cloudflare account', () => {
  const root = mkdtempSync(join(tmpdir(), 'weaver-secrets-test-'));
  try {
    const script = join(root, 'scripts/upload-oauth-secrets.mjs');
    const cf = join(root, 'node_modules/.bin/cf');
    mkdirSync(dirname(script), { recursive: true });
    mkdirSync(dirname(cf), { recursive: true });
    copyFileSync(fileURLToPath(new URL('../scripts/upload-oauth-secrets.mjs', import.meta.url)), script);
    writeFileSync(join(root, '.env'), 'GITLAB_CLIENT_ID=gl-id\nGITLAB_CLIENT_SECRET=gl-secret\nGITHUB_CLIENT_ID=gh-id\nGITHUB_CLIENT_SECRET=gh-secret\nTOKEN_ENCRYPTION_KEY=local-key\nFIRST_MEMBER_EMAIL=first@example.com\n');
    writeFileSync(cf, `#!/usr/bin/env node
const fs = require('node:fs');
const bodyFile = process.argv.at(-1);
fs.writeFileSync(process.env.CAPTURE, JSON.stringify({
  args: process.argv.slice(2, -1),
  body: JSON.parse(fs.readFileSync(bodyFile, 'utf8')),
  mode: fs.statSync(bodyFile).mode & 0o777,
  leaked: ['GITLAB_CLIENT_ID','GITLAB_CLIENT_SECRET','GITHUB_CLIENT_ID','GITHUB_CLIENT_SECRET','TOKEN_ENCRYPTION_KEY'].filter(name => process.env[name]),
  account: process.env.CLOUDFLARE_ACCOUNT_ID,
}));
`, { mode: 0o755 });

    for (const [provider, prefix, id, secret] of [['gitlab', 'GITLAB', 'gl-id', 'gl-secret'], ['github', 'GITHUB', 'gh-id', 'gh-secret']]) {
      const capture = join(root, `${provider}.json`);
      const result = spawnSync(process.execPath, [script, provider], { env: { ...process.env, CAPTURE: capture }, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      const sent = JSON.parse(readFileSync(capture, 'utf8'));
      assert.deepEqual(sent.args, ['workers', 'secrets', 'bulk', '--worker', 'weaver-web', '--file']);
      assert.deepEqual(sent.body, { secrets: {
        [`${prefix}_CLIENT_ID`]: { type: 'secret_text', text: id },
        [`${prefix}_CLIENT_SECRET`]: { type: 'secret_text', text: secret },
      } });
      assert.equal(sent.mode, 0o600);
      assert.deepEqual(sent.leaked, []);
      assert.equal(sent.account, '00000000000000000000000000000000');
    }
    const capture = join(root, 'first-member.json');
    const result = spawnSync(process.execPath, [script, 'first-member'], { env: { ...process.env, CAPTURE: capture }, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(readFileSync(capture, 'utf8')).body, { secrets: { FIRST_MEMBER_EMAIL: { type: 'secret_text', text: 'first@example.com' } } });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
