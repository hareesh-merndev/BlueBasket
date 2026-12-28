import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    ticketNumber: { type: String, required: true, unique: true },
    user: { type: mongoose.Types.ObjectId, ref: 'User', index: true },
    name: { type: String, required: true },
    email: { type: String, required: true },
    order: { type: mongoose.Types.ObjectId, ref: 'Order' },
    topic: { type: String, enum: ['Order', 'Payment', 'Return', 'Product', 'Account', 'Other'], default: 'Other' },
    subject: { type: String, required: true, maxlength: 150 },
    status: { type: String, enum: ['Open', 'In Progress', 'Waiting for Customer', 'Resolved', 'Closed'], default: 'Open' },
    assignedTo: { type: mongoose.Types.ObjectId, ref: 'User' },
    messages: [
      {
        from: { type: String, enum: ['customer', 'support'], required: true },
        author: { type: mongoose.Types.ObjectId, ref: 'User' },
        authorName: String,
        body: { type: String, required: true, maxlength: 5000 },
        at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
);
schema.index({ status: 1, updatedAt: -1 });

export default mongoose.model('SupportTicket', schema);
