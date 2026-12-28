import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Heart, ShoppingCart, Timer } from 'lucide-react';
import { Img, Stars } from './ui.jsx';
import { useCartActions, useMoney, useWish } from '../hooks/index.js';

export function Price({ price, mrp, percent, size = '' }) {
  const money = useMoney();
  return <p className={`price ${size}`}><b>{money(price)}</b>{mrp > price && <><s>{money(mrp)}</s><em>{percent}% off</em></>}</p>;
}
export function Countdown({ until }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const left = Math.max(0, Math.floor((new Date(until) - now) / 1000));
  const two = (n) => String(n).padStart(2, '0');
  const days = Math.floor(left / 86400);
  return <span className="deal"><Timer size={14} aria-hidden />{left ? `Ends in ${days ? `${days}d ` : ''}${two(Math.floor(left / 3600) % 24)}:${two(Math.floor(left / 60) % 60)}:${two(left % 60)}` : 'Deal ended'}</span>;
}
export function WishButton({ id, name }) {
  const [on, toggle] = useWish(id);
  return <button type="button" className={`wish ${on ? 'on' : ''}`} aria-pressed={on} aria-label={`${on ? 'Remove' : 'Save'} ${name} ${on ? 'from' : 'to'} wishlist`} onClick={toggle}><Heart size={18} fill={on ? 'currentColor' : 'none'} /></button>;
}
export function ProductCard({ p }) {
  const add = useCartActions();
  const navigate = useNavigate();
  const out = p.stock <= 0;
  return (
    <article className={`card ${out ? 'out' : ''}`}>
      <Link to={`/p/${p.slug}`} className="card-img" tabIndex={-1} aria-hidden="true"><Img src={p.image} alt="" className="square" /></Link>
      <WishButton id={p._id} name={p.name} />
      <div className="card-body">
        {p.brand && <small>{p.brand}</small>}
        <h3><Link to={`/p/${p.slug}`}>{p.name}</Link></h3>
        {p.ratingCount > 0 && <Stars value={p.ratingAverage} count={p.ratingCount} />}
        <Price price={p.price} mrp={p.mrp} percent={p.discountPercent} />
        {p.flashEndsAt && <Countdown until={p.flashEndsAt} />}
      </div>
      <button type="button" className="card-add" disabled={out} onClick={() => (p.hasVariants ? navigate(`/p/${p.slug}`) : add({ product: p._id, variantId: null, quantity: 1 }))}>
        {out ? 'Out of stock' : p.hasVariants ? 'Choose options' : <><ShoppingCart size={16} aria-hidden /> Add to cart</>}
      </button>
    </article>
  );
}
/** A sideways-scrolling shelf of products. */
export function Shelf({ title, items, link }) {
  const ref = useRef(null);
  if (!items?.length) return null;
  const move = (dir) => ref.current.scrollBy({ left: dir * ref.current.clientWidth * 0.8, behavior: 'smooth' });
  return (
    <section className="shelf">
      <header><h2>{title}</h2><div className="row">{link && <Link to={link}>View all</Link>}
        {items.length > 4 && <span className="arrows"><button type="button" className="icon-btn" aria-label={`Scroll ${title} back`} onClick={() => move(-1)}><ChevronLeft size={20} /></button><button type="button" className="icon-btn" aria-label={`Scroll ${title} forward`} onClick={() => move(1)}><ChevronRight size={20} /></button></span>}</div></header>
      <div className="shelf-row" ref={ref}>{items.map((p) => <ProductCard key={p._id} p={p} />)}</div>
    </section>
  );
}
export function Totals({ quote, showDelivery = true }) {
  const money = useMoney();
  const a = quote.amounts;
  const n = quote.items.filter((i) => i.price !== undefined && i.stock > 0).reduce((x, i) => x + i.quantity, 0);
  return (
    <dl className="totals">
      <div><dt>Price ({n} {n === 1 ? 'item' : 'items'})</dt><dd>{money(a.mrpTotal)}</dd></div>
      {a.mrpTotal > a.subtotal && <div className="save"><dt>Product discount</dt><dd>−{money(a.mrpTotal - a.subtotal)}</dd></div>}
      {a.discount > 0 && <div className="save"><dt>Coupon {quote.coupon?.code}</dt><dd>−{money(a.discount)}</dd></div>}
      {showDelivery && <div><dt>Delivery</dt><dd>{a.shipping ? money(a.shipping) : 'Free'}</dd></div>}
      {a.codFee > 0 && <div><dt>Cash on Delivery fee</dt><dd>{money(a.codFee)}</dd></div>}
      {a.tax > 0 && <div className="quiet"><dt>GST {quote.taxInclusive ? '(included in price)' : ''}</dt><dd>{money(a.tax)}</dd></div>}
      <div className="grand"><dt>Total</dt><dd>{money(a.total)}</dd></div>
    </dl>
  );
}
