// Builds the outline of Europe for the Europe page's zone map and writes it into app/index.html between
// EUMAP:BEGIN and EUMAP:END.
//   node scripts/build-europe-map.mjs <ne_50m_admin_0_map_units.geojson>
// The input is Natural Earth's 1:50m admin 0 map units (public domain), the same file build-map.mjs uses:
// https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_50m_admin_0_map_units.geojson
// The projection is plain longitude/latitude with longitude scaled by cos(52°). The page places bidding-zone
// markers with the same constants (euXY), so they always line up. Rings are clipped to the view, so Russia and
// North Africa don't bloat the page.
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {simplifyRing, area} from './build-map.mjs';

const HTML = join(dirname(fileURLToPath(import.meta.url)), '..', 'app', 'index.html');
export const VIEW = {lon0: -11.0, lon1: 32.5, lat0: 34.5, lat1: 71.5, ky: 16};
VIEW.kx = +(Math.cos(52 * Math.PI / 180) * VIEW.ky).toFixed(3);
VIEW.w = Math.round((VIEW.lon1 - VIEW.lon0) * VIEW.kx);
VIEW.h = Math.round((VIEW.lat1 - VIEW.lat0) * VIEW.ky);
const proj = ([lon, lat]) => [(lon - VIEW.lon0) * VIEW.kx, (VIEW.lat1 - lat) * VIEW.ky];

// Sutherland–Hodgman against the view plus a margin
function clip(ring, m = 6) {
  const edges = [[p => p[0] >= -m, (a, b) => cut(a, b, 0, -m)], [p => p[0] <= VIEW.w + m, (a, b) => cut(a, b, 0, VIEW.w + m)],
    [p => p[1] >= -m, (a, b) => cut(a, b, 1, -m)], [p => p[1] <= VIEW.h + m, (a, b) => cut(a, b, 1, VIEW.h + m)]];
  let out = ring;
  for (const [inside, hit] of edges) {
    const src = out; out = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[i], b = src[(i + 1) % src.length];
      if (inside(b)) { if (!inside(a)) out.push(hit(a, b)); out.push(b); } else if (inside(a)) out.push(hit(a, b));
    }
    if (!out.length) return out;
  }
  return out;
}
function cut(a, b, k, v) { const t = (v - a[k]) / (b[k] - a[k]); return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]; }

export function build(geojsonPath) {
  const g = JSON.parse(readFileSync(geojsonPath, 'utf8'));
  let d = '', n = 0;
  for (const f of g.features) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) {
      let ring = clip(poly[0].map(proj));
      if (ring.length < 3 || area(ring) < 2) continue;
      ring = [...ring, ring[0]];
      const s = simplifyRing(ring, 0.35); if (s.length < 4) continue;
      let px = 0, py = 0;
      d += s.map(([x, y], i) => { const X = Math.round(x * 2) / 2, Y = Math.round(y * 2) / 2; const o = i ? `l${+(X - px).toFixed(1)} ${+(Y - py).toFixed(1)}` : `M${X} ${Y}`; px = X; py = Y; return o; }).join('').replace(/ -/g, '-') + 'z';
      n++;
    }
  }
  const {lon0, lat1, kx, ky, w, h} = VIEW;
  return {js: `const EUMAP=${JSON.stringify({w, h, lon0, lat1, kx, ky, land: d})};`, n, kb: d.length / 1024};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const src = process.argv[2];
  if (!src) { console.error('usage: node scripts/build-europe-map.mjs <ne_50m_admin_0_map_units.geojson>'); process.exit(1); }
  const {js, n, kb} = build(src);
  const html = readFileSync(HTML, 'utf8'), eol = html.includes('\r\n') ? '\r\n' : '\n';
  const m = html.match(/\/\* EUMAP:BEGIN[^*]*\*\/\r?\n/), e = html.indexOf('/* EUMAP:END */');
  if (!m || e < 0) throw new Error('EUMAP:BEGIN / EUMAP:END markers not found in app/index.html');
  writeFileSync(HTML, html.slice(0, m.index + m[0].length) + js + eol + html.slice(e));
  console.log(`Europe outline: ${n} polygons, ${kb.toFixed(1)} KB; view ${VIEW.w}×${VIEW.h}`);
}
