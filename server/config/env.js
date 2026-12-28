import 'dotenv/config';
import { z } from 'zod';

const optional = z.string().trim().optional().transform((v) => v || undefined);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(5000),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  ADMIN_URL: z.string().url().default('http://localhost:5174/admin'),
  API_PUBLIC_URL: z.string().url().default('http://localhost:5000'),
  CORS_ORIGINS: z.string().default(''),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_CHALLENGE_SECRET: z.string().min(32, 'JWT_CHALLENGE_SECRET must be at least 32 characters'),
  ENCRYPTION_KEY: z.string().regex(/^[0-9a-f]{64}$/i, 'ENCRYPTION_KEY must be 64 hex characters'),
  ACCESS_TOKEN_MINUTES: z.coerce.number().default(15),
  REFRESH_TOKEN_DAYS: z.coerce.number().default(30),
  ADMIN_REFRESH_TOKEN_HOURS: z.coerce.number().default(12),

  CLOUDINARY_CLOUD_NAME: optional,
  CLOUDINARY_API_KEY: optional,
  CLOUDINARY_API_SECRET: optional,

  SMTP_HOST: optional,
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: optional,
  SMTP_PASS: optional,
  MAIL_FROM: optional,

  PAYTM_STAGING_MID: optional,
  PAYTM_STAGING_KEY: optional,
  PAYTM_STAGING_WEBSITE: z.string().default('WEBSTAGING'),
  PAYTM_PRODUCTION_MID: optional,
  PAYTM_PRODUCTION_KEY: optional,
  PAYTM_PRODUCTION_WEBSITE: z.string().default('DEFAULT'),
  // Honoured only when NODE_ENV=test, so a deployed server can never be pointed at a fake gateway.
  PAYTM_TEST_HOST: optional,
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  throw new Error(`Invalid environment configuration:\n${lines}\nSee .env.example.`);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
export const allowedOrigins = [
  ...new Set([
    new URL(env.CLIENT_URL).origin,
    new URL(env.ADMIN_URL).origin,
    ...env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  ]),
];
