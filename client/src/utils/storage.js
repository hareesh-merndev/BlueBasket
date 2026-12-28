// Browser storage can be blocked or full, so every access is guarded.
export function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
export function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* keep working without it */ }
}
export const recentIds = () => read('recent', []);
export const rememberProduct = (id) => write('recent', [id, ...recentIds().filter((x) => x !== id)].slice(0, 12));
