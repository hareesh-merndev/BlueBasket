import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import Coupon from '../models/Coupon.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import InventoryLog from '../models/InventoryLog.js';
import Payment from '../models/Payment.js';
import { category, checkout, client, customer, line, product, settings, staff, startDb, stockOf, stopDb } from './helpers.js';

beforeAll(startDb);
afterAll(stopDb);
beforeEach(() => settings({ 'shipping.charge': 49, 'shipping.freeAbove': 5000, 'shipping.serviceMode': 'all', 'website.maintenance.enabled': false }));
const coupon = (o) => Coupon.create({ type: 'percent', value: 10, expiresAt: new Date(Date.now() + 1e8), ...o });

test('lists, filters, sorts and searches products across nested categories', async () => {
  const top = await category('Electronics');
  const mid = await category('Laptops', top);
  const leaf = await category('Gaming', mid);
  await product({ name: 'Zeta Gaming Laptop', category: leaf, price: 900, brand: 'Zeta' });
  await product({ name: 'Orbit Laptop', category: mid, price: 500, brand: 'Orbit', stock: 0 });
  await product({ name: 'Hidden Laptop', category: mid, active: false });
  const get = async (q) => (await client().get(`/products?${q}`)).body;
  const all = await get(`category=${top.slug}&sort=price-asc`);
  expect(all.data.map((p) => p.name)).toEqual(['Orbit Laptop', 'Zeta Gaming Laptop']);
  expect(all.meta.facets.brands).toHaveLength(2);
  expect((await get(`category=${top.slug}&brand=Zeta`)).meta.total).toBe(1);
  expect((await get(`category=${top.slug}&inStock=true&maxPrice=950`)).meta.total).toBe(1);
  expect((await get('q=zeta+lap')).data[0].name).toBe('Zeta Gaming Laptop');
  expect((await get('q=.*%5B')).meta.total).toBe(0); // special characters are plain text
  expect((await client().get('/products/suggest?q=orbit')).body.data.products).toHaveLength(1);
});

test('cart totals come from the server, and guest carts merge on sign-in', async () => {
  const p = await product({ stock: 4 });
  const c = await customer();
  expect((await c.post('/cart/items', { ...line(p, 2), price: 1 })).body.data.amounts).toMatchObject({ subtotal: 2000, shipping: 49, total: 2049 });
  expect((await c.post('/cart/items', line(p, 3))).status).toBe(409);
  const merged = (await c.post('/cart/merge', { items: [line(p, 9)] })).body.data;
  expect(merged.items[0].quantity).toBe(4); // capped at stock
  const id = merged.items[0].itemId;
  expect((await c.patch(`/cart/items/${id}`, { quantity: 1 })).body.data.amounts.subtotal).toBe(1000);
  expect((await c.del(`/cart/items/${id}`)).body.data.items).toHaveLength(0);
});

test('applies coupon rules, category limits and tax per item', async () => {
  const cat = await category('Books');
  const book = await product({ category: cat, price: 1000 });
  const other = await product({ price: 1000 });
  await coupon({ code: 'BOOK10', categories: [cat._id], maxDiscount: 60, minOrder: 500 });
  await coupon({ code: 'OLD', expiresAt: new Date(Date.now() - 1) });
  const c = await customer();
  await coupon({ code: 'NOTYOU', users: [(await customer()).user._id] });
  const q = async (couponCode, items = [line(book), line(other)]) => (await c.post('/cart/quote', { items, couponCode })).body.data;
  const good = await q('book10');
  expect(good.amounts).toMatchObject({ discount: 60, total: 1989 });
  expect(good.items[0].taxAmount).toBe(143.39); // 940 including 18% GST
  expect((await q('OLD')).couponError).toMatch(/expired/);
  expect((await q('NOTYOU')).couponError).toMatch(/your account/);
  expect((await q('BOOK10', [line(other)])).couponError).toMatch(/does not apply/);
});

test('places a COD order: stock, coupon use, log, payment and cart all update', async () => {
  const p = await product({ stock: 5 });
  await coupon({ code: 'ONCE', usageLimit: 1, type: 'fixed', value: 100 });
  const c = await customer();
  await c.post('/cart/items', line(p, 2));
  const r = await checkout(c, { couponCode: 'ONCE' });
  expect(r.status).toBe(201);
  const o = (await c.get(`/orders/${r.body.data.orderNumber}`)).body.data;
  expect(o).toMatchObject({ status: 'Confirmed', paymentStatus: 'Pending', amounts: { total: 1949 } });
  expect(await stockOf(p)).toBe(3);
  expect((await InventoryLog.findOne({ product: p._id })).change).toBe(-2);
  expect((await c.get('/cart')).body.data.items).toHaveLength(0);
  expect((await checkout(await customer(), { items: [line(p)], couponCode: 'ONCE' })).status).toBe(400);
  // cancelling puts everything back
  expect((await c.post(`/orders/${o.orderNumber}/cancel`, { reason: 'Changed my mind' })).body.data.status).toBe('Cancelled');
  expect(await stockOf(p)).toBe(5);
  expect((await Coupon.findOne({ code: 'ONCE' })).usedCount).toBe(0);
  expect((await c.post(`/orders/${o.orderNumber}/cancel`, { reason: 'Again please' })).status).toBe(409);
  expect(await stockOf(p)).toBe(5);
});

test('refuses changed totals, unserviceable PINs, unverified emails and other people\'s orders', async () => {
  const p = await product();
  const c = await customer();
  expect((await checkout(c, { items: [line(p)], total: 1 })).body.code).toBe('PRICE_CHANGED');
  await settings({ 'shipping.serviceMode': 'list', 'shipping.pincodes': ['560'] });
  expect((await checkout(c, { items: [line(p)] })).body.code).toBe('NOT_SERVICEABLE');
  await settings({ 'shipping.serviceMode': 'all' });
  expect((await checkout(await customer({ emailVerified: false }), { items: [line(p)] })).body.code).toBe('EMAIL_NOT_VERIFIED');
  const n = (await checkout(c, { items: [line(p)] })).body.data.orderNumber;
  const stranger = await customer();
  expect((await stranger.get(`/orders/${n}`)).status).toBe(404);
  expect((await stranger.get(`/orders/${n}/invoice`)).status).toBe(404);
  const pdf = await c.get(`/orders/${n}/invoice`);
  expect(pdf.headers['content-type']).toBe('application/pdf');
});

test('never oversells when many people buy the last items at once', async () => {
  const p = await product({ stock: 3 });
  const people = await Promise.all(Array.from({ length: 8 }, () => customer()));
  const results = await Promise.all(people.map((c) => checkout(c, { items: [line(p)] })));
  expect(results.filter((r) => r.status === 201)).toHaveLength(3);
  expect(results.filter((r) => r.status === 409)).toHaveLength(5);
  expect(await stockOf(p)).toBe(0);
});

test('a double click creates one order', async () => {
  const p = await product();
  const c = await customer();
  const [a, b] = await Promise.all([1, 2].map(() => checkout(c, { items: [line(p)], key: 'same-key-000000000000' })));
  expect(a.body.data.orderNumber).toBe(b.body.data.orderNumber);
  expect(await Order.countDocuments({ user: c.user._id })).toBe(1);
  expect(await stockOf(p)).toBe(9);
});

test('tracks variants separately', async () => {
  const p = await product({ variants: [{ sku: `V-R-${Date.now()}`, color: 'Red', stock: 1, price: 700 }, { sku: `V-B-${Date.now()}`, color: 'Blue', stock: 2 }] });
  const c = await customer();
  expect((await c.post('/cart/items', line(p))).body.code).toBe('CHOOSE_VARIANT');
  expect((await checkout(c, { items: [line(p, 1, String(p.variants[0]._id))] })).body.data.total).toBe(749);
  const after = await Product.findById(p._id);
  expect(after.variants.map((v) => v.stock)).toEqual([0, 2]);
  expect(after.stock).toBe(2);
});

test('full delivery, review and return journey', async () => {
  const p = await product({ stock: 5 });
  const c = await customer();
  const admin = await staff();
  const n = (await checkout(c, { items: [line(p, 2)] })).body.data.orderNumber;
  const move = (status, extra) => admin.post(`/admin/orders/${n}/status`, { status, ...extra });
  expect((await c.post('/reviews', { product: String(p._id), rating: 5 })).status).toBe(403);
  expect((await move('Delivered')).status).toBe(409); // cannot skip steps
  expect((await move('Packed')).status).toBe(200);
  expect((await move('Shipped')).status).toBe(400); // tracking number needed
  await move('Shipped', { trackingNumber: 'TRK1', courier: 'Fast' });
  await move('Out for Delivery');
  const done = (await move('Delivered')).body.data;
  expect(done.paymentStatus).toBe('Paid');
  expect((await Payment.findOne({ order: done._id })).status).toBe('Success');

  expect((await c.post('/reviews', { product: String(p._id), rating: 4, title: 'Good' })).status).toBe(201);
  expect((await client().get(`/reviews/product/${p._id}`)).body.data).toHaveLength(0); // waits for moderation
  const rid = (await admin.get('/admin/reviews?status=pending')).body.data.find((r) => r.product._id === String(p._id))._id;
  await admin.patch(`/admin/reviews/${rid}`, { status: 'approved' });
  expect(await Product.findById(p._id)).toMatchObject({ ratingAverage: 4, ratingCount: 1 });

  const item = (await c.get(`/orders/${n}`)).body.data.items[0];
  const ret = await c.post(`/orders/${n}/return`, { kind: 'Return', reason: 'Too small', items: [{ itemId: item._id, quantity: 1 }] });
  expect(ret.body.data.returnRequest.refundAmount).toBe(1000);
  await admin.post(`/admin/orders/${n}/return`, { action: 'approve' });
  await admin.post(`/admin/orders/${n}/return`, { action: 'receive' });
  expect(await stockOf(p)).toBe(4);
  expect((await admin.post(`/admin/orders/${n}/refund`, { amount: 1000, reason: 'Return' })).status).toBe(400); // COD needs a reference
  const r = (await admin.post(`/admin/orders/${n}/refund`, { amount: 1000, reason: 'Return', reference: 'UPI123' })).body.data;
  expect(r).toMatchObject({ status: 'Refunded', refundedAmount: 1000, paymentStatus: 'Partially Refunded' });
  expect((await admin.post(`/admin/orders/${n}/refund`, { amount: 2000, reason: 'Too much', reference: 'X' })).status).toBe(400);
});

test('replacement creates a free linked order, and packed orders need approval to cancel', async () => {
  const p = await product({ stock: 5 });
  const c = await customer();
  const admin = await staff();
  const n = (await checkout(c, { items: [line(p)] })).body.data.orderNumber;
  await admin.post(`/admin/orders/${n}/status`, { status: 'Packed' });
  expect((await c.post(`/orders/${n}/cancel`, { reason: 'Too slow' })).body.data).toMatchObject({ status: 'Packed', cancellation: { state: 'Requested' } });
  await admin.post(`/admin/orders/${n}/cancellation`, { approve: false, note: 'Already with courier' });
  await admin.post(`/admin/orders/${n}/status`, { status: 'Shipped', trackingNumber: 'T2' });
  await admin.post(`/admin/orders/${n}/status`, { status: 'Delivered' });
  const item = (await c.get(`/orders/${n}`)).body.data.items[0];
  await c.post(`/orders/${n}/return`, { kind: 'Replacement', reason: 'Arrived broken', items: [{ itemId: item._id, quantity: 1 }] });
  await admin.post(`/admin/orders/${n}/return`, { action: 'approve' });
  const o = (await admin.post(`/admin/orders/${n}/return`, { action: 'receive', restock: false })).body.data;
  expect((await c.get(`/orders/${o.replacementOrder.orderNumber}`)).body.data).toMatchObject({ status: 'Confirmed', amounts: { total: 0 } });
  expect(await stockOf(p)).toBe(3);
});

test('wishlist shows price changes, support tickets work both ways, maintenance mode closes the shop', async () => {
  const p = await product();
  const c = await customer();
  await c.post(`/wishlist/${p._id}`, {});
  await Product.updateOne({ _id: p._id }, { price: 800 });
  expect((await c.get('/wishlist')).body.data[0].priceChange).toBe(-200);
  expect((await c.post(`/wishlist/${p._id}/move-to-cart`, {})).body.data.items).toHaveLength(1);

  const admin = await staff();
  const id = (await c.post('/support', { name: 'Me Too', email: 'a@b.co', subject: 'Help me', message: 'Where is my parcel?' })).body.data.id;
  await admin.post(`/admin/support/${id}/reply`, { message: 'On its way' });
  const t = (await c.get(`/support/${id}`)).body.data;
  expect(t).toMatchObject({ status: 'Waiting for Customer' });
  expect(t.messages[1].authorName).toBe('Support team');
  expect((await (await customer()).get(`/support/${id}`)).status).toBe(404);

  await settings({ 'website.maintenance.enabled': true });
  expect((await c.get('/products')).status).toBe(503);
  expect((await admin.get('/admin/products')).status).toBe(200);
});
