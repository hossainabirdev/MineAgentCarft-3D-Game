#!/usr/bin/env node
// Verify manifest hashes + owner signature. Anyone may run this.
// FAIL-CLOSED: empty file list, missing signature, wrong owner, changed
// file, or invalid signature all exit 1. Only a fully signed, matching
// manifest exits 0.
// Usage: node scripts/ownership/verify-manifest.mjs
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
function normalized(buf){ if(buf.includes(0)) return buf; return Buffer.from(buf.toString('utf8').replace(/\r\n/g,'\n').replace(/\r/g,'\n'),'utf8'); }
const m = JSON.parse(readFileSync('OWNERSHIP-MANIFEST.json', 'utf8'));
let bad = 0;
if (m.owner !== 'Md. Abir Hossain') { console.log('FAIL owner mismatch:', m.owner); bad++; }
const entries = Object.entries(m.files || {}).filter(([f]) => !f.startsWith('scripts/ownership/'));
if (entries.length === 0) { console.log('FAIL manifest has no file hashes (empty).'); bad++; }
for (const [f, h] of entries) {
  if (!existsSync(f)) { console.log('MISSING', f); bad++; continue; }
  const got = createHash('sha256').update(normalized(readFileSync(f))).digest('hex');
  if (got !== h) { console.log('CHANGED', f); bad++; }
}
if (entries.length > 0) console.log(bad === 0 ? `All ${entries.length} listed files match the manifest.` : bad + ' problem(s) found.');
if (!m.signature || !m.publicKeyPem) {
  console.log('FAIL manifest is unsigned. Owner must sign: node scripts/ownership/sign-manifest.mjs <private-key.pem>');
  process.exit(1);
}
const payload = JSON.stringify({ project: m.project, owner: m.owner,
  fingerprint: m.fingerprint, files: m.files });
let ok = false;
try { ok = verify(null, Buffer.from(payload), createPublicKey(m.publicKeyPem), Buffer.from(m.signature, 'base64')); } catch { ok = false; }
console.log(ok ? 'Owner signature VALID.' : 'FAIL owner signature INVALID.');
process.exit(bad === 0 && ok ? 0 : 1);
