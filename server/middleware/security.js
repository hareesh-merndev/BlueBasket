import { rateLimit } from 'express-rate-limit';
import { allowedOrigins, isTest } from '../config/env.js';
import { fail } from '../utils/http.js';

const limiter = (limit, minutes, message) =>
  rateLimit({
    windowMs: minutes * 6e4, limit, standardHeaders: 'draft-7', legacyHeaders: false, skip: () => isTest,
    handler: (req, res) => res.status(429).json({ success: false, code: 'RATE_LIMITED', message }),
  });
export const apiLimiter = limiter(1500, 15, 'Too many requests. Please slow down.');
export const authLimiter = limiter(30, 15, 'Too many attempts. Please try again in 15 minutes.');
export const formLimiter = limiter(20, 60, 'Too many submissions. Please try again later.');

// Paytm posts to these from outside; they are protected by checksum and server-side verification.
const EXTERNAL = new Set(['/api/payments/paytm/callback', '/api/payments/paytm/webhook']);

/**
 * CSRF defence on top of SameSite cookies: state-changing requests need a custom header, which other
 * sites cannot send without passing our CORS check, and any Origin header must be one of ours.
 */
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || EXTERNAL.has(req.path)) return next();
  const origin = req.get('origin');
  if (req.get('x-requested-with') !== 'shop' || (origin && !allowedOrigins.includes(origin))) fail(403, 'Request blocked', 'CSRF');
  return next();
}

/** Rejects MongoDB operators in request bodies, as a second layer behind schema validation. */
export function blockOperators(req, res, next) {
  const bad = (v, depth = 0) =>
    v && typeof v === 'object' && (depth > 12 || Object.entries(v).some(([k, x]) => k.startsWith('$') || k.includes('.') || k === '__proto__' || bad(x, depth + 1)));
  if (!EXTERNAL.has(req.path) && bad(req.body)) fail(400, 'Request contains invalid fields');
  next();
}
