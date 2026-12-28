import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { Compass, LifeBuoy, MailCheck, Plus } from 'lucide-react';
import { api } from '../services/api.js';
import { useAction, useFetch, useSettings, useUser } from '../hooks/index.js';
import { Badge, Button, date, Empty, Field, Loaded, Pagination, Seo } from '../components/ui.jsx';

export function Contact() {
  const user = useUser();
  const { general: g } = useSettings();
  const { register, handleSubmit, formState: { errors } } = useForm();
  const [sent, setSent] = useState(null);
  const [run, busy] = useAction();
  const submit = handleSubmit(async (v) => { const r = await run(() => api.post('/support', { ...v, ...(user && { name: user.name, email: user.email }), orderNumber: v.orderNumber || undefined }), { quiet: true }); if (r) setSent(r.data); });
  if (sent) return <div className="wrap"><Empty icon={MailCheck} title="We got your message" action={user ? <Button to={`/account/support/${sent.id}`}>View ticket</Button> : <Button to="/">Back to the store</Button>}>Your ticket number is {sent.ticketNumber}. We will reply {user ? 'here and ' : ''}by email.</Empty></div>;
  return (
    <div className="wrap split"><Seo title="Contact us" /><section className="panel"><h1>Contact us</h1><p>The <Link to="/faq">FAQ</Link> may already have your answer.</p>
      <form className="form-grid" onSubmit={submit} noValidate>
        {!user && <><Field label="Your name" autoComplete="name" error={errors.name} {...register('name', { required: 'Enter your name', minLength: { value: 2, message: 'Enter your name' } })} /><Field label="Email" type="email" autoComplete="email" error={errors.email} {...register('email', { required: 'Enter your email', pattern: { value: /^\S+@\S+\.\S+$/, message: 'Enter a valid email address' } })} /></>}
        <Field label="Topic" as="select" {...register('topic')}>{['Order', 'Payment', 'Return', 'Product', 'Account', 'Other'].map((t) => <option key={t}>{t}</option>)}</Field><Field label="Order number (optional)" {...register('orderNumber')} />
        <Field className="wide" label="Subject" error={errors.subject} {...register('subject', { required: 'Enter a subject', minLength: { value: 3, message: 'Use at least 3 characters' }, maxLength: 150 })} />
        <Field className="wide" label="Message" as="textarea" rows={6} error={errors.message} {...register('message', { required: 'Tell us how we can help', minLength: { value: 10, message: 'Please add a little more detail' } })} />
        <div className="wide"><Button type="submit" busy={busy}>Send message</Button></div></form></section>
      <aside className="panel summary"><h2>Other ways to reach us</h2><p><a href={`mailto:${g.email}`}>{g.email}</a></p>{g.phone && <p><a href={`tel:${g.phone}`}>{g.phone}</a></p>}{g.address && <p>{g.address}</p>}</aside></div>
  );
}
export function Faq() {
  const { faqs } = useSettings().website;
  return <div className="wrap reading"><Seo title="Frequently asked questions" /><h1>Frequently asked questions</h1>{faqs.length ? faqs.map((f) => <details key={f.question} className="panel"><summary>{f.question}</summary><p className="prose">{f.answer}</p></details>) : <p>We have not added any questions yet.</p>}<p>Still need help? <Link to="/contact">Contact us</Link></p></div>;
}
export function Policy() {
  const { name } = useParams();
  const { policies } = useSettings().website;
  const title = { returns: 'Returns and refunds', shipping: 'Shipping policy', privacy: 'Privacy policy', terms: 'Terms of use' }[name];
  if (!title || !policies[name]) return <NotFound />;
  return <div className="wrap reading"><Seo title={title} /><h1>{title}</h1><p className="prose">{policies[name]}</p></div>;
}
export function Tickets() {
  const [page, setPage] = useState(1);
  const list = useFetch(`/support?page=${page}`);
  return <section className="panel"><Seo title="Support" /><header className="row between"><h1>Support</h1><Button variant="ghost" to="/contact"><Plus size={16} aria-hidden />New ticket</Button></header>
    <Loaded state={list}>{(items) => (items.length ? <><ul className="feed">{items.map((t) => <li key={t._id}><Link to={`/account/support/${t._id}`}><b>{t.subject}</b><span><Badge>{t.status}</Badge> {t.ticketNumber}</span><small>Updated {date(t.updatedAt, true)}</small></Link></li>)}</ul><Pagination meta={list.meta} onPage={setPage} /></> : <Empty icon={LifeBuoy} title="No support tickets">Questions you send us will appear here.</Empty>)}</Loaded></section>;
}
export function Ticket() {
  const { id } = useParams();
  const state = useFetch(`/support/${id}`);
  const [message, setMessage] = useState('');
  const [run, busy] = useAction();
  const act = async (path, body) => { const r = await run(() => api.post(`/support/${id}/${path}`, body)); if (r) { state.setData(r.data); setMessage(''); } };
  return <section className="panel"><Loaded state={state}>{(t) => <><Seo title={t.subject} /><header className="row between"><div><h1>{t.subject}</h1><small>{t.ticketNumber}, {t.topic}{t.order && <>, order <Link to={`/account/orders/${t.order.orderNumber}`}>{t.order.orderNumber}</Link></>}</small></div><Badge>{t.status}</Badge></header>
    <div className="chat">{t.messages.map((m) => <div key={m._id} className={m.from === 'customer' ? 'me' : ''}><p className="prose">{m.body}</p><small>{m.from === 'customer' ? 'You' : m.authorName}, {date(m.at, true)}</small></div>)}</div>
    {t.status === 'Closed' ? <p>This ticket is closed. <Link to="/contact">Open a new one</Link> if you still need help.</p> : <form onSubmit={(e) => { e.preventDefault(); if (message.trim()) act('reply', { message }); }}><Field label="Your reply" as="textarea" rows={4} value={message} onChange={(e) => setMessage(e.target.value)} required maxLength={5000} /><div className="row"><Button type="submit" busy={busy}>Send reply</Button><Button variant="ghost" disabled={busy} onClick={() => act('close', {})}>Close ticket</Button></div></form>}</>}</Loaded></section>;
}
export const NotFound = () => <div className="wrap"><Seo title="Page not found" /><Empty icon={Compass} title="We could not find that page" action={<Button to="/">Go to the home page</Button>} /></div>;
