import mongoose from 'mongoose';

// One document per signed-in device. Refresh tokens are stored only as hashes.
const schema = new mongoose.Schema(
  {
    user: { type: mongoose.Types.ObjectId, ref: 'User', required: true, index: true },
    audience: { type: String, enum: ['customer', 'admin'], required: true },
    tokenHash: { type: String, required: true },
    previousHash: String,
    rotatedAt: { type: Date, default: Date.now },
    ip: String,
    userAgent: String,
    revokedAt: Date,
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('Session', schema);
