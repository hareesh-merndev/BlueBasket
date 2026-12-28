import Product from '../models/Product.js';
import Coupon from '../models/Coupon.js';
import Order from '../models/Order.js';
import { AppError, fail } from '../utils/http.js';
import { round2, sameId, sum } from '../utils/helpers.js';
import { getSettings, paytmReady } from './settingsService.js';

export const flashActive = (p, now = new Date()) =>
  Boolean(p.flashDeal?.price && p.flashDeal.startsAt <= now && p.flashDeal.endsAt > now);

/** The price a customer pays for a product or variant right now. */
export function priceOf(p, v) {
  const price = v?.price ?? p.price;
  const mrp = Math.max(v?.mrp ?? p.mrp, price);
  return { price: flashActive(p) ? Math.min(price, p.flashDeal.price) : price, mrp };
}

export function deliveryFor(s, pincode) {
  const { serviceMode, pincodes, estimateMinDays, estimateMaxDays } = s.shipping;
  const available = serviceMode === 'all' || pincodes.some((p) => pincode.startsWith(p));
  return { available, minDays: estimateMinDays, maxDays: estimateMaxDays };
}

async function resolveCoupon(code, lines, userId, session) {
  const c = await Coupon.findOne({ code: code.toUpperCase() }).session(session);
  const now = new Date();
  const bad = (m) => fail(400, m, 'COUPON_INVALID');
  if (!c || !c.active || c.startsAt > now) bad('This coupon code is not valid');
  if (c.expiresAt <= now) bad('This coupon has expired');
  if (c.usageLimit && c.usedCount >= c.usageLimit) bad('This coupon has been fully used');
  if (c.users.length && !c.users.some((u) => sameId(u, userId))) bad('This coupon is not available for your account');
  if (c.perUserLimit && userId) {
    const used = await Order.countDocuments({ user: userId, 'coupon.id': c._id, status: { $ne: 'Cancelled' } }).session(session);
    if (used >= c.perUserLimit) bad('You have already used this coupon');
  }
  const eligible = c.categories.length
    ? lines.filter((l) => l.categoryPath.some((x) => c.categories.some((y) => sameId(x, y))))
    : lines;
  if (!eligible.length) bad('This coupon does not apply to the items in your cart');
  const base = sum(eligible, (l) => l.price * l.quantity);
  if (base < c.minOrder) bad(`Add eligible items worth ${round2(c.minOrder - base)} more to use this coupon`);
  let discount = c.type === 'percent' ? (base * Math.min(c.value, 100)) / 100 : c.value;
  if (c.maxDiscount) discount = Math.min(discount, c.maxDiscount);
  return { coupon: c, eligible, base, discount: round2(Math.min(discount, base)) };
}

/**
 * Prices a basket entirely from the database. Nothing the browser says about price is used.
 * `items`: [{ product, variantId, quantity }]
 */
export async function quote({ items, couponCode, userId, paymentMethod, pincode, session = null }) {
  const s = await getSettings();
  const products = await Product.find({ _id: { $in: items.map((i) => i.product) } }).session(session).lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));

  const all = items.map((i) => {
    const p = byId.get(String(i.product));
    const v = p && i.variantId ? p.variants.find((x) => sameId(x._id, i.variantId)) : null;
    const base = { itemId: i._id, product: i.product, variantId: i.variantId || null, quantity: i.quantity };
    if (!p || !p.active || (i.variantId && !v) || (!i.variantId && p.variants.length)) {
      return { ...base, name: p?.name || 'Product', slug: p?.slug, image: p?.images[0]?.url, issue: 'This item is no longer available', stock: 0 };
    }
    const stock = v ? v.stock : p.stock;
    const cls = s.tax.classes.find((c) => c.name === p.taxClass);
    return {
      ...base, ...priceOf(p, v), name: p.name, slug: p.slug, brand: p.brand, sku: v?.sku || p.sku, color: v?.color, size: v?.size,
      image: p.images[0]?.url, category: p.category, categoryPath: p.categoryPath, stock,
      taxRate: s.tax.enabled ? (cls?.rate ?? s.tax.defaultRate) : 0,
      issue: stock <= 0 ? 'Out of stock' : stock < i.quantity ? `Only ${stock} left in stock` : null,
    };
  });
  const lines = all.filter((l) => l.price !== undefined && l.stock > 0);

  let applied = null;
  let couponError = null;
  if (couponCode && lines.length) {
    try {
      applied = await resolveCoupon(couponCode, lines, userId, session);
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      couponError = err.message;
    }
  }

  // Spread the discount over eligible lines so tax and partial refunds stay correct per item.
  let left = applied?.discount || 0;
  for (const l of lines) {
    const gross = round2(l.price * l.quantity);
    const idx = applied ? applied.eligible.indexOf(l) : -1;
    l.discount = 0;
    if (idx >= 0) {
      l.discount = idx === applied.eligible.length - 1 ? round2(left) : round2((applied.discount * gross) / applied.base);
      left = round2(left - l.discount);
    }
    const net = round2(gross - l.discount);
    l.taxAmount = round2(s.tax.pricesIncludeTax ? (net * l.taxRate) / (100 + l.taxRate) : (net * l.taxRate) / 100);
    l.lineTotal = s.tax.pricesIncludeTax ? net : round2(net + l.taxAmount);
  }

  const mrpTotal = sum(lines, (l) => l.mrp * l.quantity);
  const subtotal = sum(lines, (l) => l.price * l.quantity);
  const discount = sum(lines, (l) => l.discount);
  const shipping = !lines.length || (s.shipping.freeAbove && subtotal - discount >= s.shipping.freeAbove) ? 0 : s.shipping.charge;
  const codFee = paymentMethod === 'COD' && lines.length ? s.payment.codFee : 0;
  const total = round2(sum(lines, (l) => l.lineTotal) + shipping + codFee);

  return {
    items: all,
    amounts: { mrpTotal, subtotal, discount, shipping, codFee, tax: sum(lines, (l) => l.taxAmount), total },
    taxInclusive: s.tax.pricesIncludeTax,
    coupon: applied ? { id: applied.coupon._id, code: applied.coupon.code, discount: applied.discount } : null,
    couponError,
    delivery: pincode ? deliveryFor(s, pincode) : null,
    paymentMethods: {
      paytm: s.payment.paytmEnabled && paytmReady(s),
      cod: s.payment.codEnabled && (!s.payment.codMaxAmount || total <= s.payment.codMaxAmount),
    },
  };
}
