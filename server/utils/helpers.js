import { randomCode } from './crypto.js';

export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export const sum = (list, fn) => round2(list.reduce((n, x) => n + fn(x), 0));

export const slugify = (s) =>
  s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90) || 'item';

export async function uniqueSlug(model, text, excludeId) {
  const base = slugify(text);
  let slug = base;
  while (await model.exists({ slug, ...(excludeId && { _id: { $ne: excludeId } }) })) slug = `${base}-${randomCode(4).toLowerCase()}`;
  return slug;
}

export const datedCode = (prefix) => `${prefix}${new Date().toISOString().slice(2, 10).replaceAll('-', '')}${randomCode(6)}`;
export const addDays = (d, n) => new Date(new Date(d).getTime() + n * 864e5);
export const sameId = (a, b) => String(a ?? '') === String(b ?? '');
export const escapeHtml = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
