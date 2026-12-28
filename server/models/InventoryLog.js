import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    product: { type: mongoose.Types.ObjectId, ref: 'Product', required: true },
    variantId: { type: mongoose.Types.ObjectId, default: null },
    sku: String,
    change: { type: Number, required: true },
    stockAfter: Number,
    reason: { type: String, enum: ['order', 'cancellation', 'payment-expired', 'return', 'replacement', 'adjustment', 'initial', 'import'], required: true },
    note: String,
    order: { type: mongoose.Types.ObjectId, ref: 'Order' },
    by: { type: mongoose.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
schema.index({ product: 1, createdAt: -1 });
schema.index({ createdAt: -1 });

export default mongoose.model('InventoryLog', schema);
