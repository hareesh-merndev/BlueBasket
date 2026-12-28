// Points vercel.json at your API: npm run set-api -- https://my-store-api.onrender.com
import { readFileSync, writeFileSync } from 'node:fs';
const { origin, protocol } = new URL(process.argv[2] || 'missing:');
if (protocol !== 'https:') throw new Error('Give the full https address of your API');
const file = new URL('../vercel.json', import.meta.url);
const config = JSON.parse(readFileSync(file, 'utf8'));
for (const r of config.rewrites) if (/^https:/.test(r.destination)) r.destination = origin + r.destination.replace(/^https:\/\/[^/]+/, '');
writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
console.log(`vercel.json now uses ${origin}`);
