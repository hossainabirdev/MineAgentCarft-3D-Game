#!/usr/bin/env node
// Owner-only: generate an Ed25519 keypair and/or sign the manifest.
//   node scripts/ownership/sign-manifest.mjs --keygen   (once; writes
//        ownership-private-key.pem OUTSIDE the repo — keep it offline,
//        never commit it, never paste it into any AI chat)
//   node scripts/ownership/sign-manifest.mjs <path-to-private-key.pem>
// The public key + signature go into OWNERSHIP-MANIFEST.json and are committed.
import { generateKeyPairSync, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const MANIFEST = 'OWNERSHIP-MANIFEST.json';
if (process.argv[2] === '--keygen') {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const privPath = join(homedir(), 'ownership-private-key.pem');
  if (existsSync(privPath)) { console.error('Key already exists at ' + privPath + ' — not overwriting.'); process.exit(1); }
  writeFileSync(privPath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  const m = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  m.publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });
  writeFileSync(MANIFEST, JSON.stringify(m, null, 2) + '\n');
  console.log('Private key saved to ' + privPath + ' (back it up offline, never commit/share).');
  console.log('Public key written into ' + MANIFEST + '. Now sign:');
  console.log('  node scripts/ownership/sign-manifest.mjs ' + privPath);
  process.exit(0);
}
const keyPath = process.argv[2];
if (!keyPath) { console.error('Usage: sign-manifest.mjs --keygen | <private-key.pem>'); process.exit(1); }
const m = JSON.parse(readFileSync(MANIFEST, 'utf8'));
const priv = createPrivateKey(readFileSync(keyPath, 'utf8'));
m.publicKeyPem = createPublicKey(priv).export({ type: 'spki', format: 'pem' });
const payload = JSON.stringify({ project: m.project, owner: m.owner,
  fingerprint: m.fingerprint, files: m.files });
m.signature = sign(null, Buffer.from(payload), priv).toString('base64');
m.signedAt = new Date().toISOString();
delete m.note; // remove stale 'unsigned' note once signed
writeFileSync(MANIFEST, JSON.stringify(m, null, 2) + '\n');
console.log('Manifest signed. Commit OWNERSHIP-MANIFEST.json (public key + signature only).');
