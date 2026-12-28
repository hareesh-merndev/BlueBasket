import mongoose from 'mongoose';

// One document per payment attempt, so retries and duplicates stay visible in the history.
const schema = new mongoose.Schema(
  {
    order: { type: mongoose.Types.ObjectId, ref: 'Order', required: true, index: true },
    user: { type: mongoose.Types.ObjectId, ref: 'User', required: true, index: true },
    method: { type: String, enum: ['PAYTM', 'COD'], required: true },
    environment: { type: String, enum: ['staging', 'production', ''], default: '' },
    gatewayOrderId: { type: String },
    amount: { type: Number, required: true },
    currency: { type: String, default: 'INR' },
    status: { type: String, enum: ['Created', 'Pending', 'Success', 'Failed', 'Cancelled'], default: 'Created', index: true },
    txnId: String,
    bankTxnId: String,
    paymentMode: String,
    gatewayCode: String,
    gatewayMessage: String,
    paidAt: Date,
    txnToken: { type: String, select: false },
    tokenExpiresAt: Date,
    refunds: [
      {
        refId: { type: String, required: true },
        amount: { type: Number, required: true },
        status: { type: String, enum: ['Pending', 'Success', 'Failed'], default: 'Pending' },
        reason: String,
        reference: String,
        message: String,
        submitted: { type: Boolean, default: false },
        createdAt: { type: Date, default: Date.now },
        completedAt: Date,
      },
    ],
    events: [{ _id: false, source: String, status: String, message: String, at: { type: Date, default: Date.now } }],
  },
  { timestamps: true },
);
schema.index({ gatewayOrderId: 1 }, { unique: true, partialFilterExpression: { gatewayOrderId: { $exists: true } } });
schema.index({ txnId: 1 }, { unique: true, partialFilterExpression: { txnId: { $exists: true } } });
schema.index({ 'refunds.status': 1 });
schema.index({ 'refunds.refId': 1 });

export default mongoose.model('Payment', schema);
