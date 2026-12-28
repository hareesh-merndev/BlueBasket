import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    product: { type: mongoose.Types.ObjectId, ref: 'Product', required: true },
    user: { type: mongoose.Types.ObjectId, ref: 'User', required: true },
    order: { type: mongoose.Types.ObjectId, ref: 'Order' },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String, default: '', maxlength: 120 },
    body: { type: String, default: '', maxlength: 3000 },
    images: [{ _id: false, url: String, publicId: String }],
    verifiedPurchase: { type: Boolean, default: false },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
    reports: [{ _id: false, user: { type: mongoose.Types.ObjectId, ref: 'User' }, reason: String, at: { type: Date, default: Date.now } }],
  },
  { timestamps: true },
);
schema.index({ product: 1, user: 1 }, { unique: true });
schema.index({ product: 1, status: 1, createdAt: -1 });

export default mongoose.model('Review', schema);
