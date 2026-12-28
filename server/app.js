import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import mongoose from 'mongoose';
import { allowedOrigins, env } from './config/env.js';
import { logger } from './config/logger.js';
import { apiLimiter, blockOperators, csrfGuard } from './middleware/security.js';
import { errorHandler, maintenanceGuard, notFound, validate } from './middleware/common.js';
import { params } from './validators/shared.js';
import { productPreview, robots, sitemap, storeSettings } from './controllers/catalogueController.js';
import * as shop from './routes/shop.js';
import adminRoutes from './routes/admin.js';
import { UPLOAD_DIR } from './services/uploadService.js';

const app = express();
app.set('trust proxy', env.TRUST_PROXY);
app.set('query parser', 'simple'); // keeps query values as plain strings, never nested objects
app.disable('x-powered-by');

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: allowedOrigins, credentials: true, allowedHeaders: ['Content-Type', 'X-Requested-With'], maxAge: 600 }));
app.use(compression());
app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === '/api/health' } }));

app.get('/api/health', (req, res) => {
  const db = mongoose.connection.readyState === 1;
  res.status(db ? 200 : 503).json({ success: db, message: db ? 'OK' : 'Database unavailable', data: { uptime: Math.round(process.uptime()) } });
});
app.use('/uploads', express.static(UPLOAD_DIR, { index: false, dotfiles: 'deny', maxAge: '7d', setHeaders: (res) => res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'") }));
app.get('/sitemap.xml', sitemap);
app.get('/robots.txt', robots);

app.use('/api', apiLimiter);
app.use(cookieParser(), express.json({ limit: '1mb' }), express.urlencoded({ extended: false, limit: '100kb' }));
app.use(csrfGuard, blockOperators);
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

app.get('/api/settings', storeSettings);
app.get('/api/seo/product/:slug', validate({ params: params('slug') }), productPreview);
app.use('/api/admin', adminRoutes);
app.use('/api/auth', shop.authRoutes);
app.use('/api/payments', shop.paymentRoutes); // Paytm callbacks must work even in maintenance mode
app.use('/api', maintenanceGuard);
app.use('/api/users', shop.userRoutes);
app.use('/api/products', shop.productRoutes);
app.use('/api/categories', shop.categoryRoutes);
app.use('/api/cart', shop.cartRoutes);
app.use('/api/wishlist', shop.wishlistRoutes);
app.use('/api/orders', shop.orderRoutes);
app.use('/api/coupons', shop.couponRoutes);
app.use('/api/reviews', shop.reviewRoutes);
app.use('/api/addresses', shop.addressRoutes);
app.use('/api/notifications', shop.notificationRoutes);
app.use('/api/support', shop.supportRoutes);

app.use(notFound);
app.use(errorHandler);
export default app;
