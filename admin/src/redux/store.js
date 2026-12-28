import { configureStore, createSlice } from '@reduxjs/toolkit';
import { api, auth as authApi, setSignedOutHandler } from '../services/api.js';

const ui = createSlice({
  name: 'ui', initialState: { toasts: [], confirm: null },
  reducers: {
    addToast: (s, a) => { s.toasts = [...s.toasts.slice(-2), a.payload]; },
    dropToast: (s, a) => { s.toasts = s.toasts.filter((t) => t.id !== a.payload); },
    setConfirm: (s, a) => { s.confirm = a.payload; },
  },
});
export const { dropToast } = ui.actions;
let toastId = 0;
export const toast = (message, kind = 'success') => (dispatch) => {
  toastId += 1;
  const id = toastId;
  dispatch(ui.actions.addToast({ id, message, kind }));
  setTimeout(() => dispatch(dropToast(id)), 5000);
};
let answer = null;
export const ask = (options) => (dispatch) => new Promise((resolve) => { answer = resolve; dispatch(ui.actions.setConfirm(options)); });
export const answerConfirm = (value) => (dispatch) => { dispatch(ui.actions.setConfirm(null)); answer?.(value); };

const auth = createSlice({
  name: 'auth', initialState: { user: null, ready: false, store: null },
  reducers: { setUser: (s, a) => { s.user = a.payload; s.ready = true; }, setStore: (s, a) => { s.store = a.payload; } },
});
export const { setUser, setStore } = auth.actions;
export const loadPublicSettings = () => async (dispatch) => {
  try { const r = await authApi.get('/settings', { baseURL: authApi.defaults.baseURL.replace(/\/auth$/, '') }); dispatch(setStore(r.data)); } catch { /* name and currency fall back to defaults */ }
};
export const boot = () => async (dispatch) => {
  dispatch(loadPublicSettings());
  try { dispatch(setUser((await api.get('/me')).data)); } catch { dispatch(setUser(null)); }
};
export const can = (user, ...list) => user?.permissions.includes('*') || list.some((p) => user?.permissions.includes(p));

export const store = configureStore({ reducer: { ui: ui.reducer, auth: auth.reducer } });
setSignedOutHandler(() => { if (store.getState().auth.user) { store.dispatch(setUser(null)); store.dispatch(toast('Your session ended. Please sign in again.', 'info')); } });
