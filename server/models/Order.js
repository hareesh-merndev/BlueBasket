import mongoose from 'mongoose';
import { addressFields } from './Address.js';

export const ORDER_STATUSES = [
  'Pending', 'Confirmed', 'Processing', 'Packed', 'Shipped', 'Out for Delivery',
  'Delivered', 'Cancelled', 'Return Requested', 'Returned', 'Refunded',
];
export const PAYMENT_STATUSES = ['Pending', 'Paid', 'Failed', 'Refund Pending', 'Partially Refunded', 'Refunded', 'Not Required'];

const item = new mongoose.Schema({
  product: { type: mongoose.Types.ObjectId, ref: 'Product', required: true },
  variantId: { type: mongoose.Types.ObjectId, default: null },
  category: { type: mongoose.Types.ObjectId, ref: 'Category' },
  name: String,
  slug: String,
  sku: String,
  image: String,
  color: String,
  size: String,
  mrp: Number,
  price: Number,
  quantity: { type: Number, min: 1 },
  discount: { type: Number, default: 0 },
  taxRate: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  lineTotal: Number, // what the customer pays for this line, after discount and including tax
});

const schema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    user: { type: mongoose.Types.ObjectId, ref: 'User', required: true },
    items: { type: [item], validate: (v) => v.length > 0 },
    address: { type: new mongoose.Schema(addressFields, { _id: false }), required: true },
    amounts: {
      mrpTotal: Number,
      subtotal: Number,
      discount: Number,
      shipping: Number,
      codFee: Number,
      tax: Number,
      total: { type: Number, required: true, min: 0 },
    },
    taxInclusive: { type: Boolean, default: true },
    coupon: { id: { type: mongoose.Types.ObjectId, ref: 'Coupon' }, code: String },
    paymentMethod: { type: String, enum: ['PAYTM', 'COD', 'NONE'], required: true },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: 'Pending' },
    refundedAmount: { type: Number, default: 0 },
    status: { type: String, enum: ORDER_STATUSES, default: 'Pending' },
    timeline: [{ _id: false, status: String, note: String, at: { type: Date, default: Date.now }, by: { type: String, default: 'System' } }],
    shipment: { courier: String, trackingNumber: String, trackingUrl: String },
    estimatedDelivery: Date,
    deliveredAt: Date,
    cancellation: {
      state: { type: String, enum: ['', 'Requested', 'Approved', 'Rejected'], default: '' },
      reason: String,
      adminNote: String,
      requestedAt: Date,
    },
    returnRequest: {
      kind: { type: String, enum: ['', 'Return', 'Replacement'], default: '' },
      state: { type: String, enum: ['', 'Requested', 'Approved', 'Rejected', 'Received', 'Completed'], default: '' },
      items: [{ _id: false, itemId: mongoose.Types.ObjectId, quantity: Number }],
      reason: String,
      adminNote: String,
      refundAmount: Number,
      requestedAt: Date,
    },
    replacementOf: { type: mongoose.Types.ObjectId, ref: 'Order' },
    replacementOrder: { type: mongoose.Types.ObjectId, ref: 'Order' },
    stockHeld: { type: Boolean, default: false },
    payBy: Date,
    idempotencyKey: String,
  },
  { timestamps: true, optimisticConcurrency: true },
);
schema.index({ user: 1, createdAt: -1 });
schema.index({ status: 1, createdAt: -1 });
schema.index({ createdAt: -1 });
schema.index({ status: 1, payBy: 1 });
schema.index({ 'items.product': 1, user: 1 });
schema.index({ user: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $exists: true } } });

export default mongoose.model('Order', schema);
