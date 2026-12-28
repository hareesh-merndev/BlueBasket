import mongoose from 'mongoose';
import { env } from './config/env.js';
import { connectDb } from './config/db.js';
import { logger } from './config/logger.js';
import { ensureRoles } from './services/setupService.js';
import { reconcile } from './services/paymentService.js';
import app from './app.js';

await connectDb();
await ensureRoles();
const server = app.listen(env.PORT, () => logger.info(`API listening on port ${env.PORT} (${env.NODE_ENV})`));

// Follows up unpaid orders and pending refunds. Every step is guarded, so extra instances are harmless.
let running = false;
const timer = setInterval(async () => {
  if (running) return;
  running = true;
  try { await reconcile(); } catch (err) { logger.error({ err }, 'Reconciliation failed'); } finally { running = false; }
}, 60_000);

async function stop(signal) {
  logger.info(`${signal} received, shutting down`);
  clearInterval(timer);
  setTimeout(() => process.exit(1), 10_000).unref();
  await new Promise((done) => { server.close(done); });
  await mongoose.disconnect();
  process.exit(0);
}
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('SIGINT', () => stop('SIGINT'));
process.on('unhandledRejection', (err) => logger.error({ err }, 'Unhandled rejection'));
