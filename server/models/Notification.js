import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    user: { type: mongoose.Types.ObjectId, ref: 'User' }, // set for customer notifications
    permission: String, // set for admin notifications: shown to admins holding this permission
    type: { type: String, enum: ['order', 'payment', 'delivery', 'return', 'stock', 'support', 'review', 'account'], required: true },
    title: { type: String, required: true },
    message: { type: String, default: '' },
    link: { type: String, default: '' },
    readBy: [{ type: mongoose.Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true },
);
schema.index({ user: 1, createdAt: -1 });
schema.index({ permission: 1, createdAt: -1 });
schema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 180 });

export default mongoose.model('Notification', schema);
