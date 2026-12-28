import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Banknote, CheckCircle2, Clock, CreditCard, ShoppingCart, XCircle } from 'lucide-react';
import { api } from '../services/api.js';
import { loadCart } from '../redux/store.js';
import { useAction, useFetch, useMoney, useToast, useUser } from '../hooks/index.js';
import { Button, Empty, ErrorBox, Img, Loaded, PageLoader, Seo } from '../components/ui.jsx';
import { Totals } from '../components/products.jsx';
import AddressForm from '../components/AddressForm.jsx';
import { VerifyBanner } from '../layouts/AccountLayout.jsx';
import { CouponBox } from './Cart.jsx';

/** Paytm's hosted page is opened by posting a form with the token our server obtained. */
async function goToPaytm(orderNumber) {
  const { data } = await api.post('/payments/paytm/start', { orderNumber });
  const form = Object.assign(document.createElement('form'), { method: 'post', action: data.action });
  Object.entries(data.fields).forEach(([name, value]) => form.append(Object.assign(document.createElement('input'), { type: 'hidden', name, value })));
  document.body.append(form);
  form.submit();
  return new Promise(() => {}); // stay busy until the browser leaves this page
}

export function Checkout() {
  const [params] = useSearchParams();
  const buy = params.get('buy');
  const items = useMemo(() => (buy ? [{ product: buy, variantId: params.get('variant'), quantity: Math.min(10, Math.max(1, Number(params.get('qty')) || 1)) }] : undefined), [buy, params]);
  const user = useUser();
  const cartCode = useSelector((s) => s.cart.data?.couponCode);
  const addresses = useFetch('/addresses');
  const [step, setStep] = useState(1);
  const [addressId, setAddressId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [method, setMethod] = useState(user.paymentMethod || null);
  const [code, setCode] = useState(buy ? '' : cartCode || '');
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState(null);
  const [pricing, setPricing] = useState(true);
  const key = useRef(crypto.randomUUID());
  const latest = useRef(0);
  const [run, busy] = useAction();
  const say = useToast();
  const money = useMoney();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const address = addresses.data?.find((a) => a._id === addressId) || addresses.data?.[0];

  const price = useCallback(async () => {
    latest.current += 1;
    const id = latest.current;
    setPricing(true);
    try {
      const r = await api.post('/cart/quote', { items, couponCode: code || undefined, pincode: address?.pincode, paymentMethod: method || undefined });
      if (id === latest.current) { setQuote(r.data); setError(null); }
    } catch (e) { if (id === latest.current) setError(e); } finally { if (id === latest.current) setPricing(false); }
  }, [items, code, address?.pincode, method]);
  useEffect(() => { price(); }, [price]);
  // Drop a remembered payment method that is not offered for this order.
  useEffect(() => { if (quote && method && !quote.paymentMethods[method === 'COD' ? 'cod' : 'paytm']) setMethod(null); }, [quote, method]);

  if (error && !quote) return <ErrorBox error={error} retry={price} />;
  if (!quote || !addresses.data) return addresses.error ? <ErrorBox error={addresses.error} retry={addresses.reload} /> : <PageLoader />;
  if (!quote.items.length) return <div className="wrap"><Empty icon={ShoppingCart} title="Your cart is empty" action={<Button to="/products">Start shopping</Button>} /></div>;
  const issue = quote.items.find((i) => i.issue);
  const noDelivery = address && quote.delivery && !quote.delivery.available;
  const ready = address && !issue && !noDelivery && !quote.couponError && method && !pricing && user.emailVerified;

  const place = () => run(async () => {
    try {
      const { data } = await api.post('/orders', { items, addressId: address._id, paymentMethod: method, couponCode: quote.coupon?.code, expectedTotal: quote.amounts.total, idempotencyKey: key.current });
      dispatch(loadCart());
      if (method === 'PAYTM') {
        try { await goToPaytm(data.orderNumber); } catch (e) { say(e.message, 'error'); }
      }
      navigate(`/payment/${data.orderNumber}`, { replace: true });
    } catch (e) { price(); throw e; }
  }, { quiet: true });

  const head = (n, title, summary) => <header className="step-head"><span aria-hidden>{n}</span><h2>{title}</h2>{step > n && <><p>{summary}</p><button type="button" className="link" onClick={() => setStep(n)}>Change</button></>}</header>;
  return (
    <div className="wrap"><Seo title="Checkout" /><h1>Checkout</h1><VerifyBanner />
      <div className="split"><div className="stack">
        <section className={`panel step ${step === 1 ? 'on' : ''}`}>{head(1, 'Delivery address', address && `${address.fullName}, ${address.line1}, ${address.city} ${address.pincode}`)}
          {step === 1 && (adding || !addresses.data.length ? <AddressForm done={(a) => { addresses.setData([a, ...addresses.data.map((x) => (a.isDefault ? { ...x, isDefault: false } : x))]); setAddressId(a._id); setAdding(false); }} cancel={addresses.data.length ? () => setAdding(false) : null} /> : <>
            <div className="choices">{addresses.data.map((a) => <label key={a._id}><input type="radio" name="address" checked={a._id === address._id} onChange={() => setAddressId(a._id)} /><span><b>{a.fullName}</b> <em>{a.label}</em><br />{[a.line1, a.line2, a.landmark, a.city, a.state].filter(Boolean).join(', ')} {a.pincode}<br />{a.phone}</span></label>)}</div>
            {noDelivery && <p className="bad" role="status">We do not deliver to {address.pincode} yet. Choose another address.</p>}
            <div className="row"><Button disabled={noDelivery || pricing} onClick={() => setStep(2)}>Deliver here</Button><Button variant="ghost" onClick={() => setAdding(true)}>Add an address</Button></div></>)}</section>
        <section className={`panel step ${step === 2 ? 'on' : ''}`}>{head(2, 'Review your items', `${quote.items.length} ${quote.items.length === 1 ? 'product' : 'products'}${quote.coupon ? `, coupon ${quote.coupon.code}` : ''}`)}
          {step === 2 && <><div className="mini-lines">{quote.items.map((i) => <div key={`${i.product}${i.variantId}`}><Img src={i.image} /><div><b>{i.name}</b><small>{[i.color, i.size, `Quantity ${i.quantity}`].filter(Boolean).join(', ')}</small>{i.issue && <p className="bad">{i.issue}</p>}</div>{i.price !== undefined && <span>{money(i.price * i.quantity)}</span>}</div>)}</div>
            {quote.delivery && <p className="hint">Estimated delivery in {quote.delivery.minDays} to {quote.delivery.maxDays} days.</p>}
            <CouponBox quote={quote} busy={pricing} onApply={setCode} />{quote.couponError && <button type="button" className="link" onClick={() => setCode('')}>Continue without a coupon</button>}
            <div className="row"><Button disabled={Boolean(issue || quote.couponError) || pricing} onClick={() => setStep(3)}>Continue to payment</Button>{issue && <Button variant="ghost" to="/cart">Edit cart</Button>}</div></>}</section>
        <section className={`panel step ${step === 3 ? 'on' : ''}`}>{head(3, 'Payment method')}
          {step === 3 && <><div className="choices">
            {[['PAYTM', CreditCard, 'Paytm', 'UPI, cards, net banking and wallet on Paytm’s secure page', quote.paymentMethods.paytm], ['COD', Banknote, 'Cash on Delivery', quote.paymentMethods.cod ? 'Pay when your order arrives' : 'Not available for this order', quote.paymentMethods.cod]].map(([v, Icon, t, d, on]) => (v === 'PAYTM' && !on ? null : <label key={v} className={on ? '' : 'off'}><input type="radio" name="method" disabled={!on} checked={method === v} onChange={() => setMethod(v)} /><Icon size={22} aria-hidden /><span><b>{t}</b><br />{d}</span></label>))}</div>
            <Button className="wide-btn" busy={busy} disabled={!ready} onClick={place}>{method === 'PAYTM' ? `Pay ${money(quote.amounts.total)}` : `Place order for ${money(quote.amounts.total)}`}</Button>
            {!user.emailVerified && <p className="bad">Confirm your email address to place the order.</p>}</>}</section>
      </div>
      <aside className="panel summary" aria-busy={pricing}><h2>Price details</h2><Totals quote={quote} /></aside></div>
    </div>
  );
}

export function PaymentResult() {
  const { number } = useParams();
  const state = useFetch(`/payments/order/${number}`);
  const [run, busy] = useAction();
  const { reload, data: d } = state;
  const paid = d && (d.paymentStatus === 'Paid' || !['Pending', 'Cancelled'].includes(d.orderStatus));
  const waiting = d && !paid && d.orderStatus === 'Pending' && (d.attempt === 'Pending' || !d.checked);
  // Banks can take a little while, so keep asking for up to two minutes.
  const tries = useRef(0);
  useEffect(() => {
    if (!waiting || tries.current >= 24) return undefined;
    const t = setTimeout(() => { tries.current += 1; reload(); }, 5000);
    return () => clearTimeout(t);
  }, [waiting, reload, d]);
  return (
    <div className="wrap result"><Seo title="Your order" /><Loaded state={state}>{() => {
      if (paid) return <Empty icon={CheckCircle2} title="Thank you, your order is confirmed" action={<div className="row"><Button to={`/account/orders/${number}`}>View order</Button><Button variant="ghost" to="/products">Keep shopping</Button></div>}>Order {number}. {d.paymentStatus === 'Paid' ? 'We received your payment.' : 'Please keep the amount ready for when it arrives.'} We will send you updates by email.</Empty>;
      if (waiting) return <Empty icon={Clock} title="Checking your payment" action={<Button variant="ghost" onClick={reload} busy={state.loading}>Check now</Button>}>Your bank has not confirmed the payment yet. This page updates by itself. Please do not pay again.</Empty>;
      if (d.orderStatus === 'Cancelled') return <Empty icon={XCircle} title="This order was cancelled" action={<Button to="/products">Shop again</Button>}>If any money left your account, it will be refunded.</Empty>;
      return <Empty icon={XCircle} title={d.attempt === 'Cancelled' ? 'You cancelled the payment' : d.attempt === 'Created' ? 'Payment not finished' : 'The payment did not go through'} action={<div className="row">{d.canRetry && <Button busy={busy} onClick={() => run(() => goToPaytm(number), { quiet: true })}>Pay now</Button>}<Button variant="ghost" to={`/account/orders/${number}`}>View order</Button></div>}>{d.canRetry ? 'Your items are held for a short time, so you can try again.' : 'The time to pay for this order has passed. Please order again.'}</Empty>;
    }}</Loaded></div>
  );
}
