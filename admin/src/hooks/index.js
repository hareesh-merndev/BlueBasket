import { useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useSearchParams } from 'react-router-dom';
import { api } from '../services/api.js';
import { ask, toast } from '../redux/store.js';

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
    } catch (error) { if (id === latest.current) setState((s) => ({ ...s, error, loading: false })); }
  }, [path]);
  useEffect(() => { load(); return () => { latest.current += 1; }; }, [load]);
  const setData = useCallback((data) => setState((s) => ({ ...s, data })), []);
  return { ...state, reload: load, setData };
}
/** A list whose search, filters and page live in the address bar, so Back and sharing work. */
export function useList(path) {
  const [params, setParams] = useSearchParams();
  const state = useFetch(`${path}?${params}`);
  const set = useCallback((changes) => setParams((old) => {
    const next = new URLSearchParams(old);
    Object.entries({ page: '', ...changes }).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    return next;
  }), [setParams]);
  return { ...state, params, set };
}
export function useAction() {
  const [busy, setBusy] = useState(false);
  const dispatch = useDispatch();
  const lock = useRef(false);
  const run = useCallback(async (fn, { quiet } = {}) => {
    if (lock.current) return undefined;
    lock.current = true;
    setBusy(true);
    try {
      const r = await fn();
      if (!quiet && r?.message && r.message !== 'OK') dispatch(toast(r.message));
      return r ?? true;
    } catch (e) { dispatch(toast(e.message, 'error')); return undefined; } finally { lock.current = false; setBusy(false); }
  }, [dispatch]);
  return [run, busy];
}
export const useAsk = () => { const d = useDispatch(); return useCallback((o) => d(ask(o)), [d]); };
export const useUser = () => useSelector((s) => s.auth.user);
export function useMoney() {
  const currency = useSelector((s) => s.auth.store?.general.currency) || 'INR';
  return useCallback((n, compact) => new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: compact ? 1 : 2, minimumFractionDigits: compact || Number.isInteger(n) ? 0 : 2, ...(compact && { notation: 'compact' }) }).format(n || 0), [currency]);
}
