import net from 'node:net';
import { z } from 'zod';
import { PERMISSION_KEYS } from '../config/permissions.js';
import { ORDER_STATUSES, PAYMENT_STATUSES } from '../models/Order.js';
import { email, href, id, image, money, paging, password, phone, text } from './shared.js';

const search = { ...paging, search: text(100).optional() };
const date = z.coerce.date();
const sku = z.string().trim().toUpperCase().regex(/^[A-Z0-9._-]{2,40}$/, 'SKU can use letters, numbers, dot, dash and underscore');

export const product = z.object({
  name: text(200, 2), description: text(10000).default(''), brand: text(80).default(''), sku, category: id,
  images: z.array(image).max(10).default([]), mrp: money, price: money, taxClass: text(60).default(''),
  stock: z.number().int().min(0).max(1e7).default(0), lowStockThreshold: z.number().int().min(0).max(1e6).default(5),
  variants: z.array(z.object({
    _id: id.optional(), sku, color: text(40).default(''), size: text(40).default(''),
    price: money.nullish().transform((v) => v ?? undefined), mrp: money.nullish().transform((v) => v ?? undefined), stock: z.number().int().min(0).max(1e7).default(0),
  })).max(100).default([]),
  specifications: z.array(z.object({ name: text(100, 1), value: text(500, 1) })).max(60).default([]),
  flashDeal: z.object({ price: z.number().min(0.01), startsAt: date, endsAt: date }).refine((f) => f.endsAt > f.startsAt, 'The flash deal must end after it starts').nullish(),
  featured: z.boolean().default(false), specialOffer: z.boolean().default(false), active: z.boolean().default(true),
  seo: z.object({ title: text(120).default(''), description: text(300).default('') }).default({ title: '', description: '' }),
})
  .refine((p) => p.price <= p.mrp, { path: ['price'], message: 'Selling price cannot be more than MRP' })
  .refine((p) => p.variants.every((v) => v.color || v.size), { path: ['variants'], message: 'Every variant needs a colour or a size' })
  .refine((p) => new Set(p.variants.map((v) => `${v.color}|${v.size}`.toLowerCase())).size === p.variants.length, { path: ['variants'], message: 'Two variants have the same colour and size' })
  .refine((p) => new Set([...p.variants.map((v) => v.sku), p.sku]).size === p.variants.length + 1, { path: ['variants'], message: 'Every SKU must be different' });
export const productList = z.object({ ...search, category: id.optional(), active: z.enum(['true', 'false']).optional(), stock: z.enum(['low', 'out']).optional() });
export const active = z.object({ active: z.boolean() });

export const category = z.object({
  name: text(80, 2), description: text(500).default(''), parent: id.nullish().transform((v) => v || null),
  image: image.nullish(), visible: z.boolean().default(true), sortOrder: z.number().int().min(-1000).max(1000).default(0),
});

export const orderList = z.object({
  ...search, status: z.enum(ORDER_STATUSES).optional(), paymentStatus: z.enum(PAYMENT_STATUSES).optional(), paymentMethod: z.enum(['PAYTM', 'COD', 'NONE']).optional(),
  queue: z.enum(['cancellations', 'returns', 'refunds']).optional(), from: date.optional(), to: date.optional(),
});
export const advance = z.object({
  status: z.enum(ORDER_STATUSES), note: text(500).optional(), courier: text(80).optional(), trackingNumber: text(80).optional(), trackingUrl: href.optional(),
});
export const shipment = z.object({ courier: text(80, 2), trackingNumber: text(80, 2), trackingUrl: href.optional() });
export const decision = z.object({ approve: z.boolean(), note: text(500).default('') });
export const returnStep = z.object({ action: z.enum(['approve', 'reject', 'receive']), note: text(500).default(''), refundAmount: money.optional(), restock: z.boolean().default(true) });
export const refund = z.object({ amount: z.number().min(0.01).max(1e8), reason: text(300, 3), reference: text(100).optional() });
export const adminCancel = z.object({ reason: text(500, 3) });

export const customerList = z.object({ ...search, status: z.enum(['active', 'inactive', 'blocked', 'deleted']).optional() });
export const customerStatus = z.object({ status: z.enum(['active', 'inactive', 'blocked']), reason: text(300).default('') });

export const coupon = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,20}$/, 'Use 3 to 20 letters and numbers'), description: text(200).default(''),
  type: z.enum(['percent', 'fixed']), value: z.number().min(0.01).max(1e7), minOrder: money.default(0), maxDiscount: money.default(0),
  usageLimit: z.number().int().min(0).default(0), perUserLimit: z.number().int().min(0).default(1), startsAt: date, expiresAt: date,
  userEmails: z.array(email).max(200).default([]), categories: z.array(id).max(100).default([]), showInStore: z.boolean().default(true), active: z.boolean().default(true),
})
  .refine((c) => c.type !== 'percent' || c.value <= 100, { path: ['value'], message: 'A percentage cannot be more than 100' })
  .refine((c) => c.expiresAt > c.startsAt, { path: ['expiresAt'], message: 'The coupon must expire after it starts' });
export const list = z.object(search);

export const adjust = z.object({
  product: id, variantId: id.nullish().transform((v) => v || null), mode: z.enum(['add', 'remove', 'set']), quantity: z.number().int().min(0).max(1e7), note: text(300, 3),
});
export const inventoryList = z.object({ ...search, stock: z.enum(['low', 'out', 'in']).optional() });
export const inventoryLogs = z.object({ ...paging, product: id.optional(), reason: text(30).optional() });

export const reviewList = z.object({ ...paging, status: z.enum(['pending', 'approved', 'rejected']).optional(), reported: z.enum(['true']).optional() });
export const reviewStatus = z.object({ status: z.enum(['approved', 'rejected']) });

const ticketStatus = z.enum(['Open', 'In Progress', 'Waiting for Customer', 'Resolved', 'Closed']);
export const ticketList = z.object({ ...search, status: ticketStatus.optional() });
export const ticketUpdate = z.object({ status: ticketStatus });

export const adminUser = z.object({ name: text(80, 2), email, phone: phone.or(z.literal('')).default(''), password, role: z.enum(['admin', 'superadmin']), adminRole: id.nullish() })
  .refine((u) => u.role === 'superadmin' || u.adminRole, { path: ['adminRole'], message: 'Choose a role' });
export const adminUserEdit = z.object({ name: text(80, 2), role: z.enum(['admin', 'superadmin']), adminRole: id.nullish(), status: z.enum(['active', 'inactive']), password: password.optional() })
  .refine((u) => u.role === 'superadmin' || u.adminRole, { path: ['adminRole'], message: 'Choose a role' });
export const role = z.object({ name: text(50, 2), permissions: z.array(z.enum(PERMISSION_KEYS)).min(1, 'Choose at least one permission') });

export const enable2fa = z.object({ code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code') });
export const auditList = z.object({ ...search, kind: z.enum(['auth', 'admin']).optional(), failed: z.enum(['true']).optional() });
export const dashboard = z.object({ days: z.coerce.number().int().refine((n) => [7, 30, 90, 365].includes(n)).default(30) });

/* settings, one schema per section */
const link = z.object({ label: text(60, 1), url: href });
const timezone = z.string().max(60).refine((t) => { try { new Intl.DateTimeFormat('en', { timeZone: t }); return true; } catch { return false; } }, 'Unknown timezone');
const cidr = z.string().trim().refine((v) => {
  const [a, bits, extra] = v.split('/');
  const f = net.isIP(a);
  return f && !extra && (bits === undefined || (/^\d+$/.test(bits) && Number(bits) <= (f === 4 ? 32 : 128)));
}, 'Enter an IP address or a range such as 203.0.113.0/24');
const maybeImage = image.nullish().transform((v) => v || undefined);
export const settings = {
  general: z.object({
    name: text(60, 2), logo: maybeImage, favicon: maybeImage, email, phone: text(20), address: text(400), state: text(60),
    currency: z.enum(['INR', 'USD', 'EUR', 'GBP', 'AED']), timezone, description: text(300),
  }),
  payment: z.object({
    paytmEnabled: z.boolean(), codEnabled: z.boolean(), environment: z.enum(['staging', 'production']),
    payWindowMinutes: z.number().int().min(15).max(1440), codMaxAmount: money, codFee: money, autoRefund: z.boolean(),
  }),
  shipping: z.object({
    charge: money, freeAbove: money, estimateMinDays: z.number().int().min(0).max(60), estimateMaxDays: z.number().int().min(0).max(90), serviceMode: z.enum(['all', 'list']),
    pincodes: z.array(z.string().regex(/^[1-9]\d{1,5}$/, 'PIN codes are 6 digits; prefixes are 2 to 5')).max(20000),
    providerName: text(80), trackingUrlTemplate: href, returnWindowDays: z.number().int().min(0).max(90),
  }).refine((s) => s.estimateMaxDays >= s.estimateMinDays, { path: ['estimateMaxDays'], message: 'The latest day must not be before the earliest day' }),
  tax: z.object({
    enabled: z.boolean(), gstin: z.string().trim().toUpperCase().regex(/^(\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d])?$/, 'Enter a valid 15-character GSTIN'), legalName: text(120),
    defaultRate: z.number().min(0).max(100), pricesIncludeTax: z.boolean(), classes: z.array(z.object({ name: text(60, 1), rate: z.number().min(0).max(100) })).max(30),
    invoicePrefix: z.string().trim().regex(/^[A-Za-z0-9-]{1,12}$/), invoiceNote: text(400),
  }),
  email: z.object({
    host: text(200), port: z.number().int().min(1).max(65535), user: text(200), password: z.string().max(300).optional(), from: text(200),
    templates: z.object({ orderConfirmation: z.boolean(), paymentConfirmation: z.boolean(), shipping: z.boolean(), orderNote: text(500) }),
  }),
  security: z.object({ adminIpAllowlist: z.array(cidr).max(100), requireAdmin2fa: z.boolean() }),
  website: z.object({
    announcement: text(200),
    banners: z.array(z.object({ _id: id.optional(), image: maybeImage, title: text(100), subtitle: text(200), cta: text(40), url: href, theme: z.enum(['blue', 'navy', 'sky', 'amber']), active: z.boolean() })).max(12),
    promos: z.array(z.object({ title: text(80, 1), text: text(200), url: href })).max(8), navLinks: z.array(link).max(12), footerLinks: z.array(link).max(20),
    footerText: text(300), social: z.object({ facebook: href, instagram: href, x: href, youtube: href }),
    seo: z.object({ title: text(120), description: text(300), image: text(600) }), maintenance: z.object({ enabled: z.boolean(), message: text(300) }),
    faqs: z.array(z.object({ question: text(200, 3), answer: text(2000, 3) })).max(50),
    policies: z.object({ returns: text(20000), shipping: text(20000), privacy: text(20000), terms: text(20000) }),
  }),
};
