import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, unique: true },
    description: { type: String, default: '', maxlength: 500 },
    image: { url: String, publicId: String },
    parent: { type: mongoose.Types.ObjectId, ref: 'Category', default: null, index: true },
    // Every category above this one, so a whole subtree can be queried at any depth.
    ancestors: [{ type: mongoose.Types.ObjectId, ref: 'Category' }],
    visible: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true },
);
schema.index({ ancestors: 1 });

export default mongoose.model('Category', schema);
