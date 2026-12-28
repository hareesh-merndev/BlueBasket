import multer from 'multer';
import { ZodError } from 'zod';
import AuditLog from '../models/AuditLog.js';
import { logger } from '../config/logger.js';
import { AppError, fail } from '../utils/http.js';
import { getSettings } from '../services/settingsService.js';

/** Validates and replaces request parts. Handlers read only the checked values in req.valid. */
export const validate = (shape) => (req, res, next) => {
  req.valid = {};
  for (const [part, schema] of Object.entries(shape)) req.valid[part] = schema.parse(req[part] ?? {});
  next();
};

const upload = (mb, files) => multer({ storage: multer.memoryStorage(), limits: { fileSize: mb * 1024 * 1024, files, fields: 30, parts: 60 } });
export const images = (count = 8) => upload(5, count).array('images', count);
export const csvFile = upload(5, 1).single('file');

/** Records every successful admin change, with who made it and from where. */
export const auditTrail = (req, res, next) => {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.on('finish', () => {
      if (res.statusCode >= 400 || !req.user) return;
      AuditLog.create({
        kind: 'admin', action: `${req.method} ${req.baseUrl}${req.route?.path === '/' ? '' : req.route?.path || ''}`, user: req.user._id, email: req.user.email,
        target: Object.values(req.params || {}).join(', '), details: Object.keys(req.body || {}).join(', ').slice(0, 300),
        ip: req.ip, userAgent: (req.get('user-agent') || '').slice(0, 300),
      }).catch((err) => logger.error({ err }, 'Audit log failed'));
    });
  }
  next();
};

export const maintenanceGuard = async (req, res, next) => {
  const s = await getSettings();
  if (s.website.maintenance.enabled) fail(503, s.website.maintenance.message, 'MAINTENANCE');
  next();
};

export const notFound = (req) => fail(404, `No route for ${req.method} ${req.path}`);

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  let status = 500;
  let message = 'Something went wrong on our side. Please try again.';
  let code = 'SERVER_ERROR';
  let details;
  if (err instanceof AppError) ({ status, message, code, details } = err);
  else if (err instanceof ZodError) {
    status = 400; code = 'VALIDATION';
    details = err.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    message = details[0]?.message || 'Please check the form';
  } else if (err.name === 'ValidationError') {
    status = 400; code = 'VALIDATION';
    details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    message = details[0]?.message;
  } else if (err.code === 11000) {
    status = 409; code = 'DUPLICATE';
    message = `That ${Object.keys(err.keyPattern || { value: 1 })[0].split('.').pop()} is already in use`;
  } else if (err instanceof multer.MulterError) {
    status = 400; code = 'INVALID_FILE';
    message = err.code === 'LIMIT_FILE_SIZE' ? 'Files must be smaller than 5 MB' : 'Too many files or an unexpected file field';
  } else if (err.name === 'CastError') { status = 400; code = 'BAD_REQUEST'; message = 'Invalid identifier'; }
  else if (err.name === 'VersionError') { status = 409; code = 'CONFLICT'; message = 'This was changed by someone else. Please reload and try again.'; }
  else if (err.type?.startsWith('entity.') || (err.status >= 400 && err.status < 500)) { status = err.status || 400; code = 'BAD_REQUEST'; message = 'The request could not be read'; }

  if (status >= 500) (req.log || logger).error({ err }, 'Request failed');
  if (res.headersSent) return res.end();
  return res.status(status).json({ success: false, code, message, ...(details && { details }) });
}
