import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { BadgeCheck, Flag, MapPin, SearchX, ShoppingCart, Star, Zap } from 'lucide-react';
import { api } from '../services/api.js';
import { useAction, useCartActions, useFetch, useSettings, useToast, useUser } from '../hooks/index.js';
import { read, rememberProduct, write } from '../utils/storage.js';
import { Button, date, Empty, Field, Img, Loaded, Modal, Pagination, Quantity, Seo, Skeleton, Stars } from '../components/ui.jsx';
import { Countdown, Price, Shelf, WishButton } from '../components/products.jsx';

function Gallery({ images, name }) {
  const [i, setI] = useState(0);
  return (
    <div className="gallery">
      <Img src={images[i]?.url} alt={images[i]?.alt || name} className="square" eager />
      {images.length > 1 && <div className="thumbs">{images.map((x, n) => <button type="button" key={x.url} aria-label={`Show picture ${n + 1}`} aria-pressed={n === i} onClick={() => setI(n)}><Img src={x.url} /></button>)}</div>}
    </div>
  );
}
function Delivery() {
  const [pin, setPin] = useState(() => read('pin', ''));
  const [result, setResult] = useState(null);
  const [run, busy] = useAction();
  const check = () => run(async () => { const r = await api.get('/products/delivery', { params: { pincode: pin } }); write('pin', pin); setResult({ pin, ...r.data }); }, { quiet: true });
  const day = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <form className="pin" onSubmit={(e) => { e.preventDefault(); check(); }}>
      <label htmlFor="pin"><MapPin size={16} aria-hidden /> Check delivery to your PIN code</label>
      <div className="row"><input id="pin" inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="6-digit PIN code" /><Button type="submit" variant="ghost" busy={busy} disabled={pin.length !== 6}>Check</Button></div>
      {result && <p role="status" className={result.available ? 'good' : 'bad'}>{result.available ? `Delivery to ${result.pin} between ${day(result.minDays)} and ${day(result.maxDays)}` : `We do not deliver to ${result.pin} yet`}</p>}
    </form>
  );
}

function ReviewForm({ product, mine, close, done }) {
  const [rating, setRating] = useState(mine?.rating || 0);
  const { register, handleSubmit } = useForm({ defaultValues: mine || {} });
  const [run, busy] = useAction();
  const say = useToast();
  const submit = handleSubmit(async (v) => {
    if (!rating) { say('Choose a star rating', 'error'); return; }
    const f = new FormData();
    Object.entries({ product, rating, title: v.title || '', body: v.body || '' }).forEach(([k, x]) => f.append(k, x));
    [...(v.images || [])].slice(0, 4).forEach((x) => f.append('images', x));
    if (await run(() => api.post('/reviews', f))) { done(); close(); }
  });
  return (
    <Modal title={mine ? 'Edit your review' : 'Write a review'} onClose={close}><form onSubmit={submit}>
      <div className="star-pick" role="radiogroup" aria-label="Rating">{[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => setRating(n)}><Star fill={n <= rating ? 'currentColor' : 'none'} size={30} /></button>)}</div>
      <Field label="Headline" maxLength={120} {...register('title')} /><Field label="Your review" as="textarea" rows={5} maxLength={3000} {...register('body')} />
      <Field label="Photos (up to 4)" type="file" accept="image/jpeg,image/png,image/webp" multiple {...register('images')} />
      <div className="row end"><Button type="submit" busy={busy}>Send review</Button></div>
    </form></Modal>
  );
}
function Reviews({ p }) {
  const [page, setPage] = useState(1);
  const list = useFetch(`/reviews/product/${p._id}?page=${page}&limit=5`);
  const [writing, setWriting] = useState(false);
  const [reporting, setReporting] = useState(null);
  const user = useUser();
  const [run, busy] = useAction();
  const { meta } = list;
  const most = Math.max(1, ...Object.values(meta?.spread || {}));
  return (
    <section className="panel" id="reviews">
      <header className="row between"><h2>Ratings and reviews</h2>{meta?.canReview && <Button variant="ghost" onClick={() => setWriting(true)}>{meta.mine ? 'Edit your review' : 'Write a review'}</Button>}</header>
      {meta?.mine && meta.mine.status !== 'approved' && <p className="notice">{meta.mine.status === 'pending' ? 'Your review is waiting to be checked.' : 'Your review was not published. You can edit it and send it again.'}</p>}
      <Loaded state={list} skeleton={<Skeleton h={80} />}>{(items) => (items.length ? <>
        <div className="spread"><div><strong>{p.ratingAverage.toFixed(1)}</strong><span>{p.ratingCount} {p.ratingCount === 1 ? 'rating' : 'ratings'}</span></div><div>{[5, 4, 3, 2, 1].map((n) => <div key={n}><span>{n}★</span><meter min="0" max={most} value={meta.spread[n] || 0} aria-label={`${n} stars`} /><span>{meta.spread[n] || 0}</span></div>)}</div></div>
        {items.map((r) => <article className="review" key={r._id}><div className="row"><Stars value={r.rating} /><b>{r.title}</b></div>{r.body && <p>{r.body}</p>}
          {r.images.length > 0 && <div className="thumbs">{r.images.map((x) => <a key={x.url} href={x.url} target="_blank" rel="noreferrer" aria-label="Open review photo"><Img src={x.url} /></a>)}</div>}
          <footer><span>{r.author}, {date(r.createdAt)}</span>{r.verifiedPurchase && <span className="good"><BadgeCheck size={15} aria-hidden /> Verified purchase</span>}{user && <button type="button" className="link" onClick={() => setReporting(r._id)}><Flag size={13} aria-hidden /> Report</button>}</footer></article>)}
        <Pagination meta={meta} onPage={setPage} /></> : <p>No reviews yet. {user ? 'Reviews can be written once the product has been delivered to you.' : ''}</p>)}</Loaded>
      {writing && <ReviewForm product={p._id} mine={meta.mine} close={() => setWriting(false)} done={list.reload} />}
      {reporting && <Modal title="Report this review" onClose={() => setReporting(null)}><form onSubmit={async (e) => { e.preventDefault(); const reason = new FormData(e.target).get('reason'); if (await run(() => api.post(`/reviews/${reporting}/report`, { reason }))) setReporting(null); }}><Field label="What is wrong with it?" name="reason" as="textarea" required minLength={3} maxLength={500} rows={3} /><div className="row end"><Button type="submit" busy={busy}>Send report</Button></div></form></Modal>}
    </section>
  );
}

function Details({ p }) {
  const colors = [...new Set(p.variants.map((v) => v.color).filter(Boolean))];
  const firstOk = p.variants.find((v) => v.stock > 0) || p.variants[0];
  const [color, setColor] = useState(firstOk?.color || '');
  const [size, setSize] = useState(firstOk?.size || '');
  const [quantity, setQuantity] = useState(1);
  const sizes = p.variants.filter((v) => (v.color || '') === color && v.size);
  const variant = p.variants.find((v) => (v.color || '') === color && (v.size || '') === size);
  const buy = p.variants.length ? variant : p;
  const stock = buy?.stock || 0;
  const add = useCartActions();
  const navigate = useNavigate();
  const settings = useSettings();
  const pickColor = (c) => { setColor(c); const same = p.variants.filter((v) => v.color === c); if (!same.some((v) => v.size === size)) setSize((same.find((v) => v.stock > 0) || same[0]).size || ''); };
  useEffect(() => setQuantity((q) => Math.max(1, Math.min(q, stock || 1))), [stock]);
  const line = { product: p._id, variantId: variant?._id || null, quantity };
  return (
    <div className="product">
      <Gallery images={p.images} name={p.name} />
      <div className="product-info">
        {p.brand && <Link className="brand-link" to={`/products?brand=${encodeURIComponent(p.brand)}`}>{p.brand}</Link>}
        <div className="row between top-align"><h1>{p.name}</h1><WishButton id={p._id} name={p.name} /></div>
        {p.ratingCount > 0 && <a href="#reviews"><Stars value={p.ratingAverage} count={p.ratingCount} size={16} /></a>}
        {buy && <Price price={buy.price} mrp={buy.mrp} percent={buy.discountPercent} size="big" />}
        {settings.tax.enabled && <small>{settings.tax.inclusive ? 'Price includes GST' : 'GST is added at checkout'}</small>}
        {p.flashEndsAt && <Countdown until={p.flashEndsAt} />}
        {colors.length > 0 && <fieldset className="options"><legend>Colour: <b>{color}</b></legend>{colors.map((c) => <button type="button" key={c} aria-pressed={c === color} onClick={() => pickColor(c)}>{c}</button>)}</fieldset>}
        {sizes.length > 0 && <fieldset className="options"><legend>Size: <b>{size}</b></legend>{sizes.map((v) => <button type="button" key={v._id} aria-pressed={v.size === size} className={v.stock ? '' : 'none'} onClick={() => setSize(v.size)}>{v.size}</button>)}</fieldset>}
        <p className={stock ? (stock <= 5 ? 'warn' : 'good') : 'bad'}>{stock ? (stock <= 5 ? `Only ${stock} left` : 'In stock') : 'Out of stock'}</p>
        <div className="buy"><Quantity value={quantity} max={stock} onChange={setQuantity} disabled={!stock} />
          <Button variant="ghost" disabled={!stock} onClick={() => add(line)}><ShoppingCart size={18} aria-hidden />Add to cart</Button>
          <Button disabled={!stock} onClick={() => navigate(`/checkout?buy=${p._id}&qty=${quantity}${variant ? `&variant=${variant._id}` : ''}`)}><Zap size={18} aria-hidden />Buy now</Button></div>
        <Delivery />
        <small>SKU {buy?.sku || p.sku}. Returns accepted within {settings.shipping.returnWindowDays} days of delivery.</small>
      </div>
    </div>
  );
}
export default function Product() {
  const { slug } = useParams();
  const state = useFetch(`/products/${slug}`);
  const related = useFetch(`/products/${slug}/related`);
  const p = state.data?.slug === slug ? state.data : null;
  useEffect(() => { if (p) rememberProduct(p._id); }, [p]);
  if (state.error?.status === 404) return <div className="wrap"><Empty icon={SearchX} title="This product is no longer available" action={<Button to="/products">See all products</Button>} /></div>;
  return (
    <div className="wrap">
      <Loaded state={{ ...state, data: p }} skeleton={<div className="product"><Skeleton className="square" h="auto" /><div className="stack"><Skeleton h={36} /><Skeleton w="40%" h={28} /><Skeleton h={120} /></div></div>}>{() => <>
        <Seo title={p.seo?.title || p.name} description={p.seo?.description || p.description} image={p.images[0]?.url} path={`/p/${p.slug}`} />
        <nav className="crumbs" aria-label="Breadcrumb"><Link to="/">Home</Link>{p.breadcrumbs.map((c) => <Link key={c.slug} to={`/c/${c.slug}`}>{c.name}</Link>)}</nav>
        <Details key={p._id} p={p} />
        <div className="two"><section className="panel"><h2>About this product</h2><p className="prose">{p.description || 'No description yet.'}</p></section>
          {p.specifications.length > 0 && <section className="panel"><h2>Specifications</h2><table className="specs"><tbody>{p.specifications.map((x) => <tr key={x.name}><th scope="row">{x.name}</th><td>{x.value}</td></tr>)}</tbody></table></section>}</div>
        <Reviews key={`r${p._id}`} p={p} />
        <Shelf title="Related products" items={related.data} />
      </>}</Loaded>
    </div>
  );
}
