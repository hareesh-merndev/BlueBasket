import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import { useForm } from 'react-hook-form';
import { Bell, CreditCard, MapPin, Monitor, Plus, User } from 'lucide-react';
import { api } from '../services/api.js';
import { setUnread, setUser, signedOut } from '../redux/store.js';
import { useAction, useAsk, useFetch, useMoney, useUser } from '../hooks/index.js';
import { write } from '../utils/storage.js';
import { Badge, Button, date, Empty, Field, Img, Loaded, Modal, Pagination, Seo } from '../components/ui.jsx';
import AddressForm from '../components/AddressForm.jsx';
import { passwordRule } from './Auth.jsx';

export function Profile() {
  const user = useUser();
  const dispatch = useDispatch();
  const [run, busy] = useAction();
  const { register, handleSubmit, formState: { errors } } = useForm({ defaultValues: { name: user.name, phone: user.phone, paymentMethod: user.paymentMethod } });
  const save = (fn) => run(async () => { const r = await fn(); dispatch(setUser(r.data)); return r; });
  return (
    <section className="panel"><Seo title="My profile" /><h1>Profile</h1>
      <div className="row avatar-row">{user.avatar ? <Img src={user.avatar} alt="Your photo" className="avatar" /> : <span className="avatar"><User aria-hidden /></span>}
        <label className="btn btn-ghost">Change photo<input type="file" className="sr" accept="image/jpeg,image/png,image/webp" onChange={(e) => { const file = e.target.files[0]; if (!file) return; const f = new FormData(); f.append('images', file); e.target.value = ''; save(() => api.post('/users/me/avatar', f)); }} /></label></div>
      <form className="form-grid" noValidate onSubmit={handleSubmit((v) => save(() => api.patch('/users/me', v)))}>
        <Field label="Full name" autoComplete="name" error={errors.name} {...register('name', { required: 'Enter your name', minLength: { value: 2, message: 'Enter your name' } })} />
        <Field label="Email" value={user.email} readOnly hint={user.emailVerified ? 'Confirmed' : 'Not confirmed yet'} />
        <Field label="Mobile number" inputMode="tel" autoComplete="tel-national" error={errors.phone} {...register('phone', { pattern: { value: /^[6-9]\d{9}$/, message: 'Enter a 10-digit mobile number' } })} />
        <Field label="Preferred way to pay" as="select" hint="Selected for you at checkout. We never store card details." {...register('paymentMethod')}><option value="">No preference</option><option value="PAYTM">Paytm</option><option value="COD">Cash on Delivery</option></Field>
        <div className="wide"><Button type="submit" busy={busy}>Save changes</Button></div></form></section>
  );
}
export function Addresses() {
  const list = useFetch('/addresses');
  const [editing, setEditing] = useState(null);
  const [run, busy] = useAction();
  const ask = useAsk();
  const remove = async (a) => { if (await ask({ title: 'Remove this address?', text: `${a.line1}, ${a.city}`, action: 'Remove', danger: true }) && await run(() => api.delete(`/addresses/${a._id}`))) list.reload(); };
  return (
    <section className="panel"><Seo title="Addresses" /><header className="row between"><h1>Addresses</h1><Button variant="ghost" onClick={() => setEditing('new')}><Plus size={16} aria-hidden />Add</Button></header>
      <Loaded state={list}>{(items) => (items.length ? <div className="cards">{items.map((a) => <article key={a._id}><b>{a.fullName}</b> <Badge>{a.label}</Badge>{a.isDefault && <Badge>Default</Badge>}<p>{[a.line1, a.line2, a.landmark, a.city, a.state].filter(Boolean).join(', ')} {a.pincode}<br />{a.phone}</p><div className="row"><button type="button" className="link" onClick={() => setEditing(a)}>Edit</button><button type="button" className="link" disabled={busy} onClick={() => remove(a)}>Remove</button></div></article>)}</div> : <Empty icon={MapPin} title="No saved addresses">Add one to check out faster.</Empty>)}</Loaded>
      {editing && <Modal title={editing === 'new' ? 'Add an address' : 'Edit address'} onClose={() => setEditing(null)}><AddressForm address={editing === 'new' ? null : editing} done={() => { setEditing(null); list.reload(); }} /></Modal>}</section>
  );
}
export function Payments() {
  const [page, setPage] = useState(1);
  const list = useFetch(`/payments?page=${page}`);
  const money = useMoney();
  return (
    <section className="panel"><Seo title="Payments" /><h1>Payment history</h1>
      <Loaded state={list}>{(items) => (items.length ? <><div className="table-wrap"><table><thead><tr><th>Date</th><th>Order</th><th>Method</th><th>Amount</th><th>Status</th></tr></thead><tbody>
        {items.map((p) => <tr key={p._id}><td>{date(p.createdAt)}</td><td><Link to={`/account/orders/${p.order?.orderNumber}`}>{p.order?.orderNumber}</Link></td><td>{p.method === 'COD' ? 'Cash on Delivery' : `Paytm ${p.paymentMode || ''}`}{p.txnId && <small className="block">Transaction {p.txnId}</small>}</td><td>{money(p.amount)}{p.refunds.map((r) => <small className="block" key={r.refId}>{money(r.amount)} refund: {r.status.toLowerCase()}</small>)}</td><td><Badge>{p.status}</Badge></td></tr>)}
      </tbody></table></div><Pagination meta={list.meta} onPage={setPage} /></> : <Empty icon={CreditCard} title="No payments yet" />)}</Loaded></section>
  );
}
export function Notifications() {
  const list = useFetch('/notifications');
  const dispatch = useDispatch();
  const [run] = useAction();
  const mark = (id) => run(async () => { await api.post(id ? `/notifications/${id}/read` : '/notifications/read'); list.setData(list.data.map((n) => (!id || n._id === id ? { ...n, read: true } : n))); dispatch(setUnread(id ? list.data.filter((n) => !n.read && n._id !== id).length : 0)); }, { quiet: true });
  return (
    <section className="panel"><Seo title="Notifications" /><header className="row between"><h1>Notifications</h1>{list.data?.some((n) => !n.read) && <Button variant="ghost" onClick={() => mark()}>Mark all as read</Button>}</header>
      <Loaded state={list}>{(items) => (items.length ? <ul className="feed">{items.map((n) => <li key={n._id} className={n.read ? '' : 'new'}><Link to={n.link || '#'} onClick={() => !n.read && mark(n._id)}><b>{n.title}</b><span>{n.message}</span><small>{date(n.createdAt, true)}</small></Link></li>)}</ul> : <Empty icon={Bell} title="You are all caught up">Order updates will appear here.</Empty>)}</Loaded></section>
  );
}
const device = (ua = '') => `${/Edg/.test(ua) ? 'Edge' : /Chrome/.test(ua) ? 'Chrome' : /Firefox/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : 'Browser'} on ${/Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'an unknown device'}`;
export function Security() {
  const { register, handleSubmit, reset, formState: { errors } } = useForm();
  const list = useFetch('/users/me/sessions');
  const [run, busy] = useAction();
  const [deleting, setDeleting] = useState(false);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const remove = async (e) => {
    e.preventDefault();
    const password = new FormData(e.target).get('password');
    if (await run(() => api.delete('/users/me', { data: { password } }))) { write('hadSession', false); navigate('/'); dispatch(signedOut()); }
  };
  return (
    <><Seo title="Security" />
      <section className="panel"><h1>Change password</h1><form className="narrow" noValidate onSubmit={handleSubmit(async (v) => { if (await run(() => api.post('/users/me/password', v))) { reset(); list.reload(); } })}>
        <Field label="Current password" type="password" autoComplete="current-password" error={errors.currentPassword} {...register('currentPassword', { required: 'Enter your current password' })} />
        <Field label="New password" type="password" autoComplete="new-password" error={errors.newPassword} hint="At least 8 characters with a letter and a number" {...register('newPassword', passwordRule)} /><Button type="submit" busy={busy}>Change password</Button></form></section>
      <section className="panel"><header className="row between"><h2>Signed-in devices</h2>{list.data?.length > 1 && <Button variant="ghost" onClick={async () => { if (await run(() => api.delete('/users/me/sessions'))) list.reload(); }}>Sign out other devices</Button>}</header>
        <Loaded state={list}>{(items) => <ul className="devices">{items.map((s) => <li key={s.id}><Monitor size={20} aria-hidden /><div><b>{device(s.userAgent)}</b><small>{s.current ? 'This device' : `Last used ${date(s.lastUsed, true)}`}, {s.ip}</small></div>{!s.current && <button type="button" className="link" onClick={async () => { if (await run(() => api.delete(`/users/me/sessions/${s.id}`))) list.reload(); }}>Sign out</button>}</li>)}</ul>}</Loaded></section>
      <section className="panel"><h2>Delete account</h2><p>This removes your profile, addresses, wishlist and sign-in. We keep past order records because tax law requires them.</p><Button variant="danger" onClick={() => setDeleting(true)}>Delete my account</Button></section>
      {deleting && <Modal title="Delete your account?" onClose={() => setDeleting(false)}><form onSubmit={remove}><p>This cannot be undone.</p><Field label="Enter your password to confirm" name="password" type="password" autoComplete="current-password" required /><div className="row end"><Button variant="ghost" onClick={() => setDeleting(false)}>Keep my account</Button><Button type="submit" variant="danger" busy={busy}>Delete account</Button></div></form></Modal>}</>
  );
}
