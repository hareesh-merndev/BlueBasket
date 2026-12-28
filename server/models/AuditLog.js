import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['auth', 'admin'], required: true },
    action: { type: String, required: true },
    success: { type: Boolean, default: true },
    user: { type: mongoose.Types.ObjectId, ref: 'User' },
    email: String,
    audience: String,
    target: String,
    details: String,
    ip: String,
    userAgent: String,
  },
  { timestamps: true },
);
schema.index({ kind: 1, createdAt: -1 });
schema.index({ user: 1, createdAt: -1 });

export default mongoose.model('AuditLog', schema);
