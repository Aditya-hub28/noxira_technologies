// Cloudflare Pages Function: forwards every /api/* request to the backend on Render.
// The browser only ever talks to the Pages domain, so the login cookie stays first-party
// (same site) and no CORS setup is needed for the site itself.
//
// Backend address: set BACKEND_ORIGIN in Pages > Settings > Variables if the Render URL changes.
const DEFAULT_BACKEND = 'https://noxira-technologies.onrender.com';

export async function onRequest({ request, env }) {
  const origin = String(env.BACKEND_ORIGIN || DEFAULT_BACKEND).replace(/\/+$/, '');
  const incoming = new URL(request.url);
  const target = origin + incoming.pathname + incoming.search;

  const headers = new Headers(request.headers);
  headers.delete('host');

  const upstream = await fetch(target, {
    method: request.method,
    headers,
    body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
    redirect: 'manual',
    duplex: 'half'
  });

  // Pass the response through untouched (status, body, Set-Cookie, PDF downloads).
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: upstream.headers
  });
}
