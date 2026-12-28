import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import Session from '../models/Session.js';
import Address from '../models/Address.js';
import Cart from '../models/Cart.js';
import Wishlist from '../models/Wishlist.js';
import Notification from '../models/Notification.js';
import Order from '../models/Order.js';
import SupportTicket from '../models/SupportTicket.js';
import { created, fail, found, ok } from '../utils/http.js';
import { randomToken } from '../utils/crypto.js';
import { can, isStaff } from '../middleware/auth.js';
import { clearCookies, revokeSessions } from '../services/tokenService.js';
import { removeImage, storeImage } from '../services/uploadService.js';
import { hashPassword, logAuth, publicUser } from './authController.js';

export async function updateProfile(req, res) {
  const { name, phone, paymentMethod } = req.valid.body;
  if (name !== undefined) req.user.name = name;
  if (phone !== undefined) req.user.phone = phone;
  if (paymentMethod !== undefined) req.user.preferences.paymentMethod = paymentMethod;
  await req.user.save();
  ok(res, publicUser(req.user), 'Profile updated');
}
export async function uploadAvatar(req, res) {
  if (!req.files?.length) fail(400, 'Choose an image to upload');
  const old = req.user.avatar;
  req.user.avatar = await storeImage(req.files[0], 'avatars');
  await req.user.save();
  removeImage(old);
  ok(res, publicUser(req.user), 'Photo updated');
}
export async function assertPassword(userId, password) {
  const u = await User.findById(userId).select('+passwordHash');
  if (!(await bcrypt.compare(password, u.passwordHash))) fail(400, 'Your current password is not correct', 'BAD_PASSWORD');
}
export async function changePassword(req, res) {
  const { currentPassword, newPassword } = req.valid.body;
  await assertPassword(req.user._id, currentPassword);
  await User.updateOne({ _id: req.user._id }, { passwordHash: await hashPassword(newPassword) });
  await revokeSessions({ user: req.user._id, _id: { $ne: req.sessionId } });
  logAuth(req, 'change-password', { user: req.user, audience: isStaff(req.user) ? 'admin' : 'customer' });
  ok(res, null, 'Password changed. Other devices have been signed out.');
}
export async function listSessions(req, res) {
  const list = await Session.find({ user: req.user._id, revokedAt: null, expiresAt: { $gt: new Date() } }).sort({ updatedAt: -1 }).lean();
  ok(res, list.map((s) => ({ id: s._id, ip: s.ip, userAgent: s.userAgent, lastUsed: s.updatedAt, createdAt: s.createdAt, current: String(s._id) === req.sessionId })));
}
export async function revokeSession(req, res) {
  await revokeSessions({ _id: req.valid.params.id, user: req.user._id });
  ok(res, null, 'That device has been signed out');
}
export async function revokeOthers(req, res) {
  await revokeSessions({ user: req.user._id, _id: { $ne: req.sessionId } });
  ok(res, null, 'All other devices have been signed out');
}

/** Orders must be kept for tax records, so personal details are removed from the account instead. */
export async function deleteAccount(req, res) {
  const { user } = req;
  await assertPassword(user._id, req.valid.body.password);
  const open = await Order.exists({ user: user._id, status: { $nin: ['Delivered', 'Cancelled', 'Refunded', 'Returned'] } });
  if (open || (await Order.exists({ user: user._id, paymentStatus: 'Refund Pending' }))) fail(409, 'You still have an open order or refund. Please wait until it is finished.');
  await removeImage(user.avatar);
  await Promise.all([
    revokeSessions({ user: user._id }), Address.deleteMany({ user: user._id }), Cart.deleteOne({ user: user._id }),
    Wishlist.deleteOne({ user: user._id }), Notification.deleteMany({ user: user._id }),
    SupportTicket.updateMany({ user: user._id }, { name: 'Deleted user', email: 'deleted@invalid.local' }),
  ]);
  await User.updateOne({ _id: user._id }, {
    name: 'Deleted user', email: `deleted-${user._id}@invalid.local`, phone: '', status: 'deleted', passwordHash: await hashPassword(randomToken()),
    $unset: { avatar: 1, verifyToken: 1, resetToken: 1, preferences: 1 },
  });
  clearCookies(res, 'customer');
  ok(res, null, 'Your account has been deleted');
}

/* addresses */
export const listAddresses = async (req, res) => ok(res, await Address.find({ user: req.user._id }).sort({ isDefault: -1, createdAt: -1 }));
const makeDefault = (user, keep) => Address.updateMany({ user, _id: { $ne: keep } }, { isDefault: false });
export async function addAddress(req, res) {
  const count = await Address.countDocuments({ user: req.user._id });
  if (count >= 20) fail(400, 'You can save up to 20 addresses');
  const a = await Address.create({ ...req.valid.body, user: req.user._id, isDefault: req.valid.body.isDefault || count === 0 });
  if (a.isDefault) await makeDefault(req.user._id, a._id);
  created(res, a, 'Address saved');
}
export async function updateAddress(req, res) {
  const a = found(await Address.findOneAndUpdate({ _id: req.valid.params.id, user: req.user._id }, req.valid.body, { returnDocument: 'after', runValidators: true }), 'Address');
  if (a.isDefault) await makeDefault(req.user._id, a._id);
  ok(res, a, 'Address updated');
}
export async function deleteAddress(req, res) {
  const a = found(await Address.findOneAndDelete({ _id: req.valid.params.id, user: req.user._id }), 'Address');
  if (a.isDefault) await Address.findOneAndUpdate({ user: req.user._id }, { isDefault: true }, { sort: { createdAt: -1 } });
  ok(res, null, 'Address removed');
}

/* notifications, shared by customers and staff */
const inbox = (user) => (isStaff(user)
  ? { user: null, ...(user.role === 'superadmin' ? { permission: { $exists: true } } : { permission: { $in: (user.adminRole?.permissions || []).filter((p) => can(user, p)) } }) }
  : { user: user._id });
export async function listNotifications(req, res) {
  const filter = inbox(req.user);
  const [items, unread] = await Promise.all([Notification.find(filter).sort({ createdAt: -1 }).limit(50).lean(), Notification.countDocuments({ ...filter, readBy: { $ne: req.user._id } })]);
  ok(res, items.map(({ readBy, ...n }) => ({ ...n, read: readBy.some((r) => String(r) === String(req.user._id)) })), 'OK', { unread });
}
export async function readNotifications(req, res) {
  await Notification.updateMany({ ...inbox(req.user), ...(req.valid?.params?.id && { _id: req.valid.params.id }) }, { $addToSet: { readBy: req.user._id } });
  ok(res, null, 'Marked as read');
}
