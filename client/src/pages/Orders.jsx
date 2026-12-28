import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check, Download, ExternalLink, Package } from 'lucide-react';
import { api, download } from '../services/api.js';
import { useAction, useFetch, useMoney } from '../hooks/index.js';
import { Badge, Button, date, Empty, Field, Img, Loaded, Modal, Pagination, Seo } from '../components/ui.jsx';
import { Totals } from '../components/products.jsx';

export function Orders() {
  const [page, setPage] = useState(1);
  const list = useFetch(`/orders?page=${page}`);
  const money = useMoney();
  return (
    <section className="panel"><Seo title="My orders" /><h1>Orders</h1>
      <Loaded state={list}>{(items) => (items.length ? <><ul className="orders">{items.map((o) => <li key={o._id}><Link to={`/account/orders/${o.orderNumber}`}><Img src={o.items[0].image} /><div><b>{o.items[0].name}{o.items.length > 1 && ` and ${o.items.length - 1} more`}</b><small>{o.orderNumber}, {date(o.createdAt)}</small></div><span>{money(o.amounts.total)}</span><Badge>{o.status}</Badge></Link></li>)}</ul><Pagination meta={list.meta} onPage={setPage} /></>
        : <Empty icon={Package} title="No orders yet" action={<Button to="/products">Start shopping</Button>} />)}</Loaded></section>
  );
}
const PATH = ['Confirmed', 'Processing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered'];
function Progress({ o }) {
  if (['Pending', 'Cancelled'].includes(o.status)) return null;
  const at = Math.max(...PATH.map((s, i) => (o.timeline.some((t) => t.status === s) ? i : -1)));
  return <ol className="progress" aria-label="Delivery progress">{PATH.map((s, i) => <li key={s} className={i <= at ? 'done' : ''} aria-current={i === at ? 'step' : undefined}><span>{i <= at && <Check size={14} aria-hidden />}</span>{s}</li>)}</ol>;
}
function ReturnForm({ o, close, done }) {
  const [picked, setPicked] = useState({});
  const [run, busy] = useAction();
  const submit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const items = Object.entries(picked).filter(([, q]) => q > 0).map(([itemId, quantity]) => ({ itemId, quantity }));
    const r = await run(() => (items.length ? api.post(`/orders/${o.orderNumber}/return`, { kind: f.get('kind'), reason: f.get('reason'), items }) : Promise.reject(new Error('Choose at least one item'))));
    if (r) { done(); close(); }
  };
  return (
    <Modal title="Return or replace" onClose={close}><form onSubmit={submit}><p>You can send one request per order, so include everything you want to send back.</p>
      {o.items.map((i) => <div className="row between pick" key={i._id}><span>{i.name} {[i.color, i.size].filter(Boolean).join(', ')}</span><select aria-label={`Quantity of ${i.name} to send back`} value={picked[i._id] || 0} onChange={(e) => setPicked({ ...picked, [i._id]: Number(e.target.value) })}>{Array.from({ length: i.quantity + 1 }, (_, n) => <option key={n} value={n}>{n || 'None'}</option>)}</select></div>)}
      <Field label="What would you like?" as="select" name="kind"><option value="Return">Return for a refund</option><option value="Replacement">Send me a replacement</option></Field>
      <Field label="Reason" as="textarea" name="reason" rows={3} required minLength={5} maxLength={1000} /><div className="row end"><Button type="submit" busy={busy}>Send request</Button></div></form></Modal>
  );
}
export function OrderDetail() {
  const { number } = useParams();
  const state = useFetch(`/orders/${number}`);
  const [open, setOpen] = useState(null);
  const [run, busy] = useAction();
  const money = useMoney();
  const cancel = async (e) => { e.preventDefault(); const reason = new FormData(e.target).get('reason'); if (await run(() => api.post(`/orders/${number}/cancel`, { reason }))) { setOpen(null); state.reload(); } };
  return (
    <Loaded state={state}>{(o) => { const r = o.returnRequest; const a = o.address; return <>
      <Seo title={`Order ${o.orderNumber}`} />
      <section className="panel"><header className="row between"><div><h1>Order {o.orderNumber}</h1><small>Placed {date(o.createdAt, true)}</small></div><Badge>{o.status}</Badge></header>
        <Progress o={o} />
        {o.estimatedDelivery && PATH.slice(0, 5).includes(o.status) && <p>Expected by {date(o.estimatedDelivery)}</p>}
        {o.shipment?.trackingNumber && <p>{o.shipment.courier}: <b>{o.shipment.trackingNumber}</b> {o.shipment.trackingUrl && <a href={o.shipment.trackingUrl} target="_blank" rel="noreferrer">Track with courier <ExternalLink size={14} aria-hidden /></a>}</p>}
        {o.cancellation?.state === 'Requested' && <p className="notice">We are reviewing your cancellation request.</p>}{o.cancellation?.state === 'Rejected' && <p className="notice">We could not cancel this order. {o.cancellation.adminNote}</p>}
        {r?.state && <p className="notice">{r.kind} {r.state.toLowerCase()}. {r.kind === 'Return' && r.refundAmount > 0 && `Refund amount: ${money(r.refundAmount)}. `}{r.adminNote}</p>}
        {o.replacementNumber && <p>Replacement order: <Link to={`/account/orders/${o.replacementNumber}`}>{o.replacementNumber}</Link></p>}{o.originalNumber && <p>Replaces order <Link to={`/account/orders/${o.originalNumber}`}>{o.originalNumber}</Link></p>}
        <div className="row wrap-row">{o.actions.pay && <Button to={`/payment/${o.orderNumber}`}>Complete payment</Button>}{(o.actions.cancel || o.actions.requestCancel) && <Button variant="ghost" onClick={() => setOpen('cancel')}>{o.actions.cancel ? 'Cancel order' : 'Request cancellation'}</Button>}{o.actions.return && <Button variant="ghost" onClick={() => setOpen('return')}>Return or replace</Button>}{o.actions.invoice && <Button variant="ghost" busy={busy} onClick={() => run(() => download(`/orders/${o.orderNumber}/invoice`, `invoice-${o.orderNumber}.pdf`), { quiet: true })}><Download size={16} aria-hidden />Invoice</Button>}</div></section>
      <section className="panel"><h2>Items</h2><div className="mini-lines">{o.items.map((i) => <div key={i._id}><Img src={i.image} /><div><Link to={`/p/${i.slug}`}><b>{i.name}</b></Link><small>{[i.color, i.size, `Quantity ${i.quantity}`].filter(Boolean).join(', ')}</small>{o.deliveredAt && <Link to={`/p/${i.slug}#reviews`}>Review this product</Link>}</div><span>{money(i.lineTotal)}</span></div>)}</div></section>
      <div className="two"><section className="panel"><h2>Delivery address</h2><p><b>{a.fullName}</b><br />{[a.line1, a.line2, a.landmark].filter(Boolean).join(', ')}<br />{a.city}, {a.state} {a.pincode}<br />{a.phone}</p><h2>Payment</h2><p>{{ PAYTM: 'Paytm', COD: 'Cash on Delivery', NONE: 'No payment needed' }[o.paymentMethod]} <Badge>{o.paymentStatus}</Badge>{o.refundedAmount > 0 && <><br />{money(o.refundedAmount)} refunded</>}</p></section>
        <section className="panel"><h2>Price details</h2><Totals quote={{ ...o, items: o.items.map((i) => ({ ...i, stock: 1 })) }} /></section></div>
      <section className="panel"><h2>Timeline</h2><ol className="timeline">{[...o.timeline].reverse().map((t, i) => <li key={i}><b>{t.status}</b>{t.note && <span>{t.note}</span>}<small>{date(t.at, true)}</small></li>)}</ol></section>
      {open === 'cancel' && <Modal title={o.actions.cancel ? 'Cancel this order?' : 'Request cancellation'} onClose={() => setOpen(null)}><form onSubmit={cancel}>{!o.actions.cancel && <p>We are already preparing this order, so our team will check if it can still be stopped.</p>}<Field label="Reason" as="textarea" name="reason" rows={3} required minLength={3} maxLength={500} /><div className="row end"><Button variant="ghost" onClick={() => setOpen(null)}>Keep order</Button><Button type="submit" variant="danger" busy={busy}>{o.actions.cancel ? 'Cancel order' : 'Send request'}</Button></div></form></Modal>}
      {open === 'return' && <ReturnForm o={o} close={() => setOpen(null)} done={state.reload} />}
    </>; }}</Loaded>
  );
}
