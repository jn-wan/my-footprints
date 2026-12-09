import type { APIRoute } from 'astro';

// Rebuilds the site so new Notion entries show up.
// - Vercel's daily cron calls it with "Authorization: Bearer <CRON_SECRET>".
// - You can also open /api/rebuild?key=<CRON_SECRET> in a browser (bookmark it).
export const prerender = false;

const page = (title: string, body: string, status = 200) =>
  new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#EFE9D2;color:#2E3118;font-family:system-ui,sans-serif;text-align:center;padding:24px">
<div><h1 style="font-family:Georgia,serif">${title}</h1><p style="font-size:17px;line-height:1.6;max-width:420px">${body}</p><p><a href="/" style="color:#3F5187">Back to the site</a></p></div></body>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  );

export const GET: APIRoute = async ({ request, url }) => {
  const secret = process.env.CRON_SECRET;
  const hook = process.env.DEPLOY_HOOK_URL;
  const given = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || url.searchParams.get('key');
  if (!secret || given !== secret) return page('Not allowed', 'This link needs the right key.', 401);
  if (!hook) return page('Almost there', 'DEPLOY_HOOK_URL is not set in Vercel yet.', 500);

  const res = await fetch(hook, { method: 'POST' });
  if (!res.ok) return page('Something went wrong', `Vercel answered ${res.status}. Try again in a minute.`, 502);
  return page('Updating…', 'Your site is rebuilding with the latest Notion content. It usually takes 1–3 minutes.');
};
