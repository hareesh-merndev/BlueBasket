import { z } from 'zod';
import { email, id, paging, password, phone, pincode, text } from './shared.js';

/* accounts */
export const register = z.object({ name: text(80, 2), email, phone: phone.or(z.literal('')).optional(), password });
export const login = z.object({ email, password: z.string().min(1).max(200) });
export const twoFactor = z.object({ challenge: z.string().max(1000), code: z.string().trim().min(6).max(12) });
export const tokenBody = z.object({ token: z.string().min(20).max(200) });
export const emailBody = z.object({ email });
export const reset = z.object({ token: z.string().min(20).max(200), password });
export const profile = z.object({
  name: text(80, 2).optional(), phone: phone.or(z.literal('')).optional(), paymentMethod: z.enum(['PAYTM', 'COD', '']).optional(),
});
export const changePassword = z.object({ currentPassword: z.string().min(1).max(200), newPassword: password });
export const passwordOnly = z.object({ password: z.string().min(1).max(200) });
export const address = z.object({
  fullName: text(80, 2), phone, line1: text(150, 3), line2: text(150).default(''), landmark: text(100).default(''),
  city: text(60, 2), state: text(60, 2), pincode, label: z.enum(['Home', 'Work', 'Other']).default('Home'), isDefault: z.boolean().default(false),
});

/* catalogue */
export const productList = z.object({
  ...paging, limit: z.coerce.number().int().min(1).max(60).default(20),
  q: text(100).optional(), category: text(120).optional(), brand: text(500).optional(),
  minPrice: z.coerce.number().min(0).optional(), maxPrice: z.coerce.number().min(0).optional(),
  rating: z.coerce.number().min(1).max(5).optional(), discount: z.coerce.number().min(0).max(100).optional(),
  inStock: z.enum(['true', 'false']).optional(),
  collection: z.enum(['featured', 'offers', 'flash', 'new', 'bestselling', 'trending']).optional(),
  sort: z.enum(['relevance', 'price-asc', 'price-desc', 'popularity', 'newest', 'rating', 'discount']).default('relevance'),
  ids: z.string().max(1500).optional(),
});
export const suggest = z.object({ q: text(100, 1) });
export const pinQuery = z.object({ pincode });

/* cart and checkout */
const line = z.object({ product: id, variantId: id.nullish().transform((v) => v || null), quantity: z.number().int().min(1).max(10) });
export const cartItem = line;
export const cartQty = z.object({ quantity: z.number().int().min(1).max(10) });
export const cartMerge = z.object({ items: z.array(line).max(50) });
export const couponCode = z.object({ code: text(40, 1) });
export const quoteBody = z.object({
  items: z.array(line).max(50).optional(), couponCode: text(40).optional(), pincode: pincode.optional(), paymentMethod: z.enum(['PAYTM', 'COD']).optional(),
});
export const placeOrder = z.object({
  items: z.array(line).min(1).max(50).optional(), addressId: id, paymentMethod: z.enum(['PAYTM', 'COD']), couponCode: text(40).optional(),
  expectedTotal: z.number().min(0), idempotencyKey: z.string().regex(/^[\w-]{16,64}$/),
});
export const orderList = z.object({ ...paging, limit: z.coerce.number().int().min(1).max(50).default(10) });
export const reason = z.object({ reason: text(500, 3) });
export const returnBody = z.object({
  kind: z.enum(['Return', 'Replacement']), reason: text(1000, 5),
  items: z.array(z.object({ itemId: id, quantity: z.number().int().min(1).max(10) })).min(1).max(50),
});
export const startPayment = z.object({ orderNumber: text(40, 5) });

/* reviews and support */
export const review = z.object({ product: id, rating: z.coerce.number().int().min(1).max(5), title: text(120).default(''), body: text(3000).default('') });
export const contact = z.object({
  name: text(80, 2), email, topic: z.enum(['Order', 'Payment', 'Return', 'Product', 'Account', 'Other']).default('Other'),
  subject: text(150, 3), message: text(5000, 10), orderNumber: text(40).optional(),
});
export const reply = z.object({ message: text(5000, 1) });
