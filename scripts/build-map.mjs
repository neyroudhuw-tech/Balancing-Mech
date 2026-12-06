// Builds the GB outline for the station map and writes it into app/index.html between MAP:BEGIN and MAP:END.
//   node scripts/build-map.mjs <ne_50m_admin_0_map_units.geojson>
// The input is Natural Earth's 1:50m admin 0 map units (public domain), from
// https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_50m_admin_0_map_units.geojson
// The projection is plain longitude/latitude with longitude scaled by cos(54.5°), which looks right for GB.
// The page projects station coordinates with the same constants, so they always line up.
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

const HTML = join(dirname(fileURLToPath(import.meta.url)), '..', 'app', 'index.html');
export const VIEW = {lon0: -8.0, lon1: 2.7, lat0: 49.8, lat1: 60.95, ky: 100};
VIEW.kx = +(Math.cos(54.5 * Math.PI / 180) * VIEW.ky).toFixed(3);
VIEW.w = Math.round((VIEW.lon1 - VIEW.lon0) * VIEW.kx);
VIEW.h = Math.round((VIEW.lat1 - VIEW.lat0) * VIEW.ky);
const proj = ([lon, lat]) => [(lon - VIEW.lon0) * VIEW.kx, (VIEW.lat1 - lat) * VIEW.ky];

// Douglas–Peucker. A closed ring starts and ends on the same point, so it is split at the point farthest
// from the start and each half simplified on its own.
export function simplifyRing(ring, tol) {
  const [x0, y0] = ring[0]; let far = 0, fd = -1;
  ring.forEach(([x, y], i) => { const d = Math.hypot(x - x0, y - y0); if (d > fd) { fd = d; far = i; } });
  return [...simplify(ring.slice(0, far + 1), tol), ...simplify(ring.slice(far), tol).slice(1)];
}
function simplify(pts, tol) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let best = 0, idx = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
    for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / L; if (d > best) { best = d; idx = i; } }
    if (best > tol) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
export const area = r => Math.abs(r.reduce((s, [x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + x * y2 - x2 * y; }, 0)) / 2;
const inView = r => r.some(([x, y]) => x > -40 && x < VIEW.w + 40 && y > -40 && y < VIEW.h + 40);

function pathFor(features, tol, minArea) {
  let d = '', n = 0;
  for (const f of features) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) {
      const ring = poly[0].map(proj);                       // outer rings only: no lakes at this scale
      if (!inView(ring) || area(ring) < minArea) continue;
      const s = simplifyRing(ring, tol); if (s.length < 4) continue;
      let px = 0, py = 0;
      d += s.map(([x, y], i) => { const X = Math.round(x * 2) / 2, Y = Math.round(y * 2) / 2; const out = i ? `l${+(X - px).toFixed(1)} ${+(Y - py).toFixed(1)}` : `M${X} ${Y}`; px = X; py = Y; return out; }).join('').replace(/ -/g, '-') + 'z';
      n++;
    }
  }
  return {d, n};
}

export function build(geojsonPath) {
  const g = JSON.parse(readFileSync(geojsonPath, 'utf8'));
  const by = name => g.features.filter(f => name.includes(f.properties.GEOUNIT));
  const land = pathFor(by(['England', 'Scotland', 'Wales']), 0.45, 1.5);
  const near = pathFor(by(['Ireland', 'Northern Ireland', 'Isle of Man']), 0.8, 4);
  const {lon0, lat1, kx, ky, w, h} = VIEW;
  return {js: `const GB=${JSON.stringify({w, h, lon0, lat1, kx, ky, land: land.d, near: near.d})};`, land, near};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const src = process.argv[2];
  if (!src) { console.error('usage: node scripts/build-map.mjs <ne_50m_admin_0_map_units.geojson>'); process.exit(1); }
  const {js, land, near} = build(src);
  const html = readFileSync(HTML, 'utf8'), eol = html.includes('\r\n') ? '\r\n' : '\n';
  const m = html.match(/\/\* MAP:BEGIN[^*]*\*\/\r?\n/), e = html.indexOf('/* MAP:END */');
  if (!m || e < 0) throw new Error('MAP:BEGIN / MAP:END markers not found in app/index.html');
  writeFileSync(HTML, html.slice(0, m.index + m[0].length) + js + eol + html.slice(e));
  console.log(`GB outline: ${land.n} polygons, ${(land.d.length / 1024).toFixed(1)} KB; Ireland and Isle of Man ${near.n} polygons, ${(near.d.length / 1024).toFixed(1)} KB; view ${VIEW.w}×${VIEW.h}`);
}
