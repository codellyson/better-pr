import { listTales } from '../utils/tales.js';
import { useDb } from '../utils/db.js';

export default defineEventHandler(async (event) => {
  const site = useRuntimeConfig(event).public.siteUrl;
  const tales = await listTales(await useDb(event), { limit: 5000 });
  const urls = [`${site}/`, `${site}/tales`, ...tales.map(t => `${site}/tales/${t.id}`)];
  setHeader(event, 'content-type', 'application/xml; charset=utf-8');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url><loc>${u}</loc></url>`).join('\n')}\n</urlset>\n`;
});
