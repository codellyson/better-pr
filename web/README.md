# Weaver web

Weaver is a conjurer of African folktales. A visitor gives a seed (a creature, a lesson, a place) and optionally a tradition, and Weaver tells an original tale in that tradition's fireside style, labelled honestly with the tradition it draws on. There is no sign-in. The macOS app remains available.

It is a Nuxt app rendered on the server, so every page arrives as finished HTML for search engines and link previews. Every tale is saved and gets its own page at `/tales/<title>-<id>`, listed newest first at `/tales` and in `/sitemap.xml`. Tales are public.

Tales come from Claude (`claude-opus-5-5`) through the Anthropic SDK, with server-side refusal fallback enabled. Because anyone can conjure, each visitor is limited to 12 tales an hour and the whole site to 300 a day (`server/utils/tales.js`); visitors are counted by a hash of their IP address. Tales whose cast includes Ìjàpá, Kwaku Ananse, Mbe or Sungura show that trickster's portrait from `public/cast/`.

## Run locally

Use Node 22.13 or newer. Run `npm install` first.

1. Copy `.env.example` to `.env` and set `NUXT_ANTHROPIC_API_KEY`.
2. Run `npm run dev` and open `http://localhost:3000`.

Locally, tales are stored in `.data/weaver.sqlite`. Without a key the page loads and says the conjurer is resting. `npm test` runs the storage and rate-limit tests.

## Cloudflare deployment

`weaver.passalong.dev` runs on a Cloudflare Worker built by Nuxt's `cloudflare_module` preset, with tales and rate-limit counts in the D1 database `weaver-tales` (binding `DB`). `wrangler.jsonc` holds the Worker name, custom domain and D1 binding; Nuxt merges it into `.output/server/wrangler.json` at build time.

1. Sign in with `npx wrangler login`.
2. Set the key once: `npx wrangler secret put NUXT_ANTHROPIC_API_KEY`.
3. Deploy with `npm run deploy`. Wrangler creates the D1 database on the first deploy.

If Cloudflare requests fail with `fetch failed` on a network without working IPv6, prefix commands with `NODE_OPTIONS=--dns-result-order=ipv4first`.
