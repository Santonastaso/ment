import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const dist = new URL('../client/dist/', import.meta.url);
const html = readFileSync(new URL('index.html', dist), 'utf8');
const assets = new Set([...html.matchAll(/(?:src|href)="\/?(assets\/[^"]+\.(?:css|js))"/g)].map(match => match[1]));
// Baseline before Sprint 3 was 236,602 bytes of JavaScript and 31,840 bytes
// of CSS. Allow small updates, but flag new eager dependencies for review.
for (const [type, limit] of Object.entries({ js: 250000, css: 34000 })) {
  const files = [...assets].filter(path => path.endsWith('.' + type));
  if (!files.length) throw new Error('No entry assets found for ' + type);
  const bytes = files.reduce((total, file) => total + gzipSync(readFileSync(new URL(file, dist))).length, 0);
  console.log('Initial ' + type + ' (gzip) ' + bytes + ' / ' + limit + ' bytes');
  if (bytes > limit) process.exitCode = 1;
}
