import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, unique: true },
    slug: { type: String, required: true, unique: true },
    permissions: [String], // AdminPermission keys
    system: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export default mongoose.model('AdminRole', schema);
