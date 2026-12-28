import { Component, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { boot, can } from './redux/store.js';
import { useUser } from './hooks/index.js';
import { Button, ConfirmHost, Empty, PageLoader, Toasts } from './components/ui.jsx';
import AdminLayout, { NAV } from './layouts/AdminLayout.jsx';
import { Forgot, Login, Reset } from './pages/Auth.jsx';

const page = (load, name = 'default') => lazy(() => load().then((m) => ({ default: m[name] })));
const Dashboard = page(() => import('./pages/Dashboard.jsx'));
const catalogue = (n) => page(() => import('./pages/Catalogue.jsx'), n);
const [Products, ProductEdit, Categories, Inventory, Coupons, Reviews] = ['Products', 'ProductEdit', 'Categories', 'Inventory', 'Coupons', 'Reviews'].map(catalogue);
const sales = (n) => page(() => import('./pages/Sales.jsx'), n);
const [Orders, OrderDetail, Payments, Customers, CustomerDetail, Support, Ticket] = ['Orders', 'OrderDetail', 'Payments', 'Customers', 'CustomerDetail', 'Support', 'Ticket'].map(sales);
const system = (n) => page(() => import('./pages/System.jsx'), n);
const [Team, Activity, Me] = ['Team', 'Activity', 'Me'].map(system);
const Settings = page(() => import('./pages/Settings.jsx'));

const rule = Object.fromEntries(NAV.map(([to, , , p]) => [to, p]));
/** Hides pages the person may not use. The API enforces the same rules on every request. */
function Need({ area, children }) {
  const user = useUser();
  if (can(user, ...rule[area])) return children;
  if (area === '/') return <Navigate to={NAV.find(([, , , p]) => can(user, ...p))?.[0] || '/me'} replace />;
  return <Empty title="You do not have access to this page">Ask a Super Admin if you need it.</Empty>;
}
function Private({ children }) {
  const { user, ready } = useSelector((s) => s.auth);
  const { pathname, search } = useLocation();
  if (!ready) return <PageLoader />;
  return user ? children : <Navigate to="/login" replace state={{ from: pathname + search }} />;
}
class Guard extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) { return { error }; }

  render() { return this.state.error ? <Empty title="This page stopped working" action={<Button onClick={() => window.location.reload()}>Reload</Button>} /> : this.props.children; }
}
const gate = (area, el) => <Need area={area}>{el}</Need>;
export default function App() {
  const dispatch = useDispatch();
  useEffect(() => { dispatch(boot()); }, [dispatch]);
  return (
    <BrowserRouter basename="/admin"><Guard><Routes>
      <Route path="login" element={<Login />} /><Route path="forgot-password" element={<Forgot />} /><Route path="reset-password" element={<Reset />} />
      <Route element={<Private><AdminLayout /></Private>}>
        <Route index element={gate('/', <Dashboard />)} />
        <Route path="orders" element={gate('/orders', <Orders />)} /><Route path="orders/:number" element={gate('/orders', <OrderDetail />)} /><Route path="payments" element={gate('/payments', <Payments />)} />
        <Route path="products" element={gate('/products', <Products />)} /><Route path="products/:id" element={gate('/products', <ProductEdit />)} /><Route path="categories" element={gate('/categories', <Categories />)} /><Route path="inventory" element={gate('/inventory', <Inventory />)} />
        <Route path="customers" element={gate('/customers', <Customers />)} /><Route path="customers/:id" element={gate('/customers', <CustomerDetail />)} /><Route path="coupons" element={gate('/coupons', <Coupons />)} /><Route path="reviews" element={gate('/reviews', <Reviews />)} />
        <Route path="support" element={gate('/support', <Support />)} /><Route path="support/:id" element={gate('/support', <Ticket />)} />
        <Route path="team" element={gate('/team', <Team />)} /><Route path="activity" element={gate('/activity', <Activity />)} /><Route path="settings" element={gate('/settings', <Settings />)} /><Route path="settings/:section" element={gate('/settings', <Settings />)} /><Route path="me" element={<Me />} />
        <Route path="*" element={<Empty title="Page not found" action={<Button to="/">Go to the dashboard</Button>} />} />
      </Route></Routes></Guard><Toasts /><ConfirmHost /></BrowserRouter>
  );
}
