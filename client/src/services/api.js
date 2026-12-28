import axios from 'axios';

// Leave VITE_API_URL empty to use this site's own address, which keeps sign-in cookies first-party.
export const api = axios.create({ baseURL: `${import.meta.env.VITE_API_URL || ''}/api`, withCredentials: true, headers: { 'X-Requested-With': 'shop' } });

let refreshing = null;
let onSignedOut = () => {};
export const setSignedOutHandler = (fn) => { onSignedOut = fn; };
export const refreshSession = () => (refreshing ||= api.post('/auth/refresh').finally(() => { refreshing = null; }));

api.interceptors.response.use(
  (r) => r.data,
  async (err) => {
    const { config, response } = err;
    if (response?.status === 401 && !config._retried && !config.url.startsWith('/auth/')) {
      try {
        await refreshSession();
      } catch {
        onSignedOut();
        return Promise.reject(toError(err));
      }
      return api({ ...config, _retried: true });
    }
    return Promise.reject(toError(err));
  },
);
function toError(err) {
  const body = err.response?.data;
  const e = new Error(body?.message || 'We could not reach the store. Check your connection and try again.');
  e.status = err.response?.status;
  e.code = body?.code;
  e.details = body?.details;
  return e;
}
export async function download(path, filename) {
  const blob = await api.get(path, { responseType: 'blob' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
