import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Heart, ShoppingCart, Tag, Trash2, TrendingDown, TrendingUp } from 'lucide-react';
import { api } from '../services/api.js';
import { applyCoupon, loadCart, removeLine, setCart, setQuantity, setWish } from '../redux/store.js';
import { useAction, useAsk, useFetch, useMoney, useSettings, useToast, useUser } from '../hooks/index.js';
import { Button, Empty, ErrorBox, Img, Loaded, PageLoader, Quantity, Seo } from '../components/ui.jsx';
import { Price, ProductCard, Totals } from '../components/products.jsx';

export function CouponBox({ quote, onApply, busy }) {
  const [code, setCode] = useState('');
  const user = useUser();
  const money = useMoney();
  const offers = useFetch(user ? '/coupons' : null);
  if (!user) return <p className="coupon-note"><Tag size={16} aria-hidden /> <span><Link to="/login" state={{ from: '/cart' }}>Sign in</Link> to use a coupon.</span></p>;
  if (quote.coupon) return <p className="coupon-on"><Tag size={16} aria-hidden /><span><b>{quote.coupon.code}</b> saves you {money(quote.coupon.discount)}</span><button type="button" className="link" disabled={busy} onClick={() => onApply('')}>Remove</button></p>;
  return (
    <div className="coupon">
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (code.trim()) onApply(code.trim()); }}><input aria-label="Coupon code" placeholder="Coupon code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /><Button type="submit" variant="ghost" busy={busy}>Apply</Button></form>
      {quote.couponError && <p className="bad" role="status">{quote.couponError}</p>}
      {offers.data?.map((c) => <button type="button" className="offer" key={c._id} disabled={busy} onClick={() => onApply(c.code)}><b>{c.code}</b><span>{c.description}{c.minOrder > 0 && `. Minimum ${money(c.minOrder)}`}</span></button>)}
    </div>
  );
}
export function Cart() {
  const { data, busy, error } = useSelector((s) => s.cart);
  const dispatch = useDispatch();
  const say = useToast();
  const money = useMoney();
  const s = useSettings();
  const act = async (thunk, message) => { const r = await dispatch(thunk); if (r.error) say(r.payload.message, 'error'); else if (message) say(message); };
  if (!data) return error ? <ErrorBox error={{ message: error }} retry={() => dispatch(loadCart())} /> : <PageLoader />;
  if (!data.items.length) return <div className="wrap"><Seo title="Cart" /><Empty icon={ShoppingCart} title="Your cart is empty" action={<Button to="/products">Start shopping</Button>}>Things you add will wait for you here.</Empty></div>;
  const blocked = data.items.some((i) => i.issue);
  const toFree = s.shipping.freeAbove - (data.amounts.subtotal - data.amounts.discount);
  return (
    <div className="wrap">
      <Seo title="Cart" /><h1>Cart</h1>
      <div className="split">
        <section className="panel lines" aria-busy={busy}>
          {data.items.map((i) => (
            <article key={`${i.product}${i.variantId}`}><Link to={`/p/${i.slug}`} tabIndex={-1} aria-hidden="true"><Img src={i.image} /></Link>
              <div><h2>{i.slug ? <Link to={`/p/${i.slug}`}>{i.name}</Link> : i.name}</h2><small>{[i.brand, i.color, i.size].filter(Boolean).join(', ')}</small>
                {i.price !== undefined && <Price price={i.price} mrp={i.mrp} percent={Math.round(((i.mrp - i.price) / i.mrp) * 100)} />}{i.issue && <p className="bad">{i.issue}</p>}
                <div className="row">{i.price !== undefined && i.stock > 0 && <Quantity value={i.quantity} max={i.stock} disabled={busy} onChange={(quantity) => act(setQuantity({ line: i, quantity }))} />}{i.issue && i.stock > 0 && <Button variant="ghost" disabled={busy} onClick={() => act(setQuantity({ line: i, quantity: i.stock }))}>Change to {i.stock}</Button>}<button type="button" className="link" disabled={busy} onClick={() => act(removeLine(i), 'Removed from cart')}><Trash2 size={15} aria-hidden /> Remove</button></div></div></article>
          ))}
        </section>
        <aside className="panel summary"><h2>Price details</h2><CouponBox quote={data} busy={busy} onApply={(c) => act(applyCoupon(c), c ? 'Coupon applied' : 'Coupon removed')} /><Totals quote={data} />
          {data.amounts.shipping > 0 && toFree > 0 && <p className="hint">Add {money(toFree)} more for free delivery.</p>}
          {blocked && <p className="bad">Fix or remove the marked items to continue.</p>}
          {blocked ? <Button disabled>Continue to checkout</Button> : <Button to="/checkout">Continue to checkout</Button>}</aside>
      </div>
    </div>
  );
}
export function Wishlist() {
  const list = useFetch('/wishlist');
  const dispatch = useDispatch();
  const money = useMoney();
  const ask = useAsk();
  const [run, busy] = useAction();
  const drop = (id) => { list.setData(list.data.filter((x) => x.product._id !== id)); dispatch(setWish({ id, on: false })); };
  const remove = async (p) => { if (await ask({ title: 'Remove from wishlist?', text: p.name, action: 'Remove', danger: true })) run(async () => { const r = await api.delete(`/wishlist/${p._id}`); drop(p._id); return r; }); };
  const move = (p) => run(async () => { const r = await api.post(`/wishlist/${p._id}/move-to-cart`); dispatch(setCart(r.data)); drop(p._id); return r; });
  return (
    <div className="wrap"><Seo title="Wishlist" /><h1>Wishlist</h1>
      <Loaded state={list}>{(items) => (items.length ? <div className="grid">{items.map(({ product: p, priceChange }) => (
        <div className="wish-item" key={p._id}><ProductCard p={p} />
          {priceChange !== 0 && <p className={priceChange < 0 ? 'good' : 'warn'}>{priceChange < 0 ? <TrendingDown size={16} aria-hidden /> : <TrendingUp size={16} aria-hidden />} {money(Math.abs(priceChange))} {priceChange < 0 ? 'less' : 'more'} than when you saved it</p>}
          <div className="row">{!p.hasVariants && p.stock > 0 && <button type="button" className="link" disabled={busy} onClick={() => move(p)}>Move to cart</button>}<button type="button" className="link" disabled={busy} onClick={() => remove(p)}>Remove</button></div></div>))}</div>
        : <Empty icon={Heart} title="Nothing saved yet" action={<Button to="/products">Browse products</Button>}>Tap the heart on a product to keep it here.</Empty>)}</Loaded>
    </div>
  );
}
