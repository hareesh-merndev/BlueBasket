import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import AuditLog from '../models/AuditLog.js';
import { env } from '../config/env.js';
import { created, fail, ok } from '../utils/http.js';
import { decrypt, matchTotp, randomToken, sha256 } from '../utils/crypto.js';
import { isStaff, permissionsOf } from '../middleware/auth.js';
import { sendMail } from '../services/mailService.js';
import { clearCookies, COOKIES, revokeSessions, rotateSession, signChallenge, startSession, verifyAccess, verifyChallenge } from '../services/tokenService.js';

const MAX_FAILS = 5;
const LOCK_MINUTES = 15;
export const hashPassword = (p) => bcrypt.hash(p, 12);
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', 12);

export const logAuth = (req, action, { user, email, success = true, audience = 'customer', details } = {}) =>
  AuditLog.create({ kind: 'auth', action, success, user: user?._id, email: email || user?.email, audience, details, ip: req.ip, userAgent: (req.get('user-agent') || '').slice(0, 300) });

export const publicUser = (u) => ({
  id: u._id, name: u.name, email: u.email, phone: u.phone, avatar: u.avatar?.url, emailVerified: u.emailVerified, role: u.role,
  paymentMethod: u.preferences?.paymentMethod || '', createdAt: u.createdAt,
  ...(isStaff(u) && { roleName: u.role === 'superadmin' ? 'Super Admin' : u.adminRole?.name, permissions: permissionsOf(u), twoFactorEnabled: u.twoFactor.enabled }),
});

async function sendVerification(user) {
  const token = randomToken();
  await User.updateOne({ _id: user._id }, { verifyToken: { hash: sha256(token), expiresAt: new Date(Date.now() + 24 * 36e5) } });
  await sendMail({
    to: user.email, subject: 'Confirm your email address', lines: [`Hello ${user.name}, please confirm this is your email address. The link works for 24 hours.`],
    button: { label: 'Confirm email', url: `${env.CLIENT_URL}/verify-email?token=${token}` },
  });
}

export async function register(req, res) {
  const { name, email, phone, password } = req.valid.body;
  if (await User.exists({ email })) fail(409, 'An account with this email already exists. Try signing in.', 'EMAIL_TAKEN');
  const user = await User.create({ name, email, phone, passwordHash: await hashPassword(password) });
  await startSession(req, res, user, 'customer');
  logAuth(req, 'register', { user });
  sendVerification(user);
  created(res, publicUser(user), 'Account created. Check your email to confirm your address.');
}

async function checkPassword(req, audience) {
  const { email, password } = req.valid.body;
  const user = await User.findOne({ email }).select('+passwordHash').populate('adminRole');
  const deny = async (details) => {
    await logAuth(req, 'login', { user, email, success: false, audience, details });
    fail(401, 'Email or password is incorrect', 'BAD_CREDENTIALS');
  };
  // Always run a comparison, so response time does not reveal which emails exist.
  const right = await bcrypt.compare(password, user?.passwordHash || DUMMY_HASH);
  if (!user || (audience === 'admin' && !isStaff(user))) return deny('unknown account');
  if (user.lockUntil > new Date()) {
    await logAuth(req, 'login', { user, success: false, audience, details: 'locked' });
    fail(429, 'Too many failed attempts. Please try again in 15 minutes.', 'LOCKED');
  }
  if (!right) {
    const u = await User.findOneAndUpdate({ _id: user._id }, { $inc: { failedLogins: 1 } }, { returnDocument: 'after' });
    if (u.failedLogins >= MAX_FAILS) await User.updateOne({ _id: user._id }, { failedLogins: 0, lockUntil: new Date(Date.now() + LOCK_MINUTES * 6e4) });
    return deny('wrong password');
  }
  if (user.status !== 'active') {
    await logAuth(req, 'login', { user, success: false, audience, details: user.status });
    fail(403, 'This account is not active. Please contact support.', 'ACCOUNT_DISABLED');
  }
  return user;
}
async function finishLogin(req, res, user, audience) {
  await User.updateOne({ _id: user._id }, { failedLogins: 0, lockUntil: null, lastLoginAt: new Date() });
  await startSession(req, res, user, audience);
  await logAuth(req, 'login', { user, audience });
  ok(res, publicUser(user), 'Signed in');
}

export async function login(req, res) {
  const user = await checkPassword(req, 'customer');
  if (isStaff(user)) fail(403, 'Please use the admin dashboard to sign in with this account', 'USE_ADMIN');
  await finishLogin(req, res, user, 'customer');
}
export async function adminLogin(req, res) {
  const user = await checkPassword(req, 'admin');
  if (user.twoFactor.enabled) return ok(res, { twoFactorRequired: true, challenge: signChallenge(user._id) }, 'Enter your authentication code');
  return finishLogin(req, res, user, 'admin');
}

/** Checks an authenticator code or a one-time backup code, and uses it up. */
export async function consumeSecondFactor(userId, code) {
  const user = await User.findById(userId).select('+twoFactor.secret +twoFactor.lastStep +twoFactor.backupCodes');
  if (/^\d{6}$/.test(code)) {
    const step = matchTotp(decrypt(user.twoFactor.secret), code, user.twoFactor.lastStep);
    if (!step) return false;
    const r = await User.updateOne({ _id: userId, $or: [{ 'twoFactor.lastStep': null }, { 'twoFactor.lastStep': { $lt: step } }] }, { 'twoFactor.lastStep': step });
    return r.modifiedCount === 1;
  }
  const hash = sha256(code.toUpperCase());
  const r = await User.updateOne({ _id: userId, 'twoFactor.backupCodes': hash }, { $pull: { 'twoFactor.backupCodes': hash } });
  return r.modifiedCount === 1;
}
export async function adminTwoFactor(req, res) {
  const { challenge, code } = req.valid.body;
  const user = await User.findById(verifyChallenge(challenge)).populate('adminRole');
  if (!user || !isStaff(user) || user.status !== 'active') fail(401, 'Please sign in again');
  if (user.lockUntil > new Date()) fail(429, 'Too many failed attempts. Please try again in 15 minutes.', 'LOCKED');
  if (!(await consumeSecondFactor(user._id, code))) {
    const u = await User.findOneAndUpdate({ _id: user._id }, { $inc: { failedLogins: 1 } }, { returnDocument: 'after' });
    if (u.failedLogins >= MAX_FAILS) await User.updateOne({ _id: user._id }, { failedLogins: 0, lockUntil: new Date(Date.now() + LOCK_MINUTES * 6e4) });
    await logAuth(req, 'two-factor', { user, success: false, audience: 'admin' });
    fail(401, 'That code is not correct', 'BAD_CODE');
  }
  await finishLogin(req, res, user, 'admin');
}

export const refresh = (audience) => async (req, res) => {
  const session = await rotateSession(req, res, audience);
  const user = await User.findById(session.user).populate('adminRole');
  if (!user || user.status !== 'active' || (audience === 'admin' && !isStaff(user))) {
    await revokeSessions({ _id: session._id });
    clearCookies(res, audience);
    fail(401, 'Please sign in again');
  }
  ok(res, publicUser(user));
};
export const logout = (audience) => async (req, res) => {
  // Either cookie identifies the session, so signing out works even after the access token has expired.
  const refreshId = String(req.cookies[COOKIES[audience].refresh] || '').split('.');
  try {
    const { sid } = verifyAccess(req.cookies[COOKIES[audience].access], audience);
    await revokeSessions({ _id: sid });
  } catch {
    if (/^[0-9a-f]{24}$/.test(refreshId[0]) && refreshId[1]) await revokeSessions({ _id: refreshId[0], tokenHash: sha256(refreshId[1]) });
  }
  clearCookies(res, audience);
  ok(res, null, 'Signed out');
};

export async function verifyEmail(req, res) {
  const user = await User.findOneAndUpdate(
    { 'verifyToken.hash': sha256(req.valid.body.token), 'verifyToken.expiresAt': { $gt: new Date() } },
    { emailVerified: true, $unset: { verifyToken: 1 } },
  );
  if (!user) fail(400, 'This link is not valid or has expired. Request a new one from your account.', 'BAD_TOKEN');
  ok(res, null, 'Your email address is confirmed');
}
export async function resendVerification(req, res) {
  if (req.user.emailVerified) return ok(res, null, 'Your email address is already confirmed');
  await sendVerification(req.user);
  return ok(res, null, 'We sent you a new confirmation link');
}

export async function forgotPassword(req, res) {
  const user = await User.findOne({ email: req.valid.body.email, status: 'active' });
  if (user) {
    const token = randomToken();
    await User.updateOne({ _id: user._id }, { resetToken: { hash: sha256(token), expiresAt: new Date(Date.now() + 36e5) } });
    const base = isStaff(user) ? env.ADMIN_URL : env.CLIENT_URL;
    sendMail({
      to: user.email, subject: 'Reset your password', lines: ['Use the button below to choose a new password. The link works for one hour.', 'If you did not ask for this, you can ignore this email.'],
      button: { label: 'Choose a new password', url: `${base}/reset-password?token=${token}` },
    });
    logAuth(req, 'forgot-password', { user, audience: isStaff(user) ? 'admin' : 'customer' });
  }
  ok(res, null, 'If that email has an account, a reset link is on its way');
}
export async function resetPassword(req, res) {
  const { token, password } = req.valid.body;
  const user = await User.findOneAndUpdate(
    { 'resetToken.hash': sha256(token), 'resetToken.expiresAt': { $gt: new Date() } },
    { passwordHash: await hashPassword(password), emailVerified: true, failedLogins: 0, lockUntil: null, $unset: { resetToken: 1 } },
  );
  if (!user) fail(400, 'This link is not valid or has expired. Please request a new one.', 'BAD_TOKEN');
  await revokeSessions({ user: user._id });
  logAuth(req, 'reset-password', { user });
  ok(res, null, 'Password changed. Please sign in.');
}
export const me = (req, res) => ok(res, req.user ? publicUser(req.user) : null);
