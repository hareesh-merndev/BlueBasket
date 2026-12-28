import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Bell, ChevronDown, ChevronRight, Heart, LogOut, Menu, Package, Search, ShoppingCart, User, X } from 'lucide-react';
import { api } from '../services/api.js';
import { signedOut } from '../redux/store.js';
import { useAction, useDebounced, useMoney, useSettings, useUser } from '../hooks/index.js';
import { write } from '../utils/storage.js';
import { Img, PageLoader, SmartLink } from '../components/ui.jsx';

function SearchBox() {
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const current = pathname === '/products' ? params.get('q') || '' : '';
  const [q, setQ] = useState(current);
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState(null);
  const [active, setActive] = useState(-1);
  const box = useRef(null);
  const term = useDebounced(q.trim(), 200);
  const navigate = useNavigate();
  const money = useMoney();
  useEffect(() => setQ(current), [current, pathname]);
  useEffect(() => {
    let live = true;
    setActive(-1);
    if (term.length < 2) { setFound(null); return undefined; }
    api.get('/products/suggest', { params: { q: term } }).then((r) => live && setFound(r.data)).catch(() => {});
    return () => { live = false; };
  }, [term]);
  useEffect(() => {
    const close = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);
  const options = found ? [...found.categories.map((c) => ({ key: `c${c.slug}`, to: `/c/${c.slug}`, label: c.name, note: 'Category' })), ...found.products.map((p) => ({ key: p.slug, to: `/p/${p.slug}`, label: p.name, note: money(p.price), image: p.image }))] : [];
  const go = (to) => { setOpen(false); navigate(to); };
  const keys = (e) => {
    if (e.key === 'Escape') setOpen(false);
    if (!options.length || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    setOpen(true);
    setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
  };
  const show = open && term.length >= 2 && found;
  return (
    <form className="search" role="search" ref={box} onSubmit={(e) => { e.preventDefault(); if (show && options[active]) go(options[active].to); else if (q.trim()) go(`/products?q=${encodeURIComponent(q.trim())}`); }}>
      <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={keys} placeholder="Search products, brands and categories" aria-label="Search products" role="combobox" aria-expanded={Boolean(show)} aria-controls="suggestions" aria-activedescendant={active >= 0 ? `sg-${active}` : undefined} autoComplete="off" />
      <button type="submit" aria-label="Search"><Search size={20} /></button>
      {show && (
        <ul id="suggestions" role="listbox">
          {options.map((o, i) => <li key={o.key} id={`sg-${i}`} role="option" aria-selected={i === active} onPointerDown={(e) => { e.preventDefault(); go(o.to); }}>{o.image ? <Img src={o.image} /> : <Search size={16} aria-hidden />}<span>{o.label}</span><small>{o.note}</small></li>)}
          {!options.length && <li className="none">No matches for “{term}”</li>}
        </ul>
      )}
    </form>
  );
}
function CategoryBranch({ c, close }) {
  const [open, setOpen] = useState(false);
  return (
    <li><div><Link to={`/c/${c.slug}`} onClick={close}>{c.name}</Link>{c.children.length > 0 && <button type="button" aria-expanded={open} aria-label={`Show ${c.name} subcategories`} onClick={() => setOpen(!open)}><ChevronDown size={18} className={open ? 'flip' : ''} /></button>}</div>
      {open && <ul>{c.children.map((x) => <CategoryBranch key={x._id} c={x} close={close} />)}</ul>}</li>
  );
}

function Header() {
  const s = useSettings();
  const user = useUser();
  const { categories } = useSelector((x) => x.shop);
  const unread = useSelector((x) => x.auth.unread);
  const count = useSelector((x) => x.cart.data?.items.reduce((n, i) => n + i.quantity, 0) || 0);
  const [menu, setMenu] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const [run] = useAction();
  useEffect(() => setMenu(false), [pathname]);
  const logout = () => run(async () => { await api.post('/auth/logout'); write('hadSession', false); navigate('/'); dispatch(signedOut()); return { message: 'Signed out' }; });
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      {s.website.announcement && <p className="announce">{s.website.announcement}</p>}
      <header className="top">
        <div className="wrap top-row">
          <button type="button" className="icon-btn only-small" aria-label="Open menu" onClick={() => setMenu(true)}><Menu /></button>
          <Link to="/" className="brand">{s.general.logo?.url ? <img src={s.general.logo.url} alt={s.general.name} /> : <><img src="/favicon.svg" alt="" width="30" height="30" /><span>{s.general.name}</span></>}</Link>
          <SearchBox />
          <nav className="actions" aria-label="Account and cart">
            {user ? (
              <div className="drop"><Link to="/account" className="act"><User size={20} /><span>{user.name.split(' ')[0]}</span></Link>
                <div className="drop-in"><Link to="/account"><User size={16} />My account</Link><Link to="/account/orders"><Package size={16} />Orders</Link><button type="button" onClick={logout}><LogOut size={16} />Sign out</button></div></div>
            ) : <Link to="/login" className="act"><User size={20} /><span>Sign in</span></Link>}
            {user && <Link to="/account/notifications" className="act hide-small" aria-label={`Notifications, ${unread} unread`}><Bell size={20} />{unread > 0 && <i>{Math.min(unread, 99)}</i>}</Link>}
            <Link to="/wishlist" className="act hide-small" aria-label="Wishlist"><Heart size={20} /></Link>
            <Link to="/cart" className="act" aria-label={`Cart, ${count} items`}><ShoppingCart size={20} />{count > 0 && <i>{count}</i>}<span>Cart</span></Link>
          </nav>
        </div>
      </header>
      <nav className="cats" aria-label="Categories"><div className="wrap">
        {categories.map((c) => <div className="cat" key={c._id}><NavLink to={`/c/${c.slug}`}>{c.name}</NavLink>
          {c.children.length > 0 && <div className="cat-menu">{c.children.map((x) => <div key={x._id}><Link to={`/c/${x.slug}`}><b>{x.name}</b></Link>{x.children.map((y) => <Link key={y._id} to={`/c/${y.slug}`}>{y.name}</Link>)}</div>)}</div>}</div>)}
        {s.website.navLinks.map((l) => <SmartLink key={l.label} to={l.url} className="extra">{l.label}</SmartLink>)}
      </div></nav>
      {menu && (
        <div className="drawer" role="dialog" aria-modal="true" aria-label="Menu" onClick={(e) => e.target === e.currentTarget && setMenu(false)} onKeyDown={(e) => e.key === 'Escape' && setMenu(false)}>
          <div><header><b>{user ? `Hello, ${user.name.split(' ')[0]}` : s.general.name}</b><button type="button" className="icon-btn" autoFocus aria-label="Close menu" onClick={() => setMenu(false)}><X /></button></header>
            <ul>{categories.map((c) => <CategoryBranch key={c._id} c={c} close={() => setMenu(false)} />)}</ul>
            <ul className="lined">{[...s.website.navLinks, { label: 'Wishlist', url: '/wishlist' }, { label: user ? 'My account' : 'Sign in', url: user ? '/account' : '/login' }, { label: 'Help and contact', url: '/contact' }].map((l) => <li key={l.label}><div><SmartLink to={l.url} onClick={() => setMenu(false)}>{l.label}</SmartLink><ChevronRight size={16} aria-hidden /></div></li>)}</ul>
            {user && <button type="button" className="btn btn-ghost" onClick={logout}>Sign out</button>}
          </div>
        </div>
      )}
    </>
  );
}
function Footer() {
  const s = useSettings();
  const { categories } = useSelector((x) => x.shop);
  const g = s.general;
  const social = Object.entries(s.website.social).filter(([, v]) => v);
  return (
    <footer className="foot"><div className="wrap foot-grid">
      <div><h2>{g.name}</h2><p>{g.description}</p>{g.address && <p>{g.address}</p>}{g.phone && <p><a href={`tel:${g.phone}`}>{g.phone}</a></p>}<p><a href={`mailto:${g.email}`}>{g.email}</a></p></div>
      <div><h3>Shop</h3>{categories.slice(0, 6).map((c) => <Link key={c._id} to={`/c/${c.slug}`}>{c.name}</Link>)}</div>
      <div><h3>Help</h3>{s.website.footerLinks.map((l) => <SmartLink key={l.label} to={l.url}>{l.label}</SmartLink>)}<Link to="/account/orders">Track an order</Link></div>
      <div><h3>Policies</h3>{[['returns', 'Returns and refunds'], ['shipping', 'Shipping'], ['privacy', 'Privacy'], ['terms', 'Terms of use']].filter(([k]) => k === 'returns' || s.website.policies[k]).map(([k, t]) => <Link key={k} to={`/policies/${k}`}>{t}</Link>)}</div>
      {social.length > 0 && <div><h3>Follow us</h3>{social.map(([k, v]) => <a key={k} href={v} rel="noreferrer">{k === 'x' ? 'X' : k[0].toUpperCase() + k.slice(1)}</a>)}</div>}
    </div><p className="wrap foot-end">{s.website.footerText || `© ${new Date().getFullYear()} ${g.name}`}</p></footer>
  );
}
function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}
export default function StoreLayout() {
  return <><ScrollTop /><Header /><main id="main" tabIndex={-1}><Suspense fallback={<PageLoader />}><Outlet /></Suspense></main><Footer /></>;
}
