// Passerelle d'essai : une seule adresse, comme Supabase. /auth → GoTrue, /rest → PostgREST, /storage → disque (droits vérifiés
// par la vraie règle RLS de storage.objects), /functions → la vraie fonction gerer-utilisateurs exécutée par Node.
import http from 'node:http';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { registerHooks, createRequire } from 'node:module';
const { PORT, AUTH, REST, ANON, SERVICE, DEPOT, FICHIERS } = process.env;
const exiger = createRequire(resolve(DEPOT, 'app/package.json'));
registerHooks({ resolve: (s, c, suivant) => (s.startsWith('npm:@supabase/supabase-js') ? { url: new URL(`file://${exiger.resolve('@supabase/supabase-js')}`).href, shortCircuit: true } : suivant(s, c)) });
let fonction;
globalThis.Deno = { env: { get: (k) => ({ SUPABASE_URL: `http://127.0.0.1:${PORT}`, SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE })[k] }, serve: (f) => { fonction = f; } };
await import(resolve(DEPOT, 'supabase/functions/gerer-utilisateurs/index.ts'));
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, apikey, content-type, x-client-info, prefer, range, accept-profile, content-profile, x-upsert, x-supabase-api-version, x-retry-count', 'access-control-allow-methods': '*, PATCH, DELETE, PUT', 'access-control-expose-headers': '*' };
const corpsDe = async (q) => { const l = []; for await (const c of q) l.push(c); return Buffer.concat(l); };
const relayer = async (q, r, base, chemin, corps) => {
  const h = { ...q.headers }; delete h.host; delete h['content-length']; delete h.connection; delete h['accept-encoding'];
  if (!h.authorization) h.authorization = `Bearer ${ANON}`;
  const x = await fetch(base + chemin, { method: q.method, headers: h, body: ['GET', 'HEAD'].includes(q.method) ? undefined : corps });
  const e = Object.fromEntries(x.headers); delete e['content-encoding']; delete e['transfer-encoding']; delete e['content-length'];
  for (const k of Object.keys(e)) if (k.startsWith('access-control')) delete e[k];
  r.writeHead(x.status, { ...e, ...cors }); r.end(Buffer.from(await x.arrayBuffer()));
};
const json = (r, s, o) => { r.writeHead(s, { ...cors, 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
const objets = (q, init, params = '') => fetch(`${REST}/objects${params}`, { ...init, headers: { authorization: q.headers.authorization ?? `Bearer ${ANON}`, 'content-type': 'application/json', 'accept-profile': 'storage', 'content-profile': 'storage', ...init?.headers } });
http.createServer(async (q, r) => {
  try {
    if (q.method === 'OPTIONS') { r.writeHead(204, cors); return r.end(); }
    const corps = await corpsDe(q);
    if (q.url.startsWith('/auth/v1')) return await relayer(q, r, AUTH, q.url.slice(8), corps);
    if (q.url.startsWith('/rest/v1')) return await relayer(q, r, REST, q.url.slice(8), corps);
    if (q.url.startsWith('/functions/v1/gerer-utilisateurs')) { const x = await fonction(new Request(`http://x${q.url}`, { method: q.method, headers: q.headers, body: corps })); r.writeHead(x.status, { ...cors, 'content-type': 'application/json' }); return r.end(await x.text()); }
    const u = new URL(q.url, 'http://x');
    let m = u.pathname.match(/^\/storage\/v1\/object\/sign\/photos$/);
    if (m && q.method === 'POST') { const { paths } = JSON.parse(corps); const out = []; for (const p of paths) { const l = await (await objets(q, {}, `?name=eq.${encodeURIComponent(p)}`)).json(); out.push(l.length ? { path: p, signedURL: `/object/sign/photos/${p}?token=essai`, error: null } : { path: p, signedURL: null, error: 'introuvable' }); } return json(r, 200, out); }
    m = u.pathname.match(/^\/storage\/v1\/object\/sign\/photos\/(.+)$/);
    if (m && q.method === 'GET') { const f = resolve(FICHIERS, decodeURIComponent(m[1])); if (!existsSync(f)) return json(r, 404, {}); r.writeHead(200, { ...cors, 'content-type': f.endsWith('png') ? 'image/png' : 'image/jpeg' }); return r.end(readFileSync(f)); }
    m = u.pathname.match(/^\/storage\/v1\/object\/photos\/(.+)$/);
    if (m && ['POST', 'PUT'].includes(q.method)) {
      const nom = decodeURIComponent(m[1]); const deja = await (await objets(q, {}, `?name=eq.${encodeURIComponent(nom)}`)).json();
      const x = Array.isArray(deja) && deja.length ? { ok: true } : await objets(q, { method: 'POST', body: JSON.stringify({ bucket_id: 'photos', name: nom, metadata: { size: corps.length } }) });
      if (!x.ok) return json(r, 400, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' });
      let octets = corps; const type = q.headers['content-type'] ?? '';
      if (type.startsWith('multipart')) { const fd = await new Request('http://x', { method: 'POST', headers: { 'content-type': type }, body: corps }).formData(); for (const v of fd.values()) if (typeof v !== 'string') octets = Buffer.from(await v.arrayBuffer()); }
      const f = resolve(FICHIERS, nom); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, octets); return json(r, 200, { Key: `photos/${nom}`, Id: 'essai' });
    }
    json(r, 404, { message: 'inconnu' });
  } catch (e) { console.error(e); json(r, 500, { message: String(e) }); }
}).listen(Number(PORT), '127.0.0.1', () => console.log('passerelle prête'));
