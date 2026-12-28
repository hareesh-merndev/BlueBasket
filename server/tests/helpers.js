import mongoose from 'mongoose';
import request from 'supertest';
import app from '../app.js';
import { connectDb, syncIndexes } from '../config/db.js';
import { ensureRoles } from '../services/setupService.js';
import { clearSettingsCache } from '../services/settingsService.js';
import { clearCache } from '../utils/cache.js';
import { hashPassword } from '../controllers/authController.js';
import User from '../models/User.js';
import AdminRole from '../models/AdminRole.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import StoreSettings from '../models/StoreSettings.js';

export const PASSWORD = 'Passw0rd-test';
let hash;

export async function startDb() {
  await connectDb();
  await mongoose.connection.dropDatabase();
  await syncIndexes();
  await ensureRoles();
  clearSettingsCache();
  clearCache();
  hash ||= await hashPassword(PASSWORD);
}
export const stopDb = async () => { await new Promise((r) => { setTimeout(r, 200); }); await mongoose.disconnect(); };

/** A browser-like client: keeps cookies and sends the header our own apps send. */
export function client() {
  const agent = request.agent(app);
  const call = (m) => (path, body) => { const r = agent[m](`/api${path}`).set('X-Requested-With', 'shop'); return body === undefined ? r : r.send(body); };
  return { get: call('get'), post: call('post'), put: call('put'), patch: call('patch'), del: call('delete'), agent };
}
let n = 0;
export async function customer(extra = {}) {
  n += 1;
  const user = await User.create({ name: `Customer ${n}`, email: `c${n}@test.dev`, passwordHash: hash, emailVerified: true, ...extra });
  const c = client();
  const r = await c.post('/auth/login', { email: user.email, password: PASSWORD });
  if (r.status !== 200) throw new Error(`login failed: ${JSON.stringify(r.body)}`);
  return Object.assign(c, { user });
}
export async function staff(role = 'superadmin') {
  n += 1;
  const adminRole = role === 'superadmin' ? undefined : (await AdminRole.findOne({ slug: role }))._id;
  const user = await User.create({ name: `Staff ${n}`, email: `s${n}@test.dev`, passwordHash: hash, emailVerified: true, role: role === 'superadmin' ? 'superadmin' : 'admin', adminRole });
  const c = client();
  const r = await c.post('/auth/admin/login', { email: user.email, password: PASSWORD });
  if (r.status !== 200) throw new Error(`admin login failed: ${JSON.stringify(r.body)}`);
  return Object.assign(c, { user });
}
export async function category(name = 'Phones', parent = null) {
  return Category.create({ name, slug: `${name.toLowerCase()}-${++n}`, parent: parent?._id || null, ancestors: parent ? [...parent.ancestors, parent._id] : [] });
}
export async function product(over = {}) {
  n += 1;
  const cat = over.category || (await category());
  return Product.create({ name: `Product ${n}`, slug: `product-${n}`, sku: `SKU-${n}`, mrp: 1200, price: 1000, stock: 10, brand: 'Acme', ...over, category: cat._id, categoryPath: [...cat.ancestors, cat._id] });
}
export async function settings(patch) {
  await StoreSettings.updateOne({ key: 'store' }, { $set: patch }, { upsert: true, setDefaultsOnInsert: true });
  clearSettingsCache();
}
export const ADDRESS = { fullName: 'Asha Rao', phone: '9876543210', line1: '12 Lake Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' };
let k = 0;
export async function checkout(c, { items, paymentMethod = 'COD', couponCode, total, key } = {}) {
  const addressId = (await c.post('/addresses', ADDRESS)).body.data._id;
  const q = await c.post('/cart/quote', { items, couponCode, paymentMethod, pincode: ADDRESS.pincode });
  return c.post('/orders', { items, addressId, paymentMethod, couponCode, expectedTotal: total ?? q.body.data.amounts.total, idempotencyKey: key || `key-${Date.now()}-${++k}-abcdefgh` });
}
export const line = (p, quantity = 1, variantId = null) => ({ product: String(p._id), variantId, quantity });
export const stockOf = async (p) => (await Product.findById(p._id)).stock;
