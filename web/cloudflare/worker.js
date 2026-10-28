import { DurableObject } from 'cloudflare:workers';
import { MIGRATIONS, SCHEMA } from '../src/schema.js';
import { createApp } from '../src/app.js';
import { assets } from './assets.generated.js';

const CONTENT_SECURITY_POLICY = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const contentType = name => name.endsWith('.css') ? 'text/css; charset=utf-8' : name.endsWith('.js') ? 'text/javascript; charset=utf-8' : name.endsWith('.woff2') ? 'font/woff2' : name.endsWith('.png') ? 'image/png' : name.endsWith('.svg') ? 'image/svg+xml' : 'text/html; charset=utf-8';

function database(sql) {
  return {
    prepare(query) {
      return {
        get(...values) { return sql.exec(query, ...values).next().value; },
        all(...values) { return sql.exec(query, ...values).toArray(); },
        run(...values) {
          const result = sql.exec(query, ...values);
          return { changes: result.rowsWritten };
        },
      };
    },
  };
}

function nodeRequest(request) {
  const url = new URL(request.url);
  return {
    url: url.pathname + url.search,
    method: request.method,
    headers: Object.fromEntries(request.headers),
    async *[Symbol.asyncIterator]() {
      if (request.body) yield Buffer.from(await request.arrayBuffer());
    },
  };
}

function serve(app, request) {
  return new Promise((resolve, reject) => {
    let status = 200;
    let headers = new Headers();
    const res = {
      writeHead(code, entries = {}) {
        status = code;
        headers = new Headers();
        for (const [name, value] of Object.entries(entries)) {
          if (Array.isArray(value)) for (const item of value) headers.append(name, item);
          else headers.set(name, value);
        }
      },
      end(body = null) { resolve(new Response(body, { status, headers })); },
    };
    Promise.resolve(app.handle(nodeRequest(request), res)).catch(reject);
  });
}

export class WeaverWorkspace extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec(SCHEMA);
      for (const step of MIGRATIONS) { try { ctx.storage.sql.exec(step); } catch (error) { if (!/duplicate column/i.test(error.message)) throw error; } }
      this.db = database(ctx.storage.sql);
      this.app = createApp({
        db: this.db, env,
        staticFile: () => { throw new Error('Static files are served by the Worker'); },
        defer: task => ctx.waitUntil(Promise.resolve().then(task)),
      });
      if (await ctx.storage.getAlarm() === null) this.scheduleAlarm();
    });
  }

  scheduleAlarm() {
    const next = this.db.prepare("SELECT MIN(next_check_at) AS next_check_at FROM runs WHERE state NOT IN ('done','failed','stopped','needs_confirmation')").get()?.next_check_at;
    if (next != null) this.ctx.storage.setAlarm(Math.max(Date.now() + 1_000, Math.min(next, Date.now() + 15_000)));
  }

  async fetch(request) {
    const response = await serve(this.app, request);
    this.scheduleAlarm();
    return response;
  }

  async alarm() {
    try { await this.app.due(); }
    finally { this.scheduleAlarm(); }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const name = url.pathname === '/' || url.pathname === '/app' ? 'index.html' : url.pathname.slice(1);
    if (request.method === 'GET' && Object.hasOwn(assets, name)) {
      const body = Uint8Array.from(atob(assets[name]), character => character.charCodeAt(0));
      return new Response(body, { headers: {
        'Content-Type': contentType(name),
        'Content-Security-Policy': CONTENT_SECURITY_POLICY,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      } });
    }
    return env.WEAVER_WORKSPACE.getByName('passalong-weaver').fetch(request);
  },
};
