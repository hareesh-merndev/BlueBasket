const store = new Map();

/** Small in-memory cache for public catalogue reads. Any catalogue change clears it. */
export async function cached(key, seconds, load) {
  const hit = store.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = await load();
  if (store.size > 500) store.clear();
  store.set(key, { value, until: Date.now() + seconds * 1000 });
  return value;
}
export const clearCache = () => store.clear();
