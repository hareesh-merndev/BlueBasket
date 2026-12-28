import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import { logger } from '../config/logger.js';
import { AppError, fail, found } from '../utils/http.js';
import { datedCode, round2, sum } from '../utils/helpers.js';
import * as paytm from './paytmClient.js';
import { getSettings } from './settingsService.js';
import { notifyAdmins, notifyLowStock, notifyOrder } from './notificationService.js';
import { addEvent, announceConfirmed, cancelInSession, holdStock, inTransaction } from './orderService.js';

const OPEN = ['Created', 'Pending'];

/* ------------------------------------------------------------------ starting a payment */

export async function startPayment(order, user) {
  const settings = await getSettings();
  const environment = settings.payment.environment;

  // Settle earlier attempts first, so one order can never be paid twice by retrying.
  for (const p of await Payment.find({ order: order._id, method: 'PAYTM', status: { $in: OPEN } }).select('+txnToken')) {
    const state = await verifyPayment(p._id, 'retry');
    if (state.status === 'Success') fail(409, 'This order is already paid', 'ALREADY_PAID');
    if (state.status === 'Pending') fail(409, 'Your last payment is still being processed. Please wait a few minutes.', 'PAYMENT_PENDING');
    if (state.status === 'Created' && p.txnToken && p.tokenExpiresAt > new Date()) return redirectFor(p, p.txnToken);
  }
  const fresh = found(await Order.findById(order._id), 'Order');
  if (fresh.status !== 'Pending' || fresh.payBy < new Date()) fail(409, 'This order can no longer be paid. Please order again.', 'ORDER_CLOSED');

  const attempt = (await Payment.countDocuments({ order: order._id })) + 1;
  // The unique index on gatewayOrderId stops two simultaneous clicks creating the same attempt.
  const payment = await Payment.create({
    order: order._id, user: user._id, method: 'PAYTM', environment, amount: fresh.amounts.total,
    gatewayOrderId: `${fresh.orderNumber}T${attempt}`, events: [{ source: 'checkout', status: 'Created' }],
  }).catch((err) => (err.code === 11000 ? fail(409, 'A payment is already being started. Please wait a moment.') : Promise.reject(err)));
  try {
    const txnToken = await paytm.initiateTransaction({ environment, gatewayOrderId: payment.gatewayOrderId, amount: payment.amount, custId: `CUST${user._id}` });
    await Payment.updateOne({ _id: payment._id }, { txnToken, tokenExpiresAt: new Date(Date.now() + 10 * 6e4) });
    return redirectFor(payment, txnToken);
  } catch (err) {
    logger.error({ err, gatewayOrderId: payment.gatewayOrderId }, 'Could not start Paytm payment');
    await Payment.updateOne({ _id: payment._id }, { status: 'Failed', gatewayMessage: 'Payment could not be started' });
    throw new AppError(502, 'We could not reach the payment service. Please try again.', 'GATEWAY_ERROR');
  }
}
const redirectFor = (p, txnToken) => ({
  action: paytm.checkoutUrl(p.environment, p.gatewayOrderId),
  fields: { mid: paytm.midFor(p.environment), orderId: p.gatewayOrderId, txnToken },
});

/* ------------------------------------------------------------------ verifying a payment */

/**
 * The only way a Paytm order becomes paid: ask Paytm's Transaction Status API from the server,
 * match merchant, order id and amount, then record it once.
 */
export async function verifyPayment(paymentId, source) {
  const payment = found(await Payment.findById(paymentId), 'Payment');
  if (payment.method !== 'PAYTM' || payment.status === 'Success') return payment;
  const body = await paytm.transactionStatus(payment.environment, payment.gatewayOrderId);
  return recordResult(payment, body, source);
}

async function recordResult(payment, body, source) {
  const result = body.resultInfo?.resultStatus;
  const code = String(body.resultInfo?.resultCode || '');
  const message = body.resultInfo?.resultMsg || '';
  const event = { source, status: result, message, at: new Date() };

  if (result === 'TXN_SUCCESS') {
    const matches = body.mid === paytm.midFor(payment.environment) && body.orderId === payment.gatewayOrderId
      && Math.abs(Number(body.txnAmount) - payment.amount) < 0.005 && body.txnId;
    if (!matches) {
      await Payment.updateOne({ _id: payment._id }, { $push: { events: { ...event, status: 'MISMATCH', message: 'Merchant, order or amount did not match' } } });
      logger.error({ gatewayOrderId: payment.gatewayOrderId, paid: body.txnAmount }, 'Paytm details do not match the order');
      notifyAdmins({ permission: 'orders.manage', type: 'payment', title: `Payment needs review: ${payment.gatewayOrderId}`, message: 'The amount or identifiers from Paytm do not match the order.', link: '/payments' });
      return Payment.findById(payment._id);
    }
    return recordSuccess(payment, body, event);
  }

  // NO_RECORD_FOUND means the customer has not submitted a payment yet, so the attempt stays open.
  if (!['TXN_FAILURE', 'PENDING'].includes(result)) return payment;
  const status = result === 'PENDING' ? 'Pending' : code === '141' || /cancel/i.test(message) ? 'Cancelled' : 'Failed';
  if (status === payment.status) return payment;
  const updated = await Payment.findOneAndUpdate(
    { _id: payment._id, status: { $in: OPEN } },
    { status, gatewayCode: code, gatewayMessage: message, $push: { events: event } },
    { returnDocument: 'after' },
  );
  if (updated && status !== 'Pending') {
    const order = await Order.findOneAndUpdate({ _id: payment.order, status: 'Pending', paymentStatus: 'Pending' }, { paymentStatus: 'Failed' }, { returnDocument: 'after' });
    if (order) notifyOrder(order, 'paymentFailed');
  }
  return updated || Payment.findById(payment._id);
}

async function recordSuccess(payment, body, event) {
  let low = [];
  const out = await inTransaction(async (session) => {
    const claimed = await Payment.findOneAndUpdate(
      { _id: payment._id, status: { $ne: 'Success' } }, // callback, webhook and polling can race; only one wins
      {
        status: 'Success', txnId: body.txnId, bankTxnId: body.bankTxnId, paymentMode: body.paymentMode, paidAt: new Date(),
        gatewayCode: body.resultInfo.resultCode, gatewayMessage: body.resultInfo.resultMsg, $push: { events: event },
      },
      { returnDocument: 'after', session },
    );
    if (!claimed) return { outcome: 'already' };
    const order = found(await Order.findById(payment.order).session(session), 'Order');
    if (order.status === 'Pending') {
      order.paymentStatus = 'Paid';
      addEvent(order, 'Confirmed', 'Payment verified');
      await order.save({ session });
      return { outcome: 'confirmed', order };
    }
    return { outcome: 'unexpected', order };
  });

  if (out.outcome === 'confirmed') {
    announceConfirmed(out.order);
    notifyOrder(out.order, 'paid');
  }
  if (out.outcome === 'unexpected') {
    // Paid after the order was cancelled, or paid twice. Revive it if stock allows, otherwise refund.
    const revived = out.order.status === 'Cancelled' && out.order.paymentStatus !== 'Paid' && (await reviveOrder(out.order._id).catch((e) => {
      if (e instanceof AppError) return null;
      throw e;
    }));
    if (revived) {
      low = revived.low;
      announceConfirmed(revived.order);
      notifyOrder(revived.order, 'paid');
    } else {
      await requestRefund({ orderId: out.order._id, paymentId: payment._id, amount: payment.amount, reason: 'Payment received for an order that was already closed or paid' });
    }
  }
  notifyLowStock(low);
  return Payment.findById(payment._id);
}

const reviveOrder = (orderId) => inTransaction(async (session) => {
  const order = await Order.findById(orderId).session(session);
  // Only an order closed for non-payment comes back; one the customer cancelled stays cancelled.
  if (order.timeline.at(-1)?.note !== EXPIRED_NOTE) return null;
  const low = await holdStock(order, 'order', session);
  order.paymentStatus = 'Paid';
  addEvent(order, 'Confirmed', 'Late payment verified');
  await order.save({ session });
  return { order, low };
});

/* ------------------------------------------------------------------ refunds */

/** Records the refund first, then sends it, so a crash in between can be resumed with the same reference. */
export async function requestRefund({ orderId, paymentId, amount, reason, reference, by }) {
  const refId = datedCode('RF');
  const payment = await inTransaction(async (session) => {
    const p = found(await Payment.findOne({ ...(paymentId ? { _id: paymentId } : { order: orderId }), status: 'Success' }).session(session), 'Completed payment');
    const open = sum(p.refunds.filter((r) => r.status !== 'Failed'), (r) => r.amount);
    if (!(amount > 0) || round2(open + amount) > p.amount + 0.001) fail(400, `At most ${round2(p.amount - open)} can still be refunded`);
    if (p.method === 'COD' && !reference) fail(400, 'Enter the bank or UPI reference of the refund you sent');
    p.refunds.push({ refId, amount, reason, reference, status: 'Pending' });
    p.events.push({ source: by || 'system', status: 'Refund requested', message: `${amount}` });
    await p.save({ session });
    await Order.updateOne({ _id: p.order }, { paymentStatus: 'Refund Pending' }, { session });
    return p;
  });
  if (payment.method === 'COD') await finishRefund(payment._id, refId, 'Success', 'Recorded by staff');
  else await submitRefund(payment, refId);
  return Payment.findById(payment._id);
}

async function submitRefund(payment, refId) {
  const r = payment.refunds.find((x) => x.refId === refId);
  try {
    const body = await paytm.applyRefund(payment.environment, { gatewayOrderId: payment.gatewayOrderId, txnId: payment.txnId, refId, amount: r.amount });
    await Payment.updateOne({ _id: payment._id, 'refunds.refId': refId }, { 'refunds.$.submitted': true });
    await applyRefundResult(payment, refId, body);
  } catch (err) {
    logger.error({ err, refId }, 'Refund request failed; it will be retried');
  }
}
async function applyRefundResult(payment, refId, body) {
  const s = body.resultInfo?.resultStatus;
  if (s === 'TXN_SUCCESS') await finishRefund(payment._id, refId, 'Success', body.resultInfo.resultMsg);
  else if (s === 'TXN_FAILURE') await finishRefund(payment._id, refId, 'Failed', body.resultInfo.resultMsg);
}

export async function checkRefund(payment, refId) {
  const r = payment.refunds.find((x) => x.refId === refId);
  if (!r || r.status !== 'Pending' || payment.method !== 'PAYTM') return;
  if (!r.submitted) return submitRefund(payment, refId); // Paytm rejects a repeated refId, so this is safe
  await applyRefundResult(payment, refId, await paytm.refundStatus(payment.environment, { gatewayOrderId: payment.gatewayOrderId, refId }));
}

async function finishRefund(paymentId, refId, status, message) {
  const order = await inTransaction(async (session) => {
    const p = await Payment.findOneAndUpdate(
      { _id: paymentId, refunds: { $elemMatch: { refId, status: 'Pending' } } },
      { 'refunds.$.status': status, 'refunds.$.message': message, 'refunds.$.completedAt': new Date() },
      { returnDocument: 'after', session },
    );
    if (!p) return null;
    const o = await Order.findById(p.order).session(session);
    const payments = await Payment.find({ order: o._id, status: 'Success' }).session(session);
    const refunded = sum(payments.flatMap((x) => x.refunds.filter((r) => r.status === 'Success')), (r) => r.amount);
    const paid = sum(payments, (x) => x.amount);
    const waiting = payments.some((x) => x.refunds.some((r) => r.status === 'Pending'));
    const extra = Math.max(0, paid - o.amounts.total); // a duplicate payment, refunded in full
    o.refundedAmount = Math.max(0, round2(refunded - extra));
    o.paymentStatus = waiting || status === 'Failed' ? 'Refund Pending' : o.refundedAmount <= 0 ? 'Paid' : o.refundedAmount >= o.amounts.total ? 'Refunded' : 'Partially Refunded';
    if (status === 'Success' && o.status === 'Returned') {
      addEvent(o, 'Refunded', 'Refund completed');
      o.returnRequest.state = 'Completed';
    }
    await o.save({ session });
    return o;
  });
  if (!order) return;
  if (status === 'Success') notifyOrder(order, 'refund', { message: 'Your refund is complete. Banks can take a few days to show it.' });
  else notifyAdmins({ permission: 'returns.manage', type: 'payment', title: `Refund failed for ${order.orderNumber}`, message, link: `/orders/${order.orderNumber}` });
}

/** Starts the refund for a cancelled paid order, or leaves it for staff when automatic refunds are off. */
export async function refundIfPaid(order, reason, by) {
  if (order.paymentStatus !== 'Paid' || order.paymentMethod !== 'PAYTM') return;
  const s = await getSettings();
  if (!s.payment.autoRefund) { await Order.updateOne({ _id: order._id }, { paymentStatus: 'Refund Pending' }); return; }
  await requestRefund({ orderId: order._id, amount: round2(order.amounts.total - order.refundedAmount), reason, by });
}

/* ------------------------------------------------------------------ background work */

const EXPIRED_NOTE = 'Payment was not completed in time';

/** Closes unpaid orders after checking with Paytm, and follows up open payments and refunds. */
export async function reconcile() {
  for (const p of await Payment.find({ method: 'PAYTM', status: { $in: OPEN }, createdAt: { $gt: new Date(Date.now() - 7 * 864e5) } }).limit(100)) {
    await verifyPayment(p._id, 'reconcile').catch((err) => logger.warn({ err: err.message, id: p.gatewayOrderId }, 'Payment check failed'));
  }
  for (const o of await Order.find({ status: 'Pending', payBy: { $lt: new Date() } }).limit(100)) {
    if (await Payment.exists({ order: o._id, status: 'Pending' })) continue; // the bank is still deciding
    const closed = await inTransaction(async (session) => {
      const order = await Order.findOne({ _id: o._id, status: 'Pending' }).session(session);
      if (!order) return null;
      await cancelInSession(order, { note: EXPIRED_NOTE, reason: 'payment-expired', by: 'System', session });
      return order;
    }).catch((err) => { logger.warn({ err }, 'Could not close unpaid order'); return null; });
    if (closed) notifyOrder(closed, 'expired');
  }
  for (const p of await Payment.find({ method: 'PAYTM', 'refunds.status': 'Pending' }).limit(100)) {
    for (const r of p.refunds.filter((x) => x.status === 'Pending')) {
      await checkRefund(p, r.refId).catch((err) => logger.warn({ err: err.message, refId: r.refId }, 'Refund check failed'));
    }
  }
}
