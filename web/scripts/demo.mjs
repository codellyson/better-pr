// better-pr against a pretend GitLab: sign in, review and merge without touching a real repository.
// node scripts/demo.mjs [request.json]
import { readFileSync } from 'node:fs';
import { startFakeGitLab } from '../test/fake-gitlab.js';

const request = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : {};
const gitlab = await startFakeGitLab({ port: 4444, pipelineMs: 12_000, request, consent: true });
Object.assign(process.env, { PORT: '3340', BASE_URL: 'http://localhost:3340', DB_PATH: ':memory:', GITLAB_URL: gitlab.url,
  TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 'demo').toString('base64'),
  GITLAB_CLIENT_ID: 'demo', GITLAB_CLIENT_SECRET: 'demo' });
await import('../src/server.js');
