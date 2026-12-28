import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const api = process.env.API_TARGET || 'http://localhost:5000';
const proxy = { '/api': api, '/uploads': api };
// The dashboard lives at /admin on the same domain as the store.
export default defineConfig({ base: '/admin/', plugins: [react()], server: { port: 5174, strictPort: true, proxy }, preview: { port: 5174, proxy } });
