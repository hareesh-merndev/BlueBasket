// Puts the store at / and the admin dashboard at /admin in one folder for hosting.
import { cpSync, rmSync } from 'node:fs';
const root = new URL('../', import.meta.url);
rmSync(new URL('dist/', root), { recursive: true, force: true });
cpSync(new URL('client/dist/', root), new URL('dist/', root), { recursive: true });
cpSync(new URL('admin/dist/', root), new URL('dist/admin/', root), { recursive: true });
console.log('Ready in dist/');
