// Writes the fingerprint (SHA-256) of each inline script in app/index.html into the page's content security policy, so
// the browser runs those scripts and no others: code that got into the page through a name or a message can't run.
// An out-of-date fingerprint stops the page's own scripts too, so run this after ANY change to a script in the page:
// `npm run csp` (npm start, npm run web, npm run dist and the data scripts run it; npm test fails if it is out of date).
//   --check   only say whether it is up to date (exit code 1 if not)
import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const HTML = fileURLToPath(new URL('../app/index.html', import.meta.url));

// A browser turns CRLF into LF before it takes the fingerprint, so a Windows checkout gives the same ones.
export const fingerprint = js => `'sha256-${createHash('sha256').update(js.replace(/\r\n?/g, '\n'), 'utf8').digest('base64')}'`;

// The one script from elsewhere: Google Analytics, which the page loads only after a visitor agrees (gaStart). The exact
// path, so nothing else Google serves there is let in.
export const GTAG = 'https://www.googletagmanager.com/gtag/js';

export function withFingerprints(html) {
  // scripts with a src are not inline; the page has none, and the policy would refuse one
  const all = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  if (all.some(m => /\bsrc\s*=/i.test(m[1]))) throw new Error('app/index.html loads a script from a file: the policy allows only its inline scripts');
  const prints = all.map(m => fingerprint(m[2]));
  if (!prints.length) throw new Error('no inline scripts found in app/index.html');
  let n = 0;
  const next = html.replace(/(<meta http-equiv="Content-Security-Policy" content="[^"]*?script-src )[^;"]*(;)/, (_, a, b) => { n++; return a + [...prints, GTAG].join(' ') + b; });
  if (n !== 1) throw new Error('script-src was not found in the policy in app/index.html');
  return {next, prints};
}

export function sync() {
  const html = readFileSync(HTML, 'utf8'), {next, prints} = withFingerprints(html);
  return {changed: next !== html, prints, write: () => writeFileSync(HTML, next)};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = sync();
  if (process.argv.includes('--check')) {
    if (r.changed) { console.error('The script fingerprints in app/index.html are out of date: run npm run csp'); process.exit(1); }
    console.log(`script fingerprints up to date (${r.prints.length} scripts)`);
  } else {
    if (r.changed) r.write();
    console.log(`${r.changed ? 'updated' : 'no change to'} the script fingerprints in app/index.html (${r.prints.length} scripts)`);
  }
}
