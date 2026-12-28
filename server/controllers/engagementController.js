import mongoose from 'mongoose';
import Review from '../models/Review.js';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import SupportTicket from '../models/SupportTicket.js';
import { created, fail, found, ok, paginate } from '../utils/http.js';
import { datedCode } from '../utils/helpers.js';
import { clearCache } from '../utils/cache.js';
import { removeImage, storeImage } from '../services/uploadService.js';
import { notifyAdmins } from '../services/notificationService.js';
import { sendMail } from '../services/mailService.js';

/* reviews */
export async function refreshRating(productId) {
  const [r] = await Review.aggregate([
    { $match: { product: new mongoose.Types.ObjectId(String(productId)), status: 'approved' } }, { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
  ]);
  await Product.updateOne({ _id: productId }, { ratingAverage: r ? Math.round(r.avg * 10) / 10 : 0, ratingCount: r?.count || 0 }, { timestamps: false });
  clearCache();
}
const purchase = (user, product) => Order.findOne({ user, 'items.product': product, deliveredAt: { $ne: null } }).select('_id');

export async function productReviews(req, res) {
  const product = req.valid.params.id;
  const { items, meta } = await paginate(Review, { product, status: 'approved' }, { ...req.valid.query, populate: { path: 'user', select: 'name' } });
  const spread = await Review.aggregate([{ $match: { product: new mongoose.Types.ObjectId(product), status: 'approved' } }, { $group: { _id: '$rating', count: { $sum: 1 } } }]);
  const own = req.user && (await Review.findOne({ product, user: req.user._id }).lean());
  ok(res, items.map(({ reports, user, order, status, ...r }) => ({ ...r, author: user?.name || 'Customer' })), 'OK', {
    ...meta, spread: Object.fromEntries(spread.map((s) => [s._id, s.count])),
    mine: own ? { rating: own.rating, title: own.title, body: own.body, status: own.status } : null,
    canReview: Boolean(req.user && (own || (await purchase(req.user._id, product)))),
  });
}
export async function saveReview(req, res) {
  const { product, rating, title, body } = req.valid.body;
  const order = await purchase(req.user._id, product);
  if (!order) fail(403, 'You can review a product after it has been delivered to you');
  if ((req.files?.length || 0) > 4) fail(400, 'Add up to 4 photos');
  const uploaded = [];
  for (const f of req.files || []) uploaded.push(await storeImage(f, 'reviews'));
  const old = await Review.findOne({ product, user: req.user._id });
  if (old && uploaded.length) old.images.forEach(removeImage);
  await Review.findOneAndUpdate(
    { product, user: req.user._id },
    { rating, title, body, order: order._id, verifiedPurchase: true, status: 'pending', reports: [], ...(uploaded.length && { images: uploaded }) }, { upsert: true },
  );
  if (old?.status === 'approved') await refreshRating(product);
  notifyAdmins({ permission: 'reviews.manage', type: 'review', title: 'A review is waiting for approval', message: `${rating} stars. ${title}`, link: '/reviews' });
  created(res, null, 'Thank you. Your review will appear once it has been checked.');
}
export async function reportReview(req, res) {
  const r = await Review.findOneAndUpdate({ _id: req.valid.params.id, status: 'approved', user: { $ne: req.user._id }, 'reports.user': { $ne: req.user._id } }, { $push: { reports: { user: req.user._id, reason: req.valid.body.reason } } });
  if (r) notifyAdmins({ permission: 'reviews.manage', type: 'review', title: 'A review was reported', message: req.valid.body.reason, link: '/reviews?reported=true' });
  ok(res, null, 'Thank you. We will look at this review.');
}

/* support */
export async function createTicket(req, res) {
  const { name, email, topic, subject, message, orderNumber } = req.valid.body;
  let order;
  if (orderNumber) {
    // Only link an order that belongs to the signed-in customer.
    order = req.user && (await Order.findOne({ orderNumber, user: req.user._id }).select('_id'));
    if (req.user && !order) fail(400, 'We could not find that order in your account');
  }
  const t = await SupportTicket.create({
    ticketNumber: datedCode('TK'), user: req.user?._id, name: req.user?.name || name, email: req.user?.email || email, order: order?._id, topic, subject,
    messages: [{ from: 'customer', author: req.user?._id, authorName: req.user?.name || name, body: orderNumber && !order ? `${message}\n\nOrder number given: ${orderNumber}` : message }],
  });
  notifyAdmins({ permission: 'support.manage', type: 'support', title: `New support ticket ${t.ticketNumber}`, message: subject, link: `/support/${t._id}` });
  sendMail({ to: t.email, subject: `We received your message (${t.ticketNumber})`, lines: [`Hello ${t.name}, thank you for contacting us about "${subject}". Our team will reply soon.`] });
  created(res, { ticketNumber: t.ticketNumber, id: t._id }, 'Message sent');
}
const own = async (req) => found(await SupportTicket.findOne({ _id: req.valid.params.id, user: req.user._id }).populate('order', 'orderNumber'), 'Ticket');
const hideAgents = (t) => ({ ...t.toObject(), assignedTo: undefined, messages: t.messages.map((m) => ({ _id: m._id, from: m.from, body: m.body, at: m.at, authorName: m.from === 'support' ? 'Support team' : m.authorName })) });
export async function myTickets(req, res) {
  const { items, meta } = await paginate(SupportTicket, { user: req.user._id }, { ...req.valid.query, sort: { updatedAt: -1 }, select: 'ticketNumber subject topic status createdAt updatedAt' });
  ok(res, items, 'OK', meta);
}
export const myTicket = async (req, res) => ok(res, hideAgents(await own(req)));
export async function replyTicket(req, res) {
  const t = await own(req);
  if (t.status === 'Closed') fail(409, 'This ticket is closed. Please open a new one.');
  t.messages.push({ from: 'customer', author: req.user._id, authorName: req.user.name, body: req.valid.body.message });
  t.status = 'Open';
  await t.save();
  notifyAdmins({ permission: 'support.manage', type: 'support', title: `New reply on ${t.ticketNumber}`, message: t.subject, link: `/support/${t._id}` });
  ok(res, hideAgents(t), 'Reply sent');
}
export async function closeTicket(req, res) {
  const t = await own(req);
  t.status = 'Closed';
  await t.save();
  ok(res, hideAgents(t), 'Ticket closed');
}
