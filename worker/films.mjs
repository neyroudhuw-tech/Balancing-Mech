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
  // the size as the file's answer gives it; one that doesn't say has to be read whole to find out
  let size = Number(res.headers.get('content-length') || NaN), body = res.body;
  if (!(size > 0)) { const buf = await res.arrayBuffer(); size = buf.byteLength; body = new Response(buf).body; }
  const r = byteRange(want, size);
  if (!r) return new Response(body, {status: 200, headers: h});
  h.delete('content-length');
  if (r === 'bad') { await body?.cancel(); h.set('content-range', `bytes */${size}`); return new Response(null, {status: 416, headers: h}); }
  h.set('content-range', `bytes ${r[0]}-${r[1]}/${size}`);
  h.set('content-length', String(r[1] - r[0] + 1));
  return new Response(part(body, r[0], r[1]), {status: 206, headers: h});
}

// Bytes a to b of a stream, passed on as they arrive. A Worker has 128 MB for everyone it is serving at once and a film is
// up to 25 MB, so holding whole films let a handful of viewers, or one person asking on purpose, take the site down.
function part(body, a, b) {
  const from = body.getReader(), len = b - a + 1;
  let at = 0;
  const cut = new ReadableStream({
    async pull(out) {
      for (;;) {
        const {done, value} = await from.read();
        if (done) return out.close();
        const start = at; at += value.length;
        if (at <= a) continue;
        out.enqueue(value.subarray(Math.max(0, a - start), b + 1 - start));
        if (at > b) { out.close(); await from.cancel(); }
        return;
      }
    },
    cancel: why => from.cancel(why)
  });
  // Cloudflare sends a content-length only for a stream whose length it knows
  return typeof FixedLengthStream === 'undefined' ? cut : cut.pipeThrough(new FixedLengthStream(len));
}
