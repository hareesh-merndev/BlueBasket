import mongoose from 'mongoose';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import Product from '../models/Product.js';
import Coupon from '../models/Coupon.js';
import Cart from '../models/Cart.js';
import Address from '../models/Address.js';
import { fail, found } from '../utils/http.js';
import { addDays, datedCode, round2, sameId, sum } from '../utils/helpers.js';
import { quote } from './pricingService.js';
import { changeStock } from './stockService.js';
import { getSettings } from './settingsService.js';
import { notifyAdmins, notifyLowStock, notifyOrder } from './notificationService.js';

export const inTransaction = async (fn) => {
  let out;
  await mongoose.connection.transaction(async (session) => { out = await fn(session); });
  return out;
};

export const addEvent = (order, status, note, by = 'System') => {
  order.status = status;
  order.timeline.push({ status, note, by, at: new Date() });
};

/** Takes stock for every line, or throws so the whole transaction rolls back. */
export async function holdStock(order, reason, session) {
  const low = [];
  for (const i of order.items) {
    const r = await changeStock({ productId: i.product, variantId: i.variantId, delta: -i.quantity, reason, order: order._id, session });
    if (!r) fail(409, `${i.name} is no longer available in the quantity you chose`, 'OUT_OF_STOCK');
    if (r.low) low.push(r.low);
    await Product.updateOne({ _id: i.product }, { $inc: { soldCount: i.quantity } }, { session });
  }
  order.stockHeld = true;
  return low;
}

export async function returnStock(order, reason, session, by) {
  if (!order.stockHeld) return;
  for (const i of order.items) {
    // A product or variant deleted since the order simply has nothing to restock.
    await changeStock({ productId: i.product, variantId: i.variantId, delta: i.quantity, reason, order: order._id, by, session });
    await Product.updateOne({ _id: i.product, soldCount: { $gte: i.quantity } }, { $inc: { soldCount: -i.quantity } }, { session });
  }
  order.stockHeld = false;
}

export async function placeOrder({ user, items, fromCart, addressId, paymentMethod, couponCode, expectedTotal, idempotencyKey }) {
  const existing = await Order.findOne({ user: user._id, idempotencyKey });
  if (existing) return existing;
  const s = await getSettings();
  let low = [];
  let order;
  try {
    order = await inTransaction(async (session) => {
      const address = found(await Address.findOne({ _id: addressId, user: user._id }).session(session), 'Delivery address');
      let lines = items;
      if (fromCart) {
        const cart = await Cart.findOne({ user: user._id }).session(session);
        lines = cart?.items || [];
      }
      if (!lines?.length) fail(400, 'Your cart is empty', 'EMPTY_CART');

      const q = await quote({ items: lines, couponCode, userId: user._id, paymentMethod, pincode: address.pincode, session });
      const issue = q.items.find((l) => l.issue);
      if (issue) fail(409, `${issue.name}: ${issue.issue}`, 'OUT_OF_STOCK');
      if (q.couponError) fail(400, q.couponError, 'COUPON_INVALID');
      if (!q.delivery.available) fail(400, `We do not deliver to ${address.pincode} yet`, 'NOT_SERVICEABLE');
      if (paymentMethod === 'COD' && !q.paymentMethods.cod) fail(400, 'Cash on Delivery is not available for this order');
      if (paymentMethod === 'PAYTM' && !q.paymentMethods.paytm) fail(400, 'Online payment is not available right now');
      if (Math.abs(q.amounts.total - expectedTotal) > 0.009) {
        fail(409, 'Prices changed while you were checking out. Please review the new total.', 'PRICE_CHANGED', { total: q.amounts.total });
      }
      if (paymentMethod === 'PAYTM' && q.amounts.total < 1) fail(400, 'This total is too small to pay online');

      const cod = paymentMethod === 'COD';
      const { fullName, phone, line1, line2, landmark, city, state, pincode } = address;
      const doc = new Order({
        orderNumber: datedCode('OD'), user: user._id, items: q.items,
        address: { fullName, phone, line1, line2, landmark, city, state, pincode },
        amounts: q.amounts, taxInclusive: q.taxInclusive, coupon: q.coupon || undefined, paymentMethod, idempotencyKey,
        estimatedDelivery: addDays(new Date(), q.delivery.maxDays),
        payBy: cod ? undefined : new Date(Date.now() + s.payment.payWindowMinutes * 6e4),
      });
      addEvent(doc, 'Pending', cod ? 'Order placed' : 'Order placed, waiting for payment', 'Customer');
      if (cod) addEvent(doc, 'Confirmed', 'Cash on Delivery order confirmed');

      low = await holdStock(doc, 'order', session);
      if (q.coupon) {
        const used = await Coupon.updateOne(
          { _id: q.coupon.id, $or: [{ usageLimit: 0 }, { $expr: { $lt: ['$usedCount', '$usageLimit'] } }] },
          { $inc: { usedCount: 1 } }, { session },
        );
        if (!used.modifiedCount) fail(400, 'This coupon has been fully used', 'COUPON_INVALID');
      }
      await doc.save({ session });
      if (cod) await Payment.create([{ order: doc._id, user: user._id, method: 'COD', amount: q.amounts.total, status: 'Pending', events: [{ source: 'checkout', status: 'Pending', message: 'To be collected on delivery' }] }], { session });
      // Writing the cart also serialises two checkouts by the same customer.
      await Cart.updateOne({ user: user._id }, fromCart ? { items: [], couponCode: '' } : { $set: { updatedAt: new Date() } }, { session });
      return doc;
    });
  } catch (err) {
    if (err.code === 11000 && err.keyPattern?.idempotencyKey) return found(await Order.findOne({ user: user._id, idempotencyKey }));
    throw err;
  }
  notifyLowStock(low);
  if (paymentMethod === 'COD') announceConfirmed(order);
  return order;
}

export function announceConfirmed(order) {
  notifyOrder(order, 'placed');
  notifyAdmins({ permission: 'orders.manage', type: 'order', title: `New order ${order.orderNumber}`, message: `${order.items.length} item(s), ${order.paymentMethod}`, link: `/orders/${order.orderNumber}` });
}

/** Cancels inside a transaction: restores stock and the coupon use. Refunds are started by the caller. */
export async function cancelInSession(order, { note, by, reason = 'cancellation', session, userId }) {
  await returnStock(order, reason, session, userId);
  if (order.coupon?.id) await Coupon.updateOne({ _id: order.coupon.id, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } }, { session });
  addEvent(order, 'Cancelled', note, by);
  if (order.paymentMethod === 'COD') {
    order.paymentStatus = 'Not Required';
    await Payment.updateMany({ order: order._id, method: 'COD', status: 'Pending' }, { status: 'Cancelled' }, { session });
  }
  await order.save({ session });
}

// Which status changes staff may make by hand. Cancel, return and refund have their own actions.
export const NEXT = {
  Confirmed: ['Processing', 'Packed'],
  Processing: ['Packed'],
  Packed: ['Shipped'],
  Shipped: ['Out for Delivery', 'Delivered'],
  'Out for Delivery': ['Delivered'],
};

export async function advanceOrder(orderNumber, { status, note, courier, trackingNumber, trackingUrl }, admin) {
  const s = await getSettings();
  const order = await inTransaction(async (session) => {
    const o = found(await Order.findOne({ orderNumber }).session(session), 'Order');
    if (!NEXT[o.status]?.includes(status)) fail(409, `An order that is ${o.status} cannot be moved to ${status}`);
    if (o.cancellation.state === 'Requested') fail(409, 'Decide on the cancellation request first');
    if (status === 'Shipped') {
      o.shipment = { courier: courier || o.shipment?.courier || s.shipping.providerName, trackingNumber: trackingNumber || o.shipment?.trackingNumber };
      if (!o.shipment.trackingNumber) fail(400, 'Add a tracking number before marking the order as shipped');
      o.shipment.trackingUrl = trackingUrl || trackingLink(s, o.shipment.trackingNumber);
    }
    addEvent(o, status, note, admin.name);
    if (status === 'Delivered') {
      o.deliveredAt = new Date();
      if (o.paymentMethod === 'COD') {
        o.paymentStatus = 'Paid';
        await Payment.updateOne({ order: o._id, method: 'COD' }, { status: 'Success', paidAt: new Date(), $push: { events: { source: 'delivery', status: 'Success', message: `Cash collected, recorded by ${admin.name}` } } }, { session });
      }
    }
    await o.save({ session });
    return o;
  });
  notifyOrder(order, 'status', { message: note });
  return order;
}
export const trackingLink = (s, n) => (s.shipping.trackingUrlTemplate ? s.shipping.trackingUrlTemplate.replace('{tracking}', encodeURIComponent(n)) : undefined);

/** Customer rules, also sent to the browser so buttons match what the server allows. */
export function allowedActions(o, returnWindowDays) {
  const inWindow = o.deliveredAt && addDays(o.deliveredAt, returnWindowDays) > new Date();
  return {
    cancel: ['Pending', 'Confirmed'].includes(o.status),
    requestCancel: ['Processing', 'Packed'].includes(o.status) && !o.cancellation?.state,
    return: o.status === 'Delivered' && inWindow && !o.returnRequest?.state,
    pay: o.status === 'Pending' && o.paymentMethod === 'PAYTM' && o.paymentStatus !== 'Paid' && new Date(o.payBy) > new Date(),
    invoice: !['Pending', 'Cancelled'].includes(o.status) && o.paymentMethod !== 'NONE',
  };
}

export function refundableFor(order, items) {
  return round2(sum(items, ({ itemId, quantity }) => {
    const line = order.items.find((i) => sameId(i._id, itemId));
    return (line.lineTotal / line.quantity) * quantity;
  }));
}
