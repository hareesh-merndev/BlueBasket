import net from 'node:net';
import User from '../models/User.js';
import Session from '../models/Session.js';
import { SUPER_ONLY } from '../config/permissions.js';
import { fail } from '../utils/http.js';
import { COOKIES, verifyAccess } from '../services/tokenService.js';
import { getSettings } from '../services/settingsService.js';

/** Loads the signed-in user, or returns null. Checking the session means sign-out works immediately. */
async function load(req, audience) {
  const token = req.cookies[COOKIES[audience].access];
  if (!token) return null;
  let claims;
  try { claims = verifyAccess(token, audience); } catch { return null; }
  const [user, session] = await Promise.all([
    User.findById(claims.sub).populate('adminRole'),
    Session.exists({ _id: claims.sid, user: claims.sub, audience, revokedAt: null }),
  ]);
  if (!user || !session || user.status !== 'active') return null;
  if (audience === 'admin' && !isStaff(user)) return null;
  req.user = user;
  req.sessionId = claims.sid;
  return user;
}

export const isStaff = (u) => u.role === 'admin' || u.role === 'superadmin';

export const requireCustomer = async (req, res, next) => {
  if (!(await load(req, 'customer'))) fail(401, 'Please sign in to continue');
  next();
};
export const optionalCustomer = async (req, res, next) => { await load(req, 'customer'); next(); };

export const requireStaff = async (req, res, next) => {
  if (!(await load(req, 'admin'))) fail(401, 'Please sign in to the admin dashboard');
  const s = await getSettings();
  // Until two-factor is set up, only the account's own security routes are open.
  if (s.security.requireAdmin2fa && !req.user.twoFactor.enabled && !req.originalUrl.startsWith('/api/admin/me')) {
    fail(403, 'Set up two-factor authentication to continue', 'TWO_FACTOR_SETUP_REQUIRED');
  }
  next();
};

export const permissionsOf = (user) => (user.role === 'superadmin' ? ['*'] : (user.adminRole?.permissions || []).filter((p) => !SUPER_ONLY.includes(p)));
export const can = (user, permission) => {
  const list = permissionsOf(user);
  return list.includes('*') || list.includes(permission);
};
/** Allows the request when the admin holds any one of the listed permissions. */
export const requirePermission = (...any) => (req, res, next) => {
  if (!any.some((p) => can(req.user, p))) fail(403, 'You do not have permission to do this');
  next();
};

export function ipAllowed(ip, list) {
  if (!list?.length) return true;
  const block = new net.BlockList();
  const type = (a) => (net.isIPv6(a) ? 'ipv6' : 'ipv4');
  for (const entry of list) {
    const [addr, bits] = entry.split('/');
    if (bits) block.addSubnet(addr, Number(bits), type(addr)); else block.addAddress(addr, type(addr));
  }
  const clean = ip.replace(/^::ffff:/, '');
  return block.check(clean, type(clean));
}
export const adminIpGuard = async (req, res, next) => {
  const s = await getSettings();
  if (!ipAllowed(req.ip, s.security.adminIpAllowlist)) fail(403, 'Admin access is not allowed from this network', 'IP_BLOCKED');
  next();
};
