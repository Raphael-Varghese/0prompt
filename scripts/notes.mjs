// Prints the CHANGELOG.md section for one version. Used as the GitHub Release notes.
// Usage: node scripts/notes.mjs <version>
import { readFileSync } from 'node:fs';

const version = process.argv[2];
if (!version) { console.error('Usage: node scripts/notes.mjs <version>'); process.exit(2); }
const lines = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8').split('\n');
const start = lines.findIndex(l => l.startsWith('## ') && l.includes(`[${version}]`));
if (start === -1) { console.error(`CHANGELOG.md has no section for version ${version}`); process.exit(1); }
let end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
if (end === -1) end = lines.length;
const body = lines.slice(start + 1, end).join('\n').trim();
if (!body) { console.error(`CHANGELOG.md section for ${version} is empty`); process.exit(1); }
process.stdout.write(`## 0prompt v${version}\n\n${body}\n`);
