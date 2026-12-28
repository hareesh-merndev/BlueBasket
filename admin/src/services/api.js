import axios from 'axios';

const base = `${import.meta.env.VITE_API_URL || ''}/api`;
const make = (baseURL) => axios.create({ baseURL, withCredentials: true, headers: { 'X-Requested-With': 'shop' } });
export const auth = make(`${base}/auth`);
export const api = make(`${base}/admin`);

let refreshing = null;
let onSignedOut = () => {};
export const setSignedOutHandler = (fn) => { onSignedOut = fn; };
function toError(err) {
  const body = err.response?.data;
  const e = new Error(body?.message || 'We could not reach the server. Check your connection and try again.');
  const field = body?.details?.[0]?.field;
  if (body?.code === 'VALIDATION' && field) e.message = `${field}: ${body.message}`;
  e.status = err.response?.status;
  e.code = body?.code;
  return e;
}
auth.interceptors.response.use((r) => r.data, (e) => Promise.reject(toError(e)));
api.interceptors.response.use((r) => r.data, async (err) => {
  const { config, response } = err;
  if (response?.status === 401 && !config._retried) {
    try {
      await (refreshing ||= auth.post('/admin/refresh').finally(() => { refreshing = null; }));
    } catch { onSignedOut(); return Promise.reject(toError(err)); }
    return api({ ...config, _retried: true });
  }
  return Promise.reject(toError(err));
});
export async function download(path, filename) {
  const blob = await api.get(path, { responseType: 'blob' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
export async function upload(files) {
  const f = new FormData();
  [...files].forEach((x) => f.append('images', x));
  return (await api.post('/uploads', f)).data;
}
