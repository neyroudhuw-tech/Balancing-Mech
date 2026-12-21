// The owner map's change history (WP-025): data/owners-changes.csv records every row of data/owners.csv as it was
// added, changed or removed, with the date, who made the change and why. Replaying the log gives the owner map as it
// was recorded on any date, so an earlier ownership analysis can be reproduced.
//
//   node scripts/owner-log.mjs --check                  fail if owners.csv has changes the log does not record
//   node scripts/owner-log.mjs --log "why" [--by name]  record the changes in owners.csv since the last log entry
//   node scripts/owner-log.mjs --at 2026-12-01 [--out f] write the owner map as recorded on that date (stdout or f)
//
// A row is identified by station_key, owner_group and effective_from. An "added" or "changed" log row holds the row's
// values after the change; a "removed" row holds its values before.
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const LOG = join(root, 'data/owners-changes.csv');
export const CSV = join(root, 'data/owners.csv');
export const FIELDS = ['station', 'share', 'basis', 'source', 'note', 'effective_to'];
export const OWN_HEAD = ['station_key', 'station', 'owner_group', 'share', 'basis', 'source', 'note', 'effective_from', 'effective_to'];
export const LOG_HEAD = ['date', 'change', 'station_key', 'owner_group', 'effective_from', ...FIELDS, 'by', 'reason'];
const ISO = /^\d{4}-\d\d-\d\d$/;

export const rowId = r => `${r.station_key}|${r.owner_group}|${r.effective_from || ''}`;
const norm = r => Object.fromEntries(OWN_HEAD.map(h => [h, h === 'share' ? String(Number(r[h])) : String(r[h] ?? '').trim()]));
const same = (a, b) => FIELDS.every(f => norm(a)[f] === norm(b)[f]);

// the owner map as recorded at the end of date `at` (every entry when left out), in the order rows were first added
export function replay(log, at) {
  const state = new Map();
  for (const e of log) {
    if (at && e.date > at) continue;
    const id = rowId(e);
    if (e.change === 'removed') state.delete(id);
    else state.set(id, norm(e));
  }
  return [...state.values()];
}

// log rows that turn `before` into `after`
export function diff(before, after, {date, by, reason}) {
  const B = new Map(before.map(r => [rowId(r), norm(r)])), A = new Map(after.map(r => [rowId(r), norm(r)])), out = [];
  const entry = (change, r) => ({date, change, ...Object.fromEntries(['station_key', 'owner_group', 'effective_from', ...FIELDS].map(h => [h, r[h]])), by, reason});
  for (const [id, r] of A) { const o = B.get(id); if (!o) out.push(entry('added', r)); else if (!same(o, r)) out.push(entry('changed', r)); }
  for (const [id, r] of B) if (!A.has(id)) out.push(entry('removed', r));
  return out;
}

// problems with the log itself, and the rows of owners.csv the log does not account for
export function checkLog(log, current) {
  const problems = [];
  log.forEach((e, i) => {
    if (!ISO.test(e.date)) problems.push(`log line ${i + 2}: date ${e.date} is not YYYY-MM-DD`);
    if (!['added', 'changed', 'removed'].includes(e.change)) problems.push(`log line ${i + 2}: change "${e.change}" is not added, changed or removed`);
    if (!e.by) problems.push(`log line ${i + 2}: no "by"`);
    if (!e.reason) problems.push(`log line ${i + 2}: no reason`);
    if (i && e.date < log[i - 1].date) problems.push(`log line ${i + 2}: dated before the line above`);
  });
  const pending = diff(replay(log), current, {date: '', by: '', reason: ''});
  for (const p of pending) problems.push(`owners.csv: ${p.station_key} ${p.owner_group} ${p.change} but not in data/owners-changes.csv (run node scripts/owner-log.mjs --log "why")`);
  return {problems, pending};
}

const cell = v => { const s = v == null ? '' : String(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export const logLines = rows => rows.map(r => LOG_HEAD.map(h => cell(r[h])).join(','));
export const readLog = () => existsSync(LOG) ? parseCsv(readFileSync(LOG, 'utf8')) : [];

// append the changes between the recorded map and owners.csv; returns the rows added
export function appendLog({by, reason, date = new Date().toISOString().slice(0, 10), current} = {}) {
  if (!reason) throw new Error('a reason is needed for the change history');
  const log = readLog(), now = current || parseCsv(readFileSync(CSV, 'utf8'));
  const rows = diff(replay(log), now, {date, by: by || 'owner', reason});
  if (!rows.length) return rows;
  const text = existsSync(LOG) ? readFileSync(LOG, 'utf8') : LOG_HEAD.join(',') + '\n', eol = text.includes('\r\n') ? '\r\n' : '\n';
  writeFileSync(LOG, text.replace(/(\r?\n)?$/, eol) + logLines(rows).join(eol) + eol);
  return rows;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const a = process.argv.slice(2), opt = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  if (a.includes('--check')) {
    const {problems} = checkLog(readLog(), parseCsv(readFileSync(CSV, 'utf8')));
    for (const p of problems) console.error(p);
    if (problems.length) process.exit(1);
    console.log('owner change history up to date');
  } else if (opt('--log') !== undefined) {
    const rows = appendLog({reason: opt('--log'), by: opt('--by')});
    console.log(rows.length ? `recorded ${rows.length} change${rows.length === 1 ? '' : 's'}` : 'nothing to record');
  } else if (opt('--at')) {
    const at = opt('--at'); if (!ISO.test(at)) { console.error('--at needs YYYY-MM-DD'); process.exit(1); }
    const rows = replay(readLog(), at), out = [OWN_HEAD.join(','), ...rows.map(r => OWN_HEAD.map(h => cell(r[h])).join(','))].join('\n') + '\n';
    if (opt('--out')) writeFileSync(opt('--out'), out); else process.stdout.write(out);
  } else {
    console.log('usage: --check | --log "why" [--by name] | --at YYYY-MM-DD [--out file]');
  }
}
