// Fills an EMPTY development database with sample data: npm run seed
// Refuses to run in production or over existing data (add --reset to wipe a development database first).
import mongoose from 'mongoose';
import { randomBytes } from 'node:crypto';
import { isProd } from '../config/env.js';
import { connectDb, syncIndexes } from '../config/db.js';
import { ensureRoles } from '../services/setupService.js';
import { hashPassword } from '../controllers/authController.js';
import { slugify } from '../utils/helpers.js';
import User from '../models/User.js';
import Address from '../models/Address.js';
import AdminRole from '../models/AdminRole.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import Coupon from '../models/Coupon.js';
import InventoryLog from '../models/InventoryLog.js';
import StoreSettings from '../models/StoreSettings.js';
import { CATEGORIES, PRODUCTS } from './seedData.js';

if (isProd) throw new Error('Sample data must not be loaded in production');
await connectDb();
if (process.argv.includes('--reset')) await mongoose.connection.dropDatabase();
if (await Product.exists({})) {
  console.log('The database already has products. Run "npm run seed -- --reset" to erase it and start again.');
  process.exit(1);
}
await syncIndexes();
await ensureRoles();

const cats = {};
async function addCategories(tree, parent = null) {
  let n = 0;
  for (const [name, children] of Object.entries(tree)) {
    cats[name] = await Category.create({ name, slug: slugify(name), parent: parent?._id || null, ancestors: parent ? [...parent.ancestors, parent._id] : [], sortOrder: n++ });
    await addCategories(children, cats[name]);
  }
}
await addCategories(CATEGORIES);

let n = 0;
for (const p of PRODUCTS) {
  n += 1;
  const c = cats[p.category];
  const sku = `BB-${String(1000 + n)}`;
  const { art, options, flash, category, specs, ...rest } = p;
  const variants = (options || []).map(([color, size, stock, price], i) => ({ sku: `${sku}-${i + 1}`, color, size, stock, ...(price && { price, mrp: Math.max(rest.mrp, price) }) }));
  const doc = await Product.create({
    ...rest, sku, slug: slugify(p.name), category: c._id, categoryPath: [...c.ancestors, c._id], images: [1, 2].map((i) => ({ url: `/uploads/seed/${art}-${i}.svg`, alt: p.name })),
    variants, stock: p.stock ?? 20, specifications: Object.entries(specs || {}).map(([name, value]) => ({ name, value })), taxClass: { Grocery: 'Essentials', Books: 'Books' }[category] || '',
    ...(flash && { flashDeal: { price: flash, startsAt: new Date(), endsAt: new Date(Date.now() + 2 * 864e5) } }), createdAt: new Date(Date.now() - n * 36e5),
  });
  const rows = doc.variants.length ? doc.variants.map((v) => [v._id, v.sku, v.stock]) : [[null, doc.sku, doc.stock]];
  await InventoryLog.insertMany(rows.map(([variantId, s, q]) => ({ product: doc._id, variantId, sku: s, change: q, stockAfter: q, reason: 'initial' })));
}

await Coupon.create([
  { code: 'WELCOME10', description: '10% off your first order', type: 'percent', value: 10, maxDiscount: 200, minOrder: 499, expiresAt: new Date(Date.now() + 180 * 864e5) },
  { code: 'STYLE150', description: '₹150 off fashion', type: 'fixed', value: 150, minOrder: 999, perUserLimit: 3, categories: [cats.Fashion._id], expiresAt: new Date(Date.now() + 90 * 864e5) },
]);

await StoreSettings.create({
  key: 'store',
  general: { phone: '1800 000 0000', address: 'Your street address, Mumbai, Maharashtra 400001' },
  tax: { classes: [{ name: 'Essentials', rate: 5 }, { name: 'Books', rate: 0 }] },
  website: {
    announcement: 'Free delivery on orders over ₹499',
    banners: [
      { title: 'Sound that fills the room', subtitle: 'Headphones and speakers from ₹999', cta: 'Shop audio', url: '/c/audio', theme: 'blue', image: { url: '/uploads/seed/headphones-1.svg' } },
      { title: 'New season, new layers', subtitle: 'Everyday fashion for the whole family', cta: 'Shop fashion', url: '/c/fashion', theme: 'navy', image: { url: '/uploads/seed/jacket-1.svg' } },
      { title: 'Settle in at home', subtitle: 'Furniture and lighting that lasts', cta: 'Shop home', url: '/c/home-and-furniture', theme: 'sky', image: { url: '/uploads/seed/chair-1.svg' } },
    ],
    promos: [{ title: 'Flash deals', text: 'New prices every few days', url: '/products?collection=flash' }, { title: 'Fresh groceries', text: 'Pantry basics, restocked daily', url: '/c/grocery' }, { title: 'Books for every shelf', text: 'Stories and study guides', url: '/c/books' }],
    navLinks: [{ label: 'Offers', url: '/products?collection=offers' }, { label: 'New arrivals', url: '/products?collection=new' }],
    footerLinks: [{ label: 'Contact us', url: '/contact' }, { label: 'FAQ', url: '/faq' }],
    faqs: [
      { question: 'How do I track my order?', answer: 'Open your account, choose Orders, and select the order. You will see each step and the courier tracking number once it ships.' },
      { question: 'Can I cancel an order?', answer: 'Yes. You can cancel straight away until we start preparing it. After that you can send a cancellation request until it ships.' },
      { question: 'How long do refunds take?', answer: 'We start the refund as soon as a cancellation or return is complete. Your bank may take a few days to show it.' },
    ],
  },
});

const secret = () => `${randomBytes(9).toString('base64url')}7a`;
const people = [];
const add = async (label, data) => { const password = secret(); const u = await User.create({ ...data, emailVerified: true, passwordHash: await hashPassword(password) }); people.push([label, data.email, password]); return u; };
await add('Super Admin', { name: 'Store Owner', email: 'owner@example.com', role: 'superadmin' });
await add('Admin', { name: 'Store Admin', email: 'admin@example.com', role: 'admin', adminRole: (await AdminRole.findOne({ slug: 'admin' }))._id });
await add('Inventory Manager', { name: 'Stock Manager', email: 'inventory@example.com', role: 'admin', adminRole: (await AdminRole.findOne({ slug: 'inventory-manager' }))._id });
const buyer = await add('Customer', { name: 'Asha Rao', email: 'customer@example.com', phone: '9876543210' });
await Address.create({ user: buyer._id, fullName: 'Asha Rao', phone: '9876543210', line1: '12 Lake Road', city: 'Pune', state: 'Maharashtra', pincode: '411001', isDefault: true });

console.log(`\nAdded ${PRODUCTS.length} products in ${Object.keys(cats).length} categories.\nDevelopment sign-ins (random passwords, shown only now):`);
people.forEach(([label, email, password]) => console.log(`  ${label.padEnd(18)} ${email.padEnd(24)} ${password}`));
await mongoose.disconnect();
