import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { useFetch, useSettings } from '../hooks/index.js';
import { recentIds } from '../utils/storage.js';
import { CardSkeletons, ErrorBox, Img, Seo, SmartLink } from '../components/ui.jsx';
import { Shelf } from '../components/products.jsx';

function Banners({ list }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const n = list.length;
  useEffect(() => {
    if (paused || n < 2) return undefined;
    const t = setInterval(() => setI((x) => (x + 1) % n), 6000);
    return () => clearInterval(t);
  }, [paused, n]);
  if (!n) return null;
  const b = list[i % n];
  return (
    <section className={`hero ${b.theme}`} aria-roledescription="carousel" aria-label="Promotions">
      <div className="wrap hero-in" key={i}>
        <div><h1>{b.title}</h1><p>{b.subtitle}</p>{b.cta && <SmartLink to={b.url} className="btn btn-light">{b.cta}<ArrowRight size={18} aria-hidden /></SmartLink>}</div>
        {b.image?.url && <Img src={b.image.url} eager />}
      </div>
      {n > 1 && <div className="wrap hero-nav"><button type="button" aria-label="Previous promotion" onClick={() => setI((i - 1 + n) % n)}><ChevronLeft size={18} /></button><button type="button" aria-label={paused ? 'Play promotions' : 'Pause promotions'} onClick={() => setPaused(!paused)}>{paused ? <Play size={16} /> : <Pause size={16} />}</button><button type="button" aria-label="Next promotion" onClick={() => setI((i + 1) % n)}><ChevronRight size={18} /></button><span>{(i % n) + 1} of {n}</span></div>}
    </section>
  );
}
export default function Home() {
  const s = useSettings();
  const { categories } = useSelector((x) => x.shop);
  const home = useFetch('/products/home');
  const [ids] = useState(() => recentIds().join(','));
  const recent = useFetch(ids ? `/products?ids=${ids}&limit=12` : null);
  const picks = useFetch(`/products/recommended?ids=${ids}`);
  const d = home.data;
  const order = ids.split(',');
  return (
    <>
      <Seo path="/" />
      <Banners list={s.website.banners} />
      <div className="wrap">
        <nav className="cat-strip" aria-label="Shop by category">{categories.map((c) => <Link key={c._id} to={`/c/${c.slug}`}>{c.image && <Img src={c.image} />}<span>{c.name}</span></Link>)}</nav>
        {home.error && <ErrorBox error={home.error} retry={home.reload} />}
        {!d && !home.error && <CardSkeletons />}
        {d && <>
          <Shelf title="Flash deals" items={d.flash} link="/products?collection=flash" />
          <Shelf title="Featured" items={d.featured} link="/products?collection=featured" />
          {s.website.promos.length > 0 && <div className="promos">{s.website.promos.map((p) => <SmartLink key={p.title} to={p.url}><b>{p.title}</b><span>{p.text}</span></SmartLink>)}</div>}
          <Shelf title="Best sellers" items={d.bestselling} link="/products?collection=bestselling" />
          <Shelf title="Special offers" items={d.offers} link="/products?collection=offers" />
          <Shelf title="Trending now" items={d.trending} link="/products?collection=trending" />
        </>}
        <Shelf title="Recommended for you" items={picks.data} />
        {d && <Shelf title="New arrivals" items={d.new} link="/products?collection=new" />}
        <Shelf title="Recently viewed" items={recent.data && [...recent.data].sort((a, b) => order.indexOf(a._id) - order.indexOf(b._id))} />
      </div>
    </>
  );
}
