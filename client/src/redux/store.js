import { configureStore, createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { api, refreshSession, setSignedOutHandler } from '../services/api.js';
import { read, write } from '../utils/storage.js';

/* small messages in the corner, and the shared confirmation dialog */
let toastId = 0;
const ui = createSlice({
  name: 'ui', initialState: { toasts: [], confirm: null },
  reducers: {
    addToast: (s, a) => { s.toasts = [...s.toasts.slice(-2), a.payload]; },
    dropToast: (s, a) => { s.toasts = s.toasts.filter((t) => t.id !== a.payload); },
    setConfirm: (s, a) => { s.confirm = a.payload; },
  },
});
export const { dropToast } = ui.actions;
export const toast = (message, kind = 'success') => (dispatch) => {
  toastId += 1;
  const id = toastId;
  dispatch(ui.actions.addToast({ id, message, kind }));
  setTimeout(() => dispatch(dropToast(id)), 5000);
};
let answer = null;
/** Resolves to true or false once the person chooses. */
export const ask = (options) => (dispatch) => new Promise((resolve) => { answer = resolve; dispatch(ui.actions.setConfirm(options)); });
export const answerConfirm = (value) => (dispatch) => { dispatch(ui.actions.setConfirm(null)); answer?.(value); };

/* store settings and categories */
export const loadStore = createAsyncThunk('store/load', async () => {
  const settings = (await api.get('/settings')).data;
  const categories = settings.website.maintenance.enabled ? [] : (await api.get('/categories')).data;
  return { settings, categories };
});
const shop = createSlice({
  name: 'shop', initialState: { settings: null, categories: [], failed: false }, reducers: {},
  extraReducers: (b) => {
    b.addCase(loadStore.pending, (s) => { s.failed = false; });
    b.addCase(loadStore.fulfilled, (s, a) => a.payload);
    b.addCase(loadStore.rejected, (s) => { s.failed = true; });
  },
});

/* cart: kept on the server when signed in, in this browser for guests, and always priced by the server */
const sameLine = (a, b) => a.product === b.product && (a.variantId || null) === (b.variantId || null);
const slim = ({ product, variantId, quantity }) => ({ product, variantId: variantId || null, quantity });
const guest = { get: () => read('cart', []), set: (items) => write('cart', items.map(slim)) };
const thunk = (name, fn) => createAsyncThunk(name, async (arg, { getState, rejectWithValue }) => {
  try { return await fn(arg, Boolean(getState().auth.user)); } catch (e) { return rejectWithValue({ message: e.message, code: e.code }); }
});
const priceGuest = async (items) => {
  guest.set(items);
  return (await api.post('/cart/quote', { items: guest.get() })).data;
};
export const loadCart = thunk('cart/load', async (_, user) => (user ? (await api.get('/cart')).data : priceGuest(guest.get())));
export const addToCart = thunk('cart/add', async (line, user) => {
  if (user) return (await api.post('/cart/items', slim(line))).data;
  const items = guest.get();
  const old = items.find((i) => sameLine(i, line));
  const next = old ? items.map((i) => (i === old ? { ...i, quantity: i.quantity + line.quantity } : i)) : [...items, slim(line)];
  const line2 = next.find((i) => sameLine(i, line));
  if (line2.quantity > 10) throw new Error('You can buy up to 10 of each item');
  const q = await api.post('/cart/quote', { items: next.map(slim) });
  const issue = q.data.items.find((i) => sameLine(i, line)).issue;
  if (issue) throw new Error(issue);
  guest.set(next);
  return q.data;
});
export const setQuantity = thunk('cart/qty', async ({ line, quantity }, user) =>
  (user ? (await api.patch(`/cart/items/${line.itemId}`, { quantity })).data : priceGuest(guest.get().map((i) => (sameLine(i, line) ? { ...i, quantity } : i)))));
export const removeLine = thunk('cart/remove', async (line, user) => (user ? (await api.delete(`/cart/items/${line.itemId}`)).data : priceGuest(guest.get().filter((i) => !sameLine(i, line)))));
export const applyCoupon = thunk('cart/coupon', async (code) => (code ? (await api.post('/cart/coupon', { code })).data : (await api.delete('/cart/coupon')).data));

const cart = createSlice({
  name: 'cart', initialState: { data: null, busy: false, error: null }, reducers: { setCart: (s, a) => { s.data = a.payload; } },
  extraReducers: (b) => {
    const mine = (type) => (a) => a.type.startsWith('cart/') && a.type.endsWith(type);
    b.addMatcher(mine('/pending'), (s) => { s.busy = true; s.error = null; });
    b.addMatcher(mine('/fulfilled'), (s, a) => { s.busy = false; s.data = a.payload; });
    b.addMatcher(mine('/rejected'), (s, a) => { s.busy = false; s.error = a.payload?.message || 'Something went wrong'; });
  },
});
export const { setCart } = cart.actions;

/* wishlist: only ids are needed outside the wishlist page */
export const loadWishlist = createAsyncThunk('wish/load', async () => (await api.get('/wishlist')).data.map((i) => i.product._id));
const wishlist = createSlice({
  name: 'wish', initialState: { ids: [] },
  reducers: { setWish: (s, a) => { s.ids = a.payload.on ? [...s.ids, a.payload.id] : s.ids.filter((x) => x !== a.payload.id); }, clearWish: (s) => { s.ids = []; } },
  extraReducers: (b) => b.addCase(loadWishlist.fulfilled, (s, a) => { s.ids = a.payload; }),
});
export const { setWish } = wishlist.actions;

/* the signed-in customer */
const auth = createSlice({
  name: 'auth', initialState: { user: null, ready: false, unread: 0 },
  reducers: { setUser: (s, a) => { s.user = a.payload; s.ready = true; }, setUnread: (s, a) => { s.unread = a.payload; } },
});
export const { setUser, setUnread } = auth.actions;
export const loadUnread = () => async (dispatch) => { try { dispatch(setUnread((await api.get('/notifications')).meta.unread)); } catch { /* shown on the page itself */ } };

export const signedIn = (user) => async (dispatch) => {
  dispatch(setUser(user));
  const items = guest.get();
  if (items.length) {
    try {
      dispatch(setCart((await api.post('/cart/merge', { items })).data));
      guest.set([]);
    } catch { dispatch(loadCart()); }
  } else dispatch(loadCart());
  dispatch(loadWishlist());
  dispatch(loadUnread());
};
export const signedOut = () => (dispatch) => { dispatch(setUser(null)); dispatch(wishlist.actions.clearWish()); dispatch(setUnread(0)); dispatch(loadCart()); };
export const boot = () => async (dispatch) => {
  await dispatch(loadStore());
  // A quick check first, so guests do not trigger a failed refresh on every visit.
  let user = (await api.get('/auth/me').catch(() => null))?.data;
  if (!user && read('hadSession', false)) user = await refreshSession().then((r) => r.data).catch(() => { write('hadSession', false); return null; });
  if (user) dispatch(signedIn(user));
  else { dispatch(setUser(null)); dispatch(loadCart()); }
};

export const store = configureStore({ reducer: { ui: ui.reducer, shop: shop.reducer, cart: cart.reducer, wish: wishlist.reducer, auth: auth.reducer } });
setSignedOutHandler(() => { if (store.getState().auth.user) { write('hadSession', false); store.dispatch(signedOut()); store.dispatch(toast('Please sign in again', 'info')); } });
