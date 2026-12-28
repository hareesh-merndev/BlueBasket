import { useEffect, useId, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, Info, Loader2, Minus, PackageOpen, Plus, Star, X } from 'lucide-react';
import { answerConfirm, dropToast } from '../redux/store.js';
import { useSettings } from '../hooks/index.js';

export function Button({ children, busy, variant = 'primary', className = '', to, ...rest }) {
  const cls = `btn btn-${variant} ${className}`;
  if (to) return <Link className={cls} to={to} {...rest}>{children}</Link>;
  return <button type="button" className={cls} disabled={busy || rest.disabled} {...rest}>{busy && <Loader2 className="spin" size={18} aria-hidden />}{children}</button>;
}

/** A labelled input that works with React Hook Form's register(). */
export function Field({ label, error, hint, as: As = 'input', children, className = '', ...rest }) {
  const id = useId();
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      <As id={id} aria-invalid={Boolean(error)} aria-describedby={error || hint ? `${id}-n` : undefined} {...rest}>{children}</As>
      {(error || hint) && <small id={`${id}-n`} className={error ? 'bad' : ''}>{error?.message || error || hint}</small>}
    </div>
  );
}
export const Check = ({ label, ...rest }) => <label className="check"><input type="checkbox" {...rest} /><span>{label}</span></label>;

export function Img({ src, alt = '', className = '', eager }) {
  return <span className={`img ${className}`}>{src ? <img src={src} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" width="400" height="400" /> : <PackageOpen aria-hidden />}</span>;
}
export const Stars = ({ value, count, size = 14 }) => (
  <span className="stars" role="img" aria-label={`${value} out of 5${count !== undefined ? `, ${count} ratings` : ''}`}>
    <b>{Number(value).toFixed(1)}</b><Star size={size} fill="currentColor" aria-hidden />{count !== undefined && <span>({count})</span>}
  </span>
);
export function Quantity({ value, max = 10, onChange, disabled }) {
  const top = Math.min(10, max);
  return (
    <div className="qty" role="group" aria-label="Quantity">
      <button type="button" aria-label="Decrease quantity" disabled={disabled || value <= 1} onClick={() => onChange(value - 1)}><Minus size={16} /></button>
      <output>{value}</output>
      <button type="button" aria-label="Increase quantity" disabled={disabled || value >= top} onClick={() => onChange(value + 1)}><Plus size={16} /></button>
    </div>
  );
}

export const Skeleton = ({ h = 16, w = '100%', className = '' }) => <span className={`skeleton ${className}`} style={{ height: h, width: w }} aria-hidden />;
export const CardSkeletons = ({ n = 6 }) => <div className="grid" aria-busy="true">{Array.from({ length: n }, (_, i) => <div className="card" key={i}><Skeleton className="square" h="auto" /><Skeleton w="80%" /><Skeleton w="50%" /></div>)}</div>;
export const PageLoader = () => <div className="center-page" role="status"><Loader2 className="spin" size={32} /><span className="sr">Loading</span></div>;
export function Empty({ icon: Icon = PackageOpen, title, children, action }) {
  return <div className="empty"><Icon size={44} strokeWidth={1.4} aria-hidden /><h2>{title}</h2>{children && <p>{children}</p>}{action}</div>;
}
export const ErrorBox = ({ error, retry }) => <Empty icon={AlertCircle} title="This did not load" action={retry && <Button onClick={retry}>Try again</Button>}>{error?.message}</Empty>;
/** Shows a loader, an error or the content, in that order. */
export function Loaded({ state, skeleton, children }) {
  if (state.error && !state.data) return <ErrorBox error={state.error} retry={state.reload} />;
  if (!state.data) return skeleton || <PageLoader />;
  return children(state.data);
}

export function Pagination({ meta, onPage }) {
  if (!meta || meta.pages <= 1) return null;
  const { page, pages } = meta;
  const list = [...new Set([1, page - 1, page, page + 1, pages])].filter((p) => p >= 1 && p <= pages);
  return (
    <nav className="pages" aria-label="Pages">
      <button type="button" disabled={page === 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft size={18} /></button>
      {list.map((p, i) => <span key={p}>{i > 0 && p - list[i - 1] > 1 && <i>…</i>}<button type="button" className={p === page ? 'on' : ''} aria-current={p === page ? 'page' : undefined} onClick={() => onPage(p)}>{p}</button></span>)}
      <button type="button" disabled={page === pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight size={18} /></button>
    </nav>
  );
}

export function Modal({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className="modal" onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="modal-in"><header><h2>{title}</h2><button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><X size={20} /></button></header>{children}</div>
    </dialog>
  );
}
export function ConfirmHost() {
  const c = useSelector((s) => s.ui.confirm);
  const dispatch = useDispatch();
  if (!c) return null;
  const done = (v) => dispatch(answerConfirm(v));
  return <Modal title={c.title} onClose={() => done(false)}><p>{c.text}</p><div className="row end"><Button variant="ghost" onClick={() => done(false)}>Keep it</Button><Button variant={c.danger ? 'danger' : 'primary'} onClick={() => done(true)}>{c.action || 'Continue'}</Button></div></Modal>;
}
export function Toasts() {
  const list = useSelector((s) => s.ui.toasts);
  const dispatch = useDispatch();
  const Icon = { success: CheckCircle2, error: AlertCircle, info: Info };
  return <div className="toasts" role="status" aria-live="polite">{list.map((t) => { const I = Icon[t.kind]; return <div key={t.id} className={`toast ${t.kind}`}><I size={20} aria-hidden /><span>{t.message}</span><button type="button" aria-label="Dismiss" onClick={() => dispatch(dropToast(t.id))}><X size={16} /></button></div>; })}</div>;
}

/** Page title and link-preview tags. React moves these into the document head. */
export function Seo({ title, description, image, path }) {
  const s = useSettings();
  if (!s) return null;
  const site = s.general.name;
  const { seo } = s.website;
  const full = title ? `${title} | ${site}` : seo.title || `${site}: ${s.general.description}`;
  const text = (description || seo.description || s.general.description).slice(0, 200);
  const img = image || seo.image;
  return (
    <>
      <title>{full}</title><meta name="description" content={text} />
      <meta property="og:title" content={full} /><meta property="og:description" content={text} /><meta property="og:site_name" content={site} />
      {img && <meta property="og:image" content={new URL(img, window.location.origin).href} />}
      {path && <link rel="canonical" href={window.location.origin + path} />}
    </>
  );
}
/** Links entered in store settings can point inside the shop or to another site. */
export const SmartLink = ({ to, children, ...rest }) => (/^\//.test(to || '/') ? <Link to={to || '/'} {...rest}>{children}</Link> : <a href={to} rel="noreferrer" {...rest}>{children}</a>);
const tones = { Delivered: 'good', Refunded: 'good', Paid: 'good', Success: 'good', Resolved: 'good', approved: 'good', Cancelled: 'bad', Failed: 'bad', rejected: 'bad', Pending: 'warn', 'Return Requested': 'warn', 'Refund Pending': 'warn', 'Waiting for Customer': 'warn' };
export const Badge = ({ children }) => <span className={`badge ${tones[children] || ''}`}>{children}</span>;
export const date = (d, time) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', ...(time && { hour: 'numeric', minute: '2-digit' }) });
