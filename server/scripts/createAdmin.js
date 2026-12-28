// Creates the first Super Admin:
//   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='...' ADMIN_NAME='Your Name' npm run create-admin
import mongoose from 'mongoose';
import { connectDb, syncIndexes } from '../config/db.js';
import { ensureRoles } from '../services/setupService.js';
import { hashPassword } from '../controllers/authController.js';
import { email as emailRule, password as passwordRule } from '../validators/shared.js';
import User from '../models/User.js';

const email = emailRule.parse(process.env.ADMIN_EMAIL || '');
const password = passwordRule.parse(process.env.ADMIN_PASSWORD || '');
await connectDb();
await syncIndexes();
await ensureRoles();
if (await User.exists({ email })) console.log(`${email} already has an account. Nothing was changed.`);
else {
  await User.create({ name: process.env.ADMIN_NAME || 'Store Owner', email, role: 'superadmin', emailVerified: true, passwordHash: await hashPassword(password) });
  console.log(`Super Admin created: ${email}`);
}
await mongoose.disconnect();
