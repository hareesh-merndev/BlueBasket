export class AppError extends Error {
  constructor(status, message, code, details) {
    super(message);
    this.status = status;
    this.code = code || { 400: 'BAD_REQUEST', 401: 'UNAUTHENTICATED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT' }[status] || 'ERROR';
    this.details = details;
  }
}
export const fail = (status, message, code, details) => {
  throw new AppError(status, message, code, details);
};
export const found = (doc, what = 'Item') => doc || fail(404, `${what} not found`);

export const ok = (res, data = null, message = 'OK', meta) => res.json({ success: true, message, data, ...(meta && { meta }) });
export const created = (res, data, message = 'Created') => res.status(201).json({ success: true, message, data });

export async function paginate(model, filter, { page = 1, limit = 20, sort = { createdAt: -1 }, select, populate } = {}) {
  let q = model.find(filter).sort(sort).skip((page - 1) * limit).limit(limit);
  if (select) q = q.select(select);
  if (populate) q = q.populate(populate);
  const [items, total] = await Promise.all([q.lean(), model.countDocuments(filter)]);
  return { items, meta: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } };
}

export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
