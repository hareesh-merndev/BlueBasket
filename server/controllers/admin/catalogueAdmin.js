import Papa from 'papaparse';
import { ZodError } from 'zod';
import Product from '../../models/Product.js';
import Category from '../../models/Category.js';
import Coupon from '../../models/Coupon.js';
import InventoryLog from '../../models/InventoryLog.js';
import User from '../../models/User.js';
import Review from '../../models/Review.js';
import { product as productSchema } from '../../validators/admin.js';
import { AppError, created, escapeRegex, fail, found, ok, paginate } from '../../utils/http.js';
import { sameId, uniqueSlug } from '../../utils/helpers.js';
import { clearCache } from '../../utils/cache.js';
import { getSettings } from '../../services/settingsService.js';
import { removeImage, storeImage } from '../../services/uploadService.js';
import { changeStock } from '../../services/stockService.js';
import { inTransaction } from '../../services/orderService.js';
import { notifyLowStock } from '../../services/notificationService.js';
import { refreshRating } from '../engagementController.js';

export async function uploadImages(req, res) {
  if (!req.files?.length) fail(400, 'Choose at least one image');
  const out = [];
  for (const f of req.files) out.push(await storeImage(f, 'store'));
  created(res, out, 'Images uploaded');
}

/* products */
const like = (s) => new RegExp(escapeRegex(s), 'i');
export const productFilter = ({ search, category, active, stock }) => ({
  ...(search && { $or: [{ name: like(search) }, { brand: like(search) }, { sku: like(search) }, { 'variants.sku': like(search) }] }),
  ...(category && { categoryPath: category }), ...(active && { active: active === 'true' }),
  ...(stock === 'out' && { stock: 0 }), ...(stock === 'low' && { stock: { $gt: 0 }, $expr: { $lte: ['$stock', '$lowStockThreshold'] } }), ...(stock === 'in' && { stock: { $gt: 0 } }),
});
export async function listProducts(req, res) {
  const { items, meta } = await paginate(Product, productFilter(req.valid.query), { ...req.valid.query, select: '-description -specifications', populate: { path: 'category', select: 'name' } });
  ok(res, items, 'OK', meta);
}
export const getProduct = async (req, res) => ok(res, found(await Product.findById(req.valid.params.id), 'Product'));

async function prepare(data, existingId) {
  const category = found(await Category.findById(data.category), 'Category');
  const s = await getSettings();
  if (data.taxClass && !s.tax.classes.some((c) => c.name === data.taxClass)) fail(400, `There is no tax category called ${data.taxClass}`);
  const skus = [data.sku, ...data.variants.map((v) => v.sku)];
  const clash = await Product.findOne({ _id: { $ne: existingId }, $or: [{ sku: { $in: skus } }, { 'variants.sku': { $in: skus } }] }).select('name');
  if (clash) fail(409, `One of these SKUs is already used by ${clash.name}`, 'DUPLICATE');
  return { ...data, flashDeal: data.flashDeal || undefined, categoryPath: [...category.ancestors, category._id] };
}
const stockRows = (p) => (p.variants.length ? p.variants.map((v) => ({ variantId: v._id, sku: v.sku, stock: v.stock })) : [{ variantId: null, sku: p.sku, stock: p.stock }]);
async function insertProduct(data, admin, reason = 'initial') {
  const p = new Product({ ...(await prepare(data)), slug: await uniqueSlug(Product, data.name) });
  await inTransaction(async (session) => {
    await p.save({ session });
    const logs = stockRows(p).filter((r) => r.stock).map((r) => ({ product: p._id, variantId: r.variantId, sku: r.sku, change: r.stock, stockAfter: r.stock, reason, by: admin._id }));
    if (logs.length) await InventoryLog.create(logs, { session, ordered: true });
  });
  return p;
}
/** Edits everything except stock on existing lines, which only changes through logged adjustments. */
async function editProduct(id, data, admin) {
  const next = await prepare(data, id);
  return inTransaction(async (session) => {
    const p = found(await Product.findById(id).session(session), 'Product');
    const wasSimple = !p.variants.length;
    const before = new Map(p.variants.map((v) => [String(v._id), v.stock]));
    const removed = p.variants.filter((v) => !next.variants.some((n) => sameId(n._id, v._id)));
    const logs = removed.filter((v) => v.stock).map((v) => ({ variantId: v._id, sku: v.sku, change: -v.stock, stockAfter: 0, note: 'Variant removed' }));
    const simpleStock = p.stock;
    const oldImages = p.images.map((i) => i.toObject());
    const variants = next.variants.map((v) => ({ ...v, _id: before.has(String(v._id)) ? v._id : undefined, stock: before.has(String(v._id)) ? before.get(String(v._id)) : v.stock }));
    p.set({ ...next, variants, stock: wasSimple ? p.stock : 0 });
    if (!next.flashDeal) p.flashDeal = undefined;
    if (wasSimple && variants.length && simpleStock) logs.push({ variantId: null, sku: p.sku, change: -simpleStock, stockAfter: 0, note: 'Product changed to use variants' });
    p.variants.forEach((v) => { if (!before.has(String(v._id)) && v.stock) logs.push({ variantId: v._id, sku: v.sku, change: v.stock, stockAfter: v.stock, note: 'Variant added' }); });
    p.increment(); // refuse to overwrite a stock change made at the same moment
    await p.save({ session });
    if (logs.length) await InventoryLog.create(logs.map((l) => ({ ...l, product: p._id, reason: 'adjustment', by: admin._id })), { session, ordered: true });
    return { p, dropped: oldImages.filter((o) => !p.images.some((i) => i.url === o.url)) };
  });
}
export async function createProduct(req, res) {
  const p = await insertProduct(req.valid.body, req.user);
  clearCache();
  created(res, p, 'Product created');
}
export async function updateProduct(req, res) {
  const { p } = await editProduct(req.valid.params.id, req.valid.body, req.user);
  clearCache();
  ok(res, p, 'Product saved');
}
export async function setProductActive(req, res) {
  const p = found(await Product.findByIdAndUpdate(req.valid.params.id, { active: req.valid.body.active }, { returnDocument: 'after' }), 'Product');
  clearCache();
  ok(res, p, p.active ? 'Product is live' : 'Product hidden from the store');
}
export async function deleteProduct(req, res) {
  // Past orders keep their own copy of the name, price and image, so deleting is safe for history.
  // Image files stay, because old orders still show them.
  const p = found(await Product.findByIdAndDelete(req.valid.params.id), 'Product');
  await Review.deleteMany({ product: p._id });
  clearCache();
  ok(res, null, 'Product deleted');
}

/* CSV. One row per product, or several rows with the same product SKU, one per variant. */
const COLUMNS = ['sku', 'name', 'brand', 'category', 'description', 'mrp', 'price', 'stock', 'lowStockThreshold', 'taxClass', 'images', 'active', 'featured', 'specialOffer', 'variantSku', 'color', 'size', 'variantPrice', 'variantMrp', 'variantStock'];
// Spreadsheets run cells that start with these characters, so they are prefixed on the way out.
const safeCell = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const unsafeCell = (v) => (/^'[=+\-@\t\r]/.test(v) ? v.slice(1) : v);

export async function exportProducts(req, res) {
  const list = await Product.find().populate('category', 'slug').sort({ createdAt: 1 }).lean();
  const rows = list.flatMap((p) => {
    const base = { ...p, category: p.category?.slug || '', images: p.images.map((i) => i.url).join('|') };
    return p.variants.length
      ? p.variants.map((v) => ({ ...base, stock: '', variantSku: v.sku, color: v.color, size: v.size, variantPrice: v.price ?? '', variantMrp: v.mrp ?? '', variantStock: v.stock }))
      : [base];
  }).map((r) => Object.fromEntries(COLUMNS.map((c) => [c, safeCell(r[c] ?? '')])));
  res.type('text/csv').attachment('products.csv').send(`\ufeff${Papa.unparse({ fields: COLUMNS, data: rows })}`);
}
export async function importProducts(req, res) {
  if (!req.file) fail(400, 'Choose a CSV file');
  const { data, errors, meta } = Papa.parse(req.file.buffer.toString('utf8').replace(/^\ufeff/, ''), { header: true, skipEmptyLines: 'greedy', transform: (v) => unsafeCell(v.trim()) });
  if (errors.some((e) => e.type === 'Quotes')) fail(400, 'This file could not be read as CSV');
  const missing = ['sku', 'name', 'category', 'mrp', 'price'].filter((c) => !meta.fields?.includes(c));
  if (missing.length) fail(400, `Missing column: ${missing.join(', ')}`);
  if (data.length > 5000) fail(400, 'Import up to 5,000 rows at a time');

  const groups = new Map();
  data.forEach((row, i) => {
    const key = (row.sku || `row-${i}`).toUpperCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ ...row, line: i + 2 });
  });
  const categories = new Map((await Category.find().lean()).map((c) => [c.slug, String(c._id)]));
  const result = { created: 0, updated: 0, failed: [] };
  const num = (v, d) => (v === '' || v === undefined ? d : Number(v));
  const flag = (v, d) => (v ? /^(true|yes|1)$/i.test(v) : d);

  for (const [key, rows] of groups) {
    const r = rows[0];
    try {
      const old = await Product.findOne({ sku: key }).lean();
      const variants = rows.filter((x) => x.variantSku).map((x) => ({
        _id: old?.variants.find((v) => v.sku === x.variantSku.toUpperCase())?._id.toString(), sku: x.variantSku, color: x.color || '', size: x.size || '',
        price: num(x.variantPrice), mrp: num(x.variantMrp), stock: num(x.variantStock, 0),
      }));
      const category = categories.get(r.category);
      if (!category) fail(400, `Unknown category "${r.category}". Use the category's web address name, such as mobiles.`);
      const parsed = productSchema.parse({
        sku: r.sku, name: r.name, brand: r.brand || '', category, description: r.description || '', mrp: num(r.mrp), price: num(r.price), stock: num(r.stock, 0),
        lowStockThreshold: num(r.lowStockThreshold, old?.lowStockThreshold ?? 5), taxClass: r.taxClass || '',
        images: r.images ? r.images.split('|').map((url) => old?.images.find((i) => i.url === url) || { url }) : old?.images || [],
        active: flag(r.active, true), featured: flag(r.featured, false), specialOffer: flag(r.specialOffer, false), variants,
        specifications: old?.specifications || [], seo: old?.seo || undefined, flashDeal: old?.flashDeal?.price ? old.flashDeal : null,
      });
      if (!old) { await insertProduct(parsed, req.user, 'import'); result.created += 1; continue; }
      const { p } = await editProduct(old._id, parsed, req.user);
      const targets = variants.length ? variants.map((v) => ({ variantId: p.variants.find((x) => x.sku === v.sku.toUpperCase())._id, stock: v.stock })) : r.stock !== '' && r.stock !== undefined ? [{ variantId: null, stock: parsed.stock }] : [];
      for (const t of targets) await setStock(p._id, t.variantId, t.stock, { reason: 'import', by: req.user._id, note: 'CSV import' });
      result.updated += 1;
    } catch (err) {
      if (!(err instanceof ZodError || err instanceof AppError) && err.code !== 11000 && err.name !== 'ValidationError') throw err;
      const message = err instanceof ZodError ? err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') : err.code === 11000 ? 'SKU already in use' : err.message;
      result.failed.push({ line: r.line, sku: r.sku, message });
    }
  }
  clearCache();
  ok(res, result, `${result.created} created, ${result.updated} updated, ${result.failed.length} failed`);
}

/* stock */
async function setStock(productId, variantId, target, extra) {
  return inTransaction(async (session) => {
    const p = found(await Product.findById(productId).session(session), 'Product');
    const current = variantId ? found(p.variants.id(variantId), 'Variant').stock : p.stock;
    if (current === target) return { stockAfter: current };
    return changeStock({ productId, variantId, delta: target - current, session, ...extra });
  });
}
export async function adjustStock(req, res) {
  const { product, variantId, mode, quantity, note } = req.valid.body;
  if (mode !== 'set' && !quantity) fail(400, 'Enter a quantity');
  const extra = { reason: 'adjustment', by: req.user._id, note };
  const p = found(await Product.findById(product).lean(), 'Product');
  if (!variantId && p.variants.length) fail(400, 'Choose which variant to adjust');
  const r = mode === 'set'
    ? await setStock(product, variantId, quantity, extra)
    : await inTransaction((session) => changeStock({ productId: product, variantId, delta: mode === 'add' ? quantity : -quantity, session, ...extra }));
  if (!r) fail(409, 'You cannot remove more than is in stock');
  if (r.low) notifyLowStock([r.low]);
  clearCache();
  ok(res, { stock: r.stockAfter }, 'Stock updated');
}
export async function listInventory(req, res) {
  const { items, meta } = await paginate(Product, productFilter(req.valid.query), { ...req.valid.query, sort: { stock: 1, name: 1 }, select: 'name sku images stock lowStockThreshold variants price active soldCount' });
  const [t] = await Product.aggregate([{ $group: { _id: null, products: { $sum: 1 }, units: { $sum: '$stock' }, value: { $sum: { $multiply: ['$stock', '$price'] } }, out: { $sum: { $cond: [{ $eq: ['$stock', 0] }, 1, 0] } },
    low: { $sum: { $cond: [{ $and: [{ $gt: ['$stock', 0] }, { $lte: ['$stock', '$lowStockThreshold'] }] }, 1, 0] } } } }]);
  ok(res, items, 'OK', { ...meta, summary: t || { products: 0, units: 0, value: 0, out: 0, low: 0 } });
}
export async function inventoryLogs(req, res) {
  const { product, reason } = req.valid.query;
  const { items, meta } = await paginate(InventoryLog, { ...(product && { product }), ...(reason && { reason }) }, { ...req.valid.query, populate: [{ path: 'product', select: 'name' }, { path: 'order', select: 'orderNumber' }, { path: 'by', select: 'name' }] });
  ok(res, items, 'OK', meta);
}
export async function inventoryReport(req, res) {
  const list = await Product.find().select('name sku stock lowStockThreshold variants price soldCount').sort({ stock: 1 }).lean();
  const rows = list.flatMap((p) => (p.variants.length ? p.variants.map((v) => ({ ...p, sku: v.sku, option: [v.color, v.size].filter(Boolean).join(' / '), stock: v.stock, price: v.price ?? p.price })) : [{ ...p, option: '' }]))
    .map((p) => ({ sku: p.sku, product: safeCell(p.name), option: safeCell(p.option), stock: p.stock, lowStockLevel: p.lowStockThreshold, status: p.stock === 0 ? 'Out of stock' : p.stock <= p.lowStockThreshold ? 'Low' : 'In stock', price: p.price, stockValue: p.stock * p.price, productUnitsSold: p.soldCount }));
  res.type('text/csv').attachment('inventory-report.csv').send(`\ufeff${Papa.unparse(rows)}`);
}

/* categories */
export const listCategories = async (req, res) => {
  const [list, counts] = await Promise.all([Category.find().sort({ sortOrder: 1, name: 1 }).lean(), Product.aggregate([{ $unwind: '$categoryPath' }, { $group: { _id: '$categoryPath', count: { $sum: 1 } } }])]);
  ok(res, list.map((c) => ({ ...c, productCount: counts.find((x) => sameId(x._id, c._id))?.count || 0 })));
};
export async function createCategory(req, res) {
  const { parent, ...data } = req.valid.body;
  const up = parent ? found(await Category.findById(parent), 'Parent category') : null;
  const c = await Category.create({ ...data, image: data.image || undefined, parent, ancestors: up ? [...up.ancestors, up._id] : [], slug: await uniqueSlug(Category, data.name) });
  clearCache();
  created(res, c, 'Category created');
}
export async function updateCategory(req, res) {
  const { id } = req.valid.params;
  const { parent, ...data } = req.valid.body;
  const c = await inTransaction(async (session) => {
    const cat = found(await Category.findById(id).session(session), 'Category');
    const up = parent ? found(await Category.findById(parent).session(session), 'Parent category') : null;
    if (up && (sameId(up._id, id) || up.ancestors.some((a) => sameId(a, id)))) fail(400, 'A category cannot be placed inside itself');
    const moved = !sameId(cat.parent, parent);
    cat.set({ ...data, image: data.image || undefined, parent, ancestors: up ? [...up.ancestors, up._id] : [] });
    await cat.save({ session });
    if (moved) {
      // Rebuild the path of everything underneath, then of the products inside.
      const below = await Category.find({ ancestors: id }).session(session);
      for (const d of below) {
        d.ancestors = [...cat.ancestors, ...d.ancestors.slice(d.ancestors.findIndex((a) => sameId(a, id)))];
        await d.save({ session });
      }
      for (const x of [cat, ...below]) await Product.updateMany({ category: x._id }, { categoryPath: [...x.ancestors, x._id] }, { session });
    }
    return cat;
  });
  clearCache();
  ok(res, c, 'Category saved');
}
export async function deleteCategory(req, res) {
  const { id } = req.valid.params;
  if (await Category.exists({ parent: id })) fail(409, 'Move or delete the subcategories first');
  if (await Product.exists({ category: id })) fail(409, 'Move the products in this category first');
  const c = found(await Category.findByIdAndDelete(id), 'Category');
  await Coupon.updateMany({ categories: id }, { $pull: { categories: id }, active: false });
  removeImage(c.image);
  clearCache();
  ok(res, null, 'Category deleted');
}

/* coupons */
export async function listCoupons(req, res) {
  const { search } = req.valid.query;
  const { items, meta } = await paginate(Coupon, search ? { $or: [{ code: like(search) }, { description: like(search) }] } : {}, { ...req.valid.query, populate: [{ path: 'users', select: 'email' }, { path: 'categories', select: 'name' }] });
  ok(res, items, 'OK', meta);
}
async function couponData({ userEmails, ...data }) {
  const users = await User.find({ email: { $in: userEmails }, role: 'customer' }).select('email');
  const unknown = userEmails.filter((e) => !users.some((u) => u.email === e));
  if (unknown.length) fail(400, `No customer account for ${unknown.join(', ')}`);
  return { ...data, users: users.map((u) => u._id) };
}
export const createCoupon = async (req, res) => created(res, await Coupon.create(await couponData(req.valid.body)), 'Coupon created');
export const updateCoupon = async (req, res) => ok(res, found(await Coupon.findByIdAndUpdate(req.valid.params.id, await couponData(req.valid.body), { returnDocument: 'after', runValidators: true }), 'Coupon'), 'Coupon saved');
export async function deleteCoupon(req, res) {
  found(await Coupon.findByIdAndDelete(req.valid.params.id), 'Coupon');
  ok(res, null, 'Coupon deleted');
}

/* reviews */
export async function listReviews(req, res) {
  const { status, reported } = req.valid.query;
  const { items, meta } = await paginate(Review, { ...(status && { status }), ...(reported && { 'reports.0': { $exists: true } }) }, { ...req.valid.query, populate: [{ path: 'product', select: 'name slug images' }, { path: 'user', select: 'name email' }] });
  ok(res, items, 'OK', meta);
}
export async function setReviewStatus(req, res) {
  const r = found(await Review.findByIdAndUpdate(req.valid.params.id, { status: req.valid.body.status, reports: [] }, { returnDocument: 'after' }), 'Review');
  await refreshRating(r.product);
  ok(res, r, `Review ${r.status}`);
}
export async function deleteReview(req, res) {
  const r = found(await Review.findByIdAndDelete(req.valid.params.id), 'Review');
  r.images.forEach(removeImage);
  await refreshRating(r.product);
  ok(res, null, 'Review deleted');
}
