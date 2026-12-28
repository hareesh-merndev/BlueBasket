import jwt from 'jsonwebtoken';
import Session from '../models/Session.js';
import { env, isProd } from '../config/env.js';
import { fail } from '../utils/http.js';
import { randomToken, sha256 } from '../utils/crypto.js';

// Customers and administrators use different cookies, so one login never unlocks the other app.
export const COOKIES = {
  customer: { access: 'shop_at', refresh: 'shop_rt' },
  admin: { access: 'admin_at', refresh: 'admin_rt' },
};
const ROTATION_GRACE_MS = 10_000;

const lifetime = (audience) => (audience === 'admin' ? env.ADMIN_REFRESH_TOKEN_HOURS * 36e5 : env.REFRESH_TOKEN_DAYS * 864e5);
const base = () => ({ httpOnly: true, secure: isProd || env.COOKIE_SAMESITE === 'none', sameSite: env.COOKIE_SAMESITE });

const signAccess = (session) =>
  jwt.sign({ sub: String(session.user), sid: String(session._id) }, env.JWT_ACCESS_SECRET, {
    audience: session.audience, expiresIn: env.ACCESS_TOKEN_MINUTES * 60, algorithm: 'HS256',
  });
export const verifyAccess = (token, audience) => jwt.verify(token, env.JWT_ACCESS_SECRET, { audience, algorithms: ['HS256'] });

export const signChallenge = (userId) => jwt.sign({ sub: String(userId) }, env.JWT_CHALLENGE_SECRET, { expiresIn: 300, audience: '2fa' });
export const verifyChallenge = (token) => {
  try {
    return jwt.verify(token, env.JWT_CHALLENGE_SECRET, { audience: '2fa', algorithms: ['HS256'] }).sub;
  } catch {
    return fail(401, 'This sign-in attempt expired. Please sign in again.');
  }
};

function setCookies(res, session, refresh) {
  const names = COOKIES[session.audience];
  res.cookie(names.access, signAccess(session), { ...base(), path: '/api', maxAge: env.ACCESS_TOKEN_MINUTES * 6e4 });
  if (refresh) res.cookie(names.refresh, refresh, { ...base(), path: '/api/auth', maxAge: session.expiresAt - Date.now() });
}
export function clearCookies(res, audience) {
  res.clearCookie(COOKIES[audience].access, { ...base(), path: '/api' });
  res.clearCookie(COOKIES[audience].refresh, { ...base(), path: '/api/auth' });
}

export async function startSession(req, res, user, audience) {
  const secret = randomToken();
  const session = await Session.create({
    user: user._id, audience, tokenHash: sha256(secret), ip: req.ip,
    userAgent: (req.get('user-agent') || '').slice(0, 300), expiresAt: new Date(Date.now() + lifetime(audience)),
  });
  setCookies(res, session, `${session._id}.${secret}`);
  return session;
}

/** Swaps the refresh token for a new one. Reusing an old token means it leaked, so the session ends. */
export async function rotateSession(req, res, audience) {
  const [id, secret] = String(req.cookies[COOKIES[audience].refresh] || '').split('.');
  const deny = () => { clearCookies(res, audience); fail(401, 'Your session has ended. Please sign in again.'); };
  if (!/^[0-9a-f]{24}$/.test(id) || !secret) deny();

  const hash = sha256(secret);
  const next = randomToken();
  const live = { _id: id, audience, revokedAt: null, expiresAt: { $gt: new Date() } };
  const rotated = await Session.findOneAndUpdate(
    { ...live, tokenHash: hash },
    { tokenHash: sha256(next), previousHash: hash, rotatedAt: new Date(), ip: req.ip },
    { returnDocument: 'after' },
  );
  if (rotated) { setCookies(res, rotated, `${id}.${next}`); return rotated; }

  const session = await Session.findOne(live);
  if (session?.previousHash === hash) {
    // Two tabs refreshing together: accept the older token briefly, without issuing another refresh token.
    if (Date.now() - session.rotatedAt < ROTATION_GRACE_MS) { setCookies(res, session); return session; }
    await Session.updateOne({ _id: id }, { revokedAt: new Date() });
  }
  return deny();
}

export const revokeSessions = (filter) => Session.updateMany({ ...filter, revokedAt: null }, { revokedAt: new Date() });
