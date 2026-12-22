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
// The maps' frame is wider than GB, so there is sea either side of it, as on a web map: from west of Ireland to the
// Norwegian and Dutch coasts. Neighbouring land is drawn in it, clipped to it.
VIEW.fx = Math.round((-10.7 - VIEW.lon0) * VIEW.kx); VIEW.fw = Math.round((5.4 - VIEW.lon0) * VIEW.kx) - VIEW.fx;
// Your area's map takes the shape of the screen (full screen, a wide window), so it can show far more sea either side:
// its neighbouring land is drawn in a wider frame, `far`, from mid-Atlantic to the Baltic.
const FRAME = {near: [VIEW.fx - 30, -30, VIEW.fx + VIEW.fw + 30, VIEW.h + 30], far: [-1000, -160, 1500, 1330]};
// Sutherland–Hodgman against a rectangle a little bigger than the frame
function clipRing(ring, x0, y0, x1, y1) {
  const edges = [[p => p[0] >= x0, (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])]], [p => p[0] <= x1, (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])]],
    [p => p[1] >= y0, (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0]], [p => p[1] <= y1, (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1]]];
  let out = ring;
  for (const [ins, cut] of edges) {
    const src = out; out = [];
    for (let i = 0; i < src.length; i++) { const a = src[(i + src.length - 1) % src.length], b = src[i];
      if (ins(b)) { if (!ins(a)) out.push(cut(a, b)); out.push(b); } else if (ins(a)) out.push(cut(a, b)); }
    if (!out.length) return out;
  }
  out.push(out[0]); return out;
}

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
const inView = (r, [x0, y0, x1, y1]) => r.some(([x, y]) => x > x0 - 10 && x < x1 + 10 && y > y0 - 10 && y < y1 + 10);

function pathFor(features, tol, minArea, clip = null) {
  let d = '', n = 0;
  for (const f of features) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) {
      let ring = poly[0].map(proj);                         // outer rings only: no lakes at this scale
      if (!inView(ring, clip || FRAME.near)) continue;
      if (clip) ring = clipRing(ring, ...clip);
      if (ring.length < 4 || area(ring) < minArea) continue;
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
  const near = pathFor(by(['Ireland', 'Northern Ireland', 'Isle of Man', 'France', 'Belgium', 'Netherlands', 'Germany', 'Norway', 'Jersey', 'Guernsey']), 0.8, 4, FRAME.near);
  const far = pathFor(g.features.filter(f => !['England', 'Scotland', 'Wales'].includes(f.properties.GEOUNIT)), 1.2, 12, FRAME.far);
  const {lon0, lat1, kx, ky, w, h, fx, fw} = VIEW;
  return {js: `const GB=${JSON.stringify({w, h, lon0, lat1, kx, ky, fx, fw, land: land.d, near: near.d, far: far.d})};`, land, near, far};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const src = process.argv[2];
  if (!src) { console.error('usage: node scripts/build-map.mjs <ne_50m_admin_0_map_units.geojson>'); process.exit(1); }
  const {js, land, near, far} = build(src);
  const html = readFileSync(HTML, 'utf8'), eol = html.includes('\r\n') ? '\r\n' : '\n';
  const m = html.match(/\/\* MAP:BEGIN[^*]*\*\/\r?\n/), e = html.indexOf('/* MAP:END */');
  if (!m || e < 0) throw new Error('MAP:BEGIN / MAP:END markers not found in app/index.html');
  writeFileSync(HTML, html.slice(0, m.index + m[0].length) + js + eol + html.slice(e));
  console.log(`GB outline: ${land.n} polygons, ${(land.d.length / 1024).toFixed(1)} KB; neighbouring land ${near.n} polygons, ${(near.d.length / 1024).toFixed(1)} KB; wider frame ${far.n} polygons, ${(far.d.length / 1024).toFixed(1)} KB; view ${VIEW.w}×${VIEW.h}`);
}
