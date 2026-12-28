import { useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../services/api.js';
import { addToCart, ask, setWish, toast } from '../redux/store.js';

/** Loads data from the API. Pass null to wait. A slower, older answer never replaces a newer one. */
export function useFetch(path) {
  const [state, setState] = useState({ data: null, meta: null, error: null, loading: Boolean(path) });
  const latest = useRef(0);
  const load = useCallback(async () => {
    if (!path) return;
    latest.current += 1;
    const id = latest.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const r = await api.get(path);
      if (id === latest.current) setState({ data: r.data, meta: r.meta, error: null, loading: false });
    } catch (error) {
      if (id === latest.current) setState((s) => ({ ...s, error, loading: false }));
    }
  }, [path]);
  useEffect(() => { load(); return () => { latest.current += 1; }; }, [load]);
  const setData = useCallback((data) => setState((s) => ({ ...s, data })), []);
  return { ...state, reload: load, setData };
}

export function useDebounced(value, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export const useSettings = () => useSelector((s) => s.shop.settings);
export const useUser = () => useSelector((s) => s.auth.user);
export function useMoney() {
  const currency = useSettings()?.general.currency || 'INR';
  return useCallback((n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency, minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n || 0), [currency]);
}
export const useToast = () => { const d = useDispatch(); return useCallback((m, k) => d(toast(m, k)), [d]); };
export const useAsk = () => { const d = useDispatch(); return useCallback((o) => d(ask(o)), [d]); };

/** Runs an action once at a time, showing its result or its error. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const say = useToast();
  const lock = useRef(false);
  const run = useCallback(async (fn, { quiet } = {}) => {
    if (lock.current) return undefined;
    lock.current = true;
    setBusy(true);
    try {
      const r = await fn();
      if (!quiet && r?.message) say(r.message);
      return r ?? true;
    } catch (e) {
      say(e.message, 'error');
      return undefined;
    } finally { lock.current = false; setBusy(false); }
  }, [say]);
  return [run, busy];
}

export function useCartActions() {
  const dispatch = useDispatch();
  const say = useToast();
  return useCallback(async (line, message = 'Added to cart') => {
    const r = await dispatch(addToCart(line));
    say(r.error ? r.payload.message : message, r.error ? 'error' : 'success');
    return !r.error;
  }, [dispatch, say]);
}
export function useWish(id) {
  const on = useSelector((s) => s.wish.ids.includes(id));
  const user = useUser();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const [run] = useAction();
  const toggle = () => {
    if (!user) return navigate('/login', { state: { from: location.pathname + location.search } });
    return run(async () => {
      const r = on ? await api.delete(`/wishlist/${id}`) : await api.post(`/wishlist/${id}`);
      dispatch(setWish({ id, on: !on }));
      return r;
    });
  };
  return [on, toggle];
}
