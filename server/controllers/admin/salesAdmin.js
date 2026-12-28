import Order from '../../models/Order.js';
import Payment from '../../models/Payment.js';
import Product from '../../models/Product.js';
import User from '../../models/User.js';
import Address from '../../models/Address.js';
import SupportTicket from '../../models/SupportTicket.js';
import { escapeRegex, fail, found, ok, paginate } from '../../utils/http.js';
import { addDays, datedCode, round2, sameId, sum } from '../../utils/helpers.js';
import { addEvent, advanceOrder, cancelInSession, holdStock, inTransaction, NEXT, refundableFor, trackingLink } from '../../services/orderService.js';
import { refundIfPaid, requestRefund, verifyPayment } from '../../services/paymentService.js';
import { changeStock } from '../../services/stockService.js';
import { streamInvoice } from '../../services/invoiceService.js';
import { getSettings } from '../../services/settingsService.js';
import { notifyLowStock, notifyOrder, notifyUser } from '../../services/notificationService.js';
import { revokeSessions } from '../../services/tokenService.js';
import { sendMail } from '../../services/mailService.js';

const like = (s) => new RegExp(escapeRegex(s), 'i');

/* dashboard */
export async function dashboard(req, res) {
  const s = await getSettings();
  const { timezone } = s.general;
  const { days } = req.valid.query;
  const paid = { paymentStatus: { $in: ['Paid', 'Partially Refunded', 'Refund Pending', 'Refunded'] }, paymentMethod: { $ne: 'NONE' } };
  const net = { $subtract: ['$amounts.total', '$refundedAmount'] };
  const series = (unit, since) => Order.aggregate([
    { $match: { ...paid, createdAt: { $gte: since } } },
    { $group: { _id: { $dateToString: { date: { $dateTrunc: { date: '$createdAt', unit, timezone, ...(unit === 'week' && { startOfWeek: 'monday' }) } }, format: '%Y-%m-%d', timezone } }, revenue: { $sum: net }, orders: { $sum: 1 } } },
    { $sort: { _id: 1 } }, { $project: { _id: 0, date: '$_id', revenue: { $round: ['$revenue', 2] }, orders: 1 } },
  ]);
  const since = addDays(new Date(), -days);
  const [totals, byStatus, customers, products, lowStock, bestSellers, trend, weekly, monthly, byCategory, byMethod, recent] = await Promise.all([
    Order.aggregate([{ $match: paid }, { $group: { _id: null, revenue: { $sum: net } } }]),
    Order.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    User.countDocuments({ role: 'customer', status: { $ne: 'deleted' } }), Product.countDocuments(),
    Product.find({ $expr: { $lte: ['$stock', '$lowStockThreshold'] } }).select('name sku stock images').sort({ stock: 1 }).limit(8).lean(),
    Order.aggregate([
      { $match: { createdAt: { $gte: since }, status: { $nin: ['Pending', 'Cancelled'] }, paymentMethod: { $ne: 'NONE' } } }, { $unwind: '$items' },
      { $group: { _id: '$items.product', name: { $first: '$items.name' }, image: { $first: '$items.image' }, units: { $sum: '$items.quantity' }, sales: { $sum: '$items.lineTotal' } } }, { $sort: { units: -1 } }, { $limit: 8 },
    ]),
    series('day', since), series('week', addDays(new Date(), -84)), series('month', addDays(new Date(), -365)),
    Order.aggregate([
      { $match: { ...paid, createdAt: { $gte: since } } }, { $unwind: '$items' }, { $group: { _id: '$items.category', value: { $sum: '$items.lineTotal' } } },
      { $lookup: { from: 'categories', localField: '_id', foreignField: '_id', as: 'c' } }, { $project: { _id: 0, name: { $ifNull: [{ $first: '$c.name' }, 'Removed category'] }, value: { $round: ['$value', 2] } } }, { $sort: { value: -1 } }, { $limit: 8 },
    ]),
    Order.aggregate([{ $match: { createdAt: { $gte: since }, paymentMethod: { $ne: 'NONE' }, status: { $nin: ['Pending', 'Cancelled'] } } }, { $group: { _id: '$paymentMethod', count: { $sum: 1 }, value: { $sum: '$amounts.total' } } }, { $project: { _id: 0, name: '$_id', count: 1, value: 1 } }]),
    Order.find().select('orderNumber address.fullName amounts.total status createdAt').sort({ createdAt: -1 }).limit(6).lean(),
  ]);
  const count = (...st) => byStatus.filter((b) => st.includes(b._id)).reduce((n, b) => n + b.count, 0);
  ok(res, {
    totals: {
      revenue: round2(totals[0]?.revenue || 0), orders: byStatus.reduce((n, b) => n + b.count, 0), customers, products, pending: count('Pending', 'Confirmed', 'Processing', 'Packed'), delivered: count('Delivered'), cancelled: count('Cancelled'),
      lowStock: await Product.countDocuments({ $expr: { $lte: ['$stock', '$lowStockThreshold'] } }),
    },
    lowStock, bestSellers, trend, weekly, monthly, byCategory, byMethod, recent,
  });
}

/* orders */
export async function listOrders(req, res) {
  const { search, status, paymentStatus, paymentMethod, queue, from, to } = req.valid.query;
  const filter = {
    ...(status && { status }), ...(paymentStatus && { paymentStatus }), ...(paymentMethod && { paymentMethod }),
    ...(queue === 'cancellations' && { 'cancellation.state': 'Requested' }), ...(queue === 'returns' && { 'returnRequest.state': { $in: ['Requested', 'Approved', 'Received'] } }), ...(queue === 'refunds' && { paymentStatus: 'Refund Pending' }),
    ...((from || to) && { createdAt: { ...(from && { $gte: from }), ...(to && { $lt: addDays(to, 1) }) } }),
  };
  if (search) {
    const users = await User.find({ $or: [{ email: like(search) }, { name: like(search) }] }).select('_id').limit(200);
    filter.$or = [{ orderNumber: like(search) }, { 'shipment.trackingNumber': like(search) }, { 'address.phone': like(search) }, { 'address.fullName': like(search) }, { user: { $in: users.map((u) => u._id) } }];
  }
  const { items, meta } = await paginate(Order, filter, { ...req.valid.query, populate: { path: 'user', select: 'name email' }, select: '-timeline' });
  ok(res, items, 'OK', meta);
}
const byNumber = (number, session = null) => Order.findOne({ orderNumber: number }).session(session);
async function sendOrder(res, number, message) {
  const o = found(await byNumber(number).populate('user', 'name email phone status').populate('replacementOrder replacementOf', 'orderNumber').lean(), 'Order');
  const payments = await Payment.find({ order: o._id }).sort({ createdAt: -1 }).lean();
  ok(res, { ...o, payments, next: NEXT[o.status] || [] }, message);
}
export const getOrder = (req, res) => sendOrder(res, req.valid.params.number);
export async function advance(req, res) {
  await advanceOrder(req.valid.params.number, req.valid.body, req.user);
  await sendOrder(res, req.valid.params.number, `Order is now ${req.valid.body.status}`);
}
export async function setShipment(req, res) {
  const s = await getSettings();
  const o = found(await byNumber(req.valid.params.number), 'Order');
  if (['Pending', 'Cancelled', 'Delivered', 'Returned', 'Refunded', 'Return Requested'].includes(o.status)) fail(409, 'Courier details cannot be changed for this order');
  const { courier, trackingNumber, trackingUrl } = req.valid.body;
  o.shipment = { courier, trackingNumber, trackingUrl: trackingUrl || trackingLink(s, trackingNumber) };
  await o.save();
  await sendOrder(res, o.orderNumber, 'Courier details saved');
}
async function cancelAsAdmin(number, note, admin, check) {
  const order = await inTransaction(async (session) => {
    const o = found(await byNumber(number, session), 'Order');
    check(o);
    if (o.cancellation.state === 'Requested') o.cancellation.state = 'Approved';
    await cancelInSession(o, { note, by: admin.name, session, userId: admin._id });
    return o;
  });
  notifyOrder(order, 'status', { message: note });
  await refundIfPaid(order, 'Order cancelled', admin.name);
}
export async function cancel(req, res) {
  const { number } = req.valid.params;
  const o = found(await byNumber(number), 'Order');
  for (const p of await Payment.find({ order: o._id, method: 'PAYTM', status: { $in: ['Created', 'Pending'] } })) {
    const state = await verifyPayment(p._id, 'cancel').catch(() => fail(503, 'Paytm could not be reached to check this payment. Try again shortly.'));
    if (state.status === 'Pending') fail(409, 'A payment is still being processed for this order');
  }
  await cancelAsAdmin(number, `Cancelled by the store: ${req.valid.body.reason}`, req.user, (x) => {
    if (!['Pending', 'Confirmed', 'Processing', 'Packed'].includes(x.status)) fail(409, `An order that is ${x.status} cannot be cancelled`);
  });
  await sendOrder(res, number, 'Order cancelled');
}
export async function decideCancellation(req, res) {
  const { number } = req.valid.params;
  const { approve, note } = req.valid.body;
  const waiting = (o) => { if (o.cancellation.state !== 'Requested' || !['Processing', 'Packed'].includes(o.status)) fail(409, 'There is no open cancellation request'); };
  if (approve) await cancelAsAdmin(number, note || 'Cancellation approved', req.user, waiting);
  else {
    const o = found(await byNumber(number), 'Order');
    waiting(o);
    o.cancellation.state = 'Rejected';
    o.cancellation.adminNote = note;
    o.timeline.push({ status: o.status, note: `Cancellation declined${note ? `: ${note}` : ''}`, by: req.user.name });
    await o.save();
    notifyOrder(o, 'status', { message: `We could not cancel this order. ${note}`.trim() });
  }
  await sendOrder(res, number, approve ? 'Order cancelled' : 'Request declined');
}

export async function handleReturn(req, res) {
  const { number } = req.valid.params;
  const { action, note, refundAmount, restock } = req.valid.body;
  let low = [];
  const { order, replacement } = await inTransaction(async (session) => {
    const o = found(await byNumber(number, session), 'Order');
    const r = o.returnRequest;
    const isReturn = r.kind === 'Return';
    if (action !== 'receive') {
      if (r.state !== 'Requested') fail(409, 'This request has already been decided');
      r.adminNote = note;
      if (action === 'reject') {
        r.state = 'Rejected';
        addEvent(o, 'Delivered', `${r.kind} declined${note ? `: ${note}` : ''}`, req.user.name);
      } else {
        const max = refundableFor(o, r.items);
        if (isReturn && refundAmount !== undefined) {
          if (refundAmount > max) fail(400, `The most you can refund for these items is ${max}`);
          r.refundAmount = refundAmount;
        }
        r.state = 'Approved';
        o.timeline.push({ status: o.status, note: `${r.kind} approved. Waiting for the items.`, by: req.user.name });
      }
      await o.save({ session });
      return { order: o };
    }

    if (r.state !== 'Approved') fail(409, 'Approve the request first');
    if (restock) {
      for (const i of r.items) {
        const line = o.items.find((x) => sameId(x._id, i.itemId));
        await changeStock({ productId: line.product, variantId: line.variantId, delta: i.quantity, reason: 'return', order: o._id, by: req.user._id, note, session });
      }
    }
    o.stockHeld = false;
    if (isReturn) {
      r.state = 'Received';
      addEvent(o, 'Returned', 'Items received', req.user.name);
      if (!r.refundAmount) r.state = 'Completed';
      await o.save({ session });
      return { order: o };
    }
    // A replacement ships as a new, free order linked to this one.
    const items = r.items.map((i) => {
      const { _id, ...line } = o.items.find((x) => sameId(x._id, i.itemId)).toObject();
      return { ...line, quantity: i.quantity, discount: 0, taxAmount: 0, lineTotal: 0 };
    });
    const n = new Order({
      orderNumber: datedCode('OD'), user: o.user, items, address: o.address, paymentMethod: 'NONE', paymentStatus: 'Not Required', replacementOf: o._id,
      amounts: { mrpTotal: 0, subtotal: 0, discount: 0, shipping: 0, codFee: 0, tax: 0, total: 0 }, estimatedDelivery: addDays(new Date(), 6),
    });
    addEvent(n, 'Confirmed', `Replacement for order ${o.orderNumber}`, req.user.name);
    low = await holdStock(n, 'replacement', session);
    await n.save({ session });
    r.state = 'Completed';
    o.replacementOrder = n._id;
    addEvent(o, 'Delivered', `Replacement order ${n.orderNumber} created`, req.user.name);
    await o.save({ session });
    return { order: o, replacement: n };
  });
  notifyLowStock(low);
  const r = order.returnRequest;
  const text = { approve: 'was approved. Please keep the items ready for pickup.', reject: `was declined. ${note}`, receive: replacement ? `is on its way as order ${replacement.orderNumber}.` : 'has been received.' }[action];
  notifyOrder(order, 'return', { title: `${r.kind} update for order ${order.orderNumber}`, message: `Your ${r.kind.toLowerCase()} ${text}`.trim() });
  if (action === 'receive' && r.kind === 'Return' && r.refundAmount > 0) {
    const s = await getSettings();
    if (order.paymentMethod === 'PAYTM' && s.payment.autoRefund) await requestRefund({ orderId: order._id, amount: r.refundAmount, reason: 'Items returned', by: req.user.name });
    else await Order.updateOne({ _id: order._id }, { paymentStatus: 'Refund Pending' });
  }
  await sendOrder(res, number, 'Request updated');
}
export async function refund(req, res) {
  const o = found(await byNumber(req.valid.params.number), 'Order');
  if (!['Cancelled', 'Returned', 'Delivered', 'Refunded'].includes(o.status)) fail(409, 'Cancel the order or complete the return before refunding');
  await requestRefund({ ...req.valid.body, orderId: o._id, by: req.user.name });
  await sendOrder(res, o.orderNumber, 'Refund recorded');
}
export async function invoice(req, res) {
  const o = found(await byNumber(req.valid.params.number), 'Order');
  if (['Pending', 'Cancelled'].includes(o.status) || o.paymentMethod === 'NONE') fail(409, 'There is no invoice for this order');
  await streamInvoice(o, res);
}

/* payments */
export async function listPayments(req, res) {
  const { search } = req.valid.query;
  const orders = search ? await Order.find({ orderNumber: like(search) }).select('_id').limit(200) : [];
  const { items, meta } = await paginate(Payment, search ? { $or: [{ gatewayOrderId: like(search) }, { txnId: like(search) }, { order: { $in: orders.map((o) => o._id) } }] } : {}, { ...req.valid.query, populate: [{ path: 'order', select: 'orderNumber' }, { path: 'user', select: 'name email' }] });
  ok(res, items, 'OK', meta);
}
export async function recheckPayment(req, res) {
  const p = await verifyPayment(req.valid.params.id, `manual check by ${req.user.name}`);
  ok(res, p, `Payment is ${p.status}`);
}

/* customers */
export async function listCustomers(req, res) {
  const { search, status } = req.valid.query;
  const { items, meta } = await paginate(User, { role: 'customer', status: status || { $ne: 'deleted' }, ...(search && { $or: [{ name: like(search) }, { email: like(search) }, { phone: like(search) }] }) }, { ...req.valid.query, select: 'name email phone status emailVerified createdAt lastLoginAt avatar' });
  const stats = await Order.aggregate([{ $match: { user: { $in: items.map((u) => u._id) } } }, { $group: { _id: '$user', orders: { $sum: 1 }, spent: { $sum: { $cond: [{ $in: ['$paymentStatus', ['Paid', 'Partially Refunded']] }, { $subtract: ['$amounts.total', '$refundedAmount'] }, 0] } } } }]);
  ok(res, items.map((u) => { const x = stats.find((y) => sameId(y._id, u._id)); return { ...u, orders: x?.orders || 0, spent: round2(x?.spent || 0) }; }), 'OK', meta);
}
const customer = async (id) => found(await User.findOne({ _id: id, role: 'customer' }), 'Customer');
export async function getCustomer(req, res) {
  const u = await customer(req.valid.params.id);
  const [orders, addresses, tickets] = await Promise.all([
    Order.find({ user: u._id }).sort({ createdAt: -1 }).limit(100).select('orderNumber status paymentStatus paymentMethod refundedAmount amounts.total createdAt').lean(),
    Address.find({ user: u._id }).lean(), SupportTicket.find({ user: u._id }).select('ticketNumber subject status updatedAt').sort({ updatedAt: -1 }).limit(50).lean(),
  ]);
  ok(res, { ...u.toObject(), orders, addresses, tickets, spent: sum(orders.filter((o) => ['Paid', 'Partially Refunded'].includes(o.paymentStatus)), (o) => o.amounts.total - o.refundedAmount) });
}
export async function setCustomerStatus(req, res) {
  const u = await customer(req.valid.params.id);
  if (u.status === 'deleted') fail(409, 'This account was deleted by the customer');
  u.status = req.valid.body.status;
  u.blockReason = u.status === 'active' ? undefined : req.valid.body.reason;
  await u.save();
  if (u.status !== 'active') await revokeSessions({ user: u._id });
  ok(res, u, `Account is now ${u.status}`);
}

/* support */
export async function listTickets(req, res) {
  const { search, status } = req.valid.query;
  const { items, meta } = await paginate(SupportTicket, { ...(status && { status }), ...(search && { $or: [{ ticketNumber: like(search) }, { subject: like(search) }, { email: like(search) }] }) }, { ...req.valid.query, sort: { updatedAt: -1 }, select: '-messages', populate: { path: 'assignedTo', select: 'name' } });
  ok(res, items, 'OK', meta);
}
const ticket = async (id) => found(await SupportTicket.findById(id).populate('order', 'orderNumber').populate('assignedTo', 'name'), 'Ticket');
export const getTicket = async (req, res) => ok(res, await ticket(req.valid.params.id));
export async function replyTicket(req, res) {
  const t = await ticket(req.valid.params.id);
  const { message } = req.valid.body;
  t.messages.push({ from: 'support', author: req.user._id, authorName: req.user.name, body: message });
  t.status = 'Waiting for Customer';
  if (!t.assignedTo) t.assignedTo = req.user._id;
  await t.save();
  if (t.user) await notifyUser(t.user, { type: 'support', title: `New reply on your ticket ${t.ticketNumber}`, message, link: `/account/support/${t._id}`, email: { label: 'Open ticket' } });
  else await sendMail({ to: t.email, subject: `Re: ${t.subject} (${t.ticketNumber})`, lines: [message] });
  ok(res, await ticket(t._id), 'Reply sent');
}
export async function setTicketStatus(req, res) {
  const t = await ticket(req.valid.params.id);
  t.status = req.valid.body.status;
  await t.save();
  if (t.user && ['Resolved', 'Closed'].includes(t.status)) notifyUser(t.user, { type: 'support', title: `Ticket ${t.ticketNumber} is ${t.status.toLowerCase()}`, message: t.subject, link: `/account/support/${t._id}` });
  ok(res, t, 'Ticket updated');
}
