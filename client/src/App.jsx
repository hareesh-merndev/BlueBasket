import { Component, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Wrench } from 'lucide-react';
import { boot } from './redux/store.js';
import { useSettings } from './hooks/index.js';
import { Button, ConfirmHost, Empty, ErrorBox, PageLoader, Toasts } from './components/ui.jsx';
import StoreLayout from './layouts/StoreLayout.jsx';
import AccountLayout from './layouts/AccountLayout.jsx';
import Home from './pages/Home.jsx';

const page = (load, name = 'default') => lazy(() => load().then((m) => ({ default: m[name] })));
const Listing = page(() => import('./pages/Listing.jsx'));
const Product = page(() => import('./pages/Product.jsx'));
const Cart = page(() => import('./pages/Cart.jsx'), 'Cart');
const Wishlist = page(() => import('./pages/Cart.jsx'), 'Wishlist');
const Checkout = page(() => import('./pages/Checkout.jsx'), 'Checkout');
const PaymentResult = page(() => import('./pages/Checkout.jsx'), 'PaymentResult');
const auth = (n) => page(() => import('./pages/Auth.jsx'), n);
const [Login, Register, VerifyEmail, Forgot, Reset] = ['Login', 'Register', 'VerifyEmail', 'Forgot', 'Reset'].map(auth);
const account = (n) => page(() => import('./pages/Account.jsx'), n);
const [Profile, Addresses, Security, Payments, Notifications] = ['Profile', 'Addresses', 'Security', 'Payments', 'Notifications'].map(account);
const orders = (n) => page(() => import('./pages/Orders.jsx'), n);
const [Orders, OrderDetail] = ['Orders', 'OrderDetail'].map(orders);
const help = (n) => page(() => import('./pages/Help.jsx'), n);
const [Contact, Faq, Policy, Tickets, Ticket, NotFound] = ['Contact', 'Faq', 'Policy', 'Tickets', 'Ticket', 'NotFound'].map(help);

function Private() {
  const { user, ready } = useSelector((s) => s.auth);
  const location = useLocation();
  if (!ready) return <PageLoader />;
  return user ? <Outlet /> : <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
}
class Guard extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) { return { error }; }

  render() {
    return this.state.error ? <div className="wrap"><Empty title="This page stopped working" action={<Button onClick={() => window.location.reload()}>Reload the page</Button>}>Your cart and account are safe.</Empty></div> : this.props.children;
  }
}

export default function App() {
  const dispatch = useDispatch();
  const settings = useSettings();
  const failed = useSelector((s) => s.shop.failed);
  useEffect(() => { dispatch(boot()); }, [dispatch]);
  useEffect(() => { const icon = settings?.general.favicon?.url; if (icon) document.querySelector('link[rel=icon]').href = icon; }, [settings]);
  if (failed) return <ErrorBox error={{ message: 'We could not reach the store. Check your connection and try again.' }} retry={() => dispatch(boot())} />;
  if (!settings) return <PageLoader />;
  const { maintenance } = settings.website;
  if (maintenance.enabled) return <Empty icon={Wrench} title={`${settings.general.name} is taking a short break`}>{maintenance.message}</Empty>;
  return (
    <BrowserRouter>
      <Guard>
        <Routes>
          <Route element={<StoreLayout />}>
            <Route index element={<Home />} />
            <Route path="products" element={<Listing />} /><Route path="c/:slug" element={<Listing />} /><Route path="p/:slug" element={<Product />} />
            <Route path="cart" element={<Cart />} />
            <Route path="login" element={<Login />} /><Route path="register" element={<Register />} /><Route path="verify-email" element={<VerifyEmail />} />
            <Route path="forgot-password" element={<Forgot />} /><Route path="reset-password" element={<Reset />} />
            <Route path="contact" element={<Contact />} /><Route path="faq" element={<Faq />} /><Route path="policies/:name" element={<Policy />} />
            <Route element={<Private />}>
              <Route path="wishlist" element={<Wishlist />} /><Route path="checkout" element={<Checkout />} /><Route path="payment/:number" element={<PaymentResult />} />
              <Route path="account" element={<AccountLayout />}>
                <Route index element={<Profile />} /><Route path="orders" element={<Orders />} /><Route path="orders/:number" element={<OrderDetail />} /><Route path="addresses" element={<Addresses />} />
                <Route path="payments" element={<Payments />} /><Route path="notifications" element={<Notifications />} /><Route path="security" element={<Security />} />
                <Route path="support" element={<Tickets />} /><Route path="support/:id" element={<Ticket />} />
              </Route>
            </Route>
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Guard>
      <Toasts /><ConfirmHost />
    </BrowserRouter>
  );
}
