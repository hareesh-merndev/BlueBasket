import { useEffect, useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import { ImagePlus, Loader2, Plus, Search, Trash2 } from 'lucide-react';
import { upload } from '../services/api.js';
import { toast } from '../redux/store.js';
import { Button, Empty, Img, Loaded, Pagination } from './ui.jsx';

export function Page({ title, actions, children }) {
  useEffect(() => { document.title = `${title} | Admin`; }, [title]);
  return <div className="page"><header className="page-head"><h1>{title}</h1><div className="row">{actions}</div></header>{children}</div>;
}
export function SearchBar({ list, placeholder = 'Search', children }) {
  const current = list.params.get('search') || '';
  const [q, setQ] = useState(current);
  useEffect(() => setQ(current), [current]);
  return <div className="bar"><form className="search-bar" role="search" onSubmit={(e) => { e.preventDefault(); list.set({ search: q.trim() }); }}><Search size={18} aria-hidden /><input type="search" aria-label={placeholder} placeholder={placeholder} value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) list.set({ search: '' }); }} /></form>{children}</div>;
}
/** A filter dropdown bound to an address-bar parameter. */
export const Filter = ({ list, name, label, options }) => (
  <select aria-label={label} value={list.params.get(name) || ''} onChange={(e) => list.set({ [name]: e.target.value })}><option value="">{label}: all</option>{options.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{t}</option>; })}</select>
);
export function Table({ list, columns, row, empty = 'Nothing here yet', emptyText }) {
  return (
    <section className={`panel table-panel ${list.loading && list.data ? 'dim' : ''}`} aria-busy={list.loading}><Loaded state={list}>{(items) => (items.length ? <>
      <div className="table-wrap"><table><thead><tr>{columns.map((c, i) => <th key={c || i}>{c || <span className="sr">Actions</span>}</th>)}</tr></thead><tbody>{items.map(row)}</tbody></table></div>
      {list.meta && <footer className="table-foot"><span>{list.meta.total} in total</span><Pagination meta={list.meta} onPage={(p) => list.set({ page: String(p) })} /></footer>}</> : <Empty title={empty}>{emptyText}</Empty>)}</Loaded></section>
  );
}
export function Images({ value, onChange, max = 10, label = 'Images' }) {
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  const dispatch = useDispatch();
  const pick = async (e) => {
    const files = [...e.target.files].slice(0, max - value.length);
    e.target.value = '';
    if (!files.length) return;
    setBusy(true);
    try { onChange([...value, ...(await upload(files))]); } catch (err) { dispatch(toast(err.message, 'error')); } finally { setBusy(false); }
  };
  const move = (i) => { const next = [...value]; next.unshift(next.splice(i, 1)[0]); onChange(next); };
  return (
    <div className="images"><span className="label">{label}</span><div className="row">
      {value.map((x, i) => <figure key={x.url}><Img src={x.url} alt="" /><figcaption>{max > 1 && (i ? <button type="button" className="link" onClick={() => move(i)}>Make main</button> : <span>Main</span>)}<button type="button" aria-label="Remove image" onClick={() => onChange(value.filter((_, n) => n !== i))}><Trash2 size={15} /></button></figcaption></figure>)}
      {value.length < max && <button type="button" className="add-image" disabled={busy} onClick={() => input.current.click()}>{busy ? <Loader2 className="spin" /> : <ImagePlus aria-hidden />}<span>{busy ? 'Uploading' : 'Add image'}</span></button>}
      <input ref={input} type="file" hidden multiple={max > 1} accept="image/jpeg,image/png,image/webp" onChange={pick} /></div><small>JPG, PNG or WebP, up to 5 MB each</small></div>
  );
}
/** Edits a list of small records, such as specifications, links or questions. */
export function Rows({ label, value, onChange, fields, blank, add = 'Add a row', max = 60 }) {
  const set = (i, k, v) => onChange(value.map((r, n) => (n === i ? { ...r, [k]: v } : r)));
  return (
    <div className="rows"><span className="label">{label}</span>
      {value.map((r, i) => <div className="rows-line" key={r._id || i}>{fields.map(({ key, label: l, type = 'text', as: As = 'input', ...rest }) => (type === 'checkbox'
        ? <label className="check" key={key}><input type="checkbox" checked={Boolean(r[key])} onChange={(e) => set(i, key, e.target.checked)} />{l}</label>
        : <label key={key} className={As === 'textarea' ? 'grow' : ''}><small>{l}</small><As {...(As === 'input' && { type })} {...rest} value={r[key] ?? ''} onChange={(e) => set(i, key, type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} /></label>))}
        <button type="button" className="icon-btn" aria-label={`Remove row ${i + 1}`} onClick={() => onChange(value.filter((_, n) => n !== i))}><Trash2 size={17} /></button></div>)}
      {value.length < max && <div><Button variant="ghost" onClick={() => onChange([...value, { ...blank }])}><Plus size={16} aria-hidden />{add}</Button></div>}</div>
  );
}
export const localTime = (d) => { if (!d) return ''; const x = new Date(d); return new Date(x - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
