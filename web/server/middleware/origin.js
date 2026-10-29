// Every state-changing API call must come from Weaver's own pages; the session cookie is SameSite=Lax too.
export default defineEventHandler((event) => {
  if (event.method === 'GET' || event.method === 'HEAD' || !event.path.startsWith('/api/')) return;
  const origin = getRequestHeader(event, 'origin');
  if (!origin || new URL(origin).host !== getRequestHost(event, { xForwardedHost: true }))
    throw createError({ statusCode: 403, statusMessage: 'Request origin does not match Weaver' });
});
