import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    user: { type: mongoose.Types.ObjectId, ref: 'User', required: true, unique: true },
    items: [
      {
        product: { type: mongoose.Types.ObjectId, ref: 'Product', required: true },
        variantId: { type: mongoose.Types.ObjectId, default: null },
        quantity: { type: Number, required: true, min: 1, max: 10 },
      },
    ],
    couponCode: { type: String, default: '' },
  },
  { timestamps: true },
);

export default mongoose.model('Cart', schema);
