// Part of a file, for the films on Insights (app/films/*.mp4). Safari on iPhone, iPad and Mac only plays a video whose
// server answers a Range request with 206 and that part of the file; Cloudflare's static files answer every request with
// 200 and the whole file (checked with `wrangler dev`, December 2026). So wrangler.toml runs the Worker first for
// /films/*, and this cuts the part out. scripts/serve.mjs uses it too.

// "bytes=a-b", "bytes=a-" or "bytes=-n" for a file of `size` bytes: [first, last], null for a header to ignore (none,
// malformed, or several parts), or 'bad' when it asks for nothing the file has
export function byteRange(h, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec((h || '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  if (!m[1]) return +m[2] > 0 && size > 0 ? [Math.max(0, size - +m[2]), size - 1] : 'bad';
  const a = +m[1], b = m[2] ? Math.min(+m[2], size - 1) : size - 1;
  if (m[2] && +m[2] < a) return null;
  return a < size ? [a, b] : 'bad';
}

// the whole-file answer `res`, or the part of it `req` asked for
export async function ranged(req, res) {
  if (res.status !== 200 || !['GET', 'HEAD'].includes(req.method)) return res;
  const h = new Headers(res.headers);
  h.set('accept-ranges', 'bytes');
  const want = req.method === 'GET' ? req.headers.get('range') : null, ifr = req.headers.get('if-range');
  if (!want || (ifr && ifr !== h.get('etag'))) return new Response(res.body, {status: 200, headers: h});
  const buf = await res.arrayBuffer(), r = byteRange(want, buf.byteLength);
  if (!r) return new Response(buf, {status: 200, headers: h});
  h.delete('content-length');
  if (r === 'bad') { h.set('content-range', `bytes */${buf.byteLength}`); return new Response(null, {status: 416, headers: h}); }
  h.set('content-range', `bytes ${r[0]}-${r[1]}/${buf.byteLength}`);
  h.set('content-length', String(r[1] - r[0] + 1));
  return new Response(buf.slice(r[0], r[1] + 1), {status: 206, headers: h});
}
