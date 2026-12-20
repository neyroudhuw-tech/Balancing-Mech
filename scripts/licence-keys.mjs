// Makes the Ed25519 key pair that signs ConstraintIQ Pro keys. The private half goes straight to the Worker secret
// LICENCE_PRIV (through `npx wrangler secret put`, never printed); the public half is written into app/index.html
// between LICENCE:BEGIN and LICENCE:END, where the page checks keys with it. Commit app/index.html afterwards.
//
//   node scripts/licence-keys.mjs --backup <file>   also save the private half to <file> (keep it in a password
//                                                   manager, then delete the file)
//   node scripts/licence-keys.mjs --print-public    only show the public half that the page holds now
//
// Run it once. Running it again makes a new pair: every key already issued stops working (buyers would need a new
// one from /pay/claim or from you), so only do that if the private half has leaked.
import {generateKeyPairSync} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const HTML = join(root, 'app/index.html');
const BLOCK = /(\/\* LICENCE:BEGIN[^*]*\*\/\r?\n)const LICENCE_PUB='[^']*';(\r?\n\/\* LICENCE:END \*\/)/;
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };

export function writePublic(html, pub) {
  if (!BLOCK.test(html)) throw new Error('LICENCE:BEGIN / LICENCE:END markers not found in app/index.html');
  return html.replace(BLOCK, `$1const LICENCE_PUB='${pub}';$2`);
}
export function makePair() {
  const {publicKey, privateKey} = generateKeyPairSync('ed25519');
  return {pub: publicKey.export({type: 'spki', format: 'der'}).toString('base64'), priv: privateKey.export({type: 'pkcs8', format: 'der'}).toString('base64')};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const html = readFileSync(HTML, 'utf8');
  if (process.argv.includes('--print-public')) { console.log(html.match(BLOCK)?.[0].match(/'([^']*)'/)[1] || '(none)'); process.exit(0); }
  if (/const LICENCE_PUB='[^']+'/.test(html) && !process.argv.includes('--again')) {
    console.error('The page already has a public key. Making a new pair stops every key already issued from working; if you mean to, run again with --again.');
    process.exit(1);
  }
  const {pub, priv} = makePair();
  const r = spawnSync('npx', ['wrangler', 'secret', 'put', 'LICENCE_PRIV'], {input: priv, stdio: ['pipe', 'inherit', 'inherit'], shell: process.platform === 'win32', cwd: root});
  if (r.status !== 0) { console.error('wrangler could not set the secret (is it signed in? run npx wrangler login). Nothing was changed.'); process.exit(1); }
  if (arg('--backup')) { writeFileSync(arg('--backup'), priv + '\n', {mode: 0o600}); console.log(`Private half saved to ${arg('--backup')}: put it in a password manager and delete the file.`); }
  writeFileSync(HTML, writePublic(html, pub));
  console.log('LICENCE_PRIV is set on the Worker, and the public half is in app/index.html: run npm test and commit it.');
}
