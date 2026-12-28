import QRCode from 'qrcode';
import User from '../../models/User.js';
import AdminRole from '../../models/AdminRole.js';
import AdminPermission from '../../models/AdminPermission.js';
import AuditLog from '../../models/AuditLog.js';
import StoreSettings from '../../models/StoreSettings.js';
import { SUPER_ONLY } from '../../config/permissions.js';
import { env } from '../../config/env.js';
import { created, escapeRegex, fail, found, ok, paginate } from '../../utils/http.js';
import { decrypt, encrypt, matchTotp, newTotpSecret, randomCode, sha256 } from '../../utils/crypto.js';
import { sameId, slugify } from '../../utils/helpers.js';
import { clearCache } from '../../utils/cache.js';
import { settings as schemas } from '../../validators/admin.js';
import { ipAllowed } from '../../middleware/auth.js';
import { clearSettingsCache, getSettings, paytmCredentials } from '../../services/settingsService.js';
import { revokeSessions } from '../../services/tokenService.js';
import { sendMail, verifySmtp } from '../../services/mailService.js';
import { assertPassword } from '../userController.js';
import { hashPassword, publicUser } from '../authController.js';

/* settings */
export async function readSettings(req, res) {
  const s = await StoreSettings.findOne({ key: 'store' }).select('+email.passEncrypted').lean() || (await getSettings());
  const { passEncrypted, ...mail } = s.email;
  const state = (e) => { const c = paytmCredentials(e); return { configured: Boolean(c.mid && c.key), mid: c.mid ? `${c.mid.slice(0, 4)}…${c.mid.slice(-3)}` : '' }; };
  ok(res, {
    ...s, email: { ...mail, hasPassword: Boolean(passEncrypted), environmentFallback: Boolean(env.SMTP_HOST) },
    paytm: { staging: state('staging'), production: state('production'), callbackUrl: `${env.API_PUBLIC_URL}/api/payments/paytm/callback`, webhookUrl: `${env.API_PUBLIC_URL}/api/payments/paytm/webhook` },
    yourIp: req.ip.replace(/^::ffff:/, ''),
  });
}
export async function saveSettings(req, res) {
  const { section } = req.params;
  if (!Object.hasOwn(schemas, section)) fail(404, 'Unknown settings section');
  const data = schemas[section].parse(req.body);
  if (section === 'payment') {
    const c = paytmCredentials(data.environment);
    if (data.paytmEnabled && !(c.mid && c.key)) fail(400, `Add the Paytm ${data.environment} merchant ID and key to the server's environment variables first`);
    if (data.paytmEnabled && (await getSettings()).general.currency !== 'INR') fail(400, 'Paytm works only when the store currency is INR');
    if (!data.paytmEnabled && !data.codEnabled) fail(400, 'Keep at least one payment method on');
  }
  if (section === 'general' && data.currency !== 'INR' && (await getSettings()).payment.paytmEnabled) fail(400, 'Turn off Paytm before changing the currency from INR');
  if (section === 'security') {
    if (!ipAllowed(req.ip, data.adminIpAllowlist)) fail(400, `This list would lock you out. Include your own address, ${req.ip.replace(/^::ffff:/, '')}.`);
    if (data.requireAdmin2fa && !req.user.twoFactor.enabled) fail(400, 'Turn on two-factor authentication for your own account first');
  }
  const set = {};
  for (const [k, v] of Object.entries(data)) if (k !== 'password') set[`${section}.${k}`] = v;
  if (section === 'email' && data.password) set['email.passEncrypted'] = encrypt(data.password);
  const unset = Object.fromEntries(Object.entries(set).filter(([, v]) => v === undefined).map(([k]) => [k, 1]));
  Object.keys(unset).forEach((k) => delete set[k]);
  await getSettings();
  await StoreSettings.updateOne({ key: 'store' }, { $set: set, ...(Object.keys(unset).length && { $unset: unset }) }, { runValidators: true });
  clearSettingsCache();
  clearCache();
  return readSettings(req, res);
}
export async function testEmail(req, res) {
  try { await verifySmtp(); } catch (err) { fail(400, `The mail server refused the connection: ${err.message}`); }
  const sent = await sendMail({ to: req.user.email, subject: 'Test email from your store', lines: ['Your email settings are working.'] });
  if (!sent) fail(400, 'Connected, but the message could not be sent. Check the sender address.');
  ok(res, null, `Test email sent to ${req.user.email}`);
}

/* administrators and roles */
const staff = { role: { $in: ['admin', 'superadmin'] } };
export const listAdmins = async (req, res) => ok(res, await User.find(staff).select('name email phone role adminRole status lastLoginAt twoFactor.enabled createdAt').populate('adminRole', 'name').sort({ createdAt: 1 }));
const checkRole = async (id) => { if (id) found(await AdminRole.findById(id), 'Role'); };
export async function createAdmin(req, res) {
  const { password, adminRole, ...data } = req.valid.body;
  if (await User.exists({ email: data.email })) fail(409, 'An account with this email already exists');
  await checkRole(adminRole);
  const u = await User.create({ ...data, adminRole: data.role === 'superadmin' ? undefined : adminRole, emailVerified: true, passwordHash: await hashPassword(password) });
  created(res, { id: u._id }, 'Administrator added');
}
export async function updateAdmin(req, res) {
  const u = found(await User.findOne({ _id: req.valid.params.id, ...staff }), 'Administrator');
  const { name, role, adminRole, status, password } = req.valid.body;
  if (sameId(u._id, req.user._id) && (role !== u.role || status !== 'active')) fail(400, 'You cannot remove your own access');
  await checkRole(adminRole);
  const changed = role !== u.role || status !== u.status || Boolean(password);
  u.set({ name, role, status, adminRole: role === 'superadmin' ? undefined : adminRole });
  if (password) u.passwordHash = await hashPassword(password);
  await u.save();
  if (changed && !sameId(u._id, req.user._id)) await revokeSessions({ user: u._id });
  ok(res, null, 'Administrator saved');
}
export async function deleteAdmin(req, res) {
  if (sameId(req.valid.params.id, req.user._id)) fail(400, 'You cannot delete your own account');
  const u = found(await User.findOneAndDelete({ _id: req.valid.params.id, ...staff }), 'Administrator');
  await revokeSessions({ user: u._id });
  ok(res, null, 'Administrator removed');
}
export async function listRoles(req, res) {
  const [roles, permissions] = await Promise.all([AdminRole.find().sort({ createdAt: 1 }), AdminPermission.find().sort({ createdAt: 1, key: 1 })]);
  ok(res, { roles, permissions: permissions.map((p) => ({ key: p.key, label: p.label, group: p.group, superOnly: SUPER_ONLY.includes(p.key) })) });
}
const cleanPermissions = (list) => { if (list.some((p) => SUPER_ONLY.includes(p))) fail(400, 'Only a Super Admin can manage settings and administrators'); return [...new Set(list)]; };
export async function createRole(req, res) {
  const { name, permissions } = req.valid.body;
  created(res, await AdminRole.create({ name, slug: slugify(name), permissions: cleanPermissions(permissions) }), 'Role created');
}
export async function updateRole(req, res) {
  const { name, permissions } = req.valid.body;
  ok(res, found(await AdminRole.findByIdAndUpdate(req.valid.params.id, { name, permissions: cleanPermissions(permissions) }, { returnDocument: 'after' }), 'Role'), 'Role saved');
}
export async function deleteRole(req, res) {
  const r = found(await AdminRole.findById(req.valid.params.id), 'Role');
  if (r.system) fail(409, 'Built-in roles cannot be deleted');
  if (await User.exists({ adminRole: r._id })) fail(409, 'Give the people with this role another role first');
  await r.deleteOne();
  ok(res, null, 'Role deleted');
}
export async function auditLogs(req, res) {
  const { kind, failed, search } = req.valid.query;
  const rx = search && new RegExp(escapeRegex(search), 'i');
  const { items, meta } = await paginate(AuditLog, { ...(kind && { kind }), ...(failed && { success: false }), ...(rx && { $or: [{ email: rx }, { action: rx }, { ip: rx }, { target: rx }] }) }, req.valid.query);
  ok(res, items, 'OK', meta);
}

/* the signed-in administrator's own two-factor setup */
export async function begin2fa(req, res) {
  if (req.user.twoFactor.enabled) fail(409, 'Two-factor authentication is already on');
  const secret = newTotpSecret();
  await User.updateOne({ _id: req.user._id }, { 'twoFactor.secret': encrypt(secret) });
  const s = await getSettings();
  const uri = `otpauth://totp/${encodeURIComponent(`${s.general.name} Admin:${req.user.email}`)}?secret=${secret}&issuer=${encodeURIComponent(s.general.name)}`;
  ok(res, { secret, qr: await QRCode.toDataURL(uri, { width: 220, margin: 1 }) });
}
export async function enable2fa(req, res) {
  const u = await User.findById(req.user._id).select('+twoFactor.secret');
  if (u.twoFactor.enabled || !u.twoFactor.secret) fail(409, 'Start the setup again');
  const step = matchTotp(decrypt(u.twoFactor.secret), req.valid.body.code);
  if (!step) fail(400, 'That code is not correct. Check the time on your phone and try again.');
  const codes = Array.from({ length: 8 }, () => randomCode(10));
  await User.updateOne({ _id: u._id }, { 'twoFactor.enabled': true, 'twoFactor.lastStep': step, 'twoFactor.backupCodes': codes.map(sha256) });
  await revokeSessions({ user: u._id, _id: { $ne: req.sessionId } });
  ok(res, { backupCodes: codes }, 'Two-factor authentication is on');
}
export async function disable2fa(req, res) {
  await assertPassword(req.user._id, req.valid.body.password);
  if ((await getSettings()).security.requireAdmin2fa) fail(409, 'Two-factor authentication is required for all administrators');
  await User.updateOne({ _id: req.user._id }, { 'twoFactor.enabled': false, $unset: { 'twoFactor.secret': 1, 'twoFactor.backupCodes': 1, 'twoFactor.lastStep': 1 } });
  ok(res, publicUser(await User.findById(req.user._id).populate('adminRole')), 'Two-factor authentication is off');
}
