import { afterAll, beforeAll, expect, test } from 'vitest';
import Category from '../models/Category.js';
import InventoryLog from '../models/InventoryLog.js';
import Product from '../models/Product.js';
import AuditLog from '../models/AuditLog.js';
import Notification from '../models/Notification.js';
import { category, checkout, client, customer, line, PASSWORD, product, staff, startDb, stockOf, stopDb } from './helpers.js';

beforeAll(startDb);
afterAll(stopDb);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const form = async (over = {}) => ({ name: 'Desk Lamp', sku: `LAMP-${Math.random().toString(36).slice(2, 8)}`, category: String((await category('Home'))._id), mrp: 500, price: 400, stock: 7, ...over });

test('customers and guests cannot reach admin APIs', async () => {
  const c = await customer();
  for (const path of ['/admin/dashboard', '/admin/products', '/admin/orders', '/admin/customers', '/admin/inventory', '/admin/settings', '/admin/users']) {
    expect((await c.get(path)).status).toBe(401);
    expect((await client().get(path)).status).toBe(401);
  }
  expect((await client().post('/auth/admin/login', { email: c.user.email, password: PASSWORD })).status).toBe(401);
});

test('each role reaches only its own area', async () => {
  const area = { '/admin/dashboard': ['admin'], '/admin/products': ['admin'], '/admin/orders': ['admin', 'order-manager', 'support-manager'], '/admin/payments': ['admin', 'order-manager'], '/admin/customers': ['admin'], '/admin/inventory': ['admin', 'inventory-manager'], '/admin/support': ['admin', 'support-manager'], '/admin/settings': [], '/admin/users': [], '/admin/audit': [] };
  for (const role of ['admin', 'inventory-manager', 'order-manager', 'support-manager']) {
    const s = await staff(role);
    for (const [path, roles] of Object.entries(area)) expect([role, path, (await s.get(path)).status]).toEqual([role, path, roles.includes(role) ? 200 : 403]);
  }
  const boss = await staff();
  for (const path of Object.keys(area)) expect((await boss.get(path)).status).toBe(200);
});

test('no custom role can be given super-admin powers, and removed staff lose access at once', async () => {
  const boss = await staff();
  expect((await boss.post('/admin/roles', { name: 'Sneaky', permissions: ['settings.manage'] })).status).toBe(400);
  const helper = await staff('order-manager');
  expect((await helper.post('/admin/users', { name: 'Me', email: 'me@test.dev', password: PASSWORD, role: 'superadmin' })).status).toBe(403);
  await boss.del(`/admin/users/${helper.user._id}`);
  expect((await helper.get('/admin/orders')).status).toBe(401);
  expect((await boss.del(`/admin/users/${boss.user._id}`)).status).toBe(400);
});

test('creates and edits products; stock on existing lines only changes through adjustments', async () => {
  const a = await staff('admin');
  const data = await form();
  const p = (await a.post('/admin/products', data)).body.data;
  expect(p.slug).toBe('desk-lamp');
  expect((await a.post('/admin/products', data)).status).toBe(409);
  expect((await a.post('/admin/products', await form({ price: 900 }))).status).toBe(400);
  const edited = (await a.put(`/admin/products/${p._id}`, { ...data, name: 'Desk Lamp Pro', stock: 999 })).body.data;
  expect(edited).toMatchObject({ name: 'Desk Lamp Pro', stock: 7, slug: 'desk-lamp' });
  const v = (await a.put(`/admin/products/${p._id}`, { ...data, variants: [{ sku: `${data.sku}-R`, color: 'Red', stock: 3 }] })).body.data;
  expect(v.stock).toBe(3);
  const logs = await InventoryLog.find({ product: p._id });
  expect(logs.reduce((n, l) => n + l.change, 0)).toBe(3); // history always adds up to the current stock
  await a.patch(`/admin/products/${p._id}/active`, { active: false });
  expect((await client().get('/products/desk-lamp')).status).toBe(404);
  expect((await a.del(`/admin/products/${p._id}`)).status).toBe(200);
  await new Promise((r) => { setTimeout(r, 100); });
  expect(await AuditLog.countDocuments({ kind: 'admin', user: a.user._id })).toBeGreaterThanOrEqual(5);
});

test('inventory adjustments are logged, cannot go negative, and warn when low', async () => {
  const s = await staff('inventory-manager');
  const p = await product({ stock: 10, lowStockThreshold: 5 });
  const adjust = (mode, quantity) => s.post('/admin/inventory/adjust', { product: String(p._id), mode, quantity, note: 'Stock count' });
  expect((await adjust('remove', 11)).status).toBe(409);
  expect((await adjust('add', 5)).body.data.stock).toBe(15);
  expect((await adjust('set', 4)).body.data.stock).toBe(4);
  expect((await InventoryLog.find({ product: p._id }).sort('createdAt')).map((l) => l.change)).toEqual([5, -11]);
  await new Promise((r) => { setTimeout(r, 100); });
  expect(await Notification.exists({ type: 'stock', title: new RegExp(p.name) })).toBeTruthy();
});

test('CSV export and import round-trip, with per-row errors', async () => {
  const a = await staff('admin');
  const cat = await category('Garden');
  await product({ category: cat, name: '=HYPERLINK("x")', sku: 'CSV-1', stock: 2 });
  const out = (await a.get('/admin/products/export')).text;
  expect(out).toContain(`'=HYPERLINK`); // not executable in a spreadsheet
  const send = (csv) => a.post('/admin/products/import').attach('file', Buffer.from(csv), 'p.csv');
  const back = await send(out);
  expect(back.body.data.failed).toEqual([]);
  expect((await Product.findOne({ sku: 'CSV-1' })).name).toBe('=HYPERLINK("x")');
  const r = (await send(`sku,name,category,mrp,price,stock,variantSku,color,variantStock\nCSV-1,Renamed,${cat.slug},100,90,8,,,\nCSV-2,Shirt,${cat.slug},100,90,,CSV-2-R,Red,4\nCSV-2,Shirt,${cat.slug},100,90,,CSV-2-B,Blue,6\nCSV-3,Bad,nowhere,100,90,1,,,\nCSV-4,Bad price,${cat.slug},100,abc,1,,,\n`)).body.data;
  expect(r).toMatchObject({ created: 1, updated: 1 });
  expect(r.failed.map((f) => f.line)).toEqual([5, 6]);
  expect(await Product.findOne({ sku: 'CSV-2' })).toMatchObject({ stock: 10 });
  expect(await stockOf(await Product.findOne({ sku: 'CSV-1' }))).toBe(8);
});

test('moving a category updates everything beneath it', async () => {
  const a = await staff('admin');
  const [x, y] = [await category('X'), await category('Y')];
  const child = await category('Child', x);
  const grand = await category('Grand', child);
  const p = await product({ category: grand });
  const move = (c, parent) => a.put(`/admin/categories/${c._id}`, { name: c.name, parent: String(parent._id) });
  expect((await move(child, grand)).status).toBe(400);
  expect((await move(child, y)).status).toBe(200);
  expect((await Category.findById(grand._id)).ancestors.map(String)).toEqual([String(y._id), String(child._id)]);
  expect((await Product.findById(p._id)).categoryPath.map(String)).toEqual([y, child, grand].map((c) => String(c._id)));
  expect((await a.del(`/admin/categories/${child._id}`)).status).toBe(409);
});

test('uploads accept real images only', async () => {
  const a = await staff('admin');
  const up = (buf, name) => a.post('/admin/uploads').attach('images', buf, name);
  const good = await up(PNG, 'a.png');
  expect(good.body.data[0].url).toMatch(/^\/uploads\/store\/[\w-]+\.png$/);
  expect((await up(Buffer.from('<script>alert(1)</script>'), 'a.png')).body.code).toBe('INVALID_FILE');
  expect((await up(Buffer.alloc(6 * 1024 * 1024), 'big.png')).body.code).toBe('INVALID_FILE');
});

test('settings are validated and secrets never leave the server', async () => {
  const boss = await staff();
  const email = { host: 'smtp.test', port: 587, user: 'u', password: 'smtp-secret-1', from: 'a@b.co', templates: { orderConfirmation: true, paymentConfirmation: true, shipping: true, orderNote: '' } };
  const saved = await boss.put('/admin/settings/email', email);
  expect(saved.body.data.email.hasPassword).toBe(true);
  expect(JSON.stringify(saved.body)).not.toMatch(/smtp-secret-1|passEncrypted|abcdefghijklmnop/);
  expect(JSON.stringify((await client().get('/settings')).body)).not.toMatch(/smtp|security|autoRefund|passEncrypted/);
  expect((await boss.put('/admin/settings/security', { adminIpAllowlist: ['203.0.113.0/24'], requireAdmin2fa: false })).status).toBe(400); // would lock out
  expect((await boss.put('/admin/settings/constructor', {})).status).toBe(404);
});

test('blocking a customer signs them out; the dashboard adds up', async () => {
  const boss = await staff();
  const c = await customer();
  const n = (await checkout(c, { items: [line(await product())] })).body.data.orderNumber;
  for (const status of ['Packed', 'Shipped', 'Delivered']) await boss.post(`/admin/orders/${n}/status`, { status, trackingNumber: 'T' });
  const d = (await boss.get('/admin/dashboard?days=30')).body.data;
  expect(d.totals).toMatchObject({ orders: 1, delivered: 1, revenue: 1000 });
  expect(d.trend).toHaveLength(1);
  expect(d.byMethod).toEqual([{ name: 'COD', count: 1, value: 1000 }]);
  await boss.patch(`/admin/customers/${c.user._id}/status`, { status: 'blocked', reason: 'Fraud' });
  expect((await c.get('/orders')).status).toBe(401);
  expect((await client().post('/auth/login', { email: c.user.email, password: PASSWORD })).status).toBe(403);
});
