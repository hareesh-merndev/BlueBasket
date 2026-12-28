import Cart from '../models/Cart.js';
import Wishlist from '../models/Wishlist.js';
import Product from '../models/Product.js';
import Coupon from '../models/Coupon.js';
import { created, fail, found, ok } from '../utils/http.js';
import { sameId } from '../utils/helpers.js';
import { priceOf, quote } from '../services/pricingService.js';
import { card } from './catalogueController.js';

const MAX = 10;
const cartOf = async (user) => (await Cart.findOne({ user })) || Cart.findOneAndUpdate({ user }, {}, { upsert: true, returnDocument: 'after' });

async function send(res, cart, message) {
  const q = await quote({ items: cart.items, couponCode: cart.couponCode, userId: cart.user });
  ok(res, { ...q, couponCode: cart.couponCode }, message);
}

/** Checks the product and stock, then adds to the cart in memory. Returns the quantity finally held. */
async function put(cart, { product, variantId, quantity }, { strict = true } = {}) {
  const p = await Product.findOne({ _id: product, active: true }).lean();
  const v = p && variantId ? p.variants.find((x) => sameId(x._id, variantId)) : null;
  if (!p || (variantId && !v)) return strict ? fail(404, 'This product is no longer available') : 0;
  if (!variantId && p.variants.length) return strict ? fail(400, 'Choose a colour or size first', 'CHOOSE_VARIANT') : 0;
  const stock = v ? v.stock : p.stock;
  const line = cart.items.find((i) => sameId(i.product, product) && sameId(i.variantId, variantId));
  const wanted = (line?.quantity || 0) + quantity;
  const cap = Math.min(MAX, stock);
  if (strict && stock < 1) fail(409, 'This item is out of stock', 'OUT_OF_STOCK');
  if (strict && wanted > cap) fail(409, stock < MAX ? `Only ${stock} in stock` : `You can buy up to ${MAX} of each item`, 'OUT_OF_STOCK');
  const next = Math.min(wanted, cap);
  if (next < 1) return 0;
  if (line) line.quantity = next;
  else {
    if (cart.items.length >= 50) return strict ? fail(400, 'Your cart is full') : 0;
    cart.items.push({ product, variantId, quantity: next });
  }
  return next;
}

export const getCart = async (req, res) => send(res, await cartOf(req.user._id));
export async function addItem(req, res) {
  const cart = await cartOf(req.user._id);
  await put(cart, req.valid.body);
  await cart.save();
  await send(res, cart, 'Added to cart');
}
export async function updateItem(req, res) {
  const cart = await cartOf(req.user._id);
  const line = found(cart.items.id(req.valid.params.id), 'Cart item');
  const p = await Product.findById(line.product).lean();
  const stock = line.variantId ? p?.variants.find((v) => sameId(v._id, line.variantId))?.stock : p?.stock;
  if (!(stock >= req.valid.body.quantity)) fail(409, `Only ${stock || 0} in stock`, 'OUT_OF_STOCK');
  line.quantity = req.valid.body.quantity;
  await cart.save();
  await send(res, cart, 'Quantity updated');
}
export async function removeItem(req, res) {
  const cart = await cartOf(req.user._id);
  cart.items.pull(req.valid.params.id);
  await cart.save();
  await send(res, cart, 'Removed from cart');
}
export async function mergeCart(req, res) {
  const cart = await cartOf(req.user._id);
  for (const item of req.valid.body.items) await put(cart, item, { strict: false });
  await cart.save();
  await send(res, cart, 'Cart updated');
}
export async function applyCoupon(req, res) {
  const cart = await cartOf(req.user._id);
  const q = await quote({ items: cart.items, couponCode: req.valid.body.code, userId: req.user._id });
  if (!q.coupon) fail(400, q.couponError || 'Add items to your cart first', 'COUPON_INVALID');
  cart.couponCode = q.coupon.code;
  await cart.save();
  await send(res, cart, `Coupon ${q.coupon.code} applied`);
}
export async function removeCoupon(req, res) {
  const cart = await cartOf(req.user._id);
  cart.couponCode = '';
  await cart.save();
  await send(res, cart, 'Coupon removed');
}
/** Prices a basket for guests and for "Buy now". Signed-in callers may leave out items to use their cart. */
export async function getQuote(req, res) {
  const { items, ...rest } = req.valid.body;
  const lines = items || (req.user ? (await cartOf(req.user._id)).items : []);
  ok(res, await quote({ ...rest, items: lines, userId: req.user?._id }));
}

export async function listCoupons(req, res) {
  const now = new Date();
  const list = await Coupon.find({ active: true, showInStore: true, startsAt: { $lte: now }, expiresAt: { $gt: now }, $or: [{ users: { $size: 0 } }, ...(req.user ? [{ users: req.user._id }] : [])] })
    .select('code description type value minOrder maxDiscount expiresAt usageLimit usedCount').sort({ expiresAt: 1 }).lean();
  ok(res, list.filter((c) => !c.usageLimit || c.usedCount < c.usageLimit).map(({ usageLimit, usedCount, ...c }) => c));
}

/* wishlist */
export async function getWishlist(req, res) {
  const w = await Wishlist.findOne({ user: req.user._id }).populate({ path: 'items.product', match: { active: true } }).lean();
  ok(res, (w?.items || []).filter((i) => i.product).reverse().map((i) => {
    const c = card(i.product);
    return { product: c, priceWhenAdded: i.priceWhenAdded, priceChange: Math.round((c.price - i.priceWhenAdded) * 100) / 100, addedAt: i.addedAt };
  }));
}
export async function addWish(req, res) {
  const p = found(await Product.findOne({ _id: req.valid.params.id, active: true }).lean(), 'Product');
  await Wishlist.updateOne({ user: req.user._id }, {}, { upsert: true });
  await Wishlist.updateOne({ user: req.user._id, 'items.product': { $ne: p._id } }, { $push: { items: { product: p._id, priceWhenAdded: priceOf(p).price } } });
  created(res, null, 'Saved to wishlist');
}
export async function removeWish(req, res) {
  await Wishlist.updateOne({ user: req.user._id }, { $pull: { items: { product: req.valid.params.id } } });
  ok(res, null, 'Removed from wishlist');
}
export async function moveToCart(req, res) {
  const cart = await cartOf(req.user._id);
  await put(cart, { product: req.valid.params.id, variantId: null, quantity: 1 });
  await cart.save();
  await Wishlist.updateOne({ user: req.user._id }, { $pull: { items: { product: req.valid.params.id } } });
  await send(res, cart, 'Moved to cart');
}
