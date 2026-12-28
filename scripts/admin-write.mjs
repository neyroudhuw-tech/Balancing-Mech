// Writes the Admin page's local changes into the repo's data files, then runs the sync scripts so app/index.html
// matches. Used by main.js when the app runs from source; mergeChanges is also tested on its own.
//
// changes = {owners:{KEY:{name,rows:[{owner,share,basis,source,note}]}|{del:true}},
//            locations:{KEY:{name,lat,lon,basis,source}|{del:true}},
//            names:{KEY:'Name' or '' to drop}, bsuos:[...]|null, bounds:[...]|null}
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv, sync as syncOwners} from './sync-owners.mjs';
import {sync as syncLocations} from './sync-locations.mjs';
import {sync as syncConfig} from './sync-config.mjs';
import {sync as syncCsp} from './sync-csp.mjs';
import {appendLog} from './owner-log.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {owners: 'data/owners.csv', locations: 'data/locations.csv', config: 'data/config.json'};

const cell = v => { const s = v == null ? '' : String(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const headOf = text => text.split(/\r?\n/, 1)[0].split(',').map(h => h.trim());
export function toCsv(head, rows, eol) { return [head.join(','), ...rows.map(r => head.map(h => cell(r[h])).join(','))].join(eol) + eol; }

// Replace a station's rows where they were (or add them at the end), or drop them
function replaceRows(rows, key, next) {
  const at = rows.findIndex(r => r.station_key === key), rest = rows.filter(r => r.station_key !== key);
  if (!next.length) return rest;
  const i = at < 0 ? rest.length : rows.slice(0, at).filter(r => r.station_key !== key).length;
  return [...rest.slice(0, i), ...next, ...rest.slice(i)];
}

export function mergeChanges({ownersCsv, locationsCsv, config}, ch) {
  const eolO = ownersCsv.includes('\r\n') ? '\r\n' : '\n', eolL = locationsCsv.includes('\r\n') ? '\r\n' : '\n';
  let owners = parseCsv(ownersCsv), locs = parseCsv(locationsCsv);
  const cfg = JSON.parse(JSON.stringify(config)), done = [];
  for (const [k, v] of Object.entries(ch.owners || {})) {
    const old = owners.filter(r => r.station_key === k);
    const rows = v.del ? [] : (v.rows || []).map(r => {
      const was = old.find(o => o.owner_group === r.owner) || {};
      return {station_key: k, station: v.name || old[0]?.station || '', owner_group: r.owner, share: String(Number(r.share)),
        basis: r.basis || 'checked', source: r.source || was.source || '', note: r.note ?? was.note ?? '',
        effective_from: r.effective_from ?? was.effective_from ?? '', effective_to: r.effective_to ?? was.effective_to ?? ''};
    });
    owners = replaceRows(owners, k, rows);
    done.push(`${v.del ? 'removed owners of' : 'owners of'} ${k}`);
  }
  for (const [k, v] of Object.entries(ch.locations || {})) {
    const old = locs.find(r => r.station_key === k) || {};
    const rows = v.del ? [] : [{station_key: k, name: v.name || old.name || '', lat: Number(v.lat).toFixed(4), lon: Number(v.lon).toFixed(4),
      basis: v.basis || 'approximate', source: v.source || (v.basis === 'site' ? old.source : '') || 'placed in the ConstraintIQ admin page'}];
    locs = replaceRows(locs, k, rows);
    done.push(`${v.del ? 'removed location of' : 'location of'} ${k}`);
  }
  cfg.names = cfg.names || {};
  for (const [k, v] of Object.entries(ch.names || {})) { if (v) cfg.names[k] = v; else delete cfg.names[k]; done.push(`name of ${k}`); }
  if (ch.bsuos) { cfg.bsuos = ch.bsuos; done.push('BSUoS rates'); }
  if (ch.bounds) { cfg.bounds = ch.bounds; done.push('boundaries'); }
  return {
    ownersCsv: toCsv(headOf(ownersCsv), owners, eolO),
    locationsCsv: toCsv(headOf(locationsCsv), locs, eolL),
    config: JSON.stringify(cfg, null, 2) + '\n',
    done
  };
}

export function writeRepo(ch) {
  const read = f => readFileSync(join(root, f), 'utf8');
  const before = {ownersCsv: read(FILES.owners), locationsCsv: read(FILES.locations), configText: read(FILES.config)};
  const out = mergeChanges({ownersCsv: before.ownersCsv, locationsCsv: before.locationsCsv, config: JSON.parse(before.configText)}, ch);
  const changed = [];
  if (out.ownersCsv !== before.ownersCsv) {
    writeFileSync(join(root, FILES.owners), out.ownersCsv); changed.push(FILES.owners);
    // every owner change goes into the change history with who and why (WP-025)
    const what = out.done.filter(d => /owners of/.test(d)).join('; ');
    if (appendLog({by: 'Admin page', reason: String(ch.reason || '').trim().slice(0, 200) || `Edited on the Admin page: ${what}`}).length) changed.push('data/owners-changes.csv');
  }
  if (out.locationsCsv !== before.locationsCsv) { writeFileSync(join(root, FILES.locations), out.locationsCsv); changed.push(FILES.locations); }
  if (out.config !== before.configText) { writeFileSync(join(root, FILES.config), out.config); changed.push(FILES.config); }
  const problems = [];
  for (const s of [syncOwners, syncLocations, syncConfig]) {
    const r = s();
    problems.push(...r.problems);
    if (r.changed) { r.write(); if (!changed.includes('app/index.html')) changed.push('app/index.html'); }
  }
  // the data sits inside the page's script, so its fingerprint in the page's policy changes with it
  const csp = syncCsp();
  if (csp.changed) csp.write();
  return {changed, problems, done: out.done};
}

// Built-in data as stored in the repo, so the admin page can show sources and notes
export function readRepo() {
  const read = f => readFileSync(join(root, f), 'utf8');
  return {owners: parseCsv(read(FILES.owners)), locations: parseCsv(read(FILES.locations)), config: JSON.parse(read(FILES.config))};
}
