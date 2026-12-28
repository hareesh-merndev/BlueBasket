import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { SearchX, SlidersHorizontal, X } from 'lucide-react';
import { useFetch, useMoney } from '../hooks/index.js';
import { Button, CardSkeletons, Check, Empty, ErrorBox, Pagination, Seo } from '../components/ui.jsx';
import { ProductCard } from '../components/products.jsx';

const NAMES = { featured: 'Featured', offers: 'Special offers', flash: 'Flash deals', new: 'New arrivals', bestselling: 'Best sellers', trending: 'Trending now' };
const SORTS = [['relevance', 'Relevance'], ['popularity', 'Popularity'], ['price-asc', 'Price: low to high'], ['price-desc', 'Price: high to low'], ['newest', 'Newest first'], ['rating', 'Customer rating'], ['discount', 'Biggest discount']];
const FILTERS = ['brand', 'minPrice', 'maxPrice', 'rating', 'discount', 'inStock'];

function PriceFilter({ range, params, set }) {
  const [min, setMin] = useState(params.get('minPrice') || '');
  const [max, setMax] = useState(params.get('maxPrice') || '');
  useEffect(() => { setMin(params.get('minPrice') || ''); setMax(params.get('maxPrice') || ''); }, [params]);
  return (
    <form className="price-filter" onSubmit={(e) => { e.preventDefault(); set({ minPrice: min, maxPrice: max }); }}>
      <input type="number" min="0" inputMode="numeric" aria-label="Lowest price" placeholder={String(Math.floor(range?.min || 0))} value={min} onChange={(e) => setMin(e.target.value)} /><span>to</span>
      <input type="number" min="0" inputMode="numeric" aria-label="Highest price" placeholder={String(Math.ceil(range?.max || 0))} value={max} onChange={(e) => setMax(e.target.value)} /><button type="submit" className="btn btn-ghost">Go</button>
    </form>
  );
}
export default function Listing() {
  const { slug } = useParams();
  const [params, setParams] = useSearchParams();
  const [showFilters, setShowFilters] = useState(false);
  const money = useMoney();
  const query = new URLSearchParams(params);
  if (slug) query.set('category', slug);
  const list = useFetch(`/products?${query}`);
  const { data, meta } = list;
  const set = (changes) => setParams((old) => {
    const next = new URLSearchParams(old);
    Object.entries({ page: '', ...changes }).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    return next;
  });
  const brands = params.get('brand')?.split(',') || [];
  const q = params.get('q');
  const title = meta?.category?.name || (q ? `Results for “${q}”` : NAMES[params.get('collection')] || 'All products');
  const active = FILTERS.filter((f) => params.get(f));
  const chip = { brand: brands.join(', '), minPrice: `From ${money(Number(params.get('minPrice')))}`, maxPrice: `Up to ${money(Number(params.get('maxPrice')))}`, rating: `${params.get('rating')} stars and up`, discount: `${params.get('discount')}% off or more`, inStock: 'In stock' };
  const radio = (name, value, label) => <label className="check" key={value}><input type="radio" name={name} checked={(params.get(name) || '') === value} onChange={() => set({ [name]: value })} /><span>{label}</span></label>;
  if (list.error && list.error.status === 404) return <div className="wrap"><Empty icon={SearchX} title="We could not find that category" action={<Button to="/products">See all products</Button>} /></div>;
  return (
    <div className="wrap listing">
      <Seo title={title} description={meta?.category?.description} path={slug ? `/c/${slug}` : undefined} />
      {meta?.category && <nav className="crumbs" aria-label="Breadcrumb"><Link to="/">Home</Link>{meta.category.path.map((c) => <Link key={c.slug} to={`/c/${c.slug}`}>{c.name}</Link>)}<span aria-current="page">{meta.category.name}</span></nav>}
      <header className="listing-head"><div><h1>{title}</h1>{meta && <p>{meta.total} {meta.total === 1 ? 'product' : 'products'}</p>}</div>
        <div className="row"><Button variant="ghost" className="only-medium" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}><SlidersHorizontal size={16} aria-hidden />Filters</Button>
          <label className="sort">Sort by <select value={params.get('sort') || 'relevance'} onChange={(e) => set({ sort: e.target.value === 'relevance' ? '' : e.target.value })}>{SORTS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label></div></header>
      {meta?.category?.children.length > 0 && <nav className="chips" aria-label="Subcategories">{meta.category.children.map((c) => <Link key={c.slug} to={`/c/${c.slug}`}>{c.name}</Link>)}</nav>}
      <div className="listing-body">
        <aside className={`filters ${showFilters ? 'open' : ''}`} aria-label="Filters">
          <fieldset><legend>Price</legend><PriceFilter range={meta?.facets?.price} params={params} set={set} /></fieldset>
          {meta?.facets?.brands.length > 1 && <fieldset><legend>Brand</legend><div className="scroll">{meta.facets.brands.map((b) => <Check key={b.name} label={`${b.name} (${b.count})`} checked={brands.includes(b.name)} onChange={() => set({ brand: (brands.includes(b.name) ? brands.filter((x) => x !== b.name) : [...brands, b.name]).join(',') })} />)}</div></fieldset>}
          <fieldset><legend>Customer rating</legend>{radio('rating', '', 'Any')}{['4', '3', '2'].map((r) => radio('rating', r, `${r} stars and up`))}</fieldset>
          <fieldset><legend>Discount</legend>{radio('discount', '', 'Any')}{['10', '25', '50'].map((r) => radio('discount', r, `${r}% or more`))}</fieldset>
          <fieldset><legend>Availability</legend><Check label="In stock only" checked={params.get('inStock') === 'true'} onChange={(e) => set({ inStock: e.target.checked ? 'true' : '' })} /></fieldset>
          <Button className="only-medium" onClick={() => setShowFilters(false)}>Show results</Button>
        </aside>
        <section aria-busy={list.loading}>
          {active.length > 0 && <div className="applied">{active.map((f) => <button type="button" key={f} onClick={() => set({ [f]: '' })}>{chip[f]}<X size={14} aria-label="Remove filter" /></button>)}<button type="button" className="link" onClick={() => set(Object.fromEntries(FILTERS.map((f) => [f, ''])))}>Clear all</button></div>}
          {list.error && <ErrorBox error={list.error} retry={list.reload} />}
          {!data && !list.error && <CardSkeletons n={8} />}
          {data?.length > 0 && <div className={`grid ${list.loading ? 'dim' : ''}`}>{data.map((p) => <ProductCard key={p._id} p={p} />)}</div>}
          {data?.length === 0 && !list.error && <Empty icon={SearchX} title="No products match" action={active.length ? <Button onClick={() => set(Object.fromEntries(FILTERS.map((f) => [f, ''])))}>Clear filters</Button> : <Button to="/products">See all products</Button>}>Try fewer filters or a different search.</Empty>}
          <Pagination meta={meta} onPage={(p) => { set({ page: String(p) }); window.scrollTo(0, 0); }} />
        </section>
      </div>
    </div>
  );
}
