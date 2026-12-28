import { z } from 'zod';

export const id = z.string().regex(/^[0-9a-f]{24}$/i, 'Invalid identifier');
export const text = (max, min = 0) => z.string().trim().min(min, min ? 'This field is required' : undefined).max(max);
export const email = z.string().trim().toLowerCase().max(150).email('Enter a valid email address');
export const phone = z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number');
export const pincode = z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a valid 6-digit PIN code');
export const password = z.string().min(8, 'Use at least 8 characters').max(72, 'Use at most 72 characters')
  .regex(/[a-z]/i, 'Include at least one letter').regex(/\d/, 'Include at least one number');
export const queryBool = z.enum(['true', 'false']).transform((v) => v === 'true');
export const money = z.coerce.number().min(0).max(1e8);
export const paging = { page: z.coerce.number().int().min(1).max(5000).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) };
export const image = z.object({
  url: z.string().max(600).regex(/^(https:\/\/|\/uploads\/)/, 'Invalid image address'),
  publicId: z.string().max(300).optional(), alt: z.string().max(200).optional(),
});
// Store links: a path on this site, or a normal web address. Blocks javascript: links.
export const href = z.string().trim().max(500).regex(/^(\/(?!\/)|https?:\/\/|mailto:|tel:|$)/, 'Use a link starting with / or https://');
export const params = (...names) => z.object(Object.fromEntries(names.map((n) => [n, n.endsWith('d') ? id : text(120, 1)])));
