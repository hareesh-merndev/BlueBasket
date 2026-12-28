import { NavLink, Outlet } from 'react-router-dom';
import { Bell, CreditCard, LifeBuoy, MapPin, Package, ShieldCheck, User } from 'lucide-react';
import { api } from '../services/api.js';
import { useAction, useUser } from '../hooks/index.js';
import { Button } from '../components/ui.jsx';

const LINKS = [['/account', User, 'Profile'], ['/account/orders', Package, 'Orders'], ['/account/addresses', MapPin, 'Addresses'], ['/account/payments', CreditCard, 'Payments'], ['/account/notifications', Bell, 'Notifications'], ['/account/support', LifeBuoy, 'Support'], ['/account/security', ShieldCheck, 'Security']];
export function VerifyBanner() {
  const user = useUser();
  const [run, busy] = useAction();
  if (!user || user.emailVerified) return null;
  return <div className="notice"><span>Confirm <b>{user.email}</b> to place orders. Check your inbox for our link.</span><Button variant="ghost" busy={busy} onClick={() => run(() => api.post('/auth/resend-verification'))}>Send it again</Button></div>;
}
export default function AccountLayout() {
  return (
    <div className="wrap account">
      <nav className="side" aria-label="Account">{LINKS.map(([to, Icon, label]) => <NavLink key={to} to={to} end={to === '/account'}><Icon size={18} aria-hidden />{label}</NavLink>)}</nav>
      <div className="account-main"><VerifyBanner /><Outlet /></div>
    </div>
  );
}
