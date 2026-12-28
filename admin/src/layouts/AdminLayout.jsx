import { Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Bell, Boxes, CreditCard, FolderTree, Headphones, LayoutDashboard, LogOut, Menu, Package, ScrollText, Settings, ShieldCheck, ShoppingBag, Star, Store, TicketPercent, UserCog, Users, X } from 'lucide-react';
import { api, auth } from '../services/api.js';
import { can, setUser } from '../redux/store.js';
import { useAction, useFetch, useUser } from '../hooks/index.js';
import { date, PageLoader } from '../components/ui.jsx';

export const NAV = [
  ['/', LayoutDashboard, 'Dashboard', ['dashboard.view']], ['/orders', ShoppingBag, 'Orders', ['orders.manage', 'returns.manage']], ['/payments', CreditCard, 'Payments', ['orders.manage']],
  ['/products', Package, 'Products', ['products.manage']], ['/categories', FolderTree, 'Categories', ['categories.manage']], ['/inventory', Boxes, 'Inventory', ['inventory.manage']],
  ['/customers', Users, 'Customers', ['customers.manage']], ['/coupons', TicketPercent, 'Coupons', ['coupons.manage']], ['/reviews', Star, 'Reviews', ['reviews.manage']], ['/support', Headphones, 'Support', ['support.manage']],
  ['/team', UserCog, 'Team and roles', ['admins.manage']], ['/activity', ScrollText, 'Activity log', ['audit.view']], ['/settings', Settings, 'Settings', ['settings.manage']],
];
function Notices() {
  const list = useFetch('/notifications');
  const [open, setOpen] = useState(false);
  const { reload } = list;
  useEffect(() => { const t = setInterval(reload, 60_000); return () => clearInterval(t); }, [reload]);
  const [run] = useAction();
  const read = (id) => run(async () => { await api.post(id ? `/notifications/${id}/read` : '/notifications/read'); reload(); }, { quiet: true });
  const unread = list.meta?.unread || 0;
  return (
    <div className="notices"><button type="button" className="icon-btn" aria-expanded={open} aria-label={`Notifications, ${unread} unread`} onClick={() => setOpen(!open)}><Bell size={20} />{unread > 0 && <i>{Math.min(99, unread)}</i>}</button>
      {open && <div className="notices-in"><header><b>Notifications</b>{unread > 0 && <button type="button" className="link" onClick={() => read()}>Mark all as read</button>}</header>
        <ul className="feed">{list.data?.map((n) => <li key={n._id} className={n.read ? '' : 'new'}><Link to={n.link || '/'} onClick={() => { setOpen(false); if (!n.read) read(n._id); }}><b>{n.title}</b><span>{n.message}</span><small>{date(n.createdAt, true)}</small></Link></li>)}{!list.data?.length && <li className="none">Nothing new</li>}</ul></div>}</div>
  );
}
export default function AdminLayout() {
  const user = useUser();
  const store = useSelector((s) => s.auth.store);
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const dispatch = useDispatch();
  const [run] = useAction();
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [pathname]);
  return (
    <div className={`shell ${open ? 'open' : ''}`}><a className="skip" href="#main">Skip to content</a>
      <aside className="sidebar"><header><img src="/admin/favicon.svg" alt="" width="30" height="30" /><b>{store?.general.name || 'Store'}</b><button type="button" className="icon-btn close" aria-label="Close menu" onClick={() => setOpen(false)}><X /></button></header>
        <nav aria-label="Admin">{NAV.filter(([, , , p]) => can(user, ...p)).map(([to, Icon, label]) => <NavLink key={to} to={to} end={to === '/'}><Icon size={19} aria-hidden />{label}</NavLink>)}</nav>
        <a href="/" className="to-store"><Store size={18} aria-hidden />View store</a></aside>
      <div className="shell-main"><header className="topbar"><button type="button" className="icon-btn burger" aria-label="Open menu" onClick={() => setOpen(true)}><Menu /></button><span className="grow" /><Notices /><Link to="/me" className="who"><ShieldCheck size={20} aria-hidden /><span><b>{user.name}</b><small>{user.roleName}</small></span></Link>
        <button type="button" className="icon-btn" aria-label="Sign out" onClick={() => run(async () => { await auth.post('/admin/logout'); dispatch(setUser(null)); })}><LogOut size={20} /></button></header>
        <main id="main"><Suspense fallback={<PageLoader />}><Outlet /></Suspense></main></div></div>
  );
}
