import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, lowercase: true, trim: true, unique: true },
    phone: { type: String, trim: true, default: '' },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['customer', 'admin', 'superadmin'], default: 'customer', index: true },
    adminRole: { type: mongoose.Types.ObjectId, ref: 'AdminRole' },
    status: { type: String, enum: ['active', 'inactive', 'blocked', 'deleted'], default: 'active', index: true },
    blockReason: String,
    emailVerified: { type: Boolean, default: false },
    avatar: { url: String, publicId: String },
    preferences: { paymentMethod: { type: String, enum: ['PAYTM', 'COD', ''], default: '' } },
    verifyToken: { type: { _id: false, hash: String, expiresAt: Date }, select: false },
    resetToken: { type: { _id: false, hash: String, expiresAt: Date }, select: false },
    failedLogins: { type: Number, default: 0 },
    lockUntil: Date,
    lastLoginAt: Date,
    twoFactor: {
      enabled: { type: Boolean, default: false },
      secret: { type: String, select: false },
      lastStep: { type: Number, select: false },
      backupCodes: { type: [String], select: false },
    },
  },
  { timestamps: true },
);
schema.index({ role: 1, createdAt: -1 });

export default mongoose.model('User', schema);
