import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { created, fail, found, ok, paginate } from '../utils/http.js';
import { sameId } from '../utils/helpers.js';
import { allowedActions, cancelInSession, inTransaction, placeOrder, refundableFor } from '../services/orderService.js';
import { checkRefund, refundIfPaid, startPayment, verifyPayment } from '../services/paymentService.js';
import { validChecksum } from '../services/paytmClient.js';
import { streamInvoice } from '../services/invoiceService.js';
import { getSettings } from '../services/settingsService.js';
import { notifyAdmins, notifyOrder } from '../services/notificationService.js';

const mine = async (req) => found(await Order.findOne({ orderNumber: req.valid.params.number, user: req.user._id }), 'Order');
const view = async (o) => {
  const s = await getSettings();
  const { idempotencyKey, stockHeld, __v, ...rest } = o.toObject ? o.toObject() : o;
  return { ...rest, actions: allowedActions(o, s.shipping.returnWindowDays) };
};

export async function createOrder(req, res) {
  if (!req.user.emailVerified) fail(403, 'Please confirm your email address before placing an order', 'EMAIL_NOT_VERIFIED');
  const { items, ...rest } = req.valid.body;
  const order = await placeOrder({ ...rest, items, fromCart: !items, user: req.user });
  created(res, { orderNumber: order.orderNumber, paymentMethod: order.paymentMethod, total: order.amounts.total }, 'Order placed');
}
export async function listOrders(req, res) {
  const { items, meta } = await paginate(Order, { user: req.user._id }, { ...req.valid.query, select: 'orderNumber items status paymentStatus paymentMethod amounts.total createdAt estimatedDelivery deliveredAt' });
  ok(res, items, 'OK', meta);
}
export async function getOrder(req, res) {
  const o = await mine(req);
  const [replacement, original] = await Promise.all([o.replacementOrder && Order.findById(o.replacementOrder).select('orderNumber'), o.replacementOf && Order.findById(o.replacementOf).select('orderNumber')]);
  ok(res, { ...(await view(o)), replacementNumber: replacement?.orderNumber, originalNumber: original?.orderNumber });
}
export async function cancelOrder(req, res) {
  const { reason } = req.valid.body;
  // A payment may have just gone through, so settle that before cancelling.
  const o = await mine(req);
  for (const p of await Payment.find({ order: o._id, method: 'PAYTM', status: { $in: ['Created', 'Pending'] } })) {
    const state = await verifyPayment(p._id, 'cancel').catch(() => fail(503, 'We could not check your payment. Please try again shortly.'));
    if (state.status === 'Pending') fail(409, 'Your payment is still being processed. Please try again in a few minutes.');
  }
  const { order, requested } = await inTransaction(async (session) => {
    const fresh = await Order.findById(o._id).session(session);
    const can = allowedActions(fresh, 0);
    if (can.cancel) {
      await cancelInSession(fresh, { note: `Cancelled by customer: ${reason}`, by: 'Customer', session, userId: req.user._id });
      return { order: fresh };
    }
    if (!can.requestCancel) fail(409, 'This order can no longer be cancelled');
    fresh.cancellation = { state: 'Requested', reason, requestedAt: new Date() };
    fresh.timeline.push({ status: fresh.status, note: 'Cancellation requested', by: 'Customer' });
    await fresh.save({ session });
    return { order: fresh, requested: true };
  });
  if (requested) {
    notifyAdmins({ permission: 'orders.manage', type: 'order', title: `Cancellation requested: ${order.orderNumber}`, message: reason, link: `/orders/${order.orderNumber}` });
  } else {
    notifyOrder(order, 'status');
    await refundIfPaid(order, 'Order cancelled by customer', 'customer');
  }
  ok(res, await view(await Order.findById(order._id)), requested ? 'We received your cancellation request' : 'Order cancelled');
}
export async function requestReturn(req, res) {
  const { kind, reason, items } = req.valid.body;
  const s = await getSettings();
  const o = await mine(req);
  if (!allowedActions(o, s.shipping.returnWindowDays).return) fail(409, 'This order is not eligible for a return');
  if (new Set(items.map((i) => i.itemId)).size !== items.length) fail(400, 'Each item can be listed once');
  for (const i of items) {
    const line = o.items.find((x) => sameId(x._id, i.itemId));
    if (!line || i.quantity > line.quantity) fail(400, 'Choose items from this order');
  }
  o.returnRequest = { kind, reason, items, state: 'Requested', requestedAt: new Date(), refundAmount: kind === 'Return' ? refundableFor(o, items) : 0 };
  o.status = 'Return Requested';
  o.timeline.push({ status: 'Return Requested', note: `${kind} requested`, by: 'Customer' });
  await o.save();
  notifyAdmins({ permission: 'returns.manage', type: 'return', title: `${kind} requested: ${o.orderNumber}`, message: reason, link: `/orders/${o.orderNumber}` });
  ok(res, await view(o), `${kind} request sent`);
}
export async function invoice(req, res) {
  const o = await mine(req);
  if (!allowedActions(o, 0).invoice) fail(409, 'An invoice is available once the order is confirmed');
  await streamInvoice(o, res);
}

/* payments */
export async function paytmStart(req, res) {
  const order = found(await Order.findOne({ orderNumber: req.valid.body.orderNumber, user: req.user._id, paymentMethod: 'PAYTM' }), 'Order');
  ok(res, await startPayment(order, req.user), 'Continue to Paytm');
}
/** Asks Paytm for the current state. The browser only ever reads the answer. */
export async function paymentStatus(req, res) {
  const order = await mine(req);
  const latest = await Payment.findOne({ order: order._id }).sort({ createdAt: -1 });
  let checked = true;
  if (latest && ['Created', 'Pending'].includes(latest.status)) {
    await verifyPayment(latest._id, 'status-page').catch((err) => { checked = false; logger.warn({ err: err.message }, 'Status check failed'); });
  }
  const [o, p] = await Promise.all([Order.findById(order._id), Payment.findOne({ order: order._id }).sort({ createdAt: -1 })]);
  ok(res, { orderNumber: o.orderNumber, orderStatus: o.status, paymentStatus: o.paymentStatus, attempt: p?.status, message: p?.gatewayMessage, checked, canRetry: allowedActions(o, 0).pay });
}
export async function paymentHistory(req, res) {
  const { items, meta } = await paginate(Payment, { user: req.user._id }, { ...req.valid.query, select: '-events -gatewayCode', populate: { path: 'order', select: 'orderNumber' } });
  ok(res, items, 'OK', meta);
}

const attemptFor = async (body) => {
  const gatewayOrderId = body?.ORDERID;
  return typeof gatewayOrderId === 'string' ? Payment.findOne({ gatewayOrderId }) : null;
};
/** The shopper's browser arrives here from Paytm. Its contents are never trusted for the result. */
export async function paytmCallback(req, res) {
  const payment = await attemptFor(req.body);
  if (!payment) return res.redirect(303, `${env.CLIENT_URL}/account/orders`);
  const order = await Order.findById(payment.order).select('orderNumber');
  if (validChecksum(payment.environment, req.body)) {
    await verifyPayment(payment._id, 'callback').catch((err) => logger.warn({ err: err.message }, 'Callback verification will be retried'));
  } else {
    logger.warn({ gatewayOrderId: payment.gatewayOrderId }, 'Paytm callback with an invalid checksum was ignored');
    await Payment.updateOne({ _id: payment._id }, { $push: { events: { source: 'callback', status: 'REJECTED', message: 'Invalid checksum' } } });
  }
  return res.redirect(303, `${env.CLIENT_URL}/payment/${order.orderNumber}`);
}
/** Server-to-server messages. A failure returns 5xx so that Paytm sends the message again. */
export async function paytmWebhook(req, res) {
  const refId = req.body?.body?.refId;
  if (typeof refId === 'string') {
    // Refund messages only prompt a check with Paytm; nothing in them is taken as the result.
    const p = await Payment.findOne({ 'refunds.refId': refId });
    if (p) await checkRefund(p, refId);
    return ok(res);
  }
  const payment = await attemptFor(req.body);
  if (!payment) return ok(res);
  if (!validChecksum(payment.environment, req.body)) fail(400, 'Invalid checksum', 'BAD_CHECKSUM');
  await verifyPayment(payment._id, 'webhook');
  return ok(res);
}
