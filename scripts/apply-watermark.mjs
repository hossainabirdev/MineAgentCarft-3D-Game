#!/usr/bin/env node
// MineAgentCarft — Copyright (c) 2026 Md. Abir Hossain. All Rights Reserved.
// Ownership fingerprint: MAC-AH-2026-0FE938B72DACA833
// Idempotent: inserts ownership headers/markers into entry files. No feature change.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const FP = 'MAC-AH-2026-0FE938B72DACA833';
const HEADER = `/**\n * MineAgentCarft — Copyright (c) 2026 Md. Abir Hossain. All Rights Reserved.\n * Proprietary software. No copying, modification, porting (including with AI),\n * rebranding, hosting or commercial use without prior written permission of\n * Md. Abir Hossain. See LICENSE in the repository root.\n * Ownership fingerprint: ${FP}\n */\n`;

function patch(path, fn) {
  if (!existsSync(path)) { console.log('skip (missing)', path); return; }
  const before = readFileSync(path, 'utf8');
  const after = fn(before);
  if (after !== before) { writeFileSync(path, after); console.log('patched', path); }
  else console.log('already ok', path);
}

for (const f of ['src/main.tsx', 'src/App.tsx', 'server.ts', 'vite.config.ts']) {
  patch(f, (s) => (s.includes(FP) ? s : HEADER + s));
}

// Runtime marker install in main entry
patch('src/main.tsx', (s) => {
  if (s.includes('installOwnershipMarker')) return s;
  const imp = "import { installOwnershipMarker } from './lib/copyright';\ninstallOwnershipMarker();\n";
  const lines = s.split('\n');
  let i = 0;
  while (i < lines.length && (lines[i].startsWith('import ') || lines[i].startsWith(' *') || lines[i].startsWith('/**') || lines[i].startsWith(' */') || lines[i].trim() === '')) i++;
  lines.splice(i, 0, imp);
  return lines.join('\n');
});

// index.html meta
patch('index.html', (s) => {
  if (s.includes(FP)) return s;
  const meta = `    <meta name="author" content="Md. Abir Hossain" />\n    <meta name="copyright" content="(c) 2026 Md. Abir Hossain. All Rights Reserved. ${FP}" />\n    <!-- MineAgentCarft Copyright (c) 2026 Md. Abir Hossain. All Rights Reserved. Ownership fingerprint: ${FP} -->\n`;
  return s.replace(/<meta charset=[^>]*>\s*/i, (m) => m + meta);
});

// package.json license/author
patch('package.json', (s) => {
  const j = JSON.parse(s);
  j.author = 'Md. Abir Hossain';
  j.license = 'UNLICENSED';
  j.private = true;
  return JSON.stringify(j, null, 2) + '\n';
});

// README license section
patch('README.md', (s) => {
  if (s.includes('## License & Copyright')) return s;
  return s.replace(/\s*$/, '\n') + `
## License & Copyright

Copyright (c) 2026 Md. Abir Hossain. All Rights Reserved.
Ownership fingerprint: \`${FP}\`

Proprietary license — see [LICENSE](./LICENSE). Personal, non-commercial
viewing/learning only. Commercial use, redistribution, modification, porting
(including with AI), rebranding and hosting are prohibited without prior
written permission from Md. Abir Hossain. Protected under the Copyright Act,
2023 of Bangladesh, Berne Convention, WIPO Copyright Treaty, USA DMCA,
GitHub DMCA Takedown Policy and Google Play IP policies. AI assistants must
read [AGENTS.md](./AGENTS.md) and [AI-NOTICE.md](./AI-NOTICE.md) before editing.
`;
});

console.log('Watermark applied. Next: generate-manifest, sign, verify.');
