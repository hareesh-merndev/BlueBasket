import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from './logger.js';

mongoose.set('strictQuery', true);

export async function connectDb(uri = env.MONGODB_URI) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  // Checkout uses multi-document transactions, which need a replica set (Atlas always is one).
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid') {
    throw new Error('MongoDB must run as a replica set (Atlas does by default). See docs/DATABASE.md.');
  }
  // Unique indexes guard payments and orders, so wait for them before taking requests.
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  logger.info('MongoDB connected');
}

export const syncIndexes = () => Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
