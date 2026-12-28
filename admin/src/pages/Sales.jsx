import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import { api, download } from '../services/api.js';
import { can } from '../redux/store.js';
import { useAction, useFetch, useList, useMoney, useUser } from '../hooks/index.js';
import { Badge, Button, Check, date, Empty, Field, Img, Loaded, Modal } from '../components/ui.jsx';
import { Filter, Page, SearchBar, Table } from '../components/kit.jsx';

const STATUSES = ['Pending', 'Confirmed', 'Processing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled', 'Return Requested', 'Returned', 'Refunded'];
const METHOD = { PAYTM: 'Paytm', COD: 'Cash on Delivery', NONE: 'Replacement' };
const form = (e) => { e.preventDefault(); return Object.fromEntries([...new FormData(e.target)].map(([k, v]) => [k, v.trim()]).filter(([, v]) => v !== '')); };

export function Orders() {
  const list = useList('/orders');
  const money = useMoney();
  return (
    <Page title="Orders"><SearchBar list={list} placeholder="Order, customer, phone or tracking number"><Filter list={list} name="queue" label="Needs action" options={[['cancellations', 'Cancellation requests'], ['returns', 'Returns'], ['refunds', 'Refunds waiting']]} /><Filter list={list} name="status" label="Status" options={STATUSES} /><Filter list={list} name="paymentMethod" label="Payment" options={[['PAYTM', 'Paytm'], ['COD', 'Cash on Delivery']]} />
      <label className="row">From <input type="date" value={list.params.get('from') || ''} onChange={(e) => list.set({ from: e.target.value })} /></label><label className="row">To <input type="date" value={list.params.get('to') || ''} onChange={(e) => list.set({ to: e.target.value })} /></label></SearchBar>
      <Table list={list} columns={['Order', 'Customer', 'Items', 'Total', 'Payment', 'Status']} empty="No orders found" row={(o) => <tr key={o._id}><td><Link to={`/orders/${o.orderNumber}`}>{o.orderNumber}</Link><small className="block">{date(o.createdAt, true)}</small></td><td>{o.address.fullName}<small className="block">{o.user?.email}</small></td><td>{o.items.reduce((n, i) => n + i.quantity, 0)}</td><td>{money(o.amounts.total)}</td><td>{METHOD[o.paymentMethod]}<small className="block">{o.paymentStatus}</small></td><td><Badge>{o.status}</Badge>{o.cancellation?.state === 'Requested' && <small className="block warn">Wants to cancel</small>}</td></tr>} /></Page>
  );
}
export function OrderDetail() {
  const { number } = useParams();
  const state = useFetch(`/orders/${number}`);
  const [run, busy] = useAction();
  const [open, setOpen] = useState(null);
  const [restock, setRestock] = useState(true);
  const money = useMoney();
  const user = useUser();
  const send = async (path, body, method = 'post') => { const r = await run(() => api[method](`/orders/${number}/${path}`, body)); if (r) { state.setData(r.data); setOpen(null); } };
  const orders = can(user, 'orders.manage');
  const returns = can(user, 'returns.manage');
  return (
    <Loaded state={state}>{(o) => {
      const a = o.address; const r = o.returnRequest; const t = o.amounts;
      const paid = o.payments.find((p) => p.status === 'Success');
      const openRefund = paid ? paid.refunds.filter((x) => x.status !== 'Failed').reduce((n, x) => n + x.amount, 0) : 0;
      const canRefund = returns && paid && ['Cancelled', 'Returned', 'Delivered', 'Refunded'].includes(o.status) && openRefund < paid.amount;
      return <Page title={`Order ${o.orderNumber}`} actions={<>{!['Pending', 'Cancelled'].includes(o.status) && o.paymentMethod !== 'NONE' && <Button variant="ghost" onClick={() => run(() => download(`/orders/${number}/invoice`, `invoice-${number}.pdf`), { quiet: true })}><Download size={16} aria-hidden />Invoice</Button>}{orders && ['Pending', 'Confirmed', 'Processing', 'Packed'].includes(o.status) && <Button variant="ghost" onClick={() => setOpen('cancel')}>Cancel order</Button>}{canRefund && <Button variant="ghost" onClick={() => setOpen('refund')}>Refund</Button>}</>}>
        <div className="edit"><div className="stack">
          {o.cancellation?.state === 'Requested' && <section className="panel attention"><h2>Cancellation requested</h2><p>{o.cancellation.reason}</p>{orders && <form onSubmit={(e) => { const v = form(e); send('cancellation', { approve: e.nativeEvent.submitter.value === 'yes', note: v.note || '' }); }}><Field label="Note to the customer (optional)" name="note" /><div className="row"><Button type="submit" value="yes" busy={busy}>Approve and cancel</Button><Button type="submit" value="no" variant="ghost" disabled={busy}>Decline</Button></div></form>}</section>}
          {r?.state && <section className="panel attention"><h2>{r.kind}: {r.state.toLowerCase()}</h2><ul>{r.items.map((i) => { const x = o.items.find((y) => y._id === i.itemId); return <li key={i.itemId}>{i.quantity} × {x?.name} {[x?.color, x?.size].filter(Boolean).join(', ')}</li>; })}</ul><p>Reason: {r.reason}</p>{r.adminNote && <p>Note: {r.adminNote}</p>}{r.kind === 'Return' && <p>Refund amount: <b>{money(r.refundAmount)}</b></p>}
            {returns && r.state === 'Requested' && <form onSubmit={(e) => { const v = form(e); send('return', { action: e.nativeEvent.submitter.value, note: v.note || '', ...(v.refundAmount && { refundAmount: Number(v.refundAmount) }) }); }}>{r.kind === 'Return' && <Field label="Refund amount" name="refundAmount" type="number" step="0.01" min="0" max={r.refundAmount} defaultValue={r.refundAmount} />}<Field label="Note to the customer (optional)" name="note" /><div className="row"><Button type="submit" value="approve" busy={busy}>Approve</Button><Button type="submit" value="reject" variant="ghost" disabled={busy}>Decline</Button></div></form>}
            {returns && r.state === 'Approved' && <div className="stack"><Check label="Put the items back in stock" checked={restock} onChange={(e) => setRestock(e.target.checked)} /><div><Button busy={busy} onClick={() => send('return', { action: 'receive', restock })}>{r.kind === 'Return' ? 'Items received' : 'Items received, send replacement'}</Button></div></div>}</section>}
          <section className="panel"><header className="row between"><h2>Items</h2><Badge>{o.status}</Badge></header><ul className="mini">{o.items.map((i) => <li key={i._id}><Img src={i.image} /><span>{i.name}<small className="block">{[i.sku, i.color, i.size].filter(Boolean).join(', ')}</small></span><span>{i.quantity} × {money(i.price)}</span><b>{money(i.lineTotal)}</b></li>)}</ul>
            <dl className="totals">{[['Subtotal', t.subtotal], ['Discount', -t.discount], ['Delivery', t.shipping], ['Cash on Delivery fee', t.codFee], [`GST${o.taxInclusive ? ' (included)' : ''}`, t.tax]].filter(([k, v]) => v || k === 'Subtotal').map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{money(v)}</dd></div>)}<div className="grand"><dt>Total</dt><dd>{money(t.total)}</dd></div></dl>{o.coupon?.code && <p>Coupon used: {o.coupon.code}</p>}</section>
          {orders && o.next.length > 0 && o.cancellation?.state !== 'Requested' && <section className="panel"><h2>Update status</h2><Advance key={o.status} o={o} busy={busy} send={send} /></section>}
          <section className="panel"><h2>Payments</h2>{o.payments.length ? o.payments.map((p) => <div className="pay" key={p._id}><div className="row between"><span>{METHOD[p.method]} {p.paymentMode} <Badge>{p.status}</Badge></span><b>{money(p.amount)}</b></div><small>{[p.txnId && `Transaction ${p.txnId}`, p.gatewayOrderId && `Reference ${p.gatewayOrderId}`, p.gatewayMessage, p.environment === 'staging' && 'Test payment'].filter(Boolean).join('. ')}</small>{p.refunds.map((x) => <small key={x.refId}>Refund {money(x.amount)}: {x.status}. {x.reason}. {x.reference || x.refId} {x.status === 'Failed' && x.message}</small>)}</div>) : <p>No payment needed.</p>}</section>
        </div><aside className="stack">
          <section className="panel"><h2>Customer</h2><p>{can(user, 'customers.manage') ? <Link to={`/customers/${o.user?._id}`}>{o.user?.name}</Link> : o.user?.name}<br />{o.user?.email}<br />{o.user?.phone}</p></section>
          <section className="panel"><h2>Deliver to</h2><p><b>{a.fullName}</b><br />{[a.line1, a.line2, a.landmark].filter(Boolean).join(', ')}<br />{a.city}, {a.state} {a.pincode}<br />{a.phone}</p></section>
          <section className="panel"><header className="row between"><h2>Courier</h2>{orders && ['Confirmed', 'Processing', 'Packed', 'Shipped', 'Out for Delivery'].includes(o.status) && <button type="button" className="link" onClick={() => setOpen('courier')}>Edit</button>}</header>{o.shipment?.trackingNumber ? <p>{o.shipment.courier}<br />{o.shipment.trackingUrl ? <a href={o.shipment.trackingUrl} target="_blank" rel="noreferrer">{o.shipment.trackingNumber}</a> : o.shipment.trackingNumber}</p> : <p>Not shipped yet</p>}</section>
          {(o.replacementOrder || o.replacementOf) && <section className="panel"><h2>{o.replacementOrder ? 'Replacement order' : 'Replaces order'}</h2><Link to={`/orders/${(o.replacementOrder || o.replacementOf).orderNumber}`}>{(o.replacementOrder || o.replacementOf).orderNumber}</Link></section>}
          <section className="panel"><h2>Timeline</h2><ol className="timeline">{[...o.timeline].reverse().map((x, i) => <li key={i}><b>{x.status}</b><span>{x.note}</span><small>{date(x.at, true)}, {x.by}</small></li>)}</ol></section></aside></div>
        {open === 'cancel' && <Modal title="Cancel this order?" onClose={() => setOpen(null)}><form onSubmit={(e) => send('cancel', form(e))}><p>Stock is restored and the customer is told why.{o.paymentStatus === 'Paid' && ' Their payment will be refunded.'}</p><Field label="Reason" name="reason" as="textarea" rows={3} required minLength={3} /><div className="row end"><Button type="submit" variant="danger" busy={busy}>Cancel order</Button></div></form></Modal>}
        {open === 'courier' && <Modal title="Courier details" onClose={() => setOpen(null)}><form onSubmit={(e) => send('shipment', form(e), 'put')}><Field label="Courier" name="courier" required defaultValue={o.shipment?.courier} /><Field label="Tracking number" name="trackingNumber" required defaultValue={o.shipment?.trackingNumber} /><Field label="Tracking link (optional)" name="trackingUrl" type="url" defaultValue={o.shipment?.trackingUrl} /><div className="row end"><Button type="submit" busy={busy}>Save</Button></div></form></Modal>}
        {open === 'refund' && <Modal title="Refund" onClose={() => setOpen(null)}><form onSubmit={(e) => { const v = form(e); send('refund', { ...v, amount: Number(v.amount) }); }}><p>{paid.method === 'COD' ? 'Send the money yourself first, then record it here.' : 'The money goes back through Paytm to the original payment method.'}</p><Field label="Amount" name="amount" type="number" step="0.01" min="0.01" max={(paid.amount - openRefund).toFixed(2)} defaultValue={(r?.state === 'Received' && r.refundAmount) || (paid.amount - openRefund).toFixed(2)} required />{paid.method === 'COD' && <Field label="Bank or UPI reference" name="reference" required />}<Field label="Reason" name="reason" required minLength={3} /><div className="row end"><Button type="submit" busy={busy}>{paid.method === 'COD' ? 'Record refund' : 'Send refund'}</Button></div></form></Modal>}
      </Page>;
    }}</Loaded>
  );
}
function Advance({ o, busy, send }) {
  const [status, setStatus] = useState(o.next[0]);
  return <form onSubmit={(e) => send('status', { ...form(e), status })}><div className="form-grid"><Field label="New status" as="select" value={status} onChange={(e) => setStatus(e.target.value)}>{o.next.map((s) => <option key={s}>{s}</option>)}</Field><Field label="Note (optional)" name="note" hint="The customer can see this" />{status === 'Shipped' && <><Field label="Courier" name="courier" defaultValue={o.shipment?.courier} /><Field label="Tracking number" name="trackingNumber" required defaultValue={o.shipment?.trackingNumber} /></>}</div>{status === 'Delivered' && o.paymentMethod === 'COD' && <p className="hint">This also records {o.amounts.total} as collected in cash.</p>}<div><Button type="submit" busy={busy}>Move to {status}</Button></div></form>;
}

export function Payments() {
  const list = useList('/payments');
  const money = useMoney();
  const [run, busy] = useAction();
  return <Page title="Payments"><SearchBar list={list} placeholder="Order, reference or transaction number" /><Table list={list} columns={['Date', 'Order', 'Customer', 'Method', 'Amount', 'Status', '']} empty="No payments yet" row={(p) => <tr key={p._id}><td>{date(p.createdAt, true)}</td><td>{p.order ? <Link to={`/orders/${p.order.orderNumber}`}>{p.order.orderNumber}</Link> : '–'}<small className="block">{p.txnId || p.gatewayOrderId}</small></td><td>{p.user?.name}</td><td>{METHOD[p.method]}{p.environment === 'staging' && <small className="block">Test payment</small>}</td><td>{money(p.amount)}{p.refunds.map((r) => <small className="block" key={r.refId}>{money(r.amount)} refund: {r.status}</small>)}</td><td><Badge>{p.status}</Badge><small className="block">{p.gatewayMessage}</small></td><td>{p.method === 'PAYTM' && p.status !== 'Success' && <button type="button" className="link" disabled={busy} onClick={async () => { if (await run(() => api.post(`/payments/${p._id}/check`))) list.reload(); }}>Check with Paytm</button>}</td></tr>} /></Page>;
}

export function Customers() {
  const list = useList('/customers');
  const money = useMoney();
  return <Page title="Customers"><SearchBar list={list} placeholder="Name, email or phone"><Filter list={list} name="status" label="Account" options={['active', 'inactive', 'blocked']} /></SearchBar><Table list={list} columns={['Customer', 'Phone', 'Orders', 'Spent', 'Joined', 'Account']} empty="No customers found" row={(u) => <tr key={u._id}><td><Link to={`/customers/${u._id}`}>{u.name}</Link><small className="block">{u.email}{!u.emailVerified && ' (not confirmed)'}</small></td><td>{u.phone || '–'}</td><td>{u.orders}</td><td>{money(u.spent)}</td><td>{date(u.createdAt)}</td><td><Badge>{u.status}</Badge></td></tr>} /></Page>;
}
export function CustomerDetail() {
  const { id } = useParams();
  const state = useFetch(`/customers/${id}`);
  const [run, busy] = useAction();
  const [open, setOpen] = useState(null);
  const money = useMoney();
  const user = useUser();
  const set = async (status, reason = '') => { if (await run(() => api.patch(`/customers/${id}/status`, { status, reason }))) { setOpen(null); state.reload(); } };
  return <Loaded state={state}>{(u) => <Page title={u.name} actions={u.status === 'active' ? <><Button variant="ghost" onClick={() => setOpen('inactive')}>Deactivate</Button><Button variant="danger" onClick={() => setOpen('blocked')}>Block</Button></> : u.status !== 'deleted' && <Button busy={busy} onClick={() => set('active')}>Reactivate account</Button>}>
    <div className="edit"><div className="stack"><section className="panel"><h2>Orders</h2>{u.orders.length ? <div className="table-wrap"><table><tbody>{u.orders.map((o) => <tr key={o._id}><td>{can(user, 'orders.manage', 'returns.manage') ? <Link to={`/orders/${o.orderNumber}`}>{o.orderNumber}</Link> : o.orderNumber}</td><td>{date(o.createdAt)}</td><td>{money(o.amounts.total)}</td><td><Badge>{o.status}</Badge></td></tr>)}</tbody></table></div> : <Empty title="No orders yet" />}</section>
      <section className="panel"><h2>Support tickets</h2>{u.tickets.length ? <ul className="feed">{u.tickets.map((t) => <li key={t._id}><Link to={`/support/${t._id}`}><b>{t.subject}</b><span>{t.ticketNumber}, {t.status}</span></Link></li>)}</ul> : <p>None</p>}</section></div>
      <aside className="stack"><section className="panel"><h2>Account</h2><p><Badge>{u.status}</Badge></p>{u.blockReason && <p>Reason: {u.blockReason}</p>}<p>{u.email}<br />{u.phone}</p><p>Joined {date(u.createdAt)}{u.lastLoginAt && <><br />Last signed in {date(u.lastLoginAt, true)}</>}</p><p>Total spent: <b>{money(u.spent)}</b></p></section><section className="panel"><h2>Addresses</h2>{u.addresses.length ? u.addresses.map((a) => <p key={a._id}><b>{a.label}</b><br />{[a.line1, a.line2, a.city, a.state].filter(Boolean).join(', ')} {a.pincode}</p>) : <p>None saved</p>}</section></aside></div>
    {open && <Modal title={open === 'blocked' ? 'Block this customer?' : 'Deactivate this account?'} onClose={() => setOpen(null)}><form onSubmit={(e) => set(open, form(e).reason)}><p>They are signed out at once and cannot sign in again until you reactivate the account.</p><Field label="Reason (staff only)" name="reason" required /><div className="row end"><Button type="submit" variant="danger" busy={busy}>{open === 'blocked' ? 'Block' : 'Deactivate'}</Button></div></form></Modal>}</Page>}</Loaded>;
}

const TICKET = ['Open', 'In Progress', 'Waiting for Customer', 'Resolved', 'Closed'];
export function Support() {
  const list = useList('/support');
  return <Page title="Support"><SearchBar list={list} placeholder="Ticket number, subject or email"><Filter list={list} name="status" label="Status" options={TICKET} /></SearchBar><Table list={list} columns={['Ticket', 'Customer', 'Topic', 'Handled by', 'Updated', 'Status']} empty="No tickets here" row={(t) => <tr key={t._id}><td><Link to={`/support/${t._id}`}>{t.subject}</Link><small className="block">{t.ticketNumber}</small></td><td>{t.name}<small className="block">{t.email}</small></td><td>{t.topic}</td><td>{t.assignedTo?.name || '–'}</td><td>{date(t.updatedAt, true)}</td><td><Badge>{t.status}</Badge></td></tr>} /></Page>;
}
export function Ticket() {
  const { id } = useParams();
  const state = useFetch(`/support/${id}`);
  const [message, setMessage] = useState('');
  const [run, busy] = useAction();
  const user = useUser();
  return <Loaded state={state}>{(t) => <Page title={t.subject} actions={<select aria-label="Ticket status" value={t.status} disabled={busy} onChange={async (e) => { const r = await run(() => api.patch(`/support/${id}`, { status: e.target.value })); if (r) state.setData(r.data); }}>{TICKET.map((s) => <option key={s}>{s}</option>)}</select>}>
    <section className="panel"><p>{t.ticketNumber}. {t.topic}. {t.name}, <a href={`mailto:${t.email}`}>{t.email}</a>{!t.user && ' (no account; replies go by email)'}{t.order && <>. Order {can(user, 'orders.manage', 'returns.manage') ? <Link to={`/orders/${t.order.orderNumber}`}>{t.order.orderNumber}</Link> : t.order.orderNumber}</>}</p>
      <div className="chat">{t.messages.map((m) => <div key={m._id} className={m.from === 'support' ? 'me' : ''}><p className="prose">{m.body}</p><small>{m.authorName}, {date(m.at, true)}</small></div>)}</div>
      <form onSubmit={async (e) => { e.preventDefault(); const r = await run(() => api.post(`/support/${id}/reply`, { message })); if (r) { state.setData(r.data); setMessage(''); } }}><Field label="Reply" as="textarea" rows={5} value={message} onChange={(e) => setMessage(e.target.value)} required maxLength={5000} /><div><Button type="submit" busy={busy}>Send reply</Button></div></form></section></Page>}</Loaded>;
}
