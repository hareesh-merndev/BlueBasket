import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const api = process.env.API_TARGET || 'http://localhost:5000';
const proxy = Object.fromEntries(['/api', '/uploads', '/sitemap.xml', '/robots.txt'].map((p) => [p, api]));
export default defineConfig({ plugins: [react()], server: { port: 5173, strictPort: true, proxy }, preview: { port: 5173, proxy } });
